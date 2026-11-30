// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { HookContext, JSONValue, OperationSummary } from '@ham2k/extension-sdk'
import { parseCallsign } from '@ham2k/lib-callsigns'
import type { AlphabetChallenge } from './challenges.ts'

type Row = Record<string, JSONValue>

export interface LogReview {
  calls: string[]
  operationCount: number
  contestCount: number
  coverageNotes: string[]
}

const OPERATION_LIMIT = 500
const OPERATIONS_PER_BATCH = 12
const HISTORY_TTL = 60_000

function record(value: JSONValue | undefined): Row {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

export function callText(value: unknown): string {
  const call = typeof value === 'string' ? value.trim().toUpperCase() : ''
  return /^(?=[A-Z0-9/]*[A-Z])(?=[A-Z0-9/]*[0-9])[A-Z0-9]+(?:\/[A-Z0-9]+)*$/.test(call) ? call : ''
}

export function operatorIdentity(value: unknown): string {
  const call = callText(value)
  return call ? (parseCallsign(call).baseCall ?? call).toUpperCase() : ''
}

function number(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value.trim())) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
}

export function hasRequiredPower(value: unknown): boolean {
  const power = number(value)
  return power !== undefined && power > 0 && power <= 5
}

function isCompetitiveSkccEdition(value: JSONValue | undefined): boolean {
  return typeof value === 'string' && /^(wes|sks|skse|sksa|qso-party):/.test(value)
}

export function hasContestRef(refs: unknown): boolean {
  if (!Array.isArray(refs)) return false
  return refs.some((value) => {
    const ref = record(value)
    // SKCC Companion covers everyday contacts and contests under the same
    // ref type. Only the competitive editions count as contest evidence.
    return (
      ref.contest === true ||
      (ref.type === 'skcc' &&
        [ref.ref, ref.event, record(ref.our).event].some(isCompetitiveSkccEdition))
    )
  })
}

export function isContestQso(qso: Row): boolean {
  // SKCC snapshots each side's edition on save. Its ADIF hook restores
  // those editions on the SKCC contact ref instead.
  return (
    hasContestRef(qso.refs) ||
    [qso.our, qso.their].some((side) => isCompetitiveSkccEdition(record(record(side).skcc).event))
  )
}

export function isTestCall(call: string): boolean {
  return /(?:^|\/)(?:T|TEST)(?:$|\/)/i.test(call.trim())
}

export function operationAllowsChallengeGuidance(operation: Row): boolean {
  return (
    operation.assistance !== false &&
    ![operation.operatorCall, ...String(operation.stationCall ?? '').split(',')].some(
      (call) => typeof call === 'string' && isTestCall(call),
    ) &&
    !hasContestRef(operation.refs) &&
    !(
      Array.isArray(operation.refs) &&
      operation.refs.some((value) => record(value).assistance === false)
    )
  )
}

function overlaps(op: OperationSummary, { start, end }: AlphabetChallenge): boolean {
  return (
    op.qsoCount > 0 &&
    (op.startAtMillisMin === null || op.startAtMillisMin < end) &&
    (op.startAtMillisMax === null || op.startAtMillisMax >= start)
  )
}

export async function readChallengeLog(
  ctx: Pick<HookContext, 'listOperations' | 'getQsos'>,
  challenge: AlphabetChallenge,
  operator: string,
  realNow = Date.now,
): Promise<LogReview> {
  const result: LogReview = {
    calls: [],
    operationCount: 0,
    contestCount: 0,
    coverageNotes: [],
  }
  if (!ctx.listOperations || !ctx.getQsos) {
    result.coverageNotes.push('Cross-operation log access is unavailable in this HaLo build.')
    return result
  }

  const started = realNow()
  const getQsos = ctx.getQsos
  const listed = await ctx.listOperations({ limit: OPERATION_LIMIT }).catch(() => null)
  if (!listed) {
    result.coverageNotes.push('HaLo could not list operations. Refresh the log to retry.')
    return result
  }
  // HaLo orders operators' logs by their newest QSO, with creation time as
  // the fallback for empty operations. A known tail older than this month
  // establishes that the limit can't hide a QSO in the challenge window.
  const oldest = listed[listed.length - 1]?.startAtMillisMax
  if (listed.length === OPERATION_LIMIT && (oldest == null || oldest >= challenge.start))
    result.coverageNotes.push('HaLo returned its 500-operation limit. More logs may exist.')
  const relevant = listed.filter((op) => overlaps(op, challenge))
  let unavailable = 0
  for (let offset = 0; offset < relevant.length; offset += OPERATIONS_PER_BATCH) {
    // Leave time for the hook to return a partial result under HaLo's panel deadline.
    if (realNow() - started >= 2_500) {
      unavailable += relevant.length - offset
      break
    }
    const batch = relevant.slice(offset, offset + OPERATIONS_PER_BATCH)
    const rowsByOperation = await Promise.all(batch.map((op) => getQsos(op.uuid).catch(() => null)))
    for (const [index, op] of batch.entries()) {
      const rows = rowsByOperation[index]
      if (rows === null) {
        unavailable++
        continue
      }
      result.operationCount++
      for (const qso of rows) {
        if (
          qso.deleted === true ||
          qso.band === 'event' ||
          typeof qso.mode !== 'string' ||
          qso.mode.toUpperCase() !== 'CW'
        )
          continue
        const at = number(qso.startAtMillis)
        if (at === undefined || at < challenge.start || at >= challenge.end) continue
        const our = record(qso.our)
        if (!hasRequiredPower(qso.power ?? our.power)) continue
        const recordedOperator = our.operatorCall || qso.operatorCall || our.call || op.stationCall
        if (operatorIdentity(recordedOperator) !== operator) continue
        const call = callText(record(qso.their).call)
        if (!call || isTestCall(call) || isTestCall(callText(our.call))) continue
        if (hasContestRef(op.refs) || isContestQso(qso)) {
          result.contestCount++
          continue
        }
        result.calls.push(call)
      }
    }
  }
  if (unavailable)
    result.coverageNotes.push(
      `${unavailable} matching operation(s) could not be read. Refresh the log to retry.`,
    )
  return result
}

export function createChallengeHistory() {
  const cache = new Map<
    string,
    { at: number; loading: boolean; queued: boolean; reading: Promise<LogReview> }
  >()

  return {
    read(ctx: HookContext, challenge: AlphabetChallenge, operator: string, refresh = false) {
      const key = `${challenge.month}/${operator}`
      const now = Date.now()
      const previous = cache.get(key)
      if (
        previous &&
        (previous.queued || (!refresh && (previous.loading || now - previous.at < HISTORY_TTL)))
      )
        return previous.reading

      // A qsoLogged event needs a read begun after the edit. Let the old read
      // finish before starting one refresh shared by waiting panels and hints.
      const before = previous?.loading ? previous.reading.catch(() => undefined) : undefined
      const next = {
        at: now,
        loading: true,
        queued: !!before,
        reading: Promise.resolve(before)
          .then(() => {
            next.queued = false
            next.at = Date.now()
            return readChallengeLog(ctx, challenge, operator)
          })
          .finally(() => {
            next.loading = false
          }),
      }
      cache.delete(key)
      cache.set(key, next)
      const oldest = cache.keys().next().value
      if (cache.size > 8 && oldest !== undefined) cache.delete(oldest)
      return next.reading
    },
    clear() {
      cache.clear()
    },
  }
}
