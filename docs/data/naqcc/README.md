# NAQCC challenge feed

GitHub Pages serves [the version 1 feed](https://rwjblue.github.io/ham2k-n1rwj-extensions/data/naqcc/v1/challenges.json).
The Pages workflow copies the checked-in JSON into the site on every push to
`main` and on demand. Each record contains the challenge month, title, phrases in
published order, and a link to the original rules. HaLo derives the UTC challenge
dates from the month.

**Refresh NAQCC challenges** runs at 13:17 UTC on the first day of each month.
It can also run on demand from `main`. It reads regular monthly alphabet
challenges linked from the [official NAQCC challenge index](https://naqcc.info/challenges.html)
and retains older editions from the checked-in feed. It checks in the JSON only
when it changes. A successful refresh dispatches Pages, including on a rerun
after an earlier dispatch failed.

A failed import leaves the checked-in and published feeds available. The job log
identifies the page to inspect if an official format changes or a phrase list
fails the announced letter-count check.

To validate the current source and write a local preview:

```sh
mise run naqcc:refresh-challenges --output /tmp/naqcc-challenges.json
```
