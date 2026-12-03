// SPDX-License-Identifier: MPL-2.0
import { defineExtension } from '@ham2k/extension-sdk'
import manifest from '../manifest.json'
import { activity, refHandler } from './activity.ts'
import { adifFields, exportHook } from './exports.ts'
import { historyFile } from './history.ts'
import { keyerSets } from './keyer.ts'
import { TYPE } from './model.ts'
import { scorer } from './scorer.ts'

defineExtension({
  ...manifest,
  onActivation({ registerHook }) {
    registerHook('activity', { hook: activity })
    registerHook(`ref:${TYPE}`, { hook: refHandler })
    registerHook('adifFields', { hook: adifFields })
    registerHook('dataFile', { key: historyFile.key, hook: historyFile })
    registerHook('export', { hook: exportHook })
    registerHook('scoring', { hook: scorer })
    registerHook('keyerSets', { hook: keyerSets })
  },
})
