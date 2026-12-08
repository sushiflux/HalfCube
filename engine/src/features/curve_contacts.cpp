// The places where a curve meets another curve or a plane (features/curve_contacts.hpp).
#include "features/curve_contacts.hpp"

#include <GeomAbs_CurveType.hxx>
#include <GeomAdaptor_Curve.hxx>
#include <GeomConvert_BSplineCurveToBezierCurve.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_BezierCurve.hxx>
#include <NCollection_Array1.hxx>
#include <gp_Circ.hxx>
#include <gp_Elips.hxx>
#include <gp_Hypr.hxx>
#include <gp_Parab.hxx>
#include <gp_Vec.hxx>
#include <gp_XYZ.hxx>

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <functional>
#include <limits>
#include <optional>
#include <utility>

namespace hc::features::datum {

namespace {

// Pieces count as straight when they leave the line between their ends by less than this part of the tolerance.
constexpr double kStraightShare = 0.1;
// The most halvings of one search. Curves that run close beside each other for a long way need many; beyond it a pair is searched as it is.
constexpr int kMostHalvings = 300000;

// ------------------------------------------------------------------------------------------------ pieces

// A piece of a curve: no point of it lies farther than `off` from the straight line between its ends.
struct Piece {
    double u0 = 0, u1 = 0;
    gp_XYZ p0, p1;
    double off = 0;
    // The poles of a piece of a spline, multiplied by their weights, and the weights. Empty for another curve.
    std::vector<gp_XYZ> poles;
    std::vector<double> weights;
};

double distanceToSegment(const gp_XYZ& p, const gp_XYZ& a, const gp_XYZ& b) {
    const gp_XYZ d = b - a;
    const double length2 = d.SquareModulus();
    const double t = length2 > 0.0 ? std::clamp((p - a).Dot(d) / length2, 0.0, 1.0) : 0.0;
    return (p - (a + d * t)).Modulus();
}

class Pieces {
public:
    explicit Pieces(const ContactCurve& c) : curve_(c.curve), adaptor_(c.curve, c.first, c.last) {
        const GeomAbs_CurveType type = adaptor_.GetType();
        if (type == GeomAbs_BSplineCurve) {
            GeomConvert_BSplineCurveToBezierCurve parts(adaptor_.BSpline(), c.first, c.last, 0.0);
            NCollection_Array1<double> knots(1, parts.NbArcs() + 1);
            parts.Knots(knots);
            for (int i = 1; i <= parts.NbArcs(); ++i) all.push_back(ofPoles(*parts.Arc(i), knots(i), knots(i + 1)));
        } else if (type == GeomAbs_BezierCurve) {
            all.push_back(ofPoles(*adaptor_.Bezier(), c.first, c.last));
        } else {
            if (type != GeomAbs_Line && !known(type)) {
                // A curve of another kind: how much it bends at many places, with room for what lies between them.
                constexpr int kPlaces = 512;
                for (int i = 0; i <= kPlaces; ++i) bend_ = std::max(bend_, 1.5 * curve_->DN(c.first + (c.last - c.first) * i / kPlaces, 2).Magnitude());
            }
            // Several to begin with, so no piece of a closed curve has its ends in one place.
            const int parts = type == GeomAbs_Line ? 1 : 8;
            for (int i = 0; i < parts; ++i) all.push_back(between(c.first + (c.last - c.first) * i / parts, c.first + (c.last - c.first) * (i + 1) / parts));
        }
    }

    std::vector<Piece> all;

    std::pair<Piece, Piece> halves(const Piece& p) const {
        const double middle = 0.5 * (p.u0 + p.u1);
        if (p.poles.empty()) return {between(p.u0, middle), between(middle, p.u1)};
        // De Casteljau in the middle, on the poles with their weights.
        const std::size_t n = p.poles.size();
        Piece a, b;
        a.u0 = p.u0;
        a.u1 = b.u0 = middle;
        b.u1 = p.u1;
        a.poles.resize(n);
        a.weights.resize(n);
        b.poles = p.poles;
        b.weights = p.weights;
        for (std::size_t k = 0; k < n; ++k) {
            a.poles[k] = b.poles.front();
            a.weights[k] = b.weights.front();
            for (std::size_t i = 0; i + k + 1 < n; ++i) {
                b.poles[i] = (b.poles[i] + b.poles[i + 1]) * 0.5;
                b.weights[i] = (b.weights[i] + b.weights[i + 1]) * 0.5;
            }
        }
        finish(a);
        finish(b);
        return {std::move(a), std::move(b)};
    }

private:
    static bool known(GeomAbs_CurveType t) { return t == GeomAbs_Circle || t == GeomAbs_Ellipse || t == GeomAbs_Parabola || t == GeomAbs_Hyperbola; }

    // The ends, and how far the poles lie from the line between them: the curve lies in their hull.
    static void finish(Piece& p) {
        p.p0 = p.poles.front() / p.weights.front();
        p.p1 = p.poles.back() / p.weights.back();
        p.off = 0.0;
        for (std::size_t i = 1; i + 1 < p.poles.size(); ++i) p.off = std::max(p.off, distanceToSegment(p.poles[i] / p.weights[i], p.p0, p.p1));
    }

    static Piece ofPoles(const Geom_BezierCurve& c, double u0, double u1) {
        Piece p;
        p.u0 = u0;
        p.u1 = u1;
        for (int i = 1; i <= c.NbPoles(); ++i) {
            p.weights.push_back(c.Weight(i));
            p.poles.push_back(c.Pole(i).XYZ() * c.Weight(i));
        }
        finish(p);
        return p;
    }

    // The largest second derivative between two parameters.
    double bendBetween(double u0, double u1) const {
        switch (adaptor_.GetType()) {
        case GeomAbs_Line: return 0.0;
        case GeomAbs_Circle: return adaptor_.Circle().Radius();
        case GeomAbs_Ellipse: return adaptor_.Ellipse().MajorRadius();
        case GeomAbs_Parabola: return 0.5 / adaptor_.Parabola().Focal();
        case GeomAbs_Hyperbola: {
            const double far = std::max(std::abs(u0), std::abs(u1));
            return std::hypot(adaptor_.Hyperbola().MajorRadius() * std::cosh(far), adaptor_.Hyperbola().MinorRadius() * std::sinh(far));
        }
        default: return bend_;
        }
    }

    // A curve leaves the line between two of its points by at most its second derivative x step^2 / 8.
    Piece between(double u0, double u1) const {
        Piece p;
        p.u0 = u0;
        p.u1 = u1;
        p.p0 = curve_->Value(u0).XYZ();
        p.p1 = curve_->Value(u1).XYZ();
        p.off = bendBetween(u0, u1) * (u1 - u0) * (u1 - u0) / 8.0;
        return p;
    }

    occ::handle<Geom_Curve> curve_;
    GeomAdaptor_Curve adaptor_;
    double bend_ = 0.0;
};

// How close two straight pieces come, and where (shares of their lengths).
struct Closest {
    double distance = 0, s = 0, t = 0;
};

Closest closest(const Piece& a, const Piece& b) {
    const gp_XYZ d1 = a.p1 - a.p0, d2 = b.p1 - b.p0, r = a.p0 - b.p0;
    const double aa = d1.SquareModulus(), ee = d2.SquareModulus(), f = d2.Dot(r), c = d1.Dot(r), bb = d1.Dot(d2);
    Closest out;
    if (aa > 0.0 && ee > 0.0) {
        const double den = aa * ee - bb * bb;
        // Side by side every place is as good as the other; the middle of the first piece then.
        out.s = den > 1e-14 * aa * ee ? std::clamp((bb * f - c * ee) / den, 0.0, 1.0) : 0.5;
        out.t = (bb * out.s + f) / ee;
        if (out.t < 0.0 || out.t > 1.0) {
            out.t = std::clamp(out.t, 0.0, 1.0);
            out.s = std::clamp((bb * out.t - c) / aa, 0.0, 1.0);
        }
    } else if (aa > 0.0) {
        out.s = std::clamp(-c / aa, 0.0, 1.0);
    } else if (ee > 0.0) {
        out.t = std::clamp(f / ee, 0.0, 1.0);
    }
    out.distance = ((a.p0 + d1 * out.s) - (b.p0 + d2 * out.t)).Modulus();
    return out;
}

// The last digits of a place far from the origin: what the calculation itself may be wrong by.
double noise(const Piece& p) { return 1e-14 * (p.p0.Modulus() + p.p1.Modulus()); }

// ------------------------------------------------------------------------------------------------ the stretch around a place

// The first curve at u against the other thing: the vector from there to the curve, and the part of the curve's derivative that changes it.
struct Gap {
    gp_Vec gap;
    gp_Vec across;
    double speed = 0;  // of the first curve
    double v = 0;      // where on the second curve
    double size() const { return gap.Magnitude(); }
};
// near: a parameter of the second curve close by, from which its nearest point is searched.
using GapAt = std::function<Gap(double u, double near)>;

double wrapped(const ContactCurve& c, double u) {
    if (c.round <= 0.0) return std::clamp(u, c.first, c.last);
    double s = std::fmod(u - c.first, c.round);
    if (s < 0.0) s += c.round;
    return c.first + s;
}

Gap gapToCurve(const ContactCurve& a, const ContactCurve& b, double u, double near) {
    gp_Pnt p;
    gp_Vec d;
    a.curve->D1(wrapped(a, u), p, d);
    // The nearest point of the second curve from `near` on (Newton). Away from its first guess it is one step for a line.
    double v = wrapped(b, near);
    gp_Pnt q;
    gp_Vec e, e2;
    for (int i = 0; i < 12; ++i) {
        b.curve->D2(v, q, e, e2);
        const gp_Vec off(q, p);
        const double speed2 = e.SquareMagnitude();
        double den = speed2 - off.Dot(e2);
        if (den < 0.2 * speed2) den = speed2;
        if (!(den > 0.0)) break;
        const double next = wrapped(b, v + off.Dot(e) / den);
        const bool there = std::abs(next - v) <= 1e-15 * (1.0 + std::abs(v));
        v = next;
        if (there) break;
    }
    b.curve->D1(v, q, e);
    Gap out;
    out.gap = gp_Vec(q, p);
    out.speed = d.Magnitude();
    out.v = v;
    out.across = d;
    // At an end of the second curve the nearest point stays there while the first one moves on.
    const bool atEnd = b.round <= 0.0 && ((v <= b.first && out.gap.Dot(e) < 0.0) || (v >= b.last && out.gap.Dot(e) > 0.0));
    if (!atEnd && e.SquareMagnitude() > 0.0) out.across -= e * (d.Dot(e) / e.SquareMagnitude());
    return out;
}

// A stretch of the first curve that lies within the tolerance, and the place it stands for.
struct Stretch {
    double from = 0, to = 0;
    double u = 0, v = 0;
};

// From u towards where the gap is smallest, always a step that makes it smaller.
std::pair<double, Gap> settled(const ContactCurve& a, const GapAt& at, double u, double near) {
    Gap g = at(u, near);
    for (int i = 0; i < 40; ++i) {
        const double across2 = g.across.SquareMagnitude();
        if (!(across2 > 0.0) || g.size() == 0.0) break;
        double step = -g.gap.Dot(g.across) / across2;
        bool better = false;
        for (int k = 0; k < 30 && !better; ++k, step *= 0.5) {
            const double next = a.round > 0.0 ? u + step : std::clamp(u + step, a.first, a.last);
            if (next == u) break;
            const Gap n = at(next, g.v);
            if (n.size() < g.size()) {
                u = next;
                g = n;
                better = true;
            }
        }
        if (!better) break;
    }
    return {u, g};
}

std::optional<Stretch> stretchAt(const ContactCurve& a, const GapAt& at, double u, double near, double tol) {
    const std::pair<double, Gap> settledAt = settled(a, at, u, near);
    const double best = settledAt.first;
    const Gap& g = settledAt.second;
    if (g.size() > tol) return std::nullopt;
    Stretch out{best, best, best, g.v};
    // Out to both sides until the curve has left the other one. The steps grow from what it takes to cross the tolerance at a right angle.
    struct Exit {
        double inside = 0, outside = 0, v = 0;
        gp_Vec gap;
        bool left = false;  // the curve left the other one; false: it ended first
    };
    const auto leave = [&](double way) {
        Exit e;
        e.inside = e.outside = best;
        e.v = g.v;
        double step = std::max(0.5 * tol / std::max(g.speed, 1e-9), 1e-14 * (1.0 + std::abs(best)));
        for (int i = 0; i < 200; ++i, step *= 1.5) {
            double next = e.inside + way * step;
            if (a.round > 0.0 && std::abs(next - best) >= a.round) break;
            if (a.round <= 0.0) next = std::clamp(next, a.first, a.last);
            if (next == e.inside) break;
            const Gap n = at(next, e.v);
            if (n.size() > tol) {
                e.outside = next;
                e.gap = n.gap;
                e.left = true;
                break;
            }
            e.inside = next;
            e.v = n.v;
        }
        return e;
    };
    const Exit before = leave(-1.0), after = leave(1.0);
    out.from = before.left ? before.outside : before.inside;
    out.to = after.left ? after.outside : after.inside;

    // A curve that leaves on the side it came from touched the other one, and so did one that ran along it up to its end; everything else
    // crosses it in the place found.
    const bool along = g.across.Magnitude() <= 1e-3 * g.speed;
    const bool touched = before.left && after.left ? before.gap.Dot(after.gap) > 0.0 : along;
    if (!touched) return out;
    const auto border = [&](const Exit& e) {
        if (!e.left) return e.inside;
        double in = e.inside, beyond = e.outside;
        for (int i = 0; i < 50; ++i) {
            const double middle = 0.5 * (in + beyond);
            if (at(middle, e.v).size() > tol) beyond = middle;
            else in = middle;
        }
        return in;
    };
    out.u = 0.5 * (border(before) + border(after));
    out.v = at(out.u, g.v).v;
    return out;
}

// The stretches found so far; a place in one of them is not searched again.
class Found {
public:
    Found(const ContactCurve& a, GapAt at, double tol) : a_(a), at_(std::move(at)), tol_(tol) {}

    void search(double u, double near) {
        if (has(u)) return;
        std::optional<Stretch> s = stretchAt(a_, at_, u, near, tol_);
        if (s && !has(s->u)) stretches.push_back(*s);
    }

    std::vector<Stretch> stretches;

private:
    bool has(double u) const {
        return std::any_of(stretches.begin(), stretches.end(), [&](const Stretch& s) {
            // Nothing but the place itself when the stretch is only a point.
            const auto in = [&](double w) { return w >= s.from && w <= s.to; };
            return in(u) || (a_.round > 0.0 && (in(u + a_.round) || in(u - a_.round)));
        });
    }
    const ContactCurve& a_;
    GapAt at_;
    double tol_;
};

} // namespace

std::vector<Contact> contactsOf(const ContactCurve& a, const ContactCurve& b, double tol) {
    const Pieces pa(a), pb(b);
    Found found(a, [&](double u, double near) { return gapToCurve(a, b, u, near); }, tol);
    std::vector<std::pair<Piece, Piece>> open;
    for (const Piece& x : pa.all)
        for (const Piece& y : pb.all) open.emplace_back(x, y);
    for (int halvings = 0; !open.empty();) {
        const auto [x, y] = std::move(open.back());
        open.pop_back();
        const Closest c = closest(x, y);
        if (c.distance > x.off + y.off + tol + noise(x) + noise(y)) continue;
        if (x.off + y.off <= kStraightShare * tol || halvings >= kMostHalvings) {
            found.search(x.u0 + (x.u1 - x.u0) * c.s, y.u0 + (y.u1 - y.u0) * c.t);
            continue;
        }
        ++halvings;
        if (x.off >= y.off) {
            auto [left, right] = pa.halves(x);
            open.emplace_back(std::move(right), y);
            open.emplace_back(std::move(left), y);
        } else {
            auto [left, right] = pb.halves(y);
            open.emplace_back(x, std::move(right));
            open.emplace_back(x, std::move(left));
        }
    }
    std::vector<Contact> out;
    for (const Stretch& s : found.stretches) {
        const double u = wrapped(a, s.u), v = wrapped(b, s.v);
        out.push_back({u, v, gp_Pnt((a.curve->Value(u).XYZ() + b.curve->Value(v).XYZ()) * 0.5)});
    }
    return out;
}

std::vector<Contact> contactsOf(const ContactCurve& a, const gp_Pln& plane, double tol) {
    const Pieces pieces(a);
    const gp_XYZ origin = plane.Location().XYZ(), normal = plane.Axis().Direction().XYZ();
    const auto height = [&](const gp_XYZ& p) { return (p - origin).Dot(normal); };
    const auto at = [&](double u, double) {
        gp_Pnt p;
        gp_Vec d;
        a.curve->D1(wrapped(a, u), p, d);
        Gap g;
        g.gap = gp_Vec(normal * height(p.XYZ()));
        g.across = gp_Vec(normal * d.XYZ().Dot(normal));
        g.speed = d.Magnitude();
        return g;
    };
    Found found(a, at, tol);
    std::vector<Piece> open = pieces.all;
    for (int halvings = 0; !open.empty();) {
        const Piece x = std::move(open.back());
        open.pop_back();
        const double h0 = height(x.p0), h1 = height(x.p1), room = x.off + tol + noise(x);
        if (std::min(h0, h1) > room || std::max(h0, h1) < -room) continue;
        if (x.off <= kStraightShare * tol || halvings >= kMostHalvings) {
            found.search(x.u0 + (x.u1 - x.u0) * (h0 == h1 ? 0.5 : std::clamp(h0 / (h0 - h1), 0.0, 1.0)), 0.0);
            continue;
        }
        ++halvings;
        auto [left, right] = pieces.halves(x);
        open.push_back(std::move(right));
        open.push_back(std::move(left));
    }
    std::vector<Contact> out;
    for (const Stretch& s : found.stretches) {
        const double u = wrapped(a, s.u);
        out.push_back({u, 0.0, a.curve->Value(u)});
    }
    return out;
}

} // namespace hc::features::datum
