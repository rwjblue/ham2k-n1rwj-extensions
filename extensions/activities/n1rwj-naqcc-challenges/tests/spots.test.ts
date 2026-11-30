// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { BoardSpot, GetSpotsOptions, ObserveArgs, SpotMark } from '@ham2k/extension-sdk'
import { expect, it, vi } from 'vitest'
import { type ChallengePrediction, createChallengePredictor } from '../src/prediction.ts'
import { createChallengeSpotObserver, shouldRefreshChallengeSpots } from '../src/spots.ts'

const now = Date.UTC(2026, 10, 30, 20, 0)

function args(...reasons: string[]): ObserveArgs {
  return {
    assistantKey: 'naqcc',
    operation: { operatorCall: 'N0DEV', stationCall: 'N0DEV, W1OWN' },
    qsoCount: 0,
    config: {},
    reasons,
    clock: { nowMillis: now, realNowMillis: now + 86_400_000 },
  }
}

function spot(call: string, overrides: Partial<BoardSpot> = {}): BoardSpot {
  return {
    id: call,
    their: { call },
    mode: 'CW',
    spot: { source: 'cluster', timeInMillis: now },
    ...overrides,
  }
}

function bridge(initialSpots: BoardSpot[]) {
  const marks = new Map<string, SpotMark>()
  const getSpots = vi.fn<(options?: GetSpotsOptions) => Promise<BoardSpot[]>>()
  getSpots.mockResolvedValue(initialSpots)
  const host = {
    mark: vi.fn(async (ids: string | string[], mark: SpotMark) => {
      for (const id of [ids].flat()) marks.set(id, mark)
    }),
    unmark: vi.fn(async (ids?: string | string[]) => {
      for (const id of ids ? [ids].flat() : marks.keys()) marks.delete(id)
    }),
  }
  return { marks, host, getSpots, observe: createChallengeSpotObserver(host) }
}

function prediction(character: string, count: number, phraseGain = 0): ChallengePrediction {
  return {
    characters: [{ character, count }],
    completedPhrases: [],
    completedPhraseGain: phraseGain,
  }
}

it.each(['open', 'config', 'operation', 'spots', 'qsoLogged', 'tick'])(
  'refreshes Spots for %s even alongside draft triggers',
  (reason) => expect(shouldRefreshChallengeSpots(args('qso', reason))).toBe(true),
)

it('skips Spots work for ordinary draft and lookup changes', () => {
  expect(shouldRefreshChallengeSpots(args('qso', 'lookup'))).toBe(false)
})

it('marks actual character gains and filters spots the operator could use as direct CW contacts', async () => {
  const { getSpots, marks, observe } = bridge([
    spot('K1TTX', { mode: 'cw', ids: ['rbn-id', 'cluster-id', 'rbn-id'] }),
    spot('K1YYY', { spot: { source: 'cluster', timeInMillis: now - 15 * 60_000 } }),
    spot('W2ZZZ'),
    spot('K1TTB', { spot: { source: 'cluster', timeInMillis: now - 15 * 60_000 - 1 } }),
    spot('K1TTD', { mode: 'FT8' }),
    spot('K1TTR', { mode: 'CW-R' }),
    spot('K1TTL', { hookKey: 'local' }),
    spot('K1TTC', { refs: [{ type: 'skcc', ref: 'skse:2026-11' }] }),
    spot('K1TTP', { spot: { source: 'local', timeInMillis: now } }),
    spot('K1TTM,K1YYY'),
    spot('K1TTU/T'),
    spot('K1TTP?'),
    spot('K1TTI', { id: undefined }),
    spot('N0DEV/P'),
    spot('W1OWN/QRP'),
    spot('K1TTN', { annotations: { worked: false, isSelf: true, notices: [] } }),
    spot('K1TTY', { display: { hidden: true, icon: 'alphabetical' } }),
  ])
  const forecast = createChallengePredictor(['TTX', 'YYYYYYY', 'DEOWN'], ['W2ZZZ'])
  await observe(args('spots'), { getSpots }, forecast)

  expect(getSpots).toHaveBeenCalledWith({
    filter: 'user',
    mode: 'CW',
    maxAgeMinutes: 15,
    annotate: false,
  })
  expect(Object.fromEntries(marks)).toEqual({
    'cluster-id': { note: 'NAQCC · T×2, X×1', boost: 5 },
    'rbn-id': { note: 'NAQCC · T×2, X×1', boost: 5 },
    K1YYY: { note: 'NAQCC · Y×6', boost: 4 },
  })
})

it('orders Picks by net phrase gain, earned characters, newest report, call and report ID', async () => {
  const { getSpots, marks, observe } = bridge([
    spot('K1OLD', { spot: { source: 'cluster', timeInMillis: now - 60_000 } }),
    spot('K1TTF'),
    spot('K1ZZZ'),
    spot('K1ABC', { id: 'z-report' }),
    spot('K1TTT'),
    spot('K1ABC', { id: 'a-report' }),
    spot('K1TTF', { id: 'K1TTF' }),
    spot('K1NNN'),
  ])
  const forecast = (call: string): ChallengePrediction => {
    if (call === 'K1TTT') return prediction('T', 1, 1)
    if (call === 'K1TTF') return prediction('T', 2)
    if (call === 'K1NNN')
      return { ...prediction('N', 3), completedPhrases: ['Already balanced by another phrase'] }
    return prediction('Y', 2)
  }
  await observe(args('spots'), { getSpots }, forecast)

  expect(Object.fromEntries(marks)).toEqual({
    K1TTT: { note: 'NAQCC · T×1', boost: 5 },
    K1NNN: { note: 'NAQCC · N×3', boost: 4 },
    'a-report': { note: 'NAQCC · Y×2', boost: 3 },
    'z-report': { note: 'NAQCC · Y×2', boost: 0 },
    K1TTF: { note: 'NAQCC · T×2', boost: 2 },
    K1ZZZ: { note: 'NAQCC · Y×2', boost: 1 },
    K1OLD: { note: 'NAQCC · Y×2', boost: 0 },
  })
})

it('limits annotation traffic and puts at most five distinct stations in Picks', async () => {
  const reports = Array.from({ length: 30 }, (_, index) =>
    spot(`K${index % 10}${String.fromCharCode(65 + Math.floor(index / 10))}YZ`),
  )
  const { getSpots, host, marks, observe } = bridge(reports)
  await observe(args('spots'), { getSpots }, () => prediction('Y', 1))

  expect(marks.size).toBe(24)
  expect([...marks.values()].filter(({ boost }) => boost && boost > 0)).toHaveLength(5)
  expect(host.mark).toHaveBeenCalledTimes(6)
})

it('diffs mark-induced refreshes, takes back expired and newly unhelpful marks, and clears without a predictor', async () => {
  const { getSpots, host, marks, observe } = bridge([spot('K1TTT'), spot('K1YYY')])
  const forecast = createChallengePredictor(['TTX', 'YYYY'], [])
  await observe(args('spots'), { getSpots }, forecast)
  expect(marks.size).toBe(2)
  host.mark.mockClear()
  await observe(args('spots'), { getSpots }, forecast)
  expect(host.mark).not.toHaveBeenCalled()
  expect(host.unmark).not.toHaveBeenCalled()

  await observe(
    args('qsoLogged'),
    { getSpots },
    createChallengePredictor(['TTX', 'YYYY'], ['K1TTT']),
  )
  expect([...marks.keys()]).toEqual(['K1YYY'])
  expect(host.unmark).toHaveBeenLastCalledWith(['K1TTT'])

  await observe(
    { ...args('tick'), clock: { nowMillis: now + 16 * 60_000, realNowMillis: now } },
    { getSpots },
    forecast,
  )
  expect(marks.size).toBe(0)
  expect(host.unmark).toHaveBeenLastCalledWith(['K1YYY'])

  await observe(args('spots'), { getSpots }, forecast)
  getSpots.mockClear()
  await observe(args('operation'), { getSpots })
  expect(getSpots).not.toHaveBeenCalled()
  expect(marks.size).toBe(0)
})

it('restores host-cleared marks when the assistant is enabled again', async () => {
  const { getSpots, host, marks, observe } = bridge([spot('K1TTT')])
  const forecast = () => prediction('T', 2)
  await observe(args('open'), { getSpots }, forecast)
  marks.clear()
  await observe(args('open'), { getSpots }, forecast)
  expect(marks.has('K1TTT')).toBe(true)
  expect(host.mark).toHaveBeenCalledTimes(2)
})

it('keeps successful writes and retries failed writes on the next reconciliation', async () => {
  const { getSpots, host, marks, observe } = bridge([spot('K1TTT'), spot('K1YYY')])
  const forecast = () => prediction('T', 2)
  host.mark.mockRejectedValueOnce(new Error('temporary mark failure'))
  await expect(observe(args('spots'), { getSpots }, forecast)).rejects.toThrow(
    'temporary mark failure',
  )
  expect([...marks.keys()]).toEqual(['K1YYY'])
  host.mark.mockClear()
  await observe(args('spots'), { getSpots }, forecast)
  expect(host.mark).toHaveBeenCalledExactlyOnceWith(['K1TTT'], { note: 'NAQCC · T×2', boost: 5 })
})
