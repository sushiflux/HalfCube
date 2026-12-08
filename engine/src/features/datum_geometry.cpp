// The shared geometry of the construction definitions (features/datum_geometry.hpp).
#include "features/datum_geometry.hpp"

#include "features/construction_ops.hpp"
#include "features/curve_contacts.hpp"
#include "kernel/curve_length.hpp"
#include "model/document.hpp"

#include <Adaptor3d_Curve.hxx>
#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepTools.hxx>
#include <BRep_Tool.hxx>
#include <BndLib_Add3dCurve.hxx>
#include <Bnd_Box.hxx>
#include <ElCLib.hxx>
#include <GeomAPI_ExtremaCurveCurve.hxx>
#include <GeomAPI_ProjectPointOnCurve.hxx>
#include <GeomAPI_ProjectPointOnSurf.hxx>
#include <GeomAdaptor_Curve.hxx>
#include <GeomAdaptor_Surface.hxx>
#include <GeomLProp_SLProps.hxx>
#include <Geom_Circle.hxx>
#include <Geom_Conic.hxx>
#include <Geom_ConicalSurface.hxx>
#include <Geom_CylindricalSurface.hxx>
#include <Geom_Ellipse.hxx>
#include <Geom_Hyperbola.hxx>
#include <Geom_Line.hxx>
#include <Geom_Parabola.hxx>
#include <Geom_Plane.hxx>
#include <Geom_SphericalSurface.hxx>
#include <Geom_ToroidalSurface.hxx>
#include <Geom_TrimmedCurve.hxx>
#include <NCollection_Array1.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopoDS.hxx>
#include <gp_Cone.hxx>
#include <gp_Cylinder.hxx>
#include <gp_Torus.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <limits>
#include <numbers>
#include <type_traits>
#include <utility>
#include <variant>

namespace hc::features::datum {

namespace {

using construction::kAngularTolRad;
using construction::kLinearTolMm;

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

// ------------------------------------------------------------------------------------------------ the curves crossings are counted on

// The curve an edge is a piece of, as the crossings take it, with its range.
struct CrossingCurve {
    occ::handle<Geom_Curve> curve;
    double first = 0, last = 0;
    bool line = false;
    bool conic = false;   // a circle or an ellipse
    bool open = false;    // a parabola or a hyperbola, which have no ends; first and last lie beyond the model
    double round = 0;     // once round a closed curve, in its parameter; 0 for one that is not closed
    bool back = false;    // the edge runs against the curve
    // The curve has ends of its own: not a line or a conic.
    bool ended() const { return !line && !conic && !open; }
};

// How far a curve without ends is followed (mm): beyond everything a model can hold.
constexpr double kReachMm = 4.0 * static_cast<double>(protocol::kMaxModelExtentMm);

// Where the edge begins and ends depends on what was cut off it, so it decides nothing here: an arc is its circle, a piece of a spline the
// whole spline.
std::optional<CrossingCurve> crossingCurve(const TopoDS_Edge& edge) {
    const BRepAdaptor_Curve a(edge);
    CrossingCurve out;
    out.back = runsBackwards(edge);
    const auto openConic = [&](double far) {
        out.open = true;
        out.first = -far;
        out.last = far;
    };
    switch (a.GetType()) {
    case GeomAbs_Line:
        out.curve = new Geom_Line(a.Line());
        out.line = true;
        out.first = -kReachMm;
        out.last = kReachMm;
        return out;
    case GeomAbs_Circle: out.curve = new Geom_Circle(a.Circle()); break;
    case GeomAbs_Ellipse: out.curve = new Geom_Ellipse(a.Ellipse()); break;
    case GeomAbs_Parabola:
        out.curve = new Geom_Parabola(a.Parabola());
        openConic(kReachMm);
        return out;
    case GeomAbs_Hyperbola:
        out.curve = new Geom_Hyperbola(a.Hyperbola());
        openConic(std::acosh(1.0 + kReachMm / std::min(a.Hyperbola().MajorRadius(), kReachMm)));
        return out;
    default: {
        double f = 0, l = 0;
        occ::handle<Geom_Curve> c = BRep_Tool::Curve(edge, f, l);
        while (!c.IsNull()) {
            const occ::handle<Geom_TrimmedCurve> piece = occ::down_cast<Geom_TrimmedCurve>(c);
            if (piece.IsNull()) break;
            c = piece->BasisCurve();
        }
        if (c.IsNull()) return std::nullopt;
        out.curve = c;
        const bool endless = Precision::IsInfinite(c->FirstParameter()) || Precision::IsInfinite(c->LastParameter());
        out.first = endless ? f : c->FirstParameter();
        out.last = endless ? l : c->LastParameter();
        if (c->Value(out.first).Distance(c->Value(out.last)) <= kSamePointMm) out.round = out.last - out.first;
        return out;
    }
    }
    out.conic = true;
    out.last = out.round = 2.0 * std::numbers::pi;
    return out;
}

// Where a parameter lies along the curve in the direction the edge runs: larger is later. On a closed curve from 0 to once round; the point where
// the parameter begins has two of them, and a crossing there is found on either side by the last digits of the calculation.
double alongCurve(const CrossingCurve& c, double u) {
    double s = c.back ? c.last - u : u - c.first;
    if (c.round <= 0.0) return s;
    s = std::fmod(s, c.round);
    if (s < 0.0) s += c.round;
    if (s > 0.5 * c.round && c.curve->Value(u).Distance(c.curve->Value(c.first)) <= kSamePointMm) s = 0.0;
    return s;
}

// The unit direction the edge runs in at a parameter of the curve; zero where the curve has none.
gp_Vec directionAt(const CrossingCurve& c, double u) {
    gp_Pnt p;
    gp_Vec d;
    c.curve->D1(u, p, d);
    if (d.Magnitude() <= Precision::Confusion()) return gp_Vec(0, 0, 0);
    d.Normalize();
    return c.back ? d.Reversed() : d;
}

// The parameter of a point on the curve (a point the curve passes through). An end of a bounded curve is no foot of a perpendicular, so it
// is looked at on its own.
double parameterOf(const CrossingCurve& c, const gp_Pnt& p) {
    GeomAPI_ProjectPointOnCurve proj(p, c.curve);
    double best = proj.NbPoints() > 0 ? proj.LowerDistance() : std::numeric_limits<double>::infinity();
    double at = proj.NbPoints() > 0 ? proj.LowerDistanceParameter() : c.first;
    if (!c.ended()) return at;
    for (const double end : {c.first, c.last})
        if (const double d = p.Distance(c.curve->Value(end)); d < best) {
            best = d;
            at = end;
        }
    return at;
}

// Parameters of a curve that decide whether all of it lies in a place (a plane, another curve): a curve that is there at these is there
// everywhere. Between two knots a B-spline is a polynomial of its degree p (a rational one a quotient of two), and a polynomial of
// degree p that is zero at p + 1 places is zero; a line needs its ends, a conic five places. The middle comes first: a curve that is not
// there is mostly found by it.
std::vector<double> decidingParameters(const Adaptor3d_Curve& a) {
    const double first = a.FirstParameter(), last = a.LastParameter();
    std::vector<double> out{0.5 * (first + last)};
    const auto spread = [&](double from, double to, int parts) {
        for (int k = 0; k <= parts; ++k) out.push_back(from + (to - from) * k / parts);
    };
    switch (a.GetType()) {
    case GeomAbs_Line: spread(first, last, 1); break;
    case GeomAbs_Circle:
    case GeomAbs_Ellipse:
    case GeomAbs_Parabola:
    case GeomAbs_Hyperbola: spread(first, last, 5); break;
    case GeomAbs_BezierCurve: spread(first, last, std::max(1, 2 * a.Degree())); break;
    case GeomAbs_BSplineCurve: {
        const int spans = a.NbIntervals(GeomAbs_CN);
        NCollection_Array1<double> knots(1, spans + 1);
        a.Intervals(knots, GeomAbs_CN);
        for (int i = 1; i <= spans; ++i) spread(knots(i), knots(i + 1), std::max(1, 2 * a.Degree()));
        break;
    }
    default: spread(first, last, 64); break;
    }
    return out;
}

// The deciding points of a curve that is no line: of all of it, so a short piece of it decides nothing else than a long one. A parabola or a
// hyperbola, which have no end, near its vertex.
std::vector<gp_Pnt> decidingPoints(const CrossingCurve& c) {
    double first = c.first, last = c.last;
    if (const occ::handle<Geom_Parabola> parabola = occ::down_cast<Geom_Parabola>(c.curve); !parabola.IsNull()) {
        last = 4.0 * parabola->Focal();
        first = -last;
    } else if (c.open) {
        first = -1.0;
        last = 1.0;
    }
    std::vector<gp_Pnt> out;
    for (const double u : decidingParameters(GeomAdaptor_Curve(c.curve, first, last))) out.push_back(c.curve->Value(u));
    return out;
}

// All of the curve lies on the other one, no farther from it than kLinearTolMm. A line lies only on a line.
bool liesOn(const CrossingCurve& c, const CrossingCurve& on) {
    if (c.line) return false;
    const std::vector<gp_Pnt> points = decidingPoints(c);
    return std::all_of(points.begin(), points.end(), [&](const gp_Pnt& p) { return p.Distance(on.curve->Value(parameterOf(on, p))) <= kLinearTolMm; });
}

// All of the curve lies in the plane, no farther from it than kLinearTolMm.
bool liesIn(const CrossingCurve& c, const gp_Pln& plane) {
    const std::vector<gp_Pnt> points = decidingPoints(c);
    return std::all_of(points.begin(), points.end(), [&](const gp_Pnt& p) { return plane.Distance(p) <= kLinearTolMm; });
}

// A crossing: where it lies along the first curve (alongCurve), and what says which one is the first on a closed curve, where nothing
// lies before or after: the larger `begins`, the more it is the first.
struct Hit {
    double along = 0;
    double begins = 0;
    gp_Pnt point;
};

// The points ordered along the first curve, each once. On a closed curve the order goes round and needs a beginning that belongs to how the
// curve and the other one lie to each other, not to the place where the kernel began the curve or to where the edge was cut.
// byOther: `begins` orders all of them (they lie along another curve, which has a beginning), so the largest is the first. Otherwise it only
// says with its sign that the curve goes in there (to the back of a plane, into a closed curve). A curve that crosses twice goes in once; of several
// places the first one after the beginning of the curve's parameter is taken.
std::vector<gp_Pnt> ordered(std::vector<Hit> hits, const CrossingCurve& first, bool byOther) {
    std::sort(hits.begin(), hits.end(), [](const Hit& a, const Hit& b) { return a.along < b.along; });
    std::vector<Hit> each;
    for (const Hit& h : hits)
        if (std::none_of(each.begin(), each.end(), [&](const Hit& q) { return q.point.Distance(h.point) <= kSamePointMm; })) each.push_back(h);
    if (first.round > 0.0 && each.size() > 1) {
        const auto begin = byOther ? std::max_element(each.begin(), each.end(), [](const Hit& a, const Hit& b) { return a.begins < b.begins; })
                                   : std::find_if(each.begin(), each.end(), [](const Hit& h) { return h.begins > 0.0; });
        if (begin != each.end()) std::rotate(each.begin(), begin, each.end());
    }
    std::vector<gp_Pnt> out;
    for (const Hit& h : each) out.push_back(h.point);
    return out;
}

// The normal of the plane a closed curve lies in, on the side it runs anticlockwise seen from (as its edge runs): that of a conic, or of the
// area another closed curve goes round. Zero for a curve that goes round none.
gp_Vec normalOf(const CrossingCurve& c) {
    const double way = c.back ? -1.0 : 1.0;
    if (const occ::handle<Geom_Conic> conic = occ::down_cast<Geom_Conic>(c.curve); !conic.IsNull()) return gp_Vec(conic->Axis().Direction()) * way;
    constexpr int kParts = 64;
    const gp_Pnt start = c.curve->Value(c.first);
    gp_Vec area(0, 0, 0), before(0, 0, 0);
    for (int k = 1; k < kParts; ++k) {
        const gp_Vec now(start, c.curve->Value(c.first + c.round * k / kParts));
        area += before.Crossed(now);
        before = now;
    }
    return area.Magnitude() > Precision::Confusion() ? area.Normalized() * way : gp_Vec(0, 0, 0);
}

// A curve as an edge, for the distance between bounded shapes.
TopoDS_Edge edgeOf(const CrossingCurve& c) {
    if (c.conic) return BRepBuilderAPI_MakeEdge(c.curve).Edge();
    return BRepBuilderAPI_MakeEdge(c.curve, c.first, c.last).Edge();
}

// How close a curve that has no crossing with the plane comes to it (mm); nothing when the kernel gives no distance.
std::optional<double> missDistance(const CrossingCurve& c, const gp_Pln& plane) {
    try {
        if (const occ::handle<Geom_Circle> circle = occ::down_cast<Geom_Circle>(c.curve); !circle.IsNull()) {
            // The signed distance of the circle's points from the plane is s0 + amplitude * cos(phi): the circle misses the plane when
            // |s0| is larger than the amplitude, and then comes |s0| - amplitude close.
            const gp_Circ around = circle->Circ();
            const gp_Vec normal(plane.Axis().Direction());
            const double s0 = gp_Vec(plane.Location(), around.Location()).Dot(normal);
            const double along = gp_Vec(around.Axis().Direction()).Dot(normal);
            const double amplitude = around.Radius() * std::sqrt(std::max(0.0, 1.0 - along * along));
            return std::max(0.0, std::abs(s0) - amplitude);
        }
        BRepExtrema_DistShapeShape d(edgeOf(c), BRepBuilderAPI_MakeFace(plane, -kReachMm, kReachMm, -kReachMm, kReachMm).Face());
        if (!d.IsDone()) return std::nullopt;
        return d.Value();
    } catch (const Standard_Failure&) {
        return std::nullopt;
    }
}

// How close two curves that do not meet come (mm); nothing when the kernel gives no distance.
std::optional<double> missDistance(CrossingCurve a, CrossingCurve b, const TopoDS_Edge& first, const TopoDS_Edge& second) {
    // A line only as far as the other curve lies beside it, a parabola or a hyperbola within its edge: the kernel searches between the ends.
    const auto bounded = [](CrossingCurve& c, const CrossingCurve& other, const TopoDS_Edge& edge) {
        if (!c.open || other.line) return;
        const BRepAdaptor_Curve e(edge);
        c.first = e.FirstParameter();
        c.last = e.LastParameter();
    };
    bounded(a, b, first);
    bounded(b, a, second);
    const auto beside = [](CrossingCurve& line, const CrossingCurve& other) {
        if (!line.line || other.line || other.open) return;
        Bnd_Box box;
        BndLib_Add3dCurve::Add(GeomAdaptor_Curve(other.curve, other.first, other.last), 0.0, box);
        if (box.IsVoid() || box.IsOpen()) return;
        const gp_Pnt middle((box.CornerMin().XYZ() + box.CornerMax().XYZ()) * 0.5);
        const double reach = 0.5 * std::sqrt(box.SquareExtent()) + 1.0;
        const double at = ElCLib::Parameter(occ::down_cast<Geom_Line>(line.curve)->Lin(), middle);
        line.first = at - reach;
        line.last = at + reach;
    };
    beside(a, b);
    beside(b, a);
    BRepExtrema_DistShapeShape d(edgeOf(a), edgeOf(b));
    if (!d.IsDone() || d.NbSolution() == 0) return std::nullopt;
    return d.Value();
}

ContactCurve contactCurve(const CrossingCurve& c) { return {c.curve, c.first, c.last, c.round}; }

} // namespace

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
        lengths.push_back(kernel::curveLength(BRepAdaptor_Curve(e)));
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
        const std::optional<double> u = kernel::parameterAtLength(a, back ? -along : along, back ? a.LastParameter() : a.FirstParameter());
        if (!u) return out;
        gp_Pnt at;
        gp_Vec d1;
        a.D1(*u, at, d1);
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
        if (!c1 || !c2) {
            out.failed = true;
            return out;
        }
        const auto simple = [](const CrossingCurve& c) { return c.line || c.curve->IsKind(STANDARD_TYPE(Geom_Circle)); };
        if (simple(*c1) && simple(*c2)) {
            // Two lines or circles: the kernel has the exact answer whether they lie side by side, and how close they come.
            GeomAPI_ExtremaCurveCurve x(c1->curve, c2->curve);
            if (x.Extrema().IsParallel()) {
                // The same distance all along: two parallel lines, or two circles around one axis. No distance: one curve twice.
                out.distance = std::sqrt(x.Extrema().SquareDistance(1));
                out.identical = out.distance <= kLinearTolMm;
                out.parallel = c1->line && c2->line;
                return out;
            }
            if (x.NbExtrema() == 0) {
                out.failed = true;
                return out;
            }
            out.distance = x.LowerDistance();
            if (c1->line && c2->line) {
                if (out.distance > kLinearTolMm) return out;
                gp_Pnt p1, p2;
                x.NearestPoints(p1, p2);
                out.distance = 0.0;
                out.points.emplace_back((p1.XYZ() + p2.XYZ()) * 0.5);
                return out;
            }
        }
        if (liesOn(*c1, *c2) || liesOn(*c2, *c1)) {
            out.distance = 0.0;
            out.identical = true;
            return out;
        }

        // What says which crossing is the first on a closed first curve: the one that comes first along an open second curve. With a closed second
        // curve the one where the first passes to the back of its plane; when the first lies in that plane too, the one where it goes into it.
        const bool byOther = c2->round <= 0.0;
        const bool closed = c1->round > 0.0 && !byOther;
        const gp_Vec normal = closed ? normalOf(*c2) : gp_Vec(0, 0, 0);
        const bool flat = closed && normal.Magnitude() > 0.5 && liesIn(*c1, gp_Pln(c2->curve->Value(c2->first), gp_Dir(normal)));
        std::vector<Hit> hits;
        for (const Contact& c : contactsOf(contactCurve(*c1), contactCurve(*c2), kLinearTolMm)) {
            Hit h;
            h.along = alongCurve(*c1, c.u);
            h.point = c.point;
            if (c1->round > 0.0) {
                if (byOther) h.begins = -alongCurve(*c2, c.v);
                else if (flat) h.begins = directionAt(*c1, c.u).Dot(normal.Crossed(directionAt(*c2, c.v)));  // to the left of the second curve is its inside
                else h.begins = -directionAt(*c1, c.u).Dot(normal);
            }
            hits.push_back(h);
        }
        out.points = ordered(std::move(hits), *c1, byOther);
        if (!out.points.empty()) {
            out.distance = 0.0;
        } else if (!(simple(*c1) && simple(*c2))) {
            const std::optional<double> miss = missDistance(*c1, *c2, first, second);
            out.failed = !miss;
            out.distance = miss.value_or(0.0);
        }
    } catch (const Standard_Failure&) {
        out = CurveCrossings{};
        out.failed = true;
    }
    return out;
}

PlaneCrossings curvePlaneIntersections(const TopoDS_Edge& curve, const gp_Pln& plane) {
    PlaneCrossings out;
    try {
        const auto c = crossingCurve(curve);
        if (!c) {
            out.failed = true;
            return out;
        }
        const gp_Vec normal(plane.Axis().Direction());
        if (c->line) {
            // A line in the plane is told by its edge, a parallel one by its direction: neither has a point.
            const BRepAdaptor_Curve a(curve);
            const std::vector<double> deciding = decidingParameters(a);
            out.inPlane = std::all_of(deciding.begin(), deciding.end(), [&](double u) { return plane.Distance(a.Value(u)) <= kLinearTolMm; });
            if (out.inPlane) return out;
            const gp_Lin line = a.Line();
            const double across = gp_Vec(line.Direction()).Dot(normal);
            if (std::abs(across) <= std::sin(kAngularTolRad)) {
                out.parallel = true;
                return out;
            }
            out.points.push_back(line.Location().Translated(gp_Vec(line.Direction()) * (gp_Vec(line.Location(), plane.Location()).Dot(normal) / across)));
            return out;
        }
        out.inPlane = liesIn(*c, plane);
        if (out.inPlane) return out;
        // On a closed curve the crossing where it passes from the front of the plane to its back is the first.
        std::vector<Hit> hits;
        for (const Contact& x : contactsOf(contactCurve(*c), plane, kLinearTolMm)) hits.push_back({alongCurve(*c, x.u), -directionAt(*c, x.u).Dot(normal), x.point});
        out.points = ordered(std::move(hits), *c, false);
        if (out.points.empty()) out.distance = missDistance(*c, plane);
    } catch (const Standard_Failure&) {
        out = PlaneCrossings{};
        out.failed = true;
    }
    return out;
}

} // namespace hc::features::datum
