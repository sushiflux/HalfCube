// How the construction point definitions write a measured number into a message: ten significant digits ("0.1", "7", "2.25", "9.539392014"),
// not the 17 digits of exactNumber, which show the rounding of 0.1 and of every measured length ("3.0000000000000004"). The exact value is
// in the problem's values, for whoever needs it.
#pragma once

#include <cstdio>
#include <string>

namespace hc::features::construction {

inline std::string roundedNumber(double v) {
    char buf[40];
    std::snprintf(buf, sizeof buf, "%.10g", v);
    return buf;
}

} // namespace hc::features::construction
