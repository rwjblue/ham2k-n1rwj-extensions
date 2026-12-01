// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import seed from '../../docs/data/naqcc/v1/challenges.json'
import { CHALLENGE_FEED_URL as PUBLISHED_FEED } from '../../extensions/activities/n1rwj-naqcc-challenges/src/challenge-feed.ts'
import {
  announcedChallenges,
  NAQCC_INDEX,
  parseChallengePage,
  refreshChallengeFeed,
} from '../../scripts/lib/naqcc-challenges.ts'

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/naqcc/${name}.html`, import.meta.url), 'utf8')
}

const index = fixture('index')
const december = fixture('december-2026')
const january = fixture('january-2027')
const januaryURL = 'https://naqcc.info/challenges/challenges202701.html'
const decemberURL = 'https://naqcc.info/challenges/challenges202612.html'
const seedJSON = JSON.stringify(seed)

function fetchFixture(published = new Response(null, { status: 404 })) {
  return vi.fn(async (url: string) => {
    if (url === NAQCC_INDEX) return new Response(index)
    if (url === januaryURL) return new Response(january)
    if (url === decemberURL) return new Response(december)
    if (url === PUBLISHED_FEED) return published
    throw new Error(`Unexpected request to ${url}`)
  })
}

describe('official NAQCC sources', () => {
  it('follows only announced monthly pages on the official site', () => {
    expect(announcedChallenges(index)).toEqual([
      { month: '2026-12', title: 'The OPERATION PLUTO Challenge', source: decemberURL },
      { month: '2027-01', title: 'The TERRACOTTA ARMY Challenge', source: januaryURL },
    ])
    expect(() => announcedChallenges('<h1>Temporary problem</h1>')).toThrow('no announced')
    expect(() => announcedChallenges(index.replace('January 2027:', 'January 2028:'))).toThrow(
      'Invalid NAQCC index label',
    )
  })

  it('preserves phrase order, spelling, punctuation and digits', () => {
    const [, link] = announcedChallenges(index)
    expect(parseChallengePage(link, january).phrases).toEqual([
      'QIN SHIHUANGDI',
      '8000 WARRIORS',
      'LIFE SIZED TERRACOTTA FIGURES',
      'STACKED COILED CLAY',
      'EIGHTY SEVEN MASTERS',
    ])
    expect(
      parseChallengePage(link, january.replace('8000 WARRIORS', '8,000&nbsp;WARRIORS')).phrases[1],
    ).toBe('8,000 WARRIORS')
    expect(
      parseChallengePage(link, january.replace('24 different letters', '23 different letters')),
    ).toEqual(parseChallengePage(link, january))
  })

  it('rejects a fallback page, a changed layout or a character-count mismatch', () => {
    const [, link] = announcedChallenges(index)
    expect(() => parseChallengePage(link, december)).toThrow('expected January 2027 heading')
    expect(() => parseChallengePage(link, january.replace('total letters', 'total words'))).toThrow(
      'no recognized alphabet challenge word list',
    )
    expect(() =>
      parseChallengePage(link, january.replace('86 total letters', '85 total letters')),
    ).toThrow('lists 86 characters but declares 85')
  })
})

describe('NAQCC feed refresh', () => {
  it('produces the seeded feed from fixtures and adds new announcements across year rollover', async () => {
    const fetchPage = fetchFixture()
    expect(await refreshChallengeFeed(seedJSON, { fetchPage })).toEqual(seed)
    expect(fetchPage.mock.calls.map(([url]) => url)).toEqual([NAQCC_INDEX, decemberURL, januaryURL])

    const earlierSeed = { ...seed, challenges: seed.challenges.slice(0, -1) }
    const refreshed = await refreshChallengeFeed(JSON.stringify(earlierSeed), {
      fetchPage: fetchFixture(),
    })
    expect(refreshed.challenges.map(({ month }) => month)).toEqual([
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
    ])
    expect(refreshed.challenges[3].phrases).toEqual(seed.challenges[3].phrases)
  })

  it('merges extra published editions without dropping archives and retains a published title edit', async () => {
    const previouslyPublished = {
      schemaVersion: 1,
      challenges: [
        {
          month: '2026-09',
          title: 'The Tower of London Ravens Challenge',
          phrases: ['TOWER OF LONDON'],
          source: 'https://naqcc.info/challenges/challenges202609.html',
        },
        { ...seed.challenges[0], title: 'The Donut Challenge (updated title)' },
      ],
    }
    const fetched = await refreshChallengeFeed(seedJSON, {
      publishedFeed: PUBLISHED_FEED,
      fetchPage: fetchFixture(Response.json(previouslyPublished)),
    })
    expect(fetched.challenges.slice(0, 2)).toEqual(previouslyPublished.challenges)
    expect(fetched.challenges.slice(2)).toEqual(seed.challenges.slice(1))
  })

  it('uses the seed for a first Pages deployment and refuses other publication failures', async () => {
    const refresh = (response: Response) =>
      refreshChallengeFeed(seedJSON, {
        publishedFeed: PUBLISHED_FEED,
        fetchPage: fetchFixture(response),
      })
    await expect(refresh(new Response(null, { status: 404 }))).resolves.toEqual(seed)
    await expect(refresh(new Response(null, { status: 503 }))).rejects.toThrow('HTTP 503')
    await expect(refresh(Response.json({ schemaVersion: 2 }))).rejects.toThrow(
      'The published feed: Invalid NAQCC challenge catalog',
    )
    await expect(
      refreshChallengeFeed(seedJSON, { publishedFeed: NAQCC_INDEX, fetchPage: fetchFixture() }),
    ).rejects.toThrow(PUBLISHED_FEED)
  })

  it('rejects duplicate months and a source that does not match its month', async () => {
    const first = seed.challenges[0]
    await expect(
      refreshChallengeFeed(JSON.stringify({ ...seed, challenges: [first, first] }), {
        fetchPage: fetchFixture(),
      }),
    ).rejects.toThrow('Duplicate month')
    await expect(
      refreshChallengeFeed(
        JSON.stringify({ ...seed, challenges: [{ ...first, source: decemberURL }] }),
        { fetchPage: fetchFixture() },
      ),
    ).rejects.toThrow('Invalid NAQCC alphabet challenge edition')
  })

  it('refuses an announced page whose parsed edition HaLo could not load', async () => {
    const fixtures = fetchFixture()
    const fetchPage = (url: string) =>
      url === januaryURL
        ? Promise.resolve(new Response(january.replace('8000 WARRIORS', '8000 WARRIORS!')))
        : fixtures(url)
    await expect(refreshChallengeFeed(seedJSON, { fetchPage })).rejects.toThrow(
      'The updated feed: Invalid NAQCC alphabet challenge edition',
    )
  })
})
