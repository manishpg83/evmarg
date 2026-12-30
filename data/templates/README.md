# The station sheet

For the people who collect, review and publish stations. The rules come from sections 5 and 8.4 of
`docs/requirements/requirements.md`.

| File                   | What it is                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------ |
| `set-up-sheet.gs`      | Makes the sheet in Google Sheets, with its lists and protected columns                                 |
| `stations.csv`         | Only the column names                                                                                  |
| `stations-example.csv` | **Invented examples, not real stations.** They show how to fill in a row. Never copy them to the sheet |

## Make the sheet (once)

Use a computer, and a browser window that is signed in to the client's Google account only. With several
accounts, Google often fails to open the script page.

1. Open <https://sheets.google.com> and make a new, blank Google Sheet. Give it a name.
2. Choose Extensions, Apps Script. A page opens with a file `Code.gs`. Delete everything in it.
3. Open `set-up-sheet.gs` from this folder in Notepad: right-click the file, then "Open with". Copy all of
   it (Ctrl+A, Ctrl+C), paste it into the empty `Code.gs` (Ctrl+V), and save with Ctrl+S.
4. Above the text, `setUpSheet` must be chosen beside "Debug". Press Run.
5. The first time, Google asks for permission. The screens can differ a little:
   - Choose "Review permissions", then the same account.
   - Google may warn that it has not verified this app, because the script is your own copy. Then choose
     "Advanced" and "Go to ... (unsafe)". The script can use only this one sheet and sends nothing anywhere.
   - If there is a box to tick, tick it. Without this permission the script stops.
   - Choose "Allow" or "Continue".
6. Wait for "Execution completed" below the text. Go back to the sheet. It now has the tabs **Stations**,
   **Lists** and **Network contacts**. An empty first tab may be left over, and you can delete it.
7. If an error appears instead, or "There is already a tab", the sheet may not be complete. Do not use it.
   Start again at step 1 with a new, blank sheet.
8. In the **Lists** tab, type the codes of collectors and reviewers under `staff_code`, one in each cell.
   Until then `collector` and `reviewer` accept nothing. Use codes such as EV-C1 for a collector and EV-R1
   for a reviewer, never names. Do not use a short code such as C1: it can also be printed on a charger, and
   then the import refuses that station. The maintainer adds the same codes with the `evmarg staff` command.
9. Choose Share. Add each person by their email address, as Editor. Under "General access", keep
   "Restricted". Never use "Anyone with the link".
10. Choose Data, Protect sheets and ranges. Four ranges of the Stations tab are called "Only reviewers".
    For each one, click it, choose "Set permissions", tick the reviewers, and press Done. Leave the others
    as they are.
11. In the **Stations** tab, fill in `station_id` for the next stations in advance: GJ0001, GJ0002 and so on.

The Stations tab has 1,000 rows, which is enough for 999 stations. When it gets full, do not add rows at the
bottom, because they may have no lists and no protection. Only the owner of the sheet, which is the account
that made it, adds rows:

1. Click the number of the last row, at the left. Choose Insert, Rows, "Insert 1 row above".
2. In the new row, check that the `status` cell offers the list.
3. Ask a collector to type something in the `reviewer` cell of the new row. Google must refuse it. If it does
   not, do not use the row, and tell the maintainer.

A new area or network must be added at the end of its column in the Lists tab before it can be chosen. Area
names must be the same as on the site, which are those in `data/geo/areas.geojson`.

## Fill in a row

One row is one station. "Yes" means that the row is refused while the cell is empty. A station that is
already published then stays as it was.

| Column                                 | Needed         | What to write                                                                                                 |
| -------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------- |
| `station_id`                           | Yes            | Already there, such as GJ0001. Each ID belongs to one station for ever, also after it has closed              |
| `state`, `area`                        | Yes            | Choose from the list. The import compares them with the position                                              |
| `name`                                 | Yes            | As on the sign, or the network and the name of the site. In English                                           |
| `address`, `pin_code`                  | Yes            | As shown or told at the site. The PIN code has 6 digits                                                       |
| `latitude`, `longitude`                | Yes            | From your phone while you stand at the charger, such as 0.1000 and 0.0000                                     |
| `accuracy_m`                           | Yes, in person | The accuracy that the phone shows, in metres. It must be 20 or less                                           |
| `road`, `direction`                    | On a highway   | The road number, and whether you can reach the charger from one direction (`towards`), `both`, or `not known` |
| `towards`                              | With `towards` | The place that the traffic drives to                                                                          |
| `network`                              | Yes            | From the charger or sign. If you cannot tell, choose "Network not known"                                      |
| `operator`                             | No             | Only when it is not the network                                                                               |
| `connector_1_type`                     | Yes            | From the label on the charger. Choose "Other" when it is not in the list                                      |
| `connector_1_quantity`                 | Yes            | How many connectors of this type and power there are                                                          |
| `connector_1_power_kw`                 | Yes            | Only the number from the label, such as 50, or "not known"                                                    |
| `connector_2_...` to `connector_6_...` | No             | The next types. Fill in all three cells of each. The same type with another power gets its own three cells    |
| `charging_points`                      | Yes            | How many vehicles can charge at the same time. Count them                                                     |
| `status`                               | Yes            | See "Status" below                                                                                            |
| `access`                               | Yes            | From signs or staff. A private station is not shown to drivers                                                |
| `opening_hours`                        | No             | From signs or staff                                                                                           |
| `price`, `price_seen_on`               | No             | As on the charger or sign, with the date you saw it. Fill in both or neither                                  |
| `printed_number`                       | No             | The station number printed on the charger                                                                     |
| `vehicles_served`                      | No             | Only when a sign says which vehicles may charge                                                               |
| `how_checked`                          | Yes            | "In person" or "By the operator". A phone call is not a check                                                 |
| `checked_on`                           | Yes            | The date of the visit, or of the operator's message                                                           |
| `collector`                            | Yes            | Your own code                                                                                                 |
| `source`                               | Yes            | "Own check" after a visit, "Operator permission" when the operator told us                                    |
| `licence`                              | Yes            | "Own check", or the reference of the operator's permission                                                    |
| `permission_ref`                       | By operator    | Where the operator's written permission to publish is kept                                                    |
| `evidence_ref`                         | Yes            | The folder with the photos, or the operator's message                                                         |
| `finding_note`                         | No             | **Drivers see this.** See below                                                                               |
| `reviewer`, `reviewed_on`              | Yes            | Only for the reviewer, who must not be the collector                                                          |
| `duplicate_of`, `separate_from`        | No             | Only for the reviewer. See "Possible duplicates"                                                              |

Type the values. If you must paste one, use Ctrl+Shift+V, because an ordinary paste can remove the list
from the cell.

Dates are written year, month, day: 2026-01-31. A date in the future is refused, and so is a `checked_on`
or `price_seen_on` before 2020-01-01: it is nearly always a slip in the year. Do not start a cell with
`=`, `+`, `-` or `@`, because a sheet can run it as a formula. Only a negative position may start with `-`.
Write staff codes only in `collector` and `reviewer`: in another cell that holds nothing else, the import
refuses the row, or leaves out the finding note.

**Status**

| Choose         | When, on the day of the check                                                         |
| -------------- | ------------------------------------------------------------------------------------- |
| Operational    | At least one charging point was on and showed no fault, or the operator said it works |
| Out of service | Nothing could be used, but the station is still there                                 |
| Unknown        | It is there, but you could not tell whether it works                                  |
| Removed        | It is confirmed closed or gone. Keep the row: deleting it does not remove the station |

**Finding note.** It helps a driver find the charger once they are at the site: floor, entrance, parking
bay, landmark, or whom to ask by their job. Example: "Basement 2, ask security". At most 120 characters,
in English. Never write a person's name, a phone number, an email address, a vehicle number, a door code,
an opinion, a price, or whether a charger is free. The import leaves out a note that is too long, or has
an email address or 7 digits in a row. It cannot recognise a name, so the reviewer must.

**Changing a station that is already published.** The reviewer must check the row again after every change
and fill in a new `reviewed_on`. It must be a later day than the review that we hold. If it is not, the
import refuses the row, names the columns that changed, and keeps the station as it was. The other rows are
still imported.

- This counts for everything that drivers see and for the check itself: also a corrected spelling, a new
  finding note, or the status Removed.
- It does not count for `state`, `area`, `accuracy_m`, `collector`, `reviewer`, another spelling of the same
  network, another order of the connectors, `duplicate_of` or `separate_from`.
- Was the row already reviewed today, and is there one more correction? Then the reviewer checks it again
  tomorrow and writes that date. A second review on the same day is refused, and so is a date in the future.
- Never write a later date without a new review.
- Must a station disappear from the site at once? The maintainer can hide it with the `evmarg station hide`
  command.

**Possible duplicates.** Two stations of the same network within 50 metres of each other may be one
station. A new one waits until the reviewer decides:

- The same station: write the ID of the other one in `duplicate_of`. If the duplicate is already
  published, also set its status to Removed, with a later `reviewed_on`.
- Two stations: write the ID of the other one in `separate_from`. In one of the two rows is enough.

**Network contacts.** In their own tab, once for each network: the public customer number and website, as
printed on the charger or sign (with a photo), or from the network in writing. Never a guard's or an
employee's own number. The station import does not read this tab. The maintainer enters the details with
the `evmarg network contact` command.

## Publish (maintainer)

1. Open the Stations tab. Choose File, Download, Comma-separated values. Only the open tab is downloaded.
   Rename the file to `stations.csv`, and open Git Bash in its folder.
2. Trial run. It changes nothing:
   `ssh evmarg "evmarg import check --source own" < stations.csv`
3. Read the whole report. It also lists the decisions on possible duplicates that will be saved. Correct
   rejected rows in the sheet and start again, or leave them for later: the other rows can be published
   without them. The earlier version of a rejected station stays.
4. Apply the same file with the plan code from the last line of the report:
   `ssh evmarg "evmarg import apply --source own --plan <code> --reason 'Weekly import'" < stations.csv`
5. Open one changed station on the site.

If the file or our data changed after the trial run, the plan code no longer fits and nothing is applied.
An import that would remove more than 20% of the stations is always refused.
