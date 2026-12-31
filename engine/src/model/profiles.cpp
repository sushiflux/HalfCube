#include "model/profiles.hpp"

#include "model/profile_curves.hpp"

#include <Standard_Failure.hxx>

#include <algorithm>
#include <cmath>
#include <functional>
#include <limits>
#include <map>
#include <memory>
#include <numbers>
#include <set>
#include <stdexcept>

namespace hc::model {

namespace {

// Distance below which two curves count as touching (mm). Solved sketches are accurate to about 1e-10 mm.
constexpr double kTouch = curves::kTouch;
// Two curves whose bounding boxes are further apart than this cannot be within kTouch of each other (twice kTouch leaves
// room for rounding), so the exact test is skipped for them. Only a speed-up: the result is the same.
constexpr double kBoxGap = 2.0 * kTouch;
// A crossing is computed from two curves and carries their rounding: a crossing and another point of the arrangement
// closer than this are one vertex. Two point groups are one vertex only within kTouch.
constexpr double kMerge = 2.0 * kTouch;
// Pieces leaving a vertex whose directions differ by less than this (radians) are tangent there; their order around the
// vertex then follows their curvature.
constexpr double kTangent = 1e-6;
constexpr double kPi = std::numbers::pi;
constexpr double kTwoPi = 2.0 * std::numbers::pi;
// General curves: crossings OCCT reports closer together than this are one (a tangent touch found twice, by the
// intersection and by the extrema). Far below any shape a sketch draws, far above OCCT's own scatter there.
constexpr double kCluster = curves::kCluster;
// A knot of a spline or a text outline where the directions on both sides differ by more than this (radians) is a corner:
// the kernel gets one edge per smooth section. Glyph outlines stored to 1e-6 mm keep their smooth joints well below it.
constexpr double kCornerAngle = 1e-3;
// How far beside a piece of a text outline its two sides are probed for the nonzero rule (mm): far below kTouch, so
// nothing else lies between the probe and the piece, far above the rounding of the coordinates.
constexpr double kSideProbe = 1e-7;

// Axis-aligned bounding box of a curve.
struct Box {
    double x0 = 0.0, y0 = 0.0, x1 = 0.0, y1 = 0.0;
};
bool apart(const Box& a, const Box& b) {
    return a.x0 > b.x1 + kBoxGap || b.x0 > a.x1 + kBoxGap || a.y0 > b.y1 + kBoxGap || b.y0 > a.y1 + kBoxGap;
}

struct P2 {
    double x = 0.0, y = 0.0;
};
P2 operator-(P2 a, P2 b) { return {a.x - b.x, a.y - b.y}; }
P2 operator+(P2 a, P2 b) { return {a.x + b.x, a.y + b.y}; }
P2 operator*(P2 a, double s) { return {a.x * s, a.y * s}; }
double cross(P2 a, P2 b) { return a.x * b.y - a.y * b.x; }
double dot(P2 a, P2 b) { return a.x * b.x + a.y * b.y; }
double len(P2 a) { return std::hypot(a.x, a.y); }
PlanePoint plain(P2 p) { return {p.x, p.y}; }

// The angle in [0, 2 pi).
double normAngle(double a) {
    a = std::fmod(a, kTwoPi);
    if (a < 0.0) a += kTwoPi;
    if (a >= kTwoPi) a -= kTwoPi;
    return a;
}

std::pair<std::string, long long> splitId(const std::string& s) {
    std::size_t i = 0;
    while (i < s.size() && !(s[i] >= '0' && s[i] <= '9')) ++i;
    if (i == s.size() || s.size() - i > 15) return {s, -1};
    for (std::size_t j = i; j < s.size(); ++j)
        if (!(s[j] >= '0' && s[j] <= '9')) return {s, -1};
    return {s.substr(0, i), std::stoll(s.substr(i))};
}

double polygonArea(const std::vector<P2>& pts) {
    double a = 0.0;
    for (std::size_t i = 0; i < pts.size(); ++i) a += cross(pts[i], pts[(i + 1) % pts.size()]);
    return a / 2.0;
}

bool insidePolygon(P2 p, const std::vector<P2>& poly) {
    bool in = false;
    for (std::size_t i = 0, j = poly.size() - 1; i < poly.size(); j = i++) {
        const P2 a = poly[i], b = poly[j];
        if ((a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) in = !in;
    }
    return in;
}

// ---- the curves and where they meet

enum class Kind { Line, Arc, Circle, General };

struct Curve {
    Kind kind = Kind::Line;
    std::string id;
    std::string a, b;  // point groups of the ends (lines p1 and p2, arcs start and end, open general curves)
    P2 pa, pb;         // their positions
    P2 c;              // centre (arcs, circles)
    double r = 0.0;
    double t0 = 0.0, sweep = 0.0;  // arcs: angle of the start, counter-clockwise angle from start to end
    Box box;
    bool alive = true;  // false: a circle that lies on another one, which stands for both
    // General curves (Kind::General), and for lines, circles and arcs that meet one: the curve with its parameter.
    std::shared_ptr<const curves::PlaneCurve> geom;
    GeneralCurve general = GeneralCurve::None;
    LoopEllipse ellipse;
    LoopBSpline bspline;
    bool closed = false;           // a periodic general curve (no ends)
    // An ellipse arc: a general curve of the type Ellipse that runs only from trimT0 to trimT1 (the angle of the whole ellipse,
    // trimT1 can lie beyond 2 pi). It has ends (a, b, pa, pb: the point groups and positions of its start and end).
    bool trimmed = false;
    double trimT0 = 0.0, trimT1 = 0.0;
    std::vector<double> corners;   // general curves: corner parameters (curves::corners)
    int text = -1;                 // a text outline: index of its text in the text list of findRegions
    // A closed general curve: the point that names its crossings when it meets another closed curve twice (generalPair). It
    // follows the curve when the curve is moved or turned, and moves little when only one of its dimensions changes: the centre
    // of an ellipse, the mean of the poles of a closed spline, the centre of a text outline's frame (in the text's own frame,
    // so it turns with the text).
    P2 ref;
};

// A curve with two ends (a line, an arc, an open spline, a conic): crossings on it are numbered in its direction where it takes
// part. Its parameter has no seam, so two crossings change their order only where they meet and vanish; on a closed curve the
// parameter starts again at a seam that a crossing can slide across.
bool isOpen(const Curve& k) { return k.kind == Kind::Line || k.kind == Kind::Arc || (k.kind == Kind::General && !k.closed); }

// The point of a closed curve that names its crossings (Curve::ref; a circle: its centre).
P2 referenceOf(const Curve& k) { return k.kind == Kind::Circle ? k.c : k.ref; }

// Points of a general curve, in the region code's own point type.
P2 pointAt(const curves::PlaneCurve& g, double t) {
    const PlanePoint p = g.value(t);
    return {p.x, p.y};
}

// The corners of a general curve that lie inside (t0, t1) (t1 may lie beyond the period of a closed curve), or for a
// closed curve alone in its loop in [t0, t1): t0 itself when it is a corner.
std::vector<double> cornersWithin(const Curve& k, double t0, double t1, bool withStart) {
    std::vector<double> out;
    if (k.corners.empty()) return out;
    const double span = k.geom->last() - k.geom->first();
    const double tol = 1e-9 * std::max(1.0, std::abs(span));
    for (const double c : k.corners) {
        if (!k.closed) {
            if (c > t0 + tol && c < t1 - tol) out.push_back(c);
            continue;
        }
        for (double u = c + std::floor((t0 - c) / span) * span; u < t1 - tol; u += span) {
            if (u > t0 + tol) out.push_back(u);
            else if (withStart && u >= t0 - tol) out.push_back(t0);
        }
    }
    std::sort(out.begin(), out.end());
    return out;
}

// A candidate vertex: an end point (its point group) or a crossing of two curves.
struct Cand {
    P2 p;
    std::string group;
    std::string crossing;
};

// Where a curve is cut: lines 0..1 from p1, circles the angle 0..2 pi, arcs the angle from their start.
struct Split {
    double t = 0.0;
    std::size_t cand = 0;
};

// The parameter of an angle on the arc, when the angle lies on the arc (kTouch of slack at both ends).
bool arcParam(const Curve& k, double angle, double& t) {
    const double slack = kTouch / k.r;
    double rel = normAngle(angle - k.t0);
    if (rel > k.sweep + slack) {
        if (rel < kTwoPi - slack) return false;
        rel = 0.0;  // just before the start
    }
    t = std::min(rel, k.sweep);
    return true;
}

// Whether p lies on the curve (within kTouch), and its parameter there.
bool onCurve(const Curve& k, P2 p, double& t) {
    if (k.kind == Kind::General) {
        double distance = 0.0;
        return curves::nearest(*k.geom, plain(p), t, distance) && distance <= kTouch;
    }
    if (k.kind == Kind::Line) {
        const P2 d = k.pb - k.pa;
        t = std::clamp(dot(p - k.pa, d) / dot(d, d), 0.0, 1.0);
        return len(p - (k.pa + d * t)) <= kTouch;
    }
    const P2 v = p - k.c;
    if (std::abs(len(v) - k.r) > kTouch) return false;
    const double angle = normAngle(std::atan2(v.y, v.x));
    if (k.kind == Kind::Circle) {
        t = angle;
        return true;
    }
    return arcParam(k, angle, t);
}

// The order of two curves for the crossing names and for which one of two coinciding curves counts: own before
// projected, then the smaller id.
bool before(const std::string& a, const std::string& b) {
    const bool pa = sketch::isReserved(a), pb = sketch::isReserved(b);
    if (pa != pb) return !pa;
    return naturalLess(a, b);
}

class Arrangement {
public:
    std::vector<Curve> curves;
    std::vector<Cand> cands;
    std::vector<std::vector<Split>> splits;

    // The candidate of a point group (one per group).
    std::size_t groupCand(const std::string& group, P2 p) {
        const auto [it, added] = groupCands_.try_emplace(group, cands.size());
        if (added) cands.push_back({p, group, {}});
        return it->second;
    }

    void meet(std::size_t i, std::size_t j) {
        // End points lying on the other curve cut it there (a T, an end on a circle, overlapping lines).
        for (const auto& [self, other] : {std::pair{i, j}, std::pair{j, i}}) {
            if (curves[self].kind == Kind::Circle || curves[self].closed) continue;
            for (int end = 0; end < 2; ++end) {
                const std::string group = end == 0 ? curves[self].a : curves[self].b;
                const P2 p = end == 0 ? curves[self].pa : curves[self].pb;
                double t = 0.0;
                if (onCurve(curves[other], p, t)) splits[other].push_back({t, groupCand(group, p)});
            }
        }
        if (curves[i].kind == Kind::General || curves[j].kind == Kind::General) {
            generalPair(i, j);
            return;
        }
        const bool lineI = curves[i].kind == Kind::Line, lineJ = curves[j].kind == Kind::Line;
        if (lineI && lineJ) lineLine(i, j);
        else if (lineI) lineRound(i, j);
        else if (lineJ) lineRound(j, i);
        else roundRound(i, j);
    }

    // Where a general curve crosses itself: "<a>*<a>", #k by the first parameter of each crossing when there are several. A
    // closed spline (not a text outline) that crosses itself exactly twice names them around its reference point instead: #1 is
    // the crossing from which the other lies counter-clockwise, seen from the mean of its poles. Its first parameter starts at
    // knot 0, a seam a crossing slides across when a pole moves; the turn around the poles does not depend on it. A text outline
    // only ever moves and turns as a whole, which keeps the order of its parameters.
    void selfCrossings(std::size_t i) {
        const Curve& self = curves[i];
        // A text outline is a chain of Bezier pieces: its crossings are found piece against piece (selfIntersectPieces), so
        // overlapping strokes of a raw glyph outline are cut however close their crossing lies to a corner.
        std::vector<curves::Hit> hits;
        bool found = false;
        if (self.text >= 0) try {
                hits = curves::selfIntersectPieces(self.bspline, kTouch, kCluster);
                found = true;
            } catch (const Standard_Failure&) {
            } catch (const std::invalid_argument&) {
                // Not made by textOutlines (never in practice): OCCT's search of the whole curve below.
            }
        if (!found) hits = curves::selfIntersect(*self.geom, kCluster);
        if (self.closed && self.text < 0 && hits.size() == 2) {
            const P2 r = referenceOf(self), a{hits[0].p.x, hits[0].p.y}, b{hits[1].p.x, hits[1].p.y};
            const double turn = cross(a - r, b - r);
            if (turn < 0.0 && std::abs(turn) > kTouch * (len(a - r) + len(b - r))) std::swap(hits[0], hits[1]);
        }
        for (std::size_t k = 0; k < hits.size(); ++k) {
            cands.push_back({{hits[k].p.x, hits[k].p.y}, {}, crossingName(i, i, hits.size() > 1 ? static_cast<int>(k) + 1 : 0)});
            splits[i].push_back({hits[k].ta, cands.size() - 1});
            splits[i].push_back({hits[k].tb, cands.size() - 1});
        }
    }

    // Looks at a pair before meet() does. A pair with a general curve is cut here, without the search for touching places where that is
    // proven to add nothing (curves::meetingOf). Returns whether the curves may lie on top of each other somewhere.
    bool lookAt(std::size_t i, std::size_t j) {
        if (curves[i].kind == Kind::General || curves[j].kind == Kind::General) {
            curves::Meeting m = curves::meetingOf(geomOf(i), geomOf(j), kTouch, kCluster);
            meetings_[{i, j}] = std::move(m.hits);
            if (m.searched) searched_.insert({i, j});
            return m.together;
        }
        const Curve& a = curves[i];
        const Curve& b = curves[j];
        if ((a.kind == Kind::Line) != (b.kind == Kind::Line)) return false;
        if (a.kind != Kind::Line) return len(a.c - b.c) <= kCluster && std::abs(a.r - b.r) <= kCluster;
        const P2 d = a.pb - a.pa, e = b.pb - b.pa;
        return std::abs(cross(d, e)) <= 1e-4 * len(d) * len(e) &&
               std::min({pointToLine(b.pa, a), pointToLine(b.pb, a), pointToLine(a.pa, b), pointToLine(a.pb, b)}) <= kCluster;
    }
    // Forgets what lookAt() found for a pair without the search: meet() cuts it with the search then.
    void searchLater(std::size_t i, std::size_t j) {
        if (!searched_.count({i, j})) meetings_.erase({i, j});
    }

private:
    std::map<std::string, std::size_t> groupCands_;
    std::map<std::pair<std::size_t, std::size_t>, std::vector<curves::Hit>> meetings_;
    std::set<std::pair<std::size_t, std::size_t>> searched_;

    // The distance of a point from a line of the sketch, between its ends.
    static double pointToLine(P2 p, const Curve& line) {
        const P2 d = line.pb - line.pa;
        return len(p - (line.pa + d * std::clamp(dot(p - line.pa, d) / dot(d, d), 0.0, 1.0)));
    }

    // The curve with its parameter (curves::PlaneCurve), made for lines, circles and arcs only when they meet a general
    // curve.
    const curves::PlaneCurve& geomOf(std::size_t i) {
        Curve& k = curves[i];
        if (!k.geom) {
            switch (k.kind) {
            case Kind::Line: k.geom = std::make_shared<curves::PlaneCurve>(curves::PlaneCurve::line(plain(k.pa), plain(k.pb))); break;
            case Kind::Circle: k.geom = std::make_shared<curves::PlaneCurve>(curves::PlaneCurve::circle(plain(k.c), k.r)); break;
            case Kind::Arc: k.geom = std::make_shared<curves::PlaneCurve>(curves::PlaneCurve::arc(plain(k.c), k.r, k.t0, k.sweep)); break;
            case Kind::General: throw std::logic_error("general curve without geometry");
            }
        }
        return *k.geom;
    }

    // A pair with at least one general curve: OCCT's crossings and touching points (curves::intersect). Crossings at an
    // open curve's end point are left to the cut by that end point (above), so adding or removing a shared end does not
    // renumber the others. #k follows the direction of an open curve of the pair (the one with the smaller id when both are
    // open; a line from p1, as with circles). Two closed curves that meet exactly twice name the crossings as two circles do:
    // #1 on the left of the line from the reference point of the curve with the smaller id to that of the other (referenceOf).
    // Only two closed curves that meet three times or more still follow the parameter of the one with the smaller id, whose
    // seam a crossing can slide across while only a dimension changes (a limit, see the Region text of the protocol).
    void generalPair(std::size_t i, std::size_t j) {
        const curves::PlaneCurve& gi = geomOf(i);
        const curves::PlaneCurve& gj = geomOf(j);
        std::vector<curves::Hit> hits;
        if (const auto known = meetings_.find({i, j}); known != meetings_.end()) hits = std::move(known->second);
        else hits = curves::meetingOf(gi, gj, kTouch, kCluster, true).hits;
        const auto atEnd = [&](const Curve& k, P2 p) { return k.kind != Kind::Circle && !k.closed && (len(p - k.pa) <= kTouch || len(p - k.pb) <= kTouch); };
        std::erase_if(hits, [&](const curves::Hit& h) {
            const P2 p{h.p.x, h.p.y};
            return atEnd(curves[i], p) || atEnd(curves[j], p);
        });
        const bool iFirst = naturalLess(curves[i].id, curves[j].id) || curves[i].id == curves[j].id;
        const Curve& first = curves[iFirst ? i : j];
        const Curve& second = curves[iFirst ? j : i];
        const bool byI = isOpen(first) || !isOpen(second) ? iFirst : !iFirst;
        std::stable_sort(hits.begin(), hits.end(), [&](const curves::Hit& x, const curves::Hit& y) { return byI ? x.ta < y.ta : x.tb < y.tb; });
        if (hits.size() == 2 && !isOpen(first) && !isOpen(second)) {
            const P2 ra = referenceOf(first), rb = referenceOf(second);
            const P2 d = rb - ra;
            const double dl = len(d);
            if (dl > kTouch) {
                const P2 left{-d.y / dl, d.x / dl};
                const double s0 = dot(left, P2{hits[0].p.x, hits[0].p.y} - ra), s1 = dot(left, P2{hits[1].p.x, hits[1].p.y} - ra);
                if (s1 > s0 + kTouch) std::swap(hits[0], hits[1]);
            }
        }
        for (std::size_t k = 0; k < hits.size(); ++k) {
            cands.push_back({{hits[k].p.x, hits[k].p.y}, {}, crossingName(i, j, hits.size() > 1 ? static_cast<int>(k) + 1 : 0)});
            splits[i].push_back({hits[k].ta, cands.size() - 1});
            splits[j].push_back({hits[k].tb, cands.size() - 1});
        }
    }

    std::string crossingName(std::size_t i, std::size_t j, int index) const {
        const std::string& a = curves[i].id;
        const std::string& b = curves[j].id;
        std::string name = naturalLess(a, b) ? a + "*" + b : b + "*" + a;
        if (index > 0) name += "#" + std::to_string(index);
        return name;
    }

    // A crossing (index 0: the only one of the pair) at p, when p lies on both curves.
    void crossing(std::size_t i, std::size_t j, P2 p, int index) {
        double ti = 0.0, tj = 0.0;
        if (!onCurve(curves[i], p, ti) || !onCurve(curves[j], p, tj)) return;
        cands.push_back({p, {}, crossingName(i, j, index)});
        splits[i].push_back({ti, cands.size() - 1});
        splits[j].push_back({tj, cands.size() - 1});
    }

    // Two lines that cross in their inner parts (touching at an end is a cut by the end point).
    void lineLine(std::size_t i, std::size_t j) {
        const P2 a = curves[i].pa, b = curves[i].pb, c = curves[j].pa, d = curves[j].pb;
        const double d1 = cross(b - a, c - a), d2 = cross(b - a, d - a), d3 = cross(d - c, a - c), d4 = cross(d - c, b - c);
        if (!(((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0)))) return;
        crossing(i, j, a + (b - a) * (d3 / (d3 - d4)), 0);
    }

    // A line and a circle or arc: two crossings (#1 nearer p1 along the line), or one where the line is tangent.
    void lineRound(std::size_t li, std::size_t ki) {
        const Curve& l = curves[li];
        const Curve& k = curves[ki];
        const P2 d = l.pb - l.pa;
        const double l2 = dot(d, d);
        const double tf = dot(k.c - l.pa, d) / l2;
        const P2 foot = l.pa + d * tf;
        const double h = len(k.c - foot);
        if (h > k.r + kTouch) return;
        if (std::abs(h - k.r) <= kTouch) {
            crossing(li, ki, foot, 0);
            return;
        }
        const double s = std::sqrt(k.r * k.r - h * h) / std::sqrt(l2);
        const P2 first = l.pa + d * (tf - s), second = l.pa + d * (tf + s);
        crossing(li, ki, first, 1);
        crossing(li, ki, second, 2);
    }

    // Two circles or arcs: two crossings (#1 left of the line from the centre of the smaller id to the other centre),
    // or one where they are tangent. The same circle meets itself nowhere; only end points cut it.
    void roundRound(std::size_t i, std::size_t j) {
        const bool iFirst = naturalLess(curves[i].id, curves[j].id);
        const Curve& a = curves[iFirst ? i : j];
        const Curve& b = curves[iFirst ? j : i];
        const P2 v = b.c - a.c;
        const double d = len(v);
        if (d <= kTouch) return;  // concentric: the same circle, or circles that never meet
        if (d > a.r + b.r + kTouch || d < std::abs(a.r - b.r) - kTouch) return;
        const P2 u = v * (1.0 / d);
        if (std::abs(d - (a.r + b.r)) <= kTouch) {
            crossing(i, j, a.c + u * (a.r + (d - a.r - b.r) / 2.0), 0);
            return;
        }
        if (std::abs(d - std::abs(a.r - b.r)) <= kTouch) {
            // One inside the other, touching on the side of the smaller one; the point halfway between both rims.
            crossing(i, j, a.r >= b.r ? a.c + u * ((a.r + d + b.r) / 2.0) : a.c - u * ((a.r + b.r - d) / 2.0), 0);
            return;
        }
        const double m = (d * d + a.r * a.r - b.r * b.r) / (2.0 * d);
        const double h = std::sqrt(std::max(0.0, a.r * a.r - m * m));
        const P2 mid = a.c + u * m;
        const P2 left{-u.y, u.x};
        const P2 first = mid + left * h, second = mid - left * h;
        crossing(i, j, first, 1);
        crossing(i, j, second, 2);
    }
};

// ---- pieces and loops

// A piece of a curve between two vertices: straight, counter-clockwise on a circle from a to b, or a general curve from
// the parameter t0 at a to t1 at b (t1 > t0; beyond the period on a periodic curve).
struct Piece {
    std::string id, curve;
    bool arc = false;
    std::string a, b;  // vertex names
    P2 c;
    double r = 0.0, sweep = 0.0;
    bool alive = true;
    bool general = false;
    std::size_t src = 0;  // general: index of its curve
    double t0 = 0.0, t1 = 0.0;
};

// Lines, circles and arcs only; pieces with a general curve are compared by findRegions.
bool coincide(const Piece& p, const Piece& q) {
    if (p.arc != q.arc) return false;
    if (!p.arc) return true;  // two straight pieces between the same two vertices
    return p.a == q.a && p.b == q.b && len(p.c - q.c) <= kMerge && std::abs(p.r - q.r) <= kMerge;
}

// A traced loop with its geometry for the containment tests.
struct Traced {
    Loop loop;
    std::vector<P2> polygon;  // corner positions (line loops; the vertices of loops with arcs)
    bool hasArc = false;
    bool circle = false;
    P2 center;
    double radius = 0.0;
    int component = -1;
    double signedArea = 0.0;
    bool general = false;     // has a general curve: containment through `dense`
    std::vector<P2> dense;    // general: the loop as a fine polygon (made when first needed)
    double denseStep = 0.0;   // its chord deviation, mm
    std::vector<P2> probes;   // an outline: points on it to test against other loops (made when first needed)
    Box box;                  // holds the whole loop (not the smallest one that does)
};

// Largest extent of a set of points.
double extentOf(const std::vector<P2>& pts) {
    if (pts.empty()) return 0.0;
    double x0 = pts[0].x, y0 = pts[0].y, x1 = x0, y1 = y0;
    for (const P2& p : pts) {
        x0 = std::min(x0, p.x);
        y0 = std::min(y0, p.y);
        x1 = std::max(x1, p.x);
        y1 = std::max(y1, p.y);
    }
    return std::max(x1 - x0, y1 - y0);
}

// Widens a box, starting from an empty one, so that it holds the other one.
constexpr Box kNoBox{std::numeric_limits<double>::infinity(), std::numeric_limits<double>::infinity(), -std::numeric_limits<double>::infinity(),
                     -std::numeric_limits<double>::infinity()};
void widen(Box& a, const Box& b) { a = {std::min(a.x0, b.x0), std::min(a.y0, b.y0), std::max(a.x1, b.x1), std::max(a.y1, b.y1)}; }

// The loop as a fine polygon in walking order (the first point not repeated): lines by their start, circles and arcs and
// general curves cut to `step` mm of chord deviation.
std::vector<P2> densePolygon(const Loop& loop, double step) {
    std::vector<P2> pts;
    const auto ring = [&](P2 m, double r, double a0, double sweep, bool clockwise) {
        const double angle = std::min(0.2, 2.0 * std::acos(std::max(0.0, 1.0 - step / r)));
        const int n = std::max(1, static_cast<int>(std::ceil(sweep / std::max(angle, 1e-6))));
        for (int k = 0; k < n; ++k) {
            const double a = clockwise ? a0 - sweep * k / n : a0 + sweep * k / n;
            pts.push_back({m.x + r * std::cos(a), m.y + r * std::sin(a)});
        }
    };
    for (const LoopCurve& c : loop.curves) {
        if (c.general != GeneralCurve::None) {
            const curves::PlaneCurve g = curves::PlaneCurve::of(c);
            std::vector<PlanePoint> line = curves::polyline(g, c.t0, c.t1, step, 0.2);
            if (c.reversed) std::reverse(line.begin(), line.end());
            for (std::size_t k = 0; k + 1 < line.size(); ++k) pts.push_back({line[k].x, line[k].y});
        } else if (c.circle) {
            ring({c.center.x, c.center.y}, c.radius, 0.0, kTwoPi, false);
        } else if (c.arc) {
            const double a0 = std::atan2(c.start.y - c.center.y, c.start.x - c.center.x);
            ring({c.center.x, c.center.y}, c.radius, a0, c.sweep, c.clockwise);
        } else {
            pts.push_back({c.start.x, c.start.y});
        }
    }
    return pts;
}

// Distance of p from the closed polygon's edges.
double pointPolygonDistance(P2 p, const std::vector<P2>& poly) {
    double best = std::numeric_limits<double>::infinity();
    for (std::size_t i = 0; i < poly.size(); ++i) {
        const P2 a = poly[i], b = poly[(i + 1) % poly.size()];
        const P2 d = b - a;
        const double l2 = dot(d, d);
        const double t = l2 > 0.0 ? std::clamp(dot(p - a, d) / l2, 0.0, 1.0) : 0.0;
        best = std::min(best, len(p - (a + d * t)));
    }
    return best;
}

// Even-odd test of a point against a loop with arcs: every arc is cut into parts that run only up or only down (at its
// top and bottom points), so each part crosses the horizontal through p at most once.
bool insideLoop(P2 p, const Loop& loop) {
    bool in = false;
    const auto edge = [&](P2 a, P2 b, const std::function<double()>& xAt) {
        if ((a.y > p.y) != (b.y > p.y) && p.x < xAt()) in = !in;
    };
    for (const LoopCurve& c : loop.curves) {
        const P2 s{c.start.x, c.start.y}, e{c.end.x, c.end.y};
        if (!c.arc) {
            edge(s, e, [&] { return (e.x - s.x) * (p.y - s.y) / (e.y - s.y) + s.x; });
            continue;
        }
        // Counter-clockwise from `lo` over `sweep`, whichever way the loop walks it.
        const P2 m{c.center.x, c.center.y};
        const P2 lo = c.clockwise ? e : s, hi = c.clockwise ? s : e;
        const double a0 = std::atan2(lo.y - m.y, lo.x - m.x);
        std::vector<double> cuts;  // angles (from a0) of the top and bottom points inside the arc
        for (const double extreme : {kPi / 2.0, 3.0 * kPi / 2.0}) {
            const double rel = normAngle(extreme - a0);
            if (rel > 0.0 && rel < c.sweep) cuts.push_back(rel);
        }
        std::sort(cuts.begin(), cuts.end());
        P2 from = lo;
        double fromRel = 0.0;
        for (std::size_t k = 0; k <= cuts.size(); ++k) {
            const double toRel = k < cuts.size() ? cuts[k] : c.sweep;
            const P2 to = k < cuts.size() ? P2{m.x + c.radius * std::cos(a0 + toRel), m.y + c.radius * std::sin(a0 + toRel)} : hi;
            const double midAngle = a0 + (fromRel + toRel) / 2.0;
            const double side = std::cos(midAngle) >= 0.0 ? 1.0 : -1.0;
            edge(from, to, [&] { return m.x + side * std::sqrt(std::max(0.0, c.radius * c.radius - (p.y - m.y) * (p.y - m.y))); });
            from = to;
            fromRel = toRel;
        }
    }
    return in;
}

void rotateToSmallest(Loop& l) {
    if (l.curves.size() < 2) return;
    const auto first = std::min_element(l.curves.begin(), l.curves.end(), [](const LoopCurve& a, const LoopCurve& b) { return naturalLess(a.id, b.id); });
    std::rotate(l.curves.begin(), first, l.curves.end());
}

std::string sortedIds(const Loop& l) {
    std::vector<std::string> ids;
    for (const auto& c : l.curves) ids.push_back(c.id);
    sortKeyIds(ids);
    std::string s;
    for (const auto& id : ids) s += (s.empty() ? "" : ",") + id;
    return s;
}

} // namespace

bool naturalLess(const std::string& a, const std::string& b) {
    const auto [pa, na] = splitId(a);
    const auto [pb, nb] = splitId(b);
    if (na >= 0 && nb >= 0) {
        if (pa != pb) return pa < pb;
        if (na != nb) return na < nb;
    }
    return a < b;
}

void sortKeyIds(std::vector<std::string>& ids) {
    // std::sort needs a strict weak ordering; naturalLess is one on each of the two kinds of ids alone (prefix and number;
    // plain strings), not across them. Sorting each kind alone and merging them gives the order of naturalLess wherever it
    // has one (a merge of two sorted parts of a totally ordered set is that set in order).
    std::vector<std::string> numbered, other;
    for (std::string& id : ids) (splitId(id).second >= 0 ? numbered : other).push_back(std::move(id));
    std::sort(numbered.begin(), numbered.end(), naturalLess);
    std::sort(other.begin(), other.end());
    ids.clear();
    std::size_t a = 0, b = 0;
    while (a < numbered.size() || b < other.size()) {
        const bool fromOther = a == numbered.size() || (b < other.size() && naturalLess(other[b], numbered[a]));
        ids.push_back(std::move(fromOther ? other[b++] : numbered[a++]));
    }
}

std::vector<std::string> RegionInfo::outerIds() const {
    std::vector<std::string> r;
    for (const auto& c : outer.curves) r.push_back(c.curve);
    return r;
}

std::vector<std::vector<std::string>> RegionInfo::holeIds() const {
    std::vector<std::vector<std::string>> r;
    for (const auto& h : holes) {
        auto& ids = r.emplace_back();
        for (const auto& c : h.curves) ids.push_back(c.curve);
    }
    return r;
}

std::size_t LoopCurve::sections() const {
    if (general == GeneralCurve::None || corners.empty()) return 1;
    // A closed curve alone in its loop has as many sections as corners; a piece one more.
    return from.empty() ? corners.size() : corners.size() + 1;
}

std::size_t RegionInfo::curveCount() const {
    std::size_t n = 0;
    for (const auto& c : outer.curves) n += c.sections();
    for (const auto& h : holes)
        for (const auto& c : h.curves) n += c.sections();
    return n;
}

std::string elementOf(const std::string& curve) {
    if (sketch::isReserved(curve)) return curve;
    const std::size_t dot = curve.find('.');
    return dot == std::string::npos ? curve : curve.substr(0, dot);
}

std::map<std::string, std::string> pointGroups(const sketch::Sketch& s) {
    std::map<std::string, std::size_t> index;
    for (std::size_t i = 0; i < s.points.size(); ++i) index[s.points[i].id] = i;
    std::vector<std::size_t> parent(s.points.size());
    for (std::size_t i = 0; i < parent.size(); ++i) parent[i] = i;
    const std::function<std::size_t(std::size_t)> find = [&](std::size_t i) { return parent[i] == i ? i : parent[i] = find(parent[i]); };
    for (const auto& c : s.constraints) {
        if (c.type != sketch::ConstraintType::Coincident || !c.driving || c.refs.size() != 2) continue;
        const auto a = index.find(c.refs[0]), b = index.find(c.refs[1]);
        if (a == index.end() || b == index.end()) continue;
        const std::size_t ra = find(a->second), rb = find(b->second);
        // The earlier point in list order names the group.
        if (ra != rb) parent[std::max(ra, rb)] = std::min(ra, rb);
    }
    std::map<std::string, std::string> groups;
    for (std::size_t i = 0; i < s.points.size(); ++i) groups[s.points[i].id] = s.points[find(i)].id;
    return groups;
}

NestingWork& nestingWork() {
    static thread_local NestingWork work;
    return work;
}

ProfileResult findRegions(const sketch::Sketch& s, const std::vector<sketch::Arc>& extraArcs, const CancelCheck& cancelled) {
    // Asked before every piece of work that can take milliseconds, and every so many steps of the quick ones.
    const auto stopWhenCancelled = [&] { throwIfCancelled(cancelled, "Finding the regions of the sketch"); };
    ProfileResult result;
    const auto groups = pointGroups(s);
    std::map<std::string, P2> pos;
    for (const auto& p : s.points) pos[p.id] = {p.x, p.y};
    const auto at = [&](const std::string& group) { return pos.at(group); };

    // ---- the curves: lines (a line that collapsed to a point bounds nothing), circles, arcs
    Arrangement arr;
    std::vector<Curve>& curves = arr.curves;
    for (const auto& l : s.lines) {
        if (l.construction || l.centerline) continue;
        const std::string a = groups.at(l.p1), b = groups.at(l.p2);
        if (a == b || len(at(a) - at(b)) <= kTouch) continue;
        Curve k;
        k.id = l.id;
        k.a = a;
        k.b = b;
        k.pa = at(a);
        k.pb = at(b);
        k.box = {std::min(k.pa.x, k.pb.x), std::min(k.pa.y, k.pb.y), std::max(k.pa.x, k.pb.x), std::max(k.pa.y, k.pb.y)};
        curves.push_back(std::move(k));
    }
    const std::size_t firstCircle = curves.size();
    for (const auto& c : s.circles) {
        if (c.construction) continue;
        Curve k;
        k.kind = Kind::Circle;
        k.id = c.id;
        k.c = at(groups.at(c.center));
        k.r = c.radius;
        k.box = {k.c.x - k.r, k.c.y - k.r, k.c.x + k.r, k.c.y + k.r};
        curves.push_back(std::move(k));
    }
    const std::size_t firstArc = curves.size();
    for (const auto* list : {&s.arcs, &extraArcs})
        for (const auto& a : *list) {
            // The projected arcs come as extraArcs (SketchInput::arcs); the solved sketch holds them too, as fixed arcs.
            if (a.construction || (list == &s.arcs && a.fixed)) continue;
            Curve k;
            k.kind = Kind::Arc;
            k.id = a.id;
            k.a = groups.at(a.start);
            k.b = groups.at(a.end);
            k.pa = at(k.a);
            k.pb = at(k.b);
            k.c = at(groups.at(a.center));
            k.r = a.radius;
            if (!(k.r > 0.0) || k.a == k.b || len(k.pa - k.pb) <= kTouch) continue;
            k.t0 = normAngle(std::atan2(k.pa.y - k.c.y, k.pa.x - k.c.x));
            k.sweep = normAngle(std::atan2(k.pb.y - k.c.y, k.pb.x - k.c.x) - k.t0);
            if (k.sweep <= 0.0) continue;
            // The box of the whole circle: only used to skip pairs that cannot meet.
            k.box = {k.c.x - k.r, k.c.y - k.r, k.c.x + k.r, k.c.y + k.r};
            curves.push_back(std::move(k));
        }
    // ---- general curves: ellipses, splines, conics, text outlines (none: everything below runs exactly as before them)
    const std::size_t firstGeneral = curves.size();
    std::vector<std::vector<curves::TextOutline>> texts;  // the outlines of every text taking part, for the nonzero rule
    {
        const auto addGeneral = [&](Curve k) {
            try {
                k.kind = Kind::General;
                if (k.general == GeneralCurve::BSpline) k.geom = std::make_shared<curves::PlaneCurve>(curves::PlaneCurve::bspline(k.bspline));
                else if (k.trimmed) k.geom = std::make_shared<curves::PlaneCurve>(curves::PlaneCurve::ellipseArc(k.ellipse, k.trimT0, k.trimT1));
                else k.geom = std::make_shared<curves::PlaneCurve>(curves::PlaneCurve::ellipse(k.ellipse));
                k.closed = k.geom->periodic();
                if (k.general == GeneralCurve::BSpline) k.corners = curves::corners(k.bspline, kCornerAngle);
                double x0 = 0.0, y0 = 0.0, x1 = 0.0, y1 = 0.0;
                k.geom->box(x0, y0, x1, y1);
                k.box = {x0, y0, x1, y1};
                // The ends of an ellipse arc are its points, as for lines and arcs (a spline's end is its pole, a conic's its
                // start and end: the curve passes through them).
                if (!k.closed && !k.trimmed) {
                    k.pa = pointAt(*k.geom, k.geom->first());
                    k.pb = pointAt(*k.geom, k.geom->last());
                }
                curves.push_back(std::move(k));
            } catch (const Standard_Failure&) {
                // Data the kernel refuses (the document checks make this rare): the curve bounds nothing.
            } catch (const std::invalid_argument&) {
            }
        };
        const auto bsplineOver = [&](const std::vector<std::string>& ids, std::vector<double> weights) {
            LoopBSpline b;
            for (const auto& id : ids) {
                const P2 p = at(groups.at(id));
                b.poles.push_back({p.x, p.y});
            }
            b.weights = weights.empty() ? std::vector<double>(ids.size(), 1.0) : std::move(weights);
            return b;
        };
        for (const auto& e : s.ellipses) {
            if (e.construction) continue;
            const P2 m = at(groups.at(e.center)), major = at(groups.at(e.majorEnd)), minor = at(groups.at(e.minorEnd));
            Curve k;
            k.id = e.id;
            k.general = GeneralCurve::Ellipse;
            k.ellipse.center = plain(m);
            k.ellipse.major = len(major - m);
            k.ellipse.minor = len(minor - m);
            if (!(k.ellipse.major > k.ellipse.minor && k.ellipse.minor > kTouch)) continue;
            k.ellipse.axis = plain((major - m) * (1.0 / k.ellipse.major));
            k.ref = m;
            addGeneral(std::move(k));
        }
        // Ellipse arcs: the whole ellipse of three points, the arc from the parameter of its start to that of its end (counter-
        // clockwise, as an Arc). Like an Arc, one whose ends are one point group, or whose ends have no length between them,
        // bounds nothing.
        for (const auto& e : s.ellipseArcs) {
            if (e.construction) continue;
            const P2 m = at(groups.at(e.center)), major = at(groups.at(e.majorEnd)), minor = at(groups.at(e.minorEnd));
            Curve k;
            k.id = e.id;
            k.general = GeneralCurve::Ellipse;
            k.ellipse.center = plain(m);
            k.ellipse.major = len(major - m);
            k.ellipse.minor = len(minor - m);
            if (!(k.ellipse.major > k.ellipse.minor && k.ellipse.minor > kTouch)) continue;
            const P2 axis = (major - m) * (1.0 / k.ellipse.major);
            k.ellipse.axis = plain(axis);
            k.ref = m;
            k.a = groups.at(e.start);
            k.b = groups.at(e.end);
            k.pa = at(k.a);
            k.pb = at(k.b);
            if (k.a == k.b || len(k.pa - k.pb) <= kTouch) continue;
            // The parameter of a point: its coordinates along the axes, scaled to the unit circle (the point lies on the
            // ellipse, the solver keeps it there).
            const P2 perp{-axis.y, axis.x};
            const auto paramOf = [&](P2 p) {
                const P2 d = p - m;
                return std::atan2(dot(d, perp) / k.ellipse.minor, dot(d, axis) / k.ellipse.major);
            };
            const double ts = paramOf(k.pa), sweep = normAngle(paramOf(k.pb) - ts);
            if (!(sweep > 0.0)) continue;
            k.trimmed = true;
            k.trimT0 = normAngle(ts);
            k.trimT1 = k.trimT0 + sweep;
            addGeneral(std::move(k));
        }
        for (const auto& sp : s.splines) {
            if (sp.construction) continue;
            Curve k;
            k.id = sp.id;
            k.general = GeneralCurve::BSpline;
            k.bspline = bsplineOver(sp.poles, {});
            k.bspline.knots = sp.knots;
            k.bspline.mults = sp.mults;
            k.bspline.degree = sp.degree;
            k.bspline.periodic = sp.periodic;
            for (const PlanePoint& pole : k.bspline.poles) k.ref = k.ref + P2{pole.x, pole.y} * (1.0 / static_cast<double>(k.bspline.poles.size()));
            if (!sp.periodic) {
                k.a = groups.at(sp.poles.front());
                k.b = groups.at(sp.poles.back());
            }
            addGeneral(std::move(k));
        }
        for (const auto& c : s.conics) {
            if (c.construction || !(c.rho > 0.0 && c.rho < 1.0)) continue;
            Curve k;
            k.id = c.id;
            k.general = GeneralCurve::BSpline;
            k.bspline = bsplineOver({c.start, c.apex, c.end}, {1.0, c.rho / (1.0 - c.rho), 1.0});
            k.bspline.knots = {0.0, 1.0};
            k.bspline.mults = {3, 3};
            k.bspline.degree = 2;
            k.a = groups.at(c.start);
            k.b = groups.at(c.end);
            addGeneral(std::move(k));
        }
        for (const auto& t : s.texts) {
            if (t.construction) continue;
            std::vector<std::size_t> kept;
            std::vector<curves::TextOutline> outlines = curves::textOutlines(t, plain(at(groups.at(t.anchor))), plain(at(groups.at(t.direction))), &kept);
            if (outlines.empty()) continue;
            const int index = static_cast<int>(texts.size());
            const P2 anchor = at(groups.at(t.anchor)), towards = at(groups.at(t.direction));
            const P2 u = (towards - anchor) * (1.0 / len(towards - anchor)), v{-u.y, u.x};
            for (std::size_t o = 0; o < outlines.size(); ++o) {
                Curve k;
                k.id = t.id + "." + std::to_string(kept[o]);
                k.general = GeneralCurve::BSpline;
                k.bspline = outlines[o].spline;
                k.text = index;
                // The centre of the outline's frame in the text frame (x along the baseline, y to its left), placed like the outline.
                const sketch::TextContour& contour = t.contours[kept[o]];
                double x0 = contour.startX, x1 = x0, y0 = contour.startY, y1 = y0;
                const auto widen = [&](double x, double y) {
                    x0 = std::min(x0, x);
                    x1 = std::max(x1, x);
                    y0 = std::min(y0, y);
                    y1 = std::max(y1, y);
                };
                for (const sketch::TextSegment& seg : contour.segments) {
                    widen(seg.x, seg.y);
                    if (seg.kind != sketch::SegmentKind::Line) widen(seg.c1x, seg.c1y);
                    if (seg.kind == sketch::SegmentKind::Cubic) widen(seg.c2x, seg.c2y);
                }
                k.ref = anchor + u * (0.5 * (x0 + x1)) + v * (0.5 * (y0 + y1));
                addGeneral(std::move(k));
            }
            texts.push_back(std::move(outlines));
        }
    }
    // Every open general curve has its end groups (spline poles, conic start and end); without them it could not be cut.
    for (std::size_t i = firstGeneral; i < curves.size(); ++i)
        if (!curves[i].closed && (curves[i].a.empty() || curves[i].b.empty())) curves[i].alive = false;
    arr.splits.resize(curves.size());

    // ---- circles on top of each other count once
    {
        std::vector<std::size_t> order;
        for (std::size_t i = firstCircle; i < firstArc; ++i) order.push_back(i);
        std::sort(order.begin(), order.end(), [&](std::size_t x, std::size_t y) { return curves[x].c.x != curves[y].c.x ? curves[x].c.x < curves[y].c.x : x < y; });
        for (std::size_t a = 0; a < order.size(); ++a)
            for (std::size_t b = a + 1; b < order.size() && curves[order[b]].c.x - curves[order[a]].c.x <= kTouch; ++b) {
                Curve& x = curves[order[a]];
                Curve& y = curves[order[b]];
                if (!x.alive || !y.alive || len(x.c - y.c) > kTouch || std::abs(x.r - y.r) > kTouch) continue;
                (before(x.id, y.id) ? y : x).alive = false;
            }
    }

    // ---- where the curves meet: pairs found by sweeping over the boxes sorted by their left edge
    {
        std::vector<std::size_t> order;
        for (std::size_t i = 0; i < curves.size(); ++i)
            if (curves[i].alive) order.push_back(i);
        std::sort(order.begin(), order.end(), [&](std::size_t x, std::size_t y) { return curves[x].box.x0 != curves[y].box.x0 ? curves[x].box.x0 < curves[y].box.x0 : x < y; });
        const auto everyPair = [&](const auto& use) {
            std::size_t quick = 0;
            for (std::size_t a = 0; a < order.size(); ++a) {
                const Box boxA = curves[order[a]].box;
                for (std::size_t b = a + 1; b < order.size() && curves[order[b]].box.x0 <= boxA.x1 + kBoxGap; ++b) {
                    if (apart(boxA, curves[order[b]].box)) continue;
                    if (curves[order[a]].kind == Kind::General || curves[order[b]].kind == Kind::General || ++quick % 256 == 0) stopWhenCancelled();
                    use(std::min(order[a], order[b]), std::max(order[a], order[b]));
                }
            }
        };
        if (firstGeneral < curves.size()) {
            // Leaving out the search for touching places can move a crossing by the last digit (1e-14 mm), since the search sometimes gives
            // the nearer of two equal answers. That never matters, except where curves lie on top of each other: their pieces leave a vertex
            // in the same direction with the same curvature, the last digit decides their order there and with it the regions and their
            // names. So every pair with such a curve is searched, and a stored sketch keeps the names it has.
            std::vector<char> onTop(curves.size(), 0);
            everyPair([&](std::size_t i, std::size_t j) {
                if (arr.lookAt(i, j)) onTop[i] = onTop[j] = 1;
            });
            if (std::find(onTop.begin(), onTop.end(), 1) != onTop.end())
                everyPair([&](std::size_t i, std::size_t j) {
                    if (onTop[i] || onTop[j]) arr.searchLater(i, j);
                });
        }
        everyPair([&](std::size_t i, std::size_t j) { arr.meet(i, j); });
    }
    // General curves that cross themselves (a figure of eight, the overlapping strokes of a letter's outline).
    for (std::size_t i = firstGeneral; i < curves.size(); ++i)
        if (curves[i].alive) {
            stopWhenCancelled();
            arr.selfCrossings(i);
        }
    // Every end point is a vertex, also where nothing else meets it.
    for (const Curve& k : curves)
        if (k.alive && k.kind != Kind::Circle && !k.closed) {
            arr.groupCand(k.a, k.pa);
            arr.groupCand(k.b, k.pb);
        }

    stopWhenCancelled();
    // ---- vertices: candidates closer than kMerge (point groups: kTouch) are one vertex
    const std::vector<Cand>& cands = arr.cands;
    std::vector<std::size_t> parent(cands.size());
    for (std::size_t i = 0; i < parent.size(); ++i) parent[i] = i;
    const auto find = [&](std::size_t i) {
        while (parent[i] != i) i = parent[i] = parent[parent[i]];
        return i;
    };
    {
        std::map<std::pair<long long, long long>, std::vector<std::size_t>> grid;
        const auto cell = [](double v) { return static_cast<long long>(std::floor(v / kMerge)); };
        for (std::size_t i = 0; i < cands.size(); ++i) {
            const long long cx = cell(cands[i].p.x), cy = cell(cands[i].p.y);
            for (long long dx = -1; dx <= 1; ++dx)
                for (long long dy = -1; dy <= 1; ++dy) {
                    const auto it = grid.find({cx + dx, cy + dy});
                    if (it == grid.end()) continue;
                    for (const std::size_t j : it->second) {
                        const double limit = !cands[i].group.empty() && !cands[j].group.empty() ? kTouch : kMerge;
                        if (len(cands[i].p - cands[j].p) <= limit) parent[find(i)] = find(j);
                    }
                }
            grid[{cx, cy}].push_back(i);
        }
    }
    // The name of a vertex: the smallest point group in it, otherwise the smallest crossing; its position is that one's.
    std::map<std::size_t, std::size_t> namer;  // root -> candidate that names it
    for (std::size_t i = 0; i < cands.size(); ++i) {
        const auto [it, added] = namer.try_emplace(find(i), i);
        if (added) continue;
        const Cand& now = cands[it->second];
        const Cand& c = cands[i];
        const bool better = c.group.empty() != now.group.empty() ? !c.group.empty()
                                                                  : naturalLess(c.group.empty() ? c.crossing : c.group, now.group.empty() ? now.crossing : now.group);
        if (better) it->second = i;
    }
    std::map<std::size_t, std::string> vname;
    std::map<std::string, P2> vpos;
    for (const auto& [root, i] : namer) {
        std::string name = cands[i].group.empty() ? cands[i].crossing : cands[i].group;
        // Ids never contain each other's crossing names in practice; should two vertices still get one name, the later
        // one is told apart so no name is given twice.
        for (int n = 2; vpos.count(name); ++n) name = (cands[i].group.empty() ? cands[i].crossing : cands[i].group) + "+" + std::to_string(n);
        vname[root] = name;
        vpos[name] = cands[i].p;
    }
    const auto vertexOf = [&](std::size_t cand) -> const std::string& { return vname.at(find(cand)); };
    const auto at2 = [&](const std::string& v) { return vpos.at(v); };

    // ---- pieces: every curve cut at its vertices in order; pieces on top of each other count once
    std::vector<Piece> edges;
    std::map<std::pair<std::string, std::string>, std::vector<std::size_t>> between;
    // Distance of a point from a piece (circles and arcs: from the whole circle; only used for pieces between the same
    // vertices). A general piece is measured on its own range: the two pieces of an ellipse cut twice lie on the same
    // curve but not on top of each other.
    const auto distanceTo = [&](const Piece& q, P2 p) {
        if (q.general) {
            double t = 0.0, d = 0.0;
            return curves::nearest(*curves[q.src].geom, plain(p), q.t0, q.t1, t, d) ? d : std::numeric_limits<double>::infinity();
        }
        if (q.arc) return std::abs(len(p - q.c) - q.r);
        const P2 a = at2(q.a), b = at2(q.b), d = b - a;
        const double l2 = dot(d, d);
        const double t = l2 > 0.0 ? std::clamp(dot(p - a, d) / l2, 0.0, 1.0) : 0.0;
        return len(p - (a + d * t));
    };
    // Two pieces between the same vertices on top of each other: with a general curve, three inner points of each lie on
    // the other.
    const auto onTop = [&](const Piece& p, const Piece& q) {
        if (!p.general && !q.general) return coincide(p, q);
        const auto inner = [&](const Piece& x, double f) {
            if (x.general) return pointAt(*curves[x.src].geom, x.t0 + (x.t1 - x.t0) * f);
            if (!x.arc) return at2(x.a) + (at2(x.b) - at2(x.a)) * f;
            const P2 r = at2(x.a) - x.c;
            const double a = std::atan2(r.y, r.x) + x.sweep * f;
            return x.c + P2{std::cos(a), std::sin(a)} * x.r;
        };
        for (const double f : {0.25, 0.5, 0.75})
            if (distanceTo(q, inner(p, f)) > 10.0 * kMerge || distanceTo(p, inner(q, f)) > 10.0 * kMerge) return false;
        return true;
    };
    const auto addPiece = [&](Piece p) {
        auto& list = between[p.a < p.b ? std::pair{p.a, p.b} : std::pair{p.b, p.a}];
        for (const std::size_t k : list)
            if (onTop(edges[k], p)) {
                if (before(p.curve, edges[k].curve)) edges[k] = std::move(p);
                return;
            }
        list.push_back(edges.size());
        edges.push_back(std::move(p));
    };
    const auto angleAt = [&](const std::string& v, P2 c) {
        const P2 d = at2(v) - c;
        return std::atan2(d.y, d.x);
    };
    std::vector<const Curve*> wholeCircles;
    std::vector<std::size_t> wholeGenerals;  // closed general curves nothing cuts
    for (std::size_t k = 0; k < curves.size(); ++k) {
        const Curve& cu = curves[k];
        if (!cu.alive) continue;
        stopWhenCancelled();
        std::vector<Split> sp = arr.splits[k];
        std::stable_sort(sp.begin(), sp.end(), [](const Split& x, const Split& y) { return x.t < y.t; });
        std::vector<std::string> verts;
        const auto push = [&](const std::string& v) {
            if (verts.empty() || verts.back() != v) verts.push_back(v);
        };
        if (cu.kind == Kind::General) {
            // Cuts in parameter order. Two cuts at one vertex are one cut when the curve between them has no length there
            // (the same place found twice); otherwise the curve between them is a piece from that vertex back to it (a
            // loop of a curve crossing itself).
            const curves::PlaneCurve& g = *cu.geom;
            struct Cut {
                double t;
                std::string v;
            };
            std::vector<Cut> cuts;
            const auto degenerate = [&](const Cut& x, double t1) {
                const P2 p = at2(x.v);
                return len(pointAt(g, (x.t + t1) / 2.0) - p) <= 10.0 * kMerge && len(pointAt(g, t1) - p) <= 10.0 * kMerge;
            };
            const auto addCut = [&](double t, const std::string& v) {
                if (!cuts.empty() && cuts.back().v == v && degenerate(cuts.back(), t)) return;
                cuts.push_back({t, v});
            };
            if (!cu.closed) addCut(g.first(), vertexOf(arr.groupCand(cu.a, cu.pa)));
            for (const Split& x : sp) addCut(x.t, vertexOf(x.cand));
            if (!cu.closed) {
                const std::string& last = vertexOf(arr.groupCand(cu.b, cu.pb));
                // The end is always a cut of its own: a cut just before it at the same vertex gives way.
                if (!cuts.empty() && cuts.back().v == last && cuts.size() > 1 && degenerate(cuts.back(), g.last())) cuts.pop_back();
                cuts.push_back({g.last(), last});
            } else if (cuts.size() > 1 && cuts.back().v == cuts.front().v && degenerate(cuts.back(), cuts.front().t + g.period())) {
                cuts.pop_back();
            }
            if (cuts.empty()) {
                wholeGenerals.push_back(k);
                continue;
            }
            const std::size_t count = cu.closed ? cuts.size() : cuts.size() - 1;
            const bool whole = !cu.closed && count == 1;
            std::map<std::string, int> seen;  // a curve crossing itself has several pieces between the same two vertices
            for (std::size_t i = 0; i < count; ++i) {
                Piece p;
                p.curve = cu.id;
                p.general = true;
                p.src = k;
                p.a = cuts[i].v;
                p.b = cuts[(i + 1) % cuts.size()].v;
                p.t0 = cuts[i].t;
                p.t1 = i + 1 < cuts.size() ? cuts[i + 1].t : cuts[0].t + g.period();
                if (!(p.t1 > p.t0)) continue;
                p.id = whole ? cu.id : cu.id + "[" + p.a + "~" + p.b + "]";
                // The second and later piece with the same name (in parameter order) get +2, +3 ..., like vertices.
                if (const int n = ++seen[p.id]; n > 1) p.id += "+" + std::to_string(n);
                addPiece(std::move(p));
            }
            continue;
        }
        if (cu.kind == Kind::Circle) {
            for (const Split& x : sp) push(vertexOf(x.cand));
            if (verts.size() > 1 && verts.back() == verts.front()) verts.pop_back();
            if (verts.empty()) {
                wholeCircles.push_back(&cu);
                continue;
            }
            for (std::size_t i = 0; i < verts.size(); ++i) {
                Piece p;
                p.curve = cu.id;
                p.arc = true;
                p.a = verts[i];
                p.b = verts[(i + 1) % verts.size()];
                p.id = cu.id + "[" + p.a + "~" + p.b + "]";
                p.c = cu.c;
                p.r = cu.r;
                p.sweep = verts.size() == 1 ? kTwoPi : normAngle(angleAt(p.b, cu.c) - angleAt(p.a, cu.c));
                if (p.sweep <= 0.0) p.sweep = kTwoPi;
                addPiece(std::move(p));
            }
            continue;
        }
        const std::string& first = vertexOf(arr.groupCand(cu.a, cu.pa));
        const std::string& last = vertexOf(arr.groupCand(cu.b, cu.pb));
        push(first);
        for (const Split& x : sp) push(vertexOf(x.cand));
        push(last);
        const bool whole = verts.size() == 2 && verts.front() == first && verts.back() == last;
        for (std::size_t i = 0; i + 1 < verts.size(); ++i) {
            Piece p;
            p.curve = cu.id;
            p.a = verts[i];
            p.b = verts[i + 1];
            if (p.a == p.b) continue;
            p.id = whole ? cu.id : cu.id + "[" + p.a + "~" + p.b + "]";
            if (cu.kind == Kind::Arc) {
                p.arc = true;
                p.c = cu.c;
                p.r = cu.r;
                p.sweep = normAngle(angleAt(p.b, cu.c) - angleAt(p.a, cu.c));
                if (p.sweep <= 0.0) continue;
            }
            addPiece(std::move(p));
        }
    }

    // ---- texts by the nonzero rule: a piece of an outline with the inside of its text on both sides goes (overlapping
    // strokes of one letter become one area). Each side is probed just beside the middle of the piece's longest knot span
    // (never on a corner), counting along a ray pointing away from the piece.
    const auto insideOnBothSides = [&](const Curve& cu, double t0, double t1) {
        const curves::PlaneCurve& g = *cu.geom;
        double lo = t0, hi = t0;
        for (double from = t0; from < t1;) {
            const double to = std::min(t1, std::floor(from + 1e-9) + 1.0);  // text outlines have the knots 0, 1, 2, ...
            if (to - from > hi - lo) {
                lo = from;
                hi = to;
            }
            from = to;
        }
        PlanePoint p, d1, d2;
        g.d2((lo + hi) / 2.0, p, d1, d2);
        const double n = std::hypot(d1.x, d1.y);
        if (!(n > 0.0)) return false;
        const PlanePoint left{-d1.y / n, d1.x / n}, right{d1.y / n, -d1.x / n};
        const auto& outlines = texts[static_cast<std::size_t>(cu.text)];
        const int wl = curves::winding(outlines, {p.x + left.x * kSideProbe, p.y + left.y * kSideProbe}, left);
        const int wr = curves::winding(outlines, {p.x + right.x * kSideProbe, p.y + right.y * kSideProbe}, right);
        return wl != 0 && wr != 0;
    };
    for (Piece& e : edges)
        if (e.alive && e.general && curves[e.src].text >= 0 && insideOnBothSides(curves[e.src], e.t0, e.t1)) e.alive = false;
    // An outline that nothing cuts and that lies inside another one of its text turning the same way.
    std::erase_if(wholeGenerals, [&](std::size_t k) {
        const Curve& cu = curves[k];
        return cu.text >= 0 && insideOnBothSides(cu, cu.geom->first(), cu.geom->first() + cu.geom->period());
    });

    // ---- drop loose ends and bridges until nothing changes
    for (bool changed = true; changed;) {
        stopWhenCancelled();
        changed = false;
        for (bool stripped = true; stripped;) {
            stripped = false;
            std::map<std::string, int> degree;
            for (const auto& e : edges)
                if (e.alive) {
                    ++degree[e.a];
                    ++degree[e.b];
                }
            for (auto& e : edges)
                if (e.alive && (degree[e.a] < 2 || degree[e.b] < 2)) {
                    e.alive = false;
                    stripped = changed = true;
                }
        }
        // Bridges (Tarjan): an edge whose removal disconnects its ends bounds no area on either side. Depth-first with
        // an explicit stack: a long chain of pieces would overflow the call stack.
        std::map<std::string, std::vector<std::size_t>> adj;
        for (std::size_t i = 0; i < edges.size(); ++i)
            if (edges[i].alive) {
                adj[edges[i].a].push_back(i);
                adj[edges[i].b].push_back(i);
            }
        std::map<std::string, int> order, low;
        int counter = 0;
        std::vector<std::size_t> bridges;
        struct Visit {
            std::string v;
            std::size_t via;   // the edge it was reached over
            std::size_t next;  // the next of its edges to look at
        };
        for (const auto& [first, unused] : adj) {
            (void)unused;
            if (order.count(first)) continue;
            order[first] = low[first] = ++counter;
            std::vector<Visit> stack{{first, static_cast<std::size_t>(-1), 0}};
            while (!stack.empty()) {
                const std::string v = stack.back().v;
                const std::vector<std::size_t>& list = adj[v];
                if (stack.back().next < list.size()) {
                    const std::size_t ei = list[stack.back().next++];
                    if (ei == stack.back().via) continue;
                    const std::string w = edges[ei].a == v ? edges[ei].b : edges[ei].a;
                    if (!order.count(w)) {
                        order[w] = low[w] = ++counter;
                        stack.push_back({w, ei, 0});
                    } else {
                        low[v] = std::min(low[v], order[w]);
                    }
                    continue;
                }
                const Visit done = stack.back();
                stack.pop_back();
                if (stack.empty()) continue;
                const std::string& up = stack.back().v;
                low[up] = std::min(low[up], low[done.v]);
                if (low[done.v] > order[up]) bridges.push_back(done.via);
            }
        }
        for (std::size_t ei : bridges) {
            edges[ei].alive = false;
            changed = true;
        }
    }

    // ---- components (union of vertices over the remaining edges)
    std::map<std::string, std::string> comp;
    const auto root = [&](const std::string& g) {
        std::string r = g;
        for (auto it = comp.find(r); it != comp.end() && it->second != r; it = comp.find(r)) r = it->second;
        // Every vertex on the way points at the root from now on.
        for (std::string step = g; step != r;) {
            auto it = comp.find(step);
            step = it->second;
            it->second = r;
        }
        return r;
    };
    for (const auto& e : edges)
        if (e.alive) {
            comp.try_emplace(e.a, e.a);
            comp.try_emplace(e.b, e.b);
            const std::string ra = root(e.a), rb = root(e.b);
            if (ra != rb) comp[ra] = rb;
        }
    std::map<std::string, int> componentIndex;
    for (const auto& [g, unused] : comp) {
        (void)unused;
        componentIndex.try_emplace(root(g), static_cast<int>(componentIndex.size()));
    }

    // ---- faces over half-edges; half-edge 2i runs a -> b, 2i + 1 runs b -> a
    std::map<std::string, std::vector<std::size_t>> out;
    const auto fromOf = [&](std::size_t h) -> const std::string& { return h % 2 == 0 ? edges[h / 2].a : edges[h / 2].b; };
    const auto toOf = [&](std::size_t h) -> const std::string& { return h % 2 == 0 ? edges[h / 2].b : edges[h / 2].a; };
    for (std::size_t i = 0; i < edges.size(); ++i)
        if (edges[i].alive) {
            out[edges[i].a].push_back(2 * i);
            out[edges[i].b].push_back(2 * i + 1);
        }
    for (auto& [v, list] : out) {
        const P2 o = at2(v);
        // Direction of each half-edge where it leaves the vertex, and how it bends (to the left > 0).
        struct Leave {
            std::size_t h;
            double angle, bend;
        };
        std::vector<Leave> leave;
        bool anyArc = false;
        for (const std::size_t h : list) {
            const Piece& e = edges[h / 2];
            double angle = 0.0, bend = 0.0;
            if (e.general) {
                anyArc = true;
                PlanePoint dir;
                const bool forward = h % 2 == 0;
                curves[e.src].geom->leave(forward ? e.t0 : e.t1, forward, dir, bend);
                angle = std::atan2(dir.y, dir.x);
            } else if (!e.arc) {
                const P2 d = at2(toOf(h)) - o;
                angle = std::atan2(d.y, d.x);
            } else {
                anyArc = true;
                const P2 radial = o - e.c;
                const bool ccw = h % 2 == 0;
                angle = ccw ? std::atan2(radial.x, -radial.y) : std::atan2(-radial.x, radial.y);
                bend = ccw ? 1.0 / e.r : -1.0 / e.r;
            }
            leave.push_back({h, angle, bend});
        }
        if (!anyArc) {
            std::sort(list.begin(), list.end(), [&](std::size_t x, std::size_t y) {
                const P2 dx = at2(toOf(x)) - o, dy = at2(toOf(y)) - o;
                const double ax = std::atan2(dx.y, dx.x), ay = std::atan2(dy.y, dy.x);
                return ax != ay ? ax < ay : x < y;
            });
            continue;
        }
        // Directions just below -pi continue after +pi, so tangent pieces on both sides of that cut stay together.
        for (Leave& l : leave)
            if (l.angle < -kPi + kTangent) l.angle += kTwoPi;
        std::sort(leave.begin(), leave.end(), [](const Leave& x, const Leave& y) { return x.angle != y.angle ? x.angle < y.angle : x.h < y.h; });
        // Runs of pieces that leave in the same direction (tangent to each other) are ordered by how they bend: the one
        // bending most to the right comes first counter-clockwise.
        for (std::size_t i = 0; i < leave.size();) {
            std::size_t j = i + 1;
            while (j < leave.size() && leave[j].angle - leave[j - 1].angle <= kTangent) ++j;
            std::stable_sort(leave.begin() + static_cast<std::ptrdiff_t>(i), leave.begin() + static_cast<std::ptrdiff_t>(j),
                             [](const Leave& x, const Leave& y) { return x.bend < y.bend; });
            i = j;
        }
        for (std::size_t i = 0; i < leave.size(); ++i) list[i] = leave[i].h;
    }
    std::vector<Traced> bounded;
    std::map<int, Traced> boundary;  // per component: its outer boundary (negative face), as a hole loop
    std::set<std::size_t> used;
    for (std::size_t i = 0; i < edges.size(); ++i) {
        if (!edges[i].alive) continue;
        if (i % 64 == 0) stopWhenCancelled();
        for (std::size_t start : {2 * i, 2 * i + 1}) {
            if (used.count(start)) continue;
            Traced t;
            t.box = kNoBox;
            double arcArea = 0.0;
            std::size_t h = start;
            do {
                used.insert(h);
                const Piece& e = edges[h / 2];
                LoopCurve lc;
                lc.id = e.id;
                lc.curve = e.curve;
                lc.from = fromOf(h);
                lc.to = toOf(h);
                lc.start = plain(at2(lc.from));
                lc.end = plain(at2(lc.to));
                widen(t.box, {lc.start.x, lc.start.y, lc.start.x, lc.start.y});
                if (e.arc) {
                    widen(t.box, {e.c.x - e.r, e.c.y - e.r, e.c.x + e.r, e.c.y + e.r});
                    lc.arc = true;
                    lc.clockwise = h % 2 == 1;
                    lc.center = plain(e.c);
                    lc.radius = e.r;
                    lc.sweep = e.sweep;
                    // The circular segment between the chord and the arc.
                    const double segment = 0.5 * e.r * e.r * (e.sweep - std::sin(e.sweep));
                    arcArea += lc.clockwise ? -segment : segment;
                    t.hasArc = true;
                } else if (e.general) {
                    const Curve& cu = curves[e.src];
                    widen(t.box, cu.box);
                    lc.general = cu.general;
                    lc.ellipse = cu.ellipse;
                    lc.bspline = cu.bspline;
                    lc.t0 = e.t0;
                    lc.t1 = e.t1;
                    lc.reversed = h % 2 == 1;
                    lc.corners = cornersWithin(cu, e.t0, e.t1, false);
                    // The area between the chord and the curve, like the circular segment of an arc.
                    const double segment = curves::chordArea(*cu.geom, e.t0, e.t1);
                    arcArea += lc.reversed ? -segment : segment;
                    t.general = true;
                }
                t.loop.curves.push_back(std::move(lc));
                t.polygon.push_back(at2(fromOf(h)));
                const auto& list = out.at(toOf(h));
                const std::size_t twin = h ^ 1u;
                const std::size_t k = static_cast<std::size_t>(std::find(list.begin(), list.end(), twin) - list.begin());
                h = list[(k + list.size() - 1) % list.size()];
            } while (h != start && t.loop.curves.size() <= 2 * edges.size());
            t.signedArea = polygonArea(t.polygon);
            if (t.hasArc || t.general) t.signedArea += arcArea;
            t.loop.area = std::abs(t.signedArea);
            t.component = componentIndex.at(root(edges[i].a));
            if (t.loop.area <= kTouch * kTouch) continue;
            if (t.signedArea > 0) bounded.push_back(std::move(t));
            else if (!boundary.count(t.component) || t.loop.area > boundary.at(t.component).loop.area) boundary[t.component] = std::move(t);
        }
    }
    int nextComponent = static_cast<int>(componentIndex.size());
    for (const Curve* c : wholeCircles) {
        Traced t;
        t.circle = true;
        t.center = c->c;
        t.radius = c->r;
        t.box = c->box;
        LoopCurve lc;
        lc.id = c->id;
        lc.curve = c->id;
        lc.circle = true;
        lc.center = plain(c->c);
        lc.radius = c->r;
        t.loop.curves.push_back(std::move(lc));
        t.loop.area = std::numbers::pi * c->r * c->r;
        t.component = nextComponent++;
        boundary[t.component] = t;
        bounded.push_back(std::move(t));
    }
    for (const std::size_t k : wholeGenerals) {
        // Alone in its loop like a whole circle: counter-clockwise as a region, reversed as a hole.
        const Curve& cu = curves[k];
        const curves::PlaneCurve& g = *cu.geom;
        Traced t;
        t.general = true;
        t.box = cu.box;
        LoopCurve lc;
        lc.id = cu.id;
        lc.curve = cu.id;
        lc.general = cu.general;
        lc.ellipse = cu.ellipse;
        lc.bspline = cu.bspline;
        lc.t0 = g.first();
        lc.t1 = g.first() + g.period();
        lc.corners = cornersWithin(cu, lc.t0, lc.t1, true);
        lc.start = lc.end = g.value(lc.t0);
        const double signedArea = curves::chordArea(g, lc.t0, lc.t1);
        lc.reversed = signedArea < 0.0;
        t.loop.curves.push_back(lc);
        t.loop.area = std::abs(signedArea);
        t.polygon.push_back(pointAt(g, lc.t0));
        t.component = nextComponent++;
        if (t.loop.area <= kTouch * kTouch) continue;
        Traced hole = t;
        hole.loop.curves.front().reversed = !lc.reversed;
        boundary[t.component] = std::move(hole);
        bounded.push_back(std::move(t));
    }

    // ---- nesting: every component goes into the smallest loop of another component around it
    const auto contains = [](const Traced& loop, P2 p) {
        if (loop.circle) return len(p - loop.center) < loop.radius;
        return loop.hasArc ? insideLoop(p, loop.loop) : insidePolygon(p, loop.polygon);
    };
    // A loop with general curves is tested against a fine polygon of it. The probe of the component must lie clearly off
    // that polygon (more than twice its chord deviation); the first point of the component that does is taken.
    // A probe outside the box of the loop is outside the loop. The box is widened by more than the distance from the fine polygon below
    // at which the first probe is taken, so the answer is the one that polygon would give.
    const auto outsideBox = [](const Box& box, P2 p) {
        const double gap = kTouch + 4.0 * std::max(1e-5, 1e-7 * std::max(box.x1 - box.x0, box.y1 - box.y0));
        return p.x < box.x0 - gap || p.x > box.x1 + gap || p.y < box.y0 - gap || p.y > box.y1 + gap;
    };
    const auto containsComponent = [&](Traced& loop, Traced& outline, P2 probe) {
        if (outsideBox(loop.box, probe)) return false;
        ++nestingWork().tests;
        if (!loop.general) return contains(loop, probe);
        if (loop.dense.empty()) {
            stopWhenCancelled();
            ++nestingWork().polygons;
            const double size = extentOf(densePolygon(loop.loop, 1e-2 * std::max(1.0, extentOf(loop.polygon))));
            loop.denseStep = std::max(1e-5, 1e-7 * size);
            loop.dense = densePolygon(loop.loop, loop.denseStep);
        }
        // Nearly always the first probe decides.
        if (pointPolygonDistance(probe, loop.dense) > 2.0 * loop.denseStep) return insidePolygon(probe, loop.dense);
        std::vector<P2>& probes = outline.probes;
        if (probes.empty()) {
            ++nestingWork().polygons;
            probes.push_back(probe);
            if (outline.general || outline.circle) {
                const std::vector<P2> more = densePolygon(outline.loop, 1e-2 * std::max(1.0, outline.circle ? outline.radius : extentOf(outline.polygon)));
                probes.insert(probes.end(), more.begin(), more.end());
            } else {
                probes.insert(probes.end(), outline.polygon.begin(), outline.polygon.end());
            }
        }
        const std::size_t step = std::max<std::size_t>(1, probes.size() / 32);
        for (std::size_t i = 0; i < probes.size(); i += step)
            if (pointPolygonDistance(probes[i], loop.dense) > 2.0 * loop.denseStep) return insidePolygon(probes[i], loop.dense);
        return insidePolygon(probe, loop.dense);
    };
    // The loops from the smallest area up (of equal ones the first found first): the first one around a component is the smallest.
    std::vector<std::size_t> bySize(bounded.size());
    for (std::size_t i = 0; i < bySize.size(); ++i) bySize[i] = i;
    std::stable_sort(bySize.begin(), bySize.end(), [&](std::size_t x, std::size_t y) { return bounded[x].loop.area < bounded[y].loop.area; });
    std::vector<std::vector<int>> holesOf(bounded.size());
    for (auto& [component, outline] : boundary) {
        stopWhenCancelled();
        const P2 probe = outline.circle ? P2{outline.center.x + outline.radius, outline.center.y} : outline.polygon.front();
        for (const std::size_t i : bySize) {
            if (bounded[i].component == component || !containsComponent(bounded[i], outline, probe)) continue;
            holesOf[i].push_back(component);
            break;
        }
    }

    for (std::size_t i = 0; i < bounded.size(); ++i) {
        RegionInfo r;
        r.outer = bounded[i].loop;
        rotateToSmallest(r.outer);
        r.area = r.outer.area;
        std::vector<std::string> holeKeys;
        for (int component : holesOf[i]) {
            Loop hole = boundary.at(component).loop;  // already clockwise for traced loops; whole circles are walked reversed
            rotateToSmallest(hole);
            r.area -= hole.area;
            r.holes.push_back(std::move(hole));
        }
        std::sort(r.holes.begin(), r.holes.end(), [](const Loop& a, const Loop& b) { return sortedIds(a) < sortedIds(b); });
        r.key = sortedIds(r.outer);
        for (const auto& h : r.holes) r.key += "|" + sortedIds(h);
        result.regions.push_back(std::move(r));
    }
    std::sort(result.regions.begin(), result.regions.end(), [](const RegionInfo& a, const RegionInfo& b) { return a.key < b.key; });
    return result;
}


namespace {

double pointSegment(P2 p, P2 a, P2 b) {
    const P2 d = b - a;
    const double l2 = dot(d, d);
    double t = l2 > 0.0 ? dot(p - a, d) / l2 : 0.0;
    t = std::clamp(t, 0.0, 1.0);
    return len(p - P2{a.x + t * d.x, a.y + t * d.y});
}

double segmentSegment(P2 a, P2 b, P2 c, P2 d) {
    const double d1 = cross(b - a, c - a), d2 = cross(b - a, d - a), d3 = cross(d - c, a - c), d4 = cross(d - c, b - c);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0.0;
    return std::min({pointSegment(a, c, d), pointSegment(b, c, d), pointSegment(c, a, b), pointSegment(d, a, b)});
}

// The lines and circles the earlier rule left out: every curve that crosses or touches another without sharing a point
// with it, two lines over the same two points, and lines that overlap.
std::set<std::string> crossingCurves(const sketch::Sketch& s, const std::map<std::string, std::string>& groups) {
    std::map<std::string, P2> pos;
    for (const auto& p : s.points) pos[p.id] = {p.x, p.y};
    struct End {
        std::string id, a, b;
        P2 pa, pb;
        Box box;
    };
    std::vector<End> lines;
    for (const auto& l : s.lines) {
        if (l.construction) continue;
        const std::string a = groups.at(l.p1), b = groups.at(l.p2);
        const P2 pa = pos.at(a), pb = pos.at(b);
        if (a == b || len(pa - pb) <= kTouch) continue;
        lines.push_back({l.id, a, b, pa, pb, {std::min(pa.x, pb.x), std::min(pa.y, pb.y), std::max(pa.x, pb.x), std::max(pa.y, pb.y)}});
    }
    struct Round {
        std::string id;
        P2 c;
        double r = 0.0;
        Box box;
    };
    std::vector<Round> circles;
    for (const auto& c : s.circles)
        if (!c.construction) {
            const P2 m = pos.at(groups.at(c.center));
            circles.push_back({c.id, m, c.radius, {m.x - c.radius, m.y - c.radius, m.x + c.radius, m.y + c.radius}});
        }
    std::set<std::string> bad;
    for (std::size_t i = 0; i < lines.size(); ++i) {
        const End& e = lines[i];
        for (std::size_t j = i + 1; j < lines.size(); ++j) {
            const End& f = lines[j];
            if (apart(e.box, f.box)) continue;
            const int shared = (e.a == f.a || e.a == f.b) + (e.b == f.a || e.b == f.b);
            bool hit = false;
            if (shared == 2) {
                hit = true;
            } else if (shared == 1) {
                const P2 other1 = (e.a == f.a || e.a == f.b) ? e.pb : e.pa;
                const P2 other2 = (f.a == e.a || f.a == e.b) ? f.pb : f.pa;
                hit = pointSegment(other1, f.pa, f.pb) <= kTouch || pointSegment(other2, e.pa, e.pb) <= kTouch;
            } else {
                hit = segmentSegment(e.pa, e.pb, f.pa, f.pb) <= kTouch;
            }
            if (hit) {
                bad.insert(e.id);
                bad.insert(f.id);
            }
        }
        for (const Round& c : circles) {
            if (apart(e.box, c.box)) continue;
            const double nearest = pointSegment(c.c, e.pa, e.pb), farthest = std::max(len(e.pa - c.c), len(e.pb - c.c));
            if (nearest <= c.r + kTouch && farthest >= c.r - kTouch) {
                bad.insert(e.id);
                bad.insert(c.id);
            }
        }
    }
    for (std::size_t i = 0; i < circles.size(); ++i)
        for (std::size_t j = i + 1; j < circles.size(); ++j) {
            if (apart(circles[i].box, circles[j].box)) continue;
            const double d = len(circles[i].c - circles[j].c);
            const double r1 = circles[i].r, r2 = circles[j].r;
            if (d <= r1 + r2 + kTouch && d >= std::abs(r1 - r2) - kTouch) {
                bad.insert(circles[i].id);
                bad.insert(circles[j].id);
            }
        }
    return bad;
}

} // namespace

ProfileResult findRegionsWithoutCrossings(const sketch::Sketch& solved, const CancelCheck& cancelled) {
    const std::set<std::string> bad = crossingCurves(solved, pointGroups(solved));
    if (bad.empty()) return findRegions(solved, {}, cancelled);
    // Without them the remaining curves neither cross nor touch, so findRegions finds exactly what the earlier rule found.
    sketch::Sketch kept = solved;
    for (auto& l : kept.lines)
        if (bad.count(l.id)) l.construction = true;
    for (auto& c : kept.circles)
        if (bad.count(c.id)) c.construction = true;
    return findRegions(kept, {}, cancelled);
}

} // namespace hc::model
