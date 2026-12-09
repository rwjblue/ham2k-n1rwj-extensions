import type { FetchOptions, PushRequest, TransferHook } from '@ham2k/extension-sdk'
import { describe, expect, it, vi } from 'vitest'
import { createApi } from '../src/api.ts'
import { contactFromAdif } from '../src/contact.ts'
import { createHooks } from '../src/hooks.ts'

const book = '00000000-0000-4000-8000-000000000001'
const otherBook = '00000000-0000-4000-8000-000000000002'
const remoteId = '00000000-0000-4000-8000-000000000003'
const fakeKey = 'wrl_example_not_a_real_key'
const ctx = { online: true, account: { credentials: { apiKey: fakeKey } } }
const scope = { kind: 'operation', operation: { stationCall: 'N1RWJ/P' } } as const
const instant = '2026-11-15T16:30:28.000Z'

function adif(overrides: Record<string, string> = {}) {
  const fields = {
    CALL: 'W1AW',
    QSO_DATE: '20261115',
    TIME_ON: '163028',
    FREQ: '14.074',
    BAND: '20M',
    MODE: 'MFSK',
    SUBMODE: 'FT8',
    STATION_CALLSIGN: 'N1RWJ/P',
    ...overrides,
  }
  const tags = Object.entries(fields)
    .filter(([, value]) => value)
    .map(([tag, value]) => `<${tag}:${Buffer.byteLength(value, 'utf8')}>${value}`)
  return `${tags.join(' ')} <EOR>`
}

function reply(data: unknown, error: unknown = null, status = 200, meta: unknown = null) {
  return { status, body: JSON.stringify({ data, meta, error }) }
}

function harness() {
  let time = Date.parse(instant)
  const fetch = vi.fn<(url: string, options: FetchOptions) => Promise<ReturnType<typeof reply>>>()
  const now = () => time
  const { account, transfer } = createHooks(createApi(fetch, now), now)
  const push = (records: PushRequest['records']) =>
    (transfer.push as NonNullable<TransferHook['push']>)(
      { service: 'wrl', stationCall: 'N1RWJ/P', destination: { id: book }, records },
      ctx,
    )
  return {
    fetch,
    account,
    transfer,
    push,
    advance: (ms: number) => {
      time += ms
    },
  }
}

describe('ADIF mapping', () => {
  it('preserves UTC, the portable station call, submode, reports, grid, and multiple activity refs', () => {
    const record = adif({
      COMMENT: 'Å😀 <EOR> should not end this record',
      EMAIL: 'private@example.com',
      OPERATOR: 'N1RWJ',
      MY_GRIDSQUARE: 'FN41',
      RST_RCVD: '-12',
      MY_POTA_REF: 'US-0001, us-0002',
      MY_SIG: 'POTA',
      MY_SIG_INFO: 'US-0001',
      MY_SOTA_REF: 'W1/HA-001',
      SIG: 'WWFF',
      SIG_INFO: 'KFF-0003',
      IOTA: 'NA-001',
    })
    expect(JSON.parse(JSON.stringify(contactFromAdif([record], 'N1RWJ/P', book)))).toEqual({
      programId: 'Ham2K Logger',
      logbookId: book,
      call: 'W1AW',
      timestamp: instant,
      freq: 14.074,
      band: '20m',
      mode: 'FT8',
      stationCallsign: 'N1RWJ/P',
      operator: 'N1RWJ',
      myGridsquare: 'FN41',
      rstRcvd: '-12',
      myActivities: [
        { type: 'POTA', ref: 'US-0001' },
        { type: 'POTA', ref: 'US-0002' },
        { type: 'SOTA', ref: 'W1/HA-001' },
      ],
      theirActivities: [
        { type: 'IOTA', ref: 'NA-001' },
        { type: 'WWFF', ref: 'KFF-0003' },
      ],
    })
  })

  it('falls back to the host station call, not the WRL account callsign', () => {
    expect(
      contactFromAdif([adif({ STATION_CALLSIGN: 'UNKNOWN', TIME_ON: '1630' })], 'W1CLUB', book),
    ).toMatchObject({
      stationCallsign: 'W1CLUB',
      operator: 'W1CLUB',
      timestamp: '2026-11-15T16:30:00.000Z',
    })
  })

  it('rejects malformed records, invalid dates, missing frequency, and excess references', () => {
    const map = (...records: string[]) => contactFromAdif(records, 'N1RWJ', book)
    expect(() => map(adif().replace('<CALL:4>', '<CALL:9>'))).toThrow('ADIF')
    expect(() => map(adif(), adif())).toThrow('one full ADIF')
    expect(() => map(adif({ QSO_DATE: '20260230' }))).toThrow('UTC')
    expect(() => map(adif({ FREQ: '' }))).toThrow('FREQ')
    expect(() => map(adif({ MY_POTA_REF: 'US-1,US-2,US-3,US-4,US-5,US-6,US-7,US-8' }))).toThrow(
      'seven',
    )
  })
})

describe('WRL transfer hooks', () => {
  it('validates the secret using GET /me and pages through unlocked logbooks', async () => {
    const { fetch, account, transfer } = harness()
    fetch
      .mockResolvedValueOnce(reply({ uid: remoteId }))
      .mockResolvedValueOnce(
        reply([{ id: book, name: 'Portable' }], null, 200, { nextCursor: 'opaque+/' }),
      )
      .mockResolvedValueOnce(reply([{ id: otherBook, name: 'Locked', isLocked: true }]))
    await expect(account.testCredentials({ apiKey: ` ${fakeKey} ` }, ctx)).resolves.toContain(
      'Connected',
    )
    await expect(
      transfer.suggestDestinations({ service: 'wrl', scope, stationCalls: ['N1RWJ/P'] }, ctx),
    ).resolves.toEqual([{ id: book, label: 'Portable' }])
    expect(fetch.mock.calls[0]).toEqual([
      'https://api.worldradioleague.com/v1/me',
      expect.objectContaining({
        method: 'GET',
        redirect: 'error',
        headers: expect.objectContaining({ Authorization: `Bearer ${fakeKey}` }),
      }),
    ])
    expect(fetch.mock.calls[2][0]).toBe(
      'https://api.worldradioleague.com/v1/logbooks?limit=100&cursor=opaque%2B%2F',
    )
  })

  it('offers only the new-contact push, not for a test operation', async () => {
    const { transfer, fetch } = harness()
    expect(await transfer.suggestPushes?.({ scope }, ctx)).toMatchObject([
      { select: { notSentTo: 'wrl' }, payload: { includePrivateData: false } },
    ])
    const synthetic = { kind: 'operation', operation: { stationCall: 'N1RWJ/TEST' } } as const
    await expect(transfer.suggestPushes?.({ scope: synthetic }, ctx)).resolves.toEqual([])
    await expect(
      transfer.suggestDestinations({ service: 'wrl', scope, stationCalls: [] }, { online: true }),
    ).rejects.toThrow('Connect')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('posts one contact at a time and returns one result per UUID', async () => {
    const { push, fetch } = harness()
    fetch
      .mockResolvedValueOnce(reply(null, { code: 'UNKNOWN_ACTIVITY_REFERENCE' }, 422))
      .mockResolvedValueOnce(reply({ id: remoteId }, null, 201))
    expect(
      await push([
        { uuid: 'a', adif: [adif({ MY_POTA_REF: 'US-9999' })] },
        { uuid: 'b', adif: [adif()] },
        { uuid: 'c', adif: [], id: remoteId, deleted: true },
        { uuid: 'd', adif: [adif()], id: remoteId },
        { uuid: 'e', adif: [adif({ STATION_CALLSIGN: 'N1RWJ/T' })] },
      ]),
    ).toEqual([
      { uuid: 'a', error: expect.stringContaining('activity reference') },
      { uuid: 'b', id: remoteId },
      { uuid: 'c', error: expect.stringContaining('does not change or delete') },
      { uuid: 'd', error: expect.stringContaining('does not change or delete') },
      { uuid: 'e', error: expect.stringContaining('Test contacts') },
    ])
    expect(fetch).toHaveBeenCalledTimes(2)
    const [url, options] = fetch.mock.calls[1]
    expect(url).toBe('https://api.worldradioleague.com/v1/contacts')
    expect(options.method).toBe('POST')
    expect(JSON.parse(String(options.body))).toMatchObject({ logbookId: book, call: 'W1AW' })
  })

  it.each([
    [book, instant, { id: remoteId }],
    [otherBook, instant, { error: expect.stringContaining('different logbook') }],
    [book, '2026-11-15T16:31:00Z', { error: expect.stringContaining('nearby contact') }],
  ])(
    'checks a duplicate in %s at %s before marking it sent',
    async (logbookId, timestamp, expected) => {
      const { push, fetch } = harness()
      fetch
        .mockResolvedValueOnce(
          reply(null, { code: 'DUPLICATE_CONTACT', existingContactId: remoteId }, 409),
        )
        .mockResolvedValueOnce(reply({ id: remoteId, logbookId, timestamp }))
      expect(await push([{ uuid: 'a', adif: [adif()] }])).toEqual([{ uuid: 'a', ...expected }])
      expect(fetch.mock.calls[1][0]).toBe(
        `https://api.worldradioleague.com/v1/contacts/${remoteId}`,
      )
    },
  )

  it('keeps earlier successes and defers requests after a 429, including later chunks', async () => {
    const { push, fetch, advance } = harness()
    fetch
      .mockResolvedValueOnce(reply({ id: remoteId }, null, 201))
      .mockResolvedValueOnce(reply(null, { code: 'RATE_LIMITED', message: fakeKey }, 429))
    const a = { uuid: 'a', adif: [adif()] }
    const b = { uuid: 'b', adif: [adif()] }
    const c = { uuid: 'c', adif: [adif()] }
    expect(await push([a, b, c])).toEqual([
      { uuid: 'a', id: remoteId },
      { uuid: 'b', error: expect.stringContaining('quota') },
      { uuid: 'c', error: expect.stringContaining('quota') },
    ])
    expect(await push([b])).toEqual([{ uuid: 'b', error: expect.stringContaining('quota') }])
    expect(fetch).toHaveBeenCalledTimes(2)
    advance(60_000)
    fetch.mockResolvedValueOnce(reply({ id: remoteId }, null, 201))
    expect(await push([b])).toEqual([{ uuid: 'b', id: remoteId }])
  })

  it('returns progress before the host chunk deadline', async () => {
    const { push, fetch, advance } = harness()
    fetch.mockImplementationOnce(async () => {
      advance(44_500)
      return reply({ id: remoteId }, null, 201)
    })
    expect(
      await push([
        { uuid: 'a', adif: [adif()] },
        { uuid: 'b', adif: [adif()] },
      ]),
    ).toEqual([
      { uuid: 'a', id: remoteId },
      { uuid: 'b', error: expect.stringContaining('time') },
    ])
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
