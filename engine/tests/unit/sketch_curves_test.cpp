// The general curves (ellipses, splines, conics, texts) and their constraints in the sketch solver: parameter order of
// old sketches bit for bit, degrees of freedom per curve, equations per constraint, reference dimensions, the fit point spline of
// fit points, ellipses near a circle, splines of degree 2 to 5, periodic splines and dragging.
#include "features/sketch.hpp"
#include "generated/protocol.hpp"
#include "sketch/sketch_check.hpp"
#include "sketch/sketch_curves.hpp"
#include "sketch/sketch_freedom.hpp"
#include "sketch/sketch_relations.hpp"
#include "sketch/sketch_solver.hpp"
#include "sketch/solver_selftest.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <numbers>
#include <optional>
#include <string>
#include <utility>
#include <vector>

using namespace hc::sketch;
using T = ConstraintType;

namespace {

constexpr double kPi = std::numbers::pi;

std::uint64_t bits(double v) {
    std::uint64_t b = 0;
    std::memcpy(&b, &v, sizeof b);
    return b;
}

bool contains(const std::vector<std::string>& v, const std::string& id) { return std::find(v.begin(), v.end(), id) != v.end(); }

double maxResidual(const Sketch& s) { return checkConstraints(s).maxResidual; }

void removeConstraint(Sketch& s, const std::string& id) {
    s.constraints.erase(std::remove_if(s.constraints.begin(), s.constraints.end(), [&id](const Constraint& c) { return c.id == id; }),
                        s.constraints.end());
}

// Status, degrees of freedom, size of the parameter block and every solved value of points, circles and arcs, bit for bit.
struct Recorded {
    const char* status;
    int dof;
    std::size_t parameters;
    std::vector<std::uint64_t> values;
};

void checkBits(const SolveResult& r, const Recorded& want) {
    CHECK(std::string(nameOf(r.status)) == want.status);
    CHECK(r.dof == want.dof);
    CHECK(r.parameterCount == want.parameters);
    std::vector<std::uint64_t> got;
    for (const Point& p : r.geometry.points) {
        got.push_back(bits(p.x));
        got.push_back(bits(p.y));
    }
    for (const Circle& c : r.geometry.circles) got.push_back(bits(c.radius));
    for (const Arc& a : r.geometry.arcs) got.push_back(bits(a.radius));
    CHECK(got == want.values);
}

// The point of an arc at an angle (deg) about its centre.
Point onCircle(const std::string& id, double cx, double cy, double r, double deg) {
    return {id, cx + r * std::cos(deg * kPi / 180.0), cy + r * std::sin(deg * kPi / 180.0)};
}

// The fit point spline: fit points (0,0) (20,15) (40,0) (60,15) (80,0), cubic, knots 0/25/50/75/100, seven poles at
// the natural interpolation. Poles P0..P6, inner fit points f1..f3 (P0 and P6 are the end fit points).
Sketch fitPointSpline() {
    Sketch s;
    s.points = {{"P0", 0, 0},          {"P1", 20.0 / 3.0, 60.0 / 7.0}, {"P2", 20, 180.0 / 7.0}, {"P3", 40, -90.0 / 7.0},
                {"P4", 60, 180.0 / 7.0}, {"P5", 220.0 / 3.0, 60.0 / 7.0}, {"P6", 80, 0},            {"f1", 20, 15},
                {"f2", 40, 0},           {"f3", 60, 15}};
    Spline sp;
    sp.id = "n";
    sp.degree = 3;
    sp.poles = {"P0", "P1", "P2", "P3", "P4", "P5", "P6"};
    sp.knots = {0, 25, 50, 75, 100};
    sp.mults = {4, 1, 1, 1, 4};
    sp.fit = {{"P0", 0}, {"f1", 1}, {"f2", 2}, {"f3", 3}, {"P6", 4}};
    s.splines = {sp};
    return s;
}

// A fit point spline through n points (x = 10 i, y alternating 0 and 15), knots 10 i, poles solved with every fit point fixed;
// the fixes are removed again, so the sketch is free.
Sketch fitSpline(int n) {
    Sketch s;
    Spline sp;
    sp.id = "n";
    sp.degree = 3;
    for (int i = 0; i < n + 2; ++i) {
        // Start poles near the curve; the solve below puts them in place.
        const double x = std::clamp(10.0 * (i - 1), 0.0, 10.0 * (n - 1));
        s.points.push_back({"P" + std::to_string(i), x, 7.5});
        sp.poles.push_back("P" + std::to_string(i));
    }
    s.points.front().y = 0.0;
    s.points.back().y = (n - 1) % 2 == 0 ? 0.0 : 15.0;
    for (int i = 0; i < n; ++i) {
        sp.knots.push_back(10.0 * i);
        sp.mults.push_back(i == 0 || i == n - 1 ? 4 : 1);
        std::string id = i == 0 ? "P0" : i == n - 1 ? "P" + std::to_string(n + 1) : "f" + std::to_string(i);
        if (i > 0 && i < n - 1) s.points.push_back({id, 10.0 * i, i % 2 == 0 ? 0.0 : 15.0});
        sp.fit.push_back({id, static_cast<std::size_t>(i)});
        s.constraints.push_back({"fix" + std::to_string(i), T::Fix, {id}, 0.0, true});
    }
    s.splines = {sp};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    Sketch out = r.geometry;
    out.constraints.clear();
    return out;
}

Spline controlSpline(const std::string& id, int degree, const std::vector<std::string>& poles) {
    Spline sp;
    sp.id = id;
    sp.degree = degree;
    sp.poles = poles;
    // Clamped with inner knots 1 .. n - degree - 1.
    const int inner = static_cast<int>(poles.size()) - degree - 1;
    sp.knots.push_back(0.0);
    sp.mults.push_back(degree + 1);
    for (int k = 1; k <= inner; ++k) {
        sp.knots.push_back(k);
        sp.mults.push_back(1);
    }
    sp.knots.push_back(inner + 1);
    sp.mults.push_back(degree + 1);
    return sp;
}

} // namespace

// --------------------------------------------------------------------------------------------- parameter order (bit for bit)

TEST_CASE("curves: sketches of points, lines, circles and arcs solve bit for bit as before the general curves (parameter order)") {
    // Recorded with the solver before the general curves (same sketches, same build options). r1 and r3 have horizontals and verticals
    // on lines drawn off their axes: since the solve also starts from those lines turned along their axes (turnedStart) and keeps that
    // solution, which changes the lengths less, their values are re-recorded from it; the parameter order is checked the same way.
    Sketch r1 = selftestSketch();
    removeConstraint(r1, "heightBC");
    const SolveResult s1 = solve(r1);
    checkBits(s1, {"solved", 1, 19,
                   {0x0000000000000000ull, 0x0000000000000000ull, 0x404e000000000000ull, 0x0000000000000000ull, 0x404e000000000000ull,
                    0x404462bee35104f9ull, 0x0000000000000000ull, 0x404462bee35104f9ull, 0x404e000000000000ull, 0x404962bee35104f9ull,
                    0x4051800000000010ull, 0x404962bee35103e1ull, 0x4024000000000000ull}});

    SolveOptions drag;
    drag.drag = {{"D", s1.geometry.point("D")->x, 52.0}};
    checkBits(solve(s1.geometry, drag),
              {"solved", 1, 21,
               {0x0000000000000000ull, 0x0000000000000000ull, 0x404e000000000000ull, 0x0000000000000000ull, 0x404e000000000000ull,
                0x404a000000000000ull, 0x0000000000000000ull, 0x404a000000000000ull, 0x404e000000000000ull, 0x404f000000000000ull,
                0x4051800000000000ull, 0x404f000000000000ull, 0x4024000000000000ull}});

    Sketch r3;
    r3.points = {{"a", 0.4, -0.2}, {"b", 41, 0.3}, {"c", 40, 31}, {"d", -0.3, 30}, {"o", 20, 15}, {"e", 60, 5}};
    r3.lines = {{"l1", "a", "b"}, {"l2", "b", "c"}, {"l3", "c", "d"}, {"l4", "d", "a"}, {"m", "o", "e"}};
    r3.circles = {{"k", "e", 4.0}};
    r3.constraints = {{"h1", T::Horizontal, {"l1"}, 0.0, true}, {"h3", T::Horizontal, {"l3"}, 0.0, true}, {"v2", T::Vertical, {"l2"}, 0.0, true},
                      {"w", T::Distance, {"l1"}, 40.0, true},   {"mo", T::PointOnCircle, {"o", "k"}, 0.0, true}, {"ml", T::Distance, {"m"}, 40.0, true}};
    checkBits(solve(r3), {"solved", 7, 15,
                          {0x3fdfe43d75593f92ull, 0x3fa56fc5d1f8cc00ull, 0x40443fc87aeab27full, 0x3fa56fc5d1f8cc00ull, 0x40443fc87aeab27full,
                           0x403e8214e9e3d068ull, 0xbfd398d2739cbd66ull, 0x403e8214e9e3d068ull, 0x403b14f9ef6a13c8ull, 0x402a7583084af61bull,
                           0x4050a3a5fbb8bbceull, 0x401b14f9ef6a13c8ull, 0x4044000000000000ull}});

    Sketch r4;
    r4.points = {{"a0", 0, 0}, {"a1", 10, 0.3}, {"a2", -0.2, 10}, {"p2", 10.5, 20}, {"q1", 0, -30}, {"q2", 0, 30}};
    r4.lines = {{"l1", "a1", "p2"}, {"l2", "q1", "q2", true, false, true}};
    r4.arcs = {{"r1", "a0", "a1", "a2", 10.0}};
    r4.constraints = {{"k2", T::Tangent, {"l1", "r1"}, 0.0, true}, {"k3", T::Vertical, {"l2"}, 0.0, true}, {"k4", T::Coincident, {"a0", "@origin"}, 0.0, true}};
    checkBits(solve(r4), {"solved", 7, 22,
                          {0x0000000000000000ull, 0xbaa0198f40800000ull, 0x4023fc57a3373450ull, 0xbfcfff88877a4e40ull, 0xbfc9993f6ee905c9ull,
                           0x4023fceb2c12f3ceull, 0x4024ffb67def7dacull, 0x40340000eeca279eull, 0x0000000000000000ull, 0xc03e000000000000ull,
                           0x0000000000000000ull, 0x403e000000000000ull, 0x4023fdf16b69a197ull}});

    Sketch r5;
    r5.points = {{"p", 3, 4}, {"q", 20, 7}, {"c", 30, 30}, {"@f1", 0, 0, true}, {"@f2", 50, 0, true}};
    r5.lines = {{"l", "p", "q"}, {"@e1", "@f1", "@f2", false, true}};
    r5.circles = {{"k", "c", 6.0}};
    r5.constraints = {{"on", T::PointOnLine, {"p", "@e1"}, 0.0, true}, {"ang", T::LineLineAngle, {"@axisU", "l"}, 0.4, true},
                      {"fk", T::Fix, {"k"}, 0.0, true},           {"dist", T::DistanceCircleLine, {"k", "l"}, 5.0, true}};
    checkBits(solve(r5), {"solved", 1, 22,
                          {0xc0296b38852de4f0ull, 0x0000000000000000ull, 0x403360bb60f9ec78ull, 0x402b21efbcd57976ull, 0x403e000000000000ull,
                           0x403e000000000000ull, 0x0000000000000000ull, 0x0000000000000000ull, 0x4049000000000000ull, 0x0000000000000000ull,
                           0x4018000000000000ull}});
}

// --------------------------------------------------------------------------------------------- degrees of freedom per curve

TEST_CASE("curves: degrees of freedom of each curve alone") {
    SUBCASE("arc 5") {
        Sketch s;
        s.points = {{"c", 0, 0}, onCircle("a", 0, 0, 10, 10), onCircle("b", 0, 0, 10, 100)};
        s.arcs = {{"r", "c", "a", "b", 10}};
        CHECK(solve(s).dof == 5);
    }
    SUBCASE("ellipse 5") {
        Sketch s;
        s.points = {{"c", 1, 2}, {"m", 11, 2}, {"n", 1, 6}};
        s.ellipses = {{"e", "c", "m", "n"}};
        const SolveResult r = solve(s);
        CHECK(r.status == SolveStatus::Solved);
        CHECK(r.dof == 5);
    }
    SUBCASE("control point spline 2 x poles") {
        for (int degree = 2; degree <= 5; ++degree) {
            CAPTURE(degree);
            Sketch s;
            std::vector<std::string> poles;
            for (int i = 0; i < degree + 3; ++i) {
                s.points.push_back({"p" + std::to_string(i), 10.0 * i, i % 2 == 0 ? 0.0 : 8.0});
                poles.push_back("p" + std::to_string(i));
            }
            s.splines = {controlSpline("n", degree, poles)};
            CHECK(solve(s).dof == 2 * (degree + 3));
        }
    }
    SUBCASE("fit point spline 2m, 2m + 2, 2m + 4") {
        Sketch s = fitPointSpline();
        CHECK(solve(s).dof == 10);
        s.splines[0].freeStart = true;
        CHECK(solve(s).dof == 12);
        s.splines[0].freeEnd = true;
        CHECK(solve(s).dof == 14);
    }
    SUBCASE("conic 6") {
        Sketch s;
        s.points = {{"a", 0, 0}, {"b", 10, 10}, {"c", 20, 0}};
        s.conics = {{"k", "a", "b", "c", 0.6}};
        CHECK(solve(s).dof == 6);
    }
    SUBCASE("text 3") {
        Sketch s;
        s.points = {{"a", 0, 0}, {"d", 10, 0}};
        Text t;
        t.id = "t";
        t.anchor = "a";
        t.direction = "d";
        t.advance = 10.0;
        s.texts = {t};
        CHECK(solve(s).dof == 3);
    }
    SUBCASE("centre line 4") {
        Sketch s;
        s.points = {{"a", 0, 0}, {"b", 10, 3}};
        s.lines = {{"m", "a", "b", true, false, true}};
        CHECK(solve(s).dof == 4);
    }
}

// --------------------------------------------------------------------------------------------- equations per constraint

namespace {

struct ConstraintCase {
    const char* name;
    Sketch base;     // the geometry, the constraint not yet holding
    Constraint added;
    int equations;   // degrees of freedom the constraint takes
    // What the conflict check fixes (default: every reference). Two fixings of one shared point would make planegcs call the
    // fixing partly redundant and leave the conflict unnamed, so curves meeting at a point fix the line and the next pole.
    std::vector<std::string> fixes = {};
};

std::vector<ConstraintCase> constraintCases() {
    std::vector<ConstraintCase> cases;
    const auto arcSketch = [](const std::string& prefix, double cx, double cy, double r, double from, double to) {
        Sketch s;
        s.points = {{prefix + "c", cx, cy}, onCircle(prefix + "s", cx, cy, r, from), onCircle(prefix + "e", cx, cy, r, to)};
        s.arcs = {{prefix, prefix + "c", prefix + "s", prefix + "e", r}};
        return s;
    };
    const auto merge = [](Sketch a, const Sketch& b) {
        a.points.insert(a.points.end(), b.points.begin(), b.points.end());
        a.lines.insert(a.lines.end(), b.lines.begin(), b.lines.end());
        a.circles.insert(a.circles.end(), b.circles.begin(), b.circles.end());
        a.arcs.insert(a.arcs.end(), b.arcs.begin(), b.arcs.end());
        a.ellipses.insert(a.ellipses.end(), b.ellipses.begin(), b.ellipses.end());
        a.splines.insert(a.splines.end(), b.splines.begin(), b.splines.end());
        a.conics.insert(a.conics.end(), b.conics.begin(), b.conics.end());
        a.constraints.insert(a.constraints.end(), b.constraints.begin(), b.constraints.end());
        return a;
    };
    Sketch ellipse;
    ellipse.points = {{"ec", 0, 0}, {"em", 10, 1}, {"en", -0.5, 5}};
    ellipse.ellipses = {{"e", "ec", "em", "en"}};
    Sketch ellipse2;
    ellipse2.points = {{"gc", 30, 0}, {"gm", 38, 0}, {"gn", 30, 3}};
    ellipse2.ellipses = {{"g", "gc", "gm", "gn"}};
    Sketch spline;
    spline.points = {{"q0", 0, 0}, {"q1", 10, 12}, {"q2", 25, -4}, {"q3", 35, 6}};
    spline.splines = {controlSpline("n", 3, {"q0", "q1", "q2", "q3"})};
    Sketch conic;
    conic.points = {{"k0", 0, 0}, {"k1", 10, 12}, {"k2", 20, 0}};
    conic.conics = {{"k", "k0", "k1", "k2", 0.4}};
    Sketch lineA;
    lineA.points = {{"la", 0, 0}, {"lb", 10, 1}};
    lineA.lines = {{"l", "la", "lb"}};
    Sketch lineB;
    lineB.points = {{"lc", 12, 1}, {"ld", 20, -1}};
    lineB.lines = {{"l2", "lc", "ld"}};
    Sketch point;
    point.points = {{"p", 4, 3}};
    Sketch point2;
    point2.points = {{"q", 9, 5}, {"m", 3, -1}};

    cases.push_back({"midpoint", merge(lineA, point), {"x", T::Midpoint, {"p", "l"}, 0.0, true}, 2});
    cases.push_back({"midpointArc", merge(arcSketch("r", 0, 0, 10, 0, 90), point), {"x", T::MidpointArc, {"p", "r"}, 0.0, true}, 2});
    {
        Sketch s = arcSketch("r", 1, 1, 6, 0, 120);
        s.points.push_back({"kc", 0, 0});
        s.circles = {{"k", "kc", 5}};
        cases.push_back({"concentric circle arc", s, {"x", T::Concentric, {"k", "r"}, 0.0, true}, 2});
        Sketch t = merge(ellipse, Sketch{});
        t.points.push_back({"kc", 1, 1});
        t.circles = {{"k", "kc", 3}};
        cases.push_back({"concentric ellipse circle", t, {"x", T::Concentric, {"e", "k"}, 0.0, true}, 2});
    }
    cases.push_back({"collinear", merge(lineA, lineB), {"x", T::Collinear, {"l", "l2"}, 0.0, true}, 2});
    {
        Sketch s = merge(point, point2);
        s.points.push_back({"aa", 5, -5});
        s.points.push_back({"ab", 4.5, 5});
        s.lines = {{"ax", "aa", "ab", true}};
        cases.push_back({"symmetric about a line", s, {"x", T::Symmetric, {"p", "q", "ax"}, 0.0, true}, 2});
        cases.push_back({"symmetric about a point", merge(point, point2), {"x", T::SymmetricPoint, {"p", "q", "m"}, 0.0, true}, 2});
    }
    cases.push_back({"point on arc", merge(arcSketch("r", 0, 0, 10, 0, 90), point), {"x", T::PointOnArc, {"p", "r"}, 0.0, true}, 1});
    cases.push_back({"point on ellipse", merge(ellipse, point), {"x", T::PointOnEllipse, {"p", "e"}, 0.0, true}, 1});
    cases.push_back({"point on spline", merge(spline, point), {"x", T::PointOnSpline, {"p", "n"}, 0.0, true}, 1});
    cases.push_back({"point on conic", merge(conic, point), {"x", T::PointOnSpline, {"p", "k"}, 0.0, true}, 1});
    cases.push_back({"equal arc", merge(arcSketch("r", 0, 0, 10, 0, 90), arcSketch("s", 30, 0, 6, 30, 200)), {"x", T::EqualArc, {"r", "s"}, 0.0, true}, 1});
    {
        Sketch s = arcSketch("r", 0, 0, 10, 0, 90);
        s.points.push_back({"kc", 30, 0});
        s.circles = {{"k", "kc", 4}};
        cases.push_back({"equal circle arc", s, {"x", T::EqualArc, {"k", "r"}, 0.0, true}, 1});
    }
    cases.push_back({"equal ellipse", merge(ellipse, ellipse2), {"x", T::EqualEllipse, {"e", "g"}, 0.0, true}, 2});
    cases.push_back({"arc length", arcSketch("r", 0, 0, 10, 0, 90), {"x", T::ArcLength, {"r"}, 12.0, true}, 1});
    cases.push_back({"major radius", ellipse, {"x", T::MajorRadius, {"e"}, 12.0, true}, 1});
    cases.push_back({"minor radius", ellipse, {"x", T::MinorRadius, {"e"}, 4.0, true}, 1});
    {
        Sketch s = ellipse;
        s.points.push_back({"ta", -20, 9});
        s.points.push_back({"tb", 20, 8});
        s.lines = {{"t", "ta", "tb"}};
        cases.push_back({"tangent line ellipse", s, {"x", T::Tangent, {"t", "e"}, 0.0, true}, 1});
    }
    {
        Sketch s;
        s.points = {{"c1", 0, 0}, {"c2", 13, 1}};
        s.circles = {{"k1", "c1", 5}, {"k2", "c2", 6}};
        cases.push_back({"tangent circle circle", s, {"x", T::Tangent, {"k1", "k2"}, 0.0, true}, 1});
    }
    {
        // Two arcs that share an end point (the end of r is the start of s), not yet tangent there.
        Sketch s = arcSketch("r", 0, 0, 10, 0, 90);
        const Point* e = &s.points[2];
        const double cx = 3, cy = 18, rad = std::hypot(e->x - cx, e->y - cy);
        s.points.push_back({"sc", cx, cy});
        s.points.push_back(onCircle("se", cx, cy, rad, 0));
        s.arcs.push_back({"s", "sc", "re", "se", rad});
        cases.push_back({"tangent arc arc at a shared end", s, {"x", T::Tangent, {"r", "s"}, 0.0, true}, 1});
    }
    {
        // A line that ends at the start of a spline, not yet along it.
        Sketch s = spline;
        s.points.push_back({"ta", -10, 4});
        s.lines = {{"t", "ta", "q0"}};
        cases.push_back({"tangent line spline at a shared end", s, {"x", T::Tangent, {"t", "n"}, 0.0, true}, 1, {"t", "q1"}});
    }
    {
        // Two splines whose ends are joined by a coincident constraint (two points), not yet smooth there.
        Sketch s = spline;
        s.points.insert(s.points.end(), {{"u0", 35, 6}, {"u1", 45, 20}, {"u2", 55, -3}, {"u3", 65, 2}});
        s.splines.push_back(controlSpline("w", 3, {"u0", "u1", "u2", "u3"}));
        s.constraints = {{"join", T::Coincident, {"q3", "u0"}, 0.0, true}};
        cases.push_back({"tangent spline spline at coincident ends", s, {"x", T::Tangent, {"n", "w"}, 0.0, true}, 1});
    }
    {
        Sketch s = conic;
        s.points.push_back({"ta", 25, 8});
        s.lines = {{"t", "k2", "ta"}};
        cases.push_back({"tangent conic line at a shared end", s, {"x", T::Tangent, {"k", "t"}, 0.0, true}, 1, {"t", "k1"}});
    }
    cases.push_back({"fix arc", arcSketch("r", 0, 0, 10, 0, 90), {"x", T::Fix, {"r"}, 0.0, true}, 5});
    cases.push_back({"fix ellipse", ellipse, {"x", T::Fix, {"e"}, 0.0, true}, 5});
    cases.push_back({"fix spline", spline, {"x", T::Fix, {"n"}, 0.0, true}, 8});
    cases.push_back({"fix conic", conic, {"x", T::Fix, {"k"}, 0.0, true}, 6});
    return cases;
}

} // namespace

TEST_CASE("curves: every new constraint takes its equations, solves from a displaced start and is named in a conflict") {
    for (const ConstraintCase& c : constraintCases()) {
        CAPTURE(std::string(c.name));
        const SolveResult base = solve(c.base);
        REQUIRE(base.status == SolveStatus::Solved);
        Sketch with = c.base;
        with.constraints.push_back(c.added);
        const SolveResult r = solve(with);
        CHECK(r.status == SolveStatus::Solved);
        CHECK(base.dof - r.dof == c.equations);
        CHECK(maxResidual(r.geometry) < 1e-9);
        if (c.added.type == T::Fix) continue;
        // Fixing everything the constraint refers to where it does not hold yet: it cannot hold, and the conflict names it.
        Sketch conflict = with;
        for (const std::string& ref : c.fixes.empty() ? c.added.refs : c.fixes)
            if (!isReserved(ref)) conflict.constraints.push_back({"fix " + ref, T::Fix, {ref}, 0.0, true});
        const SolveResult k = solve(conflict);
        CHECK(k.status == SolveStatus::Conflicting);
        CHECK(contains(k.conflicting, "x"));
    }
}

TEST_CASE("curves: tangency where only a spline could touch a curve along its course is refused with a reason") {
    Sketch s;
    s.points = {{"q0", 0, 0}, {"q1", 10, 12}, {"q2", 25, -4}, {"q3", 35, 6}, {"c", 10, 20}};
    s.splines = {controlSpline("n", 3, {"q0", "q1", "q2", "q3"})};
    s.circles = {{"k", "c", 4}};
    s.constraints = {{"x", T::Tangent, {"n", "k"}, 0.0, true}};
    // Not a format error: the sketch is not solved and the answer names the constraint and its curves (sketch_unsupported).
    const SolveResult r = solve(s);
    CHECK(r.status == SolveStatus::Failed);
    REQUIRE(r.unsupported);
    CHECK(r.unsupported->message.find("tangent") != std::string::npos);
    CHECK(r.unsupported->refs == std::vector<std::string>{"x", "n", "k"});
    CHECK(r.geometry.points[1].x == 10.0);  // geometry as sent
    CHECK(r.conflicting.empty());
    Sketch lines;
    lines.points = {{"a", 0, 0}, {"b", 10, 0}, {"c", 20, 1}};
    lines.lines = {{"l1", "a", "b"}, {"l2", "b", "c"}};
    lines.constraints = {{"x", T::Tangent, {"l1", "l2"}, 0.0, true}};
    const SolveResult l = solve(lines);
    CHECK(l.status == SolveStatus::Failed);
    REQUIRE(l.unsupported);
    CHECK(l.unsupported->refs == std::vector<std::string>{"x", "l1", "l2"});
    // A drag of such a sketch gives the same answer and moves nothing.
    SolveOptions drag;
    drag.drag = {{"c", 25, 1}};
    const SolveResult d = solve(lines, drag);
    CHECK(d.status == SolveStatus::Failed);
    REQUIRE(d.unsupported);
    REQUIRE(d.drag);
    CHECK_FALSE(d.drag->complete);
    CHECK(d.geometry.points[2].x == 20.0);
}

// --------------------------------------------------------------------------------------------- reference dimensions

TEST_CASE("curves: reference dimensions of arcs and ellipses are measured, never handed to planegcs") {
    Sketch s;
    s.points = {{"c", 0, 0}, onCircle("a", 0, 0, 10, 0), onCircle("b", 0, 0, 10, 90), {"ec", 30, 0}, {"em", 40, 0}, {"en", 30, 4}};
    s.arcs = {{"r", "c", "a", "b", 10}};
    s.ellipses = {{"e", "ec", "em", "en"}};
    const SolveResult without = solve(s);
    s.constraints = {{"len", T::ArcLength, {"r"}, 1.0, false}, {"maj", T::MajorRadius, {"e"}, 1.0, false}, {"min", T::MinorRadius, {"e"}, 1.0, false}};
    const SolveResult with = solve(s);
    REQUIRE(with.status == SolveStatus::Solved);
    CHECK(with.dof == without.dof);
    CHECK(with.parameterCount == without.parameterCount);
    CHECK(with.reference.at("len") == doctest::Approx(10.0 * kPi / 2.0).epsilon(1e-12));
    CHECK(with.reference.at("maj") == doctest::Approx(10.0).epsilon(1e-12));
    CHECK(with.reference.at("min") == doctest::Approx(4.0).epsilon(1e-12));
    for (std::size_t i = 0; i < s.points.size(); ++i) {
        CHECK(with.geometry.points[i].x == without.geometry.points[i].x);
        CHECK(with.geometry.points[i].y == without.geometry.points[i].y);
    }
}

// --------------------------------------------------------------------------------------------- fit point spline

TEST_CASE("curves: D, D', E and H: the fit points of a dragged spline stay where they are") {
    SUBCASE("D: natural ends, fit point 2 pulled 10 mm, the others held") {
        const Sketch s = fitPointSpline();
        CHECK(maxResidual(s) < 1e-9);  // the start poles are the natural interpolation
        SolveOptions o;
        o.drag = {{"f1", 20, 25}};
        o.maxDragStepMm = 1.0;
        const SolveResult r = solve(s, o);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 10);
        CHECK(r.drag->points[0].error < 1e-9);
        for (const char* id : {"P0", "f2", "f3", "P6"}) {
            CAPTURE(id);
            CHECK(std::hypot(r.geometry.point(id)->x - s.point(id)->x, r.geometry.point(id)->y - s.point(id)->y) < 1e-10);
        }
        // Fit points on the curve at their knots and natural ends: the exact natural interpolation with these knots.
        CHECK(maxResidual(r.geometry) < 1e-9);
    }
    SUBCASE("D': fit point 1 pulled 30 mm") {
        const Sketch s = fitPointSpline();
        SolveOptions o;
        o.drag = {{"P0", 0, 30}};
        o.maxDragStepMm = 1.0;
        const SolveResult r = solve(s, o);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.drag->steps == 30);
        CHECK(r.drag->complete);
        CHECK(r.drag->points[0].error < 1e-9);
        for (const char* id : {"f1", "f2", "f3", "P6"}) CHECK(std::hypot(r.geometry.point(id)->x - s.point(id)->x, r.geometry.point(id)->y - s.point(id)->y) < 1e-10);
        CHECK(maxResidual(r.geometry) < 1e-9);
    }
    SUBCASE("E: plus a tangent line at the start and a point on the spline, DOF 12") {
        Sketch s = fitPointSpline();
        s.points.push_back({"ta", -10, -12});
        s.points.push_back({"p", 50, 12});
        s.lines = {{"t", "ta", "P0"}};
        s.constraints = {{"tan", T::Tangent, {"t", "n"}, 0.0, true}, {"on", T::PointOnSpline, {"p", "n"}, 0.0, true}};
        const SolveResult solved = solve(s);
        REQUIRE(solved.status == SolveStatus::Solved);
        CHECK(solved.dof == 12);
        CHECK(maxResidual(solved.geometry) < 1e-9);
        SolveOptions o;
        o.drag = {{"f1", 20, 25}};
        o.maxDragStepMm = 1.0;
        const SolveResult r = solve(solved.geometry, o);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(maxResidual(r.geometry) < 1e-9);
        for (const char* id : {"P0", "f2", "f3", "P6"}) CHECK(std::hypot(r.geometry.point(id)->x - solved.geometry.point(id)->x, r.geometry.point(id)->y - solved.geometry.point(id)->y) < 1e-10);
    }
    SUBCASE("H: 12 fit points, natural ends, held, DOF 24") {
        const Sketch s = fitSpline(12);
        CHECK(maxResidual(s) < 1e-9);
        SolveOptions o;
        o.drag = {{"f5", 50, 30}};
        o.maxDragStepMm = 1.0;
        const SolveResult r = solve(s, o);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 24);
        CHECK(r.drag->points[0].error < 1e-9);
        for (const SplineFit& f : s.splines[0].fit) {
            if (f.point == "f5") continue;
            CAPTURE(f.point);
            CHECK(std::hypot(r.geometry.point(f.point)->x - s.point(f.point)->x, r.geometry.point(f.point)->y - s.point(f.point)->y) < 1e-10);
        }
        CHECK(maxResidual(r.geometry) < 1e-9);
    }
}

TEST_CASE("curves: a control point of a free spline moves alone when dragged") {
    Sketch s;
    s.points = {{"q0", 0, 0}, {"q1", 10, 12}, {"q2", 25, -4}, {"q3", 35, 6}};
    s.splines = {controlSpline("n", 3, {"q0", "q1", "q2", "q3"})};
    SolveOptions o;
    o.drag = {{"q1", 12, 20}};
    const SolveResult r = solve(s, o);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.drag->points[0].error < 1e-9);
    for (const char* id : {"q0", "q2", "q3"}) CHECK(std::hypot(r.geometry.point(id)->x - s.point(id)->x, r.geometry.point(id)->y - s.point(id)->y) < 1e-10);
}

// --------------------------------------------------------------------------------------------- ellipse near a circle

TEST_CASE("curves: an ellipse with a / b = 1.001 solves; one whose radii meet is refused and named") {
    Sketch s;
    s.points = {{"c", 0, 0}, {"m", 10.5, 0.2}, {"n", -0.1, 9.5}};
    s.ellipses = {{"e", "c", "m", "n"}};
    s.constraints = {{"fix", T::Fix, {"c"}, 0.0, true},
                     {"maj", T::MajorRadius, {"e"}, 10.01, true},
                     {"min", T::MinorRadius, {"e"}, 10.0, true},
                     {"h", T::DistanceY, {"c", "m"}, 0.0, true}};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 0);
    CHECK(maxResidual(r.geometry) < 1e-9);
    const EllipseShape shape = ellipseShape(r.geometry, r.geometry.ellipses[0]);
    CHECK(shape.a == doctest::Approx(10.01).epsilon(1e-12));
    CHECK(shape.b == doctest::Approx(10.0).epsilon(1e-12));

    s.constraints[1].value = 10.0;
    const SolveResult equal = solve(s);
    CHECK(equal.status != SolveStatus::Solved);
    if (equal.status == SolveStatus::Failed && equal.degenerate) CHECK(*equal.degenerate == "e");
    CHECK(equal.geometry.points[1].x == s.points[1].x);  // not solved: the input geometry
}

TEST_CASE("curves: an ellipse that becomes a circle while solving is reported as sketch_unsolvable naming the ellipse") {
    // The radii differ by less than the degeneracy limit (1e-6 mm): the solver reaches them, the shape is a circle.
    Sketch s;
    s.points = {{"c", 0, 0}, {"m", 10.5, 0.2}, {"n", -0.1, 9.5}};
    s.ellipses = {{"e", "c", "m", "n"}};
    s.constraints = {{"fix", T::Fix, {"c"}, 0.0, true},
                     {"maj", T::MajorRadius, {"e"}, 10.0000005, true},
                     {"min", T::MinorRadius, {"e"}, 10.0, true},
                     {"h", T::DistanceY, {"c", "m"}, 0.0, true}};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Failed);
    REQUIRE(r.degenerate.has_value());
    CHECK(*r.degenerate == "e");

    const std::optional<hc::protocol::Problem> problem = hc::features::solveProblem(r);
    REQUIRE(problem.has_value());
    CHECK(problem->code == std::string(hc::protocol::problem::kSketchUnsolvable));
    REQUIRE(problem->refs.has_value());
    CHECK(*problem->refs == std::vector<std::string>{"e"});
    CHECK(problem->message.find("ellipse e") != std::string::npos);
}

// --------------------------------------------------------------------------------------------- degree 2 to 5, periodic

TEST_CASE("curves: splines of degree 2 to 5 take a point on them") {
    for (int degree = 2; degree <= 5; ++degree) {
        CAPTURE(degree);
        Sketch s;
        std::vector<std::string> poles;
        for (int i = 0; i < degree + 3; ++i) {
            s.points.push_back({"q" + std::to_string(i), 10.0 * i, i % 2 == 0 ? 0.0 : 9.0});
            poles.push_back("q" + std::to_string(i));
        }
        s.points.push_back({"p", 15, 10});
        s.splines = {controlSpline("n", degree, poles)};
        for (const std::string& id : poles) s.constraints.push_back({"fix" + id, T::Fix, {id}, 0.0, true});
        s.constraints.push_back({"on", T::PointOnSpline, {"p", "n"}, 0.0, true});
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 1);  // the point slides along the curve
        CHECK(maxResidual(r.geometry) < 1e-9);
    }
}

TEST_CASE("curves: periodic splines are closed and smooth; a closed fit point spline passes through its points") {
    SUBCASE("periodic control point spline") {
        Sketch s;
        std::vector<std::string> poles;
        for (int i = 0; i < 6; ++i) {
            s.points.push_back(onCircle("q" + std::to_string(i), 0, 0, i % 2 == 0 ? 20 : 12, 60.0 * i));
            poles.push_back("q" + std::to_string(i));
        }
        s.points.push_back({"p", 25, 3});
        Spline sp;
        sp.id = "n";
        sp.degree = 3;
        sp.poles = poles;
        sp.knots = {0, 1, 2, 3, 4, 5, 6};
        sp.mults = {1, 1, 1, 1, 1, 1, 1};
        sp.periodic = true;
        s.splines = {sp};
        CHECK(solve(s).dof == 14);  // 12 for the spline, 2 for the free point p
        for (const std::string& id : poles) s.constraints.push_back({"fix" + id, T::Fix, {id}, 0.0, true});
        s.constraints.push_back({"on", T::PointOnSpline, {"p", "n"}, 0.0, true});
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 1);
        CHECK(maxResidual(r.geometry) < 1e-9);
        // Closed: the curve at the first and the last knot is the same point.
        const SplineShape shape = splineShape(r.geometry, r.geometry.splines[0]);
        const Vec2 a = shape.value(shape.first()), b = shape.value(shape.last());
        CHECK(std::hypot(a.x - b.x, a.y - b.y) < 1e-12);
    }
    SUBCASE("periodic fit point spline: DOF 2 x fit points, through every fit point") {
        Sketch s;
        Spline sp;
        sp.id = "n";
        sp.degree = 3;
        sp.periodic = true;
        for (int i = 0; i < 6; ++i) {
            s.points.push_back(onCircle("P" + std::to_string(i), 0, 0, 15, 60.0 * i));
            sp.poles.push_back("P" + std::to_string(i));
            s.points.push_back(onCircle("f" + std::to_string(i), 0, 0, i % 2 == 0 ? 20 : 14, 60.0 * i + 30.0));
        }
        for (int k = 0; k <= 6; ++k) {
            sp.knots.push_back(k);
            sp.mults.push_back(1);
            sp.fit.push_back({"f" + std::to_string(k % 6), static_cast<std::size_t>(k)});
        }
        s.splines = {sp};
        CHECK(solve(s).dof == 12);
        for (int i = 0; i < 6; ++i) s.constraints.push_back({"fix" + std::to_string(i), T::Fix, {"f" + std::to_string(i)}, 0.0, true});
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 0);
        CHECK(maxResidual(r.geometry) < 1e-9);  // includes every fit point on the curve at its knot
    }
    SUBCASE("a closed fit point spline whose last fit point is another point is refused") {
        Sketch s;
        Spline sp;
        sp.id = "n";
        sp.degree = 3;
        sp.periodic = true;
        for (int i = 0; i < 6; ++i) {
            s.points.push_back(onCircle("P" + std::to_string(i), 0, 0, 15, 60.0 * i));
            sp.poles.push_back("P" + std::to_string(i));
        }
        for (int k = 0; k <= 6; ++k) {
            s.points.push_back(onCircle("f" + std::to_string(k), 0, 0, 18, 60.0 * k + 30.0));
            sp.knots.push_back(k);
            sp.mults.push_back(1);
            sp.fit.push_back({"f" + std::to_string(k), static_cast<std::size_t>(k)});
        }
        s.splines = {sp};
        CHECK_THROWS_WITH_AS(solve(s), doctest::Contains("must be the same point"), SketchError);
    }
}

TEST_CASE("curves: a point on a conic follows when the apex is dragged") {
    Sketch s;
    s.points = {{"k0", 0, 0}, {"k1", 10, 12}, {"k2", 20, 0}, {"p", 10, 5}};
    s.conics = {{"k", "k0", "k1", "k2", 0.4}};
    s.constraints = {{"on", T::PointOnSpline, {"p", "k"}, 0.0, true}, {"f0", T::Fix, {"k0"}, 0.0, true}, {"f2", T::Fix, {"k2"}, 0.0, true}};
    const SolveResult solved = solve(s);
    REQUIRE(solved.status == SolveStatus::Solved);
    SolveOptions o;
    o.drag = {{"k1", 10, 20}};
    const SolveResult r = solve(solved.geometry, o);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.drag->points[0].error < 1e-9);
    CHECK(maxResidual(r.geometry) < 1e-9);
}

// --------------------------------------------------------------------------------------------- ends of a curve, middle of an arc

namespace {

// A cubic spline on fixed poles (0,0) (10,10) (20,10) (30,0): the drawn curve runs from (0,0) to (30,0). The point p lies on it.
Sketch splineWithPoint(double px, double py) {
    Sketch s;
    s.points = {{"q0", 0, 0, true}, {"q1", 10, 10, true}, {"q2", 20, 10, true}, {"q3", 30, 0, true}, {"p", px, py}};
    s.splines = {controlSpline("n", 3, {"q0", "q1", "q2", "q3"})};
    s.constraints = {{"on", T::PointOnSpline, {"p", "n"}, 0.0, true}};
    return s;
}

} // namespace

TEST_CASE("curves: a point on a spline is never solved beyond an end of the curve; the constraint is named as conflicting") {
    // x = 40 lies beyond the end at x = 30. planegcs extends the last polynomial piece there and used to report (40, -13.33).
    Sketch s = splineWithPoint(15, 7.5);
    s.constraints.push_back({"dx", T::DistanceX, {"q0", "p"}, 40.0, true});
    const SolveResult r = solve(s);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(r.conflicting == std::vector<std::string>{"on"});
    REQUIRE(r.beyondEnd);
    CHECK(r.beyondEnd->constraint == "on");
    CHECK(r.beyondEnd->point == "p");
    CHECK(r.beyondEnd->curve == "n");
    CHECK(r.geometry.point("p")->x == 15.0);  // not taken: the input stays
    CHECK(r.geometry.point("p")->y == 7.5);
    const std::optional<hc::protocol::Problem> problem = hc::features::solveProblem(r);
    REQUIRE(problem);
    CHECK(problem->code == std::string(hc::protocol::problem::kSketchConflicting));
    REQUIRE(problem->refs);
    CHECK(*problem->refs == std::vector<std::string>{"on"});
    CHECK(problem->message.find("beyond an end") != std::string::npos);

    // Within the curve the same dimension solves as before.
    s.constraints.back().value = 25.0;
    const SolveResult in = solve(s);
    REQUIRE(in.status == SolveStatus::Solved);
    CHECK(in.geometry.point("p")->x == doctest::Approx(25.0).epsilon(1e-12));
    CHECK(maxResidual(in.geometry) < 1e-9);
    CHECK_FALSE(in.beyondEnd);
}

TEST_CASE("curves: a drag along a spline stops at the end of the curve; a drag that cannot move at all is refused") {
    SolveOptions o;
    o.drag = {{"p", 45, -10}};
    const SolveResult r = solve(splineWithPoint(15, 7.5), o);
    REQUIRE(r.status == SolveStatus::Solved);
    REQUIRE(r.drag);
    CHECK_FALSE(r.drag->complete);
    const Point* p = r.geometry.point("p");
    MESSAGE("stopped at (" << p->x << ", " << p->y << ") after " << r.drag->steps << " solver runs");
    CHECK(std::hypot(p->x - 30.0, p->y) < 0.05);
    CHECK(p->x <= 30.0 + 1e-6);
    CHECK(maxResidual(r.geometry) < 1e-9);

    // From the end itself every bit of the pull leaves the curve: nothing moves, the constraint is named.
    const SolveResult end = solve(splineWithPoint(30, 0), o);
    CHECK(end.status == SolveStatus::Conflicting);
    CHECK(end.conflicting == std::vector<std::string>{"on"});
    REQUIRE(end.drag);
    CHECK_FALSE(end.drag->complete);
    CHECK(end.drag->steps == 0);
    CHECK(end.geometry.point("p")->x == 30.0);
    CHECK(end.geometry.point("p")->y == 0.0);

    // A drag along the curve that stays within it is complete as before.
    o.drag = {{"p", 20, 7}};
    const SolveResult inside = solve(splineWithPoint(15, 7.5), o);
    REQUIRE(inside.status == SolveStatus::Solved);
    CHECK(inside.drag->complete);
}

TEST_CASE("curves: the midpoint of an arc is the middle of the arc, never the opposite point of its circle") {
    // The arc around (0,0) from (10,0) to (0,10); the point starts on the far side, where the old binding (the bisector of the
    // chord and the circle) had a second solution at (-7.07, -7.07).
    Sketch s;
    s.points = {{"c", 0, 0, true}, {"s", 10, 0, true}, {"e", 0, 10, true}, {"m", -8, -6}};
    s.arcs = {{"r", "c", "s", "e", 10.0}};
    s.constraints = {{"mid", T::MidpointArc, {"m", "r"}, 0.0, true}};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    const double h = 10.0 / std::sqrt(2.0);
    CHECK(r.geometry.point("m")->x == doctest::Approx(h).epsilon(1e-9));
    CHECK(r.geometry.point("m")->y == doctest::Approx(h).epsilon(1e-9));
    CHECK(maxResidual(r.geometry) < 1e-9);

    // The check after solving knows the side: the opposite point of the circle does not hold the constraint (20 mm away).
    Sketch opposite = s;
    opposite.points[3].x = -h;
    opposite.points[3].y = -h;
    CHECK(maxResidual(opposite) == doctest::Approx(20.0).epsilon(1e-9));
    // An arc of more than half a turn: its middle lies on the far side of the chord.
    Sketch wide = s;
    wide.points[2] = onCircle("e", 0, 0, 10, 270);
    wide.points[2].fixed = true;
    wide.points[3] = {"m", 1, 1};
    const SolveResult w = solve(wide);
    REQUIRE(w.status == SolveStatus::Solved);
    CHECK(w.geometry.point("m")->x == doctest::Approx(-h).epsilon(1e-9));
    CHECK(w.geometry.point("m")->y == doctest::Approx(h).epsilon(1e-9));
}

TEST_CASE("curves: the same fixing twice is redundant on a point and on a text; fixing both points of a text is only partly") {
    // A point fixed twice: the second fixing repeats the first (redundant).
    Sketch p;
    p.points = {{"a", 1, 2}};
    p.constraints = {{"f1", T::Fix, {"a"}, 0.0, true}, {"f2", T::Fix, {"a"}, 0.0, true}};
    const SolveResult point = solve(p);
    CHECK(point.status == SolveStatus::Redundant);
    CHECK(point.redundant == std::vector<std::string>{"f2"});
    // A text: its anchor fixed twice, the same; also its direction point twice.
    Sketch t;
    t.points = {{"A", 20, 0}, {"D", 30, 0}};
    Text text;
    text.id = "t";
    text.anchor = "A";
    text.direction = "D";
    text.advance = 10.0;
    t.texts = {text};
    t.constraints = {{"f1", T::Fix, {"A"}, 0.0, true}, {"f2", T::Fix, {"A"}, 0.0, true}};
    const SolveResult anchor = solve(t);
    CHECK(anchor.status == SolveStatus::Redundant);
    CHECK(anchor.redundant == std::vector<std::string>{"f2"});
    t.constraints = {{"f1", T::Fix, {"D"}, 0.0, true}, {"f2", T::Fix, {"D"}, 0.0, true}};
    const SolveResult direction = solve(t);
    CHECK(direction.status == SolveStatus::Redundant);
    CHECK(direction.redundant == std::vector<std::string>{"f2"});
    // The anchor and the direction point fixed: the text is fully determined, and one of the two equations of the second fixing
    // repeats the advance of the text (an internal rule the user cannot remove), so that fixing is partly redundant: reported,
    // not refused (protocol: partiallyRedundant does not stop solving). The same as two fixed ends of a line whose length is set
    // by a rule of the curve itself.
    t.constraints = {{"f1", T::Fix, {"A"}, 0.0, true}, {"f2", T::Fix, {"D"}, 0.0, true}};
    const SolveResult both = solve(t);
    CHECK(both.status == SolveStatus::Solved);
    CHECK(both.dof == 0);
    CHECK(both.redundant.empty());
    CHECK(both.partiallyRedundant == std::vector<std::string>{"f2"});
}

// ------------------------------------------------------------------------------------------------ copied values of a pattern

TEST_CASE("curves: the copied values of every kind of source are the unknowns the solver gets for one copy") {
    namespace pc = hc::protocol;
    const auto unknownsOf = [](const Sketch& s) { return solve(s).unknownCount; };
    const auto perPlace = [](const Sketch& s, const std::string& id) {
        Pattern p;
        p.id = "m";
        p.sources = {id};
        return copiedValuesPerPlace(s, p);
    };
    struct Kind {
        const char* name;
        Sketch sketch;
        std::string id;
        std::size_t expected;  // from the protocol table
    };
    std::vector<Kind> kinds;
    {
        Sketch s;
        s.points = {{"a", 1, 2}};
        kinds.push_back({"point", s, "a", pc::kCopiedValuesPoint});
    }
    {
        Sketch s;
        s.points = {{"a", 0, 0}, {"b", 10, 1}};
        s.lines = {{"l", "a", "b"}};
        kinds.push_back({"line", s, "l", 2 * pc::kCopiedValuesPoint + pc::kCopiedValuesLine});
    }
    {
        Sketch s;
        s.points = {{"c", 0, 0}};
        s.circles = {{"k", "c", 4}};
        kinds.push_back({"circle", s, "k", pc::kCopiedValuesPoint + pc::kCopiedValuesCircle});
    }
    {
        Sketch s;
        s.points = {{"c", 0, 0}, onCircle("s", 0, 0, 10, 0), onCircle("e", 0, 0, 10, 120)};
        s.arcs = {{"r", "c", "s", "e", 10.0}};
        kinds.push_back({"arc", s, "r", 3 * pc::kCopiedValuesPoint + pc::kCopiedValuesArc});
    }
    {
        Sketch s;
        s.points = {{"ec", 0, 0}, {"em", 10, 1}, {"en", -0.5, 5}};
        s.ellipses = {{"e", "ec", "em", "en"}};
        kinds.push_back({"ellipse", s, "e", 3 * pc::kCopiedValuesPoint + pc::kCopiedValuesEllipse});
    }
    for (int degree = 2; degree <= 5; ++degree) {
        Sketch s;
        std::vector<std::string> poles;
        for (int i = 0; i < degree + 2; ++i) {
            s.points.push_back({"q" + std::to_string(i), 10.0 * i, i % 2 == 0 ? 0.0 : 9.0});
            poles.push_back("q" + std::to_string(i));
        }
        s.splines = {controlSpline("n", degree, poles)};
        kinds.push_back({"control point spline", s, "n", poles.size() * pc::kCopiedValuesPoint + pc::kCopiedValuesSpline});
    }
    {
        // Seven poles, three inner fit points (the end fit points are poles): ten points.
        kinds.push_back({"fit point spline", fitPointSpline(), "n", 10 * pc::kCopiedValuesPoint + pc::kCopiedValuesSpline});
    }
    {
        Sketch s;
        std::vector<std::string> poles;
        for (int i = 0; i < 6; ++i) {
            s.points.push_back(onCircle("q" + std::to_string(i), 0, 0, i % 2 == 0 ? 20 : 12, 60.0 * i));
            poles.push_back("q" + std::to_string(i));
        }
        Spline sp;
        sp.id = "n";
        sp.degree = 3;
        sp.poles = poles;
        sp.knots = {0, 1, 2, 3, 4, 5, 6};
        sp.mults = {1, 1, 1, 1, 1, 1, 1};
        sp.periodic = true;
        s.splines = {sp};
        kinds.push_back({"periodic spline", s, "n", 6 * pc::kCopiedValuesPoint + pc::kCopiedValuesSpline});
    }
    {
        Sketch s;
        s.points = {{"k0", 0, 0}, {"k1", 10, 12}, {"k2", 20, 0}};
        s.conics = {{"k", "k0", "k1", "k2", 0.4}};
        kinds.push_back({"conic", s, "k", 3 * pc::kCopiedValuesPoint + pc::kCopiedValuesConic});
    }
    {
        Sketch s;
        s.points = {{"A", 20, 0}, {"D", 30, 0}};
        Text t;
        t.id = "t";
        t.anchor = "A";
        t.direction = "D";
        t.advance = 10.0;
        s.texts = {t};
        kinds.push_back({"text", s, "t", 2 * pc::kCopiedValuesPoint + pc::kCopiedValuesText});
    }
    for (const Kind& k : kinds) {
        CAPTURE(k.name);
        // A copy is built like its source: the unknowns of the sketch that holds just the source are what one copy adds.
        CHECK(unknownsOf(k.sketch) == k.expected);
        CHECK(perPlace(k.sketch, k.id) == k.expected);
    }
    // Sources that share points count each point once: a rectangle of four lines copies four points.
    Sketch box;
    box.points = {{"a", 0, 0}, {"b", 10, 0}, {"c", 10, 6}, {"d", 0, 6}};
    box.lines = {{"l1", "a", "b"}, {"l2", "b", "c"}, {"l3", "c", "d"}, {"l4", "d", "a"}};
    Pattern p;
    p.sources = {"l1", "l2", "l3", "l4"};
    CHECK(copiedValuesPerPlace(box, p) == 4 * pc::kCopiedValuesPoint);
    CHECK(unknownsOf(box) == copiedValuesPerPlace(box, p));
}

// --------------------------------------------------------------------------------------------- ellipse arcs

namespace {

// The ellipse arc `id` on the ellipse about (cx, cy) with the radii 20 and 10 along u, from t = from to t = to (degrees); start
// and end are moved off the ellipse by `off` mm, so the solver has to put them back.
Sketch ellipseArc(const std::string& id, double cx, double cy, double from, double to, double off = 0.0) {
    const auto at = [&](double deg, double r) {
        const double t = deg * kPi / 180.0;
        return std::pair<double, double>{cx + 20.0 * std::cos(t) + r, cy + 10.0 * std::sin(t) + r};
    };
    Sketch s;
    const auto [sx, sy] = at(from, off);
    const auto [ex, ey] = at(to, -off);
    s.points = {{id + "c", cx, cy}, {id + "m", cx + 20, cy}, {id + "n", cx, cy + 10}, {id + "s", sx, sy}, {id + "e", ex, ey}};
    s.ellipseArcs = {{id, id + "c", id + "m", id + "n", id + "s", id + "e"}};
    return s;
}

Sketch join(Sketch a, const Sketch& b) {
    a.points.insert(a.points.end(), b.points.begin(), b.points.end());
    a.lines.insert(a.lines.end(), b.lines.begin(), b.lines.end());
    a.circles.insert(a.circles.end(), b.circles.begin(), b.circles.end());
    a.arcs.insert(a.arcs.end(), b.arcs.begin(), b.arcs.end());
    a.ellipses.insert(a.ellipses.end(), b.ellipses.begin(), b.ellipses.end());
    a.ellipseArcs.insert(a.ellipseArcs.end(), b.ellipseArcs.begin(), b.ellipseArcs.end());
    a.splines.insert(a.splines.end(), b.splines.begin(), b.splines.end());
    a.constraints.insert(a.constraints.end(), b.constraints.begin(), b.constraints.end());
    return a;
}

// Largest distance of the ends of every ellipse arc from its ellipse.
double offEllipse(const Sketch& s) {
    double worst = 0.0;
    for (const EllipseArc& e : s.ellipseArcs) {
        const EllipseShape shape = ellipseShape(s, e);
        for (const std::string* p : {&e.start, &e.end}) worst = std::max(worst, std::abs(ellipseResidual(shape, {s.point(*p)->x, s.point(*p)->y})));
    }
    return worst;
}

double distanceTo(const Sketch& s, const std::string& id, double x, double y) { return std::hypot(s.point(id)->x - x, s.point(id)->y - y); }

} // namespace

TEST_CASE("ellipse arcs: 7 degrees of freedom; start and end are put on the ellipse; a fixed arc is fully determined") {
    const SolveResult r = solve(ellipseArc("u", 0, 0, 30, 150, 0.4));
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 7);
    CHECK(offEllipse(r.geometry) < 1e-10);
    CHECK(maxResidual(r.geometry) < 1e-10);
    CHECK(r.freeCurves.count("u") == 1);
    CHECK(entityStates(r.geometry, r).at("u") == EntityState::Under);
    // Parameters: 5 points, focus, minor radius and two angles.
    CHECK(r.parameterCount == 15);
    CHECK(r.unknownCount == 15);

    Sketch fixed = ellipseArc("u", 0, 0, 30, 150);
    fixed.constraints = {{"x", T::Fix, {"u"}, 0.0, true}};
    const SolveResult f = solve(fixed);
    REQUIRE(f.status == SolveStatus::Solved);
    CHECK(f.dof == 0);
    CHECK(entityStates(f.geometry, f).at("u") == EntityState::Full);
    CHECK(f.freeCurves.empty());
    // The analysis of free motions takes ellipse arcs: a fixed one leaves nothing free.
    const FreedomReport free = analyseFreedom(f.geometry);
    CHECK(free.analysed);
    CHECK(free.freeMotions == 0);
    CHECK(free.facts.empty());
}

TEST_CASE("ellipse arcs: every constraint on them takes its equations, solves from a displaced start and is named in a conflict") {
    struct Case {
        const char* name;
        Sketch base;
        Constraint added;
        int equations;
        std::vector<std::string> fixes = {};
    };
    std::vector<Case> cases;
    const Sketch u = ellipseArc("u", 0, 0, 30, 150);
    {
        Sketch p;
        p.points = {{"p", 3, 9}};
        cases.push_back({"point on the ellipse of an ellipse arc (beyond the arc too)", join(u, p), {"x", T::PointOnEllipse, {"p", "u"}, 0.0, true}, 1});
    }
    {
        Sketch k;
        k.points = {{"kc", 1, 1}};
        k.circles = {{"k", "kc", 3}};
        cases.push_back({"concentric ellipse arc circle", join(u, k), {"x", T::Concentric, {"u", "k"}, 0.0, true}, 2});
    }
    {
        Sketch e;
        e.points = {{"gc", 60, 0}, {"gm", 76, 0}, {"gn", 60, 6}};
        e.ellipses = {{"g", "gc", "gm", "gn"}};
        cases.push_back({"equal ellipse and ellipse arc", join(u, e), {"x", T::EqualEllipse, {"g", "u"}, 0.0, true}, 2});
    }
    cases.push_back({"major radius of an ellipse arc", u, {"x", T::MajorRadius, {"u"}, 24.0, true}, 1});
    cases.push_back({"minor radius of an ellipse arc", u, {"x", T::MinorRadius, {"u"}, 7.0, true}, 1});
    {
        // An arc that starts where the ellipse arc ends, (-17.32, 5), not yet tangent there.
        Sketch a;
        const Point* e = u.point("ue");
        const double rad = std::hypot(3.0, 9.0);
        a.points = {{"rc", e->x - 3, e->y + 9}, onCircle("rs", e->x - 3, e->y + 9, rad, 200)};
        a.arcs = {{"r", "rc", "ue", "rs", rad}};
        cases.push_back({"tangent ellipse arc - arc at a shared end", join(u, a), {"x", T::Tangent, {"u", "r"}, 0.0, true}, 1, {"u", "rc"}});
    }
    {
        Sketch l;
        l.points = {{"la", 30, -6}};
        l.lines = {{"l", "la", "us"}};
        cases.push_back({"tangent line - ellipse arc at a shared end", join(u, l), {"x", T::Tangent, {"l", "u"}, 0.0, true}, 1, {"u", "la"}});
    }
    {
        Sketch n;
        n.points = {{"q1", -30, 14}, {"q2", -40, 0}, {"q3", -50, 8}};
        n.splines = {controlSpline("n", 3, {"ue", "q1", "q2", "q3"})};
        cases.push_back({"tangent ellipse arc - spline at a shared end", join(u, n), {"x", T::Tangent, {"u", "n"}, 0.0, true}, 1, {"u", "q1"}});
    }
    {
        Sketch l;
        l.points = {{"ta", -30, 12}, {"tb", 30, 11}};
        l.lines = {{"t", "ta", "tb"}};
        cases.push_back({"tangent line - whole ellipse of an ellipse arc", join(u, l), {"x", T::Tangent, {"t", "u"}, 0.0, true}, 1});
    }
    cases.push_back({"fix ellipse arc", u, {"x", T::Fix, {"u"}, 0.0, true}, 7});
    for (const Case& c : cases) {
        CAPTURE(std::string(c.name));
        const SolveResult base = solve(c.base);
        REQUIRE(base.status == SolveStatus::Solved);
        Sketch with = c.base;
        with.constraints.push_back(c.added);
        const SolveResult r = solve(with);
        CHECK(r.status == SolveStatus::Solved);
        CHECK(base.dof - r.dof == c.equations);
        CHECK(maxResidual(r.geometry) < 1e-9);
        CHECK(offEllipse(r.geometry) < 1e-9);
        if (c.added.type == T::Fix) continue;
        Sketch conflict = with;
        for (const std::string& ref : c.fixes.empty() ? c.added.refs : c.fixes)
            if (!isReserved(ref)) conflict.constraints.push_back({"fix " + ref, T::Fix, {ref}, 0.0, true});
        const SolveResult k = solve(conflict);
        CHECK(k.status == SolveStatus::Conflicting);
        CHECK(contains(k.conflicting, "x"));
    }
}

TEST_CASE("ellipse arcs: dragging an end moves it along its fixed ellipse; dragging the free arc keeps it an ellipse arc") {
    // The ellipse held by its centre, its major end and the minor radius (the three points fixed would repeat one value).
    Sketch s = ellipseArc("u", 0, 0, 30, 150);
    s.constraints = {{"fc", T::Fix, {"uc"}, 0.0, true}, {"fm", T::Fix, {"um"}, 0.0, true}, {"b", T::MinorRadius, {"u"}, 10.0, true}};
    SolveOptions drag;
    drag.drag = {{"us", 18, -9}};  // towards t = -30 degrees and beyond the ellipse
    const SolveResult r = solve(s, drag);
    REQUIRE(r.status == SolveStatus::Solved);
    REQUIRE(r.drag);
    CHECK(r.drag->points[0].moved);
    CHECK(offEllipse(r.geometry) < 1e-9);
    CHECK(maxResidual(r.geometry) < 1e-9);
    CHECK(r.geometry.point("us")->y < 0.0);
    CHECK(std::abs(r.geometry.point("uc")->x) < 1e-12);
    CHECK(r.dof == 2);

    Sketch free = ellipseArc("u", 0, 0, 30, 150);
    drag.drag = {{"um", 26, 4}};
    const SolveResult m = solve(free, drag);
    REQUIRE(m.status == SolveStatus::Solved);
    CHECK(distanceTo(m.geometry, "um", 26, 4) < 1e-6);
    CHECK(offEllipse(m.geometry) < 1e-9);
    CHECK(maxResidual(m.geometry) < 1e-9);
}

TEST_CASE("ellipse arcs: mirrored and patterned copies follow their source; one place copies the unknowns of one arc") {
    SUBCASE("mirror about a vertical line") {
        Sketch s = ellipseArc("u", 0, 0, 30, 150);
        // The copy about x = 30: major end (40, 0), minor end a quarter turn counter-clockwise from it (60, -10); it runs from
        // the image of the end of the source to the image of its start. Started a little off.
        const double c30 = 20.0 * std::cos(kPi / 6.0);
        s.points.insert(s.points.end(), {{"ax1", 30, -20}, {"ax2", 30, 20}, {"Uc", 60.3, 0.2}, {"Um", 40.2, 0.1}, {"Un", 59.8, -10.3}, {"Us", 60 + c30 + 0.2, 5.1},
                                         {"Ue", 60 - c30 - 0.1, 4.8}});
        s.lines = {{"ax", "ax1", "ax2", true}};
        s.ellipseArcs.push_back({"U", "Uc", "Um", "Un", "Us", "Ue"});
        s.constraints = {{"fu", T::Fix, {"u"}, 0.0, true}, {"fa", T::Fix, {"ax"}, 0.0, true}, {"mu", T::SymmetricCurves, {"u", "U", "ax"}, 0.0, true}};
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.redundant.empty());
        CHECK(r.relationRedundant.empty());
        CHECK(r.dof == 0);
        CHECK(maxResidual(r.geometry) < 1e-9);
        const Sketch& g = r.geometry;
        CHECK(distanceTo(g, "Uc", 60, 0) < 1e-9);
        CHECK(distanceTo(g, "Um", 40, 0) < 1e-9);
        CHECK(distanceTo(g, "Un", 60, -10) < 1e-9);
        CHECK(distanceTo(g, "Us", 60 + c30, 5) < 1e-9);
        CHECK(distanceTo(g, "Ue", 60 - c30, 5) < 1e-9);
    }
    SUBCASE("rectangular pattern of three places") {
        Sketch s = ellipseArc("u", 0, 0, 30, 150);
        Pattern p;
        p.id = "row";
        p.kind = PatternKind::Rectangular;
        p.sources = {"u"};
        p.count1 = 3;
        p.direction1 = 0.0;
        p.spacing1 = 50.0;
        for (int i = 1; i < 3; ++i) {
            const Sketch copy = ellipseArc("v" + std::to_string(i), 50.0 * i + 0.3, -0.2, 32, 147, 0.3);
            s = join(s, copy);
            p.instances.push_back({{i, 0}, {"v" + std::to_string(i)}, false});
        }
        s.patterns = {p};
        CHECK(copiedValuesPerPlace(s, p) == solve(ellipseArc("u", 0, 0, 30, 150)).unknownCount);
        CHECK(copiedValuesPerPlace(s, p) == 5 * hc::protocol::kCopiedValuesPoint + hc::protocol::kCopiedValuesEllipseArc);
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.relationRedundant.empty());
        CHECK(r.dof == 7);  // the source alone
        CHECK(maxResidual(r.geometry) < 1e-9);
        for (int i = 1; i < 3; ++i)
            for (const char* role : {"c", "m", "n", "s", "e"}) {
                const std::string copy = "v" + std::to_string(i) + role;
                CAPTURE(copy);
                const Point* src = r.geometry.point(std::string("u") + role);
                CHECK(distanceTo(r.geometry, copy, src->x + 50.0 * i, src->y) < 1e-9);
            }
    }
}


// ---------------------------------------------------------------------------------------------------- fixed curves dragged, a full circle of two arcs

namespace {

// Ellipse 20 / 10 about (1, 2); with `fixed` its centre and both axis ends are fixed one by one (fc, fm, fn).
Sketch fixedEllipse() {
    Sketch s;
    s.points = {{"pc", 1.0, 2.0}, {"pm", 21.0, 2.0}, {"pn", 1.0, 12.0}};
    s.ellipses = {{"e", "pc", "pm", "pn", false}};
    s.constraints = {{"fc", T::Fix, {"pc"}, 0.0, true}, {"fm", T::Fix, {"pm"}, 0.0, true}, {"fn", T::Fix, {"pn"}, 0.0, true}};
    return s;
}

// Two arcs forming a full circle about pc: r1 from pa to pb, r2 from pb back to pa (shared ends, shared centre).
Sketch twoArcs() {
    Sketch s;
    s.points = {{"pc", 0.0, 0.0}, {"pa", 10.0, 0.0}, {"pb", -10.0, 0.0}};
    s.arcs = {{"r1", "pc", "pa", "pb", 10.0}, {"r2", "pc", "pb", "pa", 10.0}};
    return s;
}

} // namespace

TEST_CASE("drag: an ellipse with three fixed points is dragged without a conflict and nothing moves") {
    const Sketch s = fixedEllipse();
    const SolveResult base = solve(s);
    REQUIRE(base.status == SolveStatus::Solved);
    CHECK(base.partiallyRedundant == std::vector<std::string>{"fn"});
    for (const char* p : {"pc", "pm", "pn"}) {
        INFO("drag " << p);
        SolveOptions o;
        o.drag = {{p, s.point(p)->x + 3.0, s.point(p)->y + 2.0}};
        const SolveResult r = solve(s, o);
        CHECK(r.status == SolveStatus::Solved);
        CHECK(r.conflicting.empty());
        CHECK(r.partiallyRedundant == std::vector<std::string>{"fn"});
        CHECK(r.dof == 0);
        for (const Point& q : s.points) {
            CHECK(std::abs(r.geometry.point(q.id)->x - q.x) <= 1e-9);
            CHECK(std::abs(r.geometry.point(q.id)->y - q.y) <= 1e-9);
        }
    }
    // A real conflict stays one while dragging: a minor radius that the fixed points contradict.
    Sketch conflict = s;
    conflict.constraints.push_back({"rn", T::MinorRadius, {"e"}, 7.0, true});
    SolveOptions o;
    o.drag = {{"pm", 24.0, 4.0}};
    const SolveResult r = solve(conflict, o);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK_FALSE(r.drag->points[0].moved);
}

TEST_CASE("drag: a text with fixed anchor and direction point is dragged at its anchor without a conflict") {
    Sketch s;
    s.points = {{"pa", 0.0, 0.0}, {"pd", 30.0, 0.0}, {"q1", 0.0, 20.0}, {"q2", 10.0, 25.0}};
    Text text;
    text.id = "t1";
    text.anchor = "pa";
    text.direction = "pd";
    text.advance = 30.0;
    s.texts = {text};
    s.lines = {{"l1", "q1", "q2"}};
    s.constraints = {{"fa", T::Fix, {"pa"}, 0.0, true}, {"fd", T::Fix, {"pd"}, 0.0, true}};
    SolveOptions held;
    held.drag = {{"pa", 3.0, 3.0}};
    const SolveResult r = solve(s, held);
    CHECK(r.status == SolveStatus::Solved);
    CHECK(r.partiallyRedundant == std::vector<std::string>{"fd"});
    CHECK(std::abs(r.geometry.point("pa")->x) <= 1e-9);
    // The free line still follows the pointer.
    SolveOptions loose;
    loose.drag = {{"q2", 15.0, 30.0}};
    const SolveResult f = solve(s, loose);
    CHECK(f.status == SolveStatus::Solved);
    CHECK(f.geometry.point("q2")->x == doctest::Approx(15.0).epsilon(1e-9));
}

TEST_CASE("dof: a full circle of two arcs that is fully determined reports dof 0, never -1") {
    {
        Sketch s = twoArcs();
        s.constraints = {{"fc", T::Fix, {"pc"}, 0.0, true}, {"fa", T::Fix, {"pa"}, 0.0, true}, {"fb", T::Fix, {"pb"}, 0.0, true}};
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 0);
        CHECK(r.freePoints.empty());
    }
    Sketch axis = twoArcs();
    axis.constraints = {{"fc", T::Fix, {"pc"}, 0.0, true},
                        {"rr", T::Radius, {"r1"}, 10.0, true},
                        {"oa", T::PointOnLine, {"pa", "@axisU"}, 0.0, true},
                        {"ob", T::PointOnLine, {"pb", "@axisU"}, 0.0, true}};
    const SolveResult r = solve(axis);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 0);
    CHECK(r.redundant.empty());
    // One less: one degree of freedom.
    Sketch half = axis;
    half.constraints.pop_back();
    const SolveResult h = solve(half);
    REQUIRE(h.status == SolveStatus::Solved);
    CHECK(h.dof == 1);
    // The internal group draws no user row along: a second radius on the other arc repeats the first and is named.
    Sketch twice = axis;
    twice.constraints.push_back({"rr2", T::Radius, {"r2"}, 10.0, true});
    const SolveResult t = solve(twice);
    CHECK(t.status == SolveStatus::Redundant);
    CHECK((contains(t.redundant, "rr2") || contains(t.redundant, "rr")));
}

// ------------------------------------------------------------------- what is free of arcs, ellipses and elliptical arcs (the palette)

namespace {

// The kinds of the facts, in the order of the report, as one text: "position rotation radius arcLength".
std::string kindsOf(const FreedomReport& f) {
    std::string out;
    for (const FreedomFact& fact : f.facts) out += (out.empty() ? "" : " ") + fact.kind;
    return out;
}

const FreedomFact* factOf(const FreedomReport& f, const std::string& kind) {
    for (const FreedomFact& fact : f.facts)
        if (fact.kind == kind) return &fact;
    return nullptr;
}

// An arc of 20 mm radius round (0, 0) from 0 to 90 degrees, a little off (as a hand would leave it).
Sketch looseArc() {
    Sketch s;
    s.points = {{"c", 0.3, -0.2}, onCircle("s", 0.3, -0.2, 20, 2), onCircle("e", 0.3, -0.2, 20, 91)};
    s.arcs = {{"r", "c", "s", "e", 20}};
    return s;
}

// An ellipse with the radii 20 and 10 along u, a little off.
Sketch looseEllipse() {
    Sketch s;
    s.points = {{"ec", 0.3, -0.2}, {"em", 20.2, 0.5}, {"en", 0.1, 10.2}};
    s.ellipses = {{"e", "ec", "em", "en"}};
    return s;
}

// Adds the constraint, solves, and checks that the analysis counts as many free motions as planegcs has degrees of freedom; returns the report.
FreedomReport analyseStep(Sketch& s, const Constraint& c) {
    s.constraints.push_back(c);
    const SolveResult r = solve(s);
    INFO("after " << c.id);
    REQUIRE(r.status == SolveStatus::Solved);
    const FreedomReport f = analyseFreedom(r.geometry);
    CHECK(f.analysed);
    CHECK(f.freeMotions == r.dof);
    s.points = r.geometry.points;
    return f;
}

} // namespace

TEST_CASE("freedom of an arc: as many free motions as degrees of freedom at every step, and the facts say what is missing") {
    Sketch s = looseArc();
    {
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        const FreedomReport f = analyseFreedom(r.geometry);
        CHECK(f.analysed);
        CHECK(f.freeMotions == r.dof);
        CHECK(r.dof == 5);
        // The arc can be moved and turned; its radius and its extent along the circle are free. Its start and end are no points of their own.
        CHECK(kindsOf(f) == "position rotation radius arcLength");
        CHECK(factOf(f, "position")->moves == 2);
        for (const FreedomFact& fact : f.facts) {
            CHECK(fact.shape == "arc");
            CHECK(fact.elements == std::vector<std::string>{"r"});
        }
    }
    CHECK(kindsOf(analyseStep(s, {"org", T::Coincident, {"c", "@origin"}, 0.0, true})) == "rotation radius arcLength");
    // A line from the centre to the start, held horizontal: the turn is gone. The line's length is the arc's radius, so the one freedom
    // is told twice, once for each element.
    s.lines = {{"m", "c", "s", true}};
    CHECK(kindsOf(analyseStep(s, {"hor", T::Horizontal, {"m"}, 0.0, true})) == "length radius arcLength");
    CHECK(kindsOf(analyseStep(s, {"rad", T::Radius, {"r"}, 20.0, true})) == "arcLength");
    const FreedomReport done = analyseStep(s, {"len", T::ArcLength, {"r"}, 31.4, true});
    CHECK(done.facts.empty());
    CHECK(done.freeMotions == 0);
}

TEST_CASE("freedom of an arc: a dimensioned length or radius is never told as free, the other one is") {
    // The centre held, the start held on the u axis: the radius and the opening are free.
    const auto fresh = [] {
        Sketch s = looseArc();
        s.constraints = {{"org", T::Coincident, {"c", "@origin"}, 0.0, true}, {"on", T::PointOnLine, {"s", "@axisU"}, 0.0, true}};
        return s;
    };
    {
        Sketch s = fresh();
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        const FreedomReport f = analyseFreedom(r.geometry);
        CHECK(f.analysed);
        CHECK(f.freeMotions == r.dof);
        CHECK(r.dof == 2);
        CHECK(kindsOf(f) == "radius arcLength");
    }
    {
        // The length dimensioned: one freedom is left that changes the radius and the opening together and keeps the length. It is told
        // as the radius, which the user can still fix, and the dimensioned length is not listed.
        Sketch s = fresh();
        const FreedomReport f = analyseStep(s, {"len", T::ArcLength, {"r"}, 31.4, true});
        CHECK(f.freeMotions == 1);
        CHECK(kindsOf(f) == "radius");
        // The same with another length and a different arc: the rule does not depend on the numbers.
        Sketch t = fresh();
        t.constraints.push_back({"len", T::ArcLength, {"r"}, 12.0, true});
        const SolveResult r = solve(t);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(kindsOf(analyseFreedom(r.geometry)) == "radius");
    }
    {
        // The radius dimensioned: the opening is what is left, told as the length (never as the place of the arc).
        Sketch s = fresh();
        const FreedomReport f = analyseStep(s, {"rad", T::Radius, {"r"}, 20.0, true});
        CHECK(f.freeMotions == 1);
        CHECK(kindsOf(f) == "arcLength");
        const FreedomReport done = analyseStep(s, {"len", T::ArcLength, {"r"}, 31.4, true});
        CHECK(done.facts.empty());
        CHECK(done.freeMotions == 0);
    }
    {
        // The diameter fixes the radius like the radius does.
        Sketch s = fresh();
        CHECK(kindsOf(analyseStep(s, {"dia", T::Diameter, {"r"}, 40.0, true})) == "arcLength");
    }
}

TEST_CASE("freedom of an arc: the centre of a connected shape is a point of its own, an arc that only turns about its centre slides") {
    Sketch s = looseArc();
    // A fixed line from the origin to (50, 0); the centre of the arc on its end.
    s.points.push_back({"o", 0, 0});
    s.points.push_back({"q", 50, 0});
    s.lines = {{"ax", "o", "q"}};
    s.constraints = {{"fx", T::Fix, {"ax"}, 0.0, true}, {"on", T::Coincident, {"c", "q"}, 0.0, true}, {"rad", T::Radius, {"r"}, 20.0, true},
                     {"len", T::ArcLength, {"r"}, 31.4, true}};
    SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    FreedomReport f = analyseFreedom(r.geometry);
    CHECK(f.analysed);
    CHECK(f.freeMotions == r.dof);
    CHECK(r.dof == 1);
    // Only the arc's place on the circle round the held centre is free: it turns against the rest, with its extent unchanged.
    CHECK(kindsOf(f) == "slide");
    CHECK(factOf(f, "slide")->elements == std::vector<std::string>{"r"});

    // With the start of the arc on the end of the line instead of its centre, the centre swings round the held start: the arc turns about
    // its start, a freedom the shape has against the held line.
    s.constraints.erase(s.constraints.begin() + 1);
    s.constraints.push_back({"on2", T::Coincident, {"s", "q"}, 0.0, true});
    r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    f = analyseFreedom(r.geometry);
    CHECK(f.analysed);
    CHECK(f.freeMotions == r.dof);
    CHECK(r.dof == 1);
    CHECK(f.facts.size() > 0);
}

TEST_CASE("freedom of a slot (two lines, two arcs, four tangents, equal caps): analysed, as many free motions as degrees of freedom") {
    Sketch s;
    s.points = {{"ca", 0, 0}, {"cb", 40.2, 0.3}, {"a1", 0, 5}, {"a2", 0, -5}, {"b1", 40, -5}, {"b2", 40.3, 5.2}};
    s.lines = {{"top", "a1", "b2"}, {"bottom", "a2", "b1"}};
    s.arcs = {{"left", "ca", "a1", "a2", 5}, {"right", "cb", "b1", "b2", 5}};
    s.constraints = {{"t1", T::Tangent, {"top", "left"}, 0.0, true}, {"t2", T::Tangent, {"bottom", "left"}, 0.0, true},
                     {"t3", T::Tangent, {"top", "right"}, 0.0, true}, {"t4", T::Tangent, {"bottom", "right"}, 0.0, true},
                     {"eq", T::EqualArc, {"left", "right"}, 0.0, true}};
    SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    FreedomReport f = analyseFreedom(r.geometry);
    CHECK(f.analysed);
    CHECK(f.freeMotions == r.dof);
    CHECK(f.facts.size() > 0);
    for (const FreedomFact& fact : f.facts) CHECK(fact.shape == "shape");
    // Dimensioned and fixed, nothing is left.
    s.constraints.push_back({"fx", T::Fix, {"ca"}, 0.0, true});
    s.constraints.push_back({"hz", T::Horizontal, {"top"}, 0.0, true});
    s.constraints.push_back({"rad", T::Radius, {"left"}, 5.0, true});
    s.constraints.push_back({"len", T::Distance, {"top"}, 40.0, true});
    r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    f = analyseFreedom(r.geometry);
    CHECK(f.analysed);
    CHECK(f.freeMotions == r.dof);
    CHECK(r.dof == 0);
    CHECK(f.facts.empty());
}

TEST_CASE("freedom: curves tangent at a shared end point count like the solver (the distance form has a double root there)") {
    // Two arcs that meet at "j" and a line that leaves "j2" of the second arc: each tangent constraint is one row, joint or not.
    Sketch s;
    s.points = {{"c1", 0, 0}, {"a", 10, 0.1}, {"j", 0.2, 10}, {"c2", 20, 10}, {"k", 30.1, 10}, {"q", 30, 40}};
    s.arcs = {{"one", "c1", "a", "j", 10}, {"two", "c2", "j", "k", 20}};
    s.lines = {{"out", "k", "q"}};
    s.constraints = {{"t1", T::Tangent, {"one", "two"}, 0.0, true}, {"t2", T::Tangent, {"two", "out"}, 0.0, true}};
    SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    FreedomReport f = analyseFreedom(r.geometry);
    CHECK(f.analysed);
    CHECK(f.freeMotions == r.dof);
    // 12 coordinates, one row per arc to keep it an arc, one per tangent constraint.
    CHECK(r.dof == 8);
}

TEST_CASE("freedom of an ellipse: as many free motions as degrees of freedom at every step, and the facts name the two radii") {
    Sketch s = looseEllipse();
    {
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        const FreedomReport f = analyseFreedom(r.geometry);
        CHECK(f.analysed);
        CHECK(f.freeMotions == r.dof);
        CHECK(r.dof == 5);
        CHECK(kindsOf(f) == "position rotation majorRadius minorRadius");
        for (const FreedomFact& fact : f.facts) {
            CHECK(fact.shape == "ellipse");
            CHECK(fact.elements == std::vector<std::string>{"e"});
        }
    }
    CHECK(kindsOf(analyseStep(s, {"org", T::Coincident, {"ec", "@origin"}, 0.0, true})) == "rotation majorRadius minorRadius");
    CHECK(kindsOf(analyseStep(s, {"maj", T::MajorRadius, {"e"}, 20.0, true})) == "rotation minorRadius");
    CHECK(kindsOf(analyseStep(s, {"min", T::MinorRadius, {"e"}, 10.0, true})) == "rotation");
    // A line along the major axis, held horizontal: the ellipse no longer turns.
    s.lines = {{"m", "ec", "em", true}};
    const FreedomReport done = analyseStep(s, {"hor", T::Horizontal, {"m"}, 0.0, true});
    CHECK(done.facts.empty());
    CHECK(done.freeMotions == 0);
}

TEST_CASE("freedom of an ellipse: its major axis that turns against the rest is a direction of the ellipse") {
    Sketch s = looseEllipse();
    s.points.push_back({"o", 0, 0});
    s.points.push_back({"q", 50, 0});
    s.lines = {{"ax", "o", "q"}};
    s.constraints = {{"fx", T::Fix, {"ax"}, 0.0, true}, {"on", T::Coincident, {"ec", "q"}, 0.0, true}, {"maj", T::MajorRadius, {"e"}, 20.0, true},
                    {"min", T::MinorRadius, {"e"}, 10.0, true}};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    const FreedomReport f = analyseFreedom(r.geometry);
    CHECK(f.analysed);
    CHECK(f.freeMotions == r.dof);
    CHECK(r.dof == 1);
    CHECK(kindsOf(f) == "direction");
    CHECK(factOf(f, "direction")->elements == std::vector<std::string>{"e"});
}

TEST_CASE("freedom of an elliptical arc: the radii, the extent and the place on its ellipse are told apart") {
    Sketch s = ellipseArc("u", 0, 0, 30, 150, 0.2);
    {
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        const FreedomReport f = analyseFreedom(r.geometry);
        CHECK(f.analysed);
        CHECK(f.freeMotions == r.dof);
        CHECK(r.dof == 7);
        CHECK(kindsOf(f) == "position rotation majorRadius minorRadius arcLength slide");
        for (const FreedomFact& fact : f.facts) CHECK(fact.elements == std::vector<std::string>{"u"});
    }
    CHECK(kindsOf(analyseStep(s, {"org", T::Coincident, {"uc", "@origin"}, 0.0, true})) == "rotation majorRadius minorRadius arcLength slide");
    CHECK(kindsOf(analyseStep(s, {"maj", T::MajorRadius, {"u"}, 20.0, true})) == "rotation minorRadius arcLength slide");
    CHECK(kindsOf(analyseStep(s, {"min", T::MinorRadius, {"u"}, 10.0, true})) == "rotation arcLength slide");
    // The start held where it is: the free motions are still counted as planegcs counts them (what they are called is left to the facts above).
    analyseStep(s, {"fs", T::Fix, {"us"}, 0.0, true});
}

TEST_CASE("freedom: a sketch with a spline, a conic or a text is still not analysed") {
    Sketch s = looseArc();
    s.points.push_back({"k0", 0, 0});
    s.points.push_back({"k1", 10, 12});
    s.points.push_back({"k2", 20, 0});
    s.conics = {{"k", "k0", "k1", "k2", 0.4}};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    const FreedomReport f = analyseFreedom(r.geometry);
    CHECK_FALSE(f.analysed);
    CHECK(f.facts.empty());
}
