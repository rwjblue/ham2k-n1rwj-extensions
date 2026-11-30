// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { BoardSpot, HookContext, host, ObserveArgs, SpotMark } from '@ham2k/extension-sdk'
import { callText, hasContestRef, isTestCall, operatorIdentity } from './log.ts'
import { type ChallengePredictor, formatPredictionCharacters } from './prediction.ts'
import { normalizeStation } from './scoring.ts'

const MAX_AGE_MINUTES = 15
const MAX_PICKS = 5
const MAX_ANNOTATED_ROWS = 24
const MAX_MARKS = 1_000
const REFRESH_REASONS = new Set(['open', 'config', 'operation', 'spots', 'qsoLogged', 'tick'])

interface Candidate {
  ids: string[]
  stationKey: string
  call: string
  postedAt: number
  note: string
  gainedPhrases: number
  gainedCharacters: number
}

type SpotHost = Pick<typeof host.spots, 'mark' | 'unmark'>
type ChallengeMark = Required<Pick<SpotMark, 'note' | 'boost'>>

export function shouldRefreshChallengeSpots({ reasons }: ObserveArgs): boolean {
  return reasons.some((reason) => REFRESH_REASONS.has(reason))
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function compareCandidates(a: Candidate, b: Candidate): number {
  return (
    b.gainedPhrases - a.gainedPhrases ||
    b.gainedCharacters - a.gainedCharacters ||
    b.postedAt - a.postedAt ||
    compareText(a.call, b.call) ||
    compareText(a.ids.join('\n'), b.ids.join('\n'))
  )
}

function candidatesFor(
  spots: BoardSpot[],
  { operation, clock }: ObserveArgs,
  predictor: ChallengePredictor,
): Candidate[] {
  const stationCalls = typeof operation.stationCall === 'string' ? operation.stationCall : ''
  const ownCalls = new Set([
    operatorIdentity(operation.operatorCall),
    ...stationCalls.split(',').map(operatorIdentity),
  ])
  const cutoff = clock.nowMillis - MAX_AGE_MINUTES * 60_000
  const predictions = new Map<string, ReturnType<ChallengePredictor>>()
  const candidates: Candidate[] = []
  for (const spot of spots) {
    const postedAt = spot.spot?.timeInMillis
    if (
      spot.mode?.toUpperCase() !== 'CW' ||
      !Number.isFinite(postedAt) ||
      postedAt < cutoff ||
      spot.hookKey === 'local' ||
      spot.spot.source === 'local' ||
      hasContestRef(spot.refs) ||
      spot.annotations?.isSelf ||
      spot.display?.hidden
    )
      continue

    // A combined row may list several stations. A callsign-only note would
    // be ambiguous for that row, so use only individually named stations.
    const call = callText(spot.their?.call)
    if (!call || isTestCall(call)) continue
    const station = normalizeStation(call)
    if (!station || ownCalls.has(station.key.split('/')[0])) continue

    const ids = [...new Set(spot.ids?.length ? spot.ids : spot.id ? [spot.id] : [])]
      .filter(Boolean)
      .sort()
    if (ids.length === 0) continue

    if (!predictions.has(call)) predictions.set(call, predictor(call))
    const prediction = predictions.get(call)
    if (!prediction?.characters.length) continue
    candidates.push({
      ids,
      stationKey: station.key,
      call,
      postedAt,
      note: `NAQCC · ${formatPredictionCharacters(prediction.characters)}`,
      gainedPhrases: prediction.completedPhraseGain,
      gainedCharacters: prediction.characters.reduce((total, { count }) => total + count, 0),
    })
  }
  return candidates.sort(compareCandidates)
}

function marksFor(candidates: Candidate[]): Map<string, ChallengeMark> {
  const marks = new Map<string, ChallengeMark>()
  const picked = new Set<string>()
  let rows = 0
  for (const { ids, note, stationKey } of candidates) {
    // A source's ID persists across refreshes. An overlapping report needs
    // only one mark, and alternate reports of the same station may have a
    // note while only its highest-ranked row gets a Picks boost.
    const newIds = ids.filter((id) => !marks.has(id)).slice(0, MAX_MARKS - marks.size)
    if (newIds.length === 0) continue
    const boost = picked.size < MAX_PICKS && !picked.has(stationKey) ? MAX_PICKS - picked.size : 0
    if (boost > 0) picked.add(stationKey)
    for (const id of newIds) marks.set(id, { note, boost })
    rows++
    if (rows === MAX_ANNOTATED_ROWS || marks.size === MAX_MARKS) break
  }
  return marks
}

export function createChallengeSpotObserver(spots: SpotHost) {
  const applied = new Map<string, ChallengeMark>()
  let pending = Promise.resolve()

  async function observe(
    args: ObserveArgs,
    { getSpots }: Pick<HookContext, 'getSpots'>,
    predictor?: ChallengePredictor,
  ) {
    const visible =
      predictor && getSpots
        ? await getSpots({
            filter: 'user',
            mode: 'CW',
            maxAgeMinutes: MAX_AGE_MINUTES,
            annotate: false,
          })
        : []
    const desired = predictor
      ? marksFor(candidatesFor(visible, args, predictor))
      : new Map<string, ChallengeMark>()
    const removed = [...applied.keys()].filter((id) => !desired.has(id))
    if (removed.length) {
      await spots.unmark(removed)
      for (const id of removed) applied.delete(id)
    }

    // The host clears our marks when the assistant is switched off. An open
    // or config observation may need to restore marks even when our cache
    // still has the old names. Identical marks are a no-op on the host.
    const restore = args.reasons.some((reason) => reason === 'open' || reason === 'config')
    const changes = new Map<string, { ids: string[]; mark: ChallengeMark }>()
    for (const [id, mark] of desired) {
      const previous = applied.get(id)
      if (!restore && previous?.note === mark.note && previous.boost === mark.boost) continue
      const key = `${mark.boost}:${mark.note}`
      const batch = changes.get(key)
      if (batch) batch.ids.push(id)
      else changes.set(key, { ids: [id], mark })
    }
    const results = await Promise.allSettled(
      [...changes.values()].map(async ({ ids, mark }) => {
        await spots.mark(ids, mark)
        for (const id of ids) applied.set(id, mark)
      }),
    )
    for (const result of results) if (result.status === 'rejected') throw result.reason
  }

  return (
    args: ObserveArgs,
    ctx: Pick<HookContext, 'getSpots'>,
    predictor?: ChallengePredictor,
  ): Promise<void> => {
    // The host can observe multiple operations at once, but its marks are
    // global. Finish reconciliation before applying the next observation.
    const observation = pending.then(() => observe(args, ctx, predictor))
    pending = observation.catch(() => undefined)
    return observation
  }
}
