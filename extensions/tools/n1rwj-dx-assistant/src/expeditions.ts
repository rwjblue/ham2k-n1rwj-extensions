// Copyright © 2026 N1RWJ
// SPDX-License-Identifier: MPL-2.0
import type { DataFileDefinition } from '@ham2k/extension-sdk'

export const expeditionDataUrl = 'https://dxpeditions.potacat.com/feeds/dxpeditions.json'

const maxBodyLength = 2 * 1024 * 1024
const maxRecords = 4000
const callsign = /^(?=[A-Z0-9/]*[0-9])(?=[A-Z0-9/]*[A-Z])[A-Z0-9]{1,12}(\/[A-Z0-9]{1,12}){0,3}$/
const httpsLink = /^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?:[/?#][^\s<>]*)?$/i

export interface Expedition {
  id: string
  call: string
  entity: string
  start: string | null
  end: string | null
  bands: string[]
  modes: string[]
  sourceUrl: string | null
  dateSource?: 'ng3k' | 'article'
  lotw?: true
}

export interface ExpeditionSnapshot {
  expeditions: readonly Expedition[]
  generatedAt: number | null
}

interface SavedExpeditions {
  schema: 1
  generatedAt: number
  expeditions: Expedition[]
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
}

/** The UTC midnight starting an announced calendar day. */
export function parseExpeditionDay(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const time = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : null
}

function expeditionDay(value: unknown): string | null {
  return typeof value === 'string' && parseExpeditionDay(value) !== null ? value : null
}

function positiveTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 8.64e15
}

function tokens(value: unknown, pattern: RegExp, normalize: (token: string) => string): string[] {
  if (!Array.isArray(value)) return []
  return [
    ...new Set(
      value
        .filter((token): token is string => typeof token === 'string')
        .map((token) => normalize(token.trim()))
        .filter((token) => pattern.test(token)),
    ),
  ]
}

export function normalizeExpedition(row: unknown): Expedition | null {
  const value = record(row)
  if (!value) return null
  const call = typeof value.call === 'string' ? value.call.trim().toUpperCase() : ''
  if (!callsign.test(call) || typeof value.id !== 'string' || !value.id.startsWith(`${call}:`)) {
    return null
  }
  const suffix = value.id.slice(call.length + 1)
  if (!/^\d+$/.test(suffix) || !positiveTimestamp(Number(suffix))) return null
  let start = expeditionDay(value.start)
  let end = expeditionDay(value.end)
  if (start && end && start > end) {
    start = null
    end = null
  }
  return {
    id: value.id,
    call,
    entity:
      typeof value.entity === 'string'
        ? value.entity.trim().replace(/\s+/g, ' ').slice(0, 100)
        : '',
    start,
    end,
    bands: tokens(value.bands, /^\d+(cm|m|mm)$/, (band) => band.toLowerCase()),
    modes: tokens(value.modes, /^[A-Z0-9]{1,12}$/, (mode) => mode.toUpperCase()),
    sourceUrl:
      typeof value.sourceUrl === 'string' && httpsLink.test(value.sourceUrl)
        ? value.sourceUrl
        : null,
    ...(value.dateSource === 'ng3k' || value.dateSource === 'article'
      ? { dateSource: value.dateSource }
      : {}),
    ...(value.lotw === true ? { lotw: true } : {}),
  }
}

/** POTACAT keeps firstSeen stable while merging edits to a primary callsign. */
function readFeed(body: string): SavedExpeditions {
  if (body.length > maxBodyLength) throw new Error('The POTACAT expedition feed is too large.')
  const feed = record(JSON.parse(body))
  const generatedAt =
    typeof feed?.generated === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(feed.generated)
      ? Date.parse(feed.generated)
      : NaN
  if (
    feed?.version !== '1' ||
    !positiveTimestamp(generatedAt) ||
    !Array.isArray(feed.records) ||
    feed.records.length > maxRecords ||
    feed.count !== feed.records.length
  ) {
    throw new Error('POTACAT returned an invalid expedition feed.')
  }
  const expeditions = new Map<string, Expedition>()
  let primaryRows = 0
  for (const value of feed.records) {
    const row = record(value)
    if (row?.kind !== 'dxpedition' || row.aliasOf != null) continue
    primaryRows++
    if (typeof row.call !== 'string' || !positiveTimestamp(row.firstSeen)) continue
    const call = row.call.trim().toUpperCase()
    const expedition = normalizeExpedition({
      ...row,
      id: `${call}:${row.firstSeen}`,
      sourceUrl: row.link,
      dateSource: row.datesFrom,
      lotw: record(row.qsl)?.lotw,
    })
    if (expedition && !expeditions.has(expedition.id)) expeditions.set(expedition.id, expedition)
  }
  if (primaryRows > 0 && expeditions.size === 0) {
    throw new Error('POTACAT returned no usable expedition records.')
  }
  return { schema: 1, generatedAt, expeditions: [...expeditions.values()] }
}

function readCache(value: unknown): SavedExpeditions | null {
  const saved = record(value)
  if (
    saved?.schema !== 1 ||
    !positiveTimestamp(saved.generatedAt) ||
    !Array.isArray(saved.expeditions) ||
    saved.expeditions.length > maxRecords
  ) {
    return null
  }
  const expeditions: Expedition[] = []
  for (const value of saved.expeditions) {
    const expedition = normalizeExpedition(value)
    if (!expedition) return null
    expeditions.push(expedition)
  }
  return { schema: 1, generatedAt: saved.generatedAt, expeditions }
}

export function createExpeditionData(extensionKey: string) {
  let current: SavedExpeditions | null = null

  const file: DataFileDefinition = {
    key: `${extensionKey}_expeditions`,
    name: 'DX Expeditions',
    description: 'DXpedition announcements from the public POTACAT feed.',
    category: extensionKey,
    url: expeditionDataUrl,
    fetchType: 'raw',
    maxAgeInDays: 1,
    async rawToJSONData({ body, url }): Promise<SavedExpeditions> {
      if (url !== expeditionDataUrl) throw new Error('Unexpected DX expedition feed source.')
      const next = readFeed(body)
      if (current && next.generatedAt < current.generatedAt) {
        throw new Error('POTACAT returned an older expedition feed.')
      }
      return next
    },
    onLoadRawData(value: unknown) {
      const saved = readCache(value)
      if (saved && (!current || saved.generatedAt >= current.generatedAt)) current = saved
    },
    async onRemoveRawData() {
      current = null
    },
  }
  return {
    file,
    read(): ExpeditionSnapshot {
      return { expeditions: current?.expeditions ?? [], generatedAt: current?.generatedAt ?? null }
    },
  }
}
