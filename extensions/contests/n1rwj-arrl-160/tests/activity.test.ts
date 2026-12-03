import { describe, expect, it, vi } from 'vitest'
import { activity, refHandler } from '../src/activity.ts'
import { contestWindow, sentSection, TYPE } from '../src/model.ts'

const ctx = { online: false }
const operation = {
  stationCall: 'N1RWJ',
  refs: [{ type: TYPE, ref: '2026', year: 2026, stationType: 'wve', section: 'RI' }],
}

describe('ARRL 160 activity', () => {
  it('uses the Friday before the first full December weekend', () => {
    expect(contestWindow(2026)).toEqual({
      startMillis: Date.UTC(2026, 11, 4, 22),
      endMillis: Date.UTC(2026, 11, 6, 16),
    })
    expect(contestWindow(2029).startMillis).toBe(Date.UTC(2029, 10, 30, 22))
  })

  it('offers the upcoming edition or the explicitly searched year', async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-12-02T12:00:00Z'))
      await expect(
        activity.suggest?.({ operation: {}, searchTerm: 'arrl-160' }, ctx),
      ).resolves.toMatchObject([{ ref: '2026', year: 2026, contest: true }])
      await expect(
        activity.suggest?.({ operation: {}, searchTerm: 'ARRL 160 2025' }, ctx),
      ).resolves.toMatchObject([{ ref: '2025', year: 2025 }])
      await expect(activity.suggest?.({ operation, searchTerm: '160m' }, ctx)).resolves.toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('round-trips setup and enables the category-specific assistance restriction', async () => {
    const ref = { type: TYPE, ref: '2026', year: 2027, stationType: 'wve', section: ' ri ' }
    const result = await refHandler.decorateRef?.({ ref: { ...ref, category: 'SINGLE-OP' } }, ctx)
    expect(result).toMatchObject({ ref: '2027', year: 2027, section: 'RI', assistance: false })
    await expect(
      refHandler.decorateRef?.(
        { ref: { ...result, type: TYPE, category: 'SINGLE-OP-UNLIMITED' } },
        ctx,
      ),
    ).resolves.toHaveProperty('assistance', undefined)
  })

  it('uses one short exchange field but skips it for RST-only DX', async () => {
    for (const [call, label] of [
      ['W1AW', 'Section'],
      ['KH6AQ', 'Section'],
      ['ON4UN/MM', 'ITU region'],
    ]) {
      await expect(
        activity.loggingControls?.({ operation, qso: { their: { call } } }, ctx),
      ).resolves.toMatchObject([{ label, input: { field: 'theirSection', ourExchange: 'RI' } }])
    }
    await expect(
      activity.loggingControls?.({ operation, qso: { their: { call: 'ON4UN' } } }, ctx),
    ).resolves.toEqual([])
  })

  it('defaults RST, preserves corrections, and snapshots the sent section for export', async () => {
    const qso = {
      mode: 'CW',
      our: { sent: '579' },
      their: { call: 'W1AW' },
      refs: [{ type: TYPE, theirSection: ' ct ' }],
    }
    const patch = await activity.processQsoBeforeSave?.({ operation, qso }, ctx)
    expect(patch).toEqual({
      their: { sent: '599', exchange: 'CT', arrlSection: 'CT' },
      refs: [{ type: TYPE, theirSection: 'CT', ourSection: 'RI' }],
    })
    const edited = {
      ...qso,
      their: { call: 'W1AW', sent: 579 },
      refs: [{ type: TYPE, theirSection: '', ourSection: 'RI' }],
    }
    const moved = { refs: [{ type: TYPE, section: 'EMA', stationType: 'wve' }] }
    const cleared = await activity.processQsoBeforeSave?.({ operation: moved, qso: edited }, ctx)
    expect(cleared?.their).toMatchObject({ exchange: '', arrlSection: '' })
    expect(cleared?.their).not.toHaveProperty('sent')
    expect(sentSection(cleared ?? {}, moved)).toBe('RI')
  })
})
