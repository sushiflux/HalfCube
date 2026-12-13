// Measurement of large connected groups (roadmap 2.5, "Große zusammenhängende Skizzen allgemein"): how long sketch.solve takes when
// all the unknowns of a sketch form one connected group, from 500 to 4000 unknowns. planegcs solves such a group as one system
// (dense decompositions of the whole group), so the time grows steeply with its size. Nothing here changes the solver; the
// numbers are the basis of the limit per group (maxSolverGroupSize): a group beyond it is refused before the solver runs, which
// the table shows as "refused: limit_exceeded".
//
// Never part of a test run (it takes minutes): run the program with -tc="*large group*" --no-skip. The result table goes to the
// standard output and, with HC_LARGE_OUT, to that file. HC_LARGE_MAX_SECONDS (default 600) stops climbing to the next size once one
// measurement took longer than that.
//
// Two families, both with one connected group:
//  - grids: rows x cols rectangles with all sides horizontal or vertical and their width and height as dimensions, neighbours
//    joined at a corner (the catalogue's P02 and P03 shape);
//  - array copies: one source rectangle and N - 1 copies tied to it (the structure of a pattern: every point of a copy is linearly
//    tied to its source point), tied by distanceX / distanceY dimensions; and the same copies made by a pattern of the engine, whose
//    copies nothing else holds, so they are placed after the solve and the solver sees the source alone.
// Each size is measured as the application asks: sketch.solve with the diagnosis (and the freedom analysis the answer carries), the
// same without the diagnosis (the solve alone), and, in a sketch where the whole group can still move, one drag step of 10 mm.
#include "solver_harness.hpp"

#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "model/document.hpp"
#include "sketch/sketch_relations.hpp"
#include "sketch/sketch_solver.hpp"

#include <doctest/doctest.h>

#include <cstdlib>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>

namespace hc::regression {

namespace {

struct Row {
    std::string family;
    std::size_t rectangles = 0;
    std::size_t unknowns = 0;
    std::size_t merged = 0;  // the largest group's values after planegcs merges equalities
    std::size_t size = 0;    // what maxSolverGroupSize bounds: merged + unknowns / 4
    std::size_t constraints = 0;
    std::string status;
    int dof = 0;
    double solveMs = -1.0;     // sketch.solve with diagnose
    double bareMs = -1.0;      // without diagnose
    double dragMs = -1.0;      // one drag step (sketch where everything can move)
    double dragBareMs = -1.0;  // the same without the diagnosis
    std::string note;
};

std::string cell(double ms) {
    if (ms < 0.0) return "-";
    std::ostringstream os;
    os << std::fixed << std::setprecision(ms < 10.0 ? 2 : ms < 1000.0 ? 1 : 0) << ms;
    return os.str();
}

std::string line(const Row& r) {
    std::ostringstream os;
    os << "| " << r.family << " | " << r.rectangles << " | " << r.unknowns << " | " << (r.merged > 0 ? std::to_string(r.merged) : std::string("-")) << " | " << r.size << " | " << r.constraints << " | " << r.status << " | " << r.dof << " | " << cell(r.solveMs) << " | "
       << cell(r.bareMs) << " | " << cell(r.dragMs) << " | " << cell(r.dragBareMs) << " | " << r.note << " |";
    return os.str();
}

double maxSeconds() {
    if (const char* s = std::getenv("HC_LARGE_MAX_SECONDS")) return std::atof(s);
    return 600.0;
}

// One size of one family: the fully determined sketch solved with and without the diagnosis, the movable one dragged once.
Row measure(Harness& harness, const std::string& family, const GridInfo& fixed, const GridInfo& movable) {
    Row row;
    row.family = family;
    row.rectangles = fixed.rectangles;
    row.unknowns = fixed.unknowns;
    row.constraints = fixed.sketch["constraints"].size();
    try {
        protocol::SketchData data;
        protocol::read(fixed.sketch, data, "measurement", "sketch");
        const sketch::Sketch s = model::toSketch(data, "sketch");
        const std::optional<sketch::DetachedCopies> d = sketch::detachCopies(s);
        const sketch::SolverGroup g = sketch::largestSolverGroup(d ? d->reduced : s);
        row.merged = g.merged;
        row.size = g.size;
    } catch (const EngineError& e) {
        // Reading the sketch refuses a group beyond the limit already: its size is in the limit, the rest in the message.
        if (e.limit()) row.size = static_cast<std::size_t>(e.limit()->actual);
    }
    const Json answer = harness.solve(fixed.sketch);
    if (answer.value("type", "") != "sketchSolveResult") {
        row.status = "refused: " + answer.value("code", "error");
        row.note = answer.value("message", "").substr(0, 90);
        return row;
    }
    row.status = answer.value("status", "");
    row.dof = answer.value("dof", 0);
    row.solveMs = harness.wallMs();
    harness.solve(fixed.sketch, Json(), false);
    row.bareMs = harness.wallMs();
    const Json drag = Json{{"points", Json::array({Json{{"id", movable.cornerPoint}, {"x", movable.cornerX + 10.0}, {"y", movable.cornerY}}})}};
    const Json dragged = harness.solve(movable.sketch, drag);
    if (dragged.value("type", "") == "sketchSolveResult") {
        row.dragMs = harness.wallMs();
        if (dragged.value("status", "") != "solved") row.note = "drag: " + dragged.value("status", "");
    }
    const Json draggedBare = harness.solve(movable.sketch, drag, false);
    if (draggedBare.value("type", "") == "sketchSolveResult") row.dragBareMs = harness.wallMs();
    return row;
}

} // namespace

TEST_CASE("solver large group: time of one connected group of 500 to 4000 unknowns" * doctest::skip()) {
    Harness harness;
    std::vector<Row> rows;
    std::ostringstream table;
    table << "| family | rectangles | unknowns | after merging | group size | constraints | status | dof | solve + diagnosis (ms) | solve only (ms) | drag step (ms) | drag step without diagnosis (ms) | note |\n"
          << "|---|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---|\n";
    const auto emit = [&](const Row& r) {
        rows.push_back(r);
        std::cout << line(r) << std::endl;
        table << line(r) << "\n";
    };
    std::cout << table.str() << std::flush;

    struct Size {
        int rows, cols;
    };
    // About 500, 1000, 2000 and 4000 unknowns (8 a rectangle).
    for (const Size s : {Size{7, 9}, Size{5, 25}, Size{10, 25}, Size{20, 25}}) {
        const Row r = measure(harness, "grid " + std::to_string(s.rows) + "x" + std::to_string(s.cols), rectangleGrid(s.rows, s.cols, 33, true), rectangleGrid(s.rows, s.cols, 33, false));
        emit(r);
        if (r.solveMs > maxSeconds() * 1000.0) {
            std::cout << "(stopped: that size took longer than HC_LARGE_MAX_SECONDS)\n";
            break;
        }
    }
    for (const int places : {100, 150, 200, 250, 300}) {
        const Row r = measure(harness, "copies tied by dimensions", rectangleCopies(places, false, true), rectangleCopies(places, false, false));
        emit(r);
        if (r.solveMs > maxSeconds() * 1000.0) break;
    }
    for (const int places : {100, 200, 300}) {
        Row r = measure(harness, "pattern of the engine", rectangleCopies(places, true, true), rectangleCopies(places, true, false));
        emit(r);
    }
    if (const char* path = std::getenv("HC_LARGE_OUT")) std::ofstream(path) << table.str();
    CHECK(!rows.empty());
}

} // namespace hc::regression
