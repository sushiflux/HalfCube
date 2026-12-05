// The offset dimension in the solver (sketch::ConstraintType::Offset): row by row
// (parallel + distance per line, concentric + radius difference per arc or circle, the normal of the source at
// every open end of the chain), runs of smooth joints with one value row and a normal per joint (sketch_relations.hpp), one tag
// for every row so conflicts name the dimension, and a two-sided binding: dragging the copy moves a free source. How the
// document reads the dimension is tested in sketch_format_test.cpp.
#include "sketch/sketch_check.hpp"
#include "sketch/sketch_freedom.hpp"
#include "sketch/sketch_relations.hpp"
#include "sketch/sketch_solver.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <map>
#include <numbers>
#include <set>
#include <string>
#include <tuple>
#include <vector>

using namespace hc::sketch;
using T = ConstraintType;

namespace {

constexpr double kPi = std::numbers::pi;
// Every row solves to the solver's tolerance, at tangent joints too (a normal there, no double root).
constexpr double kExact = 1e-9;

bool contains(const std::vector<std::string>& v, const std::string& id) { return std::find(v.begin(), v.end(), id) != v.end(); }

const Point& pt(const Sketch& s, const std::string& id) { return *s.point(id); }

double distanceToLine(const Sketch& s, const std::string& p, const std::string& a, const std::string& b) {
    const Point &q = pt(s, p), &u = pt(s, a), &v = pt(s, b);
    const double dx = v.x - u.x, dy = v.y - u.y;
    return std::abs((q.x - u.x) * dy - (q.y - u.y) * dx) / std::hypot(dx, dy);
}

Constraint offset(const std::string& id, std::vector<std::string> refs, double value) { return {id, T::Offset, std::move(refs), value, true}; }

Constraint fix(const std::string& id) { return {"fix " + id, T::Fix, {id}, 0.0, true}; }

Constraint& constraint(Sketch& s, const std::string& id) {
    return *std::find_if(s.constraints.begin(), s.constraints.end(), [&id](const Constraint& c) { return c.id == id; });
}

// Solves, then solves again with the offset value changed (from the first solution), as the app does when the value is edited.
SolveResult resolveWith(const SolveResult& first, const std::string& id, double value) {
    Sketch next = first.geometry;
    constraint(next, id).value = value;
    return solve(next);
}

// The open chain: (0,0) - (20,0) - (30,10), fixed point by point, its copy to the left (+y) started off the answer.
Sketch openChain(double d) {
    Sketch s;
    s.points = {{"p0", 0, 0}, {"p1", 20, 0}, {"p2", 30, 10}, {"q0", 0.3, 3.2}, {"q1", 18.9, 3.4}, {"q2", 28.0, 12.0}};
    s.lines = {{"s1", "p0", "p1"}, {"s2", "p1", "p2"}, {"k1", "q0", "q1"}, {"k2", "q1", "q2"}};
    s.constraints = {fix("p0"), fix("p1"), fix("p2"), offset("o", {"s1", "k1", "s2", "k2"}, d)};
    return s;
}

// A 20 x 10 rectangle (two opposite sides fixed, which holds all four corners) and its copy outside.
Sketch rectangle(double d) {
    Sketch s;
    s.points = {{"p0", 0, 0}, {"p1", 20, 0}, {"p2", 20, 10}, {"p3", 0, 10}, {"q0", -3.2, -2.9}, {"q1", 23.1, -3.3}, {"q2", 22.8, 13.2}, {"q3", -2.7, 12.9}};
    s.lines = {{"s0", "p0", "p1"}, {"s1", "p1", "p2"}, {"s2", "p2", "p3"}, {"s3", "p3", "p0"},
               {"k0", "q0", "q1"}, {"k1", "q1", "q2"}, {"k2", "q2", "q3"}, {"k3", "q3", "q0"}};
    s.constraints = {fix("s0"), fix("s2"), offset("o", {"s0", "k0", "s1", "k1", "s2", "k2", "s3", "k3"}, d)};
    return s;
}

// The slot: lines y = -5 and y = 5 from x 0 to 20, half circles about (20,0) and (0,0), radius 5. The four joint points
// are fixed; each arc is tangent to one line, which holds its centre. The copy outside, started 0.2 mm off.
Sketch slot(double d) {
    const double j = 0.2, r = 5.0, g = d;
    Sketch s;
    s.points = {{"a", 0, -5}, {"b", 20, -5}, {"c", 20, 5}, {"e", 0, 5}, {"mr", 20, 0}, {"ml", 0, 0},
                {"A", 0 - j, -(r + g) + j}, {"B", 20 + j, -(r + g) - j}, {"C", 20 - j, r + g + j}, {"E", 0 + j, r + g - j}, {"MR", 20 + j, -j}, {"ML", j, -j}};
    s.lines = {{"bottom", "a", "b"}, {"top", "c", "e"}, {"Bottom", "A", "B"}, {"Top", "C", "E"}};
    s.arcs = {{"right", "mr", "b", "c", r}, {"left", "ml", "e", "a", r}, {"Right", "MR", "B", "C", r + g + j}, {"Left", "ML", "E", "A", r + g - j}};
    s.constraints = {fix("a"), fix("b"), fix("c"), fix("e"), {"tr", T::Tangent, {"bottom", "right"}, 0.0, true}, {"tl", T::Tangent, {"top", "left"}, 0.0, true},
                     offset("o", {"bottom", "Bottom", "right", "Right", "top", "Top", "left", "Left"}, d)};
    return s;
}

// Line (0,0) - (10,0), then the arc about (10,5), radius 5, from -90 to 90 degrees, tangent at (10,0); its copy inside (+y).
Sketch lineAndArc(double d) {
    const double j = 0.2;
    Sketch s;
    s.points = {{"p0", 0, 0}, {"pj", 10, 0}, {"pe", 10, 10}, {"m", 10, 5}, {"q0", 0 + j, d - j}, {"qj", 10 - j, d + j}, {"qe", 10 + j, 10 - d - j}, {"M", 10.1, 5.1}};
    s.lines = {{"line", "p0", "pj"}, {"Line", "q0", "qj"}};
    s.arcs = {{"arc", "m", "pj", "pe", 5.0}, {"Arc", "M", "qj", "qe", 5.0 - d}};
    s.constraints = {fix("p0"), fix("pj"), fix("pe"), {"t", T::Tangent, {"line", "arc"}, 0.0, true}, offset("o", {"line", "Line", "arc", "Arc"}, d)};
    return s;
}

// A chain of n offsets of a 20 x 10 rectangle (each ring the offset of the ring inside it), the first ring fixed.
Sketch rings(int n, double d) {
    Sketch s;
    const auto ring = [&s](int k, double g, double jitter) {
        const std::string p = "r" + std::to_string(k) + "p";
        s.points.push_back({p + "0", -g + jitter, -g});
        s.points.push_back({p + "1", 20 + g, -g + jitter});
        s.points.push_back({p + "2", 20 + g - jitter, 10 + g});
        s.points.push_back({p + "3", -g, 10 + g - jitter});
        for (int i = 0; i < 4; ++i) s.lines.push_back({"r" + std::to_string(k) + "l" + std::to_string(i), p + std::to_string(i), p + std::to_string((i + 1) % 4)});
    };
    ring(0, 0.0, 0.0);
    s.constraints = {fix("r0l0"), fix("r0l2")};
    for (int k = 1; k <= n; ++k) {
        ring(k, d * k, 0.1);
        std::vector<std::string> refs;
        for (int i = 0; i < 4; ++i) {
            refs.push_back("r" + std::to_string(k - 1) + "l" + std::to_string(i));
            refs.push_back("r" + std::to_string(k) + "l" + std::to_string(i));
        }
        s.constraints.push_back(offset("o" + std::to_string(k), refs, d));
    }
    return s;
}

double ms(std::chrono::steady_clock::duration d) { return std::chrono::duration<double, std::milli>(d).count(); }

} // namespace

TEST_CASE("sketch offset: the offset dimension carries a value") {
    CHECK(hasValue(T::Offset));
    CHECK(std::string(nameOf(T::Offset)) == "offset");
}

TEST_CASE("sketch offset: the rows of formulation A per pair, normals only at open ends, none at tangent joints") {
    const auto kinds = [](const std::vector<OffsetRow>& rows) {
        std::vector<std::string> out;
        for (const OffsetRow& r : rows) out.push_back(std::string(nameOf(r.kind)) + " " + r.copy + (r.point.empty() ? "" : " " + r.point));
        return out;
    };
    Sketch chain = openChain(3.0);
    CHECK(kinds(planOffset(chain, chain.constraints.back())) ==
          std::vector<std::string>{"parallel k1", "lineDistance k1 q0", "parallel k2", "lineDistance k2 q1", "lineNormal k1 q0", "lineNormal k2 q2"});
    Sketch box = rectangle(3.0);
    CHECK(planOffset(box, box.constraints.back()).size() == 8);  // closed: no normal
    // A closed loop of four tangent joints: one value row (on its first line, which loses its parallel row), a normal per joint;
    // 10 equations (the concentric rows count 2) for the 10 degrees of freedom of the copy.
    Sketch s = slot(3.0);
    CHECK(kinds(planOffset(s, s.constraints.back())) ==
          std::vector<std::string>{"lineDistance Bottom A", "concentric Right MR", "parallel Top", "concentric Left ML", "arcNormal Left A", "arcNormal Right B",
                                   "lineNormal Top C", "arcNormal Left E"});
    // An open run: the value row on the line, none on the arc, normals at both open ends and at the tangent joint.
    Sketch la = lineAndArc(3.0);
    CHECK(kinds(planOffset(la, la.constraints.back())) == std::vector<std::string>{"parallel Line", "lineDistance Line q0", "concentric Arc M", "lineNormal Line q0",
                                                                                   "arcNormal Arc qj", "arcNormal Arc qe"});
}

TEST_CASE("sketch offset: the chain and the slot solve with no degree of freedom left, and follow a change of the value from 3 to 5 mm") {
    SUBCASE("open chain of two lines, sharp corner") {
        const SolveResult r = solve(openChain(3.0));
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 0);
        CHECK(checkConstraints(r.geometry).maxResidual < kExact);
        CHECK(distanceToLine(r.geometry, "q1", "p0", "p1") == doctest::Approx(3.0).epsilon(1e-12));
        CHECK(distanceToLine(r.geometry, "q1", "p1", "p2") == doctest::Approx(3.0).epsilon(1e-12));
        CHECK(pt(r.geometry, "q0").x == doctest::Approx(0.0).epsilon(1e-12));
        CHECK(pt(r.geometry, "q0").y == doctest::Approx(3.0).epsilon(1e-12));
        const SolveResult five = resolveWith(r, "o", 5.0);
        REQUIRE(five.status == SolveStatus::Solved);
        CHECK(five.dof == 0);
        CHECK(checkConstraints(five.geometry).maxResidual < kExact);
        CHECK(pt(five.geometry, "q0").y == doctest::Approx(5.0).epsilon(1e-12));
        CHECK(distanceToLine(five.geometry, "q2", "p1", "p2") == doctest::Approx(5.0).epsilon(1e-12));
    }
    SUBCASE("rectangle outside") {
        const SolveResult r = solve(rectangle(3.0));
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 0);
        CHECK(checkConstraints(r.geometry).maxResidual < kExact);
        CHECK(pt(r.geometry, "q0").x == doctest::Approx(-3.0).epsilon(1e-12));
        CHECK(pt(r.geometry, "q2").y == doctest::Approx(13.0).epsilon(1e-12));
        const SolveResult five = resolveWith(r, "o", 5.0);
        REQUIRE(five.status == SolveStatus::Solved);
        CHECK(pt(five.geometry, "q2").x == doctest::Approx(25.0).epsilon(1e-12));
        CHECK(pt(five.geometry, "q0").y == doctest::Approx(-5.0).epsilon(1e-12));
    }
    SUBCASE("slot with four tangent joints") {
        const SolveResult r = solve(slot(3.0));
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 0);
        CHECK(r.redundant.empty());
        CHECK(checkConstraints(r.geometry).maxResidual < kExact);
        const Arc* right = r.geometry.arc("Right");
        CHECK(right->radius == doctest::Approx(8.0).epsilon(1e-6));
        CHECK(pt(r.geometry, "MR").x == doctest::Approx(20.0).epsilon(1e-9));
        CHECK(pt(r.geometry, "B").x == doctest::Approx(20.0).epsilon(1e-4));
        CHECK(pt(r.geometry, "B").y == doctest::Approx(-8.0).epsilon(1e-6));
        const SolveResult five = resolveWith(r, "o", 5.0);
        REQUIRE(five.status == SolveStatus::Solved);
        CHECK(five.dof == 0);
        CHECK(checkConstraints(five.geometry).maxResidual < kExact);
        CHECK(five.geometry.arc("Left")->radius == doctest::Approx(10.0).epsilon(1e-6));
        CHECK(pt(five.geometry, "E").y == doctest::Approx(10.0).epsilon(1e-6));
    }
    SUBCASE("slot started exactly at its answer, as the app creates the copy: still no degree of freedom, nothing redundant") {
        Sketch s = slot(3.0);
        for (Point& p : s.points) {
            const std::map<std::string, std::pair<double, double>> exact{{"A", {0, -8}}, {"B", {20, -8}}, {"C", {20, 8}}, {"E", {0, 8}}, {"MR", {20, 0}}, {"ML", {0, 0}}};
            if (const auto it = exact.find(p.id); it != exact.end()) std::tie(p.x, p.y) = it->second;
        }
        for (Arc& a : s.arcs)
            if (a.id == "Right" || a.id == "Left") a.radius = 8.0;
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 0);
        CHECK(r.redundant.empty());
        CHECK(r.freePoints.empty());
        CHECK(checkConstraints(r.geometry).maxResidual < kExact);
    }
    SUBCASE("line and tangent arc, open, inside") {
        const SolveResult r = solve(lineAndArc(3.0));
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 0);
        CHECK(checkConstraints(r.geometry).maxResidual < kExact);
        CHECK(r.geometry.arc("Arc")->radius == doctest::Approx(2.0).epsilon(1e-6));
        CHECK(pt(r.geometry, "q0").x == doctest::Approx(0.0).epsilon(1e-9));
        CHECK(pt(r.geometry, "q0").y == doctest::Approx(3.0).epsilon(1e-9));
        CHECK(pt(r.geometry, "qe").y == doctest::Approx(7.0).epsilon(1e-6));
        const SolveResult two = resolveWith(r, "o", 2.0);
        REQUIRE(two.status == SolveStatus::Solved);
        CHECK(two.geometry.arc("Arc")->radius == doctest::Approx(3.0).epsilon(1e-6));
        CHECK(pt(two.geometry, "qe").y == doctest::Approx(8.0).epsilon(1e-6));
    }
}

TEST_CASE("sketch offset: circles inside and outside, with their own centre or the source's") {
    Sketch s;
    s.points = {{"m", 5, 5}, {"M", 5.3, 4.8}};
    s.circles = {{"src", "m", 10.0}, {"out", "M", 12.5}, {"in", "m", 7.5}};
    s.constraints = {fix("src"), offset("o", {"src", "out", "src", "in"}, 3.0)};
    // A curve is in one pair at most.
    CHECK_THROWS_AS(solve(s), SketchError);
    s.constraints.back() = offset("o", {"src", "out"}, 3.0);
    s.constraints.push_back(offset("i", {"src", "in"}, 3.0));
    // The side comes from the geometry as the system is built: outside grows the radius, inside shrinks it.
    CHECK_FALSE(planOffset(s, s.constraints[1]).back().inward);
    CHECK(planOffset(s, s.constraints[2]).back().inward);
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 0);
    CHECK(r.geometry.circle("out")->radius == doctest::Approx(13.0).epsilon(1e-12));
    CHECK(r.geometry.circle("in")->radius == doctest::Approx(7.0).epsilon(1e-12));
    CHECK(pt(r.geometry, "M").x == doctest::Approx(5.0).epsilon(1e-12));
    CHECK(checkConstraints(r.geometry).maxResidual < kExact);
}

TEST_CASE("sketch offset: copies that continue each other smoothly keep one value row, so a broken line or arc is no redundancy") {
    SUBCASE("a line broken into two collinear pieces") {
        Sketch s;
        s.points = {{"a", 0, 0}, {"b", 12, 0}, {"c", 30, 0}, {"A", 0.2, 3.1}, {"B", 11.7, 2.8}, {"C", 30.3, 3.2}};
        s.lines = {{"s1", "a", "b"}, {"s2", "b", "c"}, {"k1", "A", "B"}, {"k2", "B", "C"}};
        s.constraints = {fix("a"), fix("b"), fix("c"), offset("o", {"s1", "k1", "s2", "k2"}, 3.0)};
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.redundant.empty());
        CHECK(r.dof == 0);
        CHECK(checkConstraints(r.geometry).maxResidual < kExact);
        CHECK(pt(r.geometry, "B").x == doctest::Approx(12.0).epsilon(1e-12));
        CHECK(pt(r.geometry, "B").y == doctest::Approx(3.0).epsilon(1e-12));
    }
    SUBCASE("an arc broken into two pieces about one centre") {
        Sketch s;
        const auto on = [](const std::string& id, double r, double deg) { return Point{id, r * std::cos(deg * kPi / 180.0), r * std::sin(deg * kPi / 180.0)}; };
        s.points = {{"m", 0, 0}, on("a", 10, 0), on("b", 10, 60), on("c", 10, 150), on("A", 13.2, 2), on("B", 12.8, 58), on("C", 13.1, 151), {"M", 0.2, -0.1}};
        s.arcs = {{"s1", "m", "a", "b", 10.0}, {"s2", "m", "b", "c", 10.0}, {"k1", "M", "A", "B", 13.0}, {"k2", "M", "B", "C", 13.0}};
        // The end of the second source stays free (its centre and radius come from the first): 1 degree of freedom, which its
        // copy follows.
        s.constraints = {fix("s1"), offset("o", {"s1", "k1", "s2", "k2"}, 3.0)};
        const std::vector<OffsetRow> rows = planOffset(s, s.constraints.back());
        // One concentric row for the shared centre, one radius, the joint normal and the two open ends.
        CHECK(rows.size() == 5);
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.redundant.empty());
        CHECK(r.dof == 1);
        CHECK(r.freePoints == std::set<std::string>{"c", "C"});
        CHECK(checkConstraints(r.geometry).maxResidual < kExact);
        CHECK(std::hypot(pt(r.geometry, "B").x, pt(r.geometry, "B").y) == doctest::Approx(13.0).epsilon(1e-12));
        CHECK(std::atan2(pt(r.geometry, "B").y, pt(r.geometry, "B").x) == doctest::Approx(kPi / 3.0).epsilon(1e-12));
    }
}

TEST_CASE("sketch offset: dragging the copy moves a free source along; the source drags the copy") {
    Sketch s;
    s.points = {{"a", 0, 0}, {"b", 20, 0}, {"A", 0, 3}, {"B", 20, 3}};
    s.lines = {{"src", "a", "b"}, {"cpy", "A", "B"}};
    s.constraints = {offset("o", {"src", "cpy"}, 3.0)};
    const SolveResult rest = solve(s);
    REQUIRE(rest.status == SolveStatus::Solved);
    CHECK(rest.dof == 4);  // the source line moves freely, the copy follows it
    SolveOptions drag;
    drag.drag = {{"A", 0, 8}, {"B", 20, 8}};
    const SolveResult r = solve(s, drag);
    REQUIRE(r.status == SolveStatus::Solved);
    REQUIRE(r.drag);
    CHECK(r.drag->complete);
    CHECK(pt(r.geometry, "A").y == doctest::Approx(8.0).epsilon(1e-6));
    CHECK(pt(r.geometry, "a").y == doctest::Approx(5.0).epsilon(1e-6));  // the source moved with the copy
    CHECK(pt(r.geometry, "b").y == doctest::Approx(5.0).epsilon(1e-6));
    CHECK(checkConstraints(r.geometry).maxResidual < 1e-8);
    // And the other way round.
    drag.drag = {{"a", 0, -4}, {"b", 20, -4}};
    const SolveResult back = solve(s, drag);
    REQUIRE(back.status == SolveStatus::Solved);
    CHECK(pt(back.geometry, "A").y == doctest::Approx(-1.0).epsilon(1e-6));
    CHECK(checkConstraints(back.geometry).maxResidual < 1e-8);
}

TEST_CASE("sketch offset: a conflict or a repetition names the dimension; bad references are refused") {
    Sketch s = rectangle(3.0);
    s.constraints.push_back({"d", T::DistanceLineLine, {"k0", "s0"}, 4.0, true});
    const SolveResult r = solve(s);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(contains(r.conflicting, "o"));
    CHECK(contains(r.conflicting, "d"));
    CHECK(entityStates(s, r).at("k0") == EntityState::Over);
    s.constraints.back().value = 3.0;
    const SolveResult again = solve(s);
    CHECK(again.status == SolveStatus::Redundant);
    std::vector<std::string> named = again.redundant;
    named.insert(named.end(), again.partiallyRedundant.begin(), again.partiallyRedundant.end());
    CHECK((contains(named, "o") || contains(named, "d")));

    Sketch odd = rectangle(3.0);
    odd.constraints.back().refs.pop_back();
    CHECK_THROWS_WITH_AS(solve(odd), doctest::Contains("needs pairs of source and copy"), SketchError);
    Sketch mixed = rectangle(3.0);
    mixed.points.push_back({"m", 50, 50});
    mixed.circles = {{"k", "m", 4.0}};
    mixed.constraints.back() = offset("o", {"s0", "k"}, 3.0);
    CHECK_THROWS_WITH_AS(solve(mixed), doctest::Contains("an offset pairs a line with a line, or two of circle and arc"), SketchError);
    Sketch reference = rectangle(3.0);
    reference.constraints.back().driving = false;
    CHECK_THROWS_WITH_AS(solve(reference), doctest::Contains("always driving"), SketchError);
    Sketch zero = rectangle(3.0);
    zero.constraints.back().value = 0.0;
    CHECK_THROWS_WITH_AS(solve(zero), doctest::Contains("greater than 0 mm"), SketchError);
}

TEST_CASE("sketch offset: an offset of an axis keeps the copy at the distance; its ends stay free") {
    Sketch s;
    s.points = {{"A", 1, 6.5}, {"B", 21, 6.7}};
    s.lines = {{"cpy", "A", "B"}};
    s.constraints = {offset("o", {"@axisU", "cpy"}, 6.0)};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 2);
    CHECK(pt(r.geometry, "A").y == doctest::Approx(6.0).epsilon(1e-12));
    CHECK(pt(r.geometry, "B").y == doctest::Approx(6.0).epsilon(1e-12));
}

TEST_CASE("sketch offset: the freedom analysis takes the rows of an offset like any other constraint") {
    Sketch s = rectangle(3.0);
    s.constraints = {s.constraints.back()};  // the source is free
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 8);
    const FreedomReport f = analyseFreedom(r.geometry);
    CHECK(f.analysed);
    CHECK(f.freeMotions == r.dof);
}

TEST_CASE("sketch offset: a chain of 20 rectangle offsets solves and follows a new value (time); 50 measured") {
    for (const int n : {20, 50}) {
        CAPTURE(n);
        const Sketch s = rings(n, 3.0);
        const auto t0 = std::chrono::steady_clock::now();
        const SolveResult r = solve(s);
        const auto t1 = std::chrono::steady_clock::now();
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 0);
        CHECK(r.unknownCount == static_cast<std::size_t>(8 * (n + 1)));
        const Point& outer = pt(r.geometry, "r" + std::to_string(n) + "p1");
        CHECK(outer.x == doctest::Approx(20.0 + 3.0 * n).epsilon(1e-9));
        Sketch next = r.geometry;
        for (Constraint& c : next.constraints)
            if (c.type == T::Offset) c.value = 5.0;
        const auto t2 = std::chrono::steady_clock::now();
        const SolveResult five = solve(next);
        const auto t3 = std::chrono::steady_clock::now();
        REQUIRE(five.status == SolveStatus::Solved);
        CHECK(pt(five.geometry, "r" + std::to_string(n) + "p1").x == doctest::Approx(20.0 + 5.0 * n).epsilon(1e-9));
        CHECK(checkConstraints(five.geometry).maxResidual < 1e-8);
        MESSAGE("rectangle with " << n << " offsets: " << r.unknownCount << " unknowns, solve with diagnosis " << ms(t1 - t0) << " ms, after 3 -> 5 mm "
                                  << ms(t3 - t2) << " ms (solver " << r.timeMs << " / " << five.timeMs << " ms)");
    }
}


TEST_CASE("sketch offset: closed loops of arcs only solve without a free joint, also started exactly at the answer") {
    const auto on = [](const std::string& id, double r, double deg) { return Point{id, r * std::cos(deg * kPi / 180.0), r * std::sin(deg * kPi / 180.0)}; };
    SUBCASE("an oval of four tangent arcs about four centres") {
        // Small arcs r 5 about (+-10, 0), big arcs about (0, -+10) tangent to them from inside; the joints lie on the line through
        // the two centres. The copy 2 mm outside, once started off the answer, once exactly at it.
        const double k = 10.0, R = 5.0 + std::hypot(10.0, k);
        const auto joint = [&](const std::string& id, double bx, double by, double sx, double sy, double g) {
            const double dx = sx - bx, dy = sy - by, n = std::hypot(dx, dy);
            return Point{id, bx + (R + g) * dx / n, by + (R + g) * dy / n};
        };
        const auto oval = [&](double j) {
            Sketch s;
            s.points = {{"ct", 0, -k}, {"cb", 0, k}, {"cl", -10, 0}, {"cr", 10, 0}, joint("tr", 0, -k, 10, 0, 0), joint("tl", 0, -k, -10, 0, 0),
                        joint("bl", 0, k, -10, 0, 0), joint("br", 0, k, 10, 0, 0), {"CT", j, -k}, {"CB", 0, k + j}, {"CL", -10 - j, 0}, {"CR", 10, j},
                        joint("TR", 0, -k, 10, 0, 2 + j), joint("TL", 0, -k, -10, 0, 2 - j), joint("BL", 0, k, -10, 0, 2 + j / 2), joint("BR", 0, k, 10, 0, 2 - j / 2)};
            s.arcs = {{"top", "ct", "tr", "tl", R}, {"left", "cl", "tl", "bl", 5.0}, {"bottom", "cb", "bl", "br", R}, {"right", "cr", "br", "tr", 5.0},
                      {"Top", "CT", "TR", "TL", R + 2 + j}, {"Left", "CL", "TL", "BL", 7.0 - j}, {"Bottom", "CB", "BL", "BR", R + 2}, {"Right", "CR", "BR", "TR", 7.0}};
            s.constraints = {fix("top"), fix("bottom"), fix("cl"), fix("cr"), offset("o", {"top", "Top", "left", "Left", "bottom", "Bottom", "right", "Right"}, 2.0)};
            return s;
        };
        const Sketch start = oval(0.1);
        // The closing joint is right - top at TR: its normal stays, the centre of Right lies on it instead of on its source centre.
        const std::vector<OffsetRow> rows = planOffset(start, start.constraints.back());
        CHECK(std::count_if(rows.begin(), rows.end(), [](const OffsetRow& r) { return r.kind == OffsetRowKind::ArcNormal; }) == 5);
        CHECK(std::any_of(rows.begin(), rows.end(), [](const OffsetRow& r) { return r.kind == OffsetRowKind::ArcNormal && r.point == "CR"; }));
        for (double j : {0.1, 0.0}) {
            CAPTURE(j);
            const SolveResult r = solve(oval(j));
            REQUIRE(r.status == SolveStatus::Solved);
            CHECK(r.dof == 0);
            CHECK(r.redundant.empty());
            CHECK(r.freePoints.empty());
            CHECK(checkConstraints(r.geometry).maxResidual < kExact);
            const Point exact = joint("x", 0, k, 10, 0, 2);
            CHECK(std::hypot(pt(r.geometry, "BR").x - exact.x, pt(r.geometry, "BR").y - exact.y) < 1e-9);
            CHECK(pt(r.geometry, "CR").x == doctest::Approx(10.0).epsilon(1e-12));
        }
    }
    SUBCASE("a circle split into two arcs about one centre") {
        // The source alone already counts one equation twice (both arcs run through both ends about one centre: planegcs gives dof
        // -1 for it, which the solver reports as 0). A copy with its own two centres adds no degree of
        // freedom and nothing redundant; a copy whose arcs share one centre point repeats the same once more, as its source does, and
        // is fully determined as well (planegcs: -2, reported as 0).
        Sketch source;
        source.points = {{"m", 0, 0}, on("a", 10, 0), on("b", 10, 180)};
        source.arcs = {{"s1", "m", "a", "b", 10.0}, {"s2", "m", "b", "a", 10.0}};
        source.constraints = {fix("s1")};
        const SolveResult alone = solve(source);
        REQUIRE(alone.status == SolveStatus::Solved);
        Sketch s = source;
        s.points.insert(s.points.end(), {on("A", 13.2, 0.2), on("B", 12.8, 180.2), {"M1", 0.2, -0.2}, {"M2", -0.2, 0.2}});
        s.arcs.insert(s.arcs.end(), {{"k1", "M1", "A", "B", 13.0}, {"k2", "M2", "B", "A", 13.0}});
        s.constraints.push_back(offset("o", {"s1", "k1", "s2", "k2"}, 3.0));
        const SolveResult own = solve(s);
        REQUIRE(own.status == SolveStatus::Solved);
        CHECK(own.dof == alone.dof);
        CHECK(own.redundant.empty());
        CHECK(own.freePoints.empty());
        CHECK(checkConstraints(own.geometry).maxResidual < kExact);
        CHECK(std::hypot(pt(own.geometry, "A").x, pt(own.geometry, "A").y) == doctest::Approx(13.0).epsilon(1e-12));
        for (Arc& a : s.arcs)
            if (a.id == "k2") a.center = "M1";
        s.points.erase(std::find_if(s.points.begin(), s.points.end(), [](const Point& q) { return q.id == "M2"; }));
        const SolveResult shared = solve(s);
        REQUIRE(shared.status == SolveStatus::Solved);
        CHECK(alone.dof == 0);
        CHECK(shared.dof == 0);
        CHECK(shared.redundant.empty());
        CHECK(shared.freePoints.empty());
        CHECK(checkConstraints(shared.geometry).maxResidual < kExact);
    }
}

// ---------------------------------------------------------------------------------------------------- copies that would turn over

namespace {

// A fixed circle of radius 5 and its copy inside, radius 2 about the same centre point (as the application lays it out), tied by d.
Sketch circleInside(double d) {
    Sketch s;
    s.points = {{"m", 0, 0}};
    s.circles = {{"c1", "m", 5.0}, {"c2", "m", 2.0}};
    s.constraints = {fix("c1"), offset("o", {"c1", "c2"}, d)};
    return s;
}

// The same with arcs: a fixed quarter arc of radius 5 and its copy inside, radius 2, about one centre point.
Sketch arcInside(double d) {
    Sketch s;
    s.points = {{"m", 0, 0}, {"a", 5, 0}, {"b", 0, 5}, {"A", 2, 0}, {"B", 0, 2}};
    s.arcs = {{"r1", "m", "a", "b", 5.0}, {"r2", "m", "A", "B", 2.0}};
    s.constraints = {fix("r1"), offset("o", {"r1", "r2"}, d)};
    return s;
}

// The 20 x 10 rectangle with its copy inside, 3 mm in (the review case: a value of 6 makes the copy fold over).
Sketch rectangleInside(double d) {
    Sketch s;
    s.points = {{"p0", 0, 0}, {"p1", 20, 0}, {"p2", 20, 10}, {"p3", 0, 10}, {"q0", 3, 3}, {"q1", 17, 3}, {"q2", 17, 7}, {"q3", 3, 7}};
    s.lines = {{"s0", "p0", "p1"}, {"s1", "p1", "p2"}, {"s2", "p2", "p3"}, {"s3", "p3", "p0"},
               {"k0", "q0", "q1"}, {"k1", "q1", "q2"}, {"k2", "q2", "q3"}, {"k3", "q3", "q0"}};
    s.constraints = {fix("s0"), fix("s2"), offset("o", {"s0", "k0", "s1", "k1", "s2", "k2", "s3", "k3"}, d)};
    return s;
}

// The result of a solve that refused to turn the copy over: conflicting, naming the dimension, geometry as sent.
void checkTurned(const SolveResult& r, const Sketch& sent, const std::string& copy, OffsetTurn turn) {
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(r.conflicting == std::vector<std::string>{"o"});
    REQUIRE(r.offsetTurned);
    CHECK(r.offsetTurned->constraint == "o");
    CHECK(r.offsetTurned->copy == copy);
    CHECK(r.offsetTurned->turn == turn);
    for (const Point& p : sent.points) {
        CHECK(pt(r.geometry, p.id).x == p.x);
        CHECK(pt(r.geometry, p.id).y == p.y);
    }
    for (const Circle& c : sent.circles) CHECK(r.geometry.circle(c.id)->radius == c.radius);
    // The entity states mark what the dimension refers to as over-determined, as for any conflict.
    CHECK(entityStates(sent, r).at(copy) == EntityState::Over);
}

} // namespace

TEST_CASE("sketch offset: an inside offset at least the radius of its source is refused naming the dimension, never solved with a negative radius") {
    SUBCASE("circle") {
        const SolveResult ok = solve(circleInside(3.0));
        REQUIRE(ok.status == SolveStatus::Solved);
        CHECK(ok.geometry.circle("c2")->radius == doctest::Approx(2.0).epsilon(1e-12));
        // The value changed later to 6 (the review case: before, "solved" with the radius -1, and the next solve bad_document).
        Sketch six = ok.geometry;
        constraint(six, "o").value = 6.0;
        checkTurned(solve(six), six, "c2", OffsetTurn::Radius);
        // Exactly the radius: a circle of radius 0 is no circle either.
        Sketch five = ok.geometry;
        constraint(five, "o").value = 5.0;
        checkTurned(solve(five), five, "c2", OffsetTurn::Radius);
        // Just inside it still solves.
        const SolveResult close = resolveWith(ok, "o", 4.999);
        REQUIRE(close.status == SolveStatus::Solved);
        CHECK(close.geometry.circle("c2")->radius == doctest::Approx(0.001).epsilon(1e-6));
    }
    SUBCASE("arc: the copy would jump through its centre") {
        const SolveResult ok = solve(arcInside(3.0));
        REQUIRE(ok.status == SolveStatus::Solved);
        Sketch six = ok.geometry;
        constraint(six, "o").value = 6.0;
        const SolveResult r = solve(six);
        checkTurned(r, six, "r2", OffsetTurn::Radius);
        CHECK(pt(r.geometry, "A").x == doctest::Approx(2.0).epsilon(1e-12));
    }
    SUBCASE("the source made smaller below the offset: the same refusal") {
        Sketch s = circleInside(3.0);
        s.constraints = {offset("o", {"c1", "c2"}, 3.0), {"r", T::Radius, {"c1"}, 2.0, true}};
        checkTurned(solve(s), s, "c2", OffsetTurn::Radius);
    }
    SUBCASE("the kind of turn has a name") {
        const SolveResult r = solve(circleInside(6.0));
        REQUIRE(r.offsetTurned);
        CHECK(std::string(nameOf(r.offsetTurned->turn)) == "radius");
    }
}

TEST_CASE("sketch offset: a line copy inside that would fold over (inside offset wider than the shape) is refused naming the dimension") {
    const SolveResult ok = solve(rectangleInside(3.0));
    REQUIRE(ok.status == SolveStatus::Solved);
    CHECK(ok.dof == 0);
    // 4 mm still fits (the copy is 12 x 2 mm).
    const SolveResult four = resolveWith(ok, "o", 4.0);
    REQUIRE(four.status == SolveStatus::Solved);
    CHECK(pt(four.geometry, "q2").y == doctest::Approx(6.0).epsilon(1e-12));
    // 6 mm: before, "solved" with the short sides of the copy running backwards (a region with the wrong orientation).
    Sketch six = ok.geometry;
    constraint(six, "o").value = 6.0;
    checkTurned(solve(six), six, "k1", OffsetTurn::Direction);
}

TEST_CASE("sketch offset: the check of a solution: a copy on the other side of its source, or running backwards, is turned over") {
    // planegcs does not take a copy across its source on its own in a small case (the unsigned distance has a kink there), so the
    // check is tested on a solution laid out by hand: the copy of the u axis 3 mm above it, then 3 mm below.
    Sketch input;
    input.points = {{"c", 0, 3}, {"d", 20, 3}};
    input.lines = {{"cp", "c", "d"}};
    input.constraints = {offset("o", {std::string(kAxisU), "cp"}, 3.0)};
    CHECK_FALSE(turnedOffset(input, input));
    Sketch below = input;
    below.points = {{"c", 0, -3}, {"d", 20, -3}};
    const auto side = turnedOffset(input, below);
    REQUIRE(side);
    CHECK(side->constraint == "o");
    CHECK(side->copy == "cp");
    CHECK(side->turn == OffsetTurn::Side);
    Sketch backwards = input;
    backwards.points = {{"c", 20, 3}, {"d", 0, 3}};
    const auto back = turnedOffset(input, backwards);
    REQUIRE(back);
    CHECK(back->turn == OffsetTurn::Direction);
    // Circles: outside becomes inside.
    Sketch round;
    round.points = {{"m", 0, 0}};
    round.circles = {{"c1", "m", 5.0}, {"c2", "m", 8.0}};
    round.constraints = {offset("o", {"c1", "c2"}, 3.0)};
    Sketch inside = round;
    inside.circles[1].radius = 2.0;
    REQUIRE(turnedOffset(round, inside));
    CHECK(turnedOffset(round, inside)->turn == OffsetTurn::Side);
    Sketch tiny = round;
    tiny.circles[1].radius = 1e-12;
    CHECK(turnedOffset(round, tiny)->turn == OffsetTurn::Radius);
}

TEST_CASE("sketch offset: a drag that would turn a copy over is refused as a whole") {
    // The source circle is free in its radius; pulling a point of it inside below the offset would give the copy a negative radius.
    // The drag moves nothing and names the dimension.
    Sketch s;
    s.points = {{"m", 0, 0}, {"q", 5, 0}};
    s.circles = {{"c1", "m", 5.0}, {"c2", "m", 2.0}};
    s.constraints = {fix("m"), {"on", T::PointOnCircle, {"q", "c1"}, 0.0, true}, offset("o", {"c1", "c2"}, 3.0)};
    SolveOptions options;
    options.drag = {{"q", 1.0, 0.0}};
    const SolveResult r = solve(s, options);
    CHECK(r.status == SolveStatus::Conflicting);
    REQUIRE(r.offsetTurned);
    CHECK(r.offsetTurned->turn == OffsetTurn::Radius);
    REQUIRE(r.drag);
    CHECK_FALSE(r.drag->complete);
    CHECK(r.drag->steps == 0);
    CHECK(r.geometry.circle("c2")->radius == 2.0);
    // A drag that leaves room keeps working.
    options.drag = {{"q", 4.0, 0.0}};
    const SolveResult fine = solve(s, options);
    REQUIRE(fine.status == SolveStatus::Solved);
    CHECK(fine.geometry.circle("c2")->radius == doctest::Approx(1.0).epsilon(1e-6));
}

TEST_CASE("sketch offset: a joint where the second source runs back over the first is no smooth joint") {
    // Source a from (0,0) to (10,0), source b from (10,0) back to (5,0): parallel at the joint, but running back. Their copies 2 mm
    // above share their joint point. Before, the joint counted as smooth (a normal there, one value row for both).
    Sketch s;
    s.points = {{"p0", 0, 0}, {"pj", 10, 0}, {"pb", 5, 0}, {"q0", 0, 2}, {"qj", 10, 2}, {"qb", 5, 2}};
    s.lines = {{"a", "p0", "pj"}, {"b", "pj", "pb"}, {"ka", "q0", "qj"}, {"kb", "qj", "qb"}};
    s.constraints = {fix("p0"), fix("pj"), fix("pb"), offset("o", {"a", "ka", "b", "kb"}, 2.0)};
    std::vector<std::string> kinds;
    for (const OffsetRow& r : planOffset(s, s.constraints.back())) kinds.push_back(std::string(nameOf(r.kind)) + " " + r.copy + (r.point.empty() ? "" : " " + r.point));
    CHECK(kinds == std::vector<std::string>{"parallel ka", "lineDistance ka q0", "parallel kb", "lineDistance kb qj", "lineNormal ka q0", "lineNormal kb qb"});
    // Running on (b from (10,0) to (15,0)) it stays a smooth joint: one value row, a normal at the joint and at both open ends.
    Sketch on = s;
    on.points[2] = {"pb", 15, 0};
    on.points[5] = {"qb", 15, 2};
    int normals = 0, values = 0;
    for (const OffsetRow& r : planOffset(on, on.constraints.back())) {
        normals += r.kind == OffsetRowKind::LineNormal ? 1 : 0;
        values += r.kind == OffsetRowKind::LineDistance ? 1 : 0;
    }
    CHECK(values == 1);
    CHECK(normals == 3);
}

TEST_CASE("sketch offset: the solve plans at the input, its diagnosis and the freedom analysis at the solved geometry, with the same rows") {
    // Why that may stay so: the plan reads two things from the geometry, whether a joint of the sources runs on smoothly and whether a
    // round copy lies inside. A solution never turns a copy over (refused above), so inside stays inside; and the joints of the
    // sources are those of the sketch as sent unless the solve itself moves the sources. For the chain and the slot the rows at the
    // solved geometry are those at the input.
    const auto describe = [](const std::vector<OffsetRow>& rows) {
        std::vector<std::string> out;
        for (const OffsetRow& row : rows) out.push_back(std::string(nameOf(row.kind)) + row.copy + row.point + row.sourcePoint + (row.inward ? "i" : ""));
        return out;
    };
    for (const Sketch& s : {openChain(3.0), rectangle(3.0), rectangleInside(3.0), slot(3.0), lineAndArc(3.0), circleInside(3.0)}) {
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(r.dof == 0);
        CHECK(describe(planOffset(s, s.constraints.back())) == describe(planOffset(r.geometry, r.geometry.constraints.back())));
    }
    // The freedom analysis (lines and circles only) finds nothing free where the solver diagnosed nothing free.
    for (const Sketch& s : {rectangle(3.0), rectangleInside(3.0), circleInside(3.0)}) {
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(analyseFreedom(r.geometry).facts.empty());
    }
}

TEST_CASE("sketch offset: copies joined through a chain of coincident constraints are one joint, like a shared point") {
    // lineAndArc: the copies share their joint qj. Here the arc copy starts at its own point qk, joined to qj directly, through a third
    // point, or through two (as automatic constraints leave three curves at one corner). Every way must plan the same rows (one
    // normal at the smooth joint, one value row for the run) and solve the same: without the chain both copy ends counted as open
    // ends, each with its own normal on the same place, and the joint was planned twice.
    const Sketch shared = lineAndArc(2.0);
    const SolveResult base = solve(shared);
    REQUIRE(base.status == SolveStatus::Solved);
    const std::size_t rows = planOffset(shared, shared.constraints.back()).size();
    const auto split = [&shared](const std::vector<std::string>& via) {
        Sketch s = shared;
        const Point q = pt(s, "qj");
        s.points.push_back({"qk", q.x + 0.1, q.y - 0.1});
        for (Arc& a : s.arcs)
            if (a.id == "Arc") a.start = "qk";
        std::string from = "qj";
        int n = 0;
        for (const std::string& v : via) {
            s.points.push_back({v, q.x - 0.1, q.y + 0.1});
            s.constraints.push_back({"cc" + std::to_string(n++), T::Coincident, {from, v}, 0.0, true});
            from = v;
        }
        s.constraints.push_back({"cc" + std::to_string(n), T::Coincident, {from, "qk"}, 0.0, true});
        return s;
    };
    for (const std::vector<std::string>& via : {std::vector<std::string>{}, {"x"}, {"x", "y"}}) {
        CAPTURE(via.size());
        const Sketch s = split(via);
        const Constraint& o = *std::find_if(s.constraints.begin(), s.constraints.end(), [](const Constraint& c) { return c.id == "o"; });
        CHECK(planOffset(s, o).size() == rows);
        const SolveResult r = solve(s);
        CHECK(r.status == SolveStatus::Solved);
        CHECK(r.redundant.empty());
        CHECK(r.conflicting.empty());
        CHECK(r.dof == base.dof);
        CHECK(checkConstraints(r.geometry).maxResidual < kExact);
    }
}
