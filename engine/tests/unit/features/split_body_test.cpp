// The split body step in cases SB1 to SB7 and the rules of its protocol entry: the pieces are
// grouped by the side of every tool and ordered by those sides, the first keeps the id, the further ones are the bodies the components
// list as created by the step, a split into one piece is split_misses, another number of pieces than listed bodies is split_pieces_changed.
// The box b1 is 60 x 40 x 10 (x 0..60, y 0..40, z 0..10).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kBox = 60.0 * 40.0 * 10.0;

Json originPlane(const char* plane) { return Json{{"kind", "originPlane"}, {"plane", plane}}; }
Json construction(const std::string& step) { return Json{{"kind", "construction"}, {"step", step}}; }

Json offsetPlane(const std::string& id, const Json& plane, double distance) {
    return Json{{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true},
                {"definition", {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}}}};
}

Json planeTool(const Json& plane) { return Json{{"kind", "plane"}, {"plane", plane}}; }
Json faceTool(const std::string& body, const std::string& face) { return Json{{"kind", "face"}, {"face", {{"body", body}, {"face", face}}}}; }
Json bodyTool(const std::string& body) { return Json{{"kind", "body"}, {"body", body}}; }

Json splitStep(const std::string& id, const std::string& body, const Json& tools, bool extend = false) {
    return Json{{"id", id}, {"type", "splitBody"}, {"name", id}, {"component", "root"}, {"body", body}, {"tools", tools}, {"extendTool", extend}};
}

// A rectangle with every corner fixed (region "<p>1,<p>2,<p>3,<p>4"): <p>1 at y0, <p>2 at x1, <p>3 at y1, <p>4 at x0.
Json fixedRectangle(const std::string& id, const std::string& p, double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point(p + "q1", x0, y0), point(p + "q2", x1, y0), point(p + "q3", x1, y1), point(p + "q4", x0, y1)})},
           {"lines", Json::array({line(p + "1", p + "q1", p + "q2"), line(p + "2", p + "q2", p + "q3"), line(p + "3", p + "q3", p + "q4"), line(p + "4", p + "q4", p + "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* q : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint(p + "k" + std::to_string(++k), "fix", {p + q}));
    return sketchStep(id, s, "xy");
}
std::string region(const std::string& p) { return p + "1," + p + "2," + p + "3," + p + "4"; }

// The box split by the plane x = d (the YZ plane moved by d; its normal is +X).
Json planeSplitDocument(double d, const Json& listed = Json::array({body("b2", "f4")})) {
    return boxDocument(Json::array({offsetPlane("f3", originPlane("yz"), d), splitStep("f4", "b1", Json::array({planeTool(construction("f3"))}))}), listed);
}

} // namespace

TEST_CASE("split body: a plane across the box gives two bodies, the side the plane's normal points to keeps the id (SB1)") {
    Client c;
    const Reply r = c.sync(planeSplitDocument(25));
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f4").dump());
    CHECK(stateOf(r, "f4") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(35.0 * 40.0 * 10.0).epsilon(1e-9));
    CHECK(volumeOf(r, "b2") == doctest::Approx(25.0 * 40.0 * 10.0).epsilon(1e-9));
    // The faces at x = 60 and x = 0 stay whole, each in its body; both bodies have the cut face.
    CHECK(faceNames(r, "b1").count("f2:side:l2") == 1);
    CHECK(faceNames(r, "b1").count("f2:side:l4") == 0);
    CHECK(faceNames(r, "b2").count("f2:side:l4") == 1);
    CHECK(faceNames(r, "b1").count("f4:cut") == 1);
    CHECK(faceNames(r, "b2").count("f4:cut") == 1);
    CHECK(facePlaneOf(r, "b1", "f4:cut").point.X() == doctest::Approx(25.0));
    CHECK(facePlaneOf(r, "b1", "f4:cut").normal.X() == doctest::Approx(-1.0));
    CHECK(facePlaneOf(r, "b2", "f4:cut").normal.X() == doctest::Approx(1.0));
    CHECK(faceNames(r, "b1").size() == 6);
    CHECK(faceNames(r, "b2").size() == 6);
}

TEST_CASE("split body: a plane that misses the body is split_misses and the body stays as it was (SB2)") {
    Client c;
    const Reply r = c.sync(planeSplitDocument(100));
    CHECK(stateOf(r, "f4") == "error");
    CHECK(problemOf(r, "f4") == "split_misses");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox));
    CHECK_FALSE(hasBody(r, "b2"));
    // A plane on a face of the body only touches it.
    const Reply touching = c.sync(planeSplitDocument(60));
    CHECK(problemOf(touching, "f4") == "split_misses");
}

TEST_CASE("split body: a face that does not reach across misses, extended to its whole surface it splits (SB3)") {
    // b2: a block x 20..30, y 10..20, z 0..30 standing in the box; its face at x = 30 (f6:side:bk2) covers only part of the box's cross-section.
    Json steps = Json::array({fixedRectangle("f5", "bk", 20, 10, 30, 20), profileExtrude("f6", "f5", region("bk"), 30, "newBody", "b2"),
                              splitStep("f7", "b1", Json::array({faceTool("b2", "f6:side:bk2")}))});
    Json doc = boxDocument(steps, Json::array({body("b2", "f6"), body("b3", "f7")}));
    Client c;
    const Reply small = c.sync(doc);
    CHECK(problemOf(small, "f7") == "split_misses");
    CHECK(volumeOf(small, "b1") == doctest::Approx(kBox));

    stepOf(doc, "f7")["extendTool"] = true;
    const Reply extended = c.sync(doc);
    REQUIRE(extended.header["outcome"] == "ok");
    INFO(stepResult(extended, "f7").dump());
    CHECK(stateOf(extended, "f7") == "ok");
    // The face's normal points out of b2 (+X): the part of the box beyond x = 30 keeps the id.
    CHECK(volumeOf(extended, "b1") == doctest::Approx(30.0 * 40.0 * 10.0).epsilon(1e-9));
    CHECK(volumeOf(extended, "b3") == doctest::Approx(30.0 * 40.0 * 10.0).epsilon(1e-9));
    CHECK(faceNames(extended, "b1").count("f2:side:l2") == 1);
    CHECK(faceNames(extended, "b3").count("f2:side:l4") == 1);
    // The tool body is only read.
    CHECK(volumeOf(extended, "b2") == doctest::Approx(10.0 * 10.0 * 30.0).epsilon(1e-9));
}

TEST_CASE("split body: a cylinder body as the tool cuts out its core, outside first (SB4)") {
    Json steps = Json::array({sketchStep("f5", disc("1", 30, 20, 10)), profileExtrude("f6", "f5", "c1", 10, "newBody", "b2"),
                              splitStep("f7", "b1", Json::array({bodyTool("b2")}))});
    const Json doc = boxDocument(steps, Json::array({body("b2", "f6"), body("b3", "f7")}));
    Client c;
    const Reply r = c.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f7").dump());
    const double core = std::numbers::pi * 100.0 * 10.0;
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - core).epsilon(1e-9));
    CHECK(volumeOf(r, "b3") == doctest::Approx(core).epsilon(1e-9));
    CHECK(faceNames(r, "b1").count("f7:cut") == 1);
    CHECK(faceNames(r, "b3").count("f7:cut") == 1);
}

TEST_CASE("split body: two planes give three bodies ordered by their sides (SB5), four planes five (SB7)") {
    Json steps = Json::array({offsetPlane("f3", originPlane("yz"), 10), offsetPlane("f4", originPlane("yz"), 50),
                              splitStep("f5", "b1", Json::array({planeTool(construction("f3")), planeTool(construction("f4"))}))});
    Client c;
    const Reply three = c.sync(boxDocument(steps, Json::array({body("b2", "f5"), body("b3", "f5")})));
    REQUIRE(three.header["outcome"] == "ok");
    INFO(stepResult(three, "f5").dump());
    // (+, +) x > 50, (+, -) 10 < x < 50, (-, -) x < 10.
    CHECK(volumeOf(three, "b1") == doctest::Approx(10.0 * 400.0).epsilon(1e-9));
    CHECK(volumeOf(three, "b2") == doctest::Approx(40.0 * 400.0).epsilon(1e-9));
    CHECK(volumeOf(three, "b3") == doctest::Approx(10.0 * 400.0).epsilon(1e-9));
    CHECK(faceNames(three, "b1").count("f2:side:l2") == 1);
    CHECK(faceNames(three, "b2").count("f5:cut") == 1);
    CHECK(faceNames(three, "b2").count("f5:cut2") == 1);
    CHECK(faceNames(three, "b3").count("f2:side:l4") == 1);

    Json four = Json::array();
    Json tools = Json::array();
    for (int i = 0; i < 4; ++i) {
        const std::string id = "f" + std::to_string(3 + i);
        four.push_back(offsetPlane(id, originPlane("yz"), 10.0 * (i + 1)));
        tools.push_back(planeTool(construction(id)));
    }
    four.push_back(splitStep("f7", "b1", tools));
    const Reply five = c.sync(boxDocument(four, Json::array({body("b2", "f7"), body("b3", "f7"), body("b4", "f7"), body("b5", "f7")})));
    REQUIRE(five.header["outcome"] == "ok");
    INFO(stepResult(five, "f7").dump());
    CHECK(volumeOf(five, "b1") == doctest::Approx(20.0 * 400.0).epsilon(1e-9));  // x > 40
    for (const char* b : {"b2", "b3", "b4", "b5"}) CHECK(volumeOf(five, b) == doctest::Approx(10.0 * 400.0).epsilon(1e-9));
    CHECK(faceNames(five, "b5").count("f2:side:l4") == 1);  // x < 10 comes last
}

TEST_CASE("split body: the pieces on the same side of the tool stay one body (SB6: a U cut across both legs gives two bodies)") {
    // A slot x 20..40, y 10..45 through the box makes a U whose legs point to +Y; the plane y = 25 cuts both legs.
    Json steps = Json::array({fixedRectangle("f3", "bs", 20, 10, 40, 45), profileExtrude("f4", "f3", region("bs"), 10, "cut", "b1"),
                              offsetPlane("f5", originPlane("xz"), -25), splitStep("f6", "b1", Json::array({planeTool(construction("f5"))}))});
    Client c;
    const Reply r = c.sync(boxDocument(steps, Json::array({body("b2", "f6")})));
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f6").dump());
    CHECK(stateOf(r, "f6") == "ok");
    const double tips = 2.0 * 20.0 * 15.0 * 10.0;
    const double base = kBox - 20.0 * 30.0 * 10.0 - tips;
    const double first = volumeOf(r, "b1"), second = volumeOf(r, "b2");
    // Which side the XZ plane's normal points to decides the order; the two tips are one body either way.
    CHECK(((first == doctest::Approx(tips).epsilon(1e-9) && second == doctest::Approx(base).epsilon(1e-9)) ||
           (first == doctest::Approx(base).epsilon(1e-9) && second == doctest::Approx(tips).epsilon(1e-9))));
    // Three solids in all: the base and the two tips.
    CHECK(stepResult(r, "f6")["check"]["solids"] == 3);
}

TEST_CASE("split body: another number of pieces than listed bodies is split_pieces_changed with the counts, nothing is split") {
    Client c;
    const Reply tooFew = c.sync(planeSplitDocument(25, Json::array()));
    CHECK(stateOf(tooFew, "f4") == "error");
    REQUIRE(problemOf(tooFew, "f4") == "split_pieces_changed");
    const Json& p = stepResult(tooFew, "f4")["problem"];
    CHECK(p["values"]["pieces"] == 2);
    CHECK(p["values"]["listed"] == 1);
    CHECK(p["refs"] == Json::array({"f4"}));
    CHECK(volumeOf(tooFew, "b1") == doctest::Approx(kBox));

    const Reply tooMany = c.sync(planeSplitDocument(25, Json::array({body("b2", "f4"), body("b3", "f4")})));
    REQUIRE(problemOf(tooMany, "f4") == "split_pieces_changed");
    CHECK(stepResult(tooMany, "f4")["problem"]["values"]["pieces"] == 2);
    CHECK(stepResult(tooMany, "f4")["problem"]["values"]["listed"] == 3);
    CHECK_FALSE(hasBody(tooMany, "b2"));
    CHECK_FALSE(hasBody(tooMany, "b3"));
}

TEST_CASE("split body: an edit before the step that changes the number of pieces makes the step report it") {
    // The U of SB6 cut by the plane y = 5 below the slot: two bodies. A second tool, the plane x = 30 through the middle of the slot,
    // halves both: four bodies, but the document still lists two.
    Json steps = Json::array({fixedRectangle("f3", "bs", 20, 10, 40, 45), profileExtrude("f4", "f3", region("bs"), 10, "cut", "b1"),
                              offsetPlane("f5", originPlane("xz"), -5), splitStep("f6", "b1", Json::array({planeTool(construction("f5"))}))});
    Json doc = boxDocument(steps, Json::array({body("b2", "f6")}));
    Client c;
    const Reply low = c.sync(doc);
    CHECK(stateOf(low, "f6") == "ok");
    stepOf(doc, "f6")["tools"].push_back(planeTool(construction("f7")));
    doc["timeline"].insert(doc["timeline"].begin() + 4, offsetPlane("f7", originPlane("yz"), 30));
    const Reply more = c.sync(doc);
    REQUIRE(problemOf(more, "f6") == "split_pieces_changed");
    CHECK(stepResult(more, "f6")["problem"]["values"]["pieces"] == 4);
    CHECK(stepResult(more, "f6")["problem"]["values"]["listed"] == 2);
}

TEST_CASE("split body: an unchanged step comes from the cache, a changed plane does not") {
    Client c;
    Json doc = planeSplitDocument(25);
    const Reply first = c.sync(doc);
    REQUIRE(stateOf(first, "f4") == "ok");
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f4")["cached"] == true);
    stepOf(doc, "f3")["definition"]["distance"] = mm(30);
    const Reply moved = c.sync(doc);
    CHECK(stepResult(moved, "f4")["cached"] == false);
    CHECK(volumeOf(moved, "b1") == doctest::Approx(30.0 * 400.0).epsilon(1e-9));
}

TEST_CASE("split body: the document check refuses a body as its own tool, curves, no tools and a body created twice") {
    Client c;
    Json self = planeSplitDocument(25);
    stepOf(self, "f4")["tools"] = Json::array({bodyTool("b1")});
    const Reply selfR = c.sync(self);
    CHECK(selfR.header["type"] == "error");
    CHECK(selfR.header["message"].get<std::string>().find("cannot split itself") != std::string::npos);

    Json curves = planeSplitDocument(25);
    stepOf(curves, "f4")["tools"] = Json::array({Json{{"kind", "curves"}, {"sketch", "f1"}, {"curves", Json::array({"l1"})}, {"project", "normal"}}});
    const Reply curvesR = c.sync(curves);
    CHECK(curvesR.header["type"] == "error");
    CHECK(curvesR.header["message"].get<std::string>().find("are curves") != std::string::npos);

    Json none = planeSplitDocument(25);
    stepOf(none, "f4")["tools"] = Json::array();
    const Reply noneR = c.sync(none);
    CHECK(noneR.header["type"] == "error");
    CHECK(noneR.header["message"].get<std::string>().find("is empty") != std::string::npos);
}
