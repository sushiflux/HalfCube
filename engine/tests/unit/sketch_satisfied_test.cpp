// A solved sketch meets every constraint it was accepted with. planegcs maps a parallel or perpendicular between two lines to the dot or
// cross product of their directions; that product also vanishes when a line shrinks to nearly nothing, so a perpendicular against an
// angle dimension of 89.7 degrees could be "solved" by collapsing a line, and the sketch was answered as solved. The engine writes both as
// angle rows (lockedLineAngle) and measures every solution again before it counts (unsatisfiedBy).
#include "core/engine.hpp"
#include "features/sketch.hpp"
#include "generated/protocol.hpp"
#include "sketch/sketch_check.hpp"
#include "sketch/sketch_curves.hpp"
#include "sketch/sketch_solver.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <numbers>
#include <optional>
#include <string>
#include <vector>

using namespace hc::sketch;
using T = ConstraintType;

namespace {

using Ids = std::vector<std::string>;

Constraint con(std::string id, T t, std::vector<std::string> refs, double value = 0.0) {
    Constraint c;
    c.id = std::move(id);
    c.type = t;
    c.refs = std::move(refs);
    c.value = value;
    return c;
}

double deg(double d) { return d * std::numbers::pi / 180.0; }

// Two lines of 10 mm from a corner at the origin, the second at `angleDeg` from the first, with an angle dimension of that value
// between them. separate: each line has its own corner point (c1, c2 at the same place); otherwise both start at c1.
Sketch corner(double angleDeg, bool separate) {
    Sketch s;
    const double a = deg(angleDeg);
    s.points = {{"c1", 0, 0}, {"pa", 10, 0}, {"pb", 10 * std::cos(a), 10 * std::sin(a)}};
    if (separate) s.points.push_back({"c2", 0, 0});
    s.lines = {{"la", "c1", "pa"}, {"lb", separate ? "c2" : "c1", "pb"}};
    s.constraints = {con("ang", T::LineLineAngle, {"la", "lb"}, a)};
    return s;
}

enum class Way { Add, Explain, Propose };

// The sketch with `added` appended: as constraints the user adds (with explain naming the last one), or as proposals.
SolveResult withAdded(Sketch s, const std::vector<Constraint>& added, Way way) {
    SolveOptions o;
    for (const Constraint& c : added) {
        s.constraints.push_back(c);
        if (way == Way::Propose) o.proposals.push_back(c.id);
    }
    if (way == Way::Explain) o.explain = added.back().id;
    return solve(s, o);
}

bool has(const Sketch& s, const std::string& id) {
    return std::any_of(s.constraints.begin(), s.constraints.end(), [&](const Constraint& c) { return c.id == id; });
}

bool names(const std::vector<std::string>& list, const std::string& id) { return std::find(list.begin(), list.end(), id) != list.end(); }

Spline bezier(std::string id, std::vector<std::string> poles) {
    Spline sp;
    sp.id = std::move(id);
    sp.degree = static_cast<int>(poles.size()) - 1;
    sp.poles = std::move(poles);
    sp.knots = {0.0, 1.0};
    sp.mults = {sp.degree + 1, sp.degree + 1};
    return sp;
}

// Angle in degrees from line la to line lb (each from its own corner point).
double lineAngle(const Sketch& g) {
    const Point* c1 = g.point("c1");
    const Point* c2 = g.point("c2") ? g.point("c2") : c1;
    const Point* pa = g.point("pa");
    const Point* pb = g.point("pb");
    const double ux = pa->x - c1->x, uy = pa->y - c1->y, vx = pb->x - c2->x, vy = pb->y - c2->y;
    return std::atan2(ux * vy - uy * vx, ux * vx + uy * vy) * 180.0 / std::numbers::pi;
}

double length(const Sketch& g, const std::string& line) {
    const Line* l = g.line(line);
    return std::hypot(g.point(l->p2)->x - g.point(l->p1)->x, g.point(l->p2)->y - g.point(l->p1)->y);
}

// The contradiction of `added.back()` with the angle dimension, on all three ways: adding it is refused as conflicting with both named
// (geometry as sent), explain names the angle dimension, and as a proposal it is dropped while the rest is kept and solved.
void checkContradiction(const Sketch& s, const std::vector<Constraint>& added, double angleDeg) {
    const std::string& last = added.back().id;
    const SolveResult r = withAdded(s, added, Way::Add);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(r.conflicting == Ids{"ang", last});
    CHECK_FALSE(r.unsatisfied.has_value());  // planegcs names the pair itself; measuring the solution is the second line of defence
    CHECK(lineAngle(r.geometry) == doctest::Approx(angleDeg).epsilon(1e-9));
    CHECK(length(r.geometry, "la") == doctest::Approx(10.0));
    const std::optional<hc::protocol::Problem> problem = hc::features::solveProblem(r);
    REQUIRE(problem.has_value());
    CHECK(problem->code == std::string(hc::protocol::problem::kSketchConflicting));

    const SolveResult e = withAdded(s, added, Way::Explain);
    CHECK(e.status == SolveStatus::Conflicting);
    REQUIRE(e.explained.has_value());
    CHECK(*e.explained == Ids{"ang"});

    const SolveResult p = withAdded(s, added, Way::Propose);
    CHECK(p.status == SolveStatus::Solved);
    CHECK(p.dropped == Ids{last});
    CHECK_FALSE(has(p.geometry, last));
    for (std::size_t i = 0; i + 1 < added.size(); ++i) CHECK(has(p.geometry, added[i].id));
    CHECK(lineAngle(p.geometry) == doctest::Approx(angleDeg).epsilon(1e-9));
    CHECK(length(p.geometry, "la") == doctest::Approx(10.0));
    CHECK_FALSE(unsatisfiedBy(p.geometry).has_value());
}

} // namespace

TEST_CASE("satisfied: a perpendicular against an angle dimension of 89.7 degrees at a corner of two points is conflicting, not solved") {
    // Two points at one place, an angle dimension of 89.7 degrees, then coincident and perpendicular. Before, planegcs shrank line la to
    // about 1e-7 mm (the product of the directions vanished), dropped nothing and answered solved at 89.7 degrees.
    checkContradiction(corner(89.7, true), {con("co", T::Coincident, {"c1", "c2"}), con("pp", T::Perpendicular, {"la", "lb"})}, 89.7);
}

TEST_CASE("satisfied: the neighbours of the finding are conflicting too, with separate corner points and with one shared point") {
    for (const bool separate : {true, false}) {
        CAPTURE(separate);
        const auto plus = [separate](const Constraint& c) {
            std::vector<Constraint> v;
            if (separate) v.push_back(con("co", T::Coincident, {"c1", "c2"}));
            v.push_back(c);
            return v;
        };
        for (const double angle : {89.7, 90.3, -89.7}) {
            CAPTURE(angle);
            checkContradiction(corner(angle, separate), plus(con("pp", T::Perpendicular, {"la", "lb"})), angle);
        }
        for (const double angle : {0.3, -0.3, 179.7}) {
            CAPTURE(angle);
            checkContradiction(corner(angle, separate), plus(con("par", T::Parallel, {"la", "lb"})), angle);
        }
    }
}

TEST_CASE("satisfied: lines apart and lines against a fixed axis contradict an angle dimension the same way") {
    // Without any corner: the directions contradict each other all the same.
    Sketch apart = corner(89.7, true);
    apart.points[3] = {"c2", 30, 5};
    apart.points[2] = {"pb", 30 + 10 * std::cos(deg(89.7)), 5 + 10 * std::sin(deg(89.7))};
    SolveResult r = withAdded(apart, {con("pp", T::Perpendicular, {"la", "lb"})}, Way::Add);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(r.conflicting == Ids{"ang", "pp"});

    Sketch s;
    s.points = {{"p1", 0, 0}, {"p2", 10 * std::cos(deg(0.3)), 10 * std::sin(deg(0.3))}};
    s.lines = {{"l", "p1", "p2"}};
    s.constraints = {con("ang", T::LineLineAngle, {"@axisU", "l"}, deg(0.3))};
    r = withAdded(s, {con("par", T::Parallel, {"l", "@axisU"})}, Way::Add);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(r.conflicting == Ids{"ang", "par"});
    r = withAdded(s, {con("pp", T::Perpendicular, {"@axisV", "l"})}, Way::Propose);
    CHECK(r.status == SolveStatus::Solved);
    CHECK(r.dropped == Ids{"pp"});
}

TEST_CASE("satisfied: a tangent between a line and an arc or circle against an angle dimension 0.3 degrees off is conflicting") {
    // The arc about the fixed centre c runs counter-clockwise from the fixed point j (10, 0) to (0, 10): its tangent at j is vertical. The
    // line from j (or from j2, coincident with j) is dimensioned at 89.7 degrees against the u axis.
    const double a = deg(89.7);
    for (const bool separate : {false, true}) {
        CAPTURE(separate);
        Sketch s;
        s.points = {{"c", 0, 0}, {"j", 10, 0}, {"e", 0, 10}, {"q", 10 + 10 * std::cos(a), 10 * std::sin(a)}};
        if (separate) s.points.push_back({"j2", 10, 0});
        s.arcs = {{"arc", "c", "j", "e", 10.0}};
        s.lines = {{"lt", separate ? "j2" : "j", "q"}};
        s.constraints = {con("fc", T::Fix, {"c"}), con("fj", T::Fix, {"j"}), con("ang", T::LineLineAngle, {"@axisU", "lt"}, a)};
        if (separate) s.constraints.push_back(con("co", T::Coincident, {"j", "j2"}));
        const SolveResult r = withAdded(s, {con("tg", T::Tangent, {"lt", "arc"})}, Way::Add);
        CHECK(r.status == SolveStatus::Conflicting);
        CHECK(names(r.conflicting, "tg"));
        CHECK(names(r.conflicting, "ang"));
        const SolveResult p = withAdded(s, {con("tg", T::Tangent, {"lt", "arc"})}, Way::Propose);
        CHECK(p.status == SolveStatus::Solved);
        CHECK(p.dropped == Ids{"tg"});
    }
    // No joint: a line through the fixed point (-20, 10) at 0.3 degrees misses the fixed circle of radius 10 by about 0.1 mm.
    Sketch s;
    s.points = {{"c", 0, 0}, {"p", -20, 10}, {"q", -20 + 40 * std::cos(deg(0.3)), 10 + 40 * std::sin(deg(0.3))}};
    s.circles = {{"k", "c", 10.0}};
    s.lines = {{"lt", "p", "q"}};
    s.constraints = {con("fk", T::Fix, {"k"}), con("fp", T::Fix, {"p"}), con("ang", T::LineLineAngle, {"@axisU", "lt"}, deg(0.3))};
    const SolveResult r = withAdded(s, {con("tg", T::Tangent, {"lt", "k"})}, Way::Add);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(names(r.conflicting, "tg"));
    const SolveResult p = withAdded(s, {con("tg", T::Tangent, {"lt", "k"})}, Way::Propose);
    CHECK(p.status == SolveStatus::Solved);
    CHECK(p.dropped == Ids{"tg"});
}

TEST_CASE("satisfied: a parallel or perpendicular that agrees with the geometry still solves, keeping the side each line is on") {
    // Drawn at -88 degrees the perpendicular locks -90, so lb stays below la; drawn at 178 degrees the parallel locks 180 (antiparallel).
    for (const double drawn : {-88.0, 92.0}) {
        CAPTURE(drawn);
        Sketch s = corner(drawn, false);
        s.constraints = {con("f", T::Fix, {"la"}), con("pp", T::Perpendicular, {"la", "lb"})};
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(lineAngle(r.geometry) == doctest::Approx(drawn < 0 ? -90.0 : 90.0).epsilon(1e-9));
        CHECK(r.dof == 1);
    }
    for (const double drawn : {178.0, -3.0}) {
        CAPTURE(drawn);
        Sketch s = corner(drawn, false);
        s.constraints = {con("f", T::Fix, {"la"}), con("par", T::Parallel, {"la", "lb"})};
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(std::abs(lineAngle(r.geometry)) == doctest::Approx(drawn > 90 ? 180.0 : 0.0).epsilon(1e-9));
    }
    // An angle dimension of exactly 90 degrees and a perpendicular repeat each other: redundant, not conflicting.
    const SolveResult same = withAdded(corner(90.0, false), {con("pp", T::Perpendicular, {"la", "lb"})}, Way::Add);
    CHECK(same.status == SolveStatus::Redundant);
    CHECK(same.conflicting.empty());
    // Perpendicular to the u axis turns a line drawn at 80 degrees upright.
    Sketch up;
    up.points = {{"p1", 0, 0}, {"p2", 10 * std::cos(deg(80)), 10 * std::sin(deg(80))}};
    up.lines = {{"l", "p1", "p2"}};
    up.constraints = {con("pp", T::Perpendicular, {"l", "@axisU"})};
    const SolveResult r = solve(up);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(std::abs(r.geometry.point("p2")->x - r.geometry.point("p1")->x) < 1e-9);
    CHECK(r.geometry.point("p2")->y > r.geometry.point("p1")->y);
}

TEST_CASE("satisfied: horizontal and vertical against an angle dimension of 89.7 degrees are named as conflicting when explained") {
    // la is horizontal already, lb stands at 89.7 degrees: a vertical on lb cannot hold together with the horizontal on la and the angle
    // dimension. planegcs sees no dependency at this geometry (the rows are 0.3 degrees apart) and its solve fails; with explain the
    // engine finds the contradiction by solving and names it.
    Sketch s = corner(89.7, false);
    s.constraints.push_back(con("h", T::Horizontal, {"la"}));
    REQUIRE(solve(s).status == SolveStatus::Solved);
    const SolveResult e = withAdded(s, {con("v", T::Vertical, {"lb"})}, Way::Explain);
    CHECK(e.status == SolveStatus::Conflicting);
    CHECK(e.conflicting == Ids{"ang", "h", "v"});
    REQUIRE(e.explained.has_value());
    CHECK(*e.explained == Ids{"ang", "h"});
    CHECK(lineAngle(e.geometry) == doctest::Approx(89.7).epsilon(1e-9));
    const std::optional<hc::protocol::Problem> problem = hc::features::solveProblem(e);
    REQUIRE(problem.has_value());
    CHECK(problem->code == std::string(hc::protocol::problem::kSketchConflicting));
    REQUIRE(problem->refs.has_value());
    CHECK(*problem->refs == Ids{"ang", "h", "v"});
    // Without explain (a rebuild) nothing is searched: not solved, as before.
    const SolveResult a = withAdded(s, {con("v", T::Vertical, {"lb"})}, Way::Add);
    CHECK(a.status != SolveStatus::Solved);
    CHECK(lineAngle(a.geometry) == doctest::Approx(89.7).epsilon(1e-9));
    // As a proposal it is dropped.
    const SolveResult p = withAdded(s, {con("v", T::Vertical, {"lb"})}, Way::Propose);
    CHECK(p.status == SolveStatus::Solved);
    CHECK(p.dropped == Ids{"v"});

    // The other way round: lb vertical already, la at 0.3 degrees, a horizontal on la.
    Sketch t;
    t.points = {{"c1", 0, 0}, {"pa", 10 * std::cos(deg(0.3)), 10 * std::sin(deg(0.3))}, {"pb", 0, 10}};
    t.lines = {{"la", "c1", "pa"}, {"lb", "c1", "pb"}};
    t.constraints = {con("ang", T::LineLineAngle, {"la", "lb"}, deg(89.7)), con("v", T::Vertical, {"lb"})};
    REQUIRE(solve(t).status == SolveStatus::Solved);
    const SolveResult f = withAdded(t, {con("h", T::Horizontal, {"la"})}, Way::Explain);
    CHECK(f.status == SolveStatus::Conflicting);
    CHECK(f.conflicting == Ids{"ang", "v", "h"});
    REQUIRE(f.explained.has_value());
    CHECK(*f.explained == Ids{"ang", "v"});
}

TEST_CASE("satisfied: a point on a spline that comes back close to itself is measured on its own branch") {
    // A cubic Bezier hairpin: out along y = 0 to about x = 70 and back about 0.05 mm above. The check projects a point onto the curve by
    // samples and a refinement; a point between two samples lies nearer to a sample of the other branch than to one of its own.
    Sketch s;
    s.points = {{"p0", 0, 0}, {"p1", 120, 0}, {"p2", 80, 0.06}, {"p3", 0, 0.06}};
    s.splines = {bezier("sp", {"p0", "p1", "p2", "p3"})};
    const SplineShape shape = splineShape(s, s.splines[0]);
    int misses = 0;
    double worst = 0.0;
    for (int i = 1; i < 2000; ++i) {
        const Vec2 p = shape.value(i / 2000.0);
        const double d = distanceToCurve(shape, p);
        worst = std::max(worst, d);
        if (d > 1e-9) ++misses;
    }
    MESSAGE("hairpin: " << misses << " of 1999 points on the curve measured off it, worst " << worst << " mm");
    CHECK(misses == 0);

    // Through solve(): a point on the fixed hairpin, at places along both branches, is solved and never refused.
    for (const double u : {0.05, 0.13, 0.21, 0.29, 0.37, 0.61, 0.73, 0.81, 0.89, 0.97}) {
        CAPTURE(u);
        Sketch t = s;
        const Vec2 p = shape.value(u);
        t.points.push_back({"q", p.x, p.y});
        t.constraints = {con("fs", T::Fix, {"sp"}), con("on", T::PointOnSpline, {"q", "sp"})};
        const SolveResult r = solve(t);
        CHECK(r.status == SolveStatus::Solved);
        CHECK_FALSE(r.unsatisfied.has_value());
    }
}

TEST_CASE("satisfied: a solution is measured again; what it does not meet is named and never answered as solved") {
    // unsatisfiedBy on given geometry: everything met; an angle 0.3 degrees off; a perpendicular on a line without length (no direction).
    Sketch s = corner(90.0, false);
    s.constraints.push_back(con("pp", T::Perpendicular, {"la", "lb"}));
    CHECK_FALSE(unsatisfiedBy(s).has_value());
    s.constraints[0].value = deg(89.7);
    std::optional<Unsatisfied> u = unsatisfiedBy(s);
    REQUIRE(u.has_value());
    CHECK(u->constraints == Ids{"ang"});
    CHECK(u->worst == "ang");
    CHECK(u->residual == doctest::Approx(deg(0.3)).epsilon(1e-9));
    s.points[1] = {"pa", 0, 0};
    s.constraints = {con("pp", T::Perpendicular, {"la", "lb"})};
    u = unsatisfiedBy(s);
    REQUIRE(u.has_value());
    CHECK(u->constraints == Ids{"pp"});
    CHECK(u->residual == 1.0);
    // Only an internal equation of a curve (an arc end off its circle): nothing to name.
    Sketch arc;
    arc.points = {{"m", 0, 0}, {"a0", 10, 0}, {"a1", 0, 10.5}};
    arc.arcs = {{"arc", "m", "a0", "a1", 10.0}};
    u = unsatisfiedBy(arc);
    REQUIRE(u.has_value());
    CHECK(u->constraints.empty());
    CHECK(u->worst == "arc arc");

    // solve(): a perpendicular on a line without length is never solved (it keeps planegcs' product, which has no scale there; planegcs or
    // the measuring refuses it), geometry as sent.
    Sketch z = corner(89.7, false);
    z.points[1] = {"pa", 0, 0};
    z.constraints = {con("pp", T::Perpendicular, {"la", "lb"})};
    const SolveResult r = solve(z);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(r.conflicting == Ids{"pp"});
    CHECK(r.geometry.point("pb")->x == z.point("pb")->x);

    // The problem the app gets for a solution that does not meet constraints: sketch_conflicting naming them; only an internal equation:
    // sketch_unsolvable.
    SolveResult fake;
    fake.status = SolveStatus::Conflicting;
    fake.conflicting = {"pp"};
    fake.unsatisfied = Unsatisfied{{"pp"}, "pp", 0.005};
    const std::optional<hc::protocol::Problem> problem = hc::features::solveProblem(fake);
    REQUIRE(problem.has_value());
    CHECK(problem->code == std::string(hc::protocol::problem::kSketchConflicting));
    REQUIRE(problem->refs.has_value());
    CHECK(*problem->refs == Ids{"pp"});
    fake.unsatisfied = Unsatisfied{{}, "arc arc", 0.5};
    fake.status = SolveStatus::Failed;
    CHECK(hc::features::solveProblem(fake)->code == std::string(hc::protocol::problem::kSketchUnsolvable));
}

namespace {

// A line of about 10 mm, slightly tilted, from a to b.
Sketch tiltedLine() {
    Sketch s;
    s.points = {{"a", 0, 0}, {"b", 10, 1}};
    s.lines = {{"l", "a", "b"}};
    return s;
}

std::optional<std::string> problemCode(const SolveResult& r) {
    const std::optional<hc::protocol::Problem> p = hc::features::solveProblem(r);
    return p ? std::optional<std::string>(p->code) : std::nullopt;
}

} // namespace

TEST_CASE("collapse: horizontal and vertical on one line shrink it to nothing; that is refused, explained as a conflict, dropped as a proposal") {
    for (const bool hFirst : {true, false}) {
        CAPTURE(hFirst);
        Sketch s = tiltedLine();
        const Constraint first = hFirst ? con("h", T::Horizontal, {"l"}) : con("v", T::Vertical, {"l"});
        const Constraint second = hFirst ? con("v", T::Vertical, {"l"}) : con("h", T::Horizontal, {"l"});
        s.constraints = {first};
        REQUIRE(solve(s).status == SolveStatus::Solved);

        // Added without explain (a rebuild): never solved; the line is named, the geometry stays as sent.
        const SolveResult a = withAdded(s, {second}, Way::Add);
        CHECK(a.status == SolveStatus::Failed);
        REQUIRE(a.collapsed.has_value());
        CHECK(a.collapsed->curve == "l");
        CHECK(length(a.geometry, "l") == doctest::Approx(std::hypot(10.0, 1.0)));
        CHECK(problemCode(a) == std::string(hc::protocol::problem::kSketchUnsolvable));

        // With explain: conflicting, both named, the other one explained.
        const SolveResult e = withAdded(s, {second}, Way::Explain);
        CHECK(e.status == SolveStatus::Conflicting);
        CHECK(e.conflicting == Ids{first.id, second.id});
        REQUIRE(e.explained.has_value());
        CHECK(*e.explained == Ids{first.id});
        CHECK_FALSE(e.collapsed.has_value());
        CHECK(problemCode(e) == std::string(hc::protocol::problem::kSketchConflicting));
        CHECK(length(e.geometry, "l") == doctest::Approx(std::hypot(10.0, 1.0)));

        // As a proposal it is dropped; the first one stays and holds.
        const SolveResult p = withAdded(s, {second}, Way::Propose);
        CHECK(p.status == SolveStatus::Solved);
        CHECK(p.dropped == Ids{second.id});
        CHECK(length(p.geometry, "l") > 0.9);  // horizontal: about 10 mm, vertical: 1 mm
    }
    // Both at once in a document that already holds them: never solved.
    Sketch both = tiltedLine();
    both.constraints = {con("h", T::Horizontal, {"l"}), con("v", T::Vertical, {"l"})};
    const SolveResult r = solve(both);
    CHECK(r.status != SolveStatus::Solved);
    CHECK(r.collapsed.has_value());
}

namespace {

// The tilted line after the first constraint was solved: exactly horizontal (or vertical), as the application keeps it.
Sketch solvedLine(const Constraint& first) {
    Sketch s = tiltedLine();
    s.constraints = {first};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    return r.geometry;
}

} // namespace

TEST_CASE("collapse: the second of horizontal and vertical on a line the first one already solved is explained as a conflict with the first") {
    // The line the application sends is the solution of the first constraint, so it lies exactly along an axis. The second constraint
    // alone, solved from there, shrinks the line to nothing as well (its row moves only the coordinates across the line), so the search
    // must not take that start as proof that the second one fails on its own.
    for (const bool hFirst : {true, false}) {
        CAPTURE(hFirst);
        const Constraint first = hFirst ? con("h", T::Horizontal, {"l"}) : con("v", T::Vertical, {"l"});
        const Constraint second = hFirst ? con("v", T::Vertical, {"l"}) : con("h", T::Horizontal, {"l"});
        const Sketch s = solvedLine(first);
        const double drawn = length(s, "l");
        REQUIRE(drawn > 0.9);

        const SolveResult a = withAdded(s, {second}, Way::Add);
        CHECK(a.status == SolveStatus::Failed);
        CHECK(a.collapsed.has_value());

        const SolveResult e = withAdded(s, {second}, Way::Explain);
        CHECK(e.status == SolveStatus::Conflicting);
        CHECK(e.conflicting == Ids{first.id, second.id});
        REQUIRE(e.explained.has_value());
        CHECK(*e.explained == Ids{first.id});
        CHECK_FALSE(e.collapsed.has_value());
        CHECK(problemCode(e) == std::string(hc::protocol::problem::kSketchConflicting));
        CHECK(length(e.geometry, "l") == doctest::Approx(drawn));

        // Without the first constraint the second one alone still shrinks a line that lies exactly across it: that stays a failure
        // the line is named for, and the search names no constraint of the user's.
        Sketch free = s;
        free.constraints.clear();
        const SolveResult alone = withAdded(free, {second}, Way::Explain);
        CHECK(alone.status == SolveStatus::Failed);
        CHECK(alone.collapsed.has_value());
        CHECK_FALSE(alone.explained.has_value());
    }
}

namespace {

class CaptureOutput : public hc::Output {
public:
    void send(const std::string& header, const std::vector<std::uint8_t>*) override { replies.push_back(hc::Json::parse(header)); }
    std::vector<hc::Json> replies;
};

// An engine driven through its message interface, as the application drives it.
class Client {
public:
    Client() : engine_(out_, hc::EngineOptions{}) {
        call(hc::Json{{"type", "hello"}, {"protocol", hc::protocol::kVersion}, {"protocolId", hc::protocol::kProtocolId}, {"client", "unit test"}});
    }
    hc::Json call(hc::Json msg) {
        msg["id"] = ++id_;
        engine_.receive(msg.dump(), {});
        while (engine_.runNext(false)) {
        }
        REQUIRE_FALSE(out_.replies.empty());
        return out_.replies.back();
    }

private:
    CaptureOutput out_;
    hc::Engine engine_;
    std::int64_t id_ = 0;
};

hc::Json protocolConstraint(const std::string& id, const std::string& kind) { return hc::Json{{"id", id}, {"kind", kind}, {"refs", {"l1"}}}; }

} // namespace

TEST_CASE("collapse through sketch.solve: Horizontal, then Vertical with explain, as the sketch editor sends them, answer conflicting and name the first") {
    // The sketch editor's way (sketch-editor.ts, addConstraint): the free line drawn from (-250, -40) to (-160, -10) gets the first
    // constraint and is solved; the solved points are kept; the second constraint is added and the sketch is solved with explain naming
    // it, diagnose and profiles on. Every combination of diagnose and profiles answers the same.
    const hc::Json plane{{"kind", "originPlane"}, {"plane", "xy"}};
    for (const bool hFirst : {true, false}) {
        CAPTURE(hFirst);
        const std::string firstKind = hFirst ? "horizontal" : "vertical";
        const std::string secondKind = hFirst ? "vertical" : "horizontal";
        Client client;
        hc::Json sketch{{"points", hc::Json::array({{{"id", "p1"}, {"x", -250.0}, {"y", -40.0}}, {{"id", "p2"}, {"x", -160.0}, {"y", -10.0}}})},
                        {"lines", hc::Json::array({{{"id", "l1"}, {"p1", "p1"}, {"p2", "p2"}, {"construction", false}}})},
                        {"circles", hc::Json::array()},
                        {"constraints", hc::Json::array({protocolConstraint("k1", firstKind)})}};
        const hc::Json held = client.call(hc::Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", plane}, {"diagnose", true}, {"profiles", true}, {"explain", "k1"}});
        REQUIRE(held["type"] == "sketchSolveResult");
        REQUIRE(held["status"] == "solved");
        for (const hc::Json& p : held["points"])
            for (hc::Json& q : sketch["points"])
                if (q["id"] == p["id"]) {
                    q["x"] = p["x"];
                    q["y"] = p["y"];
                }
        sketch["constraints"].push_back(protocolConstraint("k2", secondKind));

        for (const bool diagnose : {true, false})
            for (const bool profiles : {true, false}) {
                CAPTURE(diagnose);
                CAPTURE(profiles);
                const hc::Json r = client.call(
                    hc::Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", plane}, {"diagnose", diagnose}, {"profiles", profiles}, {"explain", "k2"}});
                REQUIRE(r["type"] == "sketchSolveResult");
                CHECK(r["status"] == "conflicting");
                CHECK(r["conflicting"] == hc::Json::array({"k1", "k2"}));
                REQUIRE(r.contains("explained"));
                CHECK(r["explained"] == hc::Json::array({"k1"}));
                REQUIRE(r.contains("problem"));
                CHECK(r["problem"]["code"] == hc::protocol::problem::kSketchConflicting);
                // Not solved: the points come back as sent.
                CHECK(r["points"] == held["points"]);
            }
    }
}

TEST_CASE("collapse: a coincidence of both ends of one line, a point of a circle onto its centre, the ends of an arc onto each other") {
    // The document reader takes a coincident constraint between the two end points of one line (they are different points); only the
    // solution shows that the line is gone. Alone it contradicts nothing of the user's, so explain names nothing and the line is named.
    Sketch line = tiltedLine();
    for (const Way way : {Way::Add, Way::Explain}) {
        const SolveResult r = withAdded(line, {con("cc", T::Coincident, {"a", "b"})}, way);
        CHECK(r.status == SolveStatus::Failed);
        REQUIRE(r.collapsed.has_value());
        CHECK(r.collapsed->curve == "l");
        CHECK(problemCode(r) == std::string(hc::protocol::problem::kSketchUnsolvable));
    }
    const SolveResult pl = withAdded(line, {con("cc", T::Coincident, {"a", "b"})}, Way::Propose);
    CHECK(pl.status == SolveStatus::Solved);
    CHECK(pl.dropped == Ids{"cc"});

    // A circle with a point on it; that point made coincident with the centre takes the radius to 0.
    Sketch circle;
    circle.points = {{"m", 0, 0}, {"q", 5, 0}};
    circle.circles = {{"c", "m", 5.0}};
    circle.constraints = {con("on", T::PointOnCircle, {"q", "c"})};
    REQUIRE(solve(circle).status == SolveStatus::Solved);
    const SolveResult ca = withAdded(circle, {con("cq", T::Coincident, {"q", "m"})}, Way::Add);
    CHECK(ca.status == SolveStatus::Failed);
    // planegcs finds no solution here (the row of a point on a circle has no direction at the centre), or one with the radius at 0.
    CHECK_FALSE(ca.unsatisfied.has_value());
    CHECK(ca.geometry.circle("c")->radius == 5.0);
    const SolveResult ce = withAdded(circle, {con("cq", T::Coincident, {"q", "m"})}, Way::Explain);
    CHECK(ce.status == SolveStatus::Conflicting);
    CHECK(ce.conflicting == Ids{"on", "cq"});
    REQUIRE(ce.explained.has_value());
    CHECK(*ce.explained == Ids{"on"});
    CHECK(problemCode(ce) == std::string(hc::protocol::problem::kSketchConflicting));
    const SolveResult cp = withAdded(circle, {con("cq", T::Coincident, {"q", "m"})}, Way::Propose);
    CHECK(cp.status == SolveStatus::Solved);
    CHECK(cp.dropped == Ids{"cq"});
    // With a radius dimension as well, the point on the centre is never solved either.
    circle.constraints.push_back(con("r", T::Radius, {"c"}, 5.0));
    REQUIRE(solve(circle).status == SolveStatus::Solved);
    const SolveResult cr = withAdded(circle, {con("cq", T::Coincident, {"q", "m"})}, Way::Explain);
    CHECK(cr.status != SolveStatus::Solved);
    CHECK(cr.geometry.circle("c")->radius == 5.0);

    // An arc whose two ends are made coincident has no opening left.
    Sketch arc;
    arc.points = {{"m", 0, 0}, {"s", 5, 0}, {"e", 0, 5}};
    arc.arcs = {{"k", "m", "s", "e", 5.0}};
    const SolveResult ka = withAdded(arc, {con("se", T::Coincident, {"s", "e"})}, Way::Add);
    CHECK(ka.status != SolveStatus::Solved);
    CHECK(ka.geometry.point("e")->y == 5.0);
}

TEST_CASE("collapse: a drag that would shrink a line to nothing is refused as a whole; one that keeps a little of it is not") {
    Sketch s;
    s.points = {{"a", 0, 0}, {"b", 10, 0}, {"c", 10, 10}};
    s.lines = {{"l", "a", "b"}, {"m", "b", "c"}};
    s.constraints = {con("fa", T::Fix, {"a"}), con("h", T::Horizontal, {"l"}), con("v", T::Vertical, {"m"})};
    REQUIRE(solve(s).status == SolveStatus::Solved);
    SolveOptions onto;
    onto.drag = {{"b", 0, 0}};
    const SolveResult r = solve(s, onto);
    CHECK(r.status == SolveStatus::Failed);
    REQUIRE(r.collapsed.has_value());
    CHECK(r.collapsed->curve == "l");
    REQUIRE(r.drag.has_value());
    CHECK_FALSE(r.drag->complete);
    CHECK(r.drag->steps == 0);
    CHECK(r.geometry.point("b")->x == 10.0);

    SolveOptions near;
    near.drag = {{"b", 0.5, 0}};
    const SolveResult n = solve(s, near);
    CHECK(n.status == SolveStatus::Solved);
    CHECK_FALSE(n.collapsed.has_value());
    REQUIRE(n.drag.has_value());
    CHECK(n.drag->complete);
    CHECK(n.geometry.point("b")->x == doctest::Approx(0.5).epsilon(1e-9));
}

TEST_CASE("collapse: what stays legitimate - a corner of H and V, a very short dimensioned line or circle, a line without length as sent") {
    // Horizontal and vertical on two lines of one corner.
    Sketch corner2;
    corner2.points = {{"a", 0, 0}, {"b", 10, 1}, {"c", 9, 11}};
    corner2.lines = {{"l", "a", "b"}, {"m", "b", "c"}};
    const SolveResult hv = withAdded(corner2, {con("h", T::Horizontal, {"l"}), con("v", T::Vertical, {"m"})}, Way::Explain);
    CHECK(hv.status == SolveStatus::Solved);
    CHECK_FALSE(hv.collapsed.has_value());

    // A line dimensioned to 1 micrometre and a circle of radius 1 micrometre: above the tolerance, kept.
    Sketch tiny = tiltedLine();
    tiny.points.push_back({"m", 20, 0});
    tiny.circles = {{"c", "m", 1.0}};
    tiny.constraints = {con("d", T::Distance, {"l"}, 1e-3), con("r", T::Radius, {"c"}, 1e-3)};
    const SolveResult t = solve(tiny);
    CHECK(t.status == SolveStatus::Solved);
    CHECK_FALSE(t.collapsed.has_value());
    CHECK(length(t.geometry, "l") == doctest::Approx(1e-3).epsilon(1e-6));

    // A line that has no length in the input already (two points at one place) is not collapsed by solving.
    Sketch zero;
    zero.points = {{"a", 3, 4}, {"b", 3, 4}};
    zero.lines = {{"l", "a", "b"}};
    zero.constraints = {con("h", T::Horizontal, {"l"})};
    const SolveResult z = solve(zero);
    CHECK(z.status == SolveStatus::Solved);
    CHECK_FALSE(z.collapsed.has_value());

    // collapsedCurve on its own: compares the solution with the input.
    Sketch before = tiltedLine(), after = tiltedLine();
    after.points[1] = {"b", 0, 1e-7};
    CHECK(collapsedCurve(before, after).has_value());
    after.points[1] = {"b", 0, 2e-6};
    CHECK_FALSE(collapsedCurve(before, after).has_value());
}
