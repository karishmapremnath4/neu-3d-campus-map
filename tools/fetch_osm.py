"""Download campus map data from OpenStreetMap once, into tools/cache/osm.json.

Run from the project root:  .venv/bin/python -m tools.fetch_osm [--refresh]

The cache is committed so later builds work offline and give the same result.
Map data (c) OpenStreetMap contributors, ODbL.
"""

import argparse
import json
import sys
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "tools/cache/osm.json"
ENDPOINT = "https://overpass-api.de/api/interpreter"
SOUTH, WEST, NORTH, EAST = 42.3330, -71.0960, 42.3430, -71.0820

QUERY = f"""
[out:json][timeout:90];
(
  way["building"]({SOUTH},{WEST},{NORTH},{EAST});
  relation["building"]({SOUTH},{WEST},{NORTH},{EAST});
  way["highway"]({SOUTH},{WEST},{NORTH},{EAST});
  way["leisure"~"^(park|pitch)$"]({SOUTH},{WEST},{NORTH},{EAST});
  way["landuse"="grass"]({SOUTH},{WEST},{NORTH},{EAST});
);
out body;
>;
out skel qt;
"""


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="overwrite an existing cache")
    args = parser.parse_args()
    if CACHE.exists() and not args.refresh:
        print(f"{CACHE.relative_to(ROOT)} already exists; pass --refresh to download again")
        return 1
    response = requests.post(ENDPOINT, data={"data": QUERY}, timeout=120,
                             headers={"User-Agent": "neu-3d-campus-map/0.1"})
    response.raise_for_status()
    data = response.json()
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps(data, separators=(",", ":")))
    kinds: dict = {}
    for e in data["elements"]:
        kinds[e["type"]] = kinds.get(e["type"], 0) + 1
    print(f"wrote {CACHE.relative_to(ROOT)}: {kinds}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
