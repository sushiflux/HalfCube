// The naming rules for the construction steps: a plane or an axis on a part of a body follows that part
// when a value before it changes (survives), finds the one piece it names or reports reference_ambiguous when its face is cut in
// two (pieces), reports reference_lost when its face is gone and never takes another one (loss), and a construction step that
// nothing uses leaves the mesh keys of the bodies as they were (byte-identical keys; naming_regression_test.cpp stays unchanged). The corner-based
// datums (construction point, axis through two points, plane through three points) follow the same rules for body vertices.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json face(const char* b, const char* f) { return {{"kind", "bodyFace"}, {"face", {{"body", b}, {"face", f}}}}; }

Json offsetPlane(const std::string& id, const Json& plane, double distance) {
    return {{"id", id},
            {"type", "constructionPlane"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"definition", {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}}}};
}
Json edgeAxis(const std::string& id, const char* b, const char* e) {
    return {{"id", id},
            {"type", "constructionAxis"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"definition", {{"kind", "edge"}, {"edge", {{"body", b}, {"edge", e}}}}}};
}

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

double datumX(const Reply& r, std::string_view step) { return stepResult(r, step)["datum"]["origin"]["x"].get<double>(); }
double datumZ(const Reply& r, std::string_view step) { return stepResult(r, step)["datum"]["origin"]["z"].get<double>(); }

Json cornerRef(const std::string& name) { return {{"kind", "bodyVertex"}, {"vertex", {{"body", "b1"}, {"vertex", name}}}}; }
Json cornerPoint(const std::string& id, const std::string& vertex) {
    return {{"id", id}, {"type", "constructionPoint"}, {"name", id}, {"component", "root"}, {"visible", true},
            {"definition", {{"kind", "vertex"}, {"vertex", {{"body", "b1"}, {"vertex", vertex}}}}}};
}
Json twoPointAxis(const std::string& id, const std::string& a, const std::string& b) {
    return {{"id", id}, {"type", "constructionAxis"}, {"name", id}, {"component", "root"}, {"visible", true},
            {"definition", {{"kind", "twoPoints"}, {"point1", cornerRef(a)}, {"point2", cornerRef(b)}}}};
}
Json threePointPlane(const std::string& id, const std::string& a, const std::string& b, const std::string& c) {
    return {{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true},
            {"definition", {{"kind", "threePoints"}, {"points", Json::array({cornerRef(a), cornerRef(b), cornerRef(c)})}}}};
}

double datumY(const Reply& r, std::string_view step) { return stepResult(r, step)["datum"]["origin"]["y"].get<double>(); }

// The name of the vertex of a body at a place; the tests do not hard-code names that the engine builds from edges.
std::string vertexAt(const Reply& r, std::string_view body, double x, double y, double z) {
    for (const Json& v : bodyResult(r, body)["vertices"]) {
        const Json& p = v["point"];
        if (std::abs(p["x"].get<double>() - x) < 1e-6 && std::abs(p["y"].get<double>() - y) < 1e-6 && std::abs(p["z"].get<double>() - z) < 1e-6) return v["name"].get<std::string>();
    }
    FAIL("no vertex at " << x << ", " << y << ", " << z);
    return {};
}

} // namespace

TEST_CASE("construction naming: a plane and an axis on the box survive a change of its height") {
    Client c;
    Json doc = boxDocument(Json::array({offsetPlane("f3", face("b1", "f2:end"), 4), edgeAxis("f4", "b1", "f2:lateral:p3"), offsetPlane("f5", face("b1", "f2:side:l2"), 0)}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    CHECK(datumZ(before, "f3") == doctest::Approx(14.0));
    stepOf(doc, "f2")["distance"] = mm(30.0);
    const Reply after = c.sync(doc);
    REQUIRE(after.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4", "f5"}) checkResolved(after, id);
    CHECK(datumZ(after, "f3") == doctest::Approx(34.0));
    // The edge is still the one at (60, 40); it only got longer.
    CHECK(datumX(after, "f4") == doctest::Approx(60.0));
    CHECK(stepResult(after, "f4")["datum"]["origin"]["y"].get<double>() == doctest::Approx(40.0));
    // The right side's plane stays at x = 60.
    CHECK(datumX(after, "f5") == doctest::Approx(60.0));

    // The box gets wider: the right side moves with it.
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    CHECK(datumX(wider, "f5") == doctest::Approx(80.0));
    CHECK(datumX(wider, "f4") == doctest::Approx(80.0));
}

TEST_CASE("construction naming: a face cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // A block x 50..80, y 10..30 joined to the box cuts its right side (x = 60) into #1 (y < 10) and #2 (y > 30).
    const Json join = profileExtrude("f4", "f3", "m1,m2,m3,m4", 10, "join", "b1");
    const Reply r = c.sync(boxDocument(Json::array({sketchStep("f3", block(50, 10, 80, 30)), join, offsetPlane("f5", face("b1", "f2:side:l2"), 2),
                                                    offsetPlane("f6", face("b1", "f2:side:l2#1"), 2), offsetPlane("f7", face("b1", "f2:side:l2#2"), 2)})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f5", "definition.plane", "reference_ambiguous");
    CHECK(stepResult(r, "f5")["problem"]["reference"]["pieces"] == Json::array({"f2:side:l2#1", "f2:side:l2#2"}));
    CHECK_FALSE(stepResult(r, "f5").contains("datum"));
    // Each piece by its own name: both lie in x = 60, so both give the plane x = 62.
    checkResolved(r, "f6");
    checkResolved(r, "f7");
    CHECK(datumX(r, "f6") == doctest::Approx(62.0));
    CHECK(datumX(r, "f7") == doctest::Approx(62.0));
}

TEST_CASE("construction naming: a face that is gone is reference_lost, never another face") {
    Client c;
    // The face extrusion f3 joins on the top and takes the top face's name away; a plane after it on f2:end has nothing left.
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), offsetPlane("f4", face("b1", "f2:end"), 1),
                                                    edgeAxis("f5", "b1", "f2:lateral:p9")})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f4", "definition.plane");
    checkLost(r, "f5", "definition.edge");
    // Before the face extrusion the same reference is fine.
    const Reply early = c.sync(boxDocument(Json::array({offsetPlane("f4", face("b1", "f2:end"), 1), faceExtrude("f3", "b1", "f2:end", 5)})));
    REQUIRE(early.header["outcome"] == "ok");
    CHECK(datumZ(early, "f4") == doctest::Approx(11.0));
}

TEST_CASE("construction naming: a construction step nobody uses leaves every mesh key as it was") {
    // Bodies of older documents (the recorded documents' keys are checked in kind_stub_test.cpp); a construction plane and axis
    // between the box and a face join change nothing the bodies are made of.
    Client c;
    const Json without = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}));
    const Json with = boxDocument(Json::array({offsetPlane("f5", face("b1", "f2:end"), 3), edgeAxis("f6", "b1", "f2:lateral:p1"), faceExtrude("f3", "b1", "f2:end", 5)}));
    const Reply a = c.sync(without);
    Client fresh;
    const Reply b = fresh.sync(with);
    REQUIRE(a.header["outcome"] == "ok");
    REQUIRE(b.header["outcome"] == "ok");
    CHECK(meshKeyOf(a, "b1") == meshKeyOf(b, "b1"));
    CHECK(faceNames(a, "b1") == faceNames(b, "b1"));
    CHECK(edgeNames(a, "b1") == edgeNames(b, "b1"));
}

TEST_CASE("construction naming: a point, an axis and a plane on corners survive a change of the box") {
    Client c;
    Json doc = boxDocument(Json::array({cornerPoint("f3", "f2:end:p3"), twoPointAxis("f4", "f2:start:p1", "f2:end:p3"), threePointPlane("f5", "f2:start:p1", "f2:start:p2", "f2:end:p3")}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    CHECK(datumZ(before, "f3") == doctest::Approx(10.0));
    stepOf(doc, "f2")["distance"] = mm(30.0);
    const Reply taller = c.sync(doc);
    REQUIRE(taller.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4", "f5"}) checkResolved(taller, id);
    CHECK(datumX(taller, "f3") == doctest::Approx(60.0));
    CHECK(datumZ(taller, "f3") == doctest::Approx(30.0));
    // The axis still starts at the first corner and now points to the raised one.
    CHECK(stepResult(taller, "f4")["datum"]["direction"]["z"].get<double>() > 0.3);
    // The plane stands upright on the diagonal of the base.
    CHECK(std::abs(stepResult(taller, "f5")["datum"]["direction"]["z"].get<double>()) < 0.9);

    // The box gets wider: the corner moves with the right side.
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    CHECK(datumX(wider, "f3") == doctest::Approx(80.0));
}

TEST_CASE("construction naming: the corners a join creates are named by their edges, the old corners keep their names") {
    Client c;
    // A block x 50..80, y 10..30 joined to the box cuts its right side; the box corners stay, the block adds corners and the cut makes new ones.
    const Json join = profileExtrude("f4", "f3", "m1,m2,m3,m4", 10, "join", "b1");
    const Json sketch = sketchStep("f3", block(50, 10, 80, 30));
    const Reply r = c.sync(boxDocument(Json::array({sketch, join})));
    REQUIRE(r.header["outcome"] == "ok");
    const std::string cutLow = vertexAt(r, "b1", 60, 10, 10);
    const std::string cutHigh = vertexAt(r, "b1", 60, 30, 10);
    CHECK(cutLow != cutHigh);
    const Reply d = c.sync(boxDocument(Json::array({sketch, join, cornerPoint("f5", "f2:end:p2"), cornerPoint("f6", cutLow), cornerPoint("f7", cutHigh), cornerPoint("f8", "f4:end:q2")})));
    REQUIRE(d.header["outcome"] == "ok");
    for (const char* id : {"f5", "f6", "f7", "f8"}) checkResolved(d, id);
    // The box corner next to the cut is where it was; the two corners the cut made are told apart by their name (pieces of the cut edge).
    CHECK(datumX(d, "f5") == doctest::Approx(60.0));
    CHECK(datumY(d, "f5") == doctest::Approx(0.0));
    CHECK(datumY(d, "f6") == doctest::Approx(10.0));
    CHECK(datumY(d, "f7") == doctest::Approx(30.0));
    // A corner of the block follows the block: a block that ends at x = 70 puts it at 70.
    const Reply narrower = c.sync(boxDocument(Json::array({sketchStep("f3", block(50, 10, 70, 30)), join, cornerPoint("f8", "f4:end:q2")})));
    REQUIRE(narrower.header["outcome"] == "ok");
    CHECK(datumX(narrower, "f8") == doctest::Approx(70.0));
    CHECK(datumX(d, "f8") == doctest::Approx(80.0));
}

TEST_CASE("construction naming: a corner that is gone is reference_lost for the point, the axis and the plane, never another corner") {
    Client c;
    // The face extrusion joins on the top face: the four top corners get new names, so the old top corner names have nothing left.
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), cornerPoint("f4", "f2:end:p1"), twoPointAxis("f5", "f2:start:p1", "f2:end:p3"),
                                                    threePointPlane("f6", "f2:start:p1", "f2:start:p2", "f2:end:p2"), cornerPoint("f7", "f2:start:p3")})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f4", "definition.vertex");
    checkLost(r, "f5", "definition.point2");
    checkLost(r, "f6", "definition.points[2]");
    // A bottom corner keeps its name and its place.
    checkResolved(r, "f7");
    CHECK(datumZ(r, "f7") == doctest::Approx(0.0));
    // The top corner has its new name, and a point on it follows the raised face.
    const std::string raised = vertexAt(r, "b1", 0, 0, 15);
    const Reply moved = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), cornerPoint("f4", raised)})));
    REQUIRE(moved.header["outcome"] == "ok");
    CHECK(datumZ(moved, "f4") == doctest::Approx(15.0));
    // Before the face extrusion the same corner reference is fine.
    const Reply early = c.sync(boxDocument(Json::array({cornerPoint("f4", "f2:end:p1"), faceExtrude("f3", "b1", "f2:end", 5)})));
    REQUIRE(early.header["outcome"] == "ok");
    CHECK(datumZ(early, "f4") == doctest::Approx(10.0));
}

TEST_CASE("construction naming: corner-based construction steps nobody uses leave every mesh key as it was") {
    Client c;
    const Json without = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}));
    const Json with = boxDocument(Json::array({cornerPoint("f5", "f2:end:p1"), twoPointAxis("f6", "f2:start:p1", "f2:end:p3"), threePointPlane("f7", "f2:start:p1", "f2:start:p2", "f2:end:p2"),
                                               faceExtrude("f3", "b1", "f2:end", 5)}));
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
