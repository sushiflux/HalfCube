#include "sketch_ops/offset.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <map>
#include <string>
#include <vector>

namespace hc::sketch_ops {

namespace {

using model::PlanePoint;
using model::curves::PlaneCurve;

const char* const kCancelWhat = "Command \"sketch.curveOps\"";

std::string number(double v) {
    char buf[40];
    std::snprintf(buf, sizeof buf, "%.10g", v);
    return buf;
}

protocol::Problem makeProblem(const char* code, const std::string& message, std::vector<std::string> refs, std::map<std::string, double> values) {
    protocol::Problem p;
    p.code = code;
    p.message = message;
    p.refs = std::move(refs);
    p.values = std::move(values);
    return p;
}

} // namespace

namespace detail {

// side * kappa with kappa positive where the curve bends to the left of its direction (the centre of curvature lies on the left).
// Sampled densely, each peak then refined by a golden-section search, so a smooth curve (an ellipse, a spline) gets its true maximum
// to well below 1e-9 relative. A sample counts as a peak only where it stands above a neighbour by more than 1e-9 of its value:
// along a curve of constant curvature every sample is a local maximum within rounding, and refining each of them would cost 4096
// searches for a value the samples already have exactly. A flatter peak is at most that much above its best sample.
double sideCurvature(const PlaneCurve& g, double side, int* refined) {
    if (refined) *refined = 0;
    constexpr int kSamples = 4096;
    const double first = g.first(), last = g.last();
    const auto at = [&](double t) {
        PlanePoint p, d1, d2;
        g.d2(std::clamp(t, first, last), p, d1, d2);
        const double n = std::hypot(d1.x, d1.y);
        return n > 0.0 ? side * (d1.x * d2.y - d1.y * d2.x) / (n * n * n) : 0.0;
    };
    std::vector<double> k(kSamples + 1);
    for (int i = 0; i <= kSamples; ++i) k[static_cast<std::size_t>(i)] = at(first + (last - first) * i / kSamples);
    double best = 0.0;
    for (int i = 0; i <= kSamples; ++i) {
        const double v = k[static_cast<std::size_t>(i)];
        const double before = i > 0 ? k[static_cast<std::size_t>(i - 1)] : v, after = i < kSamples ? k[static_cast<std::size_t>(i + 1)] : v;
        best = std::max(best, v);
        if (!(v >= before && v >= after) || v <= 0.0) continue;
        if (!(v - std::min(before, after) > 1e-9 * v)) continue;
        if (refined) ++*refined;
        // A local peak: refine between its neighbours.
        double lo = first + (last - first) * std::max(i - 1, 0) / kSamples, hi = first + (last - first) * std::min(i + 1, kSamples) / kSamples;
        constexpr double kInvPhi = 0.6180339887498949;
        double a = hi - kInvPhi * (hi - lo), b = lo + kInvPhi * (hi - lo);
        double fa = at(a), fb = at(b);
        for (int it = 0; it < 60; ++it) {
            if (fa > fb) {
                hi = b;
                b = a;
                fb = fa;
                a = hi - kInvPhi * (hi - lo);
                fa = at(a);
            } else {
                lo = a;
                a = b;
                fa = fb;
                b = lo + kInvPhi * (hi - lo);
                fb = at(b);
            }
        }
        best = std::max({best, fa, fb});
    }
    return best;
}

} // namespace detail

void offsetApprox(const std::vector<CurveRec>& curves, const protocol::CurveOpOffsetApprox& op, const CancelCheck& cancelled, protocol::SketchCurveOpsResult& result) {
    const CurveRec* curve = findOwnCurve(curves, op.curve);
    if (!curve) {
        result.problem = makeProblem(protocol::problem::kCurveNotFound,
                                     "The sketch has no curve \"" + op.curve + "\" to offset (an own line, circle, arc, ellipse, ellipse arc, spline or conic; a text, a point, a pattern and projected edges are none).",
                                     {op.curve}, {});
        return;
    }
    if (!curve->geom) {
        result.problem = makeProblem(protocol::problem::kKernelFailed,
                                     "The curve \"" + op.curve + "\" has no shape the kernel can offset (it has no length, or its points or numbers are not valid for it).", {op.curve},
                                     {{"maxError", 0.0}, {"tolerance", op.tolerance}});
        return;
    }
    throwIfCancelled(cancelled, kCancelWhat);

    // The offset folds back on itself where it reaches the centre of curvature on its side: the distance is at least the radius
    // of curvature there. Nothing is approximated then.
    const double side = op.distance > 0.0 ? 1.0 : -1.0;
    const double bend = detail::sideCurvature(*curve->geom, side);
    if (bend > 0.0 && std::abs(op.distance) * bend >= 1.0 - 1e-12) {
        const double minRadius = 1.0 / bend;
        result.problem = makeProblem(protocol::problem::kOffsetTooLarge,
                                     "The offset of " + number(std::abs(op.distance)) + " mm of the curve \"" + op.curve + "\" reaches the centre of curvature on its side: the smallest radius of curvature there is " +
                                         number(minRadius) + " mm.",
                                     {op.curve}, {{"distance", op.distance}, {"minRadius", minRadius}});
        return;
    }
    throwIfCancelled(cancelled, kCancelWhat);

    model::curves::OffsetFit fit;
    if (!model::curves::fitOffset(*curve->geom, op.distance, op.tolerance, fit)) {
        const double worst = fit.maxError > 0.0 ? fit.maxError : fit.reportedError;
        result.problem = makeProblem(protocol::problem::kKernelFailed,
                                     "The offset of " + number(std::abs(op.distance)) + " mm of the curve \"" + op.curve + "\" could not be approximated within " + number(op.tolerance) + " mm: " +
                                         fit.failure + ".",
                                     {op.curve}, {{"maxError", worst}, {"tolerance", op.tolerance}});
        return;
    }
    protocol::OffsetSpline spline;
    spline.degree = fit.degree;
    for (const PlanePoint& p : fit.poles) spline.poles.push_back({p.x, p.y});
    spline.knots = fit.knots;
    for (const int m : fit.mults) spline.mults.push_back(m);
    spline.maxError = fit.maxError;
    result.offset = std::move(spline);
}

} // namespace hc::sketch_ops
