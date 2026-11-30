import {
  BANDS,
  type DownloadedContestConfig,
  POWER_CLASSES,
} from '../../../../packages/mini-contest/src/model.ts'

export const config: DownloadedContestConfig = {
  type: 'mst',
  durationMinutes: 60,
  mode: 'CW',
  bands: BANDS,
  powerClasses: POWER_CLASSES,
  multiplier: 'callsign',
  name: 'ICWC Medium Speed Test',
  shortName: 'MST',
  adifId: 'ICWC-MST',
  cabrilloId: 'ICWC-MST',
  aliases: ['MST', 'ICWC', 'ICWC MST', 'MEDIUM SPEED TEST'],
  rulesUrl: 'https://internationalcwcouncil.org/mst-contest/',
  slots: [
    { day: 1, hour: 13 },
    { day: 1, hour: 19 },
    { day: 2, hour: 3 },
  ],
  historyUrl: 'https://supercheckhistory.com/downloads/N1MM/ICWC-MST.txt',
  historyAliases: ['ICWC-MST', 'MST'],
  exchange: 'serial-name',
  guidance:
    'Send your first name and a sequential QSO number. Maximum speed: 25 WPM. Each session is a separate contest. Report total QSOs × unique callsigns on 3830 Scores.',
}
