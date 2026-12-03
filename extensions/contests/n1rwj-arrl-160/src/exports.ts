// SPDX-License-Identifier: MPL-2.0

import type { AdifFieldsHook, ExportHook, JSONValue, Ref } from '@ham2k/extension-sdk'
import {
  adifForExport,
  exportFilename,
  exportTypeDefinition,
  host,
  startMillisOf,
} from '@ham2k/extension-sdk'
import { qsonToCabrillo } from '@ham2k/lib-qson-cabrillo'
import {
  BAND,
  contestWindow,
  MODE,
  operationRef,
  operationYear,
  qsoRef,
  sentSection,
  TYPE,
} from './model.ts'
import {
  normalizeRegion,
  normalizeSection,
  normalizeTheirSection,
  stationTypeForCall,
} from './rules.ts'

type Qson = Record<string, JSONValue>

const CONTEST = 'ARRL-160'
const EMPTY_EXPORT = { filename: '', mimeType: '', content: '' }
const FORMATS = [
  { format: 'adif', extension: 'adi', label: 'ARRL 160 ADIF' },
  { format: 'cabrillo', extension: 'log', label: 'ARRL 160 Cabrillo' },
] as const

function object(value: JSONValue | undefined): Qson {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function line(value: JSONValue | undefined): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
}

function token(value: JSONValue | undefined): string {
  return line(value).replace(/\s/g, '').toUpperCase()
}

function on160Cw(qso: Qson): boolean {
  return (
    !qso.deleted && !qso.event && token(qso.band).toLowerCase() === BAND && token(qso.mode) === MODE
  )
}

function report(side: Qson): string {
  const value = side.sent
  const rst = typeof value === 'number' ? String(value) : token(value)
  return /^[1-5][1-9N][1-9N]$/.test(rst) ? rst.replace(/N/g, '9') : rst || '599'
}

function exchangeToken(value: JSONValue | undefined): string {
  const section = normalizeTheirSection(value) || token(value)
  return section === 'DX' || section === '-' ? '' : section
}

function cabrilloExchange(exchange: string, stationType: string): string {
  // N1MM's ARRL160 module accepts regions as R1 through R3. DX is a Cabrillo
  // placeholder for the empty RST-only exchange (see ARRL's 2025 K1KA log).
  const region = normalizeRegion(exchange)
  if (region) return `R${region}`
  return exchange || (stationType === 'dx' ? 'DX' : '-')
}

function filename(
  operation: Qson,
  qsos: Qson[],
  extension: string,
  compact: boolean | undefined,
): string {
  return exportFilename({
    stationCall: operation.stationCall,
    activity: CONTEST,
    startAtMillis: startMillisOf(operation, qsos),
    extension,
    compact,
  })
}

function operators(operation: Qson, ref: Ref, qsos: Qson[]): string {
  const operators = new Set(
    line(ref.operators)
      .toUpperCase()
      .split(/[\s,;]+/)
      .filter(Boolean),
  )
  const operatorCall = token(operation.operatorCall) || token(object(operation.local).operatorCall)
  if (operatorCall) operators.add(operatorCall)
  for (const qso of qsos) {
    const our = object(qso.our)
    const contactOperator = token(our.operatorCall)
    if (contactOperator) operators.add(contactOperator)
  }
  if (!operators.size && operation.stationCall) operators.add(token(operation.stationCall))
  const owner = token(operation.ownerCall).replace(/^@/, '')
  if (owner && !operators.has(owner)) operators.add(`@${owner}`)
  return [...operators].join(' ')
}

function categoryHeaders(ref: Ref): [string, string | undefined][] {
  const multi = ref.category === 'MULTI-OP'
  const single = ref.category === 'SINGLE-OP' || ref.category === 'SINGLE-OP-UNLIMITED'
  const checklog = ref.category === 'CHECKLOG'
  const operator = single ? 'SINGLE-OP' : multi ? 'MULTI-OP' : checklog ? 'CHECKLOG' : undefined
  const declaredPower = token(ref.power)
  const power = multi && declaredPower === 'QRP' ? 'LOW' : declaredPower
  return [
    ['CATEGORY-OPERATOR', operator],
    [
      'CATEGORY-ASSISTED',
      ref.category === 'SINGLE-OP' ? 'NON-ASSISTED' : single || multi ? 'ASSISTED' : undefined,
    ],
    ['CATEGORY-BAND', '160M'],
    ['CATEGORY-MODE', MODE],
    ['CATEGORY-POWER', ['QRP', 'LOW', 'HIGH'].includes(power) ? power : undefined],
    ['CATEGORY-TRANSMITTER', single || multi ? 'ONE' : undefined],
    ['CATEGORY-OVERLAY', single && ref.overlay === 'LIMITED' ? 'LIMITED' : undefined],
  ]
}

async function profileForExport(): Promise<Qson> {
  try {
    return object(await host.getSettings())
  } catch {
    return {}
  }
}

function cabrilloContacts(operation: Qson, qsos: Qson[]): Qson[] {
  const { startMillis, endMillis } = contestWindow(operationYear(operation))
  return qsos.filter((qso) => {
    const at = Number(qso.startAtMillis ?? qso.endAtMillis)
    return on160Cw(qso) && at >= startMillis && at < endMillis
  })
}

export const adifFields: AdifFieldsHook = {
  async fieldsForOneQSO({ qso, operation }) {
    if (!operationRef(operation) || !on160Cw(qso)) return []
    const ours = exchangeToken(sentSection(qso, operation))
    const theirs = exchangeToken(qsoRef(qso)?.theirSection)
    const fields = [
      { name: 'CONTEST_ID', value: CONTEST },
      { name: 'RST_SENT', value: report(object(qso.our)) },
      { name: 'RST_RCVD', value: report(object(qso.their)) },
    ]
    const add = (name: string, value: string) => {
      if (value) fields.push({ name, value })
    }
    add('STX_STRING', ours)
    add('SRX_STRING', theirs)
    add('MY_ARRL_SECT', normalizeSection(ours))
    add('ARRL_SECT', normalizeSection(theirs))
    return fields
  },
}

export const exportHook: ExportHook = {
  async getExportTypes() {
    return FORMATS.map(({ format }) => exportTypeDefinition(TYPE, format, 'ARRL 160'))
  },
  async suggestExportOptions({ operation, qsos, compactFilenames }) {
    if (!operationRef(operation)) return []
    return FORMATS.map(({ format, extension, label }) => {
      const contacts =
        format === 'cabrillo' ? cabrilloContacts(operation, qsos) : qsos.filter(on160Cw)
      return {
        exportType: `${TYPE}-${format}`,
        format,
        label,
        refType: TYPE,
        templateData: { activity: CONTEST },
        filename: filename(operation, contacts, extension, compactFilenames),
        qsoCount: contacts.length,
        selectedByDefault: true,
      }
    })
  },
  async generateExport(args) {
    const { operation, qsos, exportType, compactFilenames } = args
    const ref = operationRef(operation)
    if (!ref) return EMPTY_EXPORT
    if (exportType === `${TYPE}-adif`) {
      const contacts = qsos.filter(on160Cw)
      // The core otherwise falls back to the lookup's ARRL_SECT when the
      // exchange was blank. An entrant's export uses only the copied section.
      const records = contacts.map((qso) => ({
        ...qso,
        their: {
          ...object(qso.their),
          arrlSection: normalizeSection(qsoRef(qso)?.theirSection),
        },
      }))
      return {
        filename: filename(operation, contacts, 'adi', compactFilenames),
        mimeType: 'text/plain',
        content: await adifForExport({ ...args, qsos: records, mainHandler: TYPE }),
      }
    }
    if (exportType !== `${TYPE}-cabrillo`) return EMPTY_EXPORT

    const contacts = cabrilloContacts(operation, qsos)
    const profile = await profileForExport()
    const call = token(operation.stationCall)
    const stationType = line(ref.stationType) || stationTypeForCall(call)
    const location = stationType === 'wve' ? normalizeSection(ref.section) : 'DX'
    const multi = ref.category === 'MULTI-OP'
    const content = qsonToCabrillo(contacts, {
      headers: [
        ['CONTEST', CONTEST],
        ['CALLSIGN', call],
        ['LOCATION', location],
        ...categoryHeaders(ref),
        ['OPERATORS', operators(operation, ref, contacts)],
        ['GRID-LOCATOR', token(operation.grid)],
        ['CLUB', line(ref.club ?? profile.operatorClub)],
        ['NAME', line(profile.operatorName)],
        ['EMAIL', line(profile.operatorEmail)],
      ],
      qsoParts(qso) {
        const our = object(qso.our)
        const their = object(qso.their)
        const theirCall = token(their.call)
        const theirSection = exchangeToken(qsoRef(qso)?.theirSection)
        return [
          token(our.call) || call || '-',
          report(our),
          cabrilloExchange(exchangeToken(sentSection(qso, operation)), stationType),
          theirCall || '-',
          report(their),
          cabrilloExchange(theirSection, stationTypeForCall(theirCall, theirSection)),
          ...(multi ? ['0'] : []),
        ]
      },
    })
    return {
      filename: filename(operation, contacts, 'log', compactFilenames),
      mimeType: 'text/plain',
      content,
    }
  },
}
