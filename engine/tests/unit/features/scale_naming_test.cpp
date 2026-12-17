// The naming rules for the scale step: a scaled body keeps every name it had, so a step that stands on one of its parts keeps it when a
// value before the scaling changes (survives); a part the steps before cut into pieces keeps its pieces and a reference to the whole name stays ambiguous
// (pieces); the fixed point of the scaling is reference_lost when its corner is gone, never another corner (loss); a body with curved faces keeps the names
// of its edges (chain); and a scale step beside an extrusion leaves its key as it was (byte-identical, naming_regression_test.cpp stays as it is).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = 3.14159265358979323846;
constexpr double kBox = 60.0 * 40.0 * 10.0;

Json corner(const std::string& name, const char* body = "b1") { return Json{{"kind", "bodyVertex"}, {"vertex", {{"body", body}, {"vertex", name}}}}; }

Json scaleAt(const std::string& id, const Json& point, double factor, const std::string& body = "b1") {
    return Json{{"id", id}, {"type", "scale"}, {"name", id}, {"component", "root"}, {"bodies", Json::array({body})}, {"point", point}, {"factor", {{"value", factor}}}};
}

Json scaleAxesAt(const std::string& id, const Json& point, double x, double y, double z, const std::string& body = "b1") {
    return Json{{"id", id}, {"type", "scale"}, {"name", id}, {"component", "root"}, {"bodies", Json::array({body})}, {"point", point},
                {"factors", {{"x", {{"value", x}}}, {"y", {{"value", y}}}, {"z", {{"value", z}}}}}};
}

// The volume the step itself measured on its result: the volume of a body in the reply is off by up to one percent for a B-spline wall (see scale_test.cpp).
double checkVolume(const Reply& r, const std::string& step) { return stepResult(r, step)["check"]["volume"].get<double>(); }

double extent(const Reply& r, const std::string& body, const char* end, const char* axis) { return bodyResult(r, body)["bbox"][end][axis].get<double>(); }

// A post across the box: x 20..30, y -5..45, cut through its whole height (region "bm1,bm2,bm3,bm4"): the top becomes f2:end#1 and f2:end#2.
Json postSketch(const std::string& id) {
    Json s{{"points", Json::array({point("bq1", 20, -5), point("bq2", 30, -5), point("bq3", 30, 45), point("bq4", 20, 45)})},
           {"lines", Json::array({line("bm1", "bq1", "bq2"), line("bm2", "bq2", "bq3"), line("bm3", "bq3", "bq4"), line("bm4", "bq4", "bq1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"bq1", "bq2", "bq3", "bq4"}) s["constraints"].push_back(constraint("kb" + std::to_string(++k), "fix", {p}));
    return sketchStep(id, s, "xy");
}

Json cylinderStep(double diameter) {
    return Json{{"id", "f9"}, {"type", "cylinder"}, {"name", "f9"}, {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                {"center", {{"x", 100.0}, {"y", 0.0}}}, {"diameter", mm(diameter)}, {"height", mm(20)}, {"operation", "newBody"}, {"body", "b2"}};
}

} // namespace

TEST_CASE("scale naming: a step on the scaled body survives a change of the box before the scaling, evenly and by axis") {
    Client c;
    for (const bool even : {true, false}) {
        INFO((even ? "even" : "per axis"));
        const Json scale = even ? scaleAt("f3", {{"kind", "originPoint"}}, 2.0) : scaleAxesAt("f3", {{"kind", "originPoint"}}, 2.0, 0.5, 3.0);
        const double f = even ? 8.0 : 3.0;
        Json doc = boxDocument(Json::array({scale, faceSketchStep("f4", "b1", "f2:end", disc("1", 10, 10, 3)), faceExtrude("f5", "b1", "f2:end", 5.0, "join", "b1")}));
        const Reply before = c.sync(doc);
        INFO(before.header.dump());
        REQUIRE(before.header["outcome"] == "ok");
        checkResolved(before, "f4");
        checkResolved(before, "f5");

        // The box gets wider (60 -> 80): the names stay, the volume follows the formula.
        stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
        const Reply wider = c.sync(doc);
        REQUIRE(wider.header["outcome"] == "ok");
        checkResolved(wider, "f4");
        checkResolved(wider, "f5");
        CHECK(faceNames(wider, "b1") == faceNames(before, "b1"));
        CHECK(edgeNames(wider, "b1") == edgeNames(before, "b1"));
        CHECK(vertexNames(wider, "b1") == vertexNames(before, "b1"));
        const double scaledTop = even ? 160.0 * 80.0 : 160.0 * 20.0;
        CHECK(volumeOf(wider, "b1") == doctest::Approx(80.0 * 40.0 * 10.0 * f + scaledTop * 5.0).epsilon(1e-9));

        // The box gets higher (10 -> 14): a step on a face of the box before the scaling is still on it.
        stepOf(doc, "f2")["distance"] = mm(14);
        const Reply taller = c.sync(doc);
        REQUIRE(taller.header["outcome"] == "ok");
        checkResolved(taller, "f5");
        CHECK(faceNames(taller, "b1") == faceNames(before, "b1"));
    }
}

TEST_CASE("scale naming: a part of the body cut in two keeps its pieces, the whole name stays ambiguous, one piece by its name works") {
    Client c;
    const Json cut = profileExtrude("f8", "f7", "bm1,bm2,bm3,bm4", 10, "cut", "b1");
    const Reply cutOnly = c.sync(boxDocument(Json::array({postSketch("f7"), cut})));
    REQUIRE(cutOnly.header["outcome"] == "ok");
    CHECK(faceNames(cutOnly, "b1").count("f2:end#1") == 1);
    CHECK(faceNames(cutOnly, "b1").count("f2:end#2") == 1);

    for (const bool even : {true, false}) {
        INFO((even ? "even" : "per axis"));
        const Json scale = even ? scaleAt("f9", {{"kind", "originPoint"}}, 2.0) : scaleAxesAt("f9", {{"kind", "originPoint"}}, 2.0, 0.5, 3.0);
        const Reply scaled = c.sync(boxDocument(Json::array({postSketch("f7"), cut, scale})));
        INFO(scaled.header.dump());
        REQUIRE(scaled.header["outcome"] == "ok");
        // The pieces are the pieces they were, the whole set of names is the same.
        CHECK(faceNames(scaled, "b1") == faceNames(cutOnly, "b1"));
        CHECK(edgeNames(scaled, "b1") == edgeNames(cutOnly, "b1"));
        CHECK(vertexNames(scaled, "b1") == vertexNames(cutOnly, "b1"));

        // A step that names the whole top face is ambiguous and names its pieces; nothing is picked.
        const Reply whole = c.sync(boxDocument(Json::array({postSketch("f7"), cut, scale, faceExtrude("f10", "b1", "f2:end", 2.0, "join", "b1")})));
        CHECK(stateOf(whole, "f9") == "ok");
        checkLost(whole, "f10", "face", "reference_ambiguous");
        REQUIRE(stepResult(whole, "f10")["problem"]["reference"].contains("pieces"));
        CHECK(stepResult(whole, "f10")["problem"]["reference"]["pieces"].size() == 2);

        // One piece by its name keeps working: a sketch on it.
        const Reply piece = c.sync(boxDocument(Json::array({postSketch("f7"), cut, scale, faceSketchStep("f10", "b1", "f2:end#1", disc("1", 5, 10, 2))})));
        checkResolved(piece, "f10");
    }
}

TEST_CASE("scale naming: the fixed point survives a change of the box, follows its corner, and is reference_lost when the corner is gone") {
    Client c;
    // The far top corner (60, 40, 10) as the fixed point, doubled: the body grows away from it.
    Json doc = boxDocument(Json::array({scaleAt("f3", corner("f2:end:p3"), 2.0)}));
    const Reply before = c.sync(doc);
    INFO(before.header.dump());
    REQUIRE(before.header["outcome"] == "ok");
    CHECK(extent(before, "b1", "max", "x") == doctest::Approx(60.0).epsilon(1e-6));
    CHECK(extent(before, "b1", "max", "z") == doctest::Approx(10.0).epsilon(1e-6));
    CHECK(extent(before, "b1", "min", "x") == doctest::Approx(-60.0).epsilon(1e-6));

    stepOf(doc, "f2")["distance"] = mm(30);
    const Reply taller = c.sync(doc);
    REQUIRE(taller.header["outcome"] == "ok");
    checkResolved(taller, "f3");
    CHECK(extent(taller, "b1", "max", "z") == doctest::Approx(30.0).epsilon(1e-6));
    CHECK(extent(taller, "b1", "min", "z") == doctest::Approx(-30.0).epsilon(1e-6));

    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    CHECK(extent(wider, "b1", "max", "x") == doctest::Approx(80.0).epsilon(1e-6));

    // The top corners get new names when a face extrusion joins on the top face: the old corner name has nothing left, and no other corner stands in for it.
    const Reply lost = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), scaleAt("f4", corner("f2:end:p1"), 2.0)})));
    REQUIRE(lost.header["type"] == "modelResult");
    CHECK(stateOf(lost, "f4") == "error");
    checkLost(lost, "f4", "point");
    CHECK(volumeOf(lost, "b1") == doctest::Approx(kBox + 60.0 * 40.0 * 5.0).epsilon(1e-9));  // the body is as the extrusion left it
    // A bottom corner keeps its name: the scaling is built.
    const Reply bottom = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), scaleAt("f4", corner("f2:start:p1"), 2.0)})));
    checkResolved(bottom, "f4");
    CHECK(extent(bottom, "b1", "max", "z") == doctest::Approx(30.0).epsilon(1e-6));
    // A name that never existed is lost as well.
    const Reply never = c.sync(boxDocument(Json::array({scaleAt("f3", corner("f2:end:nowhere"), 2.0)})));
    checkLost(never, "f3", "point");
}

TEST_CASE("scale naming: a body with curved faces keeps the names of its faces, edges and corners through a change of its size before") {
    Client c;
    for (const bool even : {true, false}) {
        INFO((even ? "even" : "per axis"));
        const Json scale = even ? scaleAt("f3", {{"kind", "originPoint"}}, 2.0, "b2") : scaleAxesAt("f3", {{"kind", "originPoint"}}, 2.0, 3.0, 0.5, "b2");
        const double f = even ? 8.0 : 3.0;
        Json doc = boxDocument(Json::array({cylinderStep(20), scale}), Json::array({body("b2", "f9")}));
        const Reply plain = c.sync(boxDocument(Json::array({cylinderStep(20)}), Json::array({body("b2", "f9")})));
        const Reply before = c.sync(doc);
        INFO(before.header.dump());
        REQUIRE(before.header["outcome"] == "ok");
        CHECK(faceNames(before, "b2") == faceNames(plain, "b2"));
        CHECK(edgeNames(before, "b2") == edgeNames(plain, "b2"));
        CHECK(vertexNames(before, "b2") == vertexNames(plain, "b2"));
        CHECK((even ? volumeOf(before, "b2") : checkVolume(before, "f3")) == doctest::Approx(kPi * 100.0 * 20.0 * f).epsilon(1e-9));
        // A wider cylinder (diameter 30): the same names, the volume by the formula.
        doc["timeline"][2]["diameter"] = mm(30);
        const Reply wider = c.sync(doc);
        REQUIRE(wider.header["outcome"] == "ok");
        CHECK(faceNames(wider, "b2") == faceNames(before, "b2"));
        CHECK(edgeNames(wider, "b2") == edgeNames(before, "b2"));
        CHECK((even ? volumeOf(wider, "b2") : checkVolume(wider, "f3")) == doctest::Approx(kPi * 225.0 * 20.0 * f).epsilon(1e-9));
    }
}

TEST_CASE("scale naming: a scale step beside an extrusion leaves its key as it was, and a body it did not scale keeps its mesh key") {
    Client c;
    const Reply plain = c.sync(boxDocument(Json::array({cylinderStep(20)}), Json::array({body("b2", "f9")})));
    const Reply with = c.sync(boxDocument(Json::array({cylinderStep(20), scaleAt("f3", {{"kind", "originPoint"}}, 2.0, "b2")}), Json::array({body("b2", "f9")})));
    REQUIRE(with.header["outcome"] == "ok");
    // The same mesh key for b1 with a scaled body beside it, and the recorded one of the extrusion itself (the key text of features/extrude.cpp, hashed):
    // it never changes for a document of an earlier version.
    CHECK(meshKeyOf(with, "b1") == meshKeyOf(plain, "b1"));
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
    // The scaled body is another body than before.
    CHECK(meshKeyOf(with, "b2") != meshKeyOf(plain, "b2"));
}
