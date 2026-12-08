// The construction point "at" (features/construction_def_at.cpp): the point a point reference gives, wherever that point comes from:
// the centre of a sketch circle or arc (ellipses likewise), of a circular body edge, of a spherical or toroidal face; a corner, a sketch point,
// the origin and an earlier construction point. What cannot be a point is refused by name (a straight edge, a flat or cylindrical face
// are reference_unsuitable; a sketch line or an axis is no point at all and the document is refused), and the step makes no body.
#include "features/construction_point_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::points;

namespace {

// A sphere or torus primitive on the xy plane with its centre at (cx, cy, 0), as a new body.
Json roundStep(const std::string& id, const char* type, double cx, double cy, const std::string& body) {
    Json s{{"id", id}, {"type", type}, {"name", id}, {"component", "root"}, {"plane", originPlane("xy")}, {"center", {{"x", cx}, {"y", cy}}},
           {"operation", "newBody"}, {"body", body}};
    if (std::string(type) == "sphere") s["diameter"] = mm(12.0);
    else {
        s["majorDiameter"] = mm(30.0);
        s["minorDiameter"] = mm(8.0);
    }
    return s;
}

// The box b1, a cylinder b2 (radius 5 at (100, 0), 10 high; sketch f3, extrusion f4), a sphere b3 and a torus b4 (steps f5 and f6), then the steps.
Json withRound(const Json& steps) {
    Json all = Json::array({sketchStep("f3", disc("1", 100, 0, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2"), roundStep("f5", "sphere", 200, 10, "b3"),
                            roundStep("f6", "torus", -100, 20, "b4")});
    for (const Json& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f4"), body("b3", "f5"), body("b4", "f6")}));
}

} // namespace

TEST_CASE("construction point at: the centre of a sketch circle and arc, on the plane the sketch lies on") {
    Client c;
    Figure flat("a");
    flat.circle(3, 4, 2).arc(1, 1, 6, 1, 1, 6);
    Figure upright("b");
    upright.circle(3, 4, 2);
    const Reply r = c.sync(stepsDocument(Json::array({figureStep("f1", "xy", flat), figureStep("f2", "xz", upright), atStep("f3", curveRef("f1", "ac1")),
                                                      atStep("f4", curveRef("f1", "aa1")), atStep("f5", curveRef("f2", "bc1"))})));
    REQUIRE(r.header["outcome"] == "ok");
    checkPointAt(r, "f3", 3, 4, 0);
    checkPointAt(r, "f4", 1, 1, 0);
    // The xz plane: the sketch's x along X, its y along Z.
    checkPointAt(r, "f5", 3, 0, 4);
    CHECK(r.header["bodies"].size() == 0);
}

TEST_CASE("construction point at: a sketch point, the origin, a corner and an earlier construction point are points themselves") {
    Client c;
    Figure fig("a");
    const std::string p = fig.pointAt(7, 8);
    const Reply r = c.sync(boxDocument(Json::array({figureStep("f3", "xy", fig), atStep("f4", sketchPointRef("f3", p)), atStep("f5", kOriginPoint),
                                                    atStep("f6", vertexRef("b1", "f2:end:p3")), atStep("f7", construction("f6")), atStep("f8", construction("f4"))})));
    REQUIRE(r.header["outcome"] == "ok");
    checkPointAt(r, "f4", 7, 8, 0);
    checkPointAt(r, "f5", 0, 0, 0);
    checkPointAt(r, "f6", 60, 40, 10);
    checkPointAt(r, "f7", 60, 40, 10);
    checkPointAt(r, "f8", 7, 8, 0);
}

TEST_CASE("construction point at: the centre of a circular body edge, a sphere and a torus") {
    Client c;
    const Reply r = c.sync(withRound(Json::array({atStep("f7", edgeRef("b2", "f4:end:c1")), atStep("f8", edgeRef("b2", "f4:start:c1")),
                                                  atStep("f9", faceRef("b3", "f5:sphere")), atStep("f10", faceRef("b4", "f6:torus"))})));
    REQUIRE_MESSAGE(r.header["outcome"] == "ok", r.header.dump());
    // The top and bottom circle of the cylinder, the middle of the sphere, the middle of the torus.
    checkPointAt(r, "f7", 100, 0, 10);
    checkPointAt(r, "f8", 100, 0, 0);
    checkPointAt(r, "f9", 200, 10, 0);
    checkPointAt(r, "f10", -100, 20, 0);
}

TEST_CASE("construction point at: what is no centre is refused by name, with the field") {
    Client c;
    const Reply r = c.sync(withRound(Json::array({atStep("f7", edgeRef("b1", "f2:end:l1")), atStep("f8", faceRef("b1", "f2:end")), atStep("f9", faceRef("b2", "f4:side:c1")),
                                                  atStep("f10", edgeRef("b1", "f2:lateral:p9"))})));
    REQUIRE(r.header["type"] == "modelResult");
    for (const char* id : {"f7", "f8", "f9"}) {
        INFO("step " << id << ": " << stepResult(r, id).dump());
        CHECK(stateOf(r, id) == "error");
        CHECK(problemOf(r, id) == "reference_unsuitable");
        CHECK_FALSE(stepResult(r, id).contains("datum"));
        CHECK(stepResult(r, id)["problem"]["reference"]["field"] == "definition.point");
    }
    const auto message = [&](const char* id) { return stepResult(r, id)["problem"]["message"].get<std::string>(); };
    CHECK(message("f7").find("is not circular, so it has no centre") != std::string::npos);
    CHECK(message("f8").find("is no sphere or torus, so it has no centre") != std::string::npos);
    CHECK(message("f9").find("is no sphere or torus, so it has no centre") != std::string::npos);
    // An edge that does not exist is lost, not guessed.
    checkLost(r, "f10", "definition.point");
}

TEST_CASE("construction point at: a reference that can never be a point makes the document bad") {
    Client c;
    Figure fig("a");
    fig.line(0, 0, 10, 0);
    const auto refused = [&](const Json& step) {
        const Reply r = c.sync(boxDocument(Json::array({figureStep("f3", "xy", fig), step})));
        INFO(step.dump());
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
    };
    refused(atStep("f4", curveRef("f3", "al1")));                      // a line has no centre
    refused(atStep("f4", originPlane("xy")));                          // a plane
    refused(atStep("f4", originAxis("x")));                            // an axis
    refused(atStep("f4", construction("f4")));                         // a step that does not come earlier
    refused(atStep("f4", vertexRef("b9", "f9:end:p1")));               // a body no step creates
    refused(atStep("f4", sketchPointRef("f3", "nothere")));            // a sketch point that does not exist
}

TEST_CASE("construction point at: comes from the cache, can be switched off, and a later step reads the point") {
    Client c;
    Figure fig("a");
    fig.circle(3, 4, 2);
    Json doc = boxDocument(Json::array({figureStep("f3", "xy", fig), atStep("f4", curveRef("f3", "ac1")),
                                        pointStep("f5", {{"kind", "at"}, {"point", construction("f4")}})}));
    doc["timeline"].push_back(Json{{"id", "f6"},
                                   {"type", "constructionAxis"},
                                   {"name", "f6"},
                                   {"component", "root"},
                                   {"visible", true},
                                   {"definition", {{"kind", "twoPoints"}, {"point1", kOriginPoint}, {"point2", construction("f4")}}}});
    const Reply first = c.sync(doc);
    REQUIRE(first.header["outcome"] == "ok");
    const Json& axis = stepResult(first, "f6")["datum"];
    CHECK(axis["direction"]["x"].get<double>() == doctest::Approx(0.6));
    CHECK(axis["direction"]["y"].get<double>() == doctest::Approx(0.8));
    // Name and eye leave the key alone; the circle moves its centre and builds the point again.
    stepOf(doc, "f4")["name"] = "Mitte";
    stepOf(doc, "f4")["visible"] = false;
    CHECK(stepResult(c.sync(doc), "f4").value("cached", false));
    stepOf(doc, "f3")["sketch"]["points"][0]["x"] = 5.0;
    stepOf(doc, "f3")["sketch"]["points"][0]["y"] = 12.0;
    const Reply moved = c.sync(doc);
    CHECK_FALSE(stepResult(moved, "f4").value("cached", false));
    checkPointAt(moved, "f4", 5, 12, 0);
    // Switched off: the steps that read it follow.
    stepOf(doc, "f4")["suppressed"] = true;
    const Reply off = c.sync(doc);
    CHECK(stateOf(off, "f4") == "suppressed");
    CHECK(stateOf(off, "f5") == "suppressed");
    CHECK(stateOf(off, "f6") == "suppressed");
}
