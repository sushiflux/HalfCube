// The naming rules for the extended extrusion: a step after it that stands on a part of the extruded body
// keeps it when a value before it changes (survives), finds the one piece it names or reports reference_ambiguous when its face was
// cut in two (pieces), reports reference_lost when its face is gone and never takes another one (loss), and a document from before
// the extended extrusion has exactly the mesh keys it had (byte-identical keys; naming_regression_test.cpp stays unchanged).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <fstream>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }

// A rectangle 0..w by 0..h with fixed corners: points p1..p4, lines l1..l4 (region "l1,l2,l3,l4").
Json block(double w, double h, const std::string& s = "") {
    Json sk{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    const std::vector<std::pair<double, double>> corners{{0, 0}, {w, 0}, {w, h}, {0, h}};
    for (int i = 0; i < 4; ++i) {
        const std::string id = "p" + s + std::to_string(i + 1);
        sk["points"].push_back(point(id, corners[static_cast<std::size_t>(i)].first, corners[static_cast<std::size_t>(i)].second));
        sk["constraints"].push_back(constraint("k" + s + std::to_string(i + 1), "fix", {id}));
    }
    for (int i = 1; i <= 4; ++i) sk["lines"].push_back(line("l" + s + std::to_string(i), "p" + s + std::to_string(i), "p" + s + std::to_string(i % 4 + 1)));
    return sk;
}

Json extrude(const std::string& id, const std::string& sketch, const std::string& region, const std::string& extent, double distance, const Json& extra = Json::object(),
             const std::string& operation = "newBody") {
    Json s = profileExtrude(id, sketch, region, distance, operation, "b1");
    s["extent"] = extent;
    for (auto it = extra.begin(); it != extra.end(); ++it) s[it.key()] = it.value();
    return s;
}

// Sketch f1 (a 60 x 40 block) and the extrusion f2 into b1, then the given steps.
Json bodyDocument(const Json& f2Extra, const std::string& extent, const Json& steps = Json::array()) {
    Json timeline = Json::array({sketchStep("f1", block(60, 40)), extrude("f2", "f1", "l1,l2,l3,l4", extent, 10, f2Extra)});
    for (const auto& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

} // namespace

TEST_CASE("extrude naming: steps on the caps and walls of a tapered body survive a change of the angle, the distance and the profile") {
    Client c;
    Json doc = bodyDocument({{"taper", deg(5)}}, "oneSide", Json::array({faceExtrude("f3", "b1", "f2:end", 5), faceExtrude("f4", "b1", "f2:side:l2", 3), faceExtrude("f5", "b1", "f2:start", 2)}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4", "f5"}) checkResolved(before, id);

    stepOf(doc, "f2")["taper"] = deg(12);
    const Reply steeper = c.sync(doc);
    REQUIRE(steeper.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4", "f5"}) checkResolved(steeper, id);
    CHECK(volumeOf(steeper, "b1") != doctest::Approx(volumeOf(before, "b1")));

    stepOf(doc, "f2")["distance"] = mm(14);
    stepOf(doc, "f1")["sketch"]["points"][1]["x"] = 80.0;
    stepOf(doc, "f1")["sketch"]["points"][2]["x"] = 80.0;
    const Reply moved = c.sync(doc);
    REQUIRE(moved.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4", "f5"}) checkResolved(moved, id);
}

TEST_CASE("extrude naming: the same parts keep their names whatever the extent, a start offset or a taper") {
    Client c;
    const Reply plain = c.sync(bodyDocument(Json::object(), "oneSide"));
    REQUIRE(plain.header["outcome"] == "ok");
    for (const Json& extra : {Json{{"taper", deg(4)}}, Json{{"startOffset", mm(3)}}, Json{{"taper", deg(-4)}, {"startOffset", mm(-2)}}}) {
        INFO(extra.dump());
        const Reply r = c.sync(bodyDocument(extra, "oneSide"));
        REQUIRE(r.header["outcome"] == "ok");
        CHECK(faceNames(r, "b1") == faceNames(plain, "b1"));
        CHECK(edgeNames(r, "b1") == edgeNames(plain, "b1"));
        CHECK(vertexNames(r, "b1") == vertexNames(plain, "b1"));
    }
    // A circle: the seam edge and vertex keep their names under a taper as well.
    const auto circleDoc = [](const Json& extra) {
        return document(Json::array({sketchStep("f1", disc("1", 0, 0, 10)), extrude("f2", "f1", "c1", "oneSide", 10, extra)}), Json::array({body("b1", "f2")}));
    };
    const Reply straight = c.sync(circleDoc(Json::object()));
    const Reply cone = c.sync(circleDoc({{"taper", deg(7)}}));
    REQUIRE(cone.header["outcome"] == "ok");
    CHECK(faceNames(cone, "b1") == faceNames(straight, "b1"));
    CHECK(edgeNames(cone, "b1") == edgeNames(straight, "b1"));
    CHECK(vertexNames(cone, "b1") == vertexNames(straight, "b1"));
}

TEST_CASE("extrude naming: the two sides name their own walls, the caps on the profile plane have no name") {
    Client c;
    Json doc = bodyDocument({{"distance2", mm(6)}, {"taper", deg(4)}, {"taper2", deg(4)}}, "twoSides",
                            Json::array({faceExtrude("f3", "b1", "f2:side2:l3", 3), faceExtrude("f4", "b1", "f2:side:l3", 3), faceExtrude("f5", "b1", "f2:start", 2)}));
    const Reply r = c.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4", "f5"}) checkResolved(r, id);
    for (const std::string& n : faceNames(r, "b1")) {
        CHECK(n.rfind("f2:mid", 0) == std::string::npos);
        CHECK(n.rfind("f2:mid2", 0) == std::string::npos);
    }
    // The ridge where the walls of the two sides meet is an edge of the first side's cap on the profile plane: the first side's
    // name wins, the second side's (f2:mid2:...) is not left.
    for (const char* id : {"l1", "l2", "l3", "l4"}) {
        CHECK(edgeNames(r, "b1").count(std::string("f2:mid:") + id) == 1);
        CHECK(edgeNames(r, "b1").count(std::string("f2:mid2:") + id) == 0);
    }

    // Rule "survives": the angle of the second side and its length change, the references stay.
    stepOf(doc, "f2")["taper2"] = deg(-8);
    stepOf(doc, "f2")["distance2"] = mm(9);
    const Reply changed = c.sync(doc);
    REQUIRE(changed.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4", "f5"}) checkResolved(changed, id);
}

TEST_CASE("extrude naming: a face cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // A band x 22..38 cut through all of the tapered body splits its top cap into #1 (x < 22) and #2 (x > 38).
    const Json band = [] {
        Json s = block(16, 60, "s");
        for (Json& p : s["points"]) {
            p["x"] = p["x"].get<double>() + 22.0;
            p["y"] = p["y"].get<double>() - 10.0;
        }
        return s;
    }();
    const Json cutter = extrude("f4", "f3", "ls1,ls2,ls3,ls4", "symmetric", 80, Json::object(), "cut");
    const Json cut = Json::array({sketchStep("f3", band), cutter});
    const Reply r = c.sync(bodyDocument({{"taper", deg(3)}}, "oneSide", cut));
    REQUIRE(r.header["type"] == "modelResult");
    REQUIRE_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());
    CHECK(stepResult(r, "f4")["check"]["solids"] == 2);
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f2:end#1") == 1);
    CHECK(faces.count("f2:end#2") == 1);
    CHECK(faces.count("f2:end") == 0);
    // The walls of the cutter are named by its own step.
    CHECK(faces.count("f4:side:ls2") == 1);
    CHECK(faces.count("f4:side:ls4") == 1);

    // Steps on the pieces: the whole name is ambiguous, each piece is found (a cut into it, so the join rule of two solids is not met).
    Json steps = cut;
    for (const Json& extra : {faceExtrude("f5", "b1", "f2:end", -2, "cut"), faceExtrude("f6", "b1", "f2:end#1", -2, "cut"), faceExtrude("f7", "b1", "f2:end#2", -2, "cut")})
        steps.push_back(extra);
    const Reply steps_r = c.sync(bodyDocument({{"taper", deg(3)}}, "oneSide", steps));
    checkLost(steps_r, "f5", "face", "reference_ambiguous");
    CHECK(stepResult(steps_r, "f5")["problem"]["reference"]["pieces"] == Json::array({"f2:end#1", "f2:end#2"}));
    checkResolved(steps_r, "f6");
    checkResolved(steps_r, "f7");
}

TEST_CASE("extrude naming: a face that is gone is reference_lost, never another face") {
    Client c;
    // f3 stands on the wall of the second side; without a second side that name is gone, and the first side's wall of the same
    // curve (f2:side:l1) is not taken in its place.
    Json doc = bodyDocument({{"distance2", mm(6)}, {"taper", deg(4)}, {"taper2", deg(4)}}, "twoSides", Json::array({faceExtrude("f3", "b1", "f2:side2:l1", 3)}));
    const Reply two = c.sync(doc);
    REQUIRE(two.header["outcome"] == "ok");
    checkResolved(two, "f3");
    stepOf(doc, "f2")["extent"] = "oneSide";
    stepOf(doc, "f2").erase("distance2");
    stepOf(doc, "f2").erase("taper2");
    const Reply one = c.sync(doc);
    REQUIRE(one.header["type"] == "modelResult");
    checkLost(one, "f3", "face");

    // Up to a face that is not there: the reference names its field.
    Json target = extrude("f4", "f3", "l1,l2,l3,l4", "oneSide", 5);
    target["body"] = "b2";
    const Json toFace = document(Json::array({sketchStep("f3", block(60, 40)), target,
                                              extrude("f5", "f3", "l1,l2,l3,l4", "toObject", 1, {{"toObject", {{"kind", "bodyFace"}, {"face", {{"body", "b2"}, {"face", "f4:side:zz"}}}}}})}),
                                 Json::array({body("b2", "f4"), body("b1", "f5")}));
    const Reply lost = c.sync(toFace);
    REQUIRE(lost.header["type"] == "modelResult");
    checkLost(lost, "f5", "toObject");
}

TEST_CASE("extrude naming: a lofted body (a free-form profile with a taper) names every part and keeps its references") {
    Client c;
    Json blob{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    Json poles = Json::array();
    for (int i = 0; i < 8; ++i) {
        const double a = 2.0 * 3.14159265358979323846 * i / 8.0;
        const std::string id = "q" + std::to_string(i + 1);
        blob["points"].push_back(point(id, 20.0 * std::cos(a), 20.0 * std::sin(a)));
        blob["constraints"].push_back(constraint("kq" + std::to_string(i + 1), "fix", {id}));
        poles.push_back(id);
    }
    blob["splines"] = Json::array({{{"id", "n1"},
                                    {"degree", 3},
                                    {"poles", poles},
                                    {"knots", {0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0}},
                                    {"mults", {1, 1, 1, 1, 1, 1, 1, 1, 1}},
                                    {"periodic", true},
                                    {"construction", false}}});
    Json doc = document(Json::array({sketchStep("f1", blob), extrude("f2", "f1", "n1", "oneSide", 10, {{"taper", deg(4)}}), faceExtrude("f3", "b1", "f2:end", 3)}),
                        Json::array({body("b1", "f2")}));
    const Reply r = c.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    checkResolved(r, "f3");
    CHECK(faceNames(r, "b1").count("f2:side:n1") == 1);
    stepOf(doc, "f2")["taper"] = deg(7);
    const Reply steeper = c.sync(doc);
    REQUIRE(steeper.header["outcome"] == "ok");
    checkResolved(steeper, "f3");
}

TEST_CASE("extrude naming: the mesh keys of documents from before the extended extrusion are byte-identical") {
    // The key texts are those from before the extended extrusion; the values are of the key generation hashed with SHA-256: a new body from a
    // profile, a symmetric one, a profile joined to a body, and the recorded fixtures of older documents.
    Json plain = document(Json::array({sketchStep("f1", block(60, 40)), extrude("f2", "f1", "l1,l2,l3,l4", "oneSide", 10)}), Json::array({body("b1", "f2")}));
    plain["documentId"] = "keys";
    plain["format"] = 2;
    checkMeshKey(plain, "b1", "17f8da24c0e493ac63f9f1a9c054c26e457bdb00f09fb0ac7e26adc7585a6701");

    Json symmetric = document(Json::array({sketchStep("f1", block(60, 40)), extrude("f2", "f1", "l1,l2,l3,l4", "symmetric", 10)}), Json::array({body("b1", "f2")}));
    checkMeshKey(symmetric, "b1", "f0b3a80b50c12c6295c591b7824cdf7747c1df26f1b549d5e4cb7c03f1a8ac20");

    // The square lies inside the box and adds nothing, so a symmetric one that sticks out below it is the joined form.
    Json sticking = document(Json::array({sketchStep("f1", block(60, 40)), extrude("f2", "f1", "l1,l2,l3,l4", "oneSide", 10), sketchStep("f3", block(20, 20, "s")),
                                          extrude("f4", "f3", "ls1,ls2,ls3,ls4", "symmetric", 8, Json::object(), "join")}),
                             Json::array({body("b1", "f2")}));
    checkMeshKey(sticking, "b1", "c2da88c346c41cd0f11a566bc9ab2a10fa2bca78cbc9c0b47ad08d4800beee7f");

    const struct {
        const char* fixture;
        const char* meshKey;
    } known[] = {
        {"sync-rectangle", "7f8dd6ad0ab4ed8fe6635467e934df732725ab2c3c530b70289c73cd19882eb2"},
        {"sync-disc-xz", "7491260319a0670bbdf5fbb46590de77c41fe023d18cf467677145252f66ee6b"},
        {"sync-hole-fine", "4088fd6b5a21113d629ffbd8a62ed993d4e7fcb29bf91b489da0ae489801f884"},
        {"sync-hole-symmetric", "bf2b94f66480cfc4ed3bf912a629ef1b3bab902f55a3f5e5ca609434858948a0"},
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

TEST_CASE("extrude naming: a new field gives the step another key, so a stale body is never shown") {
    Client c;
    const Reply plain = c.sync(bodyDocument(Json::object(), "oneSide"));
    const Reply zero = c.sync(bodyDocument({{"taper", deg(0)}}, "oneSide"));
    const Reply leaning = c.sync(bodyDocument({{"taper", deg(5)}}, "oneSide"));
    const Reply other = c.sync(bodyDocument({{"taper", deg(6)}}, "oneSide"));
    CHECK(meshKeyOf(leaning, "b1") != meshKeyOf(plain, "b1"));
    CHECK(meshKeyOf(other, "b1") != meshKeyOf(leaning, "b1"));
    // The same shape as a plain extrusion, with the new field set to its neutral value.
    CHECK(volumeOf(zero, "b1") == doctest::Approx(volumeOf(plain, "b1")).epsilon(1e-12));
    CHECK(faceNames(zero, "b1") == faceNames(plain, "b1"));
}
