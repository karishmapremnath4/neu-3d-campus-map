from types import SimpleNamespace as NS

from server.routes import join_route

# Two rows: 0 joins buildings 0->1, 1 joins buildings 2->1 (stored the other way round).
PATHWAYS = [NS(from_=0, to=1, has_stairs=False, distance=10.0),
            NS(from_=2, to=1, has_stairs=True, distance=10.0)]
PATHS = [
    {"points": [[0, 0], [5, 0], [10, 0]], "straight": False, "tunnel": False},
    {"points": [[20, 0], [15, 0], [10, 0]], "straight": True, "tunnel": False},
]


def test_reversed_segment_runs_the_right_way():
    out = join_route(NS(buildings=[0, 1, 2], pathways=[0, 1]), PATHWAYS, PATHS)
    assert out["segments"][1]["points"] == [[10, 0], [15, 0], [20, 0]]
    assert out["segments"][1]["straight"] is True


def test_polyline_does_not_repeat_joints():
    out = join_route(NS(buildings=[0, 1, 2], pathways=[0, 1]), PATHWAYS, PATHS)
    assert out["polyline"] == [[0, 0], [5, 0], [10, 0], [15, 0], [20, 0]]


def test_route_travelled_backwards():
    out = join_route(NS(buildings=[1, 0], pathways=[0]), PATHWAYS, PATHS)
    assert out["polyline"] == [[10, 0], [5, 0], [0, 0]]


def test_empty_route():
    out = join_route(NS(buildings=[4], pathways=[]), PATHWAYS, PATHS)
    assert out == {"polyline": [], "segments": []}


def test_segments_say_where_the_stairs_are():
    out = join_route(NS(buildings=[0, 1, 2], pathways=[0, 1]), PATHWAYS, PATHS)
    assert [seg["stairs"] for seg in out["segments"]] == [False, True]
    # Each segment names the two buildings it joins, in travel order.
    assert [(seg["from"], seg["to"]) for seg in out["segments"]] == [(0, 1), (1, 2)]
    assert [seg["distance"] for seg in out["segments"]] == [10.0, 10.0]
