# EVMarg: Requirements

- **Version:** 1.2, 2026-12-29
- **Status:** The approval record for each version is kept by the project's approval tool, not in this file. This version is approved only if that tool says so.
- **Largest risk:** the product depends on people visiting stations before launch and regularly afterwards. Nobody has been named to do it (Q-20).

## What approving this document accepts

**1. That the confirmed decisions are recorded correctly.** They are in the table "What the client has confirmed" below. Several were given as short chat replies to a summary, so please check them.

**2. These proposed defaults.** Each stands unless you change it. The full wording is in section 10.1.

| Topic | Default you would accept | Question |
|---|---|---|
| Coverage check | An area is Verified only if we find 70% of a separate check sample: 35 of 50 in the city, 14 of 20 on the highway. This can hold back launch even when the confirmed station targets are met | Q-16 |
| What counts towards the targets | A network counts towards the 5 when it has 3 or more stations. The highway needs 3 networks. Stations must have been checked in the last 180 days | Q-16 |
| Partly checked areas | Shown to drivers with a clear warning. Uncovered states are not listed by name | Q-23 |
| Open Charge Map | The private visit list is now confirmed. Its records stay hidden from drivers unless you agree otherwise in writing | Q-25 |
| Boundaries and later areas | The edges of the two launch areas in section 8.2, and the order of later areas in section 8.6 | Q-26 |
| Data entry | A shared sheet and a checked import, with no admin screens. Someone technical runs each import | Q-11 |
| Map supplier | The architect chooses it, once the budget in Q-7 is known | Q-13 |
| Checking stations | Two people for every record, photos as evidence, recheck at 150 days, warning after 180, hidden after 365 | Q-15 |
| Vehicles | Designed for cars. Scooter-only chargers are hidden at first | Q-14 |
| Details of the five fixes added in 1.1 | The wording when we hold no contact for a network, and one contact kept per network (AC-64, BR-17). Finding notes of at most 120 characters, left out when they break the rules (BR-23). Where the contact email appears, reading it at least every 2 working days, and deleting messages after 12 months (BR-24). The wording for a searched place (AC-101, AC-102, AC-119) | Q-15 |
| Type of an area, added in 1.2 | A map update cannot turn a city into a highway stretch, or the reverse, while the area is covered or has a coverage check (AC-108, BR-21) | Q-28 |
| Details of the decisions added in 1.2 | How the Open Charge Map sync decides what is in Gujarat, what it flags and what it leaves out (BR-25). What counts as a changed station fact (BR-18). What happens to reasons and backups when personal text is removed (BR-23) | Q-29 |
| Left out of the first release | Accounts, favourites, route planning, in-app fault reports, Hindi on launch day, Gujarati, advertising | Q-7, Q-8, Q-9, Q-10, Q-12, Q-24 |
| Rules for later data feeds | Live status limits, and ChargeIndia only as an extra source | Q-17, Q-18 |
| Other numbers | Success targets, speed, import limit, distances | Q-15 |

**3. That these questions, and one check, stay open.** Approval does not answer them, and no answer has been assumed.

| Question or check | What it blocks | What can go on without it |
|---|---|---|
| **Q-20** Who collects, reviews and rechecks stations | The pilot, all station collection, and therefore the public launch | Design, architecture and build, using the test data in section 11 |
| **Q-7** Monthly budget for hosting and maps, and whether legal advice will be paid for | Budget: the architecture step, where hosting and the map and place search supplier are chosen (Q-13). Legal advice: fieldwork and the coverage checks, and therefore the public launch | Design |
| **BR-15 check** A charging specialist checks the connector table. Nobody has been named | The pilot, all station collection, and therefore the public launch | Design, architecture and build, using the table as written |
| **Q-27** The real contact email address, and who reads it | The public launch (BR-16) | Everything before it, using the placeholder |

A later change to an approved document means it must be approved again.

## How to read this document

| Mark | Meaning |
|---|---|
| **[C]** | Confirmed by the client. Listed in full below |
| **[PD: Q-n]** | Proposed default. Question Q-n in section 10 decides it |
| **[Feed]** | Not built or tested for launch. It applies when the first outside data feed is connected |

A mark on a heading covers everything under it unless a line carries its own mark. Rules and criteria with no mark follow from a confirmed decision or are ordinary good practice.

IDs are stable. A dropped item is listed as retired in section 13 and its number is not reused.

**What the client has confirmed**

| Topic | Decision |
|---|---|
| Main objective, word for word | "Develop a single mobile application where electric car owners can find charging stations across different charging networks without searching multiple applications." |
| Country | "India". All of India is the longer-term aim |
| Coverage, word for word | "Ithink state wise finder will be better". This replaces the earlier "start with one city" |
| First state, word for word | "Gujarat" |
| Starting area | Ahmedabad and Gandhinagar. The reply was "1yes" |
| Staged launch | Gujarat opens in stages. Each area is marked Verified, Partly covered or Not yet covered. The reply was "okay with staged launch, Karjan highway and launch targets" |
| First highway | Ahmedabad to Vadodara, continuing to Karjan. Same reply |
| Launch targets | 60 city stations, 8 highway stations and 5 networks. Same reply. The 70% coverage check was not in the summary the client agreed to, so it is a proposed default (Q-16) |
| Station data | "No contacts, use free data, no deadline" and "ask for free access". Station data must be free, and the client has no contacts at charging networks |
| Deadline | None |
| Platform, word for word | "Currently webapp development other okay". The first release is a web app |
| Networks at launch | Decided after the data research |
| First-release features | Search, map, filters, station details and directions |
| Live availability | Shown only where a network supplies it |
| Booking and payment | A later release |
| Languages | English first, Hindi next |
| Five fixes for version 1.1. The reply was "yes, make the fixes" | (1) The specialist's check of the connector table is due before station collection starts (BR-15). (2) Drivers see the network's phone number or website when we have it (AC-64). (3) Drivers see finding notes (AC-115). (4) A contact email address is shown for mistakes and removal requests (AC-117). (5) "You are" and "near you" are used only when the driver used their own location (AC-101, AC-102, AC-119). Details we chose are marked as proposed defaults |
| Import and history rules for version 1.2, decided 2026-12-25 | (1) A row whose station facts changed while its review date did not is rejected, and the other rows are imported (BR-18, AC-32). (2) A maintainer can remove personal text from the change history and stored import reports (AC-35, BR-23). (3) A station check date or price date before 2020-01-01 is refused (BR-7, AC-32) |
| Open Charge Map, decided 2026-12-29 | Build a sync for Gujarat, run by hand by a maintainer from the free public export. Its records are a private visit list, kept apart from our own list, not shown to drivers and never counted (US-22, BR-25). Showing them to drivers was not agreed (Q-25) |

**Not stated by the client**

- Who will collect and review stations (Q-20).
- Who the charging specialist is (BR-15).
- The contact email address, and who reads it (Q-27).
- Any budget for hosting, maps, travel or people's time (Q-7, Q-20). "Free" was said about data only.
- Whether drivers should see areas that are only partly checked (Q-23).
- Whether drivers should ever see Open Charge Map records. Only the private visit list is agreed (Q-25).

The web app is designed for phones first and usable on desktop. Native Android and iOS apps are a possible later phase. The objective says "mobile application", so the web app is the first step towards it, not a replacement for it.

**Terms**

| Term | Meaning |
|---|---|
| Network | The brand a driver sees on the charger or its app, such as Tata Power EZ Charge or Statiq |
| Operator | The company that runs the charger. Often, but not always, the same as the network |
| Source | Where we get a record from. At launch this is our own list. Later it may be a network, a hub or a government body |
| Own list | The station records we collect and verify ourselves (BR-18) |
| Feed | Data sent to us by a network, hub or government body |
| Area | A named part of a state that is collected and checked as one unit: a **city area** or a **highway stretch** (BR-19) |
| Coverage status | Verified, Partly covered or Not yet covered. It describes an area, not a station (BR-21) |
| Covered area | An area that is Verified or Partly covered |
| Covered state | A state with at least one covered area |
| Station | One network's chargers at one site, shown as one result |
| Charging point | One place where one vehicle can charge at a time. It may have more than one plug |
| Connector | The plug type, such as CCS2 or Type 2 |
| Car station | A station with at least one car connector (BR-15) |
| Live availability | Whether a charging point is free or in use right now |
| Station status | Whether a station is believed to work at all (BR-4). This is not live availability |
| Confirmed date | For our own list, the date of the last check (BR-18). For a feed, the date the source last updated the record, not the date we imported it |
| Outside source | Any source other than our own list, such as a network's feed or Open Charge Map |
| Unchecked record | A record from an outside source for a station we have not checked ourselves (BR-22) |
| Lead | A hint that a station may exist. It is not shown to drivers. It becomes a station in our own list only after our own check |
| Collector | The person who visits a station, or receives its facts from the operator, and records it |
| Reviewer | A second person who compares the record with the photos before it is published |
| OCPI | Open Charge Point Interface, the common standard for exchanging station data between networks |
| Hub | A company that connects many networks and passes on their data through one connection |

## 1. Goal

**Problem [C].** Electric car owners in India must search several apps to find a charger, because each network shows mainly its own stations. EVMarg puts stations from different networks into one search, organised by state.

**First release in one sentence.** In a phone browser, a driver picks Gujarat and an area, or searches near a place, sees car chargers from several networks with each network named, sees which areas are checked and when each station was last checked, and opens directions.

**Success measures.** SM-7, SM-9, SM-11 and SM-12 are launch conditions (BR-16). The others are measured over the first 90 days after launch. Only stations in our own list count towards SM-1, SM-7 and SM-9 to SM-12. Unchecked records never do (BR-22).

| ID | Measure | Target | Basis | How it is measured |
|---|---|---|---|---|
| SM-7 | Many networks in one search | At least 5 networks with 3 or more visible car stations each, across the launch areas together | 5 networks [C]. 3 stations each [PD: Q-16] | Count from the own list |
| SM-11 | Enough stations in the first city area | At least 60 visible car stations checked in the last 180 days | 60 [C]. 180 days [PD: Q-16] | Count from the own list |
| SM-9 | Coverage of a city area | At least 70% of that city area's sample is found, which is 35 of 50 (section 8.5) | [PD: Q-16] | Manual check |
| SM-12 | Coverage of a highway stretch | At least 8 visible car stations from 3 or more networks, checked in the last 180 days, and at least 70% of the highway sample found (section 8.5) | 8 for the first highway [C]. The rest [PD: Q-16] | Count and manual check |
| SM-1 | Station data is right | At least 45 of 50 randomly chosen stations exist within 100 m of the shown position and have the listed connector types | [PD: Q-15] | Visit by someone who did not collect them |
| SM-10 | Checks are kept up | On the 90th day, at least 95% of visible stations were checked in the last 180 days | [PD: Q-15] | Count from the own list |
| SM-6 | One search really replaces several | At least 50% of searches that return results include 2 or more networks | [PD: Q-15] | Daily totals (AC-36, AC-66) |
| SM-2 | Searches are useful | At least 70% of searches made from inside a Verified area return one or more stations | [PD: Q-15] | Daily totals (AC-91) |
| SM-3 | Finding a station leads to a trip | At least 20%, calculated as total Directions presses divided by searches plus area openings | [PD: Q-15] | Daily totals (AC-36, AC-91) |

## 2. Users and roles

| Role | Can | Cannot |
|---|---|---|
| **Driver**: an electric car owner [C], not signed in [PD: Q-8] | Browse by state and area, search, filter, view stations, open directions, email us about a mistake | Change station data, save favourites, write reviews, book or pay |
| **Collector** [PD: Q-15. Person open: Q-20] | Visit stations, record them in the collection sheet and upload photos to the evidence store | Publish a record, or approve their own record |
| **Reviewer** [PD: Q-15. Person open: Q-20] | Approve or return a record after comparing it with the photos. Can work from anywhere | Approve a record they collected |
| **Maintainer** with server access [PD: Q-11] | Run imports and the Open Charge Map sync, remove personal text from the change history, hide stations, set whether a source is shown, manage network names and contacts, states, areas and coverage status, read reports and daily totals | See the identity or location history of any driver, because none is stored |

One person may hold two roles, but the collector and the reviewer of a record must be different people. Owners of electric two- and three-wheelers may use the site, but it is not designed for them (BR-15). Networks and fleet managers have no role in this release.

## 3. Scope

| In the first release | Basis |
|---|---|
| Finder organised by state, with Gujarat first | [C] |
| Areas inside a state: cities and highway stretches, opened in stages | [C] |
| First areas: Ahmedabad with Gandhinagar, and the highway from Ahmedabad to Vadodara and Karjan | [C]. Exact boundaries [PD: Q-26] |
| Browsing by state and area, with the coverage status of each area | [C] state-wise and the three statuses. Details [PD: Q-23] |
| Clear messages for drivers in uncovered parts of Gujarat and outside it | [PD: Q-23] |
| Our own collected and verified station list | [C] free data. Method [PD: Q-15] |
| Open Charge Map records for Gujarat as a private visit list, not shown to drivers, from a sync run by hand | [C]. Details [PD: Q-29] |
| Several networks in one search, with network name and network filter | [C] objective. Details [PD: Q-15] |
| Web app, phone first and usable on desktop | [C] |
| Search near current location or a named place | [C] |
| Map and list of results | [C] |
| Filters for network, connector, power and station status | [C] filters. Choice of filters [PD: Q-14] |
| Station details with source and confirmed date | [C] |
| Directions, by handing over to the driver's map app | [C] directions. Method [PD: Q-9] |
| The network's phone number or website, and finding notes, on the station page | [C]. Details [PD: Q-15] |
| A contact email address for mistakes and removal requests | [C]. Address open: Q-27. Details [PD: Q-15] |
| Collection sheet and checked import, with no admin screens | [PD: Q-11] |
| English, prepared for Hindi | [C] |
| A data design that can take more areas, states and feeds | [C] longer-term aim |

| Out of the first release | Basis |
|---|---|
| Complete coverage of Gujarat on launch day | [C] staged launch |
| Vadodara, Surat, Rajkot and other Gujarat cities. They follow in stages (section 8.6) | [C] staged launch. Order [PD: Q-26] |
| Showing drivers stations that we have not checked | [C] for Open Charge Map. Other sources [PD: Q-25]. Rules if this ever changes: BR-22 |
| Any second state | [C] Gujarat is first |
| Paid station data | [C] |
| Booking, payment and starting a charge | [C], a later release |
| Native Android and iOS apps | [C], possible later phase |
| Hindi interface | [C] Hindi comes next. Release date [PD: Q-12] |
| Gujarati interface | Not requested. [PD: Q-24] |
| Live availability counts, until a network or hub supplies them free | [C]. Rules kept as [Feed] |
| Combining records from several sources | [Feed] |
| Accounts, sign-in and favourites | [PD: Q-8] |
| Planning a route with charging stops | [PD: Q-9] |
| Reviews, ratings, public photos and in-app fault reports. The contact email link is in scope | [PD: Q-10] |
| Admin screens and an operator portal | [PD: Q-11] |
| Advertising and paid placement | [PD: Q-7] |
| A "free now" filter | [PD: Q-18] |
| Battery swapping, private and home chargers | [PD: Q-14] |
| Use without a network connection | [PD: Q-15] |

## 4. User stories and acceptance criteria

Unless a criterion says otherwise, test with the reference data in section 11. "[State]" and "[Area]" mean the names held in the data. Feature letters group stories only. Their order is not a priority.

### Feature F: Browse by state and area [C for state-wise, stages and the three statuses. Details PD: Q-23]

**US-19. As a driver, I want to choose a state and then a city or highway, so that I can find chargers and see what is covered without typing or sharing my location.**

- **AC-93** A "Browse by state" page, linked from the home page, lists every covered state, A to Z, as a link. Below the list it reads "Other states are not covered yet". It does not list the other states by name.
- **AC-94** A state's page lists every area held for it: city areas first, then highway stretches, each group A to Z, then one last line "Rest of [State]". Each area shows its name, its coverage status in words, and, if it is a covered area, its number of stations and number of networks (both counted as in BR-21). A Verified area also shows the date it was verified. Colour alone does not pass.
- **AC-95** Choosing a covered area shows all its visible stations that pass the filters, and no others, on the map and in the list. They are ordered by distance from the area's reference point (BR-19). No radius applies and no radius control is shown.
- **AC-96** Results for a Partly covered area read "[Area] is partly covered. We have not finished checking it, so some chargers may be missing".
- **AC-97** Choosing an area that is Not yet covered, or "Rest of [State]", shows no stations. The page reads "We do not cover [Area] yet. There may be chargers there that we do not list" and links to the covered areas of that state. For "Rest of [State]" the message says "the rest of [State]" in place of [Area].
- **AC-98** Each state page and each covered area's results have their own web address, which opens the same page in a new browser.

**US-17. As a driver outside the areas you cover, I want to know straight away, so that I do not think there are no chargers.**

- **AC-99** Before any search, the home page states "Now covering parts of [State]", names each covered area, marks each Partly covered one in words, and links to the state's page. The words "parts of" are always shown in this release.
- **AC-100** If the search point is in a Partly covered area, the search runs as normal and the page also shows the AC-96 message. If it is in a Verified area, no coverage message is shown.
- **AC-101** If the search point is in no covered area but a visible station is within 50 km of it, the search runs as normal, whichever radius is selected, and the page also shows a message. [C for the correction. Place wording PD: Q-15]
  - After "Use my location": "You are outside the areas we cover. Only chargers in those areas are listed".
  - After choosing a place: "[Place] is outside the areas we cover. Only chargers in those areas are listed".
- **AC-102** If the search point is in a covered state but in no covered area, and no visible station is within 50 km, no results are shown. The page shows a message and offers "See covered areas", which opens the state's page. [C for the correction. Place wording PD: Q-15]
  - After "Use my location": "We do not cover this part of [State] yet. There may be chargers near you that we do not list".
  - After choosing a place: "We do not cover [Place] yet. There may be chargers there that we do not list".
- **AC-103** If the search point is outside every covered state and no visible station is within 50 km, no results are shown. The page reads "We do not cover this state yet. We currently cover parts of [State]" and offers "See covered areas", which opens the state's page.
- **AC-104** With two covered states, the messages in AC-99 and AC-103 name both, and "See covered areas" in AC-103 opens "Browse by state".
- **AC-119** "Near you", "you are outside" and any other words about where the driver is appear only for a search made with "Use my location". This covers headings, loading text and messages. After choosing a place they name the place, for example "Chargers near [Place]". When browsing an area they name the area. "[Place]" is the name the driver chose from the suggestions. [C. Example heading PD: Q-15]
- **AC-77** No page gives an expected opening date for an area or state that is not yet covered, or asks for the driver's contact details.

### Feature A: Find a charger [C for the features. Details PD: Q-13, Q-15]

**US-1. As a driver, I want to see chargers near me, so that I can charge soon.**

- **AC-1** The site asks for the device location only after the driver presses "Use my location", never on page load.
- **AC-2** With location allowed, the results show every visible station (BR-5) that is within the selected radius and passes the filters, and no others. Stations from different areas appear together.
- **AC-3** The radius options are 5, 10, 25 and 50 km. 10 km is selected at first.
- **AC-4** Results are ordered by distance, nearest first. Equal distances are ordered by station name, A to Z.
- **AC-5** Each result shows station name, distance (BR-1), connector types, highest power in kW, and station status.

**US-2. As a driver, I want to search near a named place, so that I can plan ahead or search without sharing my location.**

- **AC-105** After three or more characters are typed, up to 5 matching places in covered states are offered. A place in a covered state but in no covered area is marked "Not yet covered". A place outside every covered state is not offered.
- **AC-7** Choosing a place shows results measured from that place, following AC-2 to AC-5 and AC-100 to AC-102.
- **AC-8** A driver who has denied location access can complete a search by place name.

**US-3. As a driver, I want results on a map and in a list, so that I can compare them.**

- **AC-9** For the same search and filters, the map holds every matching station at once, and the list holds the same stations once "Show more" (AC-12) has been pressed until none remain.
- **AC-10** Pressing a marker shows that station's name and a link to its details.
- **AC-11** Where markers would overlap, they are grouped and the group shows the number of stations in it.
- **AC-12** The list loads 20 stations at a time, and "Show more" adds the next 20 until all are shown.

**US-4. As a driver, I want to filter results, so that I only see chargers I can use.** These filters apply to searches and to browsing an area.

- **AC-13** Choosing one or more connector types shows only stations with at least one of them.
- **AC-14** Choosing a minimum power (7, 22, 50 or 100 kW) shows only stations with at least one connector at or above it.
- **AC-15** When both a connector type and a minimum power are chosen, the same connector must meet both. Example: a station with a 50 kW CCS2 and a 7 kW Type 2 is not shown for "Type 2, 22 kW or more".
- **AC-16** "Hide stations reported out of service" is on at first and hides stations with status Out of service.
- **AC-17** When a minimum power is chosen, a station is left out if no connector with a known power meets the filters. If one of its connectors has unknown power and the station matches every other chosen filter, it is counted, and the page states how many were left out for this reason.
- **AC-18** Filters stay set when the driver opens a station and goes back. One press returns every filter to its first setting.

**US-14. As an electric car owner, I want chargers that suit cars, so that I am not sent to a scooter charger. [PD: Q-14]**

- **AC-47** When the site first loads, stations that are "light vehicle only" (BR-15) are not shown, and the page states how many matching stations were left out for this reason. If none were left out, no statement is shown.
- **AC-48** Turning on "Include chargers for two- and three-wheelers" shows them, each labelled "Two- and three-wheelers only". The switch is not shown if we hold no such stations.
- **AC-49** A station whose suitability is "unclear" (BR-15) is shown with the label "May not suit cars. Check the connector".

### Feature E: Many networks in one search [C for the aim. Details PD: Q-15]

**US-12. As an electric car owner, I want one search to cover different networks, so that I do not have to open several apps.**

- **AC-50** One search returns stations from every network we hold that match it. The driver does not have to choose a network first.
- **AC-51** Each list result, each marker's pop-up and each details page shows the network name as text. A logo or colour alone does not pass.
- **AC-52** Where no source gives a network, the page reads "Network not known". It is never guessed.
- **AC-53** The network filter lists every network with at least one visible station, A to Z, plus "Network not known" if any exist. No network is selected at first, which means all are shown. Choosing one or more shows only those.
- **AC-54** A "Networks we cover" page names each covered area with its coverage status, and lists each network that has at least one station counted as in BR-21, its number of such stations in total and in each covered area, and whether live availability is supplied by at least one of its stations. It states that other networks and stations exist and are not yet included.
- **AC-55** The results page links to "Networks we cover", and no page claims to show all chargers or all networks in any area, in a state or in India. This also applies to Verified areas.

**US-13. As an electric car owner, I want each station listed once, so that I am not misled by duplicates.**

- **AC-78** If two records in our own list have the same network and are within 50 m of each other, the import report flags them. A new record that is flagged is not published until the reviewer marks one as a duplicate or both as separate stations. A station that was already published stays visible meanwhile.
- **AC-57** Stations of different networks at the same address stay separate results, each with its own network name.
- **AC-56 [Feed]** Records of the same station from two sources that meet the matching rule (BR-12) appear as one result and one marker.
- **AC-58 [Feed]** The details page of a combined station names every source used, and each value follows the priority in BR-13.
- **AC-59 [Feed]** Records that might be duplicates but do not meet BR-12 stay separate and are flagged in the import report.
- **AC-60 [Feed]** A maintainer can join two stations or split a combined one. The change is visible within 5 minutes and remains after the next import.

### Feature B: Judge and reach a charger [C for the features. Details PD: Q-9, Q-15, Q-18]

**US-5. As a driver, I want full details of a station, so that I can decide whether to go.**

- **AC-61** The details page shows name, address, network, station status, confirmed date, source or sources and, for each connector type, its power and quantity. The operator is also shown if it differs from the network.
- **AC-20** Opening hours, price and access restrictions are shown when recorded. A price is shown with the date it was seen.
- **AC-21** Any field in AC-61 that is not recorded reads "Not known", with three exceptions: the network follows AC-52, the confirmed date follows AC-24, and the operator is simply left out. No value is ever guessed.
- **AC-22** Each station has its own web address, which opens the same station in a new browser.
- **AC-106** For a station in a highway stretch, the list and the details page show the road and the direction of travel that can reach it, for example "NH-48, towards Vadodara only", "both directions" or "direction not known". On a divided highway the nearest charger may be on the other side.
- **AC-115** If a station has a finding note (BR-23), the details page shows it as plain text, as written, under the heading "Finding the charger". If it has none, neither the heading nor any "not known" text is shown. [C for showing notes. Heading and the no-note rule PD: Q-15]

**US-6. As a driver, I want to know how recent the information is, so that I am not misled.**

- **AC-79** For a station from our own list, the details page reads "Checked in person on [date]" or "Confirmed by the operator on [date]", matching how it was last checked (BR-18).
- **AC-23** A station with a confirmed date more than 180 days ago shows "This information may be out of date" in the list and on the details page.
- **AC-24** A station with no confirmed date shows "Date last confirmed: not known" and the same warning. This can happen only with an outside source, because our own list requires a date.
- **AC-111 [PD: Q-25]** If an unchecked record is ever shown (BR-22), the list, the marker's pop-up and the details page each read "Not checked by EVMarg. Reported by [source]". The details page also shows the date the source last updated it, or the AC-24 text, and the source's licence with a link. The words "Checked in person" and "Confirmed by the operator" do not appear for it.

**US-15. As a driver, I want to see whether a charger is free where the network tells us, so that I avoid a wasted trip.** Limits and wording are in BR-14. At launch every station is expected to follow AC-64.

- **AC-64** With **no** live data, the list reads "No live status", and the details page shows one of these. [C for showing the contact. Wording PD: Q-15]
  - We hold a contact for the network: "We do not have live status for this station. Check with the network before you travel", followed by "Call [Network]: [phone number]", "[Network] website: [address]", or both if we hold both.
  - We hold no contact for the network: "We do not have live status for this station, or contact details for [Network]. If you have the network's app, check there before you travel".
  - The network is not known: "We do not have live status for this station, and we do not know its network, so we cannot tell you who to check with".
- **AC-113** Pressing the phone number in AC-64 starts a call on a phone, and pressing the website address opens it. Both can also be selected and copied. [PD: Q-15]
- **AC-62 [Feed]** With **current** live data, the list and details page show, for each connector type, "[x] of [y] free", and the details page adds "Updated [n] minutes ago".
- **AC-63 [Feed]** With **stale** live data, no free or in-use count is shown anywhere. The details page reads "Live status is out of date. Last update: [date and time]" and the list reads "Live status not current".
- **AC-65 [Feed]** While a details page stays open and online, live status is checked again at least every 60 seconds, and changes from current to stale without the driver reloading the page.

**US-7. As a driver, I want directions, so that I can drive there.**

- **AC-27** Pressing "Directions" opens a map app or map website with the station's coordinates as the destination.
- **AC-28** The address and coordinates can be selected and copied.

### Feature C: Collect the data and keep it right [PD: Q-11, Q-15]

**US-16. As a collector, I want one clear way to record and check a station, so that drivers can rely on it.**

- **AC-80** The collection sheet has every field in section 8.4, and its fixed-choice fields (area, network, connector type, status, access, direction, how checked) accept only listed values.
- **AC-81** A record is not published if any field marked "required" in section 8.4 is missing. The import report names the station and the missing field.
- **AC-82** A record is not published unless it has a reviewer, and the reviewer is not the collector.
- **AC-83** The maintainer can produce a list of stations due for a recheck (BR-20), for one area or all, oldest check first, showing name, address, area, network and last check date.
- **AC-84** Evidence photos cannot be opened by a person who is not signed in to the evidence store, and no page of the site shows or links to them.

**US-20. As a maintainer, I want to control which areas and sources are shown and what status they have, so that drivers are never told something is checked when it is not. [PD: Q-23]**

- **AC-107** A maintainer can change an area's coverage status. The change is visible within 5 minutes, and who, when, the old status, the new status and the reason are recorded.
- **AC-108** The system refuses "Partly covered" for an area with no valid, reviewed record, and refuses "Verified" unless the date and a passing result of its coverage check (section 8.5) are entered. A check counts only if the area had the same type, city area or highway stretch, when the check was recorded. A map update that would change the type of an area that is Verified or Partly covered, or that has a coverage check on record, is refused as a whole: it names the area and changes nothing, and its trial run says the same. [The two sentences on the type PD: Q-28]
- **AC-109** Setting an area to "Not yet covered" hides all its stations within 5 minutes and deletes none of them.
- **AC-110 [C for Open Charge Map. Other sources PD: Q-25]** An outside source is set to "Not shown" when it is first added. While it is "Not shown", its records can be listed by a maintainer as leads but appear on no page of the site and in no result, filter or number.
- **AC-112 [PD: Q-25]** The system refuses to set an outside source to "Shown" unless the date of the client's written agreement is entered. Every change of this setting records who, when, and the old and new setting.

**US-8. As a maintainer, I want to import and correct station data, so that drivers can rely on it.**

- **AC-71** A maintainer can start an import of our own list at any time. A trial run lists every planned change and changes nothing.
- **AC-85** Changes in an approved import are visible on the site within 5 minutes of the import finishing.
- **AC-86** A station missing from an import of our own list is not removed. It is listed in the report. It is removed only when its status in the list is set to Removed.
- **AC-30** Running the same import file twice creates no additional stations.
- **AC-31** Each import produces a report with its source, start and end time, and the number of stations added, changed, removed, rejected and flagged as possible duplicates.
- **AC-32** A record that fails BR-7 is rejected and listed in the report with its source ID and the reason. The other records are still imported. The trial run gives the same result. This includes a record whose station facts changed without a later review date (BR-18), and one with a station check date or price date before 2020-01-01. 2020-01-01 itself is accepted. [C]
- **AC-87** A maintainer can hide a station without an import. It is no longer shown within 5 minutes and stays hidden after the next import, until a maintainer shows it again.
- **AC-35** Each change to a station records who made it, when, the old value, the new value and the reason. A maintainer can remove personal text from the old and new values and from stored import reports (BR-23). Afterwards the removed text is found in neither, and who, when and why are still there. The removal is itself recorded with who, when and why, without the removed text. Anyone else is refused (FC-11). [C for the removal]
- **AC-67** A maintainer can switch off one source by setting it to "Not shown" (BR-22). Within 5 minutes, stations and values that came only from it are no longer shown, and stations from other sources remain.
- **AC-34 [Feed]** A maintainer's correction to a feed's record remains after the next import, until a maintainer removes it.
- **AC-114** A maintainer can add, change or remove a network's phone number and website. The change is visible on all that network's stations within 5 minutes. The system refuses to save a contact without its source and the date it was seen (BR-17). [PD: Q-15]
- **AC-116** If a finding note is longer than 120 characters, or contains an email address or 7 or more digits in a row (ignoring spaces and hyphens between them), the station is published without the note. The import report names the station and the reason. [PD: Q-15]

**US-22. As a maintainer, I want to fetch Open Charge Map's records for Gujarat as a private visit list, so that collectors know where to look. [C. Details PD: Q-29]** "The sync" means this command. Its rules are in BR-25.

- **AC-120** A maintainer can run the sync by hand at any time. It reads only Open Charge Map's free public export for India and works without an API key. Nothing else starts it, and no page or search of the site calls Open Charge Map. Anyone who is not a maintainer is refused (FC-11).
- **AC-121** A trial run lists every record that would be added, changed, marked, rejected or flagged, and changes nothing. Saving is a separate step. It is refused if there was no trial run of the same export version, or if the held Open Charge Map records have changed since that trial run.
- **AC-122** Only records from Open Charge Map's own contributors under CC BY 4.0 that count as Gujarat (BR-25) are saved. The report has the content in AC-31, the version and date of the export, and the number of records left out because of their provider.
- **AC-123** Running the sync again on the same export adds no record and changes none. A record with the same Open Charge Map ID always updates the same held record.
- **AC-124** If a record changed in the export, the held record is updated and the report gives its ID with the old and new values. If a held record is missing from the export, or no longer meets AC-122, it is kept, marked "No longer in the export" with the date of the run, and listed in the report. If it comes back, the mark is removed. The sync deletes nothing.
- **AC-125** A record whose state field says Gujarat but whose coordinates are missing, not valid or outside Gujarat (BR-25) is not saved. Every report lists it with its ID, title, address and the reason, so that a person can look at it. Its coordinates are never corrected by the sync. If an earlier version is held, that version stays and is not marked as in AC-124.
- **AC-126** A record with coordinates in Gujarat whose state field is empty, or is not the name of any Indian state or union territory, is saved and flagged "State to check". If the field names another state or union territory, the record is left out and counted in the report.
- **AC-127** Likely duplicates (BR-25) are flagged in the report and in the visit list, each naming the other. All of them are kept as separate records. None is joined, changed or left out because of the flag.
- **AC-128** A missing connector type or operator, or one that Open Charge Map itself lists as unknown, is saved and listed as "Not known". It is never worked out from the title, the power or another record. Example: a 160 kW record with no connector type is not listed as CCS2.
- **AC-129** If the export cannot be downloaded completely, or holds no record that meets AC-122, nothing is changed and the maintainer sees the reason (FC-8). If one record in a complete export cannot be read, it is rejected as in AC-32 and any held version of it stays, without the mark in AC-124.
- **AC-130** While we hold any Open Charge Map record, "About the data" (AC-46) names Open Charge Map with a link, names CC BY 4.0 with a link, and says that its records are used only to choose which stations to visit and are not shown.
- **AC-131** After a sync is saved, apart from the credit in AC-130, every page, result, filter, number, daily total, area status and launch count is the same as before, and so is the date the station list was last updated. No own-list record has changed.
- **AC-132** A maintainer can list the held records as leads (AC-110), each with its Open Charge Map ID, title, address, coordinates, operator, connectors, reported status, the date Open Charge Map last updated it, and its flags and marks. Contributors' names, comments, photos, phone numbers and email addresses in the export are not stored.

**US-18. As the product owner, I want to add areas, states and feeds later without a rebuild, so that we can grow across India. [C aim]**

- **AC-88** A second test state with one area (names, boundaries, reference point) and its stations can be added by changing data or settings only, with no change to program code. A search or browse inside each state then returns that state's stations.
- **AC-90** Test records from a second source can be stored beside our own list, each keeping its own source, source ID, confirmed date and licence, without changing any own-list record.

**US-9. As the product owner, I want daily totals, so that I can measure success without tracking people.**

- **AC-36** Totals are kept for each day for searches, searches with no results, station details opened and Directions pressed. One search is counted each time a driver uses "Use my location" or chooses a place, judged on the first results shown. Changing a filter or the radius afterwards is not a new search.
- **AC-91** Searches, and searches with no results, are counted by the area of the search point. Points in a covered state but in no area count as "Rest of [State]", and points outside every covered state count as "Outside covered states". Opening an area's results counts as a separate total for that area, not as a search.
- **AC-37** The totals contain no IP address, device identifier or coordinates.
- **AC-66** Totals are also kept for each day for searches whose results include 2 or more networks. "Network not known" does not count as a network.

### Feature D: Qualities that apply everywhere [PD: Q-15]

**US-10. As a driver on a phone, I want the site to be quick and usable, so that I can rely on it on the road.**

- **AC-92** With 5,000 stations stored and 20 searches running at once, 95% of search responses leave the server within 1 second.
- **AC-39** On a simulated mid-range phone with a 1.6 Mbps connection and 150 ms delay, the home page's coverage statement (AC-99), place search box and "Use my location" button appear within 3 seconds.
- **AC-40** At a screen width of 360 pixels, every function works with no sideways page scrolling. Moving the map itself is excluded.
- **AC-69** At a screen width of 1,280 pixels, the map and the list are visible side by side.
- **AC-41** All stories in features A, B, E and F work in the current versions of Chrome on Android, Safari on iOS, and Chrome, Edge, Safari and Firefox on desktop.
- **AC-42** An automated accessibility scan of each page finds no WCAG 2.2 level A or AA failures.
- **AC-43** Browsing, search, filters, results, details and Directions can all be used by keyboard alone, using the list in place of the map.
- **AC-44** All interface text is kept in translation files, so that a language can be added without changing program code.
- **AC-70** With a test translation file containing Hindi text in Devanagari script, every page shows that text with no missing characters and no cut-off labels at 360 pixels.

**US-11. As the product owner, I want sources credited and the service explained, so that we meet our licence terms.**

- **AC-45** The credit and licence link required by each data source and the map supplier can be seen on every page that shows their content.
- **AC-46** A privacy page and an "About the data" page are linked from every page. The second explains how stations are checked and how often, what each coverage status means, names each source and its licence or agreement type, credits any outside source used for leads, and gives the date the station list was last updated.

**US-21. As a driver, a network or a site owner, I want an address to write to, so that I can report a mistake or ask for a station to be removed. [C. Details PD: Q-15]**

- **AC-117** The contact email address is shown as text, and as a link that opens a new email, in these places:
  - every station's details page: "Something wrong with this listing? Email [contact address]". The new email's subject holds the station's name and our station ID.
  - "About the data" and the privacy page: "To report a mistake or ask for a station to be removed, email [contact address]".
- **AC-118** The address is changed in one setting, with no change to program code. Until the client supplies it, every place in AC-117 shows the placeholder "[CONTACT EMAIL NOT YET SUPPLIED]", which is not a link. On the public site no page shows the placeholder, and a test email sent to the address is received.

## 5. Business rules

**BR-1 Distance [PD: Q-9].** Straight-line distance, calculated with the haversine formula and an Earth radius of 6,371 km, shown in km to one decimal place and labelled "straight line". The unrounded value decides whether a station is inside the radius and how results are ordered. When browsing an area, distance is measured from its reference point and labelled "from [reference point name]".

**BR-2 Power.** In kW, as shown on the charger or supplied by the source. A station's highest power is that of its most powerful connector. If the power cannot be read, it is recorded as not known.

**BR-3 Connector types.** The filter lists only types that occur in visible stations. Unrecognised types appear as "Other" and are listed in the import report.

**BR-4 Station status [PD: Q-15].**

| Status | Meaning | Who can set it |
|---|---|---|
| Operational | On the confirmed date, at least one charging point was powered on and showed no fault, or the operator said it works | Collector, with review. Feed |
| Out of service | On the confirmed date, no charging point was usable, but the station still exists | Collector, with review. Feed |
| Unknown | It exists, but its condition could not be judged | Collector, with review. Feed |
| Removed | Confirmed closed or gone. For a feed, absent from its latest complete import | Collector, with review. Feed |

A maintainer can hide a station but does not change its status without a check.

**BR-5 Visibility.** A station is visible if it is in a covered area, its status is not Removed, its public access is not private, at least one of its sources is set to "Shown" (BR-22), no maintainer has hidden it and, for our own list, it was checked in the last 365 days. The web address of a station that is not visible shows only "This station is not listed".

**BR-6 Corrections.** Our own list is corrected in the collection sheet and imported again after review. **[Feed]** A maintainer can correct name, address, coordinates, network, operator, connectors, power and status of a feed's record. A correction always takes priority over imported data.

**BR-7 Valid record.** A record needs a source ID, valid coordinates inside an area we hold, and at least one connector entry (the type may be "Other"). Power must be blank, or above 0 and at most 1,000 kW. Our own list must also have every required field and meet BR-18, and its station check date and any price date must be 2020-01-01 or later [C]. These two dates are also refused in any other way of saving them. Open Charge Map records follow BR-25 instead of the rules on areas and on our own list. A record that fails any of this is not published and is counted as rejected. If an earlier version of that station is already published, that version stays. A valid record in a Not yet covered area is stored but not visible.

**BR-9 Import safety [PD: Q-15].** If an import would remove more than 20% of the stations held from that source, nothing from that import is applied and a maintainer is alerted.

**BR-10 Data rights.** A published fact comes only from:

1. what our collector saw at the site,
2. what the operator or site owner gave us with written permission to publish it, or
3. a source whose licence allows commercial use, storage and display.

Station data is never copied, bulk-downloaded or scraped from networks' or competitors' apps or websites, or from Google Maps. Using one of those by hand to look up a street address during a visit is also not a source of facts. A public body's published list without a stated licence is a lead only. Meeting point 3 makes a source lawful to show. It does not make its records checked, and BR-22 still applies.

**BR-11 Order of results [PD: Q-7].** Payment by a network never affects the order of results, and no network is favoured in the default view.

**BR-12 Same station, several sources [Feed] [PD: Q-15].**

1. Records with the same source and source ID are always the same record.
2. Records from **different** sources are combined automatically if they carry the same network-issued station ID for the same network.
3. Without a shared ID, records from different sources are combined automatically only if all of these are true: same network, within 50 m, at least one connector type in common, and each is the other's only possible match.
4. These are never combined automatically, and are flagged for a maintainer: two records of the same network from the **same** source within 50 m; same network from different sources within 200 m that fail rule 3; and any two records within 50 m where one has no known network.
5. Records with two different known networks are never combined automatically and never flagged.

**BR-13 Which value wins [Feed] [PD: Q-15].** For each field, use the first of these that supplies a value: (1) maintainer correction, (2) our own check made in the last 180 days, (3) the network's own feed, (4) hub, (5) government source, (6) our own check older than 180 days, (7) community data. Connector type, power and quantity are taken together from one source. The confirmed date shown is that of the source supplying the connector data. "Unknown" status does not count as a supplied value.

**BR-14 Live availability [PD: Q-18].** Only the "None" row applies until a feed is connected.

| Condition | Meaning | What the driver sees |
|---|---|---|
| Current | The source confirmed the status 15 minutes ago or less | AC-62 |
| Stale | The source last confirmed it more than 15 minutes ago | AC-63 |
| None | No source has ever supplied it for this station | AC-64 |

- "Confirmed" means the last time the source sent this status or answered a check of it. It is not the last time the status changed, because a charger can correctly stay free for hours.
- Counts are of charging points, not plugs, because two plugs on one point may not work at the same time. A point is free only if the source says so. Reserved, blocked, faulty and unknown points are included in the total but not counted as free.
- If the station status is Out of service, that is shown and no free count is shown.
- Live status comes only from a network, a hub or a government feed. It is never estimated from past use or from our own visits.

**BR-15 Suitability for cars [PD: Q-14].**

| Group | Connectors |
|---|---|
| Car | CCS2, Type 2, CHAdeMO, Bharat DC-001 (GB/T), Bharat AC-001 (IEC 60309) |
| Light vehicle | LECCS (combined AC and DC), Type 6, and household-style 3-pin sockets |
| Unclear | "Other" or not known |

A station with at least one car connector is a car station. A station with only light vehicle connectors is "light vehicle only". Any other station is "unclear". If a sign at the site or a source states which vehicles a station serves, that statement is used instead. **A charging specialist must check this table before station collection starts, including the pilot [C].** Sources disagree about some connector names, and some cars can use 3-pin sockets with a portable cable. Until then, design and build use the table as written. Collectors do not go looking for light vehicle stations.

**BR-16 Launch condition [C for the areas, the 60, 8 and 5 targets and the contact address. Coverage check and other details PD: Q-16].** The site is not opened to the public until all of these are true:

1. the first city area is Verified (SM-9 and SM-11),
2. the first highway stretch is Verified (SM-12),
3. SM-7 is met across the two together, and
4. the client has supplied a real contact email address, AC-118 passes, and a named person reads the messages (Q-27).

Launch does not wait for any other part of Gujarat.

**BR-17 Network names.** One list maps every spelling to one network name, for example "TATA POWER" and "Tata Power EZ Charge". New spellings are listed in the import report and shown as supplied until a maintainer maps them.

The same list holds one public customer phone number and one website for each network, where we have them, each with its source and the date it was seen [PD: Q-15]. The source is either the charger or sign at a station, with a photo, or the network in writing (BR-10, points 1 and 2). A staff member's or guard's own number is never used. If stations show different details, the most recently seen is used.

**BR-18 What "verified" means for a station [PD: Q-15].** A record is verified when one of these is done, the evidence in section 8.4 is kept, and a reviewer has approved it. For an area, see BR-21.

| How checked | Allowed for | Rule |
|---|---|---|
| **In person** | New stations and rechecks | The collector stood at the charger, recorded every required field and took the photos |
| **By the operator** | New stations and rechecks | The operator or site owner sent the facts in writing, from an address or document that identifies them, with permission to publish |
| **By phone** | Never on its own | May be used to decide whether to visit. It does not change the confirmed date |

A lead, a map listing or a photo sent by a stranger is not verification.

**Changed facts need a new review [C. Details PD: Q-29].** If a station's facts in an import differ from the ones we hold and the review date is not later than the one we hold, the record is rejected (AC-32). Station facts are all the fields in section 8.4 except state and area, collector, reviewer and review date. They are compared as they would be saved, so a new spelling that maps to the same network (BR-17) is not a change. A correction reviewed again on the same day as the earlier review is also rejected, and needs a review on a later day.

**BR-19 States and areas [PD: Q-26].** Held as data, not written into program code.

- A **state** has a name and a boundary. The boundary decides only which message a driver sees (AC-101 to AC-103) and, for Gujarat, which Open Charge Map records are kept (BR-25).
- A **city area** has a name, a boundary and a reference point, which is its centre.
- A **highway stretch** has a name, a road line, a boundary within 2 km of that line, and a reference point, which is its named starting end.
- A station belongs to exactly one area. If boundaries overlap, a covered city area comes first, then a covered highway stretch, then any other area.
- Whether a **search** may run from outside the areas is decided by AC-101 to AC-103.

**BR-20 Rechecks [PD: Q-15].**

| Days since last check | What happens |
|---|---|
| 150 | Station appears on the recheck list |
| More than 180 | Drivers see "This information may be out of date" |
| More than 365 | Station is no longer visible until rechecked |

If any person reports that a station is wrong, a maintainer adds it to the recheck list at once. Reports arrive by email (BR-24). In this release there is no reporting form (Q-10).

**BR-21 Coverage status of an area [C for the three statuses. Details PD: Q-23].** Only a maintainer sets it.

| Status | When it may be used | What drivers see |
|---|---|---|
| **Verified** | The area passed its coverage check (section 8.5): SM-9 for a city, SM-12 for a highway. The first city area must also meet SM-11 | Stations, and the date the area was verified |
| **Partly covered** | At least one reviewed station, but the check has not been passed or has lapsed. Suggested practice: wait for 5 stations from 2 networks | Stations, with the AC-96 message |
| **Not yet covered** | Everything else, including "Rest of [State]" | No stations. AC-97 or AC-102 message |

- Verified does not mean complete. It means we found at least 70% of a sample, and that every station counted for the area was checked by us.
- The coverage check is repeated every 6 months. If it fails, or more than 20% of the area's visible stations are older than 180 days (FC-17), the maintainer changes the area to Partly covered within 7 days.
- **Type of an area [PD: Q-28].** A city area and a highway stretch have different coverage checks, so a check counts only for the type under which it was recorded. A map update cannot change the type of an area that is covered or has a coverage check on record (AC-108). A withdrawn check is not on record. The type can be changed only while the area is Not yet covered and has no check on record.
- The number of stations shown for an area counts visible stations from our own list that are not "light vehicle only". Out of service stations are included. Unchecked records are not. The number of networks counts the networks of those stations, without "Network not known".

**BR-22 Outside sources and unchecked records [C for Open Charge Map as leads, not shown and never counted. The rest PD: Q-25].**

- Every source has a display setting, "Shown" or "Not shown". Our own list starts as "Shown". Every outside source starts as "Not shown", and its records are then leads only.
- No outside source is "Shown" at launch. Only a maintainer can change this, and only with the client's written agreement (AC-112).
- Before an outside source is "Shown" on the live site, BR-10 must be met, a professional must have confirmed its terms, and the combining rules BR-12 and BR-13 must be built and tested.
- If an unchecked record is ever shown, the driver sees "Not checked by EVMarg. Reported by [source]" (AC-111). It never counts towards an area's status, an area's or a network's number of stations, or a launch target.
- When we check that station ourselves, our own record is made from our visit, not copied from the source. The label no longer applies to it.
- **Open Charge Map.** Only records marked as coming from its own contributors under CC BY 4.0 are imported. Records it took from other providers are left out, because their terms differ. Imports run as occasional batches started by a maintainer. A driver's search never calls its API. The sync follows BR-25.

**BR-23 Finding notes [C that drivers see them, with no personal names or private phone numbers. Other details PD: Q-15].** A finding note helps a driver find the charger once at the site.

- **Allowed:** floor, entrance, parking bay, landmark, and who to ask by role. Example: "Basement 2, ask security".
- **Not allowed:** personal names, private phone numbers, email addresses, vehicle numbers, gate or door codes, opinions, prices, or whether a charger is free.
- At most 120 characters, in English, shown as written and not translated.
- The reviewer checks the note against this rule and removes what is not allowed. The import also checks length, long numbers and email addresses (AC-116), but it cannot recognise a person's name.
- Only notes from our own list are shown. Comments in outside sources are never shown or stored (section 7).
- **Personal text that got in by mistake [C. Details PD: Q-29].** In any station field, not only the note, the current value is corrected first (BR-6). A maintainer then removes the text from the old and new values in the station's change history and from stored import reports (AC-35). Who, when and why stay. If a reason itself holds the removed text, only that text is taken out of it. Copies in backups go when the backup expires.

**BR-24 Contact email [C for the address being shown. Details PD: Q-15].**

- It is only an email address. It is not a form, and the site stores nothing about the sender.
- The messages are read at least every 2 working days by the person named in Q-27. No reply time is promised to drivers.
- A report of a mistake is passed to a maintainer, who follows BR-20. A removal request follows FC-14.

**BR-25 Open Charge Map sync [C for a sync run by hand, for Gujarat, from the free export, own contributors' CC BY 4.0 records only, kept apart and never shown or counted. Details PD: Q-29].**

- **In Gujarat** means that the coordinates are inside the state boundary (BR-19). Until we hold an official boundary for Gujarat, a rough box is used: latitude 20.0 to 24.8, longitude 68.0 to 74.6. The box also covers parts of neighbouring states, so the state field is checked too.
- **The state field says Gujarat** if it reads "Gujarat" or "GJ", in capital or small letters and ignoring spaces around it.

| State field | Coordinates in Gujarat | Coordinates missing, not valid or elsewhere |
|---|---|---|
| Says Gujarat | Saved | Not saved, listed (AC-125) |
| Empty, or not the name of any Indian state or union territory | Saved and flagged "State to check" (AC-126) | Left out |
| Names another state or union territory | Left out and counted (AC-126) | Left out |

- **Likely duplicates** are two Open Charge Map records within 50 m of each other, unless both have a known operator and the operators differ. An Open Charge Map record is also flagged "May already be in our own list" if it is within 200 m of an own-list station of the same network, or within 50 m of one where either network is not known.
- BR-9 applies. Marking a record as "No longer in the export" counts as removing it.
- A record may lie outside every area we hold. It still belongs to no area's numbers.
- Open Charge Map is not a feed, so items marked [Feed] do not apply to it.
- A station from the visit list becomes public only after our own check (BR-18, BR-22).

## 6. Failure cases

| ID | Situation | Required behaviour | Yes or no check |
|---|---|---|---|
| FC-1 | Location denied, unavailable or not found within 10 seconds | Explain what happened, put the cursor in the place search and offer "Browse by state" | Place search and browsing still work |
| FC-2 | The search point is in no covered area | Follow AC-101, AC-102 or AC-103 | The right message is shown for cases O2 to O6, O8 and O9 |
| FC-3 | No station matches | Say so, and say that not every network or station is included. Offer a wider radius and "Clear filters" | Both actions are shown. At 50 km, or when browsing an area, only "Clear filters" is shown |
| FC-4 | Place name not recognised in a covered state | "We could not find that place in [State]", keep the typed text and offer "Browse by state" | Text is still in the box |
| FC-5 | Network connection lost | "You appear to be offline". Keep results already on screen and offer "Try again". **[Feed]** Apply the 15-minute limit to live status | Results stay visible. **[Feed]** After 15 minutes no free count is shown |
| FC-6 | Map supplier is down | The list, filters and details still work, with a note that the map is unavailable | A search can be completed from the list |
| FC-7 | Place search supplier is down | Say that place search is unavailable. "Use my location" and "Browse by state" still work | A location search and an area browse can be completed |
| FC-8 | An import file is damaged or a feed is down | Keep that source's last good data and alert a maintainer | Station count from that source is unchanged |
| FC-9 [Feed] | No successful import from a feed for 7 days | Show "Data from [source] was last updated on [date]" on results pages that include its stations. This does not apply to our own list, where BR-20 applies | Notice is shown on day 8 |
| FC-10 | Invalid values in a web address or request, including an unknown state or area | Reject with a clear message and reveal no internal error detail | No technical error text is shown |
| FC-11 | Someone without maintainer access tries an import or change | Refuse, change nothing and log the attempt | Data is unchanged |
| FC-12 | One IP address sends more than 60 search requests in a minute, counting changes of filter or radius that ask the server again | Refuse further search requests for 1 minute with a "try again shortly" message | Request 61 is refused |
| FC-13 [Feed] | A live status feed stops | Station details still work. Status turns stale after 15 minutes. A maintainer is alerted within 30 minutes | No free count from that feed after 15 minutes |
| FC-14 | A network or site owner asks to be removed, for example through the contact email (AC-117), or a permission ends | A maintainer hides the station (AC-87) or switches the source off (AC-67). The request is passed to the client, with legal advice if the facts are our own | Not shown within 5 minutes of the maintainer's action |
| FC-15 [Feed] | Two sources disagree | Follow BR-13. If positions differ by more than 50 m, flag the station | The shown value is from the higher source |
| FC-16 | The collector cannot reach or photograph a charger | Do not publish it. Record the reason. Do not enter or photograph where permission is refused | No record is published without the evidence |
| FC-17 | Rechecks stop in an area | The site warns after 180 days and hides stations after 365 (BR-20). A maintainer is alerted, with the area named, when more than 20% of that area's visible stations are older than 180 days. BR-21 then applies | Alert is received and names the area |
| FC-18 | Every access request is refused or unanswered | Nothing changes. Launch does not depend on any of them | The station conditions in BR-16 can be met from our own list alone |

FC-12 needs care in India, where many phone users can share one IP address. The architect should confirm the limit does not block ordinary users.

## 7. Data and compliance

This section is not legal advice. Have an Indian professional confirm it.

**Personal data held [PD: Q-8, Q-15]**

| Data | Why | Kept for |
|---|---|---|
| Driver's coordinates | To run the search | Not stored. Must not appear in logs |
| Place names searched | To run the search | Not stored |
| IP address in server security logs | Preventing abuse and meeting security rules | 180 days, stored in India, until a professional confirms the period |
| Filter choices | Convenience | On the driver's own device, until the tab is closed |
| Names of collector, reviewer and maintainer against a record or change | Audit | 24 months |
| Evidence photos, which may catch people or number plates by accident | Proof of what was seen | Until the next approved check, then 12 months. Faces and plates are avoided when taking the photo. If caught, blur or retake before storing |
| Contributors' names, comments, photos, phone numbers or email addresses in imported records, if there are any | Not needed | Not stored. The credit names the source, not the person |
| Operators' and site owners' contact details | Permissions and requests | Outside the product, in the client's own records |
| Email addresses and messages of people who write to the contact address | To deal with a mistake or removal request | Outside the product, in the client's mailbox. Deleted 12 months after the matter is closed. The privacy page says so |

Finding notes must hold no personal data (BR-23). Personal text that gets into a station's history by mistake is removed by a maintainer (AC-35). Network phone numbers are public customer lines, not a person's number (BR-17).

The map and place search suppliers will receive the driver's IP address and the area being viewed or searched. The privacy page must say so.

**To confirm with a professional**

1. **Collecting facts.** Whether station facts seen in public or semi-public places may be recorded and published without the network's consent. Whether network apps' and websites' terms stop a person using them by hand to learn that a station exists, or to build the check samples in section 8.5. The same question applies to lists published by municipal corporations and state-owned fuel companies (section 8.3).
2. **Being on site.** Permission to enter and photograph at malls, hotels, offices, fuel stations and expressway service areas. Fuel stations may also restrict phone use near pumps.
3. **Map and survey rules.** The [2021 geospatial guidelines](https://dst.gov.in/sites/default/files/Final%20Approved%20Guidelines%20on%20Geospatial%20Data.pdf) are reported to let Indian entities collect and publish location data, subject to a list of sensitive features, and to limit foreign entities. Confirm how they apply to recording charger positions by phone, and to the legal entity that will own the list. They are also reported to make Survey of India boundaries the standard for political maps. This now also covers the **state boundary** we use for Gujarat. The map supplier must confirm in writing that its India map complies.
4. **Open data licence duties.** See section 8.3. Mixing OpenStreetMap records into our own list may oblige us to share the combined list under the same licence. For Open Charge Map, confirm the credit wording, and that its contributors' records under CC BY 4.0 may be stored and shown beside our own, before any is shown to drivers. The private visit list (BR-25) does not wait for this.
5. **Privacy law.** The Digital Personal Data Protection Act 2023 and Rules 2025, including whether location use needs a notice or consent, and how it applies to photos and collectors' names. Published summaries say most duties start in mid-May 2027 but differ on the exact day ([Hogan Lovells](https://www.hoganlovells.com/en/publications/indias-digital-personal-data-protection-act-2023-brought-into-force-)).
6. **Security logs.** The CERT-In directions of 2022 are reported to require system logs for 180 days within India ([Internet Society](https://www.internetsociety.org/resources/doc/2022/internet-impact-brief-india-cert-in-cybersecurity-directions-2022/)). One blog says the privacy rules add a one-year period.
7. **Network names and logos.** Whether names may be shown as text without permission. No logo is used without written permission.
8. **Permissions given to us.** Wording that covers storage, display, combining, correction and what happens when it ends.
9. **Liability wording** for a driver who relies on wrong station data.
10. **Working terms and insurance** for anyone paid or asked to collect, including highway driving.
11. **The name "EVMarg"**: trade mark and app store availability. This has not been checked properly.

## 8. Station data for Gujarat

Checked on 2026-12-23. Labels show how far each fact was checked:

- **[Read]** The linked page or service was read, by an automated reader. A company's statement about itself is still only its claim.
- **[Reported]** Seen in a search summary or in news coverage. The original was not read.
- **[Not found]** Looked for and not found, or the page could not be opened.
- **[Measured]** Counted by the project team from the downloaded data. Not repeated by a second person.

Results marked **[Data check]** come from `data-check.md`, whose status is complete.

### 8.1 What the evidence says about Gujarat

**Published figures cannot be added or compared directly.** They have different dates and count stations, chargers or sites. Each line says which vehicles it covers.

**Public charging, whole state**

| Figure | Vehicles | Source |
|---|---|---|
| **1,205 stations: 578 fast, 627 slow** | All types. Cars are not separated, but fast chargers are the closest guide | [Parliamentary reply, 16 December 2025](https://sansad.in/getFile/lsapps/loksabhaquestions/annex/186/AU2567_HPosUo.pdf) [Read] |
| **1,488 installed by the three state-owned fuel companies in five years, of which only 1,118 operational** | All types | [Parliamentary reply, position at 1 March 2026](https://www.heavyindustries.gov.in/sites/default/files/2026-03/rsauq3910.pdf) [Read] |
| 524 fast stations installed by the same companies under one national scheme | All types | [Parliamentary reply, position at 1 July 2026](https://sansad.in/getFile/lsapps/loksabhaquestions/annex/188/AS227_yiHHnC.pdf) [Read] |
| 259 stations on national highways | All types | [News of a parliamentary reply, July 2024](https://deshgujarat.com/2024/07/24/gujarat-to-receive-420-new-ev-charging-stations-on-national-highways/) [Read] |
| 842 chargers in 206 cities and towns, 433 of them 25 kW or more | All types. 277 are Ather Grid, a scooter brand's network | [ChargeBuddy, a commercial listing](https://chargebuddy.in/ev-charging-stations/gujarat), December 2026 [Read] |

The first two official totals conflict. The second is larger although it covers only three companies. No Gujarat row was published with the July 2026 national total of 52,718.

**One in four of the fuel companies' stations was not operational** (370 of 1,488). This is the best evidence found that checking stations in person has value.

**Public charging, by city.** No official count for any of the five cities was found. The best comparable source is one commercial listing, ChargeBuddy, read in December 2026. It counts chargers, all vehicle types, and it is known to be incomplete: it gives ChargeZone 6 chargers in the state, while ChargeZone's own page lists [24 stations](https://ev-stations.chargezone.co.in/location/gujarat) [Read].

| City | Chargers listed | Less Ather Grid | 25 kW or more | Other evidence |
|---|---|---|---|---|
| [Ahmedabad](https://chargebuddy.in/ev-charging-stations/ahmedabad) | 147 | 79 | 58 | Statiq's page says [171 "Statiq" stations](https://www.statiq.in/ahmedabad-ev-charging-station), but it also lists other networks' stations [Read]. HPCL's own list has about 30 sites in the district |
| [Gandhinagar](https://chargebuddy.in/ev-charging-stations/gandhinagar) | 21 | 13 | 13 | HPCL list: 6 sites in the district |
| [Vadodara](https://chargebuddy.in/ev-charging-stations/vadodara) | 60 | 27 | 20 | The city corporation publishes [15 of its own stations](https://vmc.gov.in/pdf/EV%20Charging%20station%20in%20vadodara.pdf), which the listing does not name [Read] |
| [Surat](https://chargebuddy.in/ev-charging-stations/surat) | 115 | 71 | 39 | 51 of the 115 belong to the city corporation, which lists [50 stations](https://www.suratmunicipal.gov.in/Information/EVChargingStations), page dated 2023 [Read] |
| [Rajkot](https://chargebuddy.in/ev-charging-stations/rajkot) | 55 | 21 | 14 | HPCL list: 18 sites in the district |

"Less Ather Grid" is our subtraction. It is a rough guide to car chargers, not a count of them. These listings are used here only to size the work. None of their station records may be copied (BR-10).

**Networks seen in Gujarat.** Tata Power, HPCL, IndianOil, BPCL, Jio-bp, Statiq, ChargeZone (based in Vadodara), GLIDA, Adani TotalEnergies, Torrent Power, EESL, Shell, chargeMOD, Kazam, Bolt.Earth and the Surat and Vadodara city corporations [Read, in the pages above and a [Spinny guide](https://www.spinny.com/blog/top-ev-charging-stations-in-gujarat/)]. In Ahmedabad the listing shows six non-scooter networks with 4 or more chargers each: HPCL 26, Tata Power 20, IndianOil 8, Jio-bp 7, BPCL 7, EESL 4. So SM-7 looks reachable there.

**Electric vehicles**

| Figure | Vehicles | Source |
|---|---|---|
| **23,104 registered in Gujarat, January to November 2026**, against 10,376 in the same months of 2025 | **Cars only** (cars, jeeps and taxis) | [Solentra, from the national vehicle register](https://solentra.in/ev-sales/gujarat.html) [Read, second-hand] |
| 24,321 in the 12 months to November 2026, 5.4% of new cars | **Cars only** | [Vehicle Stats](https://vehiclestats.in/states/gujarat/electric/), same register [Read, second-hand] |
| 1,22,242 registered in Gujarat, January to November 2026 | All types | Solentra, as above |
| 2025 registrations: Ahmedabad 16,648, Surat 12,165, Vadodara 6,993, Rajkot 4,381, state 66,534 | All types, not stated clearly | [Gujarat Samachar, March 2026](https://english.gujaratsamachar.com/news/gujarat/gujarat-sees-huge-rise-in-electric-vehicles-thanks-to-rising-fuel-prices-environment-awareness-77017688953.html) [Read] |
| Electric **cars** in Ahmedabad, Gandhinagar, Surat, Vadodara or Rajkot | Cars only | [Not found] |
| Total electric cars on the road in Gujarat | Cars only | [Not found] |

Ahmedabad had about 25% of the state's electric registrations in 2025. If its share of electric cars is the same, that is roughly 5,800 of the 23,104. This is an estimate, not a figure from a source.

**Highways.** No count of cars, or of electric cars, was found for any Gujarat highway. Toll money is the only comparison found, and it covers **all vehicles, mostly weighted to trucks because they pay more**.

| Road | Evidence |
|---|---|
| **Ahmedabad to Vadodara**: the NE-1 expressway, about 93 km, and the parallel NH-48 | The Vasad toll plaza on NH-48 collected [Rs 231 crore in 2022-23](https://english.gujaratsamachar.com/news/gujarat/vadodaras-toll-plaza-collects-highest-tax-in-india-in-2022-23), among the 16 highest listed in India [Read]. Claims of 55,000 to 80,000 vehicles a day on NE-1 have no stated source [Reported] |
| **Vadodara to Surat and Mumbai**, NH-48 | The strongest evidence. The plaza south of Vadodara collected Rs 456 crore, the highest in India, and Choryasi near Surat Rs 319 crore (same article) [Read]. Named car chargers include the [Tata and Shell hub at Jambuva](https://deshgujarat.com/2025/05/18/tata-ev-charging-stations-set-up-at-3-locations-on-ahmedabad-mumbai-highway/), the 400 kW Shreenath Food Hub about 40 km beyond Vadodara, and two ChargeZone sites listed at Karjan [Reported and Read] |
| **Ahmedabad to Rajkot**, NH-47, about 201 to 215 km | Several car chargers around Limbdi, from Adani, ChargeZone and others [Reported]. No traffic or toll figure [Not found]. Reported in 2025 as unfinished six-lane work |

### 8.2 Starting area and first highway [C. Boundaries and second highway PD: Q-26]

**City [C]: Ahmedabad with Gandhinagar, held as one city area.** It has the most electric registrations of the five cities, the most listed chargers and the widest mix of networks.

**Highway [C]: Ahmedabad to Vadodara, continuing to Karjan.** The heaviest tolls and the named fast charging hubs are at and south of Vadodara, and no named car charger on the NE-1 expressway itself was confirmed. A stretch ending before Vadodara might not reach 8 stations.

**Second highway [PD: Q-26]: Ahmedabad to Rajkot, after launch.** It is about one and a half times as long, so it costs more travel, and no traffic figure supports it. The argument for it is real, though: on a trip of over 200 km a driver is more likely to need a charge than between Ahmedabad and Vadodara.

**Proposed boundaries [PD: Q-26]**

- **Ahmedabad and Gandhinagar:** the two municipal corporation areas, plus the land between them and inside the Sardar Patel Ring Road.
- **Ahmedabad to Karjan highway:** within 2 km of NE-1 and of NH-48, from the edge of the Ahmedabad area to Karjan, including the Vadodara bypass. When Vadodara opens as a city, stations inside it move to that area (BR-19). The highway must then still meet SM-12 without them, or its status changes (BR-21).

**Station target and effort**

No count of public **car** stations was found for any area. The planning numbers come from these guides:

| Area | Guide | Launch minimum [C] | Planning number (estimate) |
|---|---|---|---|
| Ahmedabad and Gandhinagar | 92 listed chargers less Ather Grid, 71 of 25 kW or more. The true number may be higher, because the listing misses stations | 60 (SM-11) | 90 |
| Ahmedabad to Karjan highway | A handful of named sites only | 8 (SM-12) | 15 |
| **Launch total** | | **68** | **105** |

If Ahmedabad and Gandhinagar have many more than 90 car stations, 60 will not reach 70% of the sample, and more must be collected. Under the proposed default, both the count and the coverage check must be met (BR-16).

**Effort assumptions. None is measured. The pilot replaces them.**

- City: **1 hour a station**: 25 minutes travelling, 20 on site, 15 entering and reviewing.
- Highway: one round trip of about 270 km at an average of 50 km an hour, 5.5 hours, plus **45 minutes a station**: 20 on site, 15 entering and reviewing, 10 leaving and rejoining the road. Both directions must be driven, because a service area may serve one side only.
- A working day is 8 hours for one person. Rechecks every 150 days take as long as the first visit.

| Work | First collection | Rechecks |
|---|---|---|
| Launch minimum: 60 city and 8 highway | 60 + 11.5 = about 72 hours, 9 working days | About 3.5 hours a week |
| **Plan: 90 city and 15 highway** | 90 + 17 = **about 107 hours, 13 to 14 working days** | **About 5 hours a week** |
| Later: Ahmedabad to Rajkot highway, 15 stations, 430 km round trip | About 20 hours, 3 days, possibly one night away | About 1 hour a week |
| Later: Vadodara (about 40), Rajkot (about 20), Surat (about 70) | About 130 hours with someone living in each city | About 6 hours a week |
| Whole state, if the 578 fast stations all suit cars | At least 578 hours, 72 working days, before rural travel | At least 27 hours a week |

The later city numbers are the listing less Ather Grid, plus the city corporation's 15 in Vadodara, rounded. Failed visits, finding leads, tolls, fuel and nights away are extra. The last line shows why Gujarat opens in stages.

### 8.3 Free outside sources

**None of these is needed for launch.** Requests for free access are in `data-access-requests.md`, for the client to send. Paid station data stays out unless the client changes that decision.

**Free open data does not solve this [Data check].** OpenStreetMap and Open Charge Map together hold at most 15% as many entries as India has fast car stations. Of a sample of 50 real stations they had 19, and none of the 12 on highways. One of those 12 was Shreenath Food Hub, near Vadodara. No Gujarat city was in that sample.

**What Open Charge Map holds for Gujarat [Measured].** Counted twice from its [public export](https://github.com/openchargemap/ocm-export), India folder: from the last commit of 2026-04-22, with 1,872 records, and on 2026-12-29 from the commit dated 2026-12-27, with 2,020 records. The December count was one run of a script, and no station was visited. Gujarat was selected by the state field, so a record with that field empty or misspelt would be missed. The December distance counts go by coordinates, whatever the state field says.

| Measure | April 2026 | December 2026 |
|---|---|---|
| In Gujarat | 32 | **67** |
| Within 35 km of a point between Ahmedabad and Gandhinagar (23.08, 72.58) | 12 | 40 |
| Within 15 km of Vadodara | 2 | 2 |
| Within 20 km of Surat | 1 | 4 |
| Within 15 km of Rajkot | 0 | 0 |
| Name a charging network (April), or have a known operator ID (December) | 19 of 32. Around Ahmedabad and Gandhinagar, 8 of the 12 have an unknown operator | 18 of 67 |
| List CCS2 | 27 of 32 | 26 of 67 |
| Last verified in 2024 or earlier | 12 of 32 | Not counted |
| Marked operational. This is what contributors reported, not our check | 31 of 32 | 66 of 67 have status ID 50, and 1 has 100 |
| From Open Charge Map contributors (data provider 1), marked CC BY 4.0 | 32 of 32 | 67 of 67 |

**What the December count shows about quality [Measured]**

- 37 of the 67 were created since May 2026. The titles of 34 of them start with "MobiLane", and those 34 were all created on 2026-08-05. 36 of the 37 give no connector type (type ID 0).
- In a rough box around Gujarat, 2 more records have the state "GJ" and 2 have "Ahmedabad".
- OCM-510821 is labelled Ahmedabad, but its coordinates, 23.7593, 53.3225, are far outside India. When its file was read on 2026-12-29, "Ahmedabad" was in the town field and the state field said "Gujarat".
- OCM-502298 and OCM-502299 have the same title and coordinates.

So it cannot supply the launch. Even if all 40 records around Ahmedabad and Gandhinagar were right and inside our boundary, they would be two thirds of the 60 stations needed, and none counts until we have checked it. They are still a useful free start for the visit list.

Its [terms](https://openchargemap.org/about/terms) require credit to the data provider, including licence terms, where the end user can see it. They say that data imported from third-party providers is under different terms. The live API needs a free key, and its published description asks callers to avoid duplicate or excessive queries.

**Agreed use [C, 2026-12-29].**

1. Use the records as leads for our own visits, fetched by a sync that a maintainer runs by hand (US-22, BR-25). It reads the public export, which needs no key.
2. Credit Open Charge Map on the "About the data" page (AC-46), and on every page that shows its content, if that ever happens (AC-45).
3. Show drivers none of its records. Showing them needs the client's written agreement, a legal check and the rest of BR-22, which also says what a driver would see.
4. Do not use the live API. On 2026-12-29 it answered 403, "You must specify an API key" [Measured].

A July 2026 parliamentary reply is reported to list 52,718 public stations in India, of which 16,561 have a fast charger for cars ([summary](https://thatsmyev.com/news/india-public-ev-charging-stations-count-2026), [original, not readable by our tools](https://heavyindustries.gov.in/sites/default/files/2026-07/lsauq_453.pdf)) [Read, summary only]. The official figure for December 2025 was 29,151. Treat the total as uncertain.

| Source | What it could give | Known terms | Use now |
|---|---|---|---|
| **EV Yatra**, Bureau of Energy Efficiency | The official national station database. A competitor credits a "public charger list" from the Ministry of Power and the Bureau for its Gujarat data [Read], so **a reusable official list may exist**. A search result showed 1,008 stations for Gujarat, undated [Reported] | Guidelines of September 2024 say the Bureau will provide open APIs to third-party developers, [limited to non-confidential information](https://www.mercomindia.com/ministry-of-power-releases-ev-charging-infrastructure-guidelines) [Read, news]. Working API and reuse terms [Not found]. [The site](https://evyatra.beeindia.gov.in/) did not respond | **Request first** |
| **HPCL station list** ([page](https://www.hindustanpetroleum.com/pages/ev-charging)) | About 196 Gujarat rows, with address, coordinates, highway number and power. About 60 are in the six districts around our starting area, nearly all 25 kW or more [Read, counted by an automated reader] | No reuse terms stated. The page text refers to 2022, so it may be old | Lead only, after legal advice. Request |
| **City corporations** | Vadodara: 15 stations with coordinates, file dated September 2025. Surat: 50 addresses. Ahmedabad: [land for 52 charging sites was tendered in 2026](https://english.gujaratsamachar.com/news/gujarat/ahmedabad-begins-process-to-set-up-52-charging-stations-for-1-970-new-e-buses-51086951344.html), possibly partly for buses [Read] | Surat's page reads "All rights reserved". Vadodara's file states no terms | Leads only. Request |
| **State bodies**: Energy and Petrochemicals Department, GEDA, GUVNL | The department is reported as the state's nodal agency for charging. GUVNL has 56 chargers approved under the current national scheme, none installed by July 2026 [Reported and Read] | No published station list [Not found] | Request |
| **Electricity distribution companies**: Torrent Power, UGVCL, MGVCL, DGVCL, PGVCL | They connect chargers to the grid, so may hold lists. Torrent Power also runs some stations in Ahmedabad [Reported] | No published list [Not found] | Request |
| **Unified Bharat e-Charge**, Ministry of Heavy Industries, with BHEL and NPCI's BHIM company | A national platform. Five-state pilot with [about 12 networks connected](https://www.tradingview.com/news/moodys:070ef4478977f:0-govt-mulls-expanding-unified-ev-charging-platform-beyond-five-state-pilot/) [Read] | [No joining route for a driver app has been published](https://www.buildbyravirai.com/blog/unified-bharat-e-charge-ubc-explained-ev-operators) [Read, blog] | Request |
| **YoCharge hub** ([page](https://yocharge.com/software/ev-charging-ocpi-roaming-hub/)) | Claims over 70 networks, including ChargeZone, Statiq, Bolt.Earth, Kazam and ChargeMod [Read] | Passes locations, tariffs and sessions over OCPI 2.2.1. Contracts stay between app and network [Read]. Terms for a find-only app and price [Not found] | Request |
| **Pulse Energy** ([API page](https://pulseenergy.io/ev-charging-api)) | Its pages claim from 10,000 to 50,000 locations and real-time data [Reported] | [Not found] | Request |
| **ChargeIndia hub** ([site](https://chargeindia.com/)) | Claims over 40 networks and 25,000 stations, with live availability [Read] | Site content may not be reused without written permission [[Read](https://chargeindia.com/terms)]. **It runs a competing driver app** | Request last (Q-17) |
| **Networks directly** | Their own stations, possibly live status | No open API or published joining terms were found for any major network. Not every site was checked | Request |
| **OpenStreetMap** | 676 charging station entries in all of India, many for scooters. Only 10% state a connector type [Data check]. 6 in Gujarat, from Overpass on 2026-12-29 [Measured] | [Commercial use allowed](https://osmfoundation.org/wiki/Licence/Licence_and_Legal_FAQ) with [credit](https://www.openstreetmap.org/copyright). Combining it can bring a duty to share the result | Leads only, after legal advice |
| **Open Charge Map** | 2,020 records for India and 67 for Gujarat in a December 2026 export, against 1,872 and 32 in April [Measured]. No live status is relied on | CC BY 4.0 for its own contributors' records, with credit. [Different terms](https://openchargemap.org/about/terms) for records from other providers | **Leads now**, contributors' CC BY 4.0 records only (BR-25). Legal check before any is shown |
| **data.gov.in** | State or city totals only in the datasets found [Reported] | Government Open Data Licence, reported to allow commercial use with credit. Pages refused our reader | No |

The data check suggested using Open Charge Map as the main source, in other cities. With 67 unchecked records, over half of them with no connector type, that does not fit Gujarat. Our own list stays the main source.

**Not used, because they cost money or their terms do not fit.** Mappls, TomTom and Eco-Movement are commercial. Google Places data [may not be used with a non-Google map, and its coordinates may be kept for at most 30 days](https://cloud.google.com/maps-platform/terms/maps-service-terms) [Read], so it cannot be the start of our own list.

**Licence rule for open data.** OpenStreetMap's own [guideline](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Collective_Database_Guideline_Guideline) treats a combined database as separate works when a type of data in a region is either all OpenStreetMap or all from elsewhere [Read]. Charging stations taken partly from OpenStreetMap and partly from our visits in the same area do **not** fit that description. So:

- No OpenStreetMap station record is copied into our own list.
- No Open Charge Map record is copied into our own list either. Its contributors' licence asks for credit rather than for sharing the combined list, but its records are unchecked. They are kept as a separate source (BR-22).
- Every record keeps its source and licence, so that one source can be taken out (AC-67, AC-90).
- An OpenStreetMap background map still needs credit (AC-45).

### 8.4 Our own list: how it is made [PD: Q-15. People open: Q-20]

**Before any collection, including the pilot:** people are named (Q-20), the legal points for fieldwork are cleared (Q-7, section 7), and a charging specialist has checked the connector table (BR-15).

**Steps**

1. **Find leads.** Allowed: what collectors see themselves, news and press releases, operators' replies, site owners, and Open Charge Map contributors' records under CC BY 4.0, from the private visit list (US-22). These need legal advice first: OpenStreetMap, lists published by public bodies without a licence, and looking up a network's own app or website by hand to learn that a station exists. A lead carries no facts into the list.
2. **Visit.** The collector records the fields below at the charger and takes the photos.
3. **Review.** A different person compares every required field, and any network contact, with the photos, checks the finding note against BR-23, and approves or returns the record. Target: within 7 days of the visit.
4. **Publish.** A maintainer runs the import.
5. **Recheck.** Follow BR-20.

Signs may be in Gujarati, so the collector should read Gujarati and enter names in English.

**Fields**

| Field | Required | How it is recorded |
|---|---|---|
| Our station ID | Yes | Given once and never reused |
| State and area | Yes | From the list of areas. The import checks it against the coordinates |
| Station name | Yes | As on the sign, or network plus site name |
| Address, area and PIN code | Yes | As shown at the site, or told by the site |
| Coordinates | Yes | Phone position taken standing at the charger, with reported accuracy of 20 m or better |
| Road and direction | Yes for a highway stretch | Road number, and "towards [place]", "both directions" or "not known" |
| Network | Yes, or "Network not known" | From the charger or sign |
| Operator | No | From the charger or sign, if different |
| Network's customer phone number and website, with the source and date seen | No | As printed on the charger or sign, with a photo, or from the network in writing. Kept once for each network (BR-17) |
| Each connector type, its number and power | Type and number yes. Power, or "not known" | From the charger's label |
| Number of charging points | Yes | Counted |
| Station status | Yes | BR-4 |
| Public access | Yes: open to all, customers only, paid entry, or private | From signs or staff. Private stations are not published |
| Opening hours | No | From signs or staff |
| Price and the date seen | No | From the charger or sign |
| Station number printed on the charger | No | Helps match a future feed |
| How checked, date checked, collector, reviewer, review date | Yes | BR-18 |
| Source and licence | Yes | "Own check", or the operator's permission reference |
| Finding note. **Drivers see it** | No | At most 120 characters, following BR-23. For example "Basement 2, ask security". Internal remarks do not go here |

**Evidence kept for each check**

- In person: at least 3 photos: the whole charger with its surroundings, the label or screen showing network and power, and each type of connector. Plus the date, time and phone position.
- By the operator: the message or document, who sent it, the date, and the permission to publish.

Collectors do not start a charge, open equipment, enter where refused, or photograph people on purpose. On a highway they stop only at service areas and sites with parking, never on the shoulder.

**How data is entered [PD: Q-11]**

| Option | Work to build | Work to run | Suits |
|---|---|---|---|
| **A. Shared sheet or ready-made form, then a checked import (suggested)** | Least. The import, trial run and report are needed in every option | Collector fills it in on a phone. A person with server access runs each import | The launch areas, up to about 300 stations, one or two collectors |
| **B. One simple admin screen**: sign in, add, edit, approve, mark as checked | More. Adds sign-in, permissions, photo upload and security testing | Staff publish without technical help | A maintainer who is not technical, or daily changes |
| **C. Full collector tool** with offline entry, visit lists and maps | Most | Fastest in the field | Collectors in several cities |

Suggested: start with A. Move to B when any of these is true: nobody technical is available each week, there are more than two collectors, or the list passes 300 stations. Adding Vadodara, Surat and Rajkot is likely to trigger it. The architect should estimate B before the client decides, because no build estimate exists yet. The sheet will hold staff names and unpublished data, so it must not be open to anyone with the link.

### 8.5 Pilot and coverage checks [PD: Q-16. People open: Q-20]

**Pilot, before the full collection starts.** The pilot itself waits for the conditions at the top of section 8.4, including the specialist's check in BR-15. One collector and one reviewer do 10 stations from at least 3 networks, using section 8.4: 7 in Ahmedabad and Gandhinagar and 3 on the highway. Record the minutes spent travelling, on site, entering and reviewing, the distance driven, and every refused or failed visit. Then update the effort in section 8.2 and tell the client whether the confirmed targets still look reachable. Only the client can change them. The build may continue while this runs.

**Coverage check for a city area.** Done before the area is marked Verified, and every 6 months after.

1. A person who has not collected stations or seen the list writes down 50 public car stations in the area, from networks' own published information, looked up by hand, after the legal point in section 7 is cleared. At least 5 networks, and no more than 15 from one network. If fewer than 50 can be found, use all of them, and at least 20.
2. Look up each one in EVMarg. It is found if a visible station of the same network from our own list is within 100 m. Unchecked records do not count.
3. SM-9 passes at 70%: 35 of 50.
4. Missed stations become leads to visit. Their details are not copied from the sample.

**Coverage check for a highway stretch.** The same steps with up to 20 public car stations within 2 km of the road, from at least 3 networks and no more than 8 from one. If fewer than 20 can be found, use all of them, and at least 8. It passes at 70%: 14 of 20. If fewer than 8 can be found, the stretch stays Partly covered.

### 8.6 Growing later [C for stages and stage 1. Later order PD: Q-26]

| Stage | Areas | Starts when |
|---|---|---|
| 1. Launch [C] | Ahmedabad with Gandhinagar, and the Ahmedabad to Karjan highway | The pilot starts when the conditions at the top of section 8.4 are met: people named (Q-20), legal points cleared (Q-7) and the connector table checked (BR-15). Full collection starts when the pilot is done. The site opens when BR-16 is met |
| 2 | Vadodara city and the Ahmedabad to Rajkot highway | Stage 1 rechecks are on time for 60 days |
| 3 | Surat, and Karjan to Surat on NH-48 | A collector lives in or near Surat |
| 4 | Rajkot, then other cities, using the searches counted under "Rest of Gujarat" (AC-91) to choose | A collector is available there |
| 5 | A second state | The client chooses the state and its first area |

After launch, a new area may be shown as Partly covered while it is being collected (Q-23). No dates are attached, because there is no deadline.

- **More states and areas** are added as data (AC-88), each with its own collectors and its own coverage check.
- **Feeds.** A free feed is connected only when its terms are in writing and allow commercial use, storage and display on our map. Items marked [Feed] are then built and tested first. Use OCPI field names inside the product, because likely suppliers can send that format.
- **Reaching the whole state, and then India.** Visiting by hand will be slow for a state and will not scale to the 52,718 stations reported for India. Both need feeds, or a change to the free-data decision.

## 9. Assumptions

| ID | Assumption | If wrong |
|---|---|---|
| AS-1 | This is a new product with no existing users, data or brand rules | Migration and design work is added |
| AS-3 | The product is or will become commercial, so sources must allow commercial use | More sources become usable |
| AS-4 | The client will own the accounts for hosting and maps and pay any fees | Running costs need rethinking |
| AS-5 | Someone technical will act as maintainer after launch. Not yet named | Data goes out of date and trust is lost |
| AS-7 | At least one collector can visit stations in Ahmedabad and Gandhinagar every week and drive the highway about every 5 months, and a second person can review | There is no launch data |
| AS-8 | Chargers' labels and signs show enough to fill in the required fields | More fields read "Not known", or operators must confirm them |
| AS-9 | Free or low-cost map and place search is available at launch traffic, on terms that fit | Q-7 needs a budget, or the map must change |
| AS-10 | A commercial listing is a fair guide to how much work each city is | The target and effort in section 8.2 change after the pilot |
| AS-11 | Open Charge Map keeps its free public export, its file layout and the CC BY 4.0 licence for its contributors' records | The sync stops and changes nothing (AC-129), or must be changed. The visit list then relies on the other leads in section 8.4 |

## 10. Open questions and risks

### 10.1 Open questions

Most expensive to get wrong first.

| ID | Question | Suggested default | Why |
|---|---|---|---|
| **Q-20**, open. Blocks the pilot, all collection and the public launch | Who will collect, review and recheck stations, where in Gujarat are they based, and how many hours a week can they give, for how long? Are they paid, and are fuel, tolls and nights away covered? | **No default for who.** For planning only: one collector living in Ahmedabad or Gandhinagar who reads Gujarati, and one reviewer anywhere. A 10-station pilot first. About 107 hours before launch, then about 5 hours a week | Without named people there is no data and no product |
| **Q-7**, open. The budget blocks the architecture step. Legal advice blocks fieldwork, the coverage checks and the public launch | What can you spend each month on hosting, maps and place search, and will you pay for legal advice? How will the product earn money? | **No figure assumed.** Use free allowances where terms fit, and set a spending cap and alert. No advertising or paid placement | You said the data must be free, but not whether other costs may exist. Legal points 1 to 3 in section 7 come before fieldwork |
| **Q-16** | The targets of 60, 8 and 5 are confirmed. Must we also find 70% of a separate check sample before launch, and what counts towards the targets? | Yes: 35 of 50 in the city and 14 of 20 on the highway. A network counts when it has 3 or more stations. The highway needs 3 networks. Stations must have been checked in the last 180 days. No single network is compulsory | Without the check, 60 stations could still miss most of the city. With it, launch may need more than 60 |
| **Q-25**, narrowed. The use as leads is confirmed (2026-12-29) | Should drivers ever see Open Charge Map records? | No. If that changes, it needs your written agreement, a legal check and the rest of BR-22 | Showing its records would add up to 67 stations at once, but unchecked, and some may be wrong or closed. That would weaken the promise that listed stations are checked |
| **Q-23** | Should drivers see areas we have only partly checked, and how should other states appear? | Show partly covered areas with a clear warning. Do not list uncovered states by name | Hiding them is safer but makes Gujarat look emptier. A list of 35 uncovered states would make the product look unfinished |
| **Q-11** | How is data entered, and is a simple admin screen needed? | Shared sheet and checked import first. Add the screen on the triggers in section 8.4 | A screen adds build and security work. Without one, a technical person is needed for every import |
| **Q-26** | Are the launch boundaries and the order of later areas right? | Boundaries as in section 8.2. Later order as in section 8.6: Vadodara and the Ahmedabad to Rajkot highway, then Surat, then Rajkot | The boundary decides which stations count towards launch. The later order can change at any time |
| **Q-13** | Is there a preferred map and place search supplier? | Chosen by the architect after Q-7. Must allow our own stations on its map, find small places in Gujarat, and confirm its India boundaries | Changing supplier later means rework |
| **Q-27**, open. Blocks the public launch | What email address should drivers and networks write to, and who will read it? | **No address assumed.** A placeholder is shown until you supply one. Suggested: a shared address for the role, not a person's own, read by the maintainer | Without it, nobody can report a mistake or ask for removal. It will be public, so it will attract some spam |
| **Q-24** | Should Gujarati be offered, and when? | Keep the confirmed order, English then Hindi. Decide on Gujarati when Hindi is planned. The design already allows it (AC-44) | The first state is Gujarat, so Gujarati may serve these drivers better than Hindi. Each language needs a native speaker to check it and keep it up to date |
| **Q-14** | How should two- and three-wheeler chargers be treated? | Do not collect them on purpose. If recorded, hide "light vehicle only" stations at first and offer a switch. No battery swapping | Users are car owners, and about a third of listed Gujarat chargers are one scooter network's |
| **Q-9** | Should it plan a route with charging stops? | No. Offer browsing by highway and hand over to the driver's map app | Worth more now that highways are included, but it is a large feature. Ask again after stage 2 |
| **Q-18** | Are the live status rules right for when a feed arrives: 15-minute limit, "No live status" wording, and no "free now" filter? | Yes, as in BR-14 | At launch only the "No live status" wording matters |
| **Q-10** | Can drivers report a wrong or broken station inside the site? | Not at launch, when the contact email is the only way (AC-117). Add first in the next release | Worth more now that we check by hand, but someone must read reports |
| **Q-17** | If ChargeIndia offers free access, may we depend on it although it runs a competing app? | Only as an extra source, never the only one | It could cut us off. Our own list limits the harm |
| **Q-8** | Do drivers need accounts and favourites? | No | Avoids holding personal data |
| **Q-12** | Must Hindi be ready on launch day? | No. The release after launch, once a native speaker has checked it | English first and Hindi next is confirmed. Only the date is open |
| **Q-15** | Are the other proposed rules and numbers acceptable: how a station is checked and rechecked, success targets, warnings, how long data is kept, 20% import limit, speed targets, and the details of network contacts, finding notes, the contact email and messages for a searched place (BR-17, BR-23, BR-24, AC-64, AC-101, AC-102, AC-119)? | Use those in this document | Easy to change before the build |
| **Q-28** | May a map update change an area from a city to a highway stretch, or the reverse, once it is covered or has a coverage check? | No. It is refused, and a check counts only for the type it was made under (AC-108, BR-21) | Without this, an area could be shown as Verified by a check that does not meet its own rules. This must be settled before a real area is opened |
| **Q-29** | Are the details we chose for the decisions of 2026-12-25 and 2026-12-29 right? They are in BR-18, BR-23, BR-25 and US-22 | Use those in this document. A record whose location is wrong is listed in the report but not saved. A record gone from the export is kept and marked. A rough box stands in until we hold an official boundary for Gujarat | Easy to change before the build. The box may let in a few records from neighbouring states, but only for a person to look at |

### 10.2 Main risks

| Risk | Effect | Answer |
|---|---|---|
| Nobody collects, or rechecks stop after launch | Site goes out of date. Stations disappear after 365 days | Name people first (Q-20). FC-17 alert. SM-10 |
| "Gujarat" is understood as the whole state | Drivers in Surat or Rajkot find nothing and do not come back | "Parts of Gujarat" on the home page, coverage status on every area, AC-102. No advertising outside covered areas |
| **Free competitors already list Gujarat.** ChargeBuddy shows 842 chargers from 20 networks | Drivers may see no reason to switch | Compete on checked, dated stations and honest coverage. One in four fuel company stations was not operational. Ask drivers during the pilot whether this matters to them |
| Effort is higher than assumed, above all on highways | Launch slips, though there is no deadline | Pilot of 10. Smaller boundary |
| Fewer than 8 usable car stations on the first highway | It cannot be Verified and launch is blocked | Count leads before the first drive. If short, extend the stretch or launch with it as Partly covered, if the client agrees to change BR-16 |
| Access refused at malls, hotels, offices or fuel stations | Gaps in coverage | Ask site owners and operators. FC-16 |
| No live status | Drivers may still open network apps to see if a charger is free, so the main objective is only partly met | Say so clearly (AC-64). Keep asking for feeds |
| A network objects to being listed | Removal or legal cost | Section 7 points 1 and 7. FC-14 |
| New stations open quickly | Coverage falls after launch | Repeat the coverage check every 6 months (BR-21) |
| Map or hosting costs appear | Unplanned spending | Cap and alert (Q-7) |

**Closed questions**

| ID | Answer |
|---|---|
| Q-1 | India. Changed in 0.4: the finder is state-wise with Gujarat first, and all of India is the longer-term aim |
| Q-2 | Our own verified list, with requests for free access alongside. No contacts at networks. No paid data |
| Q-3 | Electric car owners, who now have to search several apps |
| Q-4 | Web app first. Native apps are a possible later phase |
| Q-5 | Yes, only where a network supplies it. Display rules moved to Q-18 |
| Q-6 | Not in the first release. Booking and payment come later |
| Q-19 | Which city first: replaced by the state-wise decision. The state is Gujarat, starting with Ahmedabad and Gandhinagar |
| Q-21 | Yes. Gujarat opens in stages, starting with Ahmedabad and Gandhinagar plus one highway. Each area is marked Verified, Partly covered or Not yet covered. The order of later stages moved to Q-26 |
| Q-22 | Ahmedabad to Vadodara, continuing to Karjan. The second highway moved to Q-26 |

## 11. Reference test data

All of this is invented and must never be loaded into the live site.

**Test State** is the only covered state unless a test says otherwise. Its boundary is latitude -2.0000 to 0.8000 and longitude -0.5000 to 0.5000.

| Area | Type | Latitude (all are longitude -0.0500 to 0.0500) | Reference point | Status |
|---|---|---|---|---|
| Test City | City area | -0.0500 to 0.2500 | Latitude 0.0000, "City centre" | Verified |
| Test Highway | Highway stretch, road "NH-T" | above 0.2500 to 0.4500 | Latitude 0.2500, "Test City end" | Partly covered |
| Test Town | City area | -1.0500 to -0.9500 | Latitude -1.0000, "Town centre" | Not yet covered |

The main search point is latitude 0.0000. All points and stations are at longitude 0.0000. N1, N2 and N3 are test networks. T4 is an unchecked record from an outside test source called F1, which is set to "Shown" for these tests only. All others come from our own list, checked in person and reviewed.

| Station | Latitude | Shown distance from the main search point | Network | Connectors | Status | Confirmed |
|---|---|---|---|---|---|---|
| T1 | 0.0100 | 1.1 km | N1 | CCS2 50 kW x2, Type 2 7 kW x1 | Operational | 10 days ago |
| T2 | 0.0400 | 4.4 km | N2 | Type 2 22 kW x2 | Operational | 200 days ago |
| T3 | 0.0800 | 8.9 km | N1 | CCS2 100 kW x1 | Out of service | 30 days ago |
| T4 | 0.0850 | 9.5 km | N3 | Type 2, power unknown, x1 | Unknown | Not known |
| T5 | 0.2000 | 22.2 km | N2 | CCS2 150 kW x4 | Operational | 5 days ago |
| T6 | 0.0200 | 2.2 km | N1 | CCS2 50 kW x1 | Removed | 5 days ago |
| T7 | 0.0270 | 3.0 km | N3 | LECCS 3.3 kW x2 | Operational | 5 days ago |
| T8 | 0.0600 | 6.7 km | N2 | Other 15 kW x1 | Operational | 20 days ago |
| T9 | 0.4200 | 46.7 km | N1 | CCS2 60 kW x2 | Operational | 15 days ago |
| T10 | -1.0000 | Not visible | N2 | CCS2 60 kW x1 | Operational | 15 days ago |

T9 is on NH-T, "towards Test City only". T10 is a valid, reviewed record in an area that is Not yet covered. T1 has the finding note "Basement 2, ask security". No other station has a note.

**Network contacts:** N1 has phone 1800 000 0001 and website n1.example. N2 has website n2.example only. N3 has neither. The contact email for tests is contact@evmarg.example, except where a case says otherwise.

**Test places** offered by the place search: "Test Village" at latitude 0.6000 and "Test Town" at latitude -1.0000. Both are marked "Not yet covered" (AC-105).

**Expected results.** "First setting" means out-of-service and light vehicle only stations are hidden and all networks are shown.

| Search | Shown, in order |
|---|---|
| 10 km, first setting | T1, T2, T8, T4, with 1 light vehicle station left out |
| 10 km, out-of-service filter off | T1, T2, T8, T3, T4, with 1 light vehicle station left out |
| 10 km, two- and three-wheelers included | T1, T7, T2, T8, T4 |
| 5 km, first setting | T1, T2, with 1 light vehicle station left out |
| 25 km, first setting | T1, T2, T8, T4, T5, with 1 light vehicle station left out |
| 50 km, first setting | T1, T2, T8, T4, T5, T9, with 1 light vehicle station left out |
| 10 km, Type 2 and 22 kW or more | T2, with 1 station left out for unknown power |
| 25 km, CCS2 and 100 kW or more | T5 |
| 10 km, network N2 | T2, T8 |
| 25 km, networks N1 and N3 | T1, T4, with 1 light vehicle station left out |

T2 and T4 show the out-of-date warning. T4 also reads "Not checked by EVMarg. Reported by F1". T7 is labelled "Two- and three-wheelers only" and T8 "May not suit cars. Check the connector". T6 and T10 are never shown. T1 reads "Checked in person on" with its date. T9 reads "NH-T, towards Test City only". Every visible station reads "No live status".

**Browsing test (US-19)**

| Case | Action | Expected |
|---|---|---|
| B1 | Open "Browse by state" | Test State only, and "Other states are not covered yet" |
| B2 | Open Test State | Test City: Verified, 5 stations, 2 networks (T1, T2, T3, T5 and T8. T4 is unchecked and T7 is light vehicle only). Test Town: Not yet covered, no numbers. Test Highway: Partly covered, 1 station, 1 network. Then "Rest of Test State": Not yet covered |
| B3 | Choose Test City, first setting | T1, T2, T8, T4, T5, with 1 light vehicle station left out. No coverage message |
| B4 | Choose Test Highway | T9, 18.9 km from Test City end, with the AC-96 message |
| B5 | Choose Test Town | No stations. AC-97 message |
| B6 | Open the home page | "Now covering parts of Test State", with Test City, and Test Highway marked partly covered |
| B7 | Set Test Town to Partly covered, then browse it | T10 is shown with the AC-96 message |
| B8 | Try to set Test Town to Verified with no check result | Refused (AC-108) |
| B9 | Apply a map update that makes Test City a highway stretch and also renames Test Town | Refused, naming Test City. Neither area has changed (AC-108) |
| B10 | Record a coverage check for Test Town, which stays Not yet covered, then apply a map update that makes it a highway stretch | Refused, naming Test Town (AC-108) |
| B11 | Withdraw the check in B10, then apply the same map update | Applied. Test Town is a highway stretch, Not yet covered |

**Outside source test (US-20, BR-22).** Each case starts from the reference data. Searches are from the main search point, 10 km, first setting.

| Case | Action | Expected |
|---|---|---|
| U1 | Set F1 to "Not shown" and search | T1, T2, T8, with 1 light vehicle station left out. N3 stays in the network filter because of T7 |
| U2 | Add a new source F2 with one record in Test City: network N4, latitude 0.0300, CCS2 60 kW. Change no setting, then search | T1, T2, T8, T4, as before. N4 is not in the network filter |
| U3 | After U2, try to set F2 to "Shown" with no agreement date | Refused (AC-112) |
| U4 | After U2, set F2 to "Shown" with an agreement date, then search | T1, F2's record (3.3 km), T2, T8, T4. It reads "Not checked by EVMarg. Reported by F2". Test City still shows 5 stations and 2 networks |

**Open Charge Map sync test (US-22, BR-25).** For this test, "Test State" takes the place of "Gujarat" in the state field and Test State's boundary takes the place of Gujarat's. The test export starts with 6 valid records, X-1 to X-6, all from data provider 1, with state "Test State", at latitudes 0.6000, 0.6100, 0.6200, 0.6300, 0.6400 and 0.6500. X-1 has no operator and one 160 kW connector with no type. Except in X1, X12 and X13, these 6 are already saved. Each case starts from that point.

| Case | Export or action | Expected |
|---|---|---|
| X1 | Trial run, then save | The trial run lists 6 to add and saves nothing. After saving, 6 are held. X-1 lists operator "Not known", connector "Not known" and 160 kW. A 50 km search from latitude 0.6000 shows T9 and T5 only |
| X2 | Run again on the same export | 0 added, 0 changed |
| X3 | X-2 moves to latitude 0.6110 | 1 changed, with the old and new latitude. Still 6 held |
| X4 | X-2 is missing | 6 held. X-2 is marked "No longer in the export" |
| X5 | X-2 and X-3 are missing | Nothing is applied, because 2 of 6 is more than 20% (BR-9) |
| X6 | A new record with data provider 2 | Not saved. Counted in the report |
| X7 | A new record, state "Test State", longitude 53.0000 | Not saved. Listed with its ID, title, address and reason |
| X8 | A new record at latitude 0.6600 with an empty state field | Saved and flagged "State to check" |
| X9 | A new record at latitude 0.6600 with state "Maharashtra" | Not saved. Counted in the report |
| X10 | A new record with the same title and position as X-3 | Saved. Both are flagged, each naming the other |
| X11 | A new record at T1's position with no operator | Saved and flagged "May already be in our own list". T1 has not changed |
| X12 | The download stops half way | Nothing is held. The maintainer sees the reason |
| X13 | A person who is not a maintainer runs the sync | Refused, and the attempt is logged (FC-11) |

**Location test (US-17).** First-setting filters. O1 to O7 use "Use my location". O8 and O9 choose a test place by name.

| Case | Search point | Radius | Expected |
|---|---|---|---|
| O1 | Latitude 0.3000, in Test Highway | 25 km | T5 (11.1 km), T9 (13.3 km), T4 (23.9 km), with the AC-96 message |
| O2 | Latitude 0.6000, in no area | 25 km | T9 (20.0 km), with the AC-101 message |
| O3 | Latitude 0.6000, in no area | 10 km | No stations. AC-101 message and the FC-3 offer of a wider radius |
| O4 | Latitude -1.0000, in Test Town | 50 km | No stations. AC-102 message. The button opens Test State's page |
| O5 | Latitude 3.0000, outside the state | 50 km | No stations. AC-103 message naming "parts of Test State" |
| O6 | Latitude 0.8500, outside the state | 50 km | T9 (47.8 km), with the AC-101 message |
| O7 | Latitude 0.0000, in Test City | 10 km | Results as above and no coverage message |
| O8 | Place "Test Village", in no area | 25 km | T9 (20.0 km), with "Test Village is outside the areas we cover. Only chargers in those areas are listed". "You are outside" and "near you" appear nowhere |
| O9 | Place "Test Town" | 50 km | No stations. "We do not cover Test Town yet. There may be chargers there that we do not list". The button opens Test State's page. "Near you" appears nowhere |

O2, O3 and O6 read "You are outside the areas we cover", and O4 reads "There may be chargers near you that we do not list".

**Contact and finding note test (AC-64, AC-113 to AC-118).** D4 to D8 are own-list records in Test City that are valid except as stated.

| Case | Record or action | Expected |
|---|---|---|
| D1 | Open T1 | "Check with the network before you travel", "Call N1: 1800 000 0001" and "N1 website: n1.example". Under "Finding the charger": "Basement 2, ask security" |
| D2 | Open T2 | "N2 website: n2.example" and no phone line. No "Finding the charger" heading |
| D3 | Open T7 | "We do not have live status for this station, or contact details for N3. If you have the network's app, check there before you travel" |
| D4 | Network is "Network not known" | "We do not have live status for this station, and we do not know its network, so we cannot tell you who to check with" |
| D5 | Note of exactly 120 characters | Published, with the whole note |
| D6 | Note of 121 characters | Published without the note. Named in the report |
| D7 | Note "Call the guard on 00000 00000" | Published without the note. Named in the report |
| D8 | Note "Write to guard@site.example" | Published without the note. Named in the report |
| D9 | Try to save a phone number for N3 with no source | Refused (AC-114) |
| D10 | Press the email address on T1's page | A new email to contact@evmarg.example, with T1's name and our station ID in the subject |
| D11 | Leave the contact email unset | The three places in AC-117 show "[CONTACT EMAIL NOT YET SUPPLIED]", not as a link. BR-16 is not met |

**Verification and recheck test.** Each case is an own-list record in Test City that is valid except as stated.

| Case | Record | Expected |
|---|---|---|
| V1 | No reviewer | Not published. Named in the report |
| V2 | Collector and reviewer are the same person | Not published. Named in the report |
| V3 | No confirmed date | Not published. The missing field is named |
| V4 | How checked is "By phone" | Not published |
| V5 | Power "not known" | Published. Power reads "Not known" |
| V6 | Access is "private" | Not published |
| V7 | Latitude 0.6000, inside the state but in no area | Rejected under BR-7 |
| V8 | Checked 149 days ago | Not on the recheck list |
| V9 | Checked 150 days ago | On the recheck list. No warning to drivers |
| V10 | Checked 180 days ago | No warning to drivers |
| V11 | Checked 181 days ago | Out-of-date warning shown |
| V12 | Checked 365 days ago | Visible, with the warning |
| V13 | Checked 366 days ago | Not visible |
| V14 | T1 is left out of the next import file | T1 stays visible and is listed in the report |
| V15 | Latitude 0.3000, in Test Highway, with no direction | Not published. The missing field is named |
| V16 | T1 with its CCS2 power changed to 60 kW and the same review date, in a file with one other valid new record | T1 is rejected, with its ID and the reason, and still shows 50 kW. The other record is imported |
| V17 | As V16, with a later review date for T1 | T1 shows 60 kW |
| V18 | Date checked 2019-12-31, in a file with one other valid new record | Rejected, with its ID and the reason, in the trial run too. The other record is imported |
| V19 | Date checked 2020-01-01 | Accepted. Not visible, because it was checked more than 365 days ago (BR-20) |
| V20 | Price date 2019-12-31, and in another record 2020-01-01 | The first is rejected with the reason. The second is published |
| V21 | T1's note was "Ask Test Person" and has been corrected. A maintainer removes "Test Person" from the history and the stored reports | "Test Person" is found in neither. Who, when and why are still there for each change, and the removal is recorded without the name. Anyone else is refused |

**Growth test (AC-88, AC-90, AC-104).** Add Test State 2: latitude 4.9000 to 5.3000, longitude -0.5000 to 0.5000. Its only area is Test City 2, Verified: latitude 5.0000 to 5.2000, longitude -0.0500 to 0.0500, reference point latitude 5.1000, with one station of network N1 at latitude 5.1100. A 10 km search from latitude 5.1000 returns that station only (1.1 km). A 10 km search from latitude 0.0000 returns the same as before. "Browse by state" lists both states. The home page reads "Now covering parts of Test State and parts of Test State 2" (AC-99).

**Matching test [Feed].** For this test only, add a Verified city area in its own state, latitude 0.9500 to 1.5000, longitude -0.0500 to 0.0500. S1 is a hub and S2 is a government source, both set to "Shown". All records are at longitude 0.0000 and none shares a network-issued ID.

| Case | Record A | Record B | Expected |
|---|---|---|---|
| M1 | S1, N1, latitude 1.0000, CCS2 60 kW | S2, N1, latitude 1.0002, CCS2 50 kW | One station showing 60 kW and naming both sources |
| M2 | S1, N1, latitude 1.1000, CCS2 | S2, N2, latitude 1.1002, CCS2 | Two stations, not flagged |
| M3 | S1, N1, latitude 1.2000, CCS2 | S2, N1, latitude 1.2010, CCS2 | Two stations, flagged (about 111 m apart) |
| M4 | S1, N1, latitude 1.3000, CCS2 | S1, N1, latitude 1.3002, CCS2 | Two stations, flagged (same source) |
| M5 | S1, N1, latitude 1.4000, CCS2 | S2, no network, latitude 1.4002, CCS2 | Two stations, flagged. B reads "Network not known" |

**Live status test.** Each case is an Operational station with four CCS2 charging points. L4 applies at launch. The others are [Feed].

| Case | Supplied status | Last confirmed | Expected on the details page |
|---|---|---|---|
| L1 | 2 free, 2 in use | 3 minutes ago | "2 of 4 free", "Updated 3 minutes ago" |
| L2 | 1 free, 2 in use, 1 unknown | 3 minutes ago | "1 of 4 free" |
| L3 | 4 free | 20 minutes ago | No count. Out-of-date message (AC-63) |
| L4 | Never supplied | Never | No count. No-live-status message (AC-64) |
| L5 | 4 free, unchanged for 5 hours | 2 minutes ago | "4 of 4 free", "Updated 2 minutes ago" |

## 12. What could not be verified

- The number of public **car** charging stations in Gujarat, in any of its cities, or on any highway. No official city count of any kind was found.
- The number of electric **cars** in any Gujarat city, or on the road in the state. The state's new car registrations come from two websites that read the national register, not from the register itself.
- Car traffic on any Gujarat highway, and whether NE-1 has any working car charger along it.
- Whether the 67 Open Charge Map records for Gujarat are right, including the 34 "MobiLane" records created on one day. None was visited, and each count in section 8.3 was made once.
- Whether the listing used to size the work is accurate. It is a competitor's, and it misses stations.
- The effort for each city station and highway trip. All are assumptions.
- Whether site owners will allow visits and photos.
- Whether any hub, network or government body will give free access to a find-only app.
- Whether the Ministry of Power's public charger list can be reused, and whether EV Yatra has a working open API. Its site did not open.
- Whether another driver app can join Unified Bharat e-Charge.
- Reuse terms of the HPCL, Vadodara and Surat lists.
- The true number of public stations in India. Published figures conflict.
- The connector grouping in BR-15. It relies on conflicting articles. A charging specialist must check it before station collection starts.
- How many chargers in Gujarat have a customer phone number or website printed on them.
- The legal points in section 7, which rely on summaries.
- The cost of map, place search and hosting.
- Whether the name "EVMarg" is free to use.

## 13. Change history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-23 | First draft from the one-line brief |
| 0.2 | 2026-12-23 | Recorded the client's decisions. Closed Q-1, Q-3, Q-4, Q-5 and Q-6, and narrowed Q-12 and Q-14. Added features for many networks, combining sources, live availability and car suitability. Focused data research on India. Changed log retention from 30 to 180 days |
| 0.3 | 2026-12-23 | Client chose free data and one city. Launch data is now our own verified list. Added city shortlist, fieldwork method, effort, recheck rules and out-of-city messages. Removed the paid-agreement plan and the all-India launch threshold. Marked multi-source and live-count items [Feed]. Closed Q-2, narrowed Q-17, added Q-19 and Q-20. Rewrote section 8 |
| 0.4 | 2026-12-23 | Client chose a state-wise finder with Gujarat first. Added browsing by state and area, coverage status, highway stretches and messages for uncovered places. Replaced the city shortlist and the Hyderabad recommendation with Gujarat evidence, a starting area, new targets and effort. Used the completed data check. Closed Q-19, added Q-21 to Q-24 |
| 1.0, for approval | 2026-12-23 | Recorded the client's agreement to the starting area, staged launch, first highway and launch targets. Closed Q-21 and Q-22 and narrowed Q-16. Added the Open Charge Map counts and proposed use, the approval section, and rules for unchecked records. Consistency pass over the whole document |
| 1.1 | 2026-12-23 | Five fixes agreed by the client after 1.0 was approved: connector table check due before station collection, network contact shown to drivers, finding notes shown to drivers, contact email address, and corrected wording for a searched place. Details we chose are proposed defaults under Q-15. Added Q-27. The status line now points to the approval tool |
| 1.2 | 2026-12-29 | Recorded the client's decisions of 2026-12-25 (changed facts need a new review date, personal text can be removed from the history, no check or price date before 2020-01-01) and of 2026-12-29 (Open Charge Map sync for Gujarat as a private visit list). Narrowed Q-25. Added the December counts to section 8.3. Proposed a rule on the type of an area (Q-28). Details we chose are proposed defaults under Q-29 |

**Retired IDs**

| ID | Replaced by | Reason |
|---|---|---|
| AC-6 | AC-72 | Places are limited to the covered area |
| AC-19 | AC-61 | Network added |
| AC-25, AC-26 | AC-62 to AC-65 | They banned live availability, which is now included where supplied |
| AC-29 | AC-71 | There is no daily outside import at launch |
| AC-33 | AC-85, AC-87 | Our own list is corrected by a reviewed import, and hiding is separate |
| AC-38 | AC-68 | Test size raised in 0.2 |
| AC-68 | AC-92 | Test size lowered from 100,000 stations, because the first release is small |
| AC-72 | AC-105 | Places anywhere in a covered state are offered |
| AC-73 | AC-99 | The home page names a state and its areas, not one city |
| AC-74, AC-75 | AC-102, AC-103 | Uncovered parts of the state and other states get different messages. The button opens the state's page |
| AC-76 | AC-101 | Several areas instead of one city |
| AC-89 | AC-104 | Two states instead of two cities |
| BR-8 | BR-12 | Several sources need automatic matching |
| SM-4, SM-5 | SM-7, SM-9, SM-11, SM-12 | They measured all-India coverage |
| SM-8 | SM-11, SM-12 | Separate targets for a city and a highway |
| AS-2 | None | Confirmed by the client: no contacts |
| AS-6 | FC-18 | Launch no longer depends on an outside supplier |

**New in 0.2:** US-12 to US-15, AC-47 to AC-70, BR-12 to BR-17, FC-13 to FC-15, SM-4 to SM-6, AS-6, Q-16 to Q-18.

**New in 0.3:** US-16 to US-18, AC-71 to AC-92, BR-18 to BR-20, FC-16 to FC-18, SM-7 to SM-10, AS-7 to AS-9, Q-19, Q-20.

**New in 0.4:** US-19, US-20, AC-93 to AC-109, BR-21, SM-11, SM-12, AS-10, Q-21 to Q-24.

**New in 1.0:** AC-110 to AC-112, BR-22, Q-25, Q-26. No ID was retired in 1.0. Q-21 and Q-22 are closed.

**New in 1.1:** US-21, AC-113 to AC-119, BR-23, BR-24, Q-27. No ID was retired in 1.1.

**New in 1.2:** US-22, AC-120 to AC-132, BR-25, AS-11, Q-28, Q-29. No ID was retired in 1.2.

**Same ID, wording changed in 0.2:** AC-2, AC-6, AC-17, AC-18, AC-21, AC-29, AC-31, AC-35, AC-41, AC-45, AC-46, BR-3 to BR-7, BR-9 to BR-11, FC-2, FC-3, FC-5, FC-8, FC-9, SM-2, SM-3.

**Same ID, wording changed in 0.3:** AC-20, AC-21, AC-24, AC-31, AC-34, AC-35, AC-46, AC-47, AC-48, AC-54, AC-55, AC-64, BR-2 to BR-7, BR-10, BR-13 to BR-16, FC-2 to FC-5, FC-8, FC-9, FC-11, FC-14, SM-1, SM-2, AS-4, Q-1, Q-2, Q-7, Q-9 to Q-18.

**Same ID, wording changed in 0.4:** US-17, US-18, AC-2, AC-7, AC-41, AC-43, AC-46, AC-54, AC-55, AC-77, AC-80, AC-83, AC-88, AC-91, BR-1, BR-5, BR-7, BR-10, BR-16, BR-18, BR-19, FC-1 to FC-4, FC-7, FC-10, FC-17, SM-2, SM-7, SM-9, AS-7, Q-1, Q-9, Q-12 to Q-14, Q-16, Q-20.

**Same ID, wording changed in 1.0:** US-20, AC-9, AC-17, AC-21, AC-24, AC-36, AC-39, AC-46, AC-54, AC-67, AC-77, AC-78, AC-91, AC-94, AC-96, AC-97, AC-99, AC-103, AC-108, BR-5, BR-7, BR-10, BR-20, BR-21, FC-12, SM-3, SM-7, AS-5, Q-7, Q-15, Q-16, Q-20.

**Same ID, wording changed in 1.1:** AC-64, AC-101, AC-102, BR-15, BR-16, BR-17, BR-20, FC-2, FC-14, FC-18, Q-10, Q-15.

**Same ID, wording changed in 1.2:** AC-32, AC-35, AC-108, AC-110 (mark only), BR-7, BR-18, BR-19, BR-21, BR-22, BR-23, Q-25.

**Marked [Feed] in 0.3:** AC-34, AC-56, AC-58 to AC-60, AC-62, AC-63, AC-65, BR-12, BR-13, FC-9, FC-13, FC-15.
