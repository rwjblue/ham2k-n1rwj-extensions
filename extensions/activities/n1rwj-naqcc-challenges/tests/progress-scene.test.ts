import type { PanelEnvironment, PanelScene } from '@ham2k/extension-sdk'
import { describe, expect, it } from 'vitest'
import { CHALLENGES } from '../src/challenges.ts'
import { createProgressScene } from '../src/progress-scene.ts'
import { scoreAlphabet } from '../src/scoring.ts'

const november = CHALLENGES[1]
const calls = ['TWOSILENTPERIODS', 'REDANDGREENSECTORS'].flatMap((phrase, operation) =>
  [...phrase].map(
    (character, index) => `K${operation + 4}X${String.fromCharCode(65 + index)}${character}`,
  ),
)
const score = scoreAlphabet(november.phrases, calls)

function environment(width: number, height: number, scale = 1): PanelEnvironment {
  const type = (fontSize: number) => ({
    fontFamily: 'Roboto',
    fontFamilyFallback: [],
    fontSize,
    scaledFontSize: fontSize * scale,
    fontWeight: 400,
    lineHeight: 1.2,
    letterSpacing: 0,
  })
  return {
    version: 1,
    width,
    height,
    safeInsets: { left: 0, top: 0, right: 0, bottom: 0 },
    brightness: 'light',
    colors: {
      surface: '#fbfcfe',
      surfaceContainer: '#edf4f5',
      onSurface: '#191c1e',
      onSurfaceVariant: '#40484c',
      accent: '#006783',
      primary: '#00536d',
      onPrimary: '#ffffff',
      secondary: '#005faf',
      outline: '#70787d',
      outlineVariant: '#dce6e8',
      error: '#b00020',
      onError: '#ffffff',
    },
    typography: {
      body: type(16),
      label: type(12),
      title: type(23),
      display: type(32),
      mono: { ...type(14), fontFamily: 'RobotoMono' },
    },
    locale: 'en',
    textDirection: 'ltr',
    devicePixelRatio: 2,
    reducedMotion: false,
    highContrast: false,
  }
}

function input(overrides: Partial<Parameters<typeof createProgressScene>[0]> = {}) {
  return {
    environment: environment(730, 650),
    challenge: november,
    score,
    operator: 'N0DEV',
    operationCount: 2,
    coverageNotes: [],
    expandedPhrase: null,
    selectedCharacter: null,
    ...overrides,
  }
}

function scene(overrides?: Parameters<typeof input>[0]): PanelScene {
  const result = createProgressScene(input(overrides))
  if (!result) throw new Error('Expected the panel to render a scene')
  return result
}

const control = (result: PanelScene, id: string) =>
  result.controls?.find((entry) => entry.id === id)
const layer = (result: PanelScene, id: string) => result.layers.find((entry) => entry.id === id)

function paint(result: PanelScene, id: string, attribute: 'fill' | 'stroke' = 'fill'): string {
  return layer(result, id)?.svg?.match(new RegExp(`${attribute}="(#[0-9a-f]{6})"`, 'i'))?.[1] ?? ''
}

function contrast(first: string, second: string): number {
  const luminance = (color: string) => {
    const linear = [1, 3, 5].map((start) => {
      const value = Number.parseInt(color.slice(start, start + 2), 16) / 255
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
    })
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
  }
  const one = luminance(first)
  const two = luminance(second)
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05)
}

describe('NAQCC progress board', () => {
  it('draws per-phrase progress, an expanded letter board and a global need selection', () => {
    const result = scene({ expandedPhrase: 0, selectedCharacter: '1' })
    expect(layer(result, 'progress-value')?.text?.literal).toBe('2 / 4')
    expect(control(result, 'phrase:0')).toMatchObject({
      event: 'phrase:0',
      label: expect.stringContaining('30 of 34 characters covered, 4 left, expanded, needs 1'),
    })
    expect(layer(result, 'phrase:0-track')?.width).toBeGreaterThan(0)
    expect(
      (layer(result, 'phrase:0-fill')?.width ?? 0) / (layer(result, 'phrase:0-track')?.width ?? 1),
    ).toBeCloseTo(30 / 34)
    expect(layer(result, 'phrase:0-chevron')?.icon?.name).toBe('chevron-up')
    expect(layer(result, 'phrase:1-chevron')?.icon?.name).toBe('chevron-down')
    expect(paint(result, 'phrase:0-box', 'stroke')).toBe(
      layer(result, 'character:1-letter')?.text?.color,
    )
    expect(paint(result, 'phrase:2-box', 'stroke')).toBe(input().environment.colors.outlineVariant)
    expect(control(result, 'phrase-detail-heading:0')?.label).toBe('Still needed for this phrase')
    expect(layer(result, 'phrase-detail:0:1-text')?.text?.literal).toBe('1 ×2')
    expect(layer(result, 'phrase-detail:0:9-text')?.text?.literal).toBe('9 ×1')
    expect(control(result, 'phrase-detail:0:1')).toBeUndefined()
    expect(control(result, 'character:1')).toMatchObject({
      event: 'character:1',
      label: '1, 2 needed this month, selected',
    })
    expect(control(result, 'character:T')?.label).toBe('T, 3 needed this month')
    expect(control(result, 'month-selection')?.label).toBe(
      '1 ×2 needed in INTERNATIONAL RADIO CONFERENCE OF 1912',
    )
    expect(control(result, 'log-counts')?.label).toBe('34 qualifying stations · 2 operations read')
    expect(result.controls?.filter(({ event }) => event === 'worksheet')).toEqual([
      expect.objectContaining({
        kind: 'nativeButton',
        id: 'worksheet',
        label: 'Get submission text',
        variant: 'filled',
      }),
    ])
    expect(control(result, 'worksheet')?.y).toBeLessThan(control(result, 'phrase:0')?.y ?? 0)
  })

  it('expands a complete phrase using covered counts and preserves the whole-month board', () => {
    const result = scene({ expandedPhrase: 1 })
    expect(control(result, 'phrase:1')?.label).toContain(
      '16 of 16 characters covered, complete, expanded',
    )
    expect(control(result, 'phrase-detail-heading:1')?.label).toBe('All 16 characters covered')
    expect(layer(result, 'phrase-detail:1:T-text')?.text?.literal).toBe('T ×2')
    expect(layer(result, 'phrase-detail:0:1-text')).toBeUndefined()
    expect(control(result, 'character:1')?.label).toBe('1, 2 needed this month')
    expect(control(result, 'month-selection')).toBeUndefined()
    expect(layer(result, 'phrase:1-label-0')?.text?.literal).toBe('TWO SILENT PERIODS')
    expect(layer(result, 'phrase:1-missing-0')).toBeUndefined()
  })

  it('highlights only the unfilled occurrence of a repeated letter', () => {
    const phrase = 'A/A,  A'
    const result = scene({ score: scoreAlphabet([phrase], ['N0ABC']) })
    const covered = layer(result, 'phrase:0-label-0')
    const missing = layer(result, 'phrase:0-missing-0')
    expect(covered?.text?.literal).toBe('A/A,\u00a0\u00a0\u00a0')
    expect(missing?.text).toMatchObject({
      literal: '\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0A',
      color: '#785000',
      fontFamily: covered?.text?.fontFamily,
      fontWeight: 700,
    })
    expect(missing).toMatchObject({
      x: covered?.x,
      y: covered?.y,
      width: covered?.width,
      height: covered?.height,
    })
    expect(control(result, 'phrase:0')?.label).toContain(
      'A/A,  A, 2 of 3 characters covered, 1 left, collapsed',
    )
  })

  it('keeps each glyph and its assigned color when a narrow phrase wraps', () => {
    const phrase = 'ALPHA, ALPHA / BETA — ALPHA 1912'
    const result = scene({
      environment: environment(270, 260, 1.5),
      score: scoreAlphabet([phrase], ['N0ABC']),
    })
    const normal = result.layers.filter(({ id }) => id.startsWith('phrase:0-label-'))
    expect(normal.length).toBeGreaterThan(1)
    const restored = normal
      .map((line, index) => {
        const missing = layer(result, `phrase:0-missing-${index}`)
        expect(missing).toMatchObject({ x: line.x, y: line.y, width: line.width })
        const amberGlyphs = [...(missing?.text?.literal ?? '')]
        return [...(line.text?.literal ?? '')]
          .map((glyph, column) => (glyph === '\u00a0' ? amberGlyphs[column] : glyph))
          .join('')
          .replace(/\u00a0/g, ' ')
      })
      .join('')
    expect(restored).toBe(phrase)
  })

  it('keeps the same type and line breaks when the last character is filled', () => {
    const env = environment(320, 420)
    const incomplete = scoreAlphabet(['ROUND THE CLOCK AND BACK AGAIN'], ['N0ABC'])
    const phrase = incomplete.phrases[0]
    const complete = {
      ...incomplete,
      missing: [],
      phrases: [
        {
          ...phrase,
          complete: true,
          characters: phrase.characters.map((character) => ({ ...character, call: 'N0ABC' })),
        },
      ],
    }
    const lineGeometry = (result: PanelScene) => {
      // The submission action appears above the list on first completion.
      const rowTop = layer(result, 'phrase:0-box')?.y ?? 0
      return result.layers
        .filter(({ id }) => id.startsWith('phrase:0-label-'))
        .map(({ x, y, width, height, text }) => ({
          x,
          y: y - rowTop,
          width,
          height,
          size: text?.size,
          font: text?.fontFamily,
          weight: text?.fontWeight,
        }))
    }
    expect(lineGeometry(scene({ environment: env, score: complete }))).toEqual(
      lineGeometry(scene({ environment: env, score: incomplete })),
    )
  })

  it('shows the countdown in the header when supplied', () => {
    expect(control(scene(), 'countdown')).toBeUndefined()
    const wide = scene({ countdown: '8 hours left' })
    const narrow = scene({
      environment: environment(270, 260, 1.5),
      countdown: 'Challenge ended',
    })
    expect(control(wide, 'countdown')?.label).toBe('8 hours left')
    expect(control(narrow, 'countdown')?.label).toBe('Challenge ended')
    for (const result of [wide, narrow]) {
      const countdown = control(result, 'countdown')
      expect(countdown?.y).toBeGreaterThan(control(result, 'challenge-title')?.y ?? 0)
      expect(countdown?.y).toBeLessThan(control(result, 'phrase:0')?.y ?? 0)
    }
  })

  it.each([
    { brightness: 'light', highContrast: false },
    { brightness: 'dark', highContrast: false },
    { brightness: 'light', highContrast: true },
    { brightness: 'dark', highContrast: true },
  ] as const)(
    'distinguishes needed, covered and selected states in $brightness (high contrast $highContrast)',
    ({ brightness, highContrast }) => {
      const env = environment(730, 650)
      env.brightness = brightness
      env.highContrast = highContrast
      if (brightness === 'dark') {
        Object.assign(env.colors, {
          surface: '#171f23',
          surfaceContainer: '#222e34',
          onSurface: '#e8eff1',
          onSurfaceVariant: '#acbdc4',
          outline: '#89969b',
          outlineVariant: '#3c505a',
        })
      }
      const result = scene({ environment: env, expandedPhrase: 1, selectedCharacter: '1' })
      const pending = scene({ environment: env, expandedPhrase: 2 })
      const completeInk = layer(result, 'phrase:1-status')?.text?.color ?? ''
      const selectedInk = layer(result, 'character:1-letter')?.text?.color ?? ''
      const neededInk = layer(result, 'character:2-letter')?.text?.color ?? ''

      expect(layer(result, 'phrase:1-status')?.text?.literal).toBe('✓ Complete')
      expect(paint(result, 'phrase:1-fill')).toBe(completeInk)
      expect(paint(result, 'phrase:1-box')).not.toBe(env.colors.surfaceContainer)
      expect(paint(result, 'phrase:2-box')).toBe(env.colors.surfaceContainer)
      expect(paint(result, 'phrase:0-box', 'stroke')).toBe(selectedInk)
      expect(layer(result, 'phrase-detail:1:T-text')?.text?.color).toBe(completeInk)
      expect(layer(pending, 'phrase-detail:2:T-text')?.text?.color).toBe(neededInk)
      expect(new Set([neededInk, selectedInk, completeInk]).size).toBe(3)
      expect(
        new Set([
          paint(result, 'character:1-box'),
          paint(result, 'character:2-box'),
          paint(result, 'phrase-detail:1:T-box'),
        ]).size,
      ).toBe(3)

      for (const [ink, fill] of [
        [completeInk, paint(result, 'phrase:1-box')],
        [completeInk, paint(result, 'phrase-detail:1:T-box')],
        [selectedInk, paint(result, 'character:1-box')],
      ])
        expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5)

      for (const [board, tile, tileInk, surrounding] of [
        [result, 'character:2-box', neededInk, env.colors.surface],
        [pending, 'phrase-detail:2:T-box', neededInk, env.colors.surfaceContainer],
      ] as const) {
        const fill = paint(board, tile)
        const outline = paint(board, tile, 'stroke')
        expect(contrast(tileInk, fill)).toBeGreaterThanOrEqual(7)
        expect(contrast(outline, surrounding)).toBeGreaterThanOrEqual(3)
        expect(contrast(outline, fill)).toBeGreaterThanOrEqual(3)
        expect(layer(board, tile)?.svg).toContain('stroke-width="2"')
      }
    },
  )

  it('wraps rows, character tiles and coverage in a scaled narrow pane', () => {
    const env = environment(312, 240, 1.5)
    env.safeInsets = { left: 12, top: 7, right: 9, bottom: 5 }
    env.highContrast = true
    env.textDirection = 'rtl'
    const result = scene({
      environment: env,
      expandedPhrase: 2,
      selectedCharacter: 'T',
      coverageNotes: ['HaLo returned its 500-operation limit. More logs may exist.'],
    })
    expect(result.width).toBe(312)
    expect(result.height).toBeGreaterThan(240)
    expect(result.scroll).toEqual({ axis: 'y', value: 'scrollY' })
    expect(
      result.controls
        ?.filter(({ id }) => id.startsWith('progress-label'))
        .map(({ label }) => label)
        .join(' '),
    ).toBe('2 / 4 phrases complete')
    expect(control(result, 'coverage:0-1')?.label).toBeTruthy()
    expect(control(result, 'worksheet')?.y).toBeLessThan(control(result, 'phrase:0')?.y ?? 0)
    expect(layer(result, 'phrase:0-label-1')?.text?.size).toBe(env.typography.mono.fontSize)
    expect(layer(result, 'phrase:2-box')?.svg).toContain('stroke-width="2"')
    expect(control(result, 'character:1')?.y).toBeLessThan(control(result, 'character:Y')?.y ?? 0)
    expect(control(result, 'month-heading')?.y).toBeGreaterThan(control(result, 'phrase:3')?.y ?? 0)
    for (const entry of [...result.layers, ...(result.controls ?? [])]) {
      const { x = 0, y = 0, width = 0, height = 0 } = entry
      expect(x).toBeGreaterThanOrEqual(env.safeInsets.left)
      expect(x + width).toBeLessThanOrEqual(env.width - env.safeInsets.right)
      expect(y).toBeGreaterThanOrEqual(env.safeInsets.top)
      expect(y + height).toBeLessThanOrEqual(result.height - env.safeInsets.bottom)
    }
  })

  it('offers a compact fallback and reserves the worksheet action for completed phrases', () => {
    expect(createProgressScene(input({ environment: environment(200, 500) }))).toBeNull()
    expect(createProgressScene(input({ environment: environment(500, 80) }))).toBeNull()
    const empty = scene({
      score: scoreAlphabet(november.phrases, []),
      selectedCharacter: 'Z',
      operationCount: 0,
    })
    expect(control(empty, 'worksheet')).toBeUndefined()
    expect(control(empty, 'month-selection')).toBeUndefined()
    expect(control(empty, 'log-counts')?.label).toBe('0 qualifying stations · 0 operations read')
  })

  it('keeps the entire alphabet and all of its controls within HaLo scene budgets', () => {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
    const phrases = Array.from({ length: 6 }, () => letters)
    const result = scene({
      challenge: { ...november, phrases },
      score: scoreAlphabet(phrases, []),
      environment: environment(310, 350),
      expandedPhrase: 5,
    })
    expect(result.height).toBeLessThanOrEqual(8192)
    expect(result.layers.length).toBeLessThanOrEqual(512)
    expect(result.controls?.length).toBeLessThanOrEqual(256)
    expect(result.controls?.filter(({ id }) => id.startsWith('character:'))).toHaveLength(36)
    expect(new Set(result.layers.map(({ id }) => id)).size).toBe(result.layers.length)
  })
})
