// The naming rules for the hole step: a step after it that stands on a part of a hole (its floor, the floor of a
// counterbore) keeps it when a value before it changes (survives), finds the one piece it names or reports reference_ambiguous when its
// face was cut in two (pieces), reports reference_lost when its face is gone and never takes another one (loss), and a document with a
// hole keeps its mesh key from run to run (byte-identical keys; naming_regression_test.cpp stays unchanged).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <numbers>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;

Json sketchPoint(const std::string& sketch, const std::string& id) { return {{"kind", "sketchPoint"}, {"sketch", sketch}, {"point", id}}; }

Json holeStep(const std::string& id, const std::string& type, double diameter, double depth) {
    return {{"id", id},
            {"type", "hole"},
            {"name", id},
            {"component", "root"},
            {"placement", {{"kind", "points"}, {"points", Json::array({sketchPoint("f3", "pc1")})}}},
            {"holeType", type},
            {"diameter", mm(diameter)},
            {"depth", mm(depth)},
            {"body", "b1"}};
}

Json counterbored(Json h, double diameter, double depth) {
    h["counterboreDiameter"] = mm(diameter);
    h["counterboreDepth"] = mm(depth);
    return h;
}

// The box 60 x 40 x 10 with a sketch f3 on its top face holding one circle (centre pc1 at (30, 20)), then the given steps.
Json plate(const Json& steps) {
    const Json sketch = disc("1", 30, 20, 3);
    Json all = Json::array({faceSketchStep("f3", "b1", "f2:end", sketch)});
    for (const Json& s : steps) all.push_back(s);
    return boxDocument(all);
}

// A band across the plate (a sketch on the xy plane, no projected geometry), x 29..31 and the whole width, through all of it: it cuts
// the floor of a hole in the middle in two (and the plate in two solids).
Json slot(const std::string& sketchId, const std::string& id) {
    Json s{{"points", Json::array({point("sp1", 29, -1), point("sp2", 31, -1), point("sp3", 31, 41), point("sp4", 29, 41)})},
           {"lines", Json::array({line("sl1", "sp1", "sp2"), line("sl2", "sp2", "sp3"), line("sl3", "sp3", "sp4"), line("sl4", "sp4", "sp1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"sp1", "sp2", "sp3", "sp4"}) s["constraints"].push_back(constraint("ks" + std::to_string(++k), "fix", {p}));
    return Json::array({sketchStep(sketchId, s), profileExtrude(id, sketchId, "sl1,sl2,sl3,sl4", 10, "cut", "b1")});
}

} // namespace

TEST_CASE("hole naming: a step on the floor of a hole survives a change of its diameter, depth and place") {
    Client c;
    Json doc = plate({holeStep("f4", "simple", 6, 4), faceExtrude("f5", "b1", "f4:hole:pc1:bottom", -2, "cut")});
    const Reply before = c.sync(doc);
    REQUIRE_MESSAGE(before.header["type"] == "modelResult", before.header.dump());
    checkResolved(before, "f5");
    CHECK(volumeOf(before, "b1") == doctest::Approx(60.0 * 40.0 * 10.0 - kPi * 9.0 * 6.0).epsilon(1e-9));

    stepOf(doc, "f4")["diameter"] = mm(8);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["type"] == "modelResult");
    checkResolved(wider, "f5");
    CHECK(volumeOf(wider, "b1") == doctest::Approx(60.0 * 40.0 * 10.0 - kPi * 16.0 * 6.0).epsilon(1e-9));

    stepOf(doc, "f4")["depth"] = mm(6);
    const Reply deeper = c.sync(doc);
    REQUIRE(deeper.header["type"] == "modelResult");
    checkResolved(deeper, "f5");
    CHECK(volumeOf(deeper, "b1") == doctest::Approx(60.0 * 40.0 * 10.0 - kPi * 16.0 * 8.0).epsilon(1e-9));

    // The circle moves: the hole follows and the step still finds its floor.
    stepOf(doc, "f3")["sketch"]["points"][0]["x"] = 40.0;
    const Reply moved = c.sync(doc);
    REQUIRE(moved.header["type"] == "modelResult");
    checkResolved(moved, "f5");
}

TEST_CASE("hole naming: the floor of a counterbore keeps its name, and a plain hole has none") {
    Client c;
    // Without a step on it, every part of the hole carries its name.
    const Json bare = plate(Json::array({counterbored(holeStep("f4", "counterbore", 6, 8), 10, 3)}));
    const Reply named = c.sync(bare);
    REQUIRE_MESSAGE(named.header["type"] == "modelResult", named.header.dump());
    const auto faces = faceNames(named, "b1");
    std::string missing;
    for (const char* name : {"f4:hole:pc1:cbore", "f4:hole:pc1:cboreFloor", "f4:hole:pc1:wall", "f4:hole:pc1:bottom"})
        if (faces.count(name) == 0) missing += std::string(" ") + name;
    CHECK_MESSAGE(missing.empty(), "missing:" << missing);

    Json doc = plate({counterbored(holeStep("f4", "counterbore", 6, 8), 10, 3), faceExtrude("f5", "b1", "f4:hole:pc1:cboreFloor", -1, "cut")});
    const Reply before = c.sync(doc);
    REQUIRE_MESSAGE(before.header["type"] == "modelResult", before.header.dump());
    checkResolved(before, "f5");

    stepOf(doc, "f4")["counterboreDiameter"] = mm(12);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["type"] == "modelResult");
    checkResolved(wider, "f5");

    // The hole becomes a plain one: the floor of the counterbore is gone and the step says so, naming its field.
    stepOf(doc, "f4")["holeType"] = "simple";
    stepOf(doc, "f4").erase("counterboreDiameter");
    stepOf(doc, "f4").erase("counterboreDepth");
    const Reply plain = c.sync(doc);
    REQUIRE(plain.header["type"] == "modelResult");
    checkLost(plain, "f5", "face");
}

TEST_CASE("hole naming: a hole made through all has no floor, a step on it is reference_lost and never takes another face") {
    Client c;
    Json doc = plate({holeStep("f4", "simple", 6, 4), faceExtrude("f5", "b1", "f4:hole:pc1:bottom", -2, "cut")});
    const Reply blind = c.sync(doc);
    REQUIRE(blind.header["type"] == "modelResult");
    checkResolved(blind, "f5");

    Json open = doc;
    stepOf(open, "f4").erase("depth");
    stepOf(open, "f4")["throughAll"] = true;
    const Reply r = c.sync(open);
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f5", "face");
    CHECK(faceNames(r, "b1").count("f4:hole:pc1:bottom") == 0);
    CHECK(faceNames(r, "b1").count("f4:hole:pc1:wall") == 1);
}

TEST_CASE("hole naming: a floor cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    const Json cut = slot("f6", "f7");
    // The pieces exist after the band (no step takes them yet) ...
    const Reply split = c.sync(plate(Json::array({holeStep("f4", "simple", 6, 4), cut[0], cut[1]})));
    REQUIRE_MESSAGE(split.header["type"] == "modelResult", split.header.dump());
    REQUIRE_MESSAGE(stateOf(split, "f7") == "ok", stepResult(split, "f7").dump());
    const auto faces = faceNames(split, "b1");
    CHECK(faces.count("f4:hole:pc1:bottom#1") == 1);
    CHECK(faces.count("f4:hole:pc1:bottom#2") == 1);
    CHECK(faces.count("f4:hole:pc1:bottom") == 0);

    // ... the whole name is ambiguous and each piece by its own name is found.
    const Json steps = Json::array({holeStep("f4", "simple", 6, 4), cut[0], cut[1], faceExtrude("f8", "b1", "f4:hole:pc1:bottom", -1, "cut"),
                                    faceExtrude("f9", "b1", "f4:hole:pc1:bottom#1", -1, "cut"), faceExtrude("f10", "b1", "f4:hole:pc1:bottom#2", -1, "cut")});
    const Reply r = c.sync(plate(steps));
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    checkLost(r, "f8", "face", "reference_ambiguous");
    CHECK(stepResult(r, "f8")["problem"]["reference"]["pieces"] == Json::array({"f4:hole:pc1:bottom#1", "f4:hole:pc1:bottom#2"}));
    for (const char* id : {"f9", "f10"}) {
        INFO("step " << id << ": " << stepResult(r, id).dump());
        CHECK(problemOf(r, id) != "reference_lost");
        CHECK(problemOf(r, id) != "reference_ambiguous");
        CHECK(stepResult(r, id).contains("inputPlane"));
    }
}

TEST_CASE("hole naming: a hole in the document leaves the body's own names alone, and the mesh key is the same from run to run") {
    const Json doc = plate(Json::array({counterbored(holeStep("f4", "counterbore", 6, 8), 10, 3)}));
    Client c;
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    // The plate's own faces keep the names the extrusion gave them.
    const auto faces = faceNames(r, "b1");
    std::string missing;
    for (const char* name : {"f2:end", "f2:start", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"})
        if (faces.count(name) == 0) missing += std::string(" ") + name;
    std::string all;
    for (const std::string& n : faces) all += " " + n;
    CHECK_MESSAGE(missing.empty(), "missing:" << missing << "; faces:" << all);
    // The same document in a fresh engine, and again from the cache, gives the same key and the same bytes.
    checkMeshKey(doc, "b1", meshKeyOf(r, "b1"));
    // Another hole size is another mesh.
    Json other = doc;
    stepOf(other, "f4")["diameter"] = mm(7);
    Client d;
    const Reply o = d.sync(other);
    REQUIRE(o.header["type"] == "modelResult");
    CHECK(meshKeyOf(o, "b1") != meshKeyOf(r, "b1"));
}
