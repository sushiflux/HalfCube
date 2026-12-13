#include "sketch/sketch_check.hpp"

#include "sketch/curvature_constraint.hpp"
#include "sketch/sketch_curves.hpp"
#include "sketch/sketch_relations.hpp"
#include "sketch/sketch_solver.hpp"
#include "sketch/sketch_system.hpp"

#include <algorithm>
#include <cmath>
#include <numbers>
#include <optional>

namespace hc::sketch {

namespace {

struct Vec {
    double x = 0.0, y = 0.0;
};

Vec operator-(Vec a, Vec b) { return {a.x - b.x, a.y - b.y}; }
double dot(Vec a, Vec b) { return a.x * b.x + a.y * b.y; }
double cross(Vec a, Vec b) { return a.x * b.y - a.y * b.x; }
double length(Vec a) { return std::hypot(a.x, a.y); }

const std::string& ref(const Constraint& c, std::size_t i) {
    if (c.refs.size() <= i)
        throw SketchError("Constraint \"" + c.id + "\" (" + nameOf(c.type) + ") needs " + std::to_string(i + 1) + " references.");
    return c.refs[i];
}

Vec pointAt(const Sketch& s, const std::string& id, const Constraint& c) {
    if (id == kOrigin) return {0.0, 0.0};
    const Point* p = s.point(id);
    if (!p) throw SketchError("Constraint \"" + c.id + "\" refers to \"" + id + "\", which is no point of the sketch.");
    return {p->x, p->y};
}

struct Segment {
    Vec a, b;
};

Segment lineAt(const Sketch& s, const std::string& id, const Constraint& c) {
    if (id == kAxisU) return {{0.0, 0.0}, {1.0, 0.0}};
    if (id == kAxisV) return {{0.0, 0.0}, {0.0, 1.0}};
    const Line* l = s.line(id);
    if (!l) throw SketchError("Constraint \"" + c.id + "\" refers to \"" + id + "\", which is no line of the sketch.");
    return {pointAt(s, l->p1, c), pointAt(s, l->p2, c)};
}

struct Round {
    Vec center;
    double radius = 0.0;
};

Round roundAt(const Sketch& s, const std::string& id, const Constraint& c) {
    if (const Circle* ci = s.circle(id)) return {pointAt(s, ci->center, c), ci->radius};
    if (const Arc* a = s.arc(id)) return {pointAt(s, a->center, c), a->radius};
    throw SketchError("Constraint \"" + c.id + "\" refers to \"" + id + "\", which is no circle or arc of the sketch.");
}

double distanceToLine(Vec p, const Segment& l) {
    const Vec d = l.b - l.a;
    const double len = length(d);
    if (len == 0.0) return length(p - l.a);
    return std::abs(cross(d, p - l.a)) / len;
}

double wrapAngle(double a) {
    while (a > std::numbers::pi) a -= 2.0 * std::numbers::pi;
    while (a <= -std::numbers::pi) a += 2.0 * std::numbers::pi;
    return a;
}

// Sine of the angle between the lines (parallel) or cosine (perpendicular). A line without length has no direction: 0 for an offset row,
// whose copy may have collapsed at the input already; `noLength` for a parallel or perpendicular constraint, which such a line never meets.
double directionResidual(const Segment& l1, const Segment& l2, bool parallel, double noLength = 0.0) {
    const Vec u = l1.b - l1.a, v = l2.b - l2.a;
    const double n = length(u) * length(v);
    if (n == 0.0) return noLength;
    return parallel ? std::abs(cross(u, v)) / n : std::abs(dot(u, v)) / n;
}

// Counter-clockwise angle from the direction of l1 to the direction of l2, in (-pi, pi].
double angleBetween(const Segment& l1, const Segment& l2) {
    const Vec u = l1.b - l1.a, v = l2.b - l2.a;
    return std::atan2(cross(u, v), dot(u, v));
}

// Gap between the rims of two circles as planegcs measures it: circles outside each other (every centre outside the other circle)
// give the distance between the rims, which is negative when they cross; with a centre inside the other circle it is the room
// between the smaller circle and the bigger one's rim.
double rimGap(const Round& a, const Round& b) {
    const double d = length(a.center - b.center);
    if (d >= a.radius && d >= b.radius) return d - (a.radius + b.radius);
    const Round& big = a.radius >= b.radius ? a : b;
    const Round& small = a.radius >= b.radius ? b : a;
    return big.radius - (small.radius + d);
}

Vec vec(Vec2 v) { return {v.x, v.y}; }

// An ellipse, or the whole ellipse of an ellipse arc.
Ellipse ellipseAt(const Sketch& s, const std::string& id, const Constraint& c) {
    if (const Ellipse* e = s.ellipse(id)) return *e;
    if (const EllipseArc* e = s.ellipseArc(id)) return wholeEllipse(*e);
    throw SketchError("Constraint \"" + c.id + "\" refers to \"" + id + "\", which is no ellipse or ellipse arc of the sketch.");
}

const Arc& arcAt(const Sketch& s, const std::string& id, const Constraint& c) {
    const Arc* a = s.arc(id);
    if (!a) throw SketchError("Constraint \"" + c.id + "\" refers to \"" + id + "\", which is no arc of the sketch.");
    return *a;
}

// The centre of a circle, arc, ellipse or ellipse arc.
Vec centreAt(const Sketch& s, const std::string& id, const Constraint& c) {
    if (const Ellipse* e = s.ellipse(id)) return pointAt(s, e->center, c);
    if (const EllipseArc* e = s.ellipseArc(id)) return pointAt(s, e->center, c);
    return roundAt(s, id, c).center;
}

// Counter-clockwise sweep of an arc from its start to its end, in (0, 2 pi].
double sweepOf(const Sketch& s, const Arc& a, const Constraint& c) {
    const Vec m = pointAt(s, a.center, c), p = pointAt(s, a.start, c) - m, q = pointAt(s, a.end, c) - m;
    double sweep = std::atan2(q.y, q.x) - std::atan2(p.y, p.x);
    while (sweep <= 0.0) sweep += 2.0 * std::numbers::pi;
    while (sweep > 2.0 * std::numbers::pi) sweep -= 2.0 * std::numbers::pi;
    return sweep;
}

// The ends of a curve (start, then end) with their point ids and the direction of the curve there (either sense): a line, an arc, an
// ellipse arc, an open spline, a conic.
struct End {
    std::string point;
    Vec at, direction;
};

std::vector<End> endsOf(const Sketch& s, const std::string& id, const Constraint& c) {
    const auto perpendicular = [](Vec v) { return Vec{-v.y, v.x}; };
    if (const Line* l = s.line(id)) {
        const Vec a = pointAt(s, l->p1, c), b = pointAt(s, l->p2, c);
        return {{l->p1, a, b - a}, {l->p2, b, b - a}};
    }
    if (const Arc* a = s.arc(id)) {
        const Vec m = pointAt(s, a->center, c), p = pointAt(s, a->start, c), q = pointAt(s, a->end, c);
        return {{a->start, p, perpendicular(p - m)}, {a->end, q, perpendicular(q - m)}};
    }
    if (const EllipseArc* e = s.ellipseArc(id)) {
        const EllipseShape shape = ellipseShape(s, *e);
        const Vec p = pointAt(s, e->start, c), q = pointAt(s, e->end, c);
        const Vec2 dp = ellipseTangent(shape, ellipseParameter(shape, {p.x, p.y}));
        const Vec2 dq = ellipseTangent(shape, ellipseParameter(shape, {q.x, q.y}));
        return {{e->start, p, {dp.x, dp.y}}, {e->end, q, {dq.x, dq.y}}};
    }
    if (const Spline* sp = s.spline(id); sp && !sp->periodic) {
        const std::size_t n = sp->poles.size();
        const Vec p0 = pointAt(s, sp->poles[0], c), p1 = pointAt(s, sp->poles[1], c);
        const Vec q0 = pointAt(s, sp->poles[n - 2], c), q1 = pointAt(s, sp->poles[n - 1], c);
        return {{sp->poles[0], p0, p1 - p0}, {sp->poles[n - 1], q1, q1 - q0}};
    }
    if (const Conic* k = s.conic(id)) {
        const Vec a = pointAt(s, k->start, c), m = pointAt(s, k->apex, c), b = pointAt(s, k->end, c);
        return {{k->start, a, m - a}, {k->end, b, b - m}};
    }
    throw SketchError("Constraint \"" + c.id + "\" (tangent) refers to \"" + id + "\", which has no end where it could touch another curve.");
}

// The sine of the angle between the directions of two ends; 0 where one has no direction.
double endSine(const End& p, const End& q) {
    const double n = length(p.direction) * length(q.direction);
    return n > 0.0 ? std::abs(cross(p.direction, q.direction)) / n : 0.0;
}

// Residual of a tangency: in mm where the curves touch anywhere along their course (line and circle, two circles, line and
// ellipse), as the sine of the angle between the curves where they meet at end points (splines and conics).
double tangentResidual(const Sketch& s, const Constraint& c) {
    const std::string& a = ref(c, 0);
    const std::string& b = ref(c, 1);
    const bool roundA = s.circle(a) || s.arc(a), roundB = s.circle(b) || s.arc(b);
    if (s.isLine(a) && roundB) {
        const Round round = roundAt(s, b, c);
        return std::abs(distanceToLine(round.center, lineAt(s, a, c)) - round.radius);
    }
    if (roundA && roundB) {
        const Round p = roundAt(s, a, c), q = roundAt(s, b, c);
        const double d = length(p.center - q.center);
        return std::min(std::abs(d - (p.radius + q.radius)), std::abs(d - std::abs(p.radius - q.radius)));
    }
    if (s.isLine(a) && (s.ellipse(b) || s.ellipseArc(b))) {
        // The distance of the centre from the line equals the reach of the ellipse along the line's normal (an ellipse arc: its
        // whole ellipse, which also holds where the line ends at the arc and is tangent there).
        const Segment l = lineAt(s, a, c);
        const EllipseShape e = ellipseShape(s, ellipseAt(s, b, c));
        const Vec d = l.b - l.a;
        const double len = length(d);
        const Vec normal{-d.y / len, d.x / len};
        const double alongMajor = normal.x * e.major.x + normal.y * e.major.y;
        const double alongMinor = -normal.x * e.major.y + normal.y * e.major.x;
        return std::abs(distanceToLine(vec(e.center), l) - std::sqrt(e.a * e.a * alongMajor * alongMajor + e.b * e.b * alongMinor * alongMinor));
    }
    // Two curves that meet at end points: at the joint where the solver holds the tangent (detail::tangentJoint, sketch_system.hpp),
    // their directions must agree. Curves that meet at both ends (a D-shape of an arc and a spline) are smooth at that joint only; after
    // solving, both pairs of ends lie exactly together, so the nearest pair cannot tell them apart.
    const std::vector<End> ea = endsOf(s, a, c), eb = endsOf(s, b, c);
    if (const std::optional<detail::TangentJoint> joint = detail::tangentJoint(s, c)) {
        const auto at = [](const std::vector<End>& ends, const std::string& point) {
            return std::find_if(ends.begin(), ends.end(), [&](const End& e) { return e.point == point; });
        };
        const auto p = at(ea, joint->first), q = at(eb, joint->second);
        if (p != ea.end() && q != eb.end()) return endSine(*p, *q);
    }
    // No joint (a sketch the solver refuses as unsupported, measured for a report): the nearest pair of ends.
    double best = -1.0, residual = 0.0;
    for (const End& p : ea)
        for (const End& q : eb) {
            const double gap = length(p.at - q.at);
            if (best >= 0.0 && gap >= best) continue;
            best = gap;
            residual = endSine(p, q);
        }
    return residual;
}

// Residual of one equation of a mirror or pattern (mm; rad for the turn of a text).
double relationResidual(const Sketch& s, const RelationEquation& e) {
    const Constraint ctx{ownerId(s, e), ConstraintType::SymmetricCurves, {}, 0.0, true};
    switch (e.kind) {
    case RelationKind::MirrorPair: {
        const Segment axis = lineAt(s, e.axis, ctx);
        const Vec a = pointAt(s, e.a, ctx), b = pointAt(s, e.b, ctx);
        const Vec d = axis.b - axis.a;
        return std::max(distanceToLine(Vec{0.5 * (a.x + b.x), 0.5 * (a.y + b.y)}, axis), std::abs(dot(d, b - a)) / length(d));
    }
    case RelationKind::OnAxis: return distanceToLine(pointAt(s, e.a, ctx), lineAt(s, e.axis, ctx));
    case RelationKind::PatternPair: {
        const Vec a = pointAt(s, e.a, ctx), b = pointAt(s, e.b, ctx);
        Vec image{a.x + e.dx, a.y + e.dy};
        if (e.circular) {
            const Vec m = pointAt(s, e.center, ctx);
            const double cs = std::cos(e.angle), sn = std::sin(e.angle);
            image = {m.x + cs * (a.x - m.x) - sn * (a.y - m.y), m.y + sn * (a.x - m.x) + cs * (a.y - m.y)};
        }
        return length(b - image);
    }
    case RelationKind::AtCentre: return length(pointAt(s, e.a, ctx) - pointAt(s, e.center, ctx));
    case RelationKind::EqualRadius: return std::abs(roundAt(s, e.a, ctx).radius - roundAt(s, e.b, ctx).radius);
    case RelationKind::EqualMinor: return std::abs(ellipseShape(s, ellipseAt(s, e.a, ctx)).b - ellipseShape(s, ellipseAt(s, e.b, ctx)).b);
    case RelationKind::TextTurn: {
        const Text* ta = s.text(e.a);
        const Text* tb = s.text(e.b);
        if (!ta || !tb) throw SketchError("A relation of \"" + ctx.id + "\" refers to a text that does not exist.");
        const Vec u = pointAt(s, ta->direction, ctx) - pointAt(s, ta->anchor, ctx);
        const Vec v = pointAt(s, tb->direction, ctx) - pointAt(s, tb->anchor, ctx);
        return std::abs(wrapAngle(std::atan2(cross(u, v), dot(u, v)) - e.angle));
    }
    }
    return 0.0;
}

// Residual of an offset dimension: the largest of its rows (sketch_relations.hpp), in mm (directions as the sine of the angle).
double offsetResidual(const Sketch& s, const Constraint& c) {
    double worst = 0.0;
    for (const OffsetRow& row : planOffset(s, c)) {
        double r = 0.0;
        switch (row.kind) {
        case OffsetRowKind::Parallel: r = directionResidual(lineAt(s, row.source, c), lineAt(s, row.copy, c), true); break;
        case OffsetRowKind::LineDistance: r = std::abs(distanceToLine(pointAt(s, row.point, c), lineAt(s, row.source, c)) - c.value); break;
        case OffsetRowKind::Concentric: r = length(pointAt(s, row.point, c) - pointAt(s, row.sourcePoint, c)); break;
        case OffsetRowKind::RadiusDifference: {
            const double grow = roundAt(s, row.copy, c).radius - roundAt(s, row.source, c).radius;
            r = std::abs(grow - (row.inward ? -c.value : c.value));
            break;
        }
        case OffsetRowKind::LineNormal: {
            const Segment l = lineAt(s, row.source, c);
            const Vec d = l.b - l.a;
            r = std::abs(dot(d, pointAt(s, row.point, c) - pointAt(s, row.sourcePoint, c))) / length(d);
            break;
        }
        case OffsetRowKind::ArcNormal:
            r = distanceToLine(pointAt(s, row.point, c), {roundAt(s, row.source, c).center, pointAt(s, row.sourcePoint, c)});
            break;
        }
        worst = std::max(worst, r);
    }
    // Every pair measured itself too, since only one copy of a run of smooth joints carries the value row: a copy line at the value
    // from its source line at both ends, a copy circle or arc on the centre of its source with the radii the value apart.
    for (std::size_t n = 0; n + 1 < c.refs.size(); n += 2) {
        const std::string &source = c.refs[n], &copy = c.refs[n + 1];
        if (s.isLine(source)) {
            const Segment l = lineAt(s, source, c), k = lineAt(s, copy, c);
            worst = std::max({worst, std::abs(distanceToLine(k.a, l) - c.value), std::abs(distanceToLine(k.b, l) - c.value)});
        } else {
            const Round q = roundAt(s, source, c), k = roundAt(s, copy, c);
            worst = std::max({worst, length(k.center - q.center), std::abs(std::abs(k.radius - q.radius) - c.value)});
        }
    }
    return worst;
}

} // namespace

double measure(const Sketch& s, const Constraint& c) {
    switch (c.type) {
    case ConstraintType::Distance:
        if (c.refs.size() == 1) {
            const Segment l = lineAt(s, ref(c, 0), c);
            return length(l.b - l.a);
        }
        return length(pointAt(s, ref(c, 1), c) - pointAt(s, ref(c, 0), c));
    case ConstraintType::DistanceX: return pointAt(s, ref(c, 1), c).x - pointAt(s, ref(c, 0), c).x;
    case ConstraintType::DistanceY: return pointAt(s, ref(c, 1), c).y - pointAt(s, ref(c, 0), c).y;
    case ConstraintType::LineLineAngle: {
        // Between rays: undo the half turn a reversed ray adds to the angle of the directions.
        const double directions = angleBetween(lineAt(s, ref(c, 0), c), lineAt(s, ref(c, 1), c));
        return c.rays && c.reverse1 != c.reverse2 ? wrapAngle(directions - std::numbers::pi) : directions;
    }
    case ConstraintType::DistancePointLine: return distanceToLine(pointAt(s, ref(c, 0), c), lineAt(s, ref(c, 1), c));
    case ConstraintType::DistanceLineLine: {
        const Segment first = lineAt(s, ref(c, 0), c);
        return distanceToLine(first.a, lineAt(s, ref(c, 1), c));
    }
    case ConstraintType::DistancePointCircle: {
        const Round round = roundAt(s, ref(c, 1), c);
        return std::abs(length(pointAt(s, ref(c, 0), c) - round.center) - round.radius);
    }
    case ConstraintType::DistanceCircleLine: {
        const Round round = roundAt(s, ref(c, 0), c);
        return std::abs(distanceToLine(round.center, lineAt(s, ref(c, 1), c)) - round.radius);
    }
    case ConstraintType::DistanceCircleCircle: return rimGap(roundAt(s, ref(c, 0), c), roundAt(s, ref(c, 1), c));
    case ConstraintType::LineAngle: {
        const Segment l = lineAt(s, ref(c, 0), c);
        return std::atan2(l.b.y - l.a.y, l.b.x - l.a.x);
    }
    case ConstraintType::Radius: return roundAt(s, ref(c, 0), c).radius;
    // A diameter is twice the radius parameter (FreeCAD reports it the same way).
    case ConstraintType::Diameter: return 2.0 * roundAt(s, ref(c, 0), c).radius;
    case ConstraintType::ArcLength: {
        const Arc& a = arcAt(s, ref(c, 0), c);
        return a.radius * sweepOf(s, a, c);
    }
    case ConstraintType::MajorRadius: return ellipseShape(s, ellipseAt(s, ref(c, 0), c)).a;
    case ConstraintType::MinorRadius: return ellipseShape(s, ellipseAt(s, ref(c, 0), c)).b;
    default:
        throw SketchError("Constraint \"" + c.id + "\" (" + nameOf(c.type) + ") has no value to measure; only dimensions can be "
                          "reference dimensions.");
    }
}

ResidualReport checkConstraints(const Sketch& s) {
    ResidualReport report;
    const auto record = [&report](const std::string& key, double r) {
        report.residuals[key] = r;
        if (r > report.maxResidual || report.worst.empty()) {
            if (r >= report.maxResidual) {
                report.maxResidual = r;
                report.worst = key;
            }
        }
    };
    for (const Constraint& c : s.constraints) {
        if (!c.driving) continue;
        double r = 0.0;
        switch (c.type) {
        case ConstraintType::Coincident: r = length(pointAt(s, ref(c, 0), c) - pointAt(s, ref(c, 1), c)); break;
        case ConstraintType::Horizontal: {
            const Segment l = lineAt(s, ref(c, 0), c);
            r = std::abs(l.b.y - l.a.y);
            break;
        }
        case ConstraintType::Vertical: {
            const Segment l = lineAt(s, ref(c, 0), c);
            r = std::abs(l.b.x - l.a.x);
            break;
        }
        case ConstraintType::Parallel: r = directionResidual(lineAt(s, ref(c, 0), c), lineAt(s, ref(c, 1), c), true, 1.0); break;
        case ConstraintType::Perpendicular: r = directionResidual(lineAt(s, ref(c, 0), c), lineAt(s, ref(c, 1), c), false, 1.0); break;
        case ConstraintType::Tangent: r = tangentResidual(s, c); break;
        case ConstraintType::PointOnLine: r = distanceToLine(pointAt(s, ref(c, 0), c), lineAt(s, ref(c, 1), c)); break;
        case ConstraintType::PointOnCircle: {
            const Round round = roundAt(s, ref(c, 1), c);
            r = std::abs(length(pointAt(s, ref(c, 0), c) - round.center) - round.radius);
            break;
        }
        case ConstraintType::EqualLength: {
            const Segment a = lineAt(s, ref(c, 0), c), b = lineAt(s, ref(c, 1), c);
            r = std::abs(length(a.b - a.a) - length(b.b - b.a));
            break;
        }
        case ConstraintType::EqualRadius: r = std::abs(roundAt(s, ref(c, 0), c).radius - roundAt(s, ref(c, 1), c).radius); break;
        // A fixing holds the position the sketch had before solving; the solved sketch alone cannot tell it.
        case ConstraintType::Fix: continue;
        case ConstraintType::LineAngle:
        case ConstraintType::LineLineAngle: r = std::abs(wrapAngle(measure(s, c) - c.value)); break;
        case ConstraintType::DistanceX:
        case ConstraintType::DistanceY:
        case ConstraintType::Distance:
        case ConstraintType::DistancePointLine:
        case ConstraintType::DistanceLineLine:
        case ConstraintType::DistancePointCircle:
        case ConstraintType::DistanceCircleLine:
        case ConstraintType::DistanceCircleCircle:
        case ConstraintType::Radius:
        case ConstraintType::Diameter:
        case ConstraintType::ArcLength:
        case ConstraintType::MajorRadius:
        case ConstraintType::MinorRadius: r = std::abs(measure(s, c) - c.value); break;
        case ConstraintType::Midpoint: {
            const Segment l = lineAt(s, ref(c, 1), c);
            const Vec p = pointAt(s, ref(c, 0), c);
            r = length(Vec{p.x - 0.5 * (l.a.x + l.b.x), p.y - 0.5 * (l.a.y + l.b.y)});
            break;
        }
        case ConstraintType::MidpointArc: {
            // The distance from the middle of the arc itself: on the perpendicular bisector of the chord and on the circle is also
            // the opposite point of the circle, which this tells apart.
            const Arc& a = arcAt(s, ref(c, 1), c);
            const Vec p = pointAt(s, ref(c, 0), c), m = pointAt(s, a.center, c), start = pointAt(s, a.start, c);
            const double middle = std::atan2(start.y - m.y, start.x - m.x) + 0.5 * sweepOf(s, a, c);
            r = length(Vec{p.x - (m.x + a.radius * std::cos(middle)), p.y - (m.y + a.radius * std::sin(middle))});
            break;
        }
        case ConstraintType::Concentric: r = length(centreAt(s, ref(c, 0), c) - centreAt(s, ref(c, 1), c)); break;
        case ConstraintType::Collinear: {
            const Segment a = lineAt(s, ref(c, 0), c), b = lineAt(s, ref(c, 1), c);
            r = std::max(distanceToLine(b.a, a), distanceToLine(b.b, a));
            break;
        }
        case ConstraintType::Symmetric: {
            const Segment axis = lineAt(s, ref(c, 2), c);
            const Vec p = pointAt(s, ref(c, 0), c), q = pointAt(s, ref(c, 1), c);
            const Vec d = axis.b - axis.a;
            r = std::max(distanceToLine(Vec{0.5 * (p.x + q.x), 0.5 * (p.y + q.y)}, axis), std::abs(dot(d, q - p)) / length(d));
            break;
        }
        case ConstraintType::SymmetricPoint: {
            // Also covers the degenerate forms (the same point twice, a point that is the centre).
            const Vec p = pointAt(s, ref(c, 0), c), q = pointAt(s, ref(c, 1), c), m = pointAt(s, ref(c, 2), c);
            r = length(Vec{p.x + q.x - 2.0 * m.x, p.y + q.y - 2.0 * m.y});
            break;
        }
        // A mirror is checked through its equations, below.
        case ConstraintType::SymmetricCurves: continue;
        case ConstraintType::PointOnArc: {
            const Arc& a = arcAt(s, ref(c, 1), c);
            r = std::abs(length(pointAt(s, ref(c, 0), c) - pointAt(s, a.center, c)) - a.radius);
            break;
        }
        case ConstraintType::PointOnEllipse: {
            const Vec p = pointAt(s, ref(c, 0), c);
            r = std::abs(ellipseResidual(ellipseShape(s, ellipseAt(s, ref(c, 1), c)), {p.x, p.y}));
            break;
        }
        case ConstraintType::PointOnSpline: {
            const Vec p = pointAt(s, ref(c, 0), c);
            if (const Spline* sp = s.spline(ref(c, 1))) r = distanceToCurve(splineShape(s, *sp), {p.x, p.y});
            else if (const Conic* k = s.conic(ref(c, 1))) r = distanceToCurve(conicShape(s, *k), {p.x, p.y});
            else throw SketchError("Constraint \"" + c.id + "\" refers to \"" + ref(c, 1) + "\", which is no spline or conic of the sketch.");
            break;
        }
        case ConstraintType::EqualArc: r = std::abs(roundAt(s, ref(c, 0), c).radius - roundAt(s, ref(c, 1), c).radius); break;
        case ConstraintType::EqualEllipse: {
            const EllipseShape a = ellipseShape(s, ellipseAt(s, ref(c, 0), c)), b = ellipseShape(s, ellipseAt(s, ref(c, 1), c));
            r = std::max(std::abs(a.a - b.a), std::abs(a.b - b.b));
            break;
        }
        case ConstraintType::Offset: r = offsetResidual(s, c); break;
        // The tangent and the curvature at the joint (curvature_constraint.hpp); a polygon's corners on its circle and its
        // sides equally long.
        case ConstraintType::Curvature: r = detail::curvatureResidual(s, c); break;
        case ConstraintType::Polygon: {
            const Round k = roundAt(s, ref(c, 0), c);
            const Segment first = lineAt(s, ref(c, 1), c);
            for (std::size_t i = 1; i < c.refs.size(); ++i) {
                const Segment side = lineAt(s, c.refs[i], c);
                r = std::max({r, std::abs(length(side.a - k.center) - k.radius), std::abs(length(side.b - side.a) - length(first.b - first.a))});
            }
            break;
        }
        }
        record(c.id, r);
    }
    // Mirrors and patterns: the largest residual of their equations, under the id of the constraint or pattern.
    std::map<std::string, double> relations;
    for (const RelationEquation& e : planRelations(s).equations) {
        double& worst = relations[ownerId(s, e)];
        worst = std::max(worst, relationResidual(s, e));
    }
    for (const auto& [id, r] : relations) record(id, r);
    // Fixed curves (projected) are constants the solver never touches: their shape is no equation of the sketch.
    for (const Arc& a : s.arcs) {
        if (a.fixed) continue;
        const Constraint ctx{"arc " + a.id, ConstraintType::Radius, {a.id}, 0.0, true};
        const Vec center = pointAt(s, a.center, ctx);
        const double r = std::max(std::abs(length(pointAt(s, a.start, ctx) - center) - a.radius),
                                  std::abs(length(pointAt(s, a.end, ctx) - center) - a.radius));
        record("arc " + a.id, r);
    }
    // The internal equations of the curves: the minor axis end at right angles to the major axis (counter-clockwise), the fit
    // points on their spline at their knots, the natural ends of a fit point spline, the advance of a text.
    for (const Ellipse& e : s.ellipses) {
        if (e.fixed) continue;
        const Constraint ctx{"ellipse " + e.id, ConstraintType::MinorRadius, {e.id}, 0.0, true};
        const EllipseShape shape = ellipseShape(s, e);
        const Vec minor = pointAt(s, e.minorEnd, ctx) - vec(shape.center);
        record("ellipse " + e.id, length(Vec{minor.x + shape.b * shape.major.y, minor.y - shape.b * shape.major.x}));
    }
    for (const EllipseArc& e : s.ellipseArcs) {
        if (e.fixed) continue;
        const Constraint ctx{"ellipse arc " + e.id, ConstraintType::MinorRadius, {e.id}, 0.0, true};
        const EllipseShape shape = ellipseShape(s, e);
        const Vec minor = pointAt(s, e.minorEnd, ctx) - vec(shape.center);
        const Vec p = pointAt(s, e.start, ctx), q = pointAt(s, e.end, ctx);
        record("ellipse arc " + e.id, std::max({length(Vec{minor.x + shape.b * shape.major.y, minor.y - shape.b * shape.major.x}),
                                                std::abs(ellipseResidual(shape, {p.x, p.y})), std::abs(ellipseResidual(shape, {q.x, q.y}))}));
    }
    for (const Spline& sp : s.splines) {
        if (!sp.isFit()) continue;
        const Constraint ctx{"spline " + sp.id, ConstraintType::PointOnSpline, {sp.id}, 0.0, true};
        const SplineShape shape = splineShape(s, sp);
        double r = 0.0;
        for (const SplineFit& f : sp.fit) {
            const Vec2 v = shape.value(sp.knots[f.knot]);
            r = std::max(r, length(pointAt(s, f.point, ctx) - Vec{v.x, v.y}));
        }
        if (!sp.periodic)
            for (const bool atStart : {true, false}) {
                if (atStart ? sp.freeStart : sp.freeEnd) continue;
                const std::array<double, 3> f = naturalEndFactors(sp, atStart);
                const std::size_t first = atStart ? 0 : sp.poles.size() - 3;
                Vec sum{0.0, 0.0};
                for (std::size_t j = 0; j < 3; ++j) {
                    const Vec p = pointAt(s, sp.poles[first + j], ctx);
                    sum = {sum.x + f[j] * p.x, sum.y + f[j] * p.y};
                }
                // Divided by the largest factor (1 / the shortest span), so the residual is in mm.
                r = std::max(r, length(sum) / std::max(std::abs(f[0]), std::abs(f[2])));
            }
        record("spline " + sp.id, r);
    }
    for (const Text& t : s.texts) {
        const Constraint ctx{"text " + t.id, ConstraintType::Distance, {t.anchor, t.direction}, t.advance, true};
        record("text " + t.id, std::abs(length(pointAt(s, t.direction, ctx) - pointAt(s, t.anchor, ctx)) - t.advance));
    }
    return report;
}

} // namespace hc::sketch
