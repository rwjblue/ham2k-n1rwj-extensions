# ARRL 160-Meter Contest

For Ham2K Power Logger builds with extension API 21 or later. In **Settings →
Extensions & Features**, choose **Install from file** and open the
`.h2kext` bundle. Add **ARRL 160** to an operation under **Activities**.
Confirm the contest weekend, your exchange, entry category, and power.

Use **160 m CW**. For W/VE stations, search the ARRL/RAC section list by code
or name and enter the section you copy. The section field is skipped for
known DX stations sending an RST alone. Maritime mobile and qualifying
aeronautical mobile stations give an ITU region. Both signal reports default
to `599` and can be edited in the logger's RST fields.

The logger checks for dupes across the contest weekend and tallies QSO
points, worked sections, and DXCC entities where they count.

## New sections in Spots

Ham2K automatically downloads the ARRL 160 call history and caches it for
offline use. To refresh it manually, look for **ARRL 160 call history (Super
Check History)** in **Settings → Accounts, Services & Data Sources → Offline
Data** (**Data Files** in earlier builds).
[Super Check History source](https://supercheckhistory.com/downloads/N1MM/ARRL-160M.txt)

In assisted entries, Spots highlights calls that match a section you still
need in the cached history. This works with RBN when it is enabled as a spot
source. The section you copy on air determines multiplier credit.

## CW keyer

Choose **ARRL 160 CW** in the keyer's message-set picker. The same preset
follows the keyer's Run and S&P switch and uses your station call, sent RST,
and contest exchange. Verify that the exchange button shows your section
or ITU region for the operation you are about to run.

| Key | Run | Search & Pounce |
| --- | --- | --- |
| F1 | CQ TEST, your call | CQ TEST, your call |
| F2 | Send RST and exchange | Send RST and exchange |
| F3 | TU, your call, TEST | TU |
| F4 | Your call | Your call |
| F5 | Their call | Their call |
| F6 | Their call, RST and exchange | Repeat RST and exchange |
| F7 | SEC? | SEC? |
| F8 | AGN? | AGN? |

The preset's messages are also available as
[`ARRL160.h2kset.json`](assets/ARRL160.h2kset.json).

## Submit a log

Choose **ARRL 160 Cabrillo** from the operation's **Exports** menu. Review
the callsign, entry category, power, and QSO exchanges in the file before
uploading. **ARRL 160 ADIF** saves a copy for your station log.
[Contest rules](https://www.arrl.org/160-meter) ·
[Contest dates and log deadline](https://contests.arrl.org/160m/) ·
[ARRL log upload](https://contest-log-submission.arrl.org/)
