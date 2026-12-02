import { bearingDegrees, distanceKm, earthRadiusKm } from '../geography.ts'
import type { MapLocation } from './types.ts'

interface MapSize {
  width: number
  height: number
}

interface Fit {
  home: { lat: number; lon: number }
  width: number
  height: number
  worldWidth: number
  worldHeight: number
}

export interface ReceptionMapCamera {
  context: string
  revision: number
  hasReports: boolean
  fit: Fit
  zoom: number
  moved?: boolean
  refit?: boolean
}

const markerPadding = 24
const nearbySpanDegrees = 4
const nearbyDiscSpan = nearbySpanDegrees / 180
const degreesToRadians = Math.PI / 180

/** The shortest arc containing every marker, including sets across the date line. */
function regionalFit(origin: MapLocation, stations: readonly MapLocation[]): Fit {
  const points = [origin, ...stations]
  const longitudes = points.map(({ longitude }) => (longitude + 360) % 360).sort((a, b) => a - b)
  let gap = 0
  let start = longitudes[0]
  for (const [index, longitude] of longitudes.entries()) {
    const next = longitudes[index + 1] ?? longitudes[0] + 360
    if (next - longitude > gap) {
      gap = next - longitude
      start = next
    }
  }
  const span = 360 - gap
  const latitudes = points.map(({ latitude }) => latitude)
  const south = Math.min(...latitudes)
  const north = Math.max(...latitudes)
  return {
    home: { lat: (north + south) / 2, lon: ((start + span / 2 + 180) % 360) - 180 },
    width: Math.max(nearbySpanDegrees, span),
    height: Math.max(nearbySpanDegrees, north - south),
    worldWidth: 360,
    worldHeight: 180,
  }
}

function azimuthalOffset(origin: MapLocation, station: MapLocation) {
  const radius = distanceKm(origin, station) / (earthRadiusKm * Math.PI)
  const bearing = bearingDegrees(origin, station) * degreesToRadians
  return { x: radius * Math.sin(bearing), y: radius * Math.cos(bearing) }
}

function azimuthalFit(origin: MapLocation, stations: readonly MapLocation[]): Fit {
  let width = nearbyDiscSpan
  let height = nearbyDiscSpan
  for (const station of stations) {
    const { x, y } = azimuthalOffset(origin, station)
    width = Math.max(width, 2 * Math.abs(x))
    height = Math.max(height, 2 * Math.abs(y))
  }
  return {
    home: { lat: origin.latitude, lon: origin.longitude },
    width,
    height,
    worldWidth: 2,
    worldHeight: 2,
  }
}

function worldScale(size: MapSize, fit: Fit): number {
  // At zoom zero HaLo fits the whole world with a 2px inset on each side.
  return Math.min((size.width - 4) / fit.worldWidth, (size.height - 4) / fit.worldHeight)
}

function fitZoom(size: MapSize, fit: Fit): number {
  const markerScale = Math.min(
    (size.width - 2 * markerPadding) / fit.width,
    (size.height - 2 * markerPadding) / fit.height,
  )
  return Math.max(0, Math.min(8, Math.log2(markerScale / worldScale(size, fit))))
}

function stationsInView(
  size: MapSize,
  fit: Fit,
  zoom: number,
  origin: MapLocation,
  stations: readonly MapLocation[],
  azimuthal: boolean,
): boolean {
  const scale = worldScale(size, fit) * 2 ** zoom
  const halfWidth = size.width / (2 * scale)
  const halfHeight = size.height / (2 * scale)
  if (azimuthal) {
    return stations.every((station) => {
      const { x, y } = azimuthalOffset(origin, station)
      return Math.abs(x) <= halfWidth && Math.abs(y) <= halfHeight
    })
  }
  // HaLo turns the regional map around home's meridian and clamps north/south at the poles.
  const latitudeLimit = Math.max(0, 90 - halfHeight)
  const latitude = Math.max(-latitudeLimit, Math.min(latitudeLimit, fit.home.lat))
  return stations.every((station) => {
    const longitude = ((station.longitude - fit.home.lon + 540) % 360) - 180
    return Math.abs(longitude) <= halfWidth && Math.abs(station.latitude - latitude) <= halfHeight
  })
}

export function receptionMapCamera(
  context: string,
  size: MapSize,
  origin: MapLocation,
  stations: readonly MapLocation[],
  azimuthal: boolean,
  previous?: ReceptionMapCamera,
): ReceptionMapCamera {
  const hasReports = stations.length > 0
  if (previous?.context === context && !previous.refit) {
    // Keep both inputs stable when the operator is moving the host camera.
    if (previous.moved) return previous
    const zoom = fitZoom(size, previous.fit)
    if (
      !hasReports ||
      (previous.hasReports && stationsInView(size, previous.fit, zoom, origin, stations, azimuthal))
    ) {
      return { ...previous, zoom }
    }
  }
  const fit = azimuthal ? azimuthalFit(origin, stations) : regionalFit(origin, stations)
  return {
    context,
    revision: previous ? previous.revision + 1 : 0,
    hasReports,
    fit,
    zoom: fitZoom(size, fit),
  }
}
