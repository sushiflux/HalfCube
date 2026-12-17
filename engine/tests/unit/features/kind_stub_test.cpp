// Step kinds that are registered but not built yet (features/kind_stub.hpp), through the real engine: a document with
// every kind loads, each such step fails by name with unsupported_feature, the steps before it are built as always, and
// steps that need its bodies fail with upstream_failed. Older documents keep their keys (the extrusion's key is
// unchanged by the profile lookup that moved to features/sketch_input.cpp).
#include "features/kind_stub.hpp"
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <fstream>
#include <string>
#include <string_view>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

// Whether the built-in kind of this type is still the stub. The real kinds replace the stubs one by one; these tests check
// only the kinds that are still stubs, so a finished kind does not break them (its own tests check its steps).
bool isStub(std::string_view type) { return dynamic_cast<const features::StubKind*>(features::builtinRegistry().find(type)) != nullptr; }

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }
Json scalar(double v) { return Json{{"value", v}}; }
Json step(const std::string& id, const std::string& type, Json fields) {
    fields["id"] = id;
    fields["type"] = type;
    fields["name"] = id;
    fields["component"] = "root";
    return fields;
}
Json newBody(Json fields, const std::string& body) {
    fields["operation"] = "newBody";
    fields["body"] = body;
    return fields;
}

const Json kXy{{"kind", "originPlane"}, {"plane", "xy"}};
const Json kProfile{{"sketch", "f1"}, {"region", "l1,l2,l3,l4"}};
const Json kEdgeL1{{"kind", "sketchCurve"}, {"sketch", "f1"}, {"curve", "l1"}};
const Json kEnd{{"body", "b1"}, {"face", "f2:end"}};

// One step of every body-building and construction kind after the box of boxDocument (b1); each that makes a body makes its own (bN by fN).
Json everyKind() {
    const Json steps = Json::array({
        step("f3", "revolve", newBody({{"profiles", {kProfile}}, {"axis", {{"kind", "originAxis"}, {"axis", "x"}}}, {"extent", "full"}, {"angle", deg(360)}}, "b3")),
        step("f4", "sweep", newBody({{"profiles", {kProfile}}, {"path", {kEdgeL1}}, {"orientation", "frenet"}}, "b4")),
        step("f5", "loft", newBody({{"sections", {{{"profile", kProfile}}, {{"point", {{"kind", "originPoint"}}}}}}, {"ruled", false}, {"closed", false},
                                    {"guide", "none"}},
                                   "b5")),
        step("f6", "rib", {{"curves", {kEdgeL1}}, {"thickness", mm(2)}, {"side", "symmetric"}, {"direction", "normal"}, {"body", "b1"}}),
        step("f7", "web", {{"curves", {kEdgeL1}}, {"thickness", mm(2)}, {"side", "symmetric"}, {"direction", "normal"}, {"body", "b1"}}),
        step("f8", "emboss", {{"profiles", {kProfile}}, {"faces", {kEnd}}, {"depth", mm(1)}, {"mode", "emboss"}}),
        step("f9", "hole", {{"placement", {{"kind", "points"}, {"points", {{{"kind", "originPoint"}}}}}}, {"holeType", "simple"}, {"diameter", mm(5)},
                            {"throughAll", true}, {"body", "b1"}}),
        step("f10", "thread", {{"face", kEnd}, {"standard", "iso"}, {"size", "M6"}, {"pitch", mm(1)}, {"fit", "6g"}, {"full", true}, {"modelled", false},
                               {"internal", false}}),
        step("f11", "box", newBody({{"plane", kXy}, {"center", {{"x", 0}, {"y", 0}}}, {"width", mm(10)}, {"depth", mm(10)}, {"height", mm(10)}}, "b11")),
        step("f12", "cylinder", newBody({{"plane", kXy}, {"center", {{"x", 0}, {"y", 0}}}, {"diameter", mm(10)}, {"height", mm(10)}}, "b12")),
        step("f13", "sphere", newBody({{"plane", kXy}, {"center", {{"x", 0}, {"y", 0}}}, {"diameter", mm(10)}}, "b13")),
        step("f14", "torus", newBody({{"plane", kXy}, {"center", {{"x", 0}, {"y", 0}}}, {"majorDiameter", mm(20)}, {"minorDiameter", mm(4)}}, "b14")),
        step("f15", "coil",
             newBody({{"plane", kXy},
                      {"center", {{"x", 0}, {"y", 0}}},
                      {"diameter", mm(20)},
                      {"coilType", "revolutionsHeight"},
                      {"revolutions", scalar(5)},
                      {"height", mm(20)},
                      {"pitch", mm(4)},
                      {"angle", deg(0)},
                      {"section", "circular"},
                      {"sectionSize", mm(2)}},
                     "b15")),
        step("f16", "pipe", newBody({{"path", {kEdgeL1}}, {"section", "circular"}, {"sectionSize", mm(2)}, {"hollow", false}}, "b16")),
        step("f17", "pattern", newBody({{"source", "bodies"},
                                        {"objects", {"b1"}},
                                        {"layout", "rectangular"},
                                        {"direction1", {{"kind", "originAxis"}, {"axis", "x"}}},
                                        {"count1", scalar(2)},
                                        {"distribution", "spacing"},
                                        {"spacing1", mm(70)}},
                                       "b17")),
        step("f18", "mirror", newBody({{"source", "bodies"}, {"objects", {"b1"}}, {"plane", {{"kind", "originPlane"}, {"plane", "yz"}}}}, "b18")),
        step("f19", "thicken", newBody({{"faces", {kEnd}}, {"thickness", mm(1)}, {"side", "outside"}}, "b19")),
        step("f20", "constructionPlane",
             {{"visible", true}, {"definition", {{"kind", "offset"}, {"plane", kXy}, {"distance", mm(5)}}}}),
        step("f21", "constructionAxis", {{"visible", true}, {"definition", {{"kind", "edge"}, {"edge", {{"body", "b1"}, {"edge", "f2:lateral:p1"}}}}}}),
        step("f22", "constructionPoint", {{"visible", true}, {"definition", {{"kind", "vertex"}, {"vertex", {{"body", "b1"}, {"vertex", "f2:end:p3"}}}}}}),
    });
    Json bodies = Json::array();
    for (const char* b : {"b3", "b4", "b5", "b11", "b12", "b13", "b14", "b15", "b16", "b17", "b18", "b19"}) bodies.push_back(body(b, "f" + std::string(b + 1)));
    return boxDocument(steps, bodies);
}

} // namespace

TEST_CASE("kind stubs: a document with every body-building and construction kind loads; each such step fails by name, the box before it is built") {
    Client c;
    const Json doc = everyKind();
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    CHECK(stateOf(r, "f1") == "ok");
    CHECK(stateOf(r, "f2") == "ok");
    std::string firstStub;
    for (const Json& s : doc["timeline"]) {
        const std::string id = s["id"].get<std::string>();
        if (id == "f1" || id == "f2" || !isStub(s["type"].get<std::string>())) continue;
        INFO(id);
        if (firstStub.empty()) firstStub = id;
        CHECK(stateOf(r, id) == "error");
        CHECK(problemOf(r, id) == "unsupported_feature");
        CHECK(stepResult(r, id)["problem"]["refs"] == Json::array({id}));
        CHECK(stepResult(r, id)["problem"]["message"].get<std::string>().find(" is not built: this engine does not build ") != std::string::npos);
        // A stub makes nothing.
        if (s.contains("body") && s.value("operation", "") == "newBody") CHECK_FALSE(hasBody(r, s["body"].get<std::string>()));
    }
    // The same again from the cache.
    if (!firstStub.empty()) {
        const Reply again = c.sync(doc);
        CHECK(stepResult(again, firstStub).value("cached", false));
        CHECK(problemOf(again, firstStub) == "unsupported_feature");
    }
}

TEST_CASE("kind stubs: steps that need what a stub would make fail with upstream_failed") {
    Client c;
    Json doc = everyKind();
    // Join to the body of the first body-making step that is still a stub, and a sketch on the construction plane.
    std::string stubStep, stubBody;
    for (const Json& s : doc["timeline"])
        if (s.value("operation", "") == "newBody" && isStub(s["type"].get<std::string>())) {
            stubStep = s["id"].get<std::string>();
            stubBody = s["body"].get<std::string>();
            break;
        }
    if (!stubBody.empty()) doc["timeline"].push_back(faceExtrude("f23", stubBody, stubStep + ":end", 5, "join", stubBody));
    doc["timeline"].push_back(Json{{"id", "f24"},
                                   {"type", "sketch"},
                                   {"name", "f24"},
                                   {"component", "root"},
                                   {"visible", true},
                                   {"plane", {{"kind", "construction"}, {"step", "f20"}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}}},
                                   {"sketch", suffixed(rectangle(), "a")}});
    doc["timeline"].push_back(profileExtrude("f25", "f24", "l1a,l2a,l3a,l4a", 10, "join", "b1"));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    if (!stubBody.empty()) {
        CHECK(problemOf(r, "f23") == "upstream_failed");
        CHECK(stepResult(r, "f23")["problem"]["refs"] == Json::array({stubStep}));
    }
    if (isStub("constructionPlane")) {
        CHECK(problemOf(r, "f24") == "upstream_failed");
        CHECK(stepResult(r, "f24")["problem"]["refs"] == Json::array({"f20"}));
        CHECK(problemOf(r, "f25") == "upstream_failed");
    }
    // Suppressing the plane suppresses the sketch on it (needs()).
    stepOf(doc, "f20")["suppressed"] = true;
    const Reply off = c.sync(doc);
    CHECK(stateOf(off, "f24") == "suppressed");
}

TEST_CASE("kind stubs: a sketch with projections loads and is built; without them its key is the old one") {
    Client c;
    Json doc = boxDocument(Json::array({faceSketchStep("f3", "b1", "f2:end", suffixed(rectangle(10, 10), "a"))}));
    const Reply plain = c.sync(doc);
    CHECK(stateOf(plain, "f3") == "ok");
    stepOf(doc, "f3")["projections"] = Json::array({{{"mode", "project"}, {"sources", {{{"kind", "body"}, {"body", "b1"}}}}, {"linked", true}}});
    const Reply r = c.sync(doc);
    CHECK(stateOf(r, "f3") == "ok");
    CHECK_FALSE(stepResult(r, "f3").value("cached", false));
    // The outline of the box seen from its top face: four lines of its own beside the four edges of the face.
    const Json& lines = stepResult(r, "f3")["projected"]["lines"];
    int outline = 0;
    for (const auto& l : lines) outline += l["id"].get<std::string>().starts_with("@edge:b1/@sil:") ? 1 : 0;
    CHECK(outline == 4);
}

TEST_CASE("kind stubs: structural errors of the new kinds are refused with the path") {
    Client c;
    const auto refused = [&](Json doc, const std::string& text) {
        INFO(text);
        const Reply r = c.sync(doc);
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
    };
    // Only kinds that are still stubs: a finished kind words its own structural checks (and tests them).
    Json doc = everyKind();
    if (isStub("sweep")) {
        stepOf(doc, "f4")["path"] = Json::array({{{"kind", "sketchPoint"}, {"sketch", "f1"}, {"point", "p1"}}});
        refused(doc, "document.timeline[3].path[0] (f4) is a sketch point, which is never a curve");
    }
    if (isStub("loft")) {
        doc = everyKind();
        stepOf(doc, "f5")["sections"] = Json::array({{{"profile", kProfile}}});
        refused(doc, "has 1 sections; a loft needs at least 2");
    }
    if (isStub("hole")) {
        doc = everyKind();
        stepOf(doc, "f9")["depth"] = mm(3);
        refused(doc, "has both depth and throughAll");
    }
    if (isStub("box")) {
        doc = everyKind();
        stepOf(doc, "f11")["plane"] = {{"kind", "construction"}, {"step", "f21"}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}};
        refused(doc, "refers to \"f21\", which is no constructionPlane step earlier in the timeline");
    }
    if (isStub("pattern")) {
        doc = everyKind();
        stepOf(doc, "f17")["objects"] = Json::array({"b9"});
        refused(doc, "names the body \"b9\", which no earlier step of the timeline creates");
    }
    if (isStub("rib")) {
        doc = everyKind();
        stepOf(doc, "f6")["body"] = "b11";
        refused(doc, "names the body \"b11\" to change, which no earlier step of the timeline creates");
    }
    doc = boxDocument(Json::array({faceSketchStep("f3", "b1", "f2:end", suffixed(rectangle(10, 10), "a"))}));
    stepOf(doc, "f3")["projections"] = Json::array({{{"mode", "project"}, {"sources", Json::array()}, {"linked", true}}});
    refused(doc, "projections[0].sources (f3) is empty");
}

TEST_CASE("profiles: the same region twice in one step is refused with the path, as in an extrusion (revolve, sweep, emboss)") {
    Client c;
    // The shared check of the profiles (checkProfiles) runs for finished kinds and stubs alike.
    for (const auto& [id, index] : {std::pair<const char*, int>{"f3", 2}, {"f4", 3}, {"f8", 7}}) {
        INFO(id);
        Json doc = everyKind();
        stepOf(doc, id)["profiles"].push_back(kProfile);
        const Reply r = c.sync(doc);
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find("document.timeline[" + std::to_string(index) + "].profiles[1] (" + id +
                                                            ") names the region \"l1,l2,l3,l4\" of sketch f1 a second time") != std::string::npos);
    }
    // The same region of another sketch, or another region of the same sketch, is no duplicate (the regions are checked by the build).
    Json other = everyKind();
    stepOf(other, "f3")["profiles"].push_back(Json{{"sketch", "f1"}, {"region", "l1,l2,l3"}});
    CHECK(c.sync(other).header["type"] == "modelResult");
}

TEST_CASE("kind stubs: the mesh keys of older documents are unchanged") {
    // The keys these kinds must leave as they are (key generation hashed with SHA-256), for the documents of the recorded answers (registry_test.cpp checks the
    // whole answers): a new body from a profile, a face join and a sketch on a body face.
    const struct {
        const char* fixture;
        const char* meshKey;
    } known[] = {
        {"sync-rectangle", "7f8dd6ad0ab4ed8fe6635467e934df732725ab2c3c530b70289c73cd19882eb2"},
        {"sync-face-join", "8ea5309e21de9cee75664777528cc9222ae46cb67e17575560c3ce333a67e48f"},
        {"sync-face-sketch-split", "b66db4dbd8fe0aabd4edc6d6210c710b52cdf9454eb4fcbbab8b7b0ce28efdca"},
    };
    for (const auto& k : known) {
        INFO(k.fixture);
        std::ifstream in(std::string(HC_ENGINE_FIXTURES_DIR) + "/" + k.fixture + ".json");
        REQUIRE(in);
        const Json fixture = Json::parse(in);
        checkMeshKey(fixture["command"]["document"], "b1", k.meshKey);
    }
}
