# Block 2 sketch spikes: (a) OCCT 2D fillet, chamfer, offset, exact pieces and curve intersections on every curve kind of
# the sketch, (b) the planegcs equations of an associative offset.
#
# Nothing here is part of the product. Third-party sources are only read from engine/_deps (never copied or edited),
# OCCT comes from the engine's installed build; the build tree belongs in ./_build (ignored).
cmake_minimum_required(VERSION 3.20)
project(halfcube_block2_sketch_spikes LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

set(B2_ENGINE "${CMAKE_CURRENT_SOURCE_DIR}/../../engine" CACHE PATH "Engine folder (only read)")
set(B2_DEPS "${B2_ENGINE}/_deps")
set(B2_PLANEGCS "${B2_DEPS}/freecad/src/Mod/Sketcher/App/planegcs")
set(B2_SHIM "${B2_ENGINE}/third_party_shims/planegcs")

foreach(f GCS.cpp Constraints.cpp Geo.cpp SubSystem.cpp qp_eq.cpp)
  if(NOT EXISTS "${B2_PLANEGCS}/${f}")
    message(FATAL_ERROR "planegcs source missing: ${B2_PLANEGCS}/${f}")
  endif()
endforeach()

# planegcs exactly as the engine builds it (engine/cmake/HalfCubeDeps.cmake): shim first, unchanged sources.
add_library(b2_planegcs STATIC
  "${B2_PLANEGCS}/GCS.cpp"
  "${B2_PLANEGCS}/Constraints.cpp"
  "${B2_PLANEGCS}/Geo.cpp"
  "${B2_PLANEGCS}/SubSystem.cpp"
  "${B2_PLANEGCS}/qp_eq.cpp")
target_include_directories(b2_planegcs BEFORE PUBLIC "${B2_SHIM}" "${B2_PLANEGCS}" "${B2_DEPS}/freecad/src")
target_include_directories(b2_planegcs SYSTEM PUBLIC "${B2_DEPS}/eigen" "${B2_DEPS}/boost")
target_compile_definitions(b2_planegcs PUBLIC SketcherExport= EIGEN_MPL2_ONLY)
if(MSVC)
  target_compile_options(b2_planegcs PRIVATE /bigobj /utf-8 /w /EHsc)
endif()
find_package(Threads REQUIRED)
target_link_libraries(b2_planegcs PUBLIC Threads::Threads)

# OCCT from the engine's install tree (read only).
find_package(OpenCASCADE CONFIG REQUIRED)
set(B2_OCCT_LIBS TKernel TKMath TKG2d TKG3d TKGeomBase TKGeomAlgo TKBRep TKTopAlgo TKFillet TKOffset)

add_executable(curve_ops_spike src/curve_ops_spike.cpp)
target_link_libraries(curve_ops_spike PRIVATE ${B2_OCCT_LIBS})
target_include_directories(curve_ops_spike SYSTEM PRIVATE ${OpenCASCADE_INCLUDE_DIR})

add_executable(offset_constraints_spike src/offset_constraints_spike.cpp)
target_link_libraries(offset_constraints_spike PRIVATE b2_planegcs)

if(MSVC)
  target_compile_options(curve_ops_spike PRIVATE /W4 /utf-8 /EHsc)
  target_compile_options(offset_constraints_spike PRIVATE /W4 /utf-8 /EHsc /bigobj)
endif()
