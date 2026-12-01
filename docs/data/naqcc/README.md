# NAQCC challenge feed

GitHub Pages serves [the version 1 feed](https://rwjblue.github.io/ham2k-n1rwj-extensions/data/naqcc/v1/challenges.json).
The Pages workflow refreshes it daily and can also run on demand. It reads regular
monthly alphabet challenges linked from the [official NAQCC challenge index](https://naqcc.info/challenges.html).
Each record contains the challenge month, title, phrases in published order, and a
link to the original rules. HaLo derives the UTC challenge dates from the month.

The versioned JSON in this directory is a bootstrap seed. An automated run
starts with the seed and the existing Pages feed, retaining older editions as
the NAQCC index changes over time. A failed import leaves the published feed in
place. The job log identifies the page to inspect if an official format changes
or a phrase list fails the announced letter-count check.

To validate the current source without editing the seed or deploying anything:

```sh
mise run naqcc:refresh-challenges --output /tmp/naqcc-challenges.json
```
