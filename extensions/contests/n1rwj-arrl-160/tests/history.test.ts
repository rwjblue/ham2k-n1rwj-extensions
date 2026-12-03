import { afterEach, describe, expect, it } from 'vitest'
import { HISTORY_URL, historyFile, historySection } from '../src/history.ts'

const header = '# ARRL-160M\n!!Order!!,Call,Exch1,UserText\n'
const sample = `${header}W1AW, ct,\nW1AW/7,WWA,\nKH6AQ,PAC,\nVE3BN,GTA,\nW1AW/MM,R2,\n`

function fetchResult(body: string) {
  return historyFile.rawToJSONData?.({ body, url: HISTORY_URL, options: {} })
}

afterEach(async () => historyFile.onRemoveRawData?.())

describe('ARRL 160 call history', () => {
  it('registers the stable file and replays exact calls and current sections offline', async () => {
    expect(historyFile).toMatchObject({
      key: 'n1rwj-arrl-160_history',
      url: 'https://supercheckhistory.com/downloads/N1MM/ARRL-160M.txt',
      fetchType: 'raw',
      maxAgeInDays: 1,
    })
    const snapshot = await fetchResult(sample)
    expect(snapshot).toMatchObject({
      schema: 1,
      sections: { W1AW: 'CT', 'W1AW/7': 'WWA', KH6AQ: 'PAC' },
    })
    expect(historySection('W1AW')).toBe('')
    historyFile.onLoadRawData?.(JSON.parse(JSON.stringify(snapshot)))
    expect(historySection(' w1aw ')).toBe('CT')
    expect(historySection('W1AW/7')).toBe('WWA')
    expect(historySection('W1AW/P')).toBe('')
    expect(historySection('W1AW/MM')).toBe('')
    expect(historySection('VE3BN')).toBe('')
    await historyFile.onRemoveRawData?.()
    expect(historySection('KH6AQ')).toBe('')
  })

  it('retains the last good snapshot when an update or replay is malformed', async () => {
    historyFile.onLoadRawData?.({ schema: 1, fetchedAt: 100, sections: { W1AW: 'CT' } })
    for (const body of [
      '<!doctype html><html>Unavailable</html>',
      `${header}W1AW,CT,\nNOTACALL,NY,\n`,
      `${header}K1ABC,NY,\n`,
      '# ARRL-DX-CW\n!!Order!!,Call,Exch1\nW1AW,CT\n',
    ]) {
      await expect(fetchResult(body)).rejects.toThrow('Previous data retained.')
      expect(historySection('W1AW')).toBe('CT')
    }
    for (const staleOrInvalid of [
      null,
      { schema: 2, fetchedAt: 200, sections: { W1AW: 'MA' } },
      { schema: 1, fetchedAt: 200, sections: { W1AW: 'NY' } },
      { schema: 1, fetchedAt: 200, sections: {} },
      { schema: 1, fetchedAt: 90, sections: { W1AW: 'EMA' } },
    ]) {
      historyFile.onLoadRawData?.(staleOrInvalid)
      expect(historySection('W1AW')).toBe('CT')
    }
    historyFile.onLoadRawData?.({ schema: 1, fetchedAt: 200, sections: { W1AW: 'EMA' } })
    expect(historySection('W1AW')).toBe('EMA')
  })
})
