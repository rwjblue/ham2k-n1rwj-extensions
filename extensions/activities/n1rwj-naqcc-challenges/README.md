# NAQCC Monthly Challenges

This prototype adds a Home or operation panel for the NAQCC alphabet
challenge. An eligible home QSO, POTA hunt, and portable activation all
draw from the same pool for the operator's UTC month. The panel shows
progress, missing characters, and log coverage, and prepares a plain-text
worksheet for completed phrases.

## Try the prototype

Build the installable package from the repository root.

```sh
mise run pack n1rwj-naqcc-challenges
```

Install the resulting `.h2kext` from `dist/` using **Settings → Extensions &
Features → Install from file…** in a HaLo build with extension API 25. Add
**NAQCC Monthly Challenges** in Layout Setup.

Missing letters and digits stand out in the phrase rows. Select a phrase to
expand its character counts. Completed phrases and their covered characters
use green. Select a tile under **Still needed this month** to highlight every
phrase that needs it. The countdown follows the UTC challenge month. After
completing a phrase, choose **Get submission text** above the phrase list
to preview your submission email. **Done** closes the preview and returns
to the board. **Open email draft** fills in the recipient, subject, and
report in your mail app. Use **Copy submission text** in the panel menu to
copy the text manually or open a draft that exceeds the preview's link limit.
The menu also includes challenge rules, log coverage, and challenge settings.

The panel defaults to the current UTC month. HaLo treats the downloaded
catalog as fresh for 14 days and rechecks it on a later Data Files sync.
The last downloaded catalog remains available offline on native HaLo. To
check immediately, refresh **NAQCC Monthly Challenges** under
**Settings → Accounts, Services & Data Sources → Offline Data**. The
October through December 2026 editions also work before the first download.
Choose an earlier or upcoming edition in **Challenge settings**.

The panel updates when a QSO is saved in the open operation and checks local
logs once per minute while visible. **Refresh local log** scans the log again.

## During an operation

In an open operation's **Spots** panel, a note such as **NAQCC · T×2, Y×1**
means an eligible contact with that station could supply two T slots and one
Y slot that are still open. **Picks** is HaLo's shortlist above the normal
band rows. Up to five fresh CW stations are picked for NAQCC, with additional
completed phrases ranked ahead of additional character slots.

While you log, the FYI line shows the contribution of the call you are
about to log and names a phrase when it would add a completion. The draft
must show CW and a transmit power above 0 W and at most 5 W. Spots preview
what the call could contribute if you make an eligible contact at that
power. Credit comes from the saved QSO. The guidance uses the active
operation's operator and the current UTC month. Turn it on or off under
**Settings → Application Preferences → Assistants → NAQCC operating guidance**.
HaLo's standalone Chase view logs outside an operation. API 25 supplies the
assistant and the monthly log reader with named operations.

## Eligibility and reporting

- The general alphabet rules allow two uses of each occurrence of a character
  in a station's callsign. Repeat contacts across bands and operations share
  that inventory. Known geographic slash components can contribute characters
  and distinguish call areas. The prototype ignores unknown slash components
  for credits and keeps the logged call in the worksheet.
- The log reader uses the QSO's UTC start time, recorded operator or station,
  and CW mode. Progress, the worksheet, and contest counts in the coverage
  view use only contacts with your recorded transmit power above zero and at
  most 5 W. The other station's power can be anything. Record the power you
  used in the contact's Power field. HaLo's **Track Station Info for each
  QSO** setting can capture transmit power for future contacts.
- The panel uses HaLo's contest markers and recognizes competitive SKCC
  editions recorded on the operation or on the contact. Some imported,
  segment-only, or unrecognized contest QSOs may lack a marker. Review the
  worksheet against the log and account for any contests the other operator
  was working.
- The solver allocates characters to complete phrases before showing partial
  progress and preserves a callsign for each character. The worksheet contains
  one line per completed phrase, including every callsign in spelling order.
  The club handles credit and certificate eligibility after submission.
- Coverage is the local log on the device. HaLo returns at most 500 operation
  summaries. The pane warns if the cap or an unreadable operation may hide
  contacts.

[General rules](https://www.naqcc.info/challenges_rules.html) ·
[QRP definition](https://naqcc.info/faqsinfo.html) ·
[Alphabet tutorial](https://naqcc.info/challenge_tutorial.html) ·
[Challenge index](https://naqcc.info/challenges.html)

## Where to take it

1. **Review and corrections.** Show which operation and QSO supplied each
   character. Let the operator exclude a specific contest QSO before preparing
   the final report.
2. **June Field Day.** Track ARRL/RAC sections with the event's own time window
   and report.
3. **Host integration.** The panel owns the pooled allocation because the
   native `chasing` hook judges contacts independently and the host keeps
   one best claim per slot. A monthly native edition plus a date-bounded QSO
   query could make the panel less dependent on operation listings. A native
   claim could represent one qualifying station in one month, leaving phrase
   assignment and the resulting worksheet with the solver.

[June Field Day example](https://naqcc.info/challenges/challenges202606fd.html)
