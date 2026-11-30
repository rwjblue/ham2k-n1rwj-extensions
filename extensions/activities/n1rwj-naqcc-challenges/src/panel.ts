// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type {
  HookContext,
  JSONValue,
  PanelContent,
  PanelHook,
  PanelRenderArgs,
  PanelSceneEventResult,
} from '@ham2k/extension-sdk'
import {
  type AlphabetChallenge,
  CHALLENGE_INDEX,
  CHALLENGES,
  challengeCountdown,
  GENERAL_RULES,
} from './challenges.ts'
import { callText, type LogReview, operatorIdentity, readChallengeLog } from './log.ts'
import { createProgressScene } from './progress-scene.ts'
import { type AlphabetScore, phraseGlyphs, scoreAlphabet } from './scoring.ts'

interface PanelSource {
  operatorCall(): Promise<unknown>
}

const PANEL_TITLE = 'NAQCC Monthly Challenges'
const AUTO_MONTH = 'current'
const HISTORY_TTL = 60_000

function editionFor(args: PanelRenderArgs, now: number): AlphabetChallenge | undefined {
  const selected = args.config.month
  const month = !selected || selected === AUTO_MONTH ? utcDate(now).slice(0, 7) : selected
  return CHALLENGES.find((challenge) => challenge.month === month)
}

function utcDate(at: number): string {
  return new Date(at).toISOString().slice(0, 10)
}

function markdown(content: string, menu: NonNullable<PanelContent['menu']>): PanelContent {
  return { kind: 'markdown', content, menu }
}

function progressState(challenge: AlphabetChallenge, saved?: JSONValue) {
  const value =
    saved && typeof saved === 'object' && !Array.isArray(saved) && saved.month === challenge.month
      ? saved
      : {}
  const phrase = value.expandedPhrase
  const character = value.selectedCharacter
  return {
    month: challenge.month,
    expandedPhrase:
      typeof phrase === 'number' && Number.isInteger(phrase) && challenge.phrases[phrase]
        ? phrase
        : null,
    selectedCharacter:
      typeof character === 'string' && /^[A-Z0-9]$/.test(character) ? character : null,
  }
}

function phraseMarkdown(phrase: AlphabetScore['phrases'][number]): string {
  let bold = false
  let text = ''
  for (const { character, missing } of phraseGlyphs(phrase)) {
    if (missing !== bold) text += '**'
    text += character
    bold = missing
  }
  return bold ? `${text}**` : text
}

function worksheet(
  challenge: AlphabetChallenge,
  call: string,
  score: ReturnType<typeof scoreAlphabet>,
): string {
  const report = score.phrases
    .filter((phrase) => phrase.complete)
    .map(({ characters }) => {
      const word = characters.map(({ character }) => character).join('')
      return `${word} - ${characters.map(({ call }) => call).join(' ')}`
    })
    .join('  \n')
  const due = utcDate(challenge.reportBy - 1)
  return [
    '## Worksheet',
    `Review both stations’ contest participation before sending. Report deadline is ${due} at 24:00 UTC.`,
    `**Subject**\n\n${call} NAQCC ${challenge.label} Challenge`,
    `**Body**\n\n${report}`,
    `[Submission instructions](${challenge.source})`,
  ].join('\n\n')
}

export function createPanel(source: PanelSource): PanelHook {
  const cache = new Map<string, { at: number; loading: boolean; reading: Promise<LogReview> }>()

  function log(ctx: HookContext, challenge: AlphabetChallenge, operator: string, reason: string) {
    const key = `${challenge.month}/${operator}`
    const at = Date.now()
    const previous = cache.get(key)
    if (
      previous &&
      (previous.loading || (reason !== 'qsoLogged' && at - previous.at < HISTORY_TTL))
    )
      return previous.reading

    const next = { at, loading: true, reading: readChallengeLog(ctx, challenge, operator) }
    next.reading = next.reading.finally(() => {
      next.loading = false
    })
    cache.delete(key)
    cache.set(key, next)
    const oldest = cache.keys().next().value
    if (cache.size > 8 && oldest !== undefined) cache.delete(oldest)
    return next.reading
  }

  return {
    async getPanels() {
      return [
        {
          key: 'monthly-alphabet',
          title: PANEL_TITLE,
          icon: 'alphabetical',
          description: 'Monthly alphabet progress across your HaLo operations.',
          config: ['view', 'progress'],
          on: ['operation', 'qsoLogged', 'tick:60'],
          form: [
            {
              type: 'field',
              fieldType: 'select',
              key: 'month',
              label: 'Challenge month',
              value: AUTO_MONTH,
              options: [
                { label: 'Current UTC month', value: AUTO_MONTH },
                ...CHALLENGES.map(({ month, label }) => ({ label, value: month })),
              ],
            },
            {
              type: 'field',
              fieldType: 'callsign',
              key: 'operator',
              label: 'Operator callsign override',
            },
          ],
        },
      ]
    },

    async render(args, ctx) {
      const now = args.clock?.nowMillis ?? Date.now()
      const challenge = editionFor(args, now)
      const settings = { label: 'Challenge settings', settings: true } as const
      if (!challenge)
        return markdown(
          `## ${PANEL_TITLE}\n\nNo alphabet challenge is bundled for ${utcDate(now).slice(0, 7)}. Select a bundled month in Challenge settings.\n\n[NAQCC challenge schedule](${CHALLENGE_INDEX})`,
          [settings],
        )

      const heading = `## ${challenge.title}\n\n${challenge.label} UTC`
      const rules = `[Monthly rules](${challenge.source}) · [General rules](${GENERAL_RULES})`
      if (args.config.view === 'rules')
        return markdown([heading, rules].join('\n\n'), [
          settings,
          { label: 'Show progress', event: 'progress' },
        ])
      if (now < challenge.start)
        return markdown(
          [
            heading,
            `Opens ${utcDate(challenge.start)} at 00:00 UTC.`,
            ...challenge.phrases,
            rules,
          ].join('\n\n'),
          [settings],
        )
      const countdown = challengeCountdown(challenge.end, now)
      const call =
        callText(args.config.operator) ||
        callText(await source.operatorCall().catch(() => undefined)) ||
        callText(args.operation.operatorCall || args.operation.stationCall)
      if (!call)
        return markdown(
          [
            heading,
            countdown,
            'Set your operator callsign in Challenge settings to scan the log.',
            rules,
          ].join('\n\n'),
          [settings],
        )

      const review = await log(ctx, challenge, operatorIdentity(call), args.reason)
      const score = scoreAlphabet(challenge.phrases, review.calls)
      const completed = score.phrases.filter((phrase) => phrase.complete).length
      const coverage = review.coverageNotes.map((note) => `> ${note}`)
      const menu = [
        settings,
        { label: 'Refresh local log', event: 'refresh' },
        { label: 'Review log coverage', event: 'review' },
        { label: 'Challenge rules', event: 'rules' },
      ]
      if (completed) menu.push({ label: 'View worksheet', event: 'worksheet' })
      if (args.config.view === 'review' || args.config.view === 'worksheet')
        menu.push({ label: 'Show progress', event: 'progress' })

      if (args.config.view === 'worksheet' && completed)
        return markdown(
          [heading, ...coverage, worksheet(challenge, call, score)].join('\n\n'),
          menu,
        )

      const summary = `**${completed} / ${score.phrases.length} phrases complete** · ${call}\n\n${score.stationCount} distinct qualifying stations · ${review.operationCount} local operations read`
      if (args.config.view === 'review') {
        return markdown(
          [
            heading,
            summary,
            ...coverage,
            `**${review.contestCount}** QRP CW contacts excluded by contest markings.`,
            'Review any contest QSOs either station made that HaLo did not mark as contest.',
            rules,
          ].join('\n\n'),
          menu,
        )
      }

      if (args.environment) {
        const progress = progressState(challenge, args.config.progress)
        const scene = createProgressScene({
          environment: args.environment,
          challenge,
          score,
          operator: call,
          operationCount: review.operationCount,
          coverageNotes: review.coverageNotes,
          expandedPhrase: progress.expandedPhrase,
          selectedCharacter: progress.selectedCharacter,
          countdown,
        })
        if (scene) return { kind: 'scene', scene, menu }
      }

      const missing = score.missing
        .map(({ character, count }) => `${character}×${count}`)
        .join(' · ')
      const phrases = score.phrases.map((phrase) => {
        const remainder = phrase.characters.filter(({ call }) => !call).length
        return `- ${phraseMarkdown(phrase)} · ${remainder ? `${remainder} remaining` : 'complete'}`
      })
      return markdown(
        [
          heading,
          countdown,
          summary,
          ...coverage,
          missing ? `**Still needed**\n\n${missing}` : '',
          phrases.join('\n'),
          rules,
        ]
          .filter(Boolean)
          .join('\n\n'),
        menu,
      )
    },

    async onEvent(args): Promise<PanelSceneEventResult> {
      const { event } = args
      if (event.controlId === 'menu') {
        if (event.action === 'refresh') cache.clear()
        if (['progress', 'review', 'rules', 'worksheet'].includes(event.action))
          return { values: {}, config: { view: event.action } }
        return { values: {} }
      }
      if (
        !args.environment ||
        event.phase !== 'activate' ||
        event.action !== event.controlId ||
        ['review', 'rules', 'worksheet'].includes(String(args.config.view))
      )
        return { values: {} }

      const now = args.clock?.nowMillis ?? Date.now()
      const challenge = editionFor(args, now)
      if (!challenge || now < challenge.start) return { values: {} }
      if (event.action === 'worksheet') return { values: {}, config: { view: 'worksheet' } }

      const progress = progressState(challenge, args.config.progress)
      const phrase = /^phrase:(0|[1-9]\d*)$/.exec(event.action)
      const character = /^character:([A-Z0-9])$/.exec(event.action)?.[1]
      if (phrase && challenge.phrases[Number(phrase[1])]) {
        const index = Number(phrase[1])
        progress.expandedPhrase = progress.expandedPhrase === index ? null : index
      } else if (character && challenge.phrases.some((text) => text.includes(character))) {
        progress.selectedCharacter = progress.selectedCharacter === character ? null : character
      } else {
        return { values: {} }
      }
      return { values: {}, config: { progress } }
    },
  }
}
