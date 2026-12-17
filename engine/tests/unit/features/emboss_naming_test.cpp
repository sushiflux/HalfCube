// The naming rules for the emboss: a step after it that stands on the cap of a raised region keeps it when a value
// before it changes (survives), finds the one piece it names or reports reference_ambiguous when the cap was cut in two (pieces), and
// reports reference_lost when a wall is gone and never takes another face (loss). An emboss on another body leaves the recorded key of
// an extrusion as it was. naming_regression_test.cpp stays as it is.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

// A rectangle x0..x1 by y0..y1 with fixed corners (points pS1..pS4, lines lS1 bottom, lS2 right, lS3 top, lS4 left; region "lS1,lS2,lS3,lS4").
Json quad(double x0, double y0, double x1, double y1, const std::string& s) {
    Json sketch{{"points", Json::array({point("p" + s + "1", x0, y0), point("p" + s + "2", x1, y0), point("p" + s + "3", x1, y1), point("p" + s + "4", x0, y1)})},
                {"lines", Json::array({line("l" + s + "1", "p" + s + "1", "p" + s + "2"), line("l" + s + "2", "p" + s + "2", "p" + s + "3"),
                                       line("l" + s + "3", "p" + s + "3", "p" + s + "4"), line("l" + s + "4", "p" + s + "4", "p" + s + "1")})},
                {"circles", Json::array()},
                {"constraints", Json::array()}};
    for (int k = 1; k <= 4; ++k) sketch["constraints"].push_back(constraint("k" + s + std::to_string(k), "fix", {"p" + s + std::to_string(k)}));
    return sketch;
}
std::string quadKey(const std::string& s) { return "l" + s + "1,l" + s + "2,l" + s + "3,l" + s + "4"; }

Json emboss(const std::string& id, const std::string& sketch, const std::string& region, const std::string& face, double depth, const std::string& mode = "emboss",
            const std::string& body = "b1") {
    return Json{{"id", id},
                {"type", "emboss"},
                {"name", id},
                {"component", "root"},
                {"profiles", Json::array({Json{{"sketch", sketch}, {"region", region}}})},
                {"faces", Json::array({Json{{"body", body}, {"face", face}}})},
                {"depth", mm(depth)},
                {"mode", mode}};
}

// Moves the corners of the rectangle of sketch `id` to x0..x1 by y0..y1.
void moveQuad(Json& doc, const std::string& id, double x0, double y0, double x1, double y1) {
    Json& points = stepOf(doc, id)["sketch"]["points"];
    const double xs[] = {x0, x1, x1, x0};
    const double ys[] = {y0, y0, y1, y1};
    for (std::size_t k = 0; k < 4; ++k) {
        points[k]["x"] = xs[k];
        points[k]["y"] = ys[k];
    }
}

constexpr double kBox = 60.0 * 40.0 * 10.0;

} // namespace

TEST_CASE("emboss naming: a step on the cap survives a change of the depth and of the region") {
    Client c;
    // A raised 10 x 6 rectangle on the top of the box, and a face extrusion of 3 mm on its cap.
    Json doc = boxDocument(Json::array({sketchStep("f3", quad(10, 10, 20, 16, "e")), emboss("f4", "f3", quadKey("e"), "f2:end", 2.0), faceExtrude("f5", "b1", "f4:cap", 3)}));
    const Reply before = c.sync(doc);
    REQUIRE_MESSAGE(before.header["outcome"] == "ok", before.header.dump().substr(0, 2000));
    CHECK(volumeOf(before, "b1") == doctest::Approx(kBox + 60.0 * 2.0 + 60.0 * 3.0).epsilon(1e-9));
    CHECK(faceNames(before, "b1").count("f4:wall:le2") == 1);

    // A deeper emboss: the cap moves up, the step follows it.
    stepOf(doc, "f4")["depth"] = mm(4);
    const Reply deeper = c.sync(doc);
    REQUIRE(deeper.header["outcome"] == "ok");
    checkResolved(deeper, "f5");
    CHECK(volumeOf(deeper, "b1") == doctest::Approx(kBox + 60.0 * 4.0 + 60.0 * 3.0).epsilon(1e-9));
    CHECK(facePlaneOf(deeper, "b1", "f5:end").point.Z() == doctest::Approx(17.0).epsilon(1e-9));

    // The region moves and grows (still inside the top face): the same parts under the same names.
    moveQuad(doc, "f3", 30, 20, 45, 30);
    const Reply moved = c.sync(doc);
    REQUIRE(moved.header["outcome"] == "ok");
    checkResolved(moved, "f5");
    CHECK(volumeOf(moved, "b1") == doctest::Approx(kBox + 150.0 * 4.0 + 150.0 * 3.0).epsilon(1e-9));
    CHECK(faceNames(moved, "b1").count("f4:wall:le2") == 1);
}

TEST_CASE("emboss naming: a cap cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // An engraving 2 mm wide across the raised rectangle (x 14..16, reaching beyond it in y, trimmed to the cap) splits its cap in two.
    const Json base = Json::array({sketchStep("f3", quad(10, 10, 20, 16, "e")), emboss("f4", "f3", quadKey("e"), "f2:end", 2.0), sketchStep("f5", quad(14, 0, 16, 40, "g")),
                                   emboss("f6", "f5", quadKey("g"), "f4:cap", 1.0, "engrave")});
    const Reply cut = c.sync(boxDocument(base));
    // The groove is trimmed to the cap: it builds with the warning emboss_trimmed.
    REQUIRE_MESSAGE(cut.header["outcome"] == "warning", cut.header.dump().substr(0, 2000));
    CHECK(problemOf(cut, "f6") == "emboss_trimmed");
    CHECK(volumeOf(cut, "b1") == doctest::Approx(kBox + 60.0 * 2.0 - 2.0 * 6.0 * 1.0).epsilon(1e-9));
    const auto faces = faceNames(cut, "b1");
    CHECK(faces.count("f4:cap#1") == 1);
    CHECK(faces.count("f4:cap#2") == 1);
    CHECK(faces.count("f4:cap") == 0);
    // The groove's own faces: its floor, and where it was trimmed at the border of the cap.
    CHECK(faces.count("f6:cap") == 1);

    Json steps = base;
    for (const Json& s : {faceExtrude("f7", "b1", "f4:cap", 1), faceExtrude("f8", "b1", "f4:cap#1", 1), faceExtrude("f9", "b1", "f4:cap#2", 1)}) steps.push_back(s);
    const Reply r = c.sync(boxDocument(steps));
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    checkLost(r, "f7", "face", "reference_ambiguous");
    CHECK(stepResult(r, "f7")["problem"]["reference"]["pieces"] == Json::array({"f4:cap#1", "f4:cap#2"}));
    // Each piece by its own name is found.
    for (const char* id : {"f8", "f9"}) {
        INFO("step " << id << ": " << stepResult(r, id).dump());
        CHECK(stateOf(r, id) != "error");
    }
}

TEST_CASE("emboss naming: a wall that is gone is reference_lost, never another face") {
    Client c;
    // A step on the right wall of the raised rectangle (the line le2 at x = 20).
    Json doc = boxDocument(Json::array({sketchStep("f3", quad(10, 10, 20, 16, "e")), emboss("f4", "f3", quadKey("e"), "f2:end", 2.0), faceExtrude("f5", "b1", "f4:wall:le2", 1)}));
    const Reply inside = c.sync(doc);
    REQUIRE_MESSAGE(inside.header["outcome"] == "ok", inside.header.dump().substr(0, 2000));
    checkResolved(inside, "f5");
    // The rectangle reaches beyond the top face (x up to 70, the box ends at 60): it is trimmed there, the wall of le2 is gone, and the step
    // names that and nothing else (the trimmed side lies in the side face of the box, x = 60).
    moveQuad(doc, "f3", 10, 10, 70, 16);
    const Reply r = c.sync(doc);
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(stateOf(r, "f4") == "warning");
    CHECK(problemOf(r, "f4") == "emboss_trimmed");
    CHECK(faceNames(r, "b1").count("f4:wall:le2") == 0);
    checkLost(r, "f5", "face");
}

TEST_CASE("emboss naming: an emboss on another body leaves the key of an extrusion of an older document as it was") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    // A second body b2 (a disc r10 at (100, 20), 10 high) with a raised rectangle on its top.
    const Json doc = boxDocument(Json::array({sketchStep("f3", disc("2", 100, 20, 10)), profileExtrude("f4", "f3", "c2", 10, "newBody", "b2"),
                                              sketchStep("f5", quad(97, 17, 103, 23, "e")), emboss("f6", "f5", quadKey("e"), "f4:end", 1.0, "emboss", "b2")}),
                                 Json::array({body("b2", "f4")}));
    const Reply with = c.sync(doc);
    REQUIRE_MESSAGE(with.header["outcome"] == "ok", with.header.dump().substr(0, 2000));
    CHECK(volumeOf(with, "b2") == doctest::Approx(3.14159265358979323846 * 100.0 * 10.0 + 36.0).epsilon(1e-9));
    CHECK(meshKeyOf(with, "b1") == meshKeyOf(plain, "b1"));
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
}
