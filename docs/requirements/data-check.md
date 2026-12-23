# Free charger data check: India

Date of check: 2026-12-23. Status: complete, with gaps listed in section 8.

## 1. Result

**FAIL for an all-India finder built only on free data**, against the thresholds proposed in section 2.

| Measure | OpenStreetMap | Open Charge Map | Both together |
|---|---|---|---|
| Entries for India | 676 | about 1,872 (April 2026 export) | at most about 2,548 |
| Share of the 16,561 public stations with fast chargers for cars | 4% | 11% | at most 15% |
| Share of all 52,718 official public stations | 1.3% | 3.6% | at most 4.8% |
| Sample stations found, sites located on a map (27) | 2 (7%) | 10 (37%) | 12 (44%) |
| Sample stations found, all 50 | 4 (8%) | 16 (32%) | 19 (38%) |

The official counts are from a [government reply in Parliament reported on 21 July 2026](https://news.webindia123.com/news/articles/Business/20260721/4477412.html). The shares are count divided by count. They are not match rates, because entries can be duplicated, private or for two-wheelers.

**Coverage is very uneven.** In Bengaluru, Coimbatore and Madurai the two sources together held 16 of 18 sample stations. Everywhere else they held 3 of 32, including 0 of 12 on highways. This split was noticed after the results were in, so treat it as a lead to test, not a finding.

## 2. Method and proposed thresholds

Written before any sample station was looked up. At that point only the national OpenStreetMap count (676) was known. **The thresholds are a proposal for the human to confirm.**

- **Reference position**: published coordinates if given. Otherwise the named site is located with a geocoder. A site that cannot be located is "not testable" and leaves the denominator.
- **Match rule**: a source has the station if it holds a charging station within 100 m of published coordinates, or within 300 m of a geocoded site, and its name, operator, network or brand agrees with the published network ("strict match"). The same distance with a missing or different network is a "location-only match".

| Measure | Pass | Marginal | Fail |
|---|---|---|---|
| Real stations found (strict) | 80% or more | 50% to 79% | Under 50% |
| Records with a network, operator or brand | 80% or more | 50% to 79% | Under 50% |
| Records with a connector type | 72% or more | 50% to 71% | Under 50% |

- The 80% and 72% lines follow the 40-of-50 and 36-of-50 rule proposed in section 8 of `requirements.md`.
- "Real stations found" decides the verdict. The other measures can lower it but not raise it.
- With fewer than 30 testable stations the sample alone is "inconclusive", unless the national count settles it.
- **National count test**: a source holding fewer than 50% as many stations as the official national count fails whatever the sample shows.

**How the verdict follows**: only 27 sites could be located, so the sample alone is inconclusive under these rules. Both sources, and the two added together, fail the national count test, even against the smallest relevant official figure (16,561).

**Departures from the method**

1. **A second denominator was added after the lookups.** The 23 sites that could not be located leave the main figure (27). The all-50 figure keeps them. For those 23, "found" means the source has the same network at the same named site or street address, and "not found" means no such entry in the surrounding area searched. This is weaker evidence.
2. **The sample is a judgement selection, not every eligible station.** The rule first written down said every eligible station in the cited pages. That was not applied fully: for example, Statiq at Sowparnika Swasthika in Bengaluru and two more Tata Power sites at Amanora in Pune were left out.
3. **Some listings were seen before the sample list was written down**: OpenStreetMap for Coimbatore, Jaipur and Pune, and Open Charge Map for central Coimbatore. The candidates came from pages fetched earlier, and none was added or dropped because of those listings.

## 3. How many stations each source holds

| Source | Count | How measured | Confidence |
|---|---|---|---|
| OpenStreetMap | **676** (624 points, 51 areas, 1 relation) | Overpass count, data time 2026-12-23 12:12 UTC | Same total from two queries |
| Open Charge Map | **about 1,872** | Files in the India folder of its [public export](https://github.com/openchargemap/ocm-export/tree/main/data/IN), last updated 2026-04-22 | GitHub shows 1,000 files plus "872 entries were omitted". The full file listing (not truncated) read in five parts gave a consistent total of about 1,871. Today's live count was not available |
| National EV portal (e-Amrit) | Not measured | [Page](https://e-amrit.niti.gov.in/charging-map) timed out, one attempt. A search summary says it lists 934 stations | Unconfirmed |
| Bureau of Energy Efficiency (EV Yatra) | Not measured | [Site](https://evyatra.beeindia.gov.in/) timed out, one attempt | None |
| Delhi government EV site | Not measured | [Site](https://ev.delhi.gov.in/) has an expired security certificate | None |
| data.gov.in | No station list found | One web search. It returned only counts by state, year or city | Not exhaustive |

The figure of 61 Open Charge Map locations quoted in `requirements.md` section 8 comes from an April 2024 analysis and is out of date.

## 4. How complete the records are

| Field | OpenStreetMap (all 676) | Open Charge Map (39 records) |
|---|---|---|
| Network, operator or brand | 357 (53%): marginal | 30 (77%): marginal |
| Connector type | 65 (10%): **fail** | 36 (92%): pass |
| Power | 43 (6%) | 37 (95%) |
| Name | 172 (25%) | Not measured |
| Touched since 2025-12-23 | 301 (45%) | 13 (33%) |
| Touched since 2024-12-23 | 379 (56%) | 38 (97%) |
| Explicit check or survey date | 63 (9%) | See note |

- **Open Charge Map sample**: every 50th file in the export listing, 39 of 39 read. With 39 records, each percentage could be off by roughly 15 points either way.
- **"Touched" is not "checked on site".** For OpenStreetMap it is any edit. For Open Charge Map it is the "last verified" date, which often equals the creation date. Most station pages opened also said "not recently verified".
- One Open Charge Map record lists a connector at 1,000,000 kW, so values need sanity checks.
- **Many OpenStreetMap entries are not for cars.** In Coimbatore, 14 of 17 are labelled Ather or Vida (scooter brands) and one has no label. In Bengaluru many are battery-swap points.

## 5. Sample of 50 stations and results

Located = the site was placed on a map. OSM = OpenStreetMap. OCM = Open Charge Map. "Yes" = strict match.

| # | Station | Network | Area | Source | Located | OSM | OCM |
|---|---|---|---|---|---|---|---|
| 1 | Yeshwanthpur | Shell | Bengaluru | A | Yes | No (a) | Yes, 308734 |
| 2 | Marathahalli | Shell | Bengaluru | A | Yes | No | Yes, 308900 |
| 3 | Old Madras Road | Shell | Bengaluru | A | Yes | No | Yes, 308891 |
| 4 | Brookefield | Shell | Bengaluru | A | Yes | No (b) | Yes, 308896 |
| 5 | Kanakapura Road | Shell | Bengaluru | A | Yes | No | Yes, 308904 |
| 6 | Lulu Global Mall | Rebolt | Bengaluru | B | Yes | No | Yes, 309320 |
| 7 | Divyashree Chambers | Statiq | Bengaluru | C2 | No | No | Yes, 309098 |
| 8 | Devanahalli hub | Jio-bp | Bengaluru | D1 | No | No | No |
| 9 | MPM Times Square Mall | Zeon | Hyderabad | E1 | No | No | No |
| 10 | MCube Mall, Attapur | Zeon | Hyderabad | E1 | Yes | No | No |
| 11 | Airport hub, Shamshabad | GLIDA | Hyderabad | E1 | No | No | No |
| 12 | Nexus Westend Mall | Statiq | Pune | C1 | Yes | Yes, 12458871181 | No |
| 13 | JW Marriott, SB Road | ChargeZone | Pune | C3 | Yes | No | No |
| 14 | Four Points, Nagar Road | Tata Power | Pune | F1 | Yes | No | No |
| 15 | Amanora Mall | Tata Power | Pune | F1 | Yes | No | No |
| 16 | Hilton | Statiq | Jaipur | C1 | Yes | No | No |
| 17 | DoubleTree, Kukas | Statiq | Jaipur | C1 | Yes | No | No |
| 18 | ITC Rajputana | Statiq | Jaipur | C2 | Yes | No | No |
| 19 | KS Motors, MI Road | Statiq | Jaipur | F2 | No | No | No |
| 20 | Brookefields Mall | Zeon | Coimbatore | E2, F3 | Yes | No | Yes, 311599 |
| 21 | Vivanta | Tata Power | Coimbatore | E2 | Yes | No | Yes, 311601 |
| 22 | Zone by The Park | Tata Power | Coimbatore | F3 | No | No | Yes, 311602 |
| 23 | Adyar Ananda Bhavan, Navakkarai | Zeon | Coimbatore | F3 | No | Yes, 8919511936 | Yes, 311623 |
| 24 | Junior Kuppana, Madukkarai | Kazam | Coimbatore | F3 | No | No | No |
| 25 | Santhi Social Services | Tata Power | Coimbatore | F3 | Yes | No (c) | Yes, 311608 |
| 26 | SR Tranzcars | Tata Power | Coimbatore | F3 | No | Yes, 9204495608 (d) | No |
| 27 | MG PPS Motors | Tata Power | Coimbatore | F3 | No | No | Yes, 311607 |
| 28 | Ampa Manor | Statiq | Chennai | C1 | Yes (e) | Yes, 14047497970 | No |
| 29 | Welcomhotel | Statiq | Chennai | C2 | No | No | No |
| 30 | BSR Mall, OMR | Statiq | Chennai | C2 | Yes | No | No |
| 31 | Shenoy Nagar Metro | EESL | Chennai | E2 | Yes | No | No |
| 32 | IITM Research Park | Relux | Chennai | E2 | No | No | Yes, 170932 |
| 33 | Jio World Centre | Jio-bp | Mumbai | D2 | Yes | No | No |
| 34 | Sofitel BKC | Jio-bp | Mumbai | E3 | Yes | No | No |
| 35 | Reliance mall, Dwarka | Jio-bp | Delhi | D3 | Yes | No | No |
| 36 | Shahdara Metro | Statiq | Delhi | C1 | Yes | No | No |
| 37 | Courtyard by Marriott | ChargeZone | Madurai | E2 | Yes | No | Yes, 311541 |
| 38 | Velammal Hospital | Zeon | Madurai | E2 | No | No | Yes, 311545 |
| 39 | Khalapur food mall, Mumbai-Pune Expressway | ChargeZone | Highway | G1 | No | No | No |
| 40 | Hotel Rangat, Lonavala | Statiq | Highway | C2 | No | No | No |
| 41 | Hotel Ahmedia, Vaniyambadi, NH-48 | Statiq | Highway | C2 | No | No | No |
| 42 | Cafe Udupi Ruchi, Tamil Nadu 632531 | Statiq | Highway | C1 | No | No | No |
| 43 | Old Rao, Sidhrawali, NH-48 | Statiq | Highway | C1 | No | No | No |
| 44 | Hotel Rajhans, Rayla, NH-48 | Statiq | Highway | C1 | No | No | No |
| 45 | Vithal Kamat, Manor, NH-48 | Tata Power | Highway | G2 | Yes | No | No |
| 46 | Food Hills, Igatpuri | ChargeZone | Highway | G3 | No | No | No |
| 47 | Shreenath Food Hub, near Vadodara | ChargeZone | Highway | E4, G4 | No | No | No |
| 48 | Hoskote, NH-75 | Mahindra Charge_IN | Highway | G5 | No | No | No |
| 49 | 7 Midway Plaza, Suryapet, NH-65 | Tata Power | Highway | E1 | Yes | No | No |
| 50 | Hotel S4G, Theur Phata | Statiq | Highway | C2 | No | No | No |

Notes:

- (a) A Honda battery-swap point is within 300 m of one of the two possible Shell sites. This is a location-only match and not a car charger.
- (b) OpenStreetMap has a Shell charger about 1.1 km away, outside the rule.
- (c) OpenStreetMap has this station tagged as under construction, so a normal search would not return it.
- (d) Entry named "srt tata ev charging station", operator Tata Power. Matched on name. The position could not be confirmed.
- (e) Located using the neighbouring Ampa Skywalk mall. The match is about 215 m away.
- Shell sites were located from Shell fuel stations mapped on the named roads. Several fuel stations fit rows 1 to 5, and the ones chosen are also where Open Charge Map places its entries.

**Published sources**

| Ref | Page |
|---|---|
| A | [News report on Shell's first Bengaluru sites, 2022](https://www.inkl.com/news/shell-enters-into-ev-charging-business-starting-with-bengaluru) * |
| B | [Rebolt press release, December 2022](https://www.business-standard.com/content/press-releases-ani/rebolt-launches-its-ev-charging-station-at-lulu-global-mall-bengaluru-122122600724_1.html) * |
| C1 | [Statiq, chargers added in February 2024](https://statiq.in/blog/2024/03/04/statiq-installed-50-new-ev-chargers-in-february/) |
| C2 | [Statiq, chargers added in June 2024](https://statiq.in/blog/2024/07/04/statiq-installed-55-new-ev-chargers-in-june/) |
| C3 | [Statiq, Pune listing](https://www.statiq.in/pune-ev-charging-station) * |
| D1 | [Jio-bp, Devanahalli hub, October 2025](https://www.jiobp.com/news/jio-bp-unveils-indias-first-of-its-kind-and-largest-integrated-mobility-hub-at-devanahalli-bengaluru-featuring-an-ev-charging-hub-equipped-with-28-charge-points) * |
| D2 | [Report on Jio-bp's 500th station, September 2024](https://www.autocarpro.in/news/jio-bp-inaugurates-500th-ev-charging-station-in-mumbai-122765) * |
| D3 | [Jio-bp EV charging page](https://www.jiobp.com/products-and-services/EV-charging) * |
| E1 | [Spinny, Telangana guide](https://www.spinny.com/blog/top-ev-charging-stations-in-telangana/) |
| E2 | [Spinny, Tamil Nadu guide](https://www.spinny.com/blog/top-ev-charging-stations-in-tamil-nadu/) |
| E3 | [Spinny, Maharashtra guide](https://www.spinny.com/blog/top-ev-charging-stations-in-maharashtra/) |
| E4 | [Spinny, fast charging guide](https://www.spinny.com/blog/fast-ev-charging-stations-in-india/) |
| F1, F2, F3 | CarDekho listings for [Pune](https://www.cardekho.com/mg/pune/electric-charging-station), [Jaipur](https://www.cardekho.com/tata/jaipur/electric-charging-station), [Coimbatore](https://www.cardekho.com/tata/coimbatore/electric-charging-station) |
| G1 | [Khalapur hub, 2026](https://www.autocarpro.in/news/chargezone-and-tataev-open-720-kw-charging-hub-on-mumbai%E2%80%93pune-expressway-132303) * |
| G2 | [Manor charger, March 2026](https://www.freepressjournal.in/tech/tata-power-launches-indias-fastest-highway-ev-charger-on-mumbai-ahmedabad-corridor-all-you-need-to-know) |
| G3 | [Igatpuri station, February 2026](https://www.autocarpro.in/news/volvo-car-india-and-chargezone-open-ultra-fast-charging-station-near-igatpuri-131291) |
| G4 | [Shreenath Food Hub launch](https://www.autocarpro.in/news/chargezone-launches-kempower-powered-ev-charging-hub-in-gujarat-124070) * |
| G5 | [Mahindra Charge_IN launch, November 2025](https://www.autocarpro.in/news/mahindra-launches-ultra-fast-ev-charging-network-across-india-129913) |

\* Read only through a search engine summary, not opened directly.

## 6. Totals (all 50)

| Area | Sample | OSM | OCM | Either |
|---|---|---|---|---|
| Bengaluru | 8 | 0 | 7 | 7 |
| Coimbatore | 8 | 2 | 6 | 7 |
| Madurai | 2 | 0 | 2 | 2 |
| Chennai | 5 | 1 | 1 | 2 |
| Pune | 4 | 1 | 0 | 1 |
| Jaipur | 4 | 0 | 0 | 0 |
| Hyderabad | 3 | 0 | 0 | 0 |
| Mumbai | 2 | 0 | 0 | 0 |
| Delhi | 2 | 0 | 0 | 0 |
| Highways | 12 | 0 | 0 | 0 |
| **Total** | **50** | **4** | **16** | **19** |

| Network | Sample | OSM | OCM | Either |
|---|---|---|---|---|
| Statiq | 16 | 2 | 1 | 3 |
| Tata Power | 9 | 1 | 4 | 5 |
| Shell | 5 | 0 | 5 | 5 |
| Zeon | 5 | 1 | 3 | 3 |
| ChargeZone | 5 | 0 | 1 | 1 |
| Jio-bp | 4 | 0 | 0 | 0 |
| Rebolt | 1 | 0 | 1 | 1 |
| Relux | 1 | 0 | 1 | 1 |
| GLIDA, Kazam, EESL, Mahindra | 1 each | 0 | 0 | 0 |

## 7. Overlap, and what combining adds

- Only 1 of the 19 stations found (row 23) is in both sources. Open Charge Map found 15 that OpenStreetMap lacks. OpenStreetMap found 3 that Open Charge Map lacks.
- Adding OpenStreetMap to Open Charge Map lifts the result from 16 to 19 of 50. That is real but does not change the verdict.
- National overlap was not measured, because it needs both full datasets compared by a script. The 2,548 total assumes no duplicates, so the true figure is lower.

## 8. Limitations

- **Independence is not certain.** The Spinny and CarDekho pages do not name their data source. Some entries resemble Open Charge Map wording, such as "Velammal Hospital Parking 2". If those pages used it, the results for Coimbatore and Madurai are too high.
- **Small and unbalanced sample.** Statiq is 16 of 50, and most areas have 2 to 8 stations. City and network totals are indications only.
- **Stations may have closed or changed since publication.** None was visited or phoned, so some misses may be correct omissions.
- **Page reader.** Results were read through a tool that summarises pages. The field counts in section 4 come from one query each and were not repeated.
- **Overpass stopped answering** part way through (errors 429 and 502, then timeouts). The remaining areas used Nominatim, OpenStreetMap's own search. Tested on Coimbatore, it returned 16 of the 17 known entries, so a few entries could have been missed.
- **Open Charge Map's data service (API) refused requests** with error 403. The likely cause is a missing key, which was not confirmed. No key was used or requested. Counts came from its public export and lookups from its public browse pages, which may differ from each other by up to eight months of changes.
- Whether the free data shows live charger status was not tested.

## 9. Recommendation

1. **Do not start design on the promise of all-India coverage from free data.** A driver would miss most stations, and in this sample every highway station.
2. **If the data must stay free, choose a smaller launch area.** Bengaluru and Tamil Nadu cities such as Coimbatore and Madurai are the leads. First repeat this test there with about 50 new stations taken only from the networks' own pages or from site visits.
3. **Use Open Charge Map as the main source and OpenStreetMap as a supplement.** Filter out scooter chargers and battery-swap points, and show the last-updated date on each station.
4. **Try the official national sources again.** They could not be reached today and are the only free route seen here that might cover the whole country.
5. If all-India coverage from day one is essential, the "free data only" decision needs to be reopened.

**What the human must do**

- Confirm or change the thresholds in section 2.
- Choose between a smaller launch area, waiting for official data, and allowing paid data.
- Open the [e-Amrit map](https://e-amrit.niti.gov.in/charging-map) and [EV Yatra](https://evyatra.beeindia.gov.in/) in a normal browser in India, and note whether stations are visible without an account and whether there is a download.
- Only if live Open Charge Map data is wanted: sign in at [openchargemap.org](https://openchargemap.org/profile/signin) and look in the account area for registering an application to get an API key. The exact menu could not be confirmed without an account. The public export needs no key.

## 10. Queries used

OpenStreetMap national count and completeness (`https://overpass-api.de/api/interpreter?data=`):

```
[out:json][timeout:170];area["ISO3166-1"="IN"][admin_level=2]->.a;
nwr["amenity"="charging_station"](area.a)->.s;.s out count;
nwr.s[~"^(operator|network|brand)$"~"."];out count;
nwr.s[~"^socket:"~"."];out count;
nwr.s[~"output$"~"."];out count;
nwr.s["name"];out count;
nwr.s(newer:"2025-12-23T00:00:00Z");out count;
nwr.s(newer:"2024-12-23T00:00:00Z");out count;
nwr.s[~"^(check_date|survey:date)"~"."];out count;
```

OpenStreetMap area listings, Overpass (south, west, north, east):

```
[out:json][timeout:90];nwr["amenity"="charging_station"](BOX);out center;
Coimbatore 10.85,76.80,11.12,77.15   Jaipur    26.75,75.65,27.10,76.00
Pune       18.40,73.68,18.70,74.05   Bengaluru 12.80,77.40,13.30,77.80
Hyderabad  17.20,78.25,17.60,78.65
```

Sites were located with Overpass name searches in the same areas, for example `nwr["name"~"Westend Mall|JW Marriott|Four Points|Amanora Mall",i](18.45,73.75,18.62,74.00);out center tags;`, and with Nominatim place searches (`/search?q=NAME&format=jsonv2`).

OpenStreetMap area listings, Nominatim (west, north, east, south):

```
https://nominatim.openstreetmap.org/search?amenity=charging_station&viewbox=BOX&bounded=1&dedupe=0&format=jsonv2&extratags=1&limit=40
Chennai 80.18,13.12,80.30,12.93            Mumbai BKC 72.83,19.09,72.89,19.03
Madurai 78.02,10.02,78.22,9.85             Dwarka 76.98,28.64,77.12,28.53
Shahdara 77.26,28.70,77.32,28.65           Khalapur-Lonavala 73.20,18.88,73.50,18.68
Vaniyambadi-Vellore 78.45,13.00,79.75,12.55 Sidhrawali 76.70,28.45,77.00,28.15
Rayla 74.45,25.75,74.80,25.35              Manor-Igatpuri 72.80,19.90,73.80,19.55
Vadodara 72.90,22.55,73.40,22.00           Karjan 72.90,22.20,73.40,21.85
Hoskote 77.72,13.15,77.90,13.00            Suryapet 79.40,17.30,79.80,17.00
Theur 73.95,18.60,74.20,18.40
```

Open Charge Map lookups (latitude, longitude, distance in km):

```
https://openchargemap.org/poi?countrycode=IN&latitude=LAT&longitude=LON&distance=KM&distanceunit=km
Coimbatore 11.0094,76.9590,5  11.0300,77.0100,12  10.8560,76.8624,8  10.9050,76.9500,10
Bengaluru  12.9813,77.5631,1  13.0245,77.5475,1   12.9600,77.7050,3  12.9950,77.6750,3
           12.8750,77.5450,5  12.9640,77.6020,1   13.2300,77.7100,8
Pune       18.5617,73.8069,2  18.5400,73.8700,12  Theur 18.5000,74.0700,10
Jaipur     26.9100,75.7900,25 27.0463,75.9052,3
Hyderabad  17.3900,78.4300,25 17.2400,78.4300,6   17.4150,78.4500,5
Chennai    13.0750,80.2230,2  13.0460,80.2520,2   12.9700,80.2450,4
Mumbai     19.0650,72.8650,2  19.0607,72.8637,5   Madurai 9.9300,78.1300,12
Delhi      28.6000,77.0500,10 28.6735,77.2890,4
Highways   18.7700,73.3400,20 12.6800,78.6200,20  12.9000,79.4500,30 28.2700,76.8700,15
           25.5500,74.6200,25 19.7027,72.9092,15  19.7000,73.5600,20 22.3000,73.2000,30
           22.0500,73.1200,25 13.0700,77.8000,10  17.1507,79.5767,15
```

Matched stations were confirmed at `https://openchargemap.org/poi/details/ID`, using the IDs in section 5.

Open Charge Map count and completeness:

```
https://api.github.com/repos/openchargemap/ocm-export/git/trees/762189add982acded89e42ae97ba0376e12c2ef1
https://api.github.com/repos/openchargemap/ocm-export/commits?path=data/IN&per_page=3
https://raw.githubusercontent.com/openchargemap/ocm-export/main/data/IN/OCM-ID.json
IDs: 103603 273116 301965 306985 307295 308662 308801 308901 308973 309019 309230 309330 311284
     311527 311608 312635 313459 313535 313585 313640 313706 313757 313852 313902 314018 470709
     474542 474582 478875 479070 479181 479177 479227 479277 479327 479377 479410 480421 484923
```

A connector counted as known if its type ID was not 0. An operator counted as known if the operator ID was present and not 1 (assumed to mean "unknown operator"), or if an operator name was given.
