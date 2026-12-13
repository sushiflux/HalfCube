#include "sketch/sketch_freedom.hpp"

#include "sketch/sketch_check.hpp"
#include "sketch/sketch_curves.hpp"
#include "sketch/sketch_relations.hpp"
#include "sketch/sketch_solver.hpp"
#include "sketch/sketch_system.hpp"

#include <Eigen/Core>
#include <Eigen/SVD>

#include <algorithm>
#include <cmath>
#include <map>
#include <numbers>
#include <set>
#include <unordered_map>

namespace hc::sketch {

namespace {

using Vec = Eigen::Vector2d;
using Mat = Eigen::MatrixXd;
using Row = Eigen::RowVectorXd;

// Larger shapes than this (parameters in one connected shape) are not analysed: the SVD would cost more than a drag step.
constexpr int kMaxParameters = 360;
// Singular values and projections below this count as zero. The Jacobian comes from central differences with a step of
// 1e-6 mm, whose error is far below it.
constexpr double kZero = 1e-7;
// A motion of an element smaller than this (per unit of motion of the shape's null space) is no freedom.
constexpr double kFree = 1e-6;
constexpr double kStep = 1e-6;

double cross2(const Vec& a, const Vec& b) { return a.x() * b.y() - a.y() * b.x(); }

double wrapAngle(double a) {
    while (a > std::numbers::pi) a -= 2.0 * std::numbers::pi;
    while (a <= -std::numbers::pi) a += 2.0 * std::numbers::pi;
    return a;
}

// A mutable copy of the solved sketch with lookups by id; the parameters are perturbed through the stored pointers.
struct Geo {
    Sketch s;
    std::unordered_map<std::string, Point*> points;
    std::unordered_map<std::string, const Line*> lines;
    std::unordered_map<std::string, Circle*> circles;
    std::unordered_map<std::string, const Arc*> arcs;
    std::unordered_map<std::string, const Ellipse*> ellipses;
    std::unordered_map<std::string, const EllipseArc*> ellipseArcs;

    explicit Geo(const Sketch& in) : s(in) {
        for (Point& p : s.points) points[p.id] = &p;
        for (const Line& l : s.lines) lines[l.id] = &l;
        for (Circle& c : s.circles) circles[c.id] = &c;
        for (const Arc& a : s.arcs) arcs[a.id] = &a;
        for (const Ellipse& e : s.ellipses) ellipses[e.id] = &e;
        for (const EllipseArc& e : s.ellipseArcs) ellipseArcs[e.id] = &e;
        refreshArcs();
    }
    Geo(const Geo&) = delete;
    Geo& operator=(const Geo&) = delete;

    // An arc stores a radius that the constraints read (measure, roundAt); it is |start - centre| of the points, which the
    // analysis moves, so it is brought up to date before every evaluation.
    void refreshArcs() {
        for (Arc& a : s.arcs) a.radius = (pt(a.start) - pt(a.center)).norm();
    }

    Vec pt(const std::string& id) const {
        if (id == kOrigin) return {0.0, 0.0};
        const auto it = points.find(id);
        if (it == points.end()) throw SketchError("freedom: no point " + id);
        return {it->second->x, it->second->y};
    }
    struct Seg {
        Vec a, b;
    };
    Seg ln(const std::string& id) const {
        if (id == kAxisU) return {{0.0, 0.0}, {1.0, 0.0}};
        if (id == kAxisV) return {{0.0, 0.0}, {0.0, 1.0}};
        const auto it = lines.find(id);
        if (it == lines.end()) throw SketchError("freedom: no line " + id);
        return {pt(it->second->p1), pt(it->second->p2)};
    }
    struct Rnd {
        Vec c;
        double r;
    };
    // A circle, or an arc as the circle it lies on (its radius is the distance of its start from its centre).
    Rnd rd(const std::string& id) const {
        if (const auto it = circles.find(id); it != circles.end()) return {pt(it->second->center), it->second->radius};
        if (const auto it = arcs.find(id); it != arcs.end()) {
            const Vec c = pt(it->second->center);
            return {c, (pt(it->second->start) - c).norm()};
        }
        throw SketchError("freedom: no circle " + id);
    }
    bool isRound(const std::string& id) const { return circles.count(id) > 0 || arcs.count(id) > 0; }
    bool isElliptic(const std::string& id) const { return ellipses.count(id) > 0 || ellipseArcs.count(id) > 0; }
    // An ellipse, or an elliptical arc as the whole ellipse it is cut from.
    EllipseShape ellipse(const std::string& id) const {
        if (const auto it = ellipses.find(id); it != ellipses.end()) return ellipseShape(s, *it->second);
        if (const auto it = ellipseArcs.find(id); it != ellipseArcs.end()) return ellipseShape(s, *it->second);
        throw SketchError("freedom: no ellipse " + id);
    }
    // The centre of a circle, arc, ellipse or elliptical arc.
    Vec centre(const std::string& id) const {
        if (const auto it = ellipses.find(id); it != ellipses.end()) return pt(it->second->center);
        if (const auto it = ellipseArcs.find(id); it != ellipseArcs.end()) return pt(it->second->center);
        return rd(id).c;
    }
};

double lengthOf(const Vec& v) { return v.norm(); }

// Where two curves end at one point (tangentJoint), the solver does not use the distance form but the angle between the two directions at
// that point, locked at 0 or pi: the distance form has a double root there, which a linearisation cannot see (its gradient is zero). So
// the analysis takes the same row: the sine of the angle between the directions at the joint.
using Joints = std::map<std::string, detail::TangentJoint>;

// The direction of a line, or of an arc or elliptical arc at one of its points (at a right angle to the radius, along the ellipse).
Vec directionAt(const Geo& g, const std::string& id, const std::string& pointId) {
    if (g.lines.count(id) || id == kAxisU || id == kAxisV) {
        const auto l = g.ln(id);
        return l.b - l.a;
    }
    if (g.arcs.count(id)) {
        const Vec r = g.pt(pointId) - g.centre(id);
        return Vec(-r.y(), r.x());
    }
    if (g.ellipseArcs.count(id)) {
        const EllipseShape e = g.ellipse(id);
        const Vec p = g.pt(pointId);
        const Vec2 t = ellipseTangent(e, ellipseParameter(e, {p.x(), p.y()}));
        return Vec(t.x, t.y);
    }
    throw SketchError("freedom: no direction on " + id);
}

// The signed residuals of one driving constraint at the geometry g (anchor: the solved geometry, where a fixing holds).
// Zero where the constraint holds; what matters is how they change when the parameters move.
void residualsOf(const Geo& g, const Geo& anchor, const Joints& joints, const Constraint& c, std::vector<double>& out) {
    const auto ref = [&](std::size_t i) -> const std::string& {
        if (c.refs.size() <= i) throw SketchError("freedom: too few references");
        return c.refs[i];
    };
    const auto unitDot = [](const Vec& u, const Vec& v) { return u.dot(v) / (u.norm() * v.norm()); };
    switch (c.type) {
    case ConstraintType::Coincident: {
        const Vec d = g.pt(ref(0)) - g.pt(ref(1));
        out.push_back(d.x());
        out.push_back(d.y());
        return;
    }
    case ConstraintType::Horizontal: {
        const auto l = g.ln(ref(0));
        out.push_back(l.b.y() - l.a.y());
        return;
    }
    case ConstraintType::Vertical: {
        const auto l = g.ln(ref(0));
        out.push_back(l.b.x() - l.a.x());
        return;
    }
    case ConstraintType::Parallel: {
        const auto a = g.ln(ref(0)), b = g.ln(ref(1));
        const Vec u = a.b - a.a, v = b.b - b.a;
        out.push_back(cross2(u, v) / (u.norm() * v.norm()));
        return;
    }
    case ConstraintType::Perpendicular: {
        const auto a = g.ln(ref(0)), b = g.ln(ref(1));
        out.push_back(unitDot(a.b - a.a, b.b - b.a));
        return;
    }
    case ConstraintType::Tangent: {
        if (const auto joint = joints.find(c.id); joint != joints.end()) {
            const Vec u = directionAt(g, ref(0), joint->second.first), v = directionAt(g, ref(1), joint->second.second);
            out.push_back(cross2(u, v) / (u.norm() * v.norm()));
            return;
        }
        if (g.isRound(ref(0))) {
            // Two circles or arcs (as their circles): touching outside or inside, whichever they do at the solved geometry.
            const auto a = g.rd(ref(0)), b = g.rd(ref(1));
            const double d = (a.c - b.c).norm();
            const double outside = d - (a.r + b.r), inside = d - std::abs(a.r - b.r);
            const auto wasA = anchor.rd(ref(0)), wasB = anchor.rd(ref(1));
            const double wasD = (wasA.c - wasB.c).norm();
            out.push_back(std::abs(wasD - (wasA.r + wasB.r)) <= std::abs(wasD - std::abs(wasA.r - wasB.r)) ? outside : inside);
            return;
        }
        const auto l = g.ln(ref(0));
        const Vec d = l.b - l.a;
        if (g.isElliptic(ref(1))) {
            // A line and an ellipse: the centre's distance from the line equals the reach of the ellipse along the line's normal.
            const EllipseShape e = g.ellipse(ref(1));
            const Vec major(e.major.x, e.major.y), normal(-d.y() / d.norm(), d.x() / d.norm());
            const double alongMajor = normal.dot(major), alongMinor = normal.x() * -major.y() + normal.y() * major.x();
            out.push_back(std::abs(cross2(d, Vec(e.center.x, e.center.y) - l.a)) / d.norm() -
                          std::sqrt(e.a * e.a * alongMajor * alongMajor + e.b * e.b * alongMinor * alongMinor));
            return;
        }
        const auto r = g.rd(ref(1));
        out.push_back(std::abs(cross2(d, r.c - l.a)) / d.norm() - r.r);
        return;
    }
    case ConstraintType::PointOnLine: {
        const auto l = g.ln(ref(1));
        const Vec d = l.b - l.a;
        out.push_back(cross2(d, g.pt(ref(0)) - l.a) / d.norm());
        return;
    }
    case ConstraintType::PointOnCircle:
    case ConstraintType::PointOnArc: {
        const auto r = g.rd(ref(1));
        out.push_back((g.pt(ref(0)) - r.c).norm() - r.r);
        return;
    }
    case ConstraintType::PointOnEllipse: {
        const Vec p = g.pt(ref(0));
        out.push_back(ellipseResidual(g.ellipse(ref(1)), {p.x(), p.y()}));
        return;
    }
    case ConstraintType::EqualLength: {
        const auto a = g.ln(ref(0)), b = g.ln(ref(1));
        out.push_back(lengthOf(a.b - a.a) - lengthOf(b.b - b.a));
        return;
    }
    case ConstraintType::EqualRadius:
    case ConstraintType::EqualArc: out.push_back(g.rd(ref(0)).r - g.rd(ref(1)).r); return;
    case ConstraintType::EqualEllipse: {
        const EllipseShape a = g.ellipse(ref(0)), b = g.ellipse(ref(1));
        out.push_back(a.a - b.a);
        out.push_back(a.b - b.b);
        return;
    }
    case ConstraintType::Fix: {
        const std::string& id = ref(0);
        if (g.points.count(id)) {
            const Vec d = g.pt(id) - anchor.pt(id);
            out.push_back(d.x());
            out.push_back(d.y());
        } else if (g.lines.count(id)) {
            const auto now = g.ln(id), was = anchor.ln(id);
            const Vec da = now.a - was.a, db = now.b - was.b;
            for (const Vec* d : {&da, &db}) {
                out.push_back(d->x());
                out.push_back(d->y());
            }
        } else if (g.circles.count(id)) {
            const auto now = g.rd(id), was = anchor.rd(id);
            out.push_back((now.c - was.c).x());
            out.push_back((now.c - was.c).y());
            out.push_back(now.r - was.r);
        } else {
            // An arc, an ellipse or an elliptical arc: every point that describes it holds.
            std::vector<std::string> held;
            if (const auto a = g.arcs.find(id); a != g.arcs.end()) held = {a->second->center, a->second->start, a->second->end};
            else if (const auto e = g.ellipses.find(id); e != g.ellipses.end()) held = {e->second->center, e->second->majorEnd, e->second->minorEnd};
            else if (const auto u = g.ellipseArcs.find(id); u != g.ellipseArcs.end())
                held = {u->second->center, u->second->majorEnd, u->second->minorEnd, u->second->start, u->second->end};
            else throw SketchError("freedom: fix of an element that is not analysed: " + id);
            for (const std::string& pid : held) {
                const Vec d = g.pt(pid) - anchor.pt(pid);
                out.push_back(d.x());
                out.push_back(d.y());
            }
        }
        return;
    }
    case ConstraintType::LineAngle:
    case ConstraintType::LineLineAngle: out.push_back(wrapAngle(measure(g.s, c) - c.value)); return;
    case ConstraintType::Distance:
    case ConstraintType::DistanceX:
    case ConstraintType::DistanceY:
    case ConstraintType::Radius:
    case ConstraintType::Diameter:
    case ConstraintType::DistancePointLine:
    case ConstraintType::DistanceLineLine:
    case ConstraintType::DistancePointCircle:
    case ConstraintType::DistanceCircleLine:
    case ConstraintType::DistanceCircleCircle:
    case ConstraintType::ArcLength:
    case ConstraintType::MajorRadius:
    case ConstraintType::MinorRadius: out.push_back(measure(g.s, c) - c.value); return;
    case ConstraintType::MidpointArc: {
        // The point is the middle of the arc itself (on its circle, halfway along its sweep).
        const Arc& a = *g.arcs.at(ref(1));
        const Vec m = g.pt(a.center), start = g.pt(a.start), end = g.pt(a.end), p = g.pt(ref(0));
        double sweep = std::atan2((end - m).y(), (end - m).x()) - std::atan2((start - m).y(), (start - m).x());
        while (sweep <= 0.0) sweep += 2.0 * std::numbers::pi;
        const double middle = std::atan2((start - m).y(), (start - m).x()) + 0.5 * sweep;
        const double radius = (start - m).norm();
        out.push_back(p.x() - (m.x() + radius * std::cos(middle)));
        out.push_back(p.y() - (m.y() + radius * std::sin(middle)));
        return;
    }
    case ConstraintType::Midpoint: {
        const auto l = g.ln(ref(1));
        const Vec d = g.pt(ref(0)) - 0.5 * (l.a + l.b);
        out.push_back(d.x());
        out.push_back(d.y());
        return;
    }
    case ConstraintType::Concentric: {
        const Vec d = g.centre(ref(0)) - g.centre(ref(1));
        out.push_back(d.x());
        out.push_back(d.y());
        return;
    }
    case ConstraintType::Collinear: {
        // The points of the second line that are no end points of the first lie on the first (as the solver maps it).
        const auto ends = [&](const std::string& id) -> std::vector<std::string> {
            if (id == kAxisU || id == kAxisV) return {std::string(kOrigin), id + "#end"};
            const Line* l = g.lines.at(id);
            return {l->p1, l->p2};
        };
        const auto first = g.ln(ref(0)), second = g.ln(ref(1));
        const std::vector<std::string> e1 = ends(ref(0)), e2 = ends(ref(1));
        const Vec d = first.b - first.a;
        for (std::size_t k = 0; k < 2; ++k) {
            if (std::find(e1.begin(), e1.end(), e2[k]) != e1.end()) continue;
            out.push_back(cross2(d, (k == 0 ? second.a : second.b) - first.a) / d.norm());
        }
        return;
    }
    case ConstraintType::Symmetric: {
        const auto axis = g.ln(ref(2));
        const Vec d = axis.b - axis.a;
        const Vec p1 = g.pt(ref(0)), p2 = g.pt(ref(1));
        if (ref(0) == ref(1)) {
            out.push_back(cross2(d, p1 - axis.a) / d.norm());
            return;
        }
        out.push_back(cross2(d, 0.5 * (p1 + p2) - axis.a) / d.norm());
        out.push_back(d.dot(p2 - p1) / d.norm());
        return;
    }
    case ConstraintType::SymmetricPoint: {
        const Vec p1 = g.pt(ref(0)), p2 = g.pt(ref(1)), m = g.pt(ref(2));
        const Vec d = ref(0) == ref(1) ? Vec(p1 - m) : (ref(2) == ref(0) || ref(2) == ref(1)) ? Vec(p1 - p2) : Vec(p1 + p2 - 2.0 * m);
        out.push_back(d.x());
        out.push_back(d.y());
        return;
    }
    // Mirrors are evaluated through their relation equations (relationResiduals); splines and conics end at the throw below (sketches
    // with them are not analysed). Arcs, ellipses and elliptical arcs are: their points are the parameters.
    case ConstraintType::SymmetricCurves:
    case ConstraintType::PointOnSpline:
    // A curvature constraint always joins at least one curve beyond lines (two lines are refused), so a sketch with one is
    // never analysed.
    case ConstraintType::Curvature: break;
    case ConstraintType::Polygon: {
        // The rows of the solver: every corner (the start of each side) on the circle, every side as long as the next.
        const auto k = g.rd(ref(0));
        const std::size_t n = c.refs.size() - 1;
        for (std::size_t i = 1; i <= n; ++i) out.push_back((g.ln(ref(i)).a - k.c).norm() - k.r);
        for (std::size_t i = 1; i < n; ++i) {
            const auto a = g.ln(ref(i)), b = g.ln(ref(i + 1));
            out.push_back(lengthOf(a.b - a.a) - lengthOf(b.b - b.a));
        }
        return;
    }
    case ConstraintType::Offset:
        // The rows of the solver (sketch_relations.hpp), planned at the solved geometry: lines and circles only here (a sketch
        // with arcs is not analysed).
        for (const OffsetRow& row : planOffset(anchor.s, c)) {
            switch (row.kind) {
            case OffsetRowKind::Parallel: {
                const auto a = g.ln(row.source), b = g.ln(row.copy);
                const Vec u = a.b - a.a, v = b.b - b.a;
                out.push_back(cross2(u, v) / (u.norm() * v.norm()));
                break;
            }
            case OffsetRowKind::LineDistance: {
                const auto l = g.ln(row.source);
                const Vec d = l.b - l.a;
                out.push_back(std::abs(cross2(d, g.pt(row.point) - l.a)) / d.norm() - c.value);
                break;
            }
            case OffsetRowKind::Concentric: {
                const Vec d = g.pt(row.point) - g.pt(row.sourcePoint);
                out.push_back(d.x());
                out.push_back(d.y());
                break;
            }
            case OffsetRowKind::RadiusDifference:
                out.push_back(g.rd(row.copy).r - g.rd(row.source).r - (row.inward ? -c.value : c.value));
                break;
            case OffsetRowKind::LineNormal: {
                const auto l = g.ln(row.source);
                const Vec d = l.b - l.a;
                out.push_back(d.dot(g.pt(row.point) - g.pt(row.sourcePoint)) / d.norm());
                break;
            }
            case OffsetRowKind::ArcNormal: throw SketchError("freedom: arcs are not analysed");
            }
        }
        return;
    }
    throw SketchError("freedom: unknown constraint type");
}

// The signed residuals of one equation of a mirror or pattern (sketch_relations.hpp), for points, lines and circles.
void relationResiduals(const Geo& g, const RelationEquation& e, std::vector<double>& out) {
    switch (e.kind) {
    case RelationKind::MirrorPair: {
        const auto axis = g.ln(e.axis);
        const Vec d = axis.b - axis.a;
        const Vec a = g.pt(e.a), b = g.pt(e.b);
        out.push_back(cross2(d, 0.5 * (a + b) - axis.a) / d.norm());
        out.push_back(d.dot(b - a) / d.norm());
        return;
    }
    case RelationKind::OnAxis: {
        const auto axis = g.ln(e.axis);
        const Vec d = axis.b - axis.a;
        out.push_back(cross2(d, g.pt(e.a) - axis.a) / d.norm());
        return;
    }
    case RelationKind::PatternPair: {
        const Vec a = g.pt(e.a), b = g.pt(e.b);
        Vec image = a + Vec(e.dx, e.dy);
        if (e.circular) {
            const Vec c = g.pt(e.center);
            const double cs = std::cos(e.angle), sn = std::sin(e.angle);
            image = c + Vec(cs * (a.x() - c.x()) - sn * (a.y() - c.y()), sn * (a.x() - c.x()) + cs * (a.y() - c.y()));
        }
        out.push_back(b.x() - image.x());
        out.push_back(b.y() - image.y());
        return;
    }
    case RelationKind::AtCentre: {
        const Vec d = g.pt(e.a) - g.pt(e.center);
        out.push_back(d.x());
        out.push_back(d.y());
        return;
    }
    case RelationKind::EqualRadius: out.push_back(g.rd(e.a).r - g.rd(e.b).r); return;
    case RelationKind::EqualMinor: out.push_back(g.ellipse(e.a).b - g.ellipse(e.b).b); return;
    case RelationKind::TextTurn: break;
    }
    throw SketchError("freedom: relation of curves that are not analysed");
}

// Union-find over element ids.
struct Groups {
    std::map<std::string, std::string> parent;
    const std::string& find(const std::string& id) {
        auto it = parent.find(id);
        if (it == parent.end()) it = parent.emplace(id, id).first;
        if (it->second == id) return it->first;
        const std::string root = find(it->second);
        parent[id] = root;
        return parent[id];
    }
    void join(const std::string& a, const std::string& b) {
        const std::string ra = find(a), rb = find(b);
        if (ra != rb) parent[ra] = rb;
    }
};

struct Param {
    double* value;
    std::string element;  // point id or circle id
    char axis;            // 'x', 'y', 'r'
};

int rankOf(const Mat& m) {
    if (m.cols() == 0 || m.rows() == 0) return 0;
    Eigen::JacobiSVD<Mat> svd(m);
    const auto& sv = svd.singularValues();
    const double top = sv.size() > 0 ? sv(0) : 0.0;
    int rank = 0;
    for (int i = 0; i < sv.size(); ++i)
        if (sv(i) > kZero * std::max(1.0, top)) ++rank;
    return rank;
}

// Orthonormal basis of the column space (columns of U above the threshold).
Mat columnBasis(const Mat& m) {
    if (m.cols() == 0 || m.rows() == 0) return Mat(m.rows(), 0);
    Eigen::JacobiSVD<Mat> svd(m, Eigen::ComputeThinU);
    const auto& sv = svd.singularValues();
    const double top = sv.size() > 0 ? sv(0) : 0.0;
    int rank = 0;
    for (int i = 0; i < sv.size(); ++i)
        if (sv(i) > kZero * std::max(1.0, top)) ++rank;
    return svd.matrixU().leftCols(rank);
}

// Orthonormal basis of the null space of m (n columns).
Mat nullBasis(const Mat& m, int n) {
    if (m.rows() == 0) return Mat::Identity(n, n);
    Eigen::JacobiSVD<Mat> svd(m, Eigen::ComputeFullV);
    const auto& sv = svd.singularValues();
    const double top = sv.size() > 0 ? sv(0) : 0.0;
    int rank = 0;
    for (int i = 0; i < sv.size(); ++i)
        if (sv(i) > kZero * std::max(1.0, top)) ++rank;
    return svd.matrixV().rightCols(n - rank);
}

// Rows that point the same way (up to sign) belong together.
bool parallelRows(const Row& a, const Row& b) {
    const double na = a.norm(), nb = b.norm();
    return na > 0.0 && nb > 0.0 && std::abs(a.dot(b)) / (na * nb) > 1.0 - 1e-9;
}

struct Component {
    std::vector<std::string> points, lines, circles, arcs, ellipses, ellipseArcs;  // sketch order
    std::vector<std::size_t> constraints;
    std::vector<std::size_t> relations;  // pattern equations of the plan (mirrors are evaluated with their constraint)
};

std::string classify(const Geo& g, const Component& c) {
    const bool onlyLinesAndCircles = c.arcs.empty() && c.ellipses.empty() && c.ellipseArcs.empty();
    if (c.lines.empty() && c.circles.empty() && onlyLinesAndCircles && c.points.size() == 1) return "point";
    if (c.lines.size() == 1 && c.circles.empty() && onlyLinesAndCircles) return "line";
    if (c.lines.empty() && c.circles.size() == 1 && onlyLinesAndCircles) return "circle";
    if (c.lines.empty() && c.circles.empty() && c.arcs.size() == 1 && c.ellipses.empty() && c.ellipseArcs.empty()) return "arc";
    if (c.lines.empty() && c.circles.empty() && c.arcs.empty() && c.ellipses.size() + c.ellipseArcs.size() == 1) return "ellipse";
    if (c.lines.size() == 4 && c.circles.empty() && onlyLinesAndCircles && c.points.size() == 4) {
        // A closed loop of four lines whose neighbours are square.
        std::map<std::string, std::vector<std::string>> at;  // point -> lines
        for (const std::string& id : c.lines) {
            const Line* l = g.lines.at(id);
            at[l->p1].push_back(id);
            at[l->p2].push_back(id);
        }
        for (const auto& [p, ids] : at) {
            if (ids.size() != 2) return "shape";
            const auto a = g.ln(ids[0]), b = g.ln(ids[1]);
            const Vec u = a.b - a.a, v = b.b - b.a;
            if (u.norm() == 0.0 || v.norm() == 0.0 || std::abs(u.dot(v)) / (u.norm() * v.norm()) > 1e-6) return "shape";
        }
        return "rectangle";
    }
    return "shape";
}

// What the curves of a shape say about themselves, as numbers that move when the shape moves: the radius, the extent along the curve and
// the place on the curve of an arc, the two radii and the turn of an ellipse and, for an elliptical arc, the extent and the place on its
// ellipse. Each is measured in mm (an angle times a length that fits it), so a free motion that changes it shows as a row of a size that
// can be compared with kFree. The change against the free motions that are no rigid motion is what the facts tell.
// Opening is the angle an arc spans, in mm along its rim: no fact of its own, it only tells the place of the arc whether it moved or only opened.
enum class Measure { Radius, Extent, Opening, Place, MajorRadius, MinorRadius, Turn };

struct Observed {
    std::string element;
    Measure what;
    double value = 0.0;
    double scale = 1.0;  // mm per unit of the value
    bool angular = false;
    double period = 0.0;  // a value that wraps round after this much (0: it does not), in the unit of the value
};

double sweepOf(double from, double to) {
    double sweep = to - from;
    while (sweep <= 0.0) sweep += 2.0 * std::numbers::pi;
    while (sweep > 2.0 * std::numbers::pi) sweep -= 2.0 * std::numbers::pi;
    return sweep;
}

std::vector<Observed> observe(const Geo& g, const Component& comp) {
    std::vector<Observed> out;
    for (const std::string& id : comp.arcs) {
        const Arc& a = *g.arcs.at(id);
        const Vec m = g.pt(a.center), s0 = g.pt(a.start) - m, e0 = g.pt(a.end) - m;
        const double start = std::atan2(s0.y(), s0.x());
        const double sweep = sweepOf(start, std::atan2(e0.y(), e0.x()));
        const double r = s0.norm();
        out.push_back({id, Measure::Radius, r, 1.0, false});
        // The extent of an arc is its length (the dimension `arcLength`), radius times opening, not the opening alone: a freedom that
        // changes the radius and the opening together and keeps the length (the length dimensioned, the radius free) must not be told as a
        // free length, only as the radius that is still free.
        out.push_back({id, Measure::Extent, r * sweep, 1.0, false, 2.0 * std::numbers::pi * r});
        out.push_back({id, Measure::Opening, sweep, r, true});
        out.push_back({id, Measure::Place, start + 0.5 * sweep, r, true});
    }
    const auto ellipseMeasures = [&](const std::string& id, const EllipseShape& e) {
        out.push_back({id, Measure::MajorRadius, e.a, 1.0, false});
        out.push_back({id, Measure::MinorRadius, e.b, 1.0, false});
        out.push_back({id, Measure::Turn, std::atan2(e.major.y, e.major.x), e.a, true});
    };
    for (const std::string& id : comp.ellipses) ellipseMeasures(id, g.ellipse(id));
    for (const std::string& id : comp.ellipseArcs) {
        const EllipseArc& u = *g.ellipseArcs.at(id);
        const EllipseShape e = g.ellipse(id);
        ellipseMeasures(id, e);
        const Vec p = g.pt(u.start), q = g.pt(u.end);
        const double from = ellipseParameter(e, {p.x(), p.y()});
        const double sweep = sweepOf(from, ellipseParameter(e, {q.x(), q.y()}));
        const double reach = 0.5 * (e.a + e.b);
        out.push_back({id, Measure::Extent, sweep, reach, true});
        out.push_back({id, Measure::Place, from + 0.5 * sweep, reach, true});
    }
    return out;
}

} // namespace

FreedomReport analyseFreedom(const Sketch& solved) {
    FreedomReport report;
    // Splines, conics and texts are not analysed: their poles, knots and internal equations are no part of this linearisation. Arcs,
    // ellipses and elliptical arcs are: their points are the parameters, and the one or two equations that keep the curve a curve (an
    // arc's end on its circle, the minor axis at right angles to the major one, the ends of an elliptical arc on the ellipse) are rows
    // of the Jacobian like the constraints.
    // A fixed spline (projected) is a constant and takes part in nothing, unless a constraint ties own geometry to it.
    const bool splines = std::any_of(solved.splines.begin(), solved.splines.end(), [&solved](const Spline& sp) {
        return !sp.fixed || std::any_of(solved.constraints.begin(), solved.constraints.end(), [&sp](const Constraint& c) {
                   return c.driving && std::find(c.refs.begin(), c.refs.end(), sp.id) != c.refs.end();
               });
    });
    if (splines || !solved.conics.empty() || !solved.texts.empty()) return report;
    try {
        const Geo anchor(solved);
        Geo g(solved);
        const RelationPlan plan = planRelations(solved);
        Joints joints;
        for (const Constraint& c : solved.constraints)
            if (c.driving && c.type == ConstraintType::Tangent)
                if (const std::optional<detail::TangentJoint> joint = detail::tangentJoint(solved, c)) joints.emplace(c.id, *joint);

        // Connected shapes: elements joined by lines, circles and by what a constraint refers to together.
        Groups groups;
        for (const Point& p : solved.points) groups.find(p.id);
        for (const Line& l : solved.lines) {
            groups.join(l.id, l.p1);
            groups.join(l.id, l.p2);
        }
        for (const Circle& c : solved.circles) groups.join(c.id, c.center);
        for (const Arc& a : solved.arcs)
            for (const std::string* p : {&a.center, &a.start, &a.end}) groups.join(a.id, *p);
        for (const Ellipse& e : solved.ellipses)
            for (const std::string* p : {&e.center, &e.majorEnd, &e.minorEnd}) groups.join(e.id, *p);
        for (const EllipseArc& e : solved.ellipseArcs)
            for (const std::string* p : {&e.center, &e.majorEnd, &e.minorEnd, &e.start, &e.end}) groups.join(e.id, *p);
        for (std::size_t i = 0; i < solved.constraints.size(); ++i) {
            const Constraint& c = solved.constraints[i];
            if (!c.driving) continue;
            const std::string* first = nullptr;
            for (const std::string& r : c.refs) {
                if (isReserved(r)) continue;
                if (!first) first = &r;
                else groups.join(*first, r);
            }
        }
        // A copy of a pattern belongs to the shape of its source (and of the pattern's centre).
        for (const RelationEquation& e : plan.equations) {
            if (!e.pattern) continue;
            groups.join(e.a, e.b);
            if (e.circular && !isReserved(e.center)) groups.join(e.a, e.center);
        }
        std::vector<std::string> order;  // roots in order of first appearance
        std::map<std::string, Component> comps;
        const auto component = [&](const std::string& id) -> Component& {
            const std::string root = groups.find(id);
            if (!comps.count(root)) order.push_back(root);
            return comps[root];
        };
        for (const Point& p : solved.points) component(p.id).points.push_back(p.id);
        for (const Line& l : solved.lines) component(l.id).lines.push_back(l.id);
        for (const Circle& c : solved.circles) component(c.id).circles.push_back(c.id);
        for (const Arc& a : solved.arcs) component(a.id).arcs.push_back(a.id);
        for (const Ellipse& e : solved.ellipses) component(e.id).ellipses.push_back(e.id);
        for (const EllipseArc& e : solved.ellipseArcs) component(e.id).ellipseArcs.push_back(e.id);
        for (std::size_t i = 0; i < solved.constraints.size(); ++i) {
            const Constraint& c = solved.constraints[i];
            if (!c.driving) continue;
            for (const std::string& r : c.refs)
                if (!isReserved(r)) {
                    component(r).constraints.push_back(i);
                    break;
                }
        }
        for (std::size_t i = 0; i < plan.equations.size(); ++i)
            if (plan.equations[i].pattern) component(plan.equations[i].a).relations.push_back(i);

        report.analysed = true;
        for (const std::string& root : order) {
            const Component& comp = comps.at(root);
            // The parameters: both coordinates of every point that can move, the radius of every circle.
            std::vector<Param> params;
            std::map<std::string, int> xIndex, yIndex, rIndex;
            for (const std::string& id : comp.points) {
                Point* p = g.points.at(id);
                if (p->fixed) continue;
                xIndex[id] = static_cast<int>(params.size());
                params.push_back({&p->x, id, 'x'});
                yIndex[id] = static_cast<int>(params.size());
                params.push_back({&p->y, id, 'y'});
            }
            for (const std::string& id : comp.circles) {
                if (g.circles.at(id)->fixed) continue;  // fixed geometry: its radius is a constant
                rIndex[id] = static_cast<int>(params.size());
                params.push_back({&g.circles.at(id)->radius, id, 'r'});
            }
            const int n = static_cast<int>(params.size());
            if (n == 0) continue;
            if (n > kMaxParameters) {
                report.analysed = false;
                report.facts.clear();
                return report;
            }

            // Jacobian of the constraints of this shape by central differences.
            const auto evaluate = [&]() {
                std::vector<double> out;
                g.refreshArcs();
                // What keeps a curve a curve: the end of an arc on the circle round its centre through its start; the minor end of an
                // ellipse at right angles to the major axis; the two ends of an elliptical arc on the ellipse.
                for (const std::string& id : comp.arcs) {
                    const Arc& a = *g.arcs.at(id);
                    const Vec m = g.pt(a.center);
                    out.push_back((g.pt(a.end) - m).norm() - (g.pt(a.start) - m).norm());
                }
                for (const std::string& id : comp.ellipses) {
                    const Ellipse& e = *g.ellipses.at(id);
                    const Vec m = g.pt(e.center);
                    out.push_back((g.pt(e.majorEnd) - m).normalized().dot(g.pt(e.minorEnd) - m));
                }
                for (const std::string& id : comp.ellipseArcs) {
                    const EllipseArc& e = *g.ellipseArcs.at(id);
                    const Vec m = g.pt(e.center);
                    out.push_back((g.pt(e.majorEnd) - m).normalized().dot(g.pt(e.minorEnd) - m));
                    const EllipseShape shape = ellipseShape(g.s, e);
                    for (const std::string* end : {&e.start, &e.end}) {
                        const Vec p = g.pt(*end);
                        out.push_back(ellipseResidual(shape, {p.x(), p.y()}));
                    }
                }
                for (std::size_t i : comp.constraints) {
                    if (solved.constraints[i].type != ConstraintType::SymmetricCurves) {
                        residualsOf(g, anchor, joints, solved.constraints[i], out);
                        continue;
                    }
                    for (const RelationEquation& e : plan.equations)
                        if (!e.pattern && e.owner == i) relationResiduals(g, e, out);
                }
                for (std::size_t i : comp.relations) relationResiduals(g, plan.equations[i], out);
                return out;
            };
            const std::size_t rows = evaluate().size();
            Mat jac(static_cast<Eigen::Index>(rows), n);
            for (int j = 0; j < n; ++j) {
                double& v = *params[static_cast<std::size_t>(j)].value;
                const double v0 = v;
                v = v0 + kStep;
                const std::vector<double> plus = evaluate();
                v = v0 - kStep;
                const std::vector<double> minus = evaluate();
                v = v0;
                for (std::size_t r = 0; r < rows; ++r) jac(static_cast<Eigen::Index>(r), j) = (plus[r] - minus[r]) / (2.0 * kStep);
            }
            const Mat free = nullBasis(rows == 0 ? Mat(0, n) : jac, n);
            const int k = static_cast<int>(free.cols());
            report.freeMotions += k;
            if (k == 0) continue;

            // Rigid motions of the whole shape: along u, along v, a turn about the centre of its points.
            Mat rigid = Mat::Zero(n, 3);
            double cx = 0.0, cy = 0.0;
            int movable = 0;
            for (const std::string& id : comp.points)
                if (xIndex.count(id)) {
                    cx += *params[static_cast<std::size_t>(xIndex[id])].value;
                    cy += *params[static_cast<std::size_t>(yIndex[id])].value;
                    ++movable;
                }
            if (movable > 0) {
                cx /= movable;
                cy /= movable;
            }
            for (const std::string& id : comp.points)
                if (xIndex.count(id)) {
                    const int ix = xIndex[id], iy = yIndex[id];
                    rigid(ix, 0) = 1.0;
                    rigid(iy, 1) = 1.0;
                    rigid(ix, 2) = -(*params[static_cast<std::size_t>(iy)].value - cy);
                    rigid(iy, 2) = *params[static_cast<std::size_t>(ix)].value - cx;
                }
            Mat withTurn = rigid;
            const Mat translations = rigid.leftCols(2);
            const bool canTurn = rigid.col(2).norm() > 1e-12;
            if (!canTurn) withTurn = translations;
            const auto joined = [&](const Mat& extra) {
                Mat m(n, k + extra.cols());
                m << free, extra;
                return m;
            };
            const int rankT = rankOf(translations);
            const int moves = k + rankT - rankOf(joined(translations));
            const int rankRigid = rankOf(withTurn);
            const int rigidInside = k + rankRigid - rankOf(joined(withTurn));
            const bool turns = rigidInside > moves;

            // What is left of the freedom when the rigid motions are taken out: the free space minus its rigid part.
            Mat relative = free;
            if (rigidInside > 0) {
                Mat both(n, k + withTurn.cols());
                both << free, -withTurn;
                const Mat kernel = nullBasis(both, static_cast<int>(both.cols()));
                const Mat inside = columnBasis(free * kernel.topRows(k));
                relative = free - inside * (inside.transpose() * free);
            }
            relative = columnBasis(relative);
            const int kr = static_cast<int>(relative.cols());

            const std::string shape = classify(g, comp);
            // A curve alone has no rest of the shape to turn or move against: its own turn and the move of its points are the rigid
            // motions (said by position and rotation), and the split of what is left between its points is arbitrary. So a lone curve
            // gets no turn of its axis and no point of its own, only what it says about itself (radii, extent, place).
            const bool lone = comp.lines.empty() && comp.circles.empty() && comp.arcs.size() + comp.ellipses.size() + comp.ellipseArcs.size() == 1;
            std::vector<std::string> curves = comp.lines;
            curves.insert(curves.end(), comp.circles.begin(), comp.circles.end());
            curves.insert(curves.end(), comp.arcs.begin(), comp.arcs.end());
            curves.insert(curves.end(), comp.ellipses.begin(), comp.ellipses.end());
            curves.insert(curves.end(), comp.ellipseArcs.begin(), comp.ellipseArcs.end());
            std::set<std::string> endPoints, curvePoints;
            for (const std::string& id : comp.arcs) curvePoints.insert({g.arcs.at(id)->center, g.arcs.at(id)->start, g.arcs.at(id)->end});
            for (const std::string& id : comp.ellipses) curvePoints.insert({g.ellipses.at(id)->center, g.ellipses.at(id)->majorEnd, g.ellipses.at(id)->minorEnd});
            for (const std::string& id : comp.ellipseArcs) {
                const EllipseArc& e = *g.ellipseArcs.at(id);
                curvePoints.insert({e.center, e.majorEnd, e.minorEnd, e.start, e.end});
            }
            for (const std::string& id : comp.lines) {
                endPoints.insert(g.lines.at(id)->p1);
                endPoints.insert(g.lines.at(id)->p2);
            }
            if (moves > 0) {
                FreedomFact f{"position", shape, moves, curves};
                if (f.elements.empty()) f.elements = comp.points;
                report.facts.push_back(std::move(f));
            }
            if (turns) {
                FreedomFact f{"rotation", shape, 0, curves};
                if (f.elements.empty()) f.elements = comp.points;
                report.facts.push_back(std::move(f));
            }
            if (kr == 0) continue;

            const auto motion = [&](const std::string& pointId) -> std::pair<Row, Row> {
                if (!xIndex.count(pointId)) return {Row::Zero(kr), Row::Zero(kr)};
                return {relative.row(xIndex[pointId]), relative.row(yIndex[pointId])};
            };
            // Lines: the length and the direction of each line against the rest of the shape; the lines that change
            // together are one fact.
            struct Class {
                Row row;
                std::vector<std::string> ids;
            };
            std::vector<Class> lengths, directions, radii;
            const auto place = [](std::vector<Class>& classes, const Row& row, const std::string& id) {
                for (Class& c : classes)
                    if (parallelRows(c.row, row)) {
                        c.ids.push_back(id);
                        return;
                    }
                classes.push_back({row, {id}});
            };
            std::set<std::string> explained;
            for (const std::string& id : comp.lines) {
                const auto seg = g.ln(id);
                const Vec u = seg.b - seg.a;
                const double len = u.norm();
                if (len < 1e-12) continue;
                const Line* l = g.lines.at(id);
                const auto [ax, ay] = motion(l->p1);
                const auto [bx, by] = motion(l->p2);
                const Row dx = bx - ax, dy = by - ay;
                const Row lengthRow = (u.x() * dx + u.y() * dy) / len;
                const Row turnRow = (u.x() * dy - u.y() * dx) / len;  // the change of direction times the length
                if (lengthRow.norm() > kFree) place(lengths, lengthRow, id);
                if (turnRow.norm() > kFree) place(directions, turnRow, id);
                if (lengthRow.norm() > kFree || turnRow.norm() > kFree) {
                    explained.insert(l->p1);
                    explained.insert(l->p2);
                }
            }
            for (const std::string& id : comp.circles) {
                if (!rIndex.count(id)) continue;  // fixed geometry
                const Row radiusRow = relative.row(rIndex[id]);
                if (radiusRow.norm() > kFree) place(radii, radiusRow, id);
            }
            // Arcs, ellipses and elliptical arcs: how each measure of a curve changes with the free motions that are no rigid motion
            // (central differences of the measures, then taken through the relative motions). Facts per curve, in classes of the curves
            // whose rows point the same way, like the lines.
            std::vector<Class> arcRadii, majorRadii, minorRadii, extents, slides, turnClasses;
            std::set<std::string> curveEnds;  // points that describe a curve: told as the measures of that curve, never as a point
            const std::vector<Observed> base = observe(g, comp);
            if (!base.empty()) {
                Mat grad(static_cast<Eigen::Index>(base.size()), n);
                for (int j = 0; j < n; ++j) {
                    double& v = *params[static_cast<std::size_t>(j)].value;
                    const double v0 = v;
                    v = v0 + kStep;
                    const std::vector<Observed> plus = observe(g, comp);
                    v = v0 - kStep;
                    const std::vector<Observed> minus = observe(g, comp);
                    v = v0;
                    for (std::size_t i = 0; i < base.size(); ++i) {
                        double change = base[i].angular ? wrapAngle(plus[i].value - minus[i].value) : plus[i].value - minus[i].value;
                        if (base[i].period > 0.0) {
                            // The opening of an arc jumps by a full turn where it passes 0 (the length by 2 pi r): not a change.
                            const double wraps = std::round(change / base[i].period);
                            change -= wraps * base[i].period;
                        }
                        grad(static_cast<Eigen::Index>(i), j) = base[i].scale * change / (2.0 * kStep);
                    }
                }
                const Mat motionRows = grad * relative;  // one row per measure: how much it changes per unit of each relative motion
                const auto rowOf = [&](std::size_t i) -> Row { return motionRows.row(static_cast<Eigen::Index>(i)); };
                for (std::size_t i = 0; i < base.size(); ++i) {
                    const Observed& o = base[i];
                    const Row row = rowOf(i);
                    if (row.norm() <= kFree) continue;
                    switch (o.what) {
                    case Measure::Radius: place(arcRadii, row, o.element); break;
                    case Measure::MajorRadius: place(majorRadii, row, o.element); break;
                    case Measure::MinorRadius: place(minorRadii, row, o.element); break;
                    case Measure::Turn:
                        if (!lone) place(turnClasses, row, o.element);
                        break;
                    case Measure::Extent: place(extents, row, o.element); break;
                    case Measure::Opening: break;
                    case Measure::Place: {
                        // The extent (and for an arc its opening) are the entries before the place of the same curve. Where one motion
                        // changes the place together with one of them (an end that is free while the other is held), that one says it and
                        // the place is not told again.
                        bool opens = false;
                        for (std::size_t j = i; j > 0 && base[j - 1].element == o.element && (base[j - 1].what == Measure::Extent || base[j - 1].what == Measure::Opening); --j) {
                            const Row before = rowOf(j - 1);
                            if (before.norm() > kFree && parallelRows(before, row)) opens = true;
                        }
                        if (!opens) place(slides, row, o.element);
                        break;
                    }
                    }
                }
                for (const std::string& id : comp.arcs) {
                    const Arc& a = *g.arcs.at(id);
                    curveEnds.insert(a.start);
                    curveEnds.insert(a.end);
                }
                for (const std::string& id : comp.ellipses) {
                    const Ellipse& e = *g.ellipses.at(id);
                    curveEnds.insert(e.majorEnd);
                    curveEnds.insert(e.minorEnd);
                }
                for (const std::string& id : comp.ellipseArcs) {
                    const EllipseArc& e = *g.ellipseArcs.at(id);
                    for (const std::string* end : {&e.majorEnd, &e.minorEnd, &e.start, &e.end}) curveEnds.insert(*end);
                }
            }
            for (const Class& c : lengths) report.facts.push_back({"length", shape, 0, c.ids});
            for (const Class& c : directions) report.facts.push_back({"direction", shape, 0, c.ids});
            for (const Class& c : radii) report.facts.push_back({"radius", shape, 0, c.ids});
            for (const Class& c : arcRadii) report.facts.push_back({"radius", shape, 0, c.ids});
            for (const Class& c : majorRadii) report.facts.push_back({"majorRadius", shape, 0, c.ids});
            for (const Class& c : minorRadii) report.facts.push_back({"minorRadius", shape, 0, c.ids});
            for (const Class& c : extents) report.facts.push_back({"arcLength", shape, 0, c.ids});
            for (const Class& c : slides) report.facts.push_back({"slide", shape, 0, c.ids});
            for (const Class& c : turnClasses) report.facts.push_back({"direction", shape, 0, c.ids});
            // A point that moves against the rest and belongs to no line (a lone point, the centre of a circle or arc).
            for (const std::string& id : comp.points) {
                if (endPoints.count(id) || explained.count(id) || curveEnds.count(id)) continue;
                if (lone && curvePoints.count(id)) continue;
                const auto [px, py] = motion(id);
                if (px.norm() > kFree || py.norm() > kFree) report.facts.push_back({"point", shape, 0, {id}});
            }
        }
    } catch (const std::exception&) {
        report.analysed = false;
        report.freeMotions = 0;
        report.facts.clear();
    }
    return report;
}

} // namespace hc::sketch
