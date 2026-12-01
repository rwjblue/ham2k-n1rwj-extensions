// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import { expect, it, vi } from 'vitest'
import { createChallengeData } from '../src/challenge-data.ts'
import { CHALLENGE_FEED_URL } from '../src/challenge-feed.ts'
import { CHALLENGES } from '../src/challenges.ts'

const january = {
  month: '2027-01',
  title: 'January Alphabet Challenge',
  phrases: ['A NEW YEAR', 'SEND CW'],
  source: 'https://www.naqcc.info/challenges/challenges202701.html',
}

function feed(...challenges: unknown[]) {
  return { schemaVersion: 1, challenges }
}

function download(body: unknown) {
  return { url: CHALLENGE_FEED_URL, body: JSON.stringify(body), options: {} }
}

it('uses the native raw cache lifecycle and derives the UTC dates from each edition key', async () => {
  const changed = vi.fn()
  const { dataFile, getChallenges } = createChallengeData('n1rwj-naqcc-challenges', changed)
  expect(dataFile).toMatchObject({
    key: 'n1rwj-naqcc-challenges_catalog',
    fetchType: 'raw',
    maxAgeInDays: 14,
    url: CHALLENGE_FEED_URL,
  })
  expect(getChallenges()).toEqual(CHALLENGES)
  const persisted = await dataFile.rawToJSONData?.(download(feed(january)))
  expect(persisted).toEqual(feed(january))
  expect(getChallenges()).toEqual(CHALLENGES)

  dataFile.onLoadRawData?.(JSON.parse(JSON.stringify(persisted)))
  expect(getChallenges()[3]).toEqual({
    ...january,
    label: 'January 2027',
    start: Date.UTC(2027, 0, 1),
    end: Date.UTC(2027, 1, 1),
    reportBy: Date.UTC(2027, 1, 11),
  })
  expect(getChallenges()[0]).toBe(CHALLENGES[0])
  dataFile.onLoadRawData?.(persisted)
  expect(changed).toHaveBeenCalledTimes(1)
  await dataFile.onRemoveRawData?.()
  expect(getChallenges()).toEqual(CHALLENGES)
  expect(changed).toHaveBeenCalledTimes(2)
})

it.each([
  { schemaVersion: 2, challenges: [january] },
  feed(),
  feed(january, january),
  feed(january, { ...january, month: '2026-13' }),
  feed({ ...january, title: 'Title\nWith a line break' }),
  feed({ ...january, phrases: ['!'] }),
  feed({ ...january, phrases: [] }),
  feed({ ...january, phrases: ['A'.repeat(101)] }),
  feed({ ...january, source: 'https://example.org/challenges/challenges202701.html' }),
  feed({ ...january, source: 'https://www.naqcc.info/challenges/challenges202702.html' }),
])('rejects invalid catalogs without replacing the last good offline edition (%j)', async (raw) => {
  const changed = vi.fn()
  const { dataFile, getChallenges } = createChallengeData('n1rwj-naqcc-challenges', changed)
  dataFile.onLoadRawData?.(feed(january))
  const before = getChallenges()
  await expect(dataFile.rawToJSONData?.(download(raw))).rejects.toThrow(/NAQCC/)
  expect(() => dataFile.onLoadRawData?.(raw)).toThrow(/NAQCC/)
  expect(getChallenges()).toBe(before)
  expect(changed).toHaveBeenCalledTimes(1)
})
