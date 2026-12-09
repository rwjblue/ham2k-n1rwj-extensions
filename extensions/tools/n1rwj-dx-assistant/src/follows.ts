// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { HookContext, host } from '@ham2k/extension-sdk'
import { ADIF_MODES_AND_SUBMODES, BANDS, superModeForMode } from '@ham2k/lib-operation-data'
import { type Expedition, normalizeExpedition, parseExpeditionDay } from './expeditions.ts'

type FollowHost = Pick<typeof host, 'getSettings' | 'setSettings'>
type Slot = { band: string | null; mode: string | null }

export type Follow = {
  id: string
  expedition: Expedition
  followedAt: number
} & Slot

export type FollowProgress = { worked: boolean; lotwConfirmed: boolean; known: boolean }

const STORAGE_KEY = 'expeditionFollows'
const DAY = 86_400_000
const validBands = new Set<string>(BANDS.filter((band) => band !== 'other'))
const validModes = new Set(ADIF_MODES_AND_SUBMODES)
const modeAliases: Record<string, readonly string[]> = {
  CW: ['CW', 'CW-R', 'CW-LSB', 'CW-USB'],
  SSB: ['SSB', 'USB', 'LSB'],
  RTTY: ['RTTY', 'RTTY-R', 'RTTY-LSB', 'RTTY-USB'],
  DATA: ['DATA', 'DIGI', 'DIGITAL'],
}

function object(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value))
    return value as Record<string, unknown>
}

function string(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function normalizeFollowBand(value: unknown): string | undefined {
  const band = string(value).toLowerCase().replace(/\s+/g, '')
  if (validBands.has(band)) return band
}

export function normalizeFollowMode(value: unknown): string | undefined {
  const mode = string(value).toUpperCase()
  for (const [family, aliases] of Object.entries(modeAliases)) {
    if (aliases.includes(mode)) return family
  }
  if (mode === 'PHONE' || validModes.has(mode)) return mode
}

export function matchesFollowSlot({ band, mode }: Slot, actualBand: unknown, actualMode: unknown) {
  if (band && normalizeFollowBand(actualBand) !== band) return false
  if (!mode) return true
  const actual = normalizeFollowMode(actualMode)
  return (
    actual === mode ||
    (actual !== undefined &&
      (mode === 'PHONE' || mode === 'DATA') &&
      superModeForMode(actual) === mode)
  )
}

function followId(expedition: Expedition, { band, mode }: Slot) {
  return JSON.stringify([expedition.id, band, mode])
}

function parseSavedEntry(raw: unknown): Follow | undefined {
  const record = object(raw)
  const expedition = normalizeExpedition(record?.expedition)
  if (!record || !expedition) return
  const band = record.band === null ? null : normalizeFollowBand(record.band)
  const mode = record.mode === null ? null : normalizeFollowMode(record.mode)
  const followedAt = record.followedAt
  if (
    band === undefined ||
    mode === undefined ||
    typeof followedAt !== 'number' ||
    !Number.isSafeInteger(followedAt) ||
    followedAt <= 0
  )
    return
  const slot = { band, mode }
  return { id: followId(expedition, slot), expedition, followedAt, ...slot }
}

export function createFollows(host: FollowHost, extensionKey: string) {
  let current: Promise<readonly Follow[]> | undefined
  let pending = Promise.resolve()

  function read() {
    current ??= host
      .getSettings()
      .then((settings) => {
        const group = object(object(settings.extensions)?.[`extension_${extensionKey}`])
        const stored = object(group?.[STORAGE_KEY])
        if (stored?.schema !== 1 || !Array.isArray(stored.items)) return []
        const follows = new Map<string, Follow>()
        for (const item of stored.items) {
          const follow = parseSavedEntry(item)
          if (follow) follows.set(follow.id, follow)
        }
        return Array.from(follows.values())
      })
      .catch((error: unknown) => {
        current = undefined
        throw error
      })
    return current
  }

  function update(edit: (follows: readonly Follow[]) => readonly Follow[]) {
    const write = pending.then(async () => {
      const before = await read()
      const after = edit(before)
      if (before === after) return
      await host.setSettings({
        [STORAGE_KEY]: {
          schema: 1,
          items: after.map((follow) => ({ ...follow, expedition: { ...follow.expedition } })),
        },
      })
      current = Promise.resolve(after)
    })
    pending = write.catch(() => {})
    return write
  }

  return {
    read,
    async add(expedition: Expedition, { band, mode }: Slot, nowMillis: number) {
      const follow = parseSavedEntry({ expedition, band, mode, followedAt: nowMillis })
      if (!follow) throw new Error('The expedition, band, or mode is invalid.')
      await update((follows) =>
        follows.some(({ id }) => id === follow.id) ? follows : [...follows, follow],
      )
    },
    async remove(id: string) {
      await update((follows) =>
        follows.some((follow) => follow.id === id)
          ? follows.filter((follow) => follow.id !== id)
          : follows,
      )
    },
  }
}

export function withCurrentExpedition(follow: Follow, expeditions: readonly Expedition[]): Follow {
  const current = expeditions.find((expedition) => expedition.id === follow.expedition.id)
  return current && current !== follow.expedition ? { ...follow, expedition: current } : follow
}

const unknownProgress: FollowProgress = { worked: false, lotwConfirmed: false, known: false }

export async function readFollowProgress(
  follow: Follow,
  ctx: Pick<HookContext, 'getHistoryForCall'>,
): Promise<FollowProgress> {
  if (!ctx.getHistoryForCall) return unknownProgress
  const from = parseExpeditionDay(follow.expedition.start) ?? follow.followedAt
  const lastDay = parseExpeditionDay(follow.expedition.end)
  const to = lastDay === null ? undefined : lastDay + DAY - 1
  if (to !== undefined && to < from) return unknownProgress
  // Give host enough matching rows to see both work and optional confirmation.
  // The host applies filters before its limit, including the UTC time bounds.
  const mode = follow.mode
  const aliases = mode && modeAliases[mode]
  const queryMode = aliases ? [...aliases] : mode
  const history = await ctx
    .getHistoryForCall(follow.expedition.call, {
      fromTimeMillis: from,
      ...(to === undefined ? {} : { toTimeMillis: to }),
      ...(follow.band ? { band: follow.band } : {}),
      ...(queryMode ? { mode: queryMode } : {}),
      limit: 50,
    })
    .catch(() => undefined)
  if (!history) return unknownProgress
  let worked = false
  for (const qso of history) {
    const at = qso.startAtMillis
    if (
      qso.deleted === true ||
      qso.band === 'event' ||
      qso.event ||
      string(object(qso.their)?.call).toUpperCase() !== follow.expedition.call ||
      typeof at !== 'number' ||
      !Number.isFinite(at) ||
      at < from ||
      (to !== undefined && at > to) ||
      !matchesFollowSlot(follow, qso.band, qso.mode)
    )
      continue
    worked = true
    if (object(object(qso.qsl)?.lotw)?.received === true)
      return { worked, lotwConfirmed: true, known: true }
  }
  return { worked, lotwConfirmed: false, known: true }
}
