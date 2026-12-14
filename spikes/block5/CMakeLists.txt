# Body-change kernel spikes (changing bodies: fillet and chamfer, shell, draft, press/pull and offset face, replace face, split
# face/body/silhouette, naming through a change before): measurements taken before building the body-changing tools.
#
# Nothing here is part of the product. The engine's result check (engine/src/kernel/shape_check.cpp) and its naming library
# (engine/src/naming/carry.cpp, resolve.cpp with model/shape_tools.cpp and core/errors.cpp) are compiled read-only as they stand
# in the working tree, so the spikes judge results and carry names exactly like the engine does. OCCT comes from the engine's
# install tree. The build tree belongs in ./_build (ignored).
cmake_minimum_required(VERSION 3.20)
project(halfcube_block5_body_spikes LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

set(B5_ENGINE "${CMAKE_CURRENT_SOURCE_DIR}/../../engine" CACHE PATH "Engine folder (only read)")

find_package(OpenCASCADE CONFIG REQUIRED)

set(B5_OCCT TKernel TKMath TKG2d TKG3d TKGeomBase TKBRep TKGeomAlgo TKTopAlgo TKPrim TKBO TKShHealing TKBool TKFillet TKOffset
    TKMesh TKFeat TKHLR)

add_library(b5_check STATIC
    "${B5_ENGINE}/src/kernel/shape_check.cpp"
    "${B5_ENGINE}/src/core/errors.cpp"
    "${B5_ENGINE}/src/model/shape_tools.cpp"
    "${B5_ENGINE}/src/naming/carry.cpp"
    "${B5_ENGINE}/src/naming/resolve.cpp")
target_include_directories(b5_check PUBLIC "${B5_ENGINE}/src" "${B5_ENGINE}/_deps/nlohmann-json/include")
target_include_directories(b5_check SYSTEM PUBLIC ${OpenCASCADE_INCLUDE_DIR})
target_link_libraries(b5_check PUBLIC ${B5_OCCT})
if(MSVC)
  target_compile_options(b5_check PRIVATE /utf-8 /EHsc /bigobj /w)
endif()

foreach(spike fillet_spike shell_spike draft_spike presspull_spike replace_spike split_spike naming_spike)
  if(NOT EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/src/${spike}.cpp")
    continue()
  endif()
  add_executable(${spike} src/${spike}.cpp)
  target_include_directories(${spike} PRIVATE src)
  target_link_libraries(${spike} PRIVATE b5_check)
  if(MSVC)
    target_compile_options(${spike} PRIVATE /W3 /utf-8 /EHsc /bigobj)
  endif()
endforeach()
