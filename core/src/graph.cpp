#include "neucore/graph.h"

#include <fstream>
#include <sstream>
#include <stdexcept>

namespace neucore {

namespace {

std::vector<std::string> split_csv_line(const std::string& line) {
    std::vector<std::string> fields;
    std::stringstream ss(line);
    std::string field;
    while (std::getline(ss, field, ',')) fields.push_back(field);
    if (!line.empty() && line.back() == ',') fields.push_back("");
    return fields;
}

[[noreturn]] void fail(const std::string& file, int line, const std::string& problem) {
    throw std::runtime_error(file + ":" + std::to_string(line) + ": " + problem);
}

double to_number(const std::string& text, const std::string& file, int line) {
    try {
        size_t used = 0;
        double value = std::stod(text, &used);
        if (used != text.size()) fail(file, line, "not a number: '" + text + "'");
        return value;
    } catch (const std::invalid_argument&) {
        fail(file, line, "not a number: '" + text + "'");
    } catch (const std::out_of_range&) {
        fail(file, line, "number out of range: '" + text + "'");
    }
}

bool to_flag(const std::string& text, const std::string& file, int line) {
    if (text == "0") return false;
    if (text == "1") return true;
    fail(file, line, "flag must be 0 or 1, got '" + text + "'");
}

// Reads every data row (header skipped). Each row comes with its line number.
std::vector<std::pair<int, std::vector<std::string>>> read_rows(const std::string& file,
                                                                size_t expected_fields) {
    std::ifstream in(file);
    if (!in) fail(file, 0, "cannot open file");
    std::vector<std::pair<int, std::vector<std::string>>> rows;
    std::string line;
    int line_no = 0;
    while (std::getline(in, line)) {
        ++line_no;
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (line_no == 1 || line.empty()) continue;  // header or blank
        auto fields = split_csv_line(line);
        if (fields.size() != expected_fields) {
            fail(file, line_no, "expected " + std::to_string(expected_fields) + " fields, got " +
                                    std::to_string(fields.size()));
        }
        rows.emplace_back(line_no, std::move(fields));
    }
    return rows;
}

}  // namespace

Graph Graph::load(const std::string& buildings_csv, const std::string& pathways_csv) {
    Graph g;

    // id,code,name,lat,lon,x,y
    for (const auto& [line, f] : read_rows(buildings_csv, 7)) {
        int id = static_cast<int>(to_number(f[0], buildings_csv, line));
        if (id != static_cast<int>(g.buildings_.size())) {
            fail(buildings_csv, line, "ids must start at 0 and go up by 1, got " + f[0]);
        }
        g.buildings_.push_back(Building{id, f[1], f[2], to_number(f[5], buildings_csv, line),
                                        to_number(f[6], buildings_csv, line)});
    }
    g.adjacency_.assign(g.buildings_.size(), {});

    // from,to,distance,has_stairs,is_closed,is_indoor,source
    const int n = static_cast<int>(g.buildings_.size());
    for (const auto& [line, f] : read_rows(pathways_csv, 7)) {
        Pathway p{static_cast<int>(to_number(f[0], pathways_csv, line)),
                  static_cast<int>(to_number(f[1], pathways_csv, line)),
                  to_number(f[2], pathways_csv, line),
                  to_flag(f[3], pathways_csv, line),
                  to_flag(f[4], pathways_csv, line),
                  to_flag(f[5], pathways_csv, line),
                  f[6]};
        if (p.from < 0 || p.from >= n || p.to < 0 || p.to >= n) {
            fail(pathways_csv, line, "building id out of range");
        }
        if (p.distance < 0) fail(pathways_csv, line, "negative distance");
        int index = static_cast<int>(g.pathways_.size());
        g.pathways_.push_back(p);
        g.adjacency_[p.from].push_back(index);
        if (p.to != p.from) g.adjacency_[p.to].push_back(index);
    }
    return g;
}

const std::vector<int>& Graph::pathways_at(int building_id) const {
    return adjacency_.at(static_cast<size_t>(building_id));
}

int Graph::find_by_code(const std::string& code) const {
    for (const auto& b : buildings_) {
        if (b.code == code) return b.id;
    }
    return -1;
}

}  // namespace neucore
