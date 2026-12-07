"""Download mapped trees from OpenStreetMap once, into tools/cache/trees.json.

Run from the project root:  .venv/bin/python -m tools.fetch_trees [--refresh]

Map data (c) OpenStreetMap contributors, ODbL.
"""

import argparse
import json
import sys

import requests

from tools.fetch_osm import EAST, ENDPOINT, NORTH, ROOT, SOUTH, WEST

CACHE = ROOT / "tools/cache/trees.json"
QUERY = f"""
[out:json][timeout:90];
(
  node["natural"="tree"]({SOUTH},{WEST},{NORTH},{EAST});
  way["natural"="tree_row"]({SOUTH},{WEST},{NORTH},{EAST});
  way["natural"="wood"]({SOUTH},{WEST},{NORTH},{EAST});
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
    CACHE.write_text(json.dumps(data, separators=(",", ":")))
    trees = sum(1 for e in data["elements"] if e.get("tags", {}).get("natural") == "tree")
    print(f"wrote {CACHE.relative_to(ROOT)}: {len(data['elements'])} elements, {trees} single trees")
    return 0


if __name__ == "__main__":
    sys.exit(main())
