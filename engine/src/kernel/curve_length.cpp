#include "kernel/curve_length.hpp"

#include <GCPnts_AbscissaPoint.hxx>
#include <gp_Pnt.hxx>

#include <algorithm>
#include <cmath>

namespace hc::kernel {

namespace {

// The tolerance for a part of a curve: from the size of the part, for which the chords between a few points are enough.
double toleranceFor(const Adaptor3d_Curve& curve, double from, double to) {
    constexpr int kChords = 8;
    double size = 0.0;
    gp_Pnt before = curve.Value(from);
    for (int i = 1; i <= kChords; ++i) {
        const gp_Pnt here = curve.Value(from + (to - from) * i / kChords);
        size += before.Distance(here);
        before = here;
    }
    return std::max(kLengthToleranceMm, kRelativeLengthTolerance * size);
}

} // namespace

double curveLength(const Adaptor3d_Curve& curve) { return curveLength(curve, curve.FirstParameter(), curve.LastParameter()); }

double curveLength(const Adaptor3d_Curve& curve, double from, double to) {
    return GCPnts_AbscissaPoint::Length(curve, from, to, toleranceFor(curve, from, to));
}

std::optional<double> parameterAtLength(const Adaptor3d_Curve& curve, double length, double from) {
    const double first = curve.FirstParameter(), last = curve.LastParameter();
    // The tolerance comes first in this constructor; the one that begins with the curve is the form without a tolerance.
    const GCPnts_AbscissaPoint at(toleranceFor(curve, first, last), curve, length, from);
    if (!at.IsDone()) return std::nullopt;
    return std::clamp(at.Parameter(), first, last);
}

} // namespace hc::kernel
