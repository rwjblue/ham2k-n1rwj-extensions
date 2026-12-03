// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { AssistantHook, BoardSpot, HookContext, host, ObserveArgs } from '@ham2k/extension-sdk'
import { parseCallsign } from '@ham2k/lib-callsigns'
import manifest from '../manifest.json'
import { type Expedition, parseExpeditionDay } from './expeditions.ts'
import {
  type Follow,
  matchesFollowSlot,
  readFollowProgress,
  withCurrentExpedition,
} from './follows.ts'
import { createSpotterLocations, gridLocation } from './spotter-location.ts'

const maxPicks = 3
const maxAgeMinutes = 5
const historyLifetime = 15_000
const leaseMillis = 30_000
const dayMillis = 86_400_000
const clusterSources = new Set([
  'cluster',
  'dxcluster',
  'ham2k-cluster-spots',
  'ki2d-cluster-spotter',
])
const rbnSources = new Set(['rbn', 'n1rwj-rbn'])
const dxccNotice = /^chase:(?:ham2k-)?dxcc:(newRef|newBand|newMode)(?::|$)/

type Input = {
  follows: () => Promise<readonly Follow[]>
  expeditions: () => readonly Expedition[]
}
type AssistantHost = Pick<
  typeof host,
  'spots' | 'setTimeout' | 'clearTimeout' | 'dbLookupSelectOne'
>
type Operation = ObserveArgs['operation']
type Candidate = {
  call: string
  ids: string[]
  at: number
  spot: BoardSpot
  follows: Follow[]
  source: ReturnType<typeof reportSource>
}
type Proximity = 'reported' | 'estimated'
type Reason = { priority: number; note: string }
type RankedPick = Candidate & Reason & { proximity: number }

function permitsAssistance(operation: Operation): boolean {
  return (
    operation.assistance !== false &&
    !(
      Array.isArray(operation.refs) &&
      operation.refs.some(
        (ref) => ref && typeof ref === 'object' && !Array.isArray(ref) && ref.assistance === false,
      )
    )
  )
}

function isContestOperation({ refs }: Operation): boolean {
  return (
    Array.isArray(refs) &&
    refs.some(
      (ref) => ref && typeof ref === 'object' && !Array.isArray(ref) && ref.contest === true,
    )
  )
}

function expeditionWindowContains(expedition: Expedition, spottedAt: number, now: number): boolean {
  const start = parseExpeditionDay(expedition.start)
  const end = parseExpeditionDay(expedition.end)
  return (start === null || spottedAt >= start) && (end === null || now < end + dayMillis)
}

function reportSource(spot: BoardSpot): 'rbn' | 'cluster' | undefined {
  const sources = [spot.spot.source, spot.hookKey ?? ''].map((source) =>
    source.trim().toLowerCase(),
  )
  const isCluster = sources.some((source) => clusterSources.has(source))
  const spotter = spot.spot.sourceInfo?.spotter
  if (
    sources.some((source) => rbnSources.has(source)) ||
    (isCluster && typeof spotter === 'string' && spotter.endsWith('-#'))
  )
    return 'rbn'
  if (isCluster) return 'cluster'
}

function matchBoard(
  spots: readonly BoardSpot[],
  follows: readonly Follow[],
  expeditions: readonly Expedition[],
  operation: Operation,
  now: number,
): Candidate[] {
  const calls = new Map<string, Follow[]>()
  for (const saved of follows) {
    const follow = withCurrentExpedition(saved, expeditions)
    const call = follow.expedition.call
    const held = calls.get(call)
    if (held) held.push(follow)
    else calls.set(call, [follow])
  }
  const ourCalls = new Set(
    [operation.stationCall, operation.operatorCall]
      .filter((call): call is string => typeof call === 'string')
      .flatMap((calls) => calls.split(/[;,\s]+/))
      .map((call) => parseCallsign(call).baseCall)
      .filter(Boolean),
  )
  const board: Candidate[] = []
  for (const spot of spots) {
    const call = spot.their.call.trim().toUpperCase()
    const at = spot.spot.timeInMillis
    if (
      // A combined row may include different stations. Its annotation can't be attributed to one.
      !/^[A-Z0-9]+(?:\/[A-Z0-9]+)*$/.test(call) ||
      !/\d/.test(call) ||
      spot.annotations?.isSelf ||
      spot.annotations?.worked ||
      spot.hookKey === 'local' ||
      spot.spot.source === 'local' ||
      ourCalls.has(parseCallsign(call).baseCall) ||
      !Number.isFinite(at) ||
      at > now ||
      now - at >= maxAgeMinutes * 60_000 ||
      typeof spot.freq !== 'number' ||
      !Number.isFinite(spot.freq) ||
      spot.freq <= 0
    )
      continue
    const ids = [...new Set(spot.ids?.length ? spot.ids : spot.id ? [spot.id] : [])]
    if (!ids.length) continue
    const matches = calls
      .get(call)
      ?.filter(
        (follow) =>
          expeditionWindowContains(follow.expedition, at, now) &&
          matchesFollowSlot(follow, spot.band, spot.mode),
      )
    board.push({ call, ids, at, spot, follows: matches ?? [], source: reportSource(spot) })
  }
  return board
}

function ordinaryReason(
  { spot, source }: Candidate,
  contest: boolean,
  proximity?: Proximity,
): Reason | undefined {
  const notices = spot.annotations?.notices ?? []
  const multiplier = notices.includes('newMult')
    ? { priority: contest ? 5 : 2, note: 'New contest multiplier' }
    : undefined
  if (contest && multiplier) return multiplier

  let reason: Reason | undefined
  for (const notice of notices) {
    const match = dxccNotice.exec(notice)
    if (!match) continue
    const fields = notice.split(':')
    const guess = fields.includes('guess')
    if (match[1] === 'newRef') {
      return { priority: 4, note: guess ? 'Possibly all-time new DXCC' : 'All-time new DXCC' }
    }
    const newBand = match[1] === 'newBand'
    const fieldName = newBand ? 'band=' : 'mode='
    const detail = fields.find((field) => field.startsWith(fieldName))?.slice(fieldName.length)
    const title = newBand ? 'New DXCC band' : 'New DXCC mode'
    reason ??= {
      priority: 3,
      note: `${guess ? 'Possibly ' : ''}${title}${detail ? ` · ${detail === 'DIGITAL' ? 'Digital' : detail === 'PHONE' ? 'Phone' : detail}` : ''}`,
    }
  }
  const scoredReason = reason ?? multiplier
  if (scoredReason) return scoredReason

  if (source === 'rbn') {
    const spotter = spot.spot.sourceInfo?.spotter
    const snr = spot.spot.sourceInfo?.snr
    const measured =
      typeof snr === 'number' &&
      Number.isFinite(snr) &&
      typeof spotter === 'string' &&
      /^[A-Z0-9/#-]{3,18}$/i.test(spotter)
    const title = proximity ? 'Nearby RBN report' : 'Recent RBN report'
    return { priority: 1, note: measured ? `${title} · ${snr} dB at ${spotter}` : title }
  }
  if (source === 'cluster') {
    const note =
      proximity === 'reported'
        ? 'Nearby SSB spotter'
        : proximity === 'estimated'
          ? 'SSB spotter likely nearby · callbook estimate'
          : 'Fresh cluster spot'
    return { priority: 1, note }
  }
}

function rankBoard(
  board: Candidate[],
  worked: ReadonlyMap<string, boolean>,
  nearby: ReadonlyMap<BoardSpot, Proximity>,
  contest: boolean,
  now: number,
): RankedPick[] {
  const ranked: RankedPick[] = []
  for (const candidate of board) {
    const pending = candidate.follows.find((follow) => worked.get(follow.id) !== true)
    const proximity = nearby.get(candidate.spot)
    const reason = pending
      ? { priority: 6, note: `Followed DXpedition · ${pending.expedition.entity}` }
      : candidate.follows.length === 0
        ? ordinaryReason(candidate, contest, proximity)
        : undefined
    if (reason) {
      ranked.push({
        ...candidate,
        ...reason,
        proximity: proximity === 'reported' ? 2 : proximity === 'estimated' ? 1 : 0,
      })
    }
  }
  function ageMinutes(spot: Candidate) {
    return Math.floor((now - spot.at) / 60_000)
  }
  ranked.sort(
    (a, b) =>
      b.priority - a.priority ||
      ageMinutes(a) - ageMinutes(b) ||
      b.proximity - a.proximity ||
      b.at - a.at ||
      (a.call < b.call ? -1 : a.call > b.call ? 1 : 0),
  )
  const seen = new Set<string>()
  return ranked
    .filter(({ call }) => {
      if (seen.has(call)) return false
      seen.add(call)
      return true
    })
    .slice(0, maxPicks)
}

export function createDxAssistant(host: AssistantHost, input: Input): AssistantHook {
  const locateSpotters = createSpotterLocations(host)
  const applied = new Map<string, { note: string; boost: number }>()
  const history = new Map<string, { at: number; worked: boolean }>()
  let owner: string | undefined
  let expiry: number | undefined
  let queue = Promise.resolve()

  function enqueue(work: () => Promise<void>) {
    const task = queue.then(work)
    queue = task.catch(() => {})
    return task
  }

  async function clear() {
    if (applied.size) await host.spots.unmark([...applied.keys()])
    applied.clear()
    owner = undefined
    if (expiry !== undefined) host.clearTimeout(expiry)
    expiry = undefined
  }

  async function checkFollows(board: Candidate[], ctx: HookContext, now: number) {
    const targets = new Map<string, Follow>()
    for (const { follows } of board) for (const follow of follows) targets.set(follow.id, follow)
    for (const [key, value] of history) {
      if (now < value.at || now - value.at >= historyLifetime) history.delete(key)
    }
    const checked = new Map<string, boolean>()
    const rows = [...targets.values()]
    // The host limits concurrent calls from an extension, including calls from an open panel.
    for (let offset = 0; offset < rows.length; offset += 4) {
      await Promise.all(
        rows.slice(offset, offset + 4).map(async (follow) => {
          const { call, start, end } = follow.expedition
          const key = JSON.stringify([follow.id, follow.followedAt, call, start, end])
          const cached = history.get(key)
          if (cached) {
            checked.set(follow.id, cached.worked)
          } else {
            const progress = await readFollowProgress(follow, ctx).catch(() => undefined)
            if (progress) {
              checked.set(follow.id, progress.worked)
              if (progress.known) history.set(key, { at: now, worked: progress.worked })
            }
          }
        }),
      )
    }
    return checked
  }

  async function frontOperation(ctx: HookContext) {
    const open = await ctx.listOperations?.({ open: true })
    return open?.find((operation) => operation.front)?.uuid
  }

  return {
    async getAssistants() {
      return [
        {
          key: 'dx-assistant',
          title: manifest.name,
          description: 'Raises followed DXpeditions and other useful DX spots in Picks.',
          icon: 'earth',
          enabledByDefault: true,
          on: ['operation', 'spots', 'qsoLogged', 'tick:15'],
        },
      ]
    },
    observe(args, ctx) {
      return enqueue(async () => {
        if (args.reasons.includes('qsoLogged')) history.clear()
        const front = await frontOperation(ctx)
        if (owner && owner !== front) await clear()
        const uuid = args.operation.uuid
        if (typeof uuid !== 'string' || uuid !== front) return
        if (!permitsAssistance(args.operation)) return clear()

        const [spots, follows] = await Promise.all([
          ctx.getSpots?.({ filter: 'user', operationUuid: uuid, maxAgeMinutes: maxAgeMinutes }),
          input.follows(),
        ])
        if (!spots?.length) return clear()
        const board = matchBoard(
          spots,
          follows,
          input.expeditions(),
          args.operation,
          args.clock.nowMillis,
        )
        const worked = await checkFollows(board, ctx, args.clock.realNowMillis)
        const nearby = await locateSpotters(
          board,
          gridLocation(args.operation.grid),
          args.clock.realNowMillis,
        )
        const picks = rankBoard(
          board,
          worked,
          nearby,
          isContestOperation(args.operation),
          args.clock.nowMillis,
        )
        if (!picks.length || (await frontOperation(ctx)) !== uuid) return clear()
        const desired = new Set(picks.flatMap(({ ids }) => ids))
        const stale = [...applied.keys()].filter((id) => !desired.has(id))
        if (stale.length) {
          await host.spots.unmark(stale)
          for (const id of stale) applied.delete(id)
        }

        const restore = args.reasons.includes('open') || args.reasons.includes('config')
        for (const [index, { note, ids }] of picks.entries()) {
          const boost = maxPicks - index
          const changed = ids.filter((id) => {
            const existing = applied.get(id)
            return restore || existing?.note !== note || existing.boost !== boost
          })
          if (!changed.length) continue
          await host.spots.mark(changed, { icon: 'earth', color: '#28705E', note, boost })
          for (const id of changed) applied.set(id, { note, boost })
          owner = uuid
        }

        // The last operation can close without another observer callback.
        if (expiry !== undefined) host.clearTimeout(expiry)
        const timer = host.setTimeout(() => {
          void enqueue(async () => {
            if (expiry === timer) await clear()
          }).catch(() => {})
        }, leaseMillis)
        expiry = timer
      })
    },
  }
}
