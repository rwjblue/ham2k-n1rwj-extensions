# Contest CW keyer presets

SST, CWT, and MST offer a CW message set under **CW Keyer → Sets → Extensions**.
Select the set for the contest you are operating. You can duplicate it in the
set manager to edit your copy. The embedded sets require Extension API 21.

| Key | Run | Search & Pounce |
| --- | --- | --- |
| F1 | CQ, contest name, own call | CQ, contest name, own call |
| F2 | Sent exchange | Sent exchange |
| F3 | TU, own call, contest name | `TU` |
| F4 | Own call | Own call |
| F5 | Other station's call, with `?` on a partial | Other station's call, with `?` on a partial |
| F6 | Answer with their call and your exchange, or ask back a partial | Repeat your exchange |
| F7 | `QRS PSE` | `QRS PSE` |
| F8 | `AGN?` | `AGN?` |

F2 previews the exchange or shows when it needs setup. The keys follow the
radio's style with Enter Sends Messages on or off.

HaLo's Enter Sends Messages uses the N1MM positions for F1–F5 and F8. In Run,
Enter answers a caller with F5 followed by F2. In S&P, Enter uses F4 to call
and F2 to send the exchange when logging. [HaLo’s Enter Sends Messages guide](https://github.com/ham2k/halo/blob/main/docs/design/logging-fields.md#enter-sends-messages)

N1MM's default assignment lists F6 as QSO B4. Its example CW message
file and K1USN's SST setup use F6 to repeat the exchange. F7 asks the
other operator to slow down. Set your own speed in HaLo. SST caps it at
20 WPM and ICWC asks operators to stay at 20–25 WPM for MST.
[HaLo key mapping](https://github.com/ham2k/halo/blob/b4676c1/app/lib/services/cw_message_set.dart#L70-L88) ·
[N1MM assignments](https://n1mmwp.hamdocs.com/setup/keyboard-shortcuts/#message-key-assignments) ·
[N1MM sample messages](https://n1mmwp.hamdocs.com/setup/function-keys/#cw) ·
[K1USN SST setup and rules](https://www.k1usn.com/sst) ·
[ICWC MST rules](https://internationalcwcouncil.org/mst-contest/)

DXLog and Win-Test also put CQ, exchange, and the two calls on F1, F2, F4,
and F5. Their F3 and QSO-complete key differ from HaLo's.
[DXLog keys](https://dxlog.net/docs/index.php/Getting_started) ·
[Win-Test keys](https://www.win-test.com/ref_manual/en/keys.html)

Configure your sent exchange in the contest operation before keying. SST
sends first name and location, CWT sends first name and the configured
member number, QTH, or `CWA`, and MST sends first name followed by the
draft's MST serial. The presets send full digits. F2 stays silent if a
required part of your sent exchange is missing.

For manual Run, call CQ with F1 and answer with F6. When the exchange is
complete, log and send F3. For manual S&P, use F4 to call and F2 to send your
exchange when called back. If you use Enter Sends Messages, enable it before
picking the preset, then choose Run or S&P in the keyer. In S&P, use F4 to
call again while waiting for a reply. Listen and verify a prefilled exchange
before you press Enter to log. In MST, enter the **Received #** you copied for
this contact.

## Import or edit a standalone copy

The source files are HaLo CW set documents written as JSON. After
`mise run pack`, each contest's `build/assets/` contains the same document
as a `.h2kset` file. Use **Manage CW Message Sets → Import** and select
the file. You can also save a source file with the `.h2kset` extension.

- [SST.h2kset.json](../extensions/contests/n1rwj-sst/assets/SST.h2kset.json)
- [CWT.h2kset.json](../extensions/contests/n1rwj-cwt/assets/CWT.h2kset.json)
- [MST.h2kset.json](../extensions/contests/n1rwj-mst/assets/MST.h2kset.json)
