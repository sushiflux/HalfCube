// Projections of a sketch: see sketch_project.hpp.
#include "features/sketch_project.hpp"

#include "kernel/interrupt.hpp"
#include "model/shape_tools.hpp"
#include "model/sketch_plane.hpp"
#include "naming/resolve.hpp"

#include <BOPTools_AlgoTools3D.hxx>
#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Section.hxx>
#include <BRepAlgoAPI_Splitter.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <Bnd_Box2d.hxx>
#include <Geom2dAPI_ProjectPointOnCurve.hxx>
#include <Geom2dConvert_ApproxCurve.hxx>
#include <Geom2d_BSplineCurve.hxx>
#include <Geom2d_Circle.hxx>
#include <Geom2d_Ellipse.hxx>
#include <Geom2d_Line.hxx>
#include <Geom2d_TrimmedCurve.hxx>
#include <GeomConvert.hxx>
#include <GeomConvert_ApproxCurve.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_BezierCurve.hxx>
#include <HLRAlgo_Projector.hxx>
#include <HLRBRep_Algo.hxx>
#include <HLRBRep_HLRToShape.hxx>
#include <GeomAPI.hxx>
#include <IntCurvesFace_ShapeIntersector.hxx>
#include <IntTools_Context.hxx>
#include <NCollection_Array1.hxx>
#include <Precision.hxx>
#include <ShapeUpgrade_UnifySameDomain.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Ax2.hxx>
#include <gp_Ax3.hxx>
#include <gp_Circ.hxx>
#include <gp_Elips.hxx>
#include <gp_Lin.hxx>
#include <gp_Lin2d.hxx>
#include <gp_Pln.hxx>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>
#include <map>
#include <numbers>
#include <set>
#include <type_traits>
#include <utility>
#include <variant>

namespace hc::features {

using model::detail::describeFailure;
using model::detail::dir;
using model::detail::pnt;

namespace {

constexpr double kPi = std::numbers::pi;
// Two radii of a projected conic closer than this (relative) make a circle.
constexpr double kRoundRelative = 1e-9;
// A piece of an outline lies on a projected edge, or touches a face along the normal, when its sample points are this close (mm).
constexpr double kSourceTolerance = 1e-5;

// Sketch coordinates of model points and directions in one frame.
struct PlaneMap {
    gp_Pnt o;
    gp_Vec u, v, n;
    explicit PlaneMap(const model::Frame& f)
        : o(f.origin.x, f.origin.y, f.origin.z), u(f.u.x, f.u.y, f.u.z), v(f.v.x, f.v.y, f.v.z), n(f.normal.x, f.normal.y, f.normal.z) {}
    gp_Pnt2d at(const gp_Pnt& p) const {
        const gp_Vec d(o, p);
        return {d.Dot(u), d.Dot(v)};
    }
    gp_Vec2d along(const gp_Vec& w) const { return {w.Dot(u), w.Dot(v)}; }
};

// The frame of HLR's results: they lie in the projector's own plane, x along its x direction (the sketch u), y along v.
const model::Frame kLocal{{0.0, 0.0, 0.0}, {1.0, 0.0, 0.0}, {0.0, 1.0, 0.0}, {0.0, 0.0, 1.0}};

PlaneCurve pointCurve(gp_Pnt2d at, std::string name) {
    PlaneCurve c;
    c.kind = PlaneCurve::Kind::Point;
    c.start = at;
    c.end = at;
    c.startName = std::move(name);
    return c;
}

// A straight piece from a to b, or a point when they meet.
PlaneCurve segment(gp_Pnt2d a, gp_Pnt2d b, const std::string& na, const std::string& nb) {
    if (a.Distance(b) <= kProjectStraight) return pointCurve(a, na.empty() ? nb : na);
    PlaneCurve c;
    c.kind = PlaneCurve::Kind::Line;
    c.start = a;
    c.end = b;
    c.startName = na;
    c.endName = nb;
    return c;
}

// A conic c + cos t P + sin t Q (t from f to l) as it lies in the sketch: P and Q are the projected axis vectors (scaled by the
// radii), conjugate semi-diameters of the projected ellipse. Its radii are the singular values of [P Q], the major axis the
// eigenvector of the larger eigenvalue of [P Q][P Q]^T. Seen edge-on (minor radius gone) it is the stretch of the line it
// covers; with equal radii a circle. t runs counter-clockwise in the sketch when det [P Q] > 0.
PlaneCurve conic(gp_Pnt2d c, gp_Vec2d p, gp_Vec2d q, double f, double l, const std::string& nf, const std::string& nl) {
    const double a = p.X() * p.X() + q.X() * q.X(), b = p.X() * p.Y() + q.X() * q.Y(), d = p.Y() * p.Y() + q.Y() * q.Y();
    const double mean = 0.5 * (a + d), dev = std::hypot(0.5 * (a - d), b);
    // The small one from the area (major x minor = |P x Q|): the difference mean - dev has lost its digits where the ellipse is thin, and its root
    // of a circle seen edge-on is up to 1e-8 of the radius instead of nothing.
    const double major = std::sqrt(mean + dev), area = std::abs(p.Crossed(q)), minor = major > 0.0 ? area / major : 0.0;
    const double theta = 0.5 * std::atan2(2.0 * b, a - d);
    const gp_Dir2d axis(std::cos(theta), std::sin(theta));
    const auto at = [&](double t) { return gp_Pnt2d(c.XY() + p.XY() * std::cos(t) + q.XY() * std::sin(t)); };
    const bool closed = l - f >= 2.0 * kPi - 1e-9;
    if (minor <= kProjectStraight) {
        // Edge-on: s(t) = (P . axis) cos t + (Q . axis) sin t = R cos(t - phi); its extremes over [f, l] are at the ends or at
        // phi + k pi inside.
        const double pa = p.Dot(gp_Vec2d(axis)), qa = q.Dot(gp_Vec2d(axis));
        const double phi = std::atan2(qa, pa);
        std::vector<double> ts{f, l};
        for (double t = phi - 4.0 * kPi; t <= l + kPi; t += kPi)
            if (t > f && t < l) ts.push_back(t);
        double tMin = f, tMax = f, sMin = 0.0, sMax = 0.0;
        bool first = true;
        for (const double t : ts) {
            const double s = pa * std::cos(t) + qa * std::sin(t);
            if (first || s < sMin) sMin = s, tMin = t;
            if (first || s > sMax) sMax = s, tMax = t;
            first = false;
        }
        const auto nameAt = [&](double t) { return closed ? std::string() : t == f ? nf : t == l ? nl : std::string(); };
        return segment(gp_Pnt2d(c.XY() + gp_XY(axis.X(), axis.Y()) * sMin), gp_Pnt2d(c.XY() + gp_XY(axis.X(), axis.Y()) * sMax), nameAt(tMin), nameAt(tMax));
    }
    const bool ccw = p.X() * q.Y() - p.Y() * q.X() > 0.0;
    PlaneCurve out;
    out.center = c;
    if (major - minor <= kRoundRelative * major) {
        out.radius = 0.5 * (major + minor);
        out.kind = closed ? PlaneCurve::Kind::Circle : PlaneCurve::Kind::Arc;
    } else {
        out.axis = axis;
        out.major = major;
        out.minor = minor;
        out.kind = closed ? PlaneCurve::Kind::Ellipse : PlaneCurve::Kind::EllipseArc;
    }
    if (!closed) {
        out.start = at(ccw ? f : l);
        out.end = at(ccw ? l : f);
        out.startName = ccw ? nf : nl;
        out.endName = ccw ? nl : nf;
    }
    return out;
}

// A B-spline (any free-form edge) projected: an affine map keeps a (rational) B-spline exactly, with projected poles and the
// same weights, knots and degree. A straight one becomes a line (a point when it has no extent), a rational one is replaced
// by a non-rational approximation within kProjectStraight where OCCT finds one.
PlaneCurve freeForm(const PlaneMap& m, const occ::handle<Geom_BSplineCurve>& bs, double f, double l, bool closed, const std::string& nf,
                    const std::string& nl) {
    if (!closed && !bs->IsPeriodic() && (f > bs->FirstParameter() + 1e-12 || l < bs->LastParameter() - 1e-12)) bs->Segment(f, l);
    if (!closed && bs->IsPeriodic()) bs->Segment(f, l);
    const NCollection_Array1<gp_Pnt>& poles3 = bs->Poles();
    std::vector<gp_Pnt2d> poles;
    poles.reserve(static_cast<std::size_t>(poles3.Length()));
    for (int i = poles3.Lower(); i <= poles3.Upper(); ++i) poles.push_back(m.at(poles3(i)));
    const gp_Pnt2d a = m.at(bs->Value(bs->FirstParameter())), b = m.at(bs->Value(bs->LastParameter()));
    // A point: every pole (and so the whole curve, which lies in their convex hull) within reach of the first.
    if (std::all_of(poles.begin(), poles.end(), [&](const gp_Pnt2d& q) { return q.Distance(poles.front()) <= kProjectStraight; }))
        return pointCurve(a, nf.empty() ? nl : nf);
    // Straight: every pole within reach of the line through the two poles farthest apart.
    std::size_t i0 = 0, i1 = 0;
    double far = -1.0;
    for (std::size_t i = 0; i < poles.size(); ++i)
        for (std::size_t j = i + 1; j < poles.size(); ++j)
            if (poles[i].SquareDistance(poles[j]) > far) far = poles[i].SquareDistance(poles[j]), i0 = i, i1 = j;
    const gp_Dir2d along(gp_Vec2d(poles[i0], poles[i1]));
    const gp_Lin2d line(poles[i0], along);
    if (std::all_of(poles.begin(), poles.end(), [&](const gp_Pnt2d& q) { return line.Distance(q) <= kProjectStraight; })) {
        // Monotone along the line when the poles are (variation diminishing): the curve runs from a to b. Otherwise it folds
        // back on itself and the stretch it covers is found by sampling (ends unnamed).
        bool up = true, down = true;
        for (std::size_t i = 1; i < poles.size(); ++i) {
            const double ds = gp_Vec2d(poles[i - 1], poles[i]).Dot(gp_Vec2d(along));
            up = up && ds >= -kProjectStraight;
            down = down && ds <= kProjectStraight;
        }
        if ((up || down) && !closed) return segment(a, b, nf, nl);
        double sMin = 0.0, sMax = 0.0;
        gp_Pnt2d pMin = a, pMax = a;
        constexpr int kSamples = 2048;
        for (int k = 0; k <= kSamples; ++k) {
            const double t = bs->FirstParameter() + (bs->LastParameter() - bs->FirstParameter()) * k / kSamples;
            const gp_Pnt2d q = m.at(bs->Value(t));
            const double s = gp_Vec2d(poles[i0], q).Dot(gp_Vec2d(along));
            if (k == 0 || s < sMin) sMin = s, pMin = q;
            if (k == 0 || s > sMax) sMax = s, pMax = q;
        }
        return segment(pMin, pMax, {}, {});
    }
    PlaneCurve out;
    out.kind = PlaneCurve::Kind::Spline;
    out.degree = bs->Degree();
    out.periodic = bs->IsPeriodic();
    for (int i = bs->Knots().Lower(); i <= bs->Knots().Upper(); ++i) out.knots.push_back(bs->Knot(i));
    for (int i = bs->Multiplicities().Lower(); i <= bs->Multiplicities().Upper(); ++i) out.mults.push_back(bs->Multiplicity(i));
    out.poles = std::move(poles);
    if (bs->IsRational()) {
        for (int i = 1; i <= bs->NbPoles(); ++i) out.weights.push_back(bs->Weight(i));
        // A non-rational copy where OCCT can make one within the straightness tolerance: the sketch's own splines and the
        // regions take non-rational ones only.
        try {
            NCollection_Array1<gp_Pnt2d> p2(1, static_cast<int>(out.poles.size()));
            NCollection_Array1<double> w2(1, static_cast<int>(out.weights.size()));
            NCollection_Array1<double> k2(1, static_cast<int>(out.knots.size()));
            NCollection_Array1<int> m2(1, static_cast<int>(out.mults.size()));
            for (int i = 1; i <= p2.Length(); ++i) p2(i) = out.poles[static_cast<std::size_t>(i - 1)];
            for (int i = 1; i <= w2.Length(); ++i) w2(i) = out.weights[static_cast<std::size_t>(i - 1)];
            for (int i = 1; i <= k2.Length(); ++i) k2(i) = out.knots[static_cast<std::size_t>(i - 1)];
            for (int i = 1; i <= m2.Length(); ++i) m2(i) = out.mults[static_cast<std::size_t>(i - 1)];
            occ::handle<Geom2d_BSplineCurve> rational = new Geom2d_BSplineCurve(p2, w2, k2, m2, out.degree, out.periodic);
            Geom2dConvert_ApproxCurve approx(occ::handle<Geom2d_Curve>(rational), kProjectStraight, GeomAbs_C2, 200, 9);
            if (approx.HasResult() && approx.MaxError() <= kProjectStraight && !approx.Curve()->IsRational()) {
                const occ::handle<Geom2d_BSplineCurve> plain = approx.Curve();
                out.degree = plain->Degree();
                out.periodic = plain->IsPeriodic();
                out.poles.clear();
                out.knots.clear();
                out.mults.clear();
                out.weights.clear();
                for (int i = 1; i <= plain->NbPoles(); ++i) out.poles.push_back(plain->Pole(i));
                for (int i = 1; i <= plain->NbKnots(); ++i) out.knots.push_back(plain->Knot(i)), out.mults.push_back(plain->Multiplicity(i));
            }
        } catch (const Standard_Failure&) {
            // The rational spline stays as it is.
        }
    }
    if (!out.periodic) {
        out.start = a;
        out.end = b;
        out.startName = nf;
        out.endName = nl;
    }
    return out;
}

// The kernel curve of a projected curve in sketch coordinates (for distances), or null for a point.
occ::handle<Geom2d_Curve> curve2d(const PlaneCurve& c) {
    switch (c.kind) {
    case PlaneCurve::Kind::Point: return {};
    case PlaneCurve::Kind::Line:
        return new Geom2d_TrimmedCurve(new Geom2d_Line(c.start, gp_Dir2d(gp_Vec2d(c.start, c.end))), 0.0, c.start.Distance(c.end));
    case PlaneCurve::Kind::Circle: return new Geom2d_Circle(gp_Ax2d(c.center, gp_Dir2d(1.0, 0.0)), c.radius);
    case PlaneCurve::Kind::Arc: {
        const double t0 = std::atan2(c.start.Y() - c.center.Y(), c.start.X() - c.center.X());
        double t1 = std::atan2(c.end.Y() - c.center.Y(), c.end.X() - c.center.X());
        while (t1 <= t0) t1 += 2.0 * kPi;
        return new Geom2d_TrimmedCurve(new Geom2d_Circle(gp_Ax2d(c.center, gp_Dir2d(1.0, 0.0)), c.radius), t0, t1);
    }
    case PlaneCurve::Kind::Ellipse: return new Geom2d_Ellipse(gp_Ax2d(c.center, c.axis), c.major, c.minor);
    case PlaneCurve::Kind::EllipseArc: {
        const gp_Vec2d ax(c.axis), perp(-c.axis.Y(), c.axis.X());
        const auto param = [&](gp_Pnt2d q) {
            const gp_Vec2d d(c.center, q);
            return std::atan2(d.Dot(perp) / c.minor, d.Dot(ax) / c.major);
        };
        const double t0 = param(c.start);
        double t1 = param(c.end);
        while (t1 <= t0) t1 += 2.0 * kPi;
        return new Geom2d_TrimmedCurve(new Geom2d_Ellipse(gp_Ax2d(c.center, c.axis), c.major, c.minor), t0, t1);
    }
    case PlaneCurve::Kind::Spline: {
        NCollection_Array1<gp_Pnt2d> p(1, static_cast<int>(c.poles.size()));
        NCollection_Array1<double> k(1, static_cast<int>(c.knots.size()));
        NCollection_Array1<int> m(1, static_cast<int>(c.mults.size()));
        for (int i = 1; i <= p.Length(); ++i) p(i) = c.poles[static_cast<std::size_t>(i - 1)];
        for (int i = 1; i <= k.Length(); ++i) k(i) = c.knots[static_cast<std::size_t>(i - 1)];
        for (int i = 1; i <= m.Length(); ++i) m(i) = c.mults[static_cast<std::size_t>(i - 1)];
        if (c.weights.empty()) return new Geom2d_BSplineCurve(p, k, m, c.degree, c.periodic);
        NCollection_Array1<double> w(1, static_cast<int>(c.weights.size()));
        for (int i = 1; i <= w.Length(); ++i) w(i) = c.weights[static_cast<std::size_t>(i - 1)];
        return new Geom2d_BSplineCurve(p, w, k, m, c.degree, c.periodic);
    }
    }
    return {};
}

// Distance of a point to a projected curve (its ends included).
double distanceTo(const PlaneCurve& c, const occ::handle<Geom2d_Curve>& g, gp_Pnt2d q) {
    if (g.IsNull()) return q.Distance(c.start);
    double best = std::numeric_limits<double>::infinity();
    if (c.kind == PlaneCurve::Kind::Line || c.kind == PlaneCurve::Kind::Arc || c.kind == PlaneCurve::Kind::EllipseArc ||
        (c.kind == PlaneCurve::Kind::Spline && !c.periodic))
        best = std::min(q.Distance(c.start), q.Distance(c.end));
    try {
        Geom2dAPI_ProjectPointOnCurve proj(q, g);
        if (proj.NbPoints() > 0) best = std::min(best, proj.LowerDistance());
    } catch (const Standard_Failure&) {
    }
    return best;
}

// Where a projected curve is, for ordering pieces: the middle of its ends, the centre of a closed one.
gp_Pnt2d placeOf(const PlaneCurve& c) {
    switch (c.kind) {
    case PlaneCurve::Kind::Circle:
    case PlaneCurve::Kind::Ellipse: return c.center;
    case PlaneCurve::Kind::Spline:
        if (c.periodic) {
            gp_XY sum(0.0, 0.0);
            for (const auto& p : c.poles) sum += p.XY();
            return gp_Pnt2d(sum / static_cast<double>(c.poles.size()));
        }
        [[fallthrough]];
    default: return gp_Pnt2d(0.5 * (c.start.XY() + c.end.XY()));
    }
}

const std::string* nameIn(const std::vector<model::Named>& list, const TopoDS_Shape& shape) {
    for (const model::Named& n : list)
        if (n.shape.IsSame(shape)) return &n.name;
    return nullptr;
}

// A projected body edge, ready to be compared with pieces of an outline.
struct EdgeCandidate {
    const std::string* name;
    PlaneCurve curve;
    occ::handle<Geom2d_Curve> geom;
    Bnd_Box2d box;
};

Bnd_Box2d boxOf(const PlaneCurve& c) {
    Bnd_Box2d box;
    switch (c.kind) {
    case PlaneCurve::Kind::Circle:
    case PlaneCurve::Kind::Arc:
        box.Update(c.center.X() - c.radius, c.center.Y() - c.radius, c.center.X() + c.radius, c.center.Y() + c.radius);
        break;
    case PlaneCurve::Kind::Ellipse:
    case PlaneCurve::Kind::EllipseArc:
        box.Update(c.center.X() - c.major, c.center.Y() - c.major, c.center.X() + c.major, c.center.Y() + c.major);
        break;
    case PlaneCurve::Kind::Spline:
        for (const auto& p : c.poles) box.Add(p);
        break;
    default:
        box.Add(c.start);
        box.Add(c.end);
    }
    box.Enlarge(kSourceTolerance);
    return box;
}

} // namespace

// ------------------------------------------------------------------------------------------------ projectEdge

std::optional<PlaneCurve> projectEdge(const TopoDS_Edge& edge, const model::Frame& frame, const VertexNames& names) {
    if (BRep_Tool::Degenerated(edge)) return std::nullopt;
    const PlaneMap m(frame);
    const BRepAdaptor_Curve c(edge);
    const double f = c.FirstParameter(), l = c.LastParameter();
    if (!(l > f)) return std::nullopt;
    // The vertex at the first parameter of the edge's curve and the one at the last (the edge's own orientation aside).
    TopoDS_Vertex vf, vl;
    TopExp::Vertices(edge, vf, vl);
    const std::string nf = names && !vf.IsNull() ? names(vf) : std::string();
    const std::string nl = names && !vl.IsNull() ? names(vl) : std::string();
    const bool closed = !vf.IsNull() && vf.IsSame(vl);
    switch (c.GetType()) {
    case GeomAbs_Line: return segment(m.at(c.Value(f)), m.at(c.Value(l)), nf, nl);
    case GeomAbs_Circle: {
        const gp_Circ k = c.Circle();
        const double r = k.Radius();
        return conic(m.at(k.Location()), m.along(gp_Vec(k.XAxis().Direction()) * r), m.along(gp_Vec(k.YAxis().Direction()) * r), f, l, nf, nl);
    }
    case GeomAbs_Ellipse: {
        const gp_Elips e = c.Ellipse();
        return conic(m.at(e.Location()), m.along(gp_Vec(e.XAxis().Direction()) * e.MajorRadius()), m.along(gp_Vec(e.YAxis().Direction()) * e.MinorRadius()),
                     f, l, nf, nl);
    }
    case GeomAbs_BSplineCurve: {
        occ::handle<Geom_BSplineCurve> bs = occ::down_cast<Geom_BSplineCurve>(c.BSpline()->Copy());
        return freeForm(m, bs, f, l, closed, nf, nl);
    }
    case GeomAbs_BezierCurve: return freeForm(m, GeomConvert::CurveToBSplineCurve(c.Bezier()), f, l, closed, nf, nl);
    default: {
        // Other curves (offset curves, parabolas, curves on surfaces only): a B-spline within the straightness tolerance.
        GeomConvert_ApproxCurve approx(occ::handle<Adaptor3d_Curve>(new BRepAdaptor_Curve(edge)), kProjectStraight, GeomAbs_C2, 200, 9);
        if (!approx.HasResult()) return std::nullopt;
        occ::handle<Geom_BSplineCurve> bs = approx.Curve();
        return freeForm(m, bs, bs->FirstParameter(), bs->LastParameter(), closed, nf, nl);
    }
    }
}

// ------------------------------------------------------------------------------------------------ outline

SourcedCurves outlineOf(const model::BodyShape& body, const TopoDS_Shape& part, const model::Frame& frame, const CancelCheck& cancelled) {
    SourcedCurves out;
    const std::string what = "The outline of a projection";
    kernel::Interrupt stop(cancelled);
    const gp_Vec normal(frame.normal.x, frame.normal.y, frame.normal.z);
    // 1. The visible edges seen along the normal (sharp edges, smooth edges and contours of curved faces) in the projector's
    //    plane: the boundary of the shadow is among them (a ray along its boundary touches the body without entering it, so
    //    the first point it touches is seen).
    std::vector<TopoDS_Edge> seen;
    try {
        occ::handle<HLRBRep_Algo> algo = new HLRBRep_Algo();
        algo->Add(part);
        algo->Projector(HLRAlgo_Projector(gp_Ax2(pnt(frame.origin), dir(frame.normal), dir(frame.u))));
        algo->Update();
        algo->Hide();
        HLRBRep_HLRToShape shapes(algo);
        for (const TopoDS_Shape& s : {shapes.VCompound(), shapes.Rg1LineVCompound(), shapes.RgNLineVCompound(), shapes.OutLineVCompound()}) {
            if (s.IsNull()) continue;
            for (TopExp_Explorer e(s, TopAbs_EDGE); e.More(); e.Next()) {
                const TopoDS_Edge edge = TopoDS::Edge(e.Current());
                // Straight B-splines (circles seen edge-on) become lines, so they split and merge like lines.
                const std::optional<PlaneCurve> c = projectEdge(edge, kLocal);
                if (!c || c->kind == PlaneCurve::Kind::Point) continue;
                if (c->kind == PlaneCurve::Kind::Line) {
                    BRepBuilderAPI_MakeEdge line(gp_Pnt(c->start.X(), c->start.Y(), 0.0), gp_Pnt(c->end.X(), c->end.Y(), 0.0));
                    if (line.IsDone()) seen.push_back(line.Edge());
                } else {
                    // Rebuilt from the exact plane curve: an edge of the hidden-line removal keeps its own representation, which
                    // the splitter does not always take.
                    const occ::handle<Geom2d_Curve> g = curve2d(*c);
                    if (g.IsNull()) continue;
                    BRepBuilderAPI_MakeEdge made(GeomAPI::To3d(g, gp_Pln(gp::XOY())));
                    if (made.IsDone()) seen.push_back(made.Edge());
                }
            }
        }
    } catch (const Standard_Failure&) {
        out.failure = "The hidden-line removal of the outline failed: " + describeFailure();
        return out;
    }
    stop.throwIfStopped(what);
    if (seen.empty()) return out;
    // 2. The cells of the plane these edges cut out (a rectangle around them split by every edge).
    Bnd_Box box;
    for (const auto& e : seen) BRepBndLib::Add(e, box);
    double x0, y0, z0, x1, y1, z1;
    box.Get(x0, y0, z0, x1, y1, z1);
    const double margin = 1.0 + 0.1 * std::max(x1 - x0, y1 - y0);
    std::vector<TopoDS_Face> inside;
    TopoDS_Shape cells;
    try {
        const TopoDS_Face sheet = BRepBuilderAPI_MakeFace(gp_Pln(gp::XOY()), x0 - margin, x1 + margin, y0 - margin, y1 + margin).Face();
        BRepAlgoAPI_Splitter split;
        NCollection_List<TopoDS_Shape> args, tools;
        args.Append(sheet);
        for (const auto& e : seen) tools.Append(e);
        split.SetArguments(args);
        split.SetTools(tools);
        split.SetFuzzyValue(kProjectMerge);
        split.SetRunParallel(false);
        split.Build(stop.range());
        stop.throwIfStopped(what);
        if (!split.IsDone() || split.HasErrors()) {
            out.failure = "Splitting the plane along the outline failed.";
            return out;
        }
        cells = split.Shape();
        // 3. A cell lies in the shadow when the line along the normal through a point inside it meets the part.
        IntCurvesFace_ShapeIntersector hit;
        hit.Load(part, Precision::Confusion());
        const occ::handle<IntTools_Context> context = new IntTools_Context();
        for (TopExp_Explorer e(cells, TopAbs_FACE); e.More(); e.Next()) {
            const TopoDS_Face cell = TopoDS::Face(e.Current());
            gp_Pnt p;
            gp_Pnt2d p2;
            if (BOPTools_AlgoTools3D::PointInFace(cell, p, p2, context) != 0) continue;
            const model::Vec3d w = frame.at(p.X(), p.Y());
            hit.Perform(gp_Lin(gp_Pnt(w.x, w.y, w.z), gp_Dir(normal)), -Precision::Infinite(), Precision::Infinite());
            if (hit.IsDone() && hit.NbPnt() > 0) inside.push_back(cell);
            stop.throwIfStopped(what);
        }
    } catch (const Standard_Failure&) {
        out.failure = "Finding the shadow of the outline failed: " + describeFailure();
        return out;
    }
    if (inside.empty()) return out;
    // 4. The shadow as few faces as possible: cells merged, edges on one curve joined. Its edges are the outline.
    TopoDS_Shape shadow;
    try {
        TopoDS_Compound all;
        BRep_Builder builder;
        builder.MakeCompound(all);
        for (const auto& f : inside) builder.Add(all, f);
        ShapeUpgrade_UnifySameDomain unify(all, true, true, true);
        unify.Build();
        shadow = unify.Shape();
    } catch (const Standard_Failure&) {
        out.failure = "Merging the shadow of the outline failed: " + describeFailure();
        return out;
    }
    stop.throwIfStopped(what);
    if (!BRepCheck_Analyzer(shadow).IsValid()) {
        out.failure = "The shadow of the outline is not a valid set of faces.";
        return out;
    }
    // An edge between two faces of the shadow (cells that did not merge) is inside it, not on its boundary.
    model::detail::AncestorMap faceOf;
    TopExp::MapShapesAndAncestors(shadow, TopAbs_EDGE, TopAbs_FACE, faceOf);
    // 5. The source of every piece: the body edges of the part, projected exactly, and its curved faces.
    std::vector<EdgeCandidate> edges;
    {
        model::detail::ShapeMap partEdges;
        TopExp::MapShapes(part, TopAbs_EDGE, partEdges);
        for (int i = 1; i <= partEdges.Extent(); ++i) {
            const std::string* name = nameIn(body.edges, partEdges(i));
            if (!name) continue;
            try {
                const auto c = projectEdge(TopoDS::Edge(partEdges(i)), frame);
                if (!c || c->kind == PlaneCurve::Kind::Point) continue;
                edges.push_back({name, *c, curve2d(*c), boxOf(*c)});
            } catch (const Standard_Failure&) {
            }
        }
    }
    std::vector<std::pair<const std::string*, TopoDS_Face>> curvedFaces;
    for (TopExp_Explorer e(part, TopAbs_FACE); e.More(); e.Next()) {
        const TopoDS_Face face = TopoDS::Face(e.Current());
        if (BRepAdaptor_Surface(face, false).GetType() == GeomAbs_Plane) continue;
        if (const std::string* name = nameIn(body.faces, face)) curvedFaces.emplace_back(name, face);
    }
    Bnd_Box partBox;
    BRepBndLib::Add(part, partBox);
    // The ray must reach through the whole part from a point of the sketch plane, which may lie far from it.
    double bx0 = 0.0, by0 = 0.0, bz0 = 0.0, bx1 = 0.0, by1 = 0.0, bz1 = 0.0;
    if (!partBox.IsVoid()) partBox.Get(bx0, by0, bz0, bx1, by1, bz1);
    const gp_Pnt partCentre(0.5 * (bx0 + bx1), 0.5 * (by0 + by1), 0.5 * (bz0 + bz1));
    const double partRadius = partBox.IsVoid() ? 1.0 : 0.5 * std::sqrt(partBox.SquareExtent()) + 1.0;
    for (int i = 1; i <= faceOf.Extent(); ++i) {
        if (faceOf(i).Extent() != 1) continue;
        const TopoDS_Edge edge = TopoDS::Edge(faceOf.FindKey(i));
        std::optional<PlaneCurve> c;
        try {
            c = projectEdge(edge, kLocal);
        } catch (const Standard_Failure&) {
        }
        if (!c || c->kind == PlaneCurve::Kind::Point) continue;
        const BRepAdaptor_Curve along(edge);
        std::vector<gp_Pnt2d> samples;
        for (const double s : {0.25, 0.5, 0.75}) {
            const gp_Pnt q = along.Value(along.FirstParameter() + s * (along.LastParameter() - along.FirstParameter()));
            samples.emplace_back(q.X(), q.Y());
        }
        const std::string* source = nullptr;
        for (const auto& k : edges) {
            if (source && *source <= *k.name) continue;
            if (std::any_of(samples.begin(), samples.end(), [&](const gp_Pnt2d& q) { return k.box.IsOut(q); })) continue;
            if (std::all_of(samples.begin(), samples.end(), [&](const gp_Pnt2d& q) { return distanceTo(k.curve, k.geom, q) <= kSourceTolerance; }))
                source = k.name;
        }
        if (!source) {
            // A contour of a curved face: the line along the normal through the middle of the piece touches that face.
            const model::Vec3d w = frame.at(samples[1].X(), samples[1].Y());
            const gp_Pnt mid(w.x, w.y, w.z);
            const double reach = mid.Distance(partCentre) + partRadius;
            const TopoDS_Edge ray = BRepBuilderAPI_MakeEdge(gp_Lin(mid, gp_Dir(normal)), -reach, reach).Edge();
            for (const auto& [name, face] : curvedFaces) {
                if (source && *source <= *name) continue;
                try {
                    BRepExtrema_DistShapeShape dist(ray, face);
                    if (dist.IsDone() && dist.Value() <= kSourceTolerance) source = name;
                } catch (const Standard_Failure&) {
                }
            }
        }
        out.curves.push_back({std::move(*c), source ? *source : std::string()});
        stop.throwIfStopped(what);
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ section

SourcedCurves sectionOf(const model::BodyShape& body, const TopoDS_Shape& part, const model::Frame& frame, const CancelCheck& cancelled) {
    SourcedCurves out;
    const std::string what = "The section of a projection";
    kernel::Interrupt stop(cancelled);
    const gp_Pln plane(gp_Ax3(pnt(frame.origin), dir(frame.normal), dir(frame.u)));
    try {
        BRepAlgoAPI_Section section(part, plane, false);
        // The body must stay as it is: without this the kernel writes larger tolerances into the faces it is given.
        section.SetNonDestructive(true);
        section.ComputePCurveOn1(false);
        section.Approximation(false);
        section.SetRunParallel(false);
        section.Build(stop.range());
        stop.throwIfStopped(what);
        if (!section.IsDone() || section.HasErrors()) {
            out.failure = "The section with the sketch plane failed.";
            return out;
        }
        const TopoDS_Shape result = section.Shape();
        if (part.ShapeType() == TopAbs_EDGE) {
            // An edge crosses the plane at points; an edge lying in the plane is projected as it is.
            const std::string* name = nameIn(body.edges, part);
            const std::string source = name ? *name : std::string();
            bool along = false;
            for (TopExp_Explorer e(result, TopAbs_EDGE); e.More(); e.Next()) along = true;
            if (along) {
                if (auto c = projectEdge(TopoDS::Edge(part), frame)) out.curves.push_back({std::move(*c), source});
                return out;
            }
            const PlaneMap m(frame);
            for (TopExp_Explorer e(result, TopAbs_VERTEX); e.More(); e.Next())
                out.curves.push_back({pointCurve(m.at(BRep_Tool::Pnt(TopoDS::Vertex(e.Current()))), {}), source});
            return out;
        }
        for (TopExp_Explorer e(result, TopAbs_EDGE); e.More(); e.Next()) {
            const TopoDS_Edge edge = TopoDS::Edge(e.Current());
            auto c = projectEdge(edge, frame);
            if (!c || c->kind == PlaneCurve::Kind::Point) continue;
            TopoDS_Shape face;
            const std::string* name = section.HasAncestorFaceOn1(edge, face) ? nameIn(body.faces, face) : nullptr;
            out.curves.push_back({std::move(*c), name ? *name : std::string()});
        }
    } catch (const Standard_Failure&) {
        out.failure = "The section with the sketch plane failed: " + describeFailure();
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ the sketch step

namespace {

const char* modeWord(const std::string& mode) {
    return mode == "intersect" ? "the intersection" : mode == "silhouette" ? "the outline" : "the projection";
}

struct SourceParts {
    std::string body;
    std::string name;  // empty for a whole body
    naming::RefKind kind = naming::RefKind::Edge;
    std::string field;  // the path of the stored name inside the step
    bool whole = false;  // a whole body
};

SourceParts partsOf(const protocol::ProjectionSource& source, const std::string& field) {
    SourceParts out;
    std::visit(
        [&](const auto& s) {
            using S = std::decay_t<decltype(s)>;
            if constexpr (std::is_same_v<S, protocol::BodyEdgeGeomRef>) {
                out = {s.edge.body, s.edge.edge, naming::RefKind::Edge, field + ".edge.edge"};
            } else if constexpr (std::is_same_v<S, protocol::BodyFaceGeomRef>) {
                out = {s.face.body, s.face.face, naming::RefKind::Face, field + ".face.face"};
            } else {
                out = {s.body, {}, naming::RefKind::Face, field + ".body", true};
            }
        },
        source);
    return out;
}

// One curve or point a projection gave, with its base id and the body it comes from.
struct Piece {
    std::string base;  // <body>/<name>
    std::string body;
    PlaneCurve curve;
    // The projection (index in SketchFeature.projections) and its source the piece comes from (ProjectedOrigin).
    std::int64_t entry = -1;
    std::int64_t source = -1;
};

// Marks every piece added while it lives with the projection and source being worked out (also when that source ends early).
struct PieceOrigin {
    std::vector<Piece>& pieces;
    std::size_t from;
    std::int64_t entry;
    std::int64_t source;
    PieceOrigin(std::vector<Piece>& list, std::size_t start, std::int64_t e, std::int64_t s) : pieces(list), from(start), entry(e), source(s) {}
    PieceOrigin(const PieceOrigin&) = delete;
    PieceOrigin& operator=(const PieceOrigin&) = delete;
    ~PieceOrigin() {
        for (std::size_t k = from; k < pieces.size(); ++k) {
            pieces[k].entry = entry;
            pieces[k].source = source;
        }
    }
};

// Sets the origin fields of a projected point or curve from a piece (nothing for the face's own geometry).
template <typename T>
void setOrigin(T& item, std::int64_t entry, std::int64_t source) {
    if (entry < 0) return;
    item.projection = entry;
    item.source = source;
}

// Pieces of one outline or section get "<body>/<prefix><source>", with #1, #2 ... by position when one source has several.
void addSourced(std::vector<Piece>& pieces, SourcedCurves&& found, const std::string& body, const std::string& prefix) {
    std::map<std::string, std::vector<PlaneCurve>> bySource;
    for (auto& c : found.curves) bySource[c.source].push_back(std::move(c.curve));
    for (auto& [source, curves] : bySource) {
        std::stable_sort(curves.begin(), curves.end(), [](const PlaneCurve& a, const PlaneCurve& b) {
            const gp_Pnt2d pa = placeOf(a), pb = placeOf(b);
            if (std::abs(pa.X() - pb.X()) > kProjectMerge) return pa.X() < pb.X();
            if (std::abs(pa.Y() - pb.Y()) > kProjectMerge) return pa.Y() < pb.Y();
            return a.radius + a.major < b.radius + b.major;
        });
        const std::string base = body + "/" + prefix + (source.empty() ? std::string("?") : source);
        for (std::size_t k = 0; k < curves.size(); ++k)
            pieces.push_back({curves.size() > 1 ? base + "#" + std::to_string(k + 1) : base, body, std::move(curves[k])});
    }
}

// The counter-clockwise angle an arc or ellipse arc runs through from its start to its end, in [0, 2 pi): close to 0 for a
// tiny piece, close to 2 pi for one that goes almost all the way round.
double sweepOf(const PlaneCurve& c) {
    const auto angle = [&](gp_Pnt2d q) {
        const gp_Vec2d d(c.center, q);
        if (c.kind == PlaneCurve::Kind::Arc) return std::atan2(d.Y(), d.X());
        const gp_Vec2d ax(c.axis), perp(-c.axis.Y(), c.axis.X());
        return std::atan2(d.Dot(perp) / c.minor, d.Dot(ax) / c.major);
    };
    const double a = std::fmod(angle(c.end) - angle(c.start), 2.0 * kPi);
    return a < 0.0 ? a + 2.0 * kPi : a;
}

protocol::Vec2 vec2(gp_Pnt2d p) {
    protocol::Vec2 v;
    v.x = p.X();
    v.y = p.Y();
    return v;
}

// A point of projected geometry before ends that meet are joined: priority 0 for a point of the face the sketch lies on, 1 for
// a body vertex, 2 for a made-up end.
struct EndPoint {
    std::string id;
    gp_Pnt2d at;
    int priority = 2;
};

} // namespace

void checkProjections(const protocol::SketchFeature& f, const DocumentScan& scan, const std::string& where) {
    if (!f.projections) return;
    for (std::size_t i = 0; i < f.projections->size(); ++i) {
        const auto& p = (*f.projections)[i];
        const std::string at = where + ".projections[" + std::to_string(i) + "]";
        if (p.sources.empty()) scan.bad(at + ".sources (" + f.id + ") is empty; a projection names what it projects.");
        for (std::size_t j = 0; j < p.sources.size(); ++j) {
            const SourceParts s = partsOf(p.sources[j], at + ".sources[" + std::to_string(j) + "]");
            if (!scan.created(s.body))
                scan.bad(at + ".sources[" + std::to_string(j) + "] (" + f.id + ") names the body \"" + s.body +
                         "\", which no earlier step of the timeline creates.");
            if (!s.whole && s.name.empty())
                scan.bad(s.field + " (" + f.id + ") is empty; it names " + (s.kind == naming::RefKind::Edge ? "an edge" : "a face") + " of the body.");
        }
    }
}

std::vector<std::string> projectionNeeds(const protocol::SketchFeature& f, const StepContext& ctx) {
    std::vector<std::string> out;
    if (!f.projections) return out;
    for (const auto& p : *f.projections)
        for (const auto& source : p.sources) {
            const SourceParts s = partsOf(source, {});
            out.push_back(ctx.creatorOf(s.body));
            if (!s.whole) out.push_back(stepOfName(s.name));
        }
    return out;
}

ProjectionResult projectIntoSketch(const protocol::SketchFeature& f, const StepContext& ctx, const model::Frame& frame,
                                   const protocol::ProjectedGeometry* faceEdges, const std::string& faceBody) {
    ProjectionResult res;
    const std::string what = "Sketch " + f.id;
    const auto note = [&](protocol::Problem p) {
        if (!res.problem) res.problem = std::move(p);
    };
    std::set<std::string> faceEdgeIds;
    if (faceEdges)
        for (const auto& l : faceEdges->lines) faceEdgeIds.insert(l.id);
    if (faceEdges)
        for (const auto& c : faceEdges->circles) faceEdgeIds.insert(c.id);
    if (faceEdges)
        for (const auto& a : faceEdges->arcs) faceEdgeIds.insert(a.id);

    std::vector<Piece> pieces;
    const auto& list = *f.projections;
    for (std::size_t i = 0; i < list.size(); ++i) {
        const auto& projection = list[i];
        const std::string at = "projections[" + std::to_string(i) + "]";
        const std::size_t before = pieces.size();
        bool failed = false;
        std::vector<std::string> named;
        for (std::size_t j = 0; j < projection.sources.size(); ++j) {
            const PieceOrigin origin{pieces, pieces.size(), static_cast<std::int64_t>(i), static_cast<std::int64_t>(j)};
            const SourceParts s = partsOf(projection.sources[j], at + ".sources[" + std::to_string(j) + "]");
            named.push_back(s.body);
            if (!s.name.empty()) named.push_back(s.name);
            const auto state = ctx.body(s.body);
            if (!state) {
                failed = true;
                const std::string& by = ctx.creatorOf(s.body);
                if (const auto ended = ctx.endedBy(s.body))
                    note(makeProblem(protocol::problem::kReferenceLost,
                                     what + ": " + at + " takes body " + s.body + ", which step " + *ended +
                                         " ended before the sketch: it is no longer in the result. Choose what to project again.",
                                     {s.body}));
                else if (ctx.isMeshBody(s.body))
                    note(missingBodyProblem(ctx, s.body, what + ": " + at, "takes body"));
                else
                    note(makeProblem(protocol::problem::kUpstreamFailed, what + ": " + at + " takes body " + s.body + ", which its step " + by + " did not build.", {by}));
                continue;
            }
            const model::BodyShape& body = state->shape;
            const VertexNames vertexNames = [&body](const TopoDS_Vertex& v) {
                const std::string* n = nameIn(body.vertices, v);
                return n ? *n : std::string();
            };
            const auto outlineOrSection = [&](const TopoDS_Shape& part) {
                SourcedCurves found = projection.mode == "intersect" ? sectionOf(body, part, frame, ctx.cancelled()) : outlineOf(body, part, frame, ctx.cancelled());
                if (found.failure) {
                    failed = true;
                    note(makeProblem(protocol::problem::kKernelFailed,
                                     what + ": " + modeWord(projection.mode) + " " + at + " of body " + s.body + (s.name.empty() ? "" : " (" + s.name + ")") +
                                         " was not worked out: " + *found.failure + " The sketch was solved without it.",
                                     {s.body}));
                    return;
                }
                addSourced(pieces, std::move(found), s.body, projection.mode == "intersect" ? "@sec:" : "@sil:");
            };
            const auto projectOne = [&](const TopoDS_Edge& edge, const std::string& edgeName) {
                // An edge of the face the sketch lies on is there already (the face's projected edges).
                if (s.body == faceBody && faceEdgeIds.count(model::projectedEdgeId(edgeName))) return;
                try {
                    if (auto c = projectEdge(edge, frame, vertexNames)) pieces.push_back({s.body + "/" + edgeName, s.body, std::move(*c)});
                } catch (const Standard_Failure&) {
                    failed = true;
                    note(makeProblem(protocol::problem::kKernelFailed,
                                     what + ": the edge " + edgeName + " of body " + s.body + " could not be projected: " + describeFailure() +
                                         " The sketch was solved without it.",
                                     {s.body, edgeName}));
                }
            };
            if (s.whole) {
                outlineOrSection(body.shape);
                continue;
            }
            const auto& namedParts = s.kind == naming::RefKind::Edge ? body.edges : body.faces;
            const naming::Resolution found = naming::NameIndex(namedParts).resolve(s.name, naming::RefUse::Set);
            if (!found.found()) {
                failed = true;
                const std::string madeBy = stepOfName(s.name);
                if (found.status == naming::Resolution::Status::Lost && ctx.failed(madeBy))
                    note(makeProblem(protocol::problem::kUpstreamFailed,
                                     what + ": " + at + " takes " + naming::kindWord(s.kind) + " " + s.name + ", which step " + madeBy + " makes; that step failed.",
                                     {madeBy}));
                else if (auto p = naming::referenceProblem(found, {what, f.id, s.field, s.kind, s.body, s.name, "Choose what to project again."}))
                    note(std::move(*p));
                continue;
            }
            for (const model::Named* part : found.parts) {
                if (s.kind == naming::RefKind::Edge) {
                    if (projection.mode == "intersect") outlineOrSection(part->shape);
                    else projectOne(TopoDS::Edge(part->shape), part->name);
                } else if (projection.mode == "project") {
                    model::detail::ShapeMap faceEdgesOf;
                    TopExp::MapShapes(part->shape, TopAbs_EDGE, faceEdgesOf);
                    for (int k = 1; k <= faceEdgesOf.Extent(); ++k)
                        if (const std::string* edgeName = nameIn(body.edges, faceEdgesOf(k))) projectOne(TopoDS::Edge(faceEdgesOf(k)), *edgeName);
                } else {
                    outlineOrSection(part->shape);
                }
            }
            throwIfCancelled(ctx.cancelled(), what);
        }
        if (pieces.size() == before && !failed) {
            protocol::Problem p = makeProblem(protocol::problem::kProjectionEmpty,
                                              what + ": " + modeWord(projection.mode) + " " + at + " gives no geometry at this point of the timeline (" +
                                                  (projection.mode == "intersect" ? "what it names does not reach the sketch plane" : "nothing of what it names is left to project") +
                                                  "). The sketch was solved without it.",
                                              named);
            p.values = std::map<std::string, double>{{"projection", static_cast<double>(i)}};
            note(std::move(p));
        }
    }

    // Ids, with ends that meet joined into one point.
    std::vector<EndPoint> ends;
    if (faceEdges)
        for (const auto& p : faceEdges->points) ends.push_back({p.id, gp_Pnt2d(p.x, p.y), 0});
    const std::size_t faceEnds = ends.size();
    struct Ids {
        std::string start, end;
    };
    std::vector<Ids> pieceIds(pieces.size());
    const auto endId = [&](const Piece& piece, const std::string& vertex, const char* which) {
        const bool isVertex = !vertex.empty();
        const std::string id = isVertex ? model::projectedVertexId(piece.body + "/" + vertex) : model::projectedVertexId(piece.base + which);
        return std::pair{id, isVertex ? 1 : 2};
    };
    for (std::size_t i = 0; i < pieces.size(); ++i) {
        const Piece& piece = pieces[i];
        const PlaneCurve& c = piece.curve;
        const bool open = c.kind == PlaneCurve::Kind::Line || c.kind == PlaneCurve::Kind::Arc || c.kind == PlaneCurve::Kind::EllipseArc ||
                          (c.kind == PlaneCurve::Kind::Spline && !c.periodic);
        if (c.kind == PlaneCurve::Kind::Point) {
            const auto [id, priority] = endId(piece, c.startName, "");
            pieceIds[i].start = id;
            ends.push_back({id, c.start, priority});
        } else if (open) {
            const auto [a, pa] = endId(piece, c.startName, ":start");
            const auto [b, pb] = endId(piece, c.endName, ":end");
            pieceIds[i] = {a, b};
            ends.push_back({a, c.start, pa});
            ends.push_back({b, c.end, pb});
        }
    }
    // Joined by position: sorted by x, each end joined with the earlier ones within reach (union by the best id).
    std::vector<std::size_t> order(ends.size());
    for (std::size_t i = 0; i < order.size(); ++i) order[i] = i;
    std::sort(order.begin(), order.end(), [&](std::size_t a, std::size_t b) { return ends[a].at.X() < ends[b].at.X(); });
    std::vector<std::size_t> parent(ends.size());
    for (std::size_t i = 0; i < parent.size(); ++i) parent[i] = i;
    const auto root = [&](std::size_t i) {
        while (parent[i] != i) i = parent[i] = parent[parent[i]];
        return i;
    };
    const auto better = [&](std::size_t a, std::size_t b) {
        if (ends[a].priority != ends[b].priority) return ends[a].priority < ends[b].priority;
        return ends[a].id < ends[b].id;
    };
    for (std::size_t k = 0; k < order.size(); ++k)
        for (std::size_t q = k; q-- > 0;) {
            const EndPoint& a = ends[order[k]];
            const EndPoint& b = ends[order[q]];
            if (a.at.X() - b.at.X() > kProjectMerge) break;
            if (a.at.Distance(b.at) > kProjectMerge) continue;
            std::size_t ra = root(order[k]), rb = root(order[q]);
            if (ra == rb) continue;
            // Two points of the face stay apart (the face's own geometry is never changed).
            if (ends[ra].priority == 0 && ends[rb].priority == 0) continue;
            if (better(ra, rb)) parent[rb] = ra;
            else parent[ra] = rb;
        }
    std::map<std::string, std::string> idOf;  // end id -> id of its point
    std::map<std::string, gp_Pnt2d> pointAt;  // new points (not of the face)
    for (std::size_t i = 0; i < ends.size(); ++i) {
        const std::size_t r = root(i);
        idOf[ends[i].id] = ends[r].id;
        if (r >= faceEnds) pointAt.try_emplace(ends[r].id, ends[r].at);
    }

    protocol::ProjectedGeometry g = faceEdges ? *faceEdges : protocol::ProjectedGeometry{};
    std::set<std::string> used;
    for (const auto& p : g.points) used.insert(p.id);
    for (const auto& l : g.lines) used.insert(l.id);
    for (const auto& c : g.circles) used.insert(c.id);
    for (const auto& a : g.arcs) used.insert(a.id);
    std::set<std::string> usedPoints;
    std::map<std::string, std::pair<std::int64_t, std::int64_t>> pointFrom;  // the first piece that uses a point
    const Piece* current = nullptr;
    const auto usePoint = [&](const std::string& end) {
        const std::string& id = idOf.at(end);
        usedPoints.insert(id);
        if (current) pointFrom.try_emplace(id, current->entry, current->source);
        return id;
    };
    const auto addCenter = [&](const Piece& piece) {
        const std::string id = model::projectedCenterId(piece.base);
        pointAt.try_emplace(id, piece.curve.center);
        usedPoints.insert(id);
        pointFrom.try_emplace(id, piece.entry, piece.source);
        return id;
    };
    std::vector<protocol::ProjectedEllipse> ellipses;
    std::vector<protocol::ProjectedEllipseArc> ellipseArcs;
    std::vector<protocol::ProjectedSpline> splines;
    for (std::size_t i = 0; i < pieces.size(); ++i) {
        const Piece& piece = pieces[i];
        current = &piece;
        const PlaneCurve& c = piece.curve;
        const std::string id = model::projectedEdgeId(piece.base);
        if (c.kind == PlaneCurve::Kind::Point) {
            usePoint(pieceIds[i].start);
            continue;
        }
        if (!used.insert(id).second) continue;  // the same edge projected twice: once
        switch (c.kind) {
        case PlaneCurve::Kind::Line: {
            const std::string a = usePoint(pieceIds[i].start), b = usePoint(pieceIds[i].end);
            if (a == b) break;
            protocol::ProjectedLine l;
            l.id = id;
            l.p1 = a;
            l.p2 = b;
            setOrigin(l, piece.entry, piece.source);
            g.lines.push_back(std::move(l));
            break;
        }
        case PlaneCurve::Kind::Circle:
        case PlaneCurve::Kind::Arc: {
            const std::string a = c.kind == PlaneCurve::Kind::Arc ? idOf.at(pieceIds[i].start) : std::string();
            const std::string b = c.kind == PlaneCurve::Kind::Arc ? idOf.at(pieceIds[i].end) : std::string();
            if (c.kind == PlaneCurve::Kind::Circle || a == b) {
                // An arc whose ends became one point is a whole circle when it goes most of the way round, else nothing.
                if (c.kind == PlaneCurve::Kind::Arc && sweepOf(c) < kPi) break;
                protocol::ProjectedCircle k;
                k.id = id;
                k.center = addCenter(piece);
                k.radius = c.radius;
                setOrigin(k, piece.entry, piece.source);
                g.circles.push_back(std::move(k));
                break;
            }
            protocol::ProjectedArc k;
            k.id = id;
            k.center = addCenter(piece);
            k.start = usePoint(pieceIds[i].start);
            k.end = usePoint(pieceIds[i].end);
            k.radius = c.radius;
            setOrigin(k, piece.entry, piece.source);
            g.arcs.push_back(std::move(k));
            break;
        }
        case PlaneCurve::Kind::Ellipse:
        case PlaneCurve::Kind::EllipseArc: {
            const bool whole = c.kind == PlaneCurve::Kind::Ellipse || idOf.at(pieceIds[i].start) == idOf.at(pieceIds[i].end);
            if (whole && c.kind == PlaneCurve::Kind::EllipseArc && sweepOf(c) < kPi) break;
            if (whole) {
                protocol::ProjectedEllipse k;
                k.id = id;
                k.center = addCenter(piece);
                k.majorAxis = vec2(gp_Pnt2d(c.axis.X(), c.axis.Y()));
                k.majorRadius = c.major;
                k.minorRadius = c.minor;
                setOrigin(k, piece.entry, piece.source);
                ellipses.push_back(std::move(k));
                break;
            }
            protocol::ProjectedEllipseArc k;
            k.id = id;
            k.center = addCenter(piece);
            k.start = usePoint(pieceIds[i].start);
            k.end = usePoint(pieceIds[i].end);
            k.majorAxis = vec2(gp_Pnt2d(c.axis.X(), c.axis.Y()));
            k.majorRadius = c.major;
            k.minorRadius = c.minor;
            setOrigin(k, piece.entry, piece.source);
            ellipseArcs.push_back(std::move(k));
            break;
        }
        case PlaneCurve::Kind::Spline: {
            protocol::ProjectedSpline k;
            k.id = id;
            k.degree = c.degree;
            for (const auto& p : c.poles) k.poles.push_back(vec2(p));
            if (!c.weights.empty()) k.weights = c.weights;
            k.knots = c.knots;
            for (const int mult : c.mults) k.mults.push_back(mult);
            if (c.periodic) {
                k.periodic = true;
            } else {
                k.start = usePoint(pieceIds[i].start);
                k.end = usePoint(pieceIds[i].end);
            }
            setOrigin(k, piece.entry, piece.source);
            splines.push_back(std::move(k));
            break;
        }
        case PlaneCurve::Kind::Point: break;
        }
    }
    for (const auto& id : usedPoints) {
        const auto it = pointAt.find(id);
        if (it == pointAt.end()) continue;  // a point of the face: there already
        protocol::ProjectedPoint p;
        p.id = id;
        p.x = it->second.X();
        p.y = it->second.Y();
        if (const auto from = pointFrom.find(id); from != pointFrom.end()) setOrigin(p, from->second.first, from->second.second);
        g.points.push_back(std::move(p));
    }
    const auto byId = [](const auto& a, const auto& b) { return a.id < b.id; };
    std::sort(ellipses.begin(), ellipses.end(), byId);
    std::sort(ellipseArcs.begin(), ellipseArcs.end(), byId);
    std::sort(splines.begin(), splines.end(), byId);
    if (!ellipses.empty()) g.ellipses = std::move(ellipses);
    if (!ellipseArcs.empty()) g.ellipseArcs = std::move(ellipseArcs);
    if (!splines.empty()) g.splines = std::move(splines);
    model::sortProjected(g);

    const std::size_t count = g.points.size() + g.lines.size() + g.circles.size() + g.arcs.size() + (g.ellipses ? g.ellipses->size() : 0) +
                              (g.ellipseArcs ? g.ellipseArcs->size() : 0) + (g.splines ? g.splines->size() : 0);
    if (count > protocol::kMaxProjectedGeometry) {
        res.fails = true;
        res.problem = makeProblem(protocol::problem::kProjectedTooMany,
                                  what + ": its projections give " + std::to_string(count) + " projected points and curves; a sketch takes at most " +
                                      std::to_string(protocol::kMaxProjectedGeometry) + ". Project fewer edges, faces or bodies.",
                                  {f.id});
        res.problem->values = std::map<std::string, double>{{"count", static_cast<double>(count)}, {"allowed", static_cast<double>(protocol::kMaxProjectedGeometry)}};
        res.geometry = faceEdges ? *faceEdges : protocol::ProjectedGeometry{};
    } else {
        res.geometry = std::move(g);
    }
    res.key = protocol::toJsonValue(res.geometry).dump();
    if (res.problem) res.key += "\nproblem\n" + protocol::toJsonValue(*res.problem).dump();
    return res;
}

// ------------------------------------------------------------------------------------------------ regions

std::optional<sketch::Sketch> withProjectedCurves(const sketch::Sketch& solved, const protocol::ProjectedGeometry* projected) {
    if (!projected) return std::nullopt;
    const bool any = (projected->ellipses && !projected->ellipses->empty()) || (projected->ellipseArcs && !projected->ellipseArcs->empty()) ||
                     (projected->splines && !projected->splines->empty());
    if (!any) return std::nullopt;
    // The curves the solver took as fixed curves (model::readSketch) are in the solved sketch already, with their helper points;
    // only the others are added here (a rational spline, an ellipse whose radii nearly meet).
    const bool missing = (projected->ellipses && std::any_of(projected->ellipses->begin(), projected->ellipses->end(), [&](const auto& e) { return !solved.ellipse(e.id); })) ||
                         (projected->ellipseArcs && std::any_of(projected->ellipseArcs->begin(), projected->ellipseArcs->end(), [&](const auto& e) { return !solved.ellipseArc(e.id); })) ||
                         (projected->splines && std::any_of(projected->splines->begin(), projected->splines->end(), [&](const auto& sp) { return !solved.spline(sp.id); }));
    if (!missing) return std::nullopt;
    sketch::Sketch s = solved;
    std::map<std::string, gp_Pnt2d> at;
    for (const auto& p : projected->points) at.emplace(p.id, gp_Pnt2d(p.x, p.y));
    const auto add = [&](const std::string& id, gp_Pnt2d p) {
        if (!solved.point(id)) s.points.push_back({id, p.X(), p.Y(), true});
    };
    const auto axisEnds = [&](const std::string& id, const std::string& center, const protocol::Vec2& axis, double major, double minor) {
        const gp_Pnt2d c = at.at(center);
        const gp_Dir2d d(axis.x, axis.y);
        add(std::string(sketch::kMajorEndPrefix) + id, gp_Pnt2d(c.X() + d.X() * major, c.Y() + d.Y() * major));
        add(std::string(sketch::kMinorEndPrefix) + id, gp_Pnt2d(c.X() - d.Y() * minor, c.Y() + d.X() * minor));
    };
    if (projected->ellipses)
        for (const auto& e : *projected->ellipses) {
            if (solved.ellipse(e.id)) continue;
            axisEnds(e.id, e.center, e.majorAxis, e.majorRadius, e.minorRadius);
            sketch::Ellipse k;
            k.id = e.id;
            k.center = e.center;
            k.majorEnd = std::string(sketch::kMajorEndPrefix) + e.id;
            k.minorEnd = std::string(sketch::kMinorEndPrefix) + e.id;
            s.ellipses.push_back(std::move(k));
        }
    if (projected->ellipseArcs)
        for (const auto& e : *projected->ellipseArcs) {
            if (solved.ellipseArc(e.id)) continue;
            axisEnds(e.id, e.center, e.majorAxis, e.majorRadius, e.minorRadius);
            sketch::EllipseArc k;
            k.id = e.id;
            k.center = e.center;
            k.majorEnd = std::string(sketch::kMajorEndPrefix) + e.id;
            k.minorEnd = std::string(sketch::kMinorEndPrefix) + e.id;
            k.start = e.start;
            k.end = e.end;
            s.ellipseArcs.push_back(std::move(k));
        }
    if (projected->splines)
        for (const auto& sp : *projected->splines) {
            if (solved.spline(sp.id)) continue;
            // Regions take non-rational splines only (the sketch's own splines have no weights).
            if (sp.weights && std::any_of(sp.weights->begin(), sp.weights->end(), [](double w) { return w != 1.0; })) continue;
            sketch::Spline k;
            k.id = sp.id;
            k.degree = static_cast<int>(sp.degree);
            k.periodic = sp.periodic.value_or(false);
            k.knots = sp.knots;
            for (const auto m : sp.mults) k.mults.push_back(static_cast<int>(m));
            for (std::size_t i = 0; i < sp.poles.size(); ++i) {
                // An open spline starts and ends at its points (clamped: its first and last pole), so it joins its neighbours there.
                if (!k.periodic && i == 0 && sp.start) k.poles.push_back(*sp.start);
                else if (!k.periodic && i + 1 == sp.poles.size() && sp.end) k.poles.push_back(*sp.end);
                else {
                    const std::string id = std::string(sketch::kPolePrefix) + sp.id + ":" + std::to_string(i);
                    add(id, gp_Pnt2d(sp.poles[i].x, sp.poles[i].y));
                    k.poles.push_back(id);
                }
            }
            s.splines.push_back(std::move(k));
        }
    return s;
}

} // namespace hc::features
