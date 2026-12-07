# Northeastern 3D Campus Map

A walkable 3D map of Northeastern University's Boston campus that runs in the
browser. Pick two buildings and it finds the shortest walking route, tells you
whether the route has stairs, and offers a step-free route when it does. The
routes are planned by an A* search written in C++.

Live page: https://karishmapremnath4.github.io/neu-3d-campus-map/

## What it does

- **Shortest route** between any two of the 39 campus buildings, with three
  options: standard, no stairs, and prefer indoor (uses the tunnels). The
  panel shows the walking distance, the time, and the buildings passed.
- **Stairs**: every route says whether it has stairs and between which
  buildings. Those parts are drawn in amber, a "Show me where" link flies to
  the staircase, and the step-free alternative is shown with its extra length.
  The Stairs button lights up every staircase on the map.
- **3D campus**: 642 buildings from OpenStreetMap outlines, the 39 campus
  buildings drawn in their real materials (red brick, pale glazed brick,
  granite, glass), entrance steps, green lawns, low-poly trees, brick
  walkways, crosswalks, lamp posts and sports pitches.
- **Building names** painted on each roof and on a plaque by the entrance, so
  they stay on their building as the camera moves.
- **Walk mode** at eye level with an on-screen joystick (mouse or finger) or
  W A S D. Buildings and tree trunks are solid.
- **Grand Tour** flies from building to building, starting at Snell Library.
- Search by name or code, a compass that points north, full screen, and a
  phone layout.

## How it is built

| Part | Language | What it does |
|---|---|---|
| `core/` | C++17 | Loads the campus graph and runs A*. Tested with Catch2. |
| `core/bindings/` | C++ (pybind11) | Makes the C++ code callable from Python as `neucore`. |
| `server/` | Python (FastAPI) | Serves `/api/buildings`, `/api/route` and the page. |
| `tools/` | Python | Builds the 3D campus and the drawn walkway lines from OpenStreetMap data. |
| `web/` | JavaScript (Three.js) | The 3D map. |

### Routing

The campus is a graph of 39 buildings and 151 pathways (`data/`). Each pathway
has a walking distance and flags for stairs, closed, and indoor (tunnel).

- **Standard** finds the shortest walk and skips closed pathways.
- **No stairs** also skips any pathway with steps.
- **Prefer indoor** counts outdoor pathways at 1.5 times their length, so a
  tunnel wins when it is not much longer.

A* uses the straight-line distance to the goal as its estimate. That estimate
never overshoots, because no pathway in the dataset is shorter than the
straight line between its two buildings (a test checks this). The tests also
compare A* with a plain Dijkstra search for every pair of buildings in every
mode.

When the shortest route has stairs, the server runs A* again with the no
stairs option and reports the step-free distance.

### Without a server

The live page has no server behind it. `server/export_demo_routes.py` runs the
C++ engine for every pair of buildings in all three options (1,482 routes
each) and saves the results in `web/assets/`, so the page gives the same
answers on any static host.

### Buildings

OpenStreetMap records floors for only about one building in six and colours
for almost none, so most of the look is generated (`tools/building_style.py`).
Height comes from a verified style entry, then OpenStreetMap `height` or
`building:levels`, then 12 m, snapped to whole 3.5 m floors.
`tools/building_styles.json` sets the look of each campus building; entries
marked `"verified": true` were checked against reference photos.

### Drawing the routes

The dataset stores a distance for each pathway but not its shape, so
`tools/build_paths.py` finds the matching OpenStreetMap walkway and saves that
line for drawing. Routing always uses the dataset distance.
`tools/path_check.txt` lists pathways where the two differ by more than 10
percent.

## Running it

Needs CMake and Python 3.12. On a Mac with Homebrew:

```bash
brew install cmake python@3.12
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

Build the C++ library, its tests and the Python module, then run the tests:

```bash
cmake -S core -B build -DPython_EXECUTABLE=$PWD/.venv/bin/python -Dpybind11_DIR=$(.venv/bin/python -m pybind11 --cmakedir)
cmake --build build
ctest --test-dir build
.venv/bin/pytest
```

Start the server and open http://localhost:8000:

```bash
.venv/bin/uvicorn server.app:app --port 8000
```

Or serve the static page with no server behind it:

```bash
python3 -m http.server 8001 --directory web
```

To rebuild the map data from the cached OpenStreetMap download:

```bash
.venv/bin/python -m tools.build_campus
.venv/bin/python -m tools.build_paths
.venv/bin/python -m server.export_demo_routes
```

## Data and credits

- The campus routing dataset was built by Karishma Premnath as her part of the
  EECE 7205 team project
  [Accessible Campus Route Planner](https://github.com/karishmapremnath4/Accessible-Campus-Route-Planner),
  made with Mithila Krishna Shashikala.
- Map data © OpenStreetMap contributors, under the Open Database License.
- Every library used and its licence is listed in [CREDITS.md](CREDITS.md).

## Next

- Stage 2: a simulated wheeled robot that drives the route, steered by pure
  pursuit and PID from a Kalman filter estimate.
- Stage 3: ESP32 firmware that reads an IMU and GPS and runs the Kalman filter
  on the chip, shown live on the map.

## Licence

The code is under the MIT License (see [LICENSE](LICENSE)). The map data in
`web/assets/` and `tools/cache/` comes from OpenStreetMap and stays under the
Open Database License; see [CREDITS.md](CREDITS.md).
