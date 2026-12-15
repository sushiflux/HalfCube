// The pattern step: its layouts without a document (features/pattern_ops.hpp: rectangular, circular and
// along a path, places left out, the distances, a path too short, the progression of sizes, distances and radii) and the whole step
// through a rebuild: new bodies, join, cut with the tool bodies of an earlier step, copies that grow or shrink and spiral, the names of
// the copies, the problems it reports by name, the documents it refuses, a cancel at any check and 20 random patterns.
#include "core/errors.hpp"
#include "features/naming_fixture.hpp"
#include "features/pattern_ops.hpp"
#include "features/slot_row_fixture.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"

#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <GC_MakeCircle.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <functional>
#include <numbers>
#include <random>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;
constexpr double kB1 = 60.0 * 40.0 * 10.0;  // boxDocument: b1 is 60 x 40 x 10 from the origin

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }
Json scalar(double v) { return Json{{"value", v}}; }
Json originAxis(const char* a) { return Json{{"kind", "originAxis"}, {"axis", a}}; }

// A pattern of the body b1 (or of what `source` names) along +x: count places, spacing apart.
Json pattern(const std::string& id, int count, double spacing, const std::string& operation, const std::string& body, const Json& objects = Json::array({"b1"}),
             const std::string& source = "bodies") {
    return {{"id", id},
            {"type", "pattern"},
            {"name", id},
            {"component", "root"},
            {"source", source},
            {"objects", objects},
            {"layout", "rectangular"},
            {"direction1", originAxis("x")},
            {"count1", scalar(count)},
            {"distribution", "spacing"},
            {"spacing1", mm(spacing)},
            {"operation", operation},
            {"body", body}};
}

Json circular(const std::string& id, int count, const std::string& distribution, double angle, const std::string& operation, const std::string& body) {
    Json s = pattern(id, count, 0, operation, body);
    s.erase("direction1");
    s["layout"] = "circular";
    s["axis"] = originAxis("z");
    s["distribution"] = distribution;
    s["spacing1"] = deg(angle);
    return s;
}

// A sketch with an open path of lines through fixed points (r1 ... rn), on the xy plane.
Json pathSketch(const std::vector<std::pair<double, double>>& pts) {
    Json s{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    for (std::size_t i = 0; i < pts.size(); ++i) {
        const std::string p = "r" + std::to_string(i + 1);
        s["points"].push_back(point(p, pts[i].first, pts[i].second));
        s["constraints"].push_back(constraint("kr" + std::to_string(i + 1), "fix", {p}));
        if (i > 0) s["lines"].push_back(line("s" + std::to_string(i), "r" + std::to_string(i), p));
    }
    return s;
}

Json alongPath(const std::string& id, const std::string& sketch, int segments, int count, const std::string& distribution, double value, const std::string& operation,
               const std::string& body) {
    Json s = pattern(id, count, 0, operation, body);
    s.erase("direction1");
    s["layout"] = "path";
    s["path"] = Json::array();
    for (int i = 1; i <= segments; ++i) s["path"].push_back({{"kind", "sketchCurve"}, {"sketch", sketch}, {"curve", "s" + std::to_string(i)}});
    s["distribution"] = distribution;
    s["spacing1"] = mm(value);
    return s;
}

Json bodies(std::initializer_list<const char*> ids, const std::string& by) {
    Json out = Json::array();
    for (const char* b : ids) out.push_back(body(b, by));
    return out;
}

void refused(const Json& doc, const std::string& text) {
    INFO(text);
    Client c;
    const Reply r = c.sync(doc);
    CHECK(r.header["type"] == "error");
    CHECK(r.header["code"] == "bad_document");
    CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
}

gp_Vec moveOf(const features::PatternSlot& s) { return s.trsf.TranslationPart(); }

// The centre of a body's bounding box (a box turned by multiples of 90 degrees keeps it at its centre of mass).
gp_Pnt boxCentreOf(const Reply& r, std::string_view body) {
    const Json& b = bodyResult(r, body)["bbox"];
    return gp_Pnt((b["min"]["x"].get<double>() + b["max"]["x"].get<double>()) / 2.0, (b["min"]["y"].get<double>() + b["max"]["y"].get<double>()) / 2.0,
                  (b["min"]["z"].get<double>() + b["max"]["z"].get<double>()) / 2.0);
}
double boxWidthOf(const Reply& r, std::string_view body, const char* axis) {
    const Json& b = bodyResult(r, body)["bbox"];
    return b["max"][axis].get<double>() - b["min"][axis].get<double>();
}

features::ChainCurve curve(const TopoDS_Edge& e, const std::string& name) {
    features::ChainCurve c;
    c.name = name;
    c.edge = e;
    return c;
}

} // namespace

// ---------------------------------------------------------------------------------------------- layouts without a document

TEST_CASE("pattern layout: places are named by their position, the source place and skipped places are left out, index1 runs fastest") {
    const auto slots = features::rectangularSlots(gp_Dir(1, 0, 0), 3, 20.0, gp_Dir(0, 1, 0), 2, 15.0, {{1, 1}});
    REQUIRE(slots.size() == 4);
    CHECK(slots[0].index1 == 1);
    CHECK(slots[0].index2 == 0);
    CHECK(slots[1].index1 == 2);
    CHECK(slots[2].index1 == 0);
    CHECK(slots[2].index2 == 1);
    CHECK(slots[3].index1 == 2);
    CHECK(slots[3].index2 == 1);
    CHECK(moveOf(slots[1]).X() == doctest::Approx(40.0));
    CHECK(moveOf(slots[3]).X() == doctest::Approx(40.0));
    CHECK(moveOf(slots[3]).Y() == doctest::Approx(15.0));
    // A negative distance runs against the direction.
    const auto back = features::rectangularSlots(gp_Dir(1, 0, 0), 2, -7.5, std::nullopt, 1, 0.0, {});
    REQUIRE(back.size() == 1);
    CHECK(moveOf(back[0]).X() == doctest::Approx(-7.5));

    CHECK(features::slotWord(3, 0) == "3");
    CHECK(features::slotWord(3, 1) == "3.1");
    CHECK(features::slotLabel(3, 0, false) == "place 3");
    CHECK(features::slotLabel(3, 0, true) == "place (3, 0)");
    CHECK(features::patternCopies(3, 2, 1) == 4);
}

TEST_CASE("pattern layout: spacing and extent; a full turn and a whole closed path go evenly around") {
    CHECK(features::patternStep("spacing", 12.0, 5, false) == 12.0);
    CHECK(features::patternStep("extent", 100.0, 5, false) == doctest::Approx(25.0));
    CHECK(features::patternStep("extent", 360.0, 6, true) == doctest::Approx(60.0));

    const auto around = features::circularSlots(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 6, 60.0, {{3, 0}});
    REQUIRE(around.size() == 4);
    // Place 2 turns (10, 0, 0) by 120 degrees.
    const gp_Pnt p = gp_Pnt(10, 0, 0).Transformed(around[1].trsf);
    CHECK(around[1].index1 == 2);
    CHECK(p.X() == doctest::Approx(10.0 * std::cos(2.0 * kPi / 3.0)));
    CHECK(p.Y() == doctest::Approx(10.0 * std::sin(2.0 * kPi / 3.0)));
    CHECK(around[2].index1 == 4);  // place 3 is left out
}

TEST_CASE("pattern layout with a progression: sizes and distances change evenly from place to place; rows repeat the series") {
    CHECK(features::progressionAt(100.0, 40.0, 0, 6) == 100.0);
    CHECK(features::progressionAt(100.0, 40.0, 5, 6) == doctest::Approx(40.0));
    CHECK(features::progressionAt(100.0, 40.0, 2, 6) == doctest::Approx(76.0));
    CHECK(features::progressionAt(26.0, 12.0, 0, 1) == 26.0);

    // Six places, the distances 26 ... 12 (26, 22.5, 19, 15.5, 12), the sizes 100 ... 40 %, about the centre (5, 5, 5); two rows 40 apart.
    features::PatternGrowth growth;
    growth.sizeStart = 100.0;
    growth.sizeEnd = 40.0;
    growth.centre = gp_Pnt(5, 5, 5);
    const auto slots = features::rectangularSlots(gp_Dir(1, 0, 0), 6, 26.0, gp_Dir(0, 1, 0), 2, 40.0, {}, growth, 12.0);
    REQUIRE(slots.size() == 11);
    const double along[] = {0.0, 26.0, 48.5, 67.5, 83.0, 95.0};
    for (const auto& s : slots) {
        INFO("place " << s.index1 << "." << s.index2);
        const gp_Pnt centre = growth.centre.Transformed(s.trsf);
        CHECK(centre.X() == doctest::Approx(5.0 + along[s.index1]));
        CHECK(centre.Y() == doctest::Approx(5.0 + 40.0 * static_cast<double>(s.index2)));
        CHECK(centre.Z() == doctest::Approx(5.0));
        CHECK(s.trsf.ScaleFactor() == doctest::Approx(features::progressionAt(100.0, 40.0, s.index1, 6) / 100.0));
    }
    // Two places: one distance, the start; without an end every distance is the start.
    const auto two = features::rectangularSlots(gp_Dir(1, 0, 0), 2, 26.0, std::nullopt, 1, 0.0, {}, {}, 12.0);
    REQUIRE(two.size() == 1);
    CHECK(moveOf(two[0]).X() == doctest::Approx(26.0));
    const auto plain = features::rectangularSlots(gp_Dir(1, 0, 0), 4, 26.0, std::nullopt, 1, 0.0, {});
    CHECK(moveOf(plain[2]).X() == 78.0);
    CHECK(plain[2].trsf.ScaleFactor() == 1.0);

    // The centre of mass of shapes together: two boxes 10 x 10 x 10 at x 0 and x 20 (a gap between them) have it at x 15.
    const TopoDS_Shape a = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 10)).Shape();
    const TopoDS_Shape b = BRepPrimAPI_MakeBox(gp_Pnt(20, 0, 0), gp_Pnt(30, 10, 10)).Shape();
    const gp_Pnt both = features::centreOfShapes({a, b});
    CHECK(both.X() == doctest::Approx(15.0));
    CHECK(both.Y() == doctest::Approx(5.0));
}

TEST_CASE("pattern layout with a spiral: each place moves straight away from the axis to its distance, then turns") {
    const gp_Ax1 z(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1));
    const gp_Pnt centre(50, 0, 7);
    features::PatternSpiral spiral;
    spiral.source = features::radialPlaceOf(z, centre);
    CHECK(spiral.source.distance == doctest::Approx(50.0));
    REQUIRE(spiral.source.outward);
    spiral.radiusStart = 50.0;
    spiral.radiusEnd = 30.0;
    features::PatternGrowth growth;
    growth.sizeEnd = 50.0;
    growth.centre = centre;
    const auto slots = features::circularSlots(z, 5, 90.0, {}, growth, spiral);
    REQUIRE(slots.size() == 4);
    for (const auto& s : slots) {
        INFO("place " << s.index1);
        const double i = static_cast<double>(s.index1);
        const double r = 50.0 - 20.0 * i / 4.0;
        const gp_Pnt c = centre.Transformed(s.trsf);
        CHECK(c.X() == doctest::Approx(r * std::cos(i * kPi / 2.0)).epsilon(1e-9));
        CHECK(c.Y() == doctest::Approx(r * std::sin(i * kPi / 2.0)).epsilon(1e-9));
        CHECK(c.Z() == doctest::Approx(7.0));
        CHECK(s.trsf.ScaleFactor() == doctest::Approx((100.0 - 50.0 * i / 4.0) / 100.0));
    }
    // A start of its own: place 0 (the source) stays where it is, the copies follow the series.
    spiral.radiusStart = 80.0;
    spiral.radiusEnd = 80.0;
    const gp_Pnt far = centre.Transformed(features::circularSlots(z, 4, 90.0, {}, {}, spiral)[0].trsf);
    CHECK(far.X() == doctest::Approx(0.0).epsilon(1e-9));
    CHECK(far.Y() == doctest::Approx(80.0));

    // A centre on the axis has no direction away from it: a distance it keeps (0) is fine, any other one is the caller's bug.
    features::PatternSpiral onAxis;
    onAxis.source = features::radialPlaceOf(z, gp_Pnt(0, 0, 12));
    CHECK_FALSE(onAxis.source.outward);
    CHECK_FALSE(onAxis.moves(4));
    CHECK(features::circularSlots(z, 4, 90.0, {}, {}, onAxis).size() == 3);
    onAxis.radiusEnd = 10.0;
    CHECK(onAxis.moves(4));
    CHECK_THROWS_AS(features::circularSlots(z, 4, 90.0, {}, {}, onAxis), EngineError);
}

TEST_CASE("pattern layout along a path: distances along the curves, from the end for a negative distance, turned with the path") {
    // An L: 100 along +x, then 50 along +y.
    const TopoDS_Edge a = BRepBuilderAPI_MakeEdge(gp_Pnt(0, 0, 0), gp_Pnt(100, 0, 0)).Edge();
    const TopoDS_Edge b = BRepBuilderAPI_MakeEdge(gp_Pnt(100, 0, 0), gp_Pnt(100, 50, 0)).Edge();
    const std::vector<features::ChainCurve> l{curve(a, "a"), curve(b, "b")};
    CHECK(features::chainLength(l) == doctest::Approx(150.0));

    const features::PathSlots same = features::pathSlots(l, false, 4, 50.0, false, {}, "Pattern f9", "f9");
    REQUIRE_FALSE(same.problem);
    REQUIRE(same.slots.size() == 3);
    CHECK(moveOf(same.slots[1]).X() == doctest::Approx(100.0));
    CHECK(moveOf(same.slots[2]).X() == doctest::Approx(100.0));
    CHECK(moveOf(same.slots[2]).Y() == doctest::Approx(50.0));

    // Turned with the path: at 125 the path runs along +y, so a copy is turned by 90 degrees about z there.
    const features::PathSlots turned = features::pathSlots(l, false, 2, 125.0, true, {}, "Pattern f9", "f9");
    REQUIRE(turned.slots.size() == 1);
    const gp_Pnt start = gp_Pnt(0, 0, 0).Transformed(turned.slots[0].trsf);
    const gp_Pnt ahead = gp_Pnt(1, 0, 0).Transformed(turned.slots[0].trsf);
    CHECK(start.X() == doctest::Approx(100.0));
    CHECK(start.Y() == doctest::Approx(25.0));
    CHECK(ahead.X() == doctest::Approx(100.0));
    CHECK(ahead.Y() == doctest::Approx(26.0));

    // From the end backward: place 1 is 50 back from (100, 50).
    const features::PathSlots back = features::pathSlots(l, false, 2, -50.0, false, {}, "Pattern f9", "f9");
    REQUIRE(back.slots.size() == 1);
    CHECK(moveOf(back.slots[0]).X() == doctest::Approx(0.0));
    CHECK(moveOf(back.slots[0]).Y() == doctest::Approx(-50.0));

    // Beyond the end: needed 160 on a path of 150.
    const features::PathSlots tooShort = features::pathSlots(l, false, 5, 40.0, false, {}, "Pattern f9", "f9");
    REQUIRE(tooShort.problem);
    CHECK(tooShort.problem->code == "pattern_path_too_short");
    CHECK(tooShort.problem->values->at("needed") == doctest::Approx(160.0));
    CHECK(tooShort.problem->values->at("length") == doctest::Approx(150.0));
    CHECK(tooShort.slots.empty());
}

TEST_CASE("pattern layout along a closed path: evenly around, turned with it; the last place may not reach the start again") {
    const TopoDS_Edge ring = BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 10.0)).Edge();
    const std::vector<features::ChainCurve> c{curve(ring, "c")};
    const double length = features::chainLength(c);
    CHECK(length == doctest::Approx(20.0 * kPi));
    const double step = features::patternStep("extent", length, 4, true);
    const features::PathSlots around = features::pathSlots(c, true, 4, step, true, {}, "Pattern f9", "f9");
    REQUIRE_FALSE(around.problem);
    REQUIRE(around.slots.size() == 3);
    // Turned with the circle, a copy of the point (10, 0) goes where a turn about the centre would take it.
    for (std::size_t i = 0; i < 3; ++i) {
        const gp_Pnt p = gp_Pnt(10, 0, 0).Transformed(around.slots[i].trsf);
        const double angle = static_cast<double>(i + 1) * kPi / 2.0;
        CHECK(p.X() == doctest::Approx(10.0 * std::cos(angle)).epsilon(1e-9));
        CHECK(p.Y() == doctest::Approx(10.0 * std::sin(angle)).epsilon(1e-9));
    }
    const features::PathSlots full = features::pathSlots(c, true, 2, length, false, {}, "Pattern f9", "f9");
    REQUIRE(full.problem);
    CHECK(full.problem->code == "pattern_path_too_short");
}

// ---------------------------------------------------------------------------------------------- the step in a rebuild

TEST_CASE("pattern: new bodies, one per copy, each the volume of the source, named <source name>@<step>.<place>") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    const Reply r = c.sync(boxDocument(Json::array({pattern("f3", 3, 70, "newBody", "b2")}), bodies({"b2", "b3"}, "f3")));
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(stateOf(r, "f3") == "ok");
    CHECK(volumeOf(r, "b2") == doctest::Approx(kB1).epsilon(1e-9));
    CHECK(volumeOf(r, "b3") == doctest::Approx(kB1).epsilon(1e-9));
    CHECK(faceNames(r, "b2").count("f2:end@f3.1") == 1);
    CHECK(faceNames(r, "b3").count("f2:end@f3.2") == 1);
    CHECK(edgeNames(r, "b3").count("f2:lateral:p2@f3.2") == 1);
    // The copy stands at its place: the face at the smallest x of copy 2 is at 140.
    const FacePlane left = facePlaneOf(r, "b3", "f2:side:l4@f3.2");
    CHECK(left.point.X() == doctest::Approx(140.0));
    CHECK(stepResult(r, "f3")["check"]["valid"] == true);
    CHECK(stepResult(r, "f3")["check"]["volume"].get<double>() == doctest::Approx(kB1));
    // The source stays as it was.
    CHECK(meshKeyOf(r, "b1") == meshKeyOf(plain, "b1"));
}

TEST_CASE("pattern: join in two directions fuses every copy into the body; a place left out is not copied") {
    Client c;
    Json p = pattern("f3", 3, 50, "join", "b1");
    p["direction2"] = originAxis("y");
    p["count2"] = scalar(2);
    p["spacing2"] = mm(30);
    const Reply r = c.sync(boxDocument(Json::array({p})));
    REQUIRE(stateOf(r, "f3") == "ok");
    // Six boxes 60 x 40, 50 and 30 apart, overlap into one block 160 x 70.
    CHECK(volumeOf(r, "b1") == doctest::Approx(160.0 * 70.0 * 10.0).epsilon(1e-9));
    CHECK(bodyResult(r, "b1")["featureId"] == "f3");

    // The far corner (2, 1) left out: an L-shaped notch of 50 x 30 is missing (160 x 70 - 50 x 30 that only it covered).
    p["skipped"] = Json::array({{{"index1", 2}, {"index2", 1}}});
    const Reply notch = c.sync(boxDocument(Json::array({p})));
    REQUIRE(stateOf(notch, "f3") == "ok");
    CHECK(volumeOf(notch, "b1") == doctest::Approx((160.0 * 70.0 - 50.0 * 30.0) * 10.0).epsilon(1e-9));
}

TEST_CASE("pattern: circular, evenly around a full turn, joined into one body") {
    Client c;
    // b1 (x 0..60, y 0..40) turned by 90, 180, 270 degrees about z: four boxes that meet along the axes.
    const Reply r = c.sync(boxDocument(Json::array({circular("f3", 4, "extent", 360, "join", "b1")})));
    REQUIRE(stateOf(r, "f3") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(4.0 * kB1).epsilon(1e-9));
    // As new bodies: three, the second at 180 degrees (its face at the smallest x of the source now at x = -60).
    const Reply apart = c.sync(boxDocument(Json::array({circular("f3", 4, "spacing", 90, "newBody", "b2")}), bodies({"b2", "b3", "b4"}, "f3")));
    REQUIRE(stateOf(apart, "f3") == "ok");
    CHECK(facePlaneOf(apart, "b3", "f2:side:l2@f3.2").point.X() == doctest::Approx(-60.0));
}

TEST_CASE("pattern with a progression in rows: copies shrink about the centre of the source, their distance changes evenly, rows repeat it") {
    Client c;
    // b1 (60 x 40 x 10, centre (30, 20, 5)); 3 places 70 then 50 apart, 100 -> 50 %; a second row 60 along y.
    Json p = pattern("f3", 3, 70, "newBody", "b2");
    p["spacingEnd"] = mm(50);
    p["sizeEnd"] = scalar(50);
    p["direction2"] = originAxis("y");
    p["count2"] = scalar(2);
    p["spacing2"] = mm(60);
    const Reply plain = c.sync(boxDocument());
    const Reply r = c.sync(boxDocument(Json::array({p}), bodies({"b2", "b3", "b4", "b5", "b6"}, "f3")));
    REQUIRE(stateOf(r, "f3") == "ok");
    // The copies in the order of the places: (1, 0) b2, (2, 0) b3, (0, 1) b4, (1, 1) b5, (2, 1) b6.
    const struct {
        const char* body;
        double size, x, y;
    } expect[] = {{"b2", 0.75, 100, 20}, {"b3", 0.5, 150, 20}, {"b4", 1.0, 30, 80}, {"b5", 0.75, 100, 80}, {"b6", 0.5, 150, 80}};
    for (const auto& e : expect) {
        INFO(e.body);
        CHECK(volumeOf(r, e.body) == doctest::Approx(kB1 * e.size * e.size * e.size).epsilon(1e-9));
        const gp_Pnt centre = boxCentreOf(r, e.body);
        CHECK(centre.X() == doctest::Approx(e.x));
        CHECK(centre.Y() == doctest::Approx(e.y));
        CHECK(centre.Z() == doctest::Approx(5.0));
        CHECK(boxWidthOf(r, e.body, "x") == doctest::Approx(60.0 * e.size));
        CHECK(boxWidthOf(r, e.body, "z") == doctest::Approx(10.0 * e.size));
    }
    CHECK(faceNames(r, "b3").count("f2:end@f3.2") == 1);
    // The step's check is the last copy's: the volume of the source times the cube of its size.
    CHECK(stepResult(r, "f3")["check"]["valid"] == true);
    CHECK(stepResult(r, "f3")["check"]["volume"].get<double>() == doctest::Approx(kB1 / 8.0));
    CHECK(meshKeyOf(r, "b1") == meshKeyOf(plain, "b1"));

    // Joined: 3 places 40 then 35 apart, 100 -> 80 %, so every copy reaches into the one before it.
    Json join = pattern("f3", 3, 40, "join", "b1");
    join["spacingEnd"] = mm(35);
    join["sizeStart"] = scalar(100);
    join["sizeEnd"] = scalar(80);
    const Reply joined = c.sync(boxDocument(Json::array({join})));
    REQUIRE(stateOf(joined, "f3") == "ok");
    CHECK(stepResult(joined, "f3")["check"]["valid"] == true);
    CHECK(volumeOf(joined, "b1") > kB1);
    // The far end of the last copy: its centre at 30 + 40 + 35 = 105, half its length 60 x 0.8 / 2 = 24.
    CHECK(bodyResult(joined, "b1")["bbox"]["max"]["x"].get<double>() == doctest::Approx(129.0));
}

TEST_CASE("pattern with a spiral: around an axis the copies move away from it or towards it and change their size") {
    Client c;
    // b1's centre (30, 20, 5) lies sqrt(1300) from the z axis. 3 places 90 degrees apart, the distance up to 80 mm, the size down to 50 %.
    const double r0 = std::sqrt(1300.0);
    Json p = circular("f3", 3, "spacing", 90, "newBody", "b2");
    p["radiusEnd"] = mm(80);
    p["sizeEnd"] = scalar(50);
    const Reply r = c.sync(boxDocument(Json::array({p}), bodies({"b2", "b3"}, "f3")));
    REQUIRE(stateOf(r, "f3") == "ok");
    const double ux = 30.0 / r0, uy = 20.0 / r0;
    // Copy 1: 58.03 mm from the axis, turned by 90 degrees (x, y) -> (-y, x); copy 2 at 80 mm turned by 180 degrees.
    const double r1 = (r0 + 80.0) / 2.0;
    CHECK(boxCentreOf(r, "b2").X() == doctest::Approx(-uy * r1));
    CHECK(boxCentreOf(r, "b2").Y() == doctest::Approx(ux * r1));
    CHECK(boxCentreOf(r, "b3").X() == doctest::Approx(-ux * 80.0));
    CHECK(boxCentreOf(r, "b3").Y() == doctest::Approx(-uy * 80.0));
    CHECK(volumeOf(r, "b2") == doctest::Approx(kB1 * 0.75 * 0.75 * 0.75).epsilon(1e-9));
    CHECK(volumeOf(r, "b3") == doctest::Approx(kB1 / 8.0).epsilon(1e-9));
    // Turned by 90 degrees, the copy's x extent is the source's y extent at 75 %.
    CHECK(boxWidthOf(r, "b2", "x") == doctest::Approx(30.0));

    // A start of its own: every copy 50 mm from the axis, the source stays at its own distance.
    Json ring = circular("f3", 4, "extent", 360, "newBody", "b2");
    ring["radiusStart"] = mm(50);
    const Reply rr = c.sync(boxDocument(Json::array({ring}), bodies({"b2", "b3", "b4"}, "f3")));
    REQUIRE(stateOf(rr, "f3") == "ok");
    for (const char* b : {"b2", "b3", "b4"}) {
        const gp_Pnt centre = boxCentreOf(rr, b);
        CHECK(std::hypot(centre.X(), centre.Y()) == doctest::Approx(50.0));
    }
    CHECK(boxCentreOf(rr, "b1").X() == doctest::Approx(30.0));

    // A disc on the axis: no direction to move it away, by name; a distance of 0, which it keeps, builds.
    const Json disc0 = sketchStep("f3", disc("1", 0, 0, 5));
    const Json cylinder = profileExtrude("f4", "f3", "c1", 10, "newBody", "b2");
    Json spiral = circular("f5", 3, "spacing", 90, "newBody", "b3");
    spiral["objects"] = Json::array({"b2"});
    spiral["radiusEnd"] = mm(30);
    const Reply onAxis = c.sync(boxDocument(Json::array({disc0, cylinder, spiral}), Json::array({body("b2", "f4"), body("b3", "f5"), body("b4", "f5")})));
    REQUIRE(stateOf(onAxis, "f4") == "ok");
    CHECK(problemOf(onAxis, "f5") == "pattern_centre_on_axis");
    CHECK(stepResult(onAxis, "f5")["problem"]["refs"] == Json::array({"f5"}));
    CHECK_FALSE(hasBody(onAxis, "b3"));
    spiral["radiusEnd"] = mm(0);
    spiral["sizeEnd"] = scalar(50);
    const Reply kept = c.sync(boxDocument(Json::array({disc0, cylinder, spiral}), Json::array({body("b2", "f4"), body("b3", "f5"), body("b4", "f5")})));
    REQUIRE(stateOf(kept, "f5") == "ok");
    CHECK(volumeOf(kept, "b4") == doctest::Approx(kPi * 25.0 * 10.0 / 8.0).epsilon(1e-6));
}

TEST_CASE("pattern along a sketch path: copies follow the path; turned with it on request; a path too short fails by name") {
    Client c;
    // The path: (0, -100) to (200, -100), then up to (200, 0).
    const Json path = sketchStep("f3", pathSketch({{0, -100}, {200, -100}, {200, 0}}));
    const auto doc = [&](const Json& p, const Json& extra = Json::array()) { return boxDocument(Json::array({path, p}), extra); };

    const Reply r = c.sync(doc(alongPath("f4", "f3", 2, 3, "spacing", 70, "newBody", "b2"), bodies({"b2", "b3"}, "f4")));
    REQUIRE(stateOf(r, "f4") == "ok");
    CHECK(facePlaneOf(r, "b3", "f2:side:l4@f4.2").point.X() == doctest::Approx(140.0));
    // Identical orientation: the face that looked to -y still does.
    CHECK(facePlaneOf(r, "b3", "f2:side:l1@f4.2").normal.Y() == doctest::Approx(-1.0));

    // At 250 the path runs along +y: turned with it, that face now looks to +x.
    Json turned = alongPath("f4", "f3", 2, 2, "spacing", 250, "newBody", "b2");
    turned["orientation"] = "path";
    const Reply t = c.sync(doc(turned, bodies({"b2"}, "f4")));
    REQUIRE(stateOf(t, "f4") == "ok");
    CHECK(facePlaneOf(t, "b2", "f2:side:l1@f4.1").normal.X() == doctest::Approx(1.0));
    CHECK(volumeOf(t, "b2") == doctest::Approx(kB1).epsilon(1e-9));

    // Extent: 3 places over the whole 300 mm of the path.
    const Reply extent = c.sync(doc(alongPath("f4", "f3", 2, 3, "extent", 300, "newBody", "b2"), bodies({"b2", "b3"}, "f4")));
    REQUIRE(stateOf(extent, "f4") == "ok");
    CHECK(facePlaneOf(extent, "b2", "f2:side:l4@f4.1").point.X() == doctest::Approx(150.0));

    const Reply tooShort = c.sync(doc(alongPath("f4", "f3", 2, 4, "spacing", 120, "newBody", "b2"), bodies({"b2", "b3", "b4"}, "f4")));
    CHECK(problemOf(tooShort, "f4") == "pattern_path_too_short");
    CHECK(stepResult(tooShort, "f4")["problem"]["values"]["needed"].get<double>() == doctest::Approx(360.0));
    CHECK(stepResult(tooShort, "f4")["problem"]["values"]["length"].get<double>() == doctest::Approx(300.0));
    CHECK_FALSE(hasBody(tooShort, "b2"));
}

TEST_CASE("pattern of a step: the tool body of a cut is copied and cut again; the walls carry the copies' names") {
    Client c;
    // A hole r 3 at (10, 10) cut through b1 (f3, f4), then the hole patterned along x, 20 apart, cut from b1.
    const Json hole = sketchStep("f3", disc("h", 10, 10, 3));
    Json cut = profileExtrude("f4", "f3", "ch", 10, "cut", "b1");
    const Json steps = Json::array({hole, cut, pattern("f5", 3, 20, "cut", "b1", Json::array({"f4"}), "steps")});
    const Reply r = c.sync(boxDocument(steps));
    REQUIRE(stateOf(r, "f4") == "ok");
    REQUIRE(stateOf(r, "f5") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kB1 - 3.0 * kPi * 9.0 * 10.0).epsilon(1e-9));
    const auto names = faceNames(r, "b1");
    CHECK(names.count("f4:side:ch@f5.1") == 1);
    CHECK(names.count("f4:side:ch@f5.2") == 1);

    // A sketch publishes no tool body: the step says so, naming it.
    const Reply sketch = c.sync(boxDocument(Json::array({hole, cut, pattern("f5", 3, 20, "cut", "b1", Json::array({"f3"}), "steps")})));
    CHECK(problemOf(sketch, "f5") == "reference_unsuitable");
    CHECK(stepResult(sketch, "f5")["problem"]["refs"] == Json::array({"f3"}));
}

TEST_CASE("pattern: problems by name; a join whose copy touches nothing names its place") {
    Client c;
    // Place (1, 0) overlaps b1, place (0, 1) at y 100..140 touches nothing.
    Json loose = pattern("f3", 2, 50, "join", "b1");
    loose["direction2"] = originAxis("y");
    loose["count2"] = scalar(2);
    loose["spacing2"] = mm(100);
    const Reply r = c.sync(boxDocument(Json::array({loose})));
    CHECK(problemOf(r, "f3") == "pattern_overlap_none");
    CHECK(stepResult(r, "f3")["problem"]["refs"] == Json::array({"0", "1"}));
    CHECK(stepResult(r, "f3")["problem"]["message"].get<std::string>().find("the copy of b1 at place (0, 1) touches neither body b1") != std::string::npos);
    CHECK(bodyResult(r, "b1")["featureId"] == "f2");

    // Two parallel directions.
    Json parallel = pattern("f3", 2, 50, "join", "b1");
    parallel["direction2"] = originAxis("x");
    parallel["count2"] = scalar(2);
    parallel["spacing2"] = mm(30);
    CHECK(problemOf(c.sync(boxDocument(Json::array({parallel}))), "f3") == "pattern_directions_parallel");

    // More than 1000 copies.
    const Reply many = c.sync(boxDocument(Json::array({pattern("f3", 1002, 1, "join", "b1")})));
    CHECK(problemOf(many, "f3") == "pattern_too_many");
    CHECK(stepResult(many, "f3")["problem"]["values"]["copies"].get<double>() == 1001.0);
    CHECK(stepResult(many, "f3")["problem"]["values"]["allowed"].get<double>() == 1000.0);
}

TEST_CASE("pattern and mirror: the copy limit counts the solids of what is copied, so a chain of patterns and mirrors stops at it by name") {
    Client c;
    // f3: 501 copies of b1 as new bodies b2 ... b502, 61 mm apart. Its tool bodies are those 501 solids. They lie clear of each other: a
    // step that copies all of them as one object into one new body (f4 below) fuses solids of it that touch or overlap, and 501 boxes
    // that overlap each other 60 deep would make that fuse the whole test.
    const Json many = pattern("f3", 502, 61, "newBody", "b2");
    Json listed = Json::array();
    for (int i = 2; i <= 502; ++i) listed.push_back(body("b" + std::to_string(i), "f3"));

    // A pattern of the step f3 with 3 places makes 2 x 501 solids: the document check counts only 2 copies of one object, the
    // build counts what the object holds and stops before any copy is made.
    const Reply over = c.sync(boxDocument(Json::array({many, pattern("f4", 3, 1, "cut", "b1", Json::array({"f3"}), "steps")}), listed));
    REQUIRE_MESSAGE(over.header["type"] == "modelResult", over.header.dump());
    REQUIRE(stateOf(over, "f3") == "ok");
    INFO("f4: " << stepResult(over, "f4").dump());
    CHECK(problemOf(over, "f4") == "pattern_too_many");
    CHECK(stepResult(over, "f4")["problem"]["values"]["copies"].get<double>() == 1002.0);
    CHECK(stepResult(over, "f4")["problem"]["values"]["allowed"].get<double>() == 1000.0);
    CHECK(stepResult(over, "f4")["problem"]["refs"] == Json::array({"f4"}));
    CHECK(volumeOf(over, "b1") == doctest::Approx(kB1).epsilon(1e-9));

    // Within the limit the same chain is built: one place of f3's 501 solids, one new body. A mirror of f3 and f4 together would
    // make 1002 images, past the limit, and says so the same way.
    Json chained = listed;
    chained.push_back(body("b600", "f4"));
    const Json mirrorBoth{{"id", "f5"},
                          {"type", "mirror"},
                          {"name", "f5"},
                          {"component", "root"},
                          {"source", "steps"},
                          {"objects", Json::array({"f3", "f4"})},
                          {"plane", {{"kind", "originPlane"}, {"plane", "yz"}}},
                          {"operation", "cut"},
                          {"body", "b1"}};
    const Reply chain = c.sync(boxDocument(Json::array({many, pattern("f4", 2, 1, "newBody", "b600", Json::array({"f3"}), "steps"), mirrorBoth}), chained));
    REQUIRE_MESSAGE(chain.header["type"] == "modelResult", chain.header.dump());
    INFO("f4: " << stepResult(chain, "f4").dump());
    CHECK(stateOf(chain, "f4") == "ok");
    INFO("f5: " << stepResult(chain, "f5").dump());
    CHECK(problemOf(chain, "f5") == "pattern_too_many");
    CHECK(stepResult(chain, "f5")["problem"]["values"]["copies"].get<double>() == 1002.0);
    CHECK(stepResult(chain, "f5")["problem"]["refs"] == Json::array({"f5"}));
    CHECK(volumeOf(chain, "b1") == doctest::Approx(kB1).epsilon(1e-9));
}

TEST_CASE("pattern: step ids hold none of . : @ #, so two steps never build the same copy name") {
    // Pattern "f3" at place (1, 1) and pattern "f3.1" at place 1 would both name their copies <name>@f3.1.1.
    for (const char* id : {"f3.1", "f3:x", "f3@1", "f3#1"}) {
        INFO(id);
        refused(boxDocument(Json::array({pattern(id, 2, 70, "join", "b1")})), std::string("has the id \"") + id + "\" with the character");
    }
    // A plain id is fine.
    Client c;
    CHECK(stateOf(c.sync(boxDocument(Json::array({pattern("f3", 2, 50, "join", "b1")}))), "f3") == "ok");
}

TEST_CASE("pattern: the cache keeps the step while nothing changed and rebuilds it when a place is left out") {
    Client c;
    const Json doc = boxDocument(Json::array({pattern("f3", 4, 50, "join", "b1")}));
    const Reply first = c.sync(doc);
    REQUIRE(stateOf(first, "f3") == "ok");
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f3").value("cached", false));
    CHECK(again.payload == first.payload);
    Json skip = doc;
    stepOf(skip, "f3")["skipped"] = Json::array({{{"index1", 3}}});
    const Reply shorter = c.sync(skip);
    CHECK_FALSE(stepResult(shorter, "f3").value("cached", false));
    CHECK(volumeOf(shorter, "b1") == doctest::Approx(160.0 * 40.0 * 10.0).epsilon(1e-9));
}

TEST_CASE("pattern: documents the engine refuses, each with the field and the reason") {
    const auto with = [](const std::function<void(Json&)>& change, const Json& extra = bodies({"b2", "b3"}, "f3")) {
        Json p = pattern("f3", 3, 70, "newBody", "b2");
        change(p);
        return boxDocument(Json::array({p}), extra);
    };
    refused(with([](Json& p) { p["count1"] = scalar(2.5); }), "count1 (f3) is 2.5; a pattern has a whole number of at least 2 places");
    refused(with([](Json& p) { p["count1"] = scalar(1); }), "count1 (f3) is 1;");
    refused(with([](Json& p) { p["spacing1"] = mm(0); }), "spacing1 (f3).value is 0;");
    refused(with([](Json& p) { p["spacing1"] = deg(10); }), "spacing1 (f3) needs the unit mm in a rectangular pattern");
    refused(with([](Json& p) { p["skipped"] = Json::array({{{"index1", 0}}}); }), "is the place of the source (0, 0), which is never left out");
    refused(with([](Json& p) { p["skipped"] = Json::array({{{"index1", 3}}}); }), "is the place (3, 0), which the pattern does not have (3 x 1 places)");
    refused(with([](Json& p) { p["skipped"] = Json::array({{{"index1", 1}}, {{"index1", 1}}}); }), "leaves out the place (1, 0) twice");
    refused(with([](Json& p) { p["direction2"] = originAxis("y"); }), "count2 (f3) is missing");
    refused(with([](Json& p) { p["axis"] = originAxis("z"); }), "axis (f3) is only allowed with a circular pattern");
    refused(with([](Json& p) { p["orientation"] = "path"; }), "orientation (f3) is only allowed with a path pattern");
    refused(with([](Json& p) { p["sizeEnd"] = scalar(0.5); }), "sizeEnd (f3) is 0.5; a size is at least 1 percent of the source");
    refused(with([](Json& p) { p["spacingEnd"] = mm(-20); }), "spacingEnd (f3).value is -20; the last distance is a finite number other than 0 with the sign of spacing1");
    refused(with([](Json& p) { p["spacingEnd"] = mm(20); p["distribution"] = "extent"; }), "spacingEnd (f3) is only allowed with the distribution spacing");
    refused(with([](Json& p) { p["radiusEnd"] = mm(20); }), "radiusEnd (f3) is only allowed with a circular pattern, not with a rectangular one");
    refused(boxDocument(Json::array({[] { Json s = circular("f3", 4, "spacing", 90, "join", "b1"); s["radiusStart"] = mm(-1); return s; }()})),
            "radiusStart (f3).value is -1; a distance from the axis is at least 0");
    refused(boxDocument(Json::array({[] { Json s = circular("f3", 4, "spacing", 90, "join", "b1"); s["spacingEnd"] = mm(10); return s; }()})),
            "spacingEnd (f3) is only allowed with a rectangular pattern, not with a circular one");
    refused(with([](Json&) {}, bodies({"b2"}, "f3")), "makes 2 new bodies, but the components list 1 bodies created by it (b2)");
    refused(boxDocument(Json::array({circular("f3", 4, "spacing", 120, "join", "b1")})), "the places reach 360 degrees around the axis");
    refused(boxDocument(Json::array({circular("f3", 4, "extent", 400, "join", "b1")})), "the places reach 400 degrees around the axis");
}

// ---------------------------------------------------------------------------------------------- cancel and fuzz

TEST_CASE("pattern cancel: a cancel at any check ends the rebuild with cancelled, and the same model builds the document afterwards") {
    // Rows that shrink and a spiral, both as new bodies, and the copies of a cut step's tool.
    Json rows = pattern("f3", 3, 70, "newBody", "b2");
    rows["sizeEnd"] = scalar(50);
    rows["spacingEnd"] = mm(50);
    Json spiral = circular("f4", 4, "extent", 360, "newBody", "b4");
    spiral["sizeEnd"] = scalar(80);
    spiral["radiusEnd"] = mm(30);
    const Json hole = sketchStep("f5", disc("h", 10, 10, 3));
    const Json doc = boxDocument(Json::array({rows, spiral, hole, profileExtrude("f6", "f5", "ch", 10, "cut", "b1"), pattern("f7", 3, 20, "cut", "b1", Json::array({"f6"}), "steps")}),
                                 Json::array({body("b2", "f3"), body("b3", "f3"), body("b4", "f4"), body("b5", "f4"), body("b6", "f4")}));
    Json msg{{"revision", 1}, {"document", doc}, {"purpose", "commit"}};
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);

    int total = 0;
    {
        model::Model m;
        const auto answer = m.sync(command, [&total] { return ++total, false; });
        REQUIRE(answer.message.steps.size() == 7);
        for (const auto& s : answer.message.steps) REQUIRE_MESSAGE(s.state == "ok", s.featureId);
    }
    REQUIRE(total > 7);

    // Every check of the first steps, then an even stride that still lands in every step, keeps the run short.
    const int stride = std::max(1, total / 250);
    for (int stopAt = 1; stopAt <= total; stopAt += (stopAt < 200 ? 1 : stride)) {
        INFO("cancelled at check " << stopAt << " of " << total);
        model::Model m;
        int calls = 0;
        try {
            (void)m.sync(command, [&calls, stopAt] { return ++calls == stopAt; });
            FAIL("check " << stopAt << " did not cancel the rebuild");
        } catch (const EngineError& e) {
            CHECK(e.code() == protocol::err::kCancelled);
        }
        // Nothing half-done is left in the model: the same document builds.
        protocol::ModelSyncCommand next = command;
        next.revision = 2;
        const auto answer = m.sync(next, [] { return false; });
        REQUIRE(answer.message.steps.size() == 7);
        for (const auto& s : answer.message.steps) CHECK(s.state == "ok");
    }
}

TEST_CASE("pattern fuzz: 20 random patterns with a progression give copies of the right volumes or a clean problem, never a crash") {
    // A fixed seed, so a failure is the same every run. Rows or around the z axis, 2 to 5 places, random sizes at the start and the end,
    // random distances (rows: start and end; around: a start and an end radius, either absent), new bodies or a join into b1.
    std::mt19937 rng(20261203u);
    const auto uniform = [&](double lo, double hi) { return std::uniform_real_distribution<double>(lo, hi)(rng); };
    const auto pick = [&](int lo, int hi) { return std::uniform_int_distribution<int>(lo, hi)(rng); };

    Client c;
    int built = 0, refusedByName = 0;
    for (int round = 0; round < 20; ++round) {
        const int count = pick(2, 5);
        const bool around = pick(0, 1) == 1;
        const bool joins = pick(0, 1) == 1;
        Json p = around ? circular("f3", count, "extent", 360, joins ? "join" : "newBody", joins ? "b1" : "b2")
                        : pattern("f3", count, std::round(uniform(20, 90)), joins ? "join" : "newBody", joins ? "b1" : "b2");
        const double sizeStart = std::round(uniform(1, 200)), sizeEnd = std::round(uniform(1, 200));
        if (pick(0, 3) > 0) p["sizeStart"] = scalar(sizeStart);
        if (pick(0, 3) > 0) p["sizeEnd"] = scalar(sizeEnd);
        if (around) {
            if (pick(0, 1) == 1) p["radiusStart"] = mm(std::round(uniform(0, 120)));
            if (pick(0, 1) == 1) p["radiusEnd"] = mm(std::round(uniform(0, 120)));
        } else if (pick(0, 1) == 1) {
            p["spacingEnd"] = mm(std::round(uniform(5, 90)));
        }
        Json made = Json::array();
        for (int i = 2; i <= count; ++i) made.push_back(body("b" + std::to_string(i), "f3"));
        INFO("round " << round << ": " << p.dump());
        const Reply r = c.sync(boxDocument(Json::array({p}), joins ? Json::array() : made));
        REQUIRE(r.header["type"] == "modelResult");
        const Json& s = stepResult(r, "f3");
        INFO("step: " << s.dump());
        const double start = p.contains("sizeStart") ? sizeStart : 100.0, end = p.contains("sizeEnd") ? sizeEnd : 100.0;
        if (s["state"] == "ok") {
            REQUIRE(s.contains("check"));
            CHECK(s["check"]["valid"] == true);
            if (!joins)
                for (int i = 1; i < count; ++i) {
                    const double f = features::progressionAt(start, end, i, count) / 100.0;
                    CHECK(volumeOf(r, "b" + std::to_string(i + 1)) == doctest::Approx(kB1 * f * f * f).epsilon(1e-6));
                }
            else
                CHECK(volumeOf(r, "b1") > kB1 * (1.0 + 1e-9));
            ++built;
        } else {
            // Only a join can fail: a copy touches nothing, or lies inside what is there and adds nothing.
            REQUIRE(joins);
            REQUIRE(s.contains("problem"));
            const std::string code = s["problem"]["code"].get<std::string>();
            CHECK((code == "pattern_overlap_none" || code == "join_adds_nothing"));
            CHECK(volumeOf(r, "b1") == doctest::Approx(kB1).epsilon(1e-9));
            ++refusedByName;
        }
    }
    INFO(built << " built, " << refusedByName << " refused by name");
    CHECK(built > 0);
}

// StepStatus.sourceRadius: a circular pattern reports how far the centre of what it copies lies
// from its axis, with and without a radius of its own, so the dialog can show what an empty "Radius Start" means. Other layouts and a failed
// step report nothing.
TEST_CASE("pattern: a circular pattern reports the distance of the sources' centre from its axis in StepStatus.sourceRadius") {
    Client c;
    // b1's centre (30, 20, 5) lies sqrt(1300) from the z axis.
    const double r0 = std::sqrt(1300.0);
    const Reply plain = c.sync(boxDocument(Json::array({circular("f3", 4, "extent", 360, "join", "b1")})));
    REQUIRE(stateOf(plain, "f3") == "ok");
    CHECK(stepResult(plain, "f3")["sourceRadius"].get<double>() == doctest::Approx(r0).epsilon(1e-9));
    // With radiusEnd: still the distance of the sources, not the radius asked for.
    Json spiral = circular("f3", 3, "spacing", 90, "newBody", "b2");
    spiral["radiusEnd"] = mm(80);
    const Reply moved = c.sync(boxDocument(Json::array({spiral}), bodies({"b2", "b3"}, "f3")));
    REQUIRE(stateOf(moved, "f3") == "ok");
    CHECK(stepResult(moved, "f3")["sourceRadius"].get<double>() == doctest::Approx(r0).epsilon(1e-9));
    // From the cache: the same.
    const Reply cached = c.sync(boxDocument(Json::array({spiral}), bodies({"b2", "b3"}, "f3")));
    CHECK(stepResult(cached, "f3").value("cached", false));
    CHECK(stepResult(cached, "f3")["sourceRadius"].get<double>() == doctest::Approx(r0).epsilon(1e-9));
    // A rectangular pattern: none.
    const Reply rows = c.sync(boxDocument(Json::array({pattern("f3", 2, 70, "newBody", "b2")}), bodies({"b2"}, "f3")));
    REQUIRE(stateOf(rows, "f3") == "ok");
    CHECK_FALSE(stepResult(rows, "f3").contains("sourceRadius"));
}

// A pattern of a pattern step whose copies overlap (spacing 14 for slots 16 long): each copy of that step is one tool of solids that
// overlap each other, which the kernel does not intersect with each other, so the step failed with result_invalid
// (BRepCheck_IntersectingWires). Now each copy is cut as the union of its solids. The slot and the row copied 10 below lie apart from the
// originals, so they remove exactly as much again. Spacing 16.5 (slots apart) built before and still does.
TEST_CASE("pattern of a pattern step whose copies overlap: each copy is cut as the union of its solids") {
    Client c;
    for (const double spacing : {14.0, 16.5}) {
        INFO("spacing " << spacing);
        const Reply row = c.sync(slots::slotRowDocument(spacing));
        REQUIRE(stateOf(row, "f5") == "ok");
        const double removed = slots::kPlate - volumeOf(row, "b1");
        const Reply r = c.sync(slots::slotRowDocument(spacing, Json::array({slots::patternOfSteps("f6", Json::array({"f4", "f5"}), "y", 2, -10.0)})));
        INFO(r.header.dump().substr(0, 2000));
        REQUIRE(stateOf(r, "f6") == "ok");
        CHECK(volumeOf(r, "b1") == doctest::Approx(slots::kPlate - 2.0 * removed).epsilon(1e-9));
        // Only the row as the object: its copy alone, the same overlapping solids.
        const Reply only = c.sync(slots::slotRowDocument(spacing, Json::array({slots::patternOfSteps("f6", Json::array({"f5"}), "y", 2, -10.0)})));
        INFO(only.header.dump().substr(0, 2000));
        CHECK(stateOf(only, "f6") == "ok");
        CHECK(volumeOf(only, "b1") < volumeOf(row, "b1"));
    }
}

// The row of a pattern step copied once more into a new body (place 1 of 2, 10 below). The copy is one body of the row's 3 solids; with
// spacing 14 neighbours overlap and are fused into one solid of volume 3 slots - 2 lenses, its names from the fuse's history. With
// spacing 16.5 they lie apart and the body stays exactly as before: 3 solids, the sum, the 18 names of the copy.
TEST_CASE("pattern of a pattern step into a new body: overlapping solids of a copy are fused, solids apart stay as they were") {
    Client c;
    Json copy = slots::patternOfSteps("f6", Json::array({"f5"}), "y", 2, -10.0);
    copy["operation"] = "newBody";
    copy["body"] = "b2";
    const Json steps = Json::array({copy});
    const Reply r = c.sync(slots::slotRowDocument(14.0, steps, bodies({"b2"}, "f6")));
    INFO(r.header.dump().substr(0, 2000));
    REQUIRE(stateOf(r, "f6") == "ok");
    CHECK(volumeOf(r, "b2") == doctest::Approx(3.0 * slots::kSlot - 2.0 * slots::kLens14).epsilon(1e-9));
    CHECK(stepResult(r, "f6")["check"]["solids"] == 1);
    const auto faces = faceNames(r, "b2");
    CHECK(faces.size() == 22);
    CHECK(faces.count("f4:side:ls1@f5.2@f6.1") == 1);
    CHECK(faces.count("f4:side:as1@f5.1@f6.1#1") == 1);
    CHECK(faces.count("f4:side:as1@f5.1@f6.1#2") == 1);

    const Reply apart = c.sync(slots::slotRowDocument(16.5, steps, bodies({"b2"}, "f6")));
    INFO(apart.header.dump().substr(0, 2000));
    REQUIRE(stateOf(apart, "f6") == "ok");
    CHECK(volumeOf(apart, "b2") == doctest::Approx(3.0 * slots::kSlot).epsilon(1e-9));
    CHECK(stepResult(apart, "f6")["check"]["solids"] == 3);
    CHECK(faceNames(apart, "b2") == slots::rowCopyFaces("f6.1"));
}

// Copies of one step that meet only along an edge or share whole faces, copied together into a new body. The square corner f4 (10 x 10,
// cut 10 deep) patterned 2 x 2 at 10 apart (f5) gives the copies (1, 0), (0, 1) and (1, 1); f6 copies those as one object 20 up into the
// new body b2. Leaving out (1, 1), the two copies touch along one vertical edge only: nothing is held twice, so b2 stays exactly as it
// was, 2 solids with their own names. With (1, 1) every copy shares a face with a neighbour: one solid, the L of 3 squares, 3000 mm^3,
// 3 top and 3 bottom faces (faces of different copies on one plane stay apart) and 8 walls round the L.
TEST_CASE("pattern of a pattern step into a new body: copies that touch along an edge stay apart, copies that share faces become one solid") {
    Client c;
    // The square 10 x 10 at the corner of the box, every point fixed (ids of its own: a document uses each id once).
    Json square{{"points", Json::array({point("q1", 0, 0), point("q2", 10, 0), point("q3", 10, 10), point("q4", 0, 10)})},
                {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
                {"circles", Json::array()},
                {"constraints", Json::array()}};
    int k = 0;
    for (const char* q : {"q1", "q2", "q3", "q4"}) square["constraints"].push_back(constraint("kq" + std::to_string(++k), "fix", {q}));
    const auto doc = [&square](bool skipCorner) {
        Json grid = pattern("f5", 2, 10, "cut", "b1", Json::array({"f4"}), "steps");
        grid["direction2"] = originAxis("y");
        grid["count2"] = scalar(2);
        grid["spacing2"] = mm(10);
        if (skipCorner) grid["skipped"] = Json::array({{{"index1", 1}, {"index2", 1}}});
        Json up = pattern("f6", 2, 20, "newBody", "b2", Json::array({"f5"}), "steps");
        up["direction1"] = originAxis("z");
        return boxDocument(Json::array({sketchStep("f3", square), profileExtrude("f4", "f3", "m1,m2,m3,m4", 10, "cut", "b1"), grid, up}), bodies({"b2"}, "f6"));
    };
    const Reply edge = c.sync(doc(true));
    INFO(edge.header.dump().substr(0, 2000));
    REQUIRE(stateOf(edge, "f6") == "ok");
    CHECK(volumeOf(edge, "b2") == doctest::Approx(2000.0).epsilon(1e-9));
    CHECK(stepResult(edge, "f6")["check"]["solids"] == 2);
    std::set<std::string> copied;
    for (const char* place : {"1", "0.1"})
        for (const char* face : {"f4:start", "f4:end", "f4:side:m1", "f4:side:m2", "f4:side:m3", "f4:side:m4"}) copied.insert(std::string(face) + "@f5." + place + "@f6.1");
    CHECK(faceNames(edge, "b2") == copied);
    const auto edgeEdges = edgeNames(edge, "b2");
    CHECK(std::none_of(edgeEdges.begin(), edgeEdges.end(), [](const std::string& e) { return e.rfind("f6:", 0) == 0; }));

    const Reply faces = c.sync(doc(false));
    INFO(faces.header.dump().substr(0, 2000));
    REQUIRE(stateOf(faces, "f6") == "ok");
    CHECK(volumeOf(faces, "b2") == doctest::Approx(3000.0).epsilon(1e-9));
    CHECK(stepResult(faces, "f6")["check"]["solids"] == 1);
    CHECK(faceNames(faces, "b2").size() == 14);
}
