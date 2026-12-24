# State and area boundaries

`areas.geojson` is the input of `evmarg geo check|apply`. It is **not complete**, so it cannot open Gujarat yet.

| Needed                      | State                                                                                                                                                            |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ahmedabad to Karjan highway | In the file                                                                                                                                                      |
| Boundary of Gujarat         | **Missing.** A person downloads it from the Survey of India, and its terms need legal advice (architecture, sections 3 and 14). Never take it from OpenStreetMap |
| Ahmedabad and Gandhinagar   | **Missing.** It needs the two municipal corporation boundaries. OpenStreetMap does not have them, and the approved documents name no other source                |

No boundary is ever drawn on the map.

## The highway

|                       |                                                                                 |
| --------------------- | ------------------------------------------------------------------------------- |
| Source                | OpenStreetMap roads, through the Overpass API                                   |
| Data of               | 24 December 2026, 06:58 UTC                                                     |
| Licence               | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)                      |
| Required credit       | © OpenStreetMap contributors, linked to https://www.openstreetmap.org/copyright |
| SHA-256 of the answer | `99752b0374ae8a2b76d103198140c852c1e5b5f518dbc36b4a27362feb6a46fa`              |

**Open legal question.** The area is worked out from OpenStreetMap roads, so it may be a derived database that
must itself be offered under ODbL when it is used publicly. Nobody has decided this. A professional must answer
it together with the same question for the place list (architecture, section 3) before the area is used in
public. Until then we do not say that it is, or is not, offered.

It follows section 8.2 of the requirements: within 2 km of NH-48 and of NE-1, with the Vadodara bypass.
These choices are ours and wait for Q-26:

- **Start:** the Sardar Patel Ring Road. The ground inside it belongs to the Ahmedabad area. Where the
  corporation reaches beyond the ring road the two areas will overlap, and BR-19 decides.
- **End:** the point of NH-48 nearest to Karjan town, about 700 m away, and 2 km around it.
- **Reference point, "Ahmedabad end":** where NH-48 leaves the ring road at Aslali. NE-1 starts elsewhere,
  but NH-48 is the road that runs the whole way to Karjan.
- The road line follows the lanes from Ahmedabad towards Karjan.

## Format

A GeoJSON `FeatureCollection` in WGS 84 degrees, longitude first. Each area is a `Feature` with a `Polygon`
or `MultiPolygon` and these properties, which match the `area` table:

| Property                         | Meaning                                                    |
| -------------------------------- | ---------------------------------------------------------- |
| `kind`                           | `area`, or `state` (see below)                             |
| `state`                          | Slug of its state, `gujarat`                               |
| `slug`, `name`                   | Used in web addresses and on pages                         |
| `type`                           | `city` or `highway`                                        |
| `ref_name`, `ref_lat`, `ref_lon` | Reference point (BR-19)                                    |
| `road_line`                      | Highways only: a GeoJSON `LineString` or `MultiLineString` |

**A state** has only `kind` (`state`), `slug` and `name`, for example
`{ "kind": "state", "slug": "gujarat", "name": "Gujarat" }`. The tests accept it beside the areas, also with a
detailed coastline. They were tried with made-up shapes that are not in this file.

Every ring must be closed, must not cross itself or repeat a point, and runs anticlockwise, or clockwise for a
hole. A file converted from another format often runs the other way: turn the rings, do not change the points.

There is no status. A new area is "Not yet covered" until a maintainer changes it (AC-107).

## Making the highway again

`build_highway.py` needs Python and [shapely](https://pypi.org/project/shapely/) 2.1, which the product
itself does not use. From the repository root, with an empty folder in place of `<folder>`:

```bash
curl -A "place-list-build/1.0" --data-urlencode "data@data/geo/roads.overpassql" \
  -o "<folder>/roads.json" https://overpass-api.de/api/interpreter
python data/geo/build_highway.py "<folder>/roads.json"
npx vitest run --project tools data
```

It replaces the highway in `areas.geojson` and keeps everything else in the file.
