// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import {
  CHALLENGE_FEED_URL,
  type ChallengeEdition,
  parseChallengeFeed,
} from '../../extensions/activities/n1rwj-naqcc-challenges/src/challenge-feed.ts'

export const NAQCC_INDEX = 'https://naqcc.info/challenges.html'

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

interface ChallengeLink {
  month: string
  title: string
  source: string
}

type ChallengeFeed = ReturnType<typeof parseChallengeFeed>

function challengeUrl(month: string): string {
  return `https://naqcc.info/challenges/challenges${month.replace('-', '')}.html`
}

function sortEditions(editions: Iterable<ChallengeEdition>): ChallengeEdition[] {
  return [...editions].sort((a, b) => a.month.localeCompare(b.month))
}

function plainText(html: string): string {
  const entities: Record<string, string> = {
    amp: '&',
    apos: "'",
    gt: '>',
    lt: '<',
    mdash: '—',
    nbsp: ' ',
    ndash: '–',
    quot: '"',
    rsquo: '’',
  }
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
      if (!name.startsWith('#')) return entities[name.toLowerCase()] ?? entity
      const point =
        name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity
    })
    .replace(/\s+/g, ' ')
    .trim()
}

function withoutComments(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, '')
}

export function announcedChallenges(html: string): ChallengeLink[] {
  const anchors =
    /<a\b[^>]*\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a\s*>/gi
  const announced = new Map<string, ChallengeLink>()
  for (const [, doubleQuoted, singleQuoted, unquoted, text] of withoutComments(html).matchAll(
    anchors,
  )) {
    const href = doubleQuoted ?? singleQuoted ?? unquoted
    if (!URL.canParse(href, NAQCC_INDEX)) continue
    const url = new URL(href, NAQCC_INDEX)
    if (url.origin !== 'https://naqcc.info' && url.origin !== 'https://www.naqcc.info') continue
    const [, year, month] =
      url.pathname.match(/^\/challenges\/challenges(\d{4})(0[1-9]|1[0-2])\.html$/) ?? []
    if (!month) continue

    const label = plainText(text)
    const [, yearInLabel, title] =
      label.match(new RegExp(`^${MONTHS[Number(month) - 1]} (\\d{4}): (.+)$`)) ?? []
    const monthKey = `${year}-${month}`
    if (yearInLabel !== year || !title)
      throw new Error(`Invalid NAQCC index label for ${monthKey}: ${label}`)
    const previous = announced.get(monthKey)
    if (previous && previous.title !== title)
      throw new Error(`Conflicting NAQCC index titles for ${monthKey}`)
    announced.set(monthKey, { month: monthKey, title, source: challengeUrl(monthKey) })
  }
  if (!announced.size)
    throw new Error('The NAQCC challenge index has no announced monthly editions')
  return [...announced.values()]
}

export function parseChallengePage(link: ChallengeLink, html: string): ChallengeEdition {
  const source = withoutComments(html)
  const [year, month] = link.month.split('-')
  const monthLabel = `${MONTHS[Number(month) - 1]} ${year}`
  if (!plainText(source).includes(`The NAQCC ${monthLabel} Challenge`))
    throw new Error(`${link.source} does not have the expected ${monthLabel} heading`)

  const words = source.match(
    /Just make (?:these|all these) words from calls of stations you work,? subject to the General Challenge Rules\.([\s\S]*?)The (\d+) total letters\b/i,
  )
  if (!words) throw new Error(`${link.source} has no recognized alphabet challenge word list`)
  const phrases = words[1]
    .split(/<br\s*\/?>/gi)
    .map(plainText)
    .filter(Boolean)
  if (!phrases.length) throw new Error(`${link.source} has an empty alphabet challenge word list`)

  const actual = phrases.join('').replace(/[^A-Z0-9]/g, '').length
  const expected = Number(words[2])
  if (actual !== expected)
    throw new Error(`${link.source} lists ${actual} characters but declares ${expected}`)

  return { month: link.month, title: link.title, phrases, source: link.source }
}

function validateChallengeFeed(body: string, label: string): ChallengeFeed {
  try {
    return parseChallengeFeed(body)
  } catch (cause) {
    throw new Error(`${label}: ${cause instanceof Error ? cause.message : String(cause)}`)
  }
}

type FetchPage = (url: string) => Promise<Response>

async function sourcePage(fetchPage: FetchPage, url: string): Promise<string> {
  const response = await fetchPage(url)
  if (!response.ok) throw new Error(`Could not read ${url} (HTTP ${response.status})`)
  return response.text()
}

export async function refreshChallengeFeed(
  seed: string,
  {
    publishedFeed,
    fetchPage = (url) =>
      fetch(url, { cache: 'no-cache', redirect: 'error', signal: AbortSignal.timeout(15_000) }),
  }: { publishedFeed?: string; fetchPage?: FetchPage } = {},
): Promise<ChallengeFeed> {
  const baseline = validateChallengeFeed(seed, 'The seeded feed')
  const editions = new Map(baseline.challenges.map((edition) => [edition.month, edition]))
  if (publishedFeed) {
    if (publishedFeed !== CHALLENGE_FEED_URL)
      throw new Error(`Expected the published feed at ${CHALLENGE_FEED_URL}`)
    const response = await fetchPage(publishedFeed)
    if (response.status !== 404) {
      if (!response.ok) throw new Error(`Could not read ${publishedFeed} (HTTP ${response.status})`)
      const published = validateChallengeFeed(await response.text(), 'The published feed')
      for (const edition of published.challenges) editions.set(edition.month, edition)
    }
  }

  const links = announcedChallenges(await sourcePage(fetchPage, NAQCC_INDEX))
  for (const link of links) {
    const edition = parseChallengePage(link, await sourcePage(fetchPage, link.source))
    const previous = editions.get(edition.month)
    if (previous?.title.toUpperCase() === edition.title.toUpperCase())
      edition.title = previous.title
    editions.set(edition.month, edition)
  }
  const updated = { schemaVersion: 1, challenges: sortEditions(editions.values()) }
  return validateChallengeFeed(`${JSON.stringify(updated, null, 2)}\n`, 'The updated feed')
}
