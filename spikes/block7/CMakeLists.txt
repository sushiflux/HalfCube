# Block 7 kernel spikes (inspect tools): mass properties, distances, lengths and areas (measure, centre of mass), section caps,
# interference between bodies, draft angle and minimum radius from the analysis mesh, trimmed isocurves, ray casts for
# accessibility, reading STL meshes and growing mesh face groups. Measurements taken before building the inspect tools of Block 7.
#
# Nothing here is part of the product. The engine's result check (engine/src/kernel/shape_check.cpp with core/errors.cpp) is
# compiled read-only as it stands in the working tree. OCCT comes from the engine's install tree. The build tree belongs in
# ./_build (ignored).
cmake_minimum_required(VERSION 3.20)
project(halfcube_block7_inspect_spikes LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

set(B7_ENGINE "${CMAKE_CURRENT_SOURCE_DIR}/../../engine" CACHE PATH "Engine folder (only read)")

find_package(OpenCASCADE CONFIG REQUIRED)

# Exactly the toolkits the engine links today (engine/CMakeLists.txt, HC_OCCT_LIBS). Only mesh_spike adds TKDESTL, to compare
# OCCT's STL reader with a reader of our own.
set(B7_OCCT TKernel TKMath TKG2d TKG3d TKGeomBase TKBRep TKGeomAlgo TKTopAlgo TKPrim TKBO TKShHealing TKBool TKFillet TKOffset
    TKMesh TKHLR TKHelix)

add_library(b7_check STATIC
    "${B7_ENGINE}/src/kernel/shape_check.cpp"
    "${B7_ENGINE}/src/core/errors.cpp")
target_include_directories(b7_check PUBLIC "${B7_ENGINE}/src" "${B7_ENGINE}/_deps/nlohmann-json/include")
target_include_directories(b7_check SYSTEM PUBLIC ${OpenCASCADE_INCLUDE_DIR})
target_link_libraries(b7_check PUBLIC ${B7_OCCT})
if(MSVC)
  target_compile_options(b7_check PRIVATE /utf-8 /EHsc /bigobj /w)
endif()

foreach(spike mass_spike section_spike interfere_spike surface_spike mesh_spike)
  if(NOT EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/src/${spike}.cpp")
    continue()
  endif()
  add_executable(${spike} src/${spike}.cpp)
  target_include_directories(${spike} PRIVATE src)
  target_link_libraries(${spike} PRIVATE b7_check)
  if(MSVC)
    target_compile_options(${spike} PRIVATE /W3 /utf-8 /EHsc /bigobj)
  endif()
endforeach()
if(TARGET mesh_spike)
  target_link_libraries(mesh_spike PRIVATE TKDESTL)
endif()
