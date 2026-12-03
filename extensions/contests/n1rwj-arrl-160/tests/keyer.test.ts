import type { JSONValue } from '@ham2k/extension-sdk'
import { renderTemplate, templateContext } from '@ham2k/extension-sdk'
import { describe, expect, it } from 'vitest'
import { keyerSets } from '../src/keyer.ts'

const type = 'n1rwj-arrl-160'
const wveRef = { type, stationType: 'wve', section: ' ri ' }
const draft = { their: { call: 'W1AW' } }

async function getSet() {
  const [set] = await keyerSets.getSets({}, { online: false, locale: 'en' })
  if (set.kind !== 'cw') throw new Error('Expected a CW set')
  return set
}

async function render(
  opStyle: 'run' | 'normal',
  ref: Record<string, JSONValue> = wveRef,
  qso: Record<string, JSONValue> = draft,
) {
  const { messages, labels } = await getSet()
  function expand(template: string, current?: number) {
    return renderTemplate(
      template,
      templateContext({
        operation: {
          stationCall: 'n1rwj/p, N0DEV',
          refs: [{ ...wveRef, type: 'another-contest' }, ref],
        },
        qso,
        keyer: { messages, opStyle, current },
      }),
    )
  }
  return {
    messages: messages.map((template, index) => expand(template, index + 1)),
    labels: labels?.map((template) => expand(template)),
  }
}

describe('ARRL 160 CW preset', () => {
  it('follows the Enter Sends Messages slots in Run and S&P', async () => {
    const run = await render('run')
    const search = await render('normal')
    expect(run.messages).toEqual([
      'CQ TEST N1RWJ/P',
      '5NN RI',
      'TU N1RWJ/P TEST',
      'N1RWJ/P',
      'W1AW',
      'W1AW 5NN RI',
      'SEC?',
      'AGN?',
    ])
    expect(search.messages).toEqual([
      'CQ TEST N1RWJ/P',
      '5NN RI',
      'TU',
      'N1RWJ/P',
      'W1AW',
      '5NN RI',
      'SEC?',
      'AGN?',
    ])
    expect(run.labels).toEqual([
      'CQ TEST',
      '5NN RI',
      'TU',
      'My call',
      'Their call',
      'Answer',
      'Section?',
      'Again?',
    ])
    expect(search.labels?.[5]).toBe('Repeat exchange')
  })

  it('uses the actual outgoing call and report from the draft', async () => {
    const { messages } = await render('run', wveRef, {
      ...draft,
      our: { call: 'k1abc', sent: '579' },
    })
    expect(messages.slice(0, 6)).toEqual([
      'CQ TEST K1ABC',
      '57N RI',
      'TU K1ABC TEST',
      'K1ABC',
      'W1AW',
      'W1AW 57N RI',
    ])
  })

  it('sends RST alone for DX and a region for Mobile', async () => {
    const dx = await render('run', { ...wveRef, stationType: 'dx', region: '2' })
    const mobile = await render('run', { ...wveRef, stationType: 'mobile', region: 2 })
    expect(dx.messages[1]).toBe('5NN')
    expect(dx.messages[5]).toBe('W1AW 5NN')
    expect(mobile.messages[1]).toBe('5NN 2')
    expect(mobile.messages[5]).toBe('W1AW 5NN 2')
  })

  it.each([
    { type },
    { ...wveRef, type: 'other-contest' },
    { ...wveRef, section: '' },
    { ...wveRef, stationType: 'mobile' },
  ])('prompts for a missing sent exchange in %j', async (ref) => {
    const { messages, labels } = await render('run', ref)
    expect([messages[1], messages[5], labels?.[1]]).toEqual(['', '', 'Set sent exchange'])
  })

  it.each(['W1A', 'W1A?'])('asks for %s again before sending the exchange', async (call) => {
    const { messages } = await render('run', wveRef, {
      their: { call: 'W1A' },
      callField: { call, fullCall: '', partial: call },
    })
    expect([messages[4], messages[5]]).toEqual(['W1A?', 'W1A?'])
  })
})
