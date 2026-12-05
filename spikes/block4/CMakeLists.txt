# Block 4 kernel spikes (bodies: taper, loft rails, emboss, thread helix, rib, projection/HLR): measurements taken before
# building the body-creating tools.
#
# Nothing here is part of the product. The engine's result check (engine/src/kernel/shape_check.cpp) is compiled read-only
# as it stands in the working tree, so the spikes judge results exactly like the engine does. OCCT comes from the engine's
# install tree. The build tree belongs in ./_build (ignored).
cmake_minimum_required(VERSION 3.20)
project(halfcube_block4_body_spikes LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

set(B4_ENGINE "${CMAKE_CURRENT_SOURCE_DIR}/../../engine" CACHE PATH "Engine folder (only read)")

find_package(OpenCASCADE CONFIG REQUIRED)

add_library(b4_check STATIC "${B4_ENGINE}/src/kernel/shape_check.cpp")
target_include_directories(b4_check PUBLIC "${B4_ENGINE}/src")
target_include_directories(b4_check SYSTEM PUBLIC ${OpenCASCADE_INCLUDE_DIR})
target_link_libraries(b4_check PUBLIC TKernel TKMath TKG2d TKG3d TKGeomBase TKBRep TKGeomAlgo TKTopAlgo TKPrim TKBO
    TKShHealing TKBool TKFillet TKOffset TKMesh TKFeat TKHLR TKHelix)
if(MSVC)
  target_compile_options(b4_check PRIVATE /utf-8 /EHsc /bigobj /w)
endif()

foreach(spike taper_spike loft_spike emboss_spike thread_spike rib_spike project_spike)
  add_executable(${spike} src/${spike}.cpp)
  target_include_directories(${spike} PRIVATE src)
  target_link_libraries(${spike} PRIVATE b4_check)
  if(MSVC)
    target_compile_options(${spike} PRIVATE /W3 /utf-8 /EHsc /bigobj)
  endif()
endforeach()
