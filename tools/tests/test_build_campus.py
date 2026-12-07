import json
from pathlib import Path

import pytest

from tools.build_campus import build, height_of, match_buildings, parse_osm

FIXTURE = Path(__file__).parent / "fixtures" / "mini_osm.json"


@pytest.fixture
def osm():
    return json.loads(FIXTURE.read_text())


@pytest.fixture
def outlines(osm):
    return parse_osm(osm)["outlines"]


def b(id_, code, x, y):
    return {"id": id_, "code": code, "name": f"{code} Hall", "x": x, "y": y}


def index_of(outlines, osm_id):
    return next(i for i, o in enumerate(outlines) if o["osm_id"] == osm_id)


def test_height_rules():
    assert height_of({"height": "22"}) == 22.0
    assert height_of({"height": "22 m"}) == 22.0
    assert height_of({"building:levels": "4"}) == 14.0
    assert height_of({}) == 12.0
    assert height_of({"height": "tall"}) == 12.0


def test_parse_finds_buildings_roads_footways_green(osm):
    parsed = parse_osm(osm)
    assert {o["osm_id"] for o in parsed["outlines"]} == {1, 2, 3}
    assert len(parsed["footways"]) == 1
    assert len(parsed["roads"]) == 1
    assert len(parsed["green"]) == 1


def test_outline_is_in_local_meters(outlines):
    square = outlines[index_of(outlines, 1)]["polygon"]
    xs = [p[0] for p in square]
    assert min(xs) == pytest.approx(-20, abs=0.01)
    assert max(xs) == pytest.approx(20, abs=0.01)


def test_point_inside_outline_matches(outlines):
    m = match_buildings([b(0, "A", 0, 0)], outlines, {})
    assert m[0] == index_of(outlines, 1)


def test_nearest_within_30m_matches(outlines):
    # way 2 spans x 90..110; this point is 10 m east of it
    m = match_buildings([b(0, "B", 120, 0)], outlines, {})
    assert m[0] == index_of(outlines, 2)


def test_far_point_is_unmatched(outlines):
    m = match_buildings([b(0, "C", 600, -600)], outlines, {})
    assert m[0] is None


def test_override_wins(outlines):
    # point sits inside way 1, but the override says way 3
    m = match_buildings([b(0, "D", 0, 0)], outlines, {"D": 3})
    assert m[0] == index_of(outlines, 3)


def test_one_outline_matches_one_building(outlines):
    # both points are nearest to way 1; the closer one keeps it
    m = match_buildings([b(0, "E", 0, 0), b(1, "F", 25, 0)], outlines, {})
    assert m[0] == index_of(outlines, 1)
    assert m[1] != index_of(outlines, 1)


def test_unmatched_building_still_has_marker(osm):
    campus, unmatched = build(osm, [b(0, "A", 0, 0), b(1, "Z", 600, -600)], {})
    markers = {m["code"]: m for m in campus["markers"]}
    assert set(markers) == {"A", "Z"}
    assert markers["A"]["matched"] is True
    assert markers["Z"]["matched"] is False
    assert unmatched == ["Z"]


def test_matched_outline_carries_dataset_identity(osm):
    campus, _ = build(osm, [b(0, "A", 0, 0)], {})
    tagged = [x for x in campus["buildings"] if x["id"] is not None]
    assert len(tagged) == 1
    assert tagged[0]["code"] == "A" and tagged[0]["height"] == 21.0  # 22 m snaps to 6 floors
    assert len(campus["buildings"]) == 3


def test_buildings_carry_style_fields(osm):
    styles = {"A": {"facade": "glass", "floors": 9, "verified": True}}
    campus, _ = build(osm, [b(0, "A", 0, 0)], {}, styles)
    by_code = {x.get("code"): x for x in campus["buildings"]}
    a = by_code["A"]
    assert a["facade"] == "glass" and a["floors"] == 9 and a["height"] == 31.5
    assert a["parapet"] is not None and isinstance(a["units"], list)
    background = [x for x in campus["buildings"] if x["id"] is None]
    assert all(x["facade"] in {"brick", "limestone", "concrete", "glass"} for x in background)
    assert sorted(x["floors"] for x in background) == [3, 4]  # default 12 m, and levels 4 on way 2


def test_style_variant_and_photo_facades_pass_through(osm):
    # Facades drawn from reference photos (quad, granite) and a fixed window
    # layout ("variant") reach campus.json unchanged.
    styles = {"A": {"facade": "granite", "variant": 1, "verified": True}}
    campus, _ = build(osm, [b(0, "A", 0, 0)], {}, styles)
    a = next(x for x in campus["buildings"] if x.get("code") == "A")
    assert a["facade"] == "granite" and a["variant"] == 1
    assert all("variant" not in x for x in campus["buildings"] if x["id"] is None)


def test_outlines_are_counter_clockwise(osm):
    from shapely.geometry import Polygon
    campus, _ = build(osm, [b(0, "A", 0, 0)], {})
    assert all(Polygon(x["outline"]).exterior.is_ccw for x in campus["buildings"])


def test_pitches_keep_size_direction_and_sport():
    from tools.build_campus import pitch_of
    from shapely.geometry import Polygon as P
    # 100 m x 60 m field, long side along x
    field = pitch_of([[0, 0], [100, 0], [100, 60], [0, 60]], {"leisure": "pitch", "sport": "soccer"})
    assert field["sport"] == "soccer"
    assert field["length"] == 100 and field["width"] == 60
    assert field["center"] == [50, 30]
    assert abs(field["angle"]) < 0.01 or abs(abs(field["angle"]) - 3.1416) < 0.01
    # same field turned 90 degrees: long side along y
    turned = pitch_of([[0, 0], [60, 0], [60, 100], [0, 100]], {"leisure": "pitch"})
    assert turned["sport"] == "other" and turned["length"] == 100
    assert abs(abs(turned["angle"]) - 1.5708) < 0.01


def test_pitches_listed_separately_from_parks(osm):
    from tools.build_campus import parse_osm
    pitch_nodes = [{"type": "node", "id": 900 + k, "lat": 42.3383406 + dy / 111320,
                    "lon": -71.0879537 + dx / 82286} for k, (dx, dy) in enumerate([(300, 0), (400, 0), (400, 60), (300, 60)])]
    pitch = {"type": "way", "id": 99, "nodes": [900, 901, 902, 903, 900],
             "tags": {"leisure": "pitch", "sport": "tennis"}}
    parsed = parse_osm({"elements": osm["elements"] + pitch_nodes + [pitch]})
    assert len(parsed["pitches"]) == 1 and parsed["pitches"][0]["sport"] == "tennis"
    assert len(parsed["green"]) == 1   # the park only


def test_walkway_surfaces():
    from tools.build_campus import footway_kind
    assert footway_kind({"highway": "footway", "surface": "paving_stones"}) == "brick"
    assert footway_kind({"highway": "footway", "surface": "brick"}) == "brick"
    assert footway_kind({"highway": "footway", "surface": "concrete"}) == "concrete"
    assert footway_kind({"highway": "footway", "footway": "sidewalk"}) == "concrete"
    assert footway_kind({"highway": "footway", "footway": "crossing"}) == "crossing"
    assert footway_kind({"highway": "footway"}) == "brick"          # untagged campus path
    assert footway_kind({"highway": "steps"}) == "concrete"


def test_walkways_carry_their_kind(osm):
    campus, _ = build(osm, [b(0, "A", 0, 0)], {})
    assert campus["footways"][0]["kind"] == "brick"
    assert len(campus["footways"][0]["points"]) >= 2


def test_lamps_along_brick_paths():
    from tools.build_campus import LAMP_SPACING, lamps_along
    paths = [{"kind": "brick", "points": [[0, 0], [100, 0]]},
             {"kind": "concrete", "points": [[0, 50], [100, 50]]}]
    lamps = lamps_along(paths)
    assert 3 <= len(lamps) <= 5                      # about every 25 m on the brick path only
    assert all(abs(abs(y) - 1.6) < 0.01 for _, y in lamps)
    xs = sorted(x for x, _ in lamps)
    assert all(b - a >= LAMP_SPACING - 0.01 for a, b in zip(xs, xs[1:]))
