// The work one solve may take (sketch/solver_work.hpp): a sketch that would keep the solver busy for minutes gets a plain answer after a
// bounded amount of work, a drag keeps what it reached, a cancel ends a running factorisation loop, and a sketch that stays within the
// limit is solved to the same bit as without one.
#include "core/engine.hpp"
#include "core/errors.hpp"
#include "features/sketch.hpp"
#include "sketch/sketch_check.hpp"
#include "sketch/sketch_explain.hpp"
#include "sketch/sketch_solver.hpp"
#include "sketch/solver_work.hpp"
#include "timeline_support.hpp"

#include <doctest/doctest.h>

#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <limits>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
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

std::string id(const char* prefix, std::size_t i) { return prefix + std::to_string(i); }

// Numbers in [0, 1), the same on every machine.
class Rolls {
public:
    double next() {
        state_ = state_ * 6364136223846793005ull + 1442695040888963407ull;
        return static_cast<double>(state_ >> 11) / 9007199254740992.0;
    }
    std::size_t below(std::size_t n) { return static_cast<std::size_t>(next() * static_cast<double>(n)); }

private:
    std::uint64_t state_ = 9;
};

Sketch scattered(std::size_t points, Rolls& r) {
    Sketch s;
    for (std::size_t i = 0; i < points; ++i) {
        const double x = r.next() * 1000.0;
        s.points.push_back({id("p", i), x, r.next() * 1000.0});
    }
    return s;
}

// Many arcs that share few points.
Sketch sharedArcs(std::size_t arcs, std::size_t points) {
    Rolls r;
    Sketch s = scattered(points, r);
    for (std::size_t i = 0; i < arcs; ++i) {
        Arc a;
        a.id = id("a", i);
        a.center = id("p", i % points);
        a.start = id("p", (i + 1) % points);
        a.end = id("p", (i + 2) % points);
        const Point *m = s.point(a.center), *b = s.point(a.start);
        a.radius = std::hypot(b->x - m->x, b->y - m->y);
        s.arcs.push_back(a);
    }
    return s;
}

// Distances between points at random, with values that do not fit together.
Sketch wildDistances(std::size_t points, std::size_t distances) {
    Rolls r;
    Sketch s = scattered(points, r);
    for (std::size_t i = 0; i < distances; ++i) {
        const std::size_t a = r.below(points), b = (a + 1 + r.below(points - 1)) % points;
        s.constraints.push_back(con(id("d", i), T::Distance, {id("p", a), id("p", b)}, 1.0 + 1000.0 * r.next()));
    }
    return s;
}

// A chain of half circles, each tangent to the next.
Sketch arcChain(std::size_t arcs) {
    Sketch s;
    s.points.push_back({"p0", 0.0, 100.0});
    for (std::size_t i = 0; i < arcs; ++i) {
        const double x = 10.0 * static_cast<double>(i);
        s.points.push_back({id("m", i), x + 5.0, 100.0 + static_cast<double>((i * 3) % 7) * 0.001});
        s.points.push_back({id("p", i + 1), x + 10.0, 100.0});
        Arc a;
        a.id = id("a", i);
        a.center = id("m", i);
        a.start = i % 2 == 0 ? id("p", i + 1) : id("p", i);
        a.end = i % 2 == 0 ? id("p", i) : id("p", i + 1);
        a.radius = 5.0;
        s.arcs.push_back(a);
        if (i > 0) s.constraints.push_back(con(id("t", i), T::Tangent, {id("a", i - 1), id("a", i)}));
    }
    return s;
}

// A chain of lines, each square to the one before and with its length; the first one is level and its start fixed.
Sketch lineChain(std::size_t lines) {
    Sketch s;
    double x = 0.0, y = 0.0;
    s.points.push_back({"p0", x, y});
    s.constraints.push_back(con("fix", T::Fix, {"p0"}));
    for (std::size_t i = 0; i < lines; ++i) {
        if (i % 2 == 0) x += 5.0;
        else y += i % 4 == 1 ? 10.0 : -10.0;
        s.points.push_back({id("p", i + 1), x + 0.3, y - 0.2});
        s.lines.push_back({id("l", i), id("p", i), id("p", i + 1)});
        if (i == 0) s.constraints.push_back(con("level", T::Horizontal, {"l0"}));
        else s.constraints.push_back(con(id("v", i), T::Perpendicular, {id("l", i - 1), id("l", i)}));
        s.constraints.push_back(con(id("n", i), T::Distance, {id("l", i)}, i % 2 == 0 ? 5.0 : 10.0));
    }
    return s;
}

bool sameBits(const Sketch& a, const Sketch& b) {
    const auto same = [](double x, double y) { return std::memcmp(&x, &y, sizeof x) == 0; };
    if (a.points.size() != b.points.size() || a.arcs.size() != b.arcs.size()) return false;
    for (std::size_t i = 0; i < a.points.size(); ++i)
        if (!same(a.points[i].x, b.points[i].x) || !same(a.points[i].y, b.points[i].y)) return false;
    for (std::size_t i = 0; i < a.arcs.size(); ++i)
        if (!same(a.arcs[i].radius, b.arcs[i].radius)) return false;
    return true;
}

// Sets the most work of a solve for one test.
struct MostWork {
    explicit MostWork(double most) { mostSolverWork() = most; }
    ~MostWork() { mostSolverWork() = kMostSolverWork; }
};

// `s` is given up: a failure of its own kind, nothing moved, and hardly more work than allowed (one iteration, or a diagnosis that was
// refused before it started, can lie beyond).
SolveResult checkStopped(const Sketch& s, SolveOptions options = {}) {
    const SolveResult r = solve(s, options);
    CHECK(r.status == SolveStatus::Failed);
    CHECK(r.tooMuchWork);
    CHECK(r.conflicting.empty());
    CHECK(r.redundant.empty());
    CHECK_FALSE(r.diagnosed);
    CHECK(sameBits(r.geometry, s));
    const auto problem = features::solveProblem(r);
    REQUIRE(problem);
    CHECK(problem->code == protocol::problem::kSketchUnsolvable);
    REQUIRE(problem->values);
    CHECK(problem->values->count("stopped") == 1);
    return r;
}

} // namespace

TEST_CASE("solver work: many arcs on few points are given up with a plain answer, solved and dragged") {
    const Sketch s = sharedArcs(380, 20);
    checkStopped(s);
    CHECK(SolverWorkScope::lastSpent() < 1.1 * kMostSolverWork);
    SolveOptions drag;
    drag.diagnose = false;
    drag.drag = {{"p3", s.points[3].x + 5.0, s.points[3].y}};
    const MostWork less(0.1 * kMostSolverWork);
    const SolveResult r = checkStopped(s, drag);
    REQUIRE(r.drag);
    CHECK(r.drag->steps == 0);
    CHECK_FALSE(r.drag->complete);
    REQUIRE(r.drag->points.size() == 1);
    CHECK_FALSE(r.drag->points[0].moved);
}

TEST_CASE("solver work: many distances that do not fit together are given up with a plain answer") {
    checkStopped(wildDistances(400, 1000));
    CHECK(SolverWorkScope::lastSpent() < 1.1 * kMostSolverWork);
}

TEST_CASE("solver work: far more equations than unknowns are refused before the diagnosis") {
    const auto t0 = std::chrono::steady_clock::now();
    checkStopped(wildDistances(590, 9900));
    CHECK(std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count() < 5.0);
}

TEST_CASE("solver work: sketches drawn like real ones stay within it and are solved to the same bit as without a limit") {
    SolveOptions drag;
    drag.diagnose = false;
    drag.drag = {{"p50", 501.0, 102.0}};
    struct Case {
        const char* name;
        Sketch sketch;
        SolveOptions options;
        double share;  // of the most work, at most
    };
    for (const Case& c : {Case{"199 lines", lineChain(199), {}, 0.05}, Case{"370 lines", lineChain(370), {}, 0.2}, Case{"133 arcs", arcChain(133), {}, 0.1},
                          Case{"100 arcs, dragged", arcChain(100), drag, 0.25}, Case{"30 shared arcs", sharedArcs(30, 12), {}, 0.01}}) {
        CAPTURE(c.name);
        const SolveResult limited = solve(c.sketch, c.options);
        const double spent = SolverWorkScope::lastSpent();
        CHECK(limited.status == SolveStatus::Solved);
        CHECK(spent > 0.0);
        CHECK(spent < c.share * kMostSolverWork);
        const MostWork without(std::numeric_limits<double>::infinity());
        const SolveResult free = solve(c.sketch, c.options);
        CHECK(sameBits(limited.geometry, free.geometry));
        CHECK(limited.dof == free.dof);
        CHECK(limited.freePoints == free.freePoints);
    }
}

TEST_CASE("solver work: a drag that runs out of it keeps the last good step") {
    const Sketch s = arcChain(30);
    SolveOptions far;
    far.diagnose = false;
    far.drag = {{"p15", 150.0 + 20.0, 100.0 + 25.0}};
    const SolveResult whole = solve(s, far);
    REQUIRE(whole.status == SolveStatus::Solved);
    REQUIRE(whole.drag->steps > 1);
    const double all = SolverWorkScope::lastSpent();
    const MostWork half(0.5 * all);
    const SolveResult r = solve(s, far);
    CHECK(r.status == SolveStatus::Solved);
    CHECK_FALSE(r.tooMuchWork);
    CHECK_FALSE(r.drag->complete);
    CHECK(r.drag->steps >= 1);
    CHECK(r.drag->steps < whole.drag->steps);
    CHECK(r.drag->points[0].moved);
    CHECK_FALSE(unsatisfiedBy(r.geometry));
}

TEST_CASE("solver work: a search that runs out of it leaves the answer of the solve") {
    // The repeated length is redundant; which constraints it repeats is the search, which has half of the work.
    Sketch s = lineChain(30);
    s.constraints.push_back(con("again", T::Distance, {"l3"}, 10.0));
    SolveOptions o;
    const SolveResult plain = solve(s, o);
    REQUIRE(plain.status == SolveStatus::Redundant);
    const double alone = SolverWorkScope::lastSpent();
    o.explain = "again";
    const SolveResult named = solve(s, o);
    REQUIRE(named.explained);
    CHECK(*named.explained == std::vector<std::string>{"n3"});
    const MostWork just(1.5 * alone);
    const SolveResult r = solve(s, o);
    CHECK(r.status == SolveStatus::Redundant);
    CHECK(r.redundant == plain.redundant);
    CHECK_FALSE(r.explained);
}

TEST_CASE("solver work: proposals never change what the solve of the sketch itself answers") {
    // Taking less than the most work alone, but more than the most together with the check of the proposals.
    Sketch s = lineChain(200);
    const SolveResult plain = solve(s);
    REQUIRE(plain.status == SolveStatus::Solved);
    const double alone = SolverWorkScope::lastSpent();
    s.constraints.push_back(con("again", T::Parallel, {"l0", "l2"}));  // repeats what the chain holds already: left out
    SolveOptions o;
    o.proposals = {"again"};
    const MostWork just(1.2 * alone);
    const SolveResult r = solve(s, o);
    CHECK(r.status == SolveStatus::Solved);
    CHECK_FALSE(r.tooMuchWork);
    CHECK(r.dropped == std::vector<std::string>{"again"});
    CHECK(sameBits(r.geometry, plain.geometry));
    CHECK(r.dof == plain.dof);
}

TEST_CASE("solver work: a sketch too large to check proposals on is solved without them") {
    Sketch s = lineChain(450);
    const SolveResult plain = solve(s);
    REQUIRE(plain.status == SolveStatus::Solved);
    s.constraints.push_back(con("again", T::Parallel, {"l0", "l2"}));
    SolveOptions o;
    o.proposals = {"again"};
    const SolveResult r = solve(s, o);
    CHECK(r.status == SolveStatus::Solved);
    CHECK(r.proposalsCut);
    CHECK(r.dropped == std::vector<std::string>{"again"});
    CHECK(sameBits(r.geometry, plain.geometry));
}

TEST_CASE("solver work: what the solve has found stays when a later pass runs out of it") {
    // Whatever the limit, down to the work of the direct solve, the sketch counts as solved: only the diagnosis of the solved geometry or a
    // second way to the solution is cut.
    SolveOptions direct;
    direct.diagnose = false;
    direct.inSteps = false;
    const auto check = [&](const Sketch& s, bool sameSolution) {
        const SolveResult found = solve(s, direct);
        REQUIRE(found.status == SolveStatus::Solved);
        const double least = SolverWorkScope::lastSpent();
        const SolveResult whole = solve(s);
        REQUIRE(whole.status == SolveStatus::Solved);
        const double all = SolverWorkScope::lastSpent();
        REQUIRE(all > least);
        for (const double share : {0.01, 0.3, 0.6, 0.9}) {
            CAPTURE(share);
            const MostWork some(least + share * (all - least));
            const SolveResult r = solve(s);
            CHECK(r.status == SolveStatus::Solved);
            CHECK_FALSE(r.tooMuchWork);
            CHECK(r.dof == whole.dof);
            CHECK(r.diagnosed);
            CHECK(r.freePoints == whole.freePoints);
            CHECK_FALSE(unsatisfiedBy(r.geometry));
            if (sameSolution) CHECK(sameBits(r.geometry, whole.geometry));
        }
        {
            // Too little for the direct solve: the steps may still find a solution in what is left, otherwise the solve says it was stopped.
            const MostWork less(0.5 * least);
            const SolveResult r = solve(s);
            CHECK(r.tooMuchWork == (r.status != SolveStatus::Solved));
            if (r.status == SolveStatus::Solved) CHECK_FALSE(unsatisfiedBy(r.geometry));
        }
        const MostWork hardlyAny(0.01 * least);
        CHECK(solve(s).tooMuchWork);
    };
    check(lineChain(40), true);
    // One length of a chain of level and upright lines grows to its tenfold: the direct solve turns a line over, the steps do not.
    Sketch turned = lineChain(150);
    for (Constraint& c : turned.constraints)
        if (c.type == T::Perpendicular) {
            const std::size_t i = std::stoul(c.id.substr(1));
            c = con(c.id, i % 2 == 0 ? T::Horizontal : T::Vertical, {id("l", i)});
        }
    turned = solve(turned).geometry;
    for (Constraint& c : turned.constraints)
        if (c.id == "n7") c.value *= 10.0;
    check(turned, false);
}

TEST_CASE("solver work: a direct solve that finds nothing leaves the steps their share") {
    // Level and upright lines with tangent roundings between them, placed from the origin; the place jumps far away. The direct solve
    // takes all its iterations and finds nothing, the steps carry the figure there.
    Sketch s;
    const double at = 175.0;
    double x = at, y = at;
    const std::size_t lines = 20;
    s.points.push_back({"a0", x, y});
    for (std::size_t i = 0; i < lines; ++i) {
        const bool level = i % 2 == 0;
        (level ? x : y) += 8.0;
        s.points.push_back({id("b", i), x, y});
        s.lines.push_back({id("l", i), id("a", i), id("b", i)});
        s.constraints.push_back(con(id("n", i), T::Distance, {id("l", i)}, 8.0));
        if (i == 0) s.constraints.push_back(con("level", T::Horizontal, {"l0"}));
        else s.constraints.push_back(con(id("w", i), T::Perpendicular, {id("l", i - 1), id("l", i)}));
        if (i > 0) s.constraints.push_back(con(id("u", i), T::Tangent, {id("l", i), id("r", i - 1)}));
        if (i + 1 == lines) break;
        s.points.push_back({id("c", i), level ? x : x + 2.0, level ? y + 2.0 : y});
        s.points.push_back({id("a", i + 1), x + 2.0, y + 2.0});
        Arc a;
        a.id = id("r", i);
        a.center = id("c", i);
        a.start = level ? id("b", i) : id("a", i + 1);
        a.end = level ? id("a", i + 1) : id("b", i);
        a.radius = 2.0;
        s.arcs.push_back(a);
        s.constraints.push_back(con(id("t", i), T::Tangent, {id("l", i), id("r", i)}));
        s.constraints.push_back(con(id("q", i), T::Radius, {id("r", i)}, 2.0));
        x += 2.0;
        y += 2.0;
    }
    s.constraints.push_back(con("X", T::DistanceX, {"@origin", "a0"}, 900.0));
    s.constraints.push_back(con("Y", T::DistanceY, {"@origin", "a0"}, 900.0));
    SolveOptions direct;
    direct.diagnose = false;
    direct.inSteps = false;
    REQUIRE(solve(s, direct).status == SolveStatus::Failed);
    const double nothing = SolverWorkScope::lastSpent();
    const MostWork same(nothing);  // the direct solve alone would take all of it
    const SolveResult r = solve(s);
    CHECK(r.status == SolveStatus::Solved);
    CHECK_FALSE(r.tooMuchWork);
    for (const Point& p : s.points) CHECK(std::abs(r.geometry.point(p.id)->x - p.x - 725.0) < 1e-6);
}

TEST_CASE("solver work: counting the iterations changes no solution") {
    struct Counting {
        Counting() { countsIterations() = false; }
        ~Counting() { countsIterations() = true; }
    };
    SolveOptions drag;
    drag.diagnose = false;
    drag.drag = {{"p15", 158.0, 104.0}};
    Sketch repeated = lineChain(20);
    repeated.constraints.push_back(con("again", T::Distance, {"l3"}, 10.0));
    const std::vector<std::pair<Sketch, SolveOptions>> cases{
             {lineChain(120), {}}, {arcChain(60), {}}, {arcChain(30), drag}, {lineChain(30), drag}, {sharedArcs(30, 12), {}}, {repeated, {}}, {wildDistances(20, 60), {}}};
    for (const auto& each : cases) {
        const Sketch& s = each.first;
        const SolveOptions& o = each.second;
        CAPTURE(s.constraints.size());
        const SolveResult counted = solve(s, o);
        const Counting off;
        const SolveResult quiet = solve(s, o);
        CHECK(counted.status == quiet.status);
        CHECK(sameBits(counted.geometry, quiet.geometry));
        CHECK(counted.dof == quiet.dof);
        CHECK(counted.conflicting == quiet.conflicting);
        CHECK(counted.redundant == quiet.redundant);
        CHECK(counted.partiallyRedundant == quiet.partiallyRedundant);
        CHECK(counted.freePoints == quiet.freePoints);
        CHECK(counted.freeCurves == quiet.freeCurves);
        if (counted.drag) CHECK(counted.drag->steps == quiet.drag->steps);
    }
}

TEST_CASE("solver work: a cancel ends a solve between two iterations") {
    const Sketch s = sharedArcs(380, 20);
    const auto t0 = std::chrono::steady_clock::now();
    const auto since = [&] { return std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count(); };
    SolveOptions o;
    o.cancelled = [&] { return since() > 2.0; };  // within the first of its long passes
    try {
        solve(s, o);
        FAIL("not cancelled");
    } catch (const EngineError& e) {
        CHECK(e.code() == protocol::err::kCancelled);
    }
    CHECK(SolverWorkScope::lastSpent() < 0.8 * kMostSolverWork);
    // The thread is left as it was: the next solve counts from nothing.
    const SolveResult r = solve(lineChain(5));
    CHECK(r.status == SolveStatus::Solved);
    CHECK(SolverWorkScope::lastSpent() < 1.0e6);
}

TEST_CASE("solver work: in the timeline only the sketch that takes too much fails, and sketch.solve names the same cause") {
    const Sketch s = sharedArcs(60, 12);
    Json points = Json::array(), arcs = Json::array();
    for (const Point& p : s.points) points.push_back(testing::point("w" + p.id, p.x, p.y));
    for (const Arc& a : s.arcs) arcs.push_back(Json{{"id", "w" + a.id}, {"center", "w" + a.center}, {"start", "w" + a.start}, {"end", "w" + a.end}, {"construction", false}});
    const Json sketch{{"points", points}, {"lines", Json::array()}, {"circles", Json::array()}, {"arcs", arcs}, {"constraints", Json::array()}};
    const Json solveIt{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"diagnose", true}, {"profiles", false}};
    testing::Client client;
    const Json doc = testing::boxDocument(Json::array({testing::sketchStep("f3", sketch)}));
    {
        const MostWork little(5.0e6);
        const testing::Reply r = client.sync(doc);
        INFO(r.header.dump().substr(0, 400));
        REQUIRE(r.header["type"] == "modelResult");
        CHECK(testing::stepResult(r, "f1")["state"] == "ok");
        CHECK(testing::stepResult(r, "f2")["state"] == "ok");
        const Json& step = testing::stepResult(r, "f3");
        CHECK(step["state"] == "error");
        CHECK(step["problem"]["code"] == "sketch_unsolvable");
        CHECK(step["problem"]["values"]["stopped"] == 1.0);
        CHECK(r.header["bodies"].size() == 1);
        const testing::Reply one = client.call(solveIt);
        REQUIRE(one.header["type"] == "sketchSolveResult");
        CHECK(one.header["status"] == "failed");
        CHECK(one.header["problem"]["code"] == "sketch_unsolvable");
        CHECK(one.header["problem"]["values"]["stopped"] == 1.0);
        CHECK(one.header["points"][3]["x"] == s.points[3].x);
    }
    const testing::Reply solved = client.call(solveIt);
    CHECK(solved.header["status"] == "solved");
}
