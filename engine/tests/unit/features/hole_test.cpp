// The hole step through a whole rebuild, as a client sends it: simple, counterbored and countersunk holes, blind
// (flat bottom or drill point) or through all, at points of a sketch or at two distances from the edges of a face. Volumes are worked
// out by hand (the theorem of Pappus on the profile), the direction of the drilling against the side of the sketch plane that holds
// material, and the refusals against their problem codes. The kernel side (hole_ops.hpp) is driven with plain shapes.
#include "core/errors.hpp"
#include "features/hole_ops.hpp"
#include "features/naming_fixture.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"
#include "model/shape_tools.hpp"

#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeSolid.hxx>
#include <BRep_Builder.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <doctest/doctest.h>

#include <cmath>
#include <limits>
#include <numbers>
#include <set>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
namespace hf = hc::features::hole;

namespace {

constexpr double kPi = std::numbers::pi;
constexpr double kBox = 60.0 * 40.0 * 10.0;  // boxDocument: 60 x 40 x 10, the top face "f2:end" at z 10

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }
double rad(double degrees) { return degrees * kPi / 180.0; }

// The volume of a cone of radius r and height h.
double cone(double r, double h) { return kPi * r * r * h / 3.0; }
double cylinder(double r, double h) { return kPi * r * r * h; }
// A cone frustum between radii r1 and r2 over the height h.
double frustum(double r1, double r2, double h) { return kPi * h / 3.0 * (r1 * r1 + r1 * r2 + r2 * r2); }

Json sketchPoint(const std::string& sketch, const std::string& id) { return {{"kind", "sketchPoint"}, {"sketch", sketch}, {"point", id}}; }
Json atPoints(std::vector<Json> points) { return {{"kind", "points"}, {"points", points}}; }

// A hole step: the fields every type has; the caller adds what its type needs.
Json holeStep(const std::string& id, const Json& placement, const std::string& type, double diameter) {
    return {{"id", id}, {"type", "hole"}, {"name", id}, {"component", "root"}, {"placement", placement}, {"holeType", type}, {"diameter", mm(diameter)}, {"body", "b1"}};
}
Json blind(Json h, double depth) {
    h["depth"] = mm(depth);
    return h;
}
Json through(Json h) {
    h["throughAll"] = true;
    return h;
}
Json counterbore(Json h, double diameter, double depth) {
    h["counterboreDiameter"] = mm(diameter);
    h["counterboreDepth"] = mm(depth);
    return h;
}
Json countersink(Json h, double diameter, double angle) {
    h["countersinkDiameter"] = mm(diameter);
    h["countersinkAngle"] = deg(angle);
    return h;
}

// The box with a sketch on its top face holding the circles (centre point pc<k>, circle c<k>), then the steps.
Json topDocument(const std::vector<std::pair<double, double>>& centres, const Json& steps) {
    Json sketch{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    for (std::size_t i = 0; i < centres.size(); ++i) {
        const Json d = disc(std::to_string(i + 1), centres[i].first, centres[i].second, 3);
        for (const char* list : {"points", "circles", "constraints"})
            for (const Json& e : d[list]) sketch[list].push_back(e);
    }
    Json all = Json::array({faceSketchStep("f3", "b1", "f2:end", sketch)});
    for (const Json& s : steps) all.push_back(s);
    return boxDocument(all);
}

Json oneHole(const Json& h) { return topDocument({{30, 20}}, Json::array({h})); }

Json at1() { return atPoints({sketchPoint("f3", "pc1")}); }

Reply built(Client& c, const Json& doc) {
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    return r;
}

} // namespace

TEST_CASE("hole: a blind hole with a flat bottom removes its cylinder and names wall, bottom and its edges") {
    Client c;
    const Reply r = built(c, oneHole(blind(holeStep("f4", at1(), "simple", 6), 4)));
    INFO("step: " << stepResult(r, "f4").dump());
    REQUIRE(stateOf(r, "f4") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - cylinder(3, 4)).epsilon(1e-9));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f4:hole:pc1:wall") == 1);
    CHECK(faces.count("f4:hole:pc1:bottom") == 1);
    CHECK(faces.count("f4:hole:pc1:tip") == 0);
    // The top face of the box keeps its own name; the entry of the hole is no face of its own.
    CHECK(faces.count("f2:end") == 1);
    CHECK(faces.count("f4:hole:pc1:top") == 0);
    CHECK(edgeNames(r, "b1").count("f4:hole:pc1:bottomEdge") == 1);
    CHECK(stepResult(r, "f4").contains("check"));
}

TEST_CASE("hole: a drill point closes the blind hole with a cone, the depth does not count it") {
    Client c;
    Json h = blind(holeStep("f4", at1(), "simple", 6), 4);
    h["tipAngle"] = deg(118);
    const Reply r = built(c, oneHole(h));
    REQUIRE(stateOf(r, "f4") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - cylinder(3, 4) - cone(3, 3.0 / std::tan(rad(59)))).epsilon(1e-9));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f4:hole:pc1:tip") == 1);
    CHECK(faces.count("f4:hole:pc1:wall") == 1);
    CHECK(faces.count("f4:hole:pc1:bottom") == 0);
    // The answer lists only corners where edges end that are neither degenerate nor closed: the apex of the cone and the seam corners
    // of the circles are no corners, so the body keeps its eight box corners. The names exist on the tool (hole ops test below).
    CHECK(vertexNames(r, "b1").size() == 8);
}

TEST_CASE("hole: through all leaves a wall and no end, the far side of the body keeps its name") {
    Client c;
    const Reply r = built(c, oneHole(through(holeStep("f4", at1(), "simple", 6))));
    REQUIRE(stateOf(r, "f4") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - cylinder(3, 10)).epsilon(1e-9));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f4:hole:pc1:wall") == 1);
    CHECK(faces.count("f4:hole:pc1:bottom") == 0);
    CHECK(faces.count("f2:start") == 1);
    CHECK(faces.count("f2:end") == 1);
    CHECK(bodyResult(r, "b1")["bbox"]["min"]["z"].get<double>() == doctest::Approx(0.0));
    CHECK(bodyResult(r, "b1")["bbox"]["max"]["z"].get<double>() == doctest::Approx(10.0));
}

TEST_CASE("hole: a counterbore has a wider cylinder and a floor") {
    Client c;
    const Reply r = built(c, oneHole(counterbore(blind(holeStep("f4", at1(), "counterbore", 6), 7), 10, 3)));
    REQUIRE(stateOf(r, "f4") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - cylinder(5, 3) - cylinder(3, 4)).epsilon(1e-9));
    const auto faces = faceNames(r, "b1");
    for (const char* role : {"cbore", "cboreFloor", "wall", "bottom"}) CHECK_MESSAGE(faces.count(std::string("f4:hole:pc1:") + role) == 1, role);
    const auto edges = edgeNames(r, "b1");
    for (const char* role : {"cboreEdge", "cboreInner", "bottomEdge"}) CHECK_MESSAGE(edges.count(std::string("f4:hole:pc1:") + role) == 1, role);
}

TEST_CASE("hole: a counterbore through all") {
    Client c;
    const Reply r = built(c, oneHole(counterbore(through(holeStep("f4", at1(), "counterbore", 6)), 10, 3)));
    REQUIRE(stateOf(r, "f4") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - cylinder(5, 3) - cylinder(3, 7)).epsilon(1e-9));
    CHECK(faceNames(r, "b1").count("f4:hole:pc1:bottom") == 0);
}

TEST_CASE("hole: a countersink is a cone from its diameter down to the hole, 90 degrees makes the depth the difference of the radii") {
    Client c;
    const Reply r = built(c, oneHole(countersink(through(holeStep("f4", at1(), "countersink", 6)), 10, 90)));
    REQUIRE(stateOf(r, "f4") == "ok");
    // The cone goes (10 - 6) / 2 / tan(45 degrees) = 2 mm deep.
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - frustum(5, 3, 2) - cylinder(3, 8)).epsilon(1e-9));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f4:hole:pc1:csink") == 1);
    CHECK(faces.count("f4:hole:pc1:wall") == 1);
    CHECK(edgeNames(r, "b1").count("f4:hole:pc1:csinkEdge") == 1);

    // Another angle: 120 degrees is flatter, (10 - 6) / 2 / tan(60) deep.
    const double depth = 2.0 / std::tan(rad(60));
    const Reply flat = built(c, oneHole(countersink(blind(holeStep("f4", at1(), "countersink", 6), 5), 10, 120)));
    REQUIRE(stateOf(flat, "f4") == "ok");
    CHECK(volumeOf(flat, "b1") == doctest::Approx(kBox - frustum(5, 3, depth) - cylinder(3, 5 - depth)).epsilon(1e-9));
}

TEST_CASE("hole: the circle of a sketch places a hole at its centre, several points make several holes") {
    Client c;
    const Json byCircle = atPoints({{{"kind", "sketchCurve"}, {"sketch", "f3"}, {"curve", "c1"}}});
    const Reply one = built(c, oneHole(blind(holeStep("f4", byCircle, "simple", 6), 4)));
    REQUIRE(stateOf(one, "f4") == "ok");
    CHECK(volumeOf(one, "b1") == doctest::Approx(kBox - cylinder(3, 4)).epsilon(1e-9));
    CHECK(faceNames(one, "b1").count("f4:hole:c1:wall") == 1);

    const Json both = atPoints({sketchPoint("f3", "pc1"), sketchPoint("f3", "pc2")});
    const Reply two = built(c, topDocument({{15, 20}, {45, 20}}, Json::array({blind(holeStep("f4", both, "simple", 6), 4)})));
    REQUIRE(stateOf(two, "f4") == "ok");
    CHECK(volumeOf(two, "b1") == doctest::Approx(kBox - 2.0 * cylinder(3, 4)).epsilon(1e-9));
    const auto faces = faceNames(two, "b1");
    CHECK(faces.count("f4:hole:pc1:wall") == 1);
    CHECK(faces.count("f4:hole:pc2:wall") == 1);
}

TEST_CASE("hole: a sketch on the plane the body starts at drills into the body, whichever way the sketch faces") {
    Client c;
    // A sketch on the xy plane: its normal is +z, the body lies on that side, so the hole goes up from z 0.
    Json sketch = disc("1", 30, 20, 3);
    Json doc = boxDocument(Json::array({sketchStep("f3", sketch), blind(holeStep("f4", at1(), "simple", 6), 4)}));
    const Reply up = built(c, doc);
    REQUIRE(stateOf(up, "f4") == "ok");
    CHECK(volumeOf(up, "b1") == doctest::Approx(kBox - cylinder(3, 4)).epsilon(1e-9));
    CHECK(faceNames(up, "b1").count("f4:hole:pc1:wall") == 1);

    // The same hole from a sketch on the back plane of the body's top: the xz plane at y 0 looks along -y, the body lies on the other
    // side of... the plane runs along the front face, so the hole goes into the body from the front.
    Json front = disc("1", 30, 5, 2);
    Json side = boxDocument(Json::array({sketchStep("f3", front, "xz"), blind(holeStep("f4", at1(), "simple", 4), 8)}));
    const Reply fromFront = built(c, side);
    REQUIRE(stateOf(fromFront, "f4") == "ok");
    CHECK(volumeOf(fromFront, "b1") == doctest::Approx(kBox - cylinder(2, 8)).epsilon(1e-9));
}

TEST_CASE("hole: a hole that reaches no material fails with cut_misses") {
    Client c;
    const Reply r = c.sync(topDocument({{100, 100}}, Json::array({blind(holeStep("f4", at1(), "simple", 6), 4)})));
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(stateOf(r, "f4") == "error");
    CHECK(problemOf(r, "f4") == "cut_misses");
    // The body stays as the box left it.
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox));
}

TEST_CASE("hole: many points in one step, each hole with its names, and a hole that misses is named whichever it is") {
    Client c;
    std::vector<std::pair<double, double>> centres;
    std::vector<Json> points;
    for (int i = 0; i < 12; ++i) {
        centres.emplace_back(5.0 + 10.0 * (i % 6), i < 6 ? 10.0 : 30.0);
        points.push_back(sketchPoint("f3", "pc" + std::to_string(i + 1)));
    }
    Json step = counterbore(through(holeStep("f4", atPoints(points), "counterbore", 4)), 7, 3);
    step["thread"] = {{"standard", "ISO metric"}, {"size", "M5"}, {"pitch", mm(0.8)}, {"fit", "6H"}};
    const Reply r = built(c, topDocument(centres, Json::array({step})));
    REQUIRE_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - 12.0 * (cylinder(3.5, 3) + cylinder(2, 7))).epsilon(1e-9));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.size() == 6 + 3 * 12);
    const Json threads = stepResult(r, "f4")["threads"];
    REQUIRE(threads.size() == 12);
    for (int i = 0; i < 12; ++i) {
        const std::string hole = "f4:hole:pc" + std::to_string(i + 1);
        for (const char* role : {":cbore", ":cboreFloor", ":wall"}) CHECK_MESSAGE(faces.count(hole + role) == 1, hole << role);
        CHECK(threads[static_cast<std::size_t>(i)].dump().find(hole + ":wall") != std::string::npos);
    }

    for (const std::size_t misses : {std::size_t{0}, std::size_t{7}, std::size_t{11}}) {
        CAPTURE(misses);
        auto moved = centres;
        moved[misses] = {100, 100};
        moved[11] = {100, 120};
        const Reply bad = c.sync(topDocument(moved, Json::array({step})));
        REQUIRE(bad.header["type"] == "modelResult");
        CHECK(stateOf(bad, "f4") == "error");
        CHECK(problemOf(bad, "f4") == "cut_misses");
        CHECK(stepResult(bad, "f4")["problem"]["message"].get<std::string>().find("Hole f4 (hole at pc" + std::to_string(misses + 1) + "): the hole does not reach into body b1") == 0);
        CHECK(volumeOf(bad, "b1") == doctest::Approx(kBox));
    }
}

TEST_CASE("hole: a hole on a face placed by two distances from edges") {
    Client c;
    Json placement{{"kind", "face"},
                   {"face", {{"body", "b1"}, {"face", "f2:end"}}},
                   {"edge1", {{"body", "b1"}, {"edge", "f2:end:l1"}}},
                   {"distance1", mm(10)},
                   {"edge2", {{"body", "b1"}, {"edge", "f2:end:l4"}}},
                   {"distance2", mm(15)}};
    const Reply r = built(c, boxDocument(Json::array({blind(holeStep("f3", placement, "simple", 6), 4)})));
    INFO("step: " << stepResult(r, "f3").dump());
    REQUIRE(stateOf(r, "f3") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - cylinder(3, 4)).epsilon(1e-9));
    CHECK(faceNames(r, "b1").count("f3:hole:face:wall") == 1);

    // Distances that put the hole outside the face.
    placement["distance1"] = mm(50);
    const Reply outside = c.sync(boxDocument(Json::array({blind(holeStep("f3", placement, "simple", 6), 4)})));
    CHECK(stateOf(outside, "f3") == "error");
    CHECK(problemOf(outside, "f3") == "reference_unsuitable");
}

TEST_CASE("hole: the document is checked, each refusal names the field") {
    Client c;
    const auto refused = [&](Json doc, const std::string& text) {
        INFO(text);
        const Reply r = c.sync(doc);
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
    };
    const Json base = oneHole(blind(holeStep("f4", at1(), "simple", 6), 4));
    Json doc = base;
    stepOf(doc, "f4")["throughAll"] = true;
    refused(doc, "both");
    doc = base;
    stepOf(doc, "f4").erase("depth");
    refused(doc, "neither");
    doc = base;
    stepOf(doc, "f4")["diameter"] = mm(0);
    refused(doc, "diameter");
    doc = base;
    stepOf(doc, "f4")["tipAngle"] = deg(180);
    refused(doc, "point angle");
    doc = base;
    stepOf(doc, "f4")["holeType"] = "counterbore";
    refused(doc, "counterboreDiameter");
    doc = oneHole(counterbore(blind(holeStep("f4", at1(), "counterbore", 6), 5), 5, 2));
    refused(doc, "must be greater than the hole diameter");
    doc = oneHole(counterbore(blind(holeStep("f4", at1(), "counterbore", 6), 3), 10, 3));
    refused(doc, "must be less than the depth of the hole");
    doc = oneHole(countersink(blind(holeStep("f4", at1(), "countersink", 6), 5), 10, 180));
    refused(doc, "countersink angle");
    doc = oneHole(countersink(blind(holeStep("f4", at1(), "countersink", 6), 1), 20, 90));
    refused(doc, "countersink goes");
    doc = base;
    stepOf(doc, "f4")["counterboreDepth"] = mm(2);
    refused(doc, "only allowed with the hole type counterbore");
    doc = base;
    stepOf(doc, "f4")["placement"] = atPoints({sketchPoint("f3", "pc1"), sketchPoint("f3", "pc1")});
    refused(doc, "listed twice");
    doc = base;
    stepOf(doc, "f4")["thread"] = {{"standard", "ISO metric"}, {"size", "M6"}, {"pitch", mm(1)}, {"fit", "6H"}, {"length", mm(6)}};
    refused(doc, "more than the depth");
}

TEST_CASE("hole: a point that is no point of a sketch fails the step by name") {
    Client c;
    const Json origin = atPoints({{{"kind", "originPoint"}}});
    const Reply r = c.sync(topDocument({{30, 20}}, Json::array({blind(holeStep("f4", origin, "simple", 6), 4)})));
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(stateOf(r, "f4") == "error");
    CHECK(problemOf(r, "f4") == "reference_unsuitable");
}

TEST_CASE("hole: the standard and the cosmetic thread are kept and change no geometry") {
    Client c;
    Json plain = blind(holeStep("f4", at1(), "simple", 5), 8);
    Json threaded = plain;
    threaded["standard"] = {{"norm", "ISO 273"}, {"size", "M6"}, {"fit", "medium"}};
    threaded["thread"] = {{"standard", "ISO metric"}, {"size", "M6"}, {"pitch", mm(1)}, {"fit", "6H"}, {"length", mm(6)}};
    const Reply a = built(c, oneHole(plain));
    const Reply b = built(c, oneHole(threaded));
    CHECK(volumeOf(a, "b1") == volumeOf(b, "b1"));
    CHECK(meshKeyOf(a, "b1") == meshKeyOf(b, "b1"));
}

TEST_CASE("hole is cached: the same document gives the same mesh, a changed diameter another") {
    Client c;
    Json doc = oneHole(blind(holeStep("f4", at1(), "simple", 6), 4));
    const Reply first = built(c, doc);
    const Reply again = built(c, doc);
    CHECK(meshKeyOf(first, "b1") == meshKeyOf(again, "b1"));
    stepOf(doc, "f4")["diameter"] = mm(7);
    const Reply wider = built(c, doc);
    CHECK(meshKeyOf(wider, "b1") != meshKeyOf(first, "b1"));
    CHECK(volumeOf(wider, "b1") == doctest::Approx(kBox - cylinder(3.5, 4)).epsilon(1e-9));
}

TEST_CASE("hole: a hole in a body that is cut open by the hole's own through cut leaves a valid body (a hole at the edge)") {
    Client c;
    // A hole whose axis lies 1 mm from the side face of the box: it breaks through the side and leaves a groove.
    const Reply r = c.sync(topDocument({{1, 20}}, Json::array({blind(holeStep("f4", at1(), "simple", 6), 4)})));
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(stateOf(r, "f4") == "ok");
    CHECK(volumeOf(r, "b1") < kBox);
}

TEST_CASE("hole: a body an earlier cut left in two pieces takes holes into either piece, or into both in one step, and stays two solids") {
    Client c;
    // A slot x 20..30 through the whole box leaves b1 as two solids (x 0..20 and x 30..60); the top faces are f2:end#1 and f2:end#2.
    const auto slot = [] {
        Json s{{"points", Json::array({point("sq1", 20, -5), point("sq2", 30, -5), point("sq3", 30, 45), point("sq4", 20, 45)})},
               {"lines", Json::array({line("sl1", "sq1", "sq2"), line("sl2", "sq2", "sq3"), line("sl3", "sq3", "sq4"), line("sl4", "sq4", "sq1")})},
               {"circles", Json::array()},
               {"constraints", Json::array()}};
        for (const char* q : {"sq1", "sq2", "sq3", "sq4"}) s["constraints"].push_back(constraint(std::string("k") + q, "fix", {q}));
        return s;
    };
    const double pieces = 20.0 * 40.0 * 10.0 + 30.0 * 40.0 * 10.0;
    const auto withHole = [&](const std::string& face, double cx, const Json& hole) {
        return boxDocument(Json::array({sketchStep("f3", slot()), profileExtrude("f4", "f3", "sl1,sl2,sl3,sl4", 10, "cut", "b1"), faceSketchStep("f5", "b1", face, disc("1", cx, 20, 3)), hole}));
    };

    // Blind, into the left piece.
    const Reply blindLeft = built(c, withHole("f2:end#1", 10, blind(holeStep("f6", atPoints({sketchPoint("f5", "pc1")}), "simple", 6), 4)));
    INFO("step: " << stepResult(blindLeft, "f6").dump());
    REQUIRE(stateOf(blindLeft, "f6") == "ok");
    CHECK(stepResult(blindLeft, "f6")["check"]["solids"] == 2);
    CHECK(volumeOf(blindLeft, "b1") == doctest::Approx(pieces - cylinder(3, 4)).epsilon(1e-9));
    CHECK(faceNames(blindLeft, "b1").count("f6:hole:pc1:wall") == 1);

    // Through all, into the right piece.
    const Reply throughRight = built(c, withHole("f2:end#2", 45, through(holeStep("f6", atPoints({sketchPoint("f5", "pc1")}), "simple", 6))));
    REQUIRE_MESSAGE(stateOf(throughRight, "f6") == "ok", stepResult(throughRight, "f6").dump());
    CHECK(stepResult(throughRight, "f6")["check"]["solids"] == 2);
    CHECK(volumeOf(throughRight, "b1") == doctest::Approx(pieces - cylinder(3, 10)).epsilon(1e-9));

    // Two holes of one step, one in each piece (the sketch lies on the top of the left piece, the second centre beyond the slot).
    Json both = boxDocument(Json::array({sketchStep("f3", slot()), profileExtrude("f4", "f3", "sl1,sl2,sl3,sl4", 10, "cut", "b1")}));
    Json circles = disc("1", 10, 20, 3);
    const Json second = disc("2", 45, 20, 3);
    for (const char* list : {"points", "circles", "constraints"})
        for (const Json& e : second[list]) circles[list].push_back(e);
    both["timeline"].push_back(faceSketchStep("f5", "b1", "f2:end#1", circles));
    both["timeline"].push_back(through(holeStep("f6", atPoints({sketchPoint("f5", "pc1"), sketchPoint("f5", "pc2")}), "simple", 6)));
    const Reply twoHoles = built(c, both);
    REQUIRE_MESSAGE(stateOf(twoHoles, "f6") == "ok", stepResult(twoHoles, "f6").dump());
    CHECK(stepResult(twoHoles, "f6")["check"]["solids"] == 2);
    CHECK(volumeOf(twoHoles, "b1") == doctest::Approx(pieces - 2.0 * cylinder(3, 10)).epsilon(1e-9));
}

// ------------------------------------------------------------------------------------------------------- the kernel side

TEST_CASE("hole ops: the numbers of a hole are checked") {
    hf::Spec s;
    s.diameter = 6;
    s.depth = 10;
    CHECK_FALSE(hf::specProblem(s));
    s.diameter = 0;
    CHECK(hf::specProblem(s));
    s.diameter = 6;
    s.holeType = "pot";
    CHECK(hf::specProblem(s));
    s.holeType = "counterbore";
    s.counterboreDiameter = 10;
    s.counterboreDepth = 3;
    CHECK_FALSE(hf::specProblem(s));
    s.counterboreDepth = 10;  // not less than the depth
    CHECK(hf::specProblem(s));
    s.counterboreDepth = 3;
    s.throughAll = true;  // both depth and through all
    CHECK(hf::specProblem(s));
    s.depth.reset();
    CHECK_FALSE(hf::specProblem(s));
    s.tipAngle = 118;  // a through hole has no point
    CHECK(hf::specProblem(s));
}

TEST_CASE("hole ops: the volume of the tool by Pappus") {
    hf::Spec s;
    s.diameter = 6;
    s.depth = 4;
    CHECK(hf::toolVolume(s, 4) == doctest::Approx(cylinder(3, 4)));
    s.tipAngle = 90;
    CHECK(hf::toolVolume(s, 4) == doctest::Approx(cylinder(3, 4) + cone(3, 3)));
    s.tipAngle.reset();
    s.holeType = "countersink";
    s.countersinkDiameter = 10;
    s.countersinkAngle = 90;
    CHECK(hf::toolVolume(s, 4) == doctest::Approx(frustum(5, 3, 2) + cylinder(3, 2)));
}

TEST_CASE("hole ops: the tool has the names of its parts and the volume and faces it should have") {
    hf::Spec s;
    s.holeType = "counterbore";
    s.diameter = 6;
    s.depth = 8;
    s.counterboreDiameter = 10;
    s.counterboreDepth = 3;
    hf::Site site{"p1", gp_Pnt(1, 2, 3), gp_Dir(0, 0, -1), gp_Dir(1, 0, 0)};
    const hf::ToolBuild built = hf::buildTool(s, site, 0, "f9", "Hole f9");
    REQUIRE(built.body);
    const kernel::ShapeFacts facts = kernel::inspectShape(built.body->shape);
    CHECK(facts.valid);
    CHECK(facts.volume == doctest::Approx(*built.expect.volume).epsilon(1e-9));
    CHECK(facts.faceCount == *built.expect.faceCount);
    CHECK(facts.faceCount == 5);
    std::set<std::string> faces;
    for (const model::Named& f : built.body->faces) faces.insert(f.name);
    CHECK(faces == std::set<std::string>{"f9:hole:p1:top", "f9:hole:p1:cbore", "f9:hole:p1:cboreFloor", "f9:hole:p1:wall", "f9:hole:p1:bottom"});
    // The tool lies below the entry plane z 3 along -z.
    CHECK(kernel::checkPlausible(facts, built.expect, "tool").empty());
}

TEST_CASE("hole ops: the drill goes the way the material is") {
    const TopoDS_Shape box = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 10)).Solid();
    // On the top face, normal up (outward): into the box, against the normal.
    CHECK(hf::drillDirection(box, gp_Pnt(5, 5, 10), gp_Dir(0, 0, 1)).IsEqual(gp_Dir(0, 0, -1), 1e-9));
    // On the bottom face, normal up (into the box): along the normal.
    CHECK(hf::drillDirection(box, gp_Pnt(5, 5, 0), gp_Dir(0, 0, 1)).IsEqual(gp_Dir(0, 0, 1), 1e-9));
    // In the middle of the box (material on both sides): against the normal.
    CHECK(hf::drillDirection(box, gp_Pnt(5, 5, 5), gp_Dir(0, 0, 1)).IsEqual(gp_Dir(0, 0, -1), 1e-9));
    // In the air (no material on either side): against the normal.
    CHECK(hf::drillDirection(box, gp_Pnt(50, 5, 5), gp_Dir(0, 0, 1)).IsEqual(gp_Dir(0, 0, -1), 1e-9));
}

TEST_CASE("hole ops: drillWay gives the way drillDirection gives and never throws (a kernel failure is the step's kernel_failed)") {
    // drillWay is what the step asks while it resolves its places (in key(), outside the build's catch).
    const TopoDS_Shape box = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 10)).Solid();
    for (const auto& [at, way] : {std::pair{gp_Pnt(5, 5, 10), gp_Dir(0, 0, -1)}, std::pair{gp_Pnt(5, 5, 0), gp_Dir(0, 0, 1)}}) {
        const hf::DrillWay found = hf::drillWay(box, at, gp_Dir(0, 0, 1));
        REQUIRE(found.direction);
        CHECK(found.direction->IsEqual(way, 1e-9));
        CHECK(found.failure.empty());
    }
    // Shapes the kernel copes with in OCCT 8.0.2 although they are broken (a solid whose face has no surface, a point that is not a
    // number): whatever the classifier makes of them, drillWay answers with a direction or a failure and throws nothing. No input was
    // found that makes OCCT 8.0.2's classifier throw; the catch stands for the ones that do (Standard_Failure from inside the kernel).
    BRep_Builder builder;
    TopoDS_Face face;
    builder.MakeFace(face);
    TopoDS_Wire wire;
    builder.MakeWire(wire);
    builder.Add(wire, BRepBuilderAPI_MakeEdge(gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 20)).Edge());
    builder.Add(face, wire);
    TopoDS_Shell shell;
    builder.MakeShell(shell);
    builder.Add(shell, face);
    TopoDS_Solid broken;
    builder.MakeSolid(broken);
    builder.Add(broken, shell);
    const double nan = std::numeric_limits<double>::quiet_NaN();
    for (const auto& [shape, at] : {std::pair<TopoDS_Shape, gp_Pnt>{broken, gp_Pnt(5, 5, 10)}, std::pair<TopoDS_Shape, gp_Pnt>{box, gp_Pnt(nan, 5, 5)}}) {
        hf::DrillWay way;
        CHECK_NOTHROW(way = hf::drillWay(shape, at, gp_Dir(0, 0, 1)));
        CHECK(way.direction.has_value() != !way.failure.empty());
    }
}

TEST_CASE("hole ops: two distances from two edges of a face fix the place of a hole, the material side counts") {
    const TopoDS_Shape box = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), gp_Pnt(60, 40, 10)).Solid();
    // The top face and its edges along the x axis at y 0 and along the y axis at x 0.
    TopoDS_Face top;
    for (TopExp_Explorer faces(box, TopAbs_FACE); faces.More(); faces.Next()) {
        const TopoDS_Face face = TopoDS::Face(faces.Current());
        if (std::abs(model::detail::centreOf(face).Z() - 10.0) < 1e-9) top = face;
    }
    REQUIRE_FALSE(top.IsNull());
    TopoDS_Edge alongX, alongY;
    for (TopExp_Explorer edges(top, TopAbs_EDGE); edges.More(); edges.Next()) {
        const gp_Pnt c = model::detail::centreOf(edges.Current());
        if (std::abs(c.Y()) < 1e-9 && std::abs(c.X() - 30) < 1e-9) alongX = TopoDS::Edge(edges.Current());
        if (std::abs(c.X()) < 1e-9 && std::abs(c.Y() - 20) < 1e-9) alongY = TopoDS::Edge(edges.Current());
    }
    REQUIRE_FALSE(alongX.IsNull());
    REQUIRE_FALSE(alongY.IsNull());
    const gp_Pln plane(gp_Pnt(0, 0, 10), gp_Dir(0, 0, 1));
    const hf::FacePlace placed = hf::placeOnFace(top, plane, alongX, 10, alongY, 15, "b1", "e1", "e2", "Hole f3");
    REQUIRE_MESSAGE(placed.site.has_value(), (placed.problem ? placed.problem->message : std::string()));
    CHECK(placed.site->origin.Distance(gp_Pnt(15, 10, 10)) < 1e-9);
    CHECK(placed.site->direction.IsEqual(gp_Dir(0, 0, -1), 1e-9));

    // Both distances count from the edge's own line on the face's side: swapping the edges swaps the coordinates.
    const hf::FacePlace swapped = hf::placeOnFace(top, plane, alongY, 15, alongX, 10, "b1", "e2", "e1", "Hole f3");
    REQUIRE(swapped.site);
    CHECK(swapped.site->origin.Distance(gp_Pnt(15, 10, 10)) < 1e-9);

    // The same edge twice (parallel to itself) cannot fix a place.
    const hf::FacePlace parallel = hf::placeOnFace(top, plane, alongX, 10, alongX, 20, "b1", "e1", "e1", "Hole f3");
    CHECK_FALSE(parallel.site);
    REQUIRE(parallel.problem);
    CHECK(parallel.problem->code == std::string("reference_unsuitable"));
}

TEST_CASE("hole cancel: a cancel at any check ends the rebuild with cancelled, and the same model builds the document afterwards") {
    const Json doc = oneHole(counterbore(blind(holeStep("f4", at1(), "counterbore", 6), 7), 10, 3));
    Json msg{{"revision", 1}, {"document", doc}, {"purpose", "commit"}};
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);

    int total = 0;
    {
        model::Model m;
        const auto answer = m.sync(command, [&total] { return ++total, false; });
        REQUIRE(answer.message.steps.size() == 4);
        REQUIRE(answer.message.steps[3].state == "ok");
    }
    REQUIRE(total > 3);

    for (int stopAt = 1; stopAt <= total; ++stopAt) {
        INFO("cancelled at check " << stopAt << " of " << total);
        model::Model m;
        int calls = 0;
        try {
            (void)m.sync(command, [&calls, stopAt] { return ++calls == stopAt; });
            FAIL("check " << stopAt << " did not cancel the rebuild");
        } catch (const EngineError& e) {
            CHECK(e.code() == protocol::err::kCancelled);
        }
        protocol::ModelSyncCommand next = command;
        next.revision = 2;
        const auto answer = m.sync(next, [] { return false; });
        REQUIRE(answer.message.steps.size() == 4);
        CHECK(answer.message.steps[3].state == "ok");
        REQUIRE(answer.message.bodies.size() == 1);
        CHECK(answer.message.bodies[0].volume == doctest::Approx(kBox - cylinder(5, 3) - cylinder(3, 4)).epsilon(1e-9));
    }
}

TEST_CASE("hole ops: a drill point names the cone, its apex and its seam, and the tool is valid") {
    hf::Spec s;
    s.diameter = 6;
    s.depth = 4;
    s.tipAngle = 118.0;
    hf::Site site{"p1", gp_Pnt(0, 0, 10), gp_Dir(0, 0, -1), gp_Dir(1, 0, 0)};
    const hf::ToolBuild built = hf::buildTool(s, site, 0, "f9", "Hole f9");
    REQUIRE_MESSAGE(built.body, (built.problem ? built.problem->message : std::string("no problem given")));
    const kernel::ShapeFacts facts = kernel::inspectShape(built.body->shape);
    CHECK(facts.valid);
    CHECK(kernel::checkPlausible(facts, built.expect, "tool").empty());
    std::set<std::string> faces, edges, vertices;
    for (const model::Named& f : built.body->faces) faces.insert(f.name);
    for (const model::Named& e : built.body->edges) edges.insert(e.name);
    for (const model::Named& v : built.body->vertices) vertices.insert(v.name);
    CHECK(faces == std::set<std::string>{"f9:hole:p1:top", "f9:hole:p1:wall", "f9:hole:p1:tip"});
    CHECK(vertices.count("f9:hole:p1:apex") == 1);
    CHECK(edges.count("f9:hole:p1:tip:seam") == 1);
    CHECK(edges.count("f9:hole:p1:apexEdge") <= 1);
    CHECK(edges.count("f9:hole:p1:apex") == 0);
}

// The thread of a hole has the limit of a thread step: a tenth of the nominal diameter stays as the core. Only the thread changes between the
// answers, so this also checks that a cached hole is not taken for one whose pitch has grown.
TEST_CASE("hole: a thread whose pitch leaves no core is refused; with a smaller pitch the hole is there again") {
    Client c;
    const auto synced = [&](double pitch, bool withDiameter) {
        Json step = blind(holeStep("f4", at1(), "simple", 5), 8);
        step["thread"] = {{"standard", "ISO metric"}, {"size", "M6"}, {"pitch", mm(pitch)}, {"fit", "6H"}};
        if (withDiameter) step["thread"]["diameter"] = mm(6);
        return c.sync(oneHole(step));
    };
    const double volume = volumeOf(synced(1, true), "b1");
    const Reply r = synced(5.5, true);
    const Json& s = stepResult(r, "f4");
    INFO(s.dump());
    CHECK(s["state"] == "error");
    CHECK(s["problem"]["code"] == "thread_size_mismatch");
    CHECK(s["problem"]["refs"] == Json::array({"f4"}));
    CHECK(s["problem"]["values"]["allowed"].get<double>() == doctest::Approx(0.9 * 6.0 / (5.0 * std::sqrt(3.0) / 8.0)));
    CHECK(volumeOf(r, "b1") > volume + 1.0);
    const Reply again = synced(1, true);
    CHECK(stateOf(again, "f4") == "ok");
    CHECK(volumeOf(again, "b1") == doctest::Approx(volume));
    // A hole that stores no nominal diameter is measured by its own diameter as the minor one.
    CHECK(stateOf(synced(5.5, false), "f4") == "ok");
    CHECK(stateOf(synced(45, false), "f4") == "error");
    // A diameter of 0 is no thread.
    Json bad = blind(holeStep("f4", at1(), "simple", 5), 8);
    bad["thread"] = {{"standard", "ISO metric"}, {"size", "M6"}, {"pitch", mm(1)}, {"fit", "6H"}, {"diameter", mm(0)}};
    CHECK(c.sync(oneHole(bad)).header["code"] == "bad_document");
}

TEST_CASE("hole: a pattern of a hole follows when the thread of the hole is refused and when it fits again") {
    Client c;
    const auto synced = [&](double pitch) {
        Json step = blind(holeStep("f4", at1(), "simple", 5), 8);
        step["thread"] = {{"standard", "ISO metric"}, {"size", "M6"}, {"pitch", mm(pitch)}, {"fit", "6H"}, {"diameter", mm(6)}};
        Json row{{"id", "f5"}, {"type", "pattern"}, {"name", "f5"}, {"component", "root"}, {"source", "steps"}, {"objects", Json::array({"f4"})}, {"layout", "rectangular"},
                 {"direction1", {{"kind", "originAxis"}, {"axis", "x"}}}, {"count1", {{"value", 2}}}, {"distribution", "spacing"}, {"spacing1", mm(10)}, {"operation", "cut"}, {"body", "b1"}};
        return c.sync(topDocument({{30, 20}}, Json::array({step, row})));
    };
    const Reply good = synced(1);
    REQUIRE(stateOf(good, "f5") == "ok");
    const Reply refused = synced(5.5);
    CHECK(stateOf(refused, "f4") == "error");
    CHECK(stateOf(refused, "f5") == "error");
    CHECK(stepResult(refused, "f5")["problem"]["code"] == "upstream_failed");
    const Reply again = synced(1.25);
    CHECK(stateOf(again, "f4") == "ok");
    CHECK(stateOf(again, "f5") == "ok");
    CHECK(volumeOf(again, "b1") == doctest::Approx(volumeOf(good, "b1")));
    // A thread that fits stays out of the key of the body.
    CHECK(meshKeyOf(again, "b1") == meshKeyOf(good, "b1"));
}

// StepStatus.threads of a hole with a cosmetic thread: where the thread lies on the wall of each hole, from the
// mouth into the hole, for the view that draws it. The thread stays out of the mesh key, but a changed thread is reported at once (the
// step's cache compares it as a report-only input).
TEST_CASE("hole: a cosmetic thread is reported in StepStatus.threads, from the mouth; a changed thread is reported without a new mesh") {
    Client c;
    Json threaded = blind(holeStep("f4", at1(), "simple", 5), 8);
    threaded["thread"] = {{"standard", "ISO metric"}, {"size", "M6"}, {"pitch", mm(1)}, {"fit", "6H"}, {"length", mm(6)}};
    const Reply r = built(c, oneHole(threaded));
    const Json& s = stepResult(r, "f4");
    INFO(s.dump());
    REQUIRE(s["state"] == "ok");
    REQUIRE(s.contains("threads"));
    REQUIRE(s["threads"].size() == 1);
    const Json& g = s["threads"][0];
    CHECK(g["face"]["body"] == "b1");
    CHECK(g["face"]["face"] == "f4:hole:pc1:wall");
    CHECK(g["internal"] == true);
    CHECK(g["pitch"].get<double>() == doctest::Approx(1.0));
    CHECK(g["faceDiameter"].get<double>() == doctest::Approx(5.0).epsilon(1e-9));
    CHECK(g["length"].get<double>() == doctest::Approx(6.0).epsilon(1e-9));
    // From the mouth on the top (z = 10) down into the hole.
    CHECK(g["origin"]["x"].get<double>() == doctest::Approx(30.0));
    CHECK(g["origin"]["y"].get<double>() == doctest::Approx(20.0));
    CHECK(g["origin"]["z"].get<double>() == doctest::Approx(10.0));
    CHECK(g["direction"]["z"].get<double>() == doctest::Approx(-1.0));

    // A longer thread: reported at once, the mesh stays.
    Json longer = threaded;
    longer["thread"]["length"] = mm(7);
    const Reply r2 = built(c, oneHole(longer));
    CHECK(stepResult(r2, "f4")["threads"][0]["length"].get<double>() == doctest::Approx(7.0).epsilon(1e-9));
    CHECK(meshKeyOf(r2, "b1") == meshKeyOf(r, "b1"));
    // Over the whole wall when no length is given; a hole without a thread reports none.
    Json whole = threaded;
    whole["thread"].erase("length");
    CHECK(stepResult(built(c, oneHole(whole)), "f4")["threads"][0]["length"].get<double>() == doctest::Approx(8.0).epsilon(1e-9));
    CHECK_FALSE(stepResult(built(c, oneHole(blind(holeStep("f4", at1(), "simple", 5), 8))), "f4").contains("threads"));
}
