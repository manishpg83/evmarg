"""Puts the Ahmedabad to Karjan highway in areas.geojson, from a saved OpenStreetMap answer.

Usage: python build_highway.py <roads.json>    Needs shapely 2.1. See README.md in this folder.
"""
import heapq
import json
import math
import re
import sys
from collections import defaultdict
from pathlib import Path

from shapely.geometry import LineString, MultiLineString, Polygon, mapping
from shapely.geometry.polygon import orient
from shapely.ops import polygonize, transform, unary_union

RADIUS = 6_371_000  # metres, as in the contract's search rules
WIDTH = 1994  # and 5 m for simplifying the edge, so that every point is within 2 km
MIDDLE = math.radians(73)

# Points near the wanted road. Each is moved to the nearest point of the road.
RING = [(22.930, 72.595), (22.990, 72.665), (23.090, 72.687), (23.127, 72.596), (23.137, 72.540),
        (23.074, 72.489), (22.997, 72.473), (22.937, 72.499)]
NH48 = [(22.92908, 72.59531), (22.735, 72.690), (22.5558, 72.9888), (22.3631, 73.1949)]
NE1 = [(22.9859, 72.6328), (22.3675, 73.1897)]
KARJAN = (22.0523, 73.1217)  # The town in data/places/places.csv


def road(tags):
    text = f"{tags.get('ref', '')};{tags.get('name', '')}"
    if "Sardar Patel Ring" in text:
        return "ring"
    if re.search(r"NE ?-?1\b|Ahmadabad Vadodara", text):
        return "NE-1"
    return "NH-48" if re.search(r"NH ?-?48\b", text) else ""


class Roads:
    def __init__(self, elements, both_ways):
        self.links = defaultdict(list)
        for way in elements:
            tags = way["tags"]
            points = [(p["lat"], p["lon"]) for p in way["geometry"]]
            one_way = not both_ways and (
                tags.get("oneway") == "yes" or tags["highway"].startswith("motorway")
                or tags.get("junction") == "roundabout")
            for a, b in zip(points, points[1:]):
                self.links[a].append((b, road(tags)))
                if not one_way:
                    self.links[b].append((a, road(tags)))

    def nearest(self, point, name, among=None):
        return min((n for n in (among or self.links) if any(r == name for _, r in self.links[n])),
                   key=lambda n: metres(n, point))

    def reachable(self, start):
        seen, queue = {start}, [start]
        while queue:
            for point, _ in self.links[queue.pop()]:
                if point not in seen:
                    seen.add(point)
                    queue.append(point)
        return seen

    def route(self, start, end, name):
        """Shortest way that stays on the named road. Other roads count 50 times, for unnamed gaps."""
        best, previous, queue = {start: 0}, {}, [(0, start)]
        while queue:
            cost, here = heapq.heappop(queue)
            if here == end:
                break
            if cost > best[here]:
                continue
            for point, on in self.links[here]:
                total = cost + metres(here, point) * (1 if on == name else 50)
                if total < best.get(point, math.inf):
                    best[point], previous[point] = total, (here, on)
                    heapq.heappush(queue, (total, point))
        path, other = [end], 0
        while path[-1] != start:
            here, on = previous[path[-1]]
            other += 0 if on == name else metres(here, path[-1])
            path.append(here)
        return path[::-1], other

    def through(self, points, name):
        path, other = [points[0]], 0
        for a, b in zip(points, points[1:]):
            part, extra = self.route(a, b, name)
            path += part[1:]
            other += extra
        print(f"{name}: {len(path)} points, {other:.0f} m on parts without the road's name")
        return path


def metres(a, b):
    lat1, lat2 = math.radians(a[0]), math.radians(b[0])
    h = (math.sin((lat2 - lat1) / 2) ** 2
         + math.cos(lat1) * math.cos(lat2) * math.sin(math.radians(b[1] - a[1]) / 2) ** 2)
    return 2 * RADIUS * math.asin(math.sqrt(h))


# Transverse Mercator on a sphere, middle 73 E. The scale error here is under 1 in 10,000.
def to_metres(lon, lat):
    lat, away = math.radians(lat), math.radians(lon) - MIDDLE
    return (RADIUS * math.atanh(math.cos(lat) * math.sin(away)),
            RADIUS * math.atan2(math.tan(lat), math.cos(away)))


def to_degrees(x, y):
    x, y = x / RADIUS, y / RADIUS
    lat = math.asin(math.sin(y) / math.cosh(x))
    return round(math.degrees(MIDDLE + math.atan2(math.sinh(x), math.cos(y))), 5), round(math.degrees(lat), 5)


def each(change, shape):
    return transform(lambda xs, ys: tuple(zip(*(change(x, y) for x, y in zip(xs, ys)))), shape)


def flat(path):
    return each(to_metres, LineString([(lon, lat) for lat, lon in path]))


def main():
    answer = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    if "remark" in answer:
        sys.exit(f"The query did not finish: {answer['remark']}")
    either, forward = Roads(answer["elements"], True), Roads(answer["elements"], False)

    ring = [either.nearest(p, "ring") for p in RING]
    loops = polygonize(unary_union(flat(either.through([*ring, ring[0]], "ring"))))
    inside_ring = Polygon(max(loops, key=lambda loop: loop.area).exterior)

    nh48 = [forward.nearest(p, "NH-48") for p in NH48]
    nh48.append(forward.nearest(KARJAN, "NH-48", forward.reachable(nh48[-1])))
    ne1 = [forward.nearest(p, "NE-1") for p in NE1]
    paths = [forward.through(nh48, "NH-48"), forward.through(ne1, "NE-1")]

    # The stretch starts at the edge of the Ahmedabad area, so not inside the ring road.
    line = MultiLineString([flat(p).difference(inside_ring).simplify(5) for p in paths])
    line = each(to_metres, each(to_degrees, line))  # measure from the line as it is stored
    boundary = line.buffer(WIDTH, quad_segs=32).difference(inside_ring).simplify(5)
    print("inside the ring road, sq km:", round(inside_ring.area / 1e6))
    print("highway area, sq km:", round(boundary.area / 1e6), boundary.geom_type,
          "lengths, km:", [round(part.length / 1000, 1) for part in line.geoms])

    lon, lat = to_degrees(*line.geoms[0].coords[0])
    feature = {
        "type": "Feature",
        "properties": {
            "kind": "area",
            "state": "gujarat",
            "slug": "ahmedabad-karjan-highway",
            "type": "highway",
            "name": "Ahmedabad to Karjan highway",
            "ref_name": "Ahmedabad end",
            "ref_lat": lat,
            "ref_lon": lon,
            "road_line": mapping(each(to_degrees, line)),
        },
        "geometry": mapping(orient(each(to_degrees, boundary))),
    }
    file = Path(__file__).with_name("areas.geojson")
    old = json.loads(file.read_text(encoding="utf-8"))["features"] if file.exists() else []
    others = [f for f in old if f["properties"]["slug"] != feature["properties"]["slug"]]
    text = json.dumps({"type": "FeatureCollection", "features": [*others, feature]},
                      ensure_ascii=False, separators=(",", ":"))
    file.write_text(text + "\n", encoding="utf-8", newline="\n")


main()
