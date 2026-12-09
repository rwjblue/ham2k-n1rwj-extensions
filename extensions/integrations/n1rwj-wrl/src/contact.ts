// WRL JSON payload schemas: ContactCreate, ActivityInput and QsoTimestamp.
// https://api.worldradioleague.com/v1/openapi.json
const activityTags = [
  ['POTA', 'POTA_REF'],
  ['SOTA', 'SOTA_REF'],
  ['IOTA', 'IOTA'],
  ['WWFF', 'WWFF_REF'],
] as const

type ActivityType = (typeof activityTags)[number][0]

interface Activity {
  type: ActivityType
  ref: string
}

export class ContactProblem extends Error {}

type Fields = Record<string, string>

// HaLo's transfer records have no header and count field lengths in UTF-8 bytes.
// Consume each value before reading the next tag; values can contain literal '<'.
// https://github.com/ham2k/halo/blob/main/packages/halo_core/lib/src/adif/adif_records.dart
function readRecord(record: string): Fields {
  const fields: Fields = {}
  const tags = /\s*<([a-z][a-z0-9_]*)(?::(\d+))?>/iy
  let offset = 0
  while (offset < record.length) {
    tags.lastIndex = offset
    const tag = tags.exec(record)
    if (!tag) break
    const name = tag[1].toUpperCase()
    const start = tags.lastIndex
    if (name === 'EOR' && tag[2] === undefined && !record.slice(start).trim()) return fields
    if (tag[2] === undefined || name in fields) break
    let bytes = Number(tag[2])
    offset = start
    while (bytes > 0 && offset < record.length) {
      const code = record.codePointAt(offset)
      if (code === undefined) break
      bytes -= code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4
      offset += code > 0xffff ? 2 : 1
    }
    if (bytes !== 0) break
    fields[name] = record.slice(start, offset).trim()
  }
  throw new ContactProblem('Could not read the ADIF record for this contact.')
}

function required(fields: Fields, field: string): string {
  if (!fields[field]) throw new ContactProblem(`Missing ${field}; WRL requires it.`)
  return fields[field]
}

// ContactCreate takes explicit ActivityInput arrays (up to seven per side),
// not ADIF's SIG / SIG_INFO fields. Merge those fields with the ADIF lists.
function activities(fields: Fields, prefix: '' | 'MY_'): Activity[] | undefined {
  const collected: Activity[] = []
  for (const [type, field] of activityTags) {
    const sigRef = fields[`${prefix}SIG`]?.toUpperCase() === type ? fields[`${prefix}SIG_INFO`] : ''
    const refs = new Set(
      [fields[prefix + field], sigRef]
        .flatMap((value) => (value ?? '').toUpperCase().split(','))
        .map((value) => value.trim())
        .filter(Boolean),
    )
    for (const ref of refs) collected.push({ type, ref })
  }
  if (collected.length > 7) {
    throw new ContactProblem('WRL accepts at most seven activity references per station.')
  }
  return collected.length ? collected : undefined
}

// QsoTimestamp accepts an ISO-8601 UTC instant or the ADIF date/time pair;
// WRL treats a four-digit TIME_ON as zero seconds.
function timestampOf(fields: Fields): string {
  const date = required(fields, 'QSO_DATE')
  const time = required(fields, 'TIME_ON')
  const timestamp = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4) || '00'}.000Z`
  const millis = Date.parse(timestamp)
  if (
    !/^\d{8}$/.test(date) ||
    !/^\d{4}(\d{2})?$/.test(time) ||
    !Number.isFinite(millis) ||
    new Date(millis).toISOString() !== timestamp
  ) {
    throw new ContactProblem('The contact has an invalid UTC date or time.')
  }
  return timestamp
}

export function contactFromAdif(records: string[], stationCall: string, logbookId: string) {
  if (records.length !== 1) {
    throw new ContactProblem('Expected one full ADIF record for this contact.')
  }
  const fields = readRecord(records[0])
  // ContactCreate requires freq in MHz as well as band. Don't infer a
  // frequency from the band; WRL uses frequency if the two disagree.
  const freq = Number(required(fields, 'FREQ'))
  if (!Number.isFinite(freq) || freq <= 0) {
    throw new ContactProblem('WRL requires a valid frequency in MHz.')
  }

  const recordedCall = fields.STATION_CALLSIGN?.toUpperCase()
  const stationCallsign =
    recordedCall && recordedCall !== 'UNKNOWN' ? recordedCall : stationCall.trim().toUpperCase()
  if (!stationCallsign || stationCallsign === 'UNKNOWN') {
    throw new ContactProblem('The contact has no station callsign.')
  }

  return {
    programId: 'Ham2K Logger',
    logbookId,
    call: required(fields, 'CALL').toUpperCase(),
    timestamp: timestampOf(fields),
    freq,
    band: required(fields, 'BAND').toLowerCase(),
    // ContactCreate.mode carries the ADIF submode when there is one.
    mode: (fields.SUBMODE || required(fields, 'MODE')).toUpperCase(),
    stationCallsign,
    operator: fields.OPERATOR?.toUpperCase() || stationCallsign,
    rstSent: fields.RST_SENT || undefined,
    rstRcvd: fields.RST_RCVD || undefined,
    txPwr: fields.TX_PWR || undefined,
    gridsquare: fields.GRIDSQUARE || undefined,
    myGridsquare: fields.MY_GRIDSQUARE || undefined,
    state: fields.STATE || undefined,
    myActivities: activities(fields, 'MY_'),
    theirActivities: activities(fields, ''),
  }
}

export type Contact = ReturnType<typeof contactFromAdif>
