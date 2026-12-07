import json
from pathlib import Path

import pytest

from tools.build_paths import build_paths, build_walk_graph, mismatch_lines, walk_line
from tools.geo import M_PER_DEG_LAT, M_PER_DEG_LON, ORIGIN_LAT, ORIGIN_LON

ROOT = Path(__file__).resolve().parents[2]


def osm_from_lines(lines):
    """Tiny Overpass-style dict: each item is (highway type, [(x, y), ...])."""
    elements, next_id = [], [1000]
    seen = {}

    def node(x, y):
        if (x, y) in seen:
            return seen[(x, y)]
        next_id[0] += 1
        seen[(x, y)] = next_id[0]
        elements.append({"type": "node", "id": next_id[0],
                         "lat": ORIGIN_LAT + y / M_PER_DEG_LAT, "lon": ORIGIN_LON + x / M_PER_DEG_LON})
        return next_id[0]

    for k, (kind, pts) in enumerate(lines):
        elements.append({"type": "way", "id": k + 1, "nodes": [node(x, y) for x, y in pts],
                         "tags": {"highway": kind}})
    return {"elements": elements}


def row(f, t, distance, indoor=0, source="osm_routed"):
    return {"from": f, "to": t, "distance": distance, "has_stairs": 0, "is_closed": 0,
            "is_indoor": indoor, "source": source}


BUILDINGS = [{"id": 0, "code": "A", "x": 0.0, "y": -5.0},
             {"id": 1, "code": "B", "x": 100.0, "y": 105.0},
             {"id": 2, "code": "C", "x": 500.0, "y": 500.0}]

# An L-shaped footway: east along y=0, then north along x=100.
L_OSM = osm_from_lines([("footway", [(0, 0), (50, 0), (100, 0), (100, 50), (100, 100)])])


def close(p, q, tol=0.2):
    return abs(p[0] - q[0]) < tol and abs(p[1] - q[1]) < tol


def test_walk_line_starts_and_ends_at_buildings():
    G = build_walk_graph(L_OSM)
    line = walk_line(G, (0, -5), (100, 105))
    assert close(line[0], (0, -5))
    assert close(line[-1], (100, 105))


def test_walk_line_follows_footway():
    G = build_walk_graph(L_OSM)
    line = walk_line(G, (0, -5), (100, 105))
    assert any(close(p, (100, 0)) for p in line)  # goes round the corner


def test_walk_line_none_when_disconnected():
    osm = osm_from_lines([("footway", [(0, 0), (10, 0)]), ("footway", [(400, 400), (410, 400)])])
    G = build_walk_graph(osm)
    assert walk_line(G, (0, -2), (405, 402)) is None


def test_roads_count_as_walkable():
    G = build_walk_graph(osm_from_lines([("residential", [(0, 0), (50, 0)])]))
    assert G.number_of_edges() == 1


def test_indoor_rows_are_straight_tunnels():
    paths = build_paths(L_OSM, BUILDINGS, [row(0, 1, 160, indoor=1)], {})
    assert paths[0]["tunnel"] is True and paths[0]["straight"] is True
    assert len(paths[0]["points"]) == 2


def test_outdoor_row_follows_walkway():
    paths = build_paths(L_OSM, BUILDINGS, [row(0, 1, 210)], {})
    p = paths[0]
    assert p["straight"] is False and p["tunnel"] is False
    assert p["length"] == pytest.approx(5 + 100 + 100 + 5, abs=0.5)


def test_unroutable_row_falls_back_to_straight():
    # A and C snap to two walkway pieces that never meet
    osm =osm_from_lines([("footway", [(0, 0), (10, 0)]), ("footway", [(500, 490), (510, 490)])])
    paths = build_paths(osm, BUILDINGS, [row(0, 2, 700)], {})
    assert paths[0]["straight"] is True and paths[0]["tunnel"] is False


def test_override_points_used():
    pts = [[0, -5], [-20, 50], [100, 105]]
    paths = build_paths(L_OSM, BUILDINGS, [row(0, 1, 210)], {"0": pts})
    assert paths[0]["points"] == pts
    assert paths[0]["straight"] is False


def test_override_straight_draws_dashed_line():
    paths = build_paths(L_OSM, BUILDINGS, [row(0, 1, 210)], {"0": "straight"})
    assert paths[0]["straight"] is True and paths[0]["tunnel"] is False
    assert paths[0]["points"] == [[0, -5], [100, 105]]


def test_real_bridge_and_google_rows_are_dashed():
    out = ROOT / "web/assets/paths.json"
    paths = json.loads(out.read_text())
    for index in (6, 7, 11):  # Snell-ISEC bridge rows and the Google Maps row
        assert paths[index]["straight"] is True


def test_check_lists_big_mismatches():
    paths = [{"points": [[0, 0], [150, 0]], "straight": False, "tunnel": False, "length": 150.0}]
    lines = mismatch_lines(paths, [row(0, 1, 100)], BUILDINGS)
    assert len(lines) == 1 and "A" in lines[0] and "B" in lines[0]
    assert mismatch_lines(paths, [row(0, 1, 145)], BUILDINGS) == []


def test_walk_length_leaves_out_connectors():
    paths = build_paths(L_OSM, BUILDINGS, [row(0, 1, 200)], {})
    assert paths[0]["walk_length"] == pytest.approx(200, abs=0.5)  # 210 minus two 5 m connectors


def test_check_compares_walkway_part_only():
    paths = [{"points": [[0, 0], [150, 0]], "straight": False, "tunnel": False,
              "length": 150.0, "walk_length": 100.0}]
    assert mismatch_lines(paths, [row(0, 1, 100)], BUILDINGS) == []


def test_every_real_row_has_an_entry():
    out = ROOT / "web/assets/paths.json"
    if not out.exists():
        pytest.skip("paths.json not built yet")
    assert len(json.loads(out.read_text())) == 151


def test_rows_carry_their_stairs_flag():
    stairs = dict(row(0, 1, 210), has_stairs="1")
    paths = build_paths(L_OSM, BUILDINGS, [row(0, 1, 210), stairs], {})
    assert [p["stairs"] for p in paths] == [False, True]
    assert (paths[1]["from"], paths[1]["to"]) == (0, 1)
