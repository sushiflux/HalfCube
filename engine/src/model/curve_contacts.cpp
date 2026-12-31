#include "model/curve_contacts.hpp"

#include "model/profile_curves.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <limits>
#include <numbers>
#include <stdexcept>
#include <utility>

namespace hc::model::curves {

namespace {

// Two pieces whose directions stay apart by this angle (radians) are taken to cross at one place. OCCT's search ends where the curves are
// up to about 1e-9 mm apart, so at this angle at most 5e-7 mm beside the crossing, far within the distance at which two places are one.
// Curves that run along each other more closely are searched.
constexpr double kSteep = 2e-3;
// Curves still within touching distance this far beside a place without a hit (of the smaller curve's size) lie on top of each other.
constexpr double kStep = 3e-3;

PlanePoint operator-(PlanePoint a, PlanePoint b) { return {a.x - b.x, a.y - b.y}; }
PlanePoint operator+(PlanePoint a, PlanePoint b) { return {a.x + b.x, a.y + b.y}; }
PlanePoint operator*(PlanePoint a, double s) { return {a.x * s, a.y * s}; }
double cross(PlanePoint a, PlanePoint b) { return a.x * b.y - a.y * b.x; }
double dot(PlanePoint a, PlanePoint b) { return a.x * b.x + a.y * b.y; }
double len(PlanePoint a) { return std::hypot(a.x, a.y); }

struct Jet {
    PlanePoint p, d1, d2;
};

Jet jetOf(const SmoothSpan& s, double t) {
    if (s.round) {
        const PlanePoint x = s.axisA * std::cos(t) + s.axisB * std::sin(t);
        return {s.center + x, s.axisB * std::cos(t) - s.axisA * std::sin(t), x * -1.0};
    }
    // De Casteljau in homogeneous coordinates about the first pole; the last three points on the way give the second derivative, the last two the first.
    const std::size_t n = s.poles.size() - 1;
    const double h = s.t1 - s.t0, u = (t - s.t0) / h;
    const PlanePoint o = s.poles.front();
    std::array<PlanePoint, kMostSpanDegree + 1> q;
    std::array<double, kMostSpanDegree + 1> w;
    for (std::size_t i = 0; i <= n; ++i) {
        w[i] = s.weights.empty() ? 1.0 : s.weights[i];
        q[i] = (s.poles[i] - o) * w[i];
    }
    PlanePoint n1, n2;
    double w1 = 0.0, w2 = 0.0;
    const double degree = static_cast<double>(n);
    for (std::size_t left = n; left > 0; --left) {
        if (left == 2) {
            n2 = (q[2] - q[1] * 2.0 + q[0]) * (degree * (degree - 1.0));
            w2 = (w[2] - 2.0 * w[1] + w[0]) * degree * (degree - 1.0);
        }
        if (left == 1) {
            n1 = (q[1] - q[0]) * degree;
            w1 = (w[1] - w[0]) * degree;
        }
        for (std::size_t i = 0; i < left; ++i) {
            q[i] = q[i] * (1.0 - u) + q[i + 1] * u;
            w[i] = w[i] * (1.0 - u) + w[i + 1] * u;
        }
    }
    const PlanePoint p = q[0] * (1.0 / w[0]);
    const PlanePoint d1 = (n1 - p * w1) * (1.0 / w[0]);
    const PlanePoint d2 = (n2 - d1 * (2.0 * w1) - p * w2) * (1.0 / w[0]);
    return {o + p, d1 * (1.0 / h), d2 * (1.0 / (h * h))};
}

// The part of a span from t0 to t1.
struct Piece {
    const SmoothSpan* span = nullptr;
    double t0 = 0.0, t1 = 0.0;
    PlanePoint p0, p1;  // its ends
    Jet mid;
    double fat = 0.0;   // the piece lies within this distance of its chord
    double size = 0.0;  // no two points of it are further apart

    double half() const { return (t1 - t0) / 2.0; }
    // Bounds within `reach` (in the parameter) of the middle: how far the second and the first derivative are from those there.
    double offSecond(double reach) const { return span->third * reach; }
    double offFirst(double reach) const { return (len(mid.d2) + offSecond(reach)) * reach; }
    // Half the angle the directions within `reach` of the middle fill; pi when they have no bound.
    double turn(double reach) const {
        const double speed = len(mid.d1), off = offFirst(reach);
        return off < speed ? std::asin(off / speed) : std::numbers::pi;
    }
};

Piece pieceOf(const SmoothSpan& s, double t0, double t1, PlanePoint p0, PlanePoint p1) {
    Piece q;
    q.span = &s;
    q.t0 = t0;
    q.t1 = t1;
    q.p0 = p0;
    q.p1 = p1;
    q.mid = jetOf(s, (t0 + t1) / 2.0);
    const double h = t1 - t0;
    q.fat = (len(q.mid.d2) + q.offSecond(h / 2.0)) * h * h / 8.0;
    q.size = len(p1 - p0) + 2.0 * q.fat;
    return q;
}

std::pair<Piece, Piece> halves(const Piece& q) {
    const double m = (q.t0 + q.t1) / 2.0;
    return {pieceOf(*q.span, q.t0, m, q.p0, q.mid.p), pieceOf(*q.span, m, q.t1, q.mid.p, q.p1)};
}

double pointToSegment(PlanePoint p, PlanePoint a, PlanePoint b) {
    const PlanePoint d = b - a;
    const double l2 = dot(d, d);
    const double t = l2 > 0.0 ? std::clamp(dot(p - a, d) / l2, 0.0, 1.0) : 0.0;
    return len(p - (a + d * t));
}

double segmentToSegment(PlanePoint a, PlanePoint b, PlanePoint c, PlanePoint d) {
    const double d1 = cross(b - a, c - a), d2 = cross(b - a, d - a), d3 = cross(d - c, a - c), d4 = cross(d - c, b - c);
    if (((d1 > 0.0 && d2 < 0.0) || (d1 < 0.0 && d2 > 0.0)) && ((d3 > 0.0 && d4 < 0.0) || (d3 < 0.0 && d4 > 0.0))) return 0.0;
    return std::min({pointToSegment(a, c, d), pointToSegment(b, c, d), pointToSegment(c, a, b), pointToSegment(d, a, b)});
}

// Whether two curves near each other run on the same way there: to the eye of the region code, which orders the pieces around a vertex by
// their direction and then by their curvature, they lie on top of each other. A little generous.
bool runTogether(const Jet& a, const Jet& b) {
    const double sa = len(a.d1), sb = len(b.d1);
    if (!(sa > 0.0) || !(sb > 0.0)) return true;
    if (std::abs(cross(a.d1, b.d1)) > 1e-4 * sa * sb) return false;
    const double ka = cross(a.d1, a.d2) / (sa * sa * sa), kb = (dot(a.d1, b.d1) < 0.0 ? -1.0 : 1.0) * cross(b.d1, b.d2) / (sb * sb * sb);
    return std::abs(ka - kb) <= 1e-3 * std::max(std::abs(ka), std::abs(kb)) + 1e-9;
}

class Proof {
public:
    Proof(const SpanCurve& a, const SpanCurve& b, const std::vector<Hit>& hits, double touch, double cluster, std::size_t& pairs)
        : a_(a), b_(b), hits_(hits), touch_(touch), cluster_(cluster), pairs_(pairs) {}

    Contacts run() {
        if (a_.spans.empty() || b_.spans.empty()) return Contacts::Together;
        const auto whole = [](const std::vector<SmoothSpan>& spans) {
            std::vector<Piece> out;
            for (const SmoothSpan& s : spans) out.push_back(pieceOf(s, s.t0, s.t1, jetOf(s, s.t0).p, jetOf(s, s.t1).p));
            return out;
        };
        const std::vector<Piece> as = whole(a_.spans), bs = whole(b_.spans);
        double far = 1.0;
        for (const auto* list : {&as, &bs})
            for (const Piece& q : *list) far = std::max({far, std::abs(q.p0.x), std::abs(q.p0.y), q.size});
        // Two places are only told apart from touching beyond the rounding of their coordinates.
        near_ = 1.01 * touch_ + 1e-14 * far;
        const auto extent = [](const std::vector<Piece>& pieces) {
            double sum = 0.0;
            for (const Piece& q : pieces) sum += std::max(q.size, len(q.mid.p - q.p0));
            return sum;
        };
        const double step = kStep * std::min(extent(as), extent(bs));
        std::vector<PlanePoint> touches;  // places where the curves only touch
        std::vector<std::pair<Piece, Piece>> open;
        for (const Piece& p : as)
            for (const Piece& q : bs)
                if (!apart(p, q)) open.emplace_back(p, q);
        std::size_t count = 0;
        while (!open.empty()) {
            const auto [p, q] = std::move(open.back());
            open.pop_back();
            ++pairs_;
            if (++count > kMostPiecePairs) return Contacts::Together;
            if (crossesAtHit(p, q)) continue;
            // Around a place where the curves only touch, nothing more is to be found out.
            if (std::any_of(touches.begin(), touches.end(), [&](PlanePoint z) { return len(p.mid.p - z) + p.size <= step && len(q.mid.p - z) + q.size <= step; })) continue;
            if (std::max(p.size, q.size) <= cluster_ / 8.0) {
                if (hitNear(p.mid.p, cluster_ / 2.0)) continue;
                if (runTogether(p.mid, q.mid) || runsAlong(a_, p, b_, step)) return Contacts::Together;
                touches.push_back(p.mid.p);
                continue;
            }
            const bool first = p.size >= q.size;
            const auto [x, y] = halves(first ? p : q);
            for (const Piece& half : {x, y}) {
                const Piece& p2 = first ? half : p;
                const Piece& q2 = first ? q : half;
                if (!apart(p2, q2)) open.emplace_back(p2, q2);
            }
        }
        return touches.empty() ? Contacts::Known : Contacts::Open;
    }

private:
    const SpanCurve& a_;
    const SpanCurve& b_;
    const std::vector<Hit>& hits_;
    const double touch_, cluster_;
    std::size_t& pairs_;
    double near_ = 0.0;

    bool apart(const Piece& p, const Piece& q) const {
        const double reach = p.fat + q.fat + near_;
        const auto off = [reach](double a0, double a1, double b0, double b1) { return std::min(a0, a1) > std::max(b0, b1) + reach || std::min(b0, b1) > std::max(a0, a1) + reach; };
        if (off(p.p0.x, p.p1.x, q.p0.x, q.p1.x) || off(p.p0.y, p.p1.y, q.p0.y, q.p1.y)) return true;
        return segmentToSegment(p.p0, p.p1, q.p0, q.p1) > reach;
    }

    bool hitNear(PlanePoint p, double distance) const {
        return std::any_of(hits_.begin(), hits_.end(), [&](const Hit& h) { return len(h.p - p) <= distance; });
    }

    // Whether the curve, followed from the middle of the piece to one side by `step`, is still within touching distance of the other one.
    // Where curves lie on top of each other, that holds to one side at least, also at the end of that stretch, where their curvatures begin to
    // differ; from a place where they only touch, they are apart by then.
    bool runsAlong(const SpanCurve& curve, const Piece& piece, const SpanCurve& other, double step) const {
        for (const double side : {-1.0, 1.0}) {
            std::size_t i = static_cast<std::size_t>(piece.span - curve.spans.data());
            double t = (piece.t0 + piece.t1) / 2.0, left = step;
            bool ended = false;
            for (int n = 0; n < 64 && left > 0.0 && !ended; ++n) {
                const SmoothSpan& span = curve.spans[i];
                const double speed = len(jetOf(span, t).d1), end = side > 0.0 ? span.t1 : span.t0;
                const double dt = speed > 0.0 ? std::min(left / speed, (span.t1 - span.t0) / 16.0) : (span.t1 - span.t0) / 16.0;
                if (std::abs(end - t) > dt) {
                    left -= dt * speed;
                    t += side * dt;
                    if (speed > 0.0 && left <= 1e-6 * step) left = 0.0;
                    continue;
                }
                left -= std::abs(end - t) * speed;
                const bool last = side > 0.0 ? i + 1 == curve.spans.size() : i == 0;
                if (last && !(curve.period > 0.0)) ended = true;
                else i = last ? (side > 0.0 ? 0 : curve.spans.size() - 1) : (side > 0.0 ? i + 1 : i - 1);
                t = ended ? end : (side > 0.0 ? curve.spans[i].t0 : curve.spans[i].t1);
            }
            if (!ended && distanceTo(other, jetOf(curve.spans[i], t).p) <= 2.0 * near_) return true;
        }
        return false;
    }

    // The distance of a point from a curve near it: from the nearest of a few places on each piece, improved by Newton's method.
    static double distanceTo(const SpanCurve& curve, PlanePoint p) {
        double best = std::numeric_limits<double>::infinity();
        for (const SmoothSpan& span : curve.spans) {
            constexpr int kPlaces = 16;
            double t = span.t0, nearest = std::numeric_limits<double>::infinity();
            for (int i = 0; i <= kPlaces; ++i) {
                const double u = span.t0 + (span.t1 - span.t0) * i / kPlaces, d = len(jetOf(span, u).p - p);
                if (d < nearest) nearest = d, t = u;
            }
            for (int i = 0; i < 8; ++i) {
                const Jet j = jetOf(span, t);
                const PlanePoint r = j.p - p;
                const double slope = dot(j.d1, j.d1) + dot(r, j.d2), square = dot(j.d1, j.d1);
                if (!(square > 0.0)) break;
                t = std::clamp(t - dot(r, j.d1) / (slope > 0.5 * square ? slope : square), span.t0, span.t1);
                nearest = std::min(nearest, len(jetOf(span, t).p - p));
            }
            best = std::min(best, nearest);
        }
        return best;
    }

    // Whether the parameter t of the curve lies on the piece widened by `reach`, but not outside its span: the bounds end there.
    static bool on(const Piece& q, double t, double period, double reach) {
        const double lo = std::max(q.t0 - reach, q.span->t0), hi = std::min(q.t1 + reach, q.span->t1);
        if (t >= lo && t <= hi) return true;
        return period > 0.0 && ((t + period >= lo && t + period <= hi) || (t - period >= lo && t - period <= hi));
    }

    // The angle that stays between the directions of both pieces, each widened by its reach (a negative one: they can be parallel).
    static double between(const Piece& p, const Piece& q, double reachP, double reachQ) {
        const double angle = std::atan2(std::abs(cross(p.mid.d1, q.mid.d1)), std::abs(dot(p.mid.d1, q.mid.d1)));
        return angle - p.turn(p.half() + reachP) - q.turn(q.half() + reachQ);
    }

    // The pieces run in different directions, `apart` at least: two places on them that are both within touching distance are at most
    // 2 touch / sin(apart) from each other, since the chords between them would lie in two separate cones. One of them is a hit: they are one place.
    bool crossesAtHit(const Piece& p, const Piece& q) const {
        const double angle = between(p, q, 0.0, 0.0);
        if (angle < kSteep) return false;
        // The hit may lie just outside the pieces, as far as such a place can be from one inside them.
        const double reach = 2.0 * near_ / std::sin(angle / 2.0);
        double rp = reach / (len(p.mid.d1) - p.offFirst(p.half())), rq = reach / (len(q.mid.d1) - q.offFirst(q.half()));
        if (between(p, q, rp, rq) < angle / 2.0) rp = rq = 0.0;
        return std::any_of(hits_.begin(), hits_.end(), [&](const Hit& h) { return on(p, h.ta, a_.period, rp) && on(q, h.tb, b_.period, rq); });
    }
};

} // namespace

SmoothSpan roundSpan(PlanePoint center, PlanePoint axisA, PlanePoint axisB, double t0, double t1) {
    SmoothSpan s;
    s.t0 = t0;
    s.t1 = t1;
    s.round = true;
    s.center = center;
    s.axisA = axisA;
    s.axisB = axisB;
    s.third = std::max(len(axisA), len(axisB));  // the axes are perpendicular, so every derivative is a point of the ellipse about the origin
    return s;
}

SmoothSpan bezierSpan(std::vector<PlanePoint> poles, std::vector<double> weights, double t0, double t1) {
    if (poles.size() < 2 || poles.size() > static_cast<std::size_t>(kMostSpanDegree) + 1 || !(t1 > t0) || (!weights.empty() && weights.size() != poles.size()))
        throw std::invalid_argument("not a Bezier piece the bounds are made for");
    for (const double w : weights)
        if (!(w > 0.0)) throw std::invalid_argument("a Bezier piece with a weight that is not positive");
    SmoothSpan s;
    s.t0 = t0;
    s.t1 = t1;
    // Bounds of the first three derivatives of the numerator N (about the first pole) and of the weight function W over 0 .. 1, from the
    // differences of their poles, and from them those of P = N / W by the product rule for P W = N.
    const std::size_t n = poles.size() - 1;
    std::vector<PlanePoint> q(n + 1);
    std::vector<double> w(n + 1, 1.0);
    double radius = 0.0;
    for (std::size_t i = 0; i <= n; ++i) {
        if (!weights.empty()) w[i] = weights[i];
        q[i] = (poles[i] - poles[0]) * w[i];
        radius = std::max(radius, len(poles[i] - poles[0]));
    }
    const double least = *std::min_element(w.begin(), w.end());
    std::array<double, 4> dn{}, dw{};
    double factor = 1.0;
    for (std::size_t k = 1; k <= 3 && k <= n; ++k) {
        factor *= static_cast<double>(n - k + 1);
        for (std::size_t i = 0; i + k <= n; ++i) {
            q[i] = q[i + 1] - q[i];
            w[i] = w[i + 1] - w[i];
            dn[k] = std::max(dn[k], factor * len(q[i]));
            dw[k] = std::max(dw[k], factor * std::abs(w[i]));
        }
    }
    const double p1 = (dn[1] + dw[1] * radius) / least;
    const double p2 = (dn[2] + 2.0 * dw[1] * p1 + dw[2] * radius) / least;
    const double p3 = (dn[3] + 3.0 * dw[1] * p2 + 3.0 * dw[2] * p1 + dw[3] * radius) / least;
    s.third = (weights.empty() ? dn[3] : p3) / std::pow(t1 - t0, 3);
    s.poles = std::move(poles);
    s.weights = std::move(weights);
    return s;
}

Contacts nowhereElse(const SpanCurve& a, const SpanCurve& b, const std::vector<Hit>& hits, double touch, double cluster, std::size_t& pairs) {
    return Proof(a, b, hits, touch, cluster, pairs).run();
}

} // namespace hc::model::curves
