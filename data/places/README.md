# Place list

`places.csv` is what the place search knows (AC-105). It is loaded with `evmarg places load < places.csv`
and offered as a download on "About the data".

|                        |                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source                 | OpenStreetMap, through the Overpass API                                                                                                                 |
| Data of                | 24 December 2026, 06:51 UTC (places) and 06:53 UTC (districts)                                                                                          |
| Licence                | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The whole list, additions included, is published under it                                   |
| Required credit        | © OpenStreetMap contributors, linked to https://www.openstreetmap.org/copyright                                                                         |
| SHA-256 of the answers | places `3d0202c221ea1aa632b4edd388456131ffbaa99371ac41ff275348e235c7af64`, districts `64176262bb051fe048bff84768ff594842ba738a2de8fecc98701e2f4514f5a0` |

## Columns

UTF-8 without a byte order mark, commas, LF line endings. `additions.csv` has the same columns (see below).

| Column       | Meaning                                                                                                           |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| `id`         | `osm-` with `n`, `w` or `r` and the OpenStreetMap number. In additions: `add-` and a name, such as `add-old-town` |
| `state`      | Slug of the state                                                                                                 |
| `name`       | In Latin letters, because the site is in English                                                                  |
| `context`    | District, or the state when the district is not certain                                                           |
| `alt_names`  | Other spellings, also in Gujarati and Hindi, with a vertical bar between them                                     |
| `lat`, `lon` | WGS 84 degrees                                                                                                    |
| `rank`       | 1 city of 100,000 people or more, 2 other city or town, 3 suburb, 4 village, 5 smaller                            |

## What is left out

Of 3,914 entries read, 3,340 are in the list:

- 246 marked `locality`: mostly buildings, housing societies, lakes and road crossings, and some people's names.
  Only one with its own Wikidata entry that is not a natural feature or a sight is kept: Juhapura, Gilosan
  and Tuna Port. Real places are still lost, such as Bhestan (Surat), Hansol-Sardarnagar and Muthiya Gam
  (Ahmedabad), because nothing in the map tells them from the rest. A person who knows one can add it.
- 9 with no name in Latin letters, or with a word or number typed by mistake. When only `name:en` is wrong,
  `name` is used: Dattapura (Vadodara), punadi patia (Kutch) and Gothangam (Surat).
- 3 single buildings: two blocks of flats and a children's home.
- 8 military and nuclear sites. Whether these may be published needs legal advice.
- 146 of the smallest entries in Devbhumi Dwaraka district, because many carry a private person's name, and
  6 of the smallest that are in no district, because they could be there.
- 156 repeats. The map often holds one place as a point and as an outline. Two entries within 400 m whose names
  differ by one letter also count as one, and the second name becomes another spelling. They stay apart when
  the map has an outline for each name, as for Rajpar and Rajpur (Morbi).

Census marks such as "(CT)" are taken off. Names and spellings are otherwise as the map's contributors wrote
them. They have not been checked on site.

**Known limit:** 156 places, in 76 groups, share name and district with another one, so they look alike in the
suggestions. 119 of them are in Kutch. They are different places, too far apart to join.

## Changing the list by hand

`additions.csv` has two kinds of row. Everything in it is published under ODbL with the rest. Write only what
you know yourself or what our documents or OpenStreetMap say, **never from Google** or another map. Then make
the list again.

**A new place** has an ID that starts with `add-` and every column except `alt_names` filled in. There is none
until a person who knows the places adds them.

**A place already in the list** gets another spelling or another rank with its `osm-` ID, its exact `name`, and
`alt_names` or `rank` or both. The other columns stay empty. Spellings are added to those from the map:

```csv
osm-n245711197,,Ahmedabad,,Amdavad,,,
```

An added spelling ranks below names in which a word starts with the same text: "Mehsana" offers Mehsana
Lakhvad first and Mahesana second. That order comes from the search, not from this list.

The build stops when no place has that ID and name, because the map may have changed. Find the new ID in
`places.csv` and correct the row.

| Rows now                                   | From                                                                         |
| ------------------------------------------ | ---------------------------------------------------------------------------- |
| Amdavad                                    | Architecture, section 3                                                      |
| Rank 3 for Navrangpura in Ahmedabad        | It is part of the city (architecture, section 3). The map calls it a village |
| All others, such as Mehsana and Bet Dwarka | The `wikipedia` tag of the same place in OpenStreetMap                       |

## When the build stops

**Too few places.** With fewer than 3,000 places from the map, `places.csv` stays as it was. The answer was
empty or cut short: ask for the places again.

**The districts.** The filter for private people's names needs the right district. The build stops, and
`places.csv` stays as it was, when the districts answer has fewer than 30 districts, has no "Devbhumi Dwaraka"
or fewer than 300 places in it, or when more than 20 places are in no district. First ask for the districts
again. If the map itself has changed, correct the name or the limits at the top of `rows.ts`, and read every new
name in that district before you save the list.

## Making it again

From the repository root, with an empty folder in place of `<folder>`:

```bash
for name in places districts; do
  curl -A "place-list-build/1.0" --data-urlencode "data@data/places/$name.overpassql" \
    -o "<folder>/$name.json" https://overpass-api.de/api/interpreter
done
node data/places/build.ts "<folder>/places.json" "<folder>/districts.json"
npx vitest run --project tools data
```

**A person must read the new names before the new list is used.** The build prints every name and spelling that
its district did not have in the last `places.csv`. Look for names of private people in every district: the
filter covers only one. If there is one, do not use the list. The names are printed only once, because the
build replaces the file. Before a commit, `git diff data/places/places.csv` shows the changes again.

Then update the dates, numbers and SHA-256 values above.
