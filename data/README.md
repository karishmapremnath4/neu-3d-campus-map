# Campus data

Karishma Premnath built this dataset in early November 2026 as her part of the
EECE 7205 team project Accessible Campus Route Planner, made with Mithila
Krishna Shashikala
(https://github.com/karishmapremnath4/Accessible-Campus-Route-Planner). It is
copied here unchanged. Distances marked `osm_routed` use OpenStreetMap data
(© OpenStreetMap contributors, ODbL); the one marked `google_maps` was read from
Google Maps walking directions. See ../CREDITS.md.

- `buildings.csv` - 39 Northeastern buildings: `id,code,name,lat,lon,x,y`.
  `x` and `y` are meters east and north of the centre of Snell Library
  (42.3383406, -71.0879537). Buildings sit at their main entrance where
  OpenStreetMap records one, otherwise at the centre of the building.
- `pathways.csv` - 151 walking routes between buildings:
  `from,to,distance,has_stairs,is_closed,is_indoor,source`. Each row works in
  both directions. `distance` is walking meters. `source` is `osm_routed`
  (measured over the OpenStreetMap walkway network), `google_maps` (read from
  Google Maps walking directions) or `estimated` (tunnels and the ISEC bridge,
  which OpenStreetMap does not map).
- `test/no_route_pathways.csv` - both of EXP's pathways closed, so EXP cannot
  be reached.
- `test/stairs_only_pathways.csv` - both of EXP's pathways have stairs, so EXP
  has no step-free route.
