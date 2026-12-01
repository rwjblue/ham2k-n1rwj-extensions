// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type {
  JSONValue,
  PanelContent,
  PanelHook,
  PanelRenderArgs,
  PanelSceneEventResult,
  ResultMessage,
} from '@ham2k/extension-sdk'
import {
  type AlphabetChallenge,
  CHALLENGE_INDEX,
  CHALLENGES,
  challengeCountdown,
  GENERAL_RULES,
} from './challenges.ts'
import { callText, createChallengeHistory, operatorIdentity } from './log.ts'
import { createProgressScene, SUBMISSION_ACTION } from './progress-scene.ts'
import { type AlphabetScore, phraseGlyphs, scoreAlphabet } from './scoring.ts'
import { COPY_SUBMISSION_ACTION, submissionReport } from './submission.ts'

interface PanelSource {
  operatorCall(): Promise<unknown>
  showMessage(message: ResultMessage): Promise<void>
}

const PANEL_TITLE = 'NAQCC Monthly Challenges'
const AUTO_MONTH = 'current'
const SETTINGS = 'challengeSettings'

function panelSettings(args: PanelRenderArgs) {
  const value = args.config[SETTINGS]
  const saved = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const month = saved.month ?? args.config.month
  // An explicitly cleared override on the new form takes precedence over an old saved one.
  const operator = 'operator' in saved ? saved.operator : args.config.operator
  return {
    month: typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : AUTO_MONTH,
    operator: callText(operator),
  }
}

function selectedMonth(args: PanelRenderArgs, now: number) {
  const { month } = panelSettings(args)
  return month === AUTO_MONTH ? utcDate(now).slice(0, 7) : month
}

function utcDate(at: number): string {
  return new Date(at).toISOString().slice(0, 10)
}

function escapeMarkdown(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/[\\`*_[\]<>!#]/g, '\\$&')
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
    text += escapeMarkdown(character)
    bold = missing
  }
  return bold ? `${text}**` : text
}

export function createPanel(
  source: PanelSource,
  history = createChallengeHistory(),
  getChallenges: () => readonly AlphabetChallenge[] = () => CHALLENGES,
): PanelHook {
  async function callFor(args: PanelRenderArgs) {
    return (
      panelSettings(args).operator ||
      callText(await source.operatorCall().catch(() => undefined)) ||
      callText(args.operation.operatorCall || args.operation.stationCall)
    )
  }

  return {
    async getPanels() {
      return [
        {
          key: 'monthly-alphabet',
          title: PANEL_TITLE,
          icon: 'alphabetical',
          description: 'Monthly alphabet progress across your HaLo operations.',
          config: ['view', 'progress', SETTINGS, 'month', 'operator'],
          on: ['operation', 'qsoLogged', 'tick:60'],
        },
      ]
    },

    async render(args, ctx) {
      const now = args.clock?.nowMillis ?? Date.now()
      const editions = getChallenges()
      const selection = panelSettings(args)
      const month = selectedMonth(args, now)
      const challenge = editions.find((edition) => edition.month === month)
      const monthOptions = [...editions]
        .reverse()
        .map(({ month, label }) => ({ label, value: month }))
      if (selection.month !== AUTO_MONTH && !challenge)
        monthOptions.unshift({ label: `${selection.month} (unavailable)`, value: selection.month })
      const form: NonNullable<PanelContent['form']> = {
        key: SETTINGS,
        title: 'Challenge settings',
        elements: [
          {
            type: 'field',
            fieldType: 'select',
            key: 'month',
            label: 'Challenge month',
            value: selection.month,
            options: [{ label: 'Current UTC month', value: AUTO_MONTH }, ...monthOptions],
          },
          {
            type: 'field',
            fieldType: 'callsign',
            key: 'operator',
            label: 'Operator callsign override',
            value: selection.operator,
          },
        ],
      }
      function markdown(content: string, menu?: PanelContent['menu']): PanelContent {
        return { kind: 'markdown', content, menu, form }
      }
      if (!challenge)
        return markdown(
          `## ${PANEL_TITLE}\n\nNo alphabet challenge is available for ${month}. Check for updates in Settings → Accounts, Services & Data Sources → Offline Data, or select another month in Challenge settings.\n\n[NAQCC challenge schedule](${CHALLENGE_INDEX})`,
        )

      const heading = `## ${escapeMarkdown(challenge.title)}\n\n${challenge.label} UTC`
      const rules = `[Monthly rules](${challenge.source}) · [General rules](${GENERAL_RULES})`
      if (args.config.view === 'rules')
        return markdown([heading, rules].join('\n\n'), [
          { label: 'Show progress', event: 'progress' },
        ])
      if (now < challenge.start)
        return markdown(
          [
            heading,
            `Opens ${utcDate(challenge.start)} at 00:00 UTC.`,
            ...challenge.phrases.map(escapeMarkdown),
            rules,
          ].join('\n\n'),
        )
      const countdown = challengeCountdown(challenge.end, now)
      const call = await callFor(args)
      if (!call)
        return markdown(
          [
            heading,
            countdown,
            'Set your operator callsign in Challenge settings to scan the log.',
            rules,
          ].join('\n\n'),
        )

      const review = await history.read(
        ctx,
        challenge,
        operatorIdentity(call),
        args.reason === 'qsoLogged',
      )
      const score = scoreAlphabet(challenge.phrases, review.calls)
      const completed = score.phrases.filter((phrase) => phrase.complete).length
      const coverage = review.coverageNotes.map((note) => `> ${note}`)
      const menu = [
        { label: 'Refresh local log', event: 'refresh' },
        { label: 'Review log coverage', event: 'review' },
        { label: 'Challenge rules', event: 'rules' },
      ]
      if (completed && args.config.view !== 'worksheet') {
        menu.push(
          { label: SUBMISSION_ACTION, event: 'worksheet' },
          { label: COPY_SUBMISSION_ACTION, event: 'copy-submission' },
        )
      }
      if (args.config.view === 'review' || args.config.view === 'worksheet')
        menu.push({
          label: args.config.view === 'worksheet' ? 'Back to progress' : 'Show progress',
          event: 'progress',
        })

      if (args.config.view === 'worksheet') {
        const report = submissionReport(challenge, call, score, review.coverageNotes)
        if (report) return markdown(report.copyPage, menu)
      }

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
        if (scene) return { kind: 'scene', scene, menu, form }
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
          completed
            ? `Choose **${SUBMISSION_ACTION}** in the panel menu to preview your email.`
            : '',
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

    async onEvent(args, ctx): Promise<PanelSceneEventResult> {
      const { event } = args
      const fromMenu = event.controlId === 'menu'
      if (fromMenu && event.action !== 'worksheet') {
        if (event.action === 'refresh') history.clear()
        if (['progress', 'review', 'rules'].includes(event.action))
          return { values: {}, config: { view: event.action } }
        if (event.action === 'copy-submission') return { values: {}, config: { view: 'worksheet' } }
        return { values: {} }
      }
      if (
        !fromMenu &&
        (!args.environment ||
          event.phase !== 'activate' ||
          event.action !== event.controlId ||
          ['review', 'rules', 'worksheet'].includes(String(args.config.view)))
      )
        return { values: {} }

      const now = args.clock?.nowMillis ?? Date.now()
      const month = selectedMonth(args, now)
      const challenge = getChallenges().find((edition) => edition.month === month)
      if (!challenge || now < challenge.start) return { values: {} }
      if (event.action === 'worksheet') {
        const call = await callFor(args)
        if (!call) return { values: {} }
        const review = await history.read(ctx, challenge, operatorIdentity(call), false)
        const score = scoreAlphabet(challenge.phrases, review.calls)
        const report = submissionReport(challenge, call, score, review.coverageNotes)
        if (report) await source.showMessage(report.dialog)
        return { values: {} }
      }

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
