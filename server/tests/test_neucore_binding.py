from pathlib import Path

import pytest

from server import neucore

DATA = Path(__file__).resolve().parents[2] / "data"


@pytest.fixture(scope="module")
def g():
    return neucore.Graph.load(str(DATA / "buildings.csv"), str(DATA / "pathways.csv"))


def test_graph_from_python(g):
    assert len(g.buildings()) == 39
    assert len(g.pathways()) == 151
    assert g.buildings()[0].code == "SL"
    assert g.find_by_code("EXP") == 9
    p = g.pathways()[0]
    assert (p.from_, p.to, p.distance, p.is_closed) == (0, 1, 72, True)


def test_route_from_python(g):
    r = neucore.a_star(g, 0, 2, neucore.RouteMode.Standard)
    assert r.found and r.buildings[0] == 0 and r.buildings[-1] == 2 and r.distance > 0
    assert len(r.pathways) == len(r.buildings) - 1


def test_exclude_indoor_keyword(g):
    r = neucore.a_star(g, 0, 1, neucore.RouteMode.PreferIndoor, exclude_indoor=True)
    assert all(not g.pathways()[i].is_indoor for i in r.pathways)


def test_bad_id_raises_index_error(g):
    with pytest.raises(IndexError):
        neucore.a_star(g, 0, 99, neucore.RouteMode.Standard)


def test_bad_file_raises(g):
    with pytest.raises(RuntimeError, match="missing.csv"):
        neucore.Graph.load("missing.csv", str(DATA / "pathways.csv"))
