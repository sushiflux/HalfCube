// Sketch-constraint spike, part 2: an own planegcs constraint for curvature (G2) at the joint of two curves, with an exact gradient by
// forward-mode differentiation (dual numbers), compared with the central-difference gradient of the solver-test prototype
// (spikes/solvertest/native/src/driver.cpp:253-321). Straight on planegcs (as the engine builds it), no engine code. Nothing here is
// product code.
//
// The equation: the curvature vectors of both curves at the joint are equal along the common normal n,
//   residual = (K_a - K_b) . n,  K = (C'' - (C''.t) t) / |C'|^2  (independent of the direction the curve runs),
// for a circle or arc K = (centre - q) / r^2 at the joint point q, for a line K = 0, for the clamped end of a B-spline or conic (rational:
// weights as constants) from the homogeneous end derivatives (NURBS book 3.9/3.10 on the homogeneous poles, then the quotient rule).
// Tangency at the joint is a separate constraint (angle via point, locked to 0 or pi), as in the engine.
#include <GCS.h>

#include <array>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <deque>
#include <numbers>
#include <string>
#include <vector>

namespace {

using Clock = std::chrono::steady_clock;

// ------------------------------------------------------------------------------------------------ dual numbers

struct D {
    double v = 0.0, d = 0.0;
};
D operator+(D a, D b) { return {a.v + b.v, a.d + b.d}; }
D operator-(D a, D b) { return {a.v - b.v, a.d - b.d}; }
D operator*(D a, D b) { return {a.v * b.v, a.d * b.v + a.v * b.d}; }
D operator/(D a, D b) { return {a.v / b.v, (a.d * b.v - a.v * b.d) / (b.v * b.v)}; }
D operator*(double k, D a) { return {k * a.v, k * a.d}; }
D sqrtD(D a) {
    const double s = std::sqrt(a.v);
    return {s, s > 0 ? a.d / (2 * s) : 0.0};
}

struct V {
    D x, y;
};
V operator+(V a, V b) { return {a.x + b.x, a.y + b.y}; }
V operator-(V a, V b) { return {a.x - b.x, a.y - b.y}; }
V operator*(D k, V a) { return {k * a.x, k * a.y}; }
V operator*(double k, V a) { return {k * a.x, k * a.y}; }
D dot(V a, V b) { return a.x * b.x + a.y * b.y; }

// ------------------------------------------------------------------------------------------------ ends

enum class EndKind { Line, Circle, Rational };

// One curve at the joint. Circle: params cx, cy, r, qx, qy (q the joint point). Rational: the first three poles counted from the joint
// (x0, y0, x1, y1, x2, y2), constant weights w0..w2, constant spans d1 d2 d3 of the flattened knots seen from that end, degree p.
struct End {
    EndKind kind = EndKind::Line;
    std::vector<double*> params;
    std::array<double, 3> w{1, 1, 1};
    double d1 = 1, d2 = 1, d3 = 1;
    int p = 3;
};

// First and second derivative at the joint of a rational end (in the parameter that runs away from the joint).
void rationalDerivatives(const End& e, const D* x, V& c1, V& c2) {
    const V q0{x[0], x[1]}, q1{x[2], x[3]}, q2{x[4], x[5]};
    // Homogeneous poles (w x, w y) and weights.
    const V h0 = e.w[0] * q0, h1 = e.w[1] * q1, h2 = e.w[2] * q2;
    const double p = e.p;
    const V a1 = (p / e.d1) * (h1 - h0);
    const V a2 = (p * (p - 1) / e.d2) * ((1.0 / e.d3) * (h2 - h1) - (1.0 / e.d1) * (h1 - h0));
    const double w0 = e.w[0];
    const double w1 = p / e.d1 * (e.w[1] - e.w[0]);
    const double w2 = p * (p - 1) / e.d2 * ((e.w[2] - e.w[1]) / e.d3 - (e.w[1] - e.w[0]) / e.d1);
    const V c0 = q0;
    c1 = (1.0 / w0) * (a1 - w1 * c0);
    c2 = (1.0 / w0) * (a2 - (2.0 * w1) * c1 - w2 * c0);
}

// The curvature vector of an end and, for a rational end, its unit tangent (has = false for circles and lines).
V curvatureVector(const End& e, const D* x, V& tangent, bool& has) {
    has = false;
    if (e.kind == EndKind::Line) return {{0, 0}, {0, 0}};
    if (e.kind == EndKind::Circle) {
        const V c{x[0], x[1]}, q{x[3], x[4]};
        const D r2 = x[2] * x[2];
        return (D{1, 0} / r2) * (c - q);
    }
    V c1, c2;
    rationalDerivatives(e, x, c1, c2);
    const D s2 = dot(c1, c1);
    const D s = sqrtD(s2);
    tangent = (D{1, 0} / s) * c1;
    has = true;
    const V normalPart = c2 - dot(c2, tangent) * tangent;
    return (D{1, 0} / s2) * normalPart;
}

class ConstraintCurvatureJoint : public GCS::Constraint {
public:
    ConstraintCurvatureJoint(End a, End b, bool exact) : a_(std::move(a)), b_(std::move(b)), exact_(exact) {
        for (double* p : a_.params) pvec.push_back(p);
        for (double* p : b_.params) pvec.push_back(p);
        origpvec = pvec;
        rescale();
    }

    template <class F> D residual(F value) const {
        std::vector<D> x(pvec.size());
        for (std::size_t i = 0; i < pvec.size(); ++i) x[i] = value(i);
        V ta, tb;
        bool ha = false, hb = false;
        const V ka = curvatureVector(a_, x.data(), ta, ha);
        const V kb = curvatureVector(b_, x.data() + a_.params.size(), tb, hb);
        const V t = ha ? ta : tb;  // a line on one side has no tangent of its own here; a circle - line joint is never built
        const V n{D{0, 0} - t.y, t.x};
        return dot(ka - kb, n);
    }

    void errorgrad(double* err, double* grad, double* param) override {
        if (err) *err = residual([&](std::size_t i) { return D{*pvec[i], 0.0}; }).v;
        if (!grad) return;
        if (exact_) {
            // Seed every slot that holds this parameter (the joint point is in both ends).
            *grad = residual([&](std::size_t i) { return D{*pvec[i], pvec[i] == param ? 1.0 : 0.0}; }).d;
            return;
        }
        const double old = *param;
        const double h = 1e-7 * std::max(1.0, std::fabs(old));
        *param = old + h;
        const double ep = residual([&](std::size_t i) { return D{*pvec[i], 0.0}; }).v;
        *param = old - h;
        const double em = residual([&](std::size_t i) { return D{*pvec[i], 0.0}; }).v;
        *param = old;
        *grad = (ep - em) / (2 * h);
    }

    double value() { return residual([&](std::size_t i) { return D{*pvec[i], 0.0}; }).v; }
    double exactGrad(double* param) { return residual([&](std::size_t i) { return D{*pvec[i], pvec[i] == param ? 1.0 : 0.0}; }).d; }
    double differenceGrad(double* param) {
        const double old = *param;
        const double h = 1e-7 * std::max(1.0, std::fabs(old));
        *param = old + h;
        const double ep = value();
        *param = old - h;
        const double em = value();
        *param = old;
        return (ep - em) / (2 * h);
    }

private:
    End a_, b_;
    bool exact_;
};

// ------------------------------------------------------------------------------------------------ a small model

struct Model {
    std::deque<double> store;  // stable addresses
    std::vector<double*> unknowns;
    GCS::System sys;
    std::deque<GCS::BSpline> splines;
    std::deque<GCS::Arc> arcs;
    std::deque<GCS::Line> lines;
    ConstraintCurvatureJoint* own = nullptr;

    ~Model() { sys.clear(); }
    double* unknown(double v) {
        store.push_back(v);
        unknowns.push_back(&store.back());
        return &store.back();
    }
    double* constant(double v) {
        store.push_back(v);
        return &store.back();
    }
    GCS::Point point(double x, double y, bool fixed = false) {
        return fixed ? GCS::Point(constant(x), constant(y)) : GCS::Point(unknown(x), unknown(y));
    }
    GCS::BSpline& spline(std::vector<GCS::Point> poles, std::vector<double> weights, std::vector<double> knots, std::vector<int> mults, int degree) {
        GCS::BSpline b;
        b.poles = poles;
        for (double w : weights) b.weights.push_back(constant(w));
        for (double k : knots) b.knots.push_back(constant(k));
        b.mult = mults;
        b.degree = degree;
        b.periodic = false;
        b.start = b.poles.front();
        b.end = b.poles.back();
        b.knotpointGeoids.assign(knots.size(), -2000);
        b.setupFlattenedKnots();
        splines.push_back(b);
        return splines.back();
    }
    GCS::Arc& arc(GCS::Point c, GCS::Point s, GCS::Point e) {
        GCS::Arc a;
        a.center = c;
        a.start = s;
        a.end = e;
        const double sa = std::atan2(*s.y - *c.y, *s.x - *c.x);
        double ea = std::atan2(*e.y - *c.y, *e.x - *c.x);
        if (ea <= sa) ea += 2 * std::numbers::pi;
        a.rad = unknown(std::hypot(*s.x - *c.x, *s.y - *c.y));
        a.startAngle = unknown(sa);
        a.endAngle = unknown(ea);
        arcs.push_back(a);
        sys.addConstraintArcRules(arcs.back(), 0, true);
        return arcs.back();
    }
    void tangentAt(GCS::Curve& c1, GCS::Curve& c2, GCS::Point& p, int tag) {
        double angle = sys.calculateAngleViaPoint(c1, c2, p);
        while (angle > std::numbers::pi) angle -= 2 * std::numbers::pi;
        while (angle < -std::numbers::pi) angle += 2 * std::numbers::pi;
        sys.addConstraintAngleViaPoint(c1, c2, p, constant(std::fabs(angle) > std::numbers::pi / 2 ? std::numbers::pi : 0.0), tag, true);
    }
    void curvature(End a, End b, bool exact, int tag) {
        own = new ConstraintCurvatureJoint(std::move(a), std::move(b), exact);
        own->setTag(tag);
        sys.addConstraint(own);
    }
};

// The rational end of a spline at its start (atStart) or end, spans from the flattened knots as in the prototype.
End splineEnd(GCS::BSpline& b, bool atStart) {
    End e;
    e.kind = EndKind::Rational;
    e.p = b.degree;
    const auto& U = b.flattenedknots;
    const std::size_t m = U.size() - 1, n = b.poles.size();
    const int p = b.degree;
    if (atStart) {
        e.d1 = U[p + 1] - U[1];
        e.d2 = U[p + 1] - U[2];
        e.d3 = U[p + 2] - U[2];
    } else {
        e.d1 = U[m - 1] - U[m - p - 1];
        e.d2 = U[m - 2] - U[m - p - 1];
        e.d3 = U[m - 2] - U[m - p - 2];
    }
    for (std::size_t i = 0; i < 3; ++i) {
        GCS::Point& q = atStart ? b.poles[i] : b.poles[n - 1 - i];
        e.params.push_back(q.x);
        e.params.push_back(q.y);
        e.w[i] = *(atStart ? b.weights[i] : b.weights[n - 1 - i]);
    }
    return e;
}

End circleEnd(GCS::Circle& c, GCS::Point& q) {
    End e;
    e.kind = EndKind::Circle;
    e.params = {c.center.x, c.center.y, c.rad, q.x, q.y};
    return e;
}

End lineEnd() { return End{}; }

struct Outcome {
    int dof = 0;
    std::vector<int> conflicting, redundant;
    int status = -1;
    double residual = 0.0;
    double ms = 0.0;
};

Outcome run(Model& m) {
    const auto t0 = Clock::now();
    m.sys.declareUnknowns(m.unknowns);
    m.sys.initSolution(GCS::DogLeg);
    Outcome o;
    o.dof = m.sys.dofsNumber();
    m.sys.getConflicting(o.conflicting);
    m.sys.getRedundant(o.redundant);
    o.status = m.sys.solve(true, GCS::DogLeg);
    if (o.status == GCS::Success) m.sys.applySolution();
    o.ms = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
    o.residual = m.own ? m.own->value() : 0.0;
    return o;
}

std::string tags(const std::vector<int>& v) {
    std::string s = "[";
    for (std::size_t i = 0; i < v.size(); ++i) s += (i ? "," : "") + std::to_string(v[i]);
    return s + "]";
}

void print(const char* name, const char* grad, const Outcome& o, int expectedDof, const std::string& extra = "") {
    std::printf("  %-46s %-6s dof=%3d (exp %3d) conflicting=%s redundant=%s solve=%s |res|=%.2e %6.2f ms %s\n", name, grad, o.dof, expectedDof,
                tags(o.conflicting).c_str(), tags(o.redundant).c_str(), o.status == GCS::Success ? "ok" : "FAILED", std::fabs(o.residual), o.ms,
                extra.c_str());
}

// Largest gap between the exact gradient and the central difference over every parameter of the own constraint, relative to the largest
// exact entry.
double gradientGap(Model& m) {
    double gap = 0.0, scale = 0.0;
    for (double* p : m.own->params()) {
        const double a = m.own->exactGrad(p), d = m.own->differenceGrad(p);
        gap = std::max(gap, std::fabs(a - d));
        scale = std::max(scale, std::fabs(a));
    }
    return scale > 0 ? gap / scale : gap;
}

// Signed curvature of a circle vs the spline start, after solving: to show what the residual means in mm of radius.
double splineStartRadius(GCS::BSpline& b) {
    End e = splineEnd(b, true);
    std::vector<D> x;
    for (double* p : e.params) x.push_back({*p, 0});
    V t;
    bool has;
    const V k = curvatureVector(e, x.data(), t, has);
    return 1.0 / std::sqrt(dot(k, k).v);
}

// ------------------------------------------------------------------------------------------------ cases

// K12b of the solver test, corrected (S free): arc about the fixed origin, radius 5, G2 into an open cubic spline at its start.
void arcSpline(bool exact, double radius, const char* name) {
    Model m;
    GCS::Point o = m.point(0, 0, true), s = m.point(5, 0.2), e = m.point(3, 4);
    GCS::Arc& a = m.arc(o, s, e);
    GCS::BSpline& b = m.spline({e, m.point(2.0, 5.6), m.point(-1, 7), m.point(-5, 6)}, {1, 1, 1, 1}, {0, 1}, {4, 4}, 3);
    m.sys.addConstraintCircleRadius(a, m.constant(radius), 1, true);
    m.tangentAt(a, b, e, 2);
    m.curvature(circleEnd(a, e), splineEnd(b, true), exact, 3);
    const double gap = gradientGap(m);
    const Outcome out = run(m);
    char extra[160];
    std::snprintf(extra, sizeof extra, "grad gap %.1e; arc r %.9f, spline start radius %.9f", gap, *a.rad, splineStartRadius(b));
    print(name, exact ? "exact" : "diff", out, 6, extra);
}

// A line into a spline: G2 means the spline starts with zero curvature (its first three poles on one line).
void lineSpline(bool exact) {
    Model m;
    GCS::Point a = m.point(0, 0, true), j = m.point(10, 0.3);
    m.lines.push_back(GCS::Line());
    GCS::Line& l = m.lines.back();
    l.p1 = a;
    l.p2 = j;
    GCS::BSpline& b = m.spline({j, m.point(14, 2), m.point(17, 6), m.point(18, 10)}, {1, 1, 1, 1}, {0, 1}, {4, 4}, 3);
    m.tangentAt(l, b, j, 1);
    m.curvature(lineEnd(), splineEnd(b, true), exact, 2);
    const double gap = gradientGap(m);
    const Outcome out = run(m);
    const double cross = (*b.poles[1].x - *b.poles[0].x) * (*b.poles[2].y - *b.poles[1].y) - (*b.poles[1].y - *b.poles[0].y) * (*b.poles[2].x - *b.poles[1].x);
    char extra[120];
    std::snprintf(extra, sizeof extra, "grad gap %.1e; cross(q1-q0, q2-q1) %.1e", gap, cross);
    print("line - spline start", exact ? "exact" : "diff", out, 6, extra);
}

// Two splines end to start; the first with an inner knot (non-uniform spans).
void splineSpline(bool exact) {
    Model m;
    GCS::Point j = m.point(15, 5);
    GCS::BSpline& s1 = m.spline({m.point(0, 0, true), m.point(4, 3), m.point(8, 1), m.point(11, 2), j}, {1, 1, 1, 1, 1}, {0, 0.4, 1}, {4, 1, 4}, 3);
    GCS::BSpline& s2 = m.spline({j, m.point(19, 9), m.point(22, 8), m.point(26, 12)}, {1, 1, 1, 1}, {0, 1}, {4, 4}, 3);
    m.tangentAt(s1, s2, j, 1);
    m.curvature(splineEnd(s1, false), splineEnd(s2, true), exact, 2);
    const double gap = gradientGap(m);
    const Outcome out = run(m);
    char extra[60];
    std::snprintf(extra, sizeof extra, "grad gap %.1e", gap);
    print("spline end - spline start (inner knot)", exact ? "exact" : "diff", out, 14, extra);
}

// A conic (rational, rho 0.4) into a spline.
void conicSpline(bool exact) {
    Model m;
    const double rho = 0.4, w = rho / (1 - rho);
    GCS::Point j = m.point(20, 0);
    GCS::BSpline& c = m.spline({m.point(0, 0, true), m.point(10, 10), j}, {1, w, 1}, {0, 1}, {3, 3}, 2);
    GCS::BSpline& s = m.spline({j, m.point(25, -6), m.point(31, -8), m.point(36, -7)}, {1, 1, 1, 1}, {0, 1}, {4, 4}, 3);
    m.tangentAt(c, s, j, 1);
    m.curvature(splineEnd(c, false), splineEnd(s, true), exact, 2);
    const double gap = gradientGap(m);
    const Outcome out = run(m);
    char extra[60];
    std::snprintf(extra, sizeof extra, "grad gap %.1e", gap);
    print("conic end (rho 0.4) - spline start", exact ? "exact" : "diff", out, 10, extra);
}

// The diagnosis with the own row: the spline fixed, the arc centre free; a radius dimension equal to the radius the curvature already
// gives must be redundant, one 0.5 mm larger conflicting.
void diagnosis(bool exact, double offset, const char* name, int expectedDof) {
    Model m;
    GCS::Point e = m.point(3, 4, true);
    GCS::BSpline& b = m.spline({e, m.point(2.0, 5.6, true), m.point(-1, 7, true), m.point(-5, 6, true)}, {1, 1, 1, 1}, {0, 1}, {4, 4}, 3);
    const double r0 = splineStartRadius(b);
    // A start for the centre: on the normal of the spline at e, at the right side, a bit off.
    GCS::Point o = m.point(0.3, 0.2), s = m.point(5, 0.2);
    GCS::Arc& a = m.arc(o, s, e);
    m.tangentAt(a, b, e, 1);
    m.curvature(circleEnd(a, e), splineEnd(b, true), exact, 2);
    if (offset >= 0) m.sys.addConstraintCircleRadius(a, m.constant(r0 + offset), 3, true);
    const Outcome out = run(m);
    char extra[80];
    std::snprintf(extra, sizeof extra, "radius from curvature %.6f, arc r %.6f", r0, *a.rad);
    print(name, exact ? "exact" : "diff", out, expectedDof, extra);
}

// A chain of n splines joined G2 (each 4 poles), the first pole fixed: time against n.
void chain(int n, bool exact) {
    Model m;
    std::vector<GCS::BSpline*> list;
    GCS::Point start = m.point(0, 0, true);
    for (int i = 0; i < n; ++i) {
        const double x = 10.0 * i;
        GCS::Point p1 = m.point(x + 3, 2 + (i % 2)), p2 = m.point(x + 7, -1 - (i % 3) * 0.5), p3 = m.point(x + 10, 0.5 * (i % 2));
        list.push_back(&m.spline({start, p1, p2, p3}, {1, 1, 1, 1}, {0, 1}, {4, 4}, 3));
        start = p3;
    }
    std::vector<ConstraintCurvatureJoint*> own;
    int tag = 1;
    for (int i = 1; i < n; ++i) {
        GCS::Point j = list[i]->poles[0];
        m.tangentAt(*list[i - 1], *list[i], j, tag++);
        m.curvature(splineEnd(*list[i - 1], false), splineEnd(*list[i], true), exact, tag++);
        own.push_back(m.own);
    }
    const Outcome out = run(m);
    double worst = 0;
    for (auto* c : own) worst = std::max(worst, std::fabs(c->value()));
    char name[64];
    std::snprintf(name, sizeof name, "chain of %d splines, G2 at every joint", n);
    char extra[60];
    std::snprintf(extra, sizeof extra, "worst |res| %.1e", worst);
    print(name, exact ? "exact" : "diff", out, 6 * n - 2 * (n - 1), extra);
}

} // namespace

int main() {
    std::printf("Curvature (G2) joint constraint: exact gradient (dual numbers) vs central difference\n");
    for (bool exact : {true, false}) {
        arcSpline(exact, 5.0, "arc - spline start, radius 5 (K12b, S free)");
        arcSpline(exact, 8.0, "same, radius 8");
        arcSpline(exact, 3.0, "same, radius 3");
        lineSpline(exact);
        splineSpline(exact);
        conicSpline(exact);
        diagnosis(exact, -1, "spline fixed, centre free, no radius", 1);
        diagnosis(exact, 0.0, "  + radius = radius from curvature", 1);
        diagnosis(exact, 0.5, "  + radius 0.5 mm larger", 1);
        for (int n : {5, 20, 50}) chain(n, exact);
    }
    return 0;
}
