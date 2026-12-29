// Made by "npm run contract:types" from api-contract.yaml. Do not edit.

export interface paths {
    "/site": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Covered states and areas, contact address and map settings
         * @description Used by the home page (AC-99, AC-104), Browse by state (AC-93) and every page that shows the contact
         *     address (AC-117). Load it once per visit. Until one area is covered, `states` is an empty array and
         *     the client says "Other states are not covered yet" without a list.
         */
        get: operations["getSite"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/states/{state}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * One covered state with every area held for it
         * @description AC-94. The client groups areas under Cities and Highways and adds the last line "Rest of [State]"
         *     itself, always as Not yet covered, linking to area `rest`.
         */
        get: operations["getState"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/filters": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Choices for the filter panel
         * @description AC-48, AC-53, BR-3. Built from all visible stations, not from the current results. The choices for
         *     minimum power (7, 22, 50, 100) and radius (5, 10, 25, 50) are fixed and are not returned.
         */
        get: operations["getFilters"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/searches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Find stations near a point or place, or in an area
         * @description The only search endpoint. It serves Use my location, a chosen place, and browsing an area.
         *     It stores nothing except daily totals (AC-36, AC-37).
         *
         *     **1. Which stations are candidates.** Visible stations (BR-5) that are
         *     - `device` and `place`: at an unrounded haversine distance of `radiusKm` or less, Earth radius 6371 km,
         *       from any area (AC-2, BR-1);
         *     - `area`: in that area. No radius applies (AC-95).
         *
         *     **2. Coverage** is decided before filters and does not depend on `radiusKm` or filters.
         *
         *     | Condition, first match wins | `coverage.case` | Stations returned |
         *     |---|---|---|
         *     | `area`: slug `rest` | `rest_of_state` | None |
         *     | `area`: status Not yet covered | `area_not_covered` | None |
         *     | `area`: Partly covered | `partly_covered` | Yes |
         *     | `area`: Verified | `none` | Yes |
         *     | Point in a Verified area | `none` | Yes |
         *     | Point in a Partly covered area | `partly_covered` | Yes |
         *     | A visible station, ignoring filters, within 50 km | `outside_areas` | Yes, by radius |
         *     | Point in a state with a covered area | `state_part_not_covered` | None |
         *     | Otherwise | `state_not_covered` | None |
         *
         *     A point on a boundary is inside. In overlaps a covered city area wins, then a covered highway, then any other (BR-19).
         *
         *     **3. Filters.** Each candidate is handled once, in this order:
         *     1. If `networks` is not empty and its network is not chosen, drop it.
         *     2. Keep only connectors of a chosen type (all, if none is chosen). If none is left, drop it.
         *     3. If `minPowerKw` is set and no kept connector has a known power at or above it: if a kept connector has
         *        unknown power, mark the station "unknown power". Otherwise drop it. Type and power are therefore met by
         *        the same connector (AC-15).
         *     4. If it is light vehicle only and `includeLightVehicle` is false, count it in `omitted.lightVehicleOnly`.
         *     5. Else, if it is Out of service and `hideOutOfService` is true, count it in `omitted.outOfService`.
         *     6. Else, if marked "unknown power", count it in `omitted.unknownPower`.
         *     7. Else, return it.
         *
         *     So a station is counted in at most one omitted number, as in the approved mockup.
         *
         *     **4. Order.** Unrounded distance, then name A to Z, then ID. Payment never affects it (BR-11).
         *
         *     **5. Totals.** With `intent: new` the server adds one to the day's totals. With `refine` it adds nothing.
         *     Send `new` once for each press of Use my location, chosen place, or area opened, and `refine` for a changed
         *     filter or radius, a reload, Try again after an answer was received, or going back.
         */
        post: operations["search"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/places/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Up to 5 places in covered states that match typed text
         * @description AC-105. Our own place list, so no other company receives the text. Nothing is stored or logged.
         *     Send after 3 or more characters, 250 ms after the last key press, and cancel an older request.
         *     Matching ignores case, accents, spaces and hyphens. Order: exact name, name starts with the text, a
         *     later word starts with it, alternative spelling, near match. Within each, larger places come first, then A to Z.
         *     An empty array means no match (FC-4).
         */
        post: operations["searchPlaces"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/stations/{stationId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Station details
         * @description AC-20 to AC-24, AC-61, AC-64, AC-79, AC-106, AC-111, AC-115. Opening the page also sends a `station_opened` event.
         */
        get: operations["getStation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/networks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Networks we cover
         * @description AC-54. Counts follow BR-21: visible own-list stations that are not light vehicle only, including out of
         *     service. Networks with a count of 0 and "Network not known" are left out.
         */
        get: operations["getNetworks"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/about-data": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Sources, credits and the date the station list was last updated
         * @description AC-46. The explanations on the page are client text. Open Charge Map is in `sources`, with `use` `leads`,
         *     only while we hold a record of it (AC-130). Its records are in no other answer of this API (AC-131).
         */
        get: operations["getAboutData"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Add one to a daily total
         * @description AC-36. Send `station_opened` once when a details page has loaded, and `directions_pressed` on each press.
         *     Use `fetch` with `keepalive: true`, do not wait for the answer, and never show an error or delay Directions.
         *     It carries no station, place or device information, by design (AC-37). Any other field is refused.
         */
        post: operations["recordEvent"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * For monitoring. Checks that the API can read the database
         * @description Sends `Cache-Control no-store`. Gives no version or internal detail.
         */
        get: operations["getHealth"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        Error: {
            error: {
                /**
                 * @description Treat an unknown code by its HTTP status. `route_not_found` (404) and `method_not_allowed` (405, with
                 *     an `Allow` header) can come from any path that this file does not define.
                 * @enum {string}
                 */
                code: "invalid_request" | "state_not_found" | "area_not_found" | "place_not_found" | "station_not_listed" | "route_not_found" | "method_not_allowed" | "body_too_large" | "unsupported_media_type" | "rate_limited" | "internal_error" | "place_search_unavailable" | "service_unavailable";
                message: string;
                fields: {
                    /** @example origin.lat */
                    path: string;
                    /** @description Never repeats the value that was sent. */
                    problem: string;
                }[];
                requestId: string;
            };
        };
        Slug: string;
        /** Format: date */
        Date: string;
        Lat: number;
        Lon: number;
        /** @enum {string} */
        AreaType: "city" | "highway";
        /** @enum {string} */
        AreaStatus: "verified" | "partly_covered" | "not_covered";
        /**
         * @description BR-4, as of the last check. It is not live availability. Removed stations are never returned.
         * @enum {string}
         */
        StationStatus: "operational" | "out_of_service" | "unknown";
        /**
         * @description BR-15. `light_only` shows "Two- and three-wheelers only". `unclear` shows "May not suit cars. Check the connector".
         * @enum {string}
         */
        VehicleFit: "car" | "light_only" | "unclear";
        /**
         * @description Known at launch: CCS2, TYPE_2, CHADEMO, BHARAT_DC_001, BHARAT_AC_001, LECCS, TYPE_6, SOCKET_3_PIN, OTHER.
         *     It is data, not a fixed list. Always show the `label` that comes with it.
         */
        ConnectorCode: string;
        StateRef: {
            slug: components["schemas"]["Slug"];
            name: string;
        };
        AreaRef: {
            slug: components["schemas"]["Slug"];
            name: string;
            type: components["schemas"]["AreaType"];
            status: components["schemas"]["AreaStatus"];
        };
        NetworkRef: {
            slug: components["schemas"]["Slug"];
            name: string;
        };
        Credit: {
            text: string;
            /** Format: uri */
            url: string;
        };
        Site: {
            /** @description States with at least one covered area, A to Z. */
            states: {
                slug: components["schemas"]["Slug"];
                name: string;
                /** @description City areas A to Z, then highways A to Z. Never holds `not_covered`. */
                coveredAreas: components["schemas"]["AreaRef"][];
            }[];
            /**
             * Format: email
             * @description Null means not supplied. Show "[CONTACT EMAIL NOT YET SUPPLIED]" as text, not a link (AC-118).
             */
            contactEmail: string | null;
            /** @description Null means the map is switched off, for example at a traffic limit. Show the FC-6 message. Do the same if the file cannot be loaded. */
            map: {
                /** @description PMTiles file on our own server, read with HTTP range requests. */
                tilesUrl: string;
                minZoom: number;
                maxZoom: number;
                /** @description West, south, east, north. The map cannot be moved outside it. */
                bounds: number[];
                /** @description Always visible on the map, not behind a button (AC-45). */
                credits: components["schemas"]["Credit"][];
            } | null;
        };
        StateDetail: {
            slug: components["schemas"]["Slug"];
            name: string;
            /** @description Every area held. City areas A to Z, then highways A to Z. */
            areas: {
                slug: components["schemas"]["Slug"];
                name: string;
                type: components["schemas"]["AreaType"];
                status: components["schemas"]["AreaStatus"];
                /**
                 * Format: date
                 * @description Set only when status is `verified`.
                 */
                verifiedOn: string | null;
                /** @description BR-21. Null when `not_covered`. */
                stationCount: number | null;
                /** @description BR-21. Null when `not_covered`. */
                networkCount: number | null;
            }[];
        };
        Filters: {
            /** @description A to Z. */
            networks: components["schemas"]["NetworkRef"][];
            /** @description If true, add "Network not known" last. Its filter value is `unknown`. */
            hasUnknownNetwork: boolean;
            /** @description A to Z by label, with OTHER last. */
            connectorTypes: {
                code: components["schemas"]["ConnectorCode"];
                label: string;
                /** @enum {string} */
                vehicleGroup: "car" | "light" | "unclear";
            }[];
            /** @description If false, do not show the two- and three-wheeler switch (AC-48). */
            hasLightVehicleOnlyStations: boolean;
        };
        SearchRequest: {
            /** @enum {string} */
            intent: "new" | "refine";
            origin: components["schemas"]["DeviceOrigin"] | components["schemas"]["PlaceOrigin"] | components["schemas"]["AreaOrigin"];
            /**
             * @description Required number for `device` and `place`. Must be null for `area`. Anything else is 400.
             * @enum {integer|null}
             */
            radiusKm: 5 | 10 | 25 | 50 | null;
            filters: components["schemas"]["SearchFilters"];
        };
        DeviceOrigin: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "device";
            lat: components["schemas"]["Lat"];
            lon: components["schemas"]["Lon"];
        };
        PlaceOrigin: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "place";
            placeId: components["schemas"]["PlaceId"];
        };
        AreaOrigin: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "area";
            state: components["schemas"]["Slug"];
            /** @description An area slug, or `rest` for "Rest of [State]". No real area may use `rest`. */
            area: components["schemas"]["Slug"];
        };
        /**
         * @description First setting: both arrays empty, `minPowerKw` null, `hideOutOfService` true, `includeLightVehicle` false.
         *     A well-formed code or slug that we no longer hold is not an error. It matches nothing.
         */
        SearchFilters: {
            /** @description Empty means any. */
            connectorTypes: components["schemas"]["ConnectorCode"][];
            /** @description Empty means all. `unknown` means "Network not known". No real network may use that slug. */
            networks: components["schemas"]["Slug"][];
            /** @enum {integer|null} */
            minPowerKw: 7 | 22 | 50 | 100 | null;
            hideOutOfService: boolean;
            includeLightVehicle: boolean;
        };
        SearchResult: {
            coverage: {
                /**
                 * @description | Value | Message |
                 *     |---|---|
                 *     | `none` | None (AC-100) |
                 *     | `partly_covered` | AC-96, with `area.name` |
                 *     | `outside_areas` | AC-101 |
                 *     | `state_part_not_covered` | AC-102, with `state.name`. Button to that state's page |
                 *     | `state_not_covered` | AC-103, naming every state in `GET /site`. Button to the state's page, or to Browse by state if there are several (AC-104) |
                 *     | `area_not_covered` | AC-97, with `area.name`. Covered areas come from `GET /site` |
                 *     | `rest_of_state` | AC-97, "the rest of [State]" |
                 *
                 *     The client chooses the "You are" or "[Place]" form from the origin it sent (AC-119).
                 * @enum {string}
                 */
                case: "none" | "partly_covered" | "outside_areas" | "state_part_not_covered" | "state_not_covered" | "area_not_covered" | "rest_of_state";
                /** @description The state of the point or area. Null for `state_not_covered`, and for `outside_areas` when the point is outside every covered state. */
                state: components["schemas"]["StateRef"] | null;
                /** @description Set for `none`, `partly_covered` and `area_not_covered`. Null otherwise. */
                area: components["schemas"]["AreaRef"] | null;
            };
            /**
             * @description Where distance is measured from. For `place`, the place and its name. For `area`, the reference point and its
             *     name, as in "from City centre". Null for `device`, whose position is never sent back, and for `rest`.
             */
            centre: {
                lat: components["schemas"]["Lat"];
                lon: components["schemas"]["Lon"];
                label: string;
            } | null;
            /** @description Always equals the length of `stations`. */
            total: number;
            /** @description Different networks in `stations`, without "Network not known". */
            networkCount: number;
            /** @description Show each only when it is above 0 (AC-17, AC-47). */
            omitted: {
                lightVehicleOnly: number;
                outOfService: number;
                unknownPower: number;
            };
            /** @description Every match, in order. No upper limit. */
            stations: components["schemas"]["StationSummary"][];
        };
        /** @description AC-106. Always set for a station in a highway stretch. */
        Road: {
            /** @example NH-48 */
            name: string;
            /** @enum {string} */
            direction: "towards" | "both" | "unknown";
            /** @description Set only for `towards`. Shown as "towards [place] only". */
            towards: string | null;
        };
        Confirmation: {
            /**
             * @description `in_person`: Checked in person on [date]. `operator`: Confirmed by the operator on [date]. `source`: an unchecked record, date given by its source.
             * @enum {string}
             */
            kind: "in_person" | "operator" | "source";
            /**
             * Format: date
             * @description Null only for `source`: "Date last confirmed: not known" (AC-24).
             */
            on: string | null;
        };
        /** @description AC-111. "Not checked by EVMarg. Reported by [name]". Null for every station at launch. */
        UncheckedSource: {
            name: string;
            licenceName: string;
            /** Format: uri */
            licenceUrl: string;
        };
        /**
         * @description Live availability. The launch server always sends `{state: none}`, and the launch client shows the AC-64 wording
         *     for any value it does not know. The [Feed] release may add `current` and `stale` with more fields.
         */
        Live: {
            /** @example none */
            state: string;
        };
        /** @description Everything the list card and the map pop-up show. */
        StationSummary: {
            id: string;
            name: string;
            lat: components["schemas"]["Lat"];
            lon: components["schemas"]["Lon"];
            /** @description Not rounded. The client shows one decimal place (BR-1). */
            distanceKm: number;
            /** @description Null means "Network not known" (AC-52). */
            network: components["schemas"]["NetworkRef"] | null;
            /** @description Each type once, highest known power first, then by label. */
            connectorTypes: {
                code: components["schemas"]["ConnectorCode"];
                label: string;
            }[];
            /** @description Of all the station's connectors, not only those that match the filters (BR-2). Null when none is known. */
            maxPowerKw: number | null;
            status: components["schemas"]["StationStatus"];
            vehicleFit: components["schemas"]["VehicleFit"];
            road: components["schemas"]["Road"] | null;
            confirmation: components["schemas"]["Confirmation"];
            /** @description True when the date is null or more than 180 days ago (AC-23, AC-24). */
            outOfDate: boolean;
            uncheckedSource: components["schemas"]["UncheckedSource"] | null;
            live: components["schemas"]["Live"];
        };
        StationDetail: {
            id: string;
            name: string;
            lat: components["schemas"]["Lat"];
            lon: components["schemas"]["Lon"];
            /** @description One line, with the PIN code. */
            address: string | null;
            state: components["schemas"]["StateRef"];
            area: components["schemas"]["AreaRef"];
            road: components["schemas"]["Road"] | null;
            /** @description Null means "Network not known". The AC-64 wording follows from null, and from whether `phone` or `website` is set. */
            network: {
                slug: components["schemas"]["Slug"];
                name: string;
                /**
                 * @description As printed. Always show and copy it exactly as sent. The `tel:` link is made like this:
                 *
                 *     1. Trim it. If it then holds anything but digits, spaces, `.`, `-`, `(`, `)` and one `+` at the
                 *        start, or has a line break, there is no link.
                 *     2. If it starts with `+`, take out every `(0)`, also with spaces inside the brackets. That 0 is
                 *        dialled only inside the country. Without a leading `+`, keep the 0.
                 *     3. Keep the digits, and the `+` at the start.
                 *     4. If the result starts with `+910`, take out that 0. No Indian number has a 0 after +91.
                 *     5. With fewer than 3 or more than 15 digits there is no link.
                 *
                 *     Without a link, show the number as text, with Copy.
                 *
                 *     | Printed | Link |
                 *     |---|---|
                 *     | `1800 000 0001` | `tel:18000000001` |
                 *     | `+91 (0)79 1234 5678` | `tel:+917912345678` |
                 *     | `+91 (079) 1234 5678` | `tel:+917912345678` |
                 *     | `(0)79 1234 5678` | `tel:07912345678` |
                 *     | `079-1234 5678` | `tel:07912345678` |
                 *     | `1912` | `tel:1912` |
                 *     | `1912 / 1800 000 0001` | none |
                 */
                phone: string | null;
                /**
                 * Format: uri
                 * @description Always http or https. Link to the full address. Show and copy it without the scheme. Leave out a
                 *     final `/` only when the path is just `/` and there is no query or fragment.
                 */
                website: string | null;
            } | null;
            /** @description Null when not recorded or the same as the network. Then show nothing. */
            operator: string | null;
            /** @description Highest known power first, then by label. The same type can appear twice with different powers. */
            connectors: {
                code: components["schemas"]["ConnectorCode"];
                label: string;
                powerKw: number | null;
                quantity: number | null;
            }[];
            /** @description Not shown at launch. The approved design leaves it out. */
            chargingPoints: number | null;
            status: components["schemas"]["StationStatus"];
            vehicleFit: components["schemas"]["VehicleFit"];
            /** @enum {string|null} */
            access: "open" | "customers_only" | "paid_entry" | null;
            openingHours: string | null;
            price: {
                text: string;
                seenOn: components["schemas"]["Date"];
            } | null;
            /** @description English plain text. Null means show no heading (AC-115). */
            findingNote: string | null;
            confirmation: components["schemas"]["Confirmation"];
            outOfDate: boolean;
            uncheckedSource: components["schemas"]["UncheckedSource"] | null;
            sources: {
                name: string;
                licenceName: string | null;
                /** Format: uri */
                licenceUrl: string | null;
                isOwnList: boolean;
                /** Format: date */
                updatedOn: string | null;
            }[];
            live: components["schemas"]["Live"];
        };
        /** @description Opaque. May change when the place list is refreshed. */
        PlaceId: string;
        Place: {
            id: components["schemas"]["PlaceId"];
            /** @description The [Place] in headings and messages (AC-119). */
            name: string;
            /** @description District or state. Show it when two suggestions have the same name. */
            context: string;
            /** @description False shows "Not yet covered" (AC-105). True in a Verified or Partly covered area. */
            covered: boolean;
        };
        NetworksPage: {
            /** @description Covered areas. By state A to Z, then city areas A to Z, then highways A to Z. */
            areas: (components["schemas"]["AreaRef"] & {
                state: components["schemas"]["StateRef"];
            })[];
            /** @description A to Z. */
            networks: {
                slug: components["schemas"]["Slug"];
                name: string;
                stationCount: number;
                /** @description Always false at launch. */
                hasLiveStatus: boolean;
                /** @description Only areas with a count above 0. For a covered area that is missing here, show "None listed". */
                byArea: {
                    state: components["schemas"]["Slug"];
                    area: components["schemas"]["Slug"];
                    stationCount: number;
                }[];
            }[];
        };
        AboutData: {
            /**
             * Format: date
             * @description Date of the last applied import of our own list. Null before the first.
             */
            listUpdatedOn: string | null;
            /** @description Public download of our place list under ODbL. Link to it beside the OpenStreetMap credit. */
            placeListUrl: string;
            /** @description Our own list first, then the others A to Z. */
            sources: {
                name: string;
                /**
                 * @description `leads`: say that the records are used only to choose which stations to visit, and are not shown (AC-130).
                 * @enum {string}
                 */
                use: "stations" | "leads" | "map_and_places";
                creditText: string;
                /** Format: uri */
                url: string | null;
                licenceName: string | null;
                /** Format: uri */
                licenceUrl: string | null;
            }[];
        };
    };
    responses: {
        /**
         * @description `invalid_request`: a value, field or JSON is not valid. `fields` names each one, or is empty when the JSON
         *     could not be read. Unknown body fields and query parameters are refused.
         */
        BadRequest: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "invalid_request",
                 *         "message": "Some values are not valid.",
                 *         "fields": [
                 *           {
                 *             "path": "radiusKm",
                 *             "problem": "must be 5, 10, 25 or 50"
                 *           }
                 *         ],
                 *         "requestId": "7f3a9c21"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description `body_too_large`. The body is over 8 KB. */
        TooLarge: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "body_too_large",
                 *         "message": "The request is too large.",
                 *         "fields": [],
                 *         "requestId": "7f3a9c21"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description `unsupported_media_type`. Send application/json. */
        UnsupportedMedia: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "unsupported_media_type",
                 *         "message": "Send application/json.",
                 *         "fields": [],
                 *         "requestId": "7f3a9c21"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description `rate_limited`. Keep earlier results on screen and say try again shortly (FC-12). */
        RateLimited: {
            headers: {
                "Retry-After": components["headers"]["RetryAfter"];
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "rate_limited",
                 *         "message": "Too many requests. Try again shortly.",
                 *         "fields": [],
                 *         "requestId": "7f3a9c21"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description `internal_error`. Our fault. No detail is given. */
        InternalError: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "internal_error",
                 *         "message": "Something went wrong.",
                 *         "fields": [],
                 *         "requestId": "7f3a9c21"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description `service_unavailable`. The API or database is down or restarting. Show the same page as for `internal_error`. */
        Unavailable: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "service_unavailable",
                 *         "message": "The service is unavailable.",
                 *         "fields": [],
                 *         "requestId": "7f3a9c21"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
    };
    parameters: {
        State: components["schemas"]["Slug"];
    };
    requestBodies: never;
    headers: {
        /** @description Random ID, also in our error log. It is not linked to a driver. */
        RequestId: string;
        /** @description Whole seconds to wait. */
        RetryAfter: number;
    };
    pathItems: never;
}
export type SchemaError = components['schemas']['Error'];
export type SchemaSlug = components['schemas']['Slug'];
export type SchemaDate = components['schemas']['Date'];
export type SchemaLat = components['schemas']['Lat'];
export type SchemaLon = components['schemas']['Lon'];
export type SchemaAreaType = components['schemas']['AreaType'];
export type SchemaAreaStatus = components['schemas']['AreaStatus'];
export type SchemaStationStatus = components['schemas']['StationStatus'];
export type SchemaVehicleFit = components['schemas']['VehicleFit'];
export type SchemaConnectorCode = components['schemas']['ConnectorCode'];
export type SchemaStateRef = components['schemas']['StateRef'];
export type SchemaAreaRef = components['schemas']['AreaRef'];
export type SchemaNetworkRef = components['schemas']['NetworkRef'];
export type SchemaCredit = components['schemas']['Credit'];
export type SchemaSite = components['schemas']['Site'];
export type SchemaStateDetail = components['schemas']['StateDetail'];
export type SchemaFilters = components['schemas']['Filters'];
export type SchemaSearchRequest = components['schemas']['SearchRequest'];
export type SchemaDeviceOrigin = components['schemas']['DeviceOrigin'];
export type SchemaPlaceOrigin = components['schemas']['PlaceOrigin'];
export type SchemaAreaOrigin = components['schemas']['AreaOrigin'];
export type SchemaSearchFilters = components['schemas']['SearchFilters'];
export type SchemaSearchResult = components['schemas']['SearchResult'];
export type SchemaRoad = components['schemas']['Road'];
export type SchemaConfirmation = components['schemas']['Confirmation'];
export type SchemaUncheckedSource = components['schemas']['UncheckedSource'];
export type SchemaLive = components['schemas']['Live'];
export type SchemaStationSummary = components['schemas']['StationSummary'];
export type SchemaStationDetail = components['schemas']['StationDetail'];
export type SchemaPlaceId = components['schemas']['PlaceId'];
export type SchemaPlace = components['schemas']['Place'];
export type SchemaNetworksPage = components['schemas']['NetworksPage'];
export type SchemaAboutData = components['schemas']['AboutData'];
export type ResponseBadRequest = components['responses']['BadRequest'];
export type ResponseTooLarge = components['responses']['TooLarge'];
export type ResponseUnsupportedMedia = components['responses']['UnsupportedMedia'];
export type ResponseRateLimited = components['responses']['RateLimited'];
export type ResponseInternalError = components['responses']['InternalError'];
export type ResponseUnavailable = components['responses']['Unavailable'];
export type ParameterState = components['parameters']['State'];
export type HeaderRequestId = components['headers']['RequestId'];
export type HeaderRetryAfter = components['headers']['RetryAfter'];
export type $defs = Record<string, never>;
export interface operations {
    getSite: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "states": [
                     *         {
                     *           "slug": "test-state",
                     *           "name": "Test State",
                     *           "coveredAreas": [
                     *             {
                     *               "slug": "test-city",
                     *               "name": "Test City",
                     *               "type": "city",
                     *               "status": "verified"
                     *             },
                     *             {
                     *               "slug": "test-highway",
                     *               "name": "Test Highway",
                     *               "type": "highway",
                     *               "status": "partly_covered"
                     *             }
                     *           ]
                     *         }
                     *       ],
                     *       "contactEmail": "contact@evmarg.example",
                     *       "map": {
                     *         "tilesUrl": "/tiles/region-20261222.pmtiles",
                     *         "minZoom": 7,
                     *         "maxZoom": 15,
                     *         "bounds": [
                     *           71.8,
                     *           21.4,
                     *           73.8,
                     *           23.9
                     *         ],
                     *         "credits": [
                     *           {
                     *             "text": "© OpenStreetMap contributors",
                     *             "url": "https://www.openstreetmap.org/copyright"
                     *           },
                     *           {
                     *             "text": "Protomaps",
                     *             "url": "https://protomaps.com"
                     *           }
                     *         ]
                     *       }
                     *     }
                     */
                    "application/json": components["schemas"]["Site"];
                };
            };
            400: components["responses"]["BadRequest"];
            429: components["responses"]["RateLimited"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
    getState: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                state: components["parameters"]["State"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "slug": "test-state",
                     *       "name": "Test State",
                     *       "areas": [
                     *         {
                     *           "slug": "test-city",
                     *           "name": "Test City",
                     *           "type": "city",
                     *           "status": "verified",
                     *           "verifiedOn": "2026-12-15",
                     *           "stationCount": 5,
                     *           "networkCount": 2
                     *         },
                     *         {
                     *           "slug": "test-town",
                     *           "name": "Test Town",
                     *           "type": "city",
                     *           "status": "not_covered",
                     *           "verifiedOn": null,
                     *           "stationCount": null,
                     *           "networkCount": null
                     *         },
                     *         {
                     *           "slug": "test-highway",
                     *           "name": "Test Highway",
                     *           "type": "highway",
                     *           "status": "partly_covered",
                     *           "verifiedOn": null,
                     *           "stationCount": 1,
                     *           "networkCount": 1
                     *         }
                     *       ]
                     *     }
                     */
                    "application/json": components["schemas"]["StateDetail"];
                };
            };
            400: components["responses"]["BadRequest"];
            /** @description `state_not_found`. No such state, or a state we hold that has no covered area. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "error": {
                     *         "code": "state_not_found",
                     *         "message": "State not found.",
                     *         "fields": [],
                     *         "requestId": "7f3a9c21"
                     *       }
                     *     }
                     */
                    "application/json": components["schemas"]["Error"];
                };
            };
            429: components["responses"]["RateLimited"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
    getFilters: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "networks": [
                     *         {
                     *           "slug": "n1",
                     *           "name": "N1"
                     *         },
                     *         {
                     *           "slug": "n2",
                     *           "name": "N2"
                     *         },
                     *         {
                     *           "slug": "n3",
                     *           "name": "N3"
                     *         }
                     *       ],
                     *       "hasUnknownNetwork": false,
                     *       "connectorTypes": [
                     *         {
                     *           "code": "CCS2",
                     *           "label": "CCS2",
                     *           "vehicleGroup": "car"
                     *         },
                     *         {
                     *           "code": "LECCS",
                     *           "label": "LECCS",
                     *           "vehicleGroup": "light"
                     *         },
                     *         {
                     *           "code": "TYPE_2",
                     *           "label": "Type 2",
                     *           "vehicleGroup": "car"
                     *         },
                     *         {
                     *           "code": "OTHER",
                     *           "label": "Other",
                     *           "vehicleGroup": "unclear"
                     *         }
                     *       ],
                     *       "hasLightVehicleOnlyStations": true
                     *     }
                     */
                    "application/json": components["schemas"]["Filters"];
                };
            };
            400: components["responses"]["BadRequest"];
            429: components["responses"]["RateLimited"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
    search: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SearchRequest"];
            };
        };
        responses: {
            /** @description Results. No match and Not covered are also 200. */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SearchResult"];
                };
            };
            400: components["responses"]["BadRequest"];
            /**
             * @description `state_not_found` or `area_not_found` for `area` (show "Page not found").
             *     `place_not_found` for a place that was removed or is not in a covered state (show the FC-4 message).
             */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "error": {
                     *         "code": "area_not_found",
                     *         "message": "Area not found.",
                     *         "fields": [],
                     *         "requestId": "7f3a9c21"
                     *       }
                     *     }
                     */
                    "application/json": components["schemas"]["Error"];
                };
            };
            413: components["responses"]["TooLarge"];
            415: components["responses"]["UnsupportedMedia"];
            429: components["responses"]["RateLimited"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
    searchPlaces: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                /**
                 * @example {
                 *       "text": "tes"
                 *     }
                 */
                "application/json": {
                    /** @description Trimmed first. Length is measured after trimming. */
                    text: string;
                };
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "places": [
                     *         {
                     *           "id": "test-town",
                     *           "name": "Test Town",
                     *           "context": "Test State",
                     *           "covered": false
                     *         },
                     *         {
                     *           "id": "test-village",
                     *           "name": "Test Village",
                     *           "context": "Test State",
                     *           "covered": false
                     *         }
                     *       ]
                     *     }
                     */
                    "application/json": {
                        places: components["schemas"]["Place"][];
                    };
                };
            };
            400: components["responses"]["BadRequest"];
            413: components["responses"]["TooLarge"];
            415: components["responses"]["UnsupportedMedia"];
            429: components["responses"]["RateLimited"];
            500: components["responses"]["InternalError"];
            /** @description `place_search_unavailable`. Location search and browsing may still work (FC-7). */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "error": {
                     *         "code": "place_search_unavailable",
                     *         "message": "Place search is unavailable.",
                     *         "fields": [],
                     *         "requestId": "7f3a9c21"
                     *       }
                     *     }
                     */
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getStation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Our station ID. Case is ignored. The response holds the stored form. */
                stationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "id": "T1",
                     *       "name": "Test station T1",
                     *       "lat": 0.01,
                     *       "lon": 0,
                     *       "address": "Plot T1, Test Road, Test City 000000",
                     *       "state": {
                     *         "slug": "test-state",
                     *         "name": "Test State"
                     *       },
                     *       "area": {
                     *         "slug": "test-city",
                     *         "name": "Test City",
                     *         "type": "city",
                     *         "status": "verified"
                     *       },
                     *       "road": null,
                     *       "network": {
                     *         "slug": "n1",
                     *         "name": "N1",
                     *         "phone": "1800 000 0001",
                     *         "website": "https://n1.example"
                     *       },
                     *       "operator": null,
                     *       "connectors": [
                     *         {
                     *           "code": "CCS2",
                     *           "label": "CCS2",
                     *           "powerKw": 50,
                     *           "quantity": 2
                     *         },
                     *         {
                     *           "code": "TYPE_2",
                     *           "label": "Type 2",
                     *           "powerKw": 7,
                     *           "quantity": 1
                     *         }
                     *       ],
                     *       "chargingPoints": 3,
                     *       "status": "operational",
                     *       "vehicleFit": "car",
                     *       "access": "open",
                     *       "openingHours": null,
                     *       "price": null,
                     *       "findingNote": "Basement 2, ask security",
                     *       "confirmation": {
                     *         "kind": "in_person",
                     *         "on": "2026-12-13"
                     *       },
                     *       "outOfDate": false,
                     *       "uncheckedSource": null,
                     *       "sources": [
                     *         {
                     *           "name": "EVMarg station list",
                     *           "licenceName": null,
                     *           "licenceUrl": null,
                     *           "isOwnList": true,
                     *           "updatedOn": "2026-12-13"
                     *         }
                     *       ],
                     *       "live": {
                     *         "state": "none"
                     *       }
                     *     }
                     */
                    "application/json": components["schemas"]["StationDetail"];
                };
            };
            400: components["responses"]["BadRequest"];
            /**
             * @description `station_not_listed`. The same answer for an ID that never existed and for one that is hidden, removed,
             *     private, too old or in an area that is not covered (BR-5).
             */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "error": {
                     *         "code": "station_not_listed",
                     *         "message": "This station is not listed.",
                     *         "fields": [],
                     *         "requestId": "7f3a9c21"
                     *       }
                     *     }
                     */
                    "application/json": components["schemas"]["Error"];
                };
            };
            429: components["responses"]["RateLimited"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
    getNetworks: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "areas": [
                     *         {
                     *           "state": {
                     *             "slug": "test-state",
                     *             "name": "Test State"
                     *           },
                     *           "slug": "test-city",
                     *           "name": "Test City",
                     *           "type": "city",
                     *           "status": "verified"
                     *         },
                     *         {
                     *           "state": {
                     *             "slug": "test-state",
                     *             "name": "Test State"
                     *           },
                     *           "slug": "test-highway",
                     *           "name": "Test Highway",
                     *           "type": "highway",
                     *           "status": "partly_covered"
                     *         }
                     *       ],
                     *       "networks": [
                     *         {
                     *           "slug": "n1",
                     *           "name": "N1",
                     *           "stationCount": 3,
                     *           "hasLiveStatus": false,
                     *           "byArea": [
                     *             {
                     *               "state": "test-state",
                     *               "area": "test-city",
                     *               "stationCount": 2
                     *             },
                     *             {
                     *               "state": "test-state",
                     *               "area": "test-highway",
                     *               "stationCount": 1
                     *             }
                     *           ]
                     *         }
                     *       ]
                     *     }
                     */
                    "application/json": components["schemas"]["NetworksPage"];
                };
            };
            400: components["responses"]["BadRequest"];
            429: components["responses"]["RateLimited"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
    getAboutData: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "listUpdatedOn": "2026-12-18",
                     *       "placeListUrl": "/data/places.csv",
                     *       "sources": [
                     *         {
                     *           "name": "EVMarg station list",
                     *           "use": "stations",
                     *           "creditText": "Our own checks, and details given by operators with permission to publish",
                     *           "url": null,
                     *           "licenceName": null,
                     *           "licenceUrl": null
                     *         },
                     *         {
                     *           "name": "Open Charge Map",
                     *           "use": "leads",
                     *           "creditText": "Open Charge Map contributors",
                     *           "url": "https://openchargemap.org/",
                     *           "licenceName": "CC BY 4.0",
                     *           "licenceUrl": "https://creativecommons.org/licenses/by/4.0/"
                     *         },
                     *         {
                     *           "name": "OpenStreetMap",
                     *           "use": "map_and_places",
                     *           "creditText": "© OpenStreetMap contributors",
                     *           "url": "https://www.openstreetmap.org/copyright",
                     *           "licenceName": "ODbL 1.0",
                     *           "licenceUrl": "https://opendatacommons.org/licenses/odbl/1-0/"
                     *         }
                     *       ]
                     *     }
                     */
                    "application/json": components["schemas"]["AboutData"];
                };
            };
            400: components["responses"]["BadRequest"];
            429: components["responses"]["RateLimited"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
    recordEvent: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    type: "station_opened" | "directions_pressed";
                };
            };
        };
        responses: {
            /** @description Counted. No body. */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["BadRequest"];
            413: components["responses"]["TooLarge"];
            415: components["responses"]["UnsupportedMedia"];
            429: components["responses"]["RateLimited"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
    getHealth: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Working */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        status: "ok";
                    };
                };
            };
            429: components["responses"]["RateLimited"];
            503: components["responses"]["Unavailable"];
        };
    };
}
