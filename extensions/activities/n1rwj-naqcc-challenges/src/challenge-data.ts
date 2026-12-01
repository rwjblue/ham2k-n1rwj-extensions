// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { DataFileDefinition } from '@ham2k/extension-sdk'
import {
  CHALLENGE_FEED_URL,
  type ChallengeEdition,
  parseChallengeFeed,
  validateChallengeFeed,
} from './challenge-feed.ts'
import { type AlphabetChallenge, alphabetChallenge, CHALLENGES } from './challenges.ts'

export function createChallengeData(key: string, onChange: () => void = () => {}) {
  let catalog = CHALLENGES

  function load(editions: readonly ChallengeEdition[]) {
    const byMonth = new Map(CHALLENGES.map((challenge) => [challenge.month, challenge]))
    for (const edition of editions) byMonth.set(edition.month, alphabetChallenge(edition))
    const current = new Map(catalog.map((challenge) => [challenge.month, challenge]))
    const next = [...byMonth.values()]
      .sort((a, b) => (a.month < b.month ? -1 : 1))
      .map((challenge) => {
        const existing = current.get(challenge.month)
        return existing && JSON.stringify(existing) === JSON.stringify(challenge)
          ? existing
          : challenge
      })
    if (catalog.length === next.length && catalog.every((value, index) => value === next[index]))
      return
    catalog = next
    onChange()
  }

  const dataFile: DataFileDefinition = {
    key: `${key}_catalog`,
    name: 'NAQCC Monthly Challenges',
    description: 'Monthly alphabet challenge editions, available offline after download.',
    url: CHALLENGE_FEED_URL,
    fetchType: 'raw',
    maxAgeInDays: 14,
    async rawToJSONData({ body }) {
      return parseChallengeFeed(body)
    },
    onLoadRawData(raw: unknown) {
      load(validateChallengeFeed(raw).challenges)
    },
    async onRemoveRawData() {
      load([])
    },
  }

  return { dataFile, getChallenges: (): readonly AlphabetChallenge[] => catalog }
}
