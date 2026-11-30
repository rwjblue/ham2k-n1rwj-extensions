// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import { defineExtension, host } from '@ham2k/extension-sdk'
import manifest from '../manifest.json'
import { createPanel } from './panel.ts'

defineExtension({
  ...manifest,
  onActivation({ registerHook }) {
    registerHook('panel', {
      key: manifest.key,
      hook: createPanel({
        async operatorCall() {
          return (await host.getSettings()).operatorCall
        },
      }),
    })
  },
})
