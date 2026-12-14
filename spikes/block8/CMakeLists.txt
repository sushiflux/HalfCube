# Mass kernel spike (mass properties for physical materials): volume, centre of mass and the inertia tensor from BRepGProp,
# checked against closed formulas, with the fixed Gauss rule and the adaptive rule the engine uses for free-form bodies, plus the
# combination of several bodies of different density. Measurements taken before building the material and mass tools.
#
# Nothing here is part of the product. OCCT comes from the engine's install tree (read only). The build tree belongs in ./_build
# (ignored).
cmake_minimum_required(VERSION 3.20)
project(halfcube_block8_mass_spike LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

find_package(OpenCASCADE CONFIG REQUIRED)

# A subset of the toolkits the engine links today (engine/CMakeLists.txt), so nothing new is needed.
set(B8_OCCT TKernel TKMath TKG2d TKG3d TKGeomBase TKBRep TKGeomAlgo TKTopAlgo TKPrim TKBO TKShHealing TKBool)

add_executable(mass_spike src/mass_spike.cpp)
target_include_directories(mass_spike SYSTEM PRIVATE ${OpenCASCADE_INCLUDE_DIR})
target_link_libraries(mass_spike PRIVATE ${B8_OCCT})
if(MSVC)
  target_compile_options(mass_spike PRIVATE /W3 /utf-8 /EHsc /bigobj)
endif()
