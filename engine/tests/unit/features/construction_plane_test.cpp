// The construction plane step (features/construction_plane.cpp, geometry in features/construction_ops.hpp): the offset, angled
// and middle plane and the plane through three points where they must lie, their normals, datum_degenerate with what was measured,
// extent_exceeded, the cache key, and a sketch on an offset plane that follows a change of the box it stands on.
#include "features/construction_ops.hpp"
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <gp_Ax3.hxx>

#include <cmath>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
namespace cons = hc::features::construction;

namespace {

constexpr double kRoot2 = 0.70710678118654752440;

Json originPlane(const char* p) { return {{"kind", "originPlane"}, {"plane", p}}; }
Json originAxis(const char* a) { return {{"kind", "originAxis"}, {"axis", a}}; }
Json construction(const char* step) { return {{"kind", "construction"}, {"step", step}}; }
Json face(const char* b, const char* f) { return {{"kind", "bodyFace"}, {"face", {{"body", b}, {"face", f}}}}; }
Json edge(const char* b, const char* e) { return {{"kind", "bodyEdge"}, {"edge", {{"body", b}, {"edge", e}}}}; }
Json sketchCurve(const char* s, const char* c) { return {{"kind", "sketchCurve"}, {"sketch", s}, {"curve", c}}; }
Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }

Json planeStep(const std::string& id, const Json& definition) {
    return {{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", definition}};
}
Json offsetPlane(const std::string& id, const Json& plane, double distance) {
    return planeStep(id, {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}});
}
Json anglePlane(const std::string& id, const Json& axis, const Json& plane, double angle) {
    return planeStep(id, {{"kind", "angle"}, {"axis", axis}, {"plane", plane}, {"angle", deg(angle)}});
}
Json midPlane(const std::string& id, const Json& a, const Json& b) { return planeStep(id, {{"kind", "midplane"}, {"plane1", a}, {"plane2", b}}); }

Json sketchOn(const std::string& id, const std::string& plane, const Json& sketch) {
    return {{"id", id},
            {"type", "sketch"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"plane", {{"kind", "construction"}, {"step", plane}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}}},
            {"sketch", sketch}};
}

struct Datum {
    std::string kind;
    gp_Pnt origin;
    gp_Dir direction;
};

Datum datumOf(const Reply& r, std::string_view step) {
    const Json& s = stepResult(r, step);
    INFO("step " << step << ": " << s.dump());
    REQUIRE(s["state"] == "ok");
    REQUIRE(s.contains("datum"));
    const Json& d = s["datum"];
    REQUIRE(d.contains("direction"));
    return {d["kind"].get<std::string>(), gp_Pnt(d["origin"]["x"].get<double>(), d["origin"]["y"].get<double>(), d["origin"]["z"].get<double>()),
            gp_Dir(d["direction"]["x"].get<double>(), d["direction"]["y"].get<double>(), d["direction"]["z"].get<double>())};
}

void checkPoint(const gp_Pnt& p, double x, double y, double z) {
    CHECK(p.X() == doctest::Approx(x));
    CHECK(p.Y() == doctest::Approx(y));
    CHECK(p.Z() == doctest::Approx(z));
}
void checkDir(const gp_Dir& d, double x, double y, double z) { CHECK(d.Dot(gp_Dir(x, y, z)) == doctest::Approx(1.0)); }
// The signed distance of a point from the plane of a datum.
double off(const Datum& plane, double x, double y, double z) { return gp_Vec(plane.origin, gp_Pnt(x, y, z)).Dot(gp_Vec(plane.direction)); }

// By value: the outcome is usually a temporary of the call in the same line.
cons::Degenerate degenerate(const cons::Outcome& o) {
    REQUIRE(std::holds_alternative<cons::Degenerate>(o));
    return std::get<cons::Degenerate>(o);
}
features::ConstructionStepData made(const cons::Outcome& o) {
    REQUIRE(std::holds_alternative<features::ConstructionStepData>(o));
    return std::get<features::ConstructionStepData>(o);
}

} // namespace

// ---------------------------------------------------------------------------------------------- the geometry alone

TEST_CASE("construction plane geometry: offset, angle and midplane") {
    const gp_Pln xy(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1));
    SUBCASE("offset moves the point along the normal, either way") {
        const auto& up = made(cons::offsetPlane(xy, 7.5));
        CHECK(up.kind == features::DatumKind::Plane);
        CHECK(up.origin.z == doctest::Approx(7.5));
        CHECK(up.direction.z == doctest::Approx(1.0));
        CHECK(made(cons::offsetPlane(xy, -3)).origin.z == doctest::Approx(-3.0));
        CHECK(made(cons::offsetPlane(xy, 0)).origin.z == doctest::Approx(0.0));
    }
    SUBCASE("angle turns the normal around the axis by the right-hand rule") {
        const gp_Ax1 x(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0));
        const auto& upright = made(cons::anglePlane(x, xy, 90));
        // (0, 0, 1) turned by +90 deg around +X is (0, -1, 0).
        CHECK(upright.direction.y == doctest::Approx(-1.0));
        CHECK(std::abs(upright.direction.z) < 1e-12);
        const auto& half = made(cons::anglePlane(x, xy, 45));
        CHECK(half.direction.y == doctest::Approx(-kRoot2));
        CHECK(half.direction.z == doctest::Approx(kRoot2));
        // 0 deg is the plane itself; the point is the axis point.
        CHECK(made(cons::anglePlane(gp_Ax1(gp_Pnt(3, 4, 0), gp_Dir(0, 1, 0)), xy, 0)).direction.z == doctest::Approx(1.0));
        CHECK(made(cons::anglePlane(gp_Ax1(gp_Pnt(3, 4, 0), gp_Dir(0, 1, 0)), xy, 0)).origin.x == doctest::Approx(3.0));
    }
    SUBCASE("an axis out of the plane is degenerate with what was measured") {
        const auto& tilted = degenerate(cons::anglePlane(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), xy, 30));
        CHECK(tilted.values.at("angle") == doctest::Approx(90.0));
        CHECK(tilted.why.find("does not lie in its plane") != std::string::npos);
        const auto& above = degenerate(cons::anglePlane(gp_Ax1(gp_Pnt(0, 0, 2.5), gp_Dir(1, 0, 0)), xy, 30));
        CHECK(above.values.at("distance") == doctest::Approx(2.5));
        // Within the tolerance it counts as lying in the plane.
        CHECK(std::holds_alternative<features::ConstructionStepData>(cons::anglePlane(gp_Ax1(gp_Pnt(0, 0, 1e-8), gp_Dir(1, 0, 0)), xy, 30)));
    }
    SUBCASE("parallel planes: halfway, either way round; in one place: degenerate") {
        const gp_Pln top(gp_Pnt(5, 5, 10), gp_Dir(0, 0, 1));
        const gp_Pln bottom(gp_Pnt(1, 2, 0), gp_Dir(0, 0, -1));
        const auto& same = made(cons::midPlane(xy, top));
        CHECK(same.origin.z == doctest::Approx(5.0));
        CHECK(same.direction.z == doctest::Approx(1.0));
        const auto& facing = made(cons::midPlane(bottom, top));
        CHECK(facing.origin.z == doctest::Approx(5.0));
        CHECK(facing.direction.z == doctest::Approx(-1.0));  // the normal of the first plane
        const auto& one = degenerate(cons::midPlane(xy, bottom));
        CHECK(one.values.at("distance") == doctest::Approx(0.0));
    }
    SUBCASE("crossing planes: through their line, halving the angle between them") {
        // Two side faces of a box meeting along the Z axis: x = 0 (normal -X) and y = 0 (normal -Y).
        const gp_Pln left(gp_Pnt(0, 20, 5), gp_Dir(-1, 0, 0));
        const gp_Pln front(gp_Pnt(30, 0, 5), gp_Dir(0, -1, 0));
        const auto& diagonal = made(cons::midPlane(left, front));
        CHECK(diagonal.direction.x == doctest::Approx(-kRoot2));
        CHECK(diagonal.direction.y == doctest::Approx(kRoot2));
        // The point lies on the Z axis (the line where the two meet), at the height of the two points.
        CHECK(std::abs(diagonal.origin.x) < 1e-9);
        CHECK(std::abs(diagonal.origin.y) < 1e-9);
        CHECK(diagonal.origin.z == doctest::Approx(5.0));
        // The diagonal of the box (10, 10, z) lies in it.
        CHECK(std::abs(10 * diagonal.direction.x + 10 * diagonal.direction.y) < 1e-12);
    }
    SUBCASE("three points: the normal by the right-hand rule along the points, the point the first") {
        const auto dirOf = [](const features::ConstructionStepData& d) { return gp_Dir(d.direction.x, d.direction.y, d.direction.z); };
        const auto up = made(cons::threePointPlane(gp_Pnt(0, 0, 3), gp_Pnt(10, 0, 3), gp_Pnt(0, 10, 3)));
        CHECK(up.kind == features::DatumKind::Plane);
        checkDir(dirOf(up), 0, 0, 1);
        checkPoint(gp_Pnt(up.origin.x, up.origin.y, up.origin.z), 0, 0, 3);
        // The same points the other way round turn the normal over.
        checkDir(dirOf(made(cons::threePointPlane(gp_Pnt(0, 0, 3), gp_Pnt(0, 10, 3), gp_Pnt(10, 0, 3)))), 0, 0, -1);
        // A tilted triangle: the plane contains all three points.
        const auto tilted = made(cons::threePointPlane(gp_Pnt(0, 0, 0), gp_Pnt(60, 0, 10), gp_Pnt(60, 40, 10)));
        const Datum plane{"plane", gp_Pnt(tilted.origin.x, tilted.origin.y, tilted.origin.z), dirOf(tilted)};
        CHECK(std::abs(off(plane, 60, 0, 10)) < 1e-12);
        CHECK(std::abs(off(plane, 60, 40, 10)) < 1e-12);
        checkDir(plane.direction, -1, 0, 6);
    }
    SUBCASE("three points that give no plane: in one place or on one line, with what was measured") {
        const auto& twice = degenerate(cons::threePointPlane(gp_Pnt(1, 2, 3), gp_Pnt(1, 2, 3), gp_Pnt(9, 9, 9)));
        CHECK(twice.values.at("distance") == doctest::Approx(0.0));
        CHECK(twice.why.find("two of its three points lie in one place") != std::string::npos);
        const auto& line = degenerate(cons::threePointPlane(gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 10), gp_Pnt(20, 20, 20)));
        CHECK(line.values.at("distance") == doctest::Approx(0.0).epsilon(1e-9));
        CHECK(line.why.find("lie on one line") != std::string::npos);
        // 3 mm off the line is a plane; the height is what the message gives.
        CHECK(std::holds_alternative<features::ConstructionStepData>(cons::threePointPlane(gp_Pnt(0, 0, 0), gp_Pnt(100, 0, 0), gp_Pnt(50, 3, 0))));
        // Just inside the tolerance (a height of 1e-7 mm) counts as a line.
        CHECK(degenerate(cons::threePointPlane(gp_Pnt(0, 0, 0), gp_Pnt(100, 0, 0), gp_Pnt(50, 1e-7, 0))).values.at("distance") == doctest::Approx(1e-7).epsilon(1e-6));
    }
    SUBCASE("the model extent: the point and the frame origin of a sketch on the plane") {
        CHECK_FALSE(cons::beyondExtent(made(cons::offsetPlane(xy, 499999))).has_value());
        const auto beyond = cons::beyondExtent(made(cons::offsetPlane(xy, 500001)));
        REQUIRE(beyond.has_value());
        CHECK(*beyond == doctest::Approx(500001.0));
    }
}

// ---------------------------------------------------------------------------------------------- through a rebuild

TEST_CASE("construction plane: offset from an origin plane, a body face and another construction plane") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({offsetPlane("f3", originPlane("xy"), 5), offsetPlane("f4", originPlane("xz"), 12),
                                                    offsetPlane("f5", face("b1", "f2:end"), 3), offsetPlane("f6", face("b1", "f2:side:l2"), -10),
                                                    offsetPlane("f7", construction("f3"), -2)})));
    REQUIRE(r.header["outcome"] == "ok");
    const Datum xy = datumOf(r, "f3");
    CHECK(xy.kind == "plane");
    checkPoint(xy.origin, 0, 0, 5);
    checkDir(xy.direction, 0, 0, 1);
    // The normal of xz is -Y (the sketch frame of the origin plane): a positive offset goes to the front.
    const Datum xz = datumOf(r, "f4");
    checkDir(xz.direction, 0, -1, 0);
    CHECK(xz.origin.Y() == doctest::Approx(-12.0));
    // A face: along its outward normal, through the point the face's plane gives (the middle of the top: 30, 20).
    const Datum top = datumOf(r, "f5");
    // The face's plane is z = 10; its point is where geom_ref puts it, so only the height is fixed.
    CHECK(top.origin.Z() == doctest::Approx(13.0));
    CHECK(off(top, 30, 20, 13) == doctest::Approx(0.0));
    checkDir(top.direction, 0, 0, 1);
    const Datum right = datumOf(r, "f6");
    checkDir(right.direction, 1, 0, 0);
    CHECK(right.origin.X() == doctest::Approx(50.0));
    checkPoint(datumOf(r, "f7").origin, 0, 0, 3);
    // A datum makes no body: only the box is there.
    CHECK(r.header["bodies"].size() == 1);
    CHECK_FALSE(stepResult(r, "f3").contains("check"));
}

TEST_CASE("construction plane: at an angle around an origin axis, a sketch line, a body edge and a construction axis") {
    Client c;
    const Json axisStep{{"id", "f7"},
                        {"type", "constructionAxis"},
                        {"name", "f7"},
                        {"component", "root"},
                        {"visible", true},
                        {"definition", {{"kind", "edge"}, {"edge", {{"body", "b1"}, {"edge", "f2:lateral:p2"}}}}}};
    const Reply r = c.sync(boxDocument(Json::array({anglePlane("f3", originAxis("x"), originPlane("xy"), 90), anglePlane("f4", originAxis("x"), originPlane("xy"), 45),
                                                    anglePlane("f5", sketchCurve("f1", "l3"), originPlane("xy"), 90),
                                                    anglePlane("f6", edge("b1", "f2:lateral:p2"), face("b1", "f2:side:l1"), 90), axisStep,
                                                    anglePlane("f8", construction("f7"), face("b1", "f2:side:l2"), 30)})));
    REQUIRE(r.header["outcome"] == "ok");
    checkDir(datumOf(r, "f3").direction, 0, -1, 0);
    const Datum half = datumOf(r, "f4");
    CHECK(half.direction.Y() == doctest::Approx(-kRoot2));
    CHECK(half.direction.Z() == doctest::Approx(kRoot2));
    // The top line of the rectangle (l3, from (60, 40) to (0, 40), along -X): the plane stands upright through it.
    const Datum upright = datumOf(r, "f5");
    CHECK(std::abs(upright.direction.Z()) < 1e-12);
    CHECK(std::abs(off(upright, 0, 40, 0)) < 1e-9);
    CHECK(std::abs(off(upright, 60, 40, 25)) < 1e-9);
    // The right front edge (x 60, y 0, upright) in the front face: turned by 90 deg it is the plane x = 60.
    const Datum edgePlane = datumOf(r, "f6");
    CHECK(std::abs(edgePlane.direction.X()) == doctest::Approx(1.0));
    CHECK(std::abs(off(edgePlane, 60, 17, 4)) < 1e-9);
    // Around a construction axis (the same edge) in the right face: 30 deg out of x = 60, through the edge.
    const Datum turned = datumOf(r, "f8");
    CHECK(std::abs(turned.direction.X()) == doctest::Approx(std::cos(30.0 * 3.14159265358979323846 / 180.0)));
    CHECK(std::abs(off(turned, 60, 0, 7)) < 1e-9);
}

TEST_CASE("construction plane: midplane of parallel and of crossing faces") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({midPlane("f3", face("b1", "f2:start"), face("b1", "f2:end")), midPlane("f4", face("b1", "f2:side:l4"), face("b1", "f2:side:l2")),
                                                    midPlane("f5", originPlane("xy"), face("b1", "f2:start")),
                                                    midPlane("f6", face("b1", "f2:side:l4"), face("b1", "f2:side:l1"))})));
    // f5 fails on purpose, so the whole answer is not ok.
    REQUIRE(r.header["type"] == "modelResult");
    const Datum flat = datumOf(r, "f3");
    CHECK(flat.origin.Z() == doctest::Approx(5.0));
    CHECK(std::abs(flat.direction.Z()) == doctest::Approx(1.0));
    const Datum upright = datumOf(r, "f4");
    CHECK(upright.origin.X() == doctest::Approx(30.0));
    CHECK(std::abs(upright.direction.X()) == doctest::Approx(1.0));
    // Two planes in one place have no plane between them.
    CHECK(problemOf(r, "f5") == "datum_degenerate");
    CHECK(stepResult(r, "f5")["problem"]["reason"] == "planes_identical");
    CHECK(stepResult(r, "f5")["problem"]["values"]["distance"].get<double>() == doctest::Approx(0.0));
    CHECK(stepResult(r, "f5")["problem"]["refs"] == Json::array({"f5"}));
    CHECK_FALSE(stepResult(r, "f5").contains("datum"));
    // The left (x = 0) and the front (y = 0) face meet along the Z axis: the plane through it and through the box's diagonal.
    const Datum diagonal = datumOf(r, "f6");
    CHECK(std::abs(off(diagonal, 0, 0, 3)) < 1e-9);
    CHECK(std::abs(off(diagonal, 40, 40, 8)) < 1e-9);
    CHECK(std::abs(diagonal.direction.Z()) < 1e-12);
}

TEST_CASE("construction plane: datum_degenerate and extent_exceeded as named failures") {
    Client c;
    Json doc = boxDocument(Json::array({anglePlane("f3", originAxis("z"), originPlane("xy"), 30), anglePlane("f4", originAxis("x"), originPlane("xy"), 0),
                                        offsetPlane("f5", originPlane("xy"), 2), anglePlane("f6", originAxis("x"), construction("f5"), 10),
                                        offsetPlane("f7", originPlane("xy"), 400000), offsetPlane("f8", construction("f7"), 400000)}));
    const Reply r = c.sync(doc);
    REQUIRE(r.header["type"] == "modelResult");
    // The Z axis does not lie in xy: the angle it leaves it at.
    CHECK(problemOf(r, "f3") == "datum_degenerate");
    CHECK(stepResult(r, "f3")["problem"]["reason"] == "axis_tilted_out_of_plane");
    CHECK(stepResult(r, "f3")["problem"]["values"]["angle"].get<double>() == doctest::Approx(90.0));
    CHECK(stateOf(r, "f4") == "ok");
    // The X axis lies 2 mm under the plane f5.
    CHECK(problemOf(r, "f6") == "datum_degenerate");
    CHECK(stepResult(r, "f6")["problem"]["reason"] == "axis_beside_plane");
    CHECK(stepResult(r, "f6")["problem"]["values"]["distance"].get<double>() == doctest::Approx(2.0));
    CHECK(stepResult(r, "f6")["problem"]["message"].get<std::string>().find("Construction plane f6 cannot be made") != std::string::npos);
    // 800 m above the origin: beyond the model extent.
    CHECK(stateOf(r, "f7") == "ok");
    CHECK(problemOf(r, "f8") == "extent_exceeded");
    CHECK(stepResult(r, "f8")["problem"]["values"]["extent"].get<double>() == doctest::Approx(800000.0));
    // A length beyond the model extent or an angle with another unit is refused with the document.
    Json far = boxDocument(Json::array({offsetPlane("f3", originPlane("xy"), 600000)}));
    const Reply tooFar = c.sync(far);
    CHECK(tooFar.header["type"] == "error");
    CHECK(tooFar.header["code"] == "limit_exceeded");
    Json wrong = boxDocument(Json::array({anglePlane("f3", originAxis("x"), originPlane("xy"), 30)}));
    stepOf(wrong, "f3")["definition"]["angle"]["unit"] = "mm";
    const Reply badUnit = c.sync(wrong);
    CHECK(badUnit.header["type"] == "error");
    CHECK(badUnit.header["code"] == "bad_document");
    CHECK(badUnit.header["message"].get<std::string>().find("definition.angle (f3) is an angle") != std::string::npos);
}

TEST_CASE("construction plane: a sketch on an offset plane follows a change of the box and of the offset") {
    Client c;
    // f3 lies 5 mm above the top of the box; f4 is a 20 x 10 sketch on it, extruded 10 into the new body b2 by f5.
    Json doc = boxDocument(Json::array({offsetPlane("f3", face("b1", "f2:end"), 5), sketchOn("f4", "f3", suffixed(rectangle(20, 10), "a")),
                                        profileExtrude("f5", "f4", "l1a,l2a,l3a,l4a", 10, "newBody", "b2")}),
                           Json::array({body("b2", "f5")}));
    const Reply r = c.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(stateOf(r, "f4") == "ok");
    CHECK(stepResult(r, "f4")["frame"]["origin"]["z"].get<double>() == doctest::Approx(15.0));
    CHECK(bodyResult(r, "b2")["bbox"]["min"]["z"].get<double>() == doctest::Approx(15.0));
    CHECK(volumeOf(r, "b2") == doctest::Approx(2000.0).epsilon(1e-9));

    // The box gets higher: the plane, the sketch and the body on it go up with its top.
    stepOf(doc, "f2")["distance"] = mm(25.0);
    const Reply higher = c.sync(doc);
    REQUIRE(higher.header["outcome"] == "ok");
    CHECK(datumOf(higher, "f3").origin.Z() == doctest::Approx(30.0));
    CHECK(bodyResult(higher, "b2")["bbox"]["min"]["z"].get<double>() == doctest::Approx(30.0));
    CHECK(bodyResult(higher, "b2")["bbox"]["max"]["z"].get<double>() == doctest::Approx(40.0));

    // The offset changes: only the plane and what stands on it is built again.
    stepOf(doc, "f3")["definition"]["distance"] = mm(-30.0);
    const Reply below = c.sync(doc);
    CHECK(stepResult(below, "f2").value("cached", false));
    CHECK_FALSE(stepResult(below, "f3").value("cached", false));
    CHECK(bodyResult(below, "b2")["bbox"]["min"]["z"].get<double>() == doctest::Approx(-5.0));

    // A new name or the eye leave the key alone: the plane comes from the cache.
    stepOf(doc, "f3")["name"] = "Ebene oben";
    stepOf(doc, "f3")["visible"] = false;
    const Reply renamed = c.sync(doc);
    CHECK(stepResult(renamed, "f3").value("cached", false));
    CHECK(stepResult(renamed, "f5").value("cached", false));

    // Switched off: the sketch on it and the body from that sketch are suppressed with it.
    stepOf(doc, "f3")["suppressed"] = true;
    const Reply off = c.sync(doc);
    CHECK(stateOf(off, "f3") == "suppressed");
    CHECK(stateOf(off, "f4") == "suppressed");
    CHECK(stateOf(off, "f5") == "suppressed");
}

// ---------------------------------------------------------------------------------------------- through three points

namespace {

// The persistent name of the corner of body b at (x, y, z) in an answer; the test fails when the body has none there.
std::string vertexAt(const Reply& r, std::string_view body, double x, double y, double z) {
    for (const Json& v : bodyResult(r, body)["vertices"]) {
        const Json& p = v["point"];
        if (std::abs(p["x"].get<double>() - x) < 1e-6 && std::abs(p["y"].get<double>() - y) < 1e-6 && std::abs(p["z"].get<double>() - z) < 1e-6) return v["name"].get<std::string>();
    }
    FAIL("no corner at " << x << ", " << y << ", " << z << " on body " << body);
    return {};
}
Json vertexRef(const std::string& name) { return {{"kind", "bodyVertex"}, {"vertex", {{"body", "b1"}, {"vertex", name}}}}; }
Json threePoints(const std::string& id, const Json& a, const Json& b, const Json& c) { return planeStep(id, {{"kind", "threePoints"}, {"points", Json::array({a, b, c})}}); }

} // namespace

TEST_CASE("construction plane: through three corners, the origin and a construction point, with the normal along the points") {
    Client c;
    const Reply box = c.sync(boxDocument());
    const std::string a = vertexAt(box, "b1", 0, 0, 0), b = vertexAt(box, "b1", 60, 0, 10), d = vertexAt(box, "b1", 60, 40, 10), e = vertexAt(box, "b1", 0, 40, 0);
    const Json point{{"id", "f5"}, {"type", "constructionPoint"}, {"name", "f5"}, {"component", "root"}, {"visible", true}, {"definition", {{"kind", "vertex"}, {"vertex", {{"body", "b1"}, {"vertex", d}}}}}};
    const Reply r = c.sync(boxDocument(Json::array({threePoints("f3", vertexRef(a), vertexRef(b), vertexRef(d)), threePoints("f4", {{"kind", "originPoint"}}, vertexRef(b), vertexRef(e)), point,
                                                    threePoints("f6", {{"kind", "construction"}, {"step", "f5"}}, vertexRef(a), vertexRef(b))})));
    REQUIRE(r.header["outcome"] == "ok");
    // The sloping plane through (0,0,0), (60,0,10) and (60,40,10): normal (-1, 0, 6).
    const Datum slope = datumOf(r, "f3");
    CHECK(slope.kind == "plane");
    checkPoint(slope.origin, 0, 0, 0);
    checkDir(slope.direction, -1, 0, 6);
    CHECK(std::abs(off(slope, 60, 0, 10)) < 1e-9);
    CHECK(std::abs(off(slope, 60, 40, 10)) < 1e-9);
    // The origin, (60,0,10) and (0,40,0): the plane through the X axis end and the Y axis end, tilted by the height of the corner.
    const Datum tilted = datumOf(r, "f4");
    CHECK(std::abs(off(tilted, 0, 0, 0)) < 1e-9);
    CHECK(std::abs(off(tilted, 60, 0, 10)) < 1e-9);
    CHECK(std::abs(off(tilted, 0, 40, 0)) < 1e-9);
    // A construction point serves as the first point: (60,40,10), (0,0,0), (60,0,10).
    const Datum viaPoint = datumOf(r, "f6");
    CHECK(std::abs(off(viaPoint, 60, 40, 10)) < 1e-9);
    CHECK(std::abs(off(viaPoint, 0, 0, 0)) < 1e-9);
    CHECK(std::abs(off(viaPoint, 60, 0, 10)) < 1e-9);
    // A datum makes no body.
    CHECK(r.header["bodies"].size() == 1);
}

namespace {

// A box 60 x 40 whose front side has a corner in the middle: (0,0), (30,0), (60,0), (60,40), (0,40). Its sketch is f1, its region l1..l5.
Json strip() {
    const double xs[] = {0, 30, 60, 60, 0}, ys[] = {0, 0, 0, 40, 40};
    Json sketch{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    for (int k = 0; k < 5; ++k) {
        sketch["points"].push_back(point("p" + std::to_string(k + 1), xs[k], ys[k]));
        sketch["constraints"].push_back(constraint("k" + std::to_string(k + 1), "fix", {"p" + std::to_string(k + 1)}));
    }
    for (int k = 0; k < 5; ++k) sketch["lines"].push_back(line("l" + std::to_string(k + 1), "p" + std::to_string(k + 1), "p" + std::to_string((k + 1) % 5 + 1)));
    return sketch;
}
Json stripDocument(const Json& steps) {
    Json doc = boxDocument(steps, Json::array(), strip());
    stepOf(doc, "f2")["profile"]["region"] = "l1,l2,l3,l4,l5";
    return doc;
}

} // namespace

TEST_CASE("construction plane: three points in one place or on one line, a lost corner and a plane as a point fail by name") {
    Client c;
    const Reply strip3 = c.sync(stripDocument(Json::array()));
    REQUIRE(strip3.header["outcome"] == "ok");
    const std::string a = vertexAt(strip3, "b1", 0, 0, 0), m = vertexAt(strip3, "b1", 30, 0, 0), b = vertexAt(strip3, "b1", 60, 0, 0), d = vertexAt(strip3, "b1", 60, 0, 10);
    const Reply r = c.sync(stripDocument(Json::array({threePoints("f3", vertexRef(a), vertexRef(m), vertexRef(b)), threePoints("f4", vertexRef(a), {{"kind", "originPoint"}}, vertexRef(b)),
                                                      threePoints("f5", vertexRef(a), vertexRef(b), vertexRef("f2:end:p9")), threePoints("f6", vertexRef("f2:end:p9"), vertexRef(b), vertexRef(d)),
                                                      threePoints("f7", vertexRef(a), vertexRef(b), vertexRef(d))})));
    REQUIRE(r.header["type"] == "modelResult");
    // The corners (0,0,0), (30,0,0) and (60,0,0) lie on one line.
    CHECK(problemOf(r, "f3") == "datum_degenerate");
    CHECK(stepResult(r, "f3")["problem"]["reason"] == "points_collinear");
    CHECK(stepResult(r, "f3")["problem"]["message"].get<std::string>().find("lie on one line") != std::string::npos);
    CHECK(stepResult(r, "f3")["problem"]["values"]["distance"].get<double>() == doctest::Approx(0.0).epsilon(1e-9));
    // The origin and the corner (0,0,0) are one place.
    CHECK(problemOf(r, "f4") == "datum_degenerate");
    CHECK(stepResult(r, "f4")["problem"]["reason"] == "points_coincide");
    CHECK(stepResult(r, "f4")["problem"]["message"].get<std::string>().find("two of its three points lie in one place") != std::string::npos);
    CHECK(stepResult(r, "f4")["problem"]["refs"] == Json::array({"f4"}));
    CHECK_FALSE(stepResult(r, "f4").contains("datum"));
    // The field names which of the points is gone.
    checkLost(r, "f5", "definition.points[2]");
    checkLost(r, "f6", "definition.points[0]");
    // Two corners of the bottom and one of the top are a proper plane.
    CHECK(stateOf(r, "f7") == "ok");
    // A plane is no point: refused with the document, as is a list that is not three points long.
    const Reply bad = c.sync(boxDocument(Json::array({threePoints("f3", {{"kind", "originPlane"}, {"plane", "xy"}}, {{"kind", "originPoint"}}, vertexRef(b))})));
    CHECK(bad.header["type"] == "error");
    CHECK(bad.header["code"] == "bad_document");
    Json two = boxDocument(Json::array({threePoints("f3", vertexRef(a), vertexRef(b), vertexRef(d))}));
    stepOf(two, "f3")["definition"]["points"].erase(2);
    const Reply shortList = c.sync(two);
    CHECK(shortList.header["type"] == "error");
    CHECK(shortList.header["code"] == "bad_document");
}
