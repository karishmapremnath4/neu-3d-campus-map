"""Turn the cached OpenStreetMap download into web/assets/campus.json.

Run from the project root:  .venv/bin/python -m tools.build_campus
"""

import csv
import json
import math
import re
from pathlib import Path

from shapely.geometry import LineString, Point, Polygon
from shapely.ops import linemerge, polygonize

from tools.building_style import ccw, parapet, resolve_facade, resolve_height, rooftop_units
from tools.geo import to_local

ROOT = Path(__file__).resolve().parent.parent
LEVEL_HEIGHT = 3.5     # meters per storey when only building:levels is known
DEFAULT_HEIGHT = 12.0  # meters when OSM has no height information
MATCH_RADIUS = 30.0    # a building point may sit this far outside its outline
ROAD_TYPES = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified",
              "residential", "service", "living_street"}
FOOT_TYPES = {"footway", "path", "pedestrian", "steps", "cycleway"}
BRICK_SURFACES = {"paving_stones", "brick", "sett", "cobblestone"}
CONCRETE_SURFACES = {"concrete", "concrete:plates", "asphalt", "paved"}
LAMP_SPACING = 25.0   # m between lamp posts along a brick path
LAMP_OFFSET = 1.6     # m from the path centreline


def footway_kind(tags: dict) -> str:
    """How a walkway is drawn: brick pavers, concrete, or a zebra crossing.

    OSM surface wins. Street sidewalks and steps are concrete; untagged campus
    paths are brick, which is what the campus walkways are made of."""
    if tags.get("footway") == "crossing":
        return "crossing"
    surface = tags.get("surface", "")
    if surface in BRICK_SURFACES:
        return "brick"
    if surface in CONCRETE_SURFACES or tags.get("footway") == "sidewalk" or tags.get("highway") == "steps":
        return "concrete"
    return "brick"


def lamps_along(footways: list) -> list:
    """Lamp post spots [x, y] beside brick paths, about every LAMP_SPACING m,
    never two within 15 m of each other."""
    lamps, taken = [], {}
    for path in footways:
        if path["kind"] != "brick" or len(path["points"]) < 2:
            continue
        line = LineString(path["points"])
        d = LAMP_SPACING / 2
        while d < line.length:
            a, b = line.interpolate(max(0.0, d - 0.5)), line.interpolate(min(line.length, d + 0.5))
            length = math.hypot(b.x - a.x, b.y - a.y) or 1.0
            c = line.interpolate(d)
            x = c.x - (b.y - a.y) / length * LAMP_OFFSET
            y = c.y + (b.x - a.x) / length * LAMP_OFFSET
            cell = (int(x // 15), int(y // 15))
            near = [taken.get((cell[0] + i, cell[1] + j)) for i in (-1, 0, 1) for j in (-1, 0, 1)]
            if not any(p and math.dist(p, (x, y)) < 15 for p in near):
                lamps.append([round(x, 1), round(y, 1)])
                taken[cell] = (x, y)
            d += LAMP_SPACING
    return lamps


def height_of(tags: dict) -> float:
    """Building height in meters from OSM tags."""
    for key, scale in (("height", 1.0), ("building:levels", LEVEL_HEIGHT)):
        match = re.match(r"\s*([0-9]+(?:\.[0-9]+)?)", tags.get(key, ""))
        if match:
            return float(match.group(1)) * scale
    return DEFAULT_HEIGHT


def _ring(polygon: Polygon) -> list[list[float]]:
    return [[x, y] for x, y in list(polygon.exterior.coords)[:-1]]


def pitch_of(points: list, tags: dict) -> dict:
    """A sports pitch as its best-fit rectangle: centre, length (long side),
    width, angle of the long side (radians from east) and sport."""
    rect = Polygon(points).minimum_rotated_rectangle
    corners = list(rect.exterior.coords)[:4]
    edges = [(corners[i], corners[(i + 1) % 4]) for i in range(2)]
    (a, b), (c, d) = edges
    first, second = math.dist(a, b), math.dist(c, d)
    (sx, sy), (ex, ey) = (a, b) if first >= second else (c, d)
    centre = rect.centroid
    return {"center": [round(centre.x, 1), round(centre.y, 1)],
            "length": round(max(first, second), 1), "width": round(min(first, second), 1),
            "angle": round(math.atan2(ey - sy, ex - sx), 4),
            "sport": (tags.get("sport") or "other").split(";")[0]}


def parse_osm(osm: dict) -> dict:
    """Split an Overpass response into building outlines, roads, footways and green areas.

    All coordinates are in local meters.
    """
    nodes = {e["id"]: to_local(e["lat"], e["lon"])
             for e in osm["elements"] if e["type"] == "node"}
    ways = {e["id"]: e for e in osm["elements"] if e["type"] == "way"}

    def points(way):
        return [nodes[n] for n in way["nodes"] if n in nodes]

    outlines, roads, footways, green, pitches, plazas = [], [], [], [], [], []
    member_ways = set()

    for rel in (e for e in osm["elements"] if e["type"] == "relation"):
        tags = rel.get("tags", {})
        if "building" not in tags:
            continue
        lines = []
        for m in rel.get("members", []):
            if m["type"] == "way" and m.get("role") == "outer" and m["ref"] in ways:
                member_ways.add(m["ref"])
                pts = points(ways[m["ref"]])
                if len(pts) >= 2:
                    lines.append(LineString(pts))
        polys = list(polygonize(linemerge(lines))) if lines else []
        if polys:
            biggest = max(polys, key=lambda p: p.area)
            outlines.append({"osm_id": rel["id"], "polygon": _ring(biggest), "tags": tags})

    for way in ways.values():
        tags = way.get("tags", {})
        pts = points(way)
        closed = len(way["nodes"]) > 3 and way["nodes"][0] == way["nodes"][-1]
        if "building" in tags and closed and way["id"] not in member_ways:
            outlines.append({"osm_id": way["id"], "polygon": [list(p) for p in pts[:-1]], "tags": tags})
        elif tags.get("highway") == "pedestrian" and closed and tags.get("area") == "yes":
            plazas.append([list(p) for p in pts[:-1]])
        elif tags.get("highway") in FOOT_TYPES or tags.get("footway") == "sidewalk":
            footways.append({"points": [list(p) for p in pts], "kind": footway_kind(tags)})
        elif tags.get("highway") in ROAD_TYPES:
            roads.append([list(p) for p in pts])
        elif closed and tags.get("leisure") == "pitch":
            pitches.append(pitch_of([list(p) for p in pts[:-1]], tags))
        elif closed and (tags.get("leisure") == "park" or tags.get("landuse") == "grass"):
            green.append([list(p) for p in pts[:-1]])

    return {"outlines": outlines, "roads": roads, "footways": footways, "green": green,
            "pitches": pitches, "plazas": plazas}


def match_buildings(dataset: list[dict], outlines: list[dict], overrides: dict) -> dict:
    """Match each dataset building to one outline index, or None.

    Order of rules: an override (code -> OSM id), then the outline containing
    the point, then the nearest outline within MATCH_RADIUS. One outline goes
    to one building; when two compete, the closer one keeps it and the other
    tries its next nearest outline.
    """
    shapes = [Polygon(o["polygon"]) for o in outlines]
    by_osm_id = {o["osm_id"]: i for i, o in enumerate(outlines)}
    result: dict = {}
    taken: set = set()

    for b in dataset:
        if b["code"] in overrides and overrides[b["code"]] in by_osm_id:
            i = by_osm_id[overrides[b["code"]]]
            result[b["id"]] = i
            taken.add(i)

    # Every (distance, building, outline) candidate within reach, closest first.
    candidates = []
    for b in dataset:
        if b["id"] in result:
            continue
        p = Point(b["x"], b["y"])
        for i, shape in enumerate(shapes):
            d = shape.distance(p)  # 0 when the point is inside
            if d <= MATCH_RADIUS:
                candidates.append((d, b["id"], i))
    candidates.sort()

    for _, bid, i in candidates:
        if bid in result or i in taken:
            continue
        result[bid] = i
        taken.add(i)

    for b in dataset:
        result.setdefault(b["id"], None)
    return result


def _round(points: list) -> list:
    return [[round(x, 1), round(y, 1)] for x, y in points]


def build(osm: dict, dataset: list[dict], overrides: dict,
          styles: dict | None = None) -> tuple[dict, list[str]]:
    """Build the campus.json content. Returns (campus, codes of unmatched buildings).

    styles maps a dataset building code to {"floors", "facade", "variant", "verified"}.
    """
    styles = styles or {}
    parsed = parse_osm(osm)
    outlines = parsed["outlines"]
    matches = match_buildings(dataset, outlines, overrides)
    owner = {i: b for b in dataset for i in [matches[b["id"]]] if i is not None}

    buildings = []
    for i, o in enumerate(outlines):
        b = owner.get(i)
        style = styles.get(b["code"]) if b else None
        ring = ccw(_round(o["polygon"]))
        height, floors, source = resolve_height(o["tags"], style)
        entry = {"outline": ring, "height": height, "floors": floors,
                 "facade": resolve_facade(o["tags"], style, o["osm_id"]),
                 "parapet": parapet(ring), "units": rooftop_units(ring, o["osm_id"]),
                 "id": None}
        if b:
            entry.update(id=b["id"], code=b["code"], name=b["name"], height_source=source)
            if style and "variant" in style:
                entry["variant"] = style["variant"]  # a window layout fixed from photos
        buildings.append(entry)

    markers = [{"id": b["id"], "code": b["code"], "name": b["name"], "x": b["x"], "y": b["y"],
                "matched": matches[b["id"]] is not None} for b in dataset]
    unmatched = [b["code"] for b in dataset if matches[b["id"]] is None]

    campus = {
        "origin": [42.3383406, -71.0879537],
        "buildings": buildings,
        "markers": markers,
        "roads": [_round(r) for r in parsed["roads"]],
        "footways": [{"points": _round(f["points"]), "kind": f["kind"]} for f in parsed["footways"]],
        "plazas": [_round(p) for p in parsed["plazas"]],
        "lamps": lamps_along(parsed["footways"]),
        "green": [_round(g) for g in parsed["green"]],
        "pitches": parsed["pitches"],
    }
    return campus, unmatched


def load_dataset(path: Path) -> list[dict]:
    with open(path, newline="") as f:
        return [{"id": int(r["id"]), "code": r["code"], "name": r["name"],
                 "x": float(r["x"]), "y": float(r["y"])} for r in csv.DictReader(f)]


def main() -> None:
    osm = json.loads((ROOT / "tools/cache/osm.json").read_text())
    dataset = load_dataset(ROOT / "data/buildings.csv")
    overrides = json.loads((ROOT / "tools/building_overrides.json").read_text())
    styles = json.loads((ROOT / "tools/building_styles.json").read_text())
    campus, unmatched = build(osm, dataset, overrides, styles)
    out = ROOT / "web/assets/campus.json"
    out.write_text(json.dumps(campus, separators=(",", ":")))
    print(f"wrote {out.relative_to(ROOT)}: {len(campus['buildings'])} outlines, "
          f"{len(dataset) - len(unmatched)}/{len(dataset)} dataset buildings matched")
    for b in dataset:
        if b["code"] in unmatched:
            print(f"UNMATCHED: {b['code']} {b['name']}")
    print("\nCampus building heights (check the unverified ones in tools/building_styles.json):")
    for x in sorted((x for x in campus["buildings"] if x["id"] is not None), key=lambda x: x["code"]):
        print(f"  {x['code']:5} {x['floors']:2} floors {x['height']:5.1f} m  {x['facade']:9} {x['height_source']}")


if __name__ == "__main__":
    main()
