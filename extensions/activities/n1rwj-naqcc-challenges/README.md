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
completing a phrase, choose **View worksheet** to copy the subject and body.
The pane's menu includes challenge rules, log coverage, a month selector,
and an operator callsign override.

The panel defaults to the current UTC month. October, November, and December
2026 are bundled so rollover and last month's reporting can be tried offline.
The panel updates when a QSO is saved in the open operation and checks local
logs once per minute while visible. **Refresh local log** requests a fresh
scan.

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
- The panel excludes known contest refs, including SKCC WES and SKS. It
  cannot infer whether the other operator was working a contest. Some
  imported, segment-only, or unrecognized contest QSOs may also lack a
  usable marker. Review the worksheet against the log before sending.
- The solver maximizes the number of complete phrases for the bundled
  challenges and preserves a callsign for each character. It reserves those
  characters before showing partial phrase progress. The worksheet contains
  one line per completed phrase, including every callsign in spelling order.
  The club handles credit and certificate eligibility after submission.
- Coverage is the local log on the device. HaLo returns at most 500 operation
  summaries. The pane warns if the cap or an unreadable operation may hide
  contacts.

[General rules](https://www.naqcc.info/challenges_rules.html) ·
[QRP definition](https://naqcc.info/faqsinfo.html) ·
[Alphabet tutorial](https://naqcc.info/challenge_tutorial.html) ·
[October](https://naqcc.info/challenges/challenges202610.html) ·
[November](https://naqcc.info/challenges/challenges202611.html) ·
[December](https://naqcc.info/challenges/challenges202612.html)

## Where to take it

1. **Live hints.** After a callsign lookup, show how many currently missing
   characters a qualifying contact would supply. Apply the same calculation
   to the operator's own CW spots view if they opt in, using the cached monthly
   inventory. A spotted or typed call is only a prospect until a QSO qualifies.
2. **Review and corrections.** Show which operation and QSO supplied each
   character. Let the operator exclude a specific contest QSO before preparing
   the final report.
3. **Editions.** Start with a reviewed JSON calendar for the regular alphabet
   challenges. An offline tool could extract next month's words and verify the
   published character total before someone reviews it. The public worksheet
   rolls over before the UTC month ends. June Field Day needs a different
   evaluator for ARRL/RAC sections, its own time window, and its own report.
4. **Host integration.** The panel owns the pooled allocation because the
   native `chasing` hook judges contacts independently and the host keeps
   one best claim per slot. A monthly native edition plus a date-bounded QSO
   query could make the panel less dependent on operation listings. A native
   claim could represent one qualifying station in one month, leaving phrase
   assignment and the resulting worksheet with the solver.

[Challenge index](https://naqcc.info/challenges.html) ·
[June Field Day example](https://naqcc.info/challenges/challenges202606fd.html)
