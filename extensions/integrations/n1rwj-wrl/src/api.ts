import type { FetchOptions, FetchResponse, TransferDestination } from '@ham2k/extension-sdk'
import type { Contact } from './contact.ts'

// WRL developer reference: https://worldradioleague.com/developer/
// The operation IDs and schema names below refer to the live OpenAPI spec:
// https://api.worldradioleague.com/v1/openapi.json
const api = 'https://api.worldradioleague.com'
const rateLimitMessage =
  'World Radio League reached an API limit. Wait for the WRL quota to reset, then push again.'
const invalidResponse = 'World Radio League returned an unexpected response.'

type Fetch = (url: string, options: FetchOptions) => Promise<FetchResponse>
type Entity = Record<string, unknown>

function entity(value: unknown): Entity | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Entity) : undefined
}

export function uuid(value: unknown): string | undefined {
  if (typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) {
    return value.toLowerCase()
  }
}

const problems: Record<string, string> = {
  INVALID_KEY: 'WRL did not accept the API key. Reconnect your World Radio League account.',
  KEY_REVOKED: 'The WRL API key was revoked. Reconnect with a new key.',
  INSUFFICIENT_SCOPE: 'The WRL API key does not have permission for this request.',
  LOGBOOK_REQUIRED: 'Choose an unlocked World Radio League logbook.',
  UNKNOWN_ACTIVITY_REFERENCE: 'WRL does not recognize an activity reference on this contact.',
  AMBIGUOUS_ACTIVITY_REFERENCE: 'WRL could not determine the program for an activity reference.',
}

export class WrlProblem extends Error {
  readonly stopChunk: boolean

  constructor(message: string, stopChunk = false) {
    super(message)
    this.stopChunk = stopChunk
  }
}

export function createApi(fetch: Fetch, now: () => number) {
  let retryAt = 0

  // OpenAPI: BearerApiKey, Envelope, and ErrorEnvelope. Error.code, not
  // Error.message, is the documented identifier for programmatic handling.
  async function request(key: string, path: string, deadline: number, contact?: Contact) {
    if (now() < retryAt) throw new WrlProblem(rateLimitMessage, true)
    const timeout = Math.min(4000, deadline - now())
    if (timeout < 1000) {
      throw new WrlProblem('Ran out of time contacting World Radio League. Try again.', true)
    }

    let response: FetchResponse
    try {
      response = await fetch(api + path, {
        method: contact ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: 'application/json',
          ...(contact && { 'Content-Type': 'application/json' }),
        },
        body: contact ? JSON.stringify(contact) : undefined,
        redirect: 'error',
        timeout,
      })
    } catch {
      throw new WrlProblem(
        contact
          ? 'Could not confirm the upload with WRL. Push again to check and send remaining contacts.'
          : 'Could not reach World Radio League. Check your connection and try again.',
        true,
      )
    }

    let reply: Entity | undefined
    try {
      reply = entity(JSON.parse(response.body))
    } catch {
      // An intermediary can answer with non-JSON. Never show its body or credentials.
    }
    if (response.status === 429) {
      // OpenAPI: RateLimited defines Retry-After and shows an error.hint UTC
      // timestamp for daily limits. HaLo's host.fetch only returns status and
      // body, so use that hint when present or pause for one minute.
      // https://github.com/ham2k/halo/blob/main/docs/extensions/host.md#network
      const hint = entity(reply?.error)?.hint
      const until =
        typeof hint === 'string'
          ? /^Retry after (\d{4}-\d\d-\d\dT[\d:.]+Z)\.$/.exec(hint)?.[1]
          : undefined
      retryAt = Math.max(now() + 60_000, Date.parse(until ?? '') || 0)
      throw new WrlProblem(rateLimitMessage, true)
    }
    if (!reply && response.status >= 200 && response.status < 300) {
      throw new WrlProblem(invalidResponse)
    }
    return {
      status: response.status,
      data: reply?.data,
      meta: entity(reply?.meta),
      error: entity(reply?.error),
    }
  }

  type Reply = Awaited<ReturnType<typeof request>>

  function check(reply: Reply): void {
    if (reply.status >= 200 && reply.status < 300 && !reply.error) return
    const code = reply.error?.code
    const detail = typeof code === 'string' && /^[A-Z][A-Z_]{1,60}$/.test(code) ? ` · ${code}` : ''
    const field = reply.error?.field
    const fieldDetail =
      typeof field === 'string' && /^[a-zA-Z][a-zA-Z.\d[\]]{0,50}$/.test(field) ? ` · ${field}` : ''
    const known = typeof code === 'string' && detail ? problems[code] : undefined
    throw new WrlProblem(
      known ?? `WRL refused the request (HTTP ${reply.status}${detail}${fieldDetail}).`,
      reply.status === 401 || reply.status === 403 || reply.status >= 500,
    )
  }

  return {
    // OpenAPI: getMe (GET /v1/me) returns Me; uid identifies the account.
    async verify(key: string) {
      const reply = await request(key, '/v1/me', now() + 4000)
      check(reply)
      if (!uuid(entity(reply.data)?.uid)) throw new WrlProblem(invalidResponse)
    },

    // OpenAPI: listLogbooks (GET /v1/logbooks). The limit tops out at 100;
    // PageMeta.nextCursor is opaque and gets passed as the next cursor.
    async destinations(key: string): Promise<TransferDestination[]> {
      const deadline = now() + 15_000
      const books: TransferDestination[] = []
      const seen = new Set<string>()
      let cursor: string | undefined
      do {
        const reply = await request(
          key,
          `/v1/logbooks?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
          deadline,
        )
        check(reply)
        if (!Array.isArray(reply.data)) throw new WrlProblem(invalidResponse)
        for (const row of reply.data) {
          const book = entity(row)
          const id = uuid(book?.id)
          if (!id || book?.isLocked === true || books.some((other) => other.id === id)) continue
          const name = typeof book?.name === 'string' ? book.name.trim() : ''
          books.push({ id, label: name || id })
        }
        const next = reply.meta?.nextCursor
        cursor = typeof next === 'string' && next ? next : undefined
        if (cursor) {
          if (seen.has(cursor) || seen.size >= 20) throw new WrlProblem(invalidResponse)
          seen.add(cursor)
        }
      } while (cursor)
      if (!books.length)
        throw new WrlProblem('Create or unlock a logbook in World Radio League first.')
      return books
    },

    // OpenAPI: createContact (POST /v1/contacts) takes one ContactCreate
    // per request and returns a CreatedContact with its remote id.
    async create(key: string, contact: Contact, deadline: number): Promise<string> {
      const reply = await request(key, '/v1/contacts', deadline, contact)
      if (reply.status === 409 && reply.error?.code === 'DUPLICATE_CONTACT') {
        const id = uuid(reply.error.existingContactId)
        if (!id)
          throw new WrlProblem(
            'WRL reported a duplicate but did not identify the existing contact.',
          )
        // WRL's duplicate rules allow a match across ordinary logbooks
        // within 15 minutes: https://api.worldradioleague.com/v1/llms.txt
        // Use getContact (GET /v1/contacts/{id}) to confirm the logbook and
        // time before treating its existingContactId as a successful delivery.
        const found = await request(key, `/v1/contacts/${id}`, deadline)
        check(found)
        const existing = entity(found.data)
        if (uuid(existing?.logbookId) !== contact.logbookId) {
          throw new WrlProblem('WRL reports a duplicate in a different logbook.')
        }
        if (
          uuid(existing?.id) !== id ||
          typeof existing?.timestamp !== 'string' ||
          Date.parse(existing.timestamp) !== Date.parse(contact.timestamp)
        ) {
          throw new WrlProblem(
            'WRL reports a nearby contact as a duplicate. Check the times in both logs.',
          )
        }
        return id
      }
      check(reply)
      const id = uuid(entity(reply.data)?.id)
      if (!id) throw new WrlProblem(invalidResponse)
      return id
    },
  }
}
