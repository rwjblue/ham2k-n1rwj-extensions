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

function number(value: JSONValue | undefined): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value.trim())) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
}

function hasContestRef(refs: JSONValue | undefined): boolean {
  if (!Array.isArray(refs)) return false
  return refs.some((value) => {
    const ref = record(value)
    // SKCC Companion also covers everyday contacts, so the host classifies
    // the extension as an activity. Its WES and SKS editions are sprints.
    return (
      ref.contest === true ||
      (ref.type === 'skcc' && typeof ref.ref === 'string' && /^(wes|sks):/.test(ref.ref))
    )
  })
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
  if (listed.length === OPERATION_LIMIT)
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
        const power = number(qso.power ?? our.power)
        if (power === undefined || power <= 0 || power > 5) continue
        const recordedOperator = our.operatorCall || qso.operatorCall || our.call || op.stationCall
        if (operatorIdentity(recordedOperator) !== operator) continue
        const call = callText(record(qso.their).call)
        if (
          [call, callText(our.call)].some((entry) => /(?:^|\/)(?:T|TEST)(?:$|\/)/.test(entry)) ||
          !call
        )
          continue
        if (hasContestRef(op.refs) || hasContestRef(qso.refs)) {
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
