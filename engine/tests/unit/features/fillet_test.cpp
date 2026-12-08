// The fillet step through a whole rebuild, as a client sends it. The expectations are the cases below
// (F1 to F12, a box 60 x 40 x 10) as formulas: a fillet of radius r on a straight edge between two
// perpendicular faces takes the corner region r^2 (1 - pi/4) off along the edge, and on a round edge Pappus decides by the centroid of that
// region, so every case here is exact to the relative 1e-9 of the volume check (curved faces: 1e-7), not a "plausible" number.
//
//   F1  one vertical edge r 3                        A(3) * 10 off, the fillet face named after its edge
//   F2  the four top edges r 2                       the cross-vault corners: A(r) * perimeter minus 4 r^3 (5/3 - pi/2)
//   F3  all twelve edges r 2                         the rounded box (Minkowski sum), 12 fillet faces, 8 corner faces
//   F4  three edges at one corner r 2                a sphere octant at the corner, one corner face named after the vertex
//   F5  three radii 2, 3, 4 at one corner            built, one corner face
//   F6  linear 2 -> 5 on one edge                    the radii at the two ends as set, reversed law reversed ends, same volume
//   F7  support points                               the radii at the ends and between them
//   F8  one edge of a slot                           the kernel rounds the whole smooth chain of four edges
//   F9  a concave edge                               material is added: A(r) swept round the boss outside its wall
//   F10 a cylinder's top edge                        Pappus
//   F11 too large, overlapping, full round           fillet_failed naming the set and the radius, fillet_sets_failed when only the sets together fail
//   F12 twenty hole edges r 1                        Pappus twenty times, timed
// and what the step does on top of the kernel: the start of a chain for a variable radius, a closed chain with a variable radius
// (fillet_loop_radius), a chain that two sets reach (fillet_chain_shared), an edge where two faces meet smoothly (fillet_edge_unsuitable),
// the structural refusals of the document check, the step key (an unchanged step is taken from the cache).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <limits>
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
// Plane faces and cylinders: the volume is exact. Swept and blended faces: the volume comes from an integration, a few digits less.
constexpr double kTight = 1e-9;
constexpr double kRound = 1e-7;

// The corner region a fillet of radius r takes off between two perpendicular faces (a square r x r without the quarter circle), and how
// far its centroid lies from each of the two faces.
double cornerArea(double r) { return r * r * (1.0 - kPi / 4.0); }
double cornerCentroid(double r) { return r * (10.0 - 3.0 * kPi) / (12.0 - 3.0 * kPi); }

Json edgeRef(const std::string& name, const std::string& body = "b1") { return Json{{"body", body}, {"edge", name}}; }

Json edgeRefs(const std::vector<std::string>& names) {
    Json edges = Json::array();
    for (const std::string& n : names) edges.push_back(edgeRef(n));
    return edges;
}

Json filletSet(const std::vector<std::string>& edges, double radius) { return Json{{"edges", edgeRefs(edges)}, {"radius", mm(radius)}}; }

Json linearSet(const std::vector<std::string>& edges, double start, double end) {
    Json set = filletSet(edges, start);
    set["variable"] = Json{{"kind", "linear"}, {"end", mm(end)}};
    return set;
}

Json pointsSet(const std::vector<std::string>& edges, double radius, const std::vector<std::pair<double, double>>& points) {
    Json set = filletSet(edges, radius);
    Json list = Json::array();
    for (const auto& [at, r] : points) list.push_back(Json{{"at", at}, {"radius", mm(r)}});
    set["variable"] = Json{{"kind", "points"}, {"points", list}};
    return set;
}

Json filletStep(const std::string& id, const std::vector<Json>& sets) {
    return Json{{"id", id}, {"type", "fillet"}, {"name", id}, {"component", "root"}, {"sets", Json(sets)}};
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

// What a fillet r takes off the whole top rim of a slot: the two straight edges, and the two half circles as one full circle whose corner
// region lies cornerCentroid(r) inside the rim (Pappus).
double slotRimCut(double a, double r, double f) { return cornerArea(f) * (2.0 * a + 2.0 * kPi * (r - cornerCentroid(f))); }

std::set<std::string> withPrefix(const std::set<std::string>& names, const std::string& prefix) {
    std::set<std::string> out;
    for (const auto& n : names)
        if (n.starts_with(prefix)) out.insert(n);
    return out;
}

// The points of the drawn edges of a body (BodyMesh.edgePoints in the payload), x y z each.
std::vector<float> edgePoints(const Reply& r, const std::string& body) {
    const Json& ref = bodyResult(r, body)["mesh"]["edgePoints"];
    const auto offset = ref["offset"].get<std::size_t>();
    const auto length = ref["byteLength"].get<std::size_t>();
    REQUIRE(offset + length <= r.payload.size());
    std::vector<float> v(length / sizeof(float));
    if (length) std::memcpy(v.data(), r.payload.data() + offset, length);
    return v;
}

// The largest coordinate `along` (0 x, 1 y, 2 z) among the edge points that lie at the given values of the two other coordinates: where
// the outline of a face ends at a fillet. The points are floats, so "at" is within 1e-3 mm.
double largestAt(const std::vector<float>& points, int along, int a, double atA, int b, double atB) {
    double best = -std::numeric_limits<double>::infinity();
    for (std::size_t i = 0; i + 2 < points.size(); i += 3) {
        const float* p = &points[i];
        if (std::abs(p[a] - atA) < 1e-3 && std::abs(p[b] - atB) < 1e-3) best = std::max(best, static_cast<double>(p[along]));
    }
    return best;
}

double smallestAt(const std::vector<float>& points, int along, int a, double atA, int b, double atB) {
    double best = std::numeric_limits<double>::infinity();
    for (std::size_t i = 0; i + 2 < points.size(); i += 3) {
        const float* p = &points[i];
        if (std::abs(p[a] - atA) < 1e-3 && std::abs(p[b] - atB) < 1e-3) best = std::min(best, static_cast<double>(p[along]));
    }
    return best;
}

// The radius of the fillet of the top edge f2:end:l1 (y = 0, z = 10) at x: the top face's outline ends there at y = radius.
double topEdgeRadiusAt(const Reply& r, double x) { return smallestAt(edgePoints(r, "b1"), 1, 0, x, 2, 10.0); }

std::vector<std::string> allEdges() {
    std::vector<std::string> edges;
    for (const char* l : {"l1", "l2", "l3", "l4"}) {
        edges.push_back(std::string("f2:end:") + l);
        edges.push_back(std::string("f2:start:") + l);
    }
    for (const char* p : {"p1", "p2", "p3", "p4"}) edges.push_back(std::string("f2:lateral:") + p);
    return edges;
}

} // namespace

// ------------------------------------------------------------------------------------------------ F1 to F5 on the box

TEST_CASE("fillet: one vertical edge with r 3 takes r^2 (1 - pi/4) along its height off (F1)") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({filletStep("f3", {filletSet({"f2:lateral:p3"}, 3)})})));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - cornerArea(3) * 10.0).epsilon(kTight));
    const auto faces = faceNames(r, "b1");
    // The six faces of the box stay, one fillet face comes, named after its edge.
    CHECK(faces.size() == 7);
    CHECK(faces.count("f3:fillet:f2:lateral:p3") == 1);
    for (const char* kept : {"f2:start", "f2:end", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"}) CHECK(faces.count(kept) == 1);
    CHECK(withPrefix(faces, "f3:face").empty());
    CHECK(hasBody(r, "b1"));
    CHECK(stepResult(r, "f3").contains("check"));
    CHECK(stepResult(r, "f3")["check"]["valid"] == true);
}

TEST_CASE("fillet: the four top edges with r 2 meet in cross-vault corners (F2)") {
    Client c;
    const double f = 2;
    const Reply r = c.sync(boxDocument(Json::array({filletStep("f3", {filletSet({"f2:end:l1", "f2:end:l2", "f2:end:l3", "f2:end:l4"}, f)})})));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    const double off = 2.0 * (60.0 + 40.0) * cornerArea(f) - 4.0 * f * f * f * (5.0 / 3.0 - kPi / 2.0);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - off).epsilon(kTight));
    const auto faces = faceNames(r, "b1");
    CHECK(withPrefix(faces, "f3:fillet:").size() == 4);
    CHECK(faces.size() == 10);
}

TEST_CASE("fillet: every edge of the box with r 2 makes the rounded box, 12 fillet faces and 8 corner faces (F3)") {
    Client c;
    const double f = 2, a = 60, b = 40, h = 10;
    const Reply r = c.sync(boxDocument(Json::array({filletStep("f3", {filletSet(allEdges(), f)})})));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    // The box shrunk by r on every side, grown again by a ball of radius r (Minkowski): core, face slabs, quarter cylinders, ball.
    const double ia = a - 2 * f, ib = b - 2 * f, ih = h - 2 * f;
    const double rounded = ia * ib * ih + 2 * f * (ia * ib + ib * ih + ia * ih) + kPi * f * f * (ia + ib + ih) + 4.0 / 3.0 * kPi * f * f * f;
    CHECK(volumeOf(r, "b1") == doctest::Approx(rounded).epsilon(kRound));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.size() == 6 + 12 + 8);
    CHECK(withPrefix(faces, "f3:fillet:").size() == 12);
    CHECK(withPrefix(faces, "f3:corner:").size() == 8);
}

TEST_CASE("fillet: three edges at one corner with r 2 fill it with a sphere octant, one corner face named after the vertex (F4)") {
    Client c;
    const double f = 2;
    const Reply r = c.sync(boxDocument(Json::array({filletStep("f3", {filletSet({"f2:end:l2", "f2:end:l3", "f2:lateral:p3"}, f)})})));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    const double off = cornerArea(f) * (60.0 + 40.0 + 10.0 - 3.0 * f) + f * f * f * (1.0 - kPi / 6.0);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - off).epsilon(kRound));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.size() == 6 + 3 + 1);
    const auto corners = withPrefix(faces, "f3:corner:");
    REQUIRE(corners.size() == 1);
    // The corner face carries the name of the vertex it replaced: one of the box's vertices.
    const std::string vertex = corners.begin()->substr(std::string("f3:corner:").size());
    CHECK(vertexNames(c.sync(boxDocument()), "b1").count(vertex) == 1);
    for (const char* edge : {"f2:end:l2", "f2:end:l3", "f2:lateral:p3"}) CHECK(faces.count(std::string("f3:fillet:") + edge) == 1);
}

TEST_CASE("fillet: each set has its own radius, three radii at one corner (F5)") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({filletStep("f3", {filletSet({"f2:end:l2"}, 2), filletSet({"f2:end:l3"}, 3), filletSet({"f2:lateral:p3"}, 4)})})));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    const auto faces = faceNames(r, "b1");
    CHECK(faces.size() == 6 + 3 + 1);
    CHECK(withPrefix(faces, "f3:corner:").size() == 1);
    // Less than the box by more than the smallest and less than the largest radius along all three edges.
    CHECK(volumeOf(r, "b1") < kBox - cornerArea(2) * (60.0 + 40.0 + 10.0 - 3.0 * 4.0));
    CHECK(volumeOf(r, "b1") > kBox - cornerArea(4) * (60.0 + 40.0 + 10.0) - 64.0);
}

TEST_CASE("fillet: two separate vertical edges in two sets, each with its own radius, exact") {
    Client c;
    // p1 (0, 0) and p3 (60, 40) lie at opposite corners: two fillets that touch no common vertex.
    const Reply r = c.sync(boxDocument(Json::array({filletStep("f3", {filletSet({"f2:lateral:p1"}, 2), filletSet({"f2:lateral:p3"}, 5)})})));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - (cornerArea(2) + cornerArea(5)) * 10.0).epsilon(kTight));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f3:fillet:f2:lateral:p1") == 1);
    CHECK(faces.count("f3:fillet:f2:lateral:p3") == 1);
    CHECK(faces.size() == 8);
}

// ------------------------------------------------------------------------------------------------ variable radii (F6, F7)

TEST_CASE("fillet: a linear radius 2 -> 5 on one edge starts where the edge's curve starts, a reversed law reverses the ends (F6)") {
    Client c;
    // f2:end:l1 is the top edge along y = 0; its curve runs like the sketch line l1, from p1 (x = 0) to p2 (x = 60).
    const Reply up = c.sync(boxDocument(Json::array({filletStep("f3", {linearSet({"f2:end:l1"}, 2, 5)})})));
    REQUIRE_MESSAGE(stateOf(up, "f3") == "ok", stepResult(up, "f3").dump());
    CHECK(topEdgeRadiusAt(up, 0.0) == doctest::Approx(2.0).epsilon(1e-4));
    CHECK(topEdgeRadiusAt(up, 60.0) == doctest::Approx(5.0).epsilon(1e-4));
    // Between the volumes of the constant radii 2 and 5.
    const double v = volumeOf(up, "b1");
    CHECK(v < kBox - cornerArea(2) * 60.0);
    CHECK(v > kBox - cornerArea(5) * 60.0);
    CHECK(faceNames(up, "b1").count("f3:fillet:f2:end:l1") == 1);

    const Reply down = c.sync(boxDocument(Json::array({filletStep("f3", {linearSet({"f2:end:l1"}, 5, 2)})})));
    REQUIRE_MESSAGE(stateOf(down, "f3") == "ok", stepResult(down, "f3").dump());
    CHECK(topEdgeRadiusAt(down, 0.0) == doctest::Approx(5.0).epsilon(1e-4));
    CHECK(topEdgeRadiusAt(down, 60.0) == doctest::Approx(2.0).epsilon(1e-4));
    // The mirror image of the first: the same volume.
    CHECK(volumeOf(down, "b1") == doctest::Approx(v).epsilon(kRound));

    // The same radius at both ends is the constant fillet.
    const Reply flat = c.sync(boxDocument(Json::array({filletStep("f3", {linearSet({"f2:end:l1"}, 3, 3)})})));
    REQUIRE_MESSAGE(stateOf(flat, "f3") == "ok", stepResult(flat, "f3").dump());
    CHECK(volumeOf(flat, "b1") == doctest::Approx(kBox - cornerArea(3) * 60.0).epsilon(kRound));
}

TEST_CASE("fillet: support points give the radius at the ends and between them; a point at 0 or 1 replaces the set's radius there (F7)") {
    Client c;
    const Reply mid = c.sync(boxDocument(Json::array({filletStep("f3", {pointsSet({"f2:end:l1"}, 2, {{0.5, 5}})})})));
    REQUIRE_MESSAGE(stateOf(mid, "f3") == "ok", stepResult(mid, "f3").dump());
    CHECK(topEdgeRadiusAt(mid, 0.0) == doctest::Approx(2.0).epsilon(1e-4));
    CHECK(topEdgeRadiusAt(mid, 60.0) == doctest::Approx(2.0).epsilon(1e-4));
    CHECK(volumeOf(mid, "b1") < kBox - cornerArea(2) * 60.0);
    CHECK(volumeOf(mid, "b1") > kBox - cornerArea(5) * 60.0);

    const Reply ends = c.sync(boxDocument(Json::array({filletStep("f3", {pointsSet({"f2:end:l1"}, 2, {{0.0, 4}, {0.5, 3}, {1.0, 1}})})})));
    REQUIRE_MESSAGE(stateOf(ends, "f3") == "ok", stepResult(ends, "f3").dump());
    CHECK(topEdgeRadiusAt(ends, 0.0) == doctest::Approx(4.0).epsilon(1e-4));
    CHECK(topEdgeRadiusAt(ends, 60.0) == doctest::Approx(1.0).epsilon(1e-4));

    // Five points 2, 3, 5, 3, 2 (F7b).
    const Reply five = c.sync(boxDocument(Json::array({filletStep("f3", {pointsSet({"f2:end:l1"}, 2, {{0.25, 3}, {0.5, 5}, {0.75, 3}})})})));
    REQUIRE_MESSAGE(stateOf(five, "f3") == "ok", stepResult(five, "f3").dump());
    CHECK(volumeOf(five, "b1") < kBox - cornerArea(2) * 60.0);
}

TEST_CASE("fillet: on a chain of several edges the radius runs along the whole chain from its start, whichever edge of it the set names first") {
    Client c;
    // A vertical fillet r 5 at p3 (60, 40) first: the top outline l2 (x = 60, from y = 0), the arc, l3 (y = 40, to x = 0) is one open chain.
    for (const std::vector<std::string>& named : {std::vector<std::string>{"f2:end:l3"}, std::vector<std::string>{"f2:end:l2"}, std::vector<std::string>{"f2:end:l3", "f2:end:l2"}}) {
        INFO("first named edge " << named.front());
        const Reply r = c.sync(boxDocument(Json::array({filletStep("f3", {filletSet({"f2:lateral:p3"}, 5)}), filletStep("f4", {linearSet(named, 1, 3)})})));
        REQUIRE_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());
        const auto faces = faceNames(r, "b1");
        CHECK(withPrefix(faces, "f4:fillet:").size() == 3);
        CHECK(faces.count("f4:fillet:f2:end:l2") == 1);
        CHECK(faces.count("f4:fillet:f2:end:l3") == 1);
        const auto points = edgePoints(r, "b1");
        // Both edges run along the chain away from (60, 0): walking back from the start of either one ends there, so that is the start
        // (radius 1: the top face ends at x = 59), and the far end at (0, 40) has the radius 3 (the top face ends at y = 37).
        CHECK(largestAt(points, 0, 1, 0.0, 2, 10.0) == doctest::Approx(59.0).epsilon(1e-4));
        CHECK(largestAt(points, 1, 0, 0.0, 2, 10.0) == doctest::Approx(37.0).epsilon(1e-4));
    }
}

TEST_CASE("fillet: a closed chain with a variable radius needs the same radius at its start and end (fillet_loop_radius)") {
    Client c;
    const double a = 30, r = 8;
    const Reply loop = c.sync(slotDocument(a, r, Json::array({filletStep("f3", {filletSet({"f2:end:l1"}, 1), linearSet({"f2:start:l1"}, 1, 2)})})));
    REQUIRE(stateOf(loop, "f3") == "error");
    CHECK(problemOf(loop, "f3") == "fillet_loop_radius");
    const Json& problem = stepResult(loop, "f3")["problem"];
    INFO(problem.dump());
    CHECK(problem["refs"] == Json::array({"f3"}));
    CHECK(problem["values"]["set"] == 2);
    CHECK(volumeOf(loop, "b1") == doctest::Approx(slotVolume(a, r)).epsilon(kRound));

    // Support points with the set's radius at both ends close the loop.
    const Reply points = c.sync(slotDocument(a, r, Json::array({filletStep("f3", {pointsSet({"f2:end:l1"}, 1, {{0.5, 2}})})})));
    REQUIRE_MESSAGE(stateOf(points, "f3") == "ok", stepResult(points, "f3").dump());
    CHECK(volumeOf(points, "b1") < slotVolume(a, r) - slotRimCut(a, r, 1));
    CHECK(volumeOf(points, "b1") > slotVolume(a, r) - slotRimCut(a, r, 2));
}

// ------------------------------------------------------------------------------------------------ chains (F8)

TEST_CASE("fillet: one edge of a slot rounds the whole smooth chain of four edges, each face named after its own edge (F8)") {
    Client c;
    const double a = 30, r = 8, f = 2;
    const Reply made = c.sync(slotDocument(a, r, Json::array({filletStep("f3", {filletSet({"f2:end:l1"}, f)})})));
    REQUIRE_MESSAGE(stateOf(made, "f3") == "ok", stepResult(made, "f3").dump());
    CHECK(volumeOf(made, "b1") == doctest::Approx(slotVolume(a, r) - slotRimCut(a, r, f)).epsilon(kRound));
    const auto faces = faceNames(made, "b1");
    // Only l1 was named; the chain brought l2, a1 and a2, and their fillet faces carry their own names.
    for (const char* edge : {"f2:end:l1", "f2:end:l2", "f2:end:a1", "f2:end:a2"}) CHECK(faces.count(std::string("f3:fillet:") + edge) == 1);
    CHECK(withPrefix(faces, "f3:fillet:").size() == 4);
    CHECK(withPrefix(faces, "f3:face").empty());

    // The same with the edges named once each (F8b): the same body, the chain is not rounded twice.
    const Reply named = c.sync(slotDocument(a, r, Json::array({filletStep("f3", {filletSet({"f2:end:l1", "f2:end:a1", "f2:end:l2", "f2:end:a2"}, f)})})));
    REQUIRE_MESSAGE(stateOf(named, "f3") == "ok", stepResult(named, "f3").dump());
    CHECK(volumeOf(named, "b1") == doctest::Approx(volumeOf(made, "b1")).epsilon(kRound));
    CHECK(faceNames(named, "b1") == faces);
}

TEST_CASE("fillet: two sets that reach the same chain are refused naming both, never half applied") {
    Client c;
    const double a = 30, r = 8;
    const Reply shared = c.sync(slotDocument(a, r, Json::array({filletStep("f3", {filletSet({"f2:end:l1"}, 2), filletSet({"f2:end:a1"}, 1)})})));
    REQUIRE(stateOf(shared, "f3") == "error");
    CHECK(problemOf(shared, "f3") == "fillet_chain_shared");
    const Json& problem = stepResult(shared, "f3")["problem"];
    INFO(problem.dump());
    CHECK(problem["refs"] == Json::array({"f3"}));
    CHECK(problem["values"]["set"] == 2);
    CHECK(problem["values"]["otherSet"] == 1);
    CHECK(volumeOf(shared, "b1") == doctest::Approx(slotVolume(a, r)).epsilon(kRound));

    // The top rim and the bottom rim are two chains: two sets are fine.
    const Reply apart = c.sync(slotDocument(a, r, Json::array({filletStep("f3", {filletSet({"f2:end:l1"}, 2), filletSet({"f2:start:l1"}, 1)})})));
    REQUIRE_MESSAGE(stateOf(apart, "f3") == "ok", stepResult(apart, "f3").dump());
    CHECK(volumeOf(apart, "b1") == doctest::Approx(slotVolume(a, r) - slotRimCut(a, r, 2) - slotRimCut(a, r, 1)).epsilon(kRound));
}

// ------------------------------------------------------------------------------------------------ concave and round edges (F9, F10)

TEST_CASE("fillet: a concave edge gets material, the edge round a boss base rounded with r adds A(r) swept round it outside the wall (F9)") {
    Client c;
    const double R = 8, f = 2;
    // A boss: a disc of radius 8 on the top of the box, 5 mm high, joined. Its base edge (boss wall against the top face) is concave.
    const Json bossDoc = boxDocument(Json::array({faceSketchStep("f3", "b1", "f2:end", disc("1", 30, 20, R)), profileExtrude("f4", "f3", "c1", 5, "join", "b1")}));
    const Reply base = c.sync(bossDoc);
    REQUIRE_MESSAGE(stateOf(base, "f4") == "ok", stepResult(base, "f4").dump());
    // The base edge is the start circle of the boss extrusion (it lies in the top face).
    const std::string baseEdge = "f4:start:c1";
    REQUIRE(edgeNames(base, "b1").count(baseEdge) == 1);
    const double before = volumeOf(base, "b1");

    Json doc = bossDoc;
    doc["timeline"].push_back(filletStep("f5", {filletSet({baseEdge}, f)}));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f5") == "ok", stepResult(r, "f5").dump());
    CHECK(volumeOf(r, "b1") == doctest::Approx(before + cornerArea(f) * 2.0 * kPi * (R + cornerCentroid(f))).epsilon(kRound));
    CHECK(faceNames(r, "b1").count("f5:fillet:" + baseEdge) == 1);
}

TEST_CASE("fillet: the top edge of a cylinder rounded with r takes A(r) round the rim off (Pappus, F10)") {
    Client c;
    const double R = 12, f = 3;
    Json doc = document(Json::array({sketchStep("f1", disc("1", 0, 0, R)), profileExtrude("f2", "f1", "c1", 20, "newBody", "b1"), filletStep("f3", {filletSet({"f2:end:c1"}, f)})}),
                        Json::array({body("b1", "f2")}));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * R * R * 20.0 - cornerArea(f) * 2.0 * kPi * (R - cornerCentroid(f))).epsilon(kRound));
    CHECK(faceNames(r, "b1").count("f3:fillet:f2:end:c1") == 1);
}

// ------------------------------------------------------------------------------------------------ what the kernel cannot round (F11)

TEST_CASE("fillet: a radius larger than the box is fillet_failed naming the set and the radius, and the body stays as it was (F11a)") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({filletStep("f3", {filletSet({"f2:lateral:p1"}, 2), filletSet({"f2:lateral:p3"}, 45)})})));
    REQUIRE(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "fillet_failed");
    const Json& problem = stepResult(r, "f3")["problem"];
    INFO(problem.dump());
    CHECK(problem["refs"] == Json::array({"f3"}));
    CHECK(problem["values"]["radius"] == 45);
    // The second set is the one that fails, the first builds.
    CHECK(problem["values"]["set"] == 2);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox).epsilon(kTight));
}

TEST_CASE("fillet: a radius larger than the face next to the edge is fillet_failed (F11d)") {
    Client c;
    // The top edge l1 between the top (40 deep) and the wall y = 0 (10 high): r 12 does not fit on the wall.
    const Reply r = c.sync(boxDocument(Json::array({filletStep("f3", {filletSet({"f2:end:l1"}, 12)})})));
    REQUIRE(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "fillet_failed");
    CHECK(stepResult(r, "f3")["problem"]["values"]["set"] == 1);
    CHECK(stepResult(r, "f3")["problem"]["values"]["radius"] == 12);
}

TEST_CASE("fillet: two fillets that overlap on a face, or meet in its middle (full round), are refused (F11b, F11c)") {
    Client c;
    // The top and the bottom edge of the wall y = 0 (10 high).
    for (const double f : {6.0, 5.0}) {
        INFO("radius " << f);
        const Reply one = c.sync(boxDocument(Json::array({filletStep("f3", {filletSet({"f2:end:l1", "f2:start:l1"}, f)})})));
        REQUIRE(stateOf(one, "f3") == "error");
        CHECK(problemOf(one, "f3") == "fillet_failed");
        CHECK(stepResult(one, "f3")["problem"]["values"]["set"] == 1);
        CHECK(volumeOf(one, "b1") == doctest::Approx(kBox).epsilon(kTight));

        // The same edges in two sets: each set builds alone, so only the two together fail.
        const Reply two = c.sync(boxDocument(Json::array({filletStep("f3", {filletSet({"f2:end:l1"}, f), filletSet({"f2:start:l1"}, f)})})));
        REQUIRE(stateOf(two, "f3") == "error");
        CHECK(problemOf(two, "f3") == "fillet_sets_failed");
        CHECK(stepResult(two, "f3")["problem"]["refs"] == Json::array({"f3"}));
    }
}

TEST_CASE("fillet: an edge where two faces meet smoothly has nothing to round (fillet_edge_unsuitable)") {
    Client c;
    const Json first = boxDocument(Json::array({filletStep("f3", {filletSet({"f2:lateral:p3"}, 5)})}));
    const Reply base = c.sync(first);
    REQUIRE(stateOf(base, "f3") == "ok");
    // The vertical edges where the fillet face meets the two walls are tangent edges.
    std::string tangent;
    for (const std::string& e : edgeNames(base, "b1"))
        if (e.find("f3:fillet:") != std::string::npos && e.find("f2:side:") != std::string::npos && e.find("f2:end") == std::string::npos &&
            e.find("f2:start") == std::string::npos)
            tangent = e;
    REQUIRE_MESSAGE(!tangent.empty(), "no tangent edge of the fillet face");
    Json doc = first;
    doc["timeline"].push_back(filletStep("f4", {filletSet({"f2:lateral:p1"}, 1), filletSet({tangent}, 1)}));
    const Reply r = c.sync(doc);
    REQUIRE(stateOf(r, "f4") == "error");
    CHECK(problemOf(r, "f4") == "fillet_edge_unsuitable");
    CHECK(stepResult(r, "f4")["problem"]["values"]["set"] == 2);
    CHECK(stepResult(r, "f4")["problem"]["refs"] == Json::array({"f4"}));
}

// ------------------------------------------------------------------------------------------------ many edges (F12)

TEST_CASE("fillet: the top edges of twenty holes in a plate with r 1 take A(1) round each hole off, outside its wall (F12)") {
    Client c;
    const double R = 2, f = 1;
    // A plate 100 x 60 x 10 with twenty holes of radius 2 on a 5 x 4 grid (ids c01 to c20 so the region key lists them in order).
    Json sketch = rectangle(100, 60);
    std::string region = "l1,l2,l3,l4";
    std::vector<std::string> holeEdges;
    int n = 0;
    for (int i = 0; i < 5; ++i)
        for (int j = 0; j < 4; ++j) {
            char id[12];
            std::snprintf(id, sizeof id, "%02d", ++n);
            const Json hole = disc(id, 15.0 + 17.5 * i, 10.0 + 13.0 * j, R);
            for (const char* list : {"points", "circles", "constraints"})
                for (const Json& e : hole[list]) sketch[list].push_back(e);
            region += std::string("|c") + id;
            holeEdges.push_back(std::string("f2:end:c") + id);
        }
    Json doc = document(Json::array({sketchStep("f1", sketch), profileExtrude("f2", "f1", region, 10, "newBody", "b1")}), Json::array({body("b1", "f2")}));
    const Reply plate = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(plate, "f2") == "ok", stepResult(plate, "f2").dump());
    const double before = 100.0 * 60.0 * 10.0 - 20.0 * kPi * R * R * 10.0;
    CHECK(volumeOf(plate, "b1") == doctest::Approx(before).epsilon(kRound));

    doc["timeline"].push_back(filletStep("f3", {filletSet(holeEdges, f)}));
    const auto t0 = std::chrono::steady_clock::now();
    const Reply r = c.sync(doc);
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    MESSAGE("F12: twenty hole edges, the whole step with naming, check and mesh: " << ms << " ms");
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK(volumeOf(r, "b1") == doctest::Approx(before - 20.0 * cornerArea(f) * 2.0 * kPi * (R + cornerCentroid(f))).epsilon(kRound));
    CHECK(withPrefix(faceNames(r, "b1"), "f3:fillet:").size() == 20);
    CHECK(faceNames(r, "b1").size() == 6 + 20 + 20);
}

// ------------------------------------------------------------------------------------------------ the step as part of a timeline

TEST_CASE("fillet: an unchanged step comes from the cache, a changed radius does not") {
    Client c;
    Json doc = boxDocument(Json::array({filletStep("f3", {filletSet({"f2:lateral:p3"}, 3)})}));
    const Reply first = c.sync(doc);
    REQUIRE(stateOf(first, "f3") == "ok");
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f3")["cached"] == true);
    CHECK(meshKeyOf(again, "b1") == meshKeyOf(first, "b1"));
    // The name of the step is no part of its key.
    stepOf(doc, "f3")["name"] = "Anders benannt";
    CHECK(stepResult(c.sync(doc), "f3")["cached"] == true);
    stepOf(doc, "f3")["sets"][0]["radius"] = mm(4);
    const Reply changed = c.sync(doc);
    CHECK(stepResult(changed, "f3")["cached"] == false);
    CHECK(volumeOf(changed, "b1") == doctest::Approx(kBox - cornerArea(4) * 10.0).epsilon(kTight));
    // A variable radius is part of the key too.
    stepOf(doc, "f3")["sets"][0]["variable"] = Json{{"kind", "linear"}, {"end", mm(2)}};
    CHECK(stepResult(c.sync(doc), "f3")["cached"] == false);
    // Suppressed: the body is the box again.
    stepOf(doc, "f3")["suppressed"] = true;
    CHECK(volumeOf(c.sync(doc), "b1") == doctest::Approx(kBox).epsilon(kTight));
}

// ------------------------------------------------------------------------------------------------ the document check

TEST_CASE("fillet: the document check refuses what no fillet can be, with the path and the value") {
    Client c;
    const auto refused = [&](Json doc, const std::string& text) {
        INFO(text);
        const Reply r = c.sync(doc);
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
    };
    const Json valid = boxDocument(Json::array({filletStep("f3", {filletSet({"f2:lateral:p3"}, 3)})}));
    REQUIRE(stateOf(c.sync(valid), "f3") == "ok");

    Json zero = valid;
    stepOf(zero, "f3")["sets"][0]["radius"] = mm(0);
    refused(zero, "a fillet needs a radius of at least 0.001 mm");

    Json tiny = valid;
    stepOf(tiny, "f3")["sets"][0]["radius"] = mm(0.0001);
    refused(tiny, "sets[0].radius.value (f3)");

    Json negative = valid;
    stepOf(negative, "f3")["sets"][0]["radius"] = mm(-2);
    refused(negative, "a fillet needs a radius of at least 0.001 mm");

    Json unit = valid;
    stepOf(unit, "f3")["sets"][0]["radius"] = Json{{"value", 3}, {"unit", "deg"}};
    refused(unit, "sets[0].radius");

    Json end = boxDocument(Json::array({filletStep("f3", {linearSet({"f2:lateral:p3"}, 3, 0)})}));
    refused(end, "sets[0].variable.end.value (f3)");

    Json none = boxDocument(Json::array({filletStep("f3", {pointsSet({"f2:lateral:p3"}, 3, {})})}));
    refused(none, "a radius by points needs at least one");

    Json below = boxDocument(Json::array({filletStep("f3", {pointsSet({"f2:lateral:p3"}, 3, {{-0.1, 2}})})}));
    refused(below, "a point lies along the chain from 0 (its start) to 1 (its end)");

    Json above = boxDocument(Json::array({filletStep("f3", {pointsSet({"f2:lateral:p3"}, 3, {{1.5, 2}})})}));
    refused(above, "sets[0].variable.points[0].at (f3)");

    Json order = boxDocument(Json::array({filletStep("f3", {pointsSet({"f2:lateral:p3"}, 3, {{0.5, 2}, {0.5, 4}})})}));
    refused(order, "is not after the point before it");

    Json pointRadius = boxDocument(Json::array({filletStep("f3", {pointsSet({"f2:lateral:p3"}, 3, {{0.5, 0}})})}));
    refused(pointRadius, "sets[0].variable.points[0].radius.value (f3)");

    Json twice = boxDocument(Json::array({filletStep("f3", {filletSet({"f2:lateral:p3", "f2:lateral:p3"}, 3)})}));
    refused(twice, "names \"f2:lateral:p3\" of body b1 a second time");

    Json otherSet = boxDocument(Json::array({filletStep("f3", {filletSet({"f2:lateral:p3"}, 3), filletSet({"f2:lateral:p3"}, 2)})}));
    refused(otherSet, "that another set names");

    Json empty = boxDocument(Json::array({filletStep("f3", {})}));
    refused(empty, "a fillet needs at least one set of edges");
}

