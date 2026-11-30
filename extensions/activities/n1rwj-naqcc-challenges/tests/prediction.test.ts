// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest'
import { createChallengePredictor, formatPredictionCharacters } from '../src/prediction.ts'
import { scoreAlphabet } from '../src/scoring.ts'

describe('NAQCC callsign predictions', () => {
  it('counts both copies of each callsign character and caps them at the monthly deficit', () => {
    const predict = createChallengePredictor(['W W W W', 'W 3 3 3 3 3', 'WQ'], ['K3CAB'])
    const prediction = predict('K3WWP/QRP')

    expect(prediction).toEqual({
      characters: [
        { character: '3', count: 2 },
        { character: 'W', count: 4 },
      ],
      completedPhrases: ['W W W W'],
      completedPhraseGain: 1,
    })
    expect(formatPredictionCharacters(prediction?.characters ?? [])).toBe('3×2, W×4')
  })

  it('credits another recognized call area separately from portable aliases', () => {
    const predict = createChallengePredictor(['Q P 5'], ['W1AW/2', 'K3WWP/M'])

    expect(predict('k3wwp/qrp')).toBeUndefined()
    expect(predict('W1AW/W2/P')).toBeUndefined()
    expect(predict('W1AW/5/P')).toEqual({
      characters: [{ character: '5', count: 1 }],
      completedPhrases: [],
      completedPhraseGain: 0,
    })
  })

  it('ignores test segments, invalid or ambiguous calls and calls that supply no needed characters', () => {
    const predict = createChallengePredictor(['QP'], ['K3WWP/T'])

    expect(predict('K3WWP/tEsT')).toBeUndefined()
    expect(predict('K3WWP/P/T')).toBeUndefined()
    expect(predict('K3WWP/VE3ABC')).toBeUndefined()
    expect(predict('K3?')).toBeUndefined()
    expect(predict('K1AB')).toBeUndefined()
    expect(predict('K1P')?.characters).toEqual([{ character: 'P', count: 1 }])
  })

  it('separates a reallocation from a net increase in completions', () => {
    const predict = createChallengePredictor(['AA BB', 'AA'], ['K1A'])

    expect(predict('K2BB')).toEqual({
      characters: [{ character: 'B', count: 2 }],
      completedPhrases: ['AA BB'],
      completedPhraseGain: 0,
    })
  })

  it.each([
    { phrases: ['AA BB', 'AA', 'BB', 'BB'], calls: ['K1A'], candidate: 'K2BB' },
    { phrases: ['AABB', 'CCBB', 'AACC', 'XX'], calls: ['K1AC'], candidate: 'K2BBX' },
    { phrases: ['1-9 / W', 'W1AW', '9 A'], calls: ['W1AW/2'], candidate: 'W1AW/9' },
    { phrases: ['AA', ...Array<string>(13).fill('A')], calls: ['K1AN'], candidate: 'K2ABC' },
  ])('agrees with full rescoring for $phrases', ({ phrases, calls, candidate }) => {
    const baseline = scoreAlphabet(phrases, calls)
    const after = scoreAlphabet(phrases, [...calls, candidate])
    const remaining = new Map(after.missing.map(({ character, count }) => [character, count]))
    const completedBefore = baseline.phrases.filter(({ complete }) => complete).length
    const completedAfter = after.phrases.filter(({ complete }) => complete).length

    expect(createChallengePredictor(phrases, calls)(candidate)).toEqual({
      characters: baseline.missing.flatMap(({ character, count }) => {
        const gain = count - (remaining.get(character) ?? 0)
        return gain ? [{ character, count: gain }] : []
      }),
      completedPhrases: after.phrases
        .filter(({ complete }, index) => complete && !baseline.phrases[index].complete)
        .map(({ text }) => text),
      completedPhraseGain: completedAfter - completedBefore,
    })
  })
})
