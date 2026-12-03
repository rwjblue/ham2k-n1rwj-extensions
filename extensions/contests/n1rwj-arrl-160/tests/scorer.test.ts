import type { JSONValue } from '@ham2k/extension-sdk'
import { describe, expect, it, onTestFinished } from 'vitest'
import { HISTORY_URL, historyFile } from '../src/history.ts'
import { RECEIVED_CONTROL, TYPE } from '../src/model.ts'
import {
  normalizeRegion,
  normalizeSection,
  normalizeTheirSection,
  SECTIONS,
  stationTypeForCall,
} from '../src/rules.ts'
import { scorer } from '../src/scorer.ts'

const START = Date.parse('2026-12-04T22:00:00Z')
const END = Date.parse('2026-12-06T16:00:00Z')
const ctx = { online: false }
type Qso = Record<string, JSONValue>

function contact(call: string, theirSection = '', overrides: Qso = {}): Qso {
  return {
    uuid: call,
    their: { call },
    band: '160m',
    mode: 'CW',
    startAtMillis: START,
    refs: [{ type: TYPE, theirSection }],
    ...overrides,
  }
}

function operation(stationCall = 'N1RWJ', stationType = 'wve'): Record<string, JSONValue> {
  return { stationCall, refs: [{ type: TYPE, year: 2026, stationType }] }
}

describe('ARRL 160 exchange and station rules', () => {
  it('recognizes the current 85 ARRL/RAC sections and three ITU regions', () => {
    expect(new Set(SECTIONS.map(({ code }) => code)).size).toBe(85)
    expect(normalizeSection(' one ')).toBe('ONE')
    expect(normalizeSection('ter')).toBe('TER')
    expect(normalizeSection('YT')).toBe('')
    expect(normalizeSection('constructor')).toBe('')
    expect(normalizeRegion('R3')).toBe('3')
    expect(normalizeRegion('ITU 2')).toBe('2')
    expect(normalizeRegion(1)).toBe('1')
    expect(normalizeRegion('4')).toBe('')
    expect(normalizeTheirSection('EMA')).toBe('EMA')
    expect(normalizeTheirSection('R1')).toBe('1')
  })

  it('includes domestic territories and follows the operating prefix', () => {
    for (const call of [
      'N1RWJ',
      'VE3ABC',
      'VY1AAA',
      'KL7AA',
      'AH6ABC',
      'KH0AB',
      'KH7K',
      'KH9AB',
      'KP1AB',
      'KP2AB',
      'KP4AB',
      'KP5AB',
      'VE7/W1AW',
      'F5ABC/W1',
    ]) {
      expect(stationTypeForCall(call), call).toBe('wve')
    }
    for (const call of ['CY0S', 'CY9C', '4U1UN', 'VP9/W1AW', 'EA8/W1AW', 'F5ABC/P']) {
      expect(stationTypeForCall(call), call).toBe('dx')
    }
  })

  it('distinguishes maritime and out-of-area aeronautical mobile from domestic aircraft', () => {
    expect(stationTypeForCall('N1ABC/MM')).toBe('mobile')
    expect(stationTypeForCall('F5ABC/AM')).toBe('mobile')
    expect(stationTypeForCall('N1ABC/AM', 'RI')).toBe('wve')
    expect(stationTypeForCall('N1ABC/AM', 'R2')).toBe('mobile')
  })
})

describe('ARRL 160 scoring', () => {
  it('scores W/VE sections and DXCC entities once, and mobiles for contact credit only', async () => {
    const qsos = [
      contact('W1AW', 'CT'),
      contact('W1BB', 'CT'),
      contact('KL7AA', 'AK'),
      contact('KH6AA', 'PAC'),
      contact('KH9AA', 'PAC'),
      contact('F5ABC'),
      contact('F6ABC'),
      contact('CY0S'),
      contact('K1ABC/MM', 'R2'),
      contact('N1ABC/AM', '2'),
      contact('F5ABC/P', '', { startAtMillis: START + 24 * 3600_000 }),
    ]
    const { operationSummary, qsoScores } = await scorer.scoreQsos(
      { operation: operation(), qsos },
      ctx,
    )
    expect(operationSummary[TYPE]).toMatchObject({ qsos: 10, points: 35, mults: 5, total: 175 })
    expect(qsoScores.W1AW).toMatchObject({ value: 2, dupe: false, notices: ['newMult'] })
    expect(qsoScores.W1BB?.notices).toEqual([])
    expect(qsoScores.F5ABC).toMatchObject({ value: 5, notices: ['newMult'] })
    expect(qsoScores['K1ABC/MM']).toMatchObject({ value: 5, notices: [] })
    expect(qsoScores['F5ABC/P']).toMatchObject({ value: 0, dupe: true, alerts: ['duplicate'] })
  })

  it('lets DX work W/VE and awards two points and section credit per qualifying QSO', async () => {
    const qsos = [
      contact('W1AW', 'CT'),
      contact('VE7ABC', 'BC'),
      contact('KH6ABC', 'PAC'),
      contact('G3ABC'),
      contact('N1ABC/MM', '2'),
    ]
    const dxOperation = operation('DL1ABC', 'dx')
    const result = await scorer.scoreQsos({ operation: dxOperation, qsos }, ctx)
    expect(result.operationSummary[TYPE]).toMatchObject({ qsos: 3, points: 6, mults: 3, total: 18 })
    expect(result.qsoScores.G3ABC?.alerts).toEqual(['invalidCategory'])
    expect(result.qsoScores['N1ABC/MM']?.alerts).toEqual(['invalidCategory'])
  })

  it('checks band, mode and both UTC boundaries and skips deleted QSOs', async () => {
    const qsos = [
      contact('W1AA', 'CT', { startAtMillis: START - 1 }),
      contact('W1AB', 'CT'),
      contact('W1AC', 'CT', { startAtMillis: END - 1 }),
      contact('W1AD', 'CT', { startAtMillis: END }),
      contact('W1AE', 'CT', { mode: 'USB' }),
      contact('W1AF', 'CT', { band: '80m' }),
      contact('W1AG', 'CT', { deleted: true }),
    ]
    const result = await scorer.scoreQsos({ operation: operation(), qsos }, ctx)
    expect(result.operationSummary[TYPE]).toMatchObject({ qsos: 2, points: 4, mults: 1, total: 4 })
    expect(result.qsoScores.W1AA?.alerts).toEqual(['Outside contest period'])
    expect(result.qsoScores.W1AD?.alerts).toEqual(['Outside contest period'])
    expect(result.qsoScores.W1AE?.alerts).toEqual(['invalidMode'])
    expect(result.qsoScores.W1AF?.alerts).toEqual(['invalidBand'])
    expect(result.qsoScores.W1AG?.value).toBe(0)
  })

  it('requires a copied domestic section or mobile region in the live entry only', async () => {
    const live = (qso: Qso) => scorer.scoreQso?.({ operation: operation(), qso }, ctx)
    expect(await live(contact('W1AW'))).toMatchObject({
      alerts: ['missingExchange'],
      incomplete: [RECEIVED_CONTROL],
    })
    expect(await live(contact('W1AW', 'XX'))).toMatchObject({ alerts: ['invalidExchange'] })
    expect(await live(contact('DL1AA'))).toMatchObject({ alerts: [], notices: ['newMult'] })
    expect(await live(contact('W1AW/MM'))).toMatchObject({
      alerts: ['missingExchange'],
      incomplete: [RECEIVED_CONTROL],
    })
    expect(await live(contact('W1AW/MM', 'R2'))).toMatchObject({ alerts: [], notices: [] })

    const missing = contact('W1AW')
    const fixed = contact('W1AW', 'CT', { uuid: 'replacement', startAtMillis: START + 1 })
    const result = await scorer.scoreQsos({ operation: operation(), qsos: [missing, fixed] }, ctx)
    expect(result.qsoScores.W1AW).toMatchObject({ value: 0, alerts: ['missingExchange'] })
    expect(result.qsoScores.W1AW?.incomplete).toBeUndefined()
    expect(result.qsoScores.replacement?.value).toBe(2)
  })

  it('marks likely new sections in Spots without scoring the guessed exchange', async () => {
    onTestFinished(() => historyFile.onRemoveRawData?.())
    const body = [
      '# ARRL-160M',
      '!!Order!!,Call,Exch1,UserText',
      'W1AW,ME,',
      'W1BB,CT,',
      'K9AB,WI,',
      'VE3AA,GTA,',
    ].join('\n')
    const data = await historyFile.rawToJSONData?.({ body, url: HISTORY_URL, options: {} })
    await historyFile.onLoadRawData?.(data)

    const contest = { ...operation(), uuid: 'arrl-160-operation' }
    const worked = contact('W1AW', 'CT')
    const liveCtx = { ...ctx, getQsos: async () => [worked] }
    const candidates = ['W1AW', 'W1BB', 'K9AB', 'K9AB/P', 'VE3AA', 'ON4UN'].map((call) => ({
      key: call,
      qso: contact(call, '', { refs: [{ type: 'rbn', ref: call }] }),
    }))
    const spots = await scorer.scoreCandidates?.({ operation: contest, candidates }, liveCtx)
    expect(spots?.W1AW).toMatchObject({ dupe: true, notices: [] })
    expect(spots?.W1BB).toMatchObject({ dupe: false, notices: [] })
    expect(spots?.K9AB).toMatchObject({ dupe: false, notices: ['newMult'] })
    expect(spots?.['K9AB/P']).toMatchObject({ notices: [] })
    expect(spots?.VE3AA).toMatchObject({ notices: [] })
    expect(spots?.ON4UN).toMatchObject({ notices: ['newMult'] })

    const live = (theirSection?: string) =>
      scorer.scoreQso?.({ operation: contest, qso: contact('K9AB', theirSection) }, liveCtx)
    expect(await live()).toMatchObject({
      notices: ['newMult'],
      alerts: ['missingExchange'],
      incomplete: [RECEIVED_CONTROL],
    })
    expect(await live('XX')).toMatchObject({ notices: [], alerts: ['invalidExchange'] })
    expect(await live('CT')).toMatchObject({ notices: [], alerts: [] })

    const missing = contact('K9AB')
    const result = await scorer.scoreQsos({ operation: contest, qsos: [worked, missing] }, ctx)
    expect(result.qsoScores.K9AB).toMatchObject({ value: 0, alerts: ['missingExchange'] })
    expect(result.qsoScores.K9AB).not.toHaveProperty('inferredNewSection')
    expect(result.qsoScores.K9AB).not.toHaveProperty('notices')
    expect(result.operationSummary[TYPE]).toMatchObject({ qsos: 1, points: 2, mults: 1, total: 2 })
  })
})
