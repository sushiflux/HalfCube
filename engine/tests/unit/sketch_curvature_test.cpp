// Curvature continuity (G2) at a joint (decision E42). The cases go
// through the engine's own solve().
#include "sketch/curvature_constraint.hpp"
#include "sketch/sketch_check.hpp"
#include "sketch/sketch_solver.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <numbers>
#include <random>
#include <string>
#include <vector>

using namespace hc::sketch;
using T = ConstraintType;

namespace {

Constraint con(std::string id, T t, std::vector<std::string> refs, double value = 0.0) {
    Constraint c;
    c.id = std::move(id);
    c.type = t;
    c.refs = std::move(refs);
    c.value = value;
    return c;
}

bool contains(const std::vector<std::string>& v, const std::string& id) { return std::find(v.begin(), v.end(), id) != v.end(); }

Spline bezier(std::string id, std::vector<std::string> poles) {
    Spline sp;
    sp.id = std::move(id);
    sp.degree = static_cast<int>(poles.size()) - 1;
    sp.poles = std::move(poles);
    sp.knots = {0.0, 1.0};
    sp.mults = {sp.degree + 1, sp.degree + 1};
    return sp;
}

const Point& pt(const Sketch& s, const std::string& id) { return *s.point(id); }

// The radius of curvature at the start of a cubic Bezier spline (knots 0 and 1): C'(0) = 3 (P1 - P0), C''(0) = 6 (P2 - 2 P1 + P0).
double bezierStartRadius(const Sketch& s, const Spline& sp) {
    const Point &p0 = pt(s, sp.poles[0]), &p1 = pt(s, sp.poles[1]), &p2 = pt(s, sp.poles[2]);
    const double ax = 3.0 * (p1.x - p0.x), ay = 3.0 * (p1.y - p0.y);
    const double bx = 6.0 * (p2.x - 2.0 * p1.x + p0.x), by = 6.0 * (p2.y - 2.0 * p1.y + p0.y);
    const double speed = std::hypot(ax, ay);
    return speed * speed * speed / std::abs(ax * by - ay * bx);
}

double residualOf(const SolveResult& r, const std::string& id) { return checkConstraints(r.geometry).residuals.at(id); }

// K12b of the solver test, corrected (S free): an arc about the fixed point o with the radius dimension rr, joined with G2 to the start
// of an open cubic spline at e.
Sketch arcSpline(double radius) {
    Sketch s;
    s.points = {{"o", 0, 0}, {"s", 5, 0.2}, {"e", 3, 4}, {"q1", 2.0, 5.6}, {"q2", -1, 7}, {"q3", -5, 6}};
    s.arcs = {{"r1", "o", "s", "e", 5.0}};
    s.splines = {bezier("sp", {"e", "q1", "q2", "q3"})};
    s.constraints = {con("fo", T::Fix, {"o"}), con("rr", T::Radius, {"r1"}, radius), con("k", T::Curvature, {"r1", "sp"})};
    return s;
}

} // namespace

TEST_CASE("curvature: an arc joined to a spline (K12b) solves to G2 for radius 5, 8 and 3; dof 6") {
    for (const double radius : {5.0, 8.0, 3.0}) {
        INFO("radius " << radius);
        const SolveResult r = solve(arcSpline(radius));
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 6);
        CHECK(residualOf(r, "k") <= 1e-9);
        CHECK(checkConstraints(r.geometry).maxResidual <= 1e-8);
        CHECK(r.geometry.arc("r1")->radius == doctest::Approx(radius).epsilon(1e-12));
        CHECK(bezierStartRadius(r.geometry, r.geometry.splines[0]) == doctest::Approx(radius).epsilon(1e-6));
        // The curvature row adds no parameter: one constant for the locked tangent angle only.
        Sketch tangent = arcSpline(radius);
        tangent.constraints.back().type = T::Tangent;
        CHECK(r.parameterCount == solve(tangent).parameterCount);
    }
}

TEST_CASE("curvature: a line into a spline makes the spline start straight (first three poles in one line); dof 6") {
    Sketch s;
    s.points = {{"a", 0, 0}, {"j", 10, 0.3}, {"q1", 14, 2}, {"q2", 17, 6}, {"q3", 18, 10}};
    s.lines = {{"l", "a", "j"}};
    s.splines = {bezier("sp", {"j", "q1", "q2", "q3"})};
    s.constraints = {con("fa", T::Fix, {"a"}), con("k", T::Curvature, {"l", "sp"})};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 6);
    const Point &p0 = pt(r.geometry, "j"), &p1 = pt(r.geometry, "q1"), &p2 = pt(r.geometry, "q2"), &a = pt(r.geometry, "a");
    CHECK(std::abs((p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x)) <= 1e-8);
    CHECK(std::abs((p0.x - a.x) * (p1.y - p0.y) - (p0.y - a.y) * (p1.x - p0.x)) <= 1e-8);  // and tangent to the line
    CHECK(residualOf(r, "k") <= 1e-9);
}

TEST_CASE("curvature: two splines end to start (the first with an inner knot) dof 12; a conic (rho 0.4) into a spline dof 8") {
    {
        Sketch s;
        s.points = {{"a0", 0, 0}, {"a1", 4, 3}, {"a2", 8, 1}, {"a3", 11, 2}, {"j", 15, 5}, {"b1", 19, 9}, {"b2", 22, 8}, {"b3", 26, 12}};
        Spline s1;
        s1.id = "s1";
        s1.degree = 3;
        s1.poles = {"a0", "a1", "a2", "a3", "j"};
        s1.knots = {0.0, 0.4, 1.0};
        s1.mults = {4, 1, 4};
        s.splines = {s1, bezier("s2", {"j", "b1", "b2", "b3"})};
        s.constraints = {con("f0", T::Fix, {"a0"}), con("k", T::Curvature, {"s1", "s2"})};
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 12);
        CHECK(residualOf(r, "k") <= 1e-9);
    }
    {
        Sketch s;
        s.points = {{"c0", 0, 0}, {"apex", 10, 10}, {"j", 20, 0}, {"b1", 25, -6}, {"b2", 31, -8}, {"b3", 36, -7}};
        s.conics = {{"n", "c0", "apex", "j", 0.4}};
        s.splines = {bezier("sp", {"j", "b1", "b2", "b3"})};
        s.constraints = {con("f0", T::Fix, {"c0"}), con("k", T::Curvature, {"n", "sp"})};
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 8);
        CHECK(residualOf(r, "k") <= 1e-9);
        // Either order of the references.
        s.constraints.back().refs = {"sp", "n"};
        const SolveResult back = solve(s);
        REQUIRE(back.status == SolveStatus::Solved);
        CHECK(residualOf(back, "k") <= 1e-9);
    }
}

TEST_CASE("curvature: an ellipse arc joined to a spline solves to G2; dof 11") {
    Sketch s;
    // Ellipse 20 / 10 about the origin; the arc runs from t = 0.3 to t = 1.2, the spline starts at its end.
    const auto at = [](const std::string& id, double t) { return Point{id, 20.0 * std::cos(t), 10.0 * std::sin(t)}; };
    const Point end = at("pe", 1.2);
    s.points = {{"c", 0, 0}, {"pm", 20, 0}, {"pn", 0, 10}, at("ps", 0.3), end, {"q1", end.x - 4, end.y + 3}, {"q2", end.x - 9, end.y + 2},
                {"q3", end.x - 13, end.y - 2}};
    s.ellipseArcs = {{"ea", "c", "pm", "pn", "ps", "pe"}};
    s.splines = {bezier("sp", {"pe", "q1", "q2", "q3"})};
    s.constraints = {con("k", T::Curvature, {"ea", "sp"})};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 11);  // ellipse arc 7, the spline's three free poles 6, minus tangent and curvature
    CHECK(residualOf(r, "k") <= 1e-9);
    CHECK(checkConstraints(r.geometry).maxResidual <= 1e-8);
}

TEST_CASE("curvature: the exact gradient agrees with the central difference on 20 random positions per kind of end") {
    using namespace hc::sketch::detail;
    std::mt19937 random(20261202u);
    std::uniform_real_distribution<double> noise(-0.5, 0.5);
    // Plain stores for the parameters; each end points into its own.
    struct Store {
        std::vector<double> v;
        CurveEnd end;
    };
    const auto make = [&](CurveEndKind kind) {
        Store st;
        st.end.kind = kind;
        switch (kind) {
        case CurveEndKind::Line: st.v = {3 + noise(random), 4 + noise(random), -5 + noise(random), 2 + noise(random)}; break;
        case CurveEndKind::Arc: {
            const double cx = noise(random), cy = noise(random), r = 5 + noise(random), a = 0.9 + noise(random);
            st.v = {cx, cy, r, cx + r * std::cos(a) + 0.01 * noise(random), cy + r * std::sin(a) + 0.01 * noise(random)};
            break;
        }
        case CurveEndKind::EllipseArc: st.v = {noise(random), noise(random), 8 + noise(random), noise(random), 4 + noise(random), 0.7 + noise(random)}; break;
        case CurveEndKind::Spline:
            st.v = {3 + noise(random), 4 + noise(random), 2 + noise(random), 5.6 + noise(random), -1 + noise(random), 7 + noise(random)};
            st.end.degree = 3;
            st.end.spans = endSpans({0, 0, 0, 0, 0.4, 1, 1, 1, 1}, 3, true);
            break;
        case CurveEndKind::Conic: {
            const double rho = 0.3 + 0.4 * (noise(random) + 0.5);
            st.v = {20 + noise(random), noise(random), 10 + noise(random), 10 + noise(random), noise(random), noise(random)};
            st.end.degree = 2;
            st.end.weights = {1.0, rho / (1.0 - rho), 1.0};
            break;
        }
        }
        return st;
    };
    const auto link = [](Store& st) {
        st.end.params.clear();
        for (double& x : st.v) st.end.params.push_back(&x);
    };
    for (const CurveEndKind kind : {CurveEndKind::Line, CurveEndKind::Arc, CurveEndKind::EllipseArc, CurveEndKind::Spline, CurveEndKind::Conic}) {
        double worst = 0.0;
        for (int n = 0; n < 20; ++n) {
            Store a = make(kind), b = make(CurveEndKind::Spline);
            link(a);
            link(b);
            ConstraintCurvatureJoint row(a.end, b.end);
            double gap = 0.0, scale = 0.0;
            for (double* p : row.params()) {
                const double exact = row.grad(p);
                const double old = *p, h = 1e-6 * std::max(1.0, std::abs(old));
                *p = old + h;
                const double up = row.error();
                *p = old - h;
                const double down = row.error();
                *p = old;
                gap = std::max(gap, std::abs(exact - (up - down) / (2.0 * h)));
                scale = std::max(scale, std::abs(exact));
            }
            REQUIRE(scale > 0.0);
            worst = std::max(worst, gap / scale);
        }
        INFO("kind " << static_cast<int>(kind) << ", worst relative gap " << worst);
        CHECK(worst <= 1e-6);
    }
}

TEST_CASE("curvature: the diagnosis with the row: a fixed spline leaves the arc one degree of freedom; a radius repeats or contradicts it") {
    const auto sketch = [](double radius) {
        Sketch s;
        s.points = {{"e", 3, 4}, {"q1", 2.0, 5.6}, {"q2", -1, 7}, {"q3", -5, 6}, {"o", 0.3, 0.2}, {"s", 5, 0.2}};
        s.splines = {bezier("sp", {"e", "q1", "q2", "q3"})};
        s.arcs = {{"r1", "o", "s", "e", std::hypot(4.7, 0.0)}};
        s.constraints = {con("fs", T::Fix, {"sp"}), con("k", T::Curvature, {"r1", "sp"})};
        if (radius > 0.0) s.constraints.push_back(con("rr", T::Radius, {"r1"}, radius));
        return s;
    };
    const Sketch free = sketch(0.0);
    const double fromCurvature = bezierStartRadius(free, free.splines[0]);
    CHECK(fromCurvature == doctest::Approx(2.963380).epsilon(1e-6));
    const SolveResult r = solve(free);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 1);
    CHECK(r.geometry.arc("r1")->radius == doctest::Approx(fromCurvature).epsilon(1e-9));

    const SolveResult same = solve(sketch(fromCurvature));
    CHECK(same.status == SolveStatus::Redundant);
    CHECK(contains(same.redundant, "rr"));

    const SolveResult larger = solve(sketch(fromCurvature + 0.5));
    CHECK(larger.status == SolveStatus::Conflicting);
    CHECK(contains(larger.conflicting, "k"));
    CHECK(contains(larger.conflicting, "rr"));
}

TEST_CASE("curvature: a line against an arc is conflicting with the curvature only; a circle has no ends (sketch_unsupported)") {
    Sketch s;
    s.points = {{"m", 0, 0}, {"a1", 10, 0}, {"a2", 0, 10}, {"a3", -20, 10}};
    s.arcs = {{"r1", "m", "a1", "a2", 10.0}};
    s.lines = {{"l1", "a2", "a3"}};
    s.constraints = {con("k", T::Curvature, {"r1", "l1"})};
    const SolveResult r = solve(s);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(r.conflicting == std::vector<std::string>{"k"});
    CHECK(r.geometry.point("a3")->x == -20.0);  // not solved: the geometry as sent
    s.constraints.front().refs = {"l1", "r1"};
    CHECK(solve(s).conflicting == std::vector<std::string>{"k"});

    Sketch c;
    c.points = {{"m", 0, 0}, {"j", 5, 0}, {"q1", 6, 3}, {"q2", 8, 5}, {"q3", 11, 6}};
    c.circles = {{"c1", "m", 5.0}};
    c.splines = {bezier("sp", {"j", "q1", "q2", "q3"})};
    c.constraints = {con("k", T::Curvature, {"c1", "sp"})};
    const SolveResult u = solve(c);
    CHECK(u.status == SolveStatus::Failed);
    REQUIRE(u.unsupported);
    CHECK(u.unsupported->refs == std::vector<std::string>{"k", "c1", "sp"});
    // Two splines that do not meet at an end point likewise.
    Sketch apart;
    apart.points = {{"a0", 0, 0}, {"a1", 1, 1}, {"a2", 2, 1}, {"a3", 3, 0}, {"b0", 5, 0}, {"b1", 6, 1}, {"b2", 7, 1}, {"b3", 8, 0}};
    apart.splines = {bezier("s1", {"a0", "a1", "a2", "a3"}), bezier("s2", {"b0", "b1", "b2", "b3"})};
    apart.constraints = {con("k", T::Curvature, {"s1", "s2"})};
    CHECK(solve(apart).unsupported.has_value());
    // A coincident constraint joins them: then the curvature holds.
    apart.constraints.push_back(con("co", T::Coincident, {"a3", "b0"}));
    const SolveResult joined = solve(apart);
    REQUIRE(joined.status == SolveStatus::Solved);
    CHECK(residualOf(joined, "k") <= 1e-9);
    // A curve with itself and two lines are refused like a broken document.
    Sketch self = apart;
    self.constraints = {con("k", T::Curvature, {"s1", "s1"})};
    CHECK_THROWS_AS(solve(self), SketchError);
    Sketch lines;
    lines.points = {{"a", 0, 0}, {"b", 1, 0}, {"c", 2, 1}};
    lines.lines = {{"l1", "a", "b"}, {"l2", "b", "c"}};
    lines.constraints = {con("k", T::Curvature, {"l1", "l2"})};
    CHECK_THROWS_AS(solve(lines), SketchError);
}

TEST_CASE("curvature: two arcs (K12a) become concentric at their shared end; an S-shape is never solved as G2") {
    // Two arcs that meet at p, centres m1 and m2 nearly on the same side: G2 puts both on one circle.
    Sketch s;
    s.points = {{"m1", 0, 0}, {"a", 10, 0}, {"p", 0, 10}, {"m2", 0.5, 0.3}, {"b", -9.5, 0.3}};
    s.arcs = {{"r1", "m1", "a", "p", 10.0}, {"r2", "m2", "p", "b", std::hypot(0.5, 9.7)}};
    s.constraints = {con("f", T::Fix, {"m1"}), con("k", T::Curvature, {"r1", "r2"})};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(residualOf(r, "k") <= 1e-9);
    CHECK(r.geometry.arc("r2")->radius == doctest::Approx(r.geometry.arc("r1")->radius).epsilon(1e-9));

    // The S-shape: the second arc bends the other way (its centre beyond p). Solving keeps G2 by putting both centres together,
    // never by an equal radius on both sides of the joint.
    Sketch shape = s;
    shape.points[3] = {"m2", 0, 20};
    shape.points[4] = {"b", -10, 20};
    shape.arcs[1] = {"r2", "m2", "b", "p", 10.0};
    const SolveResult sr = solve(shape);
    if (sr.status == SolveStatus::Solved) {
        const Point &c1 = pt(sr.geometry, "m1"), &c2 = pt(sr.geometry, "m2");
        CHECK(std::hypot(c1.x - c2.x, c1.y - c2.y) <= 1e-9);
    } else {
        CHECK(sr.status != SolveStatus::Redundant);
    }
}

TEST_CASE("curvature: dragging a pole of the spline 50 steps keeps G2 after every step") {
    Sketch s = arcSpline(5.0);
    SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    const double startX = pt(r.geometry, "q3").x;
    double worst = 0.0;
    int solved = 0;
    for (int step = 1; step <= 50; ++step) {
        const Point& q = pt(r.geometry, "q3");
        SolveOptions o;
        o.drag = {{"q3", q.x + 0.2, q.y + 0.1}};
        const SolveResult next = solve(r.geometry, o);
        if (next.status != SolveStatus::Solved) break;
        ++solved;
        worst = std::max(worst, residualOf(next, "k"));
        r = next;
    }
    MESSAGE("50 drag steps: " << solved << " solved, worst curvature residual " << worst);
    CHECK(solved == 50);
    CHECK(worst <= 1e-8);
    CHECK(pt(r.geometry, "q3").x == doctest::Approx(startX + 10.0).epsilon(1e-6));
}

TEST_CASE("curvature: a chain of 50 splines with G2 at every joint solves (dof 202) within 100 ms") {
    Sketch s;
    s.points.push_back({"c0", 0, 0});
    std::string start = "c0";
    for (int i = 0; i < 50; ++i) {
        const double x = 10.0 * i;
        const std::string n = std::to_string(i);
        s.points.push_back({"p1_" + n, x + 3, 2.0 + (i % 2)});
        s.points.push_back({"p2_" + n, x + 7, -1.0 - (i % 3) * 0.5});
        s.points.push_back({"p3_" + n, x + 10, 0.5 * (i % 2)});
        s.splines.push_back(bezier("s" + n, {start, "p1_" + n, "p2_" + n, "p3_" + n}));
        if (i > 0) s.constraints.push_back(con("k" + n, T::Curvature, {"s" + std::to_string(i - 1), "s" + n}));
        start = "p3_" + n;
    }
    s.constraints.push_back(con("f0", T::Fix, {"c0"}));
    const auto t0 = std::chrono::steady_clock::now();
    const SolveResult r = solve(s);
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    MESSAGE("chain of 50 splines with G2: " << ms << " ms (with the diagnosis of the solved sketch)");
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 202);
    CHECK(checkConstraints(r.geometry).maxResidual <= 1e-8);
    CHECK(ms <= 100.0);
}

// ------------------------------------------------------------------------------------------------ where two curves join

namespace {

// A D-shape: the arc r1 about the fixed centre o (radius 10) from pA (0, -10) counter-clockwise to pB (0, 10), its right half, and the
// cubic spline n from pB (the same point id) back to pC at (0, -10), which a coincident constraint joins to pA. At pB the spline leaves
// horizontally like the arc; at pA and pC the two meet at a corner. The tangent or curvature constraint k holds at pB, where the curves
// share the point id; the corner stays. arcFirst: k names r1 first; splineBack: the spline runs from pC to pB instead.
Sketch dShape(T kind, bool arcFirst, bool splineBack) {
    Sketch s;
    s.points = {{"o", 0, 0}, {"pA", 0, -10}, {"pB", 0, 10}, {"q1", -6, 10}, {"q2", -9, -3}, {"pC", 0, -10}};
    s.arcs = {{"r1", "o", "pA", "pB", 10.0}};
    s.splines = {bezier("n", splineBack ? std::vector<std::string>{"pC", "q2", "q1", "pB"} : std::vector<std::string>{"pB", "q1", "q2", "pC"})};
    s.constraints = {con("fo", T::Fix, {"o"}), con("rr", T::Radius, {"r1"}, 10.0), con("co", T::Coincident, {"pC", "pA"}),
                     con("k", kind, arcFirst ? std::vector<std::string>{"r1", "n"} : std::vector<std::string>{"n", "r1"})};
    return s;
}

// The sine of the angle between the directions a -> b and c -> d.
double sineBetween(const Sketch& s, const std::string& a, const std::string& b, const std::string& c, const std::string& d) {
    const Point &pa = pt(s, a), &pb = pt(s, b), &pc = pt(s, c), &pd = pt(s, d);
    const double ux = pb.x - pa.x, uy = pb.y - pa.y, vx = pd.x - pc.x, vy = pd.y - pc.y;
    return std::abs(ux * vy - uy * vx) / (std::hypot(ux, uy) * std::hypot(vx, vy));
}

} // namespace

TEST_CASE("joint: a D-shape of arc and spline is checked where the solver joins them, not at the corner") {
    for (const T kind : {T::Tangent, T::Curvature})
        for (const bool arcFirst : {true, false})
            for (const bool splineBack : {false, true}) {
                CAPTURE(static_cast<int>(kind));
                CAPTURE(arcFirst);
                CAPTURE(splineBack);
                const SolveResult r = solve(dShape(kind, arcFirst, splineBack));
                CHECK_FALSE(r.unsatisfied.has_value());
                REQUIRE(r.status == SolveStatus::Solved);
                CHECK(residualOf(r, "k") <= 1e-9);
                // Smooth at pB: the spline's leg there is perpendicular to the radius o -> pB. A corner at pA: its leg there is not
                // perpendicular to the radius o -> pA.
                CHECK(sineBetween(r.geometry, splineBack ? "q1" : "pB", splineBack ? "pB" : "q1", "o", "pB") >= 1.0 - 1e-9);
                CHECK(sineBetween(r.geometry, splineBack ? "pC" : "q2", splineBack ? "q2" : "pC", "o", "pA") <= 0.99);
            }
}

TEST_CASE("joint: two arcs that share one end and are joined at the other by a coincident constraint") {
    // r2 about m2 from pB to pE, pE joined to pA: tangent (or G2) at pB makes both halves of one circle. G2 of two arcs is concentric
    // (E42), and the closed pair already puts m2 on the bisector of pA and pB, so one of its rows repeats that: redundant, never a
    // conflict found by measuring at the wrong end.
    {
        Sketch s;
        s.points = {{"o", 0, 0}, {"pA", 0, -10}, {"pB", 0, 10}, {"m2", -3, 0}, {"pE", 0, -10}};
        s.arcs = {{"r1", "o", "pA", "pB", 10.0}, {"r2", "m2", "pB", "pE", std::hypot(3.0, 10.0)}};
        s.constraints = {con("fo", T::Fix, {"o"}), con("rr", T::Radius, {"r1"}, 10.0), con("co", T::Coincident, {"pE", "pA"}),
                         con("k", T::Curvature, {"r2", "r1"})};
        const SolveResult r = solve(s);
        CHECK(r.status != SolveStatus::Conflicting);
        CHECK_FALSE(r.unsatisfied.has_value());
    }
    for (const T kind : {T::Tangent})
        for (const bool firstArcFirst : {true, false}) {
            CAPTURE(static_cast<int>(kind));
            CAPTURE(firstArcFirst);
            Sketch s;
            s.points = {{"o", 0, 0}, {"pA", 0, -10}, {"pB", 0, 10}, {"m2", -3, 0}, {"pE", 0, -10}};
            s.arcs = {{"r1", "o", "pA", "pB", 10.0}, {"r2", "m2", "pB", "pE", std::hypot(3.0, 10.0)}};
            s.constraints = {con("fo", T::Fix, {"o"}), con("rr", T::Radius, {"r1"}, 10.0), con("co", T::Coincident, {"pE", "pA"}),
                             con("k", kind, firstArcFirst ? std::vector<std::string>{"r1", "r2"} : std::vector<std::string>{"r2", "r1"})};
            const SolveResult r = solve(s);
            CHECK_FALSE(r.unsatisfied.has_value());
            REQUIRE(r.status == SolveStatus::Solved);
            CHECK(residualOf(r, "k") <= 1e-9);
            CHECK(std::hypot(pt(r.geometry, "m2").x, pt(r.geometry, "m2").y) <= 1e-8);
        }
}

namespace {

// Three curves at one corner (0, 10), as the automatic constraints leave them: the arc r1 (about the fixed o, radius 10) ends at pB, the
// line l starts at pL, the spline n starts at pS; coincident(pB, pL) and coincident(pS, pL), no coincident between pB and pS.
Sketch corner3(T kind) {
    Sketch s;
    s.points = {{"o", 0, 0}, {"pA", 10, 0}, {"pB", 0, 10}, {"pL", 0, 10}, {"pM", 6, 18}, {"pS", 0, 10}, {"q1", -4, 10.3}, {"q2", -8, 9}, {"q3", -12, 6}};
    s.arcs = {{"r1", "o", "pA", "pB", 10.0}};
    s.lines = {{"l", "pL", "pM"}};
    s.splines = {bezier("n", {"pS", "q1", "q2", "q3"})};
    s.constraints = {con("fo", T::Fix, {"o"}), con("rr", T::Radius, {"r1"}, 10.0), con("c1", T::Coincident, {"pB", "pL"}),
                     con("c2", T::Coincident, {"pS", "pL"}), con("k", kind, {"r1", "n"})};
    return s;
}

} // namespace

TEST_CASE("joint through a chain: a chain of coincident constraints joins two curves like a direct one (tangent and curvature)") {
    for (const T kind : {T::Tangent, T::Curvature}) {
        CAPTURE(static_cast<int>(kind));
        const SolveResult r = solve(corner3(kind));
        CHECK_FALSE(r.unsupported.has_value());
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(residualOf(r, "k") <= 1e-9);
        // The spline leaves pS along the arc's tangent at pB, perpendicular to the radius o -> pB.
        CHECK(sineBetween(r.geometry, "pS", "q1", "o", "pB") >= 1.0 - 1e-9);
        // The same parameters as with a direct coincident between the two ends: one locked angle for the tangent row.
        Sketch direct = corner3(kind);
        direct.constraints[3] = con("c2", T::Coincident, {"pS", "pB"});
        const SolveResult d = solve(direct);
        REQUIRE(d.status == SolveStatus::Solved);
        CHECK(r.parameterCount == d.parameterCount);
        CHECK(r.dof == d.dof);
    }
}

TEST_CASE("joint through a chain: a chain through the origin, and an ellipse arc joined to a spline through a line end") {
    {
        // The arc about the fixed c (0, -10) ends at the origin; the spline starts there; both are coincident with @origin only.
        Sketch s;
        s.points = {{"c", 0, -10}, {"pA", 10, -10}, {"pB", 0, 0}, {"pS", 0, 0}, {"q1", -4, 0.3}, {"q2", -8, -1}, {"q3", -12, -4}};
        s.arcs = {{"r1", "c", "pA", "pB", 10.0}};
        s.splines = {bezier("n", {"pS", "q1", "q2", "q3"})};
        s.constraints = {con("fc", T::Fix, {"c"}), con("o1", T::Coincident, {"pB", "@origin"}), con("o2", T::Coincident, {"@origin", "pS"}),
                         con("k", T::Tangent, {"n", "r1"})};
        const SolveResult r = solve(s);
        CHECK_FALSE(r.unsupported.has_value());
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(residualOf(r, "k") <= 1e-9);
    }
    for (const T kind : {T::Tangent, T::Curvature}) {
        CAPTURE(static_cast<int>(kind));
        Sketch s;
        const auto at = [](const std::string& id, double t) { return Point{id, 20.0 * std::cos(t), 10.0 * std::sin(t)}; };
        const Point end = at("pe", 1.2);
        s.points = {{"c", 0, 0}, {"pm", 20, 0}, {"pn", 0, 10}, at("ps", 0.3), end, {"pl", end.x, end.y}, {"pk", end.x + 6, end.y + 6},
                    {"pj", end.x, end.y}, {"q1", end.x - 4, end.y + 3}, {"q2", end.x - 9, end.y + 2}, {"q3", end.x - 13, end.y - 2}};
        s.ellipseArcs = {{"ea", "c", "pm", "pn", "ps", "pe"}};
        s.lines = {{"l", "pl", "pk"}};
        s.splines = {bezier("sp", {"pj", "q1", "q2", "q3"})};
        s.constraints = {con("c1", T::Coincident, {"pe", "pl"}), con("c2", T::Coincident, {"pl", "pj"}), con("k", kind, {"ea", "sp"})};
        const SolveResult r = solve(s);
        CHECK_FALSE(r.unsupported.has_value());
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(residualOf(r, "k") <= 1e-9);
        CHECK(checkConstraints(r.geometry).maxResidual <= 1e-8);
    }
}

TEST_CASE("joint through a chain: with two joints through chains, solver and check take the same one (the first end of each curve in order)") {
    // The arc r1 (pA, pB) and the spline n (pC .. pD) meet twice, each time through a line end: pB - x1 - pC and pD - x2 - pA. The rule
    // takes the ends in order (start of r1, then its end; start of n, then its end): pA with pD. There the curves get smooth; at pB the
    // corner stays.
    Sketch s;
    s.points = {{"o", 0, 0}, {"pA", 0, -10}, {"pB", 0, 10}, {"pC", 0, 10}, {"q1", -6, 13}, {"q2", -9, -3}, {"pD", 0, -10},
                {"x1", 0, 10}, {"y1", 5, 15}, {"x2", 0, -10}, {"y2", 5, -15}};
    s.arcs = {{"r1", "o", "pA", "pB", 10.0}};
    s.lines = {{"l1", "x1", "y1"}, {"l2", "x2", "y2"}};
    s.splines = {bezier("n", {"pC", "q1", "q2", "pD"})};
    s.constraints = {con("fo", T::Fix, {"o"}), con("rr", T::Radius, {"r1"}, 10.0), con("a1", T::Coincident, {"pB", "x1"}),
                     con("a2", T::Coincident, {"x1", "pC"}), con("b1", T::Coincident, {"pD", "x2"}), con("b2", T::Coincident, {"x2", "pA"}),
                     con("k", T::Tangent, {"r1", "n"})};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(residualOf(r, "k") <= 1e-9);
    // Smooth at pA: the spline's last leg perpendicular to the radius o -> pA; a corner at pB.
    CHECK(sineBetween(r.geometry, "q2", "pD", "o", "pA") >= 1.0 - 1e-9);
    CHECK(sineBetween(r.geometry, "pC", "q1", "o", "pB") <= 0.99);
}
