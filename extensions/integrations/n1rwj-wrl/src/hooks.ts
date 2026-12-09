import type { AccountHook, HookContext, PushScope, TransferHook } from '@ham2k/extension-sdk'
import { isTestOperation } from '@ham2k/extension-sdk'
import { type createApi, uuid, WrlProblem } from './api.ts'
import { ContactProblem, contactFromAdif } from './contact.ts'

const service = 'wrl'
const label = 'World Radio League'
// HaLo gives each transfer push chunk one minute; leave time for write-back.
// https://github.com/ham2k/halo/blob/main/docs/extensions/import-export.md#transfer
const pushBudget = 45_000

function keyOf(ctx: HookContext): string | undefined {
  return ctx.account?.credentials?.apiKey?.trim() || undefined
}

function supported(scope: PushScope): boolean {
  switch (scope.kind) {
    case 'operation':
      return !isTestOperation(scope.operation.stationCall)
    case 'chasing':
    case 'log':
      return !isTestOperation(scope.stationCall)
    default:
      return false
  }
}

export function createHooks(api: ReturnType<typeof createApi>, now: () => number) {
  // The SDK account hook stores the API key in the platform keychain.
  // https://github.com/ham2k/halo/blob/main/docs/extensions/accounts.md#account
  const account: AccountHook = {
    label,
    description: 'Use an API key from World Radio League → Integrations → Developer API.',
    fields: [{ key: 'apiKey', label: 'WRL API key', type: 'secret' }],
    async testCredentials(credentials) {
      const key = credentials.apiKey?.trim()
      if (!key) throw new Error('Enter a World Radio League API key.')
      await api.verify(key)
      return 'Connected to World Radio League.'
    },
  }

  const transfer: TransferHook = {
    label,
    services: [{ key: service }],

    async suggestPushes({ scope }) {
      if (!supported(scope)) return []
      return [
        {
          key: 'wrl-new',
          service,
          label: 'Push to World Radio League',
          description: 'Upload new contacts only. Existing contacts are not changed or deleted.',
          select: { notSentTo: service },
          payload: { full: true, includePrivateData: false },
        },
      ]
    },

    async suggestDestinations(args, ctx) {
      if (args.service !== service || !supported(args.scope)) return []
      const key = keyOf(ctx)
      if (!key) throw new Error('Connect your World Radio League account in Settings first.')
      return api.destinations(key)
    },

    async push({ service: requestedService, stationCall, destination, records }, ctx) {
      const key = keyOf(ctx)
      const logbookId = uuid(destination.id)
      if (requestedService !== service || !logbookId) throw new Error('Select a WRL logbook first.')
      if (!key) throw new Error('Connect your World Radio League account in Settings first.')

      const deadline = now() + pushBudget
      let deferred: string | undefined
      const results = []
      for (const { uuid: recordId, adif, deleted, id } of records) {
        if (deferred) {
          results.push({ uuid: recordId, error: deferred })
          continue
        }
        try {
          if (deleted || id !== undefined) {
            throw new ContactProblem(
              'This extension does not change or delete existing WRL contacts.',
            )
          }
          const contact = contactFromAdif(adif, stationCall, logbookId)
          if (isTestOperation(contact.stationCallsign) || isTestOperation(stationCall)) {
            throw new ContactProblem('Test contacts are not sent to World Radio League.')
          }
          const remoteId = await api.create(key, contact, deadline)
          results.push({ uuid: recordId, id: remoteId })
        } catch (e) {
          const error =
            e instanceof WrlProblem || e instanceof ContactProblem
              ? e.message
              : 'Could not push this contact to World Radio League.'
          if (e instanceof WrlProblem && e.stopChunk) deferred = error
          results.push({ uuid: recordId, error })
        }
      }
      return results
    },
  }

  return { account, transfer }
}
