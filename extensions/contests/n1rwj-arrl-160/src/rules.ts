// SPDX-License-Identifier: MPL-2.0
import { annotateCallAgainstCountryFile } from '@ham2k/extension-sdk'
import { normalizeCall } from '../../../../packages/n1mm/src/callsign.ts'

// https://contests.arrl.org/contestmultipliers.php?a=wve
export const SECTIONS = [
  { code: 'AB', name: 'Alberta' },
  { code: 'AK', name: 'Alaska' },
  { code: 'AL', name: 'Alabama' },
  { code: 'AR', name: 'Arkansas' },
  { code: 'AZ', name: 'Arizona' },
  { code: 'BC', name: 'British Columbia' },
  { code: 'CO', name: 'Colorado' },
  { code: 'CT', name: 'Connecticut' },
  { code: 'DE', name: 'Delaware' },
  { code: 'EB', name: 'East Bay' },
  { code: 'EMA', name: 'Eastern Massachusetts' },
  { code: 'ENY', name: 'Eastern New York' },
  { code: 'EPA', name: 'Eastern Pennsylvania' },
  { code: 'EWA', name: 'Eastern Washington' },
  { code: 'GA', name: 'Georgia' },
  { code: 'GH', name: 'Ontario Golden Horseshoe' },
  { code: 'IA', name: 'Iowa' },
  { code: 'ID', name: 'Idaho' },
  { code: 'IL', name: 'Illinois' },
  { code: 'IN', name: 'Indiana' },
  { code: 'KS', name: 'Kansas' },
  { code: 'KY', name: 'Kentucky' },
  { code: 'LA', name: 'Louisiana' },
  { code: 'LAX', name: 'Los Angeles' },
  { code: 'MB', name: 'Manitoba' },
  { code: 'MDC', name: 'Maryland–DC' },
  { code: 'ME', name: 'Maine' },
  { code: 'MI', name: 'Michigan' },
  { code: 'MN', name: 'Minnesota' },
  { code: 'MO', name: 'Missouri' },
  { code: 'MS', name: 'Mississippi' },
  { code: 'MT', name: 'Montana' },
  { code: 'NB', name: 'New Brunswick' },
  { code: 'NC', name: 'North Carolina' },
  { code: 'ND', name: 'North Dakota' },
  { code: 'NE', name: 'Nebraska' },
  { code: 'NFL', name: 'Northern Florida' },
  { code: 'NH', name: 'New Hampshire' },
  { code: 'NL', name: 'Newfoundland and Labrador' },
  { code: 'NLI', name: 'New York City–Long Island' },
  { code: 'NM', name: 'New Mexico' },
  { code: 'NNJ', name: 'Northern New Jersey' },
  { code: 'NNY', name: 'Northern New York' },
  { code: 'NS', name: 'Nova Scotia' },
  { code: 'NTX', name: 'North Texas' },
  { code: 'NV', name: 'Nevada' },
  { code: 'OH', name: 'Ohio' },
  { code: 'OK', name: 'Oklahoma' },
  { code: 'ONE', name: 'Ontario East' },
  { code: 'ONN', name: 'Ontario North' },
  { code: 'ONS', name: 'Ontario South' },
  { code: 'OR', name: 'Oregon' },
  { code: 'ORG', name: 'Orange' },
  { code: 'PAC', name: 'Pacific' },
  { code: 'PE', name: 'Prince Edward Island' },
  { code: 'PR', name: 'Puerto Rico' },
  { code: 'QC', name: 'Quebec' },
  { code: 'RI', name: 'Rhode Island' },
  { code: 'SB', name: 'Santa Barbara' },
  { code: 'SC', name: 'South Carolina' },
  { code: 'SCV', name: 'Santa Clara Valley' },
  { code: 'SD', name: 'South Dakota' },
  { code: 'SDG', name: 'San Diego' },
  { code: 'SF', name: 'San Francisco' },
  { code: 'SFL', name: 'Southern Florida' },
  { code: 'SJV', name: 'San Joaquin Valley' },
  { code: 'SK', name: 'Saskatchewan' },
  { code: 'SNJ', name: 'Southern New Jersey' },
  { code: 'STX', name: 'South Texas' },
  { code: 'SV', name: 'Sacramento Valley' },
  { code: 'TER', name: 'Territories' },
  { code: 'TN', name: 'Tennessee' },
  { code: 'UT', name: 'Utah' },
  { code: 'VA', name: 'Virginia' },
  { code: 'VI', name: 'US Virgin Islands' },
  { code: 'VT', name: 'Vermont' },
  { code: 'WCF', name: 'West Central Florida' },
  { code: 'WI', name: 'Wisconsin' },
  { code: 'WMA', name: 'Western Massachusetts' },
  { code: 'WNY', name: 'Western New York' },
  { code: 'WPA', name: 'Western Pennsylvania' },
  { code: 'WTX', name: 'West Texas' },
  { code: 'WV', name: 'West Virginia' },
  { code: 'WWA', name: 'Western Washington' },
  { code: 'WY', name: 'Wyoming' },
]

const SECTION_CODES = new Set(SECTIONS.map(({ code }) => code))

export function normalizeSection(value: unknown): string {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  return SECTION_CODES.has(code) ? code : ''
}

export function normalizeRegion(value: unknown): string {
  const region = typeof value === 'string' ? value.trim() : value
  if (region === 1 || region === 2 || region === 3) return String(region)
  return typeof region === 'string' ? (/^(?:(?:R|ITU)\s*)?([1-3])$/i.exec(region)?.[1] ?? '') : ''
}

export function normalizeTheirSection(value: unknown): string {
  return normalizeSection(value) || normalizeRegion(value)
}

export type StationType = 'wve' | 'dx' | 'mobile'

export function classifyStation(
  call: string,
  exchange?: unknown,
): { type: StationType; dxccCode?: number } {
  const normalized = normalizeCall(call)
  const { entityPrefix, dxccCode } = annotateCallAgainstCountryFile(normalized)
  // Special rules §2.1.1 count Alaska and the Caribbean and Pacific territories
  // as W/VE. CY0, CY9 and UN HQ still count as DX.
  const wve =
    entityPrefix === 'K' ||
    entityPrefix === 'VE' ||
    entityPrefix === 'KL' ||
    /^K(?:H[0-9]|P[1-5])/i.test(entityPrefix ?? '') ||
    (!entityPrefix && Boolean(normalizeSection(exchange)))
  // Maritime mobile always sends a region. For aeronautical mobile, a region
  // copied from a W/VE-licensed station indicates it is operating outside W/VE.
  const mobile =
    /\/MM(?:\/|$)/.test(normalized) ||
    (/\/AM(?:\/|$)/.test(normalized) && (!wve || Boolean(normalizeRegion(exchange))))
  return { type: mobile ? 'mobile' : wve ? 'wve' : 'dx', dxccCode }
}

export function stationTypeForCall(call: string, exchange?: unknown): StationType {
  return classifyStation(call, exchange).type
}
