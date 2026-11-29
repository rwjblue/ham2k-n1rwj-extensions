// Copyright © 2026 Robert Jackson, N1RWJ
// SPDX-License-Identifier: MPL-2.0

// https://ncdxf.org/beacon/beaconlocations.html
const ncdxfCalls = new Set([
  '4U1UN',
  'VE8AT',
  'W6WX',
  'KH6RS',
  'ZL6B',
  'VK6RBP',
  'JA2IGY',
  'RR9O',
  'VR2B',
  '4S7B',
  'ZS6DN',
  '5Z4B',
  '4X6TU',
  'OH2B',
  'CS3B',
  'LU4AA',
  'OA4B',
  'YV5B',
])
const ncdxfFrequenciesKhz = [14100, 18110, 21150, 24930, 28200]
// Skimmers can report slightly off the nominal frequency.
const beaconToleranceKhz = 0.5

export function isBeaconTransmission(call: string, frequencyKhz: number, mode: string): boolean {
  return (
    call.endsWith('/B') ||
    (mode === 'CW' &&
      ncdxfCalls.has(call) &&
      ncdxfFrequenciesKhz.some((center) => Math.abs(frequencyKhz - center) <= beaconToleranceKhz))
  )
}
