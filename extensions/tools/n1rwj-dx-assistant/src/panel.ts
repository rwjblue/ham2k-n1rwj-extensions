// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type {
  PanelEnvironment,
  PanelHook,
  PanelScene,
  PanelSceneControl,
  PanelSceneLayoutNode,
} from '@ham2k/extension-sdk'
import manifest from '../manifest.json'
import type { Expedition, ExpeditionSnapshot } from './expeditions.ts'
import {
  type createFollows,
  type Follow,
  type FollowProgress,
  readFollowProgress,
  withCurrentExpedition,
} from './follows.ts'

const pageSize = 8
const bands = [
  '160m',
  '80m',
  '60m',
  '40m',
  '30m',
  '20m',
  '17m',
  '15m',
  '12m',
  '10m',
  '6m',
  '4m',
  '2m',
  '70cm',
]
const modes = ['CW', 'SSB', 'PHONE', 'DATA', 'FT8', 'FT4', 'RTTY', 'FM', 'AM']
const modeLabels: Record<string, string> = { PHONE: 'Any phone mode', DATA: 'Any data mode' }
const initialConfig = {
  tab: 'expeditions',
  query: '',
  page: 0,
  selected: '',
  band: '',
  mode: '',
}
type PanelState = typeof initialConfig

type Dependencies = {
  data: () => ExpeditionSnapshot
  follows: ReturnType<typeof createFollows>
  now: () => number
}

function readState(config: Record<string, unknown>): PanelState {
  return {
    tab: config.tab === 'following' ? 'following' : 'expeditions',
    query: typeof config.query === 'string' ? config.query.trim().slice(0, 80) : '',
    page:
      typeof config.page === 'number' && Number.isSafeInteger(config.page)
        ? Math.max(0, config.page)
        : 0,
    selected: typeof config.selected === 'string' ? config.selected : '',
    band: typeof config.band === 'string' && bands.includes(config.band) ? config.band : '',
    mode: typeof config.mode === 'string' && modes.includes(config.mode) ? config.mode : '',
  }
}

function utcDay(now: number) {
  return new Date(now).toISOString().slice(0, 10)
}

function scheduleText(expedition: Expedition, today: string) {
  const { start, end } = expedition
  if (end && end < today) return `Ended ${end}`
  if (start && start > today)
    return end && end !== start ? `${start} to ${end} UTC` : `Starts ${start} UTC`
  if (end) return `Scheduled through ${end} UTC`
  return start ? `Announced from ${start} UTC` : 'Dates unannounced'
}

function orderDate(expedition: Expedition, today: string) {
  if (expedition.start && expedition.start > today) return `1${expedition.start}`
  if (expedition.end) return `0${expedition.end}`
  return '2'
}

function upcoming(expeditions: readonly Expedition[], today: string, query: string) {
  const search = query.toUpperCase()
  return expeditions
    .filter(
      (entry) =>
        (!entry.end || entry.end >= today) &&
        `${entry.call} ${entry.entity}`.toUpperCase().includes(search),
    )
    .sort(
      (a, b) =>
        orderDate(a, today).localeCompare(orderDate(b, today)) || a.call.localeCompare(b.call),
    )
}

function choiceOptions(
  values: readonly string[],
  any: string,
  labels: Record<string, string> = {},
) {
  return [
    { value: '', label: any },
    ...values.map((value) => ({ value, label: labels[value] ?? value })),
  ]
}

function targetLabel(follow: Follow) {
  return (
    [follow.band, follow.mode && (modeLabels[follow.mode] ?? follow.mode)]
      .filter(Boolean)
      .join(' · ') || 'Any contact'
  )
}

function followStatus(follow: Follow, progress: FollowProgress, today: string) {
  if (progress.worked) return progress.lotwConfirmed ? 'Worked · LoTW confirmed' : 'Worked'
  if (follow.expedition.end && follow.expedition.end < today) return 'Expedition ended'
  return progress.known ? 'Watching' : 'Waiting for log history'
}

function nativeList(environment?: PanelEnvironment) {
  const width = Math.max(1, Math.min(8192, environment?.width ?? 420))
  const height = Math.max(1, Math.min(8192, environment?.height ?? 600))
  const insets = environment?.safeInsets ?? { top: 0, right: 0, bottom: 0, left: 0 }
  const typeSize = environment?.typography.body.scaledFontSize ?? 14
  const scene: PanelScene = { version: 1, width, height, values: {}, layers: [], controls: [] }
  const rows: PanelSceneLayoutNode[] = []

  function control(control: PanelSceneControl) {
    scene.controls?.push(control)
    return { control: control.id }
  }

  return {
    control,
    row(node: PanelSceneLayoutNode, slots = 1) {
      rows.push({ ...node, span: [1, slots] })
    },
    scene(strings: Record<string, string>): PanelScene {
      return {
        ...scene,
        strings,
        layout: {
          grid: rows,
          columns: 1,
          unit: [
            Math.max(172, width - insets.left - insets.right - 24),
            Math.max(44, Math.ceil(typeSize * 1.4 + 16)),
          ],
          gap: 4,
          padding: [12 + insets.left, 8 + insets.top, 12 + insets.right, 8 + insets.bottom],
        },
      }
    },
  }
}

export function createExpeditionPanel(deps: Dependencies): PanelHook {
  return {
    async getPanels() {
      return [
        {
          key: 'expeditions',
          title: manifest.name,
          description: 'Browse DXpeditions and track the contacts you want to make.',
          icon: 'earth',
          on: ['qsoLogged', 'tick:30'],
          config: Object.keys(initialConfig),
          initialConfig,
        },
      ]
    },
    async render(args, ctx) {
      const state = readState(args.config)
      const now = args.clock?.nowMillis ?? deps.now()
      const today = utcDay(now)
      const snapshot = deps.data()
      const list = nativeList(args.environment)
      const { query, band, mode } = state
      const strings = { query, band, mode }
      const text = (id: string, label: string, style: 'title' | 'body' | 'label' = 'body') =>
        list.control({ id, kind: 'nativeText', label, style })
      const button = (
        id: string,
        label: string,
        event: string,
        variant: 'text' | 'tonal' = 'text',
        disabled = false,
      ) => list.control({ id, label, event, kind: 'nativeButton', variant, disabled })

      const selected = snapshot.expeditions.find((entry) => entry.id === state.selected)
      if (selected) {
        list.row(text('target-title', `Follow ${selected.call}`, 'title'))
        list.row(
          text('target-summary', `${selected.entity} · ${scheduleText(selected, today)}`, 'label'),
        )
        list.row(
          list.control({
            id: 'target-band',
            kind: 'nativeDropdown',
            label: 'Target band',
            value: 'band',
            event: 'band',
            options: choiceOptions(bands, 'Any band'),
          }),
        )
        list.row(
          list.control({
            id: 'target-mode',
            kind: 'nativeDropdown',
            label: 'Target mode',
            value: 'mode',
            event: 'mode',
            options: choiceOptions(modes, 'Any mode', modeLabels),
          }),
        )
        list.row(button('add', 'Follow until worked', 'add', 'tonal'))
        list.row(button('cancel', 'Cancel', 'cancel'))
        return { kind: 'scene', scene: list.scene(strings) }
      }

      list.row({
        row: [
          {
            ...button(
              'expeditions',
              'Expeditions',
              'tab:expeditions',
              state.tab === 'expeditions' ? 'tonal' : 'text',
            ),
            flex: 1,
          },
          {
            ...button(
              'following',
              'Following',
              'tab:following',
              state.tab === 'following' ? 'tonal' : 'text',
            ),
            flex: 1,
          },
        ],
        spacing: 4,
      })

      let total = 0
      if (state.tab === 'following') {
        const follows = (await deps.follows.read()).map((follow) =>
          withCurrentExpedition(follow, snapshot.expeditions),
        )
        total = follows.length
        const page = Math.min(state.page, Math.max(0, Math.ceil(total / pageSize) - 1))
        const visible = follows.slice(page * pageSize, (page + 1) * pageSize)
        const progress = await Promise.all(visible.map((follow) => readFollowProgress(follow, ctx)))
        if (!total) list.row(text('empty', 'Follow an expedition to see its progress here.'))
        for (const [index, follow] of visible.entries()) {
          const { expedition } = follow
          list.row(
            {
              row: [
                {
                  column: [
                    text(
                      `follow-name-${index}`,
                      `${expedition.call} · ${expedition.entity}`,
                      'title',
                    ),
                    text(
                      `follow-status-${index}`,
                      `${targetLabel(follow)} · ${followStatus(follow, progress[index], today)}`,
                      'label',
                    ),
                  ],
                  flex: 1,
                  crossAxisAlignment: 'start',
                  mainAxisAlignment: 'center',
                  spacing: 2,
                },
                button(`remove-${index}`, 'Remove', `remove:${follow.id}`),
              ],
              spacing: 4,
              crossAxisAlignment: 'center',
            },
            2,
          )
        }
      } else {
        list.row(
          list.control({
            id: 'search',
            kind: 'nativeTextField',
            label: 'Search expeditions',
            placeholder: 'Callsign or entity',
            value: 'query',
            event: 'search',
          }),
        )
        const entries = upcoming(snapshot.expeditions, today, state.query)
        total = entries.length
        const page = Math.min(state.page, Math.max(0, Math.ceil(total / pageSize) - 1))
        const visible = entries.slice(page * pageSize, (page + 1) * pageSize)
        if (!total)
          list.row(
            text(
              'empty',
              snapshot.generatedAt === null
                ? 'Get the expedition list in Settings → Data Files.'
                : 'No expeditions match.',
            ),
            2,
          )
        for (const [index, expedition] of visible.entries()) {
          const modes = expedition.modes.join(' / ')
          const details = [scheduleText(expedition, today), modes, expedition.lotw && 'LoTW listed']
            .filter(Boolean)
            .join(' · ')
          list.row(
            {
              row: [
                {
                  column: [
                    text(
                      `expedition-name-${index}`,
                      `${expedition.call} · ${expedition.entity}`,
                      'title',
                    ),
                    text(`expedition-dates-${index}`, details, 'label'),
                  ],
                  flex: 1,
                  crossAxisAlignment: 'start',
                  mainAxisAlignment: 'center',
                  spacing: 2,
                },
                button(`follow-${index}`, 'Follow', `select:${expedition.id}`),
              ],
              spacing: 4,
              crossAxisAlignment: 'center',
            },
            2,
          )
        }
      }

      const pages = Math.max(1, Math.ceil(total / pageSize))
      const page = Math.min(state.page, pages - 1)
      if (pages > 1) {
        list.row({
          row: [
            button('previous', 'Previous', 'previous', 'text', page <= 0),
            { ...text('page', `${page + 1} of ${pages}`, 'label'), flex: 1 },
            button('next', 'Next', 'next', 'text', page + 1 >= pages),
          ],
          spacing: 4,
          crossAxisAlignment: 'center',
        })
      }
      if (state.tab === 'expeditions' && snapshot.generatedAt !== null) {
        list.row(
          text(
            'source',
            `POTACAT · NG3K, DX-World and DXNews · ${utcDay(snapshot.generatedAt)} UTC`,
            'label',
          ),
        )
      }
      return { kind: 'scene', scene: list.scene(strings) }
    },
    async onEvent(args) {
      const state = readState(args.config)
      const { action, phase, text } = args.event
      const now = args.clock?.nowMillis ?? deps.now()
      const { expeditions } = deps.data()
      if (phase === 'commit') {
        if (action === 'search' && typeof text === 'string') {
          return { values: {}, config: { ...state, query: text.trim().slice(0, 80), page: 0 } }
        }
        if (action === 'band' && (text === '' || bands.includes(text ?? '')))
          state.band = text ?? ''
        if (action === 'mode' && (text === '' || modes.includes(text ?? '')))
          state.mode = text ?? ''
        return { values: {}, config: state }
      }
      if (phase !== 'activate') return { values: {} }

      if (action === 'tab:expeditions' || action === 'tab:following') {
        return { values: {}, config: { ...state, tab: action.slice(4), page: 0 } }
      }
      if (action === 'previous') state.page = Math.max(0, state.page - 1)
      if (action === 'next') {
        const count =
          state.tab === 'following'
            ? (await deps.follows.read()).length
            : upcoming(expeditions, utcDay(now), state.query).length
        state.page = Math.max(0, Math.min(state.page + 1, Math.ceil(count / pageSize) - 1))
      }
      const id = action.startsWith('select:') ? action.slice(7) : ''
      if (id && upcoming(expeditions, utcDay(now), '').some((entry) => entry.id === id)) {
        state.selected = id
        state.band = ''
        state.mode = ''
      }
      if (action === 'cancel') state.selected = ''
      if (action === 'add') {
        const expedition = expeditions.find((entry) => entry.id === state.selected)
        if (expedition)
          await deps.follows.add(
            expedition,
            { band: state.band || null, mode: state.mode || null },
            now,
          )
        return { values: {}, config: { ...state, tab: 'following', selected: '', page: 0 } }
      }
      if (action.startsWith('remove:')) {
        await deps.follows.remove(action.slice(7))
        const count = (await deps.follows.read()).length
        state.page = Math.min(state.page, Math.max(0, Math.ceil(count / pageSize) - 1))
      }
      return { values: {}, config: state }
    },
  }
}
