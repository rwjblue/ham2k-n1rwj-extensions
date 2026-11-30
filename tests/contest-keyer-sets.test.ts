import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import type { ExtensionDefinition, JSONValue, KeyerSetsHook } from '@ham2k/extension-sdk'
import { renderTemplate, templateContext } from '@ham2k/extension-sdk'
import { expect, it } from 'vitest'
import { selectExtensions } from '../scripts/lib/extensions.ts'

const contests = [
  { contest: 'SST', type: 'sst', setup: { ourLocation: ' dx ' }, exchange: 'ROB DX' },
  { contest: 'CWT', type: 'cwt', setup: { ourNumber: ' 109 ' }, exchange: 'ROB 109' },
  { contest: 'MST', type: 'mst', setup: {}, exchange: 'ROB 109' },
] as const

it.each(contests)(
  '$contest offers the standalone set and keys the live contest exchange',
  async ({ contest, type, setup, exchange }) => {
    const key = `n1rwj-${type}`
    const [{ dir, manifest }] = await selectExtensions(process.cwd(), key)
    const sharedModules = Object.fromEntries(
      await Promise.all(
        Object.keys(manifest.sharedDependencies ?? {}).map(async (name) => {
          const module = await import(name)
          return [name, name === 'i18next' ? module.default : module]
        }),
      ),
    )
    const definitions: ExtensionDefinition[] = []
    runInNewContext(
      await readFile(`${dir}/build/index.js`, 'utf8'),
      {
        __polo: {
          sharedModules,
          defineExtension: (definition: ExtensionDefinition) => definitions.push(definition),
        },
      },
      { timeout: 5000 },
    )
    expect(definitions).toHaveLength(1)
    const hooks: KeyerSetsHook[] = []
    await definitions[0].onActivation({
      registerHook(category, { hook }) {
        if (category === 'keyerSets') hooks.push(hook as KeyerSetsHook)
      },
      async hostCall(method) {
        throw new Error(`Unexpected host call: ${method}`)
      },
    })
    expect(manifest.api).toBe(21)
    expect(manifest.hooks).toContain('keyerSets')
    expect(hooks).toHaveLength(1)
    const sets = await hooks[0].getSets({}, { online: false, locale: 'en' })

    const standalone = await readFile(`${dir}/build/assets/${contest}.h2kset`, 'utf8')
    expect(standalone).toBe(await readFile(`${dir}/assets/${contest}.h2kset.json`, 'utf8'))
    const { name, messages, labels } = JSON.parse(standalone)
    expect(JSON.parse(standalone)).toMatchObject({ 'ham2k-set': 1, kind: 'cw-messages' })
    expect(sets).toEqual([{ kind: 'cw', id: `${type}-cw`, name, messages, labels }])
    const [set] = sets
    if (set.kind !== 'cw') throw new Error('Expected a CW set')
    const { messages: cwMessages } = set
    expect(set.labels).toHaveLength(8)

    const operationRef = { type, ourName: ' Rob Jackson ', ...setup }
    const qso = {
      their: { call: 'W1AW' },
      refs: [
        { type: 'other-contest', ourSerial: 42 },
        { type: 'mst', ourSerial: 109 },
      ],
    }
    function expand(
      opStyle?: 'run' | 'normal',
      draft: Record<string, JSONValue> = qso,
      ref: Record<string, JSONValue> = operationRef,
    ) {
      return cwMessages.map((message, index) =>
        renderTemplate(
          message,
          templateContext({
            operation: { stationCall: 'n0dev/p, N1DEV', refs: [ref] },
            qso: draft,
            keyer: { messages: cwMessages, current: index + 1, opStyle },
          }),
        ),
      )
    }
    // F2 sends the exchange alone. HaLo sends F5 before it in Run and uses F2
    // by itself to send the exchange in S&P.
    // https://github.com/ham2k/halo/blob/main/docs/design/logging-fields.md#enter-sends-messages
    const styles = [
      ['run', `TU N0DEV/P ${contest}`, `W1AW ${exchange}`, 'Answer'],
      ['normal', 'TU', exchange, 'Repeat exchange'],
    ] as const
    const noName = { ...operationRef, ourName: ' ' }
    for (const [style, thanks, answer, answerLabel] of styles) {
      const rendered = expand(style)
      expect(rendered).toEqual([
        `CQ ${contest} N0DEV/P`,
        exchange,
        thanks,
        'N0DEV/P',
        'W1AW',
        answer,
        'QRS PSE',
        'AGN?',
      ])
      const unconfigured = expand(style, qso, noName)
      expect([unconfigured[1], unconfigured[5]]).toEqual(['', ''])

      function label(index: number, ref: Record<string, JSONValue> = operationRef, draft = qso) {
        return renderTemplate(
          set.labels?.[index] ?? '',
          templateContext({
            operation: { stationCall: 'N0DEV/P', refs: [ref] },
            qso: draft,
            keyer: { messages: cwMessages, opStyle: style },
          }),
        )
      }
      expect(label(1)).toBe(exchange)
      expect(label(1, noName)).toBe(type === 'cwt' ? 'Set CWT exchange' : 'Set exchange name')
      expect(label(5)).toBe(answerLabel)

      if (type === 'cwt') {
        expect(label(1, { ...operationRef, ourNumber: ' ' })).toBe('Set CWT exchange')
        expect(expand(style, qso, { ...operationRef, ourNumber: 'cwa' })[1]).toBe('ROB CWA')
        expect(expand(style, qso, { ...operationRef, ourNumber: 've3' })[1]).toBe('ROB VE3')
      } else if (type === 'sst') {
        expect(label(1, { ...operationRef, ourLocation: ' ' })).toBe('Set exchange location')
        expect(expand(style, qso, { ...operationRef, ourLocation: 'ri' })[1]).toBe('ROB RI')
        expect(expand(style, qso, { ...operationRef, ourLocation: 'on' })[1]).toBe('ROB ON')
      } else {
        const noSerial = { ...qso, refs: [{ type: 'other-contest', ourSerial: 42 }] }
        const firstSerial = { ...qso, refs: [{ type: 'mst', ourSerial: 1 }] }
        const nextSerial = { ...qso, refs: [{ type: 'mst', ourSerial: 110 }] }
        const missing = expand(style, noSerial)
        expect([missing[1], missing[5]]).toEqual(['', ''])
        expect(label(1, operationRef, noSerial)).toBe('Exchange')
        expect(expand(style, firstSerial)[1]).toBe('ROB 1')
        const next = expand(style, nextSerial)
        expect([next[1], next[5]]).toEqual([
          'ROB 110',
          style === 'run' ? 'W1AW ROB 110' : 'ROB 110',
        ])
      }
    }

    expect(expand()).toEqual(expand('normal'))
    const station = expand('run', { ...qso, our: { call: 'n1dev' } })
    expect([station[0], station[2], station[3]]).toEqual([
      `CQ ${contest} N1DEV`,
      `TU N1DEV ${contest}`,
      'N1DEV',
    ])
    expect(expand('run', qso, { ...operationRef, type: 'other-contest' })[1]).toBe('')
    for (const call of ['W1A', 'W1A?']) {
      const draft = { ...qso, callField: { call, fullCall: '', partial: call } }
      const run = expand('run', draft)
      const search = expand('normal', draft)
      expect([run[4], run[5]]).toEqual(['W1A?', 'W1A?'])
      expect([search[4], search[5]]).toEqual(['W1A?', exchange])
    }
  },
)
