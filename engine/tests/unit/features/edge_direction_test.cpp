// The direction of a single body edge used as an axis or as a path (decision F-B6-1 of the Block 6 plan): it comes from the edge's
// own curve, never from the orientation the edge happens to have in the solid. That orientation is the one of the first face that
// uses the edge when the body's edges are collected (naming/carry.cpp), and a change elsewhere on the body (a join on top, a fillet
// on another edge, a hole) can turn it round. Built through the real model path (model.sync with the steps of the timeline), not
// on kernel shapes: the bottom back edge of the box (f2:start:l3, y = 40, z = 0) as the axis of a construction axis and as the path of
// a pattern keeps its start and direction in every variant; so does the vertical edge at (0, 40) (f2:lateral:p4) as an axis. On the code
// before this rule all three variants turned both edges round (the axis pointed the other way and the copy moved the other way).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

const char* const kEdge = "f2:start:l3";

Json edgeRef(const char* edge = kEdge) { return {{"body", "b1"}, {"edge", edge}}; }

Json edgeAxis(const std::string& id, const char* edge = kEdge) {
    return {{"id", id}, {"type", "constructionAxis"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", {{"kind", "edge"}, {"edge", edgeRef(edge)}}}};
}

// A copy of b1 (body b2) 10 mm along the edge from its start.
Json pathPattern(const std::string& id) {
    return {{"id", id},
            {"type", "pattern"},
            {"name", id},
            {"component", "root"},
            {"source", "bodies"},
            {"objects", Json::array({"b1"})},
            {"layout", "path"},
            {"path", Json::array({{{"kind", "bodyEdge"}, {"edge", edgeRef()}}})},
            {"count1", {{"value", 2}}},
            {"distribution", "spacing"},
            {"spacing1", mm(10)},
            {"operation", "newBody"},
            {"body", "b2"}};
}

// A rectangle with every corner fixed (region "<s>1,<s>2,<s>3,<s>4" of lines m<s>...).
Json block(const std::string& s, double x0, double y0, double x1, double y1) {
    Json k{{"points", Json::array({point("q1" + s, x0, y0), point("q2" + s, x1, y0), point("q3" + s, x1, y1), point("q4" + s, x0, y1)})},
           {"lines", Json::array({line("m1" + s, "q1" + s, "q2" + s), line("m2" + s, "q2" + s, "q3" + s), line("m3" + s, "q3" + s, "q4" + s),
                                  line("m4" + s, "q4" + s, "q1" + s)})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    for (const char* p : {"q1", "q2", "q3", "q4"}) k["constraints"].push_back(constraint("k" + std::string(p) + s, "fix", {p + s}));
    return k;
}
std::string region(const std::string& s) { return "m1" + s + ",m2" + s + ",m3" + s + ",m4" + s; }

// The steps that change the box before the axis and the pattern (B4 to B6 of the plan's spike, here through the timeline).
Json joinOnTop() {
    // A block x 10..30, y 10..30 on a sketch on the top face, joined 10 mm up.
    return Json::array({faceSketchStep("f3", "b1", "f2:end", block("t", 10, 10, 30, 30)), profileExtrude("f4", "f3", region("t"), 10, "join", "b1")});
}
Json filletOtherEdge() {
    // The vertical edge at (0, 0), far from the top back edge.
    return Json::array({Json{{"id", "f3"},
                             {"type", "fillet"},
                             {"name", "f3"},
                             {"component", "root"},
                             {"sets", Json::array({{{"edges", Json::array({{{"body", "b1"}, {"edge", "f2:lateral:p1"}}})}, {"radius", mm(3)}}})}}});
}
Json holeInTheMiddle() {
    // A hole of 10 mm through the box at (30, 20), placed on a sketch point of the top face.
    return Json::array({faceSketchStep("f3", "b1", "f2:end", disc("1", 30, 20, 3)),
                        Json{{"id", "f4"},
                             {"type", "hole"},
                             {"name", "f4"},
                             {"component", "root"},
                             {"placement", {{"kind", "points"}, {"points", Json::array({{{"kind", "sketchPoint"}, {"sketch", "f3"}, {"point", "pc1"}}})}}},
                             {"holeType", "simple"},
                             {"diameter", mm(10)},
                             {"depth", mm(10)},
                             {"body", "b1"}}});
}

Json withDatums(Json steps) {
    steps.push_back(edgeAxis("f7", "f2:lateral:p4"));
    steps.push_back(edgeAxis("f8"));
    steps.push_back(pathPattern("f9"));
    return steps;
}

struct Direction {
    double startX = 0;   // where the axis starts (its datum origin) along x
    double dirX = 0;     // the axis direction along x (+1 or -1 for this edge)
    double shiftX = 0;   // how far the pattern's copy lies from b1 along x
    double verticalZ = 0; // the direction of the vertical axis f7 along z (+1 or -1)
};

Direction directionOf(const Reply& r) {
    REQUIRE(stateOf(r, "f7") == "ok");
    REQUIRE(stateOf(r, "f8") == "ok");
    REQUIRE(stateOf(r, "f9") == "ok");
    const Json& datum = stepResult(r, "f8")["datum"];
    Direction d;
    d.startX = datum["origin"]["x"].get<double>();
    d.dirX = datum["direction"]["x"].get<double>();
    d.verticalZ = stepResult(r, "f7")["datum"]["direction"]["z"].get<double>();
    // The copy is b1 moved along the path; its bounding box moved by the same amount.
    d.shiftX = bodyResult(r, "b2")["bbox"]["min"]["x"].get<double>() - bodyResult(r, "b1")["bbox"]["min"]["x"].get<double>();
    return d;
}

} // namespace

TEST_CASE("edge direction: a single body edge runs along its own curve; a join, a fillet elsewhere or a hole do not turn it round") {
    Client c;
    const Json copy = Json::array({body("b2", "f9")});
    const Direction plain = directionOf(c.sync(boxDocument(withDatums(Json::array()), copy)));
    // The edge is the bottom back edge of the box, from x = 60 to x = 0 or the other way; it is horizontal.
    CHECK(std::abs(plain.dirX) == doctest::Approx(1.0));
    CHECK(std::abs(plain.shiftX) == doctest::Approx(10.0).epsilon(1e-3));
    // The axis starts at the end it runs away from, and the copy moved the way the axis points.
    CHECK(plain.startX == doctest::Approx(plain.dirX > 0 ? 0.0 : 60.0));
    CHECK(plain.shiftX * plain.dirX > 0);

    struct Variant {
        const char* name;
        Json steps;
    };
    const Variant variants[] = {{"a block joined on the top", joinOnTop()}, {"a fillet on the vertical edge at (0, 0)", filletOtherEdge()}, {"a hole through the middle", holeInTheMiddle()}};
    for (const Variant& v : variants) {
        INFO(v.name);
        const Reply r = c.sync(boxDocument(withDatums(v.steps), copy));
        REQUIRE(r.header["outcome"] == "ok");
        const Direction d = directionOf(r);
        CHECK(d.dirX == doctest::Approx(plain.dirX));
        CHECK(d.startX == doctest::Approx(plain.startX));
        CHECK(d.shiftX == doctest::Approx(plain.shiftX).epsilon(1e-3));
        CHECK(d.verticalZ == doctest::Approx(plain.verticalZ));
    }

    // A taller or wider box: the same edge, still the same way round (it starts at the same end, x = 0 or x = width).
    Json taller = boxDocument(withDatums(Json::array()), copy);
    stepOf(taller, "f2")["distance"] = mm(30.0);
    const Direction t = directionOf(c.sync(taller));
    CHECK(t.dirX == doctest::Approx(plain.dirX));
    CHECK(t.shiftX == doctest::Approx(plain.shiftX).epsilon(1e-3));
    CHECK(t.verticalZ == doctest::Approx(plain.verticalZ));
}
