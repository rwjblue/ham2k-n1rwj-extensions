// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
export const CHALLENGE_FEED_URL =
  'https://rwjblue.github.io/ham2k-n1rwj-extensions/data/naqcc/v1/challenges.json'

export interface ChallengeEdition {
  month: string
  title: string
  phrases: readonly string[]
  source: string
}

const MAX_FEED_LENGTH = 128_000

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function edition(value: unknown): ChallengeEdition {
  const { month, title, phrases, source } = record(value) ?? {}
  if (
    typeof month !== 'string' ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
    Number(month.slice(0, 4)) < 2004 ||
    typeof title !== 'string' ||
    !title.trim() ||
    title.length > 160 ||
    /[\p{Cc}\u2028\u2029]/u.test(title) ||
    !Array.isArray(phrases) ||
    phrases.length === 0 ||
    phrases.length > 24 ||
    !phrases.every(isPhrase) ||
    !isMonthlySource(source, month)
  )
    throw new Error('Invalid NAQCC alphabet challenge edition.')
  return { month, title: title.trim(), phrases: phrases.slice(), source }
}

function isPhrase(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 100 &&
    /^[A-Z0-9 .,'’/()&–—-]+$/.test(value) &&
    /[A-Z0-9]/.test(value) &&
    value === value.trim()
  )
}

function isMonthlySource(value: unknown, month: string): value is string {
  const path = `/challenges/challenges${month.replace('-', '')}.html`
  return value === `https://naqcc.info${path}` || value === `https://www.naqcc.info${path}`
}

export function validateChallengeFeed(raw: unknown) {
  const { schemaVersion, challenges } = record(raw) ?? {}
  if (
    schemaVersion !== 1 ||
    !Array.isArray(challenges) ||
    challenges.length === 0 ||
    challenges.length > 512
  )
    throw new Error('Invalid NAQCC challenge catalog.')
  const editions = challenges.map(edition)
  if (new Set(editions.map(({ month }) => month)).size !== editions.length)
    throw new Error('Duplicate month in the NAQCC challenge catalog.')
  return { schemaVersion, challenges: editions }
}

export function parseChallengeFeed(body: string) {
  if (body.length > MAX_FEED_LENGTH) throw new Error('NAQCC challenge catalog is too large.')
  return validateChallengeFeed(JSON.parse(body))
}
