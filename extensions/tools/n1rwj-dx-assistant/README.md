# DX Assistant

DX Assistant promotes fresh DX spots into the HaLo Spots panel's **Picks**.
It ranks the board you already use, including DX cluster and RBN reports.
Follow an expedition and it gets priority whenever a fresh spot matches a
contact you still want to make.

## Use it in HaLo

1. Install the extension in **Settings → Extensions & Features**. It
   requires extension API 25 or newer. The assistant starts enabled. Its
   switch lives under **Settings → Application Preferences → Assistants**.
2. Open an operation that allows spot assistance and keep the **Spots**
   panel visible. Picks use your existing spot sources, band and mode
   filters. HaLo's new-entity, band, mode, or multiplier verdicts can help
   prioritize ordinary spots when those verdicts are available.
   Among reports with the same priority and age in minutes, favor spotters
   within 500 km of the operation's grid. RBN and SSB cluster reports can
   supply a grid. For an SSB report without one, DX Assistant can estimate
   the spotter's registered location from HaLo's Offline Lookups data files
   when available. The pick labels that estimate.
3. Add the **DX Assistant** panel to your layout to browse the expedition
   list. If the list has not downloaded yet, update **DX Expeditions** in
   **Settings → Data Files**. The calendar comes from
   POTACAT, which aggregates NG3K ADXO, DX-World, and DXNews.
   [POTACAT announcements](https://potacat.com/dxpeditions/)
4. Choose **Follow** beside an expedition. Leave band and mode open for any
   contact, or select a target band and mode. You can follow another
   combination for the same expedition. Check progress or remove targets in
   **Following**.

The assistant matches the announced on-air callsign and uses HaLo's log to
check off a target. A schedule alone never creates a live spot. A matching
QSO counts as worked whether or not there is a confirmation. HaLo can show a
LoTW confirmation when the matching QSO carries one, and the announcement
list can show a LoTW route listed by the expedition.
The panel reads the same LoTW QSL field whether it comes from an ADIF import
or a future LoTW sync that updates the QSO in HaLo.

## Lifetime DXCC Picks

1. Open HaLo's command palette (**⌘K** on Mac) and enter `EXP CHASE`. Confirm
   if HaLo offers to enable Chasing. If it offers to disable Chasing, the
   experiment is already on.
2. Open **Chasing** from the sidebar and select its header. Keep **DXCC**
   enabled under **Chasing Goals** and **New reference**, **New band**, and
   **New mode** enabled under **Alerts**.
3. Return to your normal operation. HaLo uses your lifetime DXCC checklist
   to flag all-time new entities, bands, and modes for Picks.

With `EXP CHASE` off, Picks still promotes followed DXpeditions, contest
multipliers, and ordinary cluster and RBN reports. Nearby receivers and
SSB spotters still help break ties. If you just turned Chasing off, refresh
Spots to clear any remaining lifetime DXCC Picks.

The panel, follow list, and ranking run inside HaLo. Agent Link clients that
are connected can see the Picks and their notes through `get_spots`.
