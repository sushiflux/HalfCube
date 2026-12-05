# Block 3 sketch spikes (constraints): measurements taken before building the constraint tools.
#
# Nothing here is part of the product. The engine's sketch sources (engine/src/sketch, core/errors) are compiled read-only as they stand
# in the working tree, planegcs exactly as the engine builds it (shim first, unchanged sources), OCCT TKernel from the engine's install
# tree (core/errors.cpp needs Standard_Failure). The build tree belongs in ./_build (ignored).
cmake_minimum_required(VERSION 3.20)
project(halfcube_block3_sketch_spikes LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

set(B3_ENGINE "${CMAKE_CURRENT_SOURCE_DIR}/../../engine" CACHE PATH "Engine folder (only read)")
set(B3_DEPS "${B3_ENGINE}/_deps")
set(B3_PLANEGCS "${B3_DEPS}/freecad/src/Mod/Sketcher/App/planegcs")
set(B3_SHIM "${B3_ENGINE}/third_party_shims/planegcs")

add_library(b3_planegcs STATIC
  "${B3_PLANEGCS}/GCS.cpp"
  "${B3_PLANEGCS}/Constraints.cpp"
  "${B3_PLANEGCS}/Geo.cpp"
  "${B3_PLANEGCS}/SubSystem.cpp"
  "${B3_PLANEGCS}/qp_eq.cpp")
target_include_directories(b3_planegcs BEFORE PUBLIC "${B3_SHIM}" "${B3_PLANEGCS}" "${B3_DEPS}/freecad/src")
target_include_directories(b3_planegcs SYSTEM PUBLIC "${B3_DEPS}/eigen" "${B3_DEPS}/boost")
target_compile_definitions(b3_planegcs PUBLIC SketcherExport= EIGEN_MPL2_ONLY)
if(MSVC)
  target_compile_options(b3_planegcs PRIVATE /bigobj /utf-8 /w /EHsc)
endif()
find_package(Threads REQUIRED)
target_link_libraries(b3_planegcs PUBLIC Threads::Threads)

find_package(OpenCASCADE CONFIG REQUIRED)

# The engine's sketch module, read from the working tree.
add_library(b3_sketch STATIC
  "${B3_ENGINE}/src/core/errors.cpp"
  "${B3_ENGINE}/src/sketch/sketch.cpp"
  "${B3_ENGINE}/src/sketch/sketch_solver.cpp"
  "${B3_ENGINE}/src/sketch/sketch_check.cpp"
  "${B3_ENGINE}/src/sketch/sketch_freedom.cpp"
  "${B3_ENGINE}/src/sketch/sketch_curves.cpp"
  "${B3_ENGINE}/src/sketch/sketch_relations.cpp")
target_include_directories(b3_sketch PUBLIC "${B3_ENGINE}/src")
target_include_directories(b3_sketch SYSTEM PUBLIC "${B3_DEPS}/nlohmann-json/include" "${B3_DEPS}/nlohmann-json/single_include" ${OpenCASCADE_INCLUDE_DIR})
target_link_libraries(b3_sketch PUBLIC b3_planegcs TKernel)
if(MSVC)
  target_compile_options(b3_sketch PRIVATE /utf-8 /EHsc /bigobj /w)
endif()

# Findings of the roadmap (ellipse with three fixed points, full circle of two arcs, partly redundant, naming the existing constraints of a
# redundancy) through the engine's own solve().
add_executable(findings_spike src/findings_spike.cpp)
target_link_libraries(findings_spike PRIVATE b3_sketch)

# The own curvature (G2) constraint class with an exact (forward-mode) gradient, straight on planegcs.
add_executable(curvature_spike src/curvature_spike.cpp)
target_link_libraries(curvature_spike PRIVATE b3_planegcs)

if(MSVC)
  target_compile_options(findings_spike PRIVATE /W4 /utf-8 /EHsc /bigobj)
  target_compile_options(curvature_spike PRIVATE /W4 /utf-8 /EHsc /bigobj)
endif()
