// Timing tests of the catalogue's P group: the three large sketches P01 (48 elements), P02 (200) and P03 (1000), each
// one sketch.solve with the diagnosis of the solved geometry, and the drag sequence P04 (a chain of 40 links, 100 mouse steps), each
// step one sketch.solve with drag. The time is the whole answer as the application waits for it: reading the protocol sketch,
// building the planegcs system, solving, the diagnosis, the freedom analysis and writing the answer.
//
// The thresholds are about three times the time measured on a fast desktop PC (Windows 11, MSVC 19.44, Release, median of five runs after
// one warm-up, 2026-12-13: P01 1.9 ms, P02 50 ms, P03 225 ms, P04 535 ms for 101 solves), rounded up; they catch a change that makes the
// solver several times slower, not a few percent. A slower machine or one under load may need larger values. Debug builds skip the
// tests: their thresholds mean nothing there.
//
// The large pattern (P05 here, no catalogue case): one source rectangle and a rectangular pattern of 500 places, the most a pattern may
// have. Nothing holds the copies, so the engine places them after the solve; the solve, the diagnosis and the drag of a copy corner
// cost about what the source rectangle alone costs, plus reading and writing 4000 elements. Measured 2026-12-13 like P01 to P04 (median of
// five): 101 ms for the solve with diagnosis, 69 ms for the drag; thresholds 320 and 220 ms (while every copy was an unknown, 100 places
// of a rectangle took 1.5 s and 500 were refused).
#include "solver_catalogue.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <iomanip>
#include <iostream>

#ifndef HC_SOLVER_CATALOGUE_DIR
#error "HC_SOLVER_CATALOGUE_DIR names the folder of cases.json"
#endif

namespace hc::regression {

namespace {

#ifdef NDEBUG
constexpr bool kOptimized = true;
#else
constexpr bool kOptimized = false;
#endif

struct Threshold {
    const char* id;
    double maxMs;
};

// P01 to P03: one sketch.solve; P04: the whole sequence of 100 drag steps.
constexpr Threshold kP01{"P01-grid-50", 6.0};
constexpr Threshold kP02{"P02-grid-200", 160.0};
constexpr Threshold kP03{"P03-grid-1000", 700.0};
constexpr Threshold kP04{"P04-drag-chain-100-steps", 1600.0};
constexpr Threshold kP05Solve{"P05-pattern-500-solve", 320.0};
constexpr Threshold kP05Drag{"P05-pattern-500-drag", 220.0};

// The id is a plain C string: a std::string parameter would make a temporary at every call, and GCC's -Wdangling-reference then flags a
// reference to the result (which lives in cases, not in the temporary).
const Json& caseOf(const std::vector<Json>& cases, const char* id) {
    for (const Json& c : cases)
        if (c.at("id") == id) return c;
    FAIL("the catalogue has no case " << id);
    return cases.front();
}

double median(std::vector<double> v) {
    std::sort(v.begin(), v.end());
    return v[v.size() / 2];
}

} // namespace

TEST_CASE("solver performance: P01 to P03 (one solve) and P04 (100 drag steps)") {
    if (!kOptimized) {
        MESSAGE("skipped: the thresholds are for an optimised build");
        return;
    }
    const std::vector<Json> cases = loadCatalogue(HC_SOLVER_CATALOGUE_DIR);
    Harness harness;
    for (const Threshold& t : {kP01, kP02, kP03}) {
        const Json sketch = initialSketch(caseOf(cases, t.id));
        const Json first = harness.solve(sketch);
        REQUIRE(first.value("status", "") == "solved");
        std::vector<double> wall, engine;
        for (int run = 0; run < 5; ++run) {
            const Json answer = harness.solve(sketch);
            REQUIRE(answer.value("status", "") == "solved");
            wall.push_back(harness.wallMs());
            engine.push_back(answer.value("timeMs", 0.0));
        }
        const double m = median(wall);
        std::cout << std::fixed << std::setprecision(2) << t.id << ": " << m << " ms (engine " << median(engine) << " ms), threshold " << t.maxMs << " ms\n";
        CHECK_MESSAGE(m <= t.maxMs, t.id << " took " << m << " ms, threshold " << t.maxMs << " ms");
    }
    {
        const Json& caseDef = caseOf(cases, kP04.id);
        std::vector<double> totals;
        for (int run = 0; run < 3; ++run) {
            const CaseResult result = runCase(harness, caseDef);
            double wall = 0.0;
            for (const StepResult& s : result.steps) wall += s.wallMs;
            std::vector<std::string> warnings;
            const std::vector<std::string> problems = checkCase(caseDef, result, Tolerances{}, warnings);
            CHECK_MESSAGE(problems.empty(), kP04.id << ": " << (problems.empty() ? "" : problems.front()));
            totals.push_back(wall);
        }
        const double m = median(totals);
        std::cout << std::fixed << std::setprecision(2) << kP04.id << ": " << m << " ms for 101 solves (" << m / 101.0 << " ms each), threshold " << kP04.maxMs << " ms\n";
        CHECK_MESSAGE(m <= kP04.maxMs, kP04.id << " took " << m << " ms, threshold " << kP04.maxMs << " ms");
    }
}

TEST_CASE("solver performance: a pattern of 500 rectangles, solved and one copy dragged (P05)") {
    if (!kOptimized) {
        MESSAGE("skipped: the thresholds are for an optimised build");
        return;
    }
    Harness harness;
    const GridInfo fixed = rectangleCopies(500, true, true);
    const GridInfo movable = rectangleCopies(500, true, false);
    // The last copy's bottom left corner, 10 mm to the right and 5 mm up.
    const std::string corner = "C499BL";
    double cx = 0.0, cy = 0.0;
    for (const Json& p : movable.sketch["points"])
        if (p["id"] == corner) cx = p["x"], cy = p["y"];
    const Json drag = Json{{"points", Json::array({Json{{"id", corner}, {"x", cx + 10.0}, {"y", cy + 5.0}}})}};
    REQUIRE(harness.solve(fixed.sketch).value("status", "") == "solved");
    std::vector<double> solveMs, dragMs;
    for (int run = 0; run < 5; ++run) {
        const Json answer = harness.solve(fixed.sketch);
        REQUIRE(answer.value("status", "") == "solved");
        CHECK(answer.value("dof", -1) == 0);
        solveMs.push_back(harness.wallMs());
        const Json dragged = harness.solve(movable.sketch, drag);
        REQUIRE(dragged.value("status", "") == "solved");
        dragMs.push_back(harness.wallMs());
        for (const Json& p : dragged["points"])
            if (p["id"] == corner) {
                CHECK(p["x"].get<double>() == doctest::Approx(cx + 10.0).epsilon(1e-9));
                CHECK(p["y"].get<double>() == doctest::Approx(cy + 5.0).epsilon(1e-9));
            }
    }
    for (const auto& [t, v] : {std::pair{kP05Solve, median(solveMs)}, std::pair{kP05Drag, median(dragMs)}}) {
        std::cout << std::fixed << std::setprecision(2) << t.id << ": " << v << " ms, threshold " << t.maxMs << " ms\n";
        CHECK_MESSAGE(v <= t.maxMs, t.id << " took " << v << " ms, threshold " << t.maxMs << " ms");
    }
}

} // namespace hc::regression
