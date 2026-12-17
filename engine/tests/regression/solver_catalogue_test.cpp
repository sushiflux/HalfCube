// The solver catalogue against the engine: all 86 cases through sketch.solve, judged by the independent checker.
//
// The earlier solver test (spikes/solvertest) ran 100 entries (86 cases; seven cases ran once per algorithm: DogLeg, Levenberg-Marquardt and BFGS) against
// raw planegcs and passed 98 of them (N11 failed there, B06 was skipped). The engine always solves with DogLeg, so it runs 86 entries
// here: the 14 variants with Levenberg-Marquardt and BFGS do not apply. Every difference from the earlier result is in kDeviations
// with its reason; the test fails when a case ends differently from what is written there, in either direction.
#include "sketch/sketch_groups.hpp"
#include "solver_catalogue.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cstdlib>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <limits>
#include <map>
#include <sstream>

#ifndef HC_SOLVER_CATALOGUE_DIR
#error "HC_SOLVER_CATALOGUE_DIR names the folder of cases.json"
#endif

namespace hc::regression {

namespace {

enum class Outcome {
    // The case passes as the catalogue expects it; the reason says what is different from the earlier solver test on the way.
    PassDiffers,
    // The case passes, and at least one of its steps is a sketch the engine refused as redundant (status redundant, geometry as sent):
    // the catalogue expected "Converged" there (a solution although the Jacobian is rank-deficient), the engine does not solve a
    // sketch with redundant constraints; the checker accepts the refusal when the redundant ids are named as expected.
    PassRefused,
    // The case passes against changed expectations (patch, an RFC 7386 merge patch of the case): the engine answers a different thing by design.
    PassPatched,
    // The case needs something the protocol does not have; it is not run.
    NotRun,
    // The case fails today although it is a legal sketch: a defect of the engine found by the catalogue. The test expects the failure
    // (so it stays green and a fix is noticed: the entry has to go then).
    KnownFailure,
};

struct Deviation {
    const char* id;
    Outcome outcome;
    const char* reason;
    const char* patch = nullptr;
};

const std::vector<Deviation> kDeviations = {
    {"N08-nondriving-diameter-circle", Outcome::PassDiffers,
     "a reference diameter is reported as a diameter by the engine itself; the earlier driver had to double the value planegcs measured (a diameter is 'radius = 0.5 x value' there)"},
    {"N11-nondriving-on-free-line", Outcome::PassDiffers,
     "reference dimensions are measured after solving and never given to planegcs, so a reference length on a free line moves nothing; raw planegcs moved the points by 0.75 mm (the only failure of the earlier solver test)"},
    {"T02-rectangle-to-zero-dof", Outcome::PassRefused,
     "step 6 repeats a length the rectangle already has: the engine refuses it (status redundant, redundant constraint named, geometry unchanged); raw planegcs reported Converged"},
    {"C05-duplicate-dimension", Outcome::PassRefused,
     "the same horizontal distance dimensioned twice: the engine refuses the redundant sketch (one of the two named, geometry unchanged); raw planegcs reported Converged"},
    {"C02b-horizontal-vertical-degenerate", Outcome::PassPatched,
     "horizontal and vertical on one free line make the line collapse to a point; planegcs solves that (every equation holds), the engine refuses it as a conflict naming both constraints "
     "(a line that shrinks to nothing is no sketch)",
     R"({"expect":{"solved":false,"checks":null,"dof":2,"conflicting":{"mode":"exact","ids":["c1","c2"]}}})"},
    {"C03-contradicting-triangle", Outcome::PassPatched,
     "sides 3, 4 and 10 break the triangle inequality, but the three rows are independent at the drawn geometry: planegcs names nothing, so the engine answers failed (sketch_unsolvable) "
     "and names no constraint (the catalogue only expected a soft hint). Naming needs the constraint to explain: with the one just added as SolveOptions::explain the engine answers "
     "conflicting and names all three (unit test 'a triangle that breaks the triangle inequality', sketch_explain_test.cpp); a search over the whole sketch for every failed solve is not done",
     R"({"expect":{"conflicting":{"mode":"empty","ids":null,"min":null},"soft":null}})"},
    {"B04-quadratic-spline-tangent-at-interior-knot", Outcome::NotRun,
     "tangent_at_knot (a line touching a spline at an inner knot): the protocol's tangent joins curves at their end points only"},
    {"B05-cubic-spline-tangent-at-c1-knot", Outcome::NotRun, "tangent_at_knot, as B04"},
    {"B06-knot-multiplicity-equals-degree", Outcome::NotRun, "tangent_at_knot at a kink (knot multiplicity = degree), as B04; the earlier solver test refused it too"},
};

const Deviation* deviationOf(const std::string& id) {
    for (const Deviation& d : kDeviations)
        if (id == d.id) return &d;
    return nullptr;
}

std::string joinProblems(const std::vector<std::string>& p) {
    std::string s;
    for (const std::string& m : p) s += "\n      " + m;
    return s;
}

// The result of a case in the result-file format of the earlier checker (spikes/solvertest/check/check.mjs), for comparing this suite's
// checker with that one (HC_SOLVER_RESULT_FILE). Verdicts of the two differ exactly where kDeviations says the engine answers differently.
Json geometryJson(const Geometry& g) {
    Json j = Json::object();
    for (const auto& [id, p] : g.points) j[id] = {{"x", p[0]}, {"y", p[1]}};
    for (const auto& [id, r] : g.radii) j[id] = {{"radius", r}};
    return j;
}

Json stepJson(std::size_t k, const StepResult& s) {
    return Json{{"step", k}, {"status", s.status}, {"dof", s.dof}, {"conflicting", s.conflicting}, {"redundant", s.redundant},
                {"partially_redundant", s.partiallyRedundant}, {"driven_values", s.driven}, {"geometry", geometryJson(s.geometry)}, {"time_ms", s.engineMs}};
}

void addEntries(Json& cases, const Json& caseDef, const CaseResult& r) {
    std::vector<std::string> algorithms{""};
    if (caseDef.contains("run_algorithms")) algorithms = caseDef["run_algorithms"].get<std::vector<std::string>>();
    for (const std::string& algorithm : algorithms) {
        Json e{{"id", caseDef.at("id")}, {"algorithm", algorithm.empty() ? Json(nullptr) : Json(algorithm)}, {"mapping", "engine sketch.solve"}};
        if (!r.unsupported.empty()) {
            e["supported"] = "no";
            e["notes"] = r.unsupported;
            e["status"] = "n.a.";
            e["conflicting"] = e["redundant"] = e["partially_redundant"] = Json::array();
            e["geometry"] = Json::object();
        } else {
            const StepResult& last = r.steps.back();
            e["supported"] = "yes";
            e["status"] = last.status;
            e["dof"] = last.dof;
            e["conflicting"] = last.conflicting;
            e["redundant"] = last.redundant;
            e["partially_redundant"] = last.partiallyRedundant;
            e["driven_values"] = last.driven;
            e["geometry"] = geometryJson(last.geometry);
            if (caseDef.contains("steps")) {
                e["steps"] = Json::array();
                for (std::size_t k = 0; k < r.steps.size(); ++k) e["steps"].push_back(stepJson(k, r.steps[k]));
            }
        }
        cases.push_back(std::move(e));
    }
}

} // namespace

TEST_CASE("solver catalogue: every case against the engine") {
    const std::vector<Json> cases = loadCatalogue(HC_SOLVER_CATALOGUE_DIR);
    REQUIRE(cases.size() == 86);
    Harness harness;
    int pass = 0, notRun = 0, known = 0, fail = 0, warned = 0;
    double engineMs = 0.0;
    std::vector<std::string> lines;
    Json resultCases = Json::array();
    for (Json caseDef : cases) {
        const std::string id = caseDef.at("id").get<std::string>();
        const Deviation* deviation = deviationOf(id);
        if (deviation && deviation->patch) caseDef.merge_patch(Json::parse(deviation->patch));
        const CaseResult result = runCase(harness, caseDef);
        addEntries(resultCases, caseDef, result);
        std::string verdict;
        std::string note;
        if (!result.unsupported.empty()) {
            verdict = "SKIP";
            ++notRun;
            CHECK_MESSAGE((deviation && deviation->outcome == Outcome::NotRun), id << " was not run: " << result.unsupported << " (write it in kDeviations or support it)");
        } else {
            std::vector<std::string> warnings;
            const std::vector<std::string> problems = checkCase(caseDef, result, Tolerances{}, warnings);
            engineMs += result.totalEngineMs;
            if (!warnings.empty()) {
                ++warned;
                note = " (warning: " + warnings.front() + ")";
            }
            const StepResult& last = result.steps.back();
            if (problems.empty()) {
                verdict = "PASS";
                ++pass;
                CHECK_MESSAGE((!deviation || (deviation->outcome != Outcome::NotRun && deviation->outcome != Outcome::KnownFailure)),
                              id << " passes now; its entry in kDeviations (" << (deviation ? deviation->reason : "") << ") is out of date");
                if (deviation && deviation->outcome == Outcome::PassRefused) {
                    const bool refused = std::any_of(result.steps.begin(), result.steps.end(), [](const StepResult& s) { return s.refused; });
                    CHECK_MESSAGE(refused, id << ": the engine solved the redundant sketch now; the entry in kDeviations is out of date");
                }
            } else if (deviation && deviation->outcome == Outcome::KnownFailure) {
                verdict = "XFAIL";
                ++known;
            } else {
                verdict = "FAIL";
                ++fail;
                CHECK_MESSAGE(false, id << " FAILED (engine: " << last.engineStatus << (last.problem.empty() ? "" : ", problem " + last.problem) << ", dof " << last.dof << "):" << joinProblems(problems));
            }
        }
        std::ostringstream line;
        line << std::left << std::setw(6) << verdict << id << note;
        lines.push_back(line.str());
    }
    if (const char* path = std::getenv("HC_SOLVER_RESULT_FILE")) {
        const Json file{{"track", "selftest"}, {"solver", "halfcube engine sketch.solve"}, {"build", {{"compiler", "-"}, {"flags", "-"}, {"eigen", "-"}, {"boost", "-"}, {"other", "-"}}},
                        {"runtime", "native"}, {"run_date", "2026-12-13"}, {"timing_method", "engine timeMs"}, {"cases", resultCases}};
        std::ofstream(path) << file.dump(1);
    }
    for (const std::string& l : lines) std::cout << l << "\n";
    std::cout << "\nsolver catalogue: " << pass << " PASS, " << known << " XFAIL (known defect), " << fail << " FAIL, " << notRun
              << " SKIP (not applicable to the protocol), " << warned << " with warnings, " << cases.size() << " cases, engine time " << std::fixed
              << std::setprecision(1) << engineMs << " ms\n";
    CHECK(fail == 0);
}

// The checker has to fail what is wrong (a checker that passes everything proves nothing): a solved case with a point moved, a wrong
// dof or radius, a conflict reported as solved or named wrongly, a reference value wrong or missing, a flip between two steps.
// The solver gives each connected group of a large sketch a system of its own (sketch_system.hpp, kGroupsApartFrom). Here every sketch of
// the catalogue goes both ways, whatever its size, drags included: the answers must be the same to the last digit, names and all.
TEST_CASE("solver catalogue: one system per connected group answers exactly like one system for the sketch") {
    std::size_t& apartFrom = sketch::detail::groupsApartFrom();
    const std::size_t usual = apartFrom;
    const auto answers = [&](const Json& caseDef, std::size_t from) {
        apartFrom = from;
        Harness harness;
        std::vector<Json> record;
        harness.record = &record;
        runCase(harness, caseDef);
        apartFrom = usual;
        for (Json& a : record)
            for (const char* time : {"replyTo", "solveMs", "totalMs", "timeMs", "timings"}) a.erase(time);
        return record;
    };
    int compared = 0;
    for (Json caseDef : loadCatalogue(HC_SOLVER_CATALOGUE_DIR)) {
        const std::string id = caseDef.at("id").get<std::string>();
        const Deviation* deviation = deviationOf(id);
        if (deviation && deviation->patch) caseDef.merge_patch(Json::parse(deviation->patch));
        const std::vector<Json> whole = answers(caseDef, std::numeric_limits<std::size_t>::max());
        const std::vector<Json> apart = answers(caseDef, 0);
        REQUIRE(whole.size() == apart.size());
        for (std::size_t i = 0; i < whole.size(); ++i) {
            CHECK_MESSAGE(whole[i] == apart[i], id << " step " << i << ": " << Json::diff(whole[i], apart[i]).dump().substr(0, 600));
            ++compared;
        }
    }
    MESSAGE(compared << " answers compared");
    CHECK(compared > 80);
}

TEST_CASE("solver catalogue: the checker fails wrong results") {
    const std::vector<Json> cases = loadCatalogue(HC_SOLVER_CATALOGUE_DIR);
    const auto find = [&](const std::string& prefix) -> const Json& {
        for (const Json& c : cases)
            if (c.at("id").get<std::string>().rfind(prefix, 0) == 0) return c;
        FAIL("no case " << prefix);
        return cases.front();
    };
    Harness harness;
    std::vector<std::string> warnings;
    const auto problemsOf = [&](const Json& c, const CaseResult& r) { return checkCase(c, r, Tolerances{}, warnings); };

    const Json& tangent = find("K03a");
    const CaseResult good = runCase(harness, tangent);
    REQUIRE(problemsOf(tangent, good).empty());
    CaseResult moved = good;
    moved.steps[0].geometry.points["P2"][1] += 0.5;  // off the tangent line
    CHECK_FALSE(problemsOf(tangent, moved).empty());
    CaseResult wrongDof = good;
    wrongDof.steps[0].dof += 1;
    CHECK_FALSE(problemsOf(tangent, wrongDof).empty());
    CaseResult wrongRadius = good;
    for (auto& [id, r] : wrongRadius.steps[0].geometry.radii) r *= 1.001;
    CHECK_FALSE(problemsOf(tangent, wrongRadius).empty());

    const Json& conflict = find("C01");
    const CaseResult conflictResult = runCase(harness, conflict);
    REQUIRE(problemsOf(conflict, conflictResult).empty());
    CaseResult claimedSolved = conflictResult;
    claimedSolved.steps[0].status = "Success";
    CHECK_FALSE(problemsOf(conflict, claimedSolved).empty());
    CaseResult wrongNames = conflictResult;
    wrongNames.steps[0].conflicting = {"c1"};
    CHECK_FALSE(problemsOf(conflict, wrongNames).empty());

    const Json& reference = find("N05");
    const CaseResult referenceResult = runCase(harness, reference);
    REQUIRE(problemsOf(reference, referenceResult).empty());
    CaseResult wrongReported = referenceResult;
    for (auto& [id, v] : wrongReported.steps[0].driven) v += 1.0;
    CHECK_FALSE(problemsOf(reference, wrongReported).empty());
    CaseResult unreported = referenceResult;
    unreported.steps[0].driven.clear();
    CHECK_FALSE(problemsOf(reference, unreported).empty());

    const Json& sweep = find("S02");
    const CaseResult sweepResult = runCase(harness, sweep);
    REQUIRE(problemsOf(sweep, sweepResult).empty());
    CaseResult jumped = sweepResult;
    jumped.steps[5].geometry.points["P2"][0] += 30.0;
    CHECK_FALSE(problemsOf(sweep, jumped).empty());
}

// A probe for development: HC_SOLVER_SKETCH_FILE names a file with the SketchData of a sketch.solve (what HC_SOLVER_DUMP prints as
// "request"); the answer is printed. Skipped unless run with --no-skip.
TEST_CASE("solver probe: solve the sketch file named by HC_SOLVER_SKETCH_FILE" * doctest::skip()) {
    const char* file = std::getenv("HC_SOLVER_SKETCH_FILE");
    REQUIRE_MESSAGE(file != nullptr, "set HC_SOLVER_SKETCH_FILE");
    std::ifstream in(file, std::ios::binary);
    std::stringstream text;
    text << in.rdbuf();
    Harness harness;
    std::cout << harness.solve(Json::parse(text.str())).dump(2) << "\n";
}

} // namespace hc::regression
