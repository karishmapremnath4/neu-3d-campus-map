#pragma once

#include <string>
#include <vector>

namespace neucore {

// A campus building. x and y are meters east and north of the Snell Library
// origin used by the whole project.
struct Building {
    int id;
    std::string code;
    std::string name;
    double x;
    double y;
};

// One walking route between two buildings. Usable in both directions.
struct Pathway {
    int from;
    int to;
    double distance;  // walking meters, from the dataset
    bool has_stairs;
    bool is_closed;
    bool is_indoor;
    std::string source;
};

class Graph {
public:
    // Throws std::runtime_error("<file>:<line>: <problem>") on bad input.
    static Graph load(const std::string& buildings_csv, const std::string& pathways_csv);

    const std::vector<Building>& buildings() const { return buildings_; }
    // In file order. A pathway's index here is its row index.
    const std::vector<Pathway>& pathways() const { return pathways_; }
    // Row indices of every pathway that starts or ends at this building.
    const std::vector<int>& pathways_at(int building_id) const;
    // -1 when no building has this code.
    int find_by_code(const std::string& code) const;

private:
    std::vector<Building> buildings_;
    std::vector<Pathway> pathways_;
    std::vector<std::vector<int>> adjacency_;
};

}  // namespace neucore
