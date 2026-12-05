// The curvature (G2) row of a joint (see curvature_constraint.hpp): the curve ends as numbers with exact derivatives (forward-mode dual
// numbers), the planegcs constraint built on them, and the same numbers for the check of a solved sketch.
#include "sketch/curvature_constraint.hpp"

#include "sketch/sketch_curves.hpp"
#include "sketch/sketch_solver.hpp"
#include "sketch/sketch_system.hpp"

#include <algorithm>
#include <cmath>
#include <optional>
#include <utility>

namespace hc::sketch::detail {

namespace {

// ------------------------------------------------------------------------------------------------ dual numbers

// A value and its derivative along one parameter (forward mode).
struct Dual {
    double v = 0.0;
    double d = 0.0;
};

Dual operator+(Dual a, Dual b) { return {a.v + b.v, a.d + b.d}; }
Dual operator-(Dual a, Dual b) { return {a.v - b.v, a.d - b.d}; }
Dual operator-(Dual a) { return {-a.v, -a.d}; }
Dual operator*(Dual a, Dual b) { return {a.v * b.v, a.d * b.v + a.v * b.d}; }
Dual operator/(Dual a, Dual b) { return {a.v / b.v, (a.d * b.v - a.v * b.d) / (b.v * b.v)}; }
Dual operator*(double k, Dual a) { return {k * a.v, k * a.d}; }
Dual sqrtOf(Dual a) {
    const double s = std::sqrt(a.v);
    return {s, s > 0.0 ? a.d / (2.0 * s) : 0.0};
}
Dual cosOf(Dual a) { return {std::cos(a.v), -std::sin(a.v) * a.d}; }
Dual sinOf(Dual a) { return {std::sin(a.v), std::cos(a.v) * a.d}; }

struct DVec {
    Dual x, y;
};

DVec operator+(DVec a, DVec b) { return {a.x + b.x, a.y + b.y}; }
DVec operator-(DVec a, DVec b) { return {a.x - b.x, a.y - b.y}; }
DVec operator*(Dual k, DVec a) { return {k * a.x, k * a.y}; }
DVec operator*(double k, DVec a) { return {k * a.x, k * a.y}; }
Dual dot(DVec a, DVec b) { return a.x * b.x + a.y * b.y; }
DVec perpendicular(DVec a) { return {-a.y, a.x}; }

// ------------------------------------------------------------------------------------------------ the ends

// A curve end at the joint: a tangent (any length, either sense) and the curvature vector.
struct EndShape {
    DVec tangent;
    DVec curvature;
};

const DVec kZero{{0.0, 0.0}, {0.0, 0.0}};

// K = (C'' - (C''.t) t) / |C'|^2 from the first and second derivative; zero where the first derivative vanishes (a degenerate end,
// whose curvature is not defined; the tangent row then has no direction either).
EndShape fromDerivatives(DVec c1, DVec c2) {
    const Dual s2 = dot(c1, c1);
    if (!(s2.v > 0.0)) return {c1, kZero};
    const Dual s = sqrtOf(s2);
    const DVec t = (Dual{1.0, 0.0} / s) * c1;
    const DVec normalPart = c2 - dot(c2, t) * t;
    return {c1, (Dual{1.0, 0.0} / s2) * normalPart};
}

// The first and second derivative at the clamped end of a rational B-spline from its three poles nearest the end (q0 at the end),
// their weights, the degree and the spans of its knot vector seen from the end; the parameter runs away from the end.
EndShape rationalEnd(const CurveEnd& e, const Dual* x) {
    const DVec q0{x[0], x[1]}, q1{x[2], x[3]}, q2{x[4], x[5]};
    const double p = e.degree;
    const auto& [d1, d2, d3] = e.spans;
    const auto& [w0, w1, w2] = e.weights;
    // Homogeneous (weighted) poles and the weight function: A = sum N w P, w = sum N w.
    const DVec h0 = w0 * q0, h1 = w1 * q1, h2 = w2 * q2;
    const DVec a1 = (p / d1) * (h1 - h0);
    const DVec a2 = (p * (p - 1.0) / d2) * ((1.0 / d3) * (h2 - h1) - (1.0 / d1) * (h1 - h0));
    const double dw1 = p / d1 * (w1 - w0);
    const double dw2 = p * (p - 1.0) / d2 * ((w2 - w1) / d3 - (w1 - w0) / d1);
    // C = A / w: C' = (A' - w' C) / w, C'' = (A'' - 2 w' C' - w'' C) / w.
    const DVec c1 = (1.0 / w0) * (a1 - dw1 * q0);
    const DVec c2 = (1.0 / w0) * (a2 - (2.0 * dw1) * c1 - dw2 * q0);
    return fromDerivatives(c1, c2);
}

EndShape endShape(const CurveEnd& e, const Dual* x) {
    switch (e.kind) {
    case CurveEndKind::Line: return {DVec{x[2], x[3]} - DVec{x[0], x[1]}, kZero};
    case CurveEndKind::Arc: {
        // K = (c - q) / r^2 at the joint point q; the tangent is perpendicular to the radius.
        const DVec c{x[0], x[1]}, q{x[3], x[4]};
        return {perpendicular(q - c), (Dual{1.0, 0.0} / (x[2] * x[2])) * (c - q)};
    }
    case CurveEndKind::EllipseArc: {
        // As planegcs' Ellipse: major direction u towards focus 1, minor direction v a quarter turn counter-clockwise, major radius
        // a = sqrt(|f - c|^2 + b^2); C(t) = c + a cos t u + b sin t v.
        const DVec c{x[0], x[1]}, f{x[2], x[3]};
        const Dual b = x[4], t = x[5];
        const DVec fc = f - c;
        const Dual cf2 = dot(fc, fc);
        const Dual cf = sqrtOf(cf2);
        const DVec u = (Dual{1.0, 0.0} / cf) * fc;
        const DVec v = perpendicular(u);
        const Dual a = sqrtOf(cf2 + b * b);
        const Dual co = cosOf(t), si = sinOf(t);
        const DVec c1 = (-(a * si)) * u + (b * co) * v;
        const DVec c2 = (-(a * co)) * u + (-(b * si)) * v;
        return fromDerivatives(c1, c2);
    }
    case CurveEndKind::Spline:
    case CurveEndKind::Conic: return rationalEnd(e, x);
    }
    return {kZero, kZero};
}

// The residual (K_a - K_b) . n at the joint, n the unit normal of the tangent of the end whose tangent is longer (both are parallel
// once the tangent row holds; the longer one is the better defined).
Dual jointResidual(const CurveEnd& a, const CurveEnd& b, const Dual* xa, const Dual* xb) {
    const EndShape ea = endShape(a, xa), eb = endShape(b, xb);
    const Dual la = dot(ea.tangent, ea.tangent), lb = dot(eb.tangent, eb.tangent);
    const DVec t = la.v >= lb.v ? ea.tangent : eb.tangent;
    const Dual len2 = la.v >= lb.v ? la : lb;
    if (!(len2.v > 0.0)) return dot(ea.curvature - eb.curvature, ea.curvature - eb.curvature);
    const DVec n = (Dual{1.0, 0.0} / sqrtOf(len2)) * perpendicular(t);
    return dot(ea.curvature - eb.curvature, n);
}

std::vector<Dual> plainValues(const CurveEnd& e) {
    std::vector<Dual> x;
    x.reserve(e.params.size());
    for (const double* p : e.params) x.push_back({*p, 0.0});
    return x;
}

// ------------------------------------------------------------------------------------------------ ends from a sketch

enum class EndKind { None, Line, Arc, EllipseArc, Spline, Conic };

EndKind kindOf(const Sketch& s, const std::string& id) {
    if (s.line(id)) return EndKind::Line;
    if (s.arc(id)) return EndKind::Arc;
    if (s.ellipseArc(id)) return EndKind::EllipseArc;
    if (const Spline* sp = s.spline(id)) return sp->periodic ? EndKind::None : EndKind::Spline;
    if (s.conic(id)) return EndKind::Conic;
    return EndKind::None;
}

bool isCurve(const Sketch& s, const std::string& id) {
    return s.line(id) || s.arc(id) || s.circle(id) || s.ellipse(id) || s.ellipseArc(id) || s.spline(id) || s.conic(id);
}

// Plain values of the curve ends of a sketch, kept apart from the CurveEnd that points into them.
struct EndStore {
    std::vector<double> values;
    CurveEnd end;
};

std::vector<double> flatOpenKnots(const std::vector<double>& knots, const std::vector<int>& mults) {
    std::vector<double> flat;
    for (std::size_t i = 0; i < knots.size(); ++i)
        for (int m = 0; m < mults[i]; ++m) flat.push_back(knots[i]);
    return flat;
}

void pointValues(const Sketch& s, const std::string& id, std::vector<double>& out) {
    const Point* p = s.point(id);
    if (!p) throw SketchError("A curve of the sketch refers to \"" + id + "\", which is no point of the sketch.");
    out.push_back(p->x);
    out.push_back(p->y);
}

// The end of curve `id` at its end point `at`, with values from the sketch.
void endOf(const Sketch& s, const std::string& id, const std::string& at, EndStore& store) {
    std::vector<double>& v = store.values;
    CurveEnd& e = store.end;
    if (const Line* l = s.line(id)) {
        e.kind = CurveEndKind::Line;
        const bool start = l->p1 == at;
        pointValues(s, start ? l->p1 : l->p2, v);
        pointValues(s, start ? l->p2 : l->p1, v);
    } else if (const Arc* a = s.arc(id)) {
        e.kind = CurveEndKind::Arc;
        pointValues(s, a->center, v);
        v.push_back(a->radius);
        pointValues(s, a->start == at ? a->start : a->end, v);
    } else if (const EllipseArc* ea = s.ellipseArc(id)) {
        e.kind = CurveEndKind::EllipseArc;
        const EllipseShape shape = ellipseShape(s, *ea);
        const Vec2 f = ellipseFocus(shape);
        const Point* q = s.point(ea->start == at ? ea->start : ea->end);
        if (!q) throw SketchError("Ellipse arc \"" + id + "\" refers to a point that is not in the sketch.");
        v = {shape.center.x, shape.center.y, f.x, f.y, shape.b, ellipseParameter(shape, {q->x, q->y})};
    } else if (const Spline* sp = s.spline(id)) {
        e.kind = CurveEndKind::Spline;
        const bool start = sp->poles.front() == at;
        const std::size_t n = sp->poles.size();
        for (std::size_t i = 0; i < 3; ++i) pointValues(s, sp->poles[start ? i : n - 1 - i], v);
        e.degree = sp->degree;
        e.spans = endSpans(flatOpenKnots(sp->knots, sp->mults), sp->degree, start);
    } else if (const Conic* k = s.conic(id)) {
        e.kind = CurveEndKind::Conic;
        const bool start = k->start == at;
        for (const std::string* p : {start ? &k->start : &k->end, &k->apex, start ? &k->end : &k->start}) pointValues(s, *p, v);
        e.degree = 2;
        e.weights = {1.0, conicApexWeight(k->rho), 1.0};
        e.spans = {1.0, 1.0, 1.0};
    }
    e.params.clear();
    for (double& x : v) e.params.push_back(&x);
}

} // namespace

// ------------------------------------------------------------------------------------------------ public

std::array<double, 3> endSpans(const std::vector<double>& u, int degree, bool atStart) {
    const auto p = static_cast<std::size_t>(degree);
    if (atStart) return {u[p + 1] - u[1], u[p + 1] - u[2], u[p + 2] - u[2]};
    const std::size_t m = u.size() - 1;
    return {u[m - 1] - u[m - p - 1], u[m - 2] - u[m - p - 1], u[m - 2] - u[m - p - 2]};
}

ConstraintCurvatureJoint::ConstraintCurvatureJoint(CurveEnd a, CurveEnd b) : a_(std::move(a)), b_(std::move(b)) {
    // pvec holds the parameters of a, then those of b; planegcs may redirect them (equal parameters reduced to one), so every value
    // is read through pvec, never through the pointers of the ends.
    for (double* p : a_.params) pvec.push_back(p);
    for (double* p : b_.params) pvec.push_back(p);
    origpvec = pvec;
    rescale();
}

GCS::ConstraintType ConstraintCurvatureJoint::getTypeId() { return GCS::None; }

void ConstraintCurvatureJoint::errorgrad(double* err, double* grad, double* param) {
    // One pass per request: plain values for the error, the derivative seeded at every slot that holds `param` (the joint point can
    // appear in both ends, and a reduced parameter in several slots).
    std::vector<Dual> x(pvec.size());
    const auto evaluate = [&](const double* seed) {
        for (std::size_t i = 0; i < pvec.size(); ++i) x[i] = {*pvec[i], seed != nullptr && pvec[i] == seed ? 1.0 : 0.0};
        return jointResidual(a_, b_, x.data(), x.data() + a_.params.size());
    };
    if (err) *err = evaluate(nullptr).v;
    if (grad) *grad = evaluate(param).d;
}

CurvatureJoint curvatureJoint(const Sketch& s, const Constraint& c) {
    if (c.refs.size() != 2) throw SketchError("Constraint \"" + c.id + "\" (curvature) needs 2 references, got " + std::to_string(c.refs.size()) + ".");
    const std::string& a = c.refs[0];
    const std::string& b = c.refs[1];
    // The fixed axes have no ends: like a circle, a form the solver cannot map (NoJoint), not a broken constraint.
    for (const std::string* r : {&a, &b})
        if (!isCurve(s, *r) && *r != kAxisU && *r != kAxisV)
            throw SketchError("Constraint \"" + c.id + "\" (curvature) needs two curves of the sketch, got \"" + *r + "\".");
    if (a == b) throw SketchError("Constraint \"" + c.id + "\" (curvature) names \"" + a + "\" twice; a curve is never joined to itself.");
    const EndKind ka = kindOf(s, a), kb = kindOf(s, b);
    if (ka == EndKind::Line && kb == EndKind::Line)
        throw SketchError("Constraint \"" + c.id + "\" (curvature) joins two lines; lines have no curvature (collinear keeps them in one line).");
    CurvatureJoint out;
    if (ka == EndKind::None || kb == EndKind::None) return out;
    const std::optional<TangentJoint> joint = curveJoint(s, a, b);
    if (!joint) return out;
    out.first = joint->first;
    out.second = joint->second;
    const auto alwaysCurved = [](EndKind k) { return k == EndKind::Arc || k == EndKind::EllipseArc || k == EndKind::Conic; };
    if (ka == EndKind::Arc && kb == EndKind::Arc) out.form = CurvatureForm::ArcArc;
    else if ((ka == EndKind::Line && alwaysCurved(kb)) || (kb == EndKind::Line && alwaysCurved(ka))) out.form = CurvatureForm::LineAndCurved;
    else out.form = CurvatureForm::Row;
    return out;
}

double curvatureResidual(const Sketch& s, const Constraint& c) {
    const CurvatureJoint j = curvatureJoint(s, c);
    const std::string& a = c.refs[0];
    const std::string& b = c.refs[1];
    switch (j.form) {
    case CurvatureForm::NoJoint:
        throw SketchUnsupported("Constraint \"" + c.id + "\" (curvature) between \"" + a + "\" and \"" + b + "\" has no shared end point to check.",
                                {c.id, a, b});
    case CurvatureForm::ArcArc: {
        const Point* m1 = s.point(s.arc(a)->center);
        const Point* m2 = s.point(s.arc(b)->center);
        return std::hypot(m1->x - m2->x, m1->y - m2->y);
    }
    case CurvatureForm::LineAndCurved:
    case CurvatureForm::Row: break;
    }
    EndStore ea, eb;
    endOf(s, a, j.first, ea);
    endOf(s, b, j.second, eb);
    const std::vector<Dual> xa = plainValues(ea.end), xb = plainValues(eb.end);
    const EndShape sa = endShape(ea.end, xa.data()), sb = endShape(eb.end, xb.data());
    const double ta = std::hypot(sa.tangent.x.v, sa.tangent.y.v), tb = std::hypot(sb.tangent.x.v, sb.tangent.y.v);
    const double sine = ta > 0.0 && tb > 0.0 ? std::abs(sa.tangent.x.v * sb.tangent.y.v - sa.tangent.y.v * sb.tangent.x.v) / (ta * tb) : 0.0;
    const double gap = std::hypot(sa.curvature.x.v - sb.curvature.x.v, sa.curvature.y.v - sb.curvature.y.v);
    return std::max(sine, gap);
}

std::array<double, 2> curvatureVector(const CurveEnd& e) {
    const std::vector<Dual> x = plainValues(e);
    const EndShape shape = endShape(e, x.data());
    return {shape.curvature.x.v, shape.curvature.y.v};
}

} // namespace hc::sketch::detail
