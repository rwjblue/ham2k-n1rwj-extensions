// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { BoardSpot, host } from '@ham2k/extension-sdk'
import { cleanLocationParams, distanceOnEarth, locationForQSONInfo } from '@ham2k/lib-geo-tools'

const nearbyKm = 500
const cacheLifetime = 10 * 60_000
const cacheLimit = 256
const lookupsPerPass = 4
const callbooks = ['ham2k-offline-calls-hf', 'ham2k-offline-calls-all']
const locator = /^[A-R]{2}\d{2}(?:[A-X]{2}(?:\d{2})?)?$/i

type Location = NonNullable<ReturnType<typeof locationForQSONInfo>>
type Spotter = {
  spot: BoardSpot
  source?: 'rbn' | 'cluster'
  at: number
}

export function gridLocation(value: unknown) {
  if (typeof value !== 'string') return null
  const grid = value.trim().toUpperCase()
  return locator.test(grid) && !/^AA00(?:AA(?:00)?)?$/.test(grid)
    ? locationForQSONInfo({ grid })
    : null
}

function reportedLocation(spot: BoardSpot) {
  const info = spot.spot.sourceInfo
  const token =
    typeof info?.spotterLocation === 'string'
      ? info.spotterLocation
          .trim()
          .split(/\s+/)
          .find((part) => locator.test(part))
      : undefined
  return gridLocation(info?.spotterGrid) ?? gridLocation(token)
}

function callbookKey(spot: BoardSpot) {
  const value = spot.spot.sourceInfo?.spotter
  if (typeof value !== 'string') return undefined
  const call = value.trim().toUpperCase()
  // Use the exact plain callsign. A portable, mobile or node suffix cannot establish home QTH.
  if (/^[A-Z0-9]{3,12}$/.test(call) && /[A-Z]/.test(call) && /\d/.test(call)) return call
}

function isSsb(spot: BoardSpot) {
  return /^(SSB|USB|LSB)$/i.test(spot.mode ?? '')
}

function isNearby(station: Location, reporter: Location | null) {
  const km = reporter ? distanceOnEarth(station, reporter) : null
  return km !== null && km <= nearbyKm
}

export function createSpotterLocations(runtime: Pick<typeof host, 'dbLookupSelectOne'>) {
  const cache = new Map<string, { location: Location | null; expires: number }>()

  async function load(call: string): Promise<Location | null> {
    for (const category of callbooks) {
      const row = await runtime.dbLookupSelectOne(category, call).catch(() => null)
      const data = row?.data as Record<string, unknown> | undefined
      const grid = gridLocation(data?.grid)
      if (grid) return grid
      const lat = row?.lat ?? data?.lat
      const lon = row?.lon ?? data?.lon
      const [latitude, longitude] = cleanLocationParams(
        typeof lat === 'string' || typeof lat === 'number' ? lat : undefined,
        typeof lon === 'string' || typeof lon === 'number' ? lon : undefined,
      )
      if (
        typeof latitude === 'number' &&
        typeof longitude === 'number' &&
        (latitude !== 0 || longitude !== 0)
      )
        return { latitude, longitude }
    }
    return null
  }

  return async function proximity(
    board: readonly Spotter[],
    station: Location | null,
    now: number,
  ) {
    const nearby = new Map<BoardSpot, 'reported' | 'estimated'>()
    if (!station) return nearby
    for (const [call, entry] of cache) if (entry.expires <= now) cache.delete(call)

    const candidates = new Map<BoardSpot, string>()
    const missing = new Set<string>()
    for (const { spot, source } of [...board].sort((a, b) => b.at - a.at)) {
      if (source !== 'rbn' && (source !== 'cluster' || !isSsb(spot))) continue
      const reported = reportedLocation(spot)
      if (reported) {
        if (isNearby(station, reported)) nearby.set(spot, 'reported')
      } else if (source === 'cluster') {
        const call = callbookKey(spot)
        if (!call) continue
        const known = cache.get(call)
        if (known) {
          if (isNearby(station, known.location)) nearby.set(spot, 'estimated')
        } else if (missing.has(call) || missing.size < lookupsPerPass) {
          missing.add(call)
          candidates.set(spot, call)
        }
      }
    }

    await Promise.all(
      [...missing].map(async (call) => {
        cache.set(call, { location: await load(call), expires: now + cacheLifetime })
      }),
    )
    for (const [spot, call] of candidates) {
      if (isNearby(station, cache.get(call)?.location ?? null)) nearby.set(spot, 'estimated')
    }
    for (const call of cache.keys()) {
      if (cache.size <= cacheLimit) break
      cache.delete(call)
    }
    return nearby
  }
}
