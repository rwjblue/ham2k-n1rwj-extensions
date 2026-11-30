// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { ResultMessage } from '@ham2k/extension-sdk'
import { type AlphabetChallenge, CHALLENGE_REPORT_EMAIL } from './challenges.ts'
import type { AlphabetScore } from './scoring.ts'

export const COPY_SUBMISSION_ACTION = 'Copy submission text'
const SUBMISSION_TITLE = 'NAQCC submission email'
const DRAFT_ACTION = 'Open email draft'
// HaLo applies its status-message limit to each dialog action URL.
const MAX_DIALOG_ACTION_URL = 1024
const hairline = encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 1"><path d="M0 .5h520" stroke="#82898F" stroke-opacity=".45"/></svg>',
)
const MESSAGE_RULE = `![](data:image/svg+xml,${hairline}#520x1)`

export function submissionReport(
  challenge: AlphabetChallenge,
  call: string,
  score: AlphabetScore,
  coverage: readonly string[],
) {
  const phrases = score.phrases
    .filter((phrase) => phrase.complete)
    .map(({ characters }) => ({
      word: characters.map(({ character }) => character).join(''),
      calls: characters.map(({ call }) => call).join(' '),
    }))
  if (!phrases.length) return null

  const subject = `${call} NAQCC ${challenge.label} Challenge`
  const body = phrases.map(({ word, calls }) => `${word} - ${calls}`).join('\r\n')
  const draft = `mailto:${CHALLENGE_REPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  const due = new Date(challenge.reportBy - 1).toISOString().slice(0, 10)

  // Hard breaks keep the body in one selectable paragraph on the copy page.
  // HaLo wraps callsigns without adding line breaks to the copied text.
  const preview = phrases.map(({ word, calls }) => `**${word}** \`- ${calls}\``).join('\\\n')
  const fields = [
    '| | |',
    '| --- | --- |',
    `| **To** | \`${CHALLENGE_REPORT_EMAIL}\` |`,
    `| **Subject** | ${subject} |`,
  ].join('\n')
  const messageBody = `**Body**\n\n${preview}`
  const details = [
    `${phrases.length} of ${score.phrases.length} phrases complete · Due ${due} at 24:00 UTC`,
    ...coverage.map((note) => `> ${note}`),
    'Review both stations’ contest participation before sending.',
  ]

  const draftFits = draft.length <= MAX_DIALOG_ACTION_URL
  const copyHint = draftFits
    ? `For manual copying, choose **${COPY_SUBMISSION_ACTION}** in the panel menu.`
    : `Choose **${COPY_SUBMISSION_ACTION}** in the panel menu to copy this report or open the full email draft.`
  const dialog: ResultMessage = {
    presentation: 'dialog',
    title: SUBMISSION_TITLE,
    text: [fields, MESSAGE_RULE, messageBody, MESSAGE_RULE, ...details, copyHint].join('\n\n'),
    actions: draftFits ? [{ type: 'link', label: DRAFT_ACTION, url: draft }] : [],
  }
  const copyPage = [
    `# ${COPY_SUBMISSION_ACTION}`,
    'Choose **Back to progress** in the panel menu when you’re done.',
    fields,
    messageBody,
    ...details,
    `[${DRAFT_ACTION}](${draft}) · [Monthly submission instructions](${challenge.source})`,
  ].join('\n\n')
  return { dialog, copyPage }
}
