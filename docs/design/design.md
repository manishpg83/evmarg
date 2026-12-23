# EVMarg: Design

- **Based on:** `docs/requirements/requirements.md` v1.1, and the client's logo files in `brand/`
- **Start here:** open `mockups/overview.html` in a browser. It links to every state and shows the four main-path screens at 360 x 740.
- **Status:** mockups for review. The first version was viewed in Chrome at 360 and 1,280 px. The two revisions since (lime colour and shorter results page, then logo and v1.1 fixes) have not been opened in a browser. Nothing has been scanned for accessibility or tested on a phone (see section 10).

## 1. The main path

1. Home: press **Use my location** (the browser asks for permission).
2. Results: read the nearest stations, with the network, connectors, power and distance on each.
3. Press **Directions** on the station.

That is two presses plus the permission prompt, with no sign-in. A driver who wants to know more opens the station page, which has the same button near the top. Typing a place or browsing by state joins the path at step 2.

```mermaid
flowchart LR
  Home -->|Use my location| Results
  Home -->|Choose a place| Results
  Home -->|Browse by state| States --> State[State page] -->|Choose an area| Results
  Results -->|Directions| MapApp[Driver's map app]
  Results --> Station -->|Directions| MapApp
  Results -->|Place not covered| Uncovered[Coverage message] --> State
  Station -->|Back, filters kept| Results
  Station -->|Call or website| Network[The network]
  Station -->|Report a mistake| Email[New email]
```

Every page links to About the data, Networks we cover, Browse by state and Privacy. The logo in the header links to Home.

## 2. Screens

Paths are inside `docs/design/mockups/`. Add the state name to open it directly, for example `results.html#nocover`. On Home, Results and Station, `?clean` before the `#` hides the mockup bar.

| Screen | File | States shown | Criteria and failure cases |
|---|---|---|---|
| Home | `home.html` | Default, Gujarat wording, two states, finding location, location refused, location not found, suggestions, place not recognised, place search down, offline, Hindi length test | AC-1, 8, 39, 70, 77, 99, 104, 105, 119. FC-1, 4, 5, 7 |
| Results after Use my location | `results.html` | `near`, `partly`, `outside`, `outside-empty`, `nocover`, `otherstate`, `unchecked`, `loading`, `empty`, `empty50`, `offline`, `mapdown`, `limit`, `error`. Add `/map` or `/filters` to open those views | AC-2 to 5, 9 to 18, 23, 24, 27, 45, 47 to 53, 55, 57, 64, 69, 100 to 103, 106, 111, 119. FC-2, 3, 5, 6, 12 |
| Results after choosing a place | `results.html` | `place`, `place-loading`, `place-outside`, `place-outside-empty`, `place-nocover`, `long` | AC-7, 101, 102, 119. FC-2, 3 |
| Results for an area | `results.html` | `city`, `hwy`, `town`, `rest`, `area-loading`, `badaddress` | AC-9 to 18, 95 to 98, 119. FC-3, 10 |
| Station | `station.html` | T1, contact email not supplied, 120-character note, T2, T3, T5, T7, T8, T9, D4 network not known, T4 unchecked, loading, offline, not listed, error | AC-20 to 24, 27, 28, 48, 49, 51, 52, 61, 64, 79, 106, 111, 113, 115, 117, 118. BR-5. FC-5 |
| Browse by state, and state page | `browse.html` | One state, two states, Test State, Gujarat layout, loading, unknown state, error | AC-93, 94, 98, 104. FC-10 |
| Networks we cover | `networks.html` | Default, loading, error | AC-54, 55 |
| About the data | `about-data.html` | Contact email set, `noemail` | AC-45, 46, 117, 118 |
| Privacy | `privacy.html` | Contact email set, `noemail`. Draft text | AC-46, 117, 118 |

**No permission.** Drivers never sign in, so the only permission they can meet is device location (FC-1). A station that is not visible shows only "This station is not listed" (BR-5). The maintainer has no screens (Q-11), so FC-11 has no page.

**Test data.** Contacts are the invented ones in requirements section 11. In the mockups, the call, website and email links on the station page show a message instead of calling or opening. "Test City" as a searched place is our addition, because the requirements list no test place inside a covered area.

## 3. Logo

The client supplied `brand/logo.svg` (light backgrounds), `brand/logo-dark.svg` (dark backgrounds) and `brand/icon.svg` (the pin). They are the originals and must not be edited.

**Header, every page.** The pin artwork, unchanged, 40 px high, with "EVMarg" beside it in the app's own font: "EV" in lime and "Marg" in white, as in the dark logo. It is one link to Home, at least 48 px high, with the accessible name "EVMarg". The header is still 56 px high, so no page got longer.

- **Why not the whole file:** its lettering is live Arial text, so it changes on devices without Arial. **If the client supplies a version with outlined lettering and no tagline, it should replace this.**
- **Tagline:** "FIND. CHARGE. DRIVE." is left out of the header, where it would be about 3 to 4 px high. Use the full logo only at 520 px wide or more, where the tagline reaches 14 px. No product screen needs it. It is shown in `overview.html`.
- **Which version:** dark on the header colour, light on white. Leave clear space around it of at least a quarter of the pin's height.
- **Never** stretch, recolour, outline, rotate or animate it.
- **Never use the pin as a station marker, a "you are here" marker or a loading symbol.** A lime pin on a map would read as "free now". Markers stay white boxes with the network name.

**Browser tab.** Use `brand/icon.svg` as supplied, plus a PNG or ICO at 16, 32 and 48 px for browsers that do not show SVG tab icons. Centre the pin in the square with clear space at the sides. Do not stretch it: its box is 144 x 150. The mockups carry the same artwork inside each page, so nothing can go missing. On a light tab the lime edge is faint (1.3:1) and mainly the dark bolt shows. If that looks weak, use the square phone icon there too.

**Phone icon.** Shown in `overview.html`. It is not a supplied file, so the client should confirm it.

| Item | Specification |
|---|---|
| Canvas | 512 x 512 square, filled to the edges with the header colour #1B2429. No transparency and no rounded corners, because phones cut the shape themselves |
| Pin | Original artwork, scaled evenly by 2.3 and centred by its visible outline: 262 x 306 px |
| Padding | 103 px top and bottom (20%), 125 px left and right (24%). This stays inside the central circle, 80% of the width, that Android keeps |
| Position in SVG | `transform="translate(90.4 75.45) scale(2.3)"` on the two paths of `brand/icon.svg` |
| Sizes to export as PNG | 512 and 192 for the web app manifest, marked both `any` and `maskable`. 180 for the iPhone home screen |
| Text | None |

## 4. Decisions

1. **The list comes first on a phone.** It answers "which one, how far, what plug" at once, and works by keyboard and without a map. Map is one press away. From 960 px, both are side by side.
2. **Directions is on every list card,** not only the station page. Warnings and the direction of travel sit above it.
3. **The network has its own line, in bold text,** on each card, pop-up and station page. Map markers carry the network name and power, not a coloured pin. Long names are shortened on the marker and shown in full in the pop-up.
4. **Network and Connector have their own buttons** above the results, showing the current choice. Both open one filter panel with every filter in it. On a phone the controls take two rows: Radius, Network and Connector, then List or Map and All filters.
5. **Status never looks like "free".** It reads "Operational at last check. No live status" with a neutral icon. Lime is close to green, so it is kept for the brand and actions. Directions on the station page is lime for every station, also when out of service, so that the colour never tracks status.
6. **What is left out is stated,** after the third station, or below the map in map view on a phone. Coverage messages stay above the list, because they change how a driver reads it. Results say how many stations were left out as two- and three-wheeler only, out of service, or of unknown power. The out-of-service count is an addition: without it, Test City says 5 stations on the state page and 4 in the results, with no reason given.
7. **Coverage has three sizes.** On the home page it sits under the search. In results it is one message, only when the requirements call for it. It replaces the results only when nothing can be shown.
8. **Outside sources are off in the default results,** as at launch (BR-22), so T4 is absent. The `unchecked` and T4 states show the wording if that ever changes.
9. **The distance looks like an Indian kilometre stone** with a dark, neutral cap. A lime cap beside each station could pass for an availability light, above all on one that is out of service. The rest stays plain so that it reads well in sunlight.
10. **"Distance is straight line" appears once per list,** above the first station, with "from [reference point]" when browsing an area. BR-1 asks for the label but not for it on every card. If the client reads BR-1 as every card, it goes back.
11. **The first station fits on the first phone screen.** By calculation at 360 x 740, not measurement, the first card with its Directions button ends at about 490 to 515 px in the default list, and 580 to 660 px with a coverage or offline message. A place name that takes the heading to two lines adds about 25 px. Long names can push it past 740 px: a three-line title, plus a two-line station name and a long network name.
12. **The map fills the rest of the phone screen,** about 480 of 740 px by calculation, and is never shorter than 420 px. With a coverage or offline message above it, its lower edge falls just below the first screen.
13. **Browse by state is in the header on every page.** On Home it is not repeated under the search. Messages that must offer it (FC-1, 4, 7) still link to it.
14. **"Finding the charger" sits directly under Directions** on the station page, in its own box. The driver needs it on arrival, and it does not push the button down. With no note, nothing is shown.
15. **Directions is the only filled button on the station page.** The network's phone number and website are underlined links in the Station status box, straight after "Check with the network before you travel". Each has a Copy button.
16. **The contact email is the last line of the station page.** It matters after a visit, not while choosing.
17. **Wording follows how the driver searched.** "Near you" and "you are" only after Use my location. A chosen place or area is named instead, in headings, loading text and messages. An incomplete place name is not searched: the driver chooses from the suggestions, because the page then names that choice.

## 5. Behaviour the mockups cannot fully show

- **Location:** ask only on the button press. After refusal, move the cursor to the place field. Some phones will not open the keyboard without a press, so the message must stand on its own.
- **Place suggestions:** plain links under the field, reached with Tab. The number found is announced.
- **Filters:** results update behind the panel as choices change. Wait briefly before asking the server, because each change counts towards FC-12. "Clear filters" resets every filter but not the radius.
- **Going back** restores the filters, radius, list position and List or Map view.
- **Web addresses:** state, area and station pages have their own. Never put a driver's coordinates in one, because they must not reach the logs.
- **Map:** do not trap scrolling on a phone. Provide zoom and pan buttons, so that dragging is never the only way (WCAG 2.5.7). Pressing a group zooms in, or lists its stations as in the mockup when they cannot be separated.
- **Location or search loading:** keep the page usable. A driver can still type a place while location is being found.
- **Finding note:** output as plain text, never as HTML or as links.
- **Contact email:** one setting feeds all three places (AC-118). With no address set, show the placeholder as plain text, not a link. The new email's subject is the station name and our station ID, for example "Test station T1 (station ID T1)".

## 6. Components and tokens

`tokens.css` is the source of truth. Mockups hold an inline copy so that each opens alone.

| Part | Rule |
|---|---|
| Main button | Lime with ink text and a 2 px ink border. One per view, except that list cards use the outlined button |
| Links and selected filters | Blue. Links are underlined. Selected filters also show the choice in words |
| Map markers | White with ink text and border. Groups are ink. The selected one is blue with a double ring. Never lime, and never the logo's pin |
| Messages | Icon, tinted background, border and text: blue for information, amber for warning, red for out of service or failure |
| Coverage labels | Icon plus words: tick in circle, part-filled circle, dashed circle |
| Focus | 3 px ring, blue on light and lime on the dark header |
| Targets | 48 px for main controls and the logo, 44 px for filter options, call, website and Copy. Text links in sentences are exempt under WCAG 2.5.8 |
| Motion | Only the loading pulse, and it stops under reduced motion |

**Brand colour.** The client's lime is #B6F542, the same in the logo files. The lighter hover shade is ours. The logo's dark #111827 belongs to the artwork only. The interface keeps its own ink, #1B2429.

- **Used for:** the logo, main buttons, the focus ring on the dark header and home panel, and the dashed line on the home page.
- **Never used for:** station status, coverage status, distance, map markers, or text, icons and thin lines on a light background.

**Contrast, calculated from the WCAG formula, not scanned**

| Pair | Ratio |
|---|---|
| Ink on lime button, and lime on the dark header, including "EV" and the pin's edge | 12.1:1 |
| White "Marg" on the dark header | 15.8:1 |
| The logo's bolt on its lime pin | 13.6:1 |
| Ink on lime when hovered | 13.1:1 |
| Lime on white, and on the page background | 1.3:1 and 1.1:1, so the ink border marks the button edge |
| Ink border on white, and on the page background | 15.8:1 and 13.9:1 |
| Secondary text on white, and on the page background | 7.0:1 and 6.2:1 |
| Link blue on white, page and selected filter | 8.3:1, 7.3:1 and 7.1:1 |
| Warning text on its tint, white and page | 7.5:1, 8.3:1 and 7.3:1 |
| Error text on its tint, and on white | 6.3:1 and 7.4:1 |
| Input border on white | 4.3:1 (3:1 needed) |

Warnings are dark brown on pale amber and errors dark red on pale red, each with an icon and words, so neither relies on being told apart from lime.

## 7. Languages

- System fonts only, naming each platform's Devanagari font. Line height rises to 1.7 for Hindi.
- Buttons grow in height and wrap. No fixed-height labels, capitals-only text or letter spacing.
- Whole sentences are translation strings, with [State], [Area], [Place], [Network] and numbers as slots. Never join sentence parts, because Hindi word order differs. "Near you" and "near [Place]" are separate strings.
- "EVMarg" is not translated. Finding notes stay in English (BR-23), so mark them as English for screen readers when the page is in Hindi.
- The Hindi on the home mockup only tests length. A native speaker has not checked it.

## 8. Every launch criterion

**With a visible effect**

| Criteria | Where |
|---|---|
| AC-1, 8, 39, 99, 105 | Home |
| AC-2, 3, 4, 5, 7, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 47, 50, 53, 57, 69, 95, 96, 97, 100, 101, 102, 103 | Results |
| AC-119 | Home and Results |
| AC-23, 24, 27, 48, 49, 51, 52, 64, 106, 111 | Results and Station |
| AC-20, 21, 22, 28, 61, 79, 113, 115 | Station |
| AC-117, 118 | Station, About the data, Privacy |
| AC-93, 94 | Browse by state |
| AC-98 | State page and area results |
| AC-104 | Home, Browse by state. The two-state form of AC-103 has wording only: see below |
| AC-54 | Networks we cover |
| AC-55 | Results link to it. All pages avoid claiming completeness |
| AC-45 | Results map corner, Station source, About the data |
| AC-46 | About the data, Privacy, footer of every page |
| AC-40, 42, 43, 70, 77 | Every page |

Two-state form of AC-103: "We do not cover this state yet. We currently cover parts of Test State and parts of Test State 2". "See covered areas" then opens Browse by state.

**No screen of their own, but they change what drivers see**

| Criteria | What changes |
|---|---|
| AC-67, 85, 86, 87, 107, 109, 110 | Which stations, areas, networks and numbers appear |
| AC-78, 81, 82 | A record that fails does not appear |
| AC-84 | No page shows or links to an evidence photo |
| AC-88 | More states and areas appear in the same layouts |
| AC-114 | Which of the three AC-64 forms a station shows |
| AC-116 | A station whose note breaks the rules appears without it |

**No visible effect for drivers**

| Criteria | Why |
|---|---|
| AC-30, 31, 32, 35, 71 | Import and audit |
| AC-36, 37, 66, 91 | Daily totals |
| AC-41, 44, 92 | Browser support, translation files and server speed |
| AC-80, 83 | Collection sheet and recheck list |
| AC-90, 108, 112 | Data design and maintainer refusals |

BR-15 changed a deadline only, so no screen changed.

**[Feed], not designed for launch:** AC-34, 56, 58, 59, 60, 62, 63, 65. Live counts (AC-62, 63) would later replace "No live status" on the card and sit in the Station status box. Several sources (AC-58) would extend the Source row.

## 9. Gaps in the requirements

**Closed by v1.1**

| Gap | Closed by |
|---|---|
| Approval status in the file header | The header now points to the approval tool |
| Connector table check due before design ends | BR-15: due before station collection starts |
| "Check with the network" with no contact | AC-64, 113, 114, BR-17 |
| Whether drivers see finding notes | AC-115, 116, BR-23 |
| "You are" and "near you" for a typed place | AC-101, 102, 119 |
| No way to contact the owner | AC-117, 118, BR-24. The address itself is open (Q-27) |

**Still open.** Each line says what the design does meanwhile.

| # | Gap | Design does |
|---|---|---|
| 1 | The number of charging points is collected, but no criterion says whether drivers see it | Does not show it |
| 2 | A 50 km search from inside a Verified area can reach far into uncovered land, yet AC-100 says to show no message | Shows "Not every charger is listed" on all results |
| 3 | A place in an uncovered state is never offered (AC-105), so FC-4 says "We could not find that place in [State]". FC-4 also does not say which state to name when two are covered | Uses the wording as written |
| 4 | "Clear filters" does not say whether the radius or out-of-service setting resets | Resets all filters, keeps the radius |

## 10. Checks still to do

- Open each mockup in the browsers of AC-41, at 360 and 1,280 px, and with 200% text size. Look first at the header, the new place states and the station page.
- Check the tab icon on light and dark browser themes, and the phone icon on a real Android phone and iPhone.
- Run an accessibility scan (AC-42), a keyboard pass and a screen reader pass. Contrast was calculated, not scanned.
- Measure the first-screen heights in section 4 at 360 x 740, with `results.html?clean#near`, `results.html?clean#place-outside` and `results.html?clean#near/map`.
- On real phones, check that a phone number starts a call, and that the number, website and email can be selected and copied.
- Ask a few drivers whether anything lime, including the logo's pin, reads as "free now".
- Try the results screen in sunlight on a mid-range phone, with drivers who do not know the product.
- Try the longest real network, station, place and area names.

## 11. What a human must supply

- **The real contact email address, and who reads it** (Q-27). It blocks the public launch.
- A logo version with outlined lettering, ideally one without the tagline. Until then the header sets the name in the app's font.
- Confirmation of the phone icon in section 3, and that the name "EVMarg" is free to use. No photo or illustration is needed.
- Map and place search supplier, with its credit and licence link (Q-13, after Q-7).
- Legal name of the owner.
- Reviewed privacy text and Open Charge Map credit wording.
- The connector table check in BR-15, before station collection starts.
- Hindi text checked by a native speaker, for the release after launch.
- Written permission before any network logo is used. The design needs none.
