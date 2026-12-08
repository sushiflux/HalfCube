#include "features/thicken_net.hpp"

#include "kernel/shape_check.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepBuilderAPI_Copy.hxx>
#include <BRepGProp.hxx>
#include <BRepGProp_Face.hxx>
#include <BRepTools.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <ElSLib.hxx>
#include <GCPnts_AbscissaPoint.hxx>
#include <GProp_GProps.hxx>
#include <Geom2d_Curve.hxx>
#include <GeomAbs_CurveType.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <Geom_ConicalSurface.hxx>
#include <Geom_RectangularTrimmedSurface.hxx>
#include <Geom_ToroidalSurface.hxx>
#include <Precision.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopLoc_Location.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Vertex.hxx>
#include <gp_Ax3.hxx>
#include <gp_Circ.hxx>
#include <gp_Cone.hxx>
#include <gp_Cylinder.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Sphere.hxx>
#include <gp_Torus.hxx>
#include <gp_Vec2d.hxx>
#include <gp_XY.hxx>
#include <math_Jacobi.hxx>
#include <math_Matrix.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <map>
#include <set>
#include <utility>

namespace hc::features::thicken {

using model::detail::ShapeMap;

namespace {

constexpr double kPi = 3.14159265358979323846;
// Points along an edge where normals are compared.
constexpr int kEdgeSamples = 7;
// The search for the point where offset faces meet: the rounds it takes at most, the distance it stops at (mm), and the share of a direction
// below which the faces say nothing about it (two normals closer than about 1e-5).
constexpr int kMeetingRounds = 40;
constexpr double kMeetingError = 1e-10;
constexpr double kMeetingRank = 1e-10;
// An edge that shrinks below this length (mm) is gone for the kernel's offset.
constexpr double kShortestEdge = 1e-3;
// Straight pieces for a whole circle (the chord is 8e-5 of the radius off), and for any other curve.
constexpr int kCirclePoints = 256;
constexpr int kCurvePoints = 64;

std::optional<gp_Ax1> axisOf(const BRepAdaptor_Surface& s) {
    if (s.GetType() == GeomAbs_Cylinder) return s.Cylinder().Axis();
    if (s.GetType() == GeomAbs_Cone) return s.Cone().Axis();
    return std::nullopt;
}

} // namespace

double smoothAngle(const ThickParams& p) {
    const double offset = p.both ? p.thickness / 2.0 : p.thickness;
    return 4.0 * std::asin(std::min(kOffsetTolerance / (offset * 0.5 + Precision::Confusion()), 1.0));
}

std::vector<double> distancesOf(const ThickParams& p) {
    if (p.both) return {p.thickness / 2.0, -p.thickness / 2.0};
    return {p.growth * p.thickness};
}

std::optional<gp_Vec> normalAt(const TopoDS_Edge& edge, const TopoDS_Face& face, double at) {
    double first = 0.0, last = 0.0;
    const occ::handle<Geom2d_Curve> curve = BRep_Tool::CurveOnSurface(edge, face, first, last);
    if (curve.IsNull()) return std::nullopt;
    const gp_Pnt2d uv = curve->Value(at);
    BRepGProp_Face outward(face);
    gp_Pnt p;
    gp_Vec n;
    outward.Normal(uv.X(), uv.Y(), p, n);
    if (n.Magnitude() < 1e-12) return std::nullopt;
    return n.Normalized();
}

gp_Vec mitreOf(const gp_Vec& a, const gp_Vec& b) { return (a + b) / (1.0 + a.Dot(b)); }

bool turnedAround(const BRepAdaptor_Surface& s, const gp_Ax1& axis) {
    const gp_Vec along(axis.Direction());
    if (s.GetType() == GeomAbs_Plane) return gp_Vec(s.Plane().Axis().Direction()).Crossed(along).Magnitude() <= kSameDirection;
    const auto own = axisOf(s);
    return own && gp_Vec(own->Direction()).Crossed(along).Magnitude() <= kSameDirection &&
           gp_Vec(axis.Location(), own->Location()).Crossed(along).Magnitude() <= kSamePoint;
}

gp_Pnt Net::point(const EdgeEnd& e) const { return BRepAdaptor_Curve(edges[e.edge].edge).Value(parameter(e)); }

std::optional<gp_Vec> Net::away(const EdgeEnd& e) const {
    gp_Pnt p;
    gp_Vec d;
    BRepAdaptor_Curve(edges[e.edge].edge).D1(parameter(e), p, d);
    if (d.Magnitude() < 1e-12) return std::nullopt;
    return e.atFirst ? d.Normalized() : d.Normalized().Reversed();
}

std::optional<gp_Vec> Net::normal(const std::vector<TopoDS_Face>& faces, const EdgeEnd& e, std::size_t face) const {
    return normalAt(edges[e.edge].edge, faces[face], parameter(e));
}

Net netOf(const std::vector<TopoDS_Face>& faces, const ThickParams& p) {
    Net net;
    ShapeMap seen;
    std::vector<std::vector<std::size_t>> holders;
    for (std::size_t i = 0; i < faces.size(); ++i)
        for (TopExp_Explorer ex(faces[i], TopAbs_EDGE); ex.More(); ex.Next()) {
            if (BRep_Tool::Degenerated(TopoDS::Edge(ex.Current()))) continue;
            const int at = seen.Add(ex.Current());
            if (static_cast<std::size_t>(at) > holders.size()) holders.emplace_back();
            holders[static_cast<std::size_t>(at - 1)].push_back(i);
        }
    const double smooth = smoothAngle(p);
    for (int i = 1; i <= seen.Extent(); ++i) {
        const std::vector<std::size_t>& by = holders[static_cast<std::size_t>(i - 1)];
        if (by.size() > 2) net.clean = false;
        if (by.size() == 2 && by[0] == by[1]) continue;
        SetEdge e;
        e.edge = TopoDS::Edge(seen(i).Oriented(TopAbs_FORWARD));
        e.faces = by;
        BRep_Tool::Range(e.edge, e.first, e.last);
        if (by.size() == 2)
            for (int k = 0; k < kEdgeSamples; ++k) {
                const double at = e.first + (e.last - e.first) * k / (kEdgeSamples - 1);
                const auto a = normalAt(e.edge, faces[by[0]], at), b = normalAt(e.edge, faces[by[1]], at);
                if (!a || !b) {
                    net.clean = false;
                    continue;
                }
                e.angle = std::max(e.angle, a->Angle(*b));
            }
        e.angled = e.angle > smooth;
        TopoDS_Vertex v1, v2;
        TopExp::Vertices(e.edge, v1, v2);
        const std::size_t index = net.edges.size();
        net.edges.push_back(std::move(e));
        for (const bool atFirst : {true, false}) {
            const TopoDS_Vertex& v = atFirst ? v1 : v2;
            if (v.IsNull()) continue;
            const int k = net.vertices.Add(v);
            if (static_cast<std::size_t>(k) > net.at.size()) net.at.emplace_back();
            net.at[static_cast<std::size_t>(k - 1)].push_back({index, atFirst});
        }
    }
    return net;
}

std::optional<gp_Vec> flatWall(const Net& net, const std::vector<TopoDS_Face>& faces, const EdgeEnd& end) {
    const SetEdge& e = net.edges[end.edge];
    const auto away = net.away(end);
    const auto n = net.normal(faces, end, e.faces.front());
    if (!away || !n) return std::nullopt;
    const gp_Vec across = away->Crossed(*n);
    if (across.Magnitude() < 1e-9) return std::nullopt;
    const gp_Vec plane = across.Normalized();
    const gp_Pnt origin = net.point(end);
    const BRepAdaptor_Curve curve(e.edge);
    for (int k = 0; k < kEdgeSamples; ++k) {
        const double at = e.first + (e.last - e.first) * k / (kEdgeSamples - 1);
        const auto m = normalAt(e.edge, faces[e.faces.front()], at);
        if (!m || std::abs(m->Dot(plane)) > kSameDirection || std::abs(gp_Vec(origin, curve.Value(at)).Dot(plane)) > kSamePoint) return std::nullopt;
    }
    return plane;
}

std::optional<gp_Vec> intoFace(const SetEdge& e, const TopoDS_Face& face, double at) {
    const auto n = normalAt(e.edge, face, at);
    if (!n) return std::nullopt;
    gp_Pnt on;
    gp_Vec along;
    BRepAdaptor_Curve(e.edge).D1(at, on, along);
    if (along.Magnitude() < 1e-12) return std::nullopt;
    for (TopExp_Explorer ex(face, TopAbs_EDGE); ex.More(); ex.Next())
        if (ex.Current().IsSame(e.edge)) {
            if (ex.Current().Orientation() == TopAbs_REVERSED) along.Reverse();
            break;
        }
    // The face is on the left of its edges, seen against its outward normal.
    return n->Crossed(along.Normalized());
}

std::optional<int> gapSideOf(const SetEdge& e, const std::vector<TopoDS_Face>& faces) {
    const double at = (e.first + e.last) / 2.0;
    const auto into = intoFace(e, faces[e.faces[0]], at), other = normalAt(e.edge, faces[e.faces[1]], at);
    if (!into || !other) return std::nullopt;
    return into->Dot(*other) < 0.0 ? 1 : -1;
}

// ------------------------------------------------------------------------------------------------ where a corner goes

namespace {

// The distance of a point from a surface and the direction in which it grows; nothing for a surface without a closed form.
std::optional<double> heightOver(const BRepAdaptor_Surface& s, const gp_Pnt& x, gp_Vec& up) {
    // The part across an axis: its length, and its direction.
    const auto across = [&](const gp_Ax3& place, gp_Vec& radial, double& along) {
        const gp_Vec v(place.Location(), x);
        const gp_Vec axis(place.Direction());
        along = v.Dot(axis);
        radial = v - axis * along;
        const double r = radial.Magnitude();
        if (r > 1e-12) radial /= r;
        return r;
    };
    gp_Vec radial;
    double along = 0.0;
    switch (s.GetType()) {
    case GeomAbs_Plane:
        up = gp_Vec(s.Plane().Axis().Direction());
        return gp_Vec(s.Plane().Location(), x).Dot(up);
    case GeomAbs_Cylinder: {
        const double r = across(s.Cylinder().Position(), radial, along);
        if (r <= 1e-12) return std::nullopt;
        up = radial;
        return r - s.Cylinder().Radius();
    }
    case GeomAbs_Cone: {
        const gp_Cone c = s.Cone();
        const double r = across(c.Position(), radial, along);
        if (r <= 1e-12) return std::nullopt;
        up = radial * std::cos(c.SemiAngle()) - gp_Vec(c.Position().Direction()) * std::sin(c.SemiAngle());
        return (r - c.RefRadius()) * std::cos(c.SemiAngle()) - along * std::sin(c.SemiAngle());
    }
    case GeomAbs_Sphere: {
        up = gp_Vec(s.Sphere().Location(), x);
        const double r = up.Magnitude();
        if (r <= 1e-12) return std::nullopt;
        up /= r;
        return r - s.Sphere().Radius();
    }
    case GeomAbs_Torus: {
        const gp_Torus t = s.Torus();
        const double r = across(t.Position(), radial, along);
        if (r <= 1e-12) return std::nullopt;
        up = radial * (r - t.MajorRadius()) + gp_Vec(t.Position().Direction()) * along;
        const double tube = up.Magnitude();
        if (tube <= 1e-12) return std::nullopt;
        up /= tube;
        return tube - t.MinorRadius();
    }
    default: return std::nullopt;
    }
}

// A face at a point of it: its surface and its outward normal there.
struct Sheet {
    const BRepAdaptor_Surface* surface = nullptr;
    gp_Vec outward;
};

// The point next to p that lies at the distance from every sheet and in the plane through p of every wall. Where that leaves a choice, the
// one closest to p: beside a point of an edge it lies in the plane across the edge. Nothing where there is no such point.
std::optional<gp_Pnt> meetingPoint(const gp_Pnt& p, const std::vector<Sheet>& sheets, const std::vector<gp_Vec>& walls, double distance) {
    gp_Pnt x = p;
    for (int round = 0; round < kMeetingRounds; ++round) {
        math_Matrix normal(1, 3, 1, 3, 0.0);
        std::array<double, 3> right{};
        double worst = 0.0;
        const auto add = [&](const gp_Vec& row, double missing) {
            worst = std::max(worst, std::abs(missing));
            for (int i = 1; i <= 3; ++i) {
                right[static_cast<std::size_t>(i - 1)] += row.Coord(i) * missing;
                for (int k = 1; k <= 3; ++k) normal(i, k) += row.Coord(i) * row.Coord(k);
            }
        };
        for (const Sheet& s : sheets) {
            gp_Vec up, upHere;
            const auto height = heightOver(*s.surface, x, up);
            if (!height || !heightOver(*s.surface, p, upHere)) return std::nullopt;
            const double sign = upHere.Dot(s.outward) >= 0.0 ? 1.0 : -1.0;
            add(up * sign, distance - sign * *height);
        }
        for (const gp_Vec& w : walls) add(w, -gp_Vec(p, x).Dot(w));
        if (worst <= kMeetingError) return x;
        const math_Jacobi solver(normal);
        if (!solver.IsDone()) return std::nullopt;
        gp_Vec step(0, 0, 0);
        for (int k = 1; k <= 3; ++k) {
            const double value = solver.Values()(k);
            if (value < kMeetingRank) continue;
            const gp_Vec way(solver.Vectors()(1, k), solver.Vectors()(2, k), solver.Vectors()(3, k));
            step += way * ((way.X() * right[0] + way.Y() * right[1] + way.Z() * right[2]) / value);
        }
        // No way to come closer: the faces do not meet, or only as closely as their edges are built.
        if (step.Magnitude() < kMeetingError) return worst <= kSamePoint ? std::optional<gp_Pnt>(x) : std::nullopt;
        x.Translate(step);
    }
    return std::nullopt;
}

// The faces of the set at a vertex that hang together through edges there, and the ends of their edges.
struct Fan {
    std::vector<std::size_t> faces;
    std::vector<EdgeEnd> ends;
    bool angled = false;
};

std::vector<Fan> fansAt(const Net& net, std::size_t vertex) {
    std::vector<Fan> fans;
    for (const EdgeEnd& end : net.at[vertex]) {
        Fan grown;
        grown.ends.push_back(end);
        grown.faces = net.edges[end.edge].faces;
        // It takes in every fan it shares a face with.
        for (std::size_t i = fans.size(); i-- > 0;) {
            const bool shares = std::any_of(fans[i].faces.begin(), fans[i].faces.end(),
                                            [&](std::size_t f) { return std::find(grown.faces.begin(), grown.faces.end(), f) != grown.faces.end(); });
            if (!shares) continue;
            for (const std::size_t f : fans[i].faces)
                if (std::find(grown.faces.begin(), grown.faces.end(), f) == grown.faces.end()) grown.faces.push_back(f);
            grown.ends.insert(grown.ends.end(), fans[i].ends.begin(), fans[i].ends.end());
            fans.erase(fans.begin() + static_cast<std::ptrdiff_t>(i));
        }
        fans.push_back(std::move(grown));
    }
    for (Fan& fan : fans) fan.angled = std::any_of(fan.ends.begin(), fan.ends.end(), [&](const EdgeEnd& end) { return net.edges[end.edge].angled; });
    return fans;
}

// The set at one distance from its faces: where every corner of every face goes.
class Moved {
public:
    Moved(const Net& net, const std::vector<TopoDS_Face>& faces, double distance) : net_(net), faces_(faces), distance_(distance) {
        surfaces_.reserve(faces.size());
        for (const TopoDS_Face& f : faces) surfaces_.emplace_back(f);
        for (std::size_t v = 0; v < net.at.size(); ++v)
            for (const Fan& fan : fansAt(net, v)) {
                const auto tip = tipOf(fan);
                const bool flat = std::all_of(fan.faces.begin(), fan.faces.end(), [&](std::size_t f) { return surfaces_[f].GetType() == GeomAbs_Plane; });
                for (const std::size_t f : fan.faces) {
                    if (tip) tips_.emplace(std::pair(v + 1, f), *tip);
                    if (flat) flat_.insert({v + 1, f});
                }
            }
    }

    const BRepAdaptor_Surface& surface(std::size_t face) const { return surfaces_[face]; }

    // The index of the vertex at an end of an edge, from 1; 0 for none.
    std::size_t vertexOf(const EdgeEnd& end) const {
        TopoDS_Vertex first, last;
        TopExp::Vertices(net_.edges[end.edge].edge, first, last);
        const TopoDS_Vertex& v = end.atFirst ? first : last;
        return v.IsNull() ? 0 : static_cast<std::size_t>(net_.vertices.FindIndex(v));
    }
    // Where the corner at an end of an edge goes; nothing where it is not known.
    std::optional<gp_Pnt> tip(const EdgeEnd& end) const {
        const auto it = tips_.find({vertexOf(end), net_.edges[end.edge].faces.front()});
        return it == tips_.end() ? std::nullopt : std::optional<gp_Pnt>(it->second);
    }
    // Whether only flat faces meet there.
    bool atFlat(const EdgeEnd& end) const { return flat_.count({vertexOf(end), net_.edges[end.edge].faces.front()}) > 0; }

    // Where a point of an edge goes with the faces of the edge alone (no other edge at its ends).
    std::optional<gp_Pnt> beside(const SetEdge& e, double at) const {
        const gp_Pnt p = BRepAdaptor_Curve(e.edge).Value(at);
        std::vector<Sheet> sheets;
        for (const std::size_t f : e.faces) {
            const auto n = normalAt(e.edge, faces_[f], at);
            if (!n) return std::nullopt;
            if (!e.angled) return p.Translated(*n * distance_);
            sheets.push_back({&surfaces_[f], *n});
        }
        return meetingPoint(p, sheets, {}, distance_);
    }

private:
    std::optional<gp_Pnt> tipOf(const Fan& fan) const {
        const gp_Pnt p = net_.point(fan.ends.front());
        std::vector<Sheet> sheets;
        for (const std::size_t f : fan.faces) {
            const auto end = std::find_if(fan.ends.begin(), fan.ends.end(), [&](const EdgeEnd& e) {
                const std::vector<std::size_t>& by = net_.edges[e.edge].faces;
                return std::find(by.begin(), by.end(), f) != by.end();
            });
            const auto n = net_.normal(faces_, *end, f);
            if (!n) return std::nullopt;
            // Faces that continue each other: the point along their common normal, whatever kind they are.
            if (!fan.angled) return p.Translated(*n * distance_);
            sheets.push_back({&surfaces_[f], *n});
        }
        std::vector<gp_Vec> walls;
        for (const EdgeEnd& end : fan.ends) {
            if (!net_.edges[end.edge].isFree()) continue;
            const auto w = flatWall(net_, faces_, end);
            if (!w) return std::nullopt;
            walls.push_back(*w);
        }
        return meetingPoint(p, sheets, walls, distance_);
    }

    const Net& net_;
    const std::vector<TopoDS_Face>& faces_;
    double distance_;
    std::vector<BRepAdaptor_Surface> surfaces_;
    std::map<std::pair<std::size_t, std::size_t>, gp_Pnt> tips_;  // by vertex (from 1) and face
    std::set<std::pair<std::size_t, std::size_t>> flat_;
};

// The angle from one point to another around an axis, between -pi and pi.
double turnBetween(const gp_Ax1& axis, const gp_Pnt& from, const gp_Pnt& to) {
    const gp_Vec along(axis.Direction());
    gp_Vec a(axis.Location(), from), b(axis.Location(), to);
    a -= along * a.Dot(along);
    b -= along * b.Dot(along);
    return std::atan2(a.Crossed(b).Dot(along), a.Dot(b));
}

double radiusAround(const gp_Ax1& axis, const gp_Pnt& p) { return gp_Vec(axis.Location(), p).Crossed(gp_Vec(axis.Direction())).Magnitude(); }

// ------------------------------------------------------------------------------------------------ the outline

// An edge before and after the move, each as a row of points.
struct Track {
    std::vector<gp_Pnt> before, after;
    bool known = false;
    bool collapsed = false;
};

Track trackOf(const SetEdge& e, std::size_t index, const Moved& moved) {
    Track t;
    const BRepAdaptor_Curve curve(e.edge);
    const gp_Pnt p0 = curve.Value(e.first), p1 = curve.Value(e.last);
    const auto t0 = moved.tip({index, true}), t1 = moved.tip({index, false});
    if (!t0 || !t1) return t;
    if (curve.GetType() == GeomAbs_Line) {
        const gp_Vec way(p0, p1);
        const double length = way.Magnitude();
        if (length < 1e-12) return t;
        t.before = {p0, p1};
        t.after = {*t0, *t1};
        const gp_Vec now(*t0, *t1);
        t.collapsed = now.Dot(way) / length < std::min(kShortestEdge, length / 2.0);
        // Offsets that do not meet in a straight line: the middle leaves it.
        const auto middle = moved.beside(e, (e.first + e.last) / 2.0);
        t.known = t.collapsed || (middle && now.Crossed(gp_Vec(*t0, *middle)).Magnitude() <= kSamePoint * std::max(1.0, now.Magnitude()));
        return t;
    }
    if (curve.GetType() == GeomAbs_Circle) {
        const gp_Ax1 axis = curve.Circle().Axis();
        const double sweep = e.last - e.first;
        const auto start = moved.beside(e, e.first), middle = moved.beside(e, (e.first + e.last) / 2.0);
        if (!start || !middle || start->Rotated(axis, sweep / 2.0).Distance(*middle) > kSamePoint) return t;
        // Through the axis and out on the other side.
        if (radiusAround(axis, *start) < kShortestEdge || std::abs(turnBetween(axis, p0, *start)) > kPi / 2.0) {
            t.known = t.collapsed = true;
            return t;
        }
        const double from = turnBetween(axis, *start, *t0), to = sweep + turnBetween(axis, start->Rotated(axis, sweep), *t1);
        if (start->Rotated(axis, from).Distance(*t0) > kSamePoint || start->Rotated(axis, to).Distance(*t1) > kSamePoint) return t;
        t.known = true;
        t.collapsed = (to - from) * radiusAround(axis, *start) < std::min(kShortestEdge, sweep * curve.Circle().Radius() / 2.0);
        const int count = std::max(2, static_cast<int>(std::ceil(std::max(sweep, to - from) / (2.0 * kPi) * kCirclePoints)));
        for (int i = 0; i <= count; ++i) {
            t.before.push_back(p0.Rotated(axis, sweep * i / count));
            t.after.push_back(start->Rotated(axis, from + (to - from) * i / count));
        }
        return t;
    }
    // Any other curve: only where its ends go where its faces alone take them.
    for (int i = 0; i <= kCurvePoints; ++i) {
        const double at = e.first + (e.last - e.first) * i / kCurvePoints;
        const auto q = moved.beside(e, at);
        if (!q) return t;
        t.before.push_back(curve.Value(at));
        t.after.push_back(*q);
    }
    if (t.after.front().Distance(*t0) > kOffsetTolerance || t.after.back().Distance(*t1) > kOffsetTolerance) return t;
    t.known = true;
    for (std::size_t i = 0; i + 1 < t.after.size(); ++i)
        if (gp_Vec(t.before[i], t.before[i + 1]).Dot(gp_Vec(t.after[i], t.after[i + 1])) < 0.0) t.collapsed = true;
    return t;
}

using Path = std::vector<gp_XY>;

// The points in the parameters of a surface, which are the same before and after the move. An angle runs on over the place where it is
// counted from. Nothing for a surface whose parameters say nothing about above and below.
std::optional<Path> pathOn(const BRepAdaptor_Surface& s, const std::vector<gp_Pnt>& points) {
    Path path;
    for (const gp_Pnt& p : points) {
        double u = 0.0, v = 0.0;
        switch (s.GetType()) {
        case GeomAbs_Plane: ElSLib::Parameters(s.Plane(), p, u, v); break;
        case GeomAbs_Cylinder: ElSLib::Parameters(s.Cylinder(), p, u, v); break;
        case GeomAbs_Cone: ElSLib::Parameters(s.Cone(), p, u, v); break;
        case GeomAbs_Sphere: ElSLib::Parameters(s.Sphere(), p, u, v); break;
        default: return std::nullopt;
        }
        if (s.GetType() != GeomAbs_Plane && !path.empty()) u = path.back().X() + std::remainder(u - path.back().X(), 2.0 * kPi);
        path.emplace_back(u, v);
    }
    return path;
}

// Whether two straight pieces have a point in common.
bool piecesMeet(const gp_XY& a, const gp_XY& b, const gp_XY& c, const gp_XY& d) {
    constexpr double kRoom = 1e-9;
    if (std::max(a.X(), b.X()) < std::min(c.X(), d.X()) - kRoom || std::max(c.X(), d.X()) < std::min(a.X(), b.X()) - kRoom ||
        std::max(a.Y(), b.Y()) < std::min(c.Y(), d.Y()) - kRoom || std::max(c.Y(), d.Y()) < std::min(a.Y(), b.Y()) - kRoom)
        return false;
    // On which side of the line through the first two the third lies, 0 on it.
    const auto side = [](const gp_XY& p, const gp_XY& q, const gp_XY& r) {
        const gp_XY way = q - p;
        const double length = way.Modulus();
        const double off = length > 1e-12 ? way.Crossed(r - p) / length : 0.0;
        return off > kRoom ? 1 : off < -kRoom ? -1 : 0;
    };
    return side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0;
}

// Whether the ray from a point in the direction of the second parameter crosses the paths an odd number of times.
bool oddAbove(const gp_XY& p, const std::vector<const Path*>& paths, bool round) {
    bool odd = false;
    for (const Path* path : paths)
        for (std::size_t i = 0; i + 1 < path->size(); ++i) {
            const gp_XY &a = (*path)[i], &b = (*path)[i + 1];
            const double low = std::min(a.X(), b.X()), high = std::max(a.X(), b.X());
            if (high - low < 1e-12) continue;
            double x = p.X();
            if (round) x += 2.0 * kPi * std::ceil((low - x) / (2.0 * kPi));
            if (x < low || x >= high) continue;
            if (a.Y() + (b.Y() - a.Y()) * (x - a.X()) / (b.X() - a.X()) > p.Y()) odd = !odd;
        }
    return odd;
}

// Whether the moved edges of one face meet or pass each other.
bool outlineBreaks(const Net& net, std::size_t face, const Moved& moved, const std::vector<Track>& tracks) {
    struct Line {
        std::array<std::size_t, 2> corners{};
        Path before, after;
        bool shifted = false;
        std::size_t loop = 0;
    };
    const BRepAdaptor_Surface& surface = moved.surface(face);
    const bool round = surface.GetType() != GeomAbs_Plane;
    std::vector<Line> lines;
    for (std::size_t i = 0; i < net.edges.size(); ++i) {
        const std::vector<std::size_t>& by = net.edges[i].faces;
        if (std::find(by.begin(), by.end(), face) == by.end()) continue;
        if (!tracks[i].known) return false;
        auto before = pathOn(surface, tracks[i].before), after = pathOn(surface, tracks[i].after);
        if (!before || !after) return false;
        Line l;
        l.corners = {moved.vertexOf({i, true}), moved.vertexOf({i, false})};
        l.before = std::move(*before);
        l.after = std::move(*after);
        for (std::size_t k = 0; k < l.before.size(); ++k) {
            const double across = l.after[k].X() - l.before[k].X();
            if (std::hypot(round ? std::remainder(across, 2.0 * kPi) : across, l.after[k].Y() - l.before[k].Y()) > 1e-9) l.shifted = true;
        }
        l.loop = lines.size();
        lines.push_back(std::move(l));
    }
    if (std::none_of(lines.begin(), lines.end(), [](const Line& l) { return l.shifted; })) return false;

    // The pieces on both sides of a corner two edges share meet there.
    const auto ends = [](const Line& l, std::size_t piece, std::size_t corner) {
        return (piece == 0 && l.corners[0] == corner) || (piece + 2 == l.after.size() && l.corners[1] == corner);
    };
    for (std::size_t i = 0; i < lines.size(); ++i)
        for (std::size_t k = i + 1; k < lines.size(); ++k) {
            const Line &a = lines[i], &b = lines[k];
            if (!a.shifted && !b.shifted) continue;
            for (std::size_t m = 0; m + 1 < a.after.size(); ++m)
                for (std::size_t n = 0; n + 1 < b.after.size(); ++n) {
                    if (std::any_of(b.corners.begin(), b.corners.end(), [&](std::size_t c) { return ends(a, m, c) && ends(b, n, c); })) continue;
                    gp_XY shift(0, 0);
                    if (round) shift.SetX(2.0 * kPi * std::round((a.after[m].X() - b.after[n].X()) / (2.0 * kPi)));
                    if (piecesMeet(a.after[m], a.after[m + 1], b.after[n] + shift, b.after[n + 1] + shift)) return true;
                }
        }

    // The loops: lines that share corners. None may have passed another.
    for (bool changed = true; changed;) {
        changed = false;
        for (Line& a : lines)
            for (Line& b : lines) {
                const bool share = std::any_of(a.corners.begin(), a.corners.end(), [&](std::size_t c) { return c == b.corners[0] || c == b.corners[1]; });
                if (!share || a.loop == b.loop) continue;
                a.loop = b.loop = std::min(a.loop, b.loop);
                changed = true;
            }
    }
    std::map<std::size_t, std::vector<const Line*>> loops;
    for (const Line& l : lines) loops[l.loop].push_back(&l);
    const auto inner = [](const Path& path) { return path[0] * 0.63 + path[1] * 0.37; };
    for (const auto& x : loops)
        for (const auto& y : loops) {
            if (x.first == y.first) continue;
            std::vector<const Path*> was, is;
            for (const Line* l : x.second) {
                was.push_back(&l->before);
                is.push_back(&l->after);
            }
            const Line& probe = *y.second.front();
            if (oddAbove(inner(probe.before), was, round) != oddAbove(inner(probe.after), is, round)) return true;
        }
    return false;
}

// ------------------------------------------------------------------------------------------------ the volume

double areaOf(const TopoDS_Face& face) {
    GProp_GProps props;
    if (kernel::hasFreeForm(face)) BRepGProp::SurfaceProperties(face, props, 1e-9);
    else BRepGProp::SurfaceProperties(face, props);
    return std::abs(props.Mass());
}

// The area of a face on a cone or a torus moved by a height (away from the axis or the middle of the tube); nothing where the surface has no
// such offset.
std::optional<double> areaAt(const TopoDS_Face& face, double height) {
    const TopoDS_Face copy = TopoDS::Face(BRepBuilderAPI_Copy(face).Shape());
    TopLoc_Location place;
    occ::handle<Geom_Surface> surface = BRep_Tool::Surface(copy, place);
    while (const auto trimmed = occ::down_cast<Geom_RectangularTrimmedSurface>(surface)) surface = trimmed->BasisSurface();
    occ::handle<Geom_Surface> moved;
    if (const auto cone = occ::down_cast<Geom_ConicalSurface>(surface)) {
        gp_Cone c = cone->Cone();
        const double radius = c.RefRadius() + height * std::cos(c.SemiAngle());
        if (radius < 0.0) return std::nullopt;
        c.SetRadius(radius);
        c.Translate(gp_Vec(c.Position().Direction()) * (-height * std::sin(c.SemiAngle())));
        moved = new Geom_ConicalSurface(c);
    } else if (const auto torus = occ::down_cast<Geom_ToroidalSurface>(surface)) {
        gp_Torus t = torus->Torus();
        if (t.MinorRadius() + height <= 0.0 || t.MinorRadius() + height >= t.MajorRadius()) return std::nullopt;
        t.SetMinorRadius(t.MinorRadius() + height);
        moved = new Geom_ToroidalSurface(t);
    } else {
        return std::nullopt;
    }
    putOnSurface(copy, moved, 0.0);
    return areaOf(copy);
}

// The volume between a face and its offset, with walls along the normals. The area at a distance is a polynomial of the second degree in it.
std::optional<double> layerOf(const TopoDS_Face& face, const BRepAdaptor_Surface& s, double distance) {
    const double thick = std::abs(distance), area = areaOf(face);
    if (s.GetType() == GeomAbs_Plane) return area * thick;
    // Whether the outward normal points away from the axis or the centre.
    double u0 = 0.0, u1 = 0.0, v0 = 0.0, v1 = 0.0;
    BRepTools::UVBounds(face, u0, u1, v0, v1);
    BRepGProp_Face outward(face);
    gp_Pnt at;
    gp_Vec n, up;
    outward.Normal((u0 + u1) / 2.0, (v0 + v1) / 2.0, at, n);
    if (n.Magnitude() < 1e-12 || !heightOver(s, at, up)) return std::nullopt;
    const double height = up.Dot(n) >= 0.0 ? distance : -distance;
    if (s.GetType() == GeomAbs_Cylinder) return area * thick * (1.0 + height / (2.0 * s.Cylinder().Radius()));
    if (s.GetType() == GeomAbs_Sphere) {
        const double h = height / s.Sphere().Radius();
        return area * thick * (1.0 + h + h * h / 3.0);
    }
    const auto half = areaAt(face, height / 2.0), end = areaAt(face, height);
    if (!half || !end) return std::nullopt;
    return thick * (area + 4.0 * *half + *end) / 6.0;
}

// The cross section between a straight edge, its offset along the normal of one of its faces, and the point where the offset faces meet: the
// half on that face. A flat face: a triangle. A cylinder along the edge: its offset bulges away from the axis.
std::optional<double> halfSection(const BRepAdaptor_Surface& s, const gp_Vec& along, const gp_Pnt& p, const gp_Pnt& offset, const gp_Pnt& mitre) {
    const double triangle = gp_Vec(p, offset).Crossed(gp_Vec(p, mitre)).Magnitude() / 2.0;
    if (s.GetType() == GeomAbs_Plane) return triangle;
    if (s.GetType() != GeomAbs_Cylinder || gp_Vec(s.Cylinder().Axis().Direction()).Crossed(along).Magnitude() > kSameDirection) return std::nullopt;
    const double radius = radiusAround(s.Cylinder().Axis(), offset);
    if (radius < 1e-9) return std::nullopt;
    const double turn = 2.0 * std::asin(std::min(1.0, offset.Distance(mitre) / (2.0 * radius)));
    const double bulge = radius * radius / 2.0 * (turn - std::sin(turn));
    return radius > s.Cylinder().Radius() ? triangle + bulge : triangle - bulge;
}

} // namespace

void putOnSurface(const TopoDS_Face& face, const occ::handle<Geom_Surface>& surface, double turn) {
    TopLoc_Location place;
    const occ::handle<Geom_Surface> before = BRep_Tool::Surface(face, place);
    BRep_Builder builder;
    ShapeMap edges;
    TopExp::MapShapes(face, TopAbs_EDGE, edges);
    const auto moved = [&](const occ::handle<Geom2d_Curve>& curve) { return occ::down_cast<Geom2d_Curve>(curve->Translated(gp_Vec2d(-turn, 0.0))); };
    const occ::handle<Geom2d_Curve> none;
    for (int i = 1; i <= edges.Extent(); ++i) {
        const TopoDS_Edge edge = TopoDS::Edge(edges(i).Oriented(TopAbs_FORWARD));
        double from = 0.0, to = 0.0;
        const occ::handle<Geom2d_Curve> line = BRep_Tool::CurveOnSurface(edge, before, place, from, to);
        if (line.IsNull()) continue;
        const double tolerance = BRep_Tool::Tolerance(edge);
        if (BRep_Tool::IsClosed(edge, before, place)) {
            // A seam has a line on each side of the face.
            const occ::handle<Geom2d_Curve> other = BRep_Tool::CurveOnSurface(TopoDS::Edge(edge.Reversed()), before, place, from, to);
            builder.UpdateEdge(edge, none, none, before, place, tolerance);
            builder.UpdateEdge(edge, moved(line), moved(other), surface, place, tolerance);
        } else {
            builder.UpdateEdge(edge, none, before, place, tolerance);
            builder.UpdateEdge(edge, moved(line), surface, place, tolerance);
        }
        builder.Range(edge, surface, place, from, to);
    }
    builder.UpdateFace(face, surface, place, BRep_Tool::Tolerance(face));
}

std::string foldsOver(const Net& net, const std::vector<TopoDS_Face>& faces, const ThickParams& p) {
    if (std::none_of(net.edges.begin(), net.edges.end(), [](const SetEdge& e) { return e.angled; })) return {};
    for (const double distance : distancesOf(p)) {
        const Moved moved(net, faces, distance);
        const std::string by =
            "the thickness is too large for the faces: moved " + model::detail::exactText(std::abs(distance)) + (distance < 0.0 ? " mm inward, " : " mm outward, ");
        std::vector<Track> tracks;
        for (std::size_t i = 0; i < net.edges.size(); ++i) {
            tracks.push_back(trackOf(net.edges[i], i, moved));
            if (tracks.back().collapsed) return by + "an edge of them shrinks to nothing.";
        }
        for (std::size_t f = 0; f < faces.size(); ++f)
            if (outlineBreaks(net, f, moved, tracks)) return by + "an edge of one of them reaches another edge or a hole of it.";
    }
    return {};
}

std::optional<ThickVolume> volumeBetween(const Net& net, const std::vector<TopoDS_Face>& faces, const ThickParams& p) {
    if (!net.clean) return std::nullopt;
    ThickVolume out;
    for (const double distance : distancesOf(p)) {
        const Moved moved(net, faces, distance);
        for (std::size_t f = 0; f < faces.size(); ++f) {
            const auto layer = layerOf(faces[f], moved.surface(f), distance);
            if (!layer) return std::nullopt;
            out.value += *layer;
        }
        for (std::size_t i = 0; i < net.edges.size(); ++i) {
            const SetEdge& e = net.edges[i];
            if (e.isFree()) continue;
            const BRepAdaptor_Curve curve(e.edge);
            const double length = GCPnts_AbscissaPoint::Length(curve, e.first, e.last);
            if (!e.angled) {
                out.slack += distance * distance * std::tan(e.angle / 2.0) * length;
                continue;
            }
            const auto gap = gapSideOf(e, faces);
            const auto a = normalAt(e.edge, faces[e.faces[0]], e.first), b = normalAt(e.edge, faces[e.faces[1]], e.first);
            const auto mitre = moved.beside(e, e.first);
            if (!gap || !a || !b || !mitre) return std::nullopt;
            const bool line = curve.GetType() == GeomAbs_Line;
            const gp_Pnt at = curve.Value(e.first);
            const std::array<gp_Pnt, 2> offset{at.Translated(*a * distance), at.Translated(*b * distance)};
            // How far the corners at the ends lie beyond the mitre of the edge alone.
            double beyond = 0.0;
            if (moved.vertexOf({i, true}) != moved.vertexOf({i, false}))
                for (const bool first : {true, false}) {
                    const auto tip = moved.tip({i, first}), alone = moved.beside(e, first ? e.first : e.last);
                    const auto away = net.away({i, first});
                    if (!tip || !alone || !away) return std::nullopt;
                    const gp_Vec rest(*alone, *tip);
                    if (rest.Magnitude() <= kSamePoint) continue;
                    if (!line || !moved.atFlat({i, first}) || rest.Crossed(*away).Magnitude() > kSamePoint) return std::nullopt;
                    beyond -= rest.Dot(*away);
                }
            double between = 0.0;
            if (line) {
                const gp_Vec along = gp_Vec(at, curve.Value(e.last)).Normalized();
                for (std::size_t h = 0; h < 2; ++h) {
                    const auto half = halfSection(moved.surface(e.faces[h]), along, at, offset[h], *mitre);
                    if (!half) return std::nullopt;
                    // Beyond an end the section tapers off toward the corner.
                    between += *half * (length + beyond / 3.0);
                }
            } else if (curve.GetType() == GeomAbs_Circle && turnedAround(moved.surface(e.faces[0]), curve.Circle().Axis()) &&
                       turnedAround(moved.surface(e.faces[1]), curve.Circle().Axis())) {
                for (const gp_Pnt& q : offset) {
                    const gp_Pnt centre((at.XYZ() + q.XYZ() + mitre->XYZ()) / 3.0);
                    between += gp_Vec(at, q).Crossed(gp_Vec(at, *mitre)).Magnitude() / 2.0 * (e.last - e.first) * radiusAround(curve.Circle().Axis(), centre);
                }
            } else {
                return std::nullopt;
            }
            out.value += distance * *gap > 0.0 ? between : -between;
        }
    }
    if (!(out.value > 0.0)) return std::nullopt;
    return out;
}

} // namespace hc::features::thicken
