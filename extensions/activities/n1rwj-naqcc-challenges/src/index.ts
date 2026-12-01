// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import { defineExtension, host } from '@ham2k/extension-sdk'
import manifest from '../manifest.json'
import { createChallengeData } from './challenge-data.ts'
import { createChallengeGuidance } from './guidance.ts'
import { createChallengeHistory } from './log.ts'
import { createPanel } from './panel.ts'

defineExtension({
  ...manifest,
  onActivation({ registerHook }) {
    const history = createChallengeHistory()
    const { dataFile, getChallenges } = createChallengeData(manifest.key, history.clear)
    registerHook('dataFile', { key: dataFile.key, hook: dataFile })
    async function operatorCall() {
      return (await host.getSettings()).operatorCall
    }
    registerHook('panel', {
      key: manifest.key,
      hook: createPanel({ operatorCall, showMessage: host.showMessage }, history, getChallenges),
    })
    registerHook('assistant', {
      key: manifest.key,
      hook: createChallengeGuidance(
        { operatorCall, fyi: host.fyi, spots: host.spots },
        history,
        getChallenges,
      ),
    })
  },
})
