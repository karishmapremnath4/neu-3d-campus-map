# Credits and licences

## Campus routing dataset

`data/buildings.csv` and `data/pathways.csv` (39 buildings, 151 pathways) were
built by Karishma Premnath in early November 2026 as her part of the EECE 7205
team project **Accessible Campus Route Planner**, made with Mithila Krishna
Shashikala at Northeastern University:
https://github.com/karishmapremnath4/Accessible-Campus-Route-Planner

The files are copied here unchanged. The pathway distances come from three
sources, named in the `source` column:

- `osm_routed` (139 rows): measured over the OpenStreetMap walkway network.
- `estimated` (11 rows): tunnels and the ISEC bridge, which OpenStreetMap does
  not map.
- `google_maps` (1 row): read from Google Maps walking directions.

## Map data

Building outlines, heights, walkways, roads, parks, sports pitches and trees
come from OpenStreetMap.

Map data © OpenStreetMap contributors, available under the
Open Database License (ODbL) 1.0: https://www.openstreetmap.org/copyright

The download is cached in `tools/cache/osm.json` and `tools/cache/trees.json`,
and the files built from it in `web/assets/` are covered by the same licence.

## Building reference photos

The look of Snell Library, Snell Engineering Center, Hayden Hall, Richards
Hall, Ell Hall and Dodge Hall was modelled by eye from reference photos. No
photo is included in this repository or drawn into the map.

## Software

| Library | Used for | Licence |
|---|---|---|
| [Three.js](https://threejs.org) 0.170.0 | 3D view in the browser (loaded from the jsDelivr CDN) | MIT |
| [pybind11](https://github.com/pybind/pybind11) 2.13.6 | Calling the C++ route engine from Python | BSD 3-Clause |
| [Catch2](https://github.com/catchorg/Catch2) 3.5.2 | C++ unit tests | Boost Software License 1.0 |
| [FastAPI](https://fastapi.tiangolo.com) 0.115.6 | Web server and route API | MIT |
| [Starlette](https://www.starlette.io) 0.41.3 | Used by FastAPI | BSD 3-Clause |
| [Uvicorn](https://www.uvicorn.org) 0.32.1 | Runs the server | BSD 3-Clause |
| [HTTPX](https://www.python-httpx.org) 0.28.1 | Server tests | BSD 3-Clause |
| [Requests](https://requests.readthedocs.io) 2.32.3 | Downloading OpenStreetMap data | Apache 2.0 |
| [Shapely](https://shapely.readthedocs.io) 2.0.6 | Building outline geometry | BSD 3-Clause |
| [NetworkX](https://networkx.org) 3.4.2 | Walkway graph for drawing routes | BSD 3-Clause |
| [NumPy](https://numpy.org) | Used by Shapely | BSD 3-Clause |
| [pytest](https://pytest.org) 8.3.4 | Python tests | MIT |

None of these libraries' source code is copied into this repository. Catch2 is
downloaded by CMake at build time, the Python packages are installed from
`requirements.txt`, and Three.js is loaded by the page.

## Inspiration

The idea of a walkable 3D campus map came from the SASTRA University 3D campus
map (https://sas.sastra.edu/3DCAMPUSMAP/). No code, models or artwork from it
are used here.
