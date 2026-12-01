// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type {
  BoardSpot,
  HookContext,
  LookupRow,
  ObserveArgs,
  OperationSummary,
  SpotMark,
} from '@ham2k/extension-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDxAssistant } from '../src/assistant.ts'
import type { Expedition } from '../src/expeditions.ts'
import type { Follow } from '../src/follows.ts'

const now = Date.UTC(2026, 10, 30, 22)
const operation: ObserveArgs['operation'] = { uuid: 'normal', stationCall: 'N1RWJ' }
const expedition: Expedition = {
  id: 'VK9XY:123',
  call: 'VK9XY',
  entity: 'Christmas Island',
  start: '2026-11-24',
  end: '2026-12-04',
  bands: ['20m', '17m'],
  modes: ['CW', 'FT8'],
  sourceUrl: 'https://example.com',
}
const follow: Follow = {
  id: 'VK9XY-target',
  expedition,
  band: '20m',
  mode: 'CW',
  followedAt: now - 100_000,
}

function spot(
  call: string,
  options: Partial<BoardSpot> & { ago?: number; notices?: string[] } = {},
): BoardSpot {
  const { ago = 1_000, notices, ...rest } = options
  return {
    id: call,
    their: { call },
    freq: 14025,
    band: '20m',
    mode: 'CW',
    spot: { timeInMillis: now - ago, source: 'cluster' },
    ...(notices ? { annotations: { notices, worked: false, isSelf: false } } : {}),
    ...rest,
  }
}

function summary(uuid: string, front = true): OperationSummary {
  return {
    uuid,
    front,
    stationCall: 'N1RWJ',
    open: true,
    refs: [],
    title: uuid,
    grid: null,
    qsoCount: 0,
    startAtMillisMin: null,
    startAtMillisMax: null,
  }
}

function harness(targets: readonly Follow[] = []) {
  vi.useFakeTimers()
  const marks = new Map<string, SpotMark>([['unrelated', { boost: 10, note: 'Other assistant' }]])
  const host = {
    dbLookupSelectOne: vi
      .fn<(category: string, call: string) => Promise<LookupRow | null>>()
      .mockResolvedValue(null),
    spots: {
      replace: vi.fn(async () => {}),
      put: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
      mark: vi.fn(async (ids: string | string[], mark: SpotMark) => {
        for (const id of [ids].flat()) marks.set(id, mark)
      }),
      unmark: vi.fn(async (ids?: string | string[]) => {
        for (const id of ids ? [ids].flat() : marks.keys()) marks.delete(id)
      }),
    },
    setTimeout: (callback: () => unknown, delay?: number) => Number(setTimeout(callback, delay)),
    clearTimeout: (id?: number) => clearTimeout(id),
  }
  const ctx = {
    online: true,
    listOperations: vi
      .fn<NonNullable<HookContext['listOperations']>>()
      .mockResolvedValue([summary('normal')]),
    getSpots: vi.fn<NonNullable<HookContext['getSpots']>>().mockResolvedValue([]),
    getHistoryForCall: vi.fn<NonNullable<HookContext['getHistoryForCall']>>().mockResolvedValue([]),
  }
  const input = {
    follows: vi.fn(async (): Promise<readonly Follow[]> => targets),
    expeditions: vi.fn((): readonly Expedition[] => []),
  }
  const assistant = createDxAssistant(host, input)
  function observe(reasons = ['spots'], active = operation, at = now) {
    return assistant.observe(
      {
        assistantKey: 'dx-assistant',
        operation: active,
        config: {},
        qsoCount: 0,
        reasons,
        clock: { nowMillis: at, realNowMillis: at },
      },
      ctx,
    )
  }
  return { marks, host, ctx, input, observe }
}

describe('DX Assistant Picks', () => {
  afterEach(() => vi.useRealTimers())

  it('promotes ordinary visible cluster and RBN spots without a follow, LoTW, or a contest', async () => {
    const { ctx, marks, observe } = harness()
    ctx.getSpots.mockResolvedValue([
      spot('JA1ABC', { ago: 30_000, mode: 'SSB', hookKey: 'ham2k-cluster-spots' }),
      spot('JA1ABC', { ago: 31_000, id: 'duplicate' }),
      spot('VE3ABC', {
        ago: 9_000,
        hookKey: 'n1rwj-rbn',
        spot: {
          timeInMillis: now - 9_000,
          source: 'n1rwj-rbn',
          sourceInfo: { snr: 14, spotter: 'W3LPL' },
        },
      }),
      spot('NP4AA', { ago: 80_000, mode: 'FT8' }),
      spot('VK7ABC', { ago: 301_000 }),
      spot('F4ABC', { ago: -500 }),
      spot('N1RWJ/P'),
      spot('YV1ABC', { hookKey: 'local' }),
      spot('OH2ABC', { annotations: { worked: true, isSelf: false, notices: [] } }),
      spot('VK3ABC', { annotations: { worked: false, isSelf: true, notices: [] } }),
      spot('JA1ABC,HC1A'),
      spot('K5ABC', { spot: { timeInMillis: now, source: 'pota' } }),
    ])

    await observe()

    expect(ctx.getSpots).toHaveBeenCalledWith({
      filter: 'user',
      operationUuid: 'normal',
      maxAgeMinutes: 5,
    })
    expect(ctx.getHistoryForCall).not.toHaveBeenCalled()
    expect([...marks.keys()]).toEqual(['unrelated', 'VE3ABC', 'JA1ABC', 'NP4AA'])
    expect(marks.get('VE3ABC')).toMatchObject({
      boost: 3,
      note: 'Recent RBN report · 14 dB at W3LPL',
    })
    expect(marks.get('JA1ABC')).toMatchObject({ boost: 2, note: 'Fresh cluster spot' })
  })

  it('puts follows and DXCC novelty ahead of multipliers outside contests', async () => {
    const { ctx, marks, observe } = harness([follow])
    ctx.getSpots.mockResolvedValue([
      spot('VK9XY', { ago: 204_000 }),
      spot('JA1ABC', { notices: ['chase:ham2k-dxcc:newRef:alert:guess'], ago: 120_000 }),
      spot('VE3ABC', { notices: ['newMult'], ago: 65_000 }),
      spot('F4ABC', { notices: ['newDXCC', 'chase:pota:newRef:alert'], ago: 500 }),
    ])

    await observe()

    expect([...marks.keys()]).toEqual(['unrelated', 'VK9XY', 'JA1ABC', 'VE3ABC'])
    expect(marks.get('VK9XY')).toMatchObject({
      boost: 3,
      note: 'Followed DXpedition · Christmas Island',
    })
    expect(marks.get('JA1ABC')?.note).toBe('Possibly all-time new DXCC')
    expect(marks.get('VE3ABC')?.note).toBe('New contest multiplier')
  })

  it('puts multipliers ahead of DXCC in contests and keeps followed expeditions first', async () => {
    const { ctx, marks, observe } = harness([follow])
    ctx.getSpots.mockResolvedValue([
      spot('VK9XY', { ago: 204_000 }),
      spot('JA1ABC', { notices: ['chase:ham2k-dxcc:newRef:alert'], ago: 5_000 }),
      spot('VE3ABC', {
        notices: ['chase:ham2k-dxcc:newRef:alert', 'newMult'],
        ago: 120_000,
      }),
    ])

    await observe(['open'], {
      ...operation,
      refs: [{ type: 'potaActivation' }, { type: 'cqww', contest: true }],
    })

    expect(marks.get('VK9XY')).toMatchObject({
      boost: 3,
      note: 'Followed DXpedition · Christmas Island',
    })
    expect(marks.get('VE3ABC')).toMatchObject({ boost: 2, note: 'New contest multiplier' })
    expect(marks.get('JA1ABC')).toMatchObject({ boost: 1, note: 'All-time new DXCC' })

    await observe(['operation'], {
      ...operation,
      refs: [{ type: 'potaActivation' }, { type: 'cqww', contest: false }],
    })

    expect(marks.get('VK9XY')?.boost).toBe(3)
    expect(marks.get('JA1ABC')).toMatchObject({ boost: 2, note: 'All-time new DXCC' })
    expect(marks.get('VE3ABC')).toMatchObject({ boost: 1, note: 'All-time new DXCC' })
  })

  it('checks positive native band and mode notices without treating operation-relative newDXCC as all-time', async () => {
    const { ctx, marks, observe } = harness()
    ctx.getSpots.mockResolvedValue([
      spot('JA1ABC', { notices: ['chase:dxcc:newBand:alert:band=17m'], band: '17m' }),
      spot('F5ABC', { notices: ['chase:ham2k-dxcc:newMode:alert:mode=DIGITAL'], mode: 'FT8' }),
      spot('HC1ABC', { notices: ['newDXCC'] }),
    ])

    await observe()

    expect(marks.get('JA1ABC')?.note).toBe('New DXCC band · 17m')
    expect(marks.get('F5ABC')?.note).toBe('New DXCC mode · Digital')
    expect(marks.get('HC1ABC')?.note).toBe('Fresh cluster spot')
  })

  it('honors a specific followed slot and drops its pick once the contact is worked', async () => {
    const { ctx, marks, observe, host } = harness([follow])
    ctx.getSpots.mockResolvedValue([
      spot('VK9XY', { id: 'wrong-slot', ago: 200, mode: 'FT8', notices: ['newMult'] }),
      spot('VK9XY', { id: 'follow-slot' }),
      spot('VK9XY/P', { id: 'different-station' }),
    ])
    const qso = { their: { call: 'VK9XY' }, band: '20m', mode: 'CW', startAtMillis: now - 5_000 }
    ctx.getHistoryForCall.mockResolvedValue([{ ...qso, mode: 'FT8' }])

    await observe(['open'])
    await observe(['spots'])

    expect(marks.get('follow-slot')?.note).toBe('Followed DXpedition · Christmas Island')
    expect(marks.has('wrong-slot')).toBe(false)
    expect(marks.get('different-station')?.note).toBe('Fresh cluster spot')
    expect(ctx.getHistoryForCall).toHaveBeenCalledOnce()
    expect(ctx.getHistoryForCall.mock.calls[0]?.[1]).toMatchObject({ band: '20m' })

    ctx.getSpots.mockResolvedValue([spot('VK9XY', { id: 'follow-slot' })])
    ctx.getHistoryForCall.mockResolvedValue([qso])
    await observe(['qsoLogged'])

    expect(host.spots.unmark).toHaveBeenCalledWith(expect.arrayContaining(['follow-slot']))
    expect([...marks.keys()]).toEqual(['unrelated'])
  })

  it('favors a nearby RBN report among similarly fresh spots with otherwise equal reasons', async () => {
    const { ctx, marks, observe } = harness()
    ctx.getSpots.mockResolvedValue([
      spot('JA1ABC', {
        spot: {
          source: 'cluster',
          timeInMillis: now - 5_000,
          sourceInfo: { spotter: 'DL1ABC-#', spotterGrid: 'JO62' },
        },
      }),
      spot('F4ABC', {
        spot: {
          source: 'n1rwj-rbn',
          timeInMillis: now - 30_000,
          sourceInfo: { spotter: 'KM3T', spotterGrid: 'FN42', snr: 12 },
        },
      }),
      spot('VK7ABC', {
        spot: {
          source: 'n1rwj-rbn',
          timeInMillis: now - 89_000,
          sourceInfo: { spotter: 'W3LPL', spotterGrid: 'FM19', snr: 14 },
        },
      }),
    ])

    await observe(['spots'], { ...operation, grid: 'FN41' })

    expect(marks.get('F4ABC')).toMatchObject({
      boost: 3,
      note: 'Nearby RBN report · 12 dB at KM3T',
    })
    expect(marks.get('JA1ABC')).toMatchObject({ boost: 2, note: 'Recent RBN report' })
    expect(marks.get('VK7ABC')?.boost).toBe(1)
  })

  it('prefers an SSB spotter’s reported grid, then a nearby offline callbook estimate', async () => {
    const { ctx, host, marks, observe } = harness()
    host.dbLookupSelectOne.mockImplementation(async (category, key) =>
      category === 'ham2k-offline-calls-all' && key === 'W1AW'
        ? { category, key, data: { lat: '41.7147', lon: '-72.7270' } }
        : null,
    )
    ctx.getSpots.mockResolvedValue([
      spot('JA1ABC', { mode: 'SSB', spot: { source: 'cluster', timeInMillis: now - 1000 } }),
      spot('F4ABC', {
        mode: 'USB',
        spot: {
          source: 'cluster',
          timeInMillis: now - 20_000,
          sourceInfo: { spotter: 'W1AW', spotterLocation: 'CT' },
        },
      }),
      spot('VK7ABC', {
        mode: 'LSB',
        spot: {
          source: 'cluster',
          timeInMillis: now - 30_000,
          sourceInfo: { spotter: 'K1ABC/P', spotterLocation: 'FN42 MA' },
        },
      }),
    ])
    const active = { ...operation, grid: 'FN41' }
    await observe(['spots'], active)

    expect(marks.get('VK7ABC')).toMatchObject({ boost: 3, note: 'Nearby SSB spotter' })
    expect(marks.get('F4ABC')).toMatchObject({
      boost: 2,
      note: 'SSB spotter likely nearby · callbook estimate',
    })
    expect(marks.get('JA1ABC')).toMatchObject({ boost: 1, note: 'Fresh cluster spot' })
    expect(host.dbLookupSelectOne.mock.calls).toEqual([
      ['ham2k-offline-calls-hf', 'W1AW'],
      ['ham2k-offline-calls-all', 'W1AW'],
    ])
    await observe(['spots'], active)
    expect(host.dbLookupSelectOne).toHaveBeenCalledTimes(2)
  })

  it('keeps freshness and falls back to ordinary ranking for a distant report, portable call, or non-SSB cluster spot', async () => {
    const { ctx, host, marks, observe } = harness()
    host.dbLookupSelectOne.mockImplementation(async (category, key) => ({
      category,
      key,
      data: { grid: 'FN42' },
    }))
    ctx.getSpots.mockResolvedValue([
      spot('JA1ABC', {
        mode: 'SSB',
        spot: { source: 'cluster', timeInMillis: now - 1000, sourceInfo: { spotter: 'K1ABC/P' } },
      }),
      spot('F4ABC', {
        mode: 'SSB',
        spot: {
          source: 'cluster',
          timeInMillis: now - 2000,
          sourceInfo: { spotter: 'W1AW', spotterGrid: 'JO62' },
        },
      }),
      spot('VK7ABC', {
        mode: 'SSB',
        spot: { source: 'cluster', timeInMillis: now - 75_000, sourceInfo: { spotter: 'K1XYZ' } },
      }),
      spot('OH2ABC', {
        mode: 'CW',
        spot: { source: 'cluster', timeInMillis: now - 95_000, sourceInfo: { spotter: 'K1ABC' } },
      }),
    ])
    await observe(['spots'], { ...operation, grid: 'FN41' })

    expect(marks.get('JA1ABC')).toMatchObject({ boost: 3, note: 'Fresh cluster spot' })
    expect(marks.get('F4ABC')).toMatchObject({ boost: 2, note: 'Fresh cluster spot' })
    expect(marks.get('VK7ABC')).toMatchObject({
      boost: 1,
      note: 'SSB spotter likely nearby · callbook estimate',
    })
    expect(host.dbLookupSelectOne.mock.calls).toEqual([['ham2k-offline-calls-hf', 'K1XYZ']])
  })

  it('uses corrected schedule dates and leaves pre-window cluster reports with an ordinary reason', async () => {
    const { ctx, input, observe, marks } = harness([follow])
    ctx.getSpots.mockResolvedValue([spot('VK9XY')])
    input.expeditions.mockReturnValue([{ ...expedition, start: '2026-12-01' }])

    await observe()

    expect(ctx.getHistoryForCall).not.toHaveBeenCalled()
    expect(marks.get('VK9XY')?.note).toBe('Fresh cluster spot')
  })

  it('clears only its own marks when the foreground operation forbids assistance', async () => {
    const { ctx, observe, marks, host } = harness()
    ctx.getSpots.mockResolvedValue([spot('VK9XY')])
    await observe()
    ctx.listOperations.mockResolvedValue([summary('unassisted')])
    ctx.getSpots.mockClear()
    await observe(['operation'], { uuid: 'unassisted', refs: [{ assistance: false }] })

    expect(ctx.getSpots).not.toHaveBeenCalled()
    expect(host.spots.unmark).toHaveBeenCalledWith(['VK9XY'])
    expect([...marks.keys()]).toEqual(['unrelated'])
  })

  it('renews the lease on a foreground tick and clears its marks when observations stop', async () => {
    const { ctx, observe, marks, host } = harness()
    ctx.getSpots.mockResolvedValue([spot('VK9XY')])
    await observe()
    await vi.advanceTimersByTimeAsync(15_000)
    await observe(['tick'], operation, now + 15_000)
    expect(host.spots.mark).toHaveBeenCalledOnce()

    await vi.advanceTimersByTimeAsync(29_999)
    expect(marks.has('VK9XY')).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect([...marks.keys()]).toEqual(['unrelated'])
  })
})
