// The cache key of a resolved curve (features/geom_ref.hpp ResolvedCurve::key): equal text must mean an equal curve, or a step along it
// is taken from the cache although its path has moved. A spline can move in one place only: of a cubic spline with seven poles, the
// last but one changes the second half alone and neither its middle nor its end, so a few points along the curve do not tell the two
// apart. Through the real engine: the same client syncs the document twice, with that pole moved in between.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <array>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

// A control point spline n1 on the xz plane (seven poles, four equal spans) whose last but one pole lies at (50, v).
Json splineSketch(double v) {
    Json s{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    const std::array<std::array<double, 2>, 7> poles{{{0, 0}, {10, 0}, {20, 10}, {30, 10}, {40, 0}, {50, v}, {60, 0}}};
    Json ids = Json::array();
    for (std::size_t i = 0; i < poles.size(); ++i) {
        const std::string id = "n1p" + std::to_string(i + 1);
        s["points"].push_back(point(id, poles[i][0], poles[i][1]));
        s["constraints"].push_back(constraint("k" + id, "fix", {id}));
        ids.push_back(id);
    }
    s["splines"] = Json::array({{{"id", "n1"}, {"degree", 3}, {"poles", ids}, {"knots", {0.0, 1.0, 2.0, 3.0, 4.0}}, {"mults", {4, 1, 1, 1, 4}}, {"construction", false}}});
    return s;
}

Json pipeAlongSpline(double v) {
    const Json pipe{{"id", "f2"},
                    {"type", "pipe"},
                    {"name", "f2"},
                    {"component", "root"},
                    {"path", Json::array({{{"kind", "sketchCurve"}, {"sketch", "f1"}, {"curve", "n1"}}})},
                    {"section", "circular"},
                    {"sectionSize", mm(2.0)},
                    {"hollow", false},
                    {"operation", "newBody"},
                    {"body", "b1"}};
    return document(Json::array({sketchStep("f1", splineSketch(v), "xz"), pipe}), Json::array({body("b1", "f2")}));
}

} // namespace

TEST_CASE("curve key: a spline path that moves between its sampled points builds the step along it again") {
    Client c;
    const Reply first = c.sync(pipeAlongSpline(0.0));
    INFO("step f2: " << stepResult(first, "f2").dump());
    REQUIRE(stateOf(first, "f2") == "ok");
    const Reply moved = c.sync(pipeAlongSpline(12.0));
    REQUIRE(stateOf(moved, "f2") == "ok");
    CHECK_FALSE(stepResult(moved, "f2").value("cached", false));
    CHECK(meshKeyOf(moved, "b1") != meshKeyOf(first, "b1"));
    // The longer path gives more volume, the same as in an engine that never saw the first document.
    Client fresh;
    CHECK(volumeOf(moved, "b1") == doctest::Approx(volumeOf(fresh.sync(pipeAlongSpline(12.0)), "b1")).epsilon(1e-12));
    // Nothing changed: from the cache.
    CHECK(stepResult(c.sync(pipeAlongSpline(12.0)), "f2").value("cached", false));
}
