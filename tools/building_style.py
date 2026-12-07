"""How each building looks: height, facade type, roof rim and rooftop units.

OpenStreetMap records very little of this, so most of it is generated. Every
random choice is seeded by the building's OSM id, so a rebuild gives the same
campus.
"""

import random
import re

from shapely.geometry import Polygon, box
from shapely.geometry.polygon import orient

FLOOR = 3.5           # meters per storey; window rows repeat at this height
DEFAULT_HEIGHT = 12.0
PARAPET_WIDTH = 0.5
UNIT_MIN_ROOF = 300.0  # m2; smaller roofs get no rooftop units

FACADE_WEIGHTS = [("brick", 50), ("limestone", 25), ("concrete", 15), ("glass", 10)]
OSM_MATERIAL = {
    "brick": "brick",
    "glass": "glass",
    "stone": "limestone", "sandstone": "limestone", "limestone": "limestone",
    "concrete": "concrete", "plaster": "concrete", "cement_block": "concrete",
    "metal": "glass",
}


def _number(text) -> float | None:
    match = re.match(r"\s*([0-9]+(?:\.[0-9]+)?)", str(text or ""))
    return float(match.group(1)) if match else None


def _snap(height: float) -> tuple[float, int]:
    floors = max(1, round(height / FLOOR))
    return floors * FLOOR, floors


def resolve_height(tags: dict, style: dict | None) -> tuple[float, int, str]:
    """(height in meters, floors, where the number came from).

    Order: verified style entry, OSM height, OSM building:levels, unverified
    style entry, default. Heights snap to whole floors.
    """
    style = style or {}
    if style.get("verified") and style.get("floors"):
        return _snap(style["floors"] * FLOOR) + ("style (verified)",)
    height = _number(tags.get("height"))
    if height:
        return _snap(height) + ("osm height",)
    levels = _number(tags.get("building:levels"))
    if levels:
        return _snap(levels * FLOOR) + ("osm levels",)
    if style.get("floors"):
        return _snap(style["floors"] * FLOOR) + ("style (unverified)",)
    return _snap(DEFAULT_HEIGHT) + ("default",)


def resolve_facade(tags: dict, style: dict | None, osm_id: int) -> str:
    """brick, limestone, concrete or glass; a style entry may also name a
    facade drawn from reference photos (quad: pale glazed brick with tall
    window strips; granite: speckled grey panels, as on Snell)."""
    if style and style.get("facade"):
        return style["facade"]
    material = OSM_MATERIAL.get(str(tags.get("building:material", "")).lower())
    if material:
        return material
    names, weights = zip(*FACADE_WEIGHTS)
    return random.Random(osm_id).choices(names, weights=weights)[0]


def ccw(points: list) -> list:
    """The ring in counter-clockwise order, so walls built from it face outwards."""
    if Polygon(points).exterior.is_ccw:
        return points
    return list(reversed(points))


def _ring(polygon: Polygon) -> list:
    return [[round(x, 2), round(y, 2)] for x, y in list(orient(polygon).exterior.coords)[:-1]]


def parapet(points: list) -> list | None:
    """[outer ring, inner ring] of the low wall around the roof edge, or None
    when the roof is too small or too thin for one."""
    outer = Polygon(points)
    inner = outer.buffer(-PARAPET_WIDTH, join_style=2)
    if inner.is_empty or inner.geom_type != "Polygon" or inner.area < 0.5 * outer.area:
        return None
    return [_ring(outer), _ring(inner)]


def rooftop_units(points: list, osm_id: int) -> list:
    """0 to 3 boxes [x, y, width, depth, height] on roofs over UNIT_MIN_ROOF m2."""
    roof = Polygon(points).buffer(-PARAPET_WIDTH, join_style=2)
    if roof.is_empty or Polygon(points).area < UNIT_MIN_ROOF:
        return []
    rng = random.Random(osm_id * 7919 + 13)
    wanted = rng.randint(0, 3)
    minx, miny, maxx, maxy = roof.bounds
    units, placed = [], []
    for _ in range(40):
        if len(units) == wanted:
            break
        w, d = round(rng.uniform(3, 8), 1), round(rng.uniform(3, 8), 1)
        h = round(rng.uniform(1.5, 3), 1)
        x, y = round(rng.uniform(minx, maxx), 1), round(rng.uniform(miny, maxy), 1)
        footprint = box(x - w / 2, y - d / 2, x + w / 2, y + d / 2)
        if roof.contains(footprint) and not any(footprint.intersects(p) for p in placed):
            units.append([x, y, w, d, h])
            placed.append(footprint.buffer(1.0))
    return units
