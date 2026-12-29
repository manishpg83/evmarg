# EVMarg: Architecture

- **Version:** 1.1, 2026-12-29. Section 15 lists what changed
- **Based on:** requirements v1.2, the approved design, and `data-check.md`
- **API:** `api-contract.yaml` in this folder. Frontend and backend are both built from it
- **Prices, versions and terms checked:** 2026-12-23. Open Charge Map's export and the backup period: 2026-12-29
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
    CLI -->|Only when a maintainer runs evmarg ocm| OCM[Open Charge Map export on GitHub]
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
- How long DigitalOcean keeps daily backups on our plan: 7 days by its [documentation](https://docs.digitalocean.com/products/backups/details/features/), read in a search summary.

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
  SOURCE ||--o{ LEAD : "hints from"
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
    text area_type "type when recorded"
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
    text supplies "stations, map_and_places or leads"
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
  LEAD {
    int id PK
    int source_id FK
    text source_ref "their ID"
    text title
    text address
    float lat
    float lon
    text state_as_supplied
    int operator_id "their ID, null is not known"
    text operator
    jsonb connectors
    text status "as reported"
    date source_updated_on
    date gone_since "no longer in the export"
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
- **Leads have a table of their own.** A `station` must have an area (`area_id NOT NULL`), a `station_record` must have a name, and a `connector` must have one of our types. A lead may have no area and no known connector type. Relaxing those rules would weaken our own list, and every station query would have to remember to leave leads out.
  - `lead` has no link to `station`, `area`, `network` or `place`. `visible_station()` and the API never read it, and the API's database role gets **no right on it**, so in production the database itself refuses (AC-131).
  - `source.supplies = 'leads'` marks such a source. A database rule keeps it "Not shown". `source show` and `evmarg import` already refuse a source that does not supply stations.
  - **"Not known" is null**, never a code: `operator_id` and `operator`, and `typeId`, `title` and `code` of an entry in `connectors`. An entry is `{ typeId, title, code, powerKw, quantity }`. The list is read and compared only as a whole, so it needs no table.
  - **Flags are not stored.** "State to check", likely duplicates and "May already be in our own list" are worked out by one function when the report or the list is made. So they are never out of date, and a change in our own list does not make a lead look changed (AC-123).
  - `gone_since` is the mark "No longer in the export" with its date.
- **`coverage_check.area_type`** is the type of the area when the check was recorded. A check counts only when it equals the area's type. Null counts for no type.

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
| Sync: find the held lead | unique `lead (source_id, source_ref)`. No other index: there are fewer than 100 leads, always read together |
| Coverage checks of an area | `coverage_check (area_id, checked_on DESC)`, which exists. The type needs none |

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
| 8 Type of a coverage check | Drop the column. **The recorded types are lost** |
| 9 Function that removes personal text from the history, and `grant_program_rights()` with the right to run it | Drop the function, put the earlier procedure back. Removed text does not come back |
| 10 Leads | Delete sources that supply leads and their import runs, drop `lead`, put the earlier rule on `source.supplies` back. **Leads are lost.** Run the sync again |

**Migrations 8 to 10, added in 1.1.** Migrations 1 to 7 are not edited. The numbers are also the order in which they must be merged. All three only add, so the earlier program still runs after a rollback.

- **8.** `ALTER TABLE coverage_check ADD COLUMN area_type text CHECK (area_type IN ('city', 'highway'))`. Existing checks get the type their area has now, except when the audit log holds a change of that area's `type`: those stay null and must be recorded again. The column stays nullable on purpose. After a rollback the earlier program does not fill it, and such a check must not count. `area record-check` and the loader of the reference data (`api/src/db/reference.ts`) must both fill it.
- **9.** `remove_history_text(station, text, staff, reason)`, described in section 6. It changes no existing row. It is `SECURITY DEFINER` with a fixed `search_path`. The right to run it is taken from `PUBLIC` and given to `evmarg_command` only.
- **10.** Table `lead` as in the diagram. Required: `source_id`, `source_ref`, `title`, `lat`, `lon`, `connectors`. The rule on `source.supplies` also allows `leads`, and a new rule asks for `display = 'not_shown'` with it. It ends with `CALL grant_program_rights()`: the command gets its rights on the new table and the API gets none. It changes no existing row and adds no source, because "About the data" may name Open Charge Map only while we hold its records (AC-130).

These downs are safe only while the tables hold no real data. After launch, a change is made in two releases: add first, remove in a later release. So the earlier version of the program still runs, and rollback is a switch of version with no down migration. If data is damaged, restore the dump taken just before the release.

## 5. Security, privacy and logs

| Topic | Design |
|---|---|
| **Drivers** | No sign-in. The API is public and read-only, except for adding to daily totals |
| **Collector, reviewer** | No access to the server. They use named Google accounts on the sheet and photo folder |
| **Maintainer** | Own Linux account and own SSH key with a passphrase. Password and root sign-in are off |
| **Who did it** | The command takes the name from the signed-in account, not from typed text. It must match `staff` with `is_maintainer`. A refusal changes no data. It is written to the system log, and to the audit log when the person is known (FC-11) |
| **Database roles** | API: read, and write only `daily_total`. Command: read and write. Migrations: owner. Each is its own Linux user and connects by local socket, so **production has no database password** and no open database port. The API has no right on `lead`. The command cannot rewrite the audit log: it can only clear old staff links, and take out one given text through the function of migration 9 |
| **Input** | Every request is checked against the contract's schemas, with unknown fields refused and 8 KB at most. Every imported row is checked as in section 6. SQL uses parameters only |
| **Outgoing requests** | Only `evmarg ocm` makes any from our program, to two fixed GitHub addresses, over HTTPS, without a key. The API's service may still reach only the server itself |
| **Output** | Sheet text is shown as plain text. Strict Content-Security-Policy with our own origin only. HTTPS only, with a free Let's Encrypt certificate |
| **Rate limits** | As in the contract, counted in memory. nginx has a higher outer limit against floods |
| **Secrets** | `HEALTHCHECK_URL` in a root-owned file on the server. The contact email is a setting, not a secret. Git holds only `.env.example`. SSH and cloud account keys stay with the human, not on the machine that runs the agents |
| **Accounts** | Two-step sign-in on the hosting, domain, GitHub and Google accounts, all owned by the client (AS-4) |

**FC-12 and shared IP addresses.** 60 a minute is safe at the traffic assumed here: in the busier case all drivers together make about 33 searches a minute. IPv6 users are counted by /64 network. The server counts refusals each day, without addresses, and alerts above 20. If that happens, raise the limit, which needs a requirements change.

**Where data is held**

| Data | Where | Kept |
|---|---|---|
| Stations, places, daily totals | Server, Bangalore | While in use |
| Open Charge Map leads | `lead` table and import reports. The download itself is never written to disk | While in use. No names, comments, photos, phone numbers or email addresses |
| IP addresses, in nginx logs | Server, Bangalore, and its backups in the same data centre | 180 days, then deleted. Backup copies go when the backup expires |
| Driver's coordinates and typed places | Memory, during the request. Sent only in a request body, which is never logged | Not stored |
| Staff names | `staff` table. The sheet uses codes such as C1 | Links from checks and changes are cleared after 24 months by the daily job |
| Sheet and evidence photos | The client's Google account. **Google may store them outside India** | As in requirements section 7. The maintainer deletes old photos from a list the command prints |
| Emails to the contact address | The client's mailbox | 12 months after closing |

- **nginx log line:** time, IP address, method, page type, status, size, duration. Page type means `/api/v1/stations/:id`, not the station, and `/tiles`, not the area viewed. No query string, referrer or browser name.
- **Application log:** request ID, error code and stack. No IP address, body, coordinates or place.
- Directions opens Google Maps ([no key needed](https://developers.google.com/maps/documentation/urls/get-started)), which receives the destination. This happens only when the driver presses the button.
- **Privacy page:** the mockup says a supplier receives the driver's IP address. That is no longer true and the text must say that we host the map and place list ourselves.

**Backups.** The whole server daily, by DigitalOcean. DigitalOcean keeps those 7 days. A database dump each night to the server's disk, kept 14 days and so included in the server backup. Once a month, and before each release, the maintainer copies the latest dump to an encrypted disk of their own, because an account lockout would lose the server and its backups together. **With each monthly copy, the maintainer deletes every own copy older than 60 days**, so none gets much older than 90 days. The dump holds staff names but no driver data. At most 24 hours of data can be lost, and an import can be repeated from the sheet. Target to be running again: 4 hours. DevOps tries a full restore before launch and every 6 months.

| Copy | Gone after |
|---|---|
| Nightly and before-release dumps on the server | 14 days, by the backup script |
| DigitalOcean's server backup | 7 days. It can hold a dump that was then 14 days old, so 21 days in all |
| The maintainer's own copies | About 90 days, by hand. Before 1.1 they had no end date |
| `evmarg_before_...`, kept by a restore | 14 days, by hand. The daily job reports it until it is gone |

So text removed by `station remove-text` is gone from every copy after about 90 days, if the maintainer keeps to this. **A restore of an older copy brings it back**, and that copy does not know about the removal. After a restore, compare the removals in the history of `evmarg_before_...` with the restored data before deleting it, and repeat those that are missing.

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

**Changed facts need a later review (BR-18).** This is for our own list only. A row is rejected, in the trial run too, when we hold the station, a station fact differs, and `reviewed_on` is not later than the one we hold. The other rows go on.

- **Compared**, as they would be saved: name, address, PIN code, coordinates, road, direction, towards, network, operator, connectors, charging points, status, access, opening hours, price and its date, printed number, vehicles served, finding note, licence, how it was checked, check date, permission and evidence references.
- **Not compared:** state and area, collector, reviewer, review date, and the network's spelling when it means the same network.
- A note that the import leaves out counts as no note. A changed order of connectors is no change.
- Setting a station to Removed is a changed fact too, so it needs a later review. To take a station away at once, use `station hide`.

**Dates before 2020-01-01 (BR-7).** The earliest date is one constant in `api/src/domain/dates.ts`. The row check rejects `checked_on` and `price_seen_on` before it, for our own list. `saveStation()`, the only way to save them, refuses them as well. Both are needed: without the row check, one such date would stop the whole import. 2020-01-01 itself is accepted. The date on which Open Charge Map updated a lead is not a check date and has no such limit.

**Other commands.** Each changing command needs `--reason` and writes to the audit log. All accept `--json`.

| Command | For |
|---|---|
| `evmarg station hide\|show\|recheck\|history <id>` | AC-87, BR-20, AC-35 |
| `evmarg station remove-text <id> [--check] < text.txt` | AC-35, BR-23. See below |
| `evmarg recheck list [--area <slug>] [--csv]` | AC-83 |
| `evmarg area record-check <slug> --on <date> --sample <n> --found <n> --networks <n> --largest <n>` | Section 8.5. Works out pass or fail, and stores the type of the area |
| `evmarg area set-status <slug> <status>` | AC-107 to AC-109. Verified needs a passing check |
| `evmarg geo check\|apply < areas.geojson` | Add or change states and areas (AC-88). Refuses a new type for an area in use. See below |
| `evmarg network add\|rename\|alias\|contact` | BR-17, AC-114 |
| `evmarg source add\|show\|hide`, `evmarg leads list` | AC-67, AC-110, AC-112, AC-132 |
| `evmarg ocm check`, `evmarg ocm apply --plan <code>` | Open Charge Map sync (US-22). See below |
| `evmarg places load < places.csv` | Replace the place list |
| `evmarg setting contact-email <address>` | AC-118 |
| `evmarg totals --from <date> --to <date>` | Success measures |
| `evmarg staff add\|disable` | Names, codes and maintainer right |
| `evmarg launch-check` | Counts BR-16, SM-7, SM-11 and SM-12, and says what is missing |

Exit codes: 0 done, 1 refused by a rule, 2 bad input, 3 not allowed, 4 system failure.

**Outside sources** use the same importer and columns with `--source <code>`, except Open Charge Map, which has a sync of its own.

### Type of an area (AC-108, BR-21)

Before `geo check` or `geo apply` saves anything, it compares the type of every area in the file with the one we hold. If one differs and that area is Verified or Partly covered, or has any row in `coverage_check` (passed, failed, expired or of unknown type), the **whole file** is refused with exit code 1. The message names every such area. Both commands use the same code, so the trial run says the same. `saveArea()` checks it again, so that no other caller can get past it.

`set-status`, `launch-check` and the replacement of a withdrawn check count only checks with the area's type. `withdraw-check` can still take back any check. A withdrawn check is deleted, so it no longer stands in the way.

### Removing personal text (AC-35, BR-23)

First correct the sheet and import it. Then put the exact text in a file, and try it:

```bash
ssh evmarg "evmarg station remove-text GJ0001 --check --reason 'Personal text in a note'" < text.txt
ssh evmarg "evmarg station remove-text GJ0001 --reason 'Personal text in a note'" < text.txt
```

- **The text never goes on the command line**, because `sudo` writes that to the system log. It is one line of 3 to 200 characters. Upper and lower case count as the same. `--check` lists what would change and changes nothing. Delete the file afterwards.
- It becomes `[removed]` in the station's `old_value` and `new_value`, in the station's reasons for hiding and rechecking, in every text of every stored import report, and in any `reason` in the audit log, because one import gives all its stations the same reason. Nothing else in a reason changes. No row is deleted, and who and when stay.
- Refused when the station's current data still holds the text, when `--reason` holds it, or when it is found nowhere. All is one transaction. At the end the command searches again, and undoes everything if the text is still there.
- The audit log gets one line for the station: who, when, why, and how many values, reasons and reports changed. Not the text.
- Only a maintainer may run it (FC-11). The database function can only put `[removed]` in place of a given text, so the command still cannot rewrite the history in any other way.

### Open Charge Map sync (US-22, BR-25)

```bash
ssh evmarg "evmarg ocm check"
ssh evmarg "evmarg ocm apply --plan <code> --reason 'Monthly visit list'"
ssh evmarg "evmarg leads list --source open-charge-map --csv" > leads.csv
```

`check` is the trial run and `apply` saves. Both take `--json`. No timer or page starts them. The person is checked **before** the first request goes out. `apply` checks again inside its transaction.

**It is a separate path, not the CSV importer.** The importer needs our station IDs, an area and one of our connector types, and it creates networks. Separate code in `api/src/ocm/` cannot change a station. It reuses the maintainer check, the one-change-at-a-time transaction, the distance and text functions, the audit log and `import_run`.

**Fetching one version.** The command fetches on the server, into memory. Node.js does all of it, with no git and no new package.

1. `check` asks `api.github.com` for the newest commit of `main` in `openchargemap/ocm-export`. `apply` uses the commit in the plan code, also when a newer one exists by then.
2. It reads the lists of the folders: the root, `data`, and `data/IN`. These are 4 requests. GitHub allows 60 an hour for each address without a key.
3. It fetches `data/referencedata.json` and every file of `data/IN` from `raw.githubusercontent.com/openchargemap/ocm-export/<commit>/`, 8 at a time.
4. **Proof that it is complete.** Git names each file and folder by a hash of its content. The command works out the hash of each folder list and each file itself and compares. A list that was cut short, a missing file or a changed byte does not fit, and then nothing is used. A list marked `truncated` is refused as well.

Tried on 2026-12-29 from this computer, with the commit of 2026-12-27: 2,020 files, 2.4 MB, the largest 8.6 KB, plus 0.6 MB of reference data. It took 83 seconds, no request was refused, and every hash was right. It was not tried from a server.

| Limit | Value |
|---|---|
| Whole download | 10 minutes |
| One request | 20 seconds. 3 tries after a lost connection, a 429 or a 5xx. It waits as `Retry-After` says, at most 30 seconds |
| Files in `data/IN` | 10,000 |
| One record, reference data, a folder list | 64 KB, 5 MB, 5 MB. Reading stops at the limit |
| All records | 50 MB |

Past a limit, on any other answer or on a redirect, the command stops with the reason and changes nothing (AC-129).

**What the server needs.** Nothing new: the firewall lets outgoing connections through, and only what we send counts towards the transfer cap, here a few MB. When the cap has closed the server, the sync fails and changes nothing. The API's service stays closed to the internet.

**Nothing downloaded is trusted.** File names must be `OCM-<number>.json`, with the same number inside. Files are parsed as JSON and never run. Only these fields are read, and everything else is dropped at once: `ID`, `DataProviderID`, `OperatorID`, `StatusTypeID`, `DateLastStatusUpdate`; `Title`, `AddressLine1`, `AddressLine2`, `Town`, `Postcode`, `StateOrProvince`, `Latitude`, `Longitude` of `AddressInfo`; `ID`, `ConnectionTypeID`, `PowerKW`, `Quantity` of `Connections`. So comments, photos, contacts and links are never kept. Email addresses and runs of 7 or more digits inside a title or address become `[removed]` before anything is compared, stored or reported. A name in a title cannot be recognised. Texts are made one line. A title or address with a hidden character, or longer than 300 characters, rejects the record. Screens and CSV files use the existing safe output.

**Names for the numbers** come from `data/referencedata.json` in the same commit, so no key is needed and the names fit the records.

| Field | Saved as |
|---|---|
| `OperatorID` missing or 1, "(Unknown Operator)" | Not known |
| Any other operator | Its ID and title. It never makes or changes a network. It counts as one of our networks only when its title is a spelling we hold (BR-17). `network alias` can add one |
| `ConnectionTypeID` missing or 0, "Unknown" | Not known. The entry keeps its power and quantity |
| 33; 25 and 1036; 2 | `CCS2`; `TYPE_2`; `CHADEMO`, with Open Charge Map's title |
| Any other type | `OTHER`, with its title. GB/T, IEC 60309 and Type M are not mapped to our Bharat or 3-pin types, because that would be a guess |
| `StatusTypeID` missing or 0 | Not known. Otherwise its title, as reported |
| An ID that the reference data does not hold | "ID <number>", not "Not known" |

**What happens to each record**, in this order. The first that fits decides.

| Record | Result | Held version |
|---|---|---|
| Not JSON, or its ID does not fit the file name | Rejected, listed | Stays, no mark |
| Provider is not 1 | Left out. Counted if it is otherwise in Gujarat | Marked |
| State says Gujarat, coordinates missing, not valid or elsewhere | Not saved, listed with ID, title, address and reason | Stays, no mark |
| Coordinates elsewhere | Left out | Marked |
| State names another state or union territory | Left out, counted | Marked |
| No title, a text that is refused as above, no connector entry, or a power that is not above 0 and at most 1,000 kW (BR-7) | Rejected, listed | Stays, no mark |
| All others | Added, changed or not changed. A mark is removed | |

- **Gujarat** is the boundary of the state `gujarat` once we hold one, and until then the box in BR-25. The report says which. State names are compared without case and outer spaces. The list has the 28 states and 8 union territories, with "&" for "and", and the former names Orissa, Pondicherry, Uttaranchal, "Dadra and Nagar Haveli" and "Daman and Diu".
- **Licence.** Provider 1's licence text in the reference data must name CC BY 4.0. If not, the sync stops (AS-11).
- **More than 20%.** Refused when it would newly mark more than 20% of the held records that have no mark (BR-9). Refused as well when no record would be saved (AC-129).
- Two leads are likely duplicates within 50 m, unless both operators are known and differ. The own-list flag uses 200 m and 50 m as in BR-25 and leaves out stations with the status Removed. Leads with a mark are compared too.
- The same export always gives the same values, in the same order, so a second run changes nothing (AC-123).

**Tied to the trial run.** The plan code is `<commit>-<fingerprint>`. The fingerprint covers the commit, the Gujarat boundary or box, every held lead and every change to be made. `apply` downloads the same commit again, works it all out again inside the transaction and compares. Another commit, or held leads that have changed, does not fit and is refused (AC-121). The download is not kept between the two, because it holds contributors' personal data. It ends before the transaction starts, so other commands do not wait for it.

**What `apply` writes**, all or nothing: the leads, one `import_run` with the report, and one audit line (`import`, `open-charge-map`). The report has the content in AC-31, the version and its date, the counts, and old and new values. The first save also adds the source `open-charge-map`: supplies `leads`, Not shown, CC BY 4.0 with its link, link `https://openchargemap.org/`, credit "Open Charge Map contributors". If a maintainer already added a source with this code and it has no station, it is changed to this. If it has stations, the sync is refused. `import_run.file_sha256` is the SHA-256 of `openchargemap/ocm-export@<commit>`, or `@unknown` when the commit was never learned.

A refused or failed `apply` is written to `import_run` as well, so the hourly job raises the usual alert (FC-8). Before the first save there is no source to write it under: then it is only in the audit log and on the screen.

**`leads list`** also lists these, with new CSV columns at the end: `operator`, `connectors`, `flags`, `gone_since`. Their `station` and `area` are empty, and `updated_on` is the day Open Charge Map last updated the record.

## 7. Folders

One repository with npm workspaces. All packages are added in the first task, so that parallel tasks never edit `package-lock.json`.

```
api/migrations/          SQL migrations
api/src/domain/          Rules: distance, areas, filters, visibility, car suitability
api/src/db/              Queries
api/src/http/            API routes, rate limits, errors
api/src/cli/             evmarg command
api/src/import/          CSV reading, checks, plan, apply
api/src/ocm/             Open Charge Map sync: fetch, rules, compare, save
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
npm run evmarg -- ocm check   # needs the internet. Tests use a made-up export instead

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
| AC-32, BR-7, BR-18: cases V16 to V20 | Import tests, trial run and apply. One case for each compared field, and one for each that is not compared. `saveStation()` refuses the dates by itself |
| AC-35, BR-23: case V21 | Command tests with the rights of `evmarg_command`. Then search every column of `audit_log` and `import_run` for the text, in other letter case too. Direct `UPDATE` of the history is still refused |
| AC-108, BR-21: cases B9 to B11 | Command tests for `geo check` and `geo apply`, in both directions, with a passed, failed, expired and untyped check. The two expected failures for G1 in `api/test/t12-commands.qa.db.test.ts` become normal tests |
| Migration 8 with data | Checks from before it get their area's type, and stay null where the type once changed |
| AC-121 to AC-129, 132, BR-25: cases X1 to X11 | Database tests with a made-up export and "Test State" in place of Gujarat. The real export is never called in a test |
| AC-120, AC-129, FC-8, FC-11: cases X12 and X13 | Against a local web server: stops half way, one wrong byte, one file missing from the list, too large, too slow, redirect, 429. For X13, no request is sent |
| AC-132, section 7: nothing personal is stored | An export with a marked name, comment, photo, phone number and email address in every field that can hold one. Then search all tables and the output |
| AC-130, AC-131 | Take every API answer, area status, daily total and `launch-check` before and after a save. Only the credit differs. As `evmarg_api`, reading `lead` is refused |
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
| AC-113, phone links | Unit tests with the table in the contract, `NetworkContact` rules |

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
| Leads in a table of their own | In `station_record`, with `area_id` and the connector type made optional | Drivers are to see these records. BR-22 then asks for an agreement, a legal check and BR-12 and BR-13 first |
| Own code for the Open Charge Map sync | A converter to our CSV columns, then the importer | A second outside source needs the same rules |
| The server fetches the export, file by file, checked by git's own hashes | A script on the maintainer's computer that sends the file over SSH. Or `git` on the server | GitHub refuses or slows the 2,000 requests, or the download takes more than 5 minutes. Then read a prepared file from the input |
| The export is fetched twice, for the trial run and for saving | Keep it on the server in between | The second download becomes a burden. The kept file must then hold only the fields we use |
| A database function that can only take text out of the history | Let the command change `audit_log` | No reason foreseen |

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
| 10 | BR-9 has no way round. If Open Charge Map really drops over 20% of its Gujarat records, or our Gujarat boundary leaves out over 20% of the leads, every later sync is refused | Follows the rule. The leads we hold stay usable | Client, if it happens |
| 11 | Section 8.3 counts 67 records. With "GJ" there are 69. By BR-25 about 71 would be saved, 3 of them flagged "State to check" (counted once, 2026-12-29) | Follows BR-25 | Accepted unless changed |
| 12 | BR-23 says copies go when the backup expires, but the maintainer's own copies had no expiry | 90 days, by hand | Client, with Q-29 |
| 13 | BR-25 calls two stations of one network likely duplicates only when we know the network. Open Charge Map's titles, such as "Chargezone (India)", may differ from our spellings | Counts the network as not known, so the limit is 50 m, until a maintainer adds the spelling | Accepted unless changed |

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

**Added in 1.1.** Migrations 8, 9 and 10 set the order.

| Order | Work | Needs |
|---|---|---|
| 1 | Make the contract types again (`npm run contract:types`) | |
| 2 | Date rule (T24). Type of an area, migration 8 (T41). Station page (T30). Sync part 1, fetch and rules without a database. All at the same time | 1 |
| 3 | Changed facts (T21). Removing personal text, migration 9 (T22) | T21 after T24. T22 after T41 |
| 4 | Sync part 2: migration 10, commands, `leads list` | Sync part 1 and T22 |
| 5 | Text on "About the data" (AC-130). `ops/README.md`: 90 days for own copies, and what to do after a restore | |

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

## 15. History

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-23 | First version, for requirements 1.1 |
| 1.1 | 2026-12-29 | For requirements 1.2. Open Charge Map sync with a table for leads. Type stored with a coverage check. Changed facts, and dates before 2020. Removing personal text, and an end date for every backup copy. Call links in the contract. Migrations 8 to 10. No earlier decision was reopened, except that the Open Charge Map converter is now built |
