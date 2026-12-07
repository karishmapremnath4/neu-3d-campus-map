import pytest
from shapely.geometry import Polygon

from tools.building_style import (FLOOR, ccw, parapet, resolve_facade, resolve_height,
                                  rooftop_units)

SQUARE_CW = [[0, 0], [0, 40], [40, 40], [40, 0]]   # clockwise
SQUARE_CCW = [[0, 0], [40, 0], [40, 40], [0, 40]]


# ---- heights ---------------------------------------------------------------

def test_verified_style_beats_osm():
    h, floors, source = resolve_height({"height": "60"}, {"floors": 4, "verified": True})
    assert (h, floors, source) == (4 * FLOOR, 4, "style (verified)")


def test_osm_height_beats_levels_and_unverified_style():
    h, floors, source = resolve_height({"height": "21", "building:levels": "9"},
                                       {"floors": 3, "verified": False})
    assert source == "osm height"
    assert floors == 6 and h == 6 * FLOOR  # 21 m snaps to 6 floors of 3.5 m


def test_osm_levels_beat_unverified_style():
    h, floors, source = resolve_height({"building:levels": "5"}, {"floors": 3, "verified": False})
    assert (h, floors, source) == (5 * FLOOR, 5, "osm levels")


def test_unverified_style_used_when_osm_has_nothing():
    h, floors, source = resolve_height({}, {"floors": 3, "verified": False})
    assert (h, floors, source) == (3 * FLOOR, 3, "style (unverified)")


def test_default_when_nothing_known():
    h, floors, source = resolve_height({}, None)
    assert source == "default" and floors == 3 and h == 3 * FLOOR  # 12 m -> 3 floors


def test_height_never_below_one_floor():
    h, floors, _ = resolve_height({"height": "1"}, None)
    assert floors == 1 and h == FLOOR


def test_bad_osm_numbers_are_skipped():
    _, floors, source = resolve_height({"height": "tall", "building:levels": "4"}, None)
    assert (floors, source) == (4, "osm levels")


# ---- facades ---------------------------------------------------------------

def test_style_facade_wins():
    assert resolve_facade({"building:material": "brick"}, {"facade": "glass"}, 1) == "glass"


def test_osm_material_used():
    assert resolve_facade({"building:material": "glass"}, None, 1) == "glass"
    assert resolve_facade({"building:material": "stone"}, None, 1) == "limestone"


def test_seeded_facade_is_stable():
    picks = [resolve_facade({}, None, osm_id) for osm_id in range(400)]
    again = [resolve_facade({}, None, osm_id) for osm_id in range(400)]
    assert picks == again
    assert set(picks) == {"brick", "limestone", "concrete", "glass"}
    assert picks.count("brick") > picks.count("glass")


# ---- orientation -----------------------------------------------------------

def test_ccw_flips_clockwise_ring():
    out = ccw(SQUARE_CW)
    assert Polygon(out).exterior.is_ccw


def test_ccw_keeps_counter_clockwise_ring():
    assert ccw(SQUARE_CCW) == SQUARE_CCW


# ---- parapet ---------------------------------------------------------------

def test_parapet_inner_ring_inside_outer():
    outer, inner = parapet(SQUARE_CCW)
    assert Polygon(outer).contains(Polygon(inner))
    assert Polygon(outer).area - Polygon(inner).area == pytest.approx(4 * 40 * 0.5 - 4 * 0.25, rel=0.02)


def test_no_parapet_on_tiny_roof():
    assert parapet([[0, 0], [1.5, 0], [1.5, 1.5], [0, 1.5]]) is None


# ---- rooftop units ---------------------------------------------------------

def test_units_inside_roof():
    roof = Polygon(SQUARE_CCW).buffer(-0.5)
    for x, y, w, d, h in rooftop_units(SQUARE_CCW, 7):
        box = Polygon([[x - w / 2, y - d / 2], [x + w / 2, y - d / 2],
                       [x + w / 2, y + d / 2], [x - w / 2, y + d / 2]])
        assert roof.contains(box)
        assert 3 <= w <= 8 and 3 <= d <= 8 and 1.5 <= h <= 3


def test_units_are_stable_per_building():
    assert rooftop_units(SQUARE_CCW, 7) == rooftop_units(SQUARE_CCW, 7)


def test_some_large_roofs_get_units():
    assert any(rooftop_units(SQUARE_CCW, osm_id) for osm_id in range(20))


def test_small_roof_gets_no_units():
    small = [[0, 0], [15, 0], [15, 15], [0, 15]]  # 225 m2
    assert all(rooftop_units(small, osm_id) == [] for osm_id in range(20))
