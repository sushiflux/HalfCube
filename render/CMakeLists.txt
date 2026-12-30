cmake_minimum_required(VERSION 3.24)

# HalfCube render core: Blender Cycles (processor only) as a library, plus a small test program on top of it.
# Built by render/scripts/build-windows.ps1, which first builds the libraries Cycles needs and passes their folders:
#   HALFCUBE_RENDER_PREFIX   folder with the static libraries (built from the pinned sources)
#   HALFCUBE_RENDER_DEPS     folder with the fetched sources and the Embree, Open Image Denoise and oneTBB packages
# The normal engine build does not use this folder.

# The dynamic C++ runtime everywhere, the same as Embree, Open Image Denoise and oneTBB.
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreadedDLL")
project(halfcube_render LANGUAGES C CXX)

if(NOT MSVC)
  message(FATAL_ERROR "The render core is built with MSVC on Windows only for now.")
endif()

# Control Flow Guard: a call through a pointer ends the program when it does not go to the start of a function. build-windows.ps1 builds the libraries with
# it as well; Embree, Open Image Denoise and oneTBB come as finished DLLs without it.
add_compile_options($<$<COMPILE_LANGUAGE:C,CXX>:/guard:cf>)

set(HALFCUBE_RENDER_PREFIX "" CACHE PATH "Folder with the static libraries for Cycles")
set(HALFCUBE_RENDER_DEPS "${CMAKE_CURRENT_SOURCE_DIR}/../engine/_deps/render" CACHE PATH "Folder with the fetched render components")
if(NOT EXISTS "${HALFCUBE_RENDER_PREFIX}/include")
  message(FATAL_ERROR "HALFCUBE_RENDER_PREFIX does not name the built libraries; run render/scripts/build-windows.ps1.")
endif()
set(HC_CYCLES_DIR "${HALFCUBE_RENDER_DEPS}/cycles")

# Nothing may be loaded from the network while configuring or building.
set(FETCHCONTENT_FULLY_DISCONNECTED ON CACHE BOOL "" FORCE)

# ---------------------------------------------------------------- Cycles options

# Processor only, and only what a CAD picture needs. Strict, so a missing part is an error and not a silent change.
foreach(off IN ITEMS
    WITH_LIBS_PRECOMPILED WITH_CYCLES_ALEMBIC WITH_CYCLES_OPENSUBDIV WITH_CYCLES_OPENVDB WITH_CYCLES_NANOVDB
    WITH_CYCLES_OSL WITH_CYCLES_USD WITH_CYCLES_HYDRA_RENDER_DELEGATE WITH_CYCLES_PATH_GUIDING WITH_CYCLES_STANDALONE_GUI
    WITH_CYCLES_LOGGING WITH_CYCLES_DEVICE_CUDA WITH_CYCLES_DEVICE_OPTIX WITH_CYCLES_DEVICE_HIP WITH_CYCLES_DEVICE_HIPRT
    WITH_CYCLES_DEVICE_ONEAPI WITH_CUDA_DYNLOAD WITH_CYCLES_CUDA_BINARIES WITH_CYCLES_HIP_BINARIES)
  set(${off} OFF CACHE BOOL "" FORCE)
endforeach()
foreach(on IN ITEMS WITH_CYCLES_EMBREE WITH_CYCLES_OPENIMAGEDENOISE WITH_CYCLES_PUGIXML WITH_STRICT_BUILD_OPTIONS)
  set(${on} ON CACHE BOOL "" FORCE)
endforeach()

# ---------------------------------------------------------------- where the libraries are

list(PREPEND CMAKE_PREFIX_PATH "${HALFCUBE_RENDER_PREFIX}")
set(CMAKE_FIND_USE_PACKAGE_REGISTRY OFF)
# Libraries found inside the Cycles folder are linked by the program outside of it too.
set(CMAKE_FIND_PACKAGE_TARGETS_GLOBAL ON)
set(ZLIB_INCLUDE_DIR "${HALFCUBE_RENDER_PREFIX}/include" CACHE PATH "" FORCE)
set(ZLIB_LIBRARY "${HALFCUBE_RENDER_PREFIX}/lib/libzs.lib" CACHE FILEPATH "" FORCE)
set(ZSTD_ROOT_DIR "${HALFCUBE_RENDER_PREFIX}")
set(ZSTD_LIBRARY "${HALFCUBE_RENDER_PREFIX}/lib/zstd_static.lib" CACHE FILEPATH "" FORCE)
set(PUGIXML_ROOT_DIR "${HALFCUBE_RENDER_PREFIX}")
set(EMBREE_ROOT_DIR "${HALFCUBE_RENDER_DEPS}/embree")
set(OPENIMAGEDENOISE_ROOT_DIR "${HALFCUBE_RENDER_DEPS}/oidn")
# One oneTBB for the program, Embree and Open Image Denoise.
set(TBB_INCLUDE_DIR "${HALFCUBE_RENDER_DEPS}/onetbb/include" CACHE PATH "" FORCE)
set(TBB_LIBRARY "${HALFCUBE_RENDER_DEPS}/onetbb/lib/intel64/vc14/tbb12.lib" CACHE FILEPATH "" FORCE)

# In front of Cycles' own include folders; see the head of compat/atomic_ops.h.
include_directories(BEFORE "${CMAKE_CURRENT_SOURCE_DIR}/compat")
# oneTBB otherwise names its import library in every object file, by a name that is not on the library path.
add_compile_definitions(__TBB_NO_IMPLICIT_LINKAGE=1)

# Only what the program links is built; Cycles' own command line program is not.
add_subdirectory("${HC_CYCLES_DIR}" cycles EXCLUDE_FROM_ALL)

# ---------------------------------------------------------------- Cycles as one library

# Cycles sets its switches (vector instructions, namespaces, enabled parts) for its folder, not on its targets. Code that
# includes its headers needs exactly the same ones, otherwise the types differ in memory.
get_property(cycles_definitions DIRECTORY "${HC_CYCLES_DIR}/src" PROPERTY COMPILE_DEFINITIONS)
get_property(cycles_options DIRECTORY "${HC_CYCLES_DIR}/src" PROPERTY COMPILE_OPTIONS)
get_property(cycles_includes DIRECTORY "${HC_CYCLES_DIR}/src" PROPERTY INCLUDE_DIRECTORIES)

add_library(halfcube_cycles INTERFACE)
target_compile_definitions(halfcube_cycles INTERFACE ${cycles_definitions})
target_compile_options(halfcube_cycles INTERFACE ${cycles_options}
  # Same rules as Cycles: unsigned char, calling convention, floating point.
  /J /Gd /bigobj /utf-8 /EHsc /Zc:inline- /Zc:__cplusplus /fp:fast /wd4244 /wd4267 /wd4996)
target_include_directories(halfcube_cycles SYSTEM INTERFACE "${HC_CYCLES_DIR}/src" ${cycles_includes})
target_link_libraries(halfcube_cycles INTERFACE
  cycles_session cycles_scene cycles_device cycles_kernel cycles_bvh cycles_subd cycles_graph cycles_util extern_sky
  bf::dependencies::openimageio bf::dependencies::opencolorio bf::dependencies::openexr bf::dependencies::zstd
  bf::dependencies::zlib bf::dependencies::optional::embree bf::dependencies::optional::tbb
  "${HALFCUBE_RENDER_DEPS}/oidn/lib/OpenImageDenoise.lib"
  psapi Version Dbghelp Shlwapi)

# ---------------------------------------------------------------- picture program

# The shell (messages, limits, order, end of the program) comes from the engine folder and is compiled without Cycles' switches.
set(HC_ENGINE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../engine")
add_library(halfcube_render_shell STATIC
  "${HC_ENGINE_DIR}/src/render/scene.cpp" "${HC_ENGINE_DIR}/src/render/shell.cpp"
  "${HC_ENGINE_DIR}/src/core/frame.cpp" "${HC_ENGINE_DIR}/src/core/pipe_write.cpp")
target_include_directories(halfcube_render_shell PUBLIC "${HC_ENGINE_DIR}/src")
target_include_directories(halfcube_render_shell SYSTEM PUBLIC "${HC_ENGINE_DIR}/_deps/nlohmann-json/include")
target_compile_features(halfcube_render_shell PUBLIC cxx_std_20)
target_compile_options(halfcube_render_shell PRIVATE /W4 /permissive- /utf-8 /EHsc /Zc:__cplusplus)

add_executable(halfcube-render
  src/program.cpp
  src/cycles_renderer.cpp src/cycles_renderer.h
  src/box_projection.cpp src/box_projection.h
  src/surroundings.cpp src/surroundings.h
  src/memory_need.cpp src/memory_need.h
  src/render_job.cpp src/render_job.h)
target_link_libraries(halfcube-render PRIVATE halfcube_render_shell halfcube_cycles)

# What "ready" gives as revision: a sum over everything a picture depends on in here (the sources that build the scene and calculate it, the pinned components, the
# compiler). A film goes on only with the program its first pictures come from. Any change counts, also one that turns out not to be seen.
file(GLOB HC_PICTURE_SOURCES CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/src/*.cpp" "${CMAKE_CURRENT_SOURCE_DIR}/src/*.h" "${CMAKE_CURRENT_SOURCE_DIR}/compat/*.h")
file(GLOB HC_PICTURE_PINS CONFIGURE_DEPENDS "${HALFCUBE_RENDER_DEPS}/*/.halfcube-pin")
list(APPEND HC_PICTURE_SOURCES "${CMAKE_CURRENT_LIST_FILE}")
list(SORT HC_PICTURE_SOURCES)
list(SORT HC_PICTURE_PINS)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS ${HC_PICTURE_SOURCES} ${HC_PICTURE_PINS})
set(HC_REVISION "${CMAKE_CXX_COMPILER_VERSION}")
foreach(file IN LISTS HC_PICTURE_SOURCES HC_PICTURE_PINS)
  file(READ "${file}" text)
  # The same sum whether the checkout has line ends of Windows or not.
  string(REPLACE "\r\n" "\n" text "${text}")
  string(SHA256 sum "${text}")
  file(RELATIVE_PATH name "${CMAKE_CURRENT_SOURCE_DIR}" "${file}")
  string(APPEND HC_REVISION "|${name}=${sum}")
endforeach()
string(SHA256 HC_REVISION "${HC_REVISION}")
string(SUBSTRING "${HC_REVISION}" 0 32 HC_REVISION)
set_source_files_properties(src/cycles_renderer.cpp PROPERTIES COMPILE_DEFINITIONS "HC_RENDER_REVISION=\"${HC_REVISION}\"")

# ---------------------------------------------------------------- test program

add_executable(halfcube-render-test
  src/main.cpp
  src/demo_scene.cpp src/demo_scene.h
  src/image_file.cpp src/image_file.h
  src/render_job.cpp src/render_job.h)
target_compile_features(halfcube-render-test PRIVATE cxx_std_20)
target_link_libraries(halfcube-render-test PRIVATE halfcube_cycles)
foreach(program IN ITEMS halfcube-render halfcube-render-test)
  set_target_properties(${program} PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bin")
  # The map lists every linked object file; the licence check reads it.
  target_link_options(${program} PRIVATE "/MAP:${CMAKE_BINARY_DIR}/${program}.map"
    /OPT:REF /OPT:ICF /DYNAMICBASE /HIGHENTROPYVA /NXCOMPAT /guard:cf
    # Its DLLs come from its own folder or from System32 (LOAD_LIBRARY_SEARCH_APPLICATION_DIR and LOAD_LIBRARY_SEARCH_SYSTEM32), not from the current folder or PATH.
    /DEPENDENTLOADFLAG:0xA00)
endforeach()

# The libraries the program loads, next to it. Of the Open Image Denoise package only the processor parts.
set(HC_RUNTIME_DLLS
  "${HALFCUBE_RENDER_DEPS}/embree/bin/embree4.dll"
  "${HALFCUBE_RENDER_DEPS}/oidn/bin/OpenImageDenoise.dll"
  "${HALFCUBE_RENDER_DEPS}/oidn/bin/OpenImageDenoise_core.dll"
  "${HALFCUBE_RENDER_DEPS}/oidn/bin/OpenImageDenoise_device_cpu.dll"
  "${HALFCUBE_RENDER_DEPS}/onetbb/redist/intel64/vc14/tbb12.dll")
add_custom_command(TARGET halfcube-render POST_BUILD
  COMMAND "${CMAKE_COMMAND}" -E copy_if_different ${HC_RUNTIME_DLLS} "$<TARGET_FILE_DIR:halfcube-render>"
  VERBATIM)
