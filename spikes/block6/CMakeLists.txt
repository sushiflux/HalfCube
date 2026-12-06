# Block 6 kernel spikes (the rest of the construction geometry: tangent, perpendicular, two-edge and along-path planes; axes through
# a torus, normal to a face and through two planes; points through two edges, three planes, at centres, edge with plane and along a
# path; a user coordinate system; the direction of a body edge used as a path through a change before): measurements taken before
# building the construction tools of Block 6.
#
# Nothing here is part of the product. The engine's result check (engine/src/kernel/shape_check.cpp with core/errors.cpp) is
# compiled read-only as it stands in the working tree. OCCT comes from the engine's install tree. The build tree belongs in
# ./_build (ignored).
cmake_minimum_required(VERSION 3.20)
project(halfcube_block6_datum_spikes LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

set(B6_ENGINE "${CMAKE_CURRENT_SOURCE_DIR}/../../engine" CACHE PATH "Engine folder (only read)")

find_package(OpenCASCADE CONFIG REQUIRED)

# Exactly the toolkits the engine links today (engine/CMakeLists.txt, HC_OCCT_LIBS), so a spike that builds here needs no new one.
set(B6_OCCT TKernel TKMath TKG2d TKG3d TKGeomBase TKBRep TKGeomAlgo TKTopAlgo TKPrim TKBO TKShHealing TKBool TKFillet TKOffset
    TKMesh TKHLR TKHelix)

add_library(b6_check STATIC
    "${B6_ENGINE}/src/kernel/shape_check.cpp"
    "${B6_ENGINE}/src/core/errors.cpp")
target_include_directories(b6_check PUBLIC "${B6_ENGINE}/src" "${B6_ENGINE}/_deps/nlohmann-json/include")
target_include_directories(b6_check SYSTEM PUBLIC ${OpenCASCADE_INCLUDE_DIR})
target_link_libraries(b6_check PUBLIC ${B6_OCCT})
if(MSVC)
  target_compile_options(b6_check PRIVATE /utf-8 /EHsc /bigobj /w)
endif()

foreach(spike datum_spike orient_spike)
  if(NOT EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/src/${spike}.cpp")
    continue()
  endif()
  add_executable(${spike} src/${spike}.cpp)
  target_include_directories(${spike} PRIVATE src)
  target_link_libraries(${spike} PRIVATE b6_check)
  if(MSVC)
    target_compile_options(${spike} PRIVATE /W3 /utf-8 /EHsc /bigobj)
  endif()
endforeach()
