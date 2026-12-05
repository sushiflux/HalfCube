# Generates the list of built-in step kinds (feature_list.inc) from the HC_REGISTER_FEATURE lines of the sources under
# src/features. Run by the build (see CMakeLists.txt), so a new kind needs no change of a shared file:
#
#   cmake -DSOURCES=<file|file|...> -DOUT=<feature_list.inc> -P FeatureList.cmake
#
# One line HC_FEATURE(<name>) per kind, sorted by name. The file is only written when its text changes, so an edit of a
# kind's source does not rebuild the registry.
cmake_minimum_required(VERSION 3.24)
if(NOT DEFINED SOURCES OR NOT DEFINED OUT)
    message(FATAL_ERROR "FeatureList.cmake needs -DSOURCES=<file|file|...> and -DOUT=<file>.")
endif()
string(REPLACE "|" ";" _sources "${SOURCES}")
set(_names "")
foreach(_src IN LISTS _sources)
    file(STRINGS "${_src}" _lines REGEX "^HC_REGISTER_FEATURE[(]")
    foreach(_line IN LISTS _lines)
        if(NOT _line MATCHES "^HC_REGISTER_FEATURE[(]([A-Za-z_][A-Za-z0-9_]*) *,")
            message(FATAL_ERROR "${_src}: cannot read the kind name in \"${_line}\"; write HC_REGISTER_FEATURE(<name>, <Kind>).")
        endif()
        set(_name "${CMAKE_MATCH_1}")
        if(_name IN_LIST _names)
            message(FATAL_ERROR "${_src}: the step kind ${_name} is registered twice.")
        endif()
        list(APPEND _names "${_name}")
    endforeach()
endforeach()
list(SORT _names)
set(HC_FEATURE_LINES "")
foreach(_name IN LISTS _names)
    string(APPEND HC_FEATURE_LINES "HC_FEATURE(${_name})\n")
endforeach()
configure_file("${CMAKE_CURRENT_LIST_DIR}/feature_list.inc.in" "${OUT}" @ONLY)
