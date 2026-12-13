#include "sketch_ops/curve_set.hpp"

#include <Standard_Failure.hxx>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <stdexcept>

namespace hc::sketch_ops {

namespace {

using model::LoopBSpline;
using model::LoopEllipse;
using model::PlanePoint;
using model::curves::PlaneCurve;

constexpr double kTwoPi = 2.0 * std::numbers::pi;

double normAngle(double a) {
    a = std::fmod(a, kTwoPi);
    if (a < 0.0) a += kTwoPi;
    if (a >= kTwoPi) a -= kTwoPi;
    return a;
}

PlanePoint sub(PlanePoint a, PlanePoint b) { return {a.x - b.x, a.y - b.y}; }
double length(PlanePoint a) { return std::hypot(a.x, a.y); }

// The position of a point of the sketch, or false when the sketch has no such point.
bool pointAt(const sketch::Sketch& s, const std::string& id, PlanePoint& out) {
    const sketch::Point* p = s.point(id);
    if (!p) return false;
    out = {p->x, p->y};
    return true;
}

// The whole ellipse of three points, like findRegions reads it (major radius greater than minor radius greater than the touching
// distance).
bool ellipseOf(const sketch::Sketch& s, const std::string& center, const std::string& majorEnd, const std::string& minorEnd, LoopEllipse& e) {
    PlanePoint c, a, b;
    if (!pointAt(s, center, c) || !pointAt(s, majorEnd, a) || !pointAt(s, minorEnd, b)) return false;
    e.center = c;
    e.major = length(sub(a, c));
    e.minor = length(sub(b, c));
    if (!(e.major > e.minor && e.minor > model::curves::kTouch)) return false;
    e.axis = {(a.x - c.x) / e.major, (a.y - c.y) / e.major};
    return true;
}

void finish(CurveRec& r) {
    if (!r.geom) return;
    r.geom->box(r.x0, r.y0, r.x1, r.y1);
}

// Each maker leaves `geom` null when the curve is no curve (no length, missing points, refused by the kernel).
CurveRec makeLine(const sketch::Sketch& s, const sketch::Line& l, bool projected) {
    CurveRec r;
    r.id = l.id;
    r.kind = CurveKind::Line;
    r.projected = projected;
    PlanePoint a, b;
    if (!pointAt(s, l.p1, a) || !pointAt(s, l.p2, b) || length(sub(a, b)) <= model::curves::kTouch) return r;
    r.geom = std::make_shared<const PlaneCurve>(PlaneCurve::line(a, b));
    r.open = true;
    r.endA = a;
    r.endB = b;
    r.tA = 0.0;
    r.tB = 1.0;
    finish(r);
    return r;
}

CurveRec makeCircle(const sketch::Sketch& s, const sketch::Circle& c, bool projected) {
    CurveRec r;
    r.id = c.id;
    r.kind = CurveKind::Circle;
    r.projected = projected;
    PlanePoint m;
    if (!pointAt(s, c.center, m) || !(c.radius > 0.0)) return r;
    r.geom = std::make_shared<const PlaneCurve>(PlaneCurve::circle(m, c.radius));
    r.center = m;
    r.radius = c.radius;
    finish(r);
    return r;
}

CurveRec makeArc(const sketch::Sketch& s, const sketch::Arc& a, bool projected) {
    CurveRec r;
    r.id = a.id;
    r.kind = CurveKind::Arc;
    r.projected = projected;
    PlanePoint m, p, q;
    if (!pointAt(s, a.center, m) || !pointAt(s, a.start, p) || !pointAt(s, a.end, q) || !(a.radius > 0.0)) return r;
    const double t0 = normAngle(std::atan2(p.y - m.y, p.x - m.x));
    const double sweep = normAngle(std::atan2(q.y - m.y, q.x - m.x) - t0);
    if (!(sweep > 0.0) || length(sub(p, q)) <= model::curves::kTouch) return r;
    try {
        r.geom = std::make_shared<const PlaneCurve>(PlaneCurve::arc(m, a.radius, t0, sweep));
    } catch (const Standard_Failure&) {
        return r;
    }
    r.open = true;
    r.endA = p;
    r.endB = q;
    r.tA = 0.0;
    r.tB = sweep;
    r.center = m;
    r.radius = a.radius;
    r.startAngle = t0;
    r.sweep = sweep;
    finish(r);
    return r;
}

CurveRec makeEllipse(const sketch::Sketch& s, const sketch::Ellipse& e) {
    CurveRec r;
    r.id = e.id;
    r.kind = CurveKind::Ellipse;
    LoopEllipse le;
    if (!ellipseOf(s, e.center, e.majorEnd, e.minorEnd, le)) return r;
    try {
        r.geom = std::make_shared<const PlaneCurve>(PlaneCurve::ellipse(le));
    } catch (const Standard_Failure&) {
        return r;
    }
    r.ellipse = le;
    finish(r);
    return r;
}

CurveRec makeEllipseArc(const sketch::Sketch& s, const sketch::EllipseArc& e) {
    CurveRec r;
    r.id = e.id;
    r.kind = CurveKind::EllipseArc;
    LoopEllipse le;
    PlanePoint p, q;
    if (!ellipseOf(s, e.center, e.majorEnd, e.minorEnd, le) || !pointAt(s, e.start, p) || !pointAt(s, e.end, q) || length(sub(p, q)) <= model::curves::kTouch)
        return r;
    // The parameter of a point of the ellipse: its coordinates along the axes scaled to the unit circle (the points lie on the
    // ellipse, the solver keeps them there).
    const PlanePoint perp{-le.axis.y, le.axis.x};
    const auto paramOf = [&](PlanePoint v) {
        const PlanePoint d = sub(v, le.center);
        return std::atan2((d.x * perp.x + d.y * perp.y) / le.minor, (d.x * le.axis.x + d.y * le.axis.y) / le.major);
    };
    const double ts = paramOf(p);
    const double sweep = normAngle(paramOf(q) - ts);
    if (!(sweep > 0.0)) return r;
    const double t0 = normAngle(ts);
    try {
        r.geom = std::make_shared<const PlaneCurve>(PlaneCurve::ellipseArc(le, t0, t0 + sweep));
    } catch (const Standard_Failure&) {
        return r;
    } catch (const std::invalid_argument&) {
        return r;
    }
    r.open = true;
    r.endA = p;
    r.endB = q;
    r.tA = t0;
    r.tB = t0 + sweep;
    r.sweep = sweep;
    r.ellipse = le;
    finish(r);
    return r;
}

CurveRec makeSpline(const sketch::Sketch& s, const sketch::Spline& sp) {
    CurveRec r;
    r.id = sp.id;
    r.kind = CurveKind::Spline;
    LoopBSpline b;
    for (const std::string& id : sp.poles) {
        PlanePoint p;
        if (!pointAt(s, id, p)) return r;
        b.poles.push_back(p);
    }
    b.weights.assign(b.poles.size(), 1.0);
    b.knots = sp.knots;
    b.mults = sp.mults;
    b.degree = sp.degree;
    b.periodic = sp.periodic;
    try {
        r.geom = std::make_shared<const PlaneCurve>(PlaneCurve::bspline(b));
    } catch (const Standard_Failure&) {
        return r;
    } catch (const std::invalid_argument&) {
        return r;
    }
    if (!sp.periodic) {
        r.open = true;
        r.endA = b.poles.front();
        r.endB = b.poles.back();
        r.tA = r.geom->first();
        r.tB = r.geom->last();
    }
    finish(r);
    return r;
}

CurveRec makeConic(const sketch::Sketch& s, const sketch::Conic& c) {
    CurveRec r;
    r.id = c.id;
    r.kind = CurveKind::Conic;
    PlanePoint p, apex, q;
    if (!pointAt(s, c.start, p) || !pointAt(s, c.apex, apex) || !pointAt(s, c.end, q) || !(c.rho > 0.0 && c.rho < 1.0)) return r;
    LoopBSpline b;
    b.poles = {p, apex, q};
    b.weights = {1.0, c.rho / (1.0 - c.rho), 1.0};
    b.knots = {0.0, 1.0};
    b.mults = {3, 3};
    b.degree = 2;
    try {
        r.geom = std::make_shared<const PlaneCurve>(PlaneCurve::bspline(b));
    } catch (const Standard_Failure&) {
        return r;
    } catch (const std::invalid_argument&) {
        return r;
    }
    r.open = true;
    r.endA = p;
    r.endB = q;
    r.tA = 0.0;
    r.tB = 1.0;
    finish(r);
    return r;
}

} // namespace

std::vector<CurveRec> collectCurves(const model::SketchInput& input) {
    const sketch::Sketch& s = input.sketch;
    std::vector<CurveRec> out;
    // Own curves first, then the projected ones; the projected lines and circles come with the sketch (fixed, ids with @).
    for (const bool projected : {false, true}) {
        for (const sketch::Line& l : s.lines)
            if (sketch::isReserved(l.id) == projected) out.push_back(makeLine(s, l, projected));
        for (const sketch::Circle& c : s.circles)
            if (sketch::isReserved(c.id) == projected) out.push_back(makeCircle(s, c, projected));
        if (!projected) {
            // The fixed (projected) arcs, ellipses, ellipse arcs and splines the sketch holds for the solver are no own curves;
            // the projected arcs come below from input.arcs, the other projected curves take no part here.
            for (const sketch::Arc& a : s.arcs)
                if (!a.fixed) out.push_back(makeArc(s, a, false));
            for (const sketch::Ellipse& e : s.ellipses)
                if (!e.fixed) out.push_back(makeEllipse(s, e));
            for (const sketch::EllipseArc& e : s.ellipseArcs)
                if (!e.fixed) out.push_back(makeEllipseArc(s, e));
            for (const sketch::Spline& sp : s.splines)
                if (!sp.fixed) out.push_back(makeSpline(s, sp));
            for (const sketch::Conic& c : s.conics) out.push_back(makeConic(s, c));
        } else {
            for (const sketch::Arc& a : input.arcs) out.push_back(makeArc(s, a, true));
        }
    }
    return out;
}

const CurveRec* findOwnCurve(const std::vector<CurveRec>& curves, const std::string& id) {
    for (const CurveRec& c : curves)
        if (!c.projected && c.id == id) return &c;
    return nullptr;
}

} // namespace hc::sketch_ops
