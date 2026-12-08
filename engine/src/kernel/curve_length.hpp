// Lengths along curves and the place at a length, for every step and analysis that measures along an edge. The kernel's forms without
// a tolerance (GCPnts_AbscissaPoint::Length(curve) and GCPnts_AbscissaPoint(curve, length, from)) are one Gauss rule over the whole
// curve: 10 points for an ellipse, at most 24 for a B-spline span. That is 1.3e-3 relative off for a whole ellipse with the radii 20
// and 10, 1.7e-2 with 20 and 1, and the place at a length is off by more (0.17 mm and 2.7 mm on those two). The forms with a tolerance
// halve the intervals until the length settles; only those are used here, so no caller repeats the tolerance or forgets it.
#pragma once

#include <Adaptor3d_Curve.hxx>

#include <optional>

namespace hc::kernel {

// How exactly a length is measured: to 1e-9 mm, and for curves longer than 100 m to 1e-14 of their length (below that the rounding
// of the sum itself keeps the kernel halving until its limit, some ms for each call, without a better answer).
inline constexpr double kLengthToleranceMm = 1e-9;
inline constexpr double kRelativeLengthTolerance = 1e-14;

// The length of the whole curve, or of its part between two parameters (in either order), in mm. A line, a circle or an arc is exact.
// A smooth curve costs some microseconds (7 for an ellipse, about 2 for each span of a B-spline); a loop that needs the length up to
// many places along one curve adds up the lengths between them instead of measuring from the start each time. Throws
// Standard_Failure when the kernel cannot integrate the curve.
double curveLength(const Adaptor3d_Curve& curve);
double curveLength(const Adaptor3d_Curve& curve, double from, double to);

// The parameter at a length (mm) along the curve from the parameter `from`, towards larger parameters for a positive length and
// smaller ones for a negative length. A length that reaches beyond the end of the curve gives the parameter of that end. Nothing when
// the kernel finds no place. An ellipse costs about 40 microseconds; a curve with a cusp some ms. Throws Standard_Failure like
// curveLength.
std::optional<double> parameterAtLength(const Adaptor3d_Curve& curve, double length, double from);

} // namespace hc::kernel
