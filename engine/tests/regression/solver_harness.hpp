// Test harness of the solver regression suite: the engine as the application sees it, one sketch.solve message
// in, one sketchSolveResult out (hello first, then the commands through Engine::receive and Engine::runNext), and the
// builders of the sketches the suite sends: the cases of the catalogue (solver_catalogue.hpp) and the generated large sketches.
#pragma once

#include "core/engine.hpp"

#include <chrono>
#include <map>
#include <string>
#include <vector>

namespace hc::regression {

// Keeps every message the engine sends, so a test can pick the answer to its request.
class CaptureOutput final : public Output {
public:
    void send(const std::string& header, const std::vector<std::uint8_t>*) override { messages.push_back(Json::parse(header)); }
    std::vector<Json> messages;
};

// An engine after hello. Not copyable (the engine refers to its output).
class Harness {
public:
    Harness();
    Harness(const Harness&) = delete;
    Harness& operator=(const Harness&) = delete;

    // Sends sketch.solve on the XY origin plane and returns the answer: a "sketchSolveResult", or an "error" message when the
    // engine refused the request (limit_exceeded, bad_document ...). drag: the DragSketch object of the protocol or null.
    // wallMs: the time from sending to the answer, measured here (the answer's own timeMs is the engine's).
    Json solve(const Json& sketch, const Json& drag = Json(), bool diagnose = true, bool profiles = false);
    double wallMs() const { return wallMs_; }

    // When set, every answer is added to it as it came.
    std::vector<Json>* record = nullptr;

private:
    CaptureOutput out_;
    Engine engine_;
    std::int64_t nextId_ = 10;
    double wallMs_ = 0.0;
};

// ------------------------------------------------------------------------------------------------ protocol sketch builders

// Builder of a protocol sketch (SketchData as JSON): the lists in the order the elements were added, which is the order of the
// solver parameters.
class SketchBuilder {
public:
    void point(const std::string& id, double x, double y);
    void line(const std::string& id, const std::string& p1, const std::string& p2, bool construction = false);
    // kind and refs of a constraint without a value.
    void constraint(const std::string& id, const std::string& kind, std::vector<std::string> refs);
    // A dimension; value in mm (or deg for kind "angle").
    void dimension(const std::string& id, const std::string& kind, std::vector<std::string> refs, double value, bool driving = true);
    Json json() const;

    Json points = Json::array(), lines = Json::array(), circles = Json::array(), constraints = Json::array();
    Json arcs = Json::array(), splines = Json::array(), conics = Json::array(), patterns = Json::array();
};

// A rows x cols grid of rectangles as in the catalogue's cases P01 to P03 (cases/large-p0*.json): every rectangle has four
// points and four lines, horizontal and vertical sides and a width and a height; the neighbours in a row share a corner (a
// coincident constraint), the first rectangle of each row sits on the one below. One connected group, 8 unknowns a rectangle
// (6 for the first one with its corner fixed). The start positions are the solved ones moved by a seeded offset of up to 1.5 mm.
// fixCorner: the very first corner is fixed (fully determined sketch); without it the whole grid can still move (2 degrees of freedom).
struct GridInfo {
    Json sketch;
    std::size_t rectangles = 0;
    std::size_t unknowns = 0;  // solver unknowns the sketch has
    std::string cornerPoint;   // the point to drag in a grid without fixed corner
    double cornerX = 0.0, cornerY = 0.0;
};
GridInfo rectangleGrid(int rows, int cols, std::uint32_t seed, bool fixCorner);

// One source rectangle and `places` - 1 rectangles that are tied to it, the way an array copy is: every point of a copy is
// tied to the matching point of the source by a distanceX and a distanceY (8 constraints a copy; the copy has no constraint of its
// own). pattern: the copies are made by a rectangular pattern of the engine instead (sources: the four lines of the source
// rectangle), so the engine's own limits and equations apply.
GridInfo rectangleCopies(int places, bool pattern, bool fixCorner);


} // namespace hc::regression
