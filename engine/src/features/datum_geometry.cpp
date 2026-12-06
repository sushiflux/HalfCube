// The shared geometry of the Block 6 construction definitions (features/datum_geometry.hpp).
#include "features/datum_geometry.hpp"

#include "features/construction_ops.hpp"
#include "model/document.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepTools.hxx>
#include <BRep_Tool.hxx>
#include <Extrema_ExtCC.hxx>
#include <GCPnts_AbscissaPoint.hxx>
#include <GeomAPI_ExtremaCurveCurve.hxx>
#include <GeomAPI_IntCS.hxx>
#include <GeomAPI_ProjectPointOnCurve.hxx>
#include <GeomAPI_ProjectPointOnSurf.hxx>
#include <GeomAdaptor_Surface.hxx>
#include <GeomLProp_SLProps.hxx>
#include <Geom_Circle.hxx>
#include <Geom_ConicalSurface.hxx>
#include <Geom_CylindricalSurface.hxx>
#include <Geom_Line.hxx>
#include <Geom_Plane.hxx>
#include <Geom_SphericalSurface.hxx>
#include <Geom_ToroidalSurface.hxx>
#include <Geom_TrimmedCurve.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopoDS.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <type_traits>
#include <utility>
#include <variant>

namespace hc::features::datum {

namespace {

using construction::kAngularTolRad;
using construction::kLinearTolMm;

// Length accuracy along curves (mm), as measured in the plan's spike.
constexpr double kLengthTolMm = 1e-9;
// Two crossings closer than this (mm) are one: the kernel reports a touching pair of curves as two extrema next to each other.
constexpr double kSamePointMm = 1e-5;

bool runsBackwards(const TopoDS_Edge& edge) { return edge.Orientation() == TopAbs_REVERSED; }

// ------------------------------------------------------------------------------------------------ the foot on a face

// The surface the foot is looked for on, and its parameter range: the whole analytic surface, or a free-form surface within its
// own range (the face's range in a direction where the surface has none, such as the length of a surface of extrusion).
struct FootSurface {
    occ::handle<Geom_Surface> surface;
    double u0 = 0, u1 = 0, v0 = 0, v1 = 0;
};

FootSurface footSurface(const TopoDS_Face& face) {
    const BRepAdaptor_Surface a(face, false);
    FootSurface out;
    switch (a.GetType()) {
    case GeomAbs_Plane: out.surface = new Geom_Plane(a.Plane()); break;
    case GeomAbs_Cylinder: out.surface = new Geom_CylindricalSurface(a.Cylinder()); break;
    case GeomAbs_Cone: out.surface = new Geom_ConicalSurface(a.Cone()); break;
    case GeomAbs_Sphere: out.surface = new Geom_SphericalSurface(a.Sphere()); break;
    case GeomAbs_Torus: out.surface = new Geom_ToroidalSurface(a.Torus()); break;
    default: break;
    }
    if (out.surface) {
        out.surface->Bounds(out.u0, out.u1, out.v0, out.v1);
        return out;
    }
    out.surface = BRep_Tool::Surface(face);
    out.surface->Bounds(out.u0, out.u1, out.v0, out.v1);
    double fu0 = 0, fu1 = 0, fv0 = 0, fv1 = 0;
    BRepTools::UVBounds(face, fu0, fu1, fv0, fv1);
    if (Precision::IsInfinite(out.u0) || Precision::IsInfinite(out.u1)) {
        out.u0 = fu0;
        out.u1 = fu1;
    }
    if (Precision::IsInfinite(out.v0) || Precision::IsInfinite(out.v1)) {
        out.v0 = fv0;
        out.v1 = fv1;
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ curves taken whole or bounded

// Lines and circles are taken as the whole curve (decision F-B6-3), every other curve within its edge.
bool takenWhole(const BRepAdaptor_Curve& a) { return a.GetType() == GeomAbs_Line || a.GetType() == GeomAbs_Circle; }

// The curve as the crossings take it, with its range.
struct CrossingCurve {
    occ::handle<Geom_Curve> curve;
    double first = 0, last = 0;
    bool whole = false;
    bool periodic = false;  // a circle: parameters are brought into [first, first + period)
    double period = 0;
};

std::optional<CrossingCurve> crossingCurve(const TopoDS_Edge& edge) {
    const BRepAdaptor_Curve a(edge);
    CrossingCurve out;
    out.whole = takenWhole(a);
    if (a.GetType() == GeomAbs_Line) {
        out.curve = new Geom_Line(a.Line());
    } else if (a.GetType() == GeomAbs_Circle) {
        out.curve = new Geom_Circle(a.Circle());
        out.periodic = true;
        out.period = 2.0 * std::numbers::pi;
    } else {
        double f = 0, l = 0;
        const occ::handle<Geom_Curve> c = BRep_Tool::Curve(edge, f, l);
        if (c.IsNull()) return std::nullopt;
        out.curve = new Geom_TrimmedCurve(c, f, l);
    }
    out.first = a.FirstParameter();
    out.last = a.LastParameter();
    return out;
}

// A parameter of the curve as a place along the edge in its direction: larger is later.
double alongEdge(const CrossingCurve& c, const TopoDS_Edge& edge, double u) {
    if (c.periodic) {
        u = c.first + std::fmod(u - c.first, c.period);
        if (u < c.first) u += c.period;
    }
    return runsBackwards(edge) ? -u : u;
}

// The parameter of a point on the curve (a point the curve passes through).
double parameterOf(const CrossingCurve& c, const gp_Pnt& p) {
    GeomAPI_ProjectPointOnCurve proj(p, c.curve);
    return proj.NbPoints() > 0 ? proj.LowerDistanceParameter() : 0.0;
}

// The points ordered along the edge, each once.
std::vector<gp_Pnt> ordered(std::vector<std::pair<double, gp_Pnt>> hits) {
    std::sort(hits.begin(), hits.end(), [](const auto& a, const auto& b) { return a.first < b.first; });
    std::vector<gp_Pnt> out;
    for (const auto& [at, p] : hits) {
        const bool seen = std::any_of(out.begin(), out.end(), [&](const gp_Pnt& q) { return q.Distance(p) <= kSamePointMm; });
        if (!seen) out.push_back(p);
    }
    return out;
}

// A whole line or circle as an edge, for the distance between bounded shapes: a line as far as the model can reach in both
// directions from its point.
TopoDS_Edge crossingEdge(const CrossingCurve& c, const TopoDS_Edge& edge) {
    if (!c.whole) return edge;
    if (c.periodic) return BRepBuilderAPI_MakeEdge(c.curve).Edge();
    const double reach = 4.0 * static_cast<double>(protocol::kMaxModelExtentMm);
    return BRepBuilderAPI_MakeEdge(c.curve, -reach, reach).Edge();
}

} // namespace

TopoDS_Edge curveOwnDirection(const TopoDS_Shape& edge) { return TopoDS::Edge(edge.Oriented(TopAbs_FORWARD)); }

std::optional<FaceFoot> footOnFace(const TopoDS_Face& face, const gp_Pnt& p) {
    try {
        const FootSurface s = footSurface(face);
        GeomAPI_ProjectPointOnSurf proj(p, s.surface, s.u0, s.u1, s.v0, s.v1);
        if (!proj.IsDone() || proj.NbPoints() == 0) return std::nullopt;
        double u = 0, v = 0;
        proj.LowerDistanceParameters(u, v);
        GeomLProp_SLProps props(s.surface, u, v, 1, Precision::Confusion());
        if (!props.IsNormalDefined()) return std::nullopt;
        FaceFoot out;
        out.point = props.Value();
        out.normal = props.Normal();
        if (face.Orientation() == TopAbs_REVERSED) out.normal.Reverse();
        const gp_Vec off(out.point, p);
        out.distance = off.Magnitude();
        // Only a true perpendicular: the kernel also answers a point of the boundary for a point beyond a free-form face.
        if (off.Crossed(gp_Vec(out.normal)).Magnitude() > kLinearTolMm * std::max(1.0, out.distance)) return std::nullopt;
        return out;
    } catch (const Standard_Failure&) {
        return std::nullopt;
    }
}

std::optional<CurveFoot> footOnCurve(const TopoDS_Edge& edge, const gp_Pnt& p) {
    try {
        double f = 0, l = 0;
        const occ::handle<Geom_Curve> c = BRep_Tool::Curve(edge, f, l);
        if (c.IsNull()) return std::nullopt;
        // The nearest of the perpendicular feet inside the edge and its two ends (a point beyond an end has no perpendicular foot
        // inside, or one farther away than the end).
        const gp_Pnt startPoint = c->Value(f), endPoint = c->Value(l);
        GeomAPI_ProjectPointOnCurve proj(p, c, f, l);
        double param = p.Distance(startPoint) <= p.Distance(endPoint) ? f : l;
        const double nearestEnd = std::min(p.Distance(startPoint), p.Distance(endPoint));
        if (proj.NbPoints() > 0 && proj.LowerDistance() <= nearestEnd) {
            param = proj.LowerDistanceParameter();
        } else if (proj.NbPoints() == 0 && std::abs(p.Distance(startPoint) - p.Distance(endPoint)) <= kLinearTolMm) {
            // No foot inside and both ends equally far: every point of the curve is (the centre of a circle or an arc).
            return std::nullopt;
        }
        gp_Pnt at;
        gp_Vec d1;
        c->D1(param, at, d1);
        if (d1.Magnitude() <= Precision::Confusion()) return std::nullopt;
        CurveFoot out;
        out.point = at;
        out.tangent = gp_Dir(d1);
        if (runsBackwards(edge)) out.tangent.Reverse();
        const gp_Vec off(at, p);
        out.distance = off.Magnitude();
        out.perpendicular = std::abs(off.Dot(gp_Vec(out.tangent))) <= kLinearTolMm * std::max(1.0, out.distance);
        return out;
    } catch (const Standard_Failure&) {
        return std::nullopt;
    }
}

ChainPosition onChain(const std::vector<TopoDS_Edge>& edges, const protocol::PathPosition& position, bool flip) {
    ChainPosition out;
    // The chain in the direction asked for.
    std::vector<TopoDS_Edge> chain;
    chain.reserve(edges.size());
    for (const TopoDS_Edge& e : edges) chain.push_back(flip ? TopoDS::Edge(e.Reversed()) : e);
    if (flip) std::reverse(chain.begin(), chain.end());
    std::vector<double> lengths;
    lengths.reserve(chain.size());
    for (const TopoDS_Edge& e : chain) {
        const BRepAdaptor_Curve a(e);
        lengths.push_back(GCPnts_AbscissaPoint::Length(a, kLengthTolMm));
        out.length += lengths.back();
    }
    if (chain.empty() || out.length <= kLinearTolMm) return out;

    // The distance from the start; a position off the chain is refused before the kernel is asked.
    double s = 0;
    const bool on = std::visit(
        [&](const auto& pos) {
            using P = std::decay_t<decltype(pos)>;
            if constexpr (std::is_same_v<P, protocol::PathFractionPosition>) {
                const double t = pos.fraction.value;
                if (!(t >= 0.0 && t <= 1.0)) return false;
                s = t * out.length;
            } else {
                s = model::lengthValue(pos.distance, "position.distance");
                if (!(s >= 0.0 && s <= out.length + kLinearTolMm)) return false;
                s = std::min(s, out.length);
            }
            return true;
        },
        position);
    if (!on) return out;

    try {
        // The curve the point lies on: a point where two curves meet belongs to the one before it.
        std::size_t i = 0;
        double before = 0;
        while (i + 1 < chain.size() && s > before + lengths[i]) {
            before += lengths[i];
            ++i;
        }
        const TopoDS_Edge& e = chain[i];
        const double along = std::clamp(s - before, 0.0, lengths[i]);
        const BRepAdaptor_Curve a(e);
        // A reversed edge runs from the end of its curve towards its start.
        const bool back = runsBackwards(e);
        const GCPnts_AbscissaPoint point(kLengthTolMm, a, back ? -along : along, back ? a.LastParameter() : a.FirstParameter());
        if (!point.IsDone()) return out;
        gp_Pnt at;
        gp_Vec d1;
        a.D1(point.Parameter(), at, d1);
        if (d1.Magnitude() <= Precision::Confusion()) return out;
        gp_Dir tangent(d1);
        if (back) tangent.Reverse();
        out.at = gp_Ax1(at, tangent);
    } catch (const Standard_Failure&) {
        out.at.reset();
    }
    return out;
}

CurveCrossings curveIntersections(const TopoDS_Edge& first, const TopoDS_Edge& second) {
    CurveCrossings out;
    try {
        const auto c1 = crossingCurve(first);
        const auto c2 = crossingCurve(second);
        if (!c1 || !c2) return out;
        std::vector<std::pair<double, gp_Pnt>> hits;
        if (c1->whole && c2->whole) {
            // Two lines or circles: the extrema of the whole curves (several per pair: a line through a circle has four, two of
            // them crossings).
            GeomAPI_ExtremaCurveCurve x(c1->curve, c2->curve);
            if (x.Extrema().IsParallel()) {
                out.parallel = true;
                out.distance = std::sqrt(x.Extrema().SquareDistance(1));
                return out;
            }
            for (int i = 1; i <= x.NbExtrema(); ++i) {
                if (x.Distance(i) > kLinearTolMm) continue;
                gp_Pnt p1, p2;
                x.Points(i, p1, p2);
                double u1 = 0, u2 = 0;
                x.Parameters(i, u1, u2);
                hits.emplace_back(alongEdge(*c1, first, u1), gp_Pnt((p1.XYZ() + p2.XYZ()) * 0.5));
            }
            if (hits.empty() && x.NbExtrema() > 0) out.distance = x.LowerDistance();
        } else {
            // A bounded curve: the distance between the shapes (the edge, or the whole line or circle as an edge), which also finds
            // a crossing at an end of an edge, where the extrema of two bounded curves can miss it.
            BRepExtrema_DistShapeShape d(crossingEdge(*c1, first), crossingEdge(*c2, second));
            if (!d.IsDone()) return out;
            if (d.Value() > kLinearTolMm) {
                out.distance = d.Value();
                return out;
            }
            for (int i = 1; i <= d.NbSolution(); ++i) {
                const gp_Pnt p1 = d.PointOnShape1(i);
                const gp_Pnt p2 = d.PointOnShape2(i);
                const gp_Pnt mid((p1.XYZ() + p2.XYZ()) * 0.5);
                hits.emplace_back(alongEdge(*c1, first, parameterOf(*c1, p1)), mid);
            }
        }
        out.points = ordered(std::move(hits));
    } catch (const Standard_Failure&) {
        out.points.clear();
    }
    return out;
}

PlaneCrossings curvePlaneIntersections(const TopoDS_Edge& curve, const gp_Pln& plane) {
    PlaneCrossings out;
    try {
        const BRepAdaptor_Curve a(curve);
        // In the plane: its ends and three points between them on it (the kernel answers a line in the plane with no point).
        bool inPlane = true;
        for (int k = 0; k <= 4 && inPlane; ++k) {
            const double u = a.FirstParameter() + (a.LastParameter() - a.FirstParameter()) * k / 4.0;
            inPlane = plane.Distance(a.Value(u)) <= kLinearTolMm;
        }
        if (inPlane) {
            out.inPlane = true;
            return out;
        }
        if (a.GetType() == GeomAbs_Line &&
            std::abs(gp_Vec(a.Line().Direction()).Dot(gp_Vec(plane.Axis().Direction()))) <= std::sin(kAngularTolRad)) {
            out.parallel = true;
            return out;
        }
        const auto c = crossingCurve(curve);
        if (!c) return out;
        GeomAPI_IntCS x(c->curve, new Geom_Plane(plane));
        if (!x.IsDone()) return out;
        std::vector<std::pair<double, gp_Pnt>> hits;
        for (int i = 1; i <= x.NbPoints(); ++i) {
            double u = 0, v = 0, w = 0;
            x.Parameters(i, u, v, w);
            hits.emplace_back(alongEdge(*c, curve, w), x.Point(i));
        }
        out.points = ordered(std::move(hits));
    } catch (const Standard_Failure&) {
        out.points.clear();
    }
    return out;
}

} // namespace hc::features::datum
