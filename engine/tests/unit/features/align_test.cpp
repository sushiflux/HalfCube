// The align step: one piece of geometry moved onto another of the same kind by the smallest motion that does it - a plane onto a
// plane (the normals opposed, or together with flip), an axis onto an axis, a point onto a point - in place and as copies; the planes and axes from body
// faces, origin planes, construction planes and construction axes; the problems it reports by name; the documents it refuses; the cache and 20 random
// pairs of faces whose result is checked against the definition (the face lies on the target plane, the normals oppose or agree).
#include "core/errors.hpp"
#include "features/naming_fixture.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"

#include <doctest/doctest.h>

#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <functional>
#include <numbers>
#include <random>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kB1 = 60.0 * 40.0 * 10.0;  // boxDocument: b1 is 60 x 40 x 10 from the origin
constexpr double kB2 = 20.0 * 10.0 * 10.0;  // the second body: 20 x 10 x 10 from the origin

Json originPlane(const char* p) { return {{"kind", "originPlane"}, {"plane", p}}; }
Json originPoint() { return {{"kind", "originPoint"}}; }
Json originAxis(const char* a) { return {{"kind", "originAxis"}, {"axis", a}}; }
Json construction(const char* step) { return {{"kind", "construction"}, {"step", step}}; }
Json faceOf(const char* body, const std::string& face) { return {{"kind", "bodyFace"}, {"face", {{"body", body}, {"face", face}}}}; }
Json cornerRef(const std::string& name, const char* b) { return {{"kind", "bodyVertex"}, {"vertex", {{"body", b}, {"vertex", name}}}}; }

Json offsetPlane(const std::string& id, const Json& plane, double distance) {
    return {{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true},
            {"definition", {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}}}};
}

Json axisThrough(const std::string& id, const Json& a, const Json& b) {
    return {{"id", id}, {"type", "constructionAxis"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", {{"kind", "twoPoints"}, {"point1", a}, {"point2", b}}}};
}

Json alignStep(const std::string& id, const Json& objects, const Json& from, const Json& to, bool flip = false, bool copy = false) {
    return {{"id", id}, {"type", "align"}, {"name", id}, {"component", "root"}, {"objects", objects}, {"from", from}, {"to", to}, {"flip", flip}, {"copy", copy}};
}

// The box b1 (f1, f2) and the second body b2 (f3, f4): 20 x 10 x 10 at the origin, then the given steps.
Json twoBodies(const Json& steps = Json::array(), const Json& extraBodies = Json::array()) {
    Json all = Json::array({sketchStep("f3", suffixed(rectangle(20, 10), "a")), profileExtrude("f4", "f3", "l1a,l2a,l3a,l4a", 10, "newBody", "b2")});
    for (const auto& s : steps) all.push_back(s);
    Json bodies = Json::array({body("b2", "f4")});
    for (const auto& b : extraBodies) bodies.push_back(b);
    return boxDocument(all, bodies);
}

struct Corner {
    std::string name;
    gp_Pnt at;
};

std::vector<Corner> cornersOf(const Reply& r, std::string_view body) {
    std::vector<Corner> out;
    for (const Json& v : bodyResult(r, body)["vertices"]) {
        const Json& p = v["point"];
        out.push_back({v["name"].get<std::string>(), gp_Pnt(p["x"].get<double>(), p["y"].get<double>(), p["z"].get<double>())});
    }
    return out;
}

std::string cornerAt(const Reply& r, std::string_view body, double x, double y, double z) {
    for (const Corner& c : cornersOf(r, body))
        if (c.at.Distance(gp_Pnt(x, y, z)) < 1e-6) return c.name;
    FAIL("no corner at " << x << ", " << y << ", " << z << " on body " << body);
    return {};
}

// The range of the body along the axes (from its corners): {xmin, xmax, ymin, ymax, zmin, zmax}.
struct Range {
    double lo[3] = {1e300, 1e300, 1e300};
    double hi[3] = {-1e300, -1e300, -1e300};
};
Range rangeOf(const Reply& r, std::string_view body) {
    Range out;
    for (const Corner& c : cornersOf(r, body)) {
        const double v[3] = {c.at.X(), c.at.Y(), c.at.Z()};
        for (int i = 0; i < 3; ++i) {
            out.lo[i] = std::min(out.lo[i], v[i]);
            out.hi[i] = std::max(out.hi[i], v[i]);
        }
    }
    return out;
}

void checkRange(const Reply& r, std::string_view body, double x0, double x1, double y0, double y1, double z0, double z1) {
    const Range g = rangeOf(r, body);
    INFO("body " << body);
    CHECK(g.lo[0] == doctest::Approx(x0));
    CHECK(g.hi[0] == doctest::Approx(x1));
    CHECK(g.lo[1] == doctest::Approx(y0));
    CHECK(g.hi[1] == doctest::Approx(y1));
    CHECK(g.lo[2] == doctest::Approx(z0));
    CHECK(g.hi[2] == doctest::Approx(z1));
}

void refused(const Json& doc, const std::string& text, const char* code = "bad_document") {
    INFO(text);
    Client c;
    const Reply r = c.sync(doc);
    CHECK(r.header["type"] == "error");
    CHECK(r.header["code"] == code);
    CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
}

} // namespace

// ---------------------------------------------------------------------------------------------- plane onto plane

TEST_CASE("align: a plane onto a plane, the normals opposed - a face onto a face that looks the other way moves along the normal only") {
    Client c;
    // The bottom face of b2 (z = 0, looking down) onto the top face of b1 (z = 10, looking up): they already oppose, b2 only moves up by 10.
    const Reply r = c.sync(twoBodies(Json::array({alignStep("f5", Json::array({"b2"}), faceOf("b2", "f4:start"), faceOf("b1", "f2:end"))})));
    REQUIRE(r.header["outcome"] == "ok");
    REQUIRE(stateOf(r, "f5") == "ok");
    CHECK(volumeOf(r, "b2") == doctest::Approx(kB2).epsilon(1e-9));
    checkRange(r, "b2", 0, 20, 0, 10, 10, 20);
    CHECK(bodyResult(r, "b2")["featureId"] == "f5");
    // The target did not move, and both keep their names.
    checkRange(r, "b1", 0, 60, 0, 40, 0, 10);
    CHECK(faceNames(r, "b2").size() == 6);
    CHECK(faceNames(r, "b2").count("f4:start") == 1);
    const FacePlane from = facePlaneOf(r, "b2", "f4:start");
    CHECK(from.point.Z() == doctest::Approx(10.0));
    CHECK(from.normal.Z() == doctest::Approx(-1.0));
    CHECK(stepResult(r, "f5")["check"]["valid"] == true);
}

TEST_CASE("align: a face that looks the same way is turned over to oppose the target; with flip it only moves") {
    Client c;
    // The top face of b2 (z = 10, up) onto the top face of b1 (z = 10, up): not flipped, b2 turns over; its material then lies above the plane (z 10..20).
    const Reply turned = c.sync(twoBodies(Json::array({alignStep("f5", Json::array({"b2"}), faceOf("b2", "f4:end"), faceOf("b1", "f2:end"))})));
    REQUIRE(stateOf(turned, "f5") == "ok");
    const FacePlane top = facePlaneOf(turned, "b2", "f4:end");
    CHECK(top.point.Z() == doctest::Approx(10.0));
    CHECK(top.normal.Z() == doctest::Approx(-1.0));
    const Range g = rangeOf(turned, "b2");
    CHECK(g.lo[2] == doctest::Approx(10.0));
    CHECK(g.hi[2] == doctest::Approx(20.0));
    CHECK(volumeOf(turned, "b2") == doctest::Approx(kB2).epsilon(1e-9));

    // With flip the normals agree: nothing to turn, and b2's top is already on that plane: the body does not move at all.
    const Reply flipped = c.sync(twoBodies(Json::array({alignStep("f5", Json::array({"b2"}), faceOf("b2", "f4:end"), faceOf("b1", "f2:end"), true)})));
    REQUIRE(stateOf(flipped, "f5") == "ok");
    checkRange(flipped, "b2", 0, 20, 0, 10, 0, 10);
    CHECK(facePlaneOf(flipped, "b2", "f4:end").normal.Z() == doctest::Approx(1.0));

    // From the bottom of b2 (down) onto the top of b1 (up) with flip: b2 turns over so that its bottom looks up, and stands on the plane z = 10 from below.
    const Reply under = c.sync(twoBodies(Json::array({alignStep("f5", Json::array({"b2"}), faceOf("b2", "f4:start"), faceOf("b1", "f2:end"), true)})));
    REQUIRE(stateOf(under, "f5") == "ok");
    CHECK(facePlaneOf(under, "b2", "f4:start").normal.Z() == doctest::Approx(1.0));
    CHECK(facePlaneOf(under, "b2", "f4:start").point.Z() == doctest::Approx(10.0));
    CHECK(rangeOf(under, "b2").hi[2] == doctest::Approx(10.0));
    CHECK(rangeOf(under, "b2").lo[2] == doctest::Approx(0.0));
}

TEST_CASE("align: a face onto a side face of another body by the smallest turn; origin planes and construction planes are planes too") {
    Client c;
    // The top of b2 (up) onto the side x = 60 of b1 (looking +x): b2 turns by a quarter about the Y direction and stands against the side, material at x 60..70.
    const Reply side = c.sync(twoBodies(Json::array({alignStep("f5", Json::array({"b2"}), faceOf("b2", "f4:end"), faceOf("b1", "f2:side:l2"))})));
    REQUIRE(stateOf(side, "f5") == "ok");
    const FacePlane on = facePlaneOf(side, "b2", "f4:end");
    CHECK(on.point.X() == doctest::Approx(60.0));
    CHECK(on.normal.X() == doctest::Approx(-1.0));
    CHECK(rangeOf(side, "b2").lo[0] == doctest::Approx(60.0));
    CHECK(rangeOf(side, "b2").hi[0] == doctest::Approx(70.0));
    // The turn is about Y: the y range does not change.
    CHECK(rangeOf(side, "b2").lo[1] == doctest::Approx(0.0));
    CHECK(rangeOf(side, "b2").hi[1] == doctest::Approx(10.0));
    CHECK(volumeOf(side, "b2") == doctest::Approx(kB2).epsilon(1e-9));

    // Onto an origin plane: the bottom of b1 (z = 0) onto the plane yz would stand b1 against it. The normal of yz is +X, so b1's bottom looks -X afterwards.
    const Reply origin = c.sync(boxDocument(Json::array({alignStep("f3", Json::array({"b1"}), faceOf("b1", "f2:start"), originPlane("yz"))})));
    REQUIRE(stateOf(origin, "f3") == "ok");
    const FacePlane bottom = facePlaneOf(origin, "b1", "f2:start");
    CHECK(bottom.point.X() == doctest::Approx(0.0));
    CHECK(bottom.normal.X() == doctest::Approx(-1.0));

    // Onto a construction plane 50 above the ground: b2's bottom (down) is already opposed to it, so b2 lifts by 50.
    const Reply lifted = c.sync(twoBodies(Json::array({offsetPlane("f5", originPlane("xy"), 50), alignStep("f6", Json::array({"b2"}), faceOf("b2", "f4:start"), construction("f5"))})));
    REQUIRE(stateOf(lifted, "f6") == "ok");
    checkRange(lifted, "b2", 0, 20, 0, 10, 50, 60);

    // From an origin plane onto a face (a plane need not belong to an object): the whole body moves like the plane would. The plane xy onto the top of b1:
    // the plane looks up as the face does, so the body turns over with it (a half turn about the origin) and the plane goes up by 10: the body ends between
    // z = 0 and z = 10. Which horizontal axis the half turn is about is the kernel frame's choice and not asked.
    const Reply planeToFace = c.sync(boxDocument(Json::array({alignStep("f3", Json::array({"b1"}), originPlane("xy"), faceOf("b1", "f2:end"))})));
    REQUIRE(stateOf(planeToFace, "f3") == "ok");
    CHECK(volumeOf(planeToFace, "b1") == doctest::Approx(kB1).epsilon(1e-9));
    CHECK(rangeOf(planeToFace, "b1").lo[2] == doctest::Approx(0.0));
    CHECK(rangeOf(planeToFace, "b1").hi[2] == doctest::Approx(10.0));
}

// ---------------------------------------------------------------------------------------------- axis onto axis, point onto point

TEST_CASE("align: an axis onto an axis turns the direction onto the direction and moves the axis onto the line; flip reverses it") {
    Client c;
    const Reply boxes = c.sync(twoBodies());
    // b2's edge from (0, 0, 0) to (20, 0, 0) (along +X) and b1's edge from (0, 0, 0) to (0, 40, 0) (along +Y).
    const std::string b2o = cornerAt(boxes, "b2", 0, 0, 0), b2x = cornerAt(boxes, "b2", 20, 0, 0);
    const std::string b1o = cornerAt(boxes, "b1", 0, 0, 0), b1y = cornerAt(boxes, "b1", 0, 40, 0), b1x = cornerAt(boxes, "b1", 60, 40, 10), b1xo = cornerAt(boxes, "b1", 0, 40, 10);
    const auto steps = [&](bool flip, const std::string& a, const std::string& b) {
        return Json::array({axisThrough("f5", cornerRef(b2o, "b2"), cornerRef(b2x, "b2")), axisThrough("f6", cornerRef(a, "b1"), cornerRef(b, "b1")),
                            alignStep("f7", Json::array({"b2"}), construction("f5"), construction("f6"), flip)});
    };
    // +X onto +Y: a quarter turn about Z, (x, y) goes to (-y, x): b2 at x -10..0, y 0..20.
    const Reply quarter = c.sync(twoBodies(steps(false, b1o, b1y)));
    REQUIRE(stateOf(quarter, "f7") == "ok");
    checkRange(quarter, "b2", -10, 0, 0, 20, 0, 10);
    // flip: +X onto -Y: a quarter turn the other way, (x, y) goes to (y, -x): b2 at x 0..10, y -20..0.
    const Reply back = c.sync(twoBodies(steps(true, b1o, b1y)));
    REQUIRE(stateOf(back, "f7") == "ok");
    checkRange(back, "b2", 0, 10, -20, 0, 0, 10);
    // A parallel axis: the edge of b1 from (0, 40, 10) to (60, 40, 10) is along +X as b2's: a pure move by (0, 40, 10).
    const Reply parallel = c.sync(twoBodies(steps(false, b1xo, b1x)));
    REQUIRE(stateOf(parallel, "f7") == "ok");
    checkRange(parallel, "b2", 0, 20, 40, 50, 10, 20);
    CHECK(volumeOf(parallel, "b2") == doctest::Approx(kB2).epsilon(1e-9));

    // An origin axis is an axis too: b2's X edge onto the Z axis stands it up.
    const Reply up = c.sync(twoBodies(Json::array({axisThrough("f5", cornerRef(b2o, "b2"), cornerRef(b2x, "b2")), alignStep("f6", Json::array({"b2"}), construction("f5"), originAxis("z"))})));
    REQUIRE(stateOf(up, "f6") == "ok");
    CHECK(rangeOf(up, "b2").hi[2] == doctest::Approx(20.0));
    CHECK(rangeOf(up, "b2").lo[2] == doctest::Approx(0.0));
}

TEST_CASE("align: a point onto a point is a move by the vector between them") {
    Client c;
    const Reply boxes = c.sync(twoBodies());
    const std::string corner = cornerAt(boxes, "b2", 20, 10, 10), target = cornerAt(boxes, "b1", 60, 40, 0);
    const Reply r = c.sync(twoBodies(Json::array({alignStep("f5", Json::array({"b2"}), cornerRef(corner, "b2"), cornerRef(target, "b1"))})));
    REQUIRE(stateOf(r, "f5") == "ok");
    // (20, 10, 10) goes to (60, 40, 0): by (40, 30, -10).
    checkRange(r, "b2", 40, 60, 30, 40, -10, 0);
    // The origin point is a point.
    const Reply toOrigin = c.sync(twoBodies(Json::array({alignStep("f5", Json::array({"b2"}), cornerRef(corner, "b2"), originPoint())})));
    checkRange(toOrigin, "b2", -20, 0, -10, 0, -10, 0);
    // flip has nothing to say for points: it changes nothing.
    const Reply flipped = c.sync(twoBodies(Json::array({alignStep("f5", Json::array({"b2"}), cornerRef(corner, "b2"), originPoint(), true)})));
    checkRange(flipped, "b2", -20, 0, -10, 0, -10, 0);
}

// ---------------------------------------------------------------------------------------------- copies and groups

TEST_CASE("align with copy: the body stays and a copy is made onto the target, named <name>@<step>; several objects move as one group") {
    Client c;
    const Reply plain = c.sync(twoBodies());
    const Reply r = c.sync(twoBodies(Json::array({alignStep("f5", Json::array({"b2"}), faceOf("b2", "f4:start"), faceOf("b1", "f2:end"), false, true)}), Json::array({body("b3", "f5")})));
    REQUIRE(r.header["outcome"] == "ok");
    REQUIRE(stateOf(r, "f5") == "ok");
    CHECK(meshKeyOf(r, "b2") == meshKeyOf(plain, "b2"));
    checkRange(r, "b2", 0, 20, 0, 10, 0, 10);
    checkRange(r, "b3", 0, 20, 0, 10, 10, 20);
    CHECK(bodyResult(r, "b3")["featureId"] == "f5");
    CHECK(volumeOf(r, "b3") == doctest::Approx(kB2).epsilon(1e-9));
    CHECK(faceNames(r, "b3").count("f4:start@f5") == 1);
    CHECK(faceNames(r, "b3").size() == 6);
    for (const std::string& n : faceNames(r, "b3")) CHECK(n.ends_with("@f5"));
    CHECK(facePlaneOf(r, "b3", "f4:start@f5").point.Z() == doctest::Approx(10.0));

    // Two objects as one group: b2 and b1 both go 50 up (the plane z = 50, b2's bottom looks down already).
    const Reply group = c.sync(twoBodies(Json::array({offsetPlane("f5", originPlane("xy"), 50), alignStep("f6", Json::array({"b2", "b1"}), faceOf("b2", "f4:start"), construction("f5"))})));
    REQUIRE(stateOf(group, "f6") == "ok");
    checkRange(group, "b2", 0, 20, 0, 10, 50, 60);
    checkRange(group, "b1", 0, 60, 0, 40, 50, 60);
    // As copies of both, b3 of b2 and b4 of b1 in the order of the objects; the originals stay.
    const Reply copies = c.sync(twoBodies(Json::array({offsetPlane("f5", originPlane("xy"), 50), alignStep("f6", Json::array({"b2", "b1"}), faceOf("b2", "f4:start"), construction("f5"), false, true)}),
                                          Json::array({body("b3", "f6"), body("b4", "f6")})));
    REQUIRE(stateOf(copies, "f6") == "ok");
    checkRange(copies, "b3", 0, 20, 0, 10, 50, 60);
    checkRange(copies, "b4", 0, 60, 0, 40, 50, 60);
    checkRange(copies, "b2", 0, 20, 0, 10, 0, 10);
    checkRange(copies, "b1", 0, 60, 0, 40, 0, 10);
    CHECK(faceNames(copies, "b4").count("f2:end@f6") == 1);
}

// ---------------------------------------------------------------------------------------------- problems and refusals

TEST_CASE("align: problems by name; a part that is gone is reference_lost at from or to, a failed step before it is upstream_failed, too far is extent_exceeded") {
    Client c;
    const Reply lostFrom = c.sync(twoBodies(Json::array({alignStep("f5", Json::array({"b2"}), faceOf("b2", "f4:side:l9"), faceOf("b1", "f2:end"))})));
    checkLost(lostFrom, "f5", "from");
    checkRange(lostFrom, "b2", 0, 20, 0, 10, 0, 10);
    const Reply lostTo = c.sync(twoBodies(Json::array({alignStep("f5", Json::array({"b2"}), faceOf("b2", "f4:start"), faceOf("b1", "f2:side:l9"))})));
    checkLost(lostTo, "f5", "to");

    // A construction plane whose own step failed (an offset beyond the model): upstream_failed names it.
    const Reply upstream = c.sync(twoBodies(Json::array({offsetPlane("f5", originPlane("xy"), 800000), alignStep("f6", Json::array({"b2"}), faceOf("b2", "f4:start"), construction("f5"))})));
    // 800000 is beyond the extent of 500000: refused with the document or failed by name; either way b2 does not move.
    if (upstream.header["type"] == "modelResult") {
        CHECK(problemOf(upstream, "f6") == "upstream_failed");
        checkRange(upstream, "b2", 0, 20, 0, 10, 0, 10);
    } else {
        CHECK(upstream.header["code"] == "limit_exceeded");
    }

    // A plane 499995 above the ground: b2 would reach 500005.
    const Reply far = c.sync(twoBodies(Json::array({offsetPlane("f5", originPlane("xy"), 499995), alignStep("f6", Json::array({"b2"}), faceOf("b2", "f4:start"), construction("f5"))})));
    CHECK(problemOf(far, "f6") == "extent_exceeded");
    CHECK(stepResult(far, "f6")["problem"]["values"]["extent"].get<double>() == doctest::Approx(500005.0));
    checkRange(far, "b2", 0, 20, 0, 10, 0, 10);
    // 499980 is fine: b2 reaches 499990.
    const Reply near = c.sync(twoBodies(Json::array({offsetPlane("f5", originPlane("xy"), 499980), alignStep("f6", Json::array({"b2"}), faceOf("b2", "f4:start"), construction("f5"))})));
    CHECK(stateOf(near, "f6") == "ok");

    // A face that is not flat is no plane: the step fails by name (the reference is unsuitable), and b2 stays.
    const Json hole = sketchStep("f5", disc("h", 30, 20, 5));
    const Json drill = profileExtrude("f6", "f5", "ch", 10, "cut", "b1");
    const Reply round = c.sync(twoBodies(Json::array({hole, drill, alignStep("f7", Json::array({"b2"}), faceOf("b2", "f4:start"), faceOf("b1", "f6:side:ch"))})));
    CHECK(stateOf(round, "f7") == "error");
    CHECK(problemOf(round, "f7") == "face_not_planar");
    checkRange(round, "b2", 0, 20, 0, 10, 0, 10);
}

TEST_CASE("align: documents the engine refuses, each with the field and the reason") {
    const auto with = [](const std::function<void(Json&)>& change, const Json& extra = Json::array()) {
        Json a = alignStep("f5", Json::array({"b2"}), faceOf("b2", "f4:start"), faceOf("b1", "f2:end"));
        change(a);
        return twoBodies(Json::array({a}), extra);
    };
    refused(with([](Json& a) { a["objects"] = Json::array(); }), "has 0 bodies; it needs at least 1");
    refused(with([](Json& a) { a["objects"] = Json::array({"b2", "b2"}); }), "names the body \"b2\" a second time");
    refused(with([](Json& a) { a["objects"] = Json::array({"b9"}); }), "b9");
    refused(with([](Json& a) { a["copy"] = true; }), "copies 1 bodies, but the components list 0 bodies created by it");
    refused(with([](Json&) {}, Json::array({body("b3", "f5")})), "b3");
    // from and to are of the same kind: a plane needs a plane, an axis an axis, a point a point.
    refused(with([](Json& a) { a["to"] = originAxis("z"); }), "to");
    refused(with([](Json& a) { a["to"] = originPoint(); }), "to");
    refused(with([](Json& a) { a["from"] = originPoint(); a["to"] = originAxis("z"); }), "to");
    // A body face can be a point (the centre of a sphere or torus): a point onto a flat face loads, and the step fails by name.
    {
        Client c;
        const Reply r = c.sync(with([](Json& a) { a["from"] = originPoint(); }));
        CHECK(problemOf(r, "f5") == "reference_unsuitable");
        CHECK(stepResult(r, "f5")["problem"]["reference"]["field"] == "to");
    }
    refused(with([](Json& a) { a["from"] = originAxis("x"); a["to"] = originPlane("xy"); }), "to");
    // A 3D curve is a curve and nothing else: as an axis it is refused on either side, with its own words.
    refused(with([](Json& a) { a["from"] = Json{{"kind", "curve3d"}, {"step", "f1"}}; a["to"] = originAxis("z"); }), "a 3D curve");
    refused(with([](Json& a) { a["from"] = originAxis("x"); a["to"] = Json{{"kind", "curve3d"}, {"step", "f1"}}; }), "a 3D curve");
    // A construction plane before the step is a plane; a step that is not one is not.
    refused(with([](Json& a) { a["to"] = construction("f1"); }), "f1");
    refused(with([](Json& a) { a["to"] = construction("f9"); }), "f9");
}

// ---------------------------------------------------------------------------------------------- cache

TEST_CASE("align: the cache keeps the step while nothing changed; it rebuilds when flip, the target or the source changes") {
    Client c;
    const Json doc = twoBodies(Json::array({offsetPlane("f5", originPlane("xy"), 20), alignStep("f6", Json::array({"b2"}), faceOf("b2", "f4:start"), construction("f5"))}));
    const Reply first = c.sync(doc);
    REQUIRE(stateOf(first, "f6") == "ok");
    checkRange(first, "b2", 0, 20, 0, 10, 20, 30);
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f6").value("cached", false));
    CHECK(again.payload == first.payload);

    // The plane moves: the step is built again and b2 follows.
    Json moved = doc;
    stepOf(moved, "f5")["definition"]["distance"] = mm(35);
    const Reply shifted = c.sync(moved);
    CHECK_FALSE(stepResult(shifted, "f6").value("cached", false));
    checkRange(shifted, "b2", 0, 20, 0, 10, 35, 45);

    // flip: the normals must agree now, b2's bottom looks down and the plane up, so b2 turns over: its bottom looks up on the plane z = 20 and b2 lies below it.
    Json flipped = doc;
    stepOf(flipped, "f6")["flip"] = true;
    const Reply other = c.sync(flipped);
    CHECK_FALSE(stepResult(other, "f6").value("cached", false));
    REQUIRE(stateOf(other, "f6") == "ok");
    CHECK(facePlaneOf(other, "b2", "f4:start").normal.Z() == doctest::Approx(1.0));
    CHECK(rangeOf(other, "b2").hi[2] == doctest::Approx(20.0));
    CHECK(rangeOf(other, "b2").lo[2] == doctest::Approx(10.0));
}

// ---------------------------------------------------------------------------------------------- cancel and fuzz

TEST_CASE("align cancel: a cancel at any check ends the rebuild with cancelled, and the same model builds the document afterwards") {
    const Json doc = twoBodies(Json::array({alignStep("f5", Json::array({"b2"}), faceOf("b2", "f4:end"), faceOf("b1", "f2:side:l2")),
                                            alignStep("f6", Json::array({"b2"}), faceOf("b2", "f4:start"), faceOf("b1", "f2:end"), true, true)}),
                               Json::array({body("b3", "f6")}));
    Json msg{{"revision", 1}, {"document", doc}, {"purpose", "commit"}};
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);

    int total = 0;
    {
        model::Model m;
        const auto answer = m.sync(command, [&total] { return ++total, false; });
        REQUIRE(answer.message.steps.size() == 6);
        for (const auto& s : answer.message.steps) REQUIRE_MESSAGE(s.state == "ok", s.featureId);
    }
    REQUIRE(total > 6);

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
        protocol::ModelSyncCommand next = command;
        next.revision = 2;
        const auto answer = m.sync(next, [] { return false; });
        REQUIRE(answer.message.steps.size() == 6);
        for (const auto& s : answer.message.steps) CHECK(s.state == "ok");
    }
}

TEST_CASE("align fuzz: 20 random pairs of faces end with the face on the target plane and the normals opposed (or together with flip)") {
    // A fixed seed. b1 is a box of random size, b2 a box of another random size, both at the origin; one face of b2 is aligned onto one face of b1.
    // The definition is checked on the answer: the face of b2 lies on the plane of the face of b1 (which does not move), looking the opposite way
    // (or the same way with flip), and b2 keeps its volume. How far or in which way it moved is not asked: that is the smallest-motion rule, tested above.
    std::mt19937 rng(20261204u + 1);
    const auto uniform = [&](double lo, double hi) { return std::uniform_real_distribution<double>(lo, hi)(rng); };
    const auto pick = [&](std::size_t n) { return std::uniform_int_distribution<std::size_t>(0, n - 1)(rng); };
    // The faces of an extrusion of a rectangle: b1 from the sketch f1 (lines l1 .. l4), b2 from the sketch f3 (the same lines with the suffix a).
    const char* const facesOfB1[] = {"f2:start", "f2:end", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"};
    const char* const facesOfB2[] = {"f4:start", "f4:end", "f4:side:l1a", "f4:side:l2a", "f4:side:l3a", "f4:side:l4a"};

    Client c;
    for (int i = 0; i < 20; ++i) {
        const double w = std::round(uniform(10, 80)), h = std::round(uniform(10, 60)), depth = std::round(uniform(5, 40));
        const double w2 = std::round(uniform(5, 50)), h2 = std::round(uniform(5, 40)), depth2 = std::round(uniform(5, 30));
        const std::string target = facesOfB1[pick(6)];
        const std::string source = facesOfB2[pick(6)];
        const bool flip = pick(2) == 0;
        Json doc = boxDocument(Json::array({sketchStep("f3", suffixed(rectangle(w2, h2), "a")), profileExtrude("f4", "f3", "l1a,l2a,l3a,l4a", depth2, "newBody", "b2"),
                                            alignStep("f5", Json::array({"b2"}), faceOf("b2", source), faceOf("b1", target), flip)}),
                               Json::array({body("b2", "f4")}), rectangle(w, h));
        stepOf(doc, "f2")["distance"] = mm(depth);
        INFO("round " << i << ": " << source << " of b2 (" << w2 << " x " << h2 << " x " << depth2 << ") onto " << target << " of b1 (" << w << " x " << h << " x " << depth << ")"
                      << (flip ? ", flip" : ""));
        const Reply r = c.sync(doc);
        REQUIRE(r.header["type"] == "modelResult");
        const Json& s = stepResult(r, "f5");
        INFO("step: " << s.dump());
        REQUIRE(s["state"] == "ok");
        CHECK(s["check"]["valid"] == true);
        const FacePlane want = facePlaneOf(r, "b1", target);
        const FacePlane got = facePlaneOf(r, "b2", source);
        CHECK(std::abs(gp_Vec(want.point, got.point).Dot(gp_Vec(want.normal))) < 1e-6);
        CHECK(got.normal.Dot(want.normal) == doctest::Approx(flip ? 1.0 : -1.0));
        CHECK(volumeOf(r, "b2") == doctest::Approx(w2 * h2 * depth2).epsilon(1e-9));
        CHECK(volumeOf(r, "b1") == doctest::Approx(w * h * depth).epsilon(1e-9));
    }
}
