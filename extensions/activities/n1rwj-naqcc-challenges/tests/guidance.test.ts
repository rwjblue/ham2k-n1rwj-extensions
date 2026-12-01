// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import { setImmediate } from 'node:timers/promises'
import type { BoardSpot, HookContext, JSONValue, ObserveArgs } from '@ham2k/extension-sdk'
import { expect, it, vi } from 'vitest'
import { createChallengeData } from '../src/challenge-data.ts'
import { createChallengeGuidance } from '../src/guidance.ts'
import { createChallengeHistory } from '../src/log.ts'

const now = Date.UTC(2026, 10, 12, 18)

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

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
  const operatorCall = vi.fn(async () => 'N9SET')
  const ctx = {
    online: false,
    listOperations: vi.fn<NonNullable<HookContext['listOperations']>>(async () => [front]),
    getQsos: vi.fn(async () => contacts),
    getSpots: vi.fn(async () => spots),
  }
  const history = createChallengeHistory()
  const { dataFile, getChallenges } = createChallengeData('n1rwj-naqcc-challenges', history.clear)
  const assistant = createChallengeGuidance(
    { fyi, spots: spotHost, operatorCall },
    history,
    getChallenges,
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
  return { assistant, args, contacts, ctx, dataFile, fyi, operatorCall, qso, spotHost }
}

it('recomputes operating guidance when a downloaded edition changes the phrases', async () => {
  const { assistant, args, ctx, dataFile, fyi, spotHost } = fixture()
  const edition = {
    month: '2026-11',
    title: 'Updated November challenge',
    phrases: ['Y'],
    source: 'https://naqcc.info/challenges/challenges202611.html',
  }
  dataFile.onLoadRawData?.({ schemaVersion: 1, challenges: [edition] })
  await assistant.observe(args, ctx)
  expect(spotHost.mark).toHaveBeenLastCalledWith(['cw-1'], { boost: 5, note: 'NAQCC · Y×1' })

  dataFile.onLoadRawData?.({ schemaVersion: 1, challenges: [{ ...edition, phrases: ['X'] }] })
  await assistant.observe({ ...args, reasons: ['qso'] }, ctx)
  expect(ctx.getQsos).toHaveBeenCalledTimes(2)
  expect(spotHost.mark).toHaveBeenLastCalledWith(['cw-1'], { boost: 5, note: 'NAQCC · X×1' })
  expect(fyi.post).toHaveBeenLastCalledWith(
    expect.objectContaining({ text: 'NAQCC · K1XYZ could add X×1 and complete X' }),
  )
})

it('clears downloaded-edition Picks on the next tick if the edition is no longer available', async () => {
  const { assistant, args, ctx, dataFile, spotHost } = fixture()
  dataFile.onLoadRawData?.({
    schemaVersion: 1,
    challenges: [
      {
        month: '2027-01',
        title: 'January challenge',
        phrases: ['Y'],
        source: 'https://naqcc.info/challenges/challenges202701.html',
      },
    ],
  })
  const january = Date.UTC(2027, 0, 5)
  const active = { ...args, clock: { nowMillis: january, realNowMillis: january } }
  ctx.getSpots.mockResolvedValueOnce([
    {
      id: 'january-cw',
      their: { call: 'K1XYZ' },
      mode: 'CW',
      spot: { source: 'fixture', timeInMillis: january },
    },
  ])
  await assistant.observe(active, ctx)
  expect(spotHost.mark).toHaveBeenCalledWith(['january-cw'], { note: 'NAQCC · Y×1', boost: 5 })

  await dataFile.onRemoveRawData?.()
  await assistant.observe({ ...active, reasons: ['tick'] }, ctx)
  expect(spotHost.unmark).toHaveBeenCalledWith(['january-cw'])
})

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

it('finishes a post-log Spots refresh that a draft edit supersedes during the log read', async () => {
  const { assistant, args, contacts, ctx, qso, spotHost } = fixture()
  await assistant.observe(args, ctx)
  expect(spotHost.mark).toHaveBeenCalledWith(['cw-1'], expect.objectContaining({ boost: 5 }))
  contacts.push(qso)

  const readStarted = deferred<void>()
  const read = deferred<typeof contacts>()
  ctx.getQsos.mockImplementationOnce(() => {
    readStarted.resolve()
    return read.promise
  })
  const logged = assistant.observe({ ...args, reasons: ['qsoLogged'], qsoCount: 2 }, ctx)
  await readStarted.promise
  const draft = assistant.observe({ ...args, reasons: ['qso'], qso: undefined, qsoCount: 2 }, ctx)
  await setImmediate()
  read.resolve(contacts)
  await Promise.all([logged, draft])

  expect(spotHost.unmark).toHaveBeenCalledWith(['cw-1'])
  expect(ctx.getQsos).toHaveBeenCalledTimes(2)
  expect(ctx.getSpots).toHaveBeenCalledTimes(2)
})

it.each(['qsoLogged', 'config'])(
  'carries a pending %s refresh across operator lookup',
  async (reason) => {
    const { assistant, args, contacts, ctx, operatorCall, qso, spotHost } = fixture()
    await assistant.observe(args, ctx)
    spotHost.mark.mockClear()
    if (reason === 'qsoLogged') contacts.push(qso)

    const lookupStarted = deferred<void>()
    const lookup = deferred<string>()
    operatorCall.mockImplementationOnce(() => {
      lookupStarted.resolve()
      return lookup.promise
    })
    const older = assistant.observe(
      { ...args, operation: { ...args.operation, operatorCall: '' }, reasons: [reason] },
      ctx,
    )
    await lookupStarted.promise
    await assistant.observe({ ...args, reasons: ['qso'], qso: undefined }, ctx)
    lookup.resolve('N0DEV')
    await older

    if (reason === 'qsoLogged') {
      expect(spotHost.unmark).toHaveBeenCalledWith(['cw-1'])
      expect(ctx.getQsos).toHaveBeenCalledTimes(2)
    } else {
      expect(spotHost.mark).toHaveBeenCalledWith(['cw-1'], expect.objectContaining({ boost: 5 }))
      expect(ctx.getQsos).toHaveBeenCalledTimes(1)
    }
  },
)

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
