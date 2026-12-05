#include "sketch_ops/cuts.hpp"

#include <Standard_Failure.hxx>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <stdexcept>
#include <string>
#include <utility>

namespace hc::sketch_ops {

namespace {

using model::PlanePoint;
using model::curves::Hit;
using model::curves::PlaneCurve;

constexpr double kTwoPi = 2.0 * std::numbers::pi;
// The distances the regions are cut with (model::curves::kTouch, kCluster) and the gap of their box test.
constexpr double kTouch = model::curves::kTouch;
constexpr double kCluster = model::curves::kCluster;
constexpr double kBoxGap = 2.0 * kTouch;
// Two curves whose directions at a common point differ by less than this (the sine of the angle) are tangent there.
constexpr double kParallel = 1e-5;
// The cancel flag is looked at every so many curve pairs.
constexpr std::size_t kCancelEvery = 64;

const char* const kCancelWhat = "Command \"sketch.curveOps\"";

double dist(PlanePoint a, PlanePoint b) { return std::hypot(a.x - b.x, a.y - b.y); }
PlanePoint mid(PlanePoint a, PlanePoint b) { return {(a.x + b.x) / 2.0, (a.y + b.y) / 2.0}; }

double normAngle(double a) {
    a = std::fmod(a, kTwoPi);
    if (a < 0.0) a += kTwoPi;
    if (a >= kTwoPi) a -= kTwoPi;
    return a;
}

bool apart(const CurveRec& a, const CurveRec& b) {
    return a.x0 > b.x1 + kBoxGap || b.x0 > a.x1 + kBoxGap || a.y0 > b.y1 + kBoxGap || b.y0 > a.y1 + kBoxGap;
}

// ---- lines, circles and arcs among themselves: the exact formulas findRegions cuts them with (OCCT's search for the touching
// points of two lines takes hundreds of microseconds to milliseconds a pair, which a sketch of a thousand lines cannot afford; the
// regions use these formulas for such pairs too, so the places are the same).

bool elementary(const CurveRec& c) { return c.kind == CurveKind::Line || c.kind == CurveKind::Circle || c.kind == CurveKind::Arc; }

// The parameter of the point at `angle` (from +u) on a circle or an arc (the angle from its start); false when it lies off the arc.
bool roundParam(const CurveRec& k, double angle, double& t) {
    if (k.kind == CurveKind::Circle) {
        t = normAngle(angle);
        return true;
    }
    const double slack = kTouch / k.radius;
    double rel = normAngle(angle - k.startAngle);
    if (rel > k.sweep + slack) {
        if (rel < kTwoPi - slack) return false;
        rel = 0.0;  // just before the start
    }
    t = std::min(rel, k.sweep);
    return true;
}

double angleAround(PlanePoint c, PlanePoint p) { return std::atan2(p.y - c.y, p.x - c.x); }

// Whether p lies on the curve (within kTouch), and its parameter there.
bool onElementary(const CurveRec& c, PlanePoint p, double& t) {
    if (c.kind == CurveKind::Line) {
        const double dx = c.endB.x - c.endA.x, dy = c.endB.y - c.endA.y;
        t = std::clamp(((p.x - c.endA.x) * dx + (p.y - c.endA.y) * dy) / (dx * dx + dy * dy), 0.0, 1.0);
        return dist(p, {c.endA.x + dx * t, c.endA.y + dy * t}) <= kTouch;
    }
    return std::abs(dist(p, c.center) - c.radius) <= kTouch && roundParam(c, angleAround(c.center, p), t);
}

std::vector<Hit> exactMeetings(const CurveRec& a, const CurveRec& b) {
    std::vector<Hit> hits;
    const auto push = [&](double ta, double tb, PlanePoint p) { hits.push_back({ta, tb, p}); };
    if (a.kind == CurveKind::Line && b.kind == CurveKind::Line) {
        const PlanePoint p = a.endA, q = b.endA;
        const double dx = a.endB.x - p.x, dy = a.endB.y - p.y, ex = b.endB.x - q.x, ey = b.endB.y - q.y;
        const double den = dx * ey - dy * ex;
        // Parallel lines meet only where an end lies on the other (added by the caller).
        if (std::abs(den) <= 1e-12 * std::hypot(dx, dy) * std::hypot(ex, ey)) return hits;
        const double ta = ((q.x - p.x) * ey - (q.y - p.y) * ex) / den, tb = ((q.x - p.x) * dy - (q.y - p.y) * dx) / den;
        const double ea = kTouch / std::hypot(dx, dy), eb = kTouch / std::hypot(ex, ey);
        if (ta < -ea || ta > 1.0 + ea || tb < -eb || tb > 1.0 + eb) return hits;
        push(std::clamp(ta, 0.0, 1.0), std::clamp(tb, 0.0, 1.0), {p.x + dx * ta, p.y + dy * ta});
        return hits;
    }
    if (a.kind == CurveKind::Line || b.kind == CurveKind::Line) {
        const bool lineFirst = a.kind == CurveKind::Line;
        const CurveRec& l = lineFirst ? a : b;
        const CurveRec& k = lineFirst ? b : a;
        const double dx = l.endB.x - l.endA.x, dy = l.endB.y - l.endA.y, l2 = dx * dx + dy * dy;
        const double tf = ((k.center.x - l.endA.x) * dx + (k.center.y - l.endA.y) * dy) / l2;
        const PlanePoint foot{l.endA.x + dx * tf, l.endA.y + dy * tf};
        const double h = dist(k.center, foot);
        if (h > k.radius + kTouch) return hits;
        const double eps = kTouch / std::sqrt(l2);
        const auto at = [&](double tl) {
            if (tl < -eps || tl > 1.0 + eps) return;
            const PlanePoint p{l.endA.x + dx * tl, l.endA.y + dy * tl};
            double tk = 0.0;
            if (!roundParam(k, angleAround(k.center, p), tk)) return;
            tl = std::clamp(tl, 0.0, 1.0);
            if (lineFirst) push(tl, tk, p);
            else push(tk, tl, p);
        };
        if (std::abs(h - k.radius) <= kTouch) {
            at(tf);  // tangent: the foot
        } else {
            const double s = std::sqrt(k.radius * k.radius - h * h) / std::sqrt(l2);
            at(tf - s);
            at(tf + s);
        }
        return hits;
    }
    // Two circles or arcs.
    const PlanePoint v{b.center.x - a.center.x, b.center.y - a.center.y};
    const double d = std::hypot(v.x, v.y);
    if (d <= kTouch) return hits;  // concentric
    if (d > a.radius + b.radius + kTouch || d < std::abs(a.radius - b.radius) - kTouch) return hits;
    const PlanePoint u{v.x / d, v.y / d};
    const auto at = [&](PlanePoint p) {
        double ta = 0.0, tb = 0.0;
        if (roundParam(a, angleAround(a.center, p), ta) && roundParam(b, angleAround(b.center, p), tb)) push(ta, tb, p);
    };
    if (std::abs(d - (a.radius + b.radius)) <= kTouch) {
        const double r = a.radius + (d - a.radius - b.radius) / 2.0;
        at({a.center.x + u.x * r, a.center.y + u.y * r});
    } else if (std::abs(d - std::abs(a.radius - b.radius)) <= kTouch) {
        // One inside the other, touching on the side of the smaller one: the point halfway between both rims.
        const double r = a.radius >= b.radius ? (a.radius + d + b.radius) / 2.0 : -(a.radius + b.radius - d) / 2.0;
        at({a.center.x + u.x * r, a.center.y + u.y * r});
    } else {
        const double m = (d * d + a.radius * a.radius - b.radius * b.radius) / (2.0 * d);
        const double h = std::sqrt(std::max(0.0, a.radius * a.radius - m * m));
        const PlanePoint mid{a.center.x + u.x * m, a.center.y + u.y * m};
        at({mid.x - u.y * h, mid.y + u.x * h});
        at({mid.x + u.y * h, mid.y - u.x * h});
    }
    return hits;
}

// The places where a and b meet: the exact formulas for lines, circles and arcs among themselves, OCCT's crossings and touching
// points (curves::intersect, as findRegions uses it) for every pair with an ellipse, an ellipse arc, a spline or a conic, plus
// the end points of either curve that lie on the other one, which findRegions adds the same way (an end point on a curve cuts it
// there) and OCCT does not always report. Hits closer together than kCluster are one.
std::vector<Hit> meetings(const CurveRec& a, const CurveRec& b) {
    const bool exact = elementary(a) && elementary(b);
    std::vector<Hit> hits = exact ? exactMeetings(a, b) : model::curves::intersect(*a.geom, *b.geom, kTouch, kCluster);
    const auto add = [&](double ta, double tb, PlanePoint p) {
        for (const Hit& h : hits)
            if (dist(h.p, p) <= kCluster) return;
        hits.push_back({ta, tb, p});
    };
    for (const bool first : {true, false}) {
        const CurveRec& self = first ? a : b;
        const CurveRec& other = first ? b : a;
        if (!self.open) continue;
        for (const bool atStart : {true, false}) {
            const PlanePoint end = atStart ? self.endA : self.endB;
            double t = 0.0;
            PlanePoint at = end;
            if (exact) {
                if (!onElementary(other, end, t)) continue;
            } else {
                double d = 0.0;
                if (!model::curves::nearest(*other.geom, end, t, d) || d > kTouch) continue;
                at = mid(end, other.geom->value(t));
            }
            const double te = atStart ? self.tA : self.tB;
            add(first ? te : t, first ? t : te, at);
        }
    }
    return hits;
}

// Which end of the curve, when the point is one of its ends: 0 none, 1 the start, 2 the end.
int endAt(const CurveRec& c, PlanePoint p) {
    if (!c.open) return 0;
    if (dist(p, c.endA) <= kTouch) return 1;
    if (dist(p, c.endB) <= kTouch) return 2;
    return 0;
}

// cross or touch for two curves that meet inside both: they cross where their directions differ, and touch where they run
// along each other (tangent: a touch, also where they would cross in the same direction as an inflection: nothing is cut).
const char* crossOrTouch(const CurveRec& a, double ta, const CurveRec& b, double tb) {
    PlanePoint da, db;
    double bendA = 0.0, bendB = 0.0;
    a.geom->leave(ta, true, da, bendA);
    b.geom->leave(tb, true, db, bendB);
    return std::abs(da.x * db.y - da.y * db.x) > kParallel ? "cross" : "touch";
}

protocol::CurveCut makeCut(double t, PlanePoint p, const std::string& with, const char* kind) {
    protocol::CurveCut c;
    c.t = t;
    c.x = p.x;
    c.y = p.y;
    c.with = with;
    c.kind = kind;
    return c;
}

// ---- extensions


// Whether the segment from p to q passes within the box (slab test; the box widened by the gap).
bool segmentTouchesBox(PlanePoint p, PlanePoint q, const CurveRec& c) {
    double lo = 0.0, hi = 1.0;
    const double d[2] = {q.x - p.x, q.y - p.y};
    const double o[2] = {p.x, p.y};
    const double bl[2] = {c.x0 - kBoxGap, c.y0 - kBoxGap};
    const double bh[2] = {c.x1 + kBoxGap, c.y1 + kBoxGap};
    for (int k = 0; k < 2; ++k) {
        if (d[k] == 0.0) {
            if (o[k] < bl[k] || o[k] > bh[k]) return false;
            continue;
        }
        double t0 = (bl[k] - o[k]) / d[k], t1 = (bh[k] - o[k]) / d[k];
        if (t0 > t1) std::swap(t0, t1);
        lo = std::max(lo, t0);
        hi = std::min(hi, t1);
        if (lo > hi) return false;
    }
    return true;
}

// One hit of an extension, with the distance along the extension that orders them.
struct Reach {
    double along;
    protocol::CurveExtensionHit hit;
};

protocol::CurveExtensionHit makeHit(bool atStart, double t, PlanePoint p, const std::string& with) {
    protocol::CurveExtensionHit h;
    h.end = atStart ? "start" : "end";
    h.t = t;
    h.x = p.x;
    h.y = p.y;
    h.with = with;
    return h;
}

void sortedInto(std::vector<Reach>& reaches, std::vector<protocol::CurveExtensionHit>& out) {
    std::stable_sort(reaches.begin(), reaches.end(), [](const Reach& a, const Reach& b) { return a.along < b.along; });
    for (Reach& r : reaches) out.push_back(std::move(r.hit));
}

// A temporary curve for the extension: an open curve of its own, never part of the sketch.
CurveRec extensionCurve(PlaneCurve geom, PlanePoint from, PlanePoint to, double tFrom, double tTo) {
    CurveRec r;
    r.geom = std::make_shared<const PlaneCurve>(std::move(geom));
    r.open = true;
    r.endA = from;
    r.endB = to;
    r.tA = tFrom;
    r.tB = tTo;
    r.geom->box(r.x0, r.y0, r.x1, r.y1);
    return r;
}

class Extender {
public:
    Extender(const std::vector<CurveRec>& curves, const CancelCheck& cancelled) : curves_(curves), cancelled_(cancelled) {
        bool any = false;
        for (const CurveRec& c : curves) {
            if (!c.geom) continue;
            sx0_ = any ? std::min(sx0_, c.x0) : c.x0;
            sy0_ = any ? std::min(sy0_, c.y0) : c.y0;
            sx1_ = any ? std::max(sx1_, c.x1) : c.x1;
            sy1_ = any ? std::max(sy1_, c.y1) : c.y1;
            any = true;
        }
    }

    std::vector<protocol::CurveExtensionHit> of(std::size_t index) {
        const CurveRec& c = curves_[index];
        std::vector<protocol::CurveExtensionHit> out;
        if (c.kind == CurveKind::Line) {
            for (const bool atStart : {true, false}) lineRay(index, atStart, out);
        } else {
            remainder(index, out);
        }
        return out;
    }

private:
    const std::vector<CurveRec>& curves_;
    const CancelCheck& cancelled_;
    double sx0_ = 0.0, sy0_ = 0.0, sx1_ = 0.0, sy1_ = 0.0;
    std::size_t count_ = 0;

    void tick() {
        if (++count_ % kCancelEvery == 0) throwIfCancelled(cancelled_, kCancelWhat);
    }

    // The ray from one end of a line, away from it, long enough to reach everything of the sketch.
    void lineRay(std::size_t index, bool atStart, std::vector<protocol::CurveExtensionHit>& out) {
        const CurveRec& c = curves_[index];
        const PlanePoint origin = atStart ? c.endA : c.endB, other = atStart ? c.endB : c.endA;
        const double lineLength = dist(c.endA, c.endB);
        const double ux = (origin.x - other.x) / lineLength, uy = (origin.y - other.y) / lineLength;
        const double reach = std::max({std::hypot(sx0_ - origin.x, sy0_ - origin.y), std::hypot(sx1_ - origin.x, sy0_ - origin.y),
                                       std::hypot(sx0_ - origin.x, sy1_ - origin.y), std::hypot(sx1_ - origin.x, sy1_ - origin.y)}) +
                             1.0;
        const PlanePoint far{origin.x + ux * reach, origin.y + uy * reach};
        CurveRec ray = extensionCurve(PlaneCurve::line(origin, far), origin, far, 0.0, 1.0);
        ray.kind = CurveKind::Line;
        std::vector<Reach> reaches;
        for (std::size_t k = 0; k < curves_.size(); ++k) {
            const CurveRec& o = curves_[k];
            if (k == index || !o.geom || !segmentTouchesBox(origin, far, o)) continue;
            tick();
            for (const Hit& h : meetings(ray, o)) {
                const double along = h.ta * reach;
                if (along <= kTouch) continue;  // the end itself: a cut of the line, not an extension hit
                // The parameter of the line: 1 at p2 and 0 at p1, the ray running beyond them.
                const double t = atStart ? -along / lineLength : 1.0 + along / lineLength;
                reaches.push_back({along, makeHit(atStart, t, h.p, o.id)});
            }
        }
        sortedInto(reaches, out);
    }

    // The rest of the circle or ellipse of an arc or an ellipse arc, beyond its end up to its start and, the other way round,
    // before its start back to its end: one curve for both ends.
    void remainder(std::size_t index, std::vector<protocol::CurveExtensionHit>& out) {
        const CurveRec& c = curves_[index];
        const bool circular = c.kind == CurveKind::Arc;
        const double rest = kTwoPi - c.sweep;
        // Not worth a curve when it is shorter than the touching distance.
        if (!(rest * (circular ? c.radius : c.ellipse.minor) > kTouch)) return;
        // The remainder starts at the end of the arc (its parameter wrapped into the first period) and runs counter-clockwise.
        const double from = circular ? normAngle(c.startAngle + c.sweep) : normAngle(c.tB);
        const double shift = circular ? 0.0 : c.tB - from;  // the end of an ellipse arc can lie beyond 2 pi
        CurveRec rem;
        try {
            rem = extensionCurve(circular ? PlaneCurve::arc(c.center, c.radius, from, rest) : PlaneCurve::ellipseArc(c.ellipse, from, from + rest), c.endB,
                                 c.endA, circular ? 0.0 : from, circular ? rest : from + rest);
        } catch (const Standard_Failure&) {
            return;
        } catch (const std::invalid_argument&) {
            return;
        }
        // The remainder of a circle is an arc of its own to the exact formulas, that of an ellipse an ellipse arc.
        rem.kind = circular ? CurveKind::Arc : CurveKind::EllipseArc;
        rem.center = c.center;
        rem.radius = c.radius;
        rem.startAngle = from;
        rem.sweep = rest;
        std::vector<Reach> fromEnd, fromStart;
        for (std::size_t k = 0; k < curves_.size(); ++k) {
            const CurveRec& o = curves_[k];
            if (k == index || !o.geom || apart(rem, o)) continue;
            tick();
            for (const Hit& h : meetings(rem, o)) {
                // Parameter on the remainder from its start (the end of the arc), in the unit of its curve.
                const double s = circular ? h.ta : h.ta - from;
                // A hit at the end it starts from or at the other end of the arc is a cut, not an extension hit.
                if (dist(h.p, c.endB) <= kTouch || dist(h.p, c.endA) <= kTouch) continue;
                // The parameter of the arc's curve: beyond its end (above tB) for the end, before its start (below tA) for the start.
                const double beyondEnd = circular ? c.sweep + s : h.ta + shift;
                const double beforeStart = beyondEnd - kTwoPi;
                fromEnd.push_back({s, makeHit(false, beyondEnd, h.p, o.id)});
                fromStart.push_back({rest - s, makeHit(true, beforeStart, h.p, o.id)});
            }
        }
        sortedInto(fromStart, out);
        sortedInto(fromEnd, out);
    }
};

} // namespace

namespace {

// Counts the places of the answer and refuses it once there are more than the limit.
class PlaceCount {
public:
    explicit PlaceCount(std::size_t limit) : limit_(limit) {}
    void add(std::size_t n) {
        count_ += n;
        if (count_ <= limit_) return;
        LimitInfo info{"curveCuts", static_cast<double>(count_), static_cast<double>(limit_)};
        throw EngineError(protocol::err::kLimitExceeded,
                          "The curves of the sketch meet, or would meet when extended, at more than " + std::to_string(limit_) +
                              " places (cuts and extension hits together, each meeting listed at both curves); an answer of sketch.curveOps op cuts lists at most " +
                              std::to_string(limit_) + ". The engine stopped counting at " + std::to_string(count_) + ".")
            .withLimit(std::move(info));
    }

private:
    std::size_t limit_;
    std::size_t count_ = 0;
};

} // namespace

std::vector<protocol::CurveCuts> computeCuts(const std::vector<CurveRec>& curves, const CancelCheck& cancelled, std::size_t maxPlaces) {
    PlaceCount places(maxPlaces);
    std::vector<protocol::CurveCuts> out(curves.size());
    for (std::size_t i = 0; i < curves.size(); ++i) {
        out[i].curve = curves[i].id;
        if (curves[i].extendable()) out[i].extensions = std::vector<protocol::CurveExtensionHit>{};
    }
    throwIfCancelled(cancelled, kCancelWhat);

    // ---- where the curves meet: pairs found by sweeping over the boxes sorted by their left edge, as findRegions does
    std::vector<std::size_t> order;
    for (std::size_t i = 0; i < curves.size(); ++i)
        if (curves[i].geom) order.push_back(i);
    std::sort(order.begin(), order.end(), [&](std::size_t x, std::size_t y) { return curves[x].x0 != curves[y].x0 ? curves[x].x0 < curves[y].x0 : x < y; });
    std::size_t pairs = 0;
    for (std::size_t a = 0; a < order.size(); ++a) {
        const CurveRec& ca = curves[order[a]];
        for (std::size_t b = a + 1; b < order.size() && curves[order[b]].x0 <= ca.x1 + kBoxGap; ++b) {
            const CurveRec& cb = curves[order[b]];
            if (apart(ca, cb)) continue;
            if (++pairs % kCancelEvery == 0) throwIfCancelled(cancelled, kCancelWhat);
            // The curve first in the answer's order is the first of the pair.
            const std::size_t i = std::min(order[a], order[b]), j = std::max(order[a], order[b]);
            const CurveRec& first = curves[i];
            const CurveRec& second = curves[j];
            for (const Hit& h : meetings(first, second)) {
                const int endFirst = endAt(first, h.p), endSecond = endAt(second, h.p);
                // An end point: the parameter of that end exactly, else as found.
                const double tf = endFirst == 1 ? first.tA : endFirst == 2 ? first.tB : h.ta;
                const double ts = endSecond == 1 ? second.tA : endSecond == 2 ? second.tB : h.tb;
                const char* kind = endFirst || endSecond ? "end" : crossOrTouch(first, tf, second, ts);
                places.add(2);
                out[i].cuts.push_back(makeCut(tf, h.p, second.id, kind));
                out[j].cuts.push_back(makeCut(ts, h.p, first.id, kind));
            }
        }
    }

    // ---- curves crossing themselves: the place is listed at both of its parameters
    for (std::size_t i = 0; i < curves.size(); ++i) {
        const CurveRec& c = curves[i];
        if (!c.geom || (c.kind != CurveKind::Spline && c.kind != CurveKind::Conic)) continue;
        throwIfCancelled(cancelled, kCancelWhat);
        for (const Hit& h : model::curves::selfIntersect(*c.geom, kCluster)) {
            const char* kind = crossOrTouch(c, h.ta, c, h.tb);
            places.add(2);
            out[i].cuts.push_back(makeCut(h.ta, h.p, c.id, kind));
            out[i].cuts.push_back(makeCut(h.tb, h.p, c.id, kind));
        }
    }

    for (protocol::CurveCuts& c : out)
        std::stable_sort(c.cuts.begin(), c.cuts.end(), [](const protocol::CurveCut& x, const protocol::CurveCut& y) {
            if (x.t != y.t) return x.t < y.t;
            return x.with < y.with;
        });

    // ---- extensions of lines, arcs and ellipse arcs
    Extender extender(curves, cancelled);
    for (std::size_t i = 0; i < curves.size(); ++i)
        if (curves[i].extendable()) {
            throwIfCancelled(cancelled, kCancelWhat);
            out[i].extensions = extender.of(i);
            places.add(out[i].extensions->size());
        }
    return out;
}

} // namespace hc::sketch_ops
