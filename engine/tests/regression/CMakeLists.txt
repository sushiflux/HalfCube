# Solver regression suite (roadmap 2.5): the solver test catalogue run against the engine through sketch.solve, the timing tests
# P01 to P04, and the measurement of large connected groups (on demand). One test program of its own, so the unit tests stay
# quick; CTest runs it as solver-catalogue and solver-performance (see the developer manual, "Solver regression suite").
# Included from engine/CMakeLists.txt inside HALFCUBE_BUILD_TESTS.

add_executable(halfcube-solver-regression-tests
    main.cpp
    solver_harness.cpp
    solver_run.cpp
    solver_check.cpp
    solver_catalogue_test.cpp
    solver_performance_test.cpp
    solver_large_group_test.cpp)
target_include_directories(halfcube-solver-regression-tests PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}")
target_link_libraries(halfcube-solver-regression-tests PRIVATE halfcube_engine_core hc::doctest)
target_compile_options(halfcube-solver-regression-tests PRIVATE ${HC_WARNING_FLAGS})
# The catalogue (cases.json and the three large sketches) is data of the repository, not generated.
target_compile_definitions(halfcube-solver-regression-tests PRIVATE "HC_SOLVER_CATALOGUE_DIR=\"${CMAKE_CURRENT_SOURCE_DIR}/data/solver-catalogue\"")
if(WIN32)
    add_custom_command(TARGET halfcube-solver-regression-tests POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different $<TARGET_RUNTIME_DLLS:halfcube-solver-regression-tests> $<TARGET_FILE_DIR:halfcube-solver-regression-tests>
        COMMAND_EXPAND_LISTS)
elseif(UNIX)
    hc_linux_build_rpath(halfcube-solver-regression-tests)
endif()

# The catalogue and the timing tests are two CTest entries of the same program. The timing tests skip themselves in a build
# without optimisation (their thresholds were measured on a Release build). The large-group measurement is never part of a
# test run: it takes minutes (run the program with -tc="*large group*" --no-skip).
add_test(NAME solver-catalogue COMMAND halfcube-solver-regression-tests -tc=*catalogue*)
add_test(NAME solver-performance COMMAND halfcube-solver-regression-tests -tc=*performance*)
