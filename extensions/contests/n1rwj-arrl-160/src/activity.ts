// SPDX-License-Identifier: MPL-2.0
import type { ActivityHook, FormElement, Ref, RefHandlerHook } from '@ham2k/extension-sdk'
import { host } from '@ham2k/extension-sdk'
import { isCallsign } from '../../../../packages/n1mm/src/callsign.ts'
import manifest from '../manifest.json'
import {
  asObject,
  CATEGORIES,
  contestWindow,
  editionYear,
  operationRef,
  operationYear,
  ourSection,
  POWER_CLASSES,
  qsoRef,
  RECEIVED_CONTROL,
  RULES_URL,
  receivedExchange,
  STATION_TYPES,
  sectionForRef,
  TYPE,
  text,
  yearAt,
} from './model.ts'
import {
  classifyStation,
  normalizeRegion,
  normalizeSection,
  normalizeTheirSection,
  SECTIONS,
  stationTypeForCall,
} from './rules.ts'

const SEARCH_NAMES = [
  'ARRL 160 METER CONTEST',
  'ARRL 160 METER CW',
  'ARRL 160M CW',
  'TOP BAND',
  'TOPBAND',
]
const DAY = 86_400_000

function contestLabel(year?: number): string {
  return year ? `${manifest.shortName} ${year}` : manifest.shortName
}

function dateLabel(year: number): string {
  const { startMillis, endMillis } = contestWindow(year)
  const first = new Date(startMillis).toISOString().slice(0, 10)
  const last = new Date(endMillis).toISOString().slice(0, 10)
  return `${first} to ${last} UTC`
}

function describe(ref: Ref): Ref {
  const year = editionYear(ref.year) ?? editionYear(ref.ref)
  const label = contestLabel(year)
  return {
    ...ref,
    program: 'Contest',
    contest: true,
    label,
    shortLabel: manifest.shortName,
    name: [year ? dateLabel(year) : manifest.name, sectionForRef(ref)].filter(Boolean).join(' · '),
  }
}

const sections = SECTIONS.map(({ code, name }) => ({ code, name }))
const receivedOptions = [
  ...sections,
  ...['1', '2', '3'].map((code) => ({ code, name: `ITU Region ${code}` })),
]

function hasReport(value: unknown): boolean {
  return Boolean(text(value)) || (typeof value === 'number' && Number.isFinite(value))
}

let profileSection = ''

export const activity: ActivityHook = {
  async suggest({ operation, searchTerm, scoped }) {
    if (operationRef(operation)) return []
    const query = text(searchTerm)
      .toUpperCase()
      .replace(/[-\s]+/g, ' ')
    const yearTerm = query.match(/\b20\d{2}\b/)?.[0]
    const titleTerm = query.replace(yearTerm ?? '', '').trim()
    if (titleTerm && !SEARCH_NAMES.some((name) => name.includes(titleTerm))) return []
    if (yearTerm && !titleTerm && !scoped) return []

    const now = Date.now()
    const year = editionYear(yearTerm) ?? yearAt(now)
    const { startMillis } = contestWindow(year)
    if (!scoped && !query && startMillis - now > 14 * DAY) return []
    return [
      {
        ...describe({ type: TYPE, ref: String(year), year }),
        relevance: 1 / (1 + Math.max(0, startMillis - now) / DAY),
      },
    ]
  },

  async operationControls({ operation }) {
    const ref = operationRef(operation)
    const year = operationYear(operation)
    const activeYear = yearAt(Date.now())
    const years = [...new Set([activeYear + 1, activeYear, activeYear - 1, year])].sort(
      (a, b) => b - a,
    )
    const call = text(operation.stationCall)
    if (!ref?.section) {
      try {
        profileSection = normalizeSection(asObject(await host.getSettings()).operatorSection)
      } catch {
        // A transient settings read must not clear the form's last default.
      }
    }

    const elements: FormElement[] = [
      {
        type: 'field',
        fieldType: 'select',
        key: 'year',
        label: 'Contest weekend',
        value: year,
        options: years.map((value) => ({ value, label: dateLabel(value) })),
      },
      {
        type: 'field',
        fieldType: 'select',
        key: 'stationType',
        label: 'Your exchange',
        value: ref?.stationType ?? (call ? stationTypeForCall(call) : 'wve'),
        options: STATION_TYPES,
      },
      {
        type: 'field',
        fieldType: 'text',
        key: 'section',
        label: 'Your ARRL/RAC section',
        uppercase: true,
        value: ref?.section ?? profileSection,
        suggestions: sections,
        visibleWhen: { field: 'stationType', equals: 'wve' },
        validate: (value, state) =>
          state.stationType === 'wve' && !normalizeSection(value)
            ? 'Enter a valid ARRL/RAC section.'
            : null,
      },
      {
        type: 'field',
        fieldType: 'select',
        key: 'region',
        label: 'Your ITU region',
        value: ref?.region ?? '',
        options: [
          { value: '', label: 'Select region' },
          ...receivedOptions.slice(-3).map(({ code, name }) => ({ value: code, label: name })),
        ],
        visibleWhen: { field: 'stationType', equals: 'mobile' },
        validate: (value, state) =>
          state.stationType === 'mobile' && !normalizeRegion(value)
            ? 'Select your ITU region.'
            : null,
      },
      {
        type: 'field',
        fieldType: 'select',
        key: 'category',
        label: 'Entry category',
        value: ref?.category ?? 'SINGLE-OP',
        options: CATEGORIES,
      },
      {
        type: 'field',
        fieldType: 'select',
        key: 'power',
        label: 'Power class',
        value: ref?.power ?? '',
        options: [{ value: '', label: 'Select power class' }, ...POWER_CLASSES],
      },
      {
        type: 'field',
        fieldType: 'select',
        key: 'overlay',
        label: 'Category overlay',
        value: ref?.overlay ?? '',
        options: [
          { value: '', label: 'None' },
          { value: 'LIMITED', label: 'Limited Antennas (single operator)' },
        ],
      },
      {
        type: 'field',
        fieldType: 'text',
        key: 'operators',
        label: 'Operator callsigns',
        uppercase: true,
        placeholder: 'Separate callsigns with spaces',
        visibleWhen: { field: 'category', equals: 'MULTI-OP' },
      },
      { type: 'field', fieldType: 'text', key: 'club', label: 'Affiliated club (optional)' },
      {
        type: 'markdown',
        text: `160 m CW. Single Operator prohibits spotting assistance. [ARRL contest rules](${RULES_URL})`,
      },
    ]
    return [
      {
        key: `${TYPE}/setup`,
        label: manifest.shortName,
        icon: manifest.icon,
        color: manifest.accentColor,
        order: 10,
        editable: true,
        input: { kind: 'form', refType: TYPE, form: { title: 'ARRL 160 setup', elements } },
      },
    ]
  },

  async loggingControls({ operation, qso }) {
    if (!operationRef(operation)) return []
    const call = text(asObject(qso?.their).call).toUpperCase()
    const received = receivedExchange(qso ?? {})
    const { type: station, dxccCode } = classifyStation(call, received)
    if (station === 'dx' && dxccCode && isCallsign(call) && !received) return []

    const mobile = station === 'mobile'
    const mobileCall = /\/(?:MM|AM)$/.test(call)
    return [
      {
        key: RECEIVED_CONTROL,
        label: mobile ? 'ITU region' : 'Section',
        shortLabel: mobile ? 'ITU' : 'Sec',
        icon: manifest.icon,
        color: manifest.accentColor,
        order: 10,
        input: {
          kind: 'options',
          field: 'theirSection',
          refType: TYPE,
          options: mobile ? receivedOptions.slice(-3) : mobileCall ? receivedOptions : sections,
          matchOn: ['code', 'name'],
          allowFreeform: true,
          uppercase: true,
          maxLength: 8,
          chars: { min: 3, ideal: 4, max: 5 },
          ourExchange: ourSection(operation) || undefined,
        },
      },
    ]
  },

  async processQsoBeforeSave({ operation, qso }) {
    const ref = operationRef(operation)
    if (!ref) return null
    const previous = qsoRef(qso)
    const theirSection = receivedExchange(qso)
    const savedSection = previous?.ourSection
    const our = asObject(qso.our)
    const their = asObject(qso.their)
    const exchange = normalizeTheirSection(theirSection) || theirSection
    const cw = text(qso.mode).toUpperCase() === 'CW'
    return {
      ...(cw && !hasReport(our.sent) ? { our: { sent: '599' } } : {}),
      their: {
        ...(cw && !hasReport(their.sent) ? { sent: '599' } : {}),
        exchange,
        arrlSection: normalizeSection(exchange),
      },
      refs: [
        {
          type: TYPE,
          theirSection: exchange,
          ...(typeof savedSection === 'string' || ref.stationType
            ? {
                ourSection: typeof savedSection === 'string' ? savedSection : ourSection(operation),
              }
            : {}),
        },
      ],
    }
  },
}

export const refHandler: RefHandlerHook = {
  async validateRef({ ref }) {
    const year = editionYear(ref.year) ?? editionYear(ref.ref)
    return { valid: year !== undefined, normalized: year?.toString() }
  },
  async decorateRef({ ref }) {
    const year = editionYear(ref.year) ?? editionYear(ref.ref) ?? yearAt(Date.now())
    return describe({
      ...ref,
      ref: String(year),
      year,
      section: normalizeSection(ref.section),
      region: normalizeRegion(ref.region),
      assistance: ref.category === 'SINGLE-OP' ? false : undefined,
    })
  },
  async suggestOperationTitle({ ref }) {
    return {
      for: contestLabel(editionYear(ref.year) ?? editionYear(ref.ref)),
      subtitle: sectionForRef(ref) || undefined,
    }
  },
  async linkForRef() {
    return { url: RULES_URL, label: 'ARRL 160-Meter Contest rules' }
  },
}
