// Copyright © 2026 Robert Jackson
// SPDX-License-Identifier: MPL-2.0
import type {
  PanelEnvironment,
  PanelScene,
  PanelSceneControl,
  PanelSceneLayer,
  PanelTypography,
} from '@ham2k/extension-sdk'
import type { AlphabetChallenge } from './challenges.ts'
import { type AlphabetScore, phraseGlyphs } from './scoring.ts'

interface ProgressSceneArgs {
  environment: PanelEnvironment
  challenge: AlphabetChallenge
  score: AlphabetScore
  operator: string
  operationCount: number
  coverageNotes: readonly string[]
  expandedPhrase: number | null
  selectedCharacter: string | null
  countdown?: string
}

type TypographyRole = keyof PanelEnvironment['typography']
type Alignment = 'start' | 'center' | 'end'
type CharacterCount = AlphabetScore['missing'][number]
type PhraseGlyph = ReturnType<typeof phraseGlyphs>[number]

const MAX_DIMENSION = 8192
const MAX_LAYERS = 512
const MAX_CONTROLS = 256

function tint(surface: string, ink: string, amount: number): string {
  const base = Number.parseInt(surface.slice(1), 16)
  const color = Number.parseInt(ink.slice(1), 16)
  const blend = (shift: number) => {
    const background = (base >> shift) & 255
    const foreground = (color >> shift) & 255
    return Math.round(background + (foreground - background) * amount)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${blend(16)}${blend(8)}${blend(0)}`
}

function lineHeight(type: PanelTypography): number {
  return Math.ceil(type.scaledFontSize * type.lineHeight) + 4
}

// Scene text layers are single-line. Reserve space for word wrapping using the
// app's scaled typography because the extension sandbox cannot measure glyphs.
function textWidth(value: string, type: PanelTypography): number {
  let ems = 0
  for (const character of value) {
    if (/[MW@%]/.test(character)) ems += 0.96
    else if (/[ilI1 .,:'’]/.test(character)) ems += 0.39
    else if (/[A-Z0-9]/.test(character)) ems += 0.75
    else ems += 0.64
  }
  return Math.ceil(ems * type.scaledFontSize + value.length * Math.max(0, type.letterSpacing))
}

function wrapped(value: string, width: number, type: PanelTypography): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of value.split(/\s+/)) {
    if (textWidth(word, type) > width) {
      if (line) lines.push(line)
      line = ''
      for (const character of word) {
        if (line && textWidth(line + character, type) > width) {
          lines.push(line)
          line = ''
        }
        line += character
      }
      continue
    }
    const candidate = line ? `${line} ${word}` : word
    if (line && textWidth(candidate, type) > width) {
      lines.push(line)
      line = word
    } else line = candidate
  }
  if (line) lines.push(line)
  return lines
}

function wrapPhrase(glyphs: PhraseGlyph[], columns: number): PhraseGlyph[][] {
  const lines: PhraseGlyph[][] = []
  let start = 0
  while (start < glyphs.length) {
    let end = Math.min(glyphs.length, start + columns)
    if (end < glyphs.length && !/\s/.test(glyphs[end].character)) {
      let breakAt = end
      while (breakAt > start && !/\s/.test(glyphs[breakAt - 1].character)) breakAt--
      if (breakAt > start) end = breakAt
    }
    lines.push(glyphs.slice(start, end))
    start = end
  }
  return lines
}

function characterCounts(characters: readonly { character: string }[]): CharacterCount[] {
  const counts = new Map<string, number>()
  for (const { character } of characters) counts.set(character, (counts.get(character) ?? 0) + 1)
  return [...counts.keys()].sort().map((character) => ({
    character,
    count: counts.get(character) ?? 0,
  }))
}

export function createProgressScene({
  environment,
  challenge,
  score,
  operator,
  operationCount,
  coverageNotes,
  expandedPhrase,
  selectedCharacter,
  countdown,
}: ProgressSceneArgs): PanelScene | null {
  const { width, height, safeInsets, typography, colors, brightness, highContrast, textDirection } =
    environment
  const rtl = textDirection === 'rtl'
  const paneWidth = width - safeInsets.left - safeInsets.right
  const padding = paneWidth < 420 ? 12 : 20
  const usable = Math.min(720, paneWidth - 2 * padding)
  const left = (rtl ? safeInsets.right : safeInsets.left) + (paneWidth - usable) / 2
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width > MAX_DIMENSION ||
    height > MAX_DIMENSION ||
    height - safeInsets.top - safeInsets.bottom < 92 ||
    usable < Math.max(208, typography.body.scaledFontSize * 9)
  )
    return null

  const backgrounds: PanelSceneLayer[] = []
  const layers: PanelSceneLayer[] = []
  const controls: PanelSceneControl[] = []
  const completed = score.phrases.filter((phrase) => phrase.complete).length
  const selected = score.missing.find(({ character }) => character === selectedCharacter)
  const matchingPhrases: string[] = []
  const bodyHeight = lineHeight(typography.body)
  const labelHeight = lineHeight(typography.label)
  const phraseLineHeight = lineHeight(typography.mono)
  // HaLo's Roboto Mono face has equal glyph and space advances across weights.
  // Leave a small width margin for text layout rounding.
  const phraseAdvance =
    typography.mono.scaledFontSize * 0.64 + Math.max(0, typography.mono.letterSpacing)
  const border = highContrast ? colors.outline : colors.outlineVariant
  const borderWidth = highContrast ? 2 : 1
  const dark = brightness === 'dark'
  function statusTone(ink: string) {
    return {
      ink,
      fill: tint(colors.surface, ink, highContrast ? 0.1 : dark ? 0.16 : 0.12),
      outline: highContrast ? ink : tint(colors.surface, ink, 0.45),
    }
  }
  const coveredTone = statusTone(dark ? '#8bd0bd' : '#276c59')
  const missingInk = dark ? '#f5cc85' : '#785000'
  const neededTone = dark
    ? { ink: '#fff1c5', fill: '#62400f', outline: '#d69c45' }
    : { ink: '#4d2c00', fill: '#f6cc76', outline: '#8a5100' }
  const selectedTone = statusTone(dark ? '#8bd6e8' : '#055f77')
  const completeBackground = tint(colors.surfaceContainer, coveredTone.ink, dark ? 0.12 : 0.1)
  let y = safeInsets.top + padding

  const rect = (x: number, y: number, w: number, h: number) => ({
    x: rtl ? width - x - w : x,
    y,
    width: w,
    height: h,
  })

  function box(
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    radius: number,
    stroke?: string,
    strokeWidth = borderWidth,
  ) {
    const inset = stroke ? strokeWidth / 2 : 0
    const borderAttributes = stroke ? ` stroke="${stroke}" stroke-width="${strokeWidth}"` : ''
    return {
      id,
      ...rect(x, y, w, h),
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect x="${inset}" y="${inset}" width="${w - 2 * inset}" height="${h - 2 * inset}" rx="${radius}" fill="${fill}"${borderAttributes}/></svg>`,
    }
  }

  function text(
    id: string,
    literal: string,
    role: TypographyRole,
    x: number,
    y: number,
    w: number,
    color = colors.onSurface,
    align: Alignment = 'start',
    fontWeight?: number,
  ) {
    const type = typography[role]
    layers.push({
      id,
      ...rect(x, y, w, lineHeight(type)),
      text: {
        literal,
        size: type.fontSize,
        fontFamily: type.fontFamily ?? (role === 'mono' ? 'RobotoMono' : undefined),
        fontWeight: fontWeight ?? type.fontWeight,
        lineHeight: type.lineHeight,
        letterSpacing: type.letterSpacing,
        color,
        align,
      },
    })
  }

  function nativeText(
    id: string,
    value: string,
    role: TypographyRole,
    x: number,
    y: number,
    w: number,
    align: Alignment = 'start',
  ): number {
    const type = typography[role]
    const height = lineHeight(type)
    const lines = wrapped(value, w, type)
    for (const [index, label] of lines.entries()) {
      controls.push({
        id: index === 0 ? id : `${id}-${index}`,
        kind: 'nativeText',
        label,
        style: role,
        align,
        ...rect(x, y + index * height, w, height),
      })
    }
    return lines.length * height
  }

  function action(id: string, label: string, x: number, y: number, w: number, h: number) {
    controls.push({ id, kind: 'button', label, event: id, ...rect(x, y, w, h) })
  }

  function tiles(
    prefix: string,
    counts: readonly CharacterCount[],
    x: number,
    top: number,
    w: number,
    interactive: boolean,
    covered = false,
  ): number {
    const gap = 6
    const tileWidth = Math.max(52, textWidth('M ×99', typography.label) + 10)
    const tileHeight = interactive ? Math.max(52, bodyHeight + labelHeight + 8) : labelHeight + 12
    const columns = Math.max(1, Math.floor((w + gap) / (tileWidth + gap)))
    const tileW = Math.min(tileWidth, w)
    for (const [index, { character, count }] of counts.entries()) {
      const tileX = x + (index % columns) * (tileW + gap)
      const tileY = top + Math.floor(index / columns) * (tileHeight + gap)
      const id = `${prefix}:${character}`
      const active = interactive && selected?.character === character
      const tone = active ? selectedTone : covered ? coveredTone : neededTone
      layers.push(
        box(
          `${id}-box`,
          tileX,
          tileY,
          tileW,
          tileHeight,
          tone.fill,
          7,
          active || highContrast ? tone.ink : tone.outline,
          active || covered ? borderWidth : 2,
        ),
      )
      if (interactive) {
        text(`${id}-letter`, character, 'body', tileX, tileY + 3, tileW, tone.ink, 'center')
        text(
          `${id}-count`,
          `×${count}`,
          'label',
          tileX,
          tileY + bodyHeight + 4,
          tileW,
          tone.ink,
          'center',
        )
        action(
          id,
          `${character}, ${count} needed this month${active ? ', selected' : ''}`,
          tileX,
          tileY,
          tileW,
          tileHeight,
        )
      } else {
        text(
          `${id}-text`,
          `${character} ×${count}`,
          'label',
          tileX,
          tileY + 6,
          tileW,
          tone.ink,
          'center',
        )
      }
    }
    return counts.length ? Math.ceil(counts.length / columns) * (tileHeight + gap) - gap : 0
  }

  const scoreLabel = 'phrases complete'
  const scoreValue = `${completed} / ${score.phrases.length}`
  const scoreWidth = Math.max(
    textWidth(scoreValue, typography.display),
    textWidth(scoreLabel, typography.label),
  )
  const splitHeader =
    usable - scoreWidth - 20 >= Math.max(260, typography.title.scaledFontSize * 12)
  const titleWidth = splitHeader ? usable - scoreWidth - 20 : usable
  const headerStart = y
  y += nativeText('month', `${challenge.label} · UTC · ${operator}`, 'label', left, y, titleWidth)
  y += nativeText('challenge-title', challenge.title, 'title', left, y + 3, titleWidth) + 3
  if (countdown) {
    y += nativeText('countdown', countdown, 'label', left, y + 4, titleWidth) + 4
  }
  if (splitHeader) {
    const scoreX = left + usable - scoreWidth
    text(
      'progress-value',
      scoreValue,
      'display',
      scoreX,
      headerStart,
      scoreWidth,
      colors.accent,
      'end',
    )
    nativeText(
      'progress-label',
      scoreLabel,
      'label',
      scoreX,
      headerStart + lineHeight(typography.display),
      scoreWidth,
      'end',
    )
    y = Math.max(y, headerStart + lineHeight(typography.display) + labelHeight)
  } else {
    y +=
      nativeText('progress-label', `${scoreValue} ${scoreLabel}`, 'body', left, y + 5, usable) + 5
  }

  for (const [index, note] of coverageNotes.entries()) {
    y += nativeText(`coverage:${index}`, note, 'label', left, y + 7, usable) + 7
  }
  y += 15

  for (const [index, phrase] of score.phrases.entries()) {
    const id = `phrase:${index}`
    const open = expandedPhrase === index
    const missing = phrase.characters.filter(({ call }) => !call)
    const leftCount = missing.length
    const total = phrase.characters.length
    const status = phrase.complete ? '✓ Complete' : `${leftCount} left`
    const matches = selected && missing.some(({ character }) => character === selected.character)
    if (matches) matchingPhrases.push(phrase.text)

    const rowTop = y
    const rowPadding = 11
    const rowLeft = left + rowPadding
    const inner = usable - 2 * rowPadding
    const chevron = 17
    // Reserve space for either status so completing a phrase can't reflow it.
    const statusWidth =
      Math.max(
        textWidth('✓ Complete', typography.label),
        textWidth(`${total} left`, typography.label),
      ) + 3
    const stacked =
      inner - statusWidth - chevron - 18 < Math.max(175, typography.body.scaledFontSize * 11)
    const phraseWidth = inner - chevron - 9 - (stacked ? 0 : statusWidth + 9)
    const phraseLines = wrapPhrase(
      phraseGlyphs(phrase),
      Math.max(1, Math.floor(phraseWidth / phraseAdvance)),
    )
    const textTop = rowTop + 8
    for (const [line, glyphs] of phraseLines.entries()) {
      const lineTop = textTop + line * phraseLineHeight
      const highlighted = glyphs.some(({ missing }) => missing)
      // Nonbreaking spaces keep each pair of masks aligned, including the
      // leading and trailing slots. LTR marks keep English names in order
      // when the surrounding interface uses right-to-left text.
      const mask = (showMissing: boolean) =>
        glyphs
          .map(({ character, missing }) =>
            missing === showMissing && character !== ' ' ? character : '\u00a0',
          )
          .join('')
      const directionalText = (value: string) => (rtl ? `\u200e${value}\u200e` : value)
      const plain = highlighted ? mask(false) : glyphs.map(({ character }) => character).join('')
      text(`${id}-label-${line}`, directionalText(plain), 'mono', rowLeft, lineTop, phraseWidth)
      if (highlighted) {
        text(
          `${id}-missing-${line}`,
          directionalText(mask(true)),
          'mono',
          rowLeft,
          lineTop,
          phraseWidth,
          missingInk,
          'start',
          700,
        )
      }
    }

    const titleHeight = phraseLines.length * phraseLineHeight
    const captionTop = stacked ? textTop + titleHeight : textTop
    const captionX = stacked ? rowLeft : rowLeft + phraseWidth + 9
    text(
      `${id}-status`,
      status,
      'label',
      captionX,
      captionTop,
      statusWidth,
      phrase.complete ? coveredTone.ink : colors.onSurfaceVariant,
      stacked ? 'start' : 'end',
    )
    const headerHeight = Math.max(48, 8 + titleHeight + (stacked ? labelHeight : 0) + 14)
    layers.push({
      id: `${id}-chevron`,
      ...rect(
        rowLeft + inner - chevron,
        rowTop + (headerHeight - 10 - chevron) / 2,
        chevron,
        chevron,
      ),
      icon: { name: open ? 'chevron-up' : 'chevron-down', color: colors.onSurfaceVariant },
    })
    layers.push(box(`${id}-track`, rowLeft, rowTop + headerHeight - 10, inner, 4, border, 2))
    const progress = total ? (total - leftCount) / total : 0
    if (progress > 0)
      layers.push(
        box(
          `${id}-fill`,
          rowLeft,
          rowTop + headerHeight - 10,
          inner * progress,
          4,
          phrase.complete ? coveredTone.ink : colors.accent,
          2,
        ),
      )
    action(
      id,
      `${phrase.text}, ${total - leftCount} of ${total} characters covered, ${phrase.complete ? 'complete' : status}, ${open ? 'expanded' : 'collapsed'}${matches ? `, needs ${selected.character}` : ''}`,
      left,
      rowTop,
      usable,
      headerHeight,
    )
    y += headerHeight
    if (open) {
      layers.push(box(`${id}-divider`, left + 1, y, usable - 2, 1, border, 0))
      const detail = phrase.complete
        ? `All ${total} characters covered`
        : 'Still needed for this phrase'
      y += nativeText(`phrase-detail-heading:${index}`, detail, 'label', rowLeft, y + 8, inner) + 13
      y +=
        tiles(
          `phrase-detail:${index}`,
          characterCounts(phrase.complete ? phrase.characters : missing),
          rowLeft,
          y,
          inner,
          false,
          phrase.complete,
        ) + 10
    }
    backgrounds.push(
      box(
        `${id}-box`,
        left,
        rowTop,
        usable,
        y - rowTop,
        phrase.complete ? completeBackground : colors.surfaceContainer,
        8,
        matches ? selectedTone.ink : phrase.complete ? coveredTone.outline : border,
      ),
    )
    y += 7
  }

  y += 8
  y += nativeText('month-heading', 'Still needed this month', 'body', left, y, usable)
  if (score.missing.length) {
    y += tiles('character', score.missing, left, y + 7, usable, true) + 7
    if (selected && matchingPhrases.length) {
      const note = `${selected.character} ×${selected.count} needed in ${matchingPhrases.join(' and ')}`
      y += nativeText('month-selection', note, 'label', left, y + 6, usable) + 6
    }
  } else {
    y += nativeText('month-complete', 'All characters covered', 'label', left, y + 4, usable) + 4
  }

  y += 14
  layers.push(box('footer-divider', left, y, usable, 1, border, 0))
  y += 9
  const stations = `${score.stationCount} qualifying ${score.stationCount === 1 ? 'station' : 'stations'}`
  const operations = `${operationCount} ${operationCount === 1 ? 'operation' : 'operations'} read`
  const footer = `${stations} · ${operations}`
  const worksheet = 'View worksheet'
  const buttonWidth = Math.max(180, textWidth(worksheet, typography.body) + 86)
  const buttonHeight = Math.max(44, labelHeight + 18)
  const splitFooter =
    completed > 0 && usable >= textWidth(footer, typography.label) + buttonWidth + 16
  const footerTop = y
  y += nativeText(
    'log-counts',
    footer,
    'label',
    left,
    y,
    splitFooter ? usable - buttonWidth - 16 : usable,
  )
  if (completed) {
    const x = splitFooter ? left + usable - buttonWidth : left
    const top = splitFooter ? footerTop : y + 5
    controls.push({
      id: 'worksheet',
      kind: 'nativeButton',
      event: 'worksheet',
      label: worksheet,
      icon: usable >= buttonWidth ? 'file-document-outline' : undefined,
      variant: 'outlined',
      ...rect(x, top, Math.min(buttonWidth, usable), buttonHeight),
    })
    y = top + buttonHeight
  }

  const sceneHeight = Math.max(height, y + padding + safeInsets.bottom)
  if (
    sceneHeight > MAX_DIMENSION ||
    backgrounds.length + layers.length > MAX_LAYERS ||
    controls.length > MAX_CONTROLS
  )
    return null
  return {
    version: 1,
    width,
    height: sceneHeight,
    values: { scrollY: 0 },
    scroll: { axis: 'y', value: 'scrollY' },
    layers: [...backgrounds, ...layers],
    controls,
  }
}
