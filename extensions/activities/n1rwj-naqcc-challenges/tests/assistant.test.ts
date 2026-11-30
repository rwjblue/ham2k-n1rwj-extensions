// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { ObserveArgs } from '@ham2k/extension-sdk'
import { describe, expect, it, vi } from 'vitest'
import { createChallengeFyiObserver, eligibleDraftCall } from '../src/assistant.ts'
import type { ChallengePredictor } from '../src/prediction.ts'

const nowMillis = Date.UTC(2026, 11, 12, 18)

function observeArgs(overrides: Partial<ObserveArgs['qso']> = {}): ObserveArgs {
  return {
    assistantKey: 'monthly-challenge',
    operation: { uuid: 'op1', stationCall: 'N1RWJ/P', operatorCall: 'N1RWJ' },
    qso: { their: { call: 'W1AW' }, mode: 'CW', power: 5, ...overrides },
    qsoCount: 0,
    config: {},
    reasons: ['qso'],
    clock: { nowMillis, realNowMillis: nowMillis },
  }
}

describe('NAQCC draft eligibility for useful-call hints', () => {
  it('uses the host-selected full callsign in a stacked entry', () => {
    const qso = { their: { call: 'K2MAL//W1AW' }, callField: { fullCall: 'w1aw' } }
    expect(eligibleDraftCall(observeArgs(qso))).toBe('W1AW')
    expect(
      eligibleDraftCall(observeArgs({ their: qso.their, callField: { fullCall: '' } })),
    ).toBeUndefined()
  })

  it.each([undefined, null, 0, -1, 5.01, '100', 'invalid'])('ignores draft power %s', (power) => {
    expect(eligibleDraftCall(observeArgs({ power }))).toBeUndefined()
  })

  it('only considers own power and accepts positive fractional watts in CW', () => {
    expect(eligibleDraftCall(observeArgs({ mode: 'cw', power: '.5' }))).toBe('W1AW')
    expect(eligibleDraftCall(observeArgs({ power: undefined, our: { power: 1.5 } }))).toBe('W1AW')
    expect(
      eligibleDraftCall(observeArgs({ power: undefined, their: { call: 'W1AW', power: 4 } })),
    ).toBeUndefined()
    expect(eligibleDraftCall(observeArgs({ power: 10, our: { power: 5 } }))).toBeUndefined()
  })

  it.each<NonNullable<ObserveArgs['qso']>>([
    { uuid: 'saved-qso' },
    { mode: 'SSB' },
    { band: 'event' },
    { refs: [{ type: 'skcc', ref: 'wes:202612' }] },
    { their: { call: 'N1RWJ' } },
    { their: { call: 'W1AW/T' } },
    { their: { call: 'W1A?' } },
    { our: { call: 'N1RWJ/TEST' } },
    { our: { operatorCall: 'K1GUEST' } },
    { startAtMillis: Date.UTC(2026, 10, 30, 23, 59) },
  ])('ignores ineligible draft %o', (qso) => {
    expect(eligibleDraftCall(observeArgs(qso))).toBeUndefined()
  })

  it('ignores a marked contest operation', () => {
    const args = observeArgs()
    args.operation.refs = [{ type: 'cwt', ref: '20261212', contest: true }]
    expect(eligibleDraftCall(args)).toBeUndefined()
  })
})

describe('NAQCC logging FYI', () => {
  it('speaks conditionally and clears when the next draft would not help', async () => {
    const fyi = { post: vi.fn(), clear: vi.fn() }
    const observe = createChallengeFyiObserver(fyi)
    const predict = vi.fn<ChallengePredictor>()
    predict.mockReturnValueOnce({
      characters: [{ character: 'W', count: 2 }],
      completedPhrases: ['TWO SILENT PERIODS'],
      completedPhraseGain: 1,
    })

    await observe(observeArgs(), predict)
    expect(predict).toHaveBeenNthCalledWith(1, 'W1AW')
    expect(fyi.post).toHaveBeenCalledWith({
      key: 'naqcc-draft',
      category: 'info',
      icon: 'alphabetical',
      text: 'NAQCC · W1AW could add W×2 and complete TWO SILENT PERIODS',
      expiresInSeconds: 30,
    })

    await observe(observeArgs({ their: { call: 'K2MAL' } }), predict)
    expect(fyi.clear).toHaveBeenCalledExactlyOnceWith('naqcc-draft')
    expect(fyi.post).toHaveBeenCalledTimes(1)
  })

  it('clears without a predictor and does not claim a different allocation as a gain', async () => {
    const fyi = { post: vi.fn(), clear: vi.fn() }
    const observe = createChallengeFyiObserver(fyi)
    const predict: ChallengePredictor = () => ({
      characters: [{ character: 'W', count: 2 }],
      completedPhrases: ['TWO SILENT PERIODS'],
      completedPhraseGain: 0,
    })
    await observe(observeArgs(), predict)
    expect(fyi.post).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'NAQCC · W1AW could add W×2' }),
    )
    await observe(observeArgs())
    expect(fyi.clear).toHaveBeenCalledExactlyOnceWith('naqcc-draft')
    await observe(observeArgs())
    expect(fyi.clear).toHaveBeenCalledTimes(1)
  })
})
