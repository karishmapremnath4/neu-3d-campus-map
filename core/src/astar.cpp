#include "neucore/astar.h"

#include <algorithm>
#include <cmath>
#include <limits>
#include <queue>
#include <stdexcept>
#include <string>

namespace neucore {

namespace {

constexpr double kIndoorPreference = 1.5;  // outdoor cost multiplier in PreferIndoor

bool usable(const Pathway& p, RouteMode mode, bool exclude_indoor) {
    if (p.is_closed) return false;
    if (mode == RouteMode::NoStairs && p.has_stairs) return false;
    if (exclude_indoor && p.is_indoor) return false;
    return true;
}

double cost(const Pathway& p, RouteMode mode) {
    if (mode == RouteMode::PreferIndoor && !p.is_indoor) return p.distance * kIndoorPreference;
    return p.distance;
}

}  // namespace

RouteResult a_star(const Graph& g, int from, int to, RouteMode mode, bool exclude_indoor) {
    const auto& buildings = g.buildings();
    const int n = static_cast<int>(buildings.size());
    if (from < 0 || from >= n || to < 0 || to >= n) {
        throw std::out_of_range("building id out of range: " + std::to_string(from) + " -> " +
                                std::to_string(to));
    }

    // Straight-line distance to the goal. Admissible: no pathway in the
    // dataset is shorter than the straight line between its ends, and the
    // 1.5 weight only raises costs.
    auto heuristic = [&](int id) {
        return std::hypot(buildings[id].x - buildings[to].x, buildings[id].y - buildings[to].y);
    };

    const double inf = std::numeric_limits<double>::infinity();
    std::vector<double> g_cost(n, inf);
    std::vector<int> came_by(n, -1);  // pathway row used to reach each building
    std::vector<bool> closed(n, false);

    using Item = std::pair<double, int>;  // (f = g + h, building)
    std::priority_queue<Item, std::vector<Item>, std::greater<Item>> open;
    g_cost[from] = 0;
    open.push({heuristic(from), from});

    RouteResult result;
    while (!open.empty()) {
        int u = open.top().second;
        open.pop();
        if (closed[u]) continue;  // stale entry
        closed[u] = true;
        ++result.nodes_expanded;
        if (u == to) break;

        for (int row : g.pathways_at(u)) {
            const Pathway& p = g.pathways()[row];
            if (!usable(p, mode, exclude_indoor)) continue;
            int v = (p.from == u) ? p.to : p.from;
            if (closed[v]) continue;
            double candidate = g_cost[u] + cost(p, mode);
            if (candidate < g_cost[v]) {
                g_cost[v] = candidate;
                came_by[v] = row;
                open.push({candidate + heuristic(v), v});
            }
        }
    }

    if (!closed[to]) return result;  // found stays false

    result.found = true;
    for (int at = to; at != from;) {
        int row = came_by[at];
        const Pathway& p = g.pathways()[row];
        result.buildings.push_back(at);
        result.pathways.push_back(row);
        result.distance += p.distance;
        at = (p.from == at) ? p.to : p.from;
    }
    result.buildings.push_back(from);
    std::reverse(result.buildings.begin(), result.buildings.end());
    std::reverse(result.pathways.begin(), result.pathways.end());
    return result;
}

}  // namespace neucore
