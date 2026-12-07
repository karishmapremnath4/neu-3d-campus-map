import pytest
from fastapi.testclient import TestClient

from server.app import ROOT, create_app


@pytest.fixture(scope="module")
def client():
    return TestClient(create_app())


@pytest.fixture(scope="module")
def stairs_only_client():
    return TestClient(create_app(pathways_csv=ROOT / "data/test/stairs_only_pathways.csv"))


def test_buildings(client):
    r = client.get("/api/buildings")
    assert r.status_code == 200
    body = r.json()
    assert len(body) == 39
    assert body[0] == {"id": 0, "code": "SL", "name": "Snell Library", "x": -17, "y": 17}


def test_route_snell_to_ell(client):
    j = client.get("/api/route", params={"from": 0, "to": 2, "mode": "standard"}).json()
    assert j["found"] is True
    assert j["buildings"][0] == 0 and j["buildings"][-1] == 2
    assert j["polyline"][0] == pytest.approx([-17, 17], abs=0.5)
    assert len(j["segments"]) == len(j["buildings"]) - 1
    assert j["distance"] > 0 and j["nodes_expanded"] >= 1


def test_each_mode_accepted(client):
    for mode in ("standard", "no_stairs", "prefer_indoor"):
        r = client.get("/api/route", params={"from": 0, "to": 8, "mode": mode})
        assert r.status_code == 200 and r.json()["found"] is True


def test_mode_defaults_to_standard(client):
    assert client.get("/api/route", params={"from": 0, "to": 2}).json()["found"] is True


def test_same_building(client):
    j = client.get("/api/route", params={"from": 4, "to": 4, "mode": "standard"}).json()
    assert j["found"] is True and j["distance"] == 0
    assert j["buildings"] == [4] and j["segments"] == [] and j["polyline"] == []


def test_bad_mode_400(client):
    r = client.get("/api/route", params={"from": 0, "to": 2, "mode": "fast"})
    assert r.status_code == 400 and "mode" in r.json()["detail"]


def test_bad_id_400(client):
    r = client.get("/api/route", params={"from": 0, "to": 99, "mode": "standard"})
    assert r.status_code == 400 and "building" in r.json()["detail"]


def test_no_route_is_found_false(stairs_only_client):
    r = stairs_only_client.get("/api/route", params={"from": 0, "to": 9, "mode": "no_stairs"})
    assert r.status_code == 200
    j = r.json()
    assert j["found"] is False and j["buildings"] == [] and j["polyline"] == []


def test_index_served(client):
    r = client.get("/")
    assert r.status_code == 200 and "js/main.js" in r.text


def test_assets_served(client):
    assert client.get("/assets/campus.json").status_code == 200


def test_page_files_are_revalidated(client):
    # Browsers must check for a newer copy, or they keep running old JavaScript.
    for path in ("/", "/js/main.js", "/assets/campus.json"):
        assert client.get(path).headers.get("cache-control") == "no-cache"


def test_route_with_stairs_offers_a_step_free_one(client):
    # Snell Library (0) to ISEC (8): the dataset's only stairs row.
    j = client.get("/api/route", params={"from": 0, "to": 8, "mode": "standard"}).json()
    assert j["stairs"]["count"] == sum(s["stairs"] for s in j["segments"]) >= 1
    alt = j["step_free"]
    assert alt["found"] is True and alt["distance"] >= j["distance"]
    assert alt["distance"] == client.get("/api/route", params={"from": 0, "to": 8, "mode": "no_stairs"}).json()["distance"]


def test_route_without_stairs_needs_no_alternative(client):
    j = client.get("/api/route", params={"from": 0, "to": 2, "mode": "standard"}).json()
    assert j["stairs"]["count"] == 0 and j["step_free"] is None


def test_no_stairs_mode_never_has_stairs(client):
    j = client.get("/api/route", params={"from": 0, "to": 8, "mode": "no_stairs"}).json()
    assert j["stairs"]["count"] == 0 and j["step_free"] is None
