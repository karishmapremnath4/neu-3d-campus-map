"""Campus map server: buildings and routes over HTTP, plus the 3D page.

Run from the project root:  .venv/bin/uvicorn server.app:app --port 8000
"""

import json
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.staticfiles import StaticFiles

from server import neucore
from server.routes import join_route

ROOT = Path(__file__).resolve().parent.parent
MODES = {
    "standard": neucore.RouteMode.Standard,
    "no_stairs": neucore.RouteMode.NoStairs,
    "prefer_indoor": neucore.RouteMode.PreferIndoor,
}


def route_json(graph, paths, from_id: int, to_id: int, mode: str) -> dict:
    """The /api/route body. Raises KeyError for a bad mode, IndexError for a bad id."""
    result = neucore.a_star(graph, from_id, to_id, MODES[mode])
    if not result.found:
        return {"found": False, "buildings": [], "distance": 0, "nodes_expanded": result.nodes_expanded,
                "stairs": {"count": 0, "between": []}, "step_free": None,
                "polyline": [], "segments": []}
    joined = join_route(result, graph.pathways(), paths)
    stairs = [s for s in joined["segments"] if s["stairs"]]
    # When the shortest route has stairs, also say what avoiding them costs.
    step_free = None
    if stairs:
        alt = neucore.a_star(graph, from_id, to_id, MODES["no_stairs"])
        step_free = {"found": alt.found, "distance": alt.distance if alt.found else None}
    return {"found": True, "buildings": list(result.buildings), "distance": result.distance,
            "nodes_expanded": result.nodes_expanded,
            "stairs": {"count": len(stairs), "between": [[s["from"], s["to"]] for s in stairs]},
            "step_free": step_free, **joined}


def create_app(pathways_csv: Path = ROOT / "data/pathways.csv") -> FastAPI:
    graph = neucore.Graph.load(str(ROOT / "data/buildings.csv"), str(pathways_csv))
    paths = json.loads((ROOT / "web/assets/paths.json").read_text())
    if len(paths) != len(graph.pathways()):
        raise RuntimeError("web/assets/paths.json does not match the pathway file; "
                           "run .venv/bin/python -m tools.build_paths")

    app = FastAPI(title="Northeastern 3D campus map")

    @app.get("/api/buildings")
    def buildings():
        return [{"id": b.id, "code": b.code, "name": b.name, "x": b.x, "y": b.y}
                for b in graph.buildings()]

    @app.get("/api/route")
    def route(from_id: int = Query(alias="from"), to_id: int = Query(alias="to"),
              mode: str = "standard"):
        if mode not in MODES:
            raise HTTPException(400, f"unknown mode '{mode}', use one of: {', '.join(MODES)}")
        try:
            return route_json(graph, paths, from_id, to_id, mode)
        except IndexError:
            raise HTTPException(400, f"no building with id {from_id} or {to_id}")

    @app.middleware("http")
    async def revalidate_page_files(request, call_next):
        # no-cache = "check with the server before reusing", so an updated
        # page or script is picked up on the next load.
        response = await call_next(request)
        if not request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-cache"
        return response

    app.mount("/", StaticFiles(directory=ROOT / "web", html=True), name="web")
    return app


app = create_app()
