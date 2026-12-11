// inspect.measure: the sizes of one or two picked things, their distance and angle, each against its formula. Bodies come from the real
// engine (model.sync with primitive steps); an elliptical edge and a lost reference come from a context built by hand.
#include "inspect/commands.hpp"
#include "inspect/inspect_fixture.hpp"
#include "model/geometry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <gp_Elips.hxx>
#include <gp_Vec.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

constexpr double kPi = std::numbers::pi;
constexpr double kDeg = 180.0 / std::numbers::pi;

// ---- the commands as a client sends them

Json vec(double x, double y, double z) { return Json{{"x", x}, {"y", y}, {"z", z}}; }
Json bodyRef(const std::string& id) { return Json{{"kind", "body"}, {"body", id}}; }
Json faceRef(const std::string& body, const std::string& name) { return Json{{"kind", "bodyFace"}, {"face", {{"body", body}, {"face", name}}}}; }
Json edgeRef(const std::string& body, const std::string& name) { return Json{{"kind", "bodyEdge"}, {"edge", {{"body", body}, {"edge", name}}}}; }
Json vertexRef(const std::string& body, const std::string& name) { return Json{{"kind", "bodyVertex"}, {"vertex", {{"body", body}, {"vertex", name}}}}; }
Json pointRef(double x, double y, double z) { return Json{{"kind", "point"}, {"point", vec(x, y, z)}}; }
Json lineRef(const Json& point, const Json& direction) { return Json{{"kind", "line"}, {"point", point}, {"direction", direction}}; }
Json segmentRef(const Json& start, const Json& end) { return Json{{"kind", "segment"}, {"start", start}, {"end", end}}; }
Json planeRef(const Json& point, const Json& normal) { return Json{{"kind", "plane"}, {"plane", {{"point", point}, {"normal", normal}}}}; }

Json measureOne(const Json& a) { return Json{{"type", "inspect.measure"}, {"a", a}}; }
Json measureTwo(const Json& a, const Json& b) { return Json{{"type", "inspect.measure"}, {"a", a}, {"b", b}}; }

// ---- reading the answers

double num(const Json& j, const char* key) { return j.at(key).get<double>(); }
bool has(const Json& j, const char* key) { return j.contains(key); }
gp_Vec vecOf(const Json& j) { return gp_Vec(num(j, "x"), num(j, "y"), num(j, "z")); }
gp_Pnt pntOf(const Json& j) { return gp_Pnt(num(j, "x"), num(j, "y"), num(j, "z")); }
double rel(double got, double want) { return std::abs(got - want) / std::abs(want); }

// ---- the primitive steps (as in primitive_test.cpp)

Json planeXy() { return Json{{"kind", "originPlane"}, {"plane", "xy"}}; }
Json primitive(const std::string& type, const std::string& id, Json fields, double cx, double cy, const std::string& body) {
    fields["id"] = id;
    fields["type"] = type;
    fields["name"] = id;
    fields["component"] = "root";
    fields["plane"] = planeXy();
    fields["center"] = {{"x", cx}, {"y", cy}};
    fields["operation"] = "newBody";
    fields["body"] = body;
    return fields;
}

// The document: b1 is the box 60 x 40 x 10 from the origin; b3 a box 20 x 30 x 40 centred at (100, 0) on the plane; b4 a cylinder of
// diameter 10 and height 20 at (0, 100); b5 a sphere of diameter 12 at (0, -100); b6 a torus 30 / 8 at (-100, 0); b7 a cylinder of diameter 6 and height 20 at (30, 140).
Json world() {
    const Json steps = Json::array({primitive("box", "f3", {{"width", mm(20)}, {"depth", mm(30)}, {"height", mm(40)}}, 100, 0, "b3"),
                                    primitive("cylinder", "f4", {{"diameter", mm(10)}, {"height", mm(20)}}, 0, 100, "b4"),
                                    primitive("sphere", "f5", {{"diameter", mm(12)}}, 0, -100, "b5"),
                                    primitive("torus", "f6", {{"majorDiameter", mm(30)}, {"minorDiameter", mm(8)}}, -100, 0, "b6"),
                                    primitive("cylinder", "f7", {{"diameter", mm(6)}, {"height", mm(20)}}, 30, 140, "b7")});
    return boxDocument(steps, Json::array({body("b3", "f3"), body("b4", "f4"), body("b5", "f5"), body("b6", "f6"), body("b7", "f7")}));
}

// A client with the world built, and what the tests ask it.
struct World {
    InspectClient c;
    Reply built;
    World() : built(c.sync(world())) { REQUIRE_MESSAGE(built.header["type"] == "modelResult", built.header.dump()); }
    Json ask(const Json& command) {
        const Reply r = c.call(command);
        INFO(r.header.dump());
        REQUIRE(r.header["type"] == "measureResult");
        return r.header;
    }
    const Json& bodyOf(const std::string& id) const { return bodyResult(built, id); }
    // The name of the part of a body (faces, edges, vertices) that contains every given word.
    std::string part(const std::string& body, const char* list, std::initializer_list<const char*> words) const {
        for (const Json& p : bodyOf(body)[list]) {
            const std::string name = p["name"].get<std::string>();
            if (std::all_of(words.begin(), words.end(), [&](const char* w) { return name.find(w) != std::string::npos; })) return name;
        }
        FAIL("no part of " << body << " with these words");
        return {};
    }
    gp_Pnt massCentre(const std::string& body) const { return pntOf(bodyOf(body)["mass"]["center"]); }
};

} // namespace

// ------------------------------------------------------------------------------------------------ one thing

TEST_CASE("measure: a body has its area, its volume and the mesh key the application compares") {
    World w;
    const Json r = w.ask(measureOne(bodyRef("b1")));
    CHECK(r["revision"].get<int>() > 0);
    const Json& a = r["a"];
    CHECK(a["kind"] == "body");
    CHECK(num(a, "area") == doctest::Approx(2.0 * (60 * 40 + 60 * 10 + 40 * 10)).epsilon(1e-12));
    CHECK(num(a, "volume") == doctest::Approx(24000.0).epsilon(1e-12));
    CHECK(a["meshKey"] == w.bodyOf("b1")["meshKey"]);
    CHECK_FALSE(has(r, "b"));
    CHECK_FALSE(has(r, "pair"));
    const Json round = w.ask(measureOne(bodyRef("b5")));
    CHECK(num(round["a"], "area") == doctest::Approx(4.0 * kPi * 36.0).epsilon(1e-12));
    CHECK(num(round["a"], "volume") == doctest::Approx(4.0 / 3.0 * kPi * 216.0).epsilon(1e-9));
}

TEST_CASE("measure: a flat face has its area, the length of its boundary and its outward normal") {
    World w;
    const Json r = w.ask(measureOne(faceRef("b3", w.part("b3", "faces", {"top"}))));
    const Json& a = r["a"];
    CHECK(a["kind"] == "face");
    CHECK(a["surface"] == "plane");
    CHECK(num(a, "area") == doctest::Approx(20.0 * 30.0).epsilon(1e-12));
    CHECK(num(a, "length") == doctest::Approx(2.0 * (20 + 30)).epsilon(1e-12));
    CHECK(vecOf(a["direction"]).Z() == doctest::Approx(1.0));
    CHECK_FALSE(has(a, "radius"));
    CHECK_FALSE(has(a, "center"));
    // The side of the box looks along -x or +x: a unit vector along x, pointing out of the material (the right side lies at x = 110).
    const Json right = w.ask(measureOne(faceRef("b3", w.part("b3", "faces", {"right"}))));
    CHECK(vecOf(right["a"]["direction"]).X() == doctest::Approx(1.0));
}

TEST_CASE("measure: a cylinder face has its radius, its area, its axis and the point of the axis next to its middle; the seam is no boundary") {
    World w;
    const Json r = w.ask(measureOne(faceRef("b4", w.part("b4", "faces", {"side"}))));
    const Json& a = r["a"];
    CHECK(a["surface"] == "cylinder");
    CHECK(num(a, "radius") == doctest::Approx(5.0).epsilon(1e-12));
    CHECK(num(a, "area") == doctest::Approx(2.0 * kPi * 5.0 * 20.0).epsilon(1e-12));
    // Two circles; the seam runs twice along the face and counts for nothing.
    CHECK(num(a, "length") == doctest::Approx(2.0 * 2.0 * kPi * 5.0).epsilon(1e-9));
    CHECK(std::abs(vecOf(a["direction"]).Z()) == doctest::Approx(1.0));
    const gp_Pnt centre = pntOf(a["center"]);
    const gp_Pnt mass = w.massCentre("b4");
    CHECK(centre.X() == doctest::Approx(0.0).scale(1.0));
    CHECK(centre.Y() == doctest::Approx(100.0).epsilon(1e-9));
    CHECK(centre.Z() == doctest::Approx(mass.Z()).epsilon(1e-9));
}

TEST_CASE("measure: a sphere face and a torus face have their radii and their centre") {
    World w;
    const Json sphere = w.ask(measureOne(faceRef("b5", "f5:sphere")))["a"];
    CHECK(sphere["surface"] == "sphere");
    CHECK(num(sphere, "radius") == doctest::Approx(6.0).epsilon(1e-12));
    CHECK(num(sphere, "area") == doctest::Approx(4.0 * kPi * 36.0).epsilon(1e-12));
    CHECK(pntOf(sphere["center"]).Distance(w.massCentre("b5")) < 1e-9);
    CHECK_FALSE(has(sphere, "direction"));
    const Json torus = w.ask(measureOne(faceRef("b6", "f6:torus")))["a"];
    CHECK(torus["surface"] == "torus");
    CHECK(num(torus, "radius") == doctest::Approx(15.0).epsilon(1e-12));
    CHECK(num(torus, "minorRadius") == doctest::Approx(4.0).epsilon(1e-12));
    CHECK(num(torus, "area") == doctest::Approx(4.0 * kPi * kPi * 15.0 * 4.0).epsilon(1e-12));
    CHECK(pntOf(torus["center"]).Distance(w.massCentre("b6")) < 1e-9);
    CHECK(std::abs(vecOf(torus["direction"]).Z()) == doctest::Approx(1.0));
}

TEST_CASE("measure: a straight edge has its length and direction, a circular edge its radius, centre and the normal of its plane") {
    World w;
    const std::string topFront = w.part("b3", "edges", {"top", "front"});
    const Json line = w.ask(measureOne(edgeRef("b3", topFront)))["a"];
    CHECK(line["kind"] == "edge");
    CHECK(line["curve"] == "line");
    CHECK(num(line, "length") == doctest::Approx(20.0).epsilon(1e-12));
    CHECK(std::abs(vecOf(line["direction"]).X()) == doctest::Approx(1.0));
    CHECK(vecOf(line["direction"]).Magnitude() == doctest::Approx(1.0));
    const Json rim = w.ask(measureOne(edgeRef("b4", w.part("b4", "edges", {"rim+"}))))["a"];
    CHECK(rim["curve"] == "circle");
    CHECK(num(rim, "radius") == doctest::Approx(5.0).epsilon(1e-12));
    CHECK(num(rim, "length") == doctest::Approx(2.0 * kPi * 5.0).epsilon(1e-9));
    CHECK(pntOf(rim["center"]).X() == doctest::Approx(0.0).scale(1.0));
    CHECK(pntOf(rim["center"]).Y() == doctest::Approx(100.0).epsilon(1e-9));
    CHECK(std::abs(vecOf(rim["direction"]).Z()) == doctest::Approx(1.0));
}

TEST_CASE("measure: a corner is a point; points, lines, segments and planes of the application have their values") {
    World w;
    const std::string any = w.bodyOf("b1")["vertices"][0]["name"].get<std::string>();
    const Json corner = w.ask(measureOne(vertexRef("b1", any)))["a"];
    CHECK(corner["kind"] == "vertex");
    const gp_Pnt expected = pntOf(w.bodyOf("b1")["vertices"][0]["point"]);
    CHECK(pntOf(corner["point"]).Distance(expected) < 1e-12);

    CHECK(pntOf(w.ask(measureOne(pointRef(1, 2, 3)))["a"]["point"]).Distance(gp_Pnt(1, 2, 3)) < 1e-12);
    const Json line = w.ask(measureOne(lineRef(vec(0, 0, 0), vec(0, 3, 4))))["a"];
    CHECK(line["kind"] == "line");
    CHECK(num(line["direction"], "y") == doctest::Approx(0.6));
    CHECK(num(line["direction"], "z") == doctest::Approx(0.8));
    const Json segment = w.ask(measureOne(segmentRef(vec(1, 1, 1), vec(4, 5, 1))))["a"];
    CHECK(segment["kind"] == "segment");
    CHECK(num(segment, "length") == doctest::Approx(5.0).epsilon(1e-12));
    const Json plane = w.ask(measureOne(planeRef(vec(0, 0, 0), vec(0, 0, 2))))["a"];
    CHECK(plane["kind"] == "plane");
    CHECK(num(plane["direction"], "z") == doctest::Approx(1.0));
}

// ------------------------------------------------------------------------------------------------ two things: the distance

TEST_CASE("measure: the shortest distance of two bodies and the end points of it") {
    World w;
    // b1 ends at x = 60 and b3 starts at x = 90; they share heights and, in y, the stretch 0 to 15.
    const Json r = w.ask(measureTwo(bodyRef("b1"), bodyRef("b3")));
    const Json& pair = r["pair"];
    CHECK(num(pair, "distance") == doctest::Approx(30.0).epsilon(1e-9));
    const gp_Pnt from = pntOf(pair["from"]), to = pntOf(pair["to"]);
    CHECK(from.X() == doctest::Approx(60.0).epsilon(1e-9));
    CHECK(to.X() == doctest::Approx(90.0).epsilon(1e-9));
    CHECK(from.Distance(to) == doctest::Approx(30.0).epsilon(1e-9));
    CHECK_FALSE(has(pair, "angleDeg"));
    CHECK_FALSE(has(pair, "centerDistance"));
    // From b3 to b1 the same way round.
    const Json back = w.ask(measureTwo(bodyRef("b3"), bodyRef("b1")))["pair"];
    CHECK(num(back, "distance") == doctest::Approx(30.0).epsilon(1e-9));
    CHECK(pntOf(back["from"]).X() == doctest::Approx(90.0).epsilon(1e-9));
}

TEST_CASE("measure: parallel faces: the distance of the faces themselves, not of their planes, and no angle to draw") {
    World w;
    // The end face of b1, an extrusion, is its top (z = 10, x 0..60) and the top of b3 (z = 40, x 90..110) lie in planes 30 apart, but the faces do not face each other:
    // the nearest points are the corner of b1 at x = 60 and the corner of b3 at x = 90, 30 apart in x and 30 in z.
    const Json r = w.ask(measureTwo(faceRef("b1", w.part("b1", "faces", {"end"})), faceRef("b3", w.part("b3", "faces", {"top"}))));
    const Json& pair = r["pair"];
    CHECK(num(pair, "distance") == doctest::Approx(30.0 * std::sqrt(2.0)).epsilon(1e-9));
    CHECK(num(pair, "angleDeg") == doctest::Approx(0.0).scale(1.0));
    CHECK_FALSE(has(pair, "angleAt"));
    CHECK_FALSE(has(pair, "sharedEdgeLength"));
    // The two faces of one body that face each other: the distance is the height, 40.
    const Json inside = w.ask(measureTwo(faceRef("b3", w.part("b3", "faces", {"top"})), faceRef("b3", w.part("b3", "faces", {"bottom"}))))["pair"];
    CHECK(num(inside, "distance") == doctest::Approx(40.0).epsilon(1e-9));
    CHECK(num(inside, "angleDeg") == doctest::Approx(0.0).scale(1.0));
    CHECK_FALSE(has(inside, "angleAt"));
    CHECK_FALSE(has(inside, "sharedEdgeLength"));
}

TEST_CASE("measure: two faces of one body that meet: distance 0, the right angle drawn on their shared edge, and the length of that edge") {
    World w;
    const Json top = faceRef("b3", w.part("b3", "faces", {"top"}));
    const Json right = faceRef("b3", w.part("b3", "faces", {"right"}));
    const Json front = faceRef("b3", w.part("b3", "faces", {"front"}));
    const Json r = w.ask(measureTwo(top, right));
    const Json& pair = r["pair"];
    CHECK(num(pair, "distance") == doctest::Approx(0.0).scale(1.0));
    CHECK(num(pair, "angleDeg") == doctest::Approx(90.0).epsilon(1e-9));
    // The shared edge runs along y (30 mm) at x = 110, z = 40.
    CHECK(num(pair, "sharedEdgeLength") == doctest::Approx(30.0).epsilon(1e-9));
    const Json& at = pair["angleAt"];
    const gp_Pnt apex = pntOf(at["apex"]);
    CHECK(apex.X() == doctest::Approx(110.0).epsilon(1e-9));
    CHECK(apex.Y() == doctest::Approx(0.0).scale(1.0));
    CHECK(apex.Z() == doctest::Approx(40.0).epsilon(1e-9));
    const gp_Vec a = vecOf(at["a"]), b = vecOf(at["b"]);
    CHECK(a.Magnitude() == doctest::Approx(1.0));
    CHECK(b.Magnitude() == doctest::Approx(1.0));
    CHECK(std::abs(a.Dot(b)) < 1e-9);
    // The arm of the top face lies in the top plane and points to the face (towards -x), that of the right face points down to it.
    CHECK(a.X() == doctest::Approx(-1.0));
    CHECK(b.Z() == doctest::Approx(-1.0));
    CHECK(num(w.ask(measureTwo(top, front))["pair"], "sharedEdgeLength") == doctest::Approx(20.0).epsilon(1e-9));
}

TEST_CASE("measure: the angle between two faces that are not at a right angle is the one up to 90 degrees") {
    // Two planes of the application: z = 0 and a plane tilted by 30 degrees about the x axis.
    World w;
    const double t = 30.0 / kDeg;
    const Json r = w.ask(measureTwo(planeRef(vec(0, 0, 0), vec(0, 0, 1)), planeRef(vec(0, 0, 0), vec(0, std::sin(t), std::cos(t)))));
    const Json& pair = r["pair"];
    CHECK(num(pair, "angleDeg") == doctest::Approx(30.0).epsilon(1e-9));
    CHECK(num(pair, "distance") == doctest::Approx(0.0).scale(1.0));
    const gp_Vec a = vecOf(pair["angleAt"]["a"]), b = vecOf(pair["angleAt"]["b"]);
    // The two arms leave the crossing line (the x axis) at right angles and enclose the angle.
    CHECK(std::abs(a.X()) < 1e-9);
    CHECK(std::abs(b.X()) < 1e-9);
    CHECK(std::acos(std::min(1.0, a.Dot(b))) * kDeg == doctest::Approx(30.0).epsilon(1e-6));
    // A tilted plane the other way round is the same angle, still not more than 90.
    const Json over = w.ask(measureTwo(planeRef(vec(0, 0, 0), vec(0, 0, 1)), planeRef(vec(0, 0, 0), vec(0, std::sin(2.0 * kPi / 3.0), std::cos(2.0 * kPi / 3.0)))));
    CHECK(num(over["pair"], "angleDeg") == doctest::Approx(60.0).epsilon(1e-9));
}

TEST_CASE("measure: the angle of two straight things and of a straight thing and a plane") {
    World w;
    // A line along x and a segment along (1, 1, 0): 45 degrees; they cross at the origin.
    const Json lines = w.ask(measureTwo(lineRef(vec(0, 0, 0), vec(1, 0, 0)), segmentRef(vec(-2, -2, 0), vec(3, 3, 0))))["pair"];
    CHECK(num(lines, "angleDeg") == doctest::Approx(45.0).epsilon(1e-9));
    CHECK(num(lines, "distance") == doctest::Approx(0.0).scale(1.0));
    CHECK(pntOf(lines["angleAt"]["apex"]).Distance(gp_Pnt(0, 0, 0)) < 1e-9);
    // Two lines at right angles that pass each other by 5 mm.
    const Json skew = w.ask(measureTwo(lineRef(vec(0, 0, 0), vec(1, 0, 0)), segmentRef(vec(0, 0, 5), vec(0, 10, 5))))["pair"];
    CHECK(num(skew, "distance") == doctest::Approx(5.0).epsilon(1e-12));
    CHECK(num(skew, "angleDeg") == doctest::Approx(90.0).epsilon(1e-9));
    CHECK(pntOf(skew["from"]).Distance(gp_Pnt(0, 0, 0)) < 1e-9);
    CHECK(pntOf(skew["to"]).Distance(gp_Pnt(0, 0, 5)) < 1e-9);
    // A line at 45 degrees to the plane z = 0: the arm in the plane is the projection of the line.
    const Json slope = w.ask(measureTwo(lineRef(vec(0, 0, 1), vec(1, 0, 1)), planeRef(vec(0, 0, 0), vec(0, 0, 1))))["pair"];
    CHECK(num(slope, "angleDeg") == doctest::Approx(45.0).epsilon(1e-9));
    CHECK(pntOf(slope["angleAt"]["apex"]).Distance(gp_Pnt(-1, 0, 0)) < 1e-9);
    const gp_Vec a = vecOf(slope["angleAt"]["a"]), b = vecOf(slope["angleAt"]["b"]);
    CHECK(b.Z() == doctest::Approx(0.0).scale(1.0));
    CHECK(a.Dot(b) == doctest::Approx(std::cos(45.0 / kDeg)).epsilon(1e-9));
    // The plane first: the same arms, the other way round.
    const Json flip = w.ask(measureTwo(planeRef(vec(0, 0, 0), vec(0, 0, 1)), lineRef(vec(0, 0, 1), vec(1, 0, 1))))["pair"];
    CHECK(num(flip, "angleDeg") == doctest::Approx(45.0).epsilon(1e-9));
    CHECK(vecOf(flip["angleAt"]["b"]).Z() > 0.5);
    // A line parallel to the plane, a line along its normal.
    const Json parallel = w.ask(measureTwo(lineRef(vec(0, 0, 7), vec(1, 2, 0)), planeRef(vec(0, 0, 0), vec(0, 0, 1))))["pair"];
    CHECK(num(parallel, "angleDeg") == doctest::Approx(0.0).scale(1.0));
    CHECK(num(parallel, "distance") == doctest::Approx(7.0).epsilon(1e-12));
    CHECK_FALSE(has(parallel, "angleAt"));
    const Json upright = w.ask(measureTwo(lineRef(vec(3, 4, 0), vec(0, 0, 1)), planeRef(vec(0, 0, 0), vec(0, 0, 1))))["pair"];
    CHECK(num(upright, "angleDeg") == doctest::Approx(90.0).epsilon(1e-9));
    CHECK(vecOf(upright["angleAt"]["b"]).Magnitude() == doctest::Approx(1.0));
    CHECK(std::abs(vecOf(upright["angleAt"]["b"]).Z()) < 1e-9);
}

TEST_CASE("measure: distances of points, lines, segments and planes of the application against their formulas") {
    World w;
    const auto distance = [&](const Json& a, const Json& b) { return num(w.ask(measureTwo(a, b))["pair"], "distance"); };
    CHECK(distance(pointRef(0, 0, 0), pointRef(3, 4, 12)) == doctest::Approx(13.0).epsilon(1e-12));
    CHECK(distance(pointRef(3, 4, 5), lineRef(vec(0, 0, 0), vec(0, 0, 1))) == doctest::Approx(5.0).epsilon(1e-12));
    // A segment ends where it ends: the point lies beyond its end.
    CHECK(distance(pointRef(0, 0, 9), segmentRef(vec(0, 0, 0), vec(0, 0, 4))) == doctest::Approx(5.0).epsilon(1e-12));
    CHECK(distance(pointRef(1, 2, 8), planeRef(vec(0, 0, 3), vec(0, 0, 1))) == doctest::Approx(5.0).epsilon(1e-12));
    // Parallel segments, overlapping in their length and not.
    CHECK(distance(segmentRef(vec(0, 0, 0), vec(10, 0, 0)), segmentRef(vec(2, 3, 4), vec(8, 3, 4))) == doctest::Approx(5.0).epsilon(1e-12));
    CHECK(distance(segmentRef(vec(0, 0, 0), vec(10, 0, 0)), segmentRef(vec(13, 4, 0), vec(20, 4, 0))) == doctest::Approx(5.0).epsilon(1e-12));
    // Two segments that cross, and two that pass each other.
    CHECK(distance(segmentRef(vec(-5, 0, 0), vec(5, 0, 0)), segmentRef(vec(0, -5, 0), vec(0, 5, 0))) == doctest::Approx(0.0).scale(1.0));
    CHECK(distance(segmentRef(vec(-5, 0, 0), vec(5, 0, 0)), segmentRef(vec(0, -5, 2), vec(0, 5, 2))) == doctest::Approx(2.0).epsilon(1e-12));
    // Planes: side by side, and crossing.
    CHECK(distance(planeRef(vec(0, 0, 0), vec(0, 0, 1)), planeRef(vec(5, 5, 7), vec(0, 0, -3))) == doctest::Approx(7.0).epsilon(1e-12));
    CHECK(distance(planeRef(vec(0, 0, 0), vec(0, 0, 1)), planeRef(vec(5, 5, 7), vec(1, 0, 0))) == doctest::Approx(0.0).scale(1.0));
    // A segment that goes through a plane, one that stops short of it, a line without end that is parallel.
    CHECK(distance(segmentRef(vec(0, 0, -1), vec(0, 0, 1)), planeRef(vec(0, 0, 0), vec(0, 0, 1))) == doctest::Approx(0.0).scale(1.0));
    CHECK(distance(segmentRef(vec(0, 0, 2), vec(0, 5, 6)), planeRef(vec(0, 0, 0), vec(0, 0, 1))) == doctest::Approx(2.0).epsilon(1e-12));
    CHECK(distance(lineRef(vec(0, 0, 4), vec(1, 0, 0)), planeRef(vec(0, 0, 0), vec(0, 0, 1))) == doctest::Approx(4.0).epsilon(1e-12));
    // A line and a plane that meet far from the points they were given at.
    CHECK(distance(lineRef(vec(0, 0, 1), vec(1, 0, 1)), planeRef(vec(0, 0, 0), vec(0, 0, 1))) == doctest::Approx(0.0).scale(1.0));
}

TEST_CASE("measure: things of the application against bodies: a point, a line and a plane stand in for themselves") {
    World w;
    const auto distance = [&](const Json& a, const Json& b) { return num(w.ask(measureTwo(a, b))["pair"], "distance"); };
    // b1 is the box 0..60 x 0..40 x 0..10.
    CHECK(distance(pointRef(70, 20, 5), bodyRef("b1")) == doctest::Approx(10.0).epsilon(1e-9));
    CHECK(distance(bodyRef("b1"), pointRef(70, 20, 5)) == doctest::Approx(10.0).epsilon(1e-9));
    CHECK(distance(pointRef(30, 20, 5), bodyRef("b1")) == doctest::Approx(0.0).scale(1.0));
    CHECK(distance(lineRef(vec(0, 0, 25), vec(1, 1, 0)), bodyRef("b1")) == doctest::Approx(15.0).epsilon(1e-9));
    CHECK(distance(planeRef(vec(0, 0, 25), vec(0, 0, 1)), bodyRef("b1")) == doctest::Approx(15.0).epsilon(1e-9));
    // A plane that cuts through the body, also through the round body of a sphere that it meets in no edge of its own.
    CHECK(distance(planeRef(vec(0, 0, 5), vec(0, 0, 1)), bodyRef("b1")) == doctest::Approx(0.0).scale(1.0));
    const gp_Pnt c = w.massCentre("b5");
    CHECK(distance(planeRef(vec(c.X() + 3.0, 0, 0), vec(1, 0, 0)), faceRef("b5", "f5:sphere")) == doctest::Approx(0.0).scale(1.0));
    CHECK(distance(planeRef(vec(c.X() + 9.0, 0, 0), vec(1, 0, 0)), faceRef("b5", "f5:sphere")) == doctest::Approx(3.0).epsilon(1e-6));
    CHECK(distance(segmentRef(vec(0, 0, 30), vec(0, 10, 30)), faceRef("b1", w.part("b1", "faces", {"end"}))) == doctest::Approx(20.0).epsilon(1e-9));
}

TEST_CASE("measure: the centre distance of round things, and of an axis") {
    World w;
    // Two cylinders: axes at (0, 100) and (30, 140), side by side: the distance of the axes is 50.
    const Json cylinders = w.ask(measureTwo(faceRef("b4", w.part("b4", "faces", {"side"})), faceRef("b7", w.part("b7", "faces", {"side"}))))["pair"];
    CHECK(num(cylinders, "centerDistance") == doctest::Approx(50.0).epsilon(1e-9));
    CHECK_FALSE(has(cylinders, "angleDeg"));
    // The rims of the two cylinders on the bottom: circles with centres 50 apart.
    const Json rims = w.ask(measureTwo(edgeRef("b4", w.part("b4", "edges", {"rim-"})), edgeRef("b7", w.part("b7", "edges", {"rim-"}))))["pair"];
    CHECK(num(rims, "centerDistance") == doctest::Approx(50.0).epsilon(1e-9));
    CHECK(num(rims, "distance") == doctest::Approx(50.0 - 5.0 - 3.0).epsilon(1e-6));
    // Two spheres' worth: sphere b5 against the torus b6: centres of the face and of the torus.
    const gp_Pnt s = w.massCentre("b5"), t = w.massCentre("b6");
    const Json round = w.ask(measureTwo(faceRef("b5", "f5:sphere"), faceRef("b6", "f6:torus")))["pair"];
    CHECK(num(round, "centerDistance") == doctest::Approx(s.Distance(t)).epsilon(1e-9));
    // A sphere against a cylinder: the distance of the sphere's centre from the axis of the cylinder.
    const Json mixed = w.ask(measureTwo(faceRef("b5", "f5:sphere"), faceRef("b4", w.part("b4", "faces", {"side"}))))["pair"];
    CHECK(num(mixed, "centerDistance") == doctest::Approx(std::hypot(s.X() - 0.0, s.Y() - 100.0)).epsilon(1e-9));
    // A flat face has no centre.
    CHECK_FALSE(has(w.ask(measureTwo(faceRef("b3", w.part("b3", "faces", {"top"})), faceRef("b5", "f5:sphere")))["pair"], "centerDistance"));
}

TEST_CASE("measure: a sphere against a torus is the gap between their surfaces; a body is 0 apart from itself") {
    World w;
    const gp_Pnt s = w.massCentre("b5"), t = w.massCentre("b6");
    // The torus is about 100 mm away: its nearest point is the outer rim, 15 + 4 from its centre.
    const double gap = num(w.ask(measureTwo(bodyRef("b5"), bodyRef("b6")))["pair"], "distance");
    CHECK(gap == doctest::Approx(s.Distance(t) - 6.0 - 19.0).epsilon(1e-6));
    // Bodies that overlap are in measure_pairs_test.cpp.
    CHECK(num(w.ask(measureTwo(bodyRef("b1"), bodyRef("b1")))["pair"], "distance") == doctest::Approx(0.0).scale(1.0));
}

TEST_CASE("measure: the area of a free-form body is the one model.sync gave it, and the right one") {
    // A cylinder of radius 10 and height 20 scaled by 2, 3 and 0.5: an ellipse with the half axes 20 and 30, 10 high.
    InspectClient c;
    const Json cylinder{{"id", "f3"}, {"type", "cylinder"}, {"name", "f3"}, {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                        {"center", {{"x", 100.0}, {"y", 0.0}}}, {"diameter", mm(20)}, {"height", mm(20)}, {"operation", "newBody"}, {"body", "b2"}};
    const Json scale{{"id", "f4"}, {"type", "scale"}, {"name", "f4"}, {"component", "root"}, {"bodies", {"b2"}}, {"point", {{"kind", "originPoint"}}},
                     {"factors", {{"x", {{"value", 2.0}}}, {"y", {{"value", 3.0}}}, {"z", {{"value", 0.5}}}}}};
    const Reply synced = c.sync(boxDocument(Json::array({cylinder, scale}), Json::array({body("b2", "f3")})));
    REQUIRE_MESSAGE(synced.header["outcome"] == "ok", synced.header.dump());
    const double shown = bodyResult(synced, "b2")["area"].get<double>();
    const Reply measured = c.call(Json{{"type", "inspect.measure"}, {"a", bodyRef("b2")}});
    CHECK(measured.header["a"]["area"].get<double>() == shown);
    const double around = 4.0 * 30.0 * std::comp_ellint_2(std::sqrt(1.0 - 400.0 / 900.0));
    CHECK(shown == doctest::Approx(2.0 * std::numbers::pi * 20.0 * 30.0 + 10.0 * around).epsilon(1e-9));
}

// ------------------------------------------------------------------------------------------------ what goes wrong

TEST_CASE("measure: a name that finds no part is the problem of that item and gives no pair; the other item is still measured") {
    World w;
    const Json r = w.ask(measureTwo(faceRef("b1", "f2:nothing"), bodyRef("b3")));
    const Json& a = r["a"];
    REQUIRE(has(a, "problem"));
    CHECK(a["problem"]["code"] == "reference_lost");
    CHECK_FALSE(has(a, "area"));
    CHECK(has(r["b"], "area"));
    CHECK_FALSE(has(r, "pair"));
}

TEST_CASE("measure: a body the last sync did not build is unknown_body; a zero direction or an empty segment is bad_message") {
    World w;
    const Reply unknown = w.c.call(measureOne(bodyRef("nope")));
    CHECK(unknown.header["type"] == "error");
    CHECK(unknown.header["code"] == "unknown_body");
    const Reply none = w.c.call(measureOne(lineRef(vec(0, 0, 0), vec(0, 0, 0))));
    CHECK(none.header["code"] == "bad_message");
    const Reply empty = w.c.call(measureTwo(bodyRef("b1"), segmentRef(vec(1, 1, 1), vec(1, 1, 1))));
    CHECK(empty.header["code"] == "bad_message");
    const Reply flat = w.c.call(measureOne(planeRef(vec(0, 0, 0), vec(0, 0, 0))));
    CHECK(flat.header["code"] == "bad_message");
    CHECK(w.c.call(Json{{"type", "ping"}}).header["type"] == "pong");
}

TEST_CASE("measure: geometry in coordinates can be measured before any model.sync") {
    InspectClient c;
    const Reply r = c.call(measureTwo(pointRef(0, 0, 0), pointRef(0, 3, 4)));
    REQUIRE(r.header["type"] == "measureResult");
    CHECK(r.header["revision"] == 0);
    CHECK(num(r.header["pair"], "distance") == doctest::Approx(5.0).epsilon(1e-12));
}

TEST_CASE("measure: it stops when the command is cancelled") {
    model::BodyShape shape;
    model::MeshedBody display;
    inspect::BuiltBody built{"x", &shape, &display};
    const inspect::InspectContext context("inspect.measure", {{"x", built}}, 3, model::DisplayAccuracy::Normal, [] { return true; });
    protocol::InspectMeasureCommand command;
    command.a = protocol::MeasurePointRef{};
    try {
        (void)inspect::measure(command, context);
        FAIL("not cancelled");
    } catch (const EngineError& e) {
        CHECK(std::string(e.code()) == "cancelled");
    }
}

TEST_CASE("measure: the length of an elliptical edge is exact, its radii are the two radii, and a lost name is named") {
    // An elliptical prism: a = 20, b = 10, 5 high.
    const double a = 20.0, b = 10.0;
    const TopoDS_Edge ring = BRepBuilderAPI_MakeEdge(gp_Elips(gp_Ax2(gp_Pnt(10, 20, 0), gp_Dir(0, 0, 1), gp_Dir(1, 0, 0)), a, b)).Edge();
    const TopoDS_Face face = BRepBuilderAPI_MakeFace(BRepBuilderAPI_MakeWire(ring).Wire()).Face();
    model::BodyShape shape;
    shape.shape = BRepPrimAPI_MakePrism(face, gp_Vec(0, 0, 5)).Shape();
    int n = 0;
    std::string ellipseName;
    for (TopExp_Explorer e(shape.shape, TopAbs_EDGE); e.More(); e.Next()) {
        const std::string name = "e" + std::to_string(n++);
        shape.edges.push_back({name, e.Current()});
        if (ellipseName.empty() && BRepAdaptor_Curve(TopoDS::Edge(e.Current())).GetType() == GeomAbs_Ellipse) ellipseName = name;
    }
    REQUIRE_FALSE(ellipseName.empty());
    model::MeshedBody display;
    display.info.meshKey = "key-1";
    inspect::BuiltBody built{"x", &shape, &display};
    const inspect::InspectContext context("inspect.measure", {{"x", built}}, 3, model::DisplayAccuracy::Normal, {});
    protocol::InspectMeasureCommand command;
    protocol::BodyEdgeGeomRef ref;
    ref.edge.body = "x";
    ref.edge.edge = ellipseName;
    command.a = ref;
    // The same series as the formula of the perimeter of an ellipse.
    const double h = (a - b) * (a - b) / ((a + b) * (a + b));
    double sum = 1.0, coef = 1.0, hp = 1.0;
    for (int k = 1; k < 40; ++k) {
        coef *= (0.5 - (k - 1)) / k;
        hp *= h;
        sum += coef * coef * hp;
    }
    const double perimeter = kPi * (a + b) * sum;
    const protocol::MeasuredItem item = inspect::measure(command, context).message.a;
    REQUIRE(item.curve.has_value());
    CHECK(*item.curve == "ellipse");
    // The kernel's form without a tolerance is 1.3e-3 off here; the measure is to a few 1e-10.
    CHECK(rel(*item.length, perimeter) < 1e-9);
    CHECK(*item.radius == doctest::Approx(a));
    CHECK(*item.minorRadius == doctest::Approx(b));
    CHECK(item.center->x == doctest::Approx(10.0));
    CHECK(item.meshKey == "key-1");

    ref.edge.edge = "e99";
    command.a = ref;
    const protocol::MeasuredItem lost = inspect::measure(command, context).message.a;
    REQUIRE(lost.problem.has_value());
    CHECK(lost.problem->code == "reference_lost");
    CHECK_FALSE(lost.length.has_value());
}
