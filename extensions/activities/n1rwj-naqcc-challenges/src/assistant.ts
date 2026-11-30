// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { host, JSONValue, ObserveArgs } from '@ham2k/extension-sdk'
import {
  callText,
  hasContestRef,
  hasRequiredPower,
  isContestQso,
  isTestCall,
  operatorIdentity,
} from './log.ts'
import { type ChallengePredictor, formatPredictionCharacters } from './prediction.ts'

const FYI_KEY = 'naqcc-draft'

function record(value: JSONValue | undefined): Record<string, JSONValue> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

export function eligibleDraftCall({ operation, qso, clock }: ObserveArgs): string | undefined {
  if (
    !qso ||
    qso.uuid ||
    qso.band === 'event' ||
    typeof qso.mode !== 'string' ||
    qso.mode.toUpperCase() !== 'CW' ||
    hasContestRef(operation.refs) ||
    isContestQso(qso)
  )
    return undefined

  const ours = record(qso.our)
  if (!hasRequiredPower(qso.power ?? ours.power)) return undefined

  // A draft with an explicit time must still be in the current UTC edition.
  if (typeof qso.startAtMillis === 'number') {
    const start = new Date(qso.startAtMillis)
    const now = new Date(clock.nowMillis)
    if (
      start.getUTCFullYear() !== now.getUTCFullYear() ||
      start.getUTCMonth() !== now.getUTCMonth()
    )
      return undefined
  }

  // In a stacked entry the host identifies the next call separately from the
  // full field text. An empty fullCall means the selected call is incomplete.
  const callField = record(qso.callField)
  const call = callText(callField.fullCall ?? callField.call ?? record(qso.their).call)
  const ourCall = callText(ours.call || operation.stationCall)
  if (!call || isTestCall(call) || isTestCall(ourCall)) return undefined

  const station = operatorIdentity(ourCall)
  const operator = operatorIdentity(operation.operatorCall)
  const draftOperator = operatorIdentity(ours.operatorCall)
  if (draftOperator && draftOperator !== operator) return undefined
  const contacted = operatorIdentity(call)
  return contacted === station || contacted === operator ? undefined : call
}

export function createChallengeFyiObserver(fyi: typeof host.fyi) {
  let posted = false

  return async (args: ObserveArgs, predict?: ChallengePredictor): Promise<void> => {
    const call = eligibleDraftCall(args)
    const prediction = call ? predict?.(call) : undefined
    if (!call || !prediction?.characters.length) {
      if (posted) {
        posted = false
        await fyi.clear(FYI_KEY)
      }
      return
    }

    let text = `NAQCC · ${call} could add ${formatPredictionCharacters(prediction.characters)}`
    const gain = prediction.completedPhraseGain
    if (gain === 1 && prediction.completedPhrases.length === 1) {
      text += ` and complete ${prediction.completedPhrases[0]}`
    } else if (gain > 0) {
      text += ` and complete ${gain} more ${gain === 1 ? 'phrase' : 'phrases'}`
    }

    posted = true
    await fyi.post({
      key: FYI_KEY,
      category: 'info',
      icon: 'alphabetical',
      text: text.length > 256 ? `${text.slice(0, 255)}…` : text,
      expiresInSeconds: 30,
    })
  }
}
