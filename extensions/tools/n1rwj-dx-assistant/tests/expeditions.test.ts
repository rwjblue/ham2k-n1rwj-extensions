// Copyright © 2026 N1RWJ
// SPDX-License-Identifier: MPL-2.0
import { describe, expect, test } from 'vitest'
import { createExpeditionData, expeditionDataUrl, parseExpeditionDay } from '../src/expeditions.ts'

const firstSeen = Date.parse('2026-11-24T19:00:00Z')
const generated = '2026-11-30T18:00:00Z'
const portable = {
  call: 'S79/OL1T',
  kind: 'dxpedition',
  aliasOf: null,
  entity: 'Seychelles',
  firstSeen,
  start: '2026-12-28',
  end: '2027-01-08',
  link: 'https://www.dx-world.net/s79-ol1t-seychelles/',
  datesFrom: 'article',
  qsl: { lotw: true, raw: 'LoTW planned' },
  bands: ['80m', ' 20M ', '80m', 'unknown', 17],
  modes: ['CW', 'cw', 'SSB', 'FT8', 'bad mode'],
}

function download(
  data: ReturnType<typeof createExpeditionData>,
  records: unknown[],
  options: Record<string, unknown> = {},
) {
  return data.file.rawToJSONData?.({
    body: JSON.stringify({ version: '1', generated, count: records.length, records, ...options }),
    url: expeditionDataUrl,
    options: {},
  })
}

describe('POTACAT expedition announcements', () => {
  test('keeps actual on-air calls and avoids labeling home aliases or contest-only calls', async () => {
    const data = createExpeditionData('n1rwj-dx-assistant')
    expect(data.file).toMatchObject({
      key: 'n1rwj-dx-assistant_expeditions',
      url: expeditionDataUrl,
      fetchType: 'raw',
      maxAgeInDays: 1,
    })
    expect(data.read()).toEqual({ expeditions: [], generatedAt: null })
    const snapshot = await download(data, [
      portable,
      { ...portable, call: 'OL1T', aliasOf: 'S79/OL1T' },
      { ...portable, call: 'S79/OM3RM', contest: 'CQ WW CW', qsl: { lotw: false } },
      { ...portable, call: 'S79XX', kind: 'contest' },
      { ...portable, call: 'S79/OL1T,W1AW' },
    ])
    data.file.onLoadRawData?.(snapshot)
    expect(data.read()).toMatchObject({
      generatedAt: Date.parse(generated),
      expeditions: [
        {
          id: `S79/OL1T:${firstSeen}`,
          call: 'S79/OL1T',
          entity: 'Seychelles',
          bands: ['80m', '20m'],
          modes: ['CW', 'SSB', 'FT8'],
          start: '2026-12-28',
          end: '2027-01-08',
          sourceUrl: portable.link,
          dateSource: 'article',
          lotw: true,
        },
        { call: 'S79/OM3RM' },
      ],
    })
    expect(data.read().expeditions[1]).not.toHaveProperty('lotw')
  })

  test('keeps the expedition ID across schedule corrections and identifies a newly issued record', async () => {
    const data = createExpeditionData('n1rwj-dx-assistant')
    data.file.onLoadRawData?.(await download(data, [portable]))
    const original = data.read().expeditions[0]
    const revised = { ...portable, start: '2027-01-01', datesFrom: 'ng3k' }
    data.file.onLoadRawData?.(await download(data, [revised]))
    expect(data.read().expeditions[0]).toMatchObject({
      id: original.id,
      start: '2027-01-01',
      dateSource: 'ng3k',
    })
    data.file.onLoadRawData?.(await download(data, [{ ...revised, firstSeen: firstSeen + 1 }]))
    expect(data.read().expeditions[0].id).not.toBe(original.id)
  })

  test('handles incomplete dates and drops unsafe announcement links', async () => {
    const data = createExpeditionData('n1rwj-dx-assistant')
    data.file.onLoadRawData?.(
      await download(data, [
        { ...portable, start: '2026-02-30', end: '2027-01-08', link: 'javascript:alert(1)' },
        { ...portable, call: 'PJ4/K9NW', start: '2027-01-09', end: '2027-01-08' },
      ]),
    )
    expect(data.read().expeditions).toMatchObject([
      { start: null, end: '2027-01-08', sourceUrl: null },
      { start: null, end: null },
    ])
    expect(parseExpeditionDay('2028-02-29')).toBe(Date.UTC(2028, 1, 29))
    expect(parseExpeditionDay('2027-02-29')).toBeNull()
    expect(parseExpeditionDay('2026-11-30T19:00:00Z')).toBeNull()
  })

  test('reloads cached snapshots and retains the latest valid one through failed refreshes', async () => {
    const data = createExpeditionData('n1rwj-dx-assistant')
    const saved = await download(data, [portable])
    data.file.onLoadRawData?.(saved)
    const reopened = createExpeditionData('n1rwj-dx-assistant')
    reopened.file.onLoadRawData?.(JSON.parse(JSON.stringify(saved)))
    expect(reopened.read()).toEqual(data.read())
    await expect(download(reopened, [portable], { count: 2 })).rejects.toThrow('invalid')
    await expect(
      download(reopened, [portable], { generated: '2026-11-30T12:00:00Z' }),
    ).rejects.toThrow('older')
    await expect(download(reopened, [{ ...portable, call: 'Seychelles' }])).rejects.toThrow(
      'no usable',
    )
    reopened.file.onLoadRawData?.({ schema: 1, generatedAt: firstSeen, expeditions: [] })
    reopened.file.onLoadRawData?.({
      schema: 1,
      generatedAt: Date.parse(generated) + 1,
      expeditions: [null],
    })
    expect(reopened.read()).toEqual(data.read())
    await reopened.file.onRemoveRawData?.()
    expect(reopened.read()).toEqual({ expeditions: [], generatedAt: null })
  })
})
