// The chamfer step through a whole rebuild, as a client sends it. The expectations are the cases below
// (C1 to C6, a box 60 x 40 x 10) as formulas: the volume a chamfer cuts off is the triangle between
// its two legs swept along the edge, so every case here is exact to the relative 1e-9 of the volume check, not a "plausible" number.
//
//   C1  equal distance on a vertical edge              d^2 / 2 * 10 off
//   C2  two distances (2 on the x = 60 face, 4)        2 * 4 / 2 * 10 off; the side of the first distance decided by the face names, flip swaps
//   C3  distance 3 and angle 30 degrees                3 * (3 tan 30) / 2 * 10 off
//   C4  three chamfers at one corner                   the union of the three cuts, and a corner face that cuts d^3 / 12 more
//   C5  distance 45 (larger than the box)              chamfer_failed naming the set and the distance, the body stays as it was
//   C6  one edge of a slot                             the kernel chamfers the whole smooth chain of four edges
// and what the step does on top of the kernel: several sets, a chain that two sets reach (chamfer_chain_shared), a concave edge (material
// is added), the structural refusals of the document check, the step key (an unchanged step is taken from the cache).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;
constexpr double kBox = 60.0 * 40.0 * 10.0;
// Plane faces: the volume is exact. Round faces (arcs, cones): the volume comes from an integration, a few digits less.
constexpr double kTight = 1e-9;
constexpr double kRound = 1e-7;

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }

Json edgeRef(const std::string& name, const std::string& body = "b1") { return Json{{"body", body}, {"edge", name}}; }

Json edgeRefs(const std::vector<std::string>& names) {
    Json edges = Json::array();
    for (const std::string& n : names) edges.push_back(edgeRef(n));
    return edges;
}

// One set: the kind and its numbers (distance2 and angle only where the kind has them).
Json chamferSet(const std::vector<std::string>& edges, const std::string& kind, double distance, double second = 0.0, bool flip = false) {
    Json set{{"edges", edgeRefs(edges)}, {"kind", kind}, {"distance", mm(distance)}};
    if (kind == "twoDistances") set["distance2"] = mm(second);
    if (kind == "distanceAngle") set["angle"] = deg(second);
    if (flip) set["flip"] = true;
    return set;
}

Json chamferStep(const std::string& id, const std::vector<Json>& sets) {
    return Json{{"id", id}, {"type", "chamfer"}, {"name", id}, {"component", "root"}, {"sets", Json(sets)}};
}

// A slot (two lines l1 bottom and l2 top, two half circles a1 right and a2 left, centres +-a/2, radius r), extruded by 10 into body b1.
Json slotSketch(double a, double r) {
    Json s{{"points", Json::array({point("c1", -a / 2, 0), point("c2", a / 2, 0), point("s1", -a / 2, -r), point("s2", a / 2, -r), point("e2", a / 2, r), point("e1", -a / 2, r)})},
           {"lines", Json::array({line("l1", "s1", "s2"), line("l2", "e2", "e1")})},
           {"circles", Json::array()},
           {"arcs", Json::array({Json{{"id", "a1"}, {"center", "c2"}, {"start", "s2"}, {"end", "e2"}, {"construction", false}},
                                 Json{{"id", "a2"}, {"center", "c1"}, {"start", "e1"}, {"end", "s1"}, {"construction", false}}})},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"c1", "c2", "s1", "s2", "e2", "e1"}) s["constraints"].push_back(constraint("kk" + std::to_string(++k), "fix", {p}));
    return s;
}

Json slotDocument(double a, double r, const Json& steps) {
    Json timeline = Json::array({sketchStep("f1", slotSketch(a, r)), profileExtrude("f2", "f1", "a1,a2,l1,l2", 10, "newBody", "b1")});
    for (const Json& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

double slotVolume(double a, double r) { return (2.0 * a * r + kPi * r * r) * 10.0; }

// What the kernel cuts off the whole top rim of a slot with an equal chamfer d: the two straight edges, and the two half circles as
// one full circle whose triangle section lies d/3 inside the rim (Pappus).
double slotRimCut(double a, double r, double d) { return 2.0 * a * d * d / 2.0 + 2.0 * kPi * (r - d / 3.0) * d * d / 2.0; }

// A sketch on a vertical face of b1: +Z up, since the default +Y would lie across such a face.
Json wallSketch(const std::string& id, const std::string& face) {
    Json s = faceSketchStep(id, "b1", face, disc("1", 0, 0, 1));
    s["plane"]["up"] = Json{{"x", 0.0}, {"y", 0.0}, {"z", 1.0}};
    return s;
}

// The outward normal of a face of the answer.
gp_Dir normalOf(const Reply& r, const std::string& face) { return facePlaneOf(r, "b1", face).normal; }

void checkNormal(const gp_Dir& n, double x, double y, double z) {
    const double length = std::sqrt(x * x + y * y + z * z);
    CHECK(n.X() == doctest::Approx(x / length).epsilon(1e-9));
    CHECK(n.Y() == doctest::Approx(y / length).epsilon(1e-9));
    CHECK(n.Z() == doctest::Approx(z / length).epsilon(1e-9));
}

std::set<std::string> withPrefix(const std::set<std::string>& names, const std::string& prefix) {
    std::set<std::string> out;
    for (const auto& n : names)
        if (n.starts_with(prefix)) out.insert(n);
    return out;
}

} // namespace

// ------------------------------------------------------------------------------------------------ C1 to C5 on the box

TEST_CASE("chamfer: an equal distance on a vertical edge cuts d^2/2 along its height (C1)") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p3"}, "equal", 3)})})));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - 3.0 * 3.0 / 2.0 * 10.0).epsilon(kTight));
    const auto faces = faceNames(r, "b1");
    // The six faces of the box stay, one chamfer face comes, named after its edge.
    CHECK(faces.size() == 7);
    CHECK(faces.count("f3:chamfer:f2:lateral:p3") == 1);
    for (const char* kept : {"f2:start", "f2:end", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"}) CHECK(faces.count(kept) == 1);
    CHECK(withPrefix(faces, "f3:face").empty());
    // The body keeps its id, the chamfer face stands at 45 degrees between the two walls.
    CHECK(hasBody(r, "b1"));
    checkNormal(normalOf(r, "f3:chamfer:f2:lateral:p3"), 1, 1, 0);
    CHECK(stepResult(r, "f3").contains("check"));
}

TEST_CASE("chamfer: two distances: the first on the face whose name sorts first, flip swaps the sides (C2)") {
    Client c;
    // The edge p3 lies between f2:side:l2 (the plane x = 60) and f2:side:l3 (the plane y = 40); l2 sorts first.
    const Reply plain = c.sync(boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p3"}, "twoDistances", 2, 4)})})));
    REQUIRE_MESSAGE(stateOf(plain, "f3") == "ok", stepResult(plain, "f3").dump());
    CHECK(volumeOf(plain, "b1") == doctest::Approx(kBox - 2.0 * 4.0 / 2.0 * 10.0).epsilon(kTight));
    // 2 mm along the wall x = 60 and 4 mm along y = 40: the cut runs from (60, 38) to (56, 40), its normal is (2, 4).
    checkNormal(normalOf(plain, "f3:chamfer:f2:lateral:p3"), 2, 4, 0);

    const Reply flipped = c.sync(boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p3"}, "twoDistances", 2, 4, true)})})));
    REQUIRE_MESSAGE(stateOf(flipped, "f3") == "ok", stepResult(flipped, "f3").dump());
    CHECK(volumeOf(flipped, "b1") == doctest::Approx(kBox - 2.0 * 4.0 / 2.0 * 10.0).epsilon(kTight));
    checkNormal(normalOf(flipped, "f3:chamfer:f2:lateral:p3"), 4, 2, 0);
}

TEST_CASE("chamfer: a distance and an angle cut d * d tan(angle) / 2 (C3)") {
    Client c;
    const double d = 3, angle = 30;
    const double leg = d * std::tan(angle * kPi / 180.0);
    const Reply r = c.sync(boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p3"}, "distanceAngle", d, angle)})})));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - d * leg / 2.0 * 10.0).epsilon(kTight));
    // d on the wall x = 60 (from (60, 37)), the chamfer face at 30 degrees to it, so it ends leg = d tan 30 along the wall y = 40 (at (58.27, 40)).
    checkNormal(normalOf(r, "f3:chamfer:f2:lateral:p3"), d, leg, 0);

    const Reply flipped = c.sync(boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p3"}, "distanceAngle", d, angle, true)})})));
    REQUIRE_MESSAGE(stateOf(flipped, "f3") == "ok", stepResult(flipped, "f3").dump());
    // Flipped: d on the wall y = 40 (from (57, 40)) and the leg on x = 60 (to (60, 38.27)).
    CHECK(volumeOf(flipped, "b1") == doctest::Approx(kBox - d * leg / 2.0 * 10.0).epsilon(kTight));
    checkNormal(normalOf(flipped, "f3:chamfer:f2:lateral:p3"), leg, d, 0);
}

TEST_CASE("chamfer: three chamfers at one corner make a corner face that cuts d^3/12 more than the union of the cuts (C4)") {
    Client c;
    const double d = 2;
    const Reply r = c.sync(boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:end:l2", "f2:end:l3", "f2:lateral:p3"}, "equal", d)})})));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    const double union3 = d * d / 2.0 * (60.0 + 40.0 + 10.0 - 3.0 * d) + 0.75 * d * d * d;
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - union3 - d * d * d / 12.0).epsilon(kTight));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.size() == 6 + 3 + 1);
    CHECK(withPrefix(faces, "f3:corner:").size() == 1);
    for (const char* edge : {"f2:end:l2", "f2:end:l3", "f2:lateral:p3"}) CHECK(faces.count(std::string("f3:chamfer:") + edge) == 1);
    CHECK(withPrefix(faces, "f3:face").empty());
}

TEST_CASE("chamfer: a distance larger than the box is chamfer_failed naming the set and the distance, and the body stays as it was (C5)") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p1"}, "equal", 2), chamferSet({"f2:lateral:p3"}, "equal", 45)})})));
    REQUIRE(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "chamfer_failed");
    const Json& problem = stepResult(r, "f3")["problem"];
    INFO(problem.dump());
    CHECK(problem["refs"] == Json::array({"f3"}));
    CHECK(problem["values"]["distance"] == 45);
    // The second set is the one that fails alone, the first builds.
    CHECK(problem["values"]["set"] == 2);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox).epsilon(kTight));
}

TEST_CASE("chamfer: every edge of the box with the distance 1 makes 12 chamfer faces and 8 corner faces") {
    Client c;
    std::vector<std::string> edges;
    for (const char* l : {"l1", "l2", "l3", "l4"}) {
        edges.push_back(std::string("f2:end:") + l);
        edges.push_back(std::string("f2:start:") + l);
    }
    for (const char* p : {"p1", "p2", "p3", "p4"}) edges.push_back(std::string("f2:lateral:") + p);
    const Reply r = c.sync(boxDocument(Json::array({chamferStep("f3", {chamferSet(edges, "equal", 1)})})));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    const auto faces = faceNames(r, "b1");
    CHECK(faces.size() == 6 + 12 + 8);
    CHECK(withPrefix(faces, "f3:corner:").size() == 8);
    CHECK(withPrefix(faces, "f3:chamfer:").size() == 12);
    // Less than the box by the twelve strips (d^2/2 times the edge lengths), and not by more.
    const double strips = 0.5 * (4 * 60.0 + 4 * 40.0 + 4 * 10.0);
    CHECK(volumeOf(r, "b1") < kBox);
    CHECK(volumeOf(r, "b1") > kBox - strips);
}

// ------------------------------------------------------------------------------------------------ chains (C6)

TEST_CASE("chamfer: one edge of a slot chamfers the whole smooth chain of four edges, each face named after its own edge (C6)") {
    Client c;
    const double a = 30, r = 8, d = 2;
    const Reply made = c.sync(slotDocument(a, r, Json::array({chamferStep("f3", {chamferSet({"f2:end:l1"}, "equal", d)})})));
    REQUIRE_MESSAGE(stateOf(made, "f3") == "ok", stepResult(made, "f3").dump());
    CHECK(volumeOf(made, "b1") == doctest::Approx(slotVolume(a, r) - slotRimCut(a, r, d)).epsilon(kRound));
    const auto faces = faceNames(made, "b1");
    // Only l1 was named; the chain brought l2, a1 and a2, and their chamfer faces carry their own names.
    for (const char* edge : {"f2:end:l1", "f2:end:l2", "f2:end:a1", "f2:end:a2"}) CHECK(faces.count(std::string("f3:chamfer:") + edge) == 1);
    CHECK(withPrefix(faces, "f3:chamfer:").size() == 4);
    CHECK(withPrefix(faces, "f3:face").empty());

    // The same with the edges named once each: the same body, the chain is not chamfered twice.
    const Reply named = c.sync(slotDocument(a, r, Json::array({chamferStep("f3", {chamferSet({"f2:end:l1", "f2:end:a1", "f2:end:l2", "f2:end:a2"}, "equal", d)})})));
    REQUIRE_MESSAGE(stateOf(named, "f3") == "ok", stepResult(named, "f3").dump());
    CHECK(volumeOf(named, "b1") == doctest::Approx(volumeOf(made, "b1")).epsilon(kRound));
    CHECK(faceNames(named, "b1") == faces);
}

TEST_CASE("chamfer: a chain with two distances measures the first one on the same side all the way round") {
    Client c;
    const double a = 30, r = 8, d1 = 1, d2 = 3;
    // The first face of each top edge is the top (f2:end sorts before f2:side:*), so d1 lies on the top face: the rim cut is the triangle with legs d1
    // (inward on the top) and d2 (down the wall), its centroid d1/3 inside the rim.
    const Reply r1 = c.sync(slotDocument(a, r, Json::array({chamferStep("f3", {chamferSet({"f2:end:l1"}, "twoDistances", d1, d2)})})));
    REQUIRE_MESSAGE(stateOf(r1, "f3") == "ok", stepResult(r1, "f3").dump());
    const double area = d1 * d2 / 2.0;
    CHECK(volumeOf(r1, "b1") == doctest::Approx(slotVolume(a, r) - (2.0 * a * area + 2.0 * kPi * (r - d1 / 3.0) * area)).epsilon(kRound));
    // Flipped: d1 down the wall, d2 inward on the top.
    const Reply r2 = c.sync(slotDocument(a, r, Json::array({chamferStep("f3", {chamferSet({"f2:end:l1"}, "twoDistances", d1, d2, true)})})));
    REQUIRE_MESSAGE(stateOf(r2, "f3") == "ok", stepResult(r2, "f3").dump());
    CHECK(volumeOf(r2, "b1") == doctest::Approx(slotVolume(a, r) - (2.0 * a * area + 2.0 * kPi * (r - d2 / 3.0) * area)).epsilon(kRound));
}

TEST_CASE("chamfer: two sets that reach the same chain are refused naming both, never half applied") {
    Client c;
    const double a = 30, r = 8;
    const Reply shared = c.sync(slotDocument(a, r, Json::array({chamferStep("f3", {chamferSet({"f2:end:l1"}, "equal", 2), chamferSet({"f2:end:a1"}, "equal", 1)})})));
    REQUIRE(stateOf(shared, "f3") == "error");
    CHECK(problemOf(shared, "f3") == "chamfer_chain_shared");
    const Json& problem = stepResult(shared, "f3")["problem"];
    INFO(problem.dump());
    CHECK(problem["values"]["set"] == 2);
    CHECK(problem["values"]["otherSet"] == 1);
    CHECK(volumeOf(shared, "b1") == doctest::Approx(slotVolume(a, r)).epsilon(kRound));

    // The same two chains on different edges of the body are fine: the top rim and the bottom rim are two chains.
    const Reply apart = c.sync(slotDocument(a, r, Json::array({chamferStep("f3", {chamferSet({"f2:end:l1"}, "equal", 2), chamferSet({"f2:start:l1"}, "equal", 1)})})));
    REQUIRE_MESSAGE(stateOf(apart, "f3") == "ok", stepResult(apart, "f3").dump());
    CHECK(volumeOf(apart, "b1") == doctest::Approx(slotVolume(a, r) - slotRimCut(a, r, 2) - slotRimCut(a, r, 1)).epsilon(kRound));
}

// ------------------------------------------------------------------------------------------------ several sets, other edges

TEST_CASE("chamfer: each set has its own kind and values") {
    Client c;
    // The vertical edges p1 (0, 0) and p3 (60, 40) lie at opposite corners: two cuts that touch no common vertex, each set with its own kind.
    const Reply r = c.sync(boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p1"}, "equal", 2), chamferSet({"f2:lateral:p3"}, "twoDistances", 1, 3)})})));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - 2.0 * 2.0 / 2.0 * 10.0 - 1.0 * 3.0 / 2.0 * 10.0).epsilon(kTight));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f3:chamfer:f2:lateral:p1") == 1);
    CHECK(faces.count("f3:chamfer:f2:lateral:p3") == 1);
    CHECK(faces.size() == 8);
}

TEST_CASE("chamfer: a concave edge gets material, the edge round a boss base chamfered with d adds d^2/2 swept round it") {
    Client c;
    const double R = 8, d = 2;
    // A boss: a disc of radius 8 on the top of the box, 5 mm high, joined. Its base edge (boss wall against the top face) is concave.
    const Json bossDoc = boxDocument(Json::array({faceSketchStep("f3", "b1", "f2:end", disc("1", 30, 20, R)), profileExtrude("f4", "f3", "c1", 5, "join", "b1")}));
    const Reply base = c.sync(bossDoc);
    REQUIRE_MESSAGE(stateOf(base, "f4") == "ok", stepResult(base, "f4").dump());
    // The base edge is the start circle of the boss extrusion (the circle where the boss meets the top face).
    const std::string baseEdge = "f4:start:c1";
    REQUIRE_MESSAGE(edgeNames(base, "b1").count(baseEdge) == 1, "no base edge of the boss among the edges");
    const double before = volumeOf(base, "b1");
    CHECK(before == doctest::Approx(kBox + kPi * R * R * 5.0).epsilon(kRound));

    Json doc = bossDoc;
    doc["timeline"].push_back(chamferStep("f5", {chamferSet({baseEdge}, "equal", d)}));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f5") == "ok", stepResult(r, "f5").dump());
    // The triangle (d^2/2) lies outside the boss wall, its centroid d/3 farther from the axis than the wall: Pappus.
    CHECK(volumeOf(r, "b1") == doctest::Approx(before + d * d / 2.0 * 2.0 * kPi * (R + d / 3.0)).epsilon(kRound));
    CHECK(faceNames(r, "b1").count("f5:chamfer:" + baseEdge) == 1);
}

TEST_CASE("chamfer: a rounded top rim of a cylinder: the circle edge chamfered with d cuts d^2/2 round the rim (Pappus)") {
    Client c;
    const double R = 12, d = 3;
    Json doc = document(Json::array({sketchStep("f1", disc("1", 0, 0, R)), profileExtrude("f2", "f1", "c1", 20, "newBody", "b1"),
                                     chamferStep("f3", {chamferSet({"f2:end:c1"}, "equal", d)})}),
                        Json::array({body("b1", "f2")}));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * R * R * 20.0 - d * d / 2.0 * 2.0 * kPi * (R - d / 3.0)).epsilon(kRound));
    CHECK(faceNames(r, "b1").count("f3:chamfer:f2:end:c1") == 1);
}

TEST_CASE("chamfer: the rim of a through hole: the material lies outside the circle, so the cut is d^2/2 swept round R + d/3 (Pappus)") {
    Client c;
    const double R = 5;
    // A through hole of radius 5 at (30, 20): a disc on the XY plane cut 10 up through the box. Its top rim is the circle f4:end:c1.
    const Json holeDoc = boxDocument(Json::array({sketchStep("f3", disc("1", 30, 20, R)), profileExtrude("f4", "f3", "c1", 10, "cut", "b1")}));
    const Reply base = c.sync(holeDoc);
    REQUIRE_MESSAGE(stateOf(base, "f4") == "ok", stepResult(base, "f4").dump());
    const std::string rim = "f4:end:c1";
    REQUIRE_MESSAGE(edgeNames(base, "b1").count(rim) == 1, "no top rim of the hole among the edges");
    const double before = volumeOf(base, "b1");
    CHECK(before == doctest::Approx(kBox - kPi * R * R * 10.0).epsilon(kRound));

    // Equal distance d: the triangle d^2/2 lies outside the hole wall, its centroid d/3 farther from the axis: pi R d^2 + pi d^3 / 3.
    {
        const double d = 1;
        Json doc = holeDoc;
        doc["timeline"].push_back(chamferStep("f5", {chamferSet({rim}, "equal", d)}));
        const Reply r = c.sync(doc);
        REQUIRE_MESSAGE(stateOf(r, "f5") == "ok", stepResult(r, "f5").dump());
        CHECK(volumeOf(r, "b1") == doctest::Approx(before - (kPi * R * d * d + kPi * d * d * d / 3.0)).epsilon(kRound));
        CHECK(faceNames(r, "b1").count("f5:chamfer:" + rim) == 1);
    }

    // Two distances of nearly the same size. The first face of the rim is the top (f2:end sorts before the faces of f4), so the first distance
    // runs radially outward on the top and the second down the hole wall: the triangle a * b / 2 has its centroid a/3 outside the rim, the cut
    // is pi (R + a/3) a b. The larger leg radial first, then (flip) the smaller one.
    for (const bool flip : {false, true}) {
        INFO("flip " << flip);
        const double d1 = 1.0, d2 = 0.98;
        const double radial = flip ? d2 : d1, axial = flip ? d1 : d2;
        Json doc = holeDoc;
        doc["timeline"].push_back(chamferStep("f5", {chamferSet({rim}, "twoDistances", d1, d2, flip)}));
        const Reply r = c.sync(doc);
        REQUIRE_MESSAGE(stateOf(r, "f5") == "ok", stepResult(r, "f5").dump());
        CHECK(volumeOf(r, "b1") == doctest::Approx(before - kPi * (R + radial / 3.0) * radial * axial).epsilon(kRound));
    }
}

// ------------------------------------------------------------------------------------------------ the step as part of a timeline

TEST_CASE("chamfer: an unchanged step comes from the cache, a changed distance does not") {
    Client c;
    Json doc = boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p3"}, "equal", 3)})}));
    const Reply first = c.sync(doc);
    REQUIRE(stateOf(first, "f3") == "ok");
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f3")["cached"] == true);
    CHECK(meshKeyOf(again, "b1") == meshKeyOf(first, "b1"));
    // The name of the step is no part of its key.
    stepOf(doc, "f3")["name"] = "Anders benannt";
    CHECK(stepResult(c.sync(doc), "f3")["cached"] == true);
    stepOf(doc, "f3")["sets"][0]["distance"] = mm(4);
    const Reply changed = c.sync(doc);
    CHECK(stepResult(changed, "f3")["cached"] == false);
    CHECK(volumeOf(changed, "b1") == doctest::Approx(kBox - 4.0 * 4.0 / 2.0 * 10.0).epsilon(kTight));
    // Suppressed: the body is the box again.
    stepOf(doc, "f3")["suppressed"] = true;
    CHECK(volumeOf(c.sync(doc), "b1") == doctest::Approx(kBox).epsilon(kTight));
}

TEST_CASE("chamfer: a step after it stands on its chamfer face") {
    Client c;
    // A sketch on the chamfer face of the vertical edge: the face survives a change of the distance (its name does not depend on it).
    Json doc = boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p3"}, "equal", 3)}), wallSketch("f4", "f3:chamfer:f2:lateral:p3")}));
    const Reply before = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(before, "f3") == "ok", stepResult(before, "f3").dump());
    checkResolved(before, "f4");
    stepOf(doc, "f3")["sets"][0]["distance"] = mm(5);
    checkResolved(c.sync(doc), "f4");
}

// ------------------------------------------------------------------------------------------------ the document check

TEST_CASE("chamfer: the document check refuses what no chamfer can be, with the path and the value") {
    Client c;
    const auto refused = [&](Json doc, const std::string& text) {
        INFO(text);
        const Reply r = c.sync(doc);
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
    };
    const Json valid = boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p3"}, "equal", 3)})}));
    REQUIRE(stateOf(c.sync(valid), "f3") == "ok");

    Json zero = valid;
    stepOf(zero, "f3")["sets"][0]["distance"] = mm(0);
    refused(zero, "a chamfer needs a distance of at least 0.001 mm");

    Json tiny = valid;
    stepOf(tiny, "f3")["sets"][0]["distance"] = mm(0.0001);
    refused(tiny, "sets[0].distance.value (f3)");

    Json negative = valid;
    stepOf(negative, "f3")["sets"][0]["distance"] = mm(-2);
    refused(negative, "a chamfer needs a distance of at least 0.001 mm");

    Json missing = valid;
    stepOf(missing, "f3")["sets"][0]["kind"] = "twoDistances";
    refused(missing, "distance2 (f3) is missing");

    Json second = valid;
    stepOf(second, "f3")["sets"][0]["distance2"] = mm(2);
    refused(second, "distance2 (f3) is only allowed with the kind twoDistances");

    Json noAngle = valid;
    stepOf(noAngle, "f3")["sets"][0]["kind"] = "distanceAngle";
    refused(noAngle, "angle (f3) is missing");

    Json angle90 = boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p3"}, "distanceAngle", 3, 90)})}));
    refused(angle90, "greater than 0 and less than 90 degrees");

    Json angle0 = boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p3"}, "distanceAngle", 3, 0)})}));
    refused(angle0, "greater than 0 and less than 90 degrees");

    Json angleUnit = boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p3"}, "distanceAngle", 3, 30)})}));
    stepOf(angleUnit, "f3")["sets"][0]["angle"] = mm(30);
    refused(angleUnit, "needs the unit deg");

    Json flip = valid;
    stepOf(flip, "f3")["sets"][0]["flip"] = true;
    refused(flip, "an equal chamfer has no first face");

    Json twice = boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p3", "f2:lateral:p3"}, "equal", 3)})}));
    refused(twice, "names \"f2:lateral:p3\" of body b1 a second time");

    Json otherSet = boxDocument(Json::array({chamferStep("f3", {chamferSet({"f2:lateral:p3"}, "equal", 3), chamferSet({"f2:lateral:p3"}, "equal", 2)})}));
    refused(otherSet, "that another set names");

    Json none = valid;
    stepOf(none, "f3")["sets"] = Json::array();
    refused(none, "needs at least one set of edges");

    Json emptyEdges = valid;
    stepOf(emptyEdges, "f3")["sets"][0]["edges"] = Json::array();
    // An empty set has no first edge: the check names the set's list.
    CHECK(c.sync(emptyEdges).header["type"] == "error");

    Json kind = valid;
    stepOf(kind, "f3")["sets"][0]["kind"] = "round";
    CHECK(c.sync(kind).header["type"] == "error");

    // A distance far beyond the model is refused by the document check or fails as a step; either way no body comes out of it.
    Json huge = valid;
    stepOf(huge, "f3")["sets"][0]["distance"] = mm(1e9);
    const Reply hugeReply = c.sync(huge);
    CHECK((hugeReply.header["type"] == "error" || stateOf(hugeReply, "f3") == "error"));
}
