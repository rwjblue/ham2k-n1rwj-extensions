// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { ChallengeEdition } from './challenge-feed.ts'

export const CHALLENGE_INDEX = 'https://naqcc.info/challenges.html'
export const GENERAL_RULES = 'https://www.naqcc.info/challenges_rules.html'
export const CHALLENGE_REPORT_EMAIL = 'charlie.wilber@gmail.com'

export interface AlphabetChallenge extends ChallengeEdition {
  label: string
  start: number
  end: number
  reportBy: number
}

const MONTH_NAMES = [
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
const MINUTE = 60_000
const HOUR = 60 * MINUTE

function withUnit(count: number, unit: 'day' | 'hour' | 'minute'): string {
  return `${count} ${unit}${count === 1 ? '' : 's'}`
}

export function challengeCountdown(end: number, now: number): string {
  const remaining = end - now
  if (remaining <= 0) return 'Challenge ended'
  if (remaining < MINUTE) return 'Less than a minute left'
  if (remaining < HOUR) return `${withUnit(Math.floor(remaining / MINUTE), 'minute')} left`
  const hours = Math.floor(remaining / HOUR)
  const days = Math.floor(hours / 24)
  if (!days) {
    const minutes = Math.floor(remaining / MINUTE) % 60
    return `${withUnit(hours, 'hour')}${minutes ? ` ${withUnit(minutes, 'minute')}` : ''} left`
  }
  const rest = hours % 24
  return `${withUnit(days, 'day')}${rest ? ` ${withUnit(rest, 'hour')}` : ''} left`
}

export function alphabetChallenge(edition: ChallengeEdition): AlphabetChallenge {
  const [year, month] = edition.month.split('-').map(Number)
  return {
    ...edition,
    label: `${MONTH_NAMES[month - 1]} ${year}`,
    start: Date.UTC(year, month - 1, 1),
    end: Date.UTC(year, month, 1),
    reportBy: Date.UTC(year, month, 11),
  }
}

function bundledChallenge(
  month: string,
  title: string,
  phrases: readonly string[],
): AlphabetChallenge {
  return alphabetChallenge({
    month,
    title,
    phrases,
    source: `https://naqcc.info/challenges/challenges${month.replace('-', '')}.html`,
  })
}

export const CHALLENGES = [
  bundledChallenge('2026-10', 'The Donut Challenge', [
    'FRIED DOUGH WITH FISH SAUCE',
    'MUSHROOM FILLING',
    'UNCOOKED CENTER',
    'CAPTAIN HANSON GREGORY',
    'WW2 DOUGHNUT DOLLIES',
  ]),
  bundledChallenge('2026-11', 'The Radio Room Clock Challenge', [
    'INTERNATIONAL RADIO CONFERENCE OF 1912',
    'TWO SILENT PERIODS',
    'AUTOMATED DISTRESS SYSTEM',
    'RED AND GREEN SECTORS',
  ]),
  bundledChallenge('2026-12', 'The Operation PLUTO Challenge', [
    'D DAY FUEL',
    'OPERATION PLUTO',
    'LOUIS MOUNTBATTEN',
    'ARTHUR HARTLEY',
    'DUMBO AND BAMBI',
    'DISGUISED PUMPING STATIONS',
  ]),
]
