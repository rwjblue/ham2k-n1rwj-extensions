// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { BoardSpot, HookContext, JSONValue, ObserveArgs } from '@ham2k/extension-sdk'
import { expect, it, vi } from 'vitest'
import { createChallengeGuidance } from '../src/guidance.ts'
import { createChallengeHistory } from '../src/log.ts'

const now = Date.UTC(2026, 10, 12, 18)

function fixture() {
  const front = {
    uuid: 'front',
    stationCall: 'N0DEV',
    title: 'Front',
    refs: [],
    grid: null,
    qsoCount: 1,
    startAtMillisMin: now,
    startAtMillisMax: now,
    open: true,
    front: true,
  }
  const spots: BoardSpot[] = [
    {
      id: 'cw-1',
      their: { call: 'K1XYZ' },
      mode: 'CW',
      spot: { source: 'fixture', timeInMillis: now },
    },
  ]
  const qso = {
    mode: 'CW',
    their: { call: 'K1XYZ' },
    startAtMillis: now,
    power: 5,
  }
  const contacts: Record<string, JSONValue>[] = [{ ...qso, their: { call: 'K9TT' } }]
  const fyi = { post: vi.fn(async () => undefined), clear: vi.fn(async () => undefined) }
  const spotHost = { mark: vi.fn(async () => undefined), unmark: vi.fn(async () => undefined) }
  const ctx = {
    online: false,
    listOperations: vi.fn<NonNullable<HookContext['listOperations']>>(async () => [front]),
    getQsos: vi.fn(async () => contacts),
    getSpots: vi.fn(async () => spots),
  }
  const assistant = createChallengeGuidance(
    {
      fyi,
      spots: spotHost,
      async operatorCall() {
        return 'N9SET'
      },
    },
    createChallengeHistory(),
  )
  const args: ObserveArgs = {
    assistantKey: 'operating-guidance',
    operation: { uuid: 'front', operatorCall: 'N0DEV', stationCall: 'N0DEV' },
    qso,
    qsoCount: 1,
    config: {},
    reasons: ['open'],
    clock: { nowMillis: now, realNowMillis: now },
  }
  return { assistant, args, contacts, ctx, fyi, qso, spotHost }
}

it('uses the same cached monthly inventory for Spots and typed CW guidance', async () => {
  const { assistant, args, ctx, fyi, qso, spotHost } = fixture()
  await assistant.observe(args, ctx)

  expect(ctx.getQsos).toHaveBeenCalledTimes(1)
  expect(spotHost.mark).toHaveBeenCalledWith(
    ['cw-1'],
    expect.objectContaining({ boost: 5, note: 'NAQCC · 1×2, Y×1' }),
  )
  expect(fyi.post).toHaveBeenCalledWith(
    expect.objectContaining({ text: 'NAQCC · K1XYZ could add 1×2, Y×1' }),
  )

  await assistant.observe({ ...args, reasons: ['qso'], qso: { ...qso, power: 6 } }, ctx)
  expect(fyi.clear).toHaveBeenCalledWith('naqcc-draft')
  expect(ctx.getQsos).toHaveBeenCalledTimes(1)
  expect(ctx.getSpots).toHaveBeenCalledTimes(1)
})

it('refreshes after a qualifying QSO and takes down the newly worked candidate', async () => {
  const { assistant, args, contacts, ctx, fyi, qso, spotHost } = fixture()
  await assistant.observe(args, ctx)
  contacts.push(qso)
  await assistant.observe({ ...args, reasons: ['qsoLogged'], qsoCount: 2 }, ctx)

  expect(ctx.getQsos).toHaveBeenCalledTimes(2)
  expect(spotHost.unmark).toHaveBeenCalledWith(['cw-1'])
  expect(fyi.clear).toHaveBeenCalledWith('naqcc-draft')
})

it.each<Record<string, JSONValue>>([
  { assistance: false },
  { refs: [{ type: 'contest', contest: true }] },
  { refs: [{ type: 'activity', assistance: false }] },
  { stationCall: 'N0DEV/TEST' },
])('clears guidance in an operation that does not allow it (%j)', async (fields) => {
  const { assistant, args, ctx, fyi, spotHost } = fixture()
  await assistant.observe(args, ctx)
  await assistant.observe(
    { ...args, operation: { ...args.operation, ...fields }, reasons: ['operation'] },
    ctx,
  )

  expect(ctx.getQsos).toHaveBeenCalledTimes(1)
  expect(spotHost.unmark).toHaveBeenCalledWith(['cw-1'])
  expect(fyi.clear).toHaveBeenCalledWith('naqcc-draft')
})

it('leaves front guidance alone for an observation in a background operation', async () => {
  const { assistant, args, ctx, fyi, spotHost } = fixture()
  await assistant.observe({ ...args, operation: { ...args.operation, uuid: 'background' } }, ctx)

  expect(ctx.getQsos).not.toHaveBeenCalled()
  expect(spotHost.mark).not.toHaveBeenCalled()
  expect(fyi.post).not.toHaveBeenCalled()
})
