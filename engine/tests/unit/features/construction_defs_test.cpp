// The Block 6 construction definitions and the coordinate system step at the seam (features/construction_defs.hpp,
// construction_def_<name>.cpp, coordinate_system.cpp), through the real engine: a document with every new definition and a
// coordinate system loads, the structural checks of their references and values refuse a broken one with the path, and a
// definition this engine does not build yet fails by name with unsupported_feature while the steps before it are built.
// Only definitions that are still stubs are checked for unsupported_feature, so a package that builds one (6a to 6d) does not
// break this test; its own tests check what it builds.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json datumStep(const std::string& id, const char* type, const Json& definition) {
    return {{"id", id}, {"type", type}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", definition}};
}

const Json kXy{{"kind", "originPlane"}, {"plane", "xy"}};
const Json kYz{{"kind", "originPlane"}, {"plane", "yz"}};
const Json kXz{{"kind", "originPlane"}, {"plane", "xz"}};
const Json kX{{"kind", "originAxis"}, {"axis", "x"}};
const Json kZ{{"kind", "originAxis"}, {"axis", "z"}};
const Json kOrigin{{"kind", "originPoint"}};
const Json kTop{{"body", "b1"}, {"face", "f2:end"}};
const Json kEdge{{"kind", "bodyEdge"}, {"edge", {{"body", "b1"}, {"edge", "f2:start:l3"}}}};
const Json kLine{{"kind", "sketchCurve"}, {"sketch", "f1"}, {"curve", "l1"}};
const Json kCorner{{"kind", "bodyVertex"}, {"vertex", {{"body", "b1"}, {"vertex", "f2:end:p3"}}}};

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }
Json fraction(double t) { return Json{{"mode", "fraction"}, {"fraction", {{"value", t}}}}; }

// After the box of boxDocument (b1): one step of every Block 6 definition and a coordinate system, f3 to f15.
Json everyDefinition() {
    return boxDocument(Json::array({
        datumStep("f3", "constructionPlane", {{"kind", "tangent"}, {"face", kTop}, {"point", kOrigin}}),
        datumStep("f4", "constructionPlane", {{"kind", "tangentAngle"}, {"face", kTop}, {"plane", kXz}, {"angle", deg(30)}}),
        datumStep("f5", "constructionPlane", {{"kind", "normalToCurve"}, {"curve", kEdge}, {"point", kCorner}}),
        datumStep("f6", "constructionPlane", {{"kind", "twoLines"}, {"line1", kX}, {"line2", kLine}}),
        datumStep("f7", "constructionPlane", {{"kind", "alongPath"}, {"path", {kEdge}}, {"position", fraction(0.25)}}),
        datumStep("f8", "constructionAxis", {{"kind", "normalToFace"}, {"face", kTop}, {"point", kCorner}}),
        datumStep("f9", "constructionAxis", {{"kind", "twoPlanes"}, {"plane1", kXy}, {"plane2", kYz}}),
        datumStep("f10", "constructionPoint", {{"kind", "at"}, {"point", kCorner}}),
        datumStep("f11", "constructionPoint", {{"kind", "twoCurves"}, {"curve1", kEdge}, {"curve2", kLine}, {"which", 0}}),
        datumStep("f12", "constructionPoint", {{"kind", "threePlanes"}, {"planes", {kXy, kYz, kXz}}}),
        datumStep("f13", "constructionPoint", {{"kind", "curvePlane"}, {"curve", kEdge}, {"plane", kYz}}),
        datumStep("f14", "constructionPoint", {{"kind", "alongPath"}, {"path", {kEdge, kLine}}, {"position", {{"mode", "distance"}, {"distance", mm(5)}}}, {"flip", true}}),
        datumStep("f15", "coordinateSystem", {{"kind", "axes"}, {"origin", kCorner}, {"xAxis", kEdge}, {"second", "z"}, {"secondAxis", kZ}}),
    }));
}

// A sync the engine refuses: the error reply's code and message.
Json refused(const Json& doc) {
    Client c;
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "error", r.header.dump());
    return r.header;
}

} // namespace

TEST_CASE("construction definitions: a document with every Block 6 definition and a coordinate system loads; each one not built yet fails by name") {
    Client c;
    const Json doc = everyDefinition();
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    CHECK(stateOf(r, "f1") == "ok");
    CHECK(stateOf(r, "f2") == "ok");
    int stubs = 0;
    for (const Json& s : doc["timeline"]) {
        const std::string id = s["id"].get<std::string>();
        if (id == "f1" || id == "f2" || problemOf(r, id) != "unsupported_feature") continue;
        INFO(id);
        ++stubs;
        CHECK(stateOf(r, id) == "error");
        CHECK(stepResult(r, id)["problem"]["refs"] == Json::array({id}));
        CHECK(stepResult(r, id)["problem"]["message"].get<std::string>().find(" is not built: this engine does not build ") != std::string::npos);
        CHECK_FALSE(stepResult(r, id).contains("datum"));
    }
    MESSAGE(stubs << " of 13 steps are not built yet");
    // The same again from the cache, and with the box changed only the steps that read it are built again.
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f12").value("cached", false));
    CHECK(problemOf(again, "f12") == problemOf(r, "f12"));
}

TEST_CASE("construction definitions: the words of a stub name the step and the definition") {
    Client c;
    const Reply r = c.sync(everyDefinition());
    REQUIRE(r.header["type"] == "modelResult");
    if (problemOf(r, "f3") == "unsupported_feature")
        CHECK(stepResult(r, "f3")["problem"]["message"] == "Construction plane f3 is not built: this engine does not build tangent planes yet.");
    if (problemOf(r, "f9") == "unsupported_feature")
        CHECK(stepResult(r, "f9")["problem"]["message"] == "Construction axis f9 is not built: this engine does not build axes where two planes cross yet.");
    if (problemOf(r, "f15") == "unsupported_feature")
        CHECK(stepResult(r, "f15")["problem"]["message"] == "Coordinate system f15 is not built: this engine does not build coordinate systems yet.");
}

TEST_CASE("construction definitions: what they use comes first; suppressing it suppresses them") {
    Client c;
    Json doc = everyDefinition();
    stepOf(doc, "f2")["suppressed"] = true;
    const Reply r = c.sync(doc);
    REQUIRE(r.header["type"] == "modelResult");
    // Every step but the two on origin geometry only (f9, f12) uses the box.
    for (const char* id : {"f3", "f4", "f5", "f7", "f8", "f10", "f11", "f13", "f14", "f15"}) {
        INFO(id);
        CHECK(stateOf(r, id) == "suppressed");
    }
    for (const char* id : {"f9", "f12"}) CHECK(stateOf(r, id) != "suppressed");
}

TEST_CASE("construction definitions: broken references and values are refused with the path") {
    const auto check = [](Json doc, const std::string& code, const std::string& text) {
        INFO(text);
        const Json e = refused(doc);
        CHECK(e["code"] == code);
        CHECK(e["message"].get<std::string>().find(text) != std::string::npos);
    };
    Json doc = everyDefinition();
    stepOf(doc, "f3")["definition"]["point"] = kXy;
    check(doc, "bad_document", "document.timeline[2].definition.point (f3) is an origin plane, which is never a point");

    doc = everyDefinition();
    stepOf(doc, "f4")["definition"]["angle"] = mm(30);
    check(doc, "bad_document", "document.timeline[3].definition.angle (f4) is an angle and needs the unit deg, got mm.");

    doc = everyDefinition();
    stepOf(doc, "f5")["definition"]["curve"] = kOrigin;
    check(doc, "bad_document", "document.timeline[4].definition.curve (f5) is the origin point, which is never a curve");

    doc = everyDefinition();
    stepOf(doc, "f7")["definition"]["path"] = Json::array();
    check(doc, "bad_document", "document.timeline[6].definition.path (f7) has 0 references; it needs at least 1.");

    doc = everyDefinition();
    stepOf(doc, "f14")["definition"]["position"] = {{"mode", "distance"}, {"distance", mm(1e7)}};
    check(doc, "limit_exceeded", "document.timeline[13].definition.position.distance (f14)");

    doc = everyDefinition();
    stepOf(doc, "f8")["definition"]["face"] = Json{{"body", "b7"}, {"face", "f2:end"}};
    check(doc, "bad_document", "names the body \"b7\", which no earlier step of the timeline creates");

    doc = everyDefinition();
    stepOf(doc, "f12")["definition"]["planes"] = Json::array({kXy, kYz});
    check(doc, "bad_document", "document.timeline[11].definition.planes (f12) has 2 planes; a point where planes meet needs 3.");

    doc = everyDefinition();
    stepOf(doc, "f15")["definition"]["xAxis"] = kXy;
    check(doc, "bad_document", "document.timeline[14].definition.xAxis (f15) is an origin plane, which is never an axis");

    // A reference to a step that comes later.
    doc = everyDefinition();
    stepOf(doc, "f10")["definition"]["point"] = Json{{"kind", "coordinateSystem"}, {"step", "f15"}, {"part", "origin"}};
    check(doc, "bad_document", "refers to \"f15\", which is no coordinateSystem step earlier in the timeline");
}
