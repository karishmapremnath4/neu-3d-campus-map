"""Trees for the 3D campus: web/assets/trees.json as [[x, y, height, crown radius], ...].

Two sources:
- trees mapped in OpenStreetMap (single trees and tree rows), from
  tools/cache/trees.json;
- parks and lawns filled with trees in a loose, seeded pattern, kept off
  buildings and roads. Sports pitches stay clear.

Run from the project root:  .venv/bin/python -m tools.build_trees
"""

import json
import math
import random
from pathlib import Path

from shapely.geometry import LineString, Point, Polygon
from shapely.strtree import STRtree

from tools.build_campus import ROAD_TYPES
from tools.geo import to_local

ROOT = Path(__file__).resolve().parent.parent
ROW_SPACING = 8.0    # m between trees along a mapped tree row
FILL_SPACING = 11.0  # m between filled trees in parks
BUILDING_GAP = 2.0   # m a filled tree keeps from a building
ROAD_GAP = 4.0       # m a filled tree keeps from a road centreline
STREET_SPACING = 12.0  # m between street trees along each side
STREET_OFFSET = 6.5    # m from the road centreline to a street tree
STREET_GAPS = 0.3      # share of street tree spots left empty, like real streets
STREET_TYPES = {"primary", "secondary", "tertiary", "residential", "unclassified"}


def _nodes(osm: dict) -> dict:
    return {e["id"]: e for e in osm["elements"] if e["type"] == "node"}


def _number(text):
    try:
        return float(str(text).split()[0])
    except (ValueError, IndexError):
        return None


def tree_size(tags: dict, seed: int) -> tuple[float, float]:
    """(height, crown radius) in meters. OSM height when tagged, else seeded."""
    r = random.Random(seed)
    height = _number(tags.get("height")) or round(r.uniform(7, 15), 1)
    crown = round(min(4.6, max(2.2, height * r.uniform(0.25, 0.33))), 1)
    return height, crown


def trees_from_osm(osm: dict) -> list[list[float]]:
    """Mapped trees as [x, y, height, crown]."""
    nodes = _nodes(osm)
    out = []
    for e in osm["elements"]:
        tags = e.get("tags", {})
        if e["type"] == "node" and tags.get("natural") == "tree":
            x, y = to_local(e["lat"], e["lon"])
            out.append([round(x, 1), round(y, 1), *tree_size(tags, e["id"])])
        elif e["type"] == "way" and tags.get("natural") == "tree_row":
            pts = [to_local(nodes[n]["lat"], nodes[n]["lon"]) for n in e["nodes"] if n in nodes]
            if len(pts) < 2:
                continue
            line = LineString(pts)
            count = int(line.length // ROW_SPACING) + 1
            for k in range(count):
                p = line.interpolate(min(k * ROW_SPACING, line.length))
                out.append([round(p.x, 1), round(p.y, 1), *tree_size(tags, e["id"] * 1000 + k)])
    return out


def green_areas(osm: dict) -> list[Polygon]:
    """Parks, lawns and woods. Pitches are left out."""
    nodes = _nodes(osm)
    areas = []
    for e in osm["elements"]:
        tags = e.get("tags", {})
        if e["type"] != "way":
            continue
        if not (tags.get("leisure") == "park" or tags.get("landuse") == "grass"
                or tags.get("natural") == "wood"):
            continue
        pts = [to_local(nodes[n]["lat"], nodes[n]["lon"]) for n in e["nodes"] if n in nodes]
        if len(pts) >= 4 and e["nodes"][0] == e["nodes"][-1]:
            poly = Polygon(pts)
            if poly.is_valid and poly.area > 50:
                areas.append(poly)
    return areas


def fill_green(areas: list, buildings: list, roads: list, seed: int,
               spacing: float = FILL_SPACING) -> list[tuple[float, float]]:
    """Seeded, jittered grid of tree spots inside the areas."""
    r = random.Random(seed)
    building_tree = STRtree(buildings) if buildings else None
    road_lines = [LineString(line) for line in roads if len(line) >= 2]
    road_tree = STRtree(road_lines) if road_lines else None
    spots = []
    for area in areas:
        minx, miny, maxx, maxy = area.bounds
        y = miny + spacing / 2
        while y < maxy:
            x = minx + spacing / 2
            while x < maxx:
                px = x + r.uniform(-0.35, 0.35) * spacing
                py = y + r.uniform(-0.35, 0.35) * spacing
                p = Point(px, py)
                ok = area.contains(p)
                if ok and building_tree is not None:
                    near = building_tree.query(p.buffer(BUILDING_GAP))
                    ok = all(buildings[i].distance(p) >= BUILDING_GAP for i in near)
                if ok and road_tree is not None:
                    near = road_tree.query(p.buffer(ROAD_GAP))
                    ok = all(road_lines[i].distance(p) >= ROAD_GAP for i in near)
                if ok:
                    spots.append((round(px, 1), round(py, 1)))
                x += spacing
            y += spacing
    return spots


def street_trees(roads: list, buildings: list, seed: int) -> list[tuple[float, float]]:
    """Trees along both sides of each street, kept off buildings and other roads."""
    r = random.Random(seed)
    building_tree = STRtree(buildings) if buildings else None
    lines = [LineString(line) for line in roads if len(line) >= 2]
    road_tree = STRtree(lines) if lines else None
    spots = []
    for line in lines:
        d = STREET_SPACING / 2
        while d < line.length:
            a = line.interpolate(max(0.0, d - 0.5))
            b = line.interpolate(min(line.length, d + 0.5))
            length = math.hypot(b.x - a.x, b.y - a.y) or 1.0
            nx, ny = -(b.y - a.y) / length, (b.x - a.x) / length  # left-hand normal
            c = line.interpolate(d)
            for side in (1, -1):
                if r.random() < STREET_GAPS:
                    continue
                p = Point(c.x + side * nx * STREET_OFFSET, c.y + side * ny * STREET_OFFSET)
                if building_tree is not None and any(
                        buildings[i].distance(p) < BUILDING_GAP for i in building_tree.query(p.buffer(BUILDING_GAP))):
                    continue
                if any(lines[i].distance(p) < ROAD_GAP for i in road_tree.query(p.buffer(ROAD_GAP))):
                    continue
                spots.append((round(p.x, 1), round(p.y, 1)))
            d += STREET_SPACING
    return spots


def main() -> None:
    osm = json.loads((ROOT / "tools/cache/osm.json").read_text())
    trees_osm = json.loads((ROOT / "tools/cache/trees.json").read_text())
    campus = json.loads((ROOT / "web/assets/campus.json").read_text())
    buildings = [Polygon(b["outline"]) for b in campus["buildings"] if len(b["outline"]) >= 3]
    nodes = _nodes(osm)
    roads, streets = [], []
    for e in osm["elements"]:
        kind = e.get("tags", {}).get("highway") if e["type"] == "way" else None
        if kind in ROAD_TYPES:
            line = [to_local(nodes[n]["lat"], nodes[n]["lon"]) for n in e["nodes"] if n in nodes]
            roads.append(line)
            if kind in STREET_TYPES:
                streets.append(line)

    mapped = trees_from_osm(trees_osm)
    filled = fill_green(green_areas(osm) + green_areas(trees_osm), buildings, roads, seed=2026)
    lined = street_trees(streets, buildings, seed=11)
    out = mapped + [[x, y, *tree_size({}, int(abs(x) * 131 + abs(y) * 7))] for x, y in filled + lined]
    path = ROOT / "web/assets/trees.json"
    path.write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote {path.relative_to(ROOT)}: {len(mapped)} mapped trees, {len(filled)} in parks and lawns, "
          f"{len(lined)} along streets")


if __name__ == "__main__":
    main()
