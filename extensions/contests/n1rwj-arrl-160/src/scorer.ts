// SPDX-License-Identifier: MPL-2.0
import type { ContestScorer, QsoScoreVerdict } from '@ham2k/extension-sdk'
import {
  contestArithmetic,
  contestScorer,
  contestSummary,
  modesMatchForDupe,
} from '@ham2k/extension-sdk'
import { baseCall, isCallsign, normalizeCall } from '../../../../packages/n1mm/src/callsign.ts'
import { historySection } from './history.ts'
import {
  asObject,
  BAND,
  contestWindow,
  MODE,
  operationRef,
  operationYear,
  RECEIVED_CONTROL,
  receivedExchange,
  TYPE,
  text,
} from './model.ts'
import { classifyStation, normalizeRegion, normalizeSection, stationTypeForCall } from './rules.ts'

type Scoresheet = {
  worked: Record<string, true>
  multipliers: Record<string, true>
  qsos: number
  points: number
}

const score160: ContestScorer<Scoresheet> = {
  startScoresheet() {
    return { worked: {}, multipliers: {}, qsos: 0, points: 0 }
  },

  scoreQso({ scoresheet, qso, operation }) {
    const result = (score: QsoScoreVerdict) => ({ scoresheet, score })
    const call = normalizeCall(text(asObject(qso.their).call))
    if (!isCallsign(call) || qso.deleted || qso.band === 'event') return result({ value: 0 })
    if (typeof qso.mode !== 'string' || !modesMatchForDupe(qso.mode, MODE))
      return result({ value: 0, alerts: ['invalidMode'] })
    if (qso.band !== BAND) return result({ value: 0, alerts: ['invalidBand'] })
    const { startMillis, endMillis } = contestWindow(operationYear(operation))
    if (
      typeof qso.startAtMillis === 'number' &&
      (qso.startAtMillis < startMillis || qso.startAtMillis >= endMillis)
    )
      return result({ value: 0, alerts: ['Outside contest period'] })

    const station = operationRef(operation)?.stationType
    const ourType =
      station === 'wve' || station === 'dx' || station === 'mobile'
        ? station
        : stationTypeForCall(text(operation.stationCall))
    const exchange = receivedExchange(qso)
    const { type: theirType, dxccCode } = classifyStation(call, exchange)
    if (ourType !== 'wve' && theirType !== 'wve')
      return result({ value: 0, alerts: ['invalidCategory'] })

    // ARRL's COND.2.1 treats calls with modifiers as the same call sign.
    const identity = baseCall(call)
    if (scoresheet.worked[identity]) return result({ value: 0, dupe: true, alerts: ['duplicate'] })

    const section = theirType === 'wve' ? normalizeSection(exchange) : ''
    const region = theirType === 'mobile' ? normalizeRegion(exchange) : ''
    if (theirType !== 'dx' && !section && !region) {
      if (exchange) return result({ value: 0, dupe: false, alerts: ['invalidExchange'] })

      const likelySection = theirType === 'wve' ? historySection(call) : ''
      const newSection = likelySection && !scoresheet.multipliers[`section:${likelySection}`]
      return result({
        value: 0,
        dupe: false,
        alerts: ['missingExchange'],
        incomplete: [RECEIVED_CONTROL],
        ...(newSection ? { notices: ['newMult'], inferredNewSection: true } : {}),
      })
    }

    // §5 gives 2 points for a worked W/VE section and 5 for a worked DX
    // station. Outside-W/VE mobiles are contact credit only (OPRG.5.1).
    const points = theirType === 'wve' ? 2 : 5
    const mult = section
      ? `section:${section}`
      : theirType === 'dx' && dxccCode
        ? `dxcc:${dxccCode}`
        : ''
    const notices = mult && !scoresheet.multipliers[mult] ? ['newMult'] : []
    scoresheet.worked[identity] = true
    scoresheet.points += points
    scoresheet.qsos++
    if (mult) scoresheet.multipliers[mult] = true
    return result({ value: points, band: BAND, dupe: false, notices })
  },

  summarizeScore({ scoresheet, scope }, ctx) {
    const { qsos, points } = scoresheet
    const multipliers = Object.keys(scoresheet.multipliers)
    const mults = multipliers.length
    const sections = multipliers.filter((key) => key.startsWith('section:')).length
    return contestSummary(
      {
        key: TYPE,
        scope,
        title: 'ARRL 160 Meter',
        icon: 'radio-tower',
        total: points * mults,
        arithmetic: contestArithmetic({ qsos, points, mults }, ctx),
        detail: `Sections: ${sections} · DXCC entities: ${mults - sections}`,
        extra: { qsos, points, mults },
      },
      ctx,
    )
  },
}

const scoring = contestScorer(score160, { scope: { refTypes: [TYPE] } })

export const scorer = {
  ...scoring,
  async scoreQsos(...args: Parameters<typeof scoring.scoreQsos>) {
    const result = await scoring.scoreQsos(...args)
    // Section predictions belong to Spots and the live entry, never the saved log.
    for (const verdict of Object.values(result.qsoScores)) {
      if (!verdict.inferredNewSection) continue
      delete verdict.inferredNewSection
      const notices = verdict.notices?.filter((notice) => notice !== 'newMult') ?? []
      if (notices.length) verdict.notices = notices
      else delete verdict.notices
    }
    return result
  },
}
