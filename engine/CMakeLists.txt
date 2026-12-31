cmake_minimum_required(VERSION 3.24)
project(halfcube_engine LANGUAGES CXX)

# HalfCube engine: one C++20 code base built as
#   - halfcube-engine          native process (stdio frames), Windows now, Linux compile-only for CI
#   - halfcube-engine.mjs/.wasm WebAssembly module (Emscripten), the engine of the browser demo, and a compile probe in CI (docker/wasm-build.sh)
#   - halfcube-engine-tests    C++ unit tests (native only)
# Third-party sources come from engine/_deps (scripts/fetch-deps.ps1 or scripts/fetch-deps.sh); OCCT is found
# through OpenCASCADE_DIR (the "cmake" folder of an OCCT 8.0.2 installation: shared libraries natively, static for
# WebAssembly with the flags of docker/wasm-build.sh).

option(HALFCUBE_TEST_COMMANDS "Build the test commands diagnostics.crash and diagnostics.hang" OFF)
option(HALFCUBE_BUILD_TESTS "Build the C++ unit tests (not for WebAssembly)" ON)
option(HALFCUBE_FILE_EXCHANGE "Build the import and export of other file formats (STEP, IGES, STL, OBJ, 3MF, DXF)" ON)
set(HALFCUBE_WASM_MAX_MEMORY "4GB" CACHE STRING "Most memory the WebAssembly engine takes (4 GB is the limit of wasm32)")
option(HALFCUBE_WARNINGS_AS_ERRORS "Treat warnings in HalfCube's own code as errors" ON)
set(HALFCUBE_DEPS_DIR "${CMAKE_CURRENT_SOURCE_DIR}/_deps" CACHE PATH "Folder with the fetched third-party sources")

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bin")
if(NOT CMAKE_CONFIGURATION_TYPES AND NOT CMAKE_BUILD_TYPE)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

set(HC_REPO_DIR "${CMAKE_CURRENT_SOURCE_DIR}/..")
set(HC_MANIFEST "${HC_REPO_DIR}/third_party/manifest.json")
include(cmake/HalfCubeDeps.cmake)

# ------------------------------------------------------------------------------------------------ version and build facts

set(HC_VERSION "v0.0.0-dev")
set(HC_VERSION_FULL "v0.0.0-dev")
if(EXISTS "${HC_REPO_DIR}/version.txt")
    file(STRINGS "${HC_REPO_DIR}/version.txt" _hc_version_lines LIMIT_COUNT 2)
    list(LENGTH _hc_version_lines _hc_n)
    if(_hc_n GREATER_EQUAL 1)
        list(GET _hc_version_lines 0 HC_VERSION)
        set(HC_VERSION_FULL "${HC_VERSION}")
    endif()
    if(_hc_n GREATER_EQUAL 2)
        list(GET _hc_version_lines 1 HC_VERSION_FULL)
    endif()
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${HC_REPO_DIR}/version.txt")
endif()

if(EMSCRIPTEN)
    set(HC_PLATFORM "wasm")
    set(HC_OS "wasm32")
elseif(WIN32)
    set(HC_PLATFORM "native")
    if(CMAKE_SIZEOF_VOID_P EQUAL 8)
        set(HC_OS "windows-x64")
    else()
        set(HC_OS "windows-x86")
    endif()
else()
    set(HC_PLATFORM "native")
    string(TOLOWER "${CMAKE_SYSTEM_NAME}-${CMAKE_SYSTEM_PROCESSOR}" HC_OS)
    string(REPLACE "x86_64" "x64" HC_OS "${HC_OS}")
endif()
set(HC_COMPILER "${CMAKE_CXX_COMPILER_ID} ${CMAKE_CXX_COMPILER_VERSION}")
if(HALFCUBE_TEST_COMMANDS)
    set(HC_TEST_COMMANDS_CXX "true")
else()
    set(HC_TEST_COMMANDS_CXX "false")
endif()
configure_file(src/core/build_info.hpp.in "${CMAKE_BINARY_DIR}/generated/halfcube/build_info.hpp" @ONLY)

# ------------------------------------------------------------------------------------------------ OCCT

find_package(OpenCASCADE 8.0.2 EXACT CONFIG REQUIRED)
# TKHLR: silhouettes of sketch projections. TKHelix: coils.
# TKDESTEP, TKDEIGES, TKXCAF: the STEP and IGES writers of the export with names and colours (src/export); they bring TKXSBase, TKLCAF,
# TKCAF, TKCDF, TKVCAF, TKV3d and TKService along (none of them opens a window or loads a font: OCCT is built without FreeType and OpenGL).
set(HC_OCCT_LIBS TKernel TKMath TKG2d TKG3d TKGeomBase TKBRep TKGeomAlgo TKTopAlgo TKPrim TKBO TKShHealing TKBool
    TKFillet TKOffset TKMesh TKHLR TKHelix)
if(HALFCUBE_FILE_EXCHANGE)
    list(APPEND HC_OCCT_LIBS TKDESTEP TKDEIGES TKXCAF TKXSBase TKLCAF TKCAF TKCDF)
endif()

# ------------------------------------------------------------------------------------------------ compile flags

# Flags of HalfCube's own code. Third-party code is compiled without warnings (see cmake/HalfCubeDeps.cmake) and
# included as SYSTEM headers, so its warnings do not show up here.
if(MSVC)
    # /EHsc on purpose: hardware faults (access violation, division by zero) must not be caught by catch (...);
    # they end the native process and the desktop supervisor restarts it. OCCT itself is built with /EHa.
    set(HC_WARNING_FLAGS /W4 /permissive- /utf-8 /Zc:__cplusplus /EHsc /bigobj)
    if(HALFCUBE_WARNINGS_AS_ERRORS)
        list(APPEND HC_WARNING_FLAGS /WX)
    endif()
else()
    set(HC_WARNING_FLAGS -Wall -Wextra -Wpedantic -Wshadow -Wconversion -Wsign-conversion -Wnon-virtual-dtor
        -Woverloaded-virtual)
    if(HALFCUBE_WARNINGS_AS_ERRORS)
        list(APPEND HC_WARNING_FLAGS -Werror)
    endif()
endif()

if(EMSCRIPTEN)
    # Must match the static OCCT build: native WebAssembly exceptions, OCCT's signal conversion off (with it the
    # -fwasm-exceptions link fails in wasm-opt). "-include mutex" is only needed to compile OCCT itself.
    set(HC_PLATFORM_FLAGS -fwasm-exceptions -UOCC_CONVERT_SIGNALS)
elseif(NOT MSVC)
    # OCCT builds with OCC_CONVERT_SIGNALS on non-MSVC native targets; its headers must see the same setting.
    set(HC_PLATFORM_FLAGS -DOCC_CONVERT_SIGNALS)
endif()

# ------------------------------------------------------------------------------------------------ engine core library

add_library(halfcube_engine_core STATIC
    src/core/engine.cpp
    src/core/errors.cpp
    src/core/workers.cpp
    src/core/frame.cpp
    src/core/pipe_write.cpp
    src/core/thread_priority.cpp
    src/file/zip_writer.cpp
    src/file/zip_reader.cpp
    src/file/checksum.cpp
    src/file/project_file.cpp
    src/file/surface_pictures.cpp
    src/kernel/curve_length.cpp
    src/kernel/shape_check.cpp
    src/kernel/interrupt.cpp
    src/kernel/kernel_files.cpp
    src/kernel/kernel_selftest.cpp
    src/kernel/surface_mesher.cpp
    src/model/document.cpp
    src/model/occurrences.cpp
    src/model/animations.cpp
    src/model/drawings.cpp
    src/model/drawing_sketches.cpp
    src/model/links.cpp
    src/model/joints.cpp
    src/model/placement.cpp
    src/model/profiles.cpp
    src/model/profile_curves.cpp
    src/model/curve_contacts.cpp
    src/model/shape_tools.cpp
    src/model/profile_face.cpp
    src/model/extrude_ops.cpp
    src/model/mesh_bodies.cpp
    src/model/face_geometry.cpp
    src/model/mesh.cpp
    src/cache/exact_shapes.cpp
    src/cache/step_memory.cpp
    src/naming/carry.cpp
    src/naming/copy.cpp
    src/naming/edge_direction.cpp
    src/naming/face_direction.cpp
    src/naming/resolve.cpp
    src/model/analysis.cpp
    src/model/model.cpp
    src/model/max_value.cpp
    src/model/sketch_plane.cpp
    src/sketch/sketch.cpp
    src/sketch/sketch_solver.cpp
    src/sketch/sketch_check.cpp
    src/sketch/sketch_freedom.cpp
    src/sketch/sketch_curves.cpp
    src/sketch/sketch_relations.cpp
    src/sketch/curvature_constraint.cpp
    src/sketch/sketch_explain.cpp
    src/sketch/sketch_steps.cpp
    src/sketch/sketch_groups.cpp
    src/sketch/solver_work.cpp
    src/sketch/solver_selftest.cpp
    src/diagnostics/test_commands.cpp)

# The step kinds of the timeline: every source under src/features is compiled in, and the list the registry is made from
# is generated from their HC_REGISTER_FEATURE lines at build time (cmake/FeatureList.cmake), so adding a kind changes no
# shared file. A generated list, not static self-registration: the linker drops object files of a static library that
# nothing refers to, and with them a kind that only registers itself.
file(GLOB HC_FEATURE_SOURCES CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/src/features/*.cpp")
list(SORT HC_FEATURE_SOURCES)
string(REPLACE ";" "|" _hc_feature_sources_arg "${HC_FEATURE_SOURCES}")
set(HC_FEATURE_LIST "${CMAKE_BINARY_DIR}/generated/halfcube/feature_list.inc")
add_custom_command(OUTPUT "${HC_FEATURE_LIST}"
    COMMAND ${CMAKE_COMMAND} "-DSOURCES=${_hc_feature_sources_arg}" "-DOUT=${HC_FEATURE_LIST}"
            -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/FeatureList.cmake"
    DEPENDS ${HC_FEATURE_SOURCES} "${CMAKE_CURRENT_SOURCE_DIR}/cmake/FeatureList.cmake" "${CMAKE_CURRENT_SOURCE_DIR}/cmake/feature_list.inc.in"
    COMMENT "Collecting the step kinds of src/features"
    VERBATIM)
target_sources(halfcube_engine_core PRIVATE ${HC_FEATURE_SOURCES} "${HC_FEATURE_LIST}")

# sketch.curveOps (src/sketch_ops/sketch_ops.hpp): every source of the module is compiled in, so it can be split into further
# files without touching this list. It uses OCCT TKG2d (Geom2d_OffsetCurve, Geom2d_BSplineCurve), TKGeomBase
# (Geom2dConvert_ApproxCurve) and TKGeomAlgo (Geom2dAPI_InterCurveCurve), all in HC_OCCT_LIBS.
file(GLOB HC_SKETCH_OPS_SOURCES CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/src/sketch_ops/*.cpp")
list(SORT HC_SKETCH_OPS_SOURCES)
target_sources(halfcube_engine_core PRIVATE ${HC_SKETCH_OPS_SOURCES})

# assembly.solve (src/assembly/solve.hpp): every source of the module is compiled in. It uses Eigen only, no kernel.
file(GLOB HC_ASSEMBLY_SOURCES CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/src/assembly/*.cpp")
list(SORT HC_ASSEMBLY_SOURCES)
target_sources(halfcube_engine_core PRIVATE ${HC_ASSEMBLY_SOURCES})

# The commands that only look at built bodies (src/inspect/commands.hpp), one source for each, mesh files (src/mesh) and the export of
# bodies and sketches (src/export), and the lines, places and facts of drawings (src/drawing): every source of these modules is compiled in.
file(GLOB HC_INSPECT_SOURCES CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/src/inspect/*.cpp" "${CMAKE_CURRENT_SOURCE_DIR}/src/mesh/*.cpp"
    "${CMAKE_CURRENT_SOURCE_DIR}/src/drawing/*.cpp" "${CMAKE_CURRENT_SOURCE_DIR}/src/export/*.cpp" "${CMAKE_CURRENT_SOURCE_DIR}/src/exchange/*.cpp")
if(NOT HALFCUBE_FILE_EXCHANGE)
    # The readers and writers are left out as source files, so nothing of them is in the binary. What stays: the store of loaded shape files,
    # the guard around kernel calls and the mesh data model, which the model itself uses. without_exchange.cpp answers the commands.
    if(HALFCUBE_BUILD_TESTS)
        message(FATAL_ERROR "The C++ unit tests need HALFCUBE_FILE_EXCHANGE=ON.")
    endif()
    list(FILTER HC_INSPECT_SOURCES EXCLUDE REGEX "/src/export/")
    list(FILTER HC_INSPECT_SOURCES EXCLUDE REGEX "/src/mesh/(stl_reader|obj_reader|threemf_reader|xml_scan)\\.cpp$")
    list(FILTER HC_INSPECT_SOURCES EXCLUDE REGEX "/src/exchange/(cad_reader|external_references|format_detect|iges_check|iges_source|reference_count|shape_file|step_check)\\.cpp$")
    list(APPEND HC_INSPECT_SOURCES "${CMAKE_CURRENT_SOURCE_DIR}/src/platform/without_exchange.cpp")
endif()
list(SORT HC_INSPECT_SOURCES)
target_sources(halfcube_engine_core PRIVATE ${HC_INSPECT_SOURCES})
target_include_directories(halfcube_engine_core PUBLIC
    "${CMAKE_CURRENT_SOURCE_DIR}/src"
    "${CMAKE_BINARY_DIR}/generated")
target_include_directories(halfcube_engine_core SYSTEM PUBLIC ${OpenCASCADE_INCLUDE_DIR})
# hc::boost: Beast's zlib port (deflate and inflate of project files), Hash2 (SHA-256) and CRC, all header-only.
target_link_libraries(halfcube_engine_core PUBLIC ${HC_OCCT_LIBS} hc::json PRIVATE hc::planegcs hc::eigen hc::boost)
target_compile_options(halfcube_engine_core PRIVATE ${HC_WARNING_FLAGS} PUBLIC ${HC_PLATFORM_FLAGS})
target_compile_definitions(halfcube_engine_core PRIVATE "HC_BUILD_TYPE=\"$<CONFIG>\""
    PUBLIC $<$<BOOL:${HALFCUBE_TEST_COMMANDS}>:HALFCUBE_TEST_COMMANDS=1>)
if(NOT EMSCRIPTEN)
    find_package(Threads REQUIRED)
    target_link_libraries(halfcube_engine_core PUBLIC Threads::Threads)
endif()
if(WIN32)
    # advapi32: the token and the access rule of the IGES pipe (src/exchange/iges_source.cpp).
    target_link_libraries(halfcube_engine_core PRIVATE advapi32)
endif()

# Linux: binaries in the build tree find the OCCT shared libraries without LD_LIBRARY_PATH. DT_RPATH instead of the
# default DT_RUNPATH, because only DT_RPATH also applies to the OCCT libraries loading each other.
function(hc_linux_build_rpath target)
    set_target_properties(${target} PROPERTIES BUILD_RPATH "${OpenCASCADE_LIBRARY_DIR}")
    target_link_options(${target} PRIVATE "LINKER:--disable-new-dtags")
endfunction()

# ------------------------------------------------------------------------------------------------ engine sandbox

# The sandbox the desktop starts the engine in (src/sandbox/sandbox_policy.hpp): the rules on every platform, the Windows
# mechanics and the launcher halfcube-engine-sandbox on Windows only. It links no OCCT, so the launcher stays small. The
# launcher lands next to the engine in bin/ and ships with it (scripts/build-installer.ps1 takes every .exe but "-tests").
# TODO(sandbox-linux): seccomp-bpf plus user, mount and network namespaces (or Landlock) when Linux is taken up; until then
# there is no launcher on Linux and the desktop starts the engine directly there.
if(NOT EMSCRIPTEN)
    add_library(halfcube_sandbox STATIC src/sandbox/sandbox_policy.cpp src/sandbox/sandbox_win.cpp src/sandbox/probe.cpp)
    target_include_directories(halfcube_sandbox PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}/src")
    target_compile_options(halfcube_sandbox PRIVATE ${HC_WARNING_FLAGS})
    if(WIN32)
        # advapi32: tokens and access rules; userenv: the AppContainer profile and SID; ole32: CoTaskMemFree of a profile path;
        # ws2_32: the connect check of the test probe.
        target_link_libraries(halfcube_sandbox PUBLIC advapi32 userenv ole32 ws2_32)
        # The launcher compiles the sandbox sources itself, with the static C/C++ runtime, so it imports nothing but Windows system
        # DLLs. That lets it link with /DEPENDENTLOADFLAG:0x800 (LOAD_LIBRARY_SEARCH_SYSTEM32): Windows resolves its imports
        # (USERENV.dll and the rest) from System32 only and never from the launcher's own folder. With the shared runtime it could
        # not: the installed program ships the VC++ runtime next to the engine (scripts/build-installer.ps1), not in System32. The
        # engine itself loads OCCT and that runtime from its folder, so it searches there and in System32, and nowhere else (below).
        add_executable(halfcube-engine-sandbox src/platform/sandbox_main.cpp src/sandbox/sandbox_policy.cpp src/sandbox/sandbox_win.cpp)
        target_include_directories(halfcube-engine-sandbox PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/src")
        target_link_libraries(halfcube-engine-sandbox PRIVATE advapi32 userenv ole32)
        target_compile_options(halfcube-engine-sandbox PRIVATE ${HC_WARNING_FLAGS})
        target_compile_definitions(halfcube-engine-sandbox PRIVATE "HC_ENGINE_FILE_NAME=L\"$<TARGET_FILE_NAME:halfcube-engine>\""
            "HC_RENDER_FILE_NAME=L\"halfcube-render.exe\"")
        set_target_properties(halfcube-engine-sandbox PROPERTIES MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
        if(MSVC)
            # Control Flow Guard: a call through a pointer ends the launcher when it does not go to the start of a function. Not for the engine: the guard
            # ends a process at once, past the handlers that turn a fault of the kernel into an answer (exit code 12) and write the crash note.
            target_compile_options(halfcube-engine-sandbox PRIVATE /guard:cf)
            target_link_options(halfcube-engine-sandbox PRIVATE "/DEPENDENTLOADFLAG:0x800" /guard:cf)
        endif()
    endif()
endif()

# ------------------------------------------------------------------------------------------------ picture program

# halfcube-render, the separate program that calculates photorealistic pictures. The shell (src/render: messages, limits, order, end of the program) is a
# library of its own without OCCT and the engine; what calculates links it, implements hc::render::Renderer and calls hc::render::runProgram.
if(NOT EMSCRIPTEN)
    file(GLOB HC_RENDER_SOURCES CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/src/render/*.cpp")
    list(SORT HC_RENDER_SOURCES)
    add_library(halfcube_render_shell STATIC ${HC_RENDER_SOURCES} src/core/frame.cpp src/core/pipe_write.cpp)
    target_include_directories(halfcube_render_shell PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}/src")
    target_link_libraries(halfcube_render_shell PUBLIC hc::json Threads::Threads)
    target_compile_options(halfcube_render_shell PRIVATE ${HC_WARNING_FLAGS})
endif()

# ------------------------------------------------------------------------------------------------ engine executable

if(EMSCRIPTEN)
    add_executable(halfcube-engine src/platform/main_wasm.cpp)
    set_target_properties(halfcube-engine PROPERTIES SUFFIX ".mjs")
    target_link_libraries(halfcube-engine PRIVATE halfcube_engine_core)
    target_link_options(halfcube-engine PRIVATE
        -fwasm-exceptions
        -sMODULARIZE=1
        -sEXPORT_ES6=1
        -sEXPORT_NAME=createEngineModule
        -sENVIRONMENT=web,worker,node
        # Memory grows on demand so large sketches and bodies fit.
        -sALLOW_MEMORY_GROWTH=1
        -sINITIAL_MEMORY=32MB
        -sMAXIMUM_MEMORY=${HALFCUBE_WASM_MAX_MEMORY}
        # Explicit stack: the solver needs more than Emscripten's default of 64 KB for interactive sketch solving;
        # 4 MB leaves room for large sketches and the kernel's recursion on bodies.
        -sSTACK_SIZE=4MB
        -sEXIT_RUNTIME=0
        # No code from strings, so a page needs no 'unsafe-eval' in its content security policy ('wasm-unsafe-eval' is enough).
        -sDYNAMIC_EXECUTION=0
        -sINVOKE_RUN=0
        -sEXPORTED_FUNCTIONS=_hc_init,_hc_handle,_malloc,_free
        -sEXPORTED_RUNTIME_METHODS=HEAPU8)
else()
    add_executable(halfcube-engine src/platform/main_native.cpp)
    target_link_libraries(halfcube-engine PRIVATE halfcube_engine_core halfcube_sandbox)
endif()
target_compile_options(halfcube-engine PRIVATE ${HC_WARNING_FLAGS})
if(MSVC)
    # LOAD_LIBRARY_SEARCH_APPLICATION_DIR and LOAD_LIBRARY_SEARCH_SYSTEM32: not the current folder and not PATH.
    target_link_options(halfcube-engine PRIVATE "/DEPENDENTLOADFLAG:0xA00")
endif()

if(WIN32)
    # The OCCT DLLs go next to the executable so the engine starts without PATH changes.
    add_custom_command(TARGET halfcube-engine POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different $<TARGET_RUNTIME_DLLS:halfcube-engine> $<TARGET_FILE_DIR:halfcube-engine>
        COMMAND_EXPAND_LISTS)
endif()

# ------------------------------------------------------------------------------------------------ unit tests

if(HALFCUBE_BUILD_TESTS AND NOT EMSCRIPTEN)
    enable_testing()
    add_executable(halfcube-engine-tests
        tests/unit/main.cpp
        tests/unit/frame_test.cpp
        tests/unit/pipe_write_test.cpp
        tests/unit/engine_test.cpp
        tests/unit/kernel_test.cpp
        tests/unit/sketch_solver_test.cpp
        tests/unit/sketch_format_test.cpp
        tests/unit/sketch_curves_test.cpp
        tests/unit/sketch_relations_test.cpp
        tests/unit/sketch_offset_test.cpp
        tests/unit/sketch_offset_jump_test.cpp
        tests/unit/sketch_ops_test.cpp
        tests/unit/sketch_curvature_test.cpp
        tests/unit/sketch_explain_test.cpp
        tests/unit/sketch_groups_test.cpp
        tests/unit/solver_work_test.cpp
        tests/unit/sketch_steps_test.cpp
        tests/unit/sketch_satisfied_test.cpp
        tests/unit/sketch_projected_curves_test.cpp
        tests/unit/model_test.cpp
        tests/unit/profiles_curves_test.cpp
        tests/unit/curve_contacts_test.cpp
        tests/unit/face_extrude_test.cpp
        tests/unit/face_sketch_test.cpp
        tests/unit/analysis_test.cpp
        tests/unit/mesh_fixtures_test.cpp
        tests/unit/project_file_test.cpp
        tests/unit/surface_pictures_test.cpp
        tests/unit/limits_test.cpp
        tests/unit/cancel_test.cpp
        tests/unit/combine_test.cpp
        tests/unit/registry_test.cpp
        tests/unit/timeline_state_test.cpp
        tests/unit/naming_regression_test.cpp
        tests/unit/occurrences_test.cpp
        tests/unit/animations_test.cpp
        tests/unit/drawings_test.cpp
        tests/unit/links_test.cpp
        tests/unit/joints_test.cpp
        tests/unit/kernel_cancel_test.cpp
        tests/unit/plane_of_face_test.cpp)
    # The tests of the step kinds, one file per kind and the shared seams, and those of the inspections and of mesh files,
    # picked up without editing this list.
    file(GLOB HC_FEATURE_TESTS CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/tests/unit/features/*_test.cpp"
        "${CMAKE_CURRENT_SOURCE_DIR}/tests/unit/inspect/*_test.cpp" "${CMAKE_CURRENT_SOURCE_DIR}/tests/unit/mesh/*_test.cpp"
        "${CMAKE_CURRENT_SOURCE_DIR}/tests/unit/export/*_test.cpp" "${CMAKE_CURRENT_SOURCE_DIR}/tests/unit/exchange/*_test.cpp"
        "${CMAKE_CURRENT_SOURCE_DIR}/tests/unit/assembly/*_test.cpp" "${CMAKE_CURRENT_SOURCE_DIR}/tests/unit/drawing/*_test.cpp")
    target_sources(halfcube-engine-tests PRIVATE ${HC_FEATURE_TESTS})
    target_include_directories(halfcube-engine-tests PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/tests/unit")
    # hc::planegcs: sketch_curvature_test.cpp checks the gradient of the curvature equation directly on its planegcs class.
    target_link_libraries(halfcube-engine-tests PRIVATE halfcube_engine_core hc::doctest hc::boost hc::planegcs)
    # TKDESTL, TKDEOBJ: the STL and OBJ readers of OCCT, which read the exported files back in export_test.cpp (the engine writes both itself).
    target_link_libraries(halfcube-engine-tests PRIVATE TKDESTL TKDEOBJ)
    # Project files written by other ZIP tools, read by project_file_test.cpp.
    target_compile_definitions(halfcube-engine-tests PRIVATE "HC_TEST_FIXTURES_DIR=\"${CMAKE_CURRENT_SOURCE_DIR}/tests/fixtures\"")
    # Real display meshes read by the 3D view tests (tests/fixtures/meshes), written and checked by mesh_fixtures_test.cpp.
    target_compile_definitions(halfcube-engine-tests PRIVATE "HC_MESH_FIXTURES_DIR=\"${HC_REPO_DIR}/tests/fixtures/meshes\"")
    # Cases shared with the app tests (tests/fixtures/engine), e.g. the frame rule of sketches on body faces.
    target_compile_definitions(halfcube-engine-tests PRIVATE "HC_ENGINE_FIXTURES_DIR=\"${HC_REPO_DIR}/tests/fixtures/engine\"")
    # Project files of every document format version, shared with the app tests (tests/fixtures/files), read by project_file_test.cpp.
    target_compile_definitions(halfcube-engine-tests PRIVATE "HC_FILE_FIXTURES_DIR=\"${HC_REPO_DIR}/tests/fixtures/files\"")
    target_compile_options(halfcube-engine-tests PRIVATE ${HC_WARNING_FLAGS})
    if(WIN32)
        add_custom_command(TARGET halfcube-engine-tests POST_BUILD
            COMMAND ${CMAKE_COMMAND} -E copy_if_different $<TARGET_RUNTIME_DLLS:halfcube-engine-tests> $<TARGET_FILE_DIR:halfcube-engine-tests>
            COMMAND_EXPAND_LISTS)
    elseif(UNIX)
        hc_linux_build_rpath(halfcube-engine-tests)
    endif()
    add_test(NAME engine-unit-tests COMMAND halfcube-engine-tests)

    # Deterministic fuzzing of the readers of outside files (STEP, IGES, 3MF, STL, OBJ, project file, shape file): fixed seed, changes on the
    # raw bytes, a time cap per input. Its name ends in "-tests", so it is never shipped. More inputs: halfcube-engine-fuzz-tests <count> [seed].
    add_executable(halfcube-engine-fuzz-tests tests/fuzz/fuzz_main.cpp)
    target_link_libraries(halfcube-engine-fuzz-tests PRIVATE halfcube_engine_core)
    if(WIN32)
        target_link_libraries(halfcube-engine-fuzz-tests PRIVATE dbghelp)  # the stack of a hanging input
    endif()
    target_compile_options(halfcube-engine-fuzz-tests PRIVATE ${HC_WARNING_FLAGS})
    if(UNIX)
        hc_linux_build_rpath(halfcube-engine-fuzz-tests)
    endif()
    add_dependencies(halfcube-engine-tests halfcube-engine-fuzz-tests)
    add_test(NAME engine-reader-fuzz COMMAND halfcube-engine-fuzz-tests 150)
    set_tests_properties(engine-reader-fuzz PROPERTIES TIMEOUT 1800)

    # The engine sandbox: its rules on every platform; on Windows also real launches of the probe program (never shipped,
    # its name ends in "-tests") next to the test program.
    target_sources(halfcube-engine-tests PRIVATE tests/unit/sandbox_test.cpp)
    target_link_libraries(halfcube-engine-tests PRIVATE halfcube_sandbox)
    if(WIN32)
        add_executable(halfcube-sandbox-probe-tests tests/sandbox_probe_main.cpp)
        target_link_libraries(halfcube-sandbox-probe-tests PRIVATE halfcube_sandbox)
        target_compile_options(halfcube-sandbox-probe-tests PRIVATE ${HC_WARNING_FLAGS})
        # A substitute engine the launcher tests copy next to a copy of the launcher (static runtime: it runs from any folder).
        add_executable(halfcube-sandbox-fake-engine-tests tests/sandbox_fake_engine_main.cpp)
        target_compile_options(halfcube-sandbox-fake-engine-tests PRIVATE ${HC_WARNING_FLAGS})
        set_target_properties(halfcube-sandbox-fake-engine-tests PROPERTIES MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
        add_dependencies(halfcube-engine-tests halfcube-sandbox-probe-tests halfcube-sandbox-fake-engine-tests halfcube-engine-sandbox halfcube-engine)
    endif()

    # The picture program: its shell, and a plain stand-in for what calculates, for tests and development. The stand-in is never shipped: it is not in bin/,
    # which is what the installer takes, but in render-standin-tests/, under the real name and beside a copy of the launcher, so it starts like the real one.
    file(GLOB HC_RENDER_TESTS CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/tests/unit/render/*_test.cpp")
    target_sources(halfcube-engine-tests PRIVATE ${HC_RENDER_TESTS})
    target_link_libraries(halfcube-engine-tests PRIVATE halfcube_render_shell)
    add_executable(halfcube-render-standin-tests tests/render_standin/main.cpp)
    target_link_libraries(halfcube-render-standin-tests PRIVATE halfcube_render_shell)
    target_compile_options(halfcube-render-standin-tests PRIVATE ${HC_WARNING_FLAGS})
    set_target_properties(halfcube-render-standin-tests PROPERTIES OUTPUT_NAME halfcube-render RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/render-standin-tests")
    if(WIN32)
        add_custom_command(TARGET halfcube-render-standin-tests POST_BUILD
            COMMAND ${CMAKE_COMMAND} -E copy_if_different $<TARGET_FILE:halfcube-engine-sandbox> $<TARGET_FILE_DIR:halfcube-render-standin-tests>)
        add_dependencies(halfcube-render-standin-tests halfcube-engine-sandbox)
    endif()

    # The solver regression suite (the catalogue of the solver test, the timing tests P01 to P04): its own program and CTest entries.
    add_subdirectory(tests/regression)
endif()

if(UNIX AND NOT EMSCRIPTEN)
    hc_linux_build_rpath(halfcube-engine)
endif()

message(STATUS "HalfCube engine ${HC_VERSION_FULL}: platform ${HC_PLATFORM} (${HC_OS}), test commands ${HALFCUBE_TEST_COMMANDS}, "
    "file exchange ${HALFCUBE_FILE_EXCHANGE}, OCCT ${OpenCASCADE_VERSION}, planegcs ${HC_PLANEGCS_SOURCE} ${HC_PLANEGCS_COMMIT}")
