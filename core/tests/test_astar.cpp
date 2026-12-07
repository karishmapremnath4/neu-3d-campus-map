#include <catch2/catch_approx.hpp>
#include <catch2/catch_test_macros.hpp>

#include <limits>
#include <queue>
#include <stdexcept>
#include <vector>

#include "neucore/astar.h"
#include "neucore/graph.h"

using neucore::a_star;
using neucore::Graph;
using neucore::RouteMode;
using neucore::RouteResult;

namespace {

const double kInf = std::numeric_limits<double>::infinity();
const RouteMode kModes[] = {RouteMode::Standard, RouteMode::NoStairs, RouteMode::PreferIndoor};

Graph real_graph() { return Graph::load(DATA_DIR "/buildings.csv", DATA_DIR "/pathways.csv"); }

bool usable(const neucore::Pathway& p, RouteMode mode, bool exclude_indoor) {
    if (p.is_closed) return false;
    if (mode == RouteMode::NoStairs && p.has_stairs) return false;
    if (exclude_indoor && p.is_indoor) return false;
    return true;
}

double cost(const neucore::Pathway& p, RouteMode mode) {
    return (mode == RouteMode::PreferIndoor && !p.is_indoor) ? p.distance * 1.5 : p.distance;
}

// Plain reference Dijkstra: returns the weighted cost, or infinity.
double reference_dijkstra(const Graph& g, int from, int to, RouteMode mode, bool exclude_indoor) {
    std::vector<double> best(g.buildings().size(), kInf);
    using Item = std::pair<double, int>;
    std::priority_queue<Item, std::vector<Item>, std::greater<Item>> open;
    best[from] = 0;
    open.push({0, from});
    while (!open.empty()) {
        auto [d, u] = open.top();
        open.pop();
        if (d > best[u]) continue;
        for (int i : g.pathways_at(u)) {
            const auto& p = g.pathways()[i];
            if (!usable(p, mode, exclude_indoor)) continue;
            int v = p.from == u ? p.to : p.from;
            double nd = d + cost(p, mode);
            if (nd < best[v]) {
                best[v] = nd;
                open.push({nd, v});
            }
        }
    }
    return best[to];
}

double weighted_cost(const Graph& g, const RouteResult& r, RouteMode mode) {
    double total = 0;
    for (int i : r.pathways) total += cost(g.pathways()[i], mode);
    return total;
}

// Expanded-node count for the reference search, to compare against A*.
int dijkstra_expansions(const Graph& g, int from, int to) {
    std::vector<double> best(g.buildings().size(), kInf);
    std::vector<bool> done(g.buildings().size(), false);
    using Item = std::pair<double, int>;
    std::priority_queue<Item, std::vector<Item>, std::greater<Item>> open;
    best[from] = 0;
    open.push({0, from});
    int expanded = 0;
    while (!open.empty()) {
        auto [d, u] = open.top();
        open.pop();
        if (done[u]) continue;
        done[u] = true;
        ++expanded;
        if (u == to) break;
        for (int i : g.pathways_at(u)) {
            const auto& p = g.pathways()[i];
            if (!usable(p, RouteMode::Standard, false)) continue;
            int v = p.from == u ? p.to : p.from;
            if (d + p.distance < best[v]) {
                best[v] = d + p.distance;
                open.push({best[v], v});
            }
        }
    }
    return expanded;
}

}  // namespace

TEST_CASE("A* matches Dijkstra for every pair in every mode") {
    auto g = real_graph();
    const int n = static_cast<int>(g.buildings().size());
    for (bool exclude_indoor : {false, true}) {
        for (RouteMode mode : kModes) {
            for (int from = 0; from < n; ++from) {
                for (int to = 0; to < n; ++to) {
                    auto r = a_star(g, from, to, mode, exclude_indoor);
                    double ref = reference_dijkstra(g, from, to, mode, exclude_indoor);
                    if (ref == kInf) {
                        CHECK_FALSE(r.found);
                        continue;
                    }
                    REQUIRE(r.found);
                    CHECK(weighted_cost(g, r, mode) == Catch::Approx(ref));
                    REQUIRE(r.pathways.size() + 1 == r.buildings.size());
                    CHECK(r.buildings.front() == from);
                    CHECK(r.buildings.back() == to);
                    double distance = 0;
                    for (size_t k = 0; k < r.pathways.size(); ++k) {
                        const auto& p = g.pathways()[r.pathways[k]];
                        int a = r.buildings[k], b = r.buildings[k + 1];
                        CHECK(((p.from == a && p.to == b) || (p.from == b && p.to == a)));
                        distance += p.distance;
                    }
                    CHECK(r.distance == Catch::Approx(distance));
                }
            }
        }
    }
}

TEST_CASE("route rules hold for every result") {
    auto g = real_graph();
    const int n = static_cast<int>(g.buildings().size());
    for (int from = 0; from < n; ++from) {
        for (int to = 0; to < n; ++to) {
            for (int i : a_star(g, from, to, RouteMode::Standard).pathways) {
                CHECK_FALSE(g.pathways()[i].is_closed);
            }
            for (int i : a_star(g, from, to, RouteMode::NoStairs).pathways) {
                CHECK_FALSE(g.pathways()[i].has_stairs);
                CHECK_FALSE(g.pathways()[i].is_closed);
            }
            for (int i : a_star(g, from, to, RouteMode::PreferIndoor, true).pathways) {
                CHECK_FALSE(g.pathways()[i].is_indoor);
            }
        }
    }
}

TEST_CASE("prefer indoor takes a tunnel the standard route skips") {
    auto g = real_graph();
    bool found_difference = false;
    const int n = static_cast<int>(g.buildings().size());
    for (int from = 0; from < n && !found_difference; ++from) {
        for (int to = 0; to < n && !found_difference; ++to) {
            int tunnels_std = 0, tunnels_in = 0;
            for (int i : a_star(g, from, to, RouteMode::Standard).pathways) tunnels_std += g.pathways()[i].is_indoor;
            for (int i : a_star(g, from, to, RouteMode::PreferIndoor).pathways) tunnels_in += g.pathways()[i].is_indoor;
            if (tunnels_in > tunnels_std) found_difference = true;
        }
    }
    CHECK(found_difference);
}

TEST_CASE("same building") {
    auto g = real_graph();
    auto r = a_star(g, 5, 5, RouteMode::Standard);
    CHECK(r.found);
    CHECK(r.distance == 0);
    CHECK(r.buildings == std::vector<int>{5});
    CHECK(r.pathways.empty());
}

TEST_CASE("EXP unreachable when its pathways are closed") {
    auto g = Graph::load(DATA_DIR "/buildings.csv", DATA_DIR "/test/no_route_pathways.csv");
    for (RouteMode mode : kModes) {
        auto r = a_star(g, 0, 9, mode);
        CHECK_FALSE(r.found);
        CHECK(r.buildings.empty());
        CHECK(r.pathways.empty());
    }
}

TEST_CASE("EXP has no step-free route in the stairs-only file") {
    auto g = Graph::load(DATA_DIR "/buildings.csv", DATA_DIR "/test/stairs_only_pathways.csv");
    CHECK(a_star(g, 0, 9, RouteMode::Standard).found);
    CHECK_FALSE(a_star(g, 0, 9, RouteMode::NoStairs).found);
}

TEST_CASE("A* expands no more nodes than Dijkstra") {
    auto g = real_graph();
    const int n = static_cast<int>(g.buildings().size());
    long astar_total = 0, dijkstra_total = 0;
    for (int from = 0; from < n; ++from) {
        for (int to = 0; to < n; ++to) {
            astar_total += a_star(g, from, to, RouteMode::Standard).nodes_expanded;
            dijkstra_total += dijkstra_expansions(g, from, to);
        }
    }
    CHECK(astar_total <= dijkstra_total);
}

TEST_CASE("invalid id throws") {
    auto g = real_graph();
    CHECK_THROWS_AS(a_star(g, 0, 39, RouteMode::Standard), std::out_of_range);
    CHECK_THROWS_AS(a_star(g, -1, 3, RouteMode::Standard), std::out_of_range);
}
