// An offset wall (a tube: a rounded rectangle and its copy inside or outside) whose place and size jump far, as a formula moves and
// resizes it when a parameter changes: the solve has to find the same figure at the new place, the same way round, and the place it came
// from again on the way back. The places expected here are laid out by hand from the dimensions.
#include "sketch/sketch_check.hpp"
#include "sketch/sketch_solver.hpp"
#include "sketch/sketch_steps.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <string>
#include <vector>

using namespace hc::sketch;
using T = ConstraintType;

namespace {

// The box of a rounded rectangle and its corner radius.
struct Box {
    double x0, y0, x1, y1, r;
    Box in(double d) const { return {x0 + d, y0 + d, x1 - d, y1 - d, r - d}; }
};

// The outline of a rounded rectangle with ids that start with `p`: four lines and four arcs, counter-clockwise; the arcs about the points
// named by `centres` (made here when it is the same prefix).
void outline(Sketch& s, const std::string& p, const std::string& centres, const Box& b) {
    const double r = b.r;
    s.points.insert(s.points.end(), {{p + "1", b.x0 + r, b.y0}, {p + "2", b.x1 - r, b.y0}, {p + "3", b.x1, b.y0 + r}, {p + "4", b.x1, b.y1 - r},
                                     {p + "5", b.x1 - r, b.y1}, {p + "6", b.x0 + r, b.y1}, {p + "7", b.x0, b.y1 - r}, {p + "8", b.x0, b.y0 + r}});
    if (centres == p)
        s.points.insert(s.points.end(), {{p + "mbr", b.x1 - r, b.y0 + r}, {p + "mtr", b.x1 - r, b.y1 - r}, {p + "mtl", b.x0 + r, b.y1 - r}, {p + "mbl", b.x0 + r, b.y0 + r}});
    s.lines.insert(s.lines.end(), {{p + "bottom", p + "1", p + "2"}, {p + "right", p + "3", p + "4"}, {p + "top", p + "5", p + "6"}, {p + "left", p + "7", p + "8"}});
    s.arcs.insert(s.arcs.end(), {{p + "abr", centres + "mbr", p + "2", p + "3", r}, {p + "atr", centres + "mtr", p + "4", p + "5", r},
                                 {p + "atl", centres + "mtl", p + "6", p + "7", r}, {p + "abl", centres + "mbl", p + "8", p + "1", r}});
}

// A rounded rectangle as the rectangle and fillet tools leave it, each side held by its distance from the origin, with its offset copy
// `wall` mm inside (wall above 0) or outside (below 0). The curves of the copy share the centres of the arcs, as the offset tool makes them.
void tube(Sketch& s, const std::string& p, const Box& b, double wall) {
    outline(s, p, p, b);
    outline(s, p + "i", p, b.in(wall));
    const auto add = [&](const std::string& id, T type, std::vector<std::string> refs, double value = 0.0) { s.constraints.push_back({p + id, type, std::move(refs), value, true}); };
    add("h1", T::Horizontal, {p + "bottom"});
    add("h2", T::Horizontal, {p + "top"});
    add("v1", T::Vertical, {p + "right"});
    add("v2", T::Vertical, {p + "left"});
    const char* joints[][2] = {{"bottom", "abr"}, {"right", "abr"}, {"right", "atr"}, {"top", "atr"}, {"top", "atl"}, {"left", "atl"}, {"left", "abl"}, {"bottom", "abl"}};
    for (std::size_t i = 0; i < 8; ++i) add("t" + std::to_string(i), T::Tangent, {p + joints[i][0], p + joints[i][1]});
    for (const char* a : {"abr", "atr", "atl", "abl"}) add(std::string("r") + a, T::Radius, {p + a}, b.r);
    add("db", T::DistancePointLine, {"@origin", p + "bottom"}, std::abs(b.y0));
    add("dt", T::DistancePointLine, {"@origin", p + "top"}, std::abs(b.y1));
    add("dl", T::DistancePointLine, {"@origin", p + "left"}, std::abs(b.x0));
    add("dr", T::DistancePointLine, {"@origin", p + "right"}, std::abs(b.x1));
    std::vector<std::string> refs;
    for (const char* c : {"bottom", "abr", "right", "atr", "top", "atl", "left", "abl"}) refs.insert(refs.end(), {p + c, p + "i" + c});
    add("o", T::Offset, refs, std::abs(wall));
}

// The two legs of a table of the width `width`: 64 x 94 mm, 6 mm rounded, 280 mm in from the ends of the top.
Sketch legs(double width, double wall = 3.0) {
    const double l = width / 2.0 - 280.0;
    Sketch s;
    tube(s, "a", {-l - 32, -47, -l + 32, 47, 6}, wall);
    tube(s, "b", {l - 32, -47, l + 32, 47, 6}, wall);
    return s;
}

// The sketch with the geometry of `drawn` and the dimensions (and pattern spacings) of `asked`.
Sketch jump(Sketch drawn, const Sketch& asked) {
    drawn.constraints = asked.constraints;
    drawn.patterns = asked.patterns;
    return drawn;
}

void checkPlaces(const SolveResult& r, const Sketch& wanted) {
    std::string named;
    for (const std::string& id : r.conflicting) named += " " + id;
    INFO("status " << std::string(nameOf(r.status)) << " conflicting" << named << (r.offsetTurned ? std::string(" turned ") + nameOf(r.offsetTurned->turn) + " " + r.offsetTurned->copy : ""));
    CHECK(r.status == SolveStatus::Solved);
    if (r.status != SolveStatus::Solved) return;
    CHECK(r.dof == 0);
    double off = 0.0;
    for (const Point& p : wanted.points) off = std::max(off, std::hypot(r.geometry.point(p.id)->x - p.x, r.geometry.point(p.id)->y - p.y));
    for (const Arc& a : wanted.arcs) off = std::max(off, std::abs(r.geometry.arc(a.id)->radius - a.radius));
    CHECK(off < 1e-6);
    CHECK(checkConstraints(r.geometry).maxResidual <= 1e-7);
}

// A slot (two lines and two half circles) about (x, y), `length` between the centres, radius r, its offset copy `wall` mm inside or outside.
Sketch slot(double x, double y, double length, double r, double wall) {
    Sketch s;
    const auto ring = [&](const std::string& p, double q) {
        s.points.insert(s.points.end(), {{p + "a", x, y - q}, {p + "b", x + length, y - q}, {p + "c", x + length, y + q}, {p + "d", x, y + q}});
        s.lines.insert(s.lines.end(), {{p + "low", p + "a", p + "b"}, {p + "high", p + "c", p + "d"}});
        s.arcs.insert(s.arcs.end(), {{p + "right", "mr", p + "b", p + "c", q}, {p + "left", "ml", p + "d", p + "a", q}});
    };
    s.points = {{"ml", x, y}, {"mr", x + length, y}};
    ring("", r);
    ring("i", r - wall);
    s.constraints = {{"h", T::Horizontal, {"low"}},
                     {"t1", T::Tangent, {"low", "right"}},
                     {"t2", T::Tangent, {"high", "right"}},
                     {"t3", T::Tangent, {"high", "left"}},
                     {"t4", T::Tangent, {"low", "left"}},
                     {"x", T::DistanceX, {"@origin", "ml"}, x},
                     {"y", T::DistanceY, {"@origin", "ml"}, y},
                     {"l", T::Distance, {"ml", "mr"}, length},
                     {"r", T::Radius, {"left"}, r},
                     {"even", T::EqualArc, {"left", "right"}},
                     {"o", T::Offset, {"low", "ilow", "right", "iright", "high", "ihigh", "left", "ileft"}, std::abs(wall)}};
    return s;
}

// The tube `b` with a copy of the whole of it (source and offset copy) by a pattern: moved by `pitch` along u, or turned half round the origin.
Sketch patterned(const Box& b, double wall, PatternKind kind, double pitch) {
    Sketch s;
    tube(s, "a", b, wall);
    const Sketch source = s;
    const auto image = [&](const Point& p) { return kind == PatternKind::Rectangular ? Point{"k" + p.id, p.x + pitch, p.y} : Point{"k" + p.id, -p.x, -p.y}; };
    Pattern pattern;
    pattern.id = "pattern";
    pattern.kind = kind;
    pattern.count1 = 2;
    pattern.spacing1 = pitch;
    if (kind == PatternKind::Circular) {
        pattern.center = kOrigin;
        pattern.angle = 2.0 * std::numbers::pi;
    }
    PatternInstance copy;
    copy.index = kind == PatternKind::Rectangular ? std::vector<std::int64_t>{1, 0} : std::vector<std::int64_t>{1};
    for (const Point& p : source.points) s.points.push_back(image(p));
    for (const Line& l : source.lines) {
        s.lines.push_back({"k" + l.id, "k" + l.p1, "k" + l.p2});
        pattern.sources.push_back(l.id);
        copy.copies.push_back("k" + l.id);
    }
    for (const Arc& a : source.arcs) {
        s.arcs.push_back({"k" + a.id, "k" + a.center, "k" + a.start, "k" + a.end, a.radius});
        pattern.sources.push_back(a.id);
        copy.copies.push_back("k" + a.id);
    }
    pattern.instances = {copy};
    s.patterns = {pattern};
    return s;
}

// There from the drawn place and back from the solution: the figure it was.
void checkThereAndBack(const Sketch& drawn, const Sketch& asked) {
    const SolveResult there = solve(jump(drawn, asked));
    checkPlaces(there, asked);
    if (there.status == SolveStatus::Solved) checkPlaces(solve(jump(there.geometry, drawn)), drawn);
}

} // namespace

TEST_CASE("offset jump: the two legs of a table follow its width, from every width to every other") {
    const std::vector<double> widths = {800, 1200, 1400, 1500, 1600, 1610, 2000, 2600};
    for (const double wall : {3.0, -3.0})
        for (const double from : widths)
            for (const double to : widths) {
                CAPTURE(wall);
                CAPTURE(from);
                CAPTURE(to);
                checkPlaces(solve(jump(legs(from, wall), legs(to, wall))), legs(to, wall));
            }
}

TEST_CASE("offset jump: a long row of widths, each solved from the one before, ends in the sketch it began with") {
    for (const double wall : {3.0, -3.0}) {
        Sketch at = legs(1600, wall);
        for (const double to : {1500.0, 1400.0, 1200.0, 2000.0, 800.0, 2600.0, 1000.0, 2400.0, 1600.0}) {
            CAPTURE(wall);
            CAPTURE(to);
            const SolveResult r = solve(jump(at, legs(to, wall)));
            checkPlaces(r, legs(to, wall));
            REQUIRE(r.status == SolveStatus::Solved);
            at = r.geometry;
        }
    }
}

TEST_CASE("offset jump: the wall changes together with the place and the size") {
    for (const double side : {1.0, -1.0}) {
        for (const double to : {2.0, 4.5, 8.0}) {
            CAPTURE(side);
            CAPTURE(to);
            Sketch from, asked;
            tube(from, "a", {-552, -47, -488, 47, 12}, side * 3.0);
            tube(asked, "a", {-752, -90, -640, 90, 15}, side * to);
            checkThereAndBack(from, asked);
        }
    }
}

TEST_CASE("offset jump: a slot and its copy inside or outside") {
    for (const double wall : {3.0, -3.0})
        for (const double x : {20.0, 300.0, -900.0, 2400.0}) {
            CAPTURE(wall);
            CAPTURE(x);
            checkThereAndBack(slot(500, 40, 30, 8, wall), slot(x, 25, 55, 11, wall));
            checkThereAndBack(slot(500, 40, 30, 8, wall), slot(x, 400, 12, 5, wall));
        }
}

TEST_CASE("offset jump: a slot with a free second radius is carried along as drawn, not bent on the way") {
    for (const double wall : {3.0, -3.0})
        for (const double x : {20.0, 300.0, 499.0, -900.0, 2400.0}) {
            CAPTURE(wall);
            CAPTURE(x);
            Sketch asked = jump(slot(500, 40, 30, 8, wall), slot(x, 400, 12, 5, wall));
            std::erase_if(asked.constraints, [](const Constraint& c) { return c.id == "even"; });
            const SolveResult r = solve(asked);
            REQUIRE(r.status == SolveStatus::Solved);
            CHECK(r.dof == 1);
            CHECK_FALSE(detail::turnedOver(asked, r.geometry));
            CHECK(checkConstraints(r.geometry).maxResidual <= 1e-7);
            // Nothing holds this radius: it stays in the range of the old and the new size.
            CHECK(r.geometry.arc("right")->radius > 3.5);
            CHECK(r.geometry.arc("right")->radius < 10.0);
        }
}

TEST_CASE("offset jump: an offset wall inside a pattern moves with its copy") {
    for (const double wall : {3.0, -3.0})
        for (const PatternKind kind : {PatternKind::Rectangular, PatternKind::Circular})
            for (const double l : {120.0, 320.0, 420.0, 720.0, 1900.0}) {
                CAPTURE(wall);
                CAPTURE(l);
                CAPTURE(kind == PatternKind::Circular);
                checkThereAndBack(patterned({-552, -47, -488, 47, 6}, wall, kind, 1040), patterned({-l - 32, -47, -l + 32, 47, 6}, wall, kind, 2 * l));
            }
}

TEST_CASE("offset jump: far from the origin in both directions, at rest and after a jump") {
    for (const double far : {3000.0, 9000.0, 60000.0, 250000.0})
        for (const double wall : {3.0, -3.0}) {
            CAPTURE(far);
            CAPTURE(wall);
            Sketch from, asked;
            tube(from, "a", {-far, far, -far + 64, far + 94, 6}, wall);
            tube(asked, "a", {-0.8 * far, 1.1 * far, -0.8 * far + 80, 1.1 * far + 60, 7}, wall);
            checkPlaces(solve(from), from);
            checkThereAndBack(from, asked);
        }
}

TEST_CASE("offset jump: ellipses and splines hold far from the origin as well") {
    // The solver measures its coordinates from the middle of a far figure: the hidden unknowns of curves and the fixed references have to
    // follow. Each figure once near the origin and once far away; the far answer is the near one, moved.
    const auto figure = [](double x, double y) {
        Sketch s;
        s.points = {{"m", x, y}, {"major", x + 30, y}, {"minor", x, y + 12}, {"e", x + 18.2, y + 9.4}, {"a", x, y + 40}, {"b", x + 10, y + 61}, {"c", x + 30, y + 59}, {"d", x + 41, y + 40}, {"on", x + 20, y + 54}};
        s.ellipses = {{"ell", "m", "major", "minor"}};
        s.splines = {{"sp", 3, {"a", "b", "c", "d"}, {0, 1}, {4, 4}}};
        s.constraints = {{"x", T::DistanceX, {"@origin", "m"}, x}, {"y", T::DistanceY, {"@origin", "m"}, y},
                         {"ra", T::MajorRadius, {"ell"}, 31}, {"rb", T::MinorRadius, {"ell"}, 11},
                         {"level", T::DistanceY, {"m", "major"}, 0.0}, {"one", T::PointOnEllipse, {"e", "ell"}}, {"ex", T::DistanceX, {"m", "e"}, 18},
                         {"ax", T::DistanceX, {"m", "a"}, 0}, {"ay", T::DistanceY, {"m", "a"}, 41}, {"bx", T::DistanceX, {"m", "b"}, 10}, {"by", T::DistanceY, {"m", "b"}, 60},
                         {"cx", T::DistanceX, {"m", "c"}, 30}, {"cy", T::DistanceY, {"m", "c"}, 60}, {"dx", T::DistanceX, {"m", "d"}, 40}, {"dy", T::DistanceY, {"m", "d"}, 40},
                         {"ons", T::PointOnSpline, {"on", "sp"}}, {"onx", T::DistanceX, {"m", "on"}, 20}};
        tube(s, "t", {x + 100.271, y + 0.373, x + 131.914, y + 94.618, 5.137}, 1.871);  // the part the solver misses with coordinates this large
        return s;
    };
    SolveOptions direct;
    direct.inSteps = false;
    const SolveResult near = solve(figure(10, 20));
    REQUIRE(near.status == SolveStatus::Solved);
    int missed = 0;  // places where the coordinates measured from the origin find nothing
    for (const auto& [x, y] : {std::pair{-40123.457, 70311.913}, {150217.331, 120098.717}, {-230411.093, -90007.771}, {240033.619, -239871.307}}) {
        CAPTURE(x);
        missed += solve(figure(x, y), direct).status == SolveStatus::Solved ? 0 : 1;
        const SolveResult far = solve(figure(x, y));
        REQUIRE(far.status == SolveStatus::Solved);
        CHECK(near.dof == far.dof);
        for (const Point& p : near.geometry.points) {
            CAPTURE(p.id);
            CHECK(std::abs((far.geometry.point(p.id)->x - x) - (p.x - 10)) < 1e-6);
            CHECK(std::abs((far.geometry.point(p.id)->y - y) - (p.y - 20)) < 1e-6);
        }
    }
    CHECK(missed > 0);
}

TEST_CASE("offset jump: a wall that has no room at the new size stays a conflict that names its own offset, and the sketch stays") {
    const Sketch drawn = legs(1600);
    for (const double to : {1200.0, 1600.0, 2000.0})
        for (const std::string leg : {"a", "b"}) {
            CAPTURE(to);
            CAPTURE(leg);
            // The corners of one leg get a radius of 2 mm, less than its wall of 3 mm.
            Sketch asked = jump(drawn, legs(to));
            for (Constraint& c : asked.constraints)
                if (c.type == T::Radius && c.id.rfind(leg, 0) == 0) c.value = 2.0;
            const SolveResult r = solve(asked);
            CHECK(r.status == SolveStatus::Conflicting);
            CHECK(r.conflicting == std::vector<std::string>{leg + "o"});
            for (const Point& p : drawn.points) CHECK(r.geometry.point(p.id)->x == p.x);
        }
}

TEST_CASE("offset jump: a free corner that finds no solution is never called a contradiction") {
    // One corner radius has no dimension, so nothing contradicts as long as the other corners have room for the wall. A far growth still
    // defeats the solver now and then: the answer is then "no solution found", with nothing named.
    int solved = 0, all = 0;
    for (const double w : {20.0, 35.0, 60.0, 315.0})
        for (const double h : {20.0, 40.0, 73.0, 276.0})
            for (const std::string corner : {"arabr", "aratl"}) {
                const double radius = 0.31 * std::min(w, h) + 0.2;
                if (radius < 6.0) continue;
                CAPTURE(w);
                CAPTURE(h);
                CAPTURE(corner);
                Sketch from, to;
                tube(from, "a", {300, 20, 330, 45, 7.4}, 5.8);
                tube(to, "a", {700, 10, 700 + w, 10 + h, radius}, 5.8);
                Sketch asked = jump(from, to);
                std::erase_if(asked.constraints, [&](const Constraint& c) { return c.id == corner; });
                const SolveResult r = solve(asked);
                ++all;
                solved += r.status == SolveStatus::Solved ? 1 : 0;
                CHECK(r.status != SolveStatus::Conflicting);
                if (r.status == SolveStatus::Solved) CHECK(checkConstraints(r.geometry).maxResidual <= 1e-7);
                else CHECK(r.conflicting.empty());
            }
    MESSAGE(solved << " of " << all << " solved");
    CHECK(solved > 0);
}
