# EVMarg: Architecture

- **Based on:** requirements v1.1, the approved design, and `data-check.md`
- **API:** `api-contract.yaml` in this folder. Frontend and backend are both built from it
- **Prices, versions and terms checked:** 2026-12-23
- **Budget (Q-7):** "keep the cost as low as possible". No figure was given, so none is recorded. Whether legal advice will be paid for is unanswered

## 1. Summary

One small server in Bangalore runs everything: the web server, the API, the database and our own map file. There is no map supplier, place search supplier, cache, queue or content network. About Rs 910 a month at launch, including tax and the domain.

| Part | Choice |
|---|---|
| Website | Vue 3, Vite, TypeScript. A static single-page app |
| API and maintainer commands | Node.js 24, Fastify 5, TypeScript. One program with two entry points |
| Database | PostgreSQL 18, on the same server, without PostGIS |
| Map | MapLibre GL JS, reading one Protomaps (PMTiles) file from our server |
| Place search | Our own place list, in PostgreSQL |
| Server | DigitalOcean Droplet, Bangalore (BLR1), Ubuntu 26.04 LTS, nginx, systemd |

```mermaid
flowchart LR
  Driver[Driver's browser] -->|HTTPS| Nginx
  subgraph Server["One server, Bangalore"]
    Nginx[nginx: TLS, limits, logs]
    Nginx --> Web[Website files]
    Nginx --> Tiles[Map file, PMTiles]
    Nginx -->|/api/v1| API[API, read only except daily totals]
    API --> DB[(PostgreSQL)]
    CLI[evmarg command] --> DB
    Timer[Hourly and daily jobs] --> CLI
  end
  Maintainer -->|SSH key| CLI
  Collector --> Sheet[Shared sheet and photo folder]
  Reviewer --> Sheet
  Sheet -->|CSV downloaded by maintainer| Maintainer
  Timer -->|Alerts, no personal data| Monitor[Healthchecks.io]
  Uptime[DigitalOcean Uptime] -->|Checks from outside| Nginx
  Driver -->|Directions link| MapApp[Driver's map app]
```

The website uses only the public API, so a later Android or iOS app can use the same one.

## 2. Cost

Rs 92.31 to the dollar ([mid-market, 17 December](https://www.poundsterlinglive.com/data/currencies/usd-pairs/USDINR-exchange-rate/history/2026), read in a search summary), plus 18% GST. Card and conversion fees are not included.

**Traffic assumptions. These are guesses, not measurements.** A visit moves 1.5 MB (app, map and data) and makes 4 search requests.

| | Launch | Busier |
|---|---|---|
| Visits | 300 a day, 9,000 a month | 5,000 a day, 150,000 a month |
| Data sent | about 14 GB a month | about 225 GB a month |
| Searches in the busiest hour (10% of the day) | 2 a minute | 33 a minute |

**Recommended: DigitalOcean, paid monthly, no commitment**

| Item | Launch, Rs a month | Busier, Rs a month | Source |
|---|---|---|---|
| Server | 654 ($6: 1 GB memory, 1 CPU, 25 GB disk, 1,000 GiB transfer) | 1,307 ($12: 2 GB memory, 50 GB disk, 2,000 GiB) | [Prices](https://www.digitalocean.com/pricing/droplets), [GST](https://docs.digitalocean.com/platform/billing/taxes/ind/) |
| Database | 0, on the server | 0 | |
| Map tiles | 0, our own file | 0 | [Terms](https://docs.protomaps.com/basemaps/downloads) |
| Place search | 0, our own list | 0 | [Terms](https://www.openstreetmap.org/copyright) |
| Backups, daily | 196 (30% of the server) | 392 | [Prices](https://www.digitalocean.com/pricing/droplets) |
| Monitoring | 0: one free uptime check, and Healthchecks.io free plan | 0 | [Uptime](https://docs.digitalocean.com/products/uptime/details/pricing/), [Healthchecks.io](https://healthchecks.io/pricing/) |
| Email | 0: an existing mailbox, or a free plan | 0 | [Zoho](https://www.zoho.com/mail/zohomail-pricing.html) |
| Domain (.in) | 61 (Rs 625 a year plus GST) | 61 | [Domain India](https://domainindia.com/support/kb/are-there-any-hidden-costs-or-setup-fees). [OVH](https://www.ovhcloud.com/en-in/domains/tld/in/) is similar at Rs 616. Both read in a search summary |
| **Total** | **about 911** | **about 1,761** | |

**Alternative: Hostinger KVM 1** ([prices](https://www.hostinger.com/in/vps-hosting)): 4 GB memory, 50 GB disk, 4 TB, weekly backups included. The same plan covers both traffic cases.

| | DigitalOcean | Hostinger |
|---|---|---|
| Monthly, with domain | 911, or 1,761 when busier | 768 for the first 24 months, then 1,240, if GST is added to the listed price |
| Paid up front | Nothing | 24 months: Rs 14,376 before any GST |
| Over the transfer allowance | [$0.01 a GiB](https://docs.digitalocean.com/platform/billing/bandwidth/) | [Slowed to 10 Mbps](https://www.hostinger.com/support/8789965-what-happens-if-your-vps-bandwidth-resource-limits-are-exceeded/). No fee is mentioned |
| Backups | Daily, [same data centre](https://docs.digitalocean.com/products/backups/details/features/) | Weekly. Location not stated, and our backups hold IP logs that must stay in India |

DigitalOcean is recommended because launch has no date. Fieldwork may take months to start, and a server can be bought when needed and deleted at any time. If launch is certain and traffic reaches the busier case, Hostinger is cheaper, once its backup location is confirmed.

**Looked at and not chosen.** AWS Lightsail in Mumbai: similar price, but [$0.13 a GB](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-data-transfer-allowance.html) over the allowance, 13 times more. Managed databases: [$15 a month and up](https://aws.amazon.com/lightsail/pricing/), more than everything else together.

**Prices and terms not verified**

- The Bangalore price of the $6 server. DigitalOcean lists one price for all regions, but one third-party list shows $7 there. The launch total would then be about Rs 1,053.
- GST on Hostinger's prices, its monthly-payment price, its Indian city and its backup location.
- Whether Healthchecks.io's free plan allows commercial use. Its [terms](https://healthchecks.io/terms/) do not restrict it.
- Whether Zoho's free plan is offered in India.
- The domain price. The wanted name was not looked up.
- How many days DigitalOcean keeps daily backups.

**Not in the table:** legal advice, fieldwork, the specialist's check, and app store fees for later apps.

### Protection against surprise bills

DigitalOcean's [spend alerts](https://docs.digitalocean.com/platform/billing/spend-alerts/) are emails, not a cap. So the server limits itself. An hourly job reads how much has been sent.

| Trigger | What happens | What drivers see |
|---|---|---|
| Spend alert at 80%, 100% and 120% of the expected bill | Email to the account owner | Nothing |
| 80% of the transfer allowance sent this month | Alert | Nothing |
| 95% of it | `GET /site` returns `map: null` and nginx stops serving the map file | "The map is unavailable. The list, filters and directions still work." (FC-6) |
| Allowance plus 500 GiB | A firewall quota on the server (nftables) stops all outgoing traffic except SSH until next month, or until a maintainer raises it | The site does not open |
| One address sends too many requests | 429 for a minute | "Too many searches in a short time. Try again shortly." |

The quota limits the extra charge to $5, about Rs 545. The worst monthly bill at launch is therefore about Rs 1,456 with the domain. The server never changes size and nothing else is bought automatically. At launch traffic the site uses under 2% of the allowance.

## 3. Map and place search

### Decision: host both ourselves

| Option | Commercial use | Limits and cost | Verdict |
|---|---|---|---|
| **Own Protomaps file** | Yes. Produced Work under ODbL, credit OpenStreetMap | None. [Copy the file, do not link to theirs](https://docs.protomaps.com/basemaps/downloads) | **Chosen** |
| OpenStreetMap's public tiles | [Access may be withdrawn at any point](https://operations.osmfoundation.org/policies/tiles/) | No bulk download or offline use | No |
| OpenStreetMap's public search (Nominatim) | [Access may be withdrawn](https://operations.osmfoundation.org/policies/nominatim/) | 1 request a second. Suggestions while typing are forbidden | No |
| OpenFreeMap public tiles | [Yes](https://openfreemap.org/) | No limits, but no service promise. Another company would receive drivers' IP addresses | Fallback only |
| MapTiler | Free plan is [for testing and non-commercial use](https://www.maptiler.com/cloud/pricing/) | $30 a month, with a spending limit | Paid fallback for map and search, about Rs 3,270 a month with GST |
| Google Maps | Yes | [Free monthly calls](https://mapsplatform.google.com/pricing/). India prices were not on the page read. Its place data may not be used with another map | No |

**Map file.** One extract, longitude 71.8 to 73.8 and latitude 21.4 to 23.9, covers both launch areas with at least 50 km around them. Its size was measured from the index of the 22 December 2026 build: **55 MB** for zooms 8 to 15, largest tile 107 KB. Zoom 7 is included too, so that a 50 km radius fits on a phone.

- Made with `pmtiles extract <build-url> region-<date>.pmtiles --bbox=71.8,21.4,73.8,23.9 --minzoom=7 --maxzoom=15` ([tool](https://docs.protomaps.com/pmtiles/cli)), by the maintainer or DevOps on the server. The tool is not on this computer and nobody needs it to build the site.
- Refreshed about every 6 months, or when an area opens. Not stored in git. Public builds are kept for only a week, so keep our copy.
- Fonts and icons for the map are also served by us. No map request goes to another company.
- **Credit**, always visible on the map: "© OpenStreetMap contributors", linked to its copyright page, and "Protomaps".

**Place list.** From one OpenStreetMap query ([allowed for modest use](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html)), turned into `data/places/places.csv` and loaded by command. Coverage was measured today:

| | OpenStreetMap | GeoNames |
|---|---|---|
| Named places in Gujarat | 3,641 | 4,508 |
| In a box around Ahmedabad and Gandhinagar | **226** | 54 |
| Navrangpura, Maninagar, Vastrapur, Bodakdev, Kudasan | Found | Missing |
| Bopal, GIFT City, Jambuva | Not found by our query | Found |
| Satellite, Infocity, Motera, Prahlad Nagar | Not found by our query | Missing |

OpenStreetMap is better where drivers will search. **It does not hold every village.** So:

- We add missing localities, spellings such as "Amdavad", and landmarks by hand in `data/places/additions.csv`, from our own knowledge and visits, never from Google. Plan for 50 to 100 rows before launch.
- A driver whose village is missing sees the FC-4 message and can use location or browse.
- If this is not enough, GeoNames ([CC BY, commercial use allowed](https://www.geonames.org/export/)) can be added after the licence point below is cleared.

**Licence.** We treat a place list taken from OpenStreetMap as a derived database under ODbL. We publish our whole place list, additions included, as a download from "About the data". It holds nothing private. Station data stays separate: no station fact comes from OpenStreetMap.

### Showing maps of India

The [2021 guidelines](https://onlinemaps.surveyofindia.gov.in/GeospatialGuidelines.aspx) make Survey of India maps or boundary data the standard for political maps, use self-certification, and require data finer than 1 metre to stay in India. Phone positions are normally coarser than that. The Survey of India also [certifies maps that show the external boundary or coastline](https://surveyofindia.gov.in/pages/scrutiny-of-external-boundary-and-coast-line-of-india). Its page describes printed maps and does not mention websites.

We avoid the question where we can:

1. The style draws **no country, state or district boundary** and no country or state name. An automated test checks this.
2. The map cannot be moved outside the launch region or zoomed out past level 7. The region does not reach the international border.
3. The state boundary is used only to choose a message (BR-19). It is never drawn. It comes from Survey of India data, not OpenStreetMap.

**A professional must confirm:**

- that a map with no boundaries, hosted by us, needs no certification, including where it shows the Gulf of Khambhat coast, and what applies if an area near Kutch opens. Requirements section 7 asks for a **map supplier's written confirmation. There is no supplier, so this confirmation takes its place**;
- that charger positions are not on the list of sensitive features;
- the terms for using Survey of India boundary data inside the product;
- that publishing the place list meets ODbL, and whether GeoNames may be mixed in.

## 4. Data model

```mermaid
erDiagram
  STATE ||--o{ AREA : has
  AREA ||--o{ COVERAGE_CHECK : "tested by"
  AREA ||--o{ STATION : contains
  STATION ||--|| STATION_RECORD : "described by"
  SOURCE ||--o{ STATION_RECORD : supplies
  NETWORK |o--o{ STATION_RECORD : names
  NETWORK ||--o{ NETWORK_ALIAS : "also spelled"
  NETWORK ||--o{ NETWORK_CONTACT : "reached by"
  STATION_RECORD ||--|{ CONNECTOR : has
  CONNECTOR_TYPE ||--o{ CONNECTOR : classifies
  STATION_RECORD ||--o{ STATION_CHECK : "verified by"
  STATION_RECORD ||--o{ DUPLICATE_DECISION : "compared in"
  SOURCE ||--o{ IMPORT_RUN : "loaded by"
  STAFF |o--o{ STATION_CHECK : "collects or reviews"
  STAFF |o--o{ AUDIT_LOG : acts
  STATE ||--o{ PLACE : contains

  STATE {
    int id PK
    text slug UK
    text name
    jsonb boundary
  }
  AREA {
    int id PK
    int state_id FK
    text slug
    text type "city or highway"
    text name
    jsonb boundary
    jsonb road_line "highway only"
    text ref_name
    float ref_lat
    float ref_lon
    text status
    date verified_on
  }
  COVERAGE_CHECK {
    int id PK
    int area_id FK
    date checked_on
    int sample_size
    int found
    int network_count
    int largest_network_share
    boolean passed
  }
  SOURCE {
    int id PK
    text code UK
    text kind "own, network, hub, government, community"
    text display "shown or not_shown"
    date agreement_on
    text licence_name
    text licence_url
    text credit_text
  }
  NETWORK {
    int id PK
    text slug UK
    text name
  }
  NETWORK_ALIAS {
    text spelling PK
    int network_id FK
  }
  NETWORK_CONTACT {
    int network_id FK
    text kind "phone or website"
    text value
    text seen_source
    date seen_on
    text evidence_ref
  }
  STATION {
    int id PK
    text public_id UK
    int area_id FK
    timestamptz hidden_at
    text hidden_reason
    date recheck_requested_on
    text recheck_reason
  }
  STATION_RECORD {
    int id PK
    int station_id FK
    int source_id FK
    text source_ref
    text name
    text address
    text pin_code
    float lat
    float lon
    text road_name
    text direction
    text towards
    int network_id FK
    text network_as_supplied
    text operator
    int charging_points
    text status
    text access
    text opening_hours
    text price_text
    date price_seen_on
    text network_station_ref
    text vehicles_served
    text finding_note
    text licence
    date confirmed_on
  }
  CONNECTOR {
    int id PK
    int record_id FK
    text type_code FK
    text type_as_supplied
    numeric power_kw
    int quantity
  }
  CONNECTOR_TYPE {
    text code PK
    text label
    text vehicle_group
    text ocpi_standard
  }
  STATION_CHECK {
    int id PK
    int record_id FK
    date checked_on
    text method "in_person or operator"
    int collector_id FK
    int reviewer_id FK
    date reviewed_on
    text permission_ref
    text evidence_ref
  }
  DUPLICATE_DECISION {
    int record_a FK
    int record_b FK
    text decision
  }
  IMPORT_RUN {
    int id PK
    int source_id FK
    text file_sha256
    timestamptz started_at
    timestamptz finished_at
    text outcome
    jsonb report
  }
  STAFF {
    int id PK
    text code UK
    text name
    text os_user
    boolean is_maintainer
  }
  AUDIT_LOG {
    bigint id PK
    timestamptz at
    int staff_id FK
    text entity
    text entity_id
    text field
    text old_value
    text new_value
    text reason
  }
  PLACE {
    text id PK
    int state_id FK
    text name
    text context
    text search_text
    float lat
    float lon
    int rank
  }
```

Two tables stand alone: `daily_total` (day, metric, bucket, count) and `app_setting` (contact email, map on or off).

- **Station and record are separate** so that feeds are not blocked. Each source keeps its own record, with its own ID, date and licence (AC-90). At launch a unique rule allows one record per station. The [Feed] release drops that rule and adds the choice of values in BR-13, corrections and live status.
- `connector_type` holds the BR-15 table as data, so the specialist's corrections need no new code. `ocpi_standard` maps to OCPI names.
- `daily_total.bucket` is an area, `rest:<state>`, `outside` or `all`. There is no column for an address, device or position (AC-37).
- Polygons are GeoJSON, tested in code. The API holds states and areas in memory for 60 seconds. PostGIS is not needed for a few areas.
- **Visible** (BR-5) is defined once, in a database function `visible_station(today)`. Every page, filter, number and total uses it. `today` is an argument so that tests can set the date.
- When an area's status changes, stations inside overlapping areas are assigned again by BR-19.

**Main queries and their indexes**

| Query | Index |
|---|---|
| Stations within a radius: bounding box, then haversine | `station_record (lat, lon)` |
| Stations in an area | `station (area_id)` |
| One station | unique `station (public_id)` |
| Record of a station | unique `station_record (station_id)` |
| Connectors of the stations found | `connector (record_id)` |
| Import: find the earlier record | unique `station_record (source_id, source_ref)` |
| Possible duplicates and network counts | `station_record (network_id)` |
| Rechecks due, and hidden after 365 days | `station_record (confirmed_on)` |
| Place suggestions | `place` GIN index on `search_text` with `pg_trgm` |
| History of a station or area | `audit_log (entity, entity_id, at DESC)`, `station_check (record_id, checked_on DESC)` |
| Add to a daily total | primary key `daily_total (day, metric, bucket)` |

**Migrations.** Plain SQL with an up and a down part, run by `node-pg-migrate`. CI runs every one up, down and up again.

| Migration | Rolled back by |
|---|---|
| 1 `pg_trgm`, staff, audit log, settings | Drop tables, then the extension |
| 2 States, areas, coverage checks | Drop tables |
| 3 Sources, networks, aliases, contacts, connector types with BR-15 rows | Drop tables |
| 4 Stations, records, connectors, checks, duplicate decisions, import runs | Drop tables |
| 5 Places | Drop table. Load again from the file |
| 6 Daily totals | Drop table. **Totals are lost** |
| 7 `visible_station` function, and database roles' rights | Drop function, revoke rights |

These downs are safe only while the tables hold no real data. After launch, a change is made in two releases: add first, remove in a later release. So the earlier version of the program still runs, and rollback is a switch of version with no down migration. If data is damaged, restore the dump taken just before the release.

## 5. Security, privacy and logs

| Topic | Design |
|---|---|
| **Drivers** | No sign-in. The API is public and read-only, except for adding to daily totals |
| **Collector, reviewer** | No access to the server. They use named Google accounts on the sheet and photo folder |
| **Maintainer** | Own Linux account and own SSH key with a passphrase. Password and root sign-in are off |
| **Who did it** | The command takes the name from the signed-in account, not from typed text. It must match `staff` with `is_maintainer`. A refusal changes no data. It is written to the system log, and to the audit log when the person is known (FC-11) |
| **Database roles** | API: read, and write only `daily_total`. Command: read and write. Migrations: owner. Each is its own Linux user and connects by local socket, so **production has no database password** and no open database port |
| **Input** | Every request is checked against the contract's schemas, with unknown fields refused and 8 KB at most. Every imported row is checked as in section 6. SQL uses parameters only |
| **Output** | Sheet text is shown as plain text. Strict Content-Security-Policy with our own origin only. HTTPS only, with a free Let's Encrypt certificate |
| **Rate limits** | As in the contract, counted in memory. nginx has a higher outer limit against floods |
| **Secrets** | `HEALTHCHECK_URL` in a root-owned file on the server. The contact email is a setting, not a secret. Git holds only `.env.example`. SSH and cloud account keys stay with the human, not on the machine that runs the agents |
| **Accounts** | Two-step sign-in on the hosting, domain, GitHub and Google accounts, all owned by the client (AS-4) |

**FC-12 and shared IP addresses.** 60 a minute is safe at the traffic assumed here: in the busier case all drivers together make about 33 searches a minute. IPv6 users are counted by /64 network. The server counts refusals each day, without addresses, and alerts above 20. If that happens, raise the limit, which needs a requirements change.

**Where data is held**

| Data | Where | Kept |
|---|---|---|
| Stations, places, daily totals | Server, Bangalore | While in use |
| IP addresses, in nginx logs | Server, Bangalore, and its backups in the same data centre | 180 days, then deleted. Backup copies go when the backup expires |
| Driver's coordinates and typed places | Memory, during the request. Sent only in a request body, which is never logged | Not stored |
| Staff names | `staff` table. The sheet uses codes such as C1 | Links from checks and changes are cleared after 24 months by the daily job |
| Sheet and evidence photos | The client's Google account. **Google may store them outside India** | As in requirements section 7. The maintainer deletes old photos from a list the command prints |
| Emails to the contact address | The client's mailbox | 12 months after closing |

- **nginx log line:** time, IP address, method, page type, status, size, duration. Page type means `/api/v1/stations/:id`, not the station, and `/tiles`, not the area viewed. No query string, referrer or browser name.
- **Application log:** request ID, error code and stack. No IP address, body, coordinates or place.
- Directions opens Google Maps ([no key needed](https://developers.google.com/maps/documentation/urls/get-started)), which receives the destination. This happens only when the driver presses the button.
- **Privacy page:** the mockup says a supplier receives the driver's IP address. That is no longer true and the text must say that we host the map and place list ourselves.

**Backups.** The whole server daily, by DigitalOcean. A database dump each night to the server's disk, kept 14 days and so included in the server backup. Once a month, and before each release, the maintainer copies the latest dump to an encrypted disk of their own, because an account lockout would lose the server and its backups together. The dump holds staff names but no driver data. At most 24 hours of data can be lost, and an import can be repeated from the sheet. Target to be running again: 4 hours. DevOps tries a full restore before launch and every 6 months.

**Monitoring.** DigitalOcean Uptime opens `/api/v1/health` from outside. The jobs report to Healthchecks.io, which emails if a report is missing or reports a problem: stale areas by name (FC-17), a refused import (FC-8, BR-9), transfer, disk, refusals, backup failure. DigitalOcean [blocks outgoing mail ports](https://docs.digitalocean.com/support/why-is-smtp-blocked/), so the server sends no email itself. Test that the alert email names the area. If it does not, use one check for each covered area.

## 6. How a maintainer works with station data

**The sheet.** One Google Sheet with a `Stations` tab, one row per station, and lists for the fixed choices (AC-80). It is shared with named accounts only, never "anyone with the link". The review columns are protected so that only reviewers can fill them. Photos go in a folder with the same sharing. No Google key or service account is used: the maintainer downloads the tab as CSV.

**Columns, in any order, names exact:** `station_id`, `state`, `area`, `name`, `address`, `pin_code`, `latitude`, `longitude`, `accuracy_m`, `road`, `direction` (towards, both, not known), `towards`, `network`, `operator`, `connector_1_type`, `connector_1_quantity`, `connector_1_power_kw` and the same for 2 to 6, `charging_points`, `status`, `access`, `opening_hours`, `price`, `price_seen_on`, `printed_number`, `vehicles_served`, `how_checked`, `checked_on`, `collector`, `reviewer`, `reviewed_on`, `source`, `licence`, `permission_ref`, `evidence_ref`, `finding_note`, `duplicate_of`, `separate_from`. Dates are `YYYY-MM-DD`. Station IDs look like `GJ0001`, are listed in the sheet in advance and are never reused.

**To publish an import** (Windows, Git Bash):

1. In the sheet: File, Download, Comma-separated values.
2. Trial run. It changes nothing (AC-71):
   `ssh evmarg "evmarg import check --source own" < stations.csv`
3. Read the report: added, changed, removed, rejected with reasons, notes left out, possible duplicates, new network spellings, stations missing from the file. It ends with a plan code.
4. Fix the sheet and repeat, or apply the same file:
   `ssh evmarg "evmarg import apply --source own --plan <code> --reason 'Weekly import'" < stations.csv`
5. Open one changed station on the site.

The plan code is a fingerprint of the file and the data it was compared with. If either has changed since the trial run, the import is refused. An import is one database transaction, so it applies fully or not at all. Rejected rows are not part of it. BR-9 stops an import that would remove more than 20%.

**Other commands.** Each changing command needs `--reason` and writes to the audit log. All accept `--json`.

| Command | For |
|---|---|
| `evmarg station hide\|show\|recheck\|history <id>` | AC-87, BR-20, AC-35 |
| `evmarg recheck list [--area <slug>] [--csv]` | AC-83 |
| `evmarg area record-check <slug> --on <date> --sample <n> --found <n> --networks <n> --largest <n>` | Section 8.5. Works out pass or fail |
| `evmarg area set-status <slug> <status>` | AC-107 to AC-109. Verified needs a passing check |
| `evmarg geo check\|apply < areas.geojson` | Add or change states and areas (AC-88) |
| `evmarg network add\|rename\|alias\|contact` | BR-17, AC-114 |
| `evmarg source add\|show\|hide`, `evmarg leads list` | AC-67, AC-110, AC-112 |
| `evmarg places load < places.csv` | Replace the place list |
| `evmarg setting contact-email <address>` | AC-118 |
| `evmarg totals --from <date> --to <date>` | Success measures |
| `evmarg staff add\|disable` | Names, codes and maintainer right |
| `evmarg launch-check` | Counts BR-16, SM-7, SM-11 and SM-12, and says what is missing |

Exit codes: 0 done, 1 refused by a rule, 2 bad input, 3 not allowed, 4 system failure.

**Outside sources** use the same importer and columns with `--source <code>`. A converter for Open Charge Map is **not** built for launch: its 32 Gujarat records can be read from the export by hand as leads.

## 7. Folders

One repository with npm workspaces. All packages are added in the first task, so that parallel tasks never edit `package-lock.json`.

```
api/migrations/          SQL migrations
api/src/domain/          Rules: distance, areas, filters, visibility, car suitability
api/src/db/              Queries
api/src/http/            API routes, rate limits, errors
api/src/cli/             evmarg command
api/src/import/          CSV reading, checks, plan, apply
web/src/app/             Router, layout, tokens, API client, shared components
web/src/pages/           home, browse, results, station, networks, about, privacy
web/src/map/             MapLibre, style, markers
web/src/i18n/en/         One text file per page. hi-test/ holds the Hindi test text
data/geo/                State and area boundaries (GeoJSON)
data/places/             Place list and our additions
data/reference/          Test data from requirements section 11. Never loaded on the live site
e2e/                     Playwright, accessibility, speed and load tests
ops/                     nginx, systemd, log rotation, firewall, backup, jobs
deploy/                  staging, production and rollback scripts
.github/workflows/       CI
docs/                    Requirements, design, architecture
```

**Web addresses:** `/`, `/search`, `/states`, `/in/<state>`, `/in/<state>/<area>` (including `rest`), `/stations/<id>`, `/networks`, `/about-data`, `/privacy`. `/search` never holds a position or place. It reads the search from memory or the tab's session storage, and goes to Home if there is none.

## 8. Environments

| | Purpose | Data | Address |
|---|---|---|---|
| Local | Build | Test data | `localhost` |
| CI | GitHub Actions on each push: install, lint, type check, tests, build, audit | Test data | None |
| Staging | Release rehearsal and speed tests, on a server of the production size | Test data only | Behind a password, not indexed |
| Production | The site | Real data | The domain. Behind a password until `evmarg launch-check` passes |

Staging is a second server that exists only while it is in use, at about Rs 1 an hour. It is deleted afterwards, not just switched off, so that it stops costing money. Creating it needs the human's yes.

**Production layout.** `/srv/evmarg/releases/<commit>` with a `current` link. nginx serves the website and the map file. systemd runs the API and the jobs. CI builds the release, because 1 GB of memory is too little to build on the server. Rollback points the link at the previous release and restarts. Jobs, log rotation and the firewall quota are set up from `ops/`.

`deploy/production.sh` already exists in the repo. It was **not read** for this document, because the project's guard keeps other roles away from it. DevOps must check that it fits this layout.

## 9. Commands

Found on this computer: Node 24.11.0, npm 11.6.1, git 2.51, gh, Python 3.14.0, PHP 8.4, OpenSSH, and PostgreSQL 18 running as a Windows service. Docker is installed but was not running, and is not needed. The `psql` on the path is version 17.3 from another program, so the full path is used below.

These commands work once the first task (section 13) has created the scripts. Run them in Git Bash from the repository root.

```bash
# Once. createdb asks for the password of the local PostgreSQL user "postgres"
npm ci
"/c/Program Files/PostgreSQL/18/bin/createdb.exe" -U postgres evmarg_dev
"/c/Program Files/PostgreSQL/18/bin/createdb.exe" -U postgres evmarg_test
cp .env.example .env          # a human fills in DATABASE_URL and TEST_DATABASE_URL
npm run db:migrate
npm run db:seed:reference     # refuses to run when NODE_ENV is production
npx playwright install chromium firefox webkit

# Each day
npm run dev                   # site on http://localhost:5173, API on http://localhost:3000
npm run evmarg -- recheck list

# Checks
npm run lint                  # ESLint and Prettier
npm run typecheck
npm test                      # unit, API and import tests
npm run test:migrations       # up, down, up
npm run test:contract         # contract is valid, and API answers match it
npm run test:e2e              # Playwright, with accessibility scans
npm run test:speed            # AC-39
npm run test:load             # AC-92
npm run build
npm run contract:types        # types for both sides from api-contract.yaml
```

**Versions**, from the npm registry and [endoflife.date](https://endoflife.date/): Node 24 (security updates to April 2028. Node 26 is the current long-term version, so move in 2027), PostgreSQL 18 (to November 2030), Ubuntu 26.04 LTS (to 2031), Fastify 5, Vue 3.5, Vite 8, MapLibre GL JS 6, pmtiles 4, Vitest 5, Playwright 1.66. **Use TypeScript 5.9, not 7:** `openapi-typescript` accepts only version 5 and `typescript-eslint` only versions below 6.1.

## 10. Proving the criteria

| Criteria | Test |
|---|---|
| Search, browse, filters, coverage: section 11 tables, cases B, U, O and Growth | API tests on the reference data with a fixed date, plus Playwright for wording. The contract's search rules were already tried in a throwaway script against the 10 searches, B3 to B5 and O1 to O6, and gave the expected stations and order |
| Contact, note, verification: cases D and V | Import tests, then API and page tests |
| AC-30, 71, 78, 86, 108, 112, 114, 116, FC-8, FC-11, BR-9 | Command tests, including refusals and an unchanged database |
| AC-67, 85, 87, 107, 109, 114: visible within 5 minutes | Change by command, then wait on the page |
| Contract | Every API answer in tests is checked against the schemas |
| AC-37 and no coordinates in logs | Run searches with known coordinates and place names, then search all logs and tables for them |
| FC-12 | 61 requests, then again after 60 seconds |
| AC-39, home within 3 s | Playwright on Chromium: 1.6 Mbps, 150 ms delay, processor slowed 4 times, empty cache, 360 x 740. All of 5 runs must show the three parts within 3 s. The map code is not loaded on Home. Budget: 100 KB of compressed script |
| AC-92, 95% within 1 s | `autocannon`, 20 connections for 60 s, on staging, measured beside the API. 5,000 stations: 1,500 in one city, the rest across the state. Mix of 10, 25 and 50 km |
| AC-40, 69 | Playwright at 360 and 1,280 px: no sideways scroll, map beside list |
| AC-42 | axe with WCAG 2.0, 2.1 and 2.2 A and AA rules, on every page and every state in the mockups |
| AC-43 | Playwright journey by keyboard only. By hand: one screen reader pass, because a scan finds only some problems |
| AC-44, 70 | A check that no text is written in components. Pages with `hi-test` at 360 px: no cut-off labels. Missing characters are checked by eye on a real Android phone |
| AC-41 | Playwright on Chromium, Firefox and WebKit. **WebKit on Windows is not Safari**: a person must check an iPhone, a Mac and an Android phone before launch |
| No boundaries drawn | Test that the map style has no layer from `boundaries` and no country or state names |
| FC-5, 6, 7 | Playwright with the network, map file and place endpoint blocked |

## 11. Decisions

| Decision | Alternative | Change it when |
|---|---|---|
| One server for everything | Separate database and app servers | An hour of downtime becomes unacceptable, or the $12 server is over 70% busy |
| PostgreSQL | MySQL | No reason foreseen. Good place-name matching (`pg_trgm`) decided it |
| Vue single-page app, no server rendering | Next.js or Nuxt | Search engines or link previews for station pages matter. No requirement asks for them |
| Node.js for API and commands | Laravel | The maintainers know PHP better. PHP on this computer also lacks the PostgreSQL driver |
| Every match in one answer | Pages of 20 from the server | An area passes about 1,000 stations, or AC-92 fails |
| Search in SQL on each request | Keep all stations in memory | AC-92 fails on the $6 server. Compare with the $12 server first |
| Own map and place list | MapTiler, about Rs 3,270 a month | Drivers often fail to find places, or updating the map is neglected |
| Commands over SSH | An admin screen | A trigger in requirements section 8.4 is met. **Rough guess for option B: as much work as the import and commands together, plus sign-in, photo storage and a security test** |
| Sheet downloaded by hand | Reading Google Sheets by key | Imports happen daily |
| Totals sent by the page (`/events`) | Counting page requests | Totals look inflated. Anyone can send false events, and that risk is accepted because no money depends on them |

## 12. Where the requirements and design meet the build

Nothing here stops the build from starting.

| # | Point | What the architecture does | Who decides |
|---|---|---|---|
| 1 | Section 7 asks the map supplier to confirm its India map in writing. There is no supplier | Draws no boundaries, and asks a professional instead | Client, with legal advice (Q-7) |
| 2 | Section 7 and the privacy mockup say suppliers receive the driver's IP address | Nobody does. The page text changes | Client, when reviewing privacy text |
| 3 | Q-13 wants small places in Gujarat found. The free list lacks many villages | Adds names by hand | Client accepts, or pays for a supplier |
| 4 | Section 8.4 requires power or "not known". BR-7 allows blank | Accepts both as not known, and lists blanks in the report | Accepted unless changed |
| 5 | A station that is both light vehicle only and out of service fits two "left out" numbers | Counts it once, as light vehicle, as in the mockup | Accepted unless changed |
| 6 | The mockup counts stations left out as out of service. The expected results in section 11 do not mention it | Returns the number. The stations shown are the same | Accepted unless changed |
| 7 | AC-41 needs Safari, and this computer runs Windows | WebKit in CI, then a check by hand | Someone with an iPhone and a Mac |
| 8 | Names are deleted after 24 months, but AC-35 wants who made each change | Keeps the change and clears the person | Accepted unless changed |
| 9 | The number of charging points is collected but not shown (design gap 1) | Sent by the API, not shown | Client, later |

## 13. Build order

Each task owns its folders. Tasks in one step can run at the same time.

| Step | Task | Folders |
|---|---|---|
| 1 | **A. Foundation**: workspaces, all packages, lint, scripts, contract types, CI, empty app and API | Root files, `.github/`, `api/package.json`, `web/package.json`, `e2e/package.json`, `web/src/app/` |
| 2 | **B. Database and rules**: migrations, reference data, visibility, areas, filters | `api/migrations/`, `api/src/db/`, `api/src/domain/`, `data/reference/` |
| 2 | **C. Home, browse and text pages**, against mock answers from the contract | `web/src/pages/{home,browse,networks,about,privacy}/`, their files in `web/src/i18n/` |
| 2 | **D. Results, station and map**, against mock answers | `web/src/pages/{results,station}/`, `web/src/map/`, their files in `web/src/i18n/` |
| 2 | **E. Server set-up**: nginx, systemd, logs, firewall, backup, staging and rollback scripts | `ops/`, `deploy/` |
| 2 | **F. Places and boundaries**: place list, additions, launch areas | `data/geo/`, `data/places/` |
| 3, after B | **G. API** | `api/src/http/` |
| 3, after B | **H. Import and commands** | `api/src/cli/`, `api/src/import/` |
| 4 | **I. Whole-product tests**: journeys, accessibility, speed, load | `e2e/` |
| 5 | **J. Staging, restore test, device checks**, then station data | None |

The pilot and all station collection still wait for Q-20, legal advice and the BR-15 check. The build does not.

## 14. What a human must supply

| Needed | By |
|---|---|
| Password for the local PostgreSQL, put in `.env` by a person | Step 2 |
| Survey of India boundary for Gujarat, downloaded by a person. Whether its site needs an account was not checked | Task F. Test shapes work until then |
| DigitalOcean account in the client's name, with a card, spend alerts and two-step sign-in | Step 5 |
| The domain, after the name check in section 7 of the requirements | Step 5 |
| Healthchecks.io account and an address for alerts | Step 5 |
| Google account for the sheet and photos | Before the pilot |
| A technical maintainer (AS-5), with an SSH key | Before the pilot |
| A decision on paying for legal advice (Q-7) | Before the pilot. It now also covers the map points in section 3 |
| Contact email (Q-27), owner's legal name, reviewed privacy text | Before launch |
| An iPhone, a Mac and an Android phone for checks | Step 5 |
