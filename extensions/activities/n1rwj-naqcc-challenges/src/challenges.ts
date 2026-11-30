// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
export const CHALLENGE_INDEX = 'https://naqcc.info/challenges.html'
export const GENERAL_RULES = 'https://www.naqcc.info/challenges_rules.html'

export interface AlphabetChallenge {
  month: string
  label: string
  title: string
  phrases: readonly string[]
  source: string
  start: number
  end: number
  reportBy: number
}

function alphabetChallenge(
  year: number,
  month: number,
  label: string,
  title: string,
  phrases: readonly string[],
): AlphabetChallenge {
  const key = String(month).padStart(2, '0')
  return {
    month: `${year}-${key}`,
    label: `${label} ${year}`,
    title,
    phrases,
    source: `https://naqcc.info/challenges/challenges${year}${key}.html`,
    start: Date.UTC(year, month - 1, 1),
    end: Date.UTC(year, month, 1),
    reportBy: Date.UTC(year, month, 11),
  }
}

export const CHALLENGES = [
  alphabetChallenge(2026, 10, 'October', 'The Donut Challenge', [
    'FRIED DOUGH WITH FISH SAUCE',
    'MUSHROOM FILLING',
    'UNCOOKED CENTER',
    'CAPTAIN HANSON GREGORY',
    'WW2 DOUGHNUT DOLLIES',
  ]),
  alphabetChallenge(2026, 11, 'November', 'The Radio Room Clock Challenge', [
    'INTERNATIONAL RADIO CONFERENCE OF 1912',
    'TWO SILENT PERIODS',
    'AUTOMATED DISTRESS SYSTEM',
    'RED AND GREEN SECTORS',
  ]),
  alphabetChallenge(2026, 12, 'December', 'The Operation PLUTO Challenge', [
    'D DAY FUEL',
    'OPERATION PLUTO',
    'LOUIS MOUNTBATTEN',
    'ARTHUR HARTLEY',
    'DUMBO AND BAMBI',
    'DISGUISED PUMPING STATIONS',
  ]),
]
