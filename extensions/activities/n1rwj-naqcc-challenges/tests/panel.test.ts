// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type {
  HookContext,
  JSONValue,
  OperationSummary,
  PanelContent,
  PanelEnvironment,
  PanelRenderArgs,
  PanelSceneEvent,
  ResultMessage,
} from '@ham2k/extension-sdk'
import { expect, it, vi } from 'vitest'
import { createChallengeData } from '../src/challenge-data.ts'
import { CHALLENGES, challengeCountdown } from '../src/challenges.ts'
import { createChallengeHistory, readChallengeLog } from '../src/log.ts'
import { createPanel } from '../src/panel.ts'

const november = CHALLENGES[1]
const workedAt = Date.UTC(2026, 10, 5)

it.each([
  [27 * 60, '1 day 3 hours left'],
  [24 * 60, '1 day left'],
  [5 * 60, '5 hours left'],
  [5 * 60 + 1, '5 hours 1 minute left'],
  [60, '1 hour left'],
  [30, '30 minutes left'],
  [0.5, 'Less than a minute left'],
  [0, 'Challenge ended'],
  [-1, 'Challenge ended'],
])('formats the UTC challenge deadline %s minutes away', (minutes, label) => {
  expect(challengeCountdown(november.end, november.end - minutes * 60_000)).toBe(label)
})

function operation(uuid: string, fields: Partial<OperationSummary> = {}): OperationSummary {
  return {
    uuid,
    stationCall: 'N0DEV',
    title: uuid,
    refs: [],
    grid: null,
    qsoCount: 1,
    startAtMillisMin: november.start,
    startAtMillisMax: november.end,
    open: false,
    front: false,
    ...fields,
  }
}

type Qso = Record<string, JSONValue>
function contact(call: string, fields: Qso = {}): Qso {
  return {
    their: { call },
    mode: 'CW',
    band: '20m',
    startAtMillis: workedAt,
    power: 5,
    ...fields,
  }
}

function mockLog(operations: OperationSummary[], rows: Record<string, Qso[] | null>) {
  return {
    online: false,
    listOperations: vi.fn<NonNullable<HookContext['listOperations']>>(async () => operations),
    getQsos: vi.fn<NonNullable<HookContext['getQsos']>>(async (uuid) => rows[uuid]),
  }
}

const home: PanelRenderArgs = {
  reason: 'visible',
  panelKey: 'monthly-alphabet',
  operation: {},
  qsoCount: 0,
  config: {},
  clock: { nowMillis: workedAt, realNowMillis: workedAt },
}

const textStyle = {
  fontFamily: 'Roboto',
  fontFamilyFallback: [],
  fontSize: 14,
  scaledFontSize: 14,
  fontWeight: 400,
  lineHeight: 1.2,
  letterSpacing: 0,
}

const environment: PanelEnvironment = {
  version: 1,
  width: 500,
  height: 700,
  safeInsets: { left: 0, right: 0, top: 0, bottom: 0 },
  brightness: 'light',
  colors: {
    surface: '#FBFCFE',
    surfaceContainer: '#EEEEEE',
    onSurface: '#191C1E',
    onSurfaceVariant: '#40484C',
    accent: '#006783',
    primary: '#006783',
    onPrimary: '#FFFFFF',
    secondary: '#005FAF',
    outline: '#70787D',
    outlineVariant: '#DCE6E8',
    error: '#B00020',
    onError: '#FFFFFF',
  },
  typography: {
    body: textStyle,
    label: textStyle,
    title: textStyle,
    display: textStyle,
    mono: textStyle,
  },
  locale: 'en',
  textDirection: 'ltr',
  devicePixelRatio: 1,
  reducedMotion: false,
  highContrast: false,
}

const nativeHome = { ...home, environment, instanceId: 'test-placement' }

function sceneControl(content: PanelContent, id: string) {
  if (content.kind !== 'scene') throw new Error('Expected a native progress scene')
  return content.scene.controls?.find((control) => control.id === id)
}

function activation(controlId: string, sequence: number, action = controlId): PanelSceneEvent {
  return { controlId, action, phase: 'activate', sequence }
}

function worksheetLog() {
  return mockLog([operation('portable'), operation('at-home')], {
    portable: ['K1TWO', 'K1SIL', 'K1ENT'].map((call) => contact(call)),
    'at-home': ['K1PER', 'K1IOD', 'K1S'].map((call) => contact(call)),
  })
}

function panelSource(call = 'N0DEV') {
  return {
    operatorCall: async () => call,
    showMessage: vi.fn<(message: ResultMessage) => Promise<void>>(async () => {}),
  }
}

it('selects contacts across operations by UTC timestamp, operator, power, mode and contest evidence', async () => {
  const ctx = mockLog(
    [
      operation('archived', { startAtMillisMax: november.start - 1 }),
      operation('portable', {
        stationCall: 'N0DEV/P',
        refs: [{ type: 'pota', ref: 'US-0001' }],
      }),
      operation('at-home'),
      operation('contest', { refs: [{ type: 'cqww', contest: true }] }),
      operation('skcc-wes', { refs: [{ type: 'skcc', ref: 'wes:2026-11' }] }),
      operation('offline'),
    ],
    {
      portable: [
        contact('K1ONE/P', { startAtMillis: november.start, power: '.5' }),
        contact('K1BAD', { startAtMillis: november.end }),
        contact('K1LOW', { power: null, their: { call: 'K1LOW', power: 5 } }),
        contact('K1ZER', { power: 0 }),
        contact('K1NEG', { power: -1 }),
        contact('K1UNK', { power: 'QRP' }),
        contact('K1QRO', { power: 5.1 }),
        contact('K1QRX', { mode: 'SSB' }),
        contact('K1END', { band: 'event' }),
      ],
      'at-home': [
        contact('K1TWO', { our: { call: 'W1CLB', operatorCall: 'N0DEV' } }),
        contact('K1TWO/P'),
        contact('K1DEL', { deleted: true }),
        contact('K1BAD', { our: { call: 'N0DEV', operatorCall: 'N9ABC' } }),
        contact('K1BAD', { refs: [{ type: 'cwt', contest: true }] }),
        contact('K1TEST/T'),
      ],
      contest: [
        contact('K1CWT'),
        contact('K1QRO', { power: 100 }),
        contact('K1UNK', { power: null }),
      ],
      'skcc-wes': [contact('K1WES')],
      offline: null,
    },
  )
  const report = await readChallengeLog(ctx, november, 'N0DEV')
  expect(ctx.listOperations).toHaveBeenCalledWith({ limit: 500 })
  expect(ctx.getQsos).not.toHaveBeenCalledWith('archived')
  expect(report).toEqual({
    calls: ['K1ONE/P', 'K1TWO', 'K1TWO/P'],
    operationCount: 4,
    contestCount: 3,
    coverageNotes: [expect.stringContaining('1 matching operation')],
  })
})

it('discloses when the operation cap can hide logs', async () => {
  const noQsos = Array.from({ length: 500 }, (_, index) =>
    operation(String(index), { qsoCount: 0 }),
  )
  const ctx = mockLog(noQsos, {})
  const report = await readChallengeLog(ctx, november, 'N0DEV')
  expect(report.coverageNotes).toEqual([expect.stringContaining('500-operation limit')])
  expect(ctx.getQsos).not.toHaveBeenCalled()
})

it('still has complete monthly coverage when the capped list reaches earlier contacts', async () => {
  const entries = [
    operation('current', { startAtMillisMax: workedAt }),
    ...Array.from({ length: 499 }, (_, index) =>
      operation(String(index), {
        startAtMillisMin: november.start - 2,
        startAtMillisMax: november.start - 1,
      }),
    ),
  ]
  const ctx = mockLog(entries, { current: [contact('K1ONE')] })
  const review = await readChallengeLog(ctx, november, 'N0DEV')
  expect(review.calls).toEqual(['K1ONE'])
  expect(review.coverageNotes).toEqual([])
  expect(ctx.getQsos).toHaveBeenCalledTimes(1)
})

it('excludes specific SKCC sprints while counting casual CW in the same month', async () => {
  const review = await readChallengeLog(
    mockLog(
      [operation('home'), operation('asia', { refs: [{ type: 'skcc', ref: 'sksa:2026-11' }] })],
      {
        home: [
          contact('K1ONE'),
          contact('K1EUR', { refs: [{ type: 'skcc', ref: 'skse:2026-11' }] }),
          contact('K1SSS', { refs: [{ type: 'skcc', ref: 'sss:2026-11' }] }),
          contact('K1QSO', { refs: [{ type: 'skcc', ref: 'qso-party:2026' }] }),
        ],
        asia: [contact('K1ASA')],
      },
    ),
    november,
    'N0DEV',
  )
  expect(review.calls).toEqual(['K1ONE', 'K1SSS'])
  expect(review.contestCount).toBe(3)
})

it('recognizes sprint participation recorded on either side of a saved or imported SKCC QSO', async () => {
  const ctx = mockLog([operation('home')], {
    home: [
      contact('K1MY', { our: { skcc: { event: 'sks:2026-11' } } }),
      contact('K1RX', { their: { call: 'K1RX', skcc: { event: 'wes:2026-11' } } }),
      contact('K1EUR', { refs: [{ type: 'skcc', ref: '12345', event: 'skse:2026-11' }] }),
      contact('K1AS', { refs: [{ type: 'skcc', ref: '', our: { event: 'sksa:2026-11' } }] }),
      contact('K1GEN', { refs: [{ type: 'skcc', ref: '12346', event: 'general' }] }),
      contact('K1SSS', { their: { call: 'K1SSS', skcc: { event: 'sss:2026-11' } } }),
    ],
  })
  const review = await readChallengeLog(ctx, november, 'N0DEV')
  expect(review.calls).toEqual(['K1GEN', 'K1SSS'])
  expect(review.contestCount).toBe(4)
})

it('rereads the log after an edit that arrives during an older read', async () => {
  const ctx = mockLog([operation('home')], { home: [contact('K1ONE'), contact('K1TWO')] })
  let finishFirstRead: (contacts: Qso[]) => void = () => {
    throw new Error('The initial read has not started')
  }
  ctx.getQsos.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishFirstRead = resolve
      }),
  )
  const history = createChallengeHistory()
  const first = history.read(ctx, november, 'N0DEV')
  await vi.waitFor(() => expect(ctx.getQsos).toHaveBeenCalledTimes(1))

  const refreshed = history.read(ctx, november, 'N0DEV', true)
  expect(history.read(ctx, november, 'N0DEV', true)).toBe(refreshed)
  finishFirstRead([contact('K1ONE')])
  expect((await first).calls).toEqual(['K1ONE'])
  expect((await refreshed).calls).toEqual(['K1ONE', 'K1TWO'])
  expect(ctx.getQsos).toHaveBeenCalledTimes(2)
})

it('offers a monthly submission and keeps its manual copy view selectable', async () => {
  const panel = createPanel(panelSource())
  const ctx = worksheetLog()

  await expect(panel.getPanels({}, ctx)).resolves.toEqual([
    expect.objectContaining({ on: ['operation', 'qsoLogged', 'tick:60'] }),
  ])
  const progress = await panel.render(home, ctx)
  expect(progress).toMatchObject({
    kind: 'markdown',
    content: expect.stringContaining('1 / 4 phrases complete'),
    menu: expect.arrayContaining([
      { label: 'Get submission text', event: 'worksheet' },
      { label: 'Copy submission text', event: 'copy-submission' },
    ]),
  })
  if (progress.kind !== 'markdown') throw new Error('Expected the text fallback')
  expect(progress.content).toContain('Choose **Get submission text** in the panel menu')

  const copy = await panel.onEvent?.(
    { ...home, event: activation('menu', 1, 'copy-submission') },
    ctx,
  )
  expect(copy).toEqual({ values: {}, config: { view: 'worksheet' } })
  const report = await panel.render({ ...home, config: { ...copy?.config } }, ctx)
  expect(report.kind).toBe('markdown')
  if (report.kind !== 'markdown') throw new Error('Expected a worksheet')
  expect(report.content).toMatch(/^# Copy submission text\n/)
  expect(report.content).toContain('**Back to progress** in the panel menu')
  expect(report.content).toContain('| **To** | `charlie.wilber@gmail.com` |')
  expect(report.content).toContain('1 of 4 phrases complete')
  expect(report.content).toContain('Due 2026-12-10 at 24:00 UTC')
  expect(report.content).toContain(`[Monthly submission instructions](${november.source})`)
  expect(report.content).toContain('[Open email draft](mailto:')
  expect(report.content).toContain('| **Subject** | N0DEV NAQCC November 2026 Challenge |')
  expect(report.content).toContain('**Body**\n\n**TWOSILENTPERIODS** `- ')
  const calls = /\*\*TWOSILENTPERIODS\*\* `- ([^`]+)`/.exec(report.content)?.[1]
  expect(calls?.split(' ')).toHaveLength('TWOSILENTPERIODS'.length)
  expect(report.content).not.toContain('**REDANDGREENSECTORS**')
  expect(ctx.listOperations).toHaveBeenCalledOnce()

  await panel.render({ ...home, reason: 'qsoLogged' }, ctx)
  expect(ctx.listOperations).toHaveBeenCalledTimes(2)
})

it('prefills the dialog draft from the same text shown in the manual copy view', async () => {
  const source = panelSource('N0DEV/P')
  const panel = createPanel(source)
  const calls = ['TWOSILENTPERIODS', 'REDANDGREENSECTORS'].flatMap((phrase, index) =>
    [...phrase].map((character, slot) =>
      contact(`K${index + 4}X${String.fromCharCode(65 + slot)}${character}/P`),
    ),
  )
  const ctx = mockLog([operation('home')], { home: calls })
  await panel.onEvent?.({ ...nativeHome, event: activation('worksheet', 1) }, ctx)
  const dialog = source.showMessage.mock.calls[0]?.[0]
  expect(dialog).toMatchObject({ presentation: 'dialog', title: 'NAQCC submission email' })
  const report = await panel.render({ ...nativeHome, config: { view: 'worksheet' } }, ctx)
  if (report.kind !== 'markdown') throw new Error('Expected a worksheet')
  const subject = /^\| \*\*Subject\*\* \| ([^|]+) \|$/m.exec(report.content)?.[1]
  expect(subject).toBe('N0DEV/P NAQCC November 2026 Challenge')
  const preview = /\*\*Body\*\*\n\n([\s\S]+?)\n\n/.exec(report.content)?.[1]
  expect(dialog?.text).toContain(preview)
  const lines = preview?.split('\\\n').map((line) => line.replace(/\*\*|`/g, ''))
  expect(lines).toEqual([
    expect.stringMatching(/^TWOSILENTPERIODS - /),
    expect.stringMatching(/^REDANDGREENSECTORS - /),
  ])
  expect(lines?.join('\n')).toContain('/P')
  const action = dialog?.actions?.[0]
  if (action?.type !== 'link') throw new Error('Expected the email draft action')
  const href = action.url
  expect(report.content).toContain(`[Open email draft](${href})`)
  expect(href).toContain('%0D%0A')
  expect(href).toContain('%2F')
  const draft = new URL(href)
  expect(draft.pathname).toBe('charlie.wilber@gmail.com')
  expect(draft.searchParams.get('subject')).toBe(subject)
  expect(draft.searchParams.get('body')).toBe(lines?.join('\r\n'))
})

it('keeps the full draft available when it exceeds the modal action URL budget', async () => {
  const source = panelSource()
  const panel = createPanel(source)
  const phrases = november.phrases.map((phrase) => phrase.replace(/ /g, ''))
  const contacts = phrases.flatMap((phrase, index) =>
    [...phrase].map((character, slot) =>
      contact(`K${index + 4}X${slot.toString(36).toUpperCase()}${character}LONG/P`),
    ),
  )
  const ctx = mockLog([operation('home')], { home: contacts })

  await panel.onEvent?.({ ...nativeHome, event: activation('worksheet', 1) }, ctx)
  const dialog = source.showMessage.mock.calls[0]?.[0]
  expect(dialog?.actions).toEqual([])
  expect(dialog?.text).toContain('**Copy submission text**')

  const copyPage = await panel.render({ ...home, config: { view: 'worksheet' } }, ctx)
  if (copyPage.kind !== 'markdown') throw new Error('Expected the manual copy view')
  const link = /\[Open email draft\]\((mailto:[^)]+)\)/.exec(copyPage.content)?.[1]
  if (!link) throw new Error('Expected the full draft in the manual copy view')
  expect(link.length).toBeGreaterThan(1024)
  const lines = new URL(link).searchParams.get('body')?.split('\r\n')
  expect(lines?.map((line) => line.split(' - ')[0])).toEqual(phrases)
})

it('shows the countdown and missing glyphs on the text fallback and marks past months ended', async () => {
  const panel = createPanel(panelSource())
  const ctx = worksheetLog()
  const renderAt = (nowMillis: number) =>
    panel.render(
      {
        ...home,
        config: { month: november.month },
        clock: { nowMillis, realNowMillis: nowMillis },
      },
      ctx,
    )
  const active = await renderAt(november.end - 2 * 3_600_000)
  expect(active.kind).toBe('markdown')
  if (active.kind !== 'markdown') throw new Error('Expected the text fallback')
  expect(active.content).toContain('2 hours left')
  expect(active.content).toContain('1**9**1**2**')
  expect(await renderAt(november.end)).toMatchObject({
    kind: 'markdown',
    content: expect.stringContaining('Challenge ended'),
  })
})

it('round-trips native phrase and character selections through the placement config', async () => {
  const panel = createPanel(panelSource())
  const ctx = worksheetLog()
  await expect(panel.getPanels({}, ctx)).resolves.toEqual([
    expect.objectContaining({ config: expect.arrayContaining(['view', 'progress']) }),
  ])

  let args = nativeHome
  const collapsed = await panel.render(args, ctx)
  expect(sceneControl(collapsed, 'phrase:0')).toMatchObject({
    event: 'phrase:0',
    label: expect.stringMatching(/collapsed/i),
  })
  expect(sceneControl(collapsed, 'character:9')).toMatchObject({ event: 'character:9' })

  const click = async (id: string, sequence: number) => {
    const result = await panel.onEvent?.({ ...args, event: activation(id, sequence) }, ctx)
    args = { ...args, config: { ...args.config, ...result?.config } }
    return result
  }

  await expect(click('phrase:0', 1)).resolves.toEqual({
    values: {},
    config: { progress: { month: november.month, expandedPhrase: 0, selectedCharacter: null } },
  })
  const expanded = await panel.render(args, ctx)
  expect(sceneControl(expanded, 'phrase:0')?.label).toMatch(/expanded/i)
  expect(sceneControl(expanded, 'phrase-detail-heading:0')).toBeDefined()

  await expect(click('character:9', 2)).resolves.toEqual({
    values: {},
    config: { progress: { month: november.month, expandedPhrase: 0, selectedCharacter: '9' } },
  })
  const selected = await panel.render(args, ctx)
  expect(sceneControl(selected, 'character:9')?.label).toMatch(/, selected$/i)
  expect(sceneControl(selected, 'phrase:0')?.label).toMatch(/expanded/i)

  await expect(click('phrase:1', 3)).resolves.toEqual({
    values: {},
    config: { progress: { month: november.month, expandedPhrase: 1, selectedCharacter: '9' } },
  })
  const switched = await panel.render(args, ctx)
  expect(sceneControl(switched, 'phrase:0')?.label).toMatch(/collapsed/i)
  expect(sceneControl(switched, 'phrase:1')?.label).toMatch(/expanded/i)

  await expect(click('character:9', 4)).resolves.toEqual({
    values: {},
    config: { progress: { month: november.month, expandedPhrase: 1, selectedCharacter: null } },
  })
  await expect(click('phrase:1', 5)).resolves.toEqual({
    values: {},
    config: { progress: { month: november.month, expandedPhrase: null, selectedCharacter: null } },
  })
  expect(sceneControl(await panel.render(args, ctx), 'phrase:1')?.label).toMatch(/collapsed/i)
  expect(ctx.listOperations).toHaveBeenCalledOnce()
})

it('opens the native dialog without changing the progress board or its selection', async () => {
  const source = panelSource()
  const panel = createPanel(source)
  const ctx = worksheetLog()
  const board = {
    ...nativeHome,
    config: { progress: { month: november.month, expandedPhrase: 0, selectedCharacter: '1' } },
  }
  const progress = await panel.render(board, ctx)
  expect(sceneControl(progress, 'worksheet')).toMatchObject({ event: 'worksheet' })
  expect(progress.form).toMatchObject({ title: 'Challenge settings' })
  expect(progress.menu).toEqual(
    expect.arrayContaining([
      { label: 'Refresh local log', event: 'refresh' },
      { label: 'Review log coverage', event: 'review' },
      { label: 'Get submission text', event: 'worksheet' },
    ]),
  )

  const worksheet = await panel.onEvent?.({ ...board, event: activation('worksheet', 1) }, ctx)
  expect(worksheet).toEqual({ values: {} })
  expect(source.showMessage).toHaveBeenCalledWith(
    expect.objectContaining({
      presentation: 'dialog',
      text: expect.stringContaining('N0DEV NAQCC'),
    }),
  )
  await expect(panel.render(board, ctx)).resolves.toEqual(progress)
  await expect(
    panel.onEvent?.({ ...home, event: activation('menu', 2, 'worksheet') }, ctx),
  ).resolves.toEqual({ values: {} })
  expect(source.showMessage).toHaveBeenCalledTimes(2)

  const review = await panel.onEvent?.({ ...board, event: activation('menu', 3, 'review') }, ctx)
  expect(review).toEqual({ values: {}, config: { view: 'review' } })
  const reviewArgs = { ...nativeHome, config: { ...review?.config } }
  await expect(panel.render(reviewArgs, ctx)).resolves.toMatchObject({
    kind: 'markdown',
    content: expect.stringContaining('excluded by contest markings'),
  })

  const showProgress = await panel.onEvent?.(
    { ...reviewArgs, event: activation('menu', 4, 'progress') },
    ctx,
  )
  expect(showProgress).toEqual({ values: {}, config: { view: 'progress' } })
  const progressArgs = { ...nativeHome, config: { ...showProgress?.config } }
  await expect(panel.render(progressArgs, ctx)).resolves.toMatchObject({ kind: 'scene' })
  expect(ctx.listOperations).toHaveBeenCalledOnce()

  await expect(
    panel.onEvent?.({ ...progressArgs, event: activation('menu', 5, 'refresh') }, ctx),
  ).resolves.toEqual({ values: {} })
  await panel.render(progressArgs, ctx)
  expect(ctx.listOperations).toHaveBeenCalledTimes(2)
})

it('ignores invalid scene events and resets a stale edition selection', async () => {
  const panel = createPanel(panelSource())
  const ctx = worksheetLog()
  const args = {
    ...nativeHome,
    config: {
      month: november.month,
      progress: { month: '2026-10', expandedPhrase: 0, selectedCharacter: '2' },
    },
  }
  const rendered = await panel.render(args, ctx)
  expect(sceneControl(rendered, 'phrase:0')?.label).toMatch(/collapsed/i)
  const events = [
    activation('phrase:12', 1),
    activation('character:QQ', 2),
    activation('character:Q', 3),
    activation('phrase:0', 4, 'worksheet'),
    { ...activation('phrase:0', 5), phase: 'commit' } as const,
  ]
  for (const event of events) {
    await expect(panel.onEvent?.({ ...args, event }, ctx)).resolves.toEqual({ values: {} })
  }
  await expect(
    panel.onEvent?.({ ...args, event: activation('phrase:0', 6) }, ctx),
  ).resolves.toEqual({
    values: {},
    config: { progress: { month: november.month, expandedPhrase: 0, selectedCharacter: null } },
  })
  for (const view of ['worksheet', 'review', 'rules']) {
    await expect(
      panel.onEvent?.(
        { ...args, config: { ...args.config, view }, event: activation('phrase:0', 7) },
        ctx,
      ),
    ).resolves.toEqual({ values: {} })
  }
})

it('lists upcoming phrases without reading operations and gives unsupported builds a clear state', async () => {
  const panel = createPanel(panelSource())
  const ctx = mockLog([], {})
  const upcoming = await panel.render({ ...home, config: { month: '2026-12' } }, ctx)
  expect(upcoming).toMatchObject({
    kind: 'markdown',
    content: expect.stringContaining('Opens 2026-12-01 at 00:00 UTC.'),
  })
  expect(ctx.listOperations).not.toHaveBeenCalled()

  await expect(panel.render(home, { online: false })).resolves.toMatchObject({
    kind: 'markdown',
    content: expect.stringContaining('Cross-operation log access is unavailable'),
  })
})

it('lists downloaded months immediately and preserves existing placement settings', async () => {
  const history = createChallengeHistory()
  const { dataFile, getChallenges } = createChallengeData('n1rwj-naqcc-challenges', history.clear)
  const panel = createPanel(panelSource(), history, getChallenges)
  const legacy = { ...home, config: { month: '2026-11', operator: 'N9LEG' } }
  const ctx = mockLog([], {})
  const initial = await panel.render(legacy, ctx)
  expect(initial.form).toMatchObject({
    key: 'challengeSettings',
    elements: [{ value: '2026-11' }, { value: 'N9LEG' }],
  })
  const january = {
    month: '2027-01',
    title: 'New Year (CW) Challenge',
    phrases: ['A NEW YEAR'],
    source: 'https://naqcc.info/challenges/challenges202701.html',
  }
  const clock = { nowMillis: Date.UTC(2027, 0, 10), realNowMillis: Date.UTC(2027, 0, 10) }
  const selected = {
    ...legacy,
    config: { ...legacy.config, challengeSettings: { month: january.month, operator: '' } },
    clock,
  }
  await expect(panel.render(selected, ctx)).resolves.toMatchObject({
    content: expect.stringContaining('No alphabet challenge is available for 2027-01'),
  })

  dataFile.onLoadRawData?.({ schemaVersion: 1, challenges: [january] })
  const hosted = await panel.render(selected, ctx)
  expect(hosted).toMatchObject({
    content: expect.stringContaining('0 / 1 phrases complete** · N0DEV'),
    form: {
      elements: [
        {
          value: january.month,
          options: expect.arrayContaining([{ value: january.month, label: 'January 2027' }]),
        },
        { value: '' },
      ],
    },
  })
  await expect(panel.render({ ...home, clock }, ctx)).resolves.toMatchObject({
    content: expect.stringContaining(january.title),
  })
})
