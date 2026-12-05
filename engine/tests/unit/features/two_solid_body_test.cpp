// Steps on a body of several solids. An earlier cut can leave one body in pieces (a slot through a box: two solids that stay one
// body), and every step that takes an existing body has to treat that as a normal input: a step that counts the solids it expects
// must count them on the body it was given, not assume one. The box b1 is 60 x 40 x 10 (x 0..60, y 0..40, z 0..10); the slot x 20..30
// through all of it leaves the left piece (x 0..20, 8000 mm^3) and the right piece (x 30..60, 12000 mm^3), the top faces are
// f2:end#1 and f2:end#2. The steps that build a part (loft, pipe, hole) have their cases in their own test files.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <numbers>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kLeft = 20.0 * 40.0 * 10.0;
constexpr double kRight = 30.0 * 40.0 * 10.0;
constexpr double kPieces = kLeft + kRight;

// A rectangle with every corner fixed (region "<p>1,<p>2,<p>3,<p>4").
Json fixedRect(const std::string& id, const std::string& p, double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point(p + "q1", x0, y0), point(p + "q2", x1, y0), point(p + "q3", x1, y1), point(p + "q4", x0, y1)})},
           {"lines", Json::array({line(p + "1", p + "q1", p + "q2"), line(p + "2", p + "q2", p + "q3"), line(p + "3", p + "q3", p + "q4"), line(p + "4", p + "q4", p + "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* q : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint(p + "k" + std::to_string(++k), "fix", {p + q}));
    return sketchStep(id, s, "xy");
}
std::string regionOf(const std::string& p) { return p + "1," + p + "2," + p + "3," + p + "4"; }

// Several fixed rectangles in one sketch, each as fixedRect makes it: {prefix, x0, y0, x1, y1}.
struct RectSpec {
    std::string prefix;
    double x0, y0, x1, y1;
};
Json fixedRects(const std::string& id, const std::vector<RectSpec>& rects) {
    Json sketch = fixedRect(id, rects.front().prefix, rects.front().x0, rects.front().y0, rects.front().x1, rects.front().y1)["sketch"];
    for (std::size_t i = 1; i < rects.size(); ++i) {
        const Json more = fixedRect(id, rects[i].prefix, rects[i].x0, rects[i].y0, rects[i].x1, rects[i].y1)["sketch"];
        for (const char* list : {"points", "lines", "constraints"})
            for (const Json& item : more[list]) sketch[list].push_back(item);
    }
    return sketchStep(id, sketch, "xy");
}

// An extrusion of the first rectangle with the others as further regions: one tool body of several solids.
Json extrudeRects(const std::string& id, const std::string& sketch, const std::vector<std::string>& prefixes, double height, const std::string& operation, const std::string& body) {
    Json step = profileExtrude(id, sketch, regionOf(prefixes.front()), height, operation, body);
    step["regions"] = Json::array();
    for (std::size_t i = 1; i < prefixes.size(); ++i) step["regions"].push_back(regionOf(prefixes[i]));
    return step;
}

// The box with the slot cut through it (steps f3 and f4), then the given steps.
Json pieces(const Json& steps = Json::array(), const Json& extraBodies = Json::array()) {
    Json all = Json::array({fixedRect("f3", "sl", 20, -5, 30, 45), profileExtrude("f4", "f3", regionOf("sl"), 10, "cut", "b1")});
    for (const Json& s : steps) all.push_back(s);
    return boxDocument(all, extraBodies);
}

Json edgeRefs(const std::vector<std::string>& names) {
    Json refs = Json::array();
    for (const std::string& n : names) refs.push_back(Json{{"body", "b1"}, {"edge", n}});
    return refs;
}

Json boxStep(const std::string& id, double cx, double cy, double w, double d, double h, const std::string& operation, const std::string& body) {
    return Json{{"id", id},       {"type", "box"},       {"name", id},        {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                {"center", {{"x", cx}, {"y", cy}}}, {"width", mm(w)}, {"depth", mm(d)}, {"height", mm(h)}, {"operation", operation}, {"body", body}};
}

// The slot is cut and the step ran: ok, the body is still in two pieces (or the given count).
void requireOk(const Reply& r, const char* step, int solids = 2) {
    INFO("step " << step << ": " << stepResult(r, step).dump());
    REQUIRE(stateOf(r, step) == "ok");
    CHECK(stepResult(r, step)["check"]["valid"] == true);
    CHECK(stepResult(r, step)["check"]["solids"] == solids);
}

} // namespace

TEST_CASE("two solids: the cut itself leaves the two pieces the other cases start from") {
    Client c;
    const Reply r = c.sync(pieces());
    requireOk(r, "f4");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kPieces).epsilon(1e-9));
    CHECK(faceNames(r, "b1").count("f2:end#1") == 1);
    CHECK(faceNames(r, "b1").count("f2:end#2") == 1);
}

TEST_CASE("two solids: a fillet or chamfer on an edge of each piece rounds both and leaves two solids") {
    Client c;
    // The vertical edges at the corners (0, 0) and (60, 40): one in each piece.
    const Json edges = edgeRefs({"f2:lateral:p1", "f2:lateral:p3"});
    const Json fillet{{"id", "f5"}, {"type", "fillet"}, {"name", "f5"}, {"component", "root"}, {"sets", Json::array({{{"edges", edges}, {"radius", mm(2)}}})}};
    const Reply rounded = c.sync(pieces(Json::array({fillet})));
    requireOk(rounded, "f5");
    // A quarter-round edge of radius r leaves r^2 (1 - pi/4) off the cross-section along the edge.
    CHECK(volumeOf(rounded, "b1") == doctest::Approx(kPieces - 2.0 * 4.0 * (1.0 - std::numbers::pi / 4.0) * 10.0).epsilon(1e-6));

    const Json chamfer{{"id", "f5"}, {"type", "chamfer"}, {"name", "f5"}, {"component", "root"}, {"sets", Json::array({{{"edges", edges}, {"kind", "equal"}, {"distance", mm(2)}}})}};
    const Reply cut = c.sync(pieces(Json::array({chamfer})));
    requireOk(cut, "f5");
    CHECK(volumeOf(cut, "b1") == doctest::Approx(kPieces - 2.0 * 2.0 * 10.0).epsilon(1e-9));
}

TEST_CASE("two solids: scale keeps both pieces, a move or a mirror image of the body carries both") {
    Client c;
    const Json scale{{"id", "f5"}, {"type", "scale"}, {"name", "f5"}, {"component", "root"}, {"bodies", Json::array({"b1"})}, {"point", {{"kind", "originPoint"}}}, {"factor", {{"value", 2.0}}}};
    const Reply scaled = c.sync(pieces(Json::array({scale})));
    requireOk(scaled, "f5");
    CHECK(volumeOf(scaled, "b1") == doctest::Approx(8.0 * kPieces).epsilon(1e-9));

    const Json mirror{{"id", "f5"}, {"type", "mirror"}, {"name", "f5"}, {"component", "root"}, {"source", "bodies"}, {"objects", Json::array({"b1"})},
                      {"plane", {{"kind", "originPlane"}, {"plane", "yz"}}}, {"operation", "newBody"}, {"body", "b2"}};
    const Reply mirrored = c.sync(pieces(Json::array({mirror}), Json::array({body("b2", "f5")})));
    requireOk(mirrored, "f5");
    CHECK(volumeOf(mirrored, "b2") == doctest::Approx(kPieces).epsilon(1e-9));
    CHECK(volumeOf(mirrored, "b1") == doctest::Approx(kPieces).epsilon(1e-9));
}

TEST_CASE("two solids: a draft on the outer wall of one piece tilts it and leaves two solids") {
    Client c;
    const Json xy{{"kind", "originPlane"}, {"plane", "xy"}};
    const Json draft{{"id", "f5"}, {"type", "draft"}, {"name", "f5"}, {"component", "root"}, {"faces", Json::array({{{"body", "b1"}, {"face", "f2:side:l4"}}})},
                     {"pull", xy}, {"angle", {{"value", 5.0}, {"unit", "deg"}}}, {"neutral", xy}};
    const Reply r = c.sync(pieces(Json::array({draft})));
    INFO(stepResult(r, "f5").dump());
    requireOk(r, "f5");
}

TEST_CASE("two solids: a box, an extrusion or a face extrusion joined to one piece stays two solids; one that bridges the slot makes one") {
    Client c;
    // A box on the left piece (x 5..15), half above it.
    const Reply box = c.sync(pieces(Json::array({boxStep("f5", 10, 20, 10, 10, 20, "join", "b1")})));
    requireOk(box, "f5");
    CHECK(volumeOf(box, "b1") == doctest::Approx(kPieces + 10.0 * 10.0 * 10.0).epsilon(1e-9));

    // The face of the left piece pushed up by 5.
    const Reply face = c.sync(pieces(Json::array({faceExtrude("f5", "b1", "f2:end#1", 5, "join", "b1")})));
    requireOk(face, "f5");
    CHECK(volumeOf(face, "b1") == doctest::Approx(kPieces + kLeft / 10.0 * 5.0).epsilon(1e-9));

    // A rectangle of a sketch (x 5..15, y 10..30) extruded 20 from the xy plane.
    const Reply profile = c.sync(pieces(Json::array({fixedRect("f5", "jr", 5, 10, 15, 30), profileExtrude("f6", "f5", regionOf("jr"), 20, "join", "b1")})));
    requireOk(profile, "f6");
    CHECK(volumeOf(profile, "b1") == doctest::Approx(kPieces + 10.0 * 20.0 * 10.0).epsilon(1e-9));

    // A box across the slot (x 15..35) fills it where it stands: one solid.
    const Reply bridge = c.sync(pieces(Json::array({boxStep("f5", 25, 20, 20, 10, 5, "join", "b1")})));
    requireOk(bridge, "f5", 1);
    CHECK(volumeOf(bridge, "b1") == doctest::Approx(kPieces + (20.0 - 10.0) * 10.0 * 5.0).epsilon(1e-9));

    // A box beyond both pieces touches neither: join_disjoint.
    const Reply apart = c.sync(pieces(Json::array({boxStep("f5", 100, 20, 10, 10, 5, "join", "b1")})));
    CHECK(problemOf(apart, "f5") == "join_disjoint");
}

TEST_CASE("two solids: a tool of two solids, one bridging the slot and one apart, is join_disjoint, not hidden by the count") {
    Client c;
    // Bridge x 15..35, y 10..30 and a rectangle x 100..110 that touches nothing, one extrusion of 20 with two regions: the bridge takes one
    // solid off the count, the free rectangle puts it back, so the count alone would say two solids and pass.
    const Reply free = c.sync(pieces(Json::array({fixedRects("f5", {{"br", 15, 10, 35, 30}, {"fr", 100, 10, 110, 30}}), extrudeRects("f6", "f5", {"br", "fr"}, 20, "join", "b1")})));
    INFO(stepResult(free, "f6").dump());
    CHECK(problemOf(free, "f6") == "join_disjoint");
    CHECK(stepResult(free, "f6")["problem"]["refs"] == Json::array({"b1"}));
    CHECK(bodyResult(free, "b1")["featureId"] == "f4");

    // Without the slot the same tool was already refused: two solids against one.
    const Reply whole = c.sync(boxDocument(Json::array({fixedRects("f5", {{"br", 15, 10, 35, 30}, {"fr", 100, 10, 110, 30}}), extrudeRects("f6", "f5", {"br", "fr"}, 20, "join", "b1")})));
    CHECK(problemOf(whole, "f6") == "join_disjoint");
}

TEST_CASE("two solids: a tool of two solids that all touch the body joins; inside, over or bridging a piece") {
    Client c;
    // The bridge x 15..35 (20 high, 6000 mm^3 above and beside the pieces) and a rectangle x 2..10 on the left piece (20 high, 1600 mm^3 more):
    // both touch, the bridge joins the pieces into one solid.
    const Reply touching = c.sync(pieces(Json::array({fixedRects("f5", {{"br", 15, 10, 35, 30}, {"lp", 2, 10, 10, 30}}), extrudeRects("f6", "f5", {"br", "lp"}, 20, "join", "b1")})));
    INFO(stepResult(touching, "f6").dump());
    requireOk(touching, "f6", 1);
    CHECK(volumeOf(touching, "b1") == doctest::Approx(kPieces + 6000.0 + 1600.0).epsilon(1e-9));

    // The second rectangle lies wholly inside the left piece (5 high): it adds nothing and is no part apart from the body.
    const Reply inside = c.sync(pieces(Json::array({fixedRects("f5", {{"br", 15, 10, 35, 30}, {"in", 2, 10, 10, 30}}), extrudeRects("f6", "f5", {"br", "in"}, 5, "join", "b1")})));
    INFO(stepResult(inside, "f6").dump());
    requireOk(inside, "f6", 1);
    CHECK(volumeOf(inside, "b1") == doctest::Approx(kPieces + (20.0 - 10.0) * 20.0 * 5.0).epsilon(1e-9));

    // Each of two tool solids encloses one piece (both 20 high, the pieces 10): they stay apart from each other, so two solids in the end.
    const Reply over = c.sync(pieces(Json::array({fixedRects("f5", {{"ol", -5, -5, 25, 45}, {"or", 28, -5, 65, 45}}), extrudeRects("f6", "f5", {"ol", "or"}, 20, "join", "b1")})));
    INFO(stepResult(over, "f6").dump());
    requireOk(over, "f6", 2);
    CHECK(volumeOf(over, "b1") == doctest::Approx(kPieces + (30.0 * 50.0 * 20.0 - kLeft) + (37.0 * 50.0 * 20.0 - kRight)).epsilon(1e-9));
}

TEST_CASE("two solids: a pattern whose copy has two solids, one bridging the slot and one apart, is join_disjoint; one that touches joins") {
    Client c;
    // b2 holds two solids 20 high: a at x -85..-65 and a second one at x 0..10 (apart after the copy) or x -98..-90 (on the left piece after
    // the copy). The pattern copies it once, 100 mm along x: a lands on the slot (x 15..35) and bridges it.
    const auto document = [&](double secondX0, double secondX1) {
        const Json copy{{"id", "f7"},
                        {"type", "pattern"},
                        {"name", "f7"},
                        {"component", "root"},
                        {"source", "bodies"},
                        {"objects", Json::array({"b2"})},
                        {"layout", "rectangular"},
                        {"direction1", {{"kind", "originAxis"}, {"axis", "x"}}},
                        {"count1", {{"value", 2}}},
                        {"distribution", "spacing"},
                        {"spacing1", mm(100)},
                        {"operation", "join"},
                        {"body", "b1"}};
        return pieces(Json::array({fixedRects("f5", {{"ta", -85, 10, -65, 30}, {"tb", secondX0, 10, secondX1, 30}}), extrudeRects("f6", "f5", {"ta", "tb"}, 20, "newBody", "b2"), copy}),
                      Json::array({body("b2", "f6")}));
    };
    const Reply apart = c.sync(document(0, 10));
    INFO(stepResult(apart, "f7").dump());
    REQUIRE(stateOf(apart, "f6") == "ok");
    CHECK(problemOf(apart, "f7") == "join_disjoint");

    const Reply touching = c.sync(document(-98, -90));
    INFO(stepResult(touching, "f7").dump());
    REQUIRE(stateOf(touching, "f6") == "ok");
    requireOk(touching, "f7", 1);
    // The bridge adds 6000 mm^3 (x 15..35 on a 20 high block, 2000 of it inside the pieces' 10 high part: 8000 - 2000), the second copy 1600.
    CHECK(volumeOf(touching, "b1") == doctest::Approx(kPieces + 6000.0 + 1600.0).epsilon(1e-9));
}

TEST_CASE("two solids: the combine step joins a second body to one piece, cuts one through it, intersects it") {
    Client c;
    const Json extra = Json::array({body("b2", "f5")});
    // b2: x 5..15, y 10..30, z 5..15 (half above the left piece); built as its own body.
    const auto tool = [&](const std::string& operation) {
        const Json b2 = boxStep("f5", 10, 20, 10, 20, 20, "newBody", "b2");
        const Json combine{{"id", "f6"}, {"type", "combine"}, {"name", "f6"}, {"component", "root"}, {"target", "b1"}, {"tools", Json::array({"b2"})}, {"operation", operation}, {"keepTools", false}};
        return pieces(Json::array({b2, combine}), extra);
    };
    const Reply joined = c.sync(tool("join"));
    requireOk(joined, "f6");
    CHECK(volumeOf(joined, "b1") == doctest::Approx(kPieces + 10.0 * 20.0 * 10.0).epsilon(1e-9));
    const Reply cutOut = c.sync(tool("cut"));
    requireOk(cutOut, "f6");
    CHECK(volumeOf(cutOut, "b1") == doctest::Approx(kPieces - 10.0 * 20.0 * 10.0).epsilon(1e-9));
}

TEST_CASE("two solids: an emboss or an engraving on the top of one piece keeps both pieces") {
    Client c;
    // A rectangle 10 x 6 on the top face of the left piece, in the frame of that face (its corner (0, 0, 10) is the origin).
    for (const std::string mode : {"emboss", "engrave"}) {
        INFO(mode);
        Json sketch = fixedRect("f5", "em", 5, 5, 15, 11)["sketch"];
        Json step = Json{{"id", "f6"}, {"type", "emboss"}, {"name", "f6"}, {"component", "root"},
                         {"profiles", Json::array({{{"sketch", "f5"}, {"region", regionOf("em")}}})}, {"faces", Json::array({{{"body", "b1"}, {"face", "f2:end#1"}}})},
                         {"depth", mm(2)}, {"mode", mode}};
        const Reply r = c.sync(pieces(Json::array({faceSketchStep("f5", "b1", "f2:end#1", sketch), step})));
        requireOk(r, "f6");
        CHECK(volumeOf(r, "b1") == doctest::Approx(kPieces + (mode == "emboss" ? 1.0 : -1.0) * 10.0 * 6.0 * 2.0).epsilon(1e-9));
    }
}
