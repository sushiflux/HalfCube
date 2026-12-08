#include "naming/edge_direction.hpp"

#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRep_Tool.hxx>
#include <GeomAPI_ProjectPointOnCurve.hxx>
#include <Geom_Curve.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopLoc_Location.hxx>
#include <TopoDS.hxx>
#include <gp_Circ.hxx>
#include <gp_Lin.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <limits>
#include <optional>
#include <string>
#include <tuple>
#include <utility>

namespace hc::naming {

namespace {

// Tangents closer to a right angle than this say nothing about the sense (the cosine of 60 degrees).
constexpr double kClearSense = 0.5;

// Two circles count as coaxial when the cosine of the angle of their axes is at least this and their centres lie on one axis to
// kCoaxialMm: then they run the same way exactly when their axes do.
constexpr double kCoaxialCosine = 1.0 - 1e-12;
constexpr double kCoaxialMm = 1e-6;

struct RangedCurve {
    occ::handle<Geom_Curve> curve;
    double first = 0, last = 0;

    gp_Pnt at(double share) const { return curve->Value(first + share * (last - first)); }
};

std::optional<RangedCurve> curveOf(const TopoDS_Edge& edge) {
    RangedCurve c;
    c.curve = BRep_Tool::Curve(edge, c.first, c.last);
    if (c.curve.IsNull() || !(c.last > c.first)) return std::nullopt;
    return c;
}

// The parameter of the point of the curve nearest to p, within the range of the edge, and how far away it is.
std::pair<double, double> nearest(const RangedCurve& c, const gp_Pnt& p) {
    std::pair<double, double> best{c.first, p.Distance(c.curve->Value(c.first))};
    if (const double d = p.Distance(c.curve->Value(c.last)); d < best.second) best = {c.last, d};
    GeomAPI_ProjectPointOnCurve foot(p, c.curve, c.first, c.last);
    if (foot.NbPoints() > 0 && foot.LowerDistance() < best.second) best = {foot.LowerDistanceParameter(), foot.LowerDistance()};
    return best;
}

// The cosine between the tangents of the two curves at the given parameters; 0 where one has no tangent.
double cosineAt(const RangedCurve& a, double ua, const RangedCurve& b, double ub) {
    gp_Pnt p;
    gp_Vec da, db;
    a.curve->D1(ua, p, da);
    b.curve->D1(ub, p, db);
    const double size = da.Magnitude() * db.Magnitude();
    return size > 0.0 ? da.Dot(db) / size : 0.0;
}

} // namespace

TopoDS_Edge directed(const model::Named& edge) { return TopoDS::Edge(edge.shape.Oriented(edge.against ? TopAbs_REVERSED : TopAbs_FORWARD)); }

bool sameSense(const TopoDS_Edge& before, const TopoDS_Edge& after) {
    if (before.IsSame(after)) return true;
    try {
        // A piece cut from an edge keeps the edge's curve: the common case, without any geometry.
        {
            TopLoc_Location la, lb;
            double f = 0, l = 0;
            const occ::handle<Geom_Curve> a = BRep_Tool::Curve(before, la, f, l);
            const occ::handle<Geom_Curve> b = BRep_Tool::Curve(after, lb, f, l);
            if (a.IsNull() || b.IsNull()) return true;
            if (a == b && la.IsEqual(lb)) return true;
        }
        const BRepAdaptor_Curve a(before), b(after);
        if (a.GetType() == GeomAbs_Line && b.GetType() == GeomAbs_Line) return a.Line().Direction().Dot(b.Line().Direction()) >= 0.0;
        if (a.GetType() == GeomAbs_Circle && b.GetType() == GeomAbs_Circle) {
            const gp_Circ ca = a.Circle(), cb = b.Circle();
            const double turn = ca.Axis().Direction().Dot(cb.Axis().Direction());
            if (std::abs(turn) >= kCoaxialCosine && gp_Lin(ca.Axis()).Distance(cb.Location()) <= kCoaxialMm) return turn > 0.0;
        }
        // Where the two come closest of a few places on either: a piece is compared inside itself, not at the far ends of the longer curve.
        const std::optional<RangedCurve> ra = curveOf(before), rb = curveOf(after);
        if (!ra || !rb) return true;
        double clearAt = std::numeric_limits<double>::infinity();  // the distance at the closest place with a clear sense
        double clear = 0.0, any = 0.0;
        const auto compare = [&](double ua, double ub, double distance) {
            const double cosine = cosineAt(*ra, ua, *rb, ub);
            if (std::abs(cosine) > std::abs(any)) any = cosine;
            if (std::abs(cosine) >= kClearSense && distance < clearAt) {
                clearAt = distance;
                clear = cosine;
            }
        };
        for (const double share : {1.0 / 6.0, 0.5, 5.0 / 6.0}) {
            const auto [ua, da] = nearest(*ra, rb->at(share));
            compare(ua, rb->first + share * (rb->last - rb->first), da);
            const auto [ub, db] = nearest(*rb, ra->at(share));
            compare(ra->first + share * (ra->last - ra->first), ub, db);
        }
        return (clear != 0.0 ? clear : any) >= 0.0;
    } catch (const Standard_Failure&) {
        // A curve the kernel cannot evaluate: the direction of the new curve is as good as any.
        return true;
    }
}

bool carriedAgainstCurve(const model::Named& before, const TopoDS_Edge& after) {
    return sameSense(TopoDS::Edge(before.shape), after) ? before.against : !before.against;
}

void directByFaces(model::BodyShape& body, const std::vector<bool>& pick) {
    using namespace model::detail;
    ShapeMap faces, edges;
    const std::vector<std::string> faceNames = namesByIndex(body.shape, body.faces, TopAbs_FACE, faces);
    TopExp::MapShapes(body.shape, TopAbs_EDGE, edges);

    // The faces by name; pieces of one face (#1, #2) sort where the whole face does, so a face that falls into pieces does not change its
    // order to the others.
    std::vector<std::tuple<std::string, std::string, int>> order;
    for (int i = 1; i <= faces.Extent(); ++i) {
        const std::string& name = faceNames[static_cast<std::size_t>(i - 1)];
        order.emplace_back(baseName(name), name, i);
    }
    std::sort(order.begin(), order.end());

    // The first face in that order decides about an edge. One that uses it twice has it as a seam and goes along it both ways.
    const auto count = static_cast<std::size_t>(edges.Extent());
    std::vector<int> decidedBy(count, 0);
    std::vector<bool> against(count, false);
    for (const auto& [base, name, i] : order)
        // The face as it lies in the body: its orientation there says which side is outside.
        for (TopExp_Explorer e(faces(i), TopAbs_EDGE); e.More(); e.Next()) {
            const TopAbs_Orientation use = e.Current().Orientation();
            const int index = edges.FindIndex(e.Current());
            if (index <= 0 || (use != TopAbs_FORWARD && use != TopAbs_REVERSED)) continue;
            const auto at = static_cast<std::size_t>(index - 1);
            if (decidedBy[at] == 0) {
                decidedBy[at] = i;
                against[at] = use == TopAbs_REVERSED;
            } else if (decidedBy[at] == i) {
                against[at] = false;
            }
        }
    for (std::size_t k = 0; k < body.edges.size() && k < pick.size(); ++k) {
        if (!pick[k]) continue;
        const int at = edges.FindIndex(body.edges[k].shape);
        body.edges[k].against = at > 0 && against[static_cast<std::size_t>(at - 1)];
    }
}

} // namespace hc::naming
