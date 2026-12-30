#include "drawing/facts_borders.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepTools.hxx>
#include <BRep_Tool.hxx>
#include <Geom2d_Curve.hxx>
#include <TopoDS.hxx>
#include <gp_Circ.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Vec.hxx>
#include <gp_Vec2d.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <limits>
#include <numbers>

namespace hc::drawing {

namespace {

constexpr double kPi = std::numbers::pi;
constexpr double kSameAngle = 1e-6;

bool same(double a, double b) { return std::abs(a - b) <= kSamePlace; }

struct Point {
    double x = 0.0, y = 0.0;
};

double cross(const Point& a, const Point& b) { return a.x * b.y - a.y * b.x; }
double dot(const Point& a, const Point& b) { return a.x * b.x + a.y * b.y; }
Point minus(const Point& a, const Point& b) { return {a.x - b.x, a.y - b.y}; }
bool same(const Point& a, const Point& b) { return std::hypot(a.x - b.x, a.y - b.y) <= kSamePlace; }

struct Line {
    Point a, b;
};
struct Arc {
    Point center, middle;  // middle: half way along the arc
    double angle = 0.0;
};

BorderForm other() { return {}; }

BorderForm slotOf(const std::vector<Line>& lines, const std::vector<Arc>& arcs, double radius) {
    const Point one = arcs.front().center;
    std::optional<Point> two;
    for (const Arc& a : arcs)
        if (!same(a.center, one)) {
            if (two && !same(a.center, *two)) return other();
            two = a.center;
        }
    if (!two) return other();
    const double length = std::hypot(two->x - one.x, two->y - one.y);
    const Point along{(two->x - one.x) / length, (two->y - one.y) / length};
    double atOne = 0.0, atTwo = 0.0;
    for (const Arc& a : arcs) {
        const bool first = same(a.center, one);
        // Half circles that bulge away from each other.
        const double out = dot(minus(a.middle, a.center), along) * (first ? -1.0 : 1.0);
        if (out < -kSamePlace) return other();
        (first ? atOne : atTwo) += a.angle;
    }
    if (std::abs(atOne - kPi) > kSameAngle || std::abs(atTwo - kPi) > kSameAngle) return other();
    bool left = false, right = false;
    for (const Line& l : lines) {
        const double a = cross(along, minus(l.a, one)), b = cross(along, minus(l.b, one));
        if (same(a, radius) && same(b, radius)) left = true;
        else if (same(a, -radius) && same(b, -radius)) right = true;
        else return other();
    }
    return left && right ? BorderForm{"slot", radius} : other();
}

BorderForm rectangleOf(const std::vector<Line>& lines, const std::vector<Arc>& arcs, double radius) {
    Point low{std::numeric_limits<double>::infinity(), std::numeric_limits<double>::infinity()}, high{-low.x, -low.y};
    for (const Line& l : lines)
        for (const Point& p : {l.a, l.b}) {
            low = {std::min(low.x, p.x), std::min(low.y, p.y)};
            high = {std::max(high.x, p.x), std::max(high.y, p.y)};
        }
    // Every line lies on a side of the box, and every side has one.
    std::array<bool, 4> sides{};
    for (const Line& l : lines) {
        if (same(l.a.x, low.x) && same(l.b.x, low.x)) sides[0] = true;
        else if (same(l.a.x, high.x) && same(l.b.x, high.x)) sides[1] = true;
        else if (same(l.a.y, low.y) && same(l.b.y, low.y)) sides[2] = true;
        else if (same(l.a.y, high.y) && same(l.b.y, high.y)) sides[3] = true;
        else return other();
    }
    if (!std::all_of(sides.begin(), sides.end(), [](bool s) { return s; })) return other();
    if (arcs.empty()) return {"rectangle", std::nullopt};
    // Every arc rounds off one of the four corners, and every corner is rounded.
    std::array<double, 4> corners{};
    for (const Arc& a : arcs) {
        const bool right = same(a.center.x, high.x - radius), left = same(a.center.x, low.x + radius);
        const bool upper = same(a.center.y, high.y - radius), lower = same(a.center.y, low.y + radius);
        if ((!right && !left) || (!upper && !lower)) return other();
        const Point out = minus(a.middle, a.center);
        const bool toRight = out.x > 0.0, toUpper = out.y > 0.0;
        if ((toRight && !right) || (!toRight && !left) || (toUpper && !upper) || (!toUpper && !lower)) return other();
        corners[(toRight ? 1u : 0u) + (toUpper ? 2u : 0u)] += a.angle;
    }
    for (const double angle : corners)
        if (std::abs(angle - 0.5 * kPi) > kSameAngle) return other();
    return {"rectangle", radius};
}

} // namespace

Beyond beyond(const TopoDS_Edge& edge, const gp_Pnt& onFace, const gp_Dir& outward, const TopoDS_Face& next) {
    // Two faces of a solid run through a common edge in opposite directions, and a face lies to the left of its edges on its own surface.
    const TopoDS_Face flat = TopoDS::Face(next.Oriented(TopAbs_FORWARD));
    TopoDS_Edge there = TopoDS::Edge(edge.Reversed());
    if (next.Orientation() == TopAbs_REVERSED) there.Reverse();
    double first = 0.0, last = 0.0;
    const occ::handle<Geom2d_Curve> curve = BRep_Tool::CurveOnSurface(there, flat, first, last);
    if (curve.IsNull()) return Beyond::Level;
    gp_Pnt2d at;
    gp_Vec2d ahead;
    curve->D1(0.5 * (first + last), at, ahead);
    if (there.Orientation() == TopAbs_REVERSED) ahead.Reverse();
    if (ahead.Magnitude() < 1e-15) return Beyond::Level;
    const BRepAdaptor_Surface surface(flat, false);
    const gp_Vec2d inward = gp_Vec2d(-ahead.Y(), ahead.X()).Normalized();
    gp_Pnt p;
    gp_Vec du, dv;
    surface.D1(at.X(), at.Y(), p, du, dv);
    const double speed = (du * inward.X() + dv * inward.Y()).Magnitude();
    if (!(speed > 1e-12)) return Beyond::Level;
    // A few steps from the edge into the other face, growing: a wall leaves the plane at once, a rounded one only little by little.
    double u0 = 0.0, u1 = 0.0, v0 = 0.0, v1 = 0.0;
    BRepTools::UVBounds(flat, u0, u1, v0, v1);
    const double widest = std::max(0.25 * std::hypot(u1 - u0, v1 - v0) * speed, 1e-3);
    for (double step = 1e-4; step <= std::min(widest, 10.0); step *= 3.0) {
        const double way = step / speed;
        const gp_Pnt q = surface.Value(at.X() + inward.X() * way, at.Y() + inward.Y() * way);
        const double height = (q.XYZ() - onFace.XYZ()) * outward.XYZ();
        if (std::abs(height) > 1e-7) return height < 0.0 ? Beyond::Down : Beyond::Up;
    }
    return Beyond::Level;
}

BorderForm formOf(const std::vector<TopoDS_Edge>& border, int axis) {
    const auto flat = [axis](const gp_Pnt& p) { return Point{p.Coord((axis + 1) % 3 + 1), p.Coord((axis + 2) % 3 + 1)}; };
    std::vector<Line> lines;
    std::vector<Arc> arcs;
    double radius = 0.0;
    for (const TopoDS_Edge& e : border) {
        if (BRep_Tool::Degenerated(e)) return other();
        const BRepAdaptor_Curve curve(e);
        const double first = curve.FirstParameter(), last = curve.LastParameter();
        if (curve.GetType() == GeomAbs_Line) {
            lines.push_back({flat(curve.Value(first)), flat(curve.Value(last))});
        } else if (curve.GetType() == GeomAbs_Circle) {
            const gp_Circ circle = curve.Circle();
            if (!arcs.empty() && !same(circle.Radius(), radius)) return other();
            if (arcs.empty()) radius = circle.Radius();
            arcs.push_back({flat(circle.Location()), flat(curve.Value(0.5 * (first + last))), last - first});
        } else {
            return other();
        }
    }
    if (lines.empty()) {
        double around = 0.0;
        for (const Arc& a : arcs) {
            if (!same(a.center, arcs.front().center)) return other();
            around += a.angle;
        }
        return std::abs(around - 2.0 * kPi) <= kSameAngle ? BorderForm{"circle", radius} : other();
    }
    if (!arcs.empty())
        if (const BorderForm slot = slotOf(lines, arcs, radius); slot.radius) return slot;
    return rectangleOf(lines, arcs, radius);
}

} // namespace hc::drawing
