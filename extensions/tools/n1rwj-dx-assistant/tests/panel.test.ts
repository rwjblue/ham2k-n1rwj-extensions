// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type { HookContext, PanelRenderArgs, PanelSceneEvent } from '@ham2k/extension-sdk'
import { describe, expect, test, vi } from 'vitest'
import type { Expedition } from '../src/expeditions.ts'
import { createFollows } from '../src/follows.ts'
import { createExpeditionPanel } from '../src/panel.ts'

const now = Date.parse('2026-11-30T15:00:00Z')
const expedition: Expedition = {
  id: 'VK9XY:1794000000000',
  call: 'VK9XY',
  entity: 'Christmas Island',
  start: '2026-11-16',
  end: '2026-12-04',
  bands: ['20m', '17m'],
  modes: ['CW', 'FT8'],
  sourceUrl: 'https://example.com/vk9xy',
  lotw: true,
}

function fixture(expeditions: Expedition[] = [expedition]) {
  let settings = {}
  const follows = createFollows(
    {
      getSettings: async () => ({ extensions: { 'extension_n1rwj-dx-assistant': settings } }),
      setSettings: async (values) => {
        settings = { ...settings, ...values }
      },
    },
    'n1rwj-dx-assistant',
  )
  const panel = createExpeditionPanel({
    data: () => ({ expeditions, generatedAt: now }),
    follows,
    now: () => now,
  })
  const history = vi.fn<NonNullable<HookContext['getHistoryForCall']>>().mockResolvedValue([])
  const context = { getHistoryForCall: history } as unknown as HookContext
  let config: PanelRenderArgs['config'] = {}
  const args = (): PanelRenderArgs => ({
    panelKey: 'expeditions',
    operation: {},
    qsoCount: 0,
    reason: 'initial',
    config,
  })

  async function render() {
    const result = await panel.render(args(), context)
    if (result.kind !== 'scene') throw new Error('Expected a native scene')
    return result.scene
  }

  async function event(action: string, text?: string) {
    const result = await panel.onEvent?.(
      {
        ...args(),
        event: {
          controlId: action,
          action,
          text,
          phase: text === undefined ? 'activate' : 'commit',
          sequence: 1,
        } as PanelSceneEvent,
      },
      context,
    )
    if (result?.config) config = result.config
  }
  return { follows, history, render, event }
}

describe('DX Assistant panel', () => {
  test('shows announced operations and search, with LoTW route as optional metadata', async () => {
    const ended = { ...expedition, id: 'PJ4A:1794000000000', call: 'PJ4A', end: '2026-11-29' }
    const panel = fixture([expedition, ended])
    const scene = await panel.render()
    expect(scene.controls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: 'VK9XY · Christmas Island' }),
        expect.objectContaining({ label: expect.stringContaining('LoTW listed') }),
        expect.objectContaining({ event: `select:${expedition.id}` }),
      ]),
    )
    expect(scene.controls?.some((control) => control.label.includes('PJ4A'))).toBe(false)
    await panel.event('search', 'Cocos')
    expect((await panel.render()).controls?.map((control) => control.label)).toContain(
      'No expeditions match.',
    )
  })

  test('follows an exact target and shows worked progress without a LoTW confirmation', async () => {
    const panel = fixture()
    await panel.event(`select:${expedition.id}`)
    expect((await panel.render()).controls?.find((control) => control.id === 'add')?.label).toBe(
      'Follow until worked',
    )
    await panel.event('band', '17m')
    await panel.event('mode', 'CW')
    await panel.event('add')
    expect(await panel.follows.read()).toEqual([
      expect.objectContaining({ expedition, band: '17m', mode: 'CW' }),
    ])
    expect((await panel.render()).controls?.map((control) => control.label)).toContain(
      '17m · CW · Watching',
    )

    const qso = { their: { call: 'VK9XY' }, band: '17m', mode: 'CW', startAtMillis: now }
    panel.history.mockResolvedValue([qso])
    expect((await panel.render()).controls?.map((control) => control.label)).toContain(
      '17m · CW · Worked',
    )
    panel.history.mockResolvedValue([{ ...qso, qsl: { lotw: { received: true } } }])
    expect((await panel.render()).controls?.map((control) => control.label)).toContain(
      '17m · CW · Worked · LoTW confirmed',
    )

    const [follow] = await panel.follows.read()
    await panel.event(`remove:${follow.id}`)
    expect(await panel.follows.read()).toEqual([])
  })
})
