// Python module "neucore": the campus graph and A* for the server.

#include <pybind11/pybind11.h>
#include <pybind11/stl.h>

#include "neucore/astar.h"
#include "neucore/graph.h"

namespace py = pybind11;
using namespace neucore;

PYBIND11_MODULE(neucore, m) {
    m.doc() = "Northeastern campus graph and route planning (C++)";

    py::class_<Building>(m, "Building")
        .def_readonly("id", &Building::id)
        .def_readonly("code", &Building::code)
        .def_readonly("name", &Building::name)
        .def_readonly("x", &Building::x)
        .def_readonly("y", &Building::y);

    py::class_<Pathway>(m, "Pathway")
        .def_readonly("from_", &Pathway::from)  // "from" is a Python keyword
        .def_readonly("to", &Pathway::to)
        .def_readonly("distance", &Pathway::distance)
        .def_readonly("has_stairs", &Pathway::has_stairs)
        .def_readonly("is_closed", &Pathway::is_closed)
        .def_readonly("is_indoor", &Pathway::is_indoor)
        .def_readonly("source", &Pathway::source);

    py::class_<Graph>(m, "Graph")
        .def_static("load", &Graph::load, py::arg("buildings_csv"), py::arg("pathways_csv"))
        .def("buildings", &Graph::buildings, py::return_value_policy::reference_internal)
        .def("pathways", &Graph::pathways, py::return_value_policy::reference_internal)
        .def("pathways_at", &Graph::pathways_at, py::arg("building_id"))
        .def("find_by_code", &Graph::find_by_code, py::arg("code"));

    py::enum_<RouteMode>(m, "RouteMode")
        .value("Standard", RouteMode::Standard)
        .value("NoStairs", RouteMode::NoStairs)
        .value("PreferIndoor", RouteMode::PreferIndoor);

    py::class_<RouteResult>(m, "RouteResult")
        .def_readonly("found", &RouteResult::found)
        .def_readonly("buildings", &RouteResult::buildings)
        .def_readonly("pathways", &RouteResult::pathways)
        .def_readonly("distance", &RouteResult::distance)
        .def_readonly("nodes_expanded", &RouteResult::nodes_expanded);

    // std::out_of_range becomes IndexError and std::runtime_error becomes
    // RuntimeError through pybind11's standard exception translation.
    m.def("a_star", &a_star, py::arg("g"), py::arg("from_id"), py::arg("to_id"), py::arg("mode"),
          py::arg("exclude_indoor") = false);
}
