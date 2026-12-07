from shapely.geometry import Point, Polygon

from tools.build_trees import (fill_green, green_areas, tree_size, trees_from_osm)
from tools.geo import M_PER_DEG_LAT, M_PER_DEG_LON, ORIGIN_LAT, ORIGIN_LON


def node(id_, x, y, tags=None):
    e = {"type": "node", "id": id_, "lat": ORIGIN_LAT + y / M_PER_DEG_LAT,
         "lon": ORIGIN_LON + x / M_PER_DEG_LON}
    if tags:
        e["tags"] = tags
    return e


def square_way(way_id, first_node, cx, cy, half, tags):
    nodes = [node(first_node + k, cx + dx * half, cy + dy * half)
             for k, (dx, dy) in enumerate([(-1, -1), (1, -1), (1, 1), (-1, 1)])]
    way = {"type": "way", "id": way_id, "nodes": [n["id"] for n in nodes] + [nodes[0]["id"]], "tags": tags}
    return nodes, way


def test_single_trees_are_read():
    osm = {"elements": [node(1, 10, 20, {"natural": "tree"}), node(2, 5, 5, {"amenity": "bench"})]}
    trees = trees_from_osm(osm)
    assert len(trees) == 1
    assert abs(trees[0][0] - 10) < 0.01 and abs(trees[0][1] - 20) < 0.01


def test_tree_rows_get_a_tree_every_8_m():
    a, b = node(1, 0, 0), node(2, 40, 0)
    row = {"type": "way", "id": 9, "nodes": [1, 2], "tags": {"natural": "tree_row"}}
    trees = trees_from_osm({"elements": [a, b, row]})
    assert len(trees) == 6  # 0, 8, 16, 24, 32, 40


def test_osm_height_is_used():
    h, r = tree_size({"height": "18"}, 1)
    assert h == 18.0 and r > 0


def test_sizes_are_seeded_and_in_range():
    sizes = [tree_size({}, s) for s in range(50)]
    assert sizes == [tree_size({}, s) for s in range(50)]
    assert all(7 <= h <= 15 and 2.2 <= r <= 4.6 for h, r in sizes)


def test_parks_and_grass_are_green_but_pitches_are_not():
    n1, park = square_way(1, 100, 0, 0, 20, {"leisure": "park"})
    n2, grass = square_way(2, 200, 100, 0, 20, {"landuse": "grass"})
    n3, pitch = square_way(3, 300, 200, 0, 20, {"leisure": "pitch"})
    areas = green_areas({"elements": n1 + n2 + n3 + [park, grass, pitch]})
    centers = sorted(round(p.centroid.x) for p in areas)
    assert centers == [0, 100]


def test_fill_keeps_trees_inside_and_off_buildings_and_roads():
    park = Polygon([(0, 0), (100, 0), (100, 100), (0, 100)])
    building = Polygon([(40, 40), (60, 40), (60, 60), (40, 60)])
    road = [[(0, 80), (100, 80)]]
    trees = fill_green([park], [building], road, seed=3)
    assert len(trees) > 20
    for x, y in trees:
        p = Point(x, y)
        assert park.contains(p)
        assert building.distance(p) >= 2.0
        assert abs(y - 80) >= 4.0


def test_fill_is_stable():
    park = Polygon([(0, 0), (60, 0), (60, 60), (0, 60)])
    assert fill_green([park], [], [], seed=5) == fill_green([park], [], [], seed=5)


def test_street_trees_line_both_sides_of_a_street():
    from tools.build_trees import STREET_OFFSET, street_trees
    road = [[(0, 0), (240, 0)]]
    trees = street_trees(road, [], seed=1)
    north = [t for t in trees if t[1] > 0]
    south = [t for t in trees if t[1] < 0]
    assert north and south
    assert all(abs(abs(y) - STREET_OFFSET) < 0.2 for _, y in trees)
    assert 20 <= len(trees) <= 40   # about every 12 m per side, with gaps


def test_street_trees_keep_off_buildings():
    from tools.build_trees import street_trees
    building = Polygon([(50, 2), (150, 2), (150, 40), (50, 40)])
    trees = street_trees([[(0, 0), (240, 0)]], [building], seed=1)
    assert all(building.distance(Point(x, y)) >= 2.0 for x, y in trees)
