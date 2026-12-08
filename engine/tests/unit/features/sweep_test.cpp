// The sweep step through a whole rebuild, as a client sends it: profiles of a sketch moved along a path of
// sketch curves into a new body, joined to or cut from an existing one. Volumes are checked against the formulas worked out by
// hand (Pappus for the curved paths, the mitre of a corner, the frustum of a scaled profile), the twist against the bounding
// box of an asymmetric profile, and the refusals against their problem codes.
//
// The path sketch lies on the xz plane (its u is x, its v is z) and starts at the origin, where the profile sketch lies on the xy
// plane (u is x, v is y), so a path that starts upwards leaves the profile along its normal.
#include "core/errors.hpp"
#include "features/naming_fixture.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <random>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }

// ---------------------------------------------------------------------------------------------- profile sketches

// A rectangle x0..x1 by y0..y1 with fixed corners: points q1..q4, lines m1..m4 (region "m1,m2,m3,m4").
Json block(double x0, double y0, double x1, double y1, const std::string& s = "") {
    Json sketch{{"points", Json::array({point("q" + s + "1", x0, y0), point("q" + s + "2", x1, y0), point("q" + s + "3", x1, y1), point("q" + s + "4", x0, y1)})},
                {"lines", Json::array()},
                {"circles", Json::array()},
                {"constraints", Json::array()}};
    for (int i = 1; i <= 4; ++i) {
        sketch["lines"].push_back(line("m" + s + std::to_string(i), "q" + s + std::to_string(i), "q" + s + std::to_string(i % 4 + 1)));
        sketch["constraints"].push_back(constraint("kq" + s + std::to_string(i), "fix", {"q" + s + std::to_string(i)}));
    }
    return sketch;
}
const std::string kBlock = "m1,m2,m3,m4";

// A square of side w around the origin.
Json square(double w) { return block(-w / 2, -w / 2, w / 2, w / 2); }

// ---------------------------------------------------------------------------------------------- path sketches

// An open chain of fixed points joined by lines (l1, l2 ...) and arcs (a1 ...), in the order they are added.
class Path {
public:
    Path(double u, double v) : sketch_{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"arcs", Json::array()}, {"constraints", Json::array()}} {
        last_ = add(u, v);
    }
    // A line to (u, v): the curve l<n>.
    Path& to(double u, double v) {
        const std::string end = add(u, v);
        sketch_["lines"].push_back(line("l" + std::to_string(++lines_), last_, end));
        last_ = end;
        return *this;
    }
    // An arc about (cu, cv) to (u, v), counter-clockwise or clockwise as drawn along the path; the curve a<n> itself always runs counter-clockwise.
    Path& arc(double cu, double cv, double u, double v, bool counterClockwise) {
        const std::string centre = add(cu, cv);
        const std::string end = add(u, v);
        sketch_["arcs"].push_back(Json{{"id", "a" + std::to_string(++arcs_)},
                                       {"center", centre},
                                       {"start", counterClockwise ? last_ : end},
                                       {"end", counterClockwise ? end : last_},
                                       {"construction", false}});
        last_ = end;
        return *this;
    }
    const Json& sketch() const { return sketch_; }

private:
    std::string add(double u, double v) {
        const std::string id = "pp" + std::to_string(++points_);
        sketch_["points"].push_back(point(id, u, v));
        sketch_["constraints"].push_back(constraint("kp" + std::to_string(points_), "fix", {id}));
        return id;
    }
    Json sketch_;
    std::string last_;
    int points_ = 0, lines_ = 0, arcs_ = 0;
};

Json curve(const char* id, const char* sketch = "f2") { return {{"kind", "sketchCurve"}, {"sketch", sketch}, {"curve", id}}; }

Json sweepStep(const std::string& id, const std::string& sketch, const std::string& region, const Json& path, const std::string& orientation = "frenet",
               const std::string& operation = "newBody", const std::string& body = "b1") {
    return {{"id", id},
            {"type", "sweep"},
            {"name", id},
            {"component", "root"},
            {"profiles", Json::array({{{"sketch", sketch}, {"region", region}}})},
            {"path", path},
            {"orientation", orientation},
            {"operation", operation},
            {"body", body}};
}

// The profile sketch f1 (xy plane), the path sketch f2 (xz plane) and the sweep f3 into the new body b1.
Json sweepDocument(const Json& profile, const std::string& region, const Path& path, const Json& refs, const std::string& orientation = "frenet", double twist = 0.0,
                   double scale = 1.0) {
    Json step = sweepStep("f3", "f1", region, refs, orientation);
    if (twist != 0.0) step["twist"] = deg(twist);
    if (scale != 1.0) step["scale"] = Json{{"value", scale}};
    return document(Json::array({sketchStep("f1", profile), sketchStep("f2", path.sketch(), "xz"), step}), Json::array({body("b1", "f3")}));
}

// Every curve of the path in the order given.
Json chain(const std::vector<const char*>& ids) {
    Json refs = Json::array();
    for (const char* id : ids) refs.push_back(curve(id));
    return refs;
}

Path straight(double length) {
    Path p(0, 0);
    p.to(0, length);
    return p;
}

void checkValid(const Reply& r, int solids = 1) {
    const Json& s = stepResult(r, "f3");
    INFO("step f3: " << s.dump());
    REQUIRE(s["state"] == "ok");
    CHECK(s["check"]["valid"] == true);
    CHECK(s["check"]["solids"] == solids);
}

double coordinate(const Reply& r, const char* end, const char* axis) { return bodyResult(r, "b1")["bbox"][end][axis].get<double>(); }

// A quarter turn about (30, 40) from the point (0, 40) (going up) to (30, 70) (going right).
Path lineArcLine() {
    Path p(0, 0);
    p.to(0, 40).arc(30, 40, 30, 70, false).to(80, 70);
    return p;
}
const double kLineArcLine = 40.0 + 30.0 * kPi / 2.0 + 50.0;

} // namespace

TEST_CASE("sweep: a square along a straight line is a prism, caps and sides carry the curve and the element") {
    Client c;
    const Reply r = c.sync(sweepDocument(square(10), kBlock, straight(100), chain({"l1"})));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    CHECK(volumeOf(r, "b1") == doctest::Approx(10000.0).epsilon(1e-9));
    CHECK(faceNames(r, "b1") == std::set<std::string>{"f3:start", "f3:end", "f3:side:m1:l1", "f3:side:m2:l1", "f3:side:m3:l1", "f3:side:m4:l1"});
    const auto edges = edgeNames(r, "b1");
    for (const char* m : {"m1", "m2", "m3", "m4"}) {
        CHECK(edges.count(std::string("f3:start:") + m) == 1);
        CHECK(edges.count(std::string("f3:end:") + m) == 1);
    }
    for (const char* q : {"q1", "q2", "q3", "q4"}) {
        CHECK(edges.count(std::string("f3:lateral:") + q + ":l1") == 1);
        CHECK(vertexNames(r, "b1").count(std::string("f3:start:") + q) == 1);
        CHECK(vertexNames(r, "b1").count(std::string("f3:end:") + q) == 1);
    }
    // The start cap lies where the profile is, the end cap where the path ends.
    const FacePlane start = facePlaneOf(r, "b1", "f3:start"), end = facePlaneOf(r, "b1", "f3:end");
    CHECK(start.point.Z() == doctest::Approx(0.0));
    CHECK(start.normal.Z() == doctest::Approx(-1.0));
    CHECK(end.point.Z() == doctest::Approx(100.0));
    CHECK(end.normal.Z() == doctest::Approx(1.0));
    CHECK(coordinate(r, "max", "z") == doctest::Approx(100.0));
}

TEST_CASE("sweep: the profile beside the path, or a corner at the path, sweeps where it is") {
    Client c;
    // A corner of the profile on the path.
    const Reply corner = c.sync(sweepDocument(block(0, 0, 10, 10), kBlock, straight(100), chain({"l1"})));
    REQUIRE(corner.header["outcome"] == "ok");
    checkValid(corner);
    CHECK(volumeOf(corner, "b1") == doctest::Approx(10000.0).epsilon(1e-9));
    CHECK(coordinate(corner, "min", "x") == doctest::Approx(0.0));
    CHECK(coordinate(corner, "max", "x") == doctest::Approx(10.0));
    // The profile away from the path: the sweep keeps its distance.
    const Reply beside = c.sync(sweepDocument(block(30, 0, 40, 10), kBlock, straight(100), chain({"l1"})));
    REQUIRE(beside.header["outcome"] == "ok");
    checkValid(beside);
    CHECK(volumeOf(beside, "b1") == doctest::Approx(10000.0).epsilon(1e-9));
    CHECK(coordinate(beside, "min", "x") == doctest::Approx(30.0));
    CHECK(coordinate(beside, "max", "z") == doctest::Approx(100.0));
}

TEST_CASE("sweep: a path drawn downwards, towards the profile, sweeps the same body") {
    Client c;
    Path down(0, 100);
    down.to(0, 0);
    const Reply r = c.sync(sweepDocument(square(10), kBlock, down, chain({"l1"})));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    CHECK(volumeOf(r, "b1") == doctest::Approx(10000.0).epsilon(1e-9));
    CHECK(coordinate(r, "min", "z") == doctest::Approx(0.0));
    CHECK(coordinate(r, "max", "z") == doctest::Approx(100.0));
    // The start of the path is its upper end.
    CHECK(facePlaneOf(r, "b1", "f3:start").point.Z() == doctest::Approx(100.0));
    CHECK(facePlaneOf(r, "b1", "f3:end").point.Z() == doctest::Approx(0.0));
}

TEST_CASE("sweep: a path of two lines is mitred at the corner, the offset of the profile shortens or lengthens the inside") {
    Client c;
    Path elbow(0, 0);
    elbow.to(0, 50).to(60, 50);
    // Centred: both lengths, whatever the mitre.
    const Reply centred = c.sync(sweepDocument(square(10), kBlock, elbow, chain({"l1", "l2"})));
    REQUIRE(centred.header["outcome"] == "ok");
    checkValid(centred);
    CHECK(volumeOf(centred, "b1") == doctest::Approx(100.0 * 110.0).epsilon(1e-9));
    const auto faces = faceNames(centred, "b1");
    CHECK(faces.count("f3:side:m1:l1") == 1);
    CHECK(faces.count("f3:side:m1:l2") == 1);
    CHECK(faces.size() == 10);
    // The profile on the inside of the turn (the path turns towards +x): the mitre cuts 2 * 5 * tan(45 deg) off the middle line.
    const Reply inside = c.sync(sweepDocument(block(0, -5, 10, 5), kBlock, elbow, chain({"l1", "l2"})));
    REQUIRE(inside.header["outcome"] == "ok");
    checkValid(inside);
    CHECK(volumeOf(inside, "b1") == doctest::Approx(100.0 * (110.0 - 10.0)).epsilon(1e-9));
    // On the outside of the turn it adds as much.
    const Reply outside = c.sync(sweepDocument(block(-10, -5, 0, 5), kBlock, elbow, chain({"l1", "l2"})));
    REQUIRE(outside.header["outcome"] == "ok");
    checkValid(outside);
    CHECK(volumeOf(outside, "b1") == doctest::Approx(100.0 * (110.0 + 10.0)).epsilon(1e-9));
    // The chain in the other direction: from the far end back to the profile, which now sits at its end.
    Path back(60, 50);
    back.to(0, 50).to(0, 0);
    const Reply reversed = c.sync(sweepDocument(square(10), kBlock, back, chain({"l1", "l2"})));
    REQUIRE(reversed.header["outcome"] == "ok");
    checkValid(reversed);
    CHECK(volumeOf(reversed, "b1") == doctest::Approx(100.0 * 110.0).epsilon(1e-9));
}

TEST_CASE("sweep: a path of line, arc and line follows it smoothly, with the offset of the profile worked out by Pappus") {
    Client c;
    const Reply centred = c.sync(sweepDocument(square(10), kBlock, lineArcLine(), chain({"l1", "a1", "l2"})));
    REQUIRE(centred.header["outcome"] == "ok");
    checkValid(centred);
    CHECK(volumeOf(centred, "b1") == doctest::Approx(100.0 * kLineArcLine).epsilon(1e-6));
    // Three elements: a side face per curve and element, no more.
    CHECK(faceNames(centred, "b1").size() == 2 + 4 * 3);
    CHECK(faceNames(centred, "b1").count("f3:side:m1:a1") == 1);
    // The profile on the inside of the arc (towards its centre) loses a quarter turn times its offset: 100 * (L - pi/2 * 5).
    const Reply inside = c.sync(sweepDocument(block(0, -5, 10, 5), kBlock, lineArcLine(), chain({"l1", "a1", "l2"})));
    REQUIRE(inside.header["outcome"] == "ok");
    checkValid(inside);
    CHECK(volumeOf(inside, "b1") == doctest::Approx(100.0 * (kLineArcLine - kPi / 2.0 * 5.0)).epsilon(1e-6));
    // On the outside it gains as much.
    const Reply outside = c.sync(sweepDocument(block(-10, -5, 0, 5), kBlock, lineArcLine(), chain({"l1", "a1", "l2"})));
    REQUIRE(outside.header["outcome"] == "ok");
    CHECK(volumeOf(outside, "b1") == doctest::Approx(100.0 * (kLineArcLine + kPi / 2.0 * 5.0)).epsilon(1e-6));
    // A circle profile along the same path.
    const Reply round = c.sync(sweepDocument(disc("1", 0, 0, 4), "c1", lineArcLine(), chain({"l1", "a1", "l2"})));
    REQUIRE(round.header["outcome"] == "ok");
    checkValid(round);
    CHECK(volumeOf(round, "b1") == doctest::Approx(kPi * 16.0 * kLineArcLine).epsilon(1e-6));
}

TEST_CASE("sweep: a profile with a hole sweeps a tube, the wall of the hole carries its own curve") {
    Client c;
    Json ring = block(-10, -10, 10, 10);
    ring["circles"].push_back(Json{{"id", "c9"}, {"center", "q9"}, {"radius", 4.0}, {"construction", false}});
    ring["points"].push_back(point("q9", 0, 0));
    ring["constraints"].push_back(constraint("kq9", "fix", {"q9"}));
    const Reply r = c.sync(sweepDocument(ring, "m1,m2,m3,m4|c9", straight(100), chain({"l1"})));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    CHECK(volumeOf(r, "b1") == doctest::Approx((400.0 - kPi * 16.0) * 100.0).epsilon(1e-9));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f3:side:c9:l1") == 1);
    CHECK(faces.count("f3:start") == 1);
    CHECK(faces.count("f3:end") == 1);
    CHECK(faces.size() == 2 + 4 + 1);
}

TEST_CASE("sweep: a closed path has no caps") {
    Client c;
    // A circle of radius 40 about the origin in the xy plane; the profile stands on it at (40, 0, 0), in the xz plane.
    const Json pathSketch = disc("p", 0, 0, 40);
    Json step = sweepStep("f3", "f1", kBlock, Json::array({curve("cp")}));
    const auto build = [&](const Json& s) { return document(Json::array({sketchStep("f1", block(35, -5, 45, 5), "xz"), sketchStep("f2", pathSketch, "xy"), s}), Json::array({body("b1", "f3")})); };
    const Reply r = c.sync(build(step));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    // A scale needs a start and an end, which a closed path has not.
    step["scale"] = Json{{"value", 2.0}};
    CHECK(problemOf(c.sync(build(step)), "f3") == "unsupported_feature");
    CHECK(volumeOf(r, "b1") == doctest::Approx(100.0 * 2.0 * kPi * 40.0).epsilon(1e-6));
    CHECK(faceNames(r, "b1").count("f3:start") == 0);
    CHECK(faceNames(r, "b1").count("f3:end") == 0);
    CHECK(faceNames(r, "b1").count("f3:side:m1:cp") == 1);
    CHECK(faceNames(r, "b1").size() == 4);
}

TEST_CASE("sweep: the scale is linear along the path, over several elements too") {
    Client c;
    // Frustum: 100 / 3 * (A0 + sqrt(A0 A1) + A1).
    const Reply half = c.sync(sweepDocument(square(10), kBlock, straight(100), chain({"l1"}), "frenet", 0.0, 0.5));
    REQUIRE(half.header["outcome"] == "ok");
    checkValid(half);
    CHECK(volumeOf(half, "b1") == doctest::Approx(100.0 / 3.0 * (100.0 + 50.0 + 25.0)).epsilon(1e-6));
    // Over a path of line, arc and line the size follows the length of the path, not the parameter of its elements.
    const Reply twice = c.sync(sweepDocument(square(10), kBlock, lineArcLine(), chain({"l1", "a1", "l2"}), "frenet", 0.0, 2.0));
    REQUIRE(twice.header["outcome"] == "ok");
    checkValid(twice);
    CHECK(volumeOf(twice, "b1") == doctest::Approx(100.0 * kLineArcLine * (1.0 + 2.0 + 4.0) / 3.0).epsilon(1e-4));
    // An off-centre profile on the arc, scaled: Pappus with the size.
    const Reply offset = c.sync(sweepDocument(block(0, -5, 10, 5), kBlock, lineArcLine(), chain({"l1", "a1", "l2"}), "frenet", 0.0, 2.0));
    REQUIRE(offset.header["outcome"] == "ok");
    checkValid(offset);
    CHECK(volumeOf(offset, "b1") > 100.0 * kLineArcLine);
}

TEST_CASE("sweep: a twist turns the profile about the path, the sign is the right-hand rule along it") {
    Client c;
    // A rectangle x 0..10, y 0..4 turned by 90 degrees along 100 mm: the end section is x -4..0, y 0..10 and the middle ones lie between.
    const Reply left = c.sync(sweepDocument(block(0, 0, 10, 4), kBlock, straight(100), chain({"l1"}), "frenet", 90.0));
    REQUIRE(left.header["outcome"] == "ok");
    checkValid(left);
    CHECK(volumeOf(left, "b1") == doctest::Approx(4000.0).epsilon(1e-4));
    CHECK(coordinate(left, "min", "x") == doctest::Approx(-4.0).epsilon(1e-3));
    CHECK(coordinate(left, "max", "x") == doctest::Approx(10.0).epsilon(1e-3));
    CHECK(coordinate(left, "min", "y") == doctest::Approx(0.0).epsilon(1e-3));
    CHECK(coordinate(left, "max", "y") == doctest::Approx(std::sqrt(116.0)).epsilon(1e-3));
    // The other way round.
    const Reply right = c.sync(sweepDocument(block(0, 0, 10, 4), kBlock, straight(100), chain({"l1"}), "frenet", -90.0));
    REQUIRE(right.header["outcome"] == "ok");
    // The corner (10, 4) passes the +x axis on its way down: x reaches sqrt(116), and the corner (10, 0) ends at y = -10.
    CHECK(coordinate(right, "min", "y") == doctest::Approx(-10.0).epsilon(1e-3));
    CHECK(coordinate(right, "max", "x") == doctest::Approx(std::sqrt(116.0)).epsilon(1e-3));
    CHECK(coordinate(right, "max", "y") == doctest::Approx(4.0).epsilon(1e-3));
    // The end cap is the profile turned: its normal is the path's tangent, the start cap's the opposite.
    CHECK(facePlaneOf(left, "b1", "f3:end").normal.Z() == doctest::Approx(1.0));
}

TEST_CASE("sweep: a twist along an arc of a smooth path keeps the volume of a centred profile") {
    Client c;
    const Reply r = c.sync(sweepDocument(square(10), kBlock, lineArcLine(), chain({"l1", "a1", "l2"}), "frenet", 180.0));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    CHECK(volumeOf(r, "b1") == doctest::Approx(100.0 * kLineArcLine).epsilon(1e-3));
    // With an offset the quarter turn and the twist together: the exact formula is checked by the step itself (result_implausible otherwise).
    const Reply offset = c.sync(sweepDocument(block(0, -5, 10, 5), kBlock, lineArcLine(), chain({"l1", "a1", "l2"}), "frenet", 90.0, 1.5));
    REQUIRE(offset.header["outcome"] == "ok");
    checkValid(offset);
}

TEST_CASE("sweep fixed: the profile keeps its direction, the volume is the profile area times the displacement along its normal") {
    Client c;
    // A path that leans and bends back and never lies in the profile's plane: every section by a plane z = const is the profile moved
    // sideways, so the volume is the area times the rise whatever the path does in x.
    Path bent(0, 0);
    bent.to(0, 40).to(30, 70).to(30, 92);
    const double rise = 92.0;
    const Reply r = c.sync(sweepDocument(square(10), kBlock, bent, chain({"l1", "l2", "l3"}), "fixed"));
    INFO("reply: " << r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    // The path rises by 'rise' along the profile's normal; the sides run along the path, not along the normal.
    CHECK(volumeOf(r, "b1") == doctest::Approx(100.0 * rise).epsilon(1e-6));
    // The end cap is parallel to the start cap.
    CHECK(facePlaneOf(r, "b1", "f3:end").normal.Z() == doctest::Approx(1.0));
    CHECK(facePlaneOf(r, "b1", "f3:end").point.Z() == doctest::Approx(rise).epsilon(1e-6));
    // The same path with the size doubled along it.
    const Reply scaled = c.sync(sweepDocument(square(10), kBlock, bent, chain({"l1", "l2", "l3"}), "fixed", 0.0, 2.0));
    REQUIRE(scaled.header["outcome"] == "ok");
    checkValid(scaled);
    CHECK(volumeOf(scaled, "b1") > 100.0 * rise);
}

TEST_CASE("sweep: operations on an existing body") {
    Client c;
    // A box 60 x 40 x 10 (b1 from f2 of the box document); the sweep f5 along the path f4, up through the box, cuts a square hole.
    Json doc = boxDocument();
    Path up(30, 0);
    up.to(30, 30);
    doc["timeline"].push_back(sketchStep("f3", suffixed(block(25, 15, 35, 25), "c")));
    doc["timeline"].push_back(sketchStep("f4", suffixed(up.sketch(), "u"), "xz"));
    Json cut = sweepStep("f5", "f3", "m1c,m2c,m3c,m4c", Json::array({curve("l1u", "f4")}), "frenet", "cut", "b1");
    doc["timeline"].push_back(cut);
    const Reply r = c.sync(doc);
    REQUIRE(r.header["type"] == "modelResult");
    INFO("f5: " << stepResult(r, "f5").dump());
    CHECK(stateOf(r, "f5") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 40.0 * 10.0 - 100.0 * 10.0).epsilon(1e-6));
    // A sweep that cuts nothing.
    stepOf(doc, "f3")["sketch"] = suffixed(block(100, 15, 110, 25), "c");
    const Reply misses = c.sync(doc);
    CHECK(problemOf(misses, "f5") == "cut_misses");
}

TEST_CASE("sweep refuses: a path that cannot be followed, and what the kernel cannot do yet") {
    Client c;
    // A bend tighter than the profile is wide (radius 3 for a square of 10): the sweep would run into itself.
    Path tight(0, 0);
    tight.to(0, 20).arc(3, 20, 3, 23, false).to(23, 23);
    const Reply r = c.sync(sweepDocument(square(10), kBlock, tight, chain({"l1", "a1", "l2"})));
    REQUIRE(r.header["type"] == "modelResult");
    INFO("f3: " << stepResult(r, "f3").dump());
    CHECK(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "sweep_self_intersects");
    CHECK_FALSE(hasBody(r, "b1"));

    // Twist along a corner, with the fixed orientation and the scale of a closed path are named as not built.
    Path elbow(0, 0);
    elbow.to(0, 50).to(60, 50);
    CHECK(problemOf(c.sync(sweepDocument(square(10), kBlock, elbow, chain({"l1", "l2"}), "frenet", 45.0)), "f3") == "unsupported_feature");
    CHECK(problemOf(c.sync(sweepDocument(square(10), kBlock, straight(100), chain({"l1"}), "fixed", 45.0)), "f3") == "unsupported_feature");

    // A curve of the chain that does not continue the one before it.
    Path gap(0, 0);
    gap.to(0, 50);
    Json gapped = gap.sketch();
    gapped["points"].push_back(point("pq1", 20, 60));
    gapped["points"].push_back(point("pq2", 20, 90));
    gapped["constraints"].push_back(constraint("kz1", "fix", {"pq1"}));
    gapped["constraints"].push_back(constraint("kz2", "fix", {"pq2"}));
    gapped["lines"].push_back(line("l9", "pq1", "pq2"));
    Json docGap = sweepDocument(square(10), kBlock, gap, chain({"l1", "l9"}));
    stepOf(docGap, "f2")["sketch"] = gapped;
    const Reply gapReply = c.sync(docGap);
    CHECK(problemOf(gapReply, "f3") == "reference_unsuitable");
    CHECK(stepResult(gapReply, "f3")["problem"]["refs"] == Json::array({"l1", "l9"}));
}

TEST_CASE("sweep: a path element without a direction at a point is the step's reference_unsuitable naming it, never an error of the rebuild") {
    Client c;
    // A cubic spline n1 on the xz plane from the origin upwards whose first two poles coincide: it has no tangent at its start.
    Json spline{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    const double poles[4][2] = {{0, 0}, {0, 0}, {5, 30}, {0, 60}};
    Json ids = Json::array();
    for (int i = 0; i < 4; ++i) {
        const std::string id = "pn" + std::to_string(i + 1);
        spline["points"].push_back(point(id, poles[i][0], poles[i][1]));
        spline["constraints"].push_back(constraint("kn" + std::to_string(i + 1), "fix", {id}));
        ids.push_back(id);
    }
    spline["splines"] = Json::array({{{"id", "n1"}, {"degree", 3}, {"poles", ids}, {"knots", {0.0, 1.0}}, {"mults", {4, 4}}, {"construction", false}}});
    const Json doc = document(Json::array({sketchStep("f1", square(10)), sketchStep("f2", spline, "xz"), sweepStep("f3", "f1", kBlock, chain({"n1"}))}),
                              Json::array({body("b1", "f3")}));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    INFO("f2: " << stepResult(r, "f2").dump());
    INFO("f3: " << stepResult(r, "f3").dump());
    REQUIRE(stateOf(r, "f2") != "error");
    CHECK(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "reference_unsuitable");
    CHECK(stepResult(r, "f3")["problem"]["refs"] == Json::array({"n1"}));
    CHECK_FALSE(hasBody(r, "b1"));
}

TEST_CASE("sweep checks the document: orientation, scale and twist") {
    Client c;
    Json doc = sweepDocument(square(10), kBlock, straight(100), chain({"l1"}));
    stepOf(doc, "f3")["orientation"] = "sideways";
    CHECK(c.sync(doc).header["type"] == "error");
    stepOf(doc, "f3")["orientation"] = "frenet";
    stepOf(doc, "f3")["scale"] = Json{{"value", 0.0}};
    CHECK(c.sync(doc).header["type"] == "error");
    stepOf(doc, "f3")["scale"] = Json{{"value", -1.0}};
    CHECK(c.sync(doc).header["type"] == "error");
    stepOf(doc, "f3").erase("scale");
    stepOf(doc, "f3")["twist"] = Json{{"value", 45.0}, {"unit", "mm"}};
    CHECK(c.sync(doc).header["type"] == "error");
    stepOf(doc, "f3")["twist"] = deg(99999.0);
    CHECK(c.sync(doc).header["type"] == "error");
    stepOf(doc, "f3").erase("twist");
    stepOf(doc, "f3")["path"] = Json::array();
    CHECK(c.sync(doc).header["type"] == "error");
    CHECK(c.sync(sweepDocument(square(10), kBlock, straight(100), chain({"l1"}))).header["outcome"] == "ok");
}

TEST_CASE("sweep several profiles: apart they are separate solids of one body, touching they are one solid") {
    Client c;
    // Two squares side by side with a gap: two solids.
    Json apart = block(-20, -5, -10, 5, "a");
    const Json second = block(10, -5, 20, 5, "b");
    for (const char* list : {"points", "lines", "constraints"})
        for (const Json& e : second[list]) apart[list].push_back(e);
    Json step = sweepStep("f3", "f1", "ma1,ma2,ma3,ma4", chain({"l1"}));
    step["profiles"].push_back({{"sketch", "f1"}, {"region", "mb1,mb2,mb3,mb4"}});
    const Reply two = c.sync(document(Json::array({sketchStep("f1", apart), sketchStep("f2", straight(100).sketch(), "xz"), step}), Json::array({body("b1", "f3")})));
    REQUIRE(two.header["outcome"] == "ok");
    checkValid(two, 2);
    CHECK(volumeOf(two, "b1") == doctest::Approx(2.0 * 100.0 * 100.0).epsilon(1e-9));
    CHECK(faceNames(two, "b1").count("f3:start:1") == 1);
    CHECK(faceNames(two, "b1").count("f3:end:2") == 1);

    // One rectangle divided in two regions that share the line m7: one solid.
    Json divided{{"points", Json::array({point("q1", -10, -5), point("q2", 0, -5), point("q3", 10, -5), point("q4", 10, 5), point("q5", 0, 5), point("q6", -10, 5)})},
                 {"lines", Json::array()},
                 {"circles", Json::array()},
                 {"constraints", Json::array()}};
    for (int i = 1; i <= 6; ++i) {
        divided["lines"].push_back(line("m" + std::to_string(i), "q" + std::to_string(i), "q" + std::to_string(i % 6 + 1)));
        divided["constraints"].push_back(constraint("kq" + std::to_string(i), "fix", {"q" + std::to_string(i)}));
    }
    divided["lines"].push_back(line("m7", "q2", "q5"));
    Json both = sweepStep("f3", "f1", "m1,m5,m6,m7", chain({"l1"}));
    both["profiles"].push_back({{"sketch", "f1"}, {"region", "m2,m3,m4,m7"}});
    const Reply one = c.sync(document(Json::array({sketchStep("f1", divided), sketchStep("f2", straight(100).sketch(), "xz"), both}), Json::array({body("b1", "f3")})));
    REQUIRE_MESSAGE(one.header["outcome"] == "ok", stepResult(one, "f3").dump());
    checkValid(one, 1);
    CHECK(volumeOf(one, "b1") == doctest::Approx(200.0 * 100.0).epsilon(1e-9));
}

TEST_CASE("sweep joined to a body, cut from it and intersected with it") {
    Client c;
    // The box 60 x 40 x 10 (z 0..10) and a square 10 x 10 swept up from z = 0 by 30 through it (x 25..35, y 15..25): the box holds 10 of the 30.
    const auto doc = [&](const char* operation) {
        Path up(30, 0);
        up.to(30, 30);
        Json d = boxDocument();
        d["timeline"].push_back(sketchStep("f3", suffixed(block(25, 15, 35, 25), "c")));
        d["timeline"].push_back(sketchStep("f4", suffixed(up.sketch(), "u"), "xz"));
        d["timeline"].push_back(sweepStep("f5", "f3", "m1c,m2c,m3c,m4c", Json::array({curve("l1u", "f4")}), "frenet", operation, "b1"));
        return d;
    };
    const Reply joined = c.sync(doc("join"));
    REQUIRE(joined.header["outcome"] == "ok");
    CHECK(stateOf(joined, "f5") == "ok");
    CHECK(volumeOf(joined, "b1") == doctest::Approx(24000.0 + 100.0 * 20.0).epsilon(1e-6));
    CHECK(bodyResult(joined, "b1")["featureId"] == "f5");
    const Reply common = c.sync(doc("intersect"));
    REQUIRE(common.header["outcome"] == "ok");
    CHECK(volumeOf(common, "b1") == doctest::Approx(100.0 * 10.0).epsilon(1e-6));
}

TEST_CASE("sweep cancel: a cancel at any check ends the rebuild with cancelled, and the same model builds the document afterwards") {
    const Json doc = sweepDocument(square(10), kBlock, lineArcLine(), chain({"l1", "a1", "l2"}));
    Json msg{{"revision", 1}, {"document", doc}, {"purpose", "commit"}};
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);

    // How many checks the way through has (a fresh model each time: a cached build would skip the kernel work).
    int total = 0;
    {
        model::Model m;
        const auto answer = m.sync(command, [&total] { return ++total, false; });
        REQUIRE(answer.message.steps.size() == 3);
        REQUIRE(answer.message.steps[2].state == "ok");
    }
    REQUIRE(total > 3);  // the rebuild's own checks plus the kernel calls of the sweep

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
        // Nothing half-done is left in the model: the same document builds, to the volume of the theorem of Pappus.
        protocol::ModelSyncCommand next = command;
        next.revision = 2;
        const auto answer = m.sync(next, [] { return false; });
        REQUIRE(answer.message.steps.size() == 3);
        CHECK(answer.message.steps[2].state == "ok");
        REQUIRE(answer.message.bodies.size() == 1);
        CHECK(answer.message.bodies[0].volume == doctest::Approx(100.0 * kLineArcLine).epsilon(1e-6));
    }
}

TEST_CASE("sweep fuzz: 24 random profiles along random paths give a valid body or a clean problem, never a crash") {
    // A fixed seed, so a failure is the same every run. Each profile is a star-shaped polygon (corners sorted by angle round a centre, so
    // it never crosses itself) that lies beside, on or across the path's start; the path is a line, an elbow or line-arc-line; the
    // orientation, twist and scale are random where they apply.
    std::mt19937 rng(20261203u);
    auto uniform = [&rng](double lo, double hi) { return std::uniform_real_distribution<double>(lo, hi)(rng); };
    int built = 0;
    int refused = 0;
    for (int i = 0; i < 24; ++i) {
        const int corners = 3 + static_cast<int>(uniform(0, 5));  // 3..7
        const double cx = uniform(-8, 8), cy = uniform(-8, 8);
        std::vector<double> angles;
        for (int k = 0; k < corners; ++k) angles.push_back(uniform(0, 2 * kPi));
        std::sort(angles.begin(), angles.end());
        Json profile{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
        std::string region;
        for (int k = 0; k < corners; ++k) {
            const double radius = uniform(2, 8);
            const std::string id = std::to_string(k + 1);
            profile["points"].push_back(point("q" + id, cx + radius * std::cos(angles[static_cast<std::size_t>(k)]), cy + radius * std::sin(angles[static_cast<std::size_t>(k)])));
            profile["constraints"].push_back(constraint("kq" + id, "fix", {"q" + id}));
            profile["lines"].push_back(line("m" + id, "q" + id, "q" + std::to_string(k % corners + 2 > corners ? 1 : k + 2)));
            region += (region.empty() ? "" : ",") + std::string("m") + id;
        }
        const int shape = static_cast<int>(uniform(0, 3)) % 3;
        Path path(0, 0);
        std::vector<const char*> ids;
        if (shape == 0) {
            path.to(0, uniform(30, 120));
            ids = {"l1"};
        } else if (shape == 1) {
            const double first = uniform(30, 80);
            path.to(0, first).to(uniform(30, 90), first);
            ids = {"l1", "l2"};
        } else {
            path = lineArcLine();
            ids = {"l1", "a1", "l2"};
        }
        const bool fixed = uniform(0, 1) < 0.3;
        const double twist = !fixed && shape == 0 && uniform(0, 1) < 0.5 ? uniform(-200, 200) : 0.0;
        const double scale = shape != 1 && uniform(0, 1) < 0.5 ? uniform(0.3, 2.0) : 1.0;
        Client c;
        const Reply r = c.sync(sweepDocument(profile, region, path, chain(ids), fixed ? "fixed" : "frenet", twist, scale));
        INFO("profile " << i << ": " << corners << " corners, path shape " << shape << ", " << (fixed ? "fixed" : "frenet") << ", twist " << twist << ", scale " << scale);
        // A refused step makes the whole answer an "error" outcome with the problem on the step; the engine itself must answer.
        REQUIRE(r.header["type"] == "modelResult");
        const Json& st = stepResult(r, "f3");
        INFO("step f3: " << st.dump());
        if (st["state"] == "ok") {
            CHECK(st["check"]["valid"] == true);
            CHECK(volumeOf(r, "b1") > 0.0);
            ++built;
        } else {
            REQUIRE(st.contains("problem"));
            CHECK_FALSE(st["problem"]["code"].get<std::string>().empty());
            CHECK(st["problem"]["code"] != "internal");
            ++refused;
        }
    }
    INFO(built << " built, " << refused << " refused");
    CHECK(built >= 8);
}

// A side face a straight curve of the profile sweeps along a straight element of the path is flat; it must be a plane in the answer
// (BodyFace.plane), so a later step can sketch on it, extrude it or measure it like a face of an extrusion. Sides along an arc stay curved.
// The shared features/planar_faces.hpp turns flat free-form faces into planes where the kernel did not.
TEST_CASE("sweep: flat side faces are planes, along a straight line, a mitred corner and the lines of a smooth path") {
    Client c;
    const auto planar = [](const Reply& r) {
        std::set<std::string> out;
        for (const Json& f : bodyResult(r, "b1")["faces"])
            if (f.contains("plane")) out.insert(f["name"].get<std::string>());
        return out;
    };
    const Reply line = c.sync(sweepDocument(square(10), kBlock, straight(100), chain({"l1"})));
    REQUIRE(line.header["outcome"] == "ok");
    CHECK(planar(line) == faceNames(line, "b1"));

    Path elbow(0, 0);
    elbow.to(0, 50).to(60, 50);
    const Reply mitred = c.sync(sweepDocument(square(10), kBlock, elbow, chain({"l1", "l2"})));
    REQUIRE(mitred.header["outcome"] == "ok");
    CHECK(planar(mitred) == faceNames(mitred, "b1"));

    const Reply smooth = c.sync(sweepDocument(square(10), kBlock, lineArcLine(), chain({"l1", "a1", "l2"})));
    REQUIRE(smooth.header["outcome"] == "ok");
    const std::set<std::string> flat = planar(smooth);
    for (const char* m : {"m1", "m2", "m3", "m4"})
        for (const char* element : {"l1", "l2"}) CHECK_MESSAGE(flat.count(std::string("f3:side:") + m + ":" + element) == 1, m << " along " << element);
    // Along the arc two sides are cylinders and two are planes (the profile's sides in the path's plane), never more than that.
    int curved = 0;
    for (const char* m : {"m1", "m2", "m3", "m4"})
        if (!flat.count(std::string("f3:side:") + m + ":a1")) ++curved;
    CHECK(curved == 2);
    CHECK(flat.count("f3:start") == 1);
    CHECK(flat.count("f3:end") == 1);
}
