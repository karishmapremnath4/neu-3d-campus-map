#pragma once

#include <vector>

#include "neucore/graph.h"

namespace neucore {

// The dataset's three route options. Closed pathways are skipped in all of them.
enum class RouteMode {
    Standard,      // shortest walk
    NoStairs,      // also skips pathways with steps
    PreferIndoor,  // outdoor pathways cost 1.5 times their distance
};

struct RouteResult {
    bool found = false;
    std::vector<int> buildings;  // from ... to, inclusive
    std::vector<int> pathways;   // row indices in travel order; size = buildings.size() - 1
    double distance = 0;         // real walking meters, never the weighted cost
    int nodes_expanded = 0;
};

// A* with a straight-line heuristic. exclude_indoor is for robot routes,
// which cannot use the tunnels. Throws std::out_of_range for a bad id.
RouteResult a_star(const Graph& g, int from, int to, RouteMode mode, bool exclude_indoor = false);

}  // namespace neucore
