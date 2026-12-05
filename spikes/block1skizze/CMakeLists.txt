# Block 1 sketch spikes: (a) fit-point spline in planegcs through knot-point alignment, (b) start solutions for
# circles tangent to two or three curves with OCCT's Geom2dGcc / GccAna.
#
# Nothing here is part of the product. Third-party sources are only read from engine/_deps (never copied or edited),
# OCCT comes from the engine's installed build; the build tree belongs in ./_build (ignored).
cmake_minimum_required(VERSION 3.20)
project(halfcube_block1_sketch_spikes LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

set(B1_ENGINE "${CMAKE_CURRENT_SOURCE_DIR}/../../engine" CACHE PATH "Engine folder (only read)")
set(B1_DEPS "${B1_ENGINE}/_deps")
set(B1_PLANEGCS "${B1_DEPS}/freecad/src/Mod/Sketcher/App/planegcs")
set(B1_SHIM "${B1_ENGINE}/third_party_shims/planegcs")

foreach(f GCS.cpp Constraints.cpp Geo.cpp SubSystem.cpp qp_eq.cpp)
  if(NOT EXISTS "${B1_PLANEGCS}/${f}")
    message(FATAL_ERROR "planegcs source missing: ${B1_PLANEGCS}/${f}")
  endif()
endforeach()

# planegcs exactly as the engine builds it (engine/cmake/HalfCubeDeps.cmake): shim first, unchanged sources.
add_library(b1_planegcs STATIC
  "${B1_PLANEGCS}/GCS.cpp"
  "${B1_PLANEGCS}/Constraints.cpp"
  "${B1_PLANEGCS}/Geo.cpp"
  "${B1_PLANEGCS}/SubSystem.cpp"
  "${B1_PLANEGCS}/qp_eq.cpp")
target_include_directories(b1_planegcs BEFORE PUBLIC "${B1_SHIM}" "${B1_PLANEGCS}" "${B1_DEPS}/freecad/src")
target_include_directories(b1_planegcs SYSTEM PUBLIC "${B1_DEPS}/eigen" "${B1_DEPS}/boost")
target_compile_definitions(b1_planegcs PUBLIC SketcherExport= EIGEN_MPL2_ONLY)
if(MSVC)
  target_compile_options(b1_planegcs PRIVATE /bigobj /utf-8 /w /EHsc)
endif()
find_package(Threads REQUIRED)
target_link_libraries(b1_planegcs PUBLIC Threads::Threads)

# OCCT from the engine's install tree (read only).
find_package(OpenCASCADE CONFIG REQUIRED)
set(B1_OCCT_LIBS TKernel TKMath TKG2d TKGeomBase TKGeomAlgo)

add_executable(fit_spline_spike src/fit_spline_spike.cpp)
target_link_libraries(fit_spline_spike PRIVATE b1_planegcs ${B1_OCCT_LIBS})
target_include_directories(fit_spline_spike SYSTEM PRIVATE ${OpenCASCADE_INCLUDE_DIR})

add_executable(tangent_circles_spike src/tangent_circles_spike.cpp)
target_link_libraries(tangent_circles_spike PRIVATE ${B1_OCCT_LIBS})
target_include_directories(tangent_circles_spike SYSTEM PRIVATE ${OpenCASCADE_INCLUDE_DIR})

if(MSVC)
  target_compile_options(fit_spline_spike PRIVATE /W4 /utf-8 /EHsc /bigobj)
  target_compile_options(tangent_circles_spike PRIVATE /W4 /utf-8 /EHsc)
endif()
