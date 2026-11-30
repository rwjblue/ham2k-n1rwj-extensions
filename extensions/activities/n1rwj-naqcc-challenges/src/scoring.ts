// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0

import { parseCallsign } from '@ham2k/lib-callsigns'

interface Station {
  key: string
  call: string
  characters: string
}

interface ChallengePhrase {
  text: string
  characters: { character: string; call?: string }[]
  complete: boolean
}

export interface AlphabetScore {
  phrases: ChallengePhrase[]
  missing: { character: string; count: number }[]
  stationCount: number
}

function alphabetCharacters(text: string): string[] {
  return text.toUpperCase().match(/[A-Z0-9]/g) ?? []
}

export function phraseGlyphs(phrase: AlphabetScore['phrases'][number]) {
  let index = 0
  return Array.from(phrase.text, (character) => {
    const end = index + alphabetCharacters(character).length
    const missing = phrase.characters.slice(index, end).some(({ call }) => !call)
    index = end
    return { character, missing }
  })
}

// A typed suffix may be a callsign convenience (e.g. /QRP) or an actual
// location (e.g. /VE3). Use the callsign library's known geographic prefixes
// even for prefixes logged to the left of the call.
export function normalizeStation(call: string): Station | undefined {
  const logged = call.trim()
  if (!/^[A-Z0-9]+(?:\/[A-Z0-9]+)*$/i.test(logged)) return undefined
  const { baseCall, preindicator, postindicators = [] } = parseCallsign(logged)
  if (!baseCall) return undefined
  const home = parseCallsign(baseCall)
  if (!home.baseCall) return undefined

  const locations = new Map<string, string>()
  for (const part of [preindicator, ...postindicators]) {
    if (!part) continue
    if (/^[0-9]$/.test(part) && home.ituPrefix) {
      const area = `${home.ituPrefix}${part}`
      if (!locations.has(area)) locations.set(area, part)
      continue
    }
    if (part.length <= 4 && parseCallsign(`${baseCall}/${part}`).prefixOverride === part) {
      locations.set(part, part)
    } else if (part === preindicator && parseCallsign(part).baseCall) {
      // A slash between two complete calls leaves station identity ambiguous.
      return undefined
    }
  }

  // Distinct, recognized locations count separately. Conflicting slash
  // qualifiers only get credit for the base call.
  const location = locations.size === 1 ? [...locations][0] : undefined
  return {
    key: location && location[0] !== home.prefix ? `${baseCall}/${location[0]}` : baseCall,
    call: logged,
    characters: baseCall + (location?.[1] ?? ''),
  }
}

type CharacterCounts = Map<string, number>

interface PhraseDemand {
  index: number
  length: number
  counts: CharacterCounts
}

function fits(demand: PhraseDemand, available: CharacterCounts): boolean {
  for (const [character, count] of demand.counts) {
    if ((available.get(character) ?? 0) < count) return false
  }
  return true
}

function applyDemand(demand: PhraseDemand, available: CharacterCounts, direction: -1 | 1) {
  for (const [character, count] of demand.counts) {
    available.set(character, (available.get(character) ?? 0) + direction * count)
  }
}

function phraseDemands(phrases: readonly ChallengePhrase[]): PhraseDemand[] {
  return phrases.map(({ characters }, index) => {
    const counts: CharacterCounts = new Map()
    for (const { character } of characters) {
      counts.set(character, (counts.get(character) ?? 0) + 1)
    }
    return { index, length: characters.length, counts }
  })
}

function completePhrases(demands: readonly PhraseDemand[], available: CharacterCounts) {
  const candidates = demands.filter((demand) => demand.length && fits(demand, available))

  // Ordinary monthly definitions are small enough to maximize the number of
  // complete phrases exactly. Larger custom lists use shortest-first packing
  // so an interactive panel always has a bounded search cost.
  if (candidates.length > 13) {
    const chosen = new Set<number>()
    for (const demand of candidates.sort((a, b) => a.length - b.length)) {
      if (!fits(demand, available)) continue
      applyDemand(demand, available, -1)
      chosen.add(demand.index)
    }
    return chosen
  }

  let best: number[] = []
  const chosen: number[] = []
  function search(at: number) {
    if (chosen.length > best.length) best = [...chosen]
    if (chosen.length + candidates.length - at <= best.length) return

    const demand = candidates[at]
    if (fits(demand, available)) {
      chosen.push(demand.index)
      applyDemand(demand, available, -1)
      search(at + 1)
      applyDemand(demand, available, 1)
      chosen.pop()
    }
    search(at + 1)
  }
  search(0)
  return new Set(best)
}

export function createCompletionPredictor(baseline: AlphabetScore) {
  const demands = phraseDemands(baseline.phrases)
  const covered: CharacterCounts = new Map()
  // Every character that can be spent anywhere appears in the baseline
  // allocations. Supply beyond total demand cannot change which phrases fit.
  for (const phrase of baseline.phrases) {
    for (const { character, call } of phrase.characters) {
      if (call) covered.set(character, (covered.get(character) ?? 0) + 1)
    }
  }

  return (additions: readonly AlphabetScore['missing'][number][]) => {
    const available = new Map(covered)
    for (const { character, count } of additions) {
      available.set(character, (available.get(character) ?? 0) + count)
    }
    return completePhrases(demands, available)
  }
}

export function scoreAlphabet(phrases: readonly string[], calls: readonly string[]): AlphabetScore {
  const stations = new Map<string, Station>()
  for (const call of calls) {
    const station = normalizeStation(call)
    if (!station) continue
    const current = stations.get(station.key)
    if (
      !current ||
      station.characters.length > current.characters.length ||
      (station.characters.length === current.characters.length && station.call < current.call)
    ) {
      stations.set(station.key, station)
    }
  }

  const supplies = new Map<string, string[]>()
  for (const key of [...stations.keys()].sort()) {
    const station = stations.get(key)
    if (!station) continue
    for (const character of station.characters) {
      const pool = supplies.get(character) ?? []
      pool.push(station.call, station.call)
      supplies.set(character, pool)
    }
  }

  const scored: ChallengePhrase[] = phrases.map((text) => ({
    text,
    characters: alphabetCharacters(text).map((character) => ({ character })),
    complete: false,
  }))
  const available = new Map([...supplies].map(([character, pool]) => [character, pool.length]))
  const chosen = completePhrases(phraseDemands(scored), available)
  const byPriority = [...scored.keys()].sort(
    (a, b) => Number(chosen.has(b)) - Number(chosen.has(a)),
  )
  const missing: CharacterCounts = new Map()
  for (const index of byPriority) {
    const phrase = scored[index]
    let complete = phrase.characters.length > 0
    for (const item of phrase.characters) {
      const call = supplies.get(item.character)?.pop()
      if (call) item.call = call
      else {
        missing.set(item.character, (missing.get(item.character) ?? 0) + 1)
        complete = false
      }
    }
    phrase.complete = complete
  }

  return {
    phrases: scored,
    missing: [...missing.keys()]
      .sort()
      .map((character) => ({ character, count: missing.get(character) ?? 0 })),
    stationCount: stations.size,
  }
}
