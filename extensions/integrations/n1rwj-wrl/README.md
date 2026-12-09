# World Radio League for Ham2K

Push new contacts from Ham2K Logger to an existing [World Radio League
(WRL)](https://worldradioleague.com/) logbook. This requires a native
Ham2K Logger build that supports extension API 29 or later and the
`EXP PUSH` experiment. It does not run in the original Ham2K PoLo.

## Set up and push

1. Download `n1rwj-wrl-*.h2kext` from the [GitHub release](https://github.com/rwjblue/ham2k-n1rwj-extensions/releases/latest)
   and select it under **Settings → Extensions & Features → Install from file**.
   To build from source instead, run `mise run pack n1rwj-wrl`.
2. In Ham2K's command field, run `EXP PUSH` to enable Data Transfer if it is
   not already on.
3. In WRL, open **Integrations → Developer API** and create an API key with
   permission to list logbooks, read contacts, and create contacts. Free accounts
   can create keys.
4. In Ham2K, go to **Settings → Exports & Imports → World Radio League**
   and connect with the API key. Ham2K keeps it in the platform keychain.
5. Open **Exports** for an operation (or from **Logs** or **Chasing**).
   Under **Sync & Push to Services**, find your WRL logbook and choose
   **Push**. Check the destination before sending: WRL does not let you
   move a contact to a different logbook.

This sends one contact at a time over the [WRL API](https://worldradioleague.com/developer/).
It sends the contact's station callsign, time, frequency, mode, reports,
grids, and supported POTA, SOTA, IOTA, and WWFF references when present.
Private fields and free-text notes are not sent. Contacts without a frequency
are reported rather than assigned an invented one.

The extension never runs in the background or edits or deletes remote
contacts. Ham2K remembers successful pushes per logbook. WRL may consider
contacts up to 15 minutes apart duplicates; the extension marks a duplicate
sent only when the existing contact is in the selected logbook at the same
UTC time. Other conflicts remain for review.

If a push is interrupted or reaches an API limit, wait for any WRL quota
to reset, then push again. Successfully recorded contacts are skipped. For
a large historical import, export an ADIF file from Ham2K and import it in WRL.
