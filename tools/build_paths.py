"""Give every pathway row a drawable line, written to web/assets/paths.json.

The dataset stores only a distance per pathway. This finds the walkway line
on OpenStreetMap between the two buildings so the route can be drawn (and
later driven) without cutting through other buildings. Distances shown to
users still come from the dataset; these lines are for display.

Run from the project root:  .venv/bin/python -m tools.build_paths
"""

import csv
import json
import math
from pathlib import Path

import networkx as nx

from tools.geo import to_local

ROOT = Path(__file__).resolve().parent.parent
MISMATCH = 0.10  # report rows whose drawn length differs from the dataset by more than this
NOT_WALKABLE = {"motorway", "motorway_link", "construction", "proposed", "bus_guideway",
                "raceway", "abandoned", "platform"}


def build_walk_graph(osm: dict) -> nx.Graph:
    """Walkable OSM ways as a graph. Nodes carry x, y; edges carry length in meters."""
    nodes = {e["id"]: to_local(e["lat"], e["lon"])
             for e in osm["elements"] if e["type"] == "node"}
    G = nx.Graph()
    for way in (e for e in osm["elements"] if e["type"] == "way"):
        tags = way.get("tags", {})
        kind = tags.get("highway")
        if kind is None or kind in NOT_WALKABLE or tags.get("foot") == "no":
            continue
        ids = [n for n in way["nodes"] if n in nodes]
        for a, b in zip(ids, ids[1:]):
            (ax, ay), (bx, by) = nodes[a], nodes[b]
            G.add_node(a, x=ax, y=ay)
            G.add_node(b, x=bx, y=by)
            G.add_edge(a, b, length=math.hypot(ax - bx, ay - by))
    return G


def _nearest(G: nx.Graph, xy) -> int:
    return min(G.nodes, key=lambda n: (G.nodes[n]["x"] - xy[0]) ** 2 + (G.nodes[n]["y"] - xy[1]) ** 2)


def walk_line(G: nx.Graph, a_xy, b_xy):
    """Connector from a_xy to the nearest walkway node, the shortest walkway
    route, and a connector to b_xy. None when the walkways do not connect."""
    start, end = _nearest(G, a_xy), _nearest(G, b_xy)
    try:
        route = nx.shortest_path(G, start, end, weight="length")
    except nx.NetworkXNoPath:
        return None
    middle = [(G.nodes[n]["x"], G.nodes[n]["y"]) for n in route]
    return [tuple(a_xy)] + middle + [tuple(b_xy)]


def _length(points) -> float:
    return sum(math.hypot(p[0] - q[0], p[1] - q[1]) for p, q in zip(points, points[1:]))


def _rounded(points) -> list:
    return [[round(x, 1), round(y, 1)] for x, y in points]


def build_paths(osm: dict, buildings: list[dict], pathways: list[dict], overrides: dict) -> list[dict]:
    """One entry per pathway row, points running from the row's `from` to its `to`."""
    G = build_walk_graph(osm)
    where = {b["id"]: (b["x"], b["y"]) for b in buildings}
    out = []
    for index, p in enumerate(pathways):
        a, b = where[int(p["from"])], where[int(p["to"])]
        tunnel = int(p["is_indoor"]) == 1
        walked = None
        override = overrides.get(str(index))
        if override == "straight":
            # No trustworthy walkway line: draw dashed instead of a wrong route.
            points, straight = [a, b], True
        elif override is not None:
            points, straight = override, False
        elif tunnel:
            points, straight = [a, b], True
        else:
            line = walk_line(G, a, b) if G.number_of_nodes() else None
            points, straight = (line, False) if line else ([a, b], True)
            if line:
                walked = points[1:-1]  # the dataset measures walkway to walkway
        if walked is None:
            walked = points
        out.append({"points": _rounded(points), "straight": straight, "tunnel": tunnel,
                    "stairs": int(p["has_stairs"]) == 1, "from": int(p["from"]), "to": int(p["to"]),
                    "length": round(_length(points), 1), "walk_length": round(_length(walked), 1)})
    return out


def mismatch_lines(paths: list[dict], pathways: list[dict], buildings: list[dict]) -> list[str]:
    """Rows where the drawn length and the dataset distance differ by more than MISMATCH."""
    code = {b["id"]: b["code"] for b in buildings}
    lines = []
    for index, (drawn, p) in enumerate(zip(paths, pathways)):
        distance = float(p["distance"])
        walked = drawn.get("walk_length", drawn["length"])
        if distance > 0 and abs(walked - distance) / distance > MISMATCH:
            kind = "tunnel" if drawn["tunnel"] else ("straight" if drawn["straight"] else "walkway")
            lines.append(f"row {index} {code[int(p['from'])]} -> {code[int(p['to'])]} "
                         f"dataset={distance:.0f} drawn={walked:.0f} ({kind}, {p['source']})")
    return lines


def _read_csv(path: Path) -> list[dict]:
    with open(path, newline="") as f:
        return list(csv.DictReader(f))


def main() -> None:
    osm = json.loads((ROOT / "tools/cache/osm.json").read_text())
    buildings = [{"id": int(r["id"]), "code": r["code"], "x": float(r["x"]), "y": float(r["y"])}
                 for r in _read_csv(ROOT / "data/buildings.csv")]
    pathways = _read_csv(ROOT / "data/pathways.csv")
    overrides = json.loads((ROOT / "tools/path_overrides.json").read_text())
    paths = build_paths(osm, buildings, pathways, overrides)
    (ROOT / "web/assets/paths.json").write_text(json.dumps(paths, separators=(",", ":")))
    lines = mismatch_lines(paths, pathways, buildings)
    (ROOT / "tools/path_check.txt").write_text(
        "Pathways whose drawn line differs from the dataset distance by more than 10 percent.\n"
        "The dataset distance is what routing uses; this list is for checking only.\n\n"
        + "\n".join(lines) + "\n")
    straight = sum(1 for p in paths if p["straight"] and not p["tunnel"])
    print(f"wrote web/assets/paths.json: {len(paths)} rows, "
          f"{sum(p['tunnel'] for p in paths)} tunnels, {straight} outdoor rows with no walkway")
    print(f"wrote tools/path_check.txt: {len(lines)} rows over 10 percent")


if __name__ == "__main__":
    main()
