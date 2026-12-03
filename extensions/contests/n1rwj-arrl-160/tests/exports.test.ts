// SPDX-License-Identifier: MPL-2.0

import type { JSONValue } from '@ham2k/extension-sdk'
import { hooks, host } from '@ham2k/extension-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adifFields, exportHook } from '../src/exports.ts'
import { TYPE } from '../src/model.ts'

const ctx = { online: false }
const timestamps = {
  start: Date.parse('2026-12-04T22:00:00Z'),
  end: Date.parse('2026-12-06T16:00:00Z'),
}
const setup = { type: TYPE, year: 2026, stationType: 'wve', section: 'RI' }
const operation = {
  stationCall: 'N1RWJ',
  refs: [{ ...setup, power: 'LOW', category: 'SINGLE-OP-UNLIMITED', overlay: 'LIMITED' }],
}

function qso(call: string, section?: string): Record<string, JSONValue> {
  return {
    band: '160m',
    mode: 'CW',
    freq: 1831.7,
    startAtMillis: timestamps.start,
    our: { call: 'N1RWJ' },
    their: { call },
    refs: section === undefined ? [] : [{ type: TYPE, theirSection: section }],
  }
}

function rows(content: string): string[] {
  return content.split('\n').filter((line) => line.startsWith('QSO:'))
}

beforeEach(() => {
  vi.spyOn(host, 'getSettings').mockResolvedValue({})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ARRL 160 exports', () => {
  it('makes Cabrillo with sponsor headers, exchanged sections and RST-only DX', async () => {
    vi.mocked(host.getSettings).mockResolvedValue({
      operatorName: 'Test Operator',
      operatorEmail: 'test@example.org',
      operatorClub: 'Profile Radio Club',
    })
    const result = await exportHook.generateExport(
      {
        exportType: `${TYPE}-cabrillo`,
        operation,
        qsos: [
          {
            ...qso('W1AW', 'CT'),
            our: { call: 'N1RWJ', sent: '579' },
            their: { call: 'W1AW', sent: '559' },
          },
          qso('ON4UN'),
          qso('KH6AQ', 'pac'),
          qso('K1ABC/MM', '2'),
          qso('K1ABC'),
        ],
      },
      ctx,
    )
    for (const header of [
      'START-OF-LOG: 3.0',
      'CONTEST: ARRL-160',
      'CALLSIGN: N1RWJ',
      'LOCATION: RI',
      'CATEGORY-OPERATOR: SINGLE-OP',
      'CATEGORY-ASSISTED: ASSISTED',
      'CATEGORY-BAND: 160M',
      'CATEGORY-MODE: CW',
      'CATEGORY-POWER: LOW',
      'CATEGORY-TRANSMITTER: ONE',
      'CATEGORY-OVERLAY: LIMITED',
      'OPERATORS: N1RWJ',
      'CLUB: Profile Radio Club',
      'NAME: Test Operator',
      'EMAIL: test@example.org',
      'END-OF-LOG:',
    ]) {
      expect(result.content).toContain(`${header}\n`)
    }
    expect(rows(result.content)).toEqual([
      'QSO: 1832  CW 2026-12-04 2200 N1RWJ 579 RI W1AW 559 CT',
      'QSO: 1832  CW 2026-12-04 2200 N1RWJ 599 RI ON4UN 599 DX',
      'QSO: 1832  CW 2026-12-04 2200 N1RWJ 599 RI KH6AQ 599 PAC',
      'QSO: 1832  CW 2026-12-04 2200 N1RWJ 599 RI K1ABC/MM 599 R2',
      'QSO: 1832  CW 2026-12-04 2200 N1RWJ 599 RI K1ABC 599 -',
    ])
  })

  it('preserves the sent snapshot, includes dupes and limits Cabrillo to the contest window', async () => {
    const logged = {
      ...qso('W1AW'),
      refs: [{ type: TYPE, ourSection: 'CT', theirSection: 'CT' }],
    }
    const qsos = [
      logged,
      { ...logged, startAtMillis: timestamps.end - 1 },
      { ...logged, startAtMillis: timestamps.end },
      { ...logged, startAtMillis: timestamps.start - 1 },
      { ...logged, mode: 'SSB' },
      { ...logged, band: '80m' },
      { ...logged, band: 'event' },
      { ...logged, deleted: true },
    ]
    const args = { operation, qsos, compactFilenames: true }
    const options = await exportHook.suggestExportOptions?.(args, ctx)
    const result = await exportHook.generateExport({ ...args, exportType: `${TYPE}-cabrillo` }, ctx)
    expect(rows(result.content)).toEqual([
      'QSO: 1832  CW 2026-12-04 2200 N1RWJ 599 CT W1AW 599 CT',
      'QSO: 1832  CW 2026-12-06 1559 N1RWJ 599 CT W1AW 599 CT',
    ])
    expect(options).toMatchObject([
      { exportType: `${TYPE}-adif`, qsoCount: 4 },
      { exportType: `${TYPE}-cabrillo`, qsoCount: 2, filename: result.filename },
    ])
  })

  it('writes DX and multioperator headers with the declared and logged operators', async () => {
    const record = {
      ...qso('W1AW', 'CT'),
      our: { call: 'FM5BH', operatorCall: 'FM5DN', sent: '5NN' },
    }
    const result = await exportHook.generateExport(
      {
        exportType: `${TYPE}-cabrillo`,
        operation: {
          stationCall: 'FM5BH',
          operatorCall: 'FM5AB',
          ownerCall: 'FM5CT',
          refs: [
            {
              type: TYPE,
              year: 2026,
              stationType: 'dx',
              category: 'MULTI-OP',
              power: 'HIGH',
              operators: 'FM5AB, FM5CE',
              club: '',
            },
          ],
        },
        qsos: [record],
      },
      ctx,
    )
    expect(result.content).toContain('LOCATION: DX\n')
    expect(result.content).toContain('CATEGORY-OPERATOR: MULTI-OP\n')
    expect(result.content).toContain('CATEGORY-ASSISTED: ASSISTED\n')
    expect(result.content).toContain('OPERATORS: FM5AB FM5CE FM5DN @FM5CT\n')
    expect(result.content).not.toContain('CLUB:')
    expect(rows(result.content)).toEqual([
      'QSO: 1832  CW 2026-12-04 2200 FM5BH 599 DX W1AW 599 CT 0',
    ])
  })

  it('tags ADIF with the recognized section fields and omits exchange for DX', async () => {
    const contact = {
      ...qso('VE8WD', 'ter'),
      their: { call: 'VE8WD', sent: 579 },
      refs: [{ type: TYPE, theirSection: 'ter', ourSection: 'RI' }],
    }
    expect(await adifFields.fieldsForOneQSO({ qso: contact, operation }, ctx)).toEqual([
      { name: 'CONTEST_ID', value: 'ARRL-160' },
      { name: 'RST_SENT', value: '599' },
      { name: 'RST_RCVD', value: '579' },
      { name: 'STX_STRING', value: 'RI' },
      { name: 'SRX_STRING', value: 'TER' },
      { name: 'MY_ARRL_SECT', value: 'RI' },
      { name: 'ARRL_SECT', value: 'TER' },
    ])
    const dx = { ...qso('DL1ABC'), refs: [{ type: TYPE, ourSection: '' }] }
    expect(await adifFields.fieldsForOneQSO({ qso: dx, operation }, ctx)).toEqual([
      { name: 'CONTEST_ID', value: 'ARRL-160' },
      { name: 'RST_SENT', value: '599' },
      { name: 'RST_RCVD', value: '599' },
    ])
  })

  it('delegates contest ADIF without letting a lookup fill a cleared section', async () => {
    const contact = {
      ...qso('W1AW', ''),
      their: { call: 'W1AW', guess: { arrlSection: 'CT' } },
      startAtMillis: timestamps.start - 1,
    }
    const invoke = vi
      .spyOn(hooks, 'invokeOne')
      .mockResolvedValue([{ ok: true, key: 'adif', value: { content: '<eoh>\n<eor>' } }])
    const result = await exportHook.generateExport(
      {
        operation,
        qsos: [contact, { ...contact, band: '80m' }],
        exportType: `${TYPE}-adif`,
        includePrivateData: false,
      },
      ctx,
    )
    expect(result.content).toBe('<eoh>\n<eor>')
    expect(invoke).toHaveBeenCalledWith(
      'export',
      'adif',
      'generateExport',
      expect.objectContaining({
        qsos: [{ ...contact, their: { ...contact.their, arrlSection: '' } }],
        mainHandler: TYPE,
        includePrivateData: false,
      }),
    )
  })
})
