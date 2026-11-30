// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest'
import { normalizeStation, phraseGlyphs, scoreAlphabet } from '../src/scoring.ts'

describe('NAQCC alphabet scoring', () => {
  it('maps a missing repeated letter to its exact position in the original phrase', () => {
    const text = 'w-WW W/W'
    const score = scoreAlphabet([text], ['K3WWP'])
    const glyphs = phraseGlyphs(score.phrases[0])

    expect(glyphs.map(({ character }) => character).join('')).toBe(text)
    expect(glyphs.map(({ missing }) => missing)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ])
  })

  it('spends two copies of each occurrence across the whole challenge', () => {
    const score = scoreAlphabet(['WW W', 'WK3 P', 'K P W'], ['K3WWP', 'K3WWP/P', 'K3WWP/QRP'])

    expect(score.stationCount).toBe(1)
    expect(score.phrases.map((phrase) => phrase.complete)).toEqual([true, true, false])
    expect(score.missing).toEqual([{ character: 'W', count: 1 }])
    expect(score.phrases[1].characters.map((item) => [item.character, item.call])).toEqual([
      ['W', 'K3WWP'],
      ['K', 'K3WWP'],
      ['3', 'K3WWP'],
      ['P', 'K3WWP'],
    ])
  })

  it.each([
    ['K3WWP/M', 'K3WWP', 'K3WWP'],
    ['K3WWP/QRP', 'K3WWP', 'K3WWP'],
    ['K3WWP/P', 'K3WWP', 'K3WWP'],
    ['K3WWP/AE', 'K3WWP', 'K3WWP'],
    ['K3WWP/XYZ', 'K3WWP', 'K3WWP'],
    ['K3WWP/VE3', 'K3WWP/VE3', 'K3WWPVE3'],
    ['VP5/K3WWP', 'K3WWP/VP5', 'K3WWPVP5'],
    ['EA6/K3WWP', 'K3WWP/EA6', 'K3WWPEA6'],
    ['EA3/K3WWP/M', 'K3WWP/EA3', 'K3WWPEA3'],
    ['EA3/K3WWP/VP5', 'K3WWP', 'K3WWP'],
    ['W1AW/2', 'W1AW/W2', 'W1AW2'],
    ['W1AW/W2', 'W1AW/W2', 'W1AWW2'],
    ['W1AW/1', 'W1AW', 'W1AW1'],
  ])('uses the location-aware character pool for %s', (call, key, characters) => {
    expect(normalizeStation(call)).toEqual({ call, key, characters })
  })

  it('distinguishes call areas but deduplicates logged variants of the same area', () => {
    const calls = ['W1AW/2', 'W1AW/5', 'W1AW/2/P', 'W1AW/5/MM', 'K3WWP/VE3', 'VE3/K3WWP']
    const score = scoreAlphabet(['WWWWWWWW', '222', '55', 'VVV'], calls)

    expect(score.stationCount).toBe(3)
    expect(score.phrases.map((phrase) => phrase.complete)).toEqual([true, false, true, false])
    expect(score.missing).toEqual([
      { character: '2', count: 1 },
      { character: 'V', count: 1 },
    ])
    expect(scoreAlphabet(['WWWWWWWW', '222', '55', 'VVV'], [...calls].reverse())).toEqual(score)
  })

  it('preserves a credited callsign as logged, while rejecting invalid or ambiguous calls', () => {
    const score = scoreAlphabet(['5P'], ['vp5/k3wwp', 'K3WWP/VE3ABC', 'K3WWP//2', '', '/////'])

    expect(score.stationCount).toBe(1)
    expect(score.phrases[0].complete).toBe(true)
    expect(score.phrases[0].characters.map(({ call }) => call)).toEqual(['vp5/k3wwp', 'vp5/k3wwp'])
  })

  it('prefers the most fully completed phrases over taking the first available phrase', () => {
    const score = scoreAlphabet(['AA BB', 'A B', 'AB', ' — '], ['K1AB'])

    expect(score.phrases.map((phrase) => phrase.complete)).toEqual([false, true, true, false])
    expect(score.phrases[0].characters.every(({ call }) => call === undefined)).toBe(true)
    expect(score.missing).toEqual([
      { character: 'A', count: 2 },
      { character: 'B', count: 2 },
    ])
  })

  it('can finish every phrase regardless of allocation order when supplies suffice', () => {
    const score = scoreAlphabet(['KC', '2C 2'], ['K2CW'])

    expect(score.phrases.every((phrase) => phrase.complete)).toBe(true)
    expect(score.missing).toEqual([])
  })

  it('uses a bounded shortest-first allocation for large custom lists', () => {
    const score = scoreAlphabet(['AA', ...Array<string>(13).fill('A')], ['K1ABC'])

    expect(score.phrases[0].complete).toBe(false)
    expect(score.phrases.filter((phrase) => phrase.complete)).toHaveLength(2)
    expect(score.missing).toEqual([{ character: 'A', count: 13 }])
  })
})
