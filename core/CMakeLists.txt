cmake_minimum_required(VERSION 3.20)
project(neucore LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

add_library(neucore_lib STATIC
    src/graph.cpp
    src/astar.cpp
)
target_include_directories(neucore_lib PUBLIC include)
target_compile_options(neucore_lib PRIVATE -Wall -Wextra -Wpedantic)

include(FetchContent)
FetchContent_Declare(Catch2
    GIT_REPOSITORY https://github.com/catchorg/Catch2.git
    GIT_TAG v3.5.2)
FetchContent_MakeAvailable(Catch2)

enable_testing()
add_executable(neucore_tests
    tests/test_graph.cpp
    tests/test_astar.cpp
)
target_link_libraries(neucore_tests PRIVATE neucore_lib Catch2::Catch2WithMain)
target_compile_definitions(neucore_tests PRIVATE DATA_DIR="${CMAKE_SOURCE_DIR}/../data")
target_compile_options(neucore_tests PRIVATE -Wall -Wextra)
include(Catch)
catch_discover_tests(neucore_tests)

# Python module "neucore", written into server/ so the server can import it.
find_package(Python COMPONENTS Interpreter Development.Module REQUIRED)
find_package(pybind11 CONFIG REQUIRED)
pybind11_add_module(neucore bindings/neucore_py.cpp)
target_link_libraries(neucore PRIVATE neucore_lib)
set_target_properties(neucore PROPERTIES LIBRARY_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../server")
