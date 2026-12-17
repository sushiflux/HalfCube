// The naming rules for the primitive steps: a reference to a face of a box, cylinder, sphere or torus survives a change of
// its sizes, plane and centre; it becomes reference_ambiguous when a later step cut the face into pieces and reference_lost when it
// removed the face, never a guess; and a primitive leaves the key of an extrusion of an older document as it was.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <set>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json planeXy() { return Json{{"kind", "originPlane"}, {"plane", "xy"}}; }

Json primitive(const std::string& type, const std::string& id, Json fields, const Json& plane, double cx, double cy, const std::string& operation,
               const std::string& body) {
    fields["id"] = id;
    fields["type"] = type;
    fields["name"] = id;
    fields["component"] = "root";
    fields["plane"] = plane;
    fields["center"] = {{"x", cx}, {"y", cy}};
    fields["operation"] = operation;
    fields["body"] = body;
    return fields;
}
Json boxStep(const std::string& id, const Json& plane, double cx, double cy, double w, double d, double h, const std::string& operation = "newBody",
             const std::string& body = "b2") {
    return primitive("box", id, {{"width", mm(w)}, {"depth", mm(d)}, {"height", mm(h)}}, plane, cx, cy, operation, body);
}
Json cylinderStep(const std::string& id, double cx, double cy, double diameter, double h) {
    return primitive("cylinder", id, {{"diameter", mm(diameter)}, {"height", mm(h)}}, planeXy(), cx, cy, "newBody", "b2");
}

// b1 (60 x 40 x 10, boxDocument), box f3 = b2 (20 x 20 x 10 at (100, 20)) and the given steps after it.
Json document3(const Json& steps = Json::array()) {
    Json all = Json::array({boxStep("f3", planeXy(), 100, 20, 20, 20, 10)});
    for (const auto& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f3")}));
}

// A face extrusion that holds a reference to a face of b2 (the "face" field of the step).
Json onFace(const std::string& id, const std::string& face, double distance = 5.0) { return faceExtrude(id, "b2", face, distance, "join", "b2"); }

} // namespace

TEST_CASE("primitive naming: a reference to a face of the box survives a change of sizes, centre and plane") {
    Client c;
    Json doc = document3(Json::array({onFace("f4", "f3:top")}));
    const Reply first = c.sync(doc);
    checkResolved(first, "f4");
    CHECK(volumeOf(first, "b2") == doctest::Approx(4000.0 + 400.0 * 5.0).epsilon(1e-9));

    // A size before it changes: the same role finds the same face, the extrusion grows with it.
    stepOf(doc, "f3")["width"] = mm(30);
    stepOf(doc, "f3")["height"] = mm(12);
    const Reply wider = c.sync(doc);
    checkResolved(wider, "f4");
    CHECK(volumeOf(wider, "b2") == doctest::Approx(30.0 * 20.0 * 12.0 + 30.0 * 20.0 * 5.0).epsilon(1e-9));
    CHECK(facePlaneOf(wider, "b2", "f4:end").point.Z() == doctest::Approx(17.0).epsilon(1e-9));  // 12 high, extruded 5 up

    // The centre and the plane.
    stepOf(doc, "f3")["center"] = {{"x", -40.0}, {"y", 60.0}};
    checkResolved(c.sync(doc), "f4");
    stepOf(doc, "f3")["plane"] = {{"kind", "originPlane"}, {"plane", "xz"}};
    const Reply onXz = c.sync(doc);
    // The top of a box on the xz plane looks along -Y, so its extrusion goes the other way and the reference still holds.
    checkResolved(onXz, "f4");
}

TEST_CASE("primitive naming: the names of every kind do not depend on its sizes") {
    Client c;
    Json doc = boxDocument(Json::array({boxStep("f3", planeXy(), 100, 0, 20, 30, 40, "newBody", "b3"), cylinderStep("f4", 0, 100, 10, 20),
                                        primitive("sphere", "f5", {{"diameter", mm(12)}}, planeXy(), 0, -100, "newBody", "b5"),
                                        primitive("torus", "f6", {{"majorDiameter", mm(30)}, {"minorDiameter", mm(8)}}, planeXy(), -100, 0, "newBody", "b6")}),
                           Json::array({body("b3", "f3"), body("b2", "f4"), body("b5", "f5"), body("b6", "f6")}));
    const Reply before = c.sync(doc);
    stepOf(doc, "f3")["width"] = mm(7);
    stepOf(doc, "f3")["height"] = mm(-9);
    stepOf(doc, "f4")["diameter"] = mm(3);
    stepOf(doc, "f4")["height"] = mm(-30);
    stepOf(doc, "f5")["diameter"] = mm(99);
    stepOf(doc, "f6")["minorDiameter"] = mm(25);
    const Reply after = c.sync(doc);
    for (const char* id : {"f3", "f4", "f5", "f6"}) checkResolved(after, id);
    for (const char* b : {"b3", "b2", "b5", "b6"}) {
        INFO(b);
        CHECK(faceNames(after, b) == faceNames(before, b));
        CHECK(edgeNames(after, b) == edgeNames(before, b));
        CHECK(vertexNames(after, b) == vertexNames(before, b));
    }
}

TEST_CASE("primitive naming: a reference to a face the box was cut into pieces says reference_ambiguous, never picks one") {
    Client c;
    Json doc = document3(Json::array({onFace("f5", "f3:top")}));
    // A slab through the middle of the box (x 98..102, the whole depth and height) cuts its top into two pieces.
    doc["timeline"].insert(doc["timeline"].begin() + 3, boxStep("f4", planeXy(), 100, 20, 4, 30, 30, "cut", "b2"));
    const Reply r = c.sync(doc);
    REQUIRE(stateOf(r, "f4") == "ok");
    const auto faces = faceNames(r, "b2");
    CHECK(faces.count("f3:top#1") == 1);
    CHECK(faces.count("f3:top#2") == 1);
    CHECK(faces.count("f3:top") == 0);
    checkLost(r, "f5", "face", "reference_ambiguous");
}

TEST_CASE("primitive naming: a reference to a face a later step removed says reference_lost, never guesses another") {
    Client c;
    Json doc = document3(Json::array({onFace("f5", "f3:top")}));
    // A box that starts on the top face and goes 6 mm into the material takes the whole top layer of the 10 mm high box.
    const Json plane{{"kind", "bodyFace"}, {"face", {{"body", "b2"}, {"face", "f3:top"}}}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}};
    doc["timeline"].insert(doc["timeline"].begin() + 3, boxStep("f4", plane, 100, 20, 40, 40, -6, "cut", "b2"));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());
    CHECK(volumeOf(r, "b2") == doctest::Approx(20.0 * 20.0 * 4.0).epsilon(1e-9));
    CHECK(faceNames(r, "b2").count("f3:top") == 0);
    checkLost(r, "f5", "face");
}

TEST_CASE("primitive naming: a step that stands on a face of a primitive keeps it after the primitive changed") {
    Client c;
    // The cap of a cylinder is the plane of a box; the cylinder grows taller and the box moves up with it.
    Json doc = boxDocument(Json::array({cylinderStep("f3", 100, 20, 10, 10),
                                        boxStep("f4", Json{{"kind", "bodyFace"}, {"face", {{"body", "b2"}, {"face", "f3:cap+"}}}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}},
                                                100, 20, 4, 4, 3, "join", "b2")}),
                           Json::array({body("b2", "f3")}));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());
    CHECK(facePlaneOf(r, "b2", "f4:top").point.Z() == doctest::Approx(13.0).epsilon(1e-9));
    stepOf(doc, "f3")["height"] = mm(25);
    const Reply taller = c.sync(doc);
    checkResolved(taller, "f4");
    CHECK(facePlaneOf(taller, "b2", "f4:top").point.Z() == doctest::Approx(28.0).epsilon(1e-9));
    // Turning the cylinder upside down puts cap+ at the plane: the same name now names the other end, and the step follows it.
    stepOf(doc, "f3")["height"] = mm(-25);
    const Reply down = c.sync(doc);
    checkResolved(down, "f4");
    CHECK(facePlaneOf(down, "b2", "f4:top").point.Z() == doctest::Approx(3.0).epsilon(1e-9));
}

TEST_CASE("primitive naming: a primitive leaves the key of an extrusion of an older document as it was") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    const Reply with = c.sync(document3());
    // The same mesh key for b1 with a primitive beside it, and the recorded one of the extrusion itself (the key text of
    // features/extrude.cpp, hashed): it never changes for a document of an earlier version.
    CHECK(meshKeyOf(with, "b1") == meshKeyOf(plain, "b1"));
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
}
