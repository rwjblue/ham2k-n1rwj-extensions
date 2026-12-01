// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import { defineExtension, host } from '@ham2k/extension-sdk'
import manifest from '../manifest.json'
import { createDxAssistant } from './assistant.ts'
import { createExpeditionData } from './expeditions.ts'
import { createFollows } from './follows.ts'
import { createExpeditionPanel } from './panel.ts'

defineExtension({
  ...manifest,
  onActivation({ registerHook }) {
    const data = createExpeditionData(manifest.key)
    const follows = createFollows(host, manifest.key)
    registerHook('dataFile', { key: data.file.key, hook: data.file })
    registerHook('panel', {
      key: manifest.key,
      hook: createExpeditionPanel({ data: data.read, follows, now: Date.now }),
    })
    registerHook('assistant', {
      key: manifest.key,
      hook: createDxAssistant(host, {
        follows: follows.read,
        expeditions: () => data.read().expeditions,
      }),
    })
  },
})
