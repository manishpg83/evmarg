# Reference data: invented, for tests only

Nothing here is real. It is the test data from section 11 of `docs/requirements/requirements.md`.
**Never load it into the live site.**

| File                 | Holds                                                                   |
| -------------------- | ----------------------------------------------------------------------- |
| `base.json`          | Test State, stations T1 to T10, networks N1 to N3, source F1, places    |
| `growth.json`        | Test State 2 with one station, for the growth test                      |
| `second-source.json` | Source F2, set to "Not shown", with one station of network N4 (U2 - U4) |

`npm run db:seed:reference` loads `base.json`. A `box` is west, south, east, north. Dates are written
as days ago, so the results in section 11 stay true on any day.

Tests call `resetReference` before each case, and `addReference` for the other two files. Both are in
`api/src/db/reference.ts`. `resetReference` deletes everything first, so it accepts only a database
whose name ends in `_test`.

Safeguards:

- Every state's slug starts with `test-`.
- The loader refuses when `NODE_ENV` is `production`.
- Whatever `NODE_ENV` is, it also refuses when the database holds a row that it did not load itself, or
  that was changed since. Opening pages of the site adds daily totals, so this can happen on your own
  computer too. Then make an empty database, run `npm run db:migrate` and load again.
- It leaves the setting `reference_data` behind, so that `holdsReferenceData` can tell. It holds the
  numbers of the database transactions that loaded the data. Do not change it by hand.
- The release for the server does not contain this folder.
