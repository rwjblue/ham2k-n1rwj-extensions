// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0

import { isTestCall } from './log.ts'
import {
  type AlphabetScore,
  createCompletionPredictor,
  normalizeStation,
  scoreAlphabet,
} from './scoring.ts'

type CharacterCount = AlphabetScore['missing'][number]

export interface ChallengePrediction {
  characters: CharacterCount[]
  /** Phrases complete in the candidate allocation that were incomplete in the baseline. */
  completedPhrases: string[]
  /** Net completion change, since a new allocation can also move credit out of another phrase. */
  completedPhraseGain: number
}

export type ChallengePredictor = (call: string) => ChallengePrediction | undefined

export function createChallengePredictor(
  phrases: readonly string[],
  calls: readonly string[],
): ChallengePredictor {
  const worked = calls.filter((call) => !isTestCall(call))
  const workedStations = new Set(worked.map((call) => normalizeStation(call)?.key))
  const baseline = scoreAlphabet(phrases, worked)
  const baselineCompleted = baseline.phrases.filter(({ complete }) => complete).length
  const completeWith = createCompletionPredictor(baseline)

  return (call) => {
    if (isTestCall(call)) return undefined
    const station = normalizeStation(call)
    if (!station || workedStations.has(station.key)) return undefined

    const supply = new Map<string, number>()
    for (const character of station.characters) {
      supply.set(character, (supply.get(character) ?? 0) + 2)
    }
    const characters = baseline.missing
      .map(({ character, count }) => ({
        character,
        count: Math.min(count, supply.get(character) ?? 0),
      }))
      .filter(({ count }) => count > 0)
    if (!characters.length) return undefined

    const complete = completeWith(characters)
    return {
      characters,
      completedPhrases: baseline.phrases
        .filter((phrase, index) => complete.has(index) && !phrase.complete)
        .map(({ text }) => text),
      completedPhraseGain: complete.size - baselineCompleted,
    }
  }
}

export function formatPredictionCharacters(characters: readonly CharacterCount[]): string {
  return characters.map(({ character, count }) => `${character}×${count}`).join(', ')
}
