// The naming rules for the shell step: a step that stands on a part the shell made or left keeps it when a value
// before it changes (survives: the box, the thickness, the side, an earlier fillet), an open face cut in two by an earlier cut is opened
// with both pieces (a set), a part that is gone is reference_lost and never replaced by another one (loss), and a rebuild gives the same
// bytes (determinism). The names the shell gives: the outside of the walls keeps the names of the body's faces in every mode,
// <step>:inner:<face> is the face of the cavity that follows <face>, <step>:rim:<edge> the side of an opening cut as a prism, and an open
// face the walls cut into a ring keeps its own name.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <numbers>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;

Json shellStep(const std::string& id, const std::vector<std::string>& open, double thickness, const std::string& side) {
    Json faces = Json::array();
    for (const std::string& f : open) faces.push_back(Json{{"body", "b1"}, {"face", f}});
    return Json{{"id", id}, {"type", "shell"}, {"name", id}, {"component", "root"}, {"body", "b1"}, {"openFaces", faces}, {"thickness", mm(thickness)}, {"side", side}};
}

// A box 60 x 40 x 30 (sketch f1 with the width as dimension d1, extrusion f2), then the steps.
Json box30(const Json& steps) {
    Json timeline = Json::array({sketchStep("f1", rectangle(60, 40)), profileExtrude("f2", "f1", "l1,l2,l3,l4", 30, "newBody", "b1")});
    for (const Json& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

// A sketch on a face (its ids carry the step id: ids are unique in the whole document); on a vertical face +Z up, since the helper's +Y
// would lie across it.
Json onFace(const std::string& id, const std::string& face, bool vertical = false) {
    Json s = faceSketchStep(id, "b1", face, disc(id, 0, 0, 1));
    if (vertical) s["plane"]["up"] = Json{{"x", 0.0}, {"y", 0.0}, {"z", 1.0}};
    return s;
}

// A rectangle with every corner fixed on the xy plane (region "<p>1,<p>2,<p>3,<p>4").
Json fixedRectangle(const std::string& id, const std::string& p, double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point(p + "q1", x0, y0), point(p + "q2", x1, y0), point(p + "q3", x1, y1), point(p + "q4", x0, y1)})},
           {"lines", Json::array({line(p + "1", p + "q1", p + "q2"), line(p + "2", p + "q2", p + "q3"), line(p + "3", p + "q3", p + "q4"), line(p + "4", p + "q4", p + "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* q : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint(p + "k" + std::to_string(++k), "fix", {p + q}));
    return sketchStep(id, s, "xy");
}

Json filletStep(const std::string& id, const std::string& edge, double radius) {
    return Json{{"id", id}, {"type", "fillet"}, {"name", id}, {"component", "root"},
                {"sets", Json::array({{{"edges", Json::array({Json{{"body", "b1"}, {"edge", edge}}})}, {"radius", mm(radius)}}})}};
}

double cornerArea(double r) { return (1.0 - kPi / 4.0) * r * r; }

} // namespace

TEST_CASE("shell naming: steps on the cavity floor, an inner wall and the outside survive a change of the box, the thickness and the side") {
    Client c;
    Json doc = box30(Json::array({shellStep("f3", {"f2:end"}, 2, "inside"), onFace("f4", "f3:inner:f2:start"), onFace("f5", "f3:inner:f2:side:l2", true),
                                  onFace("f6", "f2:side:l2", true)}));
    const Reply before = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(before, "f3") == "ok", stepResult(before, "f3").dump());
    for (const char* s : {"f4", "f5", "f6"}) checkResolved(before, s);

    // The box 80 wide: the same names, the cavity 76 wide.
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80);
    const Reply wider = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(wider, "f3") == "ok", stepResult(wider, "f3").dump());
    CHECK(volumeOf(wider, "b1") == doctest::Approx(80.0 * 40 * 30 - 76.0 * 36 * 28).epsilon(1e-9));
    for (const char* s : {"f4", "f5", "f6"}) checkResolved(wider, s);

    stepOf(doc, "f3")["thickness"] = mm(3);
    const Reply thicker = c.sync(doc);
    for (const char* s : {"f4", "f5", "f6"}) checkResolved(thicker, s);
    CHECK(facePlaneOf(thicker, "b1", "f3:inner:f2:start").point.Z() == doctest::Approx(3.0));

    // Outside and both: the outside keeps the body's names, the cavity is named after the same faces.
    for (const char* side : {"outside", "both"}) {
        INFO(side);
        stepOf(doc, "f3")["side"] = side;
        const Reply r = c.sync(doc);
        REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
        for (const char* s : {"f4", "f5", "f6"}) checkResolved(r, s);
    }
}

TEST_CASE("shell naming: the open face cut into a ring keeps its name, its outer edges keep theirs, the new inner edges follow their faces") {
    Client c;
    const Reply r = c.sync(box30(Json::array({shellStep("f3", {"f2:end"}, 2, "inside"), onFace("f4", "f2:end")})));
    REQUIRE(stateOf(r, "f3") == "ok");
    checkResolved(r, "f4");
    const auto edges = edgeNames(r, "b1");
    for (const char* kept : {"f2:end:l1", "f2:end:l2", "f2:end:l3", "f2:end:l4"}) CHECK(edges.count(kept) == 1);
    // The inner edge of the ring between the ring and the inner wall of l1.
    CHECK(edges.count("f3:edge:f2:end|f3:inner:f2:side:l1") == 1);
    // The edge of the cavity between floor and wall, named after both.
    CHECK(edges.count("f3:edge:f3:inner:f2:side:l1|f3:inner:f2:start") == 1);
}

TEST_CASE("shell naming: an open face that is gone is reference_lost naming the field, never replaced by another face") {
    Client c;
    // The bottom 10 mm cut away: f2:start is gone, the new bottom is the cut's own face.
    const Json doc = box30(Json::array({fixedRectangle("f7", "bm", -5, -5, 65, 45), profileExtrude("f8", "f7", "bm1,bm2,bm3,bm4", 10, "cut", "b1"),
                                        shellStep("f3", {"f2:end", "f2:start"}, 2, "inside")}));
    const Reply r = c.sync(doc);
    INFO(r.header.dump());
    checkLost(r, "f3", "openFaces[1]");
    CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 40 * 20).epsilon(1e-9));
}

TEST_CASE("shell naming: a step on an inner face is reference_lost once its face is opened, never moved to another inner face") {
    Client c;
    Json doc = box30(Json::array({shellStep("f3", {"f2:end"}, 2, "inside"), onFace("f4", "f3:inner:f2:side:l4", true)}));
    checkResolved(c.sync(doc), "f4");
    stepOf(doc, "f3")["openFaces"].push_back(Json{{"body", "b1"}, {"face", "f2:side:l4"}});
    const Reply after = c.sync(doc);
    REQUIRE(stateOf(after, "f3") == "ok");
    checkLost(after, "f4", "plane.face");
    CHECK(faceNames(after, "b1").count("f3:inner:f2:side:l2") == 1);
}

TEST_CASE("shell naming: an open face an earlier groove cut in two is opened with both pieces") {
    Client c;
    // A groove 4 wide and 10 deep across the top (x 28 .. 32): the top is f2:end#1 and #2.
    Json groove = profileExtrude("f8", "f7", "gr1,gr2,gr3,gr4", 10, "cut", "b1");
    groove["startOffset"] = mm(20);
    const Json doc = box30(Json::array({fixedRectangle("f7", "gr", 28, -5, 32, 45), groove, shellStep("f3", {"f2:end"}, 2, "inside")}));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f8") == "ok", stepResult(r, "f8").dump());
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    // The cavity: the box inside the walls up to the top, less the groove grown by the wall (x 26 .. 34 from z = 18 up).
    const double body = 60.0 * 40 * 30 - 4.0 * 40 * 10;
    const double cavity = 56.0 * 36 * 28 - 8.0 * 36 * 12;
    CHECK(volumeOf(r, "b1") == doctest::Approx(body - cavity).epsilon(1e-9));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f2:end#1") == 1);
    CHECK(faces.count("f2:end#2") == 1);
}

TEST_CASE("shell naming: the cavity of a rounded corner follows the fillet's name and survives a change of its radius") {
    Client c;
    Json doc = box30(Json::array({filletStep("f3", "f2:lateral:p3", 5), shellStep("f4", {"f2:end"}, 2, "inside"), onFace("f5", "f4:inner:f2:start")}));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());
    // S7: the cavity's corner is rounded with 5 - 2 = 3.
    CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 40 * 30 - cornerArea(5) * 30 - (56.0 * 36 - cornerArea(3)) * 28).epsilon(1e-7));
    CHECK(faceNames(r, "b1").count("f4:inner:f3:fillet:f2:lateral:p3") == 1);
    checkResolved(r, "f5");
    stepOf(doc, "f3")["sets"][0]["radius"] = mm(6);
    const Reply changed = c.sync(doc);
    REQUIRE(stateOf(changed, "f4") == "ok");
    CHECK(volumeOf(changed, "b1") == doctest::Approx(60.0 * 40 * 30 - cornerArea(6) * 30 - (56.0 * 36 - cornerArea(4)) * 28).epsilon(1e-7));
    checkResolved(changed, "f5");
}

TEST_CASE("shell naming: a rebuild gives the same bytes, in a fresh engine and from the cache") {
    const Json doc = box30(Json::array({shellStep("f3", {"f2:end", "f2:side:l4"}, 2, "both"), onFace("f4", "f3:inner:f2:start")}));
    Client a;
    const Reply first = a.sync(doc);
    REQUIRE(first.header["outcome"] == "ok");
    const Reply cached = a.sync(doc);
    CHECK(cached.payload == first.payload);
    CHECK(meshKeyOf(cached, "b1") == meshKeyOf(first, "b1"));
    Client b;
    const Reply fresh = b.sync(doc);
    CHECK(fresh.payload == first.payload);
    CHECK(meshKeyOf(fresh, "b1") == meshKeyOf(first, "b1"));
    CHECK(faceNames(fresh, "b1") == faceNames(first, "b1"));
    CHECK(edgeNames(fresh, "b1") == edgeNames(first, "b1"));
}

TEST_CASE("shell naming: the box before the shell keeps its key, a shell step after it changes nothing of the extrusion") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
    const Reply shelled = c.sync(boxDocument(Json::array({shellStep("f3", {"f2:end"}, 2, "inside")})));
    REQUIRE(stateOf(shelled, "f3") == "ok");
    CHECK(stepResult(shelled, "f2")["cached"] == true);
    CHECK(meshKeyOf(shelled, "b1") != meshKeyOf(plain, "b1"));
    CHECK(volumeOf(shelled, "b1") == doctest::Approx(60.0 * 40 * 10 - 56.0 * 36 * 8).epsilon(1e-9));
}
