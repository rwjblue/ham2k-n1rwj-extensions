import { defineExtension, host } from '@ham2k/extension-sdk'
import manifest from '../manifest.json' with { type: 'json' }
import { createApi } from './api.ts'
import { createHooks } from './hooks.ts'

defineExtension({
  ...manifest,
  onActivation({ registerHook }) {
    const now = () => Date.now()
    const { account, transfer } = createHooks(
      createApi((url, options) => host.fetch(url, options), now),
      now,
    )
    registerHook('account', { key: manifest.key, hook: account })
    // SDK 1.29 describes TransferHook but omits it from registerHook's union.
    registerHook('transfer', { key: manifest.key, hook: { ...transfer } })
  },
})
