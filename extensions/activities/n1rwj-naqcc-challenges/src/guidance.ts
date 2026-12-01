// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { AssistantHook, host } from '@ham2k/extension-sdk'
import { createChallengeFyiObserver, eligibleDraftCall } from './assistant.ts'
import { type AlphabetChallenge, CHALLENGES } from './challenges.ts'
import {
  type createChallengeHistory,
  type LogReview,
  operationAllowsChallengeGuidance,
  operatorIdentity,
} from './log.ts'
import { type ChallengePredictor, createChallengePredictor } from './prediction.ts'
import { createChallengeSpotObserver, shouldRefreshChallengeSpots } from './spots.ts'

interface GuidanceSource {
  fyi: typeof host.fyi
  spots: Pick<typeof host.spots, 'mark' | 'unmark'>
  operatorCall(): Promise<unknown>
}

export function createChallengeGuidance(
  source: GuidanceSource,
  history: ReturnType<typeof createChallengeHistory>,
  getChallenges: () => readonly AlphabetChallenge[] = () => CHALLENGES,
): AssistantHook {
  const predictors = new WeakMap<LogReview, ChallengePredictor>()
  const observeFyi = createChallengeFyiObserver(source.fyi)
  const observeSpots = createChallengeSpotObserver(source.spots)
  const pendingSpotReasons = new Set<string>()
  let pendingLogRefresh = false
  let foreground: string | undefined
  let lastEdition: AlphabetChallenge | undefined
  let observation = 0

  return {
    async getAssistants() {
      return [
        {
          key: 'operating-guidance',
          title: 'NAQCC operating guidance',
          description:
            'Shows which characters a CW spot or draft could add with an eligible QSO at up to 5 W.',
          icon: 'alphabetical',
          on: ['operation', 'qso', 'qsoLogged', 'spots', 'tick:60'],
        },
      ]
    },

    async observe(args, ctx) {
      const uuid = args.operation.uuid
      const logged = args.reasons.includes('qsoLogged')
      // A log edit in another tab can change the current operator's progress too.
      const open = await ctx.listOperations?.({ open: true }).catch(() => [])
      const front = open?.find(({ front }) => front)?.uuid
      if (front !== uuid || typeof uuid !== 'string') {
        if (logged) history.clear()
        return
      }

      const current = ++observation
      if (foreground !== uuid) pendingSpotReasons.add('operation')
      foreground = uuid
      // A newer observation can replace the draft while Spots still needs a refresh.
      if (shouldRefreshChallengeSpots(args)) {
        for (const reason of args.reasons) pendingSpotReasons.add(reason)
      }
      if (logged) pendingLogRefresh = true
      const now = args.clock.nowMillis
      const challenge = getChallenges().find(({ start, end }) => now >= start && now < end)
      if (challenge !== lastEdition) pendingSpotReasons.add('operation')
      lastEdition = challenge
      let predict: ChallengePredictor | undefined
      if (
        challenge &&
        operationAllowsChallengeGuidance(args.operation) &&
        (pendingSpotReasons.size > 0 || eligibleDraftCall(args))
      ) {
        const operator =
          operatorIdentity(args.operation.operatorCall) ||
          operatorIdentity(await source.operatorCall().catch(() => undefined)) ||
          operatorIdentity(args.operation.stationCall)
        if (current !== observation) return
        if (operator) {
          const reading = history.read(ctx, challenge, operator, pendingLogRefresh)
          pendingLogRefresh = false
          const review = await reading
          if (!review.coverageNotes.length) {
            let forecast = predictors.get(review)
            if (!forecast) {
              forecast = createChallengePredictor(challenge.phrases, review.calls)
              predictors.set(review, forecast)
            }
            const ownCalls = String(args.operation.stationCall ?? '')
              .split(',')
              .map(operatorIdentity)
            ownCalls.push(operator)
            predict = (call) =>
              ownCalls.includes(operatorIdentity(call)) ? undefined : forecast(call)
          }
        }
      }

      if (current !== observation || (challenge && !getChallenges().includes(challenge))) return
      const spotReasons = [...pendingSpotReasons]
      pendingSpotReasons.clear()
      await Promise.all([
        observeFyi(args, predict),
        spotReasons.length
          ? observeSpots({ ...args, reasons: spotReasons }, ctx, predict)
          : undefined,
      ])
    },
  }
}
