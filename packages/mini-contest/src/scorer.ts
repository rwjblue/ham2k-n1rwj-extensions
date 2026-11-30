// Copyright ©️ 2026 Sebastian Delmont <sd@ham2k.com>
// SPDX-License-Identifier: MPL-2.0
// The accumulation structure follows the Ham2K CWT/NAQP scorers.
import type { ContestScorer, QsoScoreVerdict } from '@ham2k/extension-sdk'
import {
  annotateCallAgainstCountryFile,
  contestArithmetic,
  contestSummary,
} from '@ham2k/extension-sdk'
import { isCallsign, normalizeCall } from '../../n1mm/src/callsign.ts'
import {
  canonicalLocation,
  hasLocation,
  hasSerial,
  LOCATIONS,
  received,
  validLocation,
  validSerial,
} from './exchange.ts'
import { type ContestConfig, contestMode, object, type Qson, refOf, text } from './model.ts'
import { sessionFor, sessionLabel } from './schedule.ts'

// Ham2K localizes its built-in scoring keys and displays unknown strings
// verbatim (app/lib/tools/scoring_labels.dart). The SDK has no custom label
// registration, so extension-only alerts must already be readable text.
const OUTSIDE_SESSION = 'Outside selected session'
const UNKNOWN_MULTIPLIER = 'Unknown DXCC multiplier'

export type Scoresheet = {
  worked: Record<string, string[]>
  multipliers: Record<string, true>
  bands: Record<string, number>
  points: number
}
export function sstMultiplier(qso: Qson, value: string): string | undefined {
  if (value !== 'DX')
    return LOCATIONS.includes(value) ? `location:${canonicalLocation(value)}` : undefined
  const their = object(qso.their)
  const guess = object(their.guess)
  const code =
    their.dxccCode ?? guess.dxccCode ?? annotateCallAgainstCountryFile(text(their.call)).dxccCode
  // 291 = contiguous United States, 1 = Canada. Both send subdivisions.
  return typeof code === 'number' && code > 0 && code !== 291 && code !== 1
    ? `dxcc:${code}`
    : undefined
}
export function createScorer(config: ContestConfig): ContestScorer<Scoresheet> {
  return {
    startScoresheet() {
      return { worked: {}, multipliers: {}, bands: {}, points: 0 }
    },
    scoreQso({ scoresheet, qso, operation }) {
      const call = normalizeCall(text(object(qso.their).call))
      if (!isCallsign(call) || qso.deleted || qso.band === 'event')
        return { scoresheet, score: { value: 0 } }
      const exchange = received(config, qso)
      // A suggested MST name can advance ESM. Every contact needs a received
      // serial, even when it would score zero.
      const needsMstSerial = config.type === 'mst' && !exchange.value
      const result = (score: QsoScoreVerdict) => ({
        scoresheet,
        score: needsMstSerial ? { ...score, incomplete: ['n1rwj-mst/theirSerial'] } : score,
      })
      if (contestMode(text(qso.mode)) !== config.mode)
        return result({ value: 0, alerts: ['invalidMode'] })
      const band = text(qso.band)
      if (!config.bands.includes(band)) return result({ value: 0, alerts: ['invalidBand'] })
      const session = sessionFor(config, text(refOf(operation, config.type)?.ref))
      if (
        session &&
        typeof qso.startAtMillis === 'number' &&
        (qso.startAtMillis < session.startMillis || qso.startAtMillis >= session.endMillis)
      ) {
        return result({ value: 0, alerts: [OUTSIDE_SESSION] })
      }
      const ineligible = config.ineligibleReason?.(qso, operation)
      if (ineligible) return result({ value: 0, alerts: [ineligible] })
      const worked = scoresheet.worked[call]
      if (worked?.includes(band)) return result({ value: 0, dupe: true, alerts: ['duplicate'] })
      const qth = exchange.location ?? exchange.value
      const locationMult =
        typeof config.multiplier === 'function'
          ? config.multiplier(qso, qth)
          : config.multiplier === 'sst-location'
            ? sstMultiplier(qso, qth)
            : undefined
      const mult =
        config.multiplier === 'callsign'
          ? call
          : locationMult
            ? `${band}|${locationMult}`
            : undefined
      const notices: string[] = []
      if (mult && !scoresheet.multipliers[mult]) notices.push('newMult')
      if (mult) scoresheet.multipliers[mult] = true
      if (worked) worked.push(band)
      else scoresheet.worked[call] = [band]
      if (worked) notices.push('newBand')
      scoresheet.points++
      scoresheet.bands[band] = (scoresheet.bands[band] ?? 0) + 1
      const score: QsoScoreVerdict = { value: 1, dupe: false, band, notices }
      if (!exchange.name || !exchange.value || (hasLocation(config) && !qth))
        score.alerts = ['missingExchange']
      else if (
        (hasSerial(config) && !validSerial(exchange.value)) ||
        (hasLocation(config) && !validLocation(config, qth))
      )
        score.alerts = ['invalidExchange']
      else if (config.multiplier === 'sst-location' && exchange.value === 'DX' && !mult)
        score.alerts = [UNKNOWN_MULTIPLIER]
      return result(score)
    },
    summarizeScore({ scoresheet, scope, ref, operation }, ctx) {
      const points = scoresheet.points
      const mults = Object.keys(scoresheet.multipliers).length
      const session = sessionFor(config, text((ref ?? refOf(operation, config.type))?.ref))
      return contestSummary(
        {
          key: config.type,
          scope,
          icon: 'clock-fast',
          title: session ? sessionLabel(config, session) : config.shortName,
          total: points * mults,
          arithmetic: contestArithmetic({ qsos: points, points, mults }, ctx),
          detail: config.bands
            .map((band) => {
              const qsos = `**${band}**: ${scoresheet.bands[band] ?? 0} QSOs`
              if (typeof config.multiplier !== 'function') return qsos
              const count = Object.keys(scoresheet.multipliers).filter((key) =>
                key.startsWith(`${band}|`),
              ).length
              return `${qsos}, ${count} mult${count === 1 ? '' : 's'}`
            })
            .join('\n'),
          extra: { points, qsos: points, mults },
        },
        ctx,
      )
    },
  }
}
