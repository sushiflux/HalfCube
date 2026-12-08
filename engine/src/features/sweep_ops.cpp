#include "features/sweep_ops.hpp"

#include "features/body_operation.hpp"
#include "features/combine_ops.hpp"
#include "features/feature.hpp"
#include "kernel/curve_length.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepBuilderAPI_TransitionMode.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepFill_TypeOfContact.hxx>
#include <BRepGProp.hxx>
#include <BRepOffsetAPI_MakePipeShell.hxx>
#include <BRepTools.hxx>
#include <BRepTools_WireExplorer.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <GProp_GProps.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Law_Linear.hxx>
#include <NCollection_HArray1.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Iterator.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <functional>
#include <limits>
#include <map>
#include <memory>
#include <numbers>
#include <set>
#include <string>
#include <tuple>

namespace hc::features {

using model::BodyShape;
using model::detail::AncestorMap;
using model::detail::dir;
using model::detail::exactText;
using model::detail::pnt;
using model::detail::ShapeMap;

namespace {

constexpr double kRad = std::numbers::pi / 180.0;
// Two path elements meet smoothly when their tangents differ by less than this (radians); a bigger turn is a corner.
constexpr double kSmoothTurn = 1e-5;
// A turn of this much (radians) or more is a cusp: the mitre would be infinite.
constexpr double kCusp = 179.0 * kRad;
// The profile plane contains an end point of the path within this distance (mm), and is perpendicular to the path there within
// this much of cos (the cosine of the angle between the normal and the tangent is at least 1 minus this).
constexpr double kInPlane = 1e-6;
constexpr double kPerpendicular = 1e-9;
// How closely the volume of a swept profile follows the formula, relative; the formulas are exact, the kernel's results and the
// quadrature of the formulas are good to about 1e-6.
constexpr double kVolumeTolerance = 1e-4;
// Steps of the quadrature along one path element, and the largest total number of points of the auxiliary spine.
constexpr int kQuadratureIntervals = 128;
constexpr int kMaxAuxPoints = 3000;

// ------------------------------------------------------------------------------------------------ the path as pieces

// A point of the path without a direction (a spline whose first two poles coincide has no tangent at its start): a path the sweep
// cannot follow. sweepProfiles reports it as the step's problem naming the element, never as an internal error of the rebuild.
struct NoTangent {
    int element = -1;  // index into SweepParams::elements, -1 when unknown
};

// The kernel's path wire does not match the chain element by element (its explorer skipped or merged an edge, as it does with an
// edge of almost no length): reported as kernel_failed for the step.
struct WireMismatch {
    std::string message;
};

// One edge of the path wire in the order the kernel sweeps along it, with the place of its element in the chain.
struct Piece {
    BRepAdaptor_Curve curve;
    TopoDS_Edge edge;
    bool reversed = false;
    double t0 = 0.0, t1 = 0.0;  // parameter range, t0 < t1
    int element = -1;           // index into SweepParams::elements
    double length = 0.0;
    double start = 0.0;  // arc length from the start of the path
};

// The path at one point, in the direction of the path.
struct Spot {
    gp_Pnt p;
    gp_Vec t;       // unit tangent
    gp_Vec bend;    // d(tangent)/d(arc length): its length is the curvature
    double speed = 0.0;  // d(arc length)/d(u) for u in [0, 1] along the piece
};

class Path {
public:
    std::vector<Piece> pieces;
    double length = 0.0;
    bool closed = false;
    TopoDS_Wire wire;  // as handed to the kernel (turned when the explorer ran against the chain)

    Path(const SweepParams& p, const std::string& what) : closed(p.closed), wire(p.path) {
        if (p.elements.empty()) throw EngineError(protocol::err::kInternal, what + ": the sweep has no path element.");
        gather(p, what);
        if (!closed && !pieces.empty()) {
            // The sweep goes along the wire in the explorer's order: it must start at the start of the chain.
            const gp_Pnt start = BRep_Tool::Pnt(TopExp::FirstVertex(p.elements.front().edge, true));
            const gp_Pnt first = at(pieces.front(), 0.0).p;
            const gp_Pnt last = at(pieces.back(), 1.0).p;
            if (first.Distance(start) > last.Distance(start)) {
                wire = TopoDS::Wire(p.path.Reversed());
                pieces.clear();
                gather(p, what, &wire);
            }
        }
        double at0 = 0.0;
        for (Piece& pc : pieces) {
            pc.length = kernel::curveLength(pc.curve, pc.t0, pc.t1);
            pc.start = at0;
            at0 += pc.length;
        }
        length = at0;
    }

    Spot at(const Piece& pc, double u) const {
        const double t = pc.reversed ? pc.t1 - (pc.t1 - pc.t0) * u : pc.t0 + (pc.t1 - pc.t0) * u;
        gp_Pnt point;
        gp_Vec d1, d2;
        pc.curve.D2(t, point, d1, d2);
        Spot s;
        s.p = point;
        const double speed = d1.Magnitude();
        if (speed < Precision::Confusion()) throw NoTangent{pc.element};
        gp_Vec tangent = d1 / speed;
        if (pc.reversed) tangent.Reverse();
        s.t = tangent;
        s.bend = (d2 - tangent * d2.Dot(tangent)) / (speed * speed);
        s.speed = speed * (pc.t1 - pc.t0);
        return s;
    }

    // The arc length between the points at u0 and at u1 along the piece (u0 <= u1).
    double arcBetween(const Piece& pc, double u0, double u1) const {
        const auto parameter = [&](double u) { return pc.reversed ? pc.t1 - (pc.t1 - pc.t0) * u : pc.t0 + (pc.t1 - pc.t0) * u; };
        return u1 > u0 ? kernel::curveLength(pc.curve, parameter(u0), parameter(u1)) : 0.0;
    }

    // The tangent where piece i ends and where piece i+1 (i+1 mod n) starts; the angle between them.
    double turnAfter(std::size_t i, gp_Vec* from = nullptr, gp_Vec* to = nullptr) const {
        const std::size_t n = pieces.size();
        if (i + 1 >= n && !closed) return 0.0;
        const gp_Vec a = at(pieces[i], 1.0).t, b = at(pieces[(i + 1) % n], 0.0).t;
        if (from) *from = a;
        if (to) *to = b;
        return a.Angle(b);
    }

    // Composite Simpson over one piece of g(arc length, spot) d(arc length), M even.
    double integrate(const Piece& pc, const std::function<double(double, const Spot&)>& g) const {
        const int m = kQuadratureIntervals;
        std::vector<Spot> spots(static_cast<std::size_t>(m) + 1);
        std::vector<double> l(static_cast<std::size_t>(m) + 1, 0.0);
        for (int j = 0; j <= m; ++j) spots[static_cast<std::size_t>(j)] = at(pc, static_cast<double>(j) / m);
        const double h = 1.0 / m;
        // Arc length along the grid: Simpson on pairs of intervals, a quadratic through three points for the odd ones.
        for (int j = 1; j <= m; ++j) {
            const double f0 = spots[static_cast<std::size_t>(j - 1)].speed, f1 = spots[static_cast<std::size_t>(j)].speed;
            const double f2 = spots[static_cast<std::size_t>(std::min(j + 1, m))].speed;
            const double fm = spots[static_cast<std::size_t>(std::max(j - 2, 0))].speed;
            // Cubic through four points when both neighbours exist, the trapezoid at the ends.
            double step = h * (f0 + f1) / 2.0;
            if (j >= 2 && j < m) step = h * (-fm + 13.0 * f0 + 13.0 * f1 - f2) / 24.0;
            l[static_cast<std::size_t>(j)] = l[static_cast<std::size_t>(j - 1)] + step;
        }
        const double total = l[static_cast<std::size_t>(m)];
        const double fix = total > 0.0 ? pc.length / total : 1.0;
        double sum = 0.0;
        for (int j = 0; j <= m; ++j) {
            const double w = (j == 0 || j == m) ? 1.0 : (j % 2 == 1 ? 4.0 : 2.0);
            const Spot& s = spots[static_cast<std::size_t>(j)];
            sum += w * g(pc.start + l[static_cast<std::size_t>(j)] * fix, s) * s.speed;
        }
        return sum * h / 3.0;
    }

    double integrate(const std::function<double(double, const Spot&)>& g) const {
        double total = 0.0;
        for (const Piece& pc : pieces) total += integrate(pc, g);
        return total;
    }

    // The smallest radius of curvature on each piece (infinity for a straight one) and the largest turn at a corner.
    std::vector<double> minRadii() const {
        std::vector<double> out;
        for (const Piece& pc : pieces) {
            double kappa = 0.0;
            for (int j = 0; j <= 32; ++j) kappa = std::max(kappa, at(pc, j / 32.0).bend.Magnitude());
            out.push_back(kappa > 1e-12 ? 1.0 / kappa : std::numeric_limits<double>::infinity());
        }
        return out;
    }

    bool hasCorner() const {
        for (std::size_t i = 0; i < pieces.size(); ++i)
            if (turnAfter(i) > kSmoothTurn) return true;
        return false;
    }

private:
    void gather(const SweepParams& p, const std::string& what, const TopoDS_Wire* wireIn = nullptr) {
        // Each element of the chain by the middle of its edge: the wire may hold copies of the edges.
        std::vector<gp_Pnt> middles;
        for (const SweepPathElement& e : p.elements) {
            const BRepAdaptor_Curve c(e.edge);
            middles.push_back(c.Value((c.FirstParameter() + c.LastParameter()) / 2.0));
        }
        std::set<int> taken;
        for (BRepTools_WireExplorer ex(wireIn ? *wireIn : p.path); ex.More(); ex.Next()) {
            Piece pc{BRepAdaptor_Curve(ex.Current()), ex.Current(), ex.Orientation() == TopAbs_REVERSED, 0.0, 0.0, -1, 0.0, 0.0};
            pc.t0 = pc.curve.FirstParameter();
            pc.t1 = pc.curve.LastParameter();
            const gp_Pnt middle = pc.curve.Value((pc.t0 + pc.t1) / 2.0);
            double best = std::numeric_limits<double>::infinity();
            for (std::size_t i = 0; i < middles.size(); ++i) {
                const double d = middle.Distance(middles[i]);
                if (!taken.count(static_cast<int>(i)) && d < best) {
                    best = d;
                    pc.element = static_cast<int>(i);
                }
            }
            if (pc.element < 0 || best > 1e-5) throw WireMismatch{what + ": an edge of the kernel's path wire matches no element of the chain."};
            taken.insert(pc.element);
            pieces.push_back(std::move(pc));
        }
        if (pieces.size() != p.elements.size())
            throw WireMismatch{what + ": the kernel's path wire has " + std::to_string(pieces.size()) + " edges for " + std::to_string(p.elements.size()) + " elements."};
    }
};

// ------------------------------------------------------------------------------------------------ the volume of a swept profile

// What the volume of one profile depends on.
struct Moments {
    double area = 0.0;
    gp_Pnt centroid;
    gp_Dir normal;
};

struct Estimate {
    bool exact = false;
    double volume = 0.0;  // exact: the volume; otherwise 0
    double upper = 0.0;   // an upper bound of the volume
};

// The closed forms. With s(l) = 1 + (scale - 1) l / L the size of the profile at arc length l, o(l) the path of its centroid and n(l)
// its normal, the swept volume is V = A * integral of s^2 (do/dl . n) dl (the centroid is the origin of the profile, so the
// turning of the profile adds nothing). Two cases are exact:
//   fixed orientation   n is constant and do/dl = T + s' c0 with c0 the centroid's offset from the path point where the profile sits:
//                       V = A (integral of s^2 T.n dl + (c0.n)(scale^3 - 1) / 3); for scale 1 this is A n.(end - start).
//   frenet, profile perpendicular on an end of a planar path:  n = T, and with the frame (N, B, T), B the normal of the path's plane,
//                       N = B x T, kappa the signed curvature (dT/dl = kappa N), c = (cN, cB) the centroid's offset in the plane
//                       perpendicular to T and theta(l) the turn of the profile about T (twist, linear in l, 0 where the profile sits):
//                       V = A (integral of s^2 (1 - s kappa (cN cos(theta) - cB sin(theta))) dl
//                              - sum over corners of 2 s_c^2 (cN cos(theta_c) - cB sin(theta_c)) tan(phi_c / 2))
//                       with phi_c the signed turn at a corner (the mitre of a corner cuts the profile's side towards the turn short
//                       by c tan(phi / 2) on each side).
// Everything else gets the bound V <= A integral of s^2 |do/dl| dl with |do/dl| <= 1 + (|s'| + s kappa + s |theta'|) r, r the
// centroid's distance from the path point, and the corners' mitres adding at most 2 s_c^2 r tan(phi / 2) each.
Estimate estimateVolume(const Moments& m, const Path& path, const SweepParams& p) {
    Estimate out;
    const double length = path.length;
    const double s1 = p.scale;
    const double twist = p.twist * kRad;
    const auto sizeAt = [&](double l) { return 1.0 + (s1 - 1.0) * l / length; };
    const gp_Vec n(m.normal);

    const gp_Pnt startPoint = path.at(path.pieces.front(), 0.0).p;
    const Spot endSpot = path.at(path.pieces.back(), 1.0);
    const gp_Pnt endPoint = endSpot.p;
    const auto offPlane = [&](const gp_Pnt& q) { return std::abs(gp_Vec(m.centroid, q).Dot(n)); };
    // Where the profile meets the path: an end of the path that lies in the plane of the profile.
    std::optional<double> place;
    if (offPlane(startPoint) < kInPlane) place = 0.0;
    else if (offPlane(endPoint) < kInPlane) place = length;
    const double ends = std::max(startPoint.Distance(m.centroid), endPoint.Distance(m.centroid)) + length;
    const gp_Vec c0 = place ? gp_Vec(*place == 0.0 ? startPoint : endPoint, m.centroid) : gp_Vec(0, 0, 0);
    const double reach = place ? c0.Magnitude() : ends;

    // The upper bound.
    const double rate = std::abs(s1 - 1.0) / length;
    const double turn = std::abs(twist) / length;
    double upper = path.integrate([&](double l, const Spot& s) {
        const double size = sizeAt(l);
        return size * size * (1.0 + (rate + size * s.bend.Magnitude() + size * turn) * reach);
    });
    for (std::size_t i = 0; i < path.pieces.size(); ++i) {
        const double phi = path.turnAfter(i);
        if (phi <= kSmoothTurn) continue;
        const double size = sizeAt(path.pieces[i].start + path.pieces[i].length);
        upper += size * size * 2.0 * reach * std::tan(std::min(phi, kCusp) / 2.0);
    }
    out.upper = m.area * upper;

    if (p.orientation == "fixed") {
        if (s1 == 1.0) {
            out.exact = true;
            out.volume = std::abs(m.area * n.Dot(gp_Vec(startPoint, endPoint)));
        } else if (place) {
            const double along = path.integrate([&](double l, const Spot& s) {
                const double size = sizeAt(l);
                return size * size * s.t.Dot(n);
            });
            out.exact = true;
            out.volume = std::abs(m.area * (along + c0.Dot(n) * (s1 * s1 * s1 - 1.0) / 3.0));
        }
        return out;
    }

    if (!place) return out;
    // The tangent where the profile sits.
    const Spot sitting = *place == 0.0 ? path.at(path.pieces.front(), 0.0) : endSpot;
    if (std::abs(n.Dot(sitting.t)) < 1.0 - kPerpendicular) return out;

    // The plane of the path: the largest cross product of two tangents sampled along it.
    std::vector<gp_Vec> tangents;
    for (const Piece& pc : path.pieces)
        for (int j = 0; j <= 16; ++j) tangents.push_back(path.at(pc, j / 16.0).t);
    gp_Vec binormal(0, 0, 0);
    for (std::size_t i = 0; i < tangents.size(); ++i)
        for (std::size_t j = i + 1; j < tangents.size(); ++j) {
            const gp_Vec c = tangents[i].Crossed(tangents[j]);
            if (c.Magnitude() > binormal.Magnitude()) binormal = c;
        }
    bool straight = binormal.Magnitude() < 1e-6;
    if (!straight) {
        binormal.Normalize();
        for (const gp_Vec& t : tangents)
            if (std::abs(t.Dot(binormal)) > 1e-6) return out;  // not planar
    }
    // Corners with their signed turns; a cusp gives no closed form.
    struct Corner {
        double l, phi;
    };
    std::vector<Corner> corners;
    for (std::size_t i = 0; i < path.pieces.size(); ++i) {
        gp_Vec a, b;
        const double phi = path.turnAfter(i, &a, &b);
        if (phi <= kSmoothTurn) continue;
        if (straight || phi >= kCusp) return out;
        corners.push_back({path.pieces[i].start + path.pieces[i].length, std::atan2(a.Crossed(b).Dot(binormal), a.Dot(b))});
    }
    // The centroid's offset in the frame (N, B) where the profile sits.
    double cN = 0.0, cB = 0.0;
    if (!straight) {
        const gp_Vec normalHere = binormal.Crossed(sitting.t);
        cN = c0.Dot(normalHere);
        cB = c0.Dot(binormal);
    }
    const double lPlace = *place;
    const auto offset = [&](double l) {
        const double theta = twist * (l - lPlace) / length;
        return cN * std::cos(theta) - cB * std::sin(theta);
    };
    double bent = 0.0;
    if (!straight)
        bent = path.integrate([&](double l, const Spot& s) {
            const double size = sizeAt(l);
            const double kappa = s.bend.Dot(binormal.Crossed(s.t));
            return size * size * size * kappa * offset(l);
        });
    double mitres = 0.0;
    for (const Corner& c : corners) {
        const double size = sizeAt(c.l);
        mitres += 2.0 * size * size * offset(c.l) * std::tan(c.phi / 2.0);
    }
    const double plain = length * (1.0 + s1 + s1 * s1) / 3.0;  // integral of s^2 dl
    out.exact = true;
    out.volume = std::abs(m.area * (plain - bent - mitres));
    return out;
}

// ------------------------------------------------------------------------------------------------ the auxiliary spine of a twist

// A frame of the path that turns as little as possible (the double reflection method), carried from sample to sample.
gp_Vec reflect(const gp_Vec& v, const gp_Vec& axis, double axisSquared) { return v - axis * (2.0 / axisSquared * v.Dot(axis)); }

// The vector turned by the smallest rotation that takes tangent `from` to tangent `to` (a corner, or a sample with the same point).
gp_Vec carried(const gp_Vec& e, const gp_Vec& from, const gp_Vec& to) {
    const gp_Vec axis = from.Crossed(to);
    const double sine = axis.Magnitude();
    if (sine < 1e-14) return e;
    gp_Trsf t;
    t.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(axis)), std::atan2(sine, from.Dot(to)));
    return e.Transformed(t);
}

// The auxiliary spine that makes the profile turn by `twist` radians over the path: at arc length l it lies at distance d from the
// path in the direction of the transported frame turned by twist * l / L about the tangent. The path must be open and smooth.
TopoDS_Wire auxiliarySpine(const Path& path, double twist, double d) {
    // Samples: by arc length, with a step that keeps the turn between samples small.
    const double minRadius = [&] {
        double r = std::numeric_limits<double>::infinity();
        for (double x : path.minRadii()) r = std::min(r, x);
        return r;
    }();
    const double turnTotal = std::abs(twist) + (std::isfinite(minRadius) ? path.length / minRadius : 0.0);
    const int wanted = std::clamp(static_cast<int>(std::ceil(turnTotal / (2.0 * kRad))) + 64, 64, kMaxAuxPoints);

    std::vector<gp_Pnt> points;
    gp_Vec frame(0, 0, 0), previousTangent(0, 0, 0);
    gp_Pnt previous;
    bool first = true;
    for (const Piece& pc : path.pieces) {
        const int count = std::max(8, static_cast<int>(std::ceil(static_cast<double>(wanted) * pc.length / path.length)));
        // The arc length from the start of the path to the point: added up from point to point, since measuring each from the start of
        // the piece again would cost the square of the number of points (up to kMaxAuxPoints).
        double along = pc.start;
        for (int j = (first ? 0 : 1); j <= count; ++j) {
            const double u = static_cast<double>(j) / count;
            const Spot s = path.at(pc, u);
            if (j > 0) along += path.arcBetween(pc, static_cast<double>(j - 1) / count, u);
            if (first) {
                // Any direction perpendicular to the first tangent starts the frame.
                const gp_Vec axis = std::abs(s.t.X()) < 0.6 ? gp_Vec(1, 0, 0) : gp_Vec(0, 1, 0);
                frame = s.t.Crossed(axis);
                frame.Normalize();
                first = false;
            } else {
                const gp_Vec v1(previous, s.p);
                const double c1 = v1.SquareMagnitude();
                if (c1 > 1e-24) {
                    const gp_Vec rL = reflect(frame, v1, c1);
                    const gp_Vec tL = reflect(previousTangent, v1, c1);
                    const gp_Vec v2 = s.t - tL;
                    const double c2 = v2.SquareMagnitude();
                    frame = c2 > 1e-24 ? reflect(rL, v2, c2) : rL;
                } else {
                    frame = carried(frame, previousTangent, s.t);
                }
                frame = frame - s.t * frame.Dot(s.t);
                frame.Normalize();
            }
            const double theta = twist * along / path.length;
            const gp_Vec across = s.t.Crossed(frame);
            const gp_Vec offset = (frame * std::cos(theta) + across * std::sin(theta)) * d;
            points.push_back(s.p.Translated(offset));
            previous = s.p;
            previousTangent = s.t;
        }
    }
    // Points that coincide cannot be interpolated; the samples of a very short element can.
    std::vector<gp_Pnt> distinct;
    for (const gp_Pnt& q : points)
        if (distinct.empty() || distinct.back().Distance(q) > 1e-9) distinct.push_back(q);
    if (distinct.size() < 3) throw EngineError(protocol::err::kInternal, "The auxiliary spine of a twist has fewer than three points.");
    occ::handle<NCollection_HArray1<gp_Pnt>> array = new NCollection_HArray1<gp_Pnt>(1, static_cast<int>(distinct.size()));
    for (std::size_t i = 0; i < distinct.size(); ++i) array->SetValue(static_cast<int>(i) + 1, distinct[i]);
    GeomAPI_Interpolate interpolation(array, false, 1e-9);
    interpolation.Perform();
    if (!interpolation.IsDone()) throw Standard_Failure("the auxiliary spine of the twist could not be interpolated");
    return BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(interpolation.Curve())).Wire();
}

// ------------------------------------------------------------------------------------------------ names

// The names of one swept loop as the sweep reports them, in the order they are given (as for revolutions).
struct Book {
    BodyShape body;
    ShapeMap faces, edges, vertices;
    std::set<int> namedFaces, namedEdges, namedVertices;

    explicit Book(const TopoDS_Shape& shape) {
        body.shape = shape;
        TopExp::MapShapes(shape, TopAbs_FACE, faces);
        TopExp::MapShapes(shape, TopAbs_EDGE, edges);
        TopExp::MapShapes(shape, TopAbs_VERTEX, vertices);
    }

    // Gives the name to the part when it is a part of the result without a name yet; a part that is none of the result and a part
    // that has a name already are left alone.
    static void give(const ShapeMap& all, std::set<int>& named, std::vector<model::Named>& list, const std::string& name, const TopoDS_Shape& part) {
        if (part.IsNull()) return;
        const int at = all.FindIndex(part);
        if (at <= 0 || !named.insert(at).second) return;
        list.push_back({name, all(at)});
    }
    void face(const std::string& name, const TopoDS_Shape& part) { give(faces, namedFaces, body.faces, name, part); }
    void edge(const std::string& name, const TopoDS_Shape& part) { give(edges, namedEdges, body.edges, name, part); }
    void vertex(const std::string& name, const TopoDS_Shape& part) { give(vertices, namedVertices, body.vertices, name, part); }
};

// The names of everything the sweep did not report (the rings where path elements meet, the corners on them): after the
// neighbours, as for the parts a boolean makes (naming/carry.hpp).
void nameTheRemaining(BodyShape& body, const std::string& step) {
    ShapeMap faces, edges, vertices;
    std::vector<std::string> faceNames = model::detail::namesByIndex(body.shape, body.faces, TopAbs_FACE, faces);
    std::vector<std::string> edgeNames = model::detail::namesByIndex(body.shape, body.edges, TopAbs_EDGE, edges);
    std::vector<std::string> vertexNames = model::detail::namesByIndex(body.shape, body.vertices, TopAbs_VERTEX, vertices);
    const std::vector<std::string> hadFace = faceNames, hadEdge = edgeNames, hadVertex = vertexNames;
    const ShapeMap none;
    model::OpHistory scratch;
    naming::nameTheRest(body.shape, TopAbs_FACE, TopAbs_SHAPE, faces, faceNames, none, {}, step + ":face", scratch);
    naming::nameTheRest(body.shape, TopAbs_EDGE, TopAbs_FACE, edges, edgeNames, faces, faceNames, step + ":edge", scratch);
    naming::nameTheRest(body.shape, TopAbs_VERTEX, TopAbs_EDGE, vertices, vertexNames, edges, edgeNames, step + ":vertex", scratch);
    for (const auto& [all, names, had, list] : {std::tuple{&faces, &faceNames, &hadFace, &body.faces}, std::tuple{&edges, &edgeNames, &hadEdge, &body.edges},
                                                std::tuple{&vertices, &vertexNames, &hadVertex, &body.vertices}})
        for (std::size_t i = 0; i < names->size(); ++i)
            if ((*had)[i].empty() && !(*names)[i].empty()) {
                list->push_back({(*names)[i], (*all)(static_cast<int>(i) + 1)});
                body.history.entries.push_back({"", "generated", {(*names)[i]}});
            }
}

// The single edge two faces share; nothing when they share none or several.
std::optional<TopoDS_Shape> sharedEdge(const TopoDS_Shape& a, const TopoDS_Shape& b, const AncestorMap& around) {
    std::optional<TopoDS_Shape> found;
    ShapeMap seen;
    for (TopExp_Explorer ex(a, TopAbs_EDGE); ex.More(); ex.Next()) {
        if (seen.Contains(ex.Current())) continue;
        seen.Add(ex.Current());
        const int at = around.FindIndex(ex.Current());
        if (at <= 0) continue;
        for (const TopoDS_Shape& face : around(at))
            if (face.IsSame(b)) {
                if (found) return std::nullopt;
                found = ex.Current();
            }
    }
    return found;
}

// The single vertex two shapes share; nothing when they share none or several.
std::optional<TopoDS_Shape> sharedVertex(const TopoDS_Shape& a, const TopoDS_Shape& b) {
    ShapeMap inA;
    TopExp::MapShapes(a, TopAbs_VERTEX, inA);
    std::optional<TopoDS_Shape> found;
    ShapeMap seen;
    for (TopExp_Explorer ex(b, TopAbs_VERTEX); ex.More(); ex.Next()) {
        // A corner of a face is met once per edge that ends there: look at it once (Add answers the index, not whether it was new).
        if (seen.Contains(ex.Current())) continue;
        seen.Add(ex.Current());
        if (!inA.Contains(ex.Current())) continue;
        if (found) return std::nullopt;
        found = ex.Current();
    }
    return found;
}

// The kernel's answer did not have the shape the names need (a problem of the step, not a bug of the engine).
struct NamingFailed : std::runtime_error {
    using std::runtime_error::runtime_error;
};

struct SweptLoop {
    BodyShape body;
};

// Sweeps one loop of a profile face along the path: ONE MakePipeShell over the whole wire, then the solid and its names.
// capTag: appended to the cap names; role: "" for the outer loop, otherwise the tag of a hole's caps.
SweptLoop sweepLoop(const model::ProfileFace& pf, const TopoDS_Wire& loop, const model::Frame& frame, const Path& path, const SweepParams& p,
                    const std::string& what, const std::string& capTag, kernel::Interrupt& interrupt, const TopoDS_Wire& aux) {
    const std::string& f = p.featureId;
    const auto stopHere = [&] { interrupt.throwIfStopped(what); };

    BRepOffsetAPI_MakePipeShell shell(path.wire);
    if (p.orientation == "fixed") shell.SetMode(gp_Ax2(pnt(frame.origin), dir(frame.normal), dir(frame.u)));
    else if (!aux.IsNull()) shell.SetMode(aux, false, BRepFill_NoContact);
    else shell.SetMode(false);
    // Corners of the chain are mitred; the default mode folds the profile over itself on the inside of a corner.
    shell.SetTransitionMode(BRepBuilderAPI_RightCorner);
    if (p.scale != 1.0) {
        occ::handle<Law_Linear> law = new Law_Linear();
        law->Set(0.0, 1.0, 1.0, p.scale);
        shell.SetLaw(loop, law, false, false);
    } else {
        shell.Add(loop, false, false);
    }
    shell.Build();
    stopHere();
    if (!shell.IsDone()) throw NamingFailed(what + ": the kernel did not build the sweep (status " + std::to_string(static_cast<int>(shell.GetStatus())) + ").");
    const bool solid = shell.MakeSolid();
    stopHere();
    if (!solid) throw NamingFailed(what + ": the kernel could not close the sweep into a solid.");

    TopoDS_Shape shape = shell.Shape();
    GProp_GProps volume;
    BRepGProp::VolumeProperties(shape, volume);
    // A profile that faces against the path sweeps an inside-out solid; the parts are the same, only their orientation turns.
    if (volume.Mass() < 0.0) shape.Reverse();
    stopHere();

    Book book(shape);
    BodyShape& body = book.body;
    body.history.step = f;
    const bool capped = !p.closed;
    const TopoDS_Shape startCap = capped ? shell.FirstShape() : TopoDS_Shape();
    const TopoDS_Shape endCap = capped ? shell.LastShape() : TopoDS_Shape();
    if (capped) {
        book.face(f + ":start" + capTag, startCap);
        book.face(f + ":end" + capTag, endCap);
        body.history.entries.push_back({"profile", "generated", {f + ":start" + capTag, f + ":end" + capTag}});
    }
    AncestorMap around;
    TopExp::MapShapesAndAncestors(shape, TopAbs_EDGE, TopAbs_FACE, around);

    ShapeMap loopEdges, loopVertices;
    TopExp::MapShapes(loop, TopAbs_EDGE, loopEdges);
    TopExp::MapShapes(loop, TopAbs_VERTEX, loopVertices);
    const std::size_t elements = path.pieces.size();
    const auto token = [&](std::size_t piece) { return pathElementToken(p.elements[static_cast<std::size_t>(path.pieces[piece].element)].name); };

    for (const auto& [id, edge] : pf.edges) {
        const int at = loopEdges.FindIndex(edge);
        if (at <= 0) continue;
        const NCollection_List<TopoDS_Shape>& made = shell.Generated(loopEdges(at));
        if (made.Extent() != static_cast<int>(elements))
            throw NamingFailed(what + ": the kernel made " + std::to_string(made.Extent()) + " faces from the curve " + id + " for a path of " + std::to_string(elements) + " elements.");
        std::vector<std::string> named;
        std::size_t k = 0;
        std::vector<TopoDS_Shape> sides;
        for (const TopoDS_Shape& side : made) {
            const std::string name = f + ":side:" + id + ":" + token(k++);
            book.face(name, side);
            named.push_back(name);
            sides.push_back(side);
        }
        if (capped) {
            if (const auto e = sharedEdge(startCap, sides.front(), around)) {
                book.edge(f + ":start:" + id + capTag, *e);
                named.push_back(f + ":start:" + id + capTag);
            }
            if (const auto e = sharedEdge(endCap, sides.back(), around)) {
                book.edge(f + ":end:" + id + capTag, *e);
                named.push_back(f + ":end:" + id + capTag);
            }
        }
        body.history.entries.push_back({id, "generated", std::move(named)});
    }

    const auto point = [&](const std::string& role, const std::string& id, const TopoDS_Vertex& v) {
        const int at = loopVertices.FindIndex(v);
        if (at <= 0) return;
        const NCollection_List<TopoDS_Shape>& made = shell.Generated(loopVertices(at));
        if (made.Extent() != static_cast<int>(elements))
            throw NamingFailed(what + ": the kernel made " + std::to_string(made.Extent()) + " edges from the corner of " + id + " for a path of " + std::to_string(elements) + " elements.");
        const std::string tail = role.empty() ? id : role + ":" + id;
        std::vector<std::string> named;
        std::vector<TopoDS_Shape> lateral;
        std::size_t k = 0;
        for (const TopoDS_Shape& e : made) {
            const std::string name = f + ":lateral:" + tail + ":" + token(k++);
            book.edge(name, e);
            named.push_back(name);
            lateral.push_back(e);
        }
        if (capped) {
            if (const auto s = sharedVertex(lateral.front(), startCap)) {
                book.vertex(f + ":start:" + tail + capTag, *s);
                named.push_back(f + ":start:" + tail + capTag);
            }
            if (const auto s = sharedVertex(lateral.back(), endCap)) {
                book.vertex(f + ":end:" + tail + capTag, *s);
                named.push_back(f + ":end:" + tail + capTag);
            }
        }
        body.history.entries.push_back({id, "generated", std::move(named)});
    };
    for (const auto& [group, v] : pf.vertices) point("", group, v);
    for (const auto& [circle, v] : pf.seams) point("seam", circle, v);

    nameTheRemaining(body, f);
    model::detail::verifyNames(body, what);
    return {std::move(body)};
}

// The loops of a profile face: the outer wire first, then the holes in the order of the face.
std::vector<TopoDS_Wire> loopsOf(const TopoDS_Face& face) {
    std::vector<TopoDS_Wire> out{BRepTools::OuterWire(face)};
    for (TopoDS_Iterator it(face); it.More(); it.Next())
        if (it.Value().ShapeType() == TopAbs_WIRE && !it.Value().IsSame(out.front())) out.push_back(TopoDS::Wire(it.Value()));
    return out;
}

// Why a sweep that came out invalid or short of its volume is a self-intersection: the path elements that bend tighter than the
// profile reaches, the elements that meet at a corner, and the elements that cross each other. Empty when none.
std::vector<std::string> selfIntersectionSuspects(const Path& path, const SweepParams& p, double reach) {
    std::set<int> found;
    const std::vector<double> radii = path.minRadii();
    for (std::size_t i = 0; i < radii.size(); ++i)
        if (radii[i] < reach) found.insert(path.pieces[i].element);
    for (std::size_t i = 0; i < path.pieces.size(); ++i)
        if (path.turnAfter(i) > kSmoothTurn) {
            found.insert(path.pieces[i].element);
            found.insert(path.pieces[(i + 1) % path.pieces.size()].element);
        }
    // Crossing: two elements that are not neighbours and come closer than the kernel's tolerance.
    const std::size_t n = path.pieces.size();
    for (std::size_t i = 0; i < n; ++i)
        for (std::size_t j = i + 2; j < n; ++j) {
            if (path.closed && i == 0 && j == n - 1) continue;
            BRepExtrema_DistShapeShape distance(path.pieces[i].edge, path.pieces[j].edge);
            if (distance.IsDone() && distance.Value() < Precision::Confusion()) {
                found.insert(path.pieces[i].element);
                found.insert(path.pieces[j].element);
            }
        }
    std::vector<std::string> out;
    for (const int e : found) out.push_back(p.elements[static_cast<std::size_t>(e)].name);
    return out;
}

} // namespace

std::string pathElementToken(const std::string& name) {
    std::string out = name;
    std::replace(out.begin(), out.end(), '#', '~');
    return out;
}

SweepOutcome sweepProfiles(const std::vector<SketchProfile>& profiles, const SweepParams& p, const std::string& what) {
    SweepOutcome out;
    const std::string& f = p.featureId;
    if (profiles.empty()) throw EngineError(protocol::err::kInternal, what + ": the sweep has no profile.");
    if (!(p.scale > 0.0) || !std::isfinite(p.scale) || !std::isfinite(p.twist))
        throw EngineError(protocol::err::kInternal, what + ": the scale must be greater than 0 and the twist finite (checkDocument rules this out).");
    kernel::Interrupt interrupt(p.cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped(what); };

    try {
        const Path path(p, what);
        if (path.length < Precision::Confusion()) {
            out.problem = makeProblem(protocol::problem::kReferenceUnsuitable, what + ": the path has no length.", {});
            return out;
        }
        // What the kernel cannot do (yet): reported, never approximated by another sweep.
        if (p.twist != 0.0) {
            const char* why = nullptr;
            if (p.orientation == "fixed") why = "a twist needs the orientation that turns with the path, not the fixed one";
            else if (path.closed) why = "a twist along a closed path would not meet its own start";
            else if (path.hasCorner()) why = "a twist along a path with corners is not built yet; use a path whose elements join smoothly";
            if (why) {
                out.problem = makeProblem(protocol::problem::kUnsupportedFeature, what + ": " + why + ".", {f});
                return out;
            }
        }
        if (p.scale != 1.0 && path.closed) {
            out.problem = makeProblem(protocol::problem::kUnsupportedFeature, what + ": a closed path cannot change the size of the profile, the end would not meet the start; use the scale 1.", {f});
            return out;
        }

        // The auxiliary spine of the twist, built once for all loops.
        TopoDS_Wire aux;
        if (p.twist != 0.0) {
            double minRadius = std::numeric_limits<double>::infinity();
            for (const double r : path.minRadii()) minRadius = std::min(minRadius, r);
            const double d = std::min({1.0, 0.1 * minRadius, 0.05 * path.length});
            aux = auxiliarySpine(path, p.twist * kRad, d);
            stopHere();
        }

        struct Part {
            BodyShape body;
            Estimate estimate;
        };
        std::vector<Part> parts;
        double reach = 0.0;
        for (std::size_t k = 0; k < profiles.size(); ++k) {
            const SketchProfile& profile = profiles[k];
            model::CheckedProfileFace checked = model::checkedProfileFace(profile.region, profile.frame, what, p.cancelled);
            if (!checked.face) {
                out.problem = std::move(checked.problem);
                return out;
            }
            const model::ProfileFace& pf = *checked.face;
            GProp_GProps whole;
            if (kernel::hasFreeForm(pf.face)) BRepGProp::SurfaceProperties(pf.face, whole, 1e-9);
            else BRepGProp::SurfaceProperties(pf.face, whole);
            stopHere();
            Moments moments;
            moments.area = whole.Mass();
            moments.centroid = whole.CentreOfMass();
            moments.normal = dir(profile.frame.normal);
            Bnd_Box box;
            BRepBndLib::Add(pf.face, box);
            if (!box.IsVoid()) {
                double x0 = 0, y0 = 0, z0 = 0, x1 = 0, y1 = 0, z1 = 0;
                box.Get(x0, y0, z0, x1, y1, z1);
                reach = std::max(reach, gp_Pnt(x0, y0, z0).Distance(gp_Pnt(x1, y1, z1)) / 2.0);
            }

            const std::string tag = profiles.size() > 1 ? ":" + std::to_string(k + 1) : "";
            const std::vector<TopoDS_Wire> loops = loopsOf(pf.face);
            BodyShape swept = sweepLoop(pf, loops.front(), profile.frame, path, p, what, tag, interrupt, aux).body;
            for (std::size_t h = 1; h < loops.size(); ++h) {
                // The hole is swept on its own and cut from the solid; its caps get names of their own, which vanish with them.
                BodyShape hole = sweepLoop(pf, loops[h], profile.frame, path, p, what, tag + ":hole" + std::to_string(h), interrupt, aux).body;
                CombineParams cp;
                cp.step = f;
                cp.targetId = f;
                cp.label = what + " (cutting a hole of the profile)";
                cp.toolWhat = "a hole of the profile";
                cp.cancelled = p.cancelled;
                CombineOutcome cut = combine(swept, hole, CombineOp::Cut, cp);
                if (cut.problem) {
                    out.problem = std::move(cut.problem);
                    out.check = std::move(cut.check);
                    return out;
                }
                swept = std::move(*cut.body);
            }
            Part part;
            part.body = std::move(swept);
            part.estimate = estimateVolume(moments, path, p);
            stopHere();
            parts.push_back(std::move(part));
        }

        // Profiles that touch are one solid (an adjacent region shares its side faces with the next one); the others stay apart.
        bool exact = true;
        double volume = 0.0, upper = 0.0;
        for (const Part& part : parts) {
            exact = exact && part.estimate.exact;
            volume += part.estimate.volume;
            upper += part.estimate.upper;
        }
        std::vector<BodyShape> solids;
        for (Part& part : parts) solids.push_back(std::move(part.body));
        const auto touching = [&](const BodyShape& a, const BodyShape& b) {
            BRepExtrema_DistShapeShape distance(a.shape, b.shape);
            return distance.IsDone() && distance.Value() < 10.0 * Precision::Confusion();
        };
        for (bool again = true; again && solids.size() > 1;) {
            again = false;
            for (std::size_t i = 0; i < solids.size() && !again; ++i)
                for (std::size_t j = i + 1; j < solids.size() && !again; ++j) {
                    if (!touching(solids[i], solids[j])) continue;
                    CombineParams cp;
                    cp.step = f;
                    cp.targetId = f;
                    cp.label = what + " (joining the profiles that touch)";
                    cp.toolWhat = "a profile";
                    cp.cancelled = p.cancelled;
                    CombineOutcome fused = combine(solids[i], solids[j], CombineOp::Join, cp);
                    if (fused.problem) {
                        out.problem = std::move(fused.problem);
                        out.check = std::move(fused.check);
                        return out;
                    }
                    solids[i] = std::move(*fused.body);
                    solids.erase(solids.begin() + static_cast<std::ptrdiff_t>(j));
                    again = true;
                }
        }

        BodyShape body;
        if (solids.size() == 1) {
            body = std::move(solids.front());
        } else {
            BRep_Builder builder;
            TopoDS_Compound compound;
            builder.MakeCompound(compound);
            for (BodyShape& s : solids) {
                builder.Add(compound, s.shape);
                body.faces.insert(body.faces.end(), s.faces.begin(), s.faces.end());
                body.edges.insert(body.edges.end(), s.edges.begin(), s.edges.end());
                body.vertices.insert(body.vertices.end(), s.vertices.begin(), s.vertices.end());
                body.history.entries.insert(body.history.entries.end(), s.history.entries.begin(), s.history.entries.end());
            }
            body.shape = compound;
        }
        body.history.step = f;

        kernel::Expectation expect;
        expect.solidCount = static_cast<int>(solids.size());
        if (exact) {
            expect.volume = volume;
            expect.relativeTolerance = kVolumeTolerance;
        }
        ToolCheck checked = checkTool(body, expect, what, p.cancelled);
        out.check = checked.check;
        if (!checked.problem && !exact && checked.check.volume > upper * (1.0 + 1e-6)) {
            auto problem = makeProblem(protocol::problem::kResultImplausible,
                                       what + ": the volume is " + exactText(checked.check.volume) + " mm^3, but a sweep of these profiles along this path cannot hold more than " +
                                           exactText(upper) + " mm^3.");
            problem.values = std::map<std::string, double>{{"volume", checked.check.volume}, {"expectedVolume", upper}};
            checked.problem = std::move(problem);
        }
        if (checked.problem) {
            // A kernel result that is broken where the path bends or turns tighter than the profile is wide, or crosses itself, says so.
            const bool broken = checked.problem->code == protocol::problem::kResultInvalid || checked.problem->code == protocol::problem::kResultImplausible;
            std::vector<std::string> suspects;
            if (broken) suspects = selfIntersectionSuspects(path, p, reach);
            if (!suspects.empty()) {
                out.problem = makeProblem(protocol::problem::kSweepSelfIntersects,
                                          what + ": the swept body runs into itself; the path bends or turns tighter than the profile is wide, or crosses itself (the path elements " +
                                              joined(suspects) + "). Kernel finding: " + checked.problem->message,
                                          suspects);
            } else {
                out.problem = std::move(checked.problem);
            }
            return out;
        }
        out.body = std::move(body);
    } catch (const EngineError&) {
        throw;
    } catch (const NoTangent& e) {
        stopHere();
        const bool known = e.element >= 0 && static_cast<std::size_t>(e.element) < p.elements.size();
        const std::string name = known ? p.elements[static_cast<std::size_t>(e.element)].name : std::string();
        out.problem = makeProblem(protocol::problem::kReferenceUnsuitable,
                                  what + ": the path element " + (known ? name + " " : std::string()) +
                                      "has no direction at one of its points (a spline whose first or last two poles coincide, for example), so the profile cannot follow it there; move "
                                      "those points apart or choose another path.",
                                  known ? std::vector<std::string>{name} : std::vector<std::string>{});
    } catch (const WireMismatch& e) {
        stopHere();
        out.problem = makeProblem(protocol::problem::kKernelFailed, e.message);
    } catch (const NamingFailed& e) {
        stopHere();
        out.problem = makeProblem(protocol::problem::kKernelFailed, e.what());
    } catch (const naming::NamingLost& e) {
        stopHere();
        out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": " + e.what() + ".");
    } catch (const Standard_Failure&) {
        stopHere();
        out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": the kernel failed (" + model::detail::describeFailure() + ").");
    }
    return out;
}

} // namespace hc::features
