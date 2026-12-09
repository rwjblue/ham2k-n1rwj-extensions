// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { host as extensionHost, HookContext, JSONValue } from '@ham2k/extension-sdk'
import { describe, expect, test, vi } from 'vitest'
import type { Expedition } from '../src/expeditions.ts'
import {
  createFollows,
  type Follow,
  matchesFollowSlot,
  readFollowProgress,
  withCurrentExpedition,
} from '../src/follows.ts'

const extensionKey = 'n1rwj-dx-assistant'
const followedAt = Date.parse('2026-12-02T15:30:00Z')
const expedition: Expedition = {
  id: 'ZZ1AA/P:1',
  call: 'ZZ1AA/P',
  entity: 'Example Island',
  start: '2026-12-01',
  end: '2026-12-10',
  bands: ['20m', '17m'],
  modes: ['CW', 'FT8'],
  sourceUrl: 'https://example.invalid/expedition',
  dateSource: 'ng3k',
  lotw: true,
}
const any = { band: null, mode: null }
const specific = { band: '17m', mode: 'CW' }

function fakeSettings() {
  let data: Record<string, JSONValue> = {}
  const host: Pick<typeof extensionHost, 'getSettings' | 'setSettings'> = {
    getSettings: vi.fn(async () => ({ extensions: { [`extension_${extensionKey}`]: data } })),
    setSettings: vi.fn(async (update) => {
      data = { ...data, ...update }
    }),
  }
  return { host }
}

function follow(conditions = specific, target = expedition): Follow {
  return { id: 'follow-id', expedition: target, followedAt, ...conditions }
}

function qso(overrides: Record<string, JSONValue> = {}): Record<string, JSONValue> {
  return {
    their: { call: expedition.call },
    band: '17m',
    mode: 'CW',
    startAtMillis: Date.parse('2026-12-02T16:00:00Z'),
    ...overrides,
  }
}

describe('DX Assistant follows', () => {
  test('persists independent targets, deduplicates normalized duplicates, and reloads after restart', async () => {
    const { host } = fakeSettings()
    const store = createFollows(host, extensionKey)
    await Promise.all([
      store.add(expedition, any, followedAt),
      store.add(expedition, { band: ' 17 m ', mode: 'CW-R' }, followedAt),
      store.add(expedition, specific, followedAt + 1000),
    ])
    const restored = createFollows(host, extensionKey)
    const follows = await restored.read()
    expect(follows).toMatchObject([
      { ...any, followedAt },
      { ...specific, followedAt },
    ])
    expect(follows[0].id).not.toBe(follows[1].id)
    await restored.remove(follows[0].id)
    expect(await createFollows(host, extensionKey).read()).toEqual([follows[1]])
  })

  test('recovers after a settings-save error without carrying the failed write forward', async () => {
    const { host } = fakeSettings()
    const store = createFollows(host, extensionKey)
    vi.mocked(host.setSettings).mockRejectedValueOnce(new Error('Storage unavailable'))
    await expect(store.add(expedition, any, followedAt)).rejects.toThrow('Storage unavailable')
    await store.add(expedition, specific, followedAt)
    expect(await store.read()).toMatchObject([specific])
    await expect(
      store.add(expedition, { band: 'unrecognized', mode: null }, followedAt),
    ).rejects.toThrow()
    expect(await store.read()).toMatchObject([specific])
  })

  test('applies corrected dates only to the same expedition identity', () => {
    const target = follow()
    const corrected = { ...expedition, end: '2026-12-13' }
    expect(withCurrentExpedition(target, [corrected]).expedition).toBe(corrected)
    expect(withCurrentExpedition(target, [{ ...corrected, id: 'ZZ1AA/P:2' }])).toBe(target)
  })
})

describe('DX Assistant follow progress', () => {
  test('uses the exact expedition call and UTC days, with mode aliases filtered server-side', async () => {
    const getHistoryForCall = vi.fn<NonNullable<HookContext['getHistoryForCall']>>()
    getHistoryForCall.mockResolvedValue([
      qso({ mode: 'CW-R', startAtMillis: Date.parse('2026-12-01T00:00:00Z') }),
    ])
    await expect(readFollowProgress(follow(), { getHistoryForCall })).resolves.toEqual({
      known: true,
      worked: true,
      lotwConfirmed: false,
    })
    expect(getHistoryForCall).toHaveBeenCalledWith('ZZ1AA/P', {
      fromTimeMillis: Date.parse('2026-12-01T00:00:00Z'),
      toTimeMillis: Date.parse('2026-12-10T23:59:59.999Z'),
      band: '17m',
      mode: ['CW', 'CW-R', 'CW-LSB', 'CW-USB'],
      limit: 50,
    })
  })

  test('keeps a follow pending for unrelated, deleted, and out-of-schedule contacts', async () => {
    const getHistoryForCall = vi.fn<NonNullable<HookContext['getHistoryForCall']>>()
    getHistoryForCall.mockResolvedValue([
      qso({ their: { call: 'ZZ1AA' } }),
      qso({ band: '20m' }),
      qso({ mode: 'FT8' }),
      qso({ deleted: true }),
      qso({ event: { type: 'start' } }),
      qso({ startAtMillis: Date.parse('2026-12-11T00:00:00Z') }),
    ])
    await expect(readFollowProgress(follow(), { getHistoryForCall })).resolves.toEqual({
      known: true,
      worked: false,
      lotwConfirmed: false,
    })
  })

  test('an undated follow counts contacts from the moment it was added', async () => {
    const getHistoryForCall = vi.fn<NonNullable<HookContext['getHistoryForCall']>>()
    getHistoryForCall.mockResolvedValue([
      qso({ startAtMillis: followedAt - 1 }),
      qso({ startAtMillis: followedAt, qsl: { qrz: { received: true } } }),
    ])
    await expect(
      readFollowProgress(follow(specific, { ...expedition, start: null, end: null }), {
        getHistoryForCall,
      }),
    ).resolves.toEqual({ known: true, worked: true, lotwConfirmed: false })
    expect(getHistoryForCall).toHaveBeenCalledWith(
      expedition.call,
      expect.objectContaining({
        fromTimeMillis: followedAt,
      }),
    )
    expect(getHistoryForCall.mock.calls[0]?.[1]).not.toHaveProperty('toTimeMillis')
  })

  test('shows LoTW only from a confirmed matching contact and reports failed history reads as unknown', async () => {
    const getHistoryForCall = vi.fn<NonNullable<HookContext['getHistoryForCall']>>()
    getHistoryForCall.mockResolvedValue([
      qso({ qsl: { lotw: { sent: true } } }),
      qso({ qsl: { lotw: { received: true } } }),
    ])
    await expect(readFollowProgress(follow(), { getHistoryForCall })).resolves.toEqual({
      known: true,
      worked: true,
      lotwConfirmed: true,
    })
    getHistoryForCall.mockRejectedValue(new Error('History unavailable'))
    await expect(readFollowProgress(follow(), { getHistoryForCall })).resolves.toEqual({
      known: false,
      worked: false,
      lotwConfirmed: false,
    })
  })

  test('matches actual modes without treating two distinct digital modes as the same slot', () => {
    expect(matchesFollowSlot({ band: '17m', mode: 'SSB' }, '17m', 'USB')).toBe(true)
    expect(matchesFollowSlot({ band: null, mode: 'PHONE' }, '10m', 'FM')).toBe(true)
    expect(matchesFollowSlot({ band: null, mode: 'DATA' }, '10m', 'FT8')).toBe(true)
    expect(matchesFollowSlot({ band: null, mode: 'DATA' }, '10m', 'unknown')).toBe(false)
    expect(matchesFollowSlot({ band: null, mode: 'FT8' }, '10m', 'FT4')).toBe(false)
  })
})
