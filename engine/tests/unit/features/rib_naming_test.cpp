// The naming rules for the rib: a step after it that stands on a face of the rib keeps it when a value before
// it changes (survives), finds the one piece it names or reports reference_ambiguous when the face was cut in two (pieces), and
// reports reference_lost when the face is gone and never takes another one (loss). naming_regression_test.cpp stays as it is.
#include "features/naming_fixture.hpp"
#include "features/rib_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::ribfx;

namespace {

// A block x0..x1 by y0..y1 on the xy plane (fixed corners, points bq1..bq4, lines bm1..bm4: region "bm1,bm2,bm3,bm4").
Json postSketch(const std::string& id, double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point("bq1", x0, y0), point("bq2", x1, y0), point("bq3", x1, y1), point("bq4", x0, y1)})},
           {"lines", Json::array({line("bm1", "bq1", "bq2"), line("bm2", "bq2", "bq3"), line("bm3", "bq3", "bq4"), line("bm4", "bq4", "bq1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"bq1", "bq2", "bq3", "bq4"}) s["constraints"].push_back(constraint("kb" + std::to_string(++k), "fix", {p}));
    return sketchStep(id, s, "xy");
}

// The flank of the rib over the line (5, 40) to (40, 5) is a triangle of 35 x 35 / 2 mm2.
constexpr double kFlank = 35.0 * 35.0 / 2.0;

} // namespace

TEST_CASE("rib naming: a step on a flank of the rib survives a change of the thickness and of the line") {
    Client c;
    Json doc = bracketDocument(Json::array({lineSketch("f3", 5, 40, 40, 5), ribStep("f4", "f3", "l1"), faceExtrude("f5", "b1", "f4:face+", 5)}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    CHECK(volumeOf(before, "b1") == doctest::Approx(kBracket + kFlank * kThickness + kFlank * 5.0).epsilon(1e-9));

    // A thicker rib: the flank moves, the step follows it.
    stepOf(doc, "f4")["thickness"] = mm(4);
    const Reply thicker = c.sync(doc);
    REQUIRE(thicker.header["outcome"] == "ok");
    checkResolved(thicker, "f5");
    CHECK(volumeOf(thicker, "b1") == doctest::Approx(kBracket + kFlank * 4.0 + kFlank * 5.0).epsilon(1e-9));
    CHECK(faceNames(thicker, "b1").count("f4:face-") == 1);

    // The line moves (still from wall to floor): the same parts under the same names.
    stepOf(doc, "f3")["sketch"]["points"][0]["x"] = 5.0;
    stepOf(doc, "f3")["sketch"]["points"][0]["y"] = 50.0;
    const Reply moved = c.sync(doc);
    REQUIRE(moved.header["outcome"] == "ok");
    checkResolved(moved, "f5");
    CHECK(faceNames(moved, "b1").count("f4:top:l1") == 1);
}

TEST_CASE("rib naming: a flank cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // A post across the rib (x 18..22, y -5..5, standing from the xy plane up 60 mm) cuts the flank at y = -1.5 into a left and a right piece.
    const Json base = Json::array({lineSketch("f3", 5, 40, 40, 5), ribStep("f4", "f3", "l1"), postSketch("f5", 18, -5, 22, 5),
                                   profileExtrude("f6", "f5", "bm1,bm2,bm3,bm4", 60, "join", "b1")});
    const Reply cut = c.sync(bracketDocument(base));
    REQUIRE_MESSAGE(cut.header["outcome"] == "ok", cut.header.dump());
    const auto faces = faceNames(cut, "b1");
    CHECK(faces.count("f4:face+#1") == 1);
    CHECK(faces.count("f4:face+#2") == 1);
    CHECK(faces.count("f4:face+") == 0);
    // The other flank and the face of the line are cut in the same way.
    CHECK(faces.count("f4:face-#1") == 1);
    CHECK(faces.count("f4:top:l1#1") == 1);

    Json steps = base;
    for (const Json& s : {faceExtrude("f7", "b1", "f4:face+", 2), faceExtrude("f8", "b1", "f4:face+#1", 2), faceExtrude("f9", "b1", "f4:face+#2", 2)}) steps.push_back(s);
    const Reply r = c.sync(bracketDocument(steps));
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    checkLost(r, "f7", "face", "reference_ambiguous");
    CHECK(stepResult(r, "f7")["problem"]["reference"]["pieces"] == Json::array({"f4:face+#1", "f4:face+#2"}));
    // Each piece by its own name is found.
    for (const char* id : {"f8", "f9"}) {
        INFO("step " << id << ": " << stepResult(r, id).dump());
        CHECK(stateOf(r, id) != "error");
    }
}

TEST_CASE("rib naming: a face that is gone is reference_lost, never another face") {
    Client c;
    // The line stops 2 mm short of both faces: its extension along the ends makes faces f4:extend:start and f4:extend:end, which a step uses.
    Json doc = bracketDocument(Json::array({lineSketch("f3", 7, 38, 38, 7), ribStep("f4", "f3", "l1"), faceExtrude("f5", "b1", "f4:extend:start", 1)}));
    const Reply short_ = c.sync(doc);
    REQUIRE(short_.header["outcome"] == "ok");
    checkResolved(short_, "f5");
    // The line grows to meet both faces: the extension lies inside the body, the face is gone, and the step names that and nothing else.
    Json touching = doc;
    stepOf(touching, "f3")["sketch"]["points"][0]["x"] = 5.0;
    stepOf(touching, "f3")["sketch"]["points"][0]["y"] = 40.0;
    stepOf(touching, "f3")["sketch"]["points"][1]["x"] = 40.0;
    stepOf(touching, "f3")["sketch"]["points"][1]["y"] = 5.0;
    const Reply r = c.sync(touching);
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f5", "face");
}
