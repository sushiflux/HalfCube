// The solver test catalogue (86 cases, 100 entries with the algorithm variants) as a native regression suite: every case is
// converted to protocol sketches, solved by the engine through sketch.solve (Harness) and judged by an independent checker that
// recomputes every constraint from the solved coordinates and contains no solver code.
//
// The catalogue itself (tests/regression/data/solver-catalogue/) is the project's own data: solver-neutral cases with the constraint
// vocabulary of spikes/solvertest/CASES.md (chapter 45 of the developer manual describes this suite). It was written for the earlier solver test, which ran it against
// planegcs directly; here it runs against the engine's own solver, so what the engine adds (protocol validation, diagnosis
// at the solved geometry, arc and fix rules, reference dimensions measured after solving) is part of the test.
#pragma once

#include "solver_harness.hpp"

#include <array>
#include <map>
#include <optional>
#include <string>
#include <vector>

namespace hc::regression {

struct Tolerances {
    double length = 1e-6;
    double angle = 1e-6;
    double curvature = 1e-5;
};

// Solved coordinates of a case: points by id, radius of every circle and arc by id.
struct Geometry {
    std::map<std::string, std::array<double, 2>> points;
    std::map<std::string, double> radii;
};

// The state of one constraint at one step of a case (the catalogue's steps enable, disable and re-value constraints).
struct EffectiveConstraint {
    std::string id;
    Json def;
    bool enabled = true;
    bool driving = true;
    double value = 0.0;
    std::optional<double> x, y;  // fix
};
using EffectiveState = std::vector<EffectiveConstraint>;

// Constraint state after steps 1..stepIndex (0: the initial state).
EffectiveState effectiveState(const Json& caseDef, std::size_t stepIndex);

// What the engine answered at one step, in the vocabulary of the catalogue.
struct StepResult {
    // Success: solved. Converged: the engine refused a sketch with redundant constraints (status redundant, geometry as sent).
    // Failed: conflicting or not solvable. The catalogue's three algorithm results of the earlier solver test are no longer separate.
    std::string status;
    std::string engineStatus;  // as the engine said it
    bool refused = false;      // status redundant: the geometry is the input, not a solution
    bool hasDof = false;
    int dof = 0;
    std::vector<std::string> conflicting, redundant, partiallyRedundant;  // ids of the case's constraints
    std::map<std::string, double> driven;                                 // reference dimensions by case id (mm, rad)
    Geometry geometry;
    double engineMs = 0.0;
    double wallMs = 0.0;
    std::string problem;  // problem code of the answer, or the error code
};

struct CaseResult {
    std::vector<StepResult> steps;  // step 0 (the initial solve) and one per catalogue step
    // Not empty: the case needs something the protocol does not have; it was not run.
    std::string unsupported;
    double totalEngineMs = 0.0;
};

// The catalogue: the cases of cases.json with the large sketches read from their files.
std::vector<Json> loadCatalogue(const std::string& dir);

// The protocol sketch of step 0 of a case (its start geometry), for the timing tests; throws when the case is not supported.
Json initialSketch(const Json& caseDef);

// Runs one case: step 0 from the start geometry of the case, each further step from the geometry of the one before.
CaseResult runCase(Harness& harness, const Json& caseDef);

// Judges a result against the case's expectations. Returns the problems (empty: PASS) and fills warnings (soft expectations).
std::vector<std::string> checkCase(const Json& caseDef, const CaseResult& result, const Tolerances& tol, std::vector<std::string>& warnings);

// The measure of a dimension of the case on a geometry, in mm or rad (the checker's own formulas).
double measureDimension(const Json& caseDef, const Geometry& geometry, const Json& constraint);

} // namespace hc::regression
