// SPDX-License-Identifier: MPL-2.0
import type { Ref } from '@ham2k/extension-sdk'
import { normalizeRegion, normalizeSection } from './rules.ts'

export const TYPE = 'n1rwj-arrl-160'
export const BAND = '160m'
export const MODE = 'CW'
export const RULES_URL = 'https://www.arrl.org/160-meter'
export const RECEIVED_CONTROL = `${TYPE}/theirSection`

export const STATION_TYPES = [
  { value: 'wve', label: 'W/VE (send section)' },
  { value: 'dx', label: 'DX (send RST only)' },
  { value: 'mobile', label: 'Maritime or aeronautical mobile (send ITU region)' },
]
export const CATEGORIES = [
  { value: 'SINGLE-OP', label: 'Single Operator (unassisted)' },
  { value: 'SINGLE-OP-UNLIMITED', label: 'Single Operator Unlimited (assisted)' },
  { value: 'MULTI-OP', label: 'Multioperator, Single Transmitter' },
  { value: 'CHECKLOG', label: 'Checklog' },
]
export const POWER_CLASSES = [
  { value: 'QRP', label: 'QRP (up to 5 W)' },
  { value: 'LOW', label: 'Low (up to 100 W)' },
  { value: 'HIGH', label: 'High' },
]

export function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function refOf(item: { refs?: unknown } | undefined): Ref | undefined {
  if (!Array.isArray(item?.refs)) return undefined
  return item.refs.find((ref) => asObject(ref).type === TYPE) as Ref | undefined
}

export const operationRef = refOf
export const qsoRef = refOf

export function contestWindow(year: number) {
  const first = new Date(Date.UTC(year, 11, 1))
  const firstSaturday = 1 + ((6 - first.getUTCDay() + 7) % 7)
  return {
    startMillis: Date.UTC(year, 11, firstSaturday - 1, 22),
    endMillis: Date.UTC(year, 11, firstSaturday + 1, 16),
  }
}

export function yearAt(now: number): number {
  const year = new Date(now).getUTCFullYear()
  return now < contestWindow(year).endMillis ? year : year + 1
}

export function editionYear(value: unknown): number | undefined {
  const digits = typeof value === 'number' ? String(value) : text(value)
  return /^20[0-9]{2}$/.test(digits) ? Number(digits) : undefined
}

export function operationYear(operation: { refs?: unknown }): number {
  const ref = operationRef(operation)
  return editionYear(ref?.year) ?? editionYear(ref?.ref) ?? yearAt(Date.now())
}

export function sectionForRef(ref: Ref | undefined): string {
  if (ref?.stationType === 'wve') return normalizeSection(ref.section)
  if (ref?.stationType === 'mobile') return normalizeRegion(ref.region)
  return ''
}

export function ourSection(operation: { refs?: unknown }): string {
  return sectionForRef(operationRef(operation))
}

export function receivedExchange(qso: { refs?: unknown }): string {
  return text(qsoRef(qso)?.theirSection).toUpperCase()
}

export function sentSection(qso: { refs?: unknown }, operation: { refs?: unknown }): string {
  const saved = qsoRef(qso)?.ourSection
  return typeof saved === 'string' ? saved : ourSection(operation)
}
