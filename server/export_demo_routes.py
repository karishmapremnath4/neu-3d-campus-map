"""Precompute every route for the offline demo, one file per route option:
web/assets/demo_routes.json (standard), demo_routes_no_stairs.json and
demo_routes_prefer_indoor.json. The page does not draw the polyline, so it
is left out to keep the files small.

The page falls back to this table when the server is not running, so the
project can be shown from a static link.

Run from the project root:  .venv/bin/python -m server.export_demo_routes
"""

import json

from server import neucore
from server.app import ROOT, route_json


def main() -> None:
    graph = neucore.Graph.load(str(ROOT / "data/buildings.csv"), str(ROOT / "data/pathways.csv"))
    paths = json.loads((ROOT / "web/assets/paths.json").read_text())
    n = len(graph.buildings())
    for mode, name in (("standard", "demo_routes.json"), ("no_stairs", "demo_routes_no_stairs.json"),
                       ("prefer_indoor", "demo_routes_prefer_indoor.json")):
        table = {}
        for a in range(n):
            for b in range(n):
                if a != b:
                    route = route_json(graph, paths, a, b, mode)
                    route.pop("polyline")
                    table[f"{a}-{b}"] = route
        out = ROOT / "web/assets" / name
        out.write_text(json.dumps(table, separators=(",", ":")))
        print(f"wrote {out.relative_to(ROOT)}: {len(table)} routes, {out.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
