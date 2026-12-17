// The naming rules for the coil step: a reference to a face of a coil (its end cap, its start cap, its wire surface) survives a change
// of turns, wire size and diameter; it becomes reference_lost when a later step removed the face, never a guess; the names of its faces do
// not depend on its sizes; and a coil leaves the key of an extrusion of an older document as it was.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <set>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json planeXy() { return Json{{"kind", "originPlane"}, {"plane", "xy"}}; }

Json scalar(double v) { return Json{{"value", v}}; }
Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }

// A coil of 5 turns, 20 mm high, 20 mm wide with a 2 mm wire, standing at (100, 20) on the xy plane.
Json coilStep(const std::string& id, double cx = 100, double cy = 20, const std::string& operation = "newBody", const std::string& body = "b2") {
    return Json{{"id", id},
                {"type", "coil"},
                {"name", id},
                {"component", "root"},
                {"plane", planeXy()},
                {"center", {{"x", cx}, {"y", cy}}},
                {"diameter", mm(20)},
                {"coilType", "revolutionsHeight"},
                {"revolutions", scalar(5)},
                {"height", mm(20)},
                {"pitch", mm(4)},
                {"angle", deg(0)},
                {"section", "circular"},
                {"sectionSize", mm(2)},
                {"operation", operation},
                {"body", body}};
}

Json boxStep(const std::string& id, double cx, double cy, double w, double d, double h, const std::string& operation, const std::string& body) {
    return Json{{"id", id},
                {"type", "box"},
                {"name", id},
                {"component", "root"},
                {"plane", planeXy()},
                {"center", {{"x", cx}, {"y", cy}}},
                {"width", mm(w)},
                {"depth", mm(d)},
                {"height", mm(h)},
                {"operation", operation},
                {"body", body}};
}

// b1 (boxDocument), coil f3 = b2 and the given steps after it.
Json document3(const Json& steps = Json::array()) {
    Json all = Json::array({coilStep("f3")});
    for (const auto& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f3")}));
}

// A face extrusion that holds a reference to a face of b2 (the "face" field of the step).
Json onFace(const std::string& id, const std::string& face, double distance = 5.0) { return faceExtrude(id, "b2", face, distance, "join", "b2"); }

const double kPi = 3.14159265358979323846;

} // namespace

TEST_CASE("coil naming: a reference to the end cap survives a change of turns, wire size, diameter and height") {
    Client c;
    Json doc = document3(Json::array({onFace("f4", "f3:end")}));
    const Reply first = c.sync(doc);
    checkResolved(first, "f4");
    // The wire (area x path length, Pappus) plus the cap disc pulled out 5 mm.
    CHECK(volumeOf(first, "b2") > kPi * 1.0 * 2.0 * kPi * 10.0 * 5.0);

    stepOf(doc, "f3")["revolutions"] = scalar(7);
    stepOf(doc, "f3")["height"] = mm(28);
    checkResolved(c.sync(doc), "f4");
    stepOf(doc, "f3")["sectionSize"] = mm(1.5);
    checkResolved(c.sync(doc), "f4");
    stepOf(doc, "f3")["diameter"] = mm(30);
    checkResolved(c.sync(doc), "f4");
    // The start cap is as stable as the end cap.
    Json start = document3(Json::array({onFace("f4", "f3:start")}));
    const Reply s1 = c.sync(start);
    checkResolved(s1, "f4");
    stepOf(start, "f3")["diameter"] = mm(14);
    stepOf(start, "f3")["revolutions"] = scalar(2.5);
    stepOf(start, "f3")["height"] = mm(10);
    checkResolved(c.sync(start), "f4");
}

TEST_CASE("coil naming: the names of the faces do not depend on its sizes, and more turns only add pieces at the end") {
    Client c;
    Json doc = document3();
    const Reply before = c.sync(doc);
    const auto faces = faceNames(before, "b2");
    // The wire's surface comes in one piece per turn, numbered along the spine from the start; the two caps have their own roles.
    CHECK(faces.count("f3:start") == 1);
    CHECK(faces.count("f3:end") == 1);
    for (int turn = 1; turn <= 5; ++turn) CHECK(faces.count("f3:side:circle#" + std::to_string(turn)) == 1);
    CHECK(faces.count("f3:side:circle#6") == 0);

    // Another height, diameter and wire size at the same number of turns: the very same names.
    stepOf(doc, "f3")["height"] = mm(36);
    stepOf(doc, "f3")["diameter"] = mm(40);
    stepOf(doc, "f3")["sectionSize"] = mm(3);
    const Reply resized = c.sync(doc);
    checkResolved(resized, "f3");
    CHECK(faceNames(resized, "b2") == faces);
    CHECK(edgeNames(resized, "b2") == edgeNames(before, "b2"));
    CHECK(vertexNames(resized, "b2") == vertexNames(before, "b2"));

    // More turns: the pieces of the first five turns keep their names, the new ones are numbered after them, the end cap stays "end".
    stepOf(doc, "f3")["revolutions"] = scalar(9);
    stepOf(doc, "f3")["height"] = mm(72);
    const Reply longer = c.sync(doc);
    checkResolved(longer, "f3");
    const auto more = faceNames(longer, "b2");
    for (const auto& name : faces) CHECK_MESSAGE(more.count(name) == 1, name);
    CHECK(more.count("f3:side:circle#9") == 1);
    CHECK(more.size() == faces.size() + 4);
}

TEST_CASE("coil naming: a reference to a cap that was cut into pieces says reference_ambiguous, never picks one") {
    Client c;
    Json doc = document3(Json::array({onFace("f6", "f3:start")}));
    // Two thin cuts on the xy plane, one up and one down, take a band of 0.4 mm out of the wire at its start and cut the start cap in two.
    doc["timeline"].insert(doc["timeline"].begin() + 3, boxStep("f4", 100, 20, 40, 40, 0.2, "cut", "b2"));
    doc["timeline"].insert(doc["timeline"].begin() + 4, boxStep("f5", 100, 20, 40, 40, -0.2, "cut", "b2"));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());
    REQUIRE_MESSAGE(stateOf(r, "f5") == "ok", stepResult(r, "f5").dump());
    const auto faces = faceNames(r, "b2");
    CHECK(faces.count("f3:start#1") == 1);
    CHECK(faces.count("f3:start#2") == 1);
    CHECK(faces.count("f3:start") == 0);
    checkLost(r, "f6", "face", "reference_ambiguous");
}

TEST_CASE("coil naming: a reference to a cap a later step removed says reference_lost, never guesses another") {
    Client c;
    Json doc = document3(Json::array({onFace("f6", "f3:start")}));
    // Two cuts on the xy plane, one up and one down, take the first stretch of the wire with its start cap (the wire rises 4 mm per turn,
    // so everything below 2 mm is about the first half turn).
    doc["timeline"].insert(doc["timeline"].begin() + 3, boxStep("f4", 100, 20, 40, 40, 2, "cut", "b2"));
    doc["timeline"].insert(doc["timeline"].begin() + 4, boxStep("f5", 100, 20, 40, 40, -2, "cut", "b2"));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());
    REQUIRE_MESSAGE(stateOf(r, "f5") == "ok", stepResult(r, "f5").dump());
    CHECK(faceNames(r, "b2").count("f3:start") == 0);
    CHECK(faceNames(r, "b2").count("f3:end") == 1);
    checkLost(r, "f6", "face");
}

TEST_CASE("coil naming: a coil leaves the key of an extrusion of an older document as it was") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    const Reply with = c.sync(document3());
    // The same mesh key for b1 with a coil beside it, and the recorded one of the extrusion itself (the key text of features/extrude.cpp,
    // hashed): it never changes for a document of an earlier version.
    CHECK(meshKeyOf(with, "b1") == meshKeyOf(plain, "b1"));
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
}
