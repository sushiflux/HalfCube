// The naming rules for the construction axis "normalToFace": it follows its face when a value before it changes
// (survives), finds the one piece it names or reports reference_ambiguous when its face is cut in two (pieces), reports
// reference_lost for a face or a corner that is gone and never takes another one (loss), and a step that nothing uses leaves the
// mesh keys of the bodies as they were (byte-identical keys). The same through model.sync, as a client sends it.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json normalAxis(const std::string& id, const char* face, const Json& point) {
    return {{"id", id},
            {"type", "constructionAxis"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"definition", {{"kind", "normalToFace"}, {"face", {{"body", "b1"}, {"face", face}}}, {"point", point}}}};
}
const Json kOrigin{{"kind", "originPoint"}};
Json cornerRef(const std::string& name) { return {{"kind", "bodyVertex"}, {"vertex", {{"body", "b1"}, {"vertex", name}}}}; }

// A block from (x0, y0) to (x1, y1) with fixed corners (ids q1..q4, m1..m4).
Json block(double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point("q1", x0, y0), point("q2", x1, y0), point("q3", x1, y1), point("q4", x0, y1)})},
           {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint("kq" + std::to_string(++k), "fix", {p}));
    return s;
}

double coordinate(const Reply& r, std::string_view step, const char* key, const char* axis) { return stepResult(r, step)["datum"][key][axis].get<double>(); }

} // namespace

TEST_CASE("construction naming normalToFace: the axis follows its face when the box gets higher or wider") {
    Client c;
    Json doc = boxDocument(Json::array({normalAxis("f3", "f2:end", kOrigin), normalAxis("f4", "f2:side:l2", kOrigin)}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    CHECK(coordinate(before, "f3", "origin", "z") == doctest::Approx(10.0));
    CHECK(coordinate(before, "f4", "origin", "x") == doctest::Approx(60.0));
    stepOf(doc, "f2")["distance"] = mm(30.0);
    const Reply taller = c.sync(doc);
    REQUIRE(taller.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4"}) checkResolved(taller, id);
    CHECK(coordinate(taller, "f3", "origin", "z") == doctest::Approx(30.0));
    CHECK(coordinate(taller, "f3", "direction", "z") == doctest::Approx(1.0));
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    CHECK(coordinate(wider, "f4", "origin", "x") == doctest::Approx(80.0));
    CHECK(coordinate(wider, "f4", "direction", "x") == doctest::Approx(1.0));
}

TEST_CASE("construction naming normalToFace: a face cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // A block x 50..80, y 10..30 joined to the box cuts its right side (x = 60) into #1 (y < 10) and #2 (y > 30).
    const Json join = profileExtrude("f4", "f3", "m1,m2,m3,m4", 10, "join", "b1");
    const Reply r = c.sync(boxDocument(Json::array({sketchStep("f3", block(50, 10, 80, 30)), join, normalAxis("f5", "f2:side:l2", kOrigin), normalAxis("f6", "f2:side:l2#1", kOrigin),
                                                    normalAxis("f7", "f2:side:l2#2", kOrigin)})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f5", "definition.face", "reference_ambiguous");
    CHECK(stepResult(r, "f5")["problem"]["reference"]["pieces"] == Json::array({"f2:side:l2#1", "f2:side:l2#2"}));
    CHECK_FALSE(stepResult(r, "f5").contains("datum"));
    // Each piece by its own name: both lie in x = 60, so both give the axis from (60, 0, 0) along +x.
    for (const char* id : {"f6", "f7"}) {
        checkResolved(r, id);
        CHECK(coordinate(r, id, "origin", "x") == doctest::Approx(60.0));
        CHECK(coordinate(r, id, "direction", "x") == doctest::Approx(1.0));
    }
}

TEST_CASE("construction naming normalToFace: a face or a corner that is gone is reference_lost, never another one") {
    Client c;
    // The face extrusion joins on the top and takes the top face's name and the four top corners' names away.
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), normalAxis("f4", "f2:end", kOrigin), normalAxis("f5", "f2:side:l2", cornerRef("f2:end:p1")),
                                                    normalAxis("f6", "f2:side:l2", cornerRef("f2:start:p1"))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f4", "definition.face");
    checkLost(r, "f5", "definition.point");
    // The bottom corner keeps its name: the axis is made.
    checkResolved(r, "f6");
    CHECK(coordinate(r, "f6", "origin", "x") == doctest::Approx(60.0));
    // Before the face extrusion the same references are fine.
    const Reply early = c.sync(boxDocument(Json::array({normalAxis("f4", "f2:end", kOrigin), faceExtrude("f3", "b1", "f2:end", 5)})));
    REQUIRE(early.header["outcome"] == "ok");
    CHECK(coordinate(early, "f4", "origin", "z") == doctest::Approx(10.0));
}

TEST_CASE("construction naming normalToFace: an axis nobody uses leaves every mesh key as it was") {
    Client c;
    const Json without = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}));
    const Json with = boxDocument(Json::array({normalAxis("f5", "f2:end", kOrigin), normalAxis("f6", "f2:side:l2", cornerRef("f2:start:p1")), faceExtrude("f3", "b1", "f2:end", 5)}));
    const Reply a = c.sync(without);
    Client fresh;
    const Reply b = fresh.sync(with);
    REQUIRE(a.header["outcome"] == "ok");
    REQUIRE(b.header["outcome"] == "ok");
    CHECK(meshKeyOf(a, "b1") == meshKeyOf(b, "b1"));
    CHECK(faceNames(a, "b1") == faceNames(b, "b1"));
    CHECK(edgeNames(a, "b1") == edgeNames(b, "b1"));
    CHECK(vertexNames(a, "b1") == vertexNames(b, "b1"));
}
