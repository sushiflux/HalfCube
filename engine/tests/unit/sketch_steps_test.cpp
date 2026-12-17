// Sketches whose dimensions move a small figure by many times its own size: the solve leads the dimensions there in steps
// (sketch/sketch_steps.hpp) when the direct solve finds nothing or turns the figure over. The places expected here are worked out by
// hand from the dimensions: the figure as drawn, moved and scaled, the same way round.
#include "core/errors.hpp"
#include "sketch/sketch_check.hpp"
#include "sketch/sketch_solver.hpp"
#include "sketch/sketch_steps.hpp"

#include <doctest/doctest.h>

#include <chrono>
#include <cmath>
#include <numbers>
#include <string>
#include <vector>

using namespace hc::sketch;

namespace {

constexpr double kPi = std::numbers::pi;

std::string num(const char* p, int i) { return p + std::to_string(i); }

// A regular hexagon across corners 2 r about (at, at), held by a polygon constraint, its centre by two dimensions, one corner level with
// the centre and the distance of two opposite sides.
Sketch hexagon(double at, double r) {
    Sketch s;
    s.points.push_back({"c", at, at});
    s.circles.push_back({"k", "c", r, true});
    for (int i = 0; i < 6; ++i) s.points.push_back({num("p", i), at + r * std::cos(i * kPi / 3), at + r * std::sin(i * kPi / 3)});
    for (int i = 0; i < 6; ++i) s.lines.push_back({num("l", i), num("p", i), num("p", (i + 1) % 6)});
    s.constraints = {{"poly", ConstraintType::Polygon, {"k", "l0", "l1", "l2", "l3", "l4", "l5"}},
                     {"x", ConstraintType::DistanceX, {"@origin", "c"}, at},
                     {"y", ConstraintType::DistanceY, {"@origin", "c"}, at},
                     {"level", ConstraintType::DistanceY, {"c", "p0"}, 0.0},
                     {"flats", ConstraintType::DistanceLineLine, {"l1", "l4"}, r * std::sqrt(3.0)}};
    return s;
}

// A rectangle w by h with its lower left corner at (x, 0).
Sketch rectangle(double x, double w, double h) {
    Sketch s;
    s.points = {{"a", x, 0}, {"b", x + w, 0}, {"c", x + w, h}, {"d", x, h}};
    s.lines = {{"ab", "a", "b"}, {"bc", "b", "c"}, {"cd", "c", "d"}, {"da", "d", "a"}};
    s.constraints = {{"h1", ConstraintType::Horizontal, {"ab"}},           {"h2", ConstraintType::Horizontal, {"cd"}},
                     {"v1", ConstraintType::Vertical, {"bc"}},             {"v2", ConstraintType::Vertical, {"da"}},
                     {"x", ConstraintType::DistanceX, {"@origin", "a"}, x}, {"y", ConstraintType::DistanceY, {"@origin", "a"}, 0.0},
                     {"w", ConstraintType::Distance, {"ab"}, w},           {"h", ConstraintType::Distance, {"bc"}, h}};
    return s;
}

// A corner at (at, at) of two lines of the length `leg` with a rounding of radius r between them.
Sketch rounding(double at, double leg, double r) {
    Sketch s;
    s.points = {{"a", at - leg, at}, {"t1", at - r, at}, {"m", at - r, at - r}, {"t2", at, at - r}, {"b", at, at - leg}};
    s.lines = {{"l1", "a", "t1"}, {"l2", "t2", "b"}};
    s.arcs = {{"arc", "m", "t2", "t1", r}};
    s.constraints = {{"hor", ConstraintType::Horizontal, {"l1"}},
                     {"ver", ConstraintType::Vertical, {"l2"}},
                     {"tan1", ConstraintType::Tangent, {"l1", "arc"}},
                     {"tan2", ConstraintType::Tangent, {"l2", "arc"}},
                     {"r", ConstraintType::Radius, {"arc"}, r},
                     {"x", ConstraintType::DistanceX, {"@origin", "a"}, at - leg},
                     {"y", ConstraintType::DistanceY, {"@origin", "a"}, at},
                     {"dx", ConstraintType::DistanceX, {"a", "b"}, leg},
                     {"dy", ConstraintType::DistanceY, {"b", "a"}, leg}};
    return s;
}

// The sketch with the geometry of `drawn` and the dimensions of `asked`.
Sketch jump(Sketch drawn, const Sketch& asked) {
    drawn.constraints = asked.constraints;
    return drawn;
}

void checkPlaces(const SolveResult& r, const Sketch& wanted) {
    INFO("status " << nameOf(r.status));
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(r.dof == 0);
    for (const Point& p : wanted.points) {
        INFO("point " << p.id);
        CHECK(std::abs(r.geometry.point(p.id)->x - p.x) < 1e-6);
        CHECK(std::abs(r.geometry.point(p.id)->y - p.y) < 1e-6);
    }
    CHECK(checkConstraints(r.geometry).maxResidual <= 1e-7);
}

} // namespace

TEST_CASE("steps: a small hexagon follows a far jump of its place while it shrinks or grows") {
    const double r = 3.0 / std::sqrt(3.0);
    for (const double at : {174.0, 170.0, 160.0, 140.0, 224.0, 20.0, 900.0}) {
        INFO("from 175 to " << at);
        checkPlaces(solve(jump(hexagon(175.0, r), hexagon(at, r * at / 175.0))), hexagon(at, r * at / 175.0));
    }
}

TEST_CASE("steps: a narrow rectangle keeps its side when its place or its width jumps") {
    for (const double x : {-174.0, -140.0, -224.0, 300.0}) {
        INFO("to " << x);
        checkPlaces(solve(jump(rectangle(-175.0, 0.45, 36.0), rectangle(x, 0.45, 36.0))), rectangle(x, 0.45, 36.0));
        checkPlaces(solve(jump(rectangle(-175.0, 0.45, 36.0), rectangle(x, 4.5, 12.0))), rectangle(x, 4.5, 12.0));
    }
}

TEST_CASE("steps: a small rounding keeps its radius when the corner it sits in jumps") {
    for (const double at : {190.0, 120.0, 40.0, 400.0}) {
        INFO("to " << at);
        checkPlaces(solve(jump(rounding(175.0, 8.0, 0.5), rounding(at, 8.0 * at / 175.0, 0.5 * at / 175.0))), rounding(at, 8.0 * at / 175.0, 0.5 * at / 175.0));
    }
}

TEST_CASE("steps: what the direct solve finds the right way round is its solution to the last bit") {
    SolveOptions direct;
    direct.inSteps = false;
    for (const double to : {174.9, 175.5, 176.0}) {
        const Sketch s = jump(rectangle(175.0, 30.0, 20.0), rectangle(to, 31.0, 22.0));
        const SolveResult a = solve(s), b = solve(s, direct);
        REQUIRE(b.status == SolveStatus::Solved);
        REQUIRE(a.status == SolveStatus::Solved);
        for (std::size_t i = 0; i < a.geometry.points.size(); ++i) {
            CHECK(a.geometry.points[i].x == b.geometry.points[i].x);
            CHECK(a.geometry.points[i].y == b.geometry.points[i].y);
        }
    }
}

TEST_CASE("steps: dimensions that cannot hold together are refused as before, and the geometry stays") {
    // A triangle with the sides 10, 10 and 15 that shall become 10, 10 and 25.
    Sketch s;
    const double h = std::sqrt(100.0 - 56.25);
    s.points = {{"a", 0, 0}, {"b", 15, 0}, {"c", 7.5, h}};
    s.lines = {{"ab", "a", "b"}, {"bc", "b", "c"}, {"ca", "c", "a"}};
    s.constraints = {{"fa", ConstraintType::Fix, {"a"}},
                     {"hor", ConstraintType::Horizontal, {"ab"}},
                     {"d1", ConstraintType::Distance, {"ab"}, 25.0},
                     {"d2", ConstraintType::Distance, {"bc"}, 10.0},
                     {"d3", ConstraintType::Distance, {"ca"}, 10.0}};
    SolveOptions direct;
    direct.inSteps = false;
    const SolveResult before = solve(s, direct);
    const SolveResult r = solve(s);
    CHECK(r.status != SolveStatus::Solved);
    CHECK(r.status == before.status);
    CHECK(r.conflicting == before.conflicting);
    CHECK(r.geometry.point("b")->x == 15.0);
}

TEST_CASE("steps: only a sketch that holds in everything but its dimensions has a way to follow") {
    const Sketch moved = jump(rectangle(-175.0, 0.45, 36.0), rectangle(-140.0, 0.45, 36.0));
    const auto way = detail::dimensionWay(moved);
    REQUIRE(way.has_value());
    REQUIRE(way->changes.size() == 1);
    CHECK(way->changes[0].from == -175.0);
    CHECK(way->placed(moved, moved, 0.5).constraints[4].value == doctest::Approx(-157.5));
    CHECK_FALSE(detail::dimensionWay(rectangle(-175.0, 0.45, 36.0)).has_value());
    // A corner that was pulled away: a vertical line does not hold either.
    Sketch pulled = moved;
    pulled.points[2].x += 3.0;
    CHECK_FALSE(detail::dimensionWay(pulled).has_value());
}

TEST_CASE("steps: a figure turned over is told from one that only moved, grew or turned a little") {
    const Sketch was = rectangle(10.0, 4.0, 8.0);
    CHECK_FALSE(detail::turnedOver(was, rectangle(-90.0, 40.0, 2.0)));
    Sketch mirrored = was;
    for (Point& p : mirrored.points) p.x = 20.0 - p.x;
    CHECK(detail::turnedOver(was, mirrored));
    Sketch turned = was;
    for (Point& p : turned.points) {
        const double x = p.x, y = p.y;
        p.x = x * std::cos(0.5) - y * std::sin(0.5);
        p.y = x * std::sin(0.5) + y * std::cos(0.5);
    }
    CHECK_FALSE(detail::turnedOver(was, turned));
    Sketch side;
    side.points = {{"p", 3, 5}, {"a", 0, 0}, {"b", 10, 0}};
    side.lines = {{"l", "a", "b"}};
    side.constraints = {{"d", ConstraintType::DistancePointLine, {"p", "l"}, 5.0}};
    Sketch below = side;
    below.points[0].y = -5.0;
    CHECK(detail::turnedOver(side, below));
}

TEST_CASE("steps: a cancel is seen on the way") {
    SolveOptions options;
    int asked = 0;
    const Sketch s = jump(rectangle(-175.0, 0.45, 36.0), rectangle(-140.0, 0.45, 36.0));
    options.cancelled = [&] { return ++asked < 0; };
    REQUIRE(solve(s, options).status == SolveStatus::Solved);
    const int all = asked;
    for (int stopAt = 1; stopAt <= all; ++stopAt) {
        asked = 0;
        options.cancelled = [&] { return ++asked >= stopAt; };
        CHECK_THROWS_AS(solve(s, options), hc::EngineError);
    }
}
