#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include <cmath>

#include "neucore/graph.h"

using neucore::Graph;

static Graph real_graph() {
    return Graph::load(DATA_DIR "/buildings.csv", DATA_DIR "/pathways.csv");
}

TEST_CASE("loads the real dataset") {
    auto g = real_graph();
    REQUIRE(g.buildings().size() == 39);
    REQUIRE(g.pathways().size() == 151);
    CHECK(g.buildings()[0].code == "SL");
    CHECK(g.buildings()[0].name == "Snell Library");
    CHECK(g.buildings()[0].x == -17);
    CHECK(g.buildings()[0].y == 17);
    CHECK(g.find_by_code("EXP") == 9);
    CHECK(g.find_by_code("NOPE") == -1);
}

TEST_CASE("reads pathway flags") {
    auto g = real_graph();
    const auto& p = g.pathways()[0];  // 0,1,72,0,1,0,osm_routed
    CHECK(p.from == 0);
    CHECK(p.to == 1);
    CHECK(p.distance == 72);
    CHECK_FALSE(p.has_stairs);
    CHECK(p.is_closed);
    CHECK_FALSE(p.is_indoor);
    CHECK(p.source == "osm_routed");
}

TEST_CASE("keeps parallel pathways between the same pair") {
    auto g = real_graph();
    int n = 0;
    for (int i : g.pathways_at(0)) {
        const auto& p = g.pathways()[i];
        if ((p.from == 0 && p.to == 1) || (p.from == 1 && p.to == 0)) ++n;
    }
    CHECK(n == 2);  // outdoor (closed) + tunnel
}

TEST_CASE("pathways_at lists rows touching either end") {
    auto g = real_graph();
    for (int i : g.pathways_at(1)) {
        const auto& p = g.pathways()[i];
        CHECK((p.from == 1 || p.to == 1));
    }
    size_t total = 0;
    for (const auto& b : g.buildings()) total += g.pathways_at(b.id).size();
    CHECK(total == 2 * g.pathways().size());
}

TEST_CASE("no pathway is shorter than the straight line") {
    auto g = real_graph();
    for (const auto& p : g.pathways()) {
        const auto& a = g.buildings()[p.from];
        const auto& b = g.buildings()[p.to];
        CHECK(p.distance >= std::hypot(a.x - b.x, a.y - b.y) - 1.0);
    }
}

TEST_CASE("bad file reports the file name") {
    CHECK_THROWS_WITH(Graph::load("missing.csv", DATA_DIR "/pathways.csv"),
                      Catch::Matchers::ContainsSubstring("missing.csv"));
}
