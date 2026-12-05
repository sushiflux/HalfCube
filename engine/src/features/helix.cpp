#include "features/helix.hpp"

#include "kernel/interrupt.hpp"
#include "model/shape_tools.hpp"

#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepLib.hxx>
#include <BRepOffsetAPI_MakePipeShell.hxx>
#include <Geom_BSplineCurve.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <HelixBRep_BuilderHelix.hxx>
#include <NCollection_Array1.hxx>
#include <NCollection_HArray1.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Solid.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <numbers>

namespace hc::features::helix {

namespace {

constexpr double kTwoPi = 2.0 * std::numbers::pi;
// How far the B-spline pieces of a helix may lie from the exact curve (mm).
constexpr double kHelixTolerance = 1e-6;
// Points of a flat spiral per turn: the cubic interpolation through them is within 1e-5 of the radius of the spiral.
constexpr int kSpiralPointsPerTurn = 64;

std::string number(double v) { return model::detail::exactText(v); }

} // namespace

Geometry geometryOf(const Spec& spec) {
    Geometry g;
    g.angle = kTwoPi * spec.turns;
    g.radialPerAngle = spec.pitch * (spec.flat ? 1.0 : std::tan(spec.taper)) / kTwoPi;
    g.advance = spec.flat ? 0.0 : spec.pitch * spec.turns;
    g.endRadius = spec.radius + g.radialPerAngle * g.angle;
    // |d curve / d theta| = sqrt(k^2 + r^2 + c^2) with r = radius + k theta and c the advance per radian; Simpson over the angle.
    const double c = spec.flat ? 0.0 : spec.pitch / kTwoPi;
    const int n = std::max(400, 2 * static_cast<int>(std::ceil(spec.turns * 200.0)));
    const double h = g.angle / n;
    const auto speed = [&](double theta) {
        const double r = spec.radius + g.radialPerAngle * theta;
        return std::sqrt(g.radialPerAngle * g.radialPerAngle + r * r + c * c);
    };
    double sum = speed(0.0) + speed(g.angle);
    for (int i = 1; i < n; ++i) sum += speed(h * i) * (i % 2 == 1 ? 4.0 : 2.0);
    g.length = sum * h / 3.0;
    return g;
}

TurnShift turnShiftOf(const Spec& spec) {
    return spec.flat ? TurnShift{spec.pitch, 0.0} : TurnShift{spec.pitch * std::tan(spec.taper), spec.pitch};
}

std::string specProblem(const Spec& spec) {
    const auto positive = [](double v) { return std::isfinite(v) && v > 0.0; };
    if (!positive(spec.radius)) return "the helix needs a radius above 0 mm (got " + number(spec.radius) + " mm)";
    if (!positive(spec.pitch)) return "the helix needs a pitch above 0 mm (got " + number(spec.pitch) + " mm)";
    if (!positive(spec.turns)) return "the helix needs more than 0 turns (got " + number(spec.turns) + ")";
    if (!spec.flat && !(std::isfinite(spec.taper) && std::abs(spec.taper) < std::numbers::pi / 2.0 - 1e-6))
        return "the cone angle of the helix must lie between -90 and 90 degrees (got " + number(spec.taper * 180.0 / std::numbers::pi) + " degrees)";
    const Geometry g = geometryOf(spec);
    if (!std::isfinite(g.endRadius) || !std::isfinite(g.length)) return "the helix does not end at a finite place";
    if (g.endRadius <= kHelixTolerance)
        return "the helix narrows to the axis (its radius would be " + number(g.endRadius) + " mm at its end)";
    return {};
}

double sweptVolume(const Spec& spec, double area, double centroidRadius) {
    const Geometry g = geometryOf(spec);
    const double k = g.radialPerAngle;
    // The profile is carried by the moving frame of the sweep, which turns about the (fixed) axis with the horizontal direction of the
    // spine: a spine with a constant radius (the plain helix) keeps the profile in its axial plane, one whose radius changes turns the profile
    // by delta(theta) = phi(0) - phi(theta), phi = atan(k / r), out of it. A point of the profile at the offset (u, v) from the spine then sweeps
    // the volume element (r cos(delta) + u (1 + delta') - k sin(delta)) dtheta; with the centroid at u = c from the spine that is
    //   V = A * ( integral of (r cos(delta) - k sin(delta)) dtheta + c * (Theta + delta(Theta)) ).
    // For k = 0 it is the plain Pappus-Guldin value A * r_c * Theta. The integral is taken by Simpson's rule.
    const double c = centroidRadius - spec.radius;
    const double phi0 = std::atan2(k, spec.radius);
    const auto delta = [&](double theta) { return phi0 - std::atan2(k, spec.radius + k * theta); };
    const auto element = [&](double theta) {
        const double d = delta(theta);
        return (spec.radius + k * theta) * std::cos(d) - k * std::sin(d);
    };
    const int n = std::max(400, 2 * static_cast<int>(std::ceil(spec.turns * 200.0)));
    const double h = g.angle / n;
    double sum = element(0.0) + element(g.angle);
    for (int i = 1; i < n; ++i) sum += element(h * i) * (i % 2 == 1 ? 4.0 : 2.0);
    return area * (sum * h / 3.0 + c * (g.angle + delta(g.angle)));
}

namespace {

// The flat spiral as one B-spline through points of the exact curve, with the exact tangents at both ends.
Spine flatSpine(const Spec& spec, const Geometry& g) {
    Spine out;
    const int n = std::max(8, static_cast<int>(std::ceil(spec.turns * kSpiralPointsPerTurn)));
    const gp_Pnt origin = spec.frame.Location();
    const gp_Vec x(spec.frame.XDirection());
    const gp_Vec y(spec.frame.YDirection());
    const double side = spec.leftHanded ? -1.0 : 1.0;
    const auto point = [&](double theta) {
        const double r = spec.radius + g.radialPerAngle * theta;
        return origin.Translated(x * (r * std::cos(theta)) + y * (side * r * std::sin(theta)));
    };
    const auto tangent = [&](double theta) {
        const double r = spec.radius + g.radialPerAngle * theta;
        const double k = g.radialPerAngle;
        return x * (k * std::cos(theta) - r * std::sin(theta)) + y * (side * (k * std::sin(theta) + r * std::cos(theta)));
    };
    occ::handle<NCollection_HArray1<gp_Pnt>> points = new NCollection_HArray1<gp_Pnt>(1, n + 1);
    occ::handle<NCollection_HArray1<double>> params = new NCollection_HArray1<double>(1, n + 1);
    for (int i = 0; i <= n; ++i) {
        const double theta = g.angle * i / n;
        points->SetValue(i + 1, point(theta));
        params->SetValue(i + 1, theta);
    }
    GeomAPI_Interpolate interpolation(points, params, false, 1e-9);
    interpolation.Load(tangent(0.0), tangent(g.angle), false);
    interpolation.Perform();
    if (!interpolation.IsDone()) {
        out.failure = "the kernel did not build the spiral through " + std::to_string(n + 1) + " points";
        return out;
    }
    BRepBuilderAPI_MakeEdge edge(interpolation.Curve());
    if (!edge.IsDone()) {
        out.failure = "the kernel did not make an edge of the spiral";
        return out;
    }
    out.wire = BRepBuilderAPI_MakeWire(edge.Edge()).Wire();
    // The cubic through the points is within this much of the exact spiral (the error of a cubic interpolation, 5/384 h^4 times the
    // radius of curvature scale); it is not measured here, only bounded for the caller.
    const double h = kTwoPi / kSpiralPointsPerTurn;
    out.tolerance = 5.0 / 384.0 * std::pow(h, 4) * std::max(spec.radius, g.endRadius) + 1e-9;
    return out;
}

Spine helixSpine(const Spec& spec, const Geometry& g) {
    Spine out;
    // HelixBRep_BuilderHelix builds a right-handed helix for a direct frame and a left-handed one for an indirect frame.
    gp_Ax3 frame = spec.frame;
    if (spec.leftHanded == frame.Direct()) frame.YReverse();
    NCollection_Array1<double> pitches(1, 1), turns(1, 1);
    pitches(1) = spec.pitch;
    turns(1) = spec.turns;
    HelixBRep_BuilderHelix builder;
    if (std::abs(spec.taper) < 1e-12) builder.SetParameters(frame, 2.0 * spec.radius, pitches, turns);
    else builder.SetParameters(frame, 2.0 * spec.radius, 2.0 * g.endRadius, pitches, turns);
    builder.SetApproxParameters(kHelixTolerance, 8, GeomAbs_C2);
    builder.Perform();
    if (builder.ErrorStatus() != 0) {
        out.failure = "the kernel did not build the helix (status " + std::to_string(builder.ErrorStatus()) +
                      (builder.ErrorStatus() == 2 ? ": its approximation failed, usually because there are too many turns for it" : "") + ")";
        return out;
    }
    TopoDS_Wire wire;
    for (TopExp_Explorer e(builder.Shape(), TopAbs_WIRE); e.More(); e.Next()) wire = TopoDS::Wire(e.Current());
    if (wire.IsNull()) {
        BRepBuilderAPI_MakeWire made;
        for (TopExp_Explorer e(builder.Shape(), TopAbs_EDGE); e.More(); e.Next()) made.Add(TopoDS::Edge(e.Current()));
        if (made.IsDone()) wire = made.Wire();
    }
    if (wire.IsNull()) {
        out.failure = "the kernel gave no wire for the helix";
        return out;
    }
    out.wire = wire;
    out.tolerance = builder.ToleranceReached();
    return out;
}

} // namespace

Spine makeSpine(const Spec& spec, const CancelCheck& cancelled, const std::string& what) {
    Spine out;
    if (const std::string problem = specProblem(spec); !problem.empty()) {
        out.failure = problem;
        return out;
    }
    kernel::Interrupt interrupt(cancelled);
    interrupt.throwIfStopped(what);
    const Geometry g = geometryOf(spec);
    try {
        out = spec.flat ? flatSpine(spec, g) : helixSpine(spec, g);
    } catch (const Standard_Failure&) {
        interrupt.throwIfStopped(what);
        out = Spine{};
        out.failure = "the kernel failed while building the " + std::string(spec.flat ? "spiral" : "helix") + " (" + model::detail::describeFailure() + ")";
    }
    interrupt.throwIfStopped(what);
    return out;
}

Sweep sweepAlongHelix(const TopoDS_Wire& profile, const Spec& spec, const CancelCheck& cancelled, const std::string& what) {
    Sweep out;
    kernel::Interrupt interrupt(cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped(what); };
    Spine spine = makeSpine(spec, cancelled, what);
    if (!spine.failure.empty()) {
        out.failure = spine.failure;
        return out;
    }
    out.spineTolerance = spine.tolerance;
    try {
        stopHere();
        BRepOffsetAPI_MakePipeShell pipe(spine.wire);
        // A fixed binormal along the axis: the profile turns with the spine around the axis and keeps its place relative to it.
        pipe.SetMode(spec.frame.Direction());
        pipe.Add(profile, false, false);
        // OCCT 8.0.2's MakePipeShell::Build ignores its range (BRepOffsetAPI_MakePipeShell.cxx, Build), so a cancel cannot stop the
        // sweep itself: it is seen only before and after it (a coil of many turns or a long modelled thread runs the sweep to its end).
        // The range is still handed in, so a kernel that polls it stops earlier without a change here.
        pipe.Build(interrupt.range());
        stopHere();
        if (!pipe.IsDone()) {
            out.failure = "the kernel did not sweep the profile along the " + std::string(spec.flat ? "spiral" : "helix") + " (status " +
                          std::to_string(static_cast<int>(pipe.GetStatus())) + ")";
            return out;
        }
        if (!pipe.MakeSolid()) {
            out.failure = "the kernel could not close the swept profile into a solid";
            return out;
        }
        stopHere();
        TopoDS_Shape solid;
        int solids = 0;
        for (TopExp_Explorer e(pipe.Shape(), TopAbs_SOLID); e.More(); e.Next()) {
            solid = e.Current();
            ++solids;
        }
        if (solids != 1) {
            out.failure = "the sweep made " + std::to_string(solids) + " solids instead of one";
            return out;
        }
        // A sweep can come out inside out (negative volume); it never means a different shape.
        if (model::detail::volumeOf(solid) < 0.0) {
            TopoDS_Solid fixed = TopoDS::Solid(solid);
            BRepLib::OrientClosedSolid(fixed);
            solid = fixed;
        }
        out.solid = solid;
        out.startFace = pipe.FirstShape();
        out.endFace = pipe.LastShape();
        for (TopExp_Explorer e(profile, TopAbs_EDGE); e.More(); e.Next()) {
            std::vector<TopoDS_Shape> faces;
            for (const TopoDS_Shape& f : pipe.Generated(e.Current())) faces.push_back(f);
            out.sides.push_back(std::move(faces));
        }
        stopHere();
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        stopHere();
        out = Sweep{};
        out.spineTolerance = spine.tolerance;
        out.failure = "the kernel failed while sweeping along the " + std::string(spec.flat ? "spiral" : "helix") + " (" + model::detail::describeFailure() + ")";
    }
    return out;
}

} // namespace hc::features::helix
