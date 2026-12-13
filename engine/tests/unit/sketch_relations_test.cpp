// Mirrors and patterns in the sketch solver: copies follow their sources through equations, never
// through constraints of their own; the row selection leaves no redundancy among these equations.
#include "generated/protocol.hpp"
#include "sketch/sketch_check.hpp"
#include "sketch/sketch_freedom.hpp"
#include "sketch/sketch_relations.hpp"
#include "sketch/sketch_solver.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <cstring>
#include <map>
#include <numbers>
#include <string>

using namespace hc::sketch;
using T = ConstraintType;

namespace {

constexpr double kExact = 1e-10;

Constraint mirror(const std::string& id, const std::string& source, const std::string& copy, const std::string& axis) {
    return {id, T::SymmetricCurves, {source, copy, axis}, 0.0, true};
}

bool contains(const std::vector<std::string>& v, const std::string& id) { return std::find(v.begin(), v.end(), id) != v.end(); }

double maxResidual(const SolveResult& r) { return checkConstraints(r.geometry).maxResidual; }

// A slot (two lines, two half circles) left of a vertical axis at x = 30, optionally with a centre line between the arc centres;
// constraints hold source and axis fully (DOF 0). The copy (right of the axis) is started off its mirror position.
Sketch slot(bool centreLine, bool mirrored) {
    Sketch s;
    s.points = {{"c1", 0, 0}, {"c2", 20, 0}, {"t1", 0, 5}, {"t2", 20, 5}, {"b1", 0, -5}, {"b2", 20, -5}, {"x1", 30, -20}, {"x2", 30, 20}};
    s.lines = {{"top", "t1", "t2"}, {"bottom", "b1", "b2"}, {"axis", "x1", "x2", true}};
    s.arcs = {{"right", "c2", "b2", "t2", 5.0}, {"left", "c1", "t1", "b1", 5.0}};
    if (centreLine) s.lines.push_back({"mid", "c1", "c2", true});
    s.constraints = {{"fix", T::Fix, {"c1"}, 0.0, true},
                     {"h", T::Horizontal, {"top"}, 0.0, true},
                     {"len", T::Distance, {"top"}, 20.0, true},
                     {"rad", T::Radius, {"right"}, 5.0, true},
                     {"tr", T::Tangent, {"top", "right"}, 0.0, true},
                     {"tl", T::Tangent, {"top", "left"}, 0.0, true},
                     {"br", T::Tangent, {"bottom", "right"}, 0.0, true},
                     {"bl", T::Tangent, {"bottom", "left"}, 0.0, true},
                     {"er", T::EqualRadius, {"right", "left"}, 0.0, true},
                     {"v", T::Vertical, {"axis"}, 0.0, true},
                     {"ax", T::DistanceX, {"c1", "x1"}, 30.0, true},
                     {"ay1", T::DistanceY, {"c1", "x1"}, -20.0, true},
                     {"ay2", T::Distance, {"axis"}, 40.0, true}};
    if (!mirrored) return s;
    // The copy, a little off the mirror image (x' = 60 - x).
    s.points.insert(s.points.end(), {{"C1", 60.4, 0.3}, {"C2", 39.7, -0.2}, {"T1", 60.2, 5.3}, {"T2", 40.3, 4.8}, {"B1", 59.8, -5.2}, {"B2", 40.1, -4.7}});
    s.lines.push_back({"Top", "T1", "T2"});
    s.lines.push_back({"Bottom", "B1", "B2"});
    // Mirrored arcs run the other way: the copy of "right" runs from the image of t2 to the image of b2.
    s.arcs.push_back({"Right", "C2", "T2", "B2", 5.0});
    s.arcs.push_back({"Left", "C1", "B1", "T1", 5.0});
    s.constraints.push_back(mirror("m1", "top", "Top", "axis"));
    s.constraints.push_back(mirror("m2", "bottom", "Bottom", "axis"));
    s.constraints.push_back(mirror("m3", "right", "Right", "axis"));
    s.constraints.push_back(mirror("m4", "left", "Left", "axis"));
    if (centreLine) {
        s.lines.push_back({"Mid", "C1", "C2", true});
        s.constraints.push_back(mirror("m5", "mid", "Mid", "axis"));
    }
    return s;
}

} // namespace

TEST_CASE("relations: a mirrored slot with its centre line solves exactly, without redundancy") {
    for (const bool centreLine : {false, true}) {
        CAPTURE(centreLine);
        const SolveResult source = solve(slot(centreLine, false));
        REQUIRE(source.status == SolveStatus::Solved);
        const SolveResult r = solve(slot(centreLine, true));
        MESSAGE("centre line " << centreLine << ": status " << std::string(nameOf(r.status)) << ", dof " << r.dof << " (source alone " << source.dof
                               << "), relation redundant " << r.relationRedundant.size() << ", residual " << maxResidual(r) << " mm");
        CHECK(r.status == SolveStatus::Solved);
        CHECK(r.redundant.empty());
        CHECK(r.partiallyRedundant.empty());
        CHECK(r.dof == source.dof);  // the copy adds no freedom
        CHECK(maxResidual(r) < kExact);
        CHECK(r.relationRedundant.empty());  // the row selection leaves no redundancy among the relations
        const Point* c1 = r.geometry.point("C1");
        CHECK(std::abs(c1->x - 60.0) < kExact);
        CHECK(std::abs(c1->y) < kExact);
    }
}

TEST_CASE("relations: a user constraint that repeats a mirror is still reported as redundant") {
    Sketch s = slot(true, true);
    s.constraints.push_back({"same", T::EqualRadius, {"right", "Right"}, 0.0, true});
    const SolveResult r = solve(s);
    MESSAGE("redundant: " << r.redundant.size() << (r.redundant.empty() ? "" : " first " + r.redundant.front()));
    CHECK(r.status == SolveStatus::Redundant);
    CHECK(contains(r.redundant, "same"));
}

namespace {

double distance(const Sketch& s, const std::string& id, double x, double y) {
    const Point* p = s.point(id);
    return std::hypot(p->x - x, p->y - y);
}

// x, y turned by deg about the origin.
std::pair<double, double> turned(double x, double y, double deg) {
    const double a = deg * std::numbers::pi / 180.0;
    return {std::cos(a) * x - std::sin(a) * y, std::sin(a) * x + std::cos(a) * y};
}

} // namespace

TEST_CASE("relations: a mirrored chain line - arc - line follows its source exactly, without redundancy") {
    Sketch s;
    // Source: l1 from a (near the axis) to b, the arc r about m from b to e, l2 from e to f.
    s.points = {{"a", 0.4, 0}, {"b", 10, 0}, {"m", 10, 5}, {"e", 15, 5}, {"f", 15, 15},
                // Copy, displaced from the image (x' = -x).
                {"B", -10.3, 0.2}, {"M", -9.8, 5.1}, {"E", -15.2, 4.9}, {"F", -14.7, 15.3}};
    s.lines = {{"l1", "a", "b"}, {"l2", "e", "f"}, {"L1", "a", "B"}, {"L2", "E", "F"}};
    s.arcs = {{"r", "m", "b", "e", 5}, {"R", "M", "E", "B", 5}};
    s.constraints = {mirror("m1", "l1", "L1", "@axisV"), mirror("m2", "r", "R", "@axisV"), mirror("m3", "l2", "L2", "@axisV")};
    Sketch source = s;
    source.points.resize(5);
    source.lines.resize(2);
    source.arcs.resize(1);
    source.constraints.clear();
    const SolveResult alone = solve(source);
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.redundant.empty());
    CHECK(r.partiallyRedundant.empty());
    CHECK(r.dof == alone.dof - 1);  // a, shared by source and copy, lies on the axis
    CHECK(maxResidual(r) < kExact);
    const Sketch& g = r.geometry;
    CHECK(std::abs(g.point("a")->x) < kExact);
    for (const auto& [copy, original] : std::vector<std::pair<std::string, std::string>>{{"B", "b"}, {"M", "m"}, {"E", "e"}, {"F", "f"}}) {
        CAPTURE(copy);
        CHECK(distance(g, copy, -g.point(original)->x, g.point(original)->y) < kExact);
    }
    CHECK(std::abs(g.arcs[1].radius - g.arcs[0].radius) < kExact);
}

TEST_CASE("relations: dragging a mirrored source moves the copy along, every step exact") {
    Sketch s = slot(false, true);
    // Free the source so it can be dragged: drop the fixing of c1.
    s.constraints.erase(std::remove_if(s.constraints.begin(), s.constraints.end(), [](const Constraint& c) { return c.id == "fix"; }), s.constraints.end());
    const SolveResult solved = solve(s);
    REQUIRE(solved.status == SolveStatus::Solved);
    SolveOptions o;
    o.drag = {{"c1", -3.0, 4.0}};
    const SolveResult r = solve(solved.geometry, o);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.drag->complete);
    CHECK(maxResidual(r) < kExact);
    const Sketch& g = r.geometry;
    const double axis = g.point("x1")->x;
    for (const auto& [copy, original] : std::vector<std::pair<std::string, std::string>>{{"C1", "c1"}, {"C2", "c2"}, {"T1", "t1"}, {"B2", "b2"}}) {
        CAPTURE(copy);
        CHECK(distance(g, copy, 2.0 * axis - g.point(original)->x, g.point(original)->y) < kExact);
    }
}

TEST_CASE("relations: a circular pattern of 6 circles about the origin") {
    Sketch s;
    s.points = {{"c", 20, 0}};
    s.circles = {{"k", "c", 3}};
    Pattern p;
    p.id = "ring";
    p.kind = PatternKind::Circular;
    p.sources = {"k"};
    p.count1 = 6;
    p.center = kOrigin;
    p.angle = 2.0 * std::numbers::pi;
    for (int i = 1; i < 6; ++i) {
        const auto [x, y] = turned(20, 0, 60.0 * i);
        s.points.push_back({"c" + std::to_string(i), x + 0.3, y - 0.2});
        s.circles.push_back({"k" + std::to_string(i), "c" + std::to_string(i), 2.5 + 0.1 * i});
        p.instances.push_back({{i}, {"k" + std::to_string(i)}, false});
    }
    s.patterns = {p};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 3);  // the source circle only
    CHECK(maxResidual(r) < kExact);
    const Sketch& g = r.geometry;
    for (int i = 1; i < 6; ++i) {
        CAPTURE(i);
        const auto [x, y] = turned(g.point("c")->x, g.point("c")->y, 60.0 * i);
        CHECK(distance(g, "c" + std::to_string(i), x, y) < kExact);
        CHECK(std::abs(g.circles[static_cast<std::size_t>(i)].radius - g.circles[0].radius) < kExact);
    }
}

TEST_CASE("relations: a rectangular 3 x 2 pattern of a rectangle; a suppressed instance has no copy") {
    for (const bool suppress : {false, true}) {
        CAPTURE(suppress);
        Sketch s;
        const auto rectangle = [&s](const std::string& n, double x, double y) {
            s.points.insert(s.points.end(), {{n + "a", x, y}, {n + "b", x + 10, y + 0.2}, {n + "c", x + 10.3, y + 6}, {n + "d", x - 0.1, y + 6.2}});
            s.lines.insert(s.lines.end(), {{n + "1", n + "a", n + "b"}, {n + "2", n + "b", n + "c"}, {n + "3", n + "c", n + "d"}, {n + "4", n + "d", n + "a"}});
        };
        rectangle("s", 0, 0);
        s.constraints = {{"h", T::Horizontal, {"s1"}, 0.0, true}, {"v", T::Vertical, {"s2"}, 0.0, true}, {"h2", T::Horizontal, {"s3"}, 0.0, true},
                         {"v2", T::Vertical, {"s4"}, 0.0, true}};
        Pattern p;
        p.id = "grid";
        p.kind = PatternKind::Rectangular;
        p.sources = {"s1", "s2", "s3", "s4"};
        p.count1 = 3;
        p.count2 = 2;
        p.direction1 = 0.0;
        p.spacing1 = 15.0;
        p.direction2 = std::numbers::pi / 2.0;
        p.spacing2 = 12.0;
        for (int j = 0; j < 2; ++j)
            for (int i = 0; i < 3; ++i) {
                if (i == 0 && j == 0) continue;
                const std::string n = "q" + std::to_string(i) + std::to_string(j);
                if (suppress && i == 1 && j == 1) {
                    p.instances.push_back({{i, j}, {}, true});
                    continue;
                }
                rectangle(n, 15.0 * i + 0.4, 12.0 * j - 0.3);
                p.instances.push_back({{i, j}, {n + "1", n + "2", n + "3", n + "4"}, false});
            }
        s.patterns = {p};
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 4);  // the source rectangle: position and size
        CHECK(maxResidual(r) < kExact);
        const Sketch& g = r.geometry;
        for (const PatternInstance& inst : p.instances) {
            if (inst.suppressed) continue;
            const std::string n = "q" + std::to_string(inst.index[0]) + std::to_string(inst.index[1]);
            for (const char* corner : {"a", "b", "c", "d"}) {
                CAPTURE(n + corner);
                const Point* src = g.point(std::string("s") + corner);
                CHECK(distance(g, n + corner, src->x + 15.0 * static_cast<double>(inst.index[0]), src->y + 12.0 * static_cast<double>(inst.index[1])) < kExact);
            }
        }
    }
}

TEST_CASE("relations: a pattern needs an instance for every position") {
    Sketch s;
    s.points = {{"c", 20, 0}, {"c1", 0, 20}};
    s.circles = {{"k", "c", 3}, {"k1", "c1", 3}};
    Pattern p;
    p.id = "ring";
    p.kind = PatternKind::Circular;
    p.sources = {"k"};
    p.count1 = 4;
    p.center = kOrigin;
    p.angle = 2.0 * std::numbers::pi;
    p.instances = {{{1}, {"k1"}, false}};
    s.patterns = {p};
    CHECK_THROWS_WITH_AS(solve(s), doctest::Contains("instances for 3 positions"), SketchError);
}

TEST_CASE("relations: a text turns with a circular pattern; a text is never mirrored") {
    Sketch s;
    s.points = {{"A", 20, 0}, {"D", 30, 0}, {"A1", 0.2, 19.8}, {"D1", 0.5, 30.2}};
    Text t;
    t.id = "t";
    t.anchor = "A";
    t.direction = "D";
    t.advance = 10.0;
    Text t1 = t;
    t1.id = "t1";
    t1.anchor = "A1";
    t1.direction = "D1";
    s.texts = {t, t1};
    Pattern p;
    p.id = "turn";
    p.kind = PatternKind::Circular;
    p.sources = {"t"};
    p.count1 = 4;
    p.center = kOrigin;
    p.angle = 2.0 * std::numbers::pi;
    p.instances = {{{1}, {"t1"}, false}, {{2}, {}, true}, {{3}, {}, true}};
    s.patterns = {p};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 3);
    CHECK(maxResidual(r) < kExact);
    const auto [ax, ay] = turned(r.geometry.point("A")->x, r.geometry.point("A")->y, 90.0);
    const auto [dx, dy] = turned(r.geometry.point("D")->x, r.geometry.point("D")->y, 90.0);
    CHECK(distance(r.geometry, "A1", ax, ay) < kExact);
    CHECK(distance(r.geometry, "D1", dx, dy) < kExact);

    Sketch m = s;
    m.patterns.clear();
    m.points.push_back({"x1", -5, -5});
    m.points.push_back({"x2", -5, 5});
    m.lines = {{"axis", "x1", "x2", true}};
    m.constraints = {mirror("mt", "t", "t1", "axis")};
    CHECK_THROWS_WITH_AS(solve(m), doctest::Contains("text"), SketchError);
}

TEST_CASE("relations: mirrored ellipse and spline follow their sources") {
    Sketch s;
    // en: a quarter turn counter-clockwise from em at the minor radius 4.
    const double ux = 8.0 / std::hypot(8.0, 4.0), uy = 4.0 / std::hypot(8.0, 4.0);
    s.points = {{"ec", 10, 5}, {"em", 18, 9}, {"en", 10 - 4.0 * uy, 5 + 4.0 * ux}, {"q0", 5, 20}, {"q1", 10, 30}, {"q2", 20, 25}, {"q3", 25, 35},
                {"EC", -10.2, 5.1}, {"EM", -17.8, 9.3}, {"EN", -8, 9}, {"Q0", -5.1, 20}, {"Q1", -10, 30.2}, {"Q2", -19.7, 25}, {"Q3", -25, 34.9}};
    s.ellipses = {{"e", "ec", "em", "en"}, {"E", "EC", "EM", "EN"}};
    Spline sp;
    sp.id = "n";
    sp.degree = 3;
    sp.poles = {"q0", "q1", "q2", "q3"};
    sp.knots = {0, 1};
    sp.mults = {4, 4};
    Spline cp = sp;
    cp.id = "N";
    cp.poles = {"Q0", "Q1", "Q2", "Q3"};
    s.splines = {sp, cp};
    s.constraints = {mirror("me", "e", "E", "@axisV"), mirror("mn", "n", "N", "@axisV")};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(maxResidual(r) < kExact);
    const Sketch& g = r.geometry;
    for (const auto& [copy, original] : std::vector<std::pair<std::string, std::string>>{{"EC", "ec"}, {"EM", "em"}, {"Q0", "q0"}, {"Q1", "q1"}, {"Q2", "q2"}, {"Q3", "q3"}}) {
        CAPTURE(copy);
        CHECK(distance(g, copy, -g.point(original)->x, g.point(original)->y) < kExact);
    }
    // The mirror turns the ellipse around: the minor end of the copy is the image of the other end of the source minor axis.
    const Point* ec = g.point("ec");
    const Point* en = g.point("en");
    CHECK(distance(g, "EN", -(2.0 * ec->x - en->x), 2.0 * ec->y - en->y) < kExact);
}

TEST_CASE("relations: the freedom analysis follows copies through their equations") {
    Sketch s;
    s.points = {{"a", 3, 1}, {"b", 10, 4}, {"A", -3.2, 1.1}, {"B", -9.9, 4.2}};
    s.lines = {{"l", "a", "b"}, {"L", "A", "B"}};
    s.constraints = {mirror("m", "l", "L", "@axisV")};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 4);
    const FreedomReport f = analyseFreedom(r.geometry);
    CHECK(f.analysed);
    CHECK(f.freeMotions == 4);
}

TEST_CASE("relations: a 10 x 10 pattern of rectangles (measurement)") {
    Sketch s;
    const auto rectangle = [&s](const std::string& n, double x, double y) {
        s.points.insert(s.points.end(), {{n + "a", x, y}, {n + "b", x + 10, y}, {n + "c", x + 10, y + 6}, {n + "d", x, y + 6}});
        s.lines.insert(s.lines.end(), {{n + "1", n + "a", n + "b"}, {n + "2", n + "b", n + "c"}, {n + "3", n + "c", n + "d"}, {n + "4", n + "d", n + "a"}});
    };
    rectangle("s", 0, 0);
    s.constraints = {{"h", T::Horizontal, {"s1"}, 0.0, true}, {"v", T::Vertical, {"s2"}, 0.0, true}, {"h2", T::Horizontal, {"s3"}, 0.0, true},
                     {"v2", T::Vertical, {"s4"}, 0.0, true}};
    Pattern p;
    p.id = "grid";
    p.kind = PatternKind::Rectangular;
    p.sources = {"s1", "s2", "s3", "s4"};
    p.count1 = 10;
    p.count2 = 10;
    p.direction1 = 0.0;
    p.spacing1 = 15.0;
    p.direction2 = std::numbers::pi / 2.0;
    p.spacing2 = 12.0;
    for (int j = 0; j < 10; ++j)
        for (int i = 0; i < 10; ++i) {
            if (i == 0 && j == 0) continue;
            const std::string n = "q" + std::to_string(i) + "_" + std::to_string(j);
            rectangle(n, 15.0 * i + 0.2, 12.0 * j - 0.1);
            p.instances.push_back({{i, j}, {n + "1", n + "2", n + "3", n + "4"}, false});
        }
    s.patterns = {p};
    const SolveResult r = solve(s);
    MESSAGE("10 x 10 rectangles (792 pattern equations): " << std::string(nameOf(r.status)) << ", " << r.timeMs << " ms");
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 4);
    CHECK(maxResidual(r) < kExact);
}

TEST_CASE("relations: one copy of two different sources is refused before the row selection could drop one of them") {
    // Mirror: b is the image of a1 and of a2 about the same line. The rank test would keep the rows of b once and drop the
    // second pair as a repetition, although it says that a1 and a2 coincide.
    Sketch m;
    m.points = {{"a1", 0, 0}, {"a2", 0, 5}, {"b", 10, 0}, {"x1", 5, -10}, {"x2", 5, 10}};
    m.lines = {{"axis", "x1", "x2", true}};
    m.constraints = {{"v", T::Vertical, {"axis"}, 0.0, true}, mirror("s1", "a1", "b", "axis"), mirror("s2", "a2", "b", "axis")};
    const SolveResult r = solve(m);
    CHECK(r.status == SolveStatus::Failed);
    REQUIRE(r.unsupported);
    CHECK(r.unsupported->refs == std::vector<std::string>{"s1", "s2", "b", "a1", "a2"});
    CHECK(r.unsupported->message.find("two different points") != std::string::npos);
    CHECK(r.unsupported->message.find("\"axis\"") != std::string::npos);
    CHECK(r.geometry.point("b")->x == 10.0);
    // One mirror each, or the same source twice, stays fine.
    Sketch once = m;
    once.constraints.pop_back();
    CHECK(solve(once).status == SolveStatus::Solved);
    Sketch twice = once;
    twice.constraints.push_back(mirror("s3", "a1", "b", "axis"));
    CHECK_FALSE(solve(twice).unsupported);

    // Pattern: in one instance the copy point B belongs to the copy of l1 (image of b) and to the copy of l2 (image of c).
    Sketch p;
    p.points = {{"a", 0, 0}, {"b", 5, 0}, {"c", 6, 1}, {"d", 6, 6}, {"A", 20, 0}, {"B", 25, 0}, {"D", 26, 6}};
    p.lines = {{"l1", "a", "b"}, {"l2", "c", "d"}, {"L1", "A", "B"}, {"L2", "B", "D"}};
    Pattern grid;
    grid.id = "grid";
    grid.kind = PatternKind::Rectangular;
    grid.sources = {"l1", "l2"};
    grid.count1 = 2;
    grid.direction1 = 0.0;
    grid.spacing1 = 20.0;
    grid.instances = {{{1, 0}, {"L1", "L2"}, false}};
    p.patterns = {grid};
    const SolveResult q = solve(p);
    CHECK(q.status == SolveStatus::Failed);
    REQUIRE(q.unsupported);
    CHECK(q.unsupported->refs == std::vector<std::string>{"grid", "B", "b", "c"});
    INFO(q.unsupported->message);
    CHECK(q.unsupported->message.find("Pattern \"grid\" makes \"B\"") != std::string::npos);
    CHECK(q.unsupported->message.find("in one instance") != std::string::npos);
}

TEST_CASE("relations: a pattern with more than 500 places is refused before the solver runs") {
    Sketch s;
    s.points = {{"a", 0, 0}};
    Pattern p;
    p.id = "grid";
    p.kind = PatternKind::Rectangular;
    p.sources = {"a"};
    p.count1 = 26;
    p.count2 = 20;
    p.direction1 = 0.0;
    p.spacing1 = 10.0;
    p.direction2 = std::numbers::pi / 2.0;
    p.spacing2 = 10.0;
    s.patterns = {p};
    try {
        (void)solve(s);
        FAIL("not refused");
    } catch (const SketchLimitError& e) {
        CHECK(e.which() == "patternInstances");
        CHECK(e.actual() == 520.0);
        CHECK(e.allowed() == 500.0);
        CHECK(std::string(e.what()).find("Pattern \"grid\" has 520 places") != std::string::npos);
    }
    s.patterns[0].count2 = 1;
    s.patterns[0].kind = PatternKind::Circular;
    s.patterns[0].count1 = 501;
    CHECK_THROWS_AS((void)solve(s), SketchLimitError);
}

namespace {

// A rectangular pattern of one source with places places in one row, every place but the sources present; the instances name no
// copies, which the count of copied values never looks at (it comes from the sources).
Pattern rowPattern(const std::string& id, const std::string& source, int places) {
    Pattern p;
    p.id = id;
    p.kind = PatternKind::Rectangular;
    p.sources = {source};
    p.count1 = places;
    p.direction1 = 0.0;
    p.spacing1 = 10.0;
    for (int i = 1; i < places; ++i) p.instances.push_back({{i, 0}, {}, false});
    return p;
}

} // namespace

TEST_CASE("relations: at most maxPatternCopiedValues copied values per sketch, counted over every pattern of it") {
    // Rows of 500 places of a point copy 998 values each; the rest of the limit is filled with a shorter row of point copies.
    constexpr std::size_t kLimit = hc::protocol::kMaxPatternCopiedValues;
    constexpr std::size_t kRow = 998;
    const std::size_t rows = kLimit / kRow, rest = kLimit - rows * kRow;
    REQUIRE(rest % 2 == 0);
    Sketch s;
    std::vector<Pattern> full;
    for (std::size_t r = 0; r < rows; ++r) {
        const std::string id = "a" + std::to_string(r);
        s.points.push_back({id, 0, 10.0 * static_cast<double>(r)});
        full.push_back(rowPattern("m" + std::to_string(r), id, 500));
    }
    s.points.insert(s.points.end(), {{"b", 0, -10}, {"kc", 0, -20}});
    s.circles = {{"k", "kc", 2.0}};
    const int fits = static_cast<int>(1 + rest / 2);
    // Exactly the limit.
    s.patterns = full;
    s.patterns.push_back(rowPattern("last", "b", fits));
    CHECK(copiedValues(s) == kLimit);
    CHECK_NOTHROW(checkPatternValues(s));
    // One value more: one point copy less and one copy of a circle (3). The pattern at which the total passes the limit is named,
    // with what one place of it copies and that it may have only its place of the sources.
    s.patterns = full;
    s.patterns.push_back(rowPattern("last", "b", fits - 1));
    s.patterns.push_back(rowPattern("ring", "k", 2));
    CHECK(copiedValues(s) == kLimit + 1);
    try {
        checkPatternValues(s);
        FAIL("not refused");
    } catch (const SketchLimitError& e) {
        CHECK(e.which() == "patternValues");
        CHECK(e.actual() == static_cast<double>(kLimit + 1));
        CHECK(e.allowed() == static_cast<double>(kLimit));
        REQUIRE(e.limit().pattern);
        CHECK(*e.limit().pattern == "ring");
        CHECK(e.limit().perPlace == 3);
        CHECK(e.limit().maxPlaces == 1);
    }
    // The solver refuses it before anything else (the instances here name no copies).
    CHECK_THROWS_WITH_AS((void)solve(s), doctest::Contains("copy " + std::to_string(kLimit + 1) + " values"), SketchLimitError);
    // A row beyond what is left: it is named, with the places it may have next to the others (1 + rest / 2).
    s.patterns = full;
    s.patterns.push_back(rowPattern("last", "b", fits + 10));
    try {
        checkPatternValues(s);
        FAIL("not refused");
    } catch (const SketchLimitError& e) {
        CHECK(e.actual() == static_cast<double>(kLimit + 20));
        CHECK(*e.limit().pattern == "last");
        CHECK(e.limit().perPlace == 2);
        CHECK(e.limit().maxPlaces == fits);
    }
    // Suppressed places copy nothing.
    for (int i = 0; i < 10; ++i) s.patterns.back().instances[static_cast<std::size_t>(i)].suppressed = true;
    CHECK(copiedValues(s) == kLimit);
    CHECK_NOTHROW(checkPatternValues(s));
}

namespace {
Sketch measuredPattern(bool rectangle, int places, bool redundant);  // below, with the measurement series
} // namespace

// Not run by default: run with --no-skip --test-case="*500 places*".
TEST_CASE("relations: 400 places of a point with and without one redundant constraint, of a rectangle refused (measurement)" * doctest::skip()) {
    {
        // The lightest source: one point at 400 places (798 copied values, just within the limit).
        Sketch s;
        s.points = {{"a", 0, 0}};
        s.constraints = {{"fix", T::Fix, {"a"}, 0.0, true}};
        Pattern p;
        p.id = "dots";
        p.kind = PatternKind::Rectangular;
        p.sources = {"a"};
        p.count1 = 20;
        p.count2 = 20;
        p.direction1 = 0.0;
        p.spacing1 = 15.0;
        p.direction2 = std::numbers::pi / 2.0;
        p.spacing2 = 12.0;
        for (int j = 0; j < 20; ++j)
            for (int i = 0; i < 20; ++i) {
                if (i == 0 && j == 0) continue;
                const std::string n = "d" + std::to_string(i) + "_" + std::to_string(j);
                s.points.push_back({n, 15.0 * i + 0.2, 12.0 * j - 0.1});
                p.instances.push_back({{i, j}, {n}, false});
            }
        s.patterns = {p};
        const SolveResult clean = solve(s);
        REQUIRE(copiedValues(s) == 798);
        MESSAGE("20 x 20 points (798 copied values): " << std::string(nameOf(clean.status)) << ", " << clean.timeMs << " ms");
        CHECK(clean.status == SolveStatus::Solved);
        s.constraints.push_back({"again", T::DistanceX, {"a", "d1_0"}, 15.0, true});
        const SolveResult r = solve(s);
        MESSAGE("the same with one redundant constraint: " << std::string(nameOf(r.status)) << ", " << r.timeMs << " ms");
        CHECK(r.status == SolveStatus::Redundant);
    }
    // 500 places of a rectangle of four lines copy 499 x 8 = 3992 values: refused before the solver runs (they took about 10 s
    // to solve and 144 s with one redundant constraint before this limit).
    Sketch s = measuredPattern(true, 500, false);
    try {
        (void)solve(s);
        FAIL("not refused");
    } catch (const SketchLimitError& e) {
        CHECK(e.which() == "patternValues");
        CHECK(e.actual() == 3992.0);
    }
}

// --------------------------------------------------------------------------------------------- measurement series (not run by default)

namespace {

// A sketch with one source (a rectangle of four lines, or a circle with its radius) held fully, and a rectangular pattern of it with
// `places` places, ten per column. With `redundant` a constraint repeats on the last copy what the pattern fixes already.
Sketch measuredPattern(bool rectangle, int places, bool redundant) {
    Sketch s;
    const int columns = places / 10;
    Pattern p;
    p.id = "grid";
    p.kind = PatternKind::Rectangular;
    p.count1 = columns;
    p.count2 = 10;
    p.direction1 = 0.0;
    p.spacing1 = 15.0;
    p.direction2 = std::numbers::pi / 2.0;
    p.spacing2 = 12.0;
    const auto box = [&s](const std::string& n, double x, double y) {
        s.points.insert(s.points.end(), {{n + "a", x, y}, {n + "b", x + 10, y}, {n + "c", x + 10, y + 6}, {n + "d", x, y + 6}});
        s.lines.insert(s.lines.end(), {{n + "1", n + "a", n + "b"}, {n + "2", n + "b", n + "c"}, {n + "3", n + "c", n + "d"}, {n + "4", n + "d", n + "a"}});
    };
    const auto ring = [&s](const std::string& n, double x, double y) {
        s.points.push_back({n + "m", x, y});
        s.circles.push_back({n, n + "m", 4.0});
    };
    std::string last;
    if (rectangle) {
        box("s", 0, 0);
        s.constraints = {{"h", T::Horizontal, {"s1"}, 0.0, true}, {"v", T::Vertical, {"s2"}, 0.0, true},
                         {"h2", T::Horizontal, {"s3"}, 0.0, true}, {"v2", T::Vertical, {"s4"}, 0.0, true},
                         {"fix", T::Fix, {"sa"}, 0.0, true}, {"w", T::Distance, {"s1"}, 10.0, true}, {"hh", T::Distance, {"s2"}, 6.0, true}};
        p.sources = {"s1", "s2", "s3", "s4"};
    } else {
        ring("s", 0, 0);
        s.constraints = {{"fix", T::Fix, {"sm"}, 0.0, true}, {"r", T::Radius, {"s"}, 4.0, true}};
        p.sources = {"s"};
    }
    for (int j = 0; j < 10; ++j)
        for (int i = 0; i < columns; ++i) {
            if (i == 0 && j == 0) continue;
            const std::string n = "q" + std::to_string(i) + "_" + std::to_string(j);
            if (rectangle) {
                box(n, 15.0 * i + 0.2, 12.0 * j - 0.1);
                p.instances.push_back({{i, j}, {n + "1", n + "2", n + "3", n + "4"}, false});
                last = n + "1";
            } else {
                ring(n, 15.0 * i + 0.2, 12.0 * j - 0.1);
                p.instances.push_back({{i, j}, {n}, false});
                last = n;
            }
        }
    s.patterns = {p};
    if (redundant) s.constraints.push_back(rectangle ? Constraint{"again", T::Horizontal, {last}, 0.0, true} : Constraint{"again", T::Radius, {last}, 4.0, true});
    return s;
}

} // namespace

// Run with --no-skip --test-case="*measurement series*".
TEST_CASE("relations: pattern sizes with and without one redundant constraint (measurement series)" * doctest::skip()) {
    for (const bool rectangle : {true, false})
        for (const int places : {50, 100, 150, 200, 300}) {
            // Beyond protocol::kMaxPatternCopiedValues the solver refuses the pattern (150 rectangles: 1192 values, 300 circles: 897).
            if (copiedValues(measuredPattern(rectangle, places, false)) > static_cast<std::size_t>(hc::protocol::kMaxPatternCopiedValues)) continue;
            for (const bool redundant : {false, true}) {
                const Sketch s = measuredPattern(rectangle, places, redundant);
                const SolveResult r = solve(s);
                const std::string what = std::string(rectangle ? "rectangle" : "circle") + " " + std::to_string(places) + " places" + (redundant ? " + redundant" : "");
                MESSAGE(what << ": " << std::string(nameOf(r.status)) << ", " << r.timeMs << " ms, " << r.unknownCount << " unknowns, "
                             << r.parameterCount << " parameters");
                CHECK(r.status == (redundant ? SolveStatus::Redundant : SolveStatus::Solved));
                if (redundant) CHECK(contains(r.redundant, "again"));
            }
        }
}

// ------------------------------------------------------------------------------------------------ copies placed after the solve

namespace {

// A rectangle (four lines) as the source of a columns x rows pattern (spacing 15 and 12), the copies drawn a little off. With
// constraints the source is horizontal and vertical (dof 4: position and size), without it is free (dof 8).
Sketch rectanglePattern(int columns, int rows, bool constrained) {
    Sketch s;
    const auto rectangle = [&s](const std::string& n, double x, double y) {
        s.points.insert(s.points.end(), {{n + "a", x, y}, {n + "b", x + 10, y + 0.2}, {n + "c", x + 10.3, y + 6}, {n + "d", x - 0.1, y + 6.2}});
        s.lines.insert(s.lines.end(), {{n + "1", n + "a", n + "b"}, {n + "2", n + "b", n + "c"}, {n + "3", n + "c", n + "d"}, {n + "4", n + "d", n + "a"}});
    };
    rectangle("s", 0, 0);
    if (constrained)
        s.constraints = {{"h", T::Horizontal, {"s1"}, 0.0, true}, {"v", T::Vertical, {"s2"}, 0.0, true}, {"h2", T::Horizontal, {"s3"}, 0.0, true},
                         {"v2", T::Vertical, {"s4"}, 0.0, true}};
    Pattern p;
    p.id = "grid";
    p.kind = PatternKind::Rectangular;
    p.sources = {"s1", "s2", "s3", "s4"};
    p.count1 = columns;
    p.count2 = rows;
    p.direction1 = 0.0;
    p.spacing1 = 15.0;
    p.direction2 = std::numbers::pi / 2.0;
    p.spacing2 = 12.0;
    for (int j = 0; j < rows; ++j)
        for (int i = 0; i < columns; ++i) {
            if (i == 0 && j == 0) continue;
            const std::string n = "q" + std::to_string(i) + "_" + std::to_string(j);
            rectangle(n, 15.0 * i + 0.4, 12.0 * j - 0.3);
            p.instances.push_back({{i, j}, {n + "1", n + "2", n + "3", n + "4"}, false});
        }
    s.patterns = {p};
    return s;
}

// Every copy point of the pattern in `g` at its source point moved by the place's offset.
double copyDeviation(const Sketch& g) {
    double worst = 0.0;
    const Pattern& p = g.patterns[0];
    for (const PatternInstance& inst : p.instances) {
        if (inst.suppressed) continue;
        const std::string n = "q" + std::to_string(inst.index[0]) + "_" + std::to_string(inst.index[1]);
        for (const char* corner : {"a", "b", "c", "d"}) {
            const Point* src = g.point(std::string("s") + corner);
            const Point* copy = g.point(n + corner);
            worst = std::max(worst, std::hypot(copy->x - src->x - 15.0 * static_cast<double>(inst.index[0]),
                                               copy->y - src->y - 12.0 * static_cast<double>(inst.index[1])));
        }
    }
    return worst;
}

} // namespace

TEST_CASE("relations: copies nothing holds are placed after the solve, not solved (300 rectangles)") {
    const Sketch s = rectanglePattern(20, 15, true);
    REQUIRE(s.patterns[0].instances.size() == 299);
    const std::optional<DetachedCopies> d = detachCopies(s);
    REQUIRE(d);
    CHECK(d->places.size() == 299);
    CHECK(d->reduced.lines.size() == 4);
    CHECK(d->reduced.points.size() == 4);
    const SolveResult r = solve(s);
    MESSAGE("300 rectangles, copies placed after the solve: " << std::string(nameOf(r.status)) << ", " << r.timeMs << " ms (25 s while every copy was an unknown)");
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 4);
    CHECK(r.unknownCount == 8);  // the source rectangle only
    CHECK(maxResidual(r) < kExact);
    CHECK(copyDeviation(r.geometry) < kExact);
    CHECK(r.geometry.points.size() == s.points.size());
    // The source can still move and change size: so can every copy.
    const std::map<std::string, EntityState> states = entityStates(r.geometry, r);
    CHECK(states.at("s1") == EntityState::Under);
    CHECK(states.at("q19_143") == EntityState::Under);
    CHECK(r.freePoints.count("q19_14c") == 1);
    // Bit for bit the same again.
    const SolveResult again = solve(s);
    for (std::size_t i = 0; i < r.geometry.points.size(); ++i) {
        CHECK(std::memcmp(&r.geometry.points[i].x, &again.geometry.points[i].x, sizeof(double)) == 0);
        CHECK(std::memcmp(&r.geometry.points[i].y, &again.geometry.points[i].y, sizeof(double)) == 0);
    }
    // Fully determined source: every copy is full too.
    Sketch fixed = s;
    fixed.constraints.push_back({"fix", T::Fix, {"sa"}, 0.0, true});
    fixed.constraints.push_back({"w", T::Distance, {"s1"}, 10.0, true});
    fixed.constraints.push_back({"hgt", T::Distance, {"s2"}, 6.0, true});
    const SolveResult f = solve(fixed);
    REQUIRE(f.status == SolveStatus::Solved);
    CHECK(f.dof == 0);
    CHECK(entityStates(f.geometry, f).at("q19_143") == EntityState::Full);
    CHECK(copyDeviation(f.geometry) < kExact);
}

TEST_CASE("relations: a place whose copy a constraint names stays with the solver; a redundant one is still named") {
    Sketch s = rectanglePattern(4, 3, true);
    // A dimension on one copy line sizes the source through the pattern.
    s.constraints.push_back({"w", T::Distance, {"q2_11"}, 11.0, true});
    const std::optional<DetachedCopies> d = detachCopies(s);
    REQUIRE(d);
    CHECK(d->places.size() == 10);  // all but the place of q2_1
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 3);
    CHECK(r.unknownCount == 16);  // the source and the one copy that is held
    CHECK(maxResidual(r) < kExact);
    CHECK(copyDeviation(r.geometry) < kExact);
    const Point* a = r.geometry.point("sa");
    const Point* b = r.geometry.point("sb");
    CHECK(std::hypot(b->x - a->x, b->y - a->y) == doctest::Approx(11.0).epsilon(1e-9));
    // A horizontal on a copy whose source is horizontal already repeats the pattern: redundant, and named.
    s.constraints.push_back({"hq", T::Horizontal, {"q1_01"}, 0.0, true});
    const SolveResult red = solve(s);
    CHECK(red.status == SolveStatus::Redundant);
    CHECK((contains(red.redundant, "hq") || contains(red.redundant, "h")));
    // A conflict on the source is named; the geometry stays as sent, copies included.
    Sketch c = rectanglePattern(4, 3, true);
    // Opposite sides of a rectangle of horizontals and verticals with two different lengths.
    c.constraints.push_back({"w1", T::Distance, {"s1"}, 10.0, true});
    c.constraints.push_back({"w3", T::Distance, {"s3"}, 12.0, true});
    const SolveResult con = solve(c);
    CHECK(con.status == SolveStatus::Conflicting);
    CHECK((contains(con.conflicting, "w1") || contains(con.conflicting, "w3")));
    CHECK(con.geometry.point("q3_2c")->x == c.point("q3_2c")->x);
}

TEST_CASE("relations: dragging a copy pulls its source; dragging a copy with its source keeps that place with the solver") {
    Sketch s = rectanglePattern(5, 4, true);
    const SolveResult start = solve(s);
    REQUIRE(start.status == SolveStatus::Solved);
    const Point* c0 = start.geometry.point("q3_2c");
    SolveOptions drag;
    drag.drag = {{"q3_2c", c0->x + 4.0, c0->y + 3.0}};
    const SolveResult r = solve(start.geometry, drag);
    REQUIRE(r.status == SolveStatus::Solved);
    REQUIRE(r.drag);
    REQUIRE(r.drag->points.size() == 1);
    CHECK(r.drag->points[0].point == "q3_2c");
    CHECK(r.drag->points[0].moved);
    CHECK(r.drag->points[0].error < 1e-6);
    CHECK(maxResidual(r) < kExact);
    CHECK(copyDeviation(r.geometry) < kExact);
    // The source corner moved by the same amount.
    CHECK(r.geometry.point("sc")->x == doctest::Approx(start.geometry.point("sc")->x + 4.0).epsilon(1e-9));
    CHECK(r.geometry.point("sc")->y == doctest::Approx(start.geometry.point("sc")->y + 3.0).epsilon(1e-9));

    // The copy and its source pulled together, to places 1 mm apart from what the pattern allows: the pattern wins (it is an equation of
    // the solver again), each ends as near as it can.
    SolveOptions both;
    const Point* sc = start.geometry.point("sc");
    both.drag = {{"sc", sc->x + 2.0, sc->y}, {"q3_2c", c0->x + 3.0, c0->y}};
    const SolveResult t = solve(start.geometry, both);
    REQUIRE(t.status == SolveStatus::Solved);
    REQUIRE(t.drag);
    CHECK(t.drag->points.size() == 2);
    CHECK(maxResidual(t) < kExact);
    CHECK(copyDeviation(t.geometry) < kExact);
    CHECK(t.geometry.point("sc")->x > sc->x + 2.0 - 1e-6);
}

TEST_CASE("relations: a circular pattern about a free centre point: copies follow source and centre; their freedom too") {
    Sketch s;
    s.points = {{"m", 0, 0}, {"c", 20, 0}};
    s.circles = {{"k", "c", 3}};
    s.constraints = {{"r", T::Radius, {"k"}, 3.0, true}, {"d", T::Distance, {"m", "c"}, 20.0, true}};
    Pattern p;
    p.id = "ring";
    p.kind = PatternKind::Circular;
    p.sources = {"k"};
    p.count1 = 8;
    p.center = "m";
    p.angle = 2.0 * std::numbers::pi;
    for (int i = 1; i < 8; ++i) {
        const double a = std::numbers::pi / 4.0 * i;
        s.points.push_back({"c" + std::to_string(i), 20.0 * std::cos(a) + 0.2, 20.0 * std::sin(a) - 0.1});
        s.circles.push_back({"k" + std::to_string(i), "c" + std::to_string(i), 2.8});
        p.instances.push_back({{i}, {"k" + std::to_string(i)}, false});
    }
    s.patterns = {p};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 3);  // the centre anywhere (2) and the source around it (1)
    CHECK(maxResidual(r) < kExact);
    CHECK(r.unknownCount == 5);  // m, c and the source radius
    CHECK(r.freePoints.count("c5") == 1);
    CHECK(r.freeRadii.count("k5") == 0);
    CHECK(r.geometry.circles.back().radius == doctest::Approx(3.0).epsilon(1e-12));
    // Centre and source held: the copies are full.
    s.constraints = {{"r", T::Radius, {"k"}, 3.0, true}, {"fm", T::Fix, {"m"}, 0.0, true}, {"fc", T::Fix, {"c"}, 0.0, true}};
    const SolveResult f = solve(s);
    REQUIRE(f.status == SolveStatus::Solved);
    CHECK(f.dof == 0);
    CHECK(entityStates(f.geometry, f).at("k5") == EntityState::Full);
}

TEST_CASE("relations: the largest connected group the solver would get, and its limit") {
    // A free chain of lines that share their points: no equation joins anything, every point is a group of its own.
    Sketch chain;
    for (int i = 0; i <= 1500; ++i) chain.points.push_back({"p" + std::to_string(i), 3.0 * i, 0.0});
    for (int i = 0; i < 1500; ++i) chain.lines.push_back({"l" + std::to_string(i), "p" + std::to_string(i), "p" + std::to_string(i + 1)});
    CHECK(largestSolverGroup(chain).unknowns == 2);
    CHECK(largestSolverGroup(chain).size == 3);  // 2 + 2 / 4 rounded up
    CHECK_NOTHROW(checkSolverGroups(chain));
    // Equal lengths along the chain join it into one group of 3002 unknowns, none merged (an equal length is no equality of two values):
    // size 3002 + 751, refused before the solver runs, the first point named.
    for (int i = 1; i < 1500; ++i) chain.constraints.push_back({"e" + std::to_string(i), T::EqualLength, {"l0", "l" + std::to_string(i)}, 0.0, true});
    const SolverGroup g = largestSolverGroup(chain);
    CHECK(g.unknowns == 3002);
    CHECK(g.merged == 3002);
    CHECK(g.size == 3753);
    CHECK(g.element == "p0");
    try {
        (void)solve(chain);
        FAIL("not refused");
    } catch (const SketchLimitError& e) {
        CHECK(e.which() == "solverGroup");
        CHECK(e.actual() == 3753.0);
        CHECK(e.allowed() == static_cast<double>(hc::protocol::kMaxSolverGroupSize));
        CHECK(std::string(e.what()).find("with \"p0\"") != std::string::npos);
    }
    // The count is the unknowns of the solver for one group less the values an equality merges: 36 rectangles with every copy held
    // by a reference dimension (it never reaches the solver, but it names the copy, so the place stays with the solver); the
    // horizontals and verticals of the source merge 4 of its 288 unknowns.
    Sketch held = rectanglePattern(6, 6, true);
    for (const PatternInstance& inst : held.patterns[0].instances) held.constraints.push_back({"w" + inst.copies[0], T::Distance, {inst.copies[2]}, 10.0, false});
    CHECK_FALSE(detachCopies(held));
    CHECK(largestSolverGroup(held).unknowns == 288);
    CHECK(largestSolverGroup(held).merged == 284);
    CHECK(largestSolverGroup(held).size == 284 + 72);
    const SolveResult r = solve(held);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.unknownCount == 288);
    // Coincident corners merge two values each, a fixed point none: two rectangles of free points sharing a corner.
    Sketch two;
    two.points = {{"a", 0, 0}, {"b", 10, 0}, {"c", 10, 5}, {"d", 0, 5}, {"e", 10, 0}, {"f", 20, 0}, {"g", 20, 5}, {"h", 10, 5}};
    two.lines = {{"l1", "a", "b"}, {"l2", "b", "c"}, {"l3", "c", "d"}, {"l4", "d", "a"}, {"m1", "e", "f"}, {"m2", "f", "g"}, {"m3", "g", "h"}, {"m4", "h", "e"}};
    two.constraints = {{"k1", T::Coincident, {"b", "e"}, 0.0, true}, {"k2", T::Coincident, {"c", "h"}, 0.0, true}, {"h1", T::Horizontal, {"l1"}, 0.0, true},
                       {"h2", T::Horizontal, {"m1"}, 0.0, true}, {"v1", T::Vertical, {"l2"}, 0.0, true}, {"v2", T::Vertical, {"m4"}, 0.0, true}};
    // d and g are named by no constraint: each a group of its own. The rest, a, b, c, e, f, h, has 12 values; k1 and k2 merge 4, h1 and
    // h2 one each (b.y = e.y already), v1 one, v2 none (e.x = h.x through b and c already).
    const SolverGroup tg = largestSolverGroup(two);
    CHECK(tg.unknowns == 12);
    CHECK(tg.merged == 12 - 4 - 1 - 1 - 1);
    CHECK(tg.size == 5 + 3);
    // 300 such rectangles: 2400 unknowns, 2396 after merging, size 2996: refused as one group (no longer by the copied values).
    Sketch big = rectanglePattern(20, 15, true);
    for (const PatternInstance& inst : big.patterns[0].instances) big.constraints.push_back({"w" + inst.copies[0], T::Distance, {inst.copies[2]}, 10.0, false});
    CHECK(largestSolverGroup(big).size == 2996);
    CHECK_THROWS_WITH_AS((void)solve(big), doctest::Contains("size 2996 (2396 values after merging equalities plus a quarter of its 2400 unknowns)"), SketchLimitError);
    // Without those constraints the copies are placed after the solve and the group is the source alone.
    CHECK_NOTHROW(checkSolverGroups(rectanglePattern(20, 15, true)));
}
