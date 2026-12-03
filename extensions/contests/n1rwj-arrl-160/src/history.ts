// SPDX-License-Identifier: MPL-2.0
import type { DataFileDefinition } from '@ham2k/extension-sdk'
import { isCallsign, normalizeCall } from '../../../../packages/n1mm/src/callsign.ts'
import { parseN1mm } from '../../../../packages/n1mm/src/parse.ts'
import { asObject, TYPE } from './model.ts'
import { normalizeSection } from './rules.ts'

export const HISTORY_URL = 'https://supercheckhistory.com/downloads/N1MM/ARRL-160M.txt'

let current: { sections: Map<string, string>; fetchedAt: number } | undefined

export function historySection(call: string): string {
  return current?.sections.get(normalizeCall(call)) ?? ''
}

function parseSections(body: string): Record<string, string> {
  if (body.length > 5_000_000 || /<(?:!doctype|html|body|script|form)\b/i.test(body)) {
    throw new Error('Invalid ARRL 160 call history. Previous data retained.')
  }
  const parsed = parseN1mm(body)
  if (!parsed.usable || parsed.issues.some((issue) => issue.code === 'invalid-row')) {
    throw new Error('Invalid ARRL 160 call history. Previous data retained.')
  }
  if (parsed.associations.some((association) => association !== 'ARRL-160M')) {
    throw new Error('This call-history file is for a different contest. Previous data retained.')
  }
  const sections: Record<string, string> = {}
  for (const { call, fields } of parsed.rows) {
    const section = normalizeSection(fields.exch1)
    if (section) sections[call] = section
  }
  if (!Object.keys(sections).length) {
    throw new Error('No current ARRL/RAC sections found in call history. Previous data retained.')
  }
  return sections
}

export const historyFile: DataFileDefinition = {
  key: `${TYPE}_history`,
  name: 'ARRL 160 call history (Super Check History)',
  description: 'Highlights spots for sections you may still need. Copy the section on the air.',
  url: HISTORY_URL,
  maxAgeInDays: 1,
  fetchType: 'raw',
  category: TYPE,
  async rawToJSONData({ body }) {
    return { schema: 1, fetchedAt: Date.now(), sections: parseSections(body) }
  },
  onLoadRawData(data: unknown) {
    const { schema, fetchedAt, sections } = asObject(data)
    if (schema !== 1 || typeof fetchedAt !== 'number' || !Number.isFinite(fetchedAt)) return
    if (current && fetchedAt < current.fetchedAt) return
    const index = new Map<string, string>()
    for (const [call, value] of Object.entries(asObject(sections))) {
      const section = normalizeSection(value)
      if (!isCallsign(call) || call !== normalizeCall(call) || !section) return
      index.set(call, section)
    }
    if (index.size) current = { sections: index, fetchedAt }
  },
  async onRemoveRawData() {
    current = undefined
  },
}
