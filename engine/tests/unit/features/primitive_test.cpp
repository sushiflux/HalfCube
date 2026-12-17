// The primitive steps (features/primitive.cpp, kernel side features/primitive_ops.cpp): box, cylinder, sphere and torus on a plane
// the user chose. Direct tests of the kernel side in a tilted frame (volume, place, the role of every face), and the real engine
// with documents: every plane kind that exists, every operation, the sizes the engine refuses, the problems of the plane and
// the cache. The naming rules are in primitive_naming_test.cpp.
#include "features/primitive_ops.hpp"

#include "features/naming_fixture.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"

#include <BRepGProp.hxx>
#include <BRep_Tool.hxx>
#include <GProp_GProps.hxx>
#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <set>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = 3.14159265358979323846;

// An arbitrary right-handed frame: u = (2, 1, -2) / 3, v = n x u, n = (1, 2, 2) / 3, origin (5, -7, 3).
model::Frame tilted() {
    model::Frame f;
    f.origin = {5.0, -7.0, 3.0};
    f.u = {2.0 / 3.0, 1.0 / 3.0, -2.0 / 3.0};
    f.normal = {1.0 / 3.0, 2.0 / 3.0, 2.0 / 3.0};
    f.v = {-2.0 / 3.0, 2.0 / 3.0, -1.0 / 3.0};
    return f;
}

// The coordinates of a point in a frame: along u, along v, along the normal, measured from the frame's origin.
struct Local {
    double u, v, n;
};
Local localOf(const model::Frame& f, const gp_Pnt& p) {
    const double dx = p.X() - f.origin.x, dy = p.Y() - f.origin.y, dz = p.Z() - f.origin.z;
    return {dx * f.u.x + dy * f.u.y + dz * f.u.z, dx * f.v.x + dy * f.v.y + dz * f.v.z, dx * f.normal.x + dy * f.normal.y + dz * f.normal.z};
}

const model::Named& part(const std::vector<model::Named>& list, const std::string& name) {
    for (const auto& n : list)
        if (n.name == name) return n;
    FAIL("no part " << name);
    return list.front();
}

std::set<std::string> namesOf(const std::vector<model::Named>& list) {
    std::set<std::string> out;
    for (const auto& n : list) out.insert(n.name);
    return out;
}

gp_Pnt centreOfMass(const TopoDS_Shape& shape) {
    GProp_GProps props;
    BRepGProp::VolumeProperties(shape, props);
    return props.CentreOfMass();
}

// The check every primitive passes: a valid solid, the volume of the formula to 1e-9, every part named.
void checkSolid(const features::PrimitiveResult& r, double volume, int faces) {
    const std::string why = r.problem ? r.problem->message : std::string("no problem");
    INFO(why);
    REQUIRE(r.body.has_value());
    const kernel::ShapeFacts facts = kernel::inspectShape(r.body->shape);
    CHECK(facts.valid);
    CHECK(facts.solidCount == 1);
    CHECK(facts.faceCount == faces);
    CHECK(facts.volume == doctest::Approx(volume).epsilon(1e-9));
    REQUIRE(r.check.has_value());
    CHECK(r.check->valid);
    CHECK(r.check->expectedVolume == doctest::Approx(volume).epsilon(1e-12));
}

} // namespace

// ------------------------------------------------------------------------------------------------ kernel side

TEST_CASE("primitive box in a tilted frame: volume, place and the role of every face") {
    const model::Frame f = tilted();
    // 8 wide along u, 6 deep along v, 5 high along the normal, its base centred at (3, -2) of the plane.
    const auto r = features::buildBox(f, 3.0, -2.0, 8.0, 6.0, 5.0, false, "f7", "Box f7");
    checkSolid(r, 8.0 * 6.0 * 5.0, 6);
    const model::BodyShape& b = *r.body;
    // The centre of the solid: the base centre moved half the height along the normal.
    const Local c = localOf(f, centreOfMass(b.shape));
    CHECK(c.u == doctest::Approx(3.0).epsilon(1e-9));
    CHECK(c.v == doctest::Approx(-2.0).epsilon(1e-9));
    CHECK(c.n == doctest::Approx(2.5).epsilon(1e-9));
    CHECK(namesOf(b.faces) == std::set<std::string>{"f7:top", "f7:bottom", "f7:back", "f7:front", "f7:right", "f7:left"});
    // Every face lies where its role says, seen from the frame (not from the world).
    const auto at = [&](const char* role) { return localOf(f, model::detail::centreOf(part(b.faces, std::string("f7:") + role).shape)); };
    CHECK(at("top").n == doctest::Approx(5.0).epsilon(1e-9));
    CHECK(at("bottom").n == doctest::Approx(0.0).epsilon(1e-9).scale(1.0));
    CHECK(at("back").v == doctest::Approx(-2.0 + 3.0).epsilon(1e-9));
    CHECK(at("front").v == doctest::Approx(-2.0 - 3.0).epsilon(1e-9));
    CHECK(at("right").u == doctest::Approx(3.0 + 4.0).epsilon(1e-9));
    CHECK(at("left").u == doctest::Approx(3.0 - 4.0).epsilon(1e-9));
    // Twelve edges and eight corners, each named after the faces it joins, one per axis.
    CHECK(b.edges.size() == 12);
    CHECK(b.vertices.size() == 8);
    const auto edges = namesOf(b.edges);
    CHECK(edges.count("f7:edge:top-back") == 1);
    CHECK(edges.count("f7:edge:bottom-front") == 1);
    CHECK(edges.count("f7:edge:back-right") == 1);
    CHECK(edges.count("f7:edge:front-left") == 1);
    CHECK(edges.count("f7:edge:top-left") == 1);
    const auto corner = localOf(f, BRep_Tool::Pnt(TopoDS::Vertex(part(b.vertices, "f7:vertex:top-front-left").shape)));
    CHECK(corner.u == doctest::Approx(-1.0).epsilon(1e-9));
    CHECK(corner.v == doctest::Approx(-5.0).epsilon(1e-9));
    CHECK(corner.n == doctest::Approx(5.0).epsilon(1e-9));
}

TEST_CASE("primitive box with a negative height goes against the normal; the roles still follow the frame") {
    const model::Frame f = tilted();
    const auto r = features::buildBox(f, 0.0, 0.0, 4.0, 4.0, -6.0, false, "f1", "Box f1");
    checkSolid(r, 4.0 * 4.0 * 6.0, 6);
    const model::BodyShape& b = *r.body;
    CHECK(localOf(f, centreOfMass(b.shape)).n == doctest::Approx(-3.0).epsilon(1e-9));
    // The top is the face on the plane, the bottom the one six millimetres below it.
    CHECK(localOf(f, model::detail::centreOf(part(b.faces, "f1:top").shape)).n == doctest::Approx(0.0).epsilon(1e-9).scale(1.0));
    CHECK(localOf(f, model::detail::centreOf(part(b.faces, "f1:bottom").shape)).n == doctest::Approx(-6.0).epsilon(1e-9));
}

TEST_CASE("primitive box symmetric stands half on each side of the plane, for either sign of the height") {
    const model::Frame f = tilted();
    for (const double h : {6.0, -6.0}) {
        const auto r = features::buildBox(f, 0.0, 0.0, 4.0, 4.0, h, true, "f1", "Box f1");
        checkSolid(r, 4.0 * 4.0 * 6.0, 6);
        const model::BodyShape& b = *r.body;
        CHECK(localOf(f, centreOfMass(b.shape)).n == doctest::Approx(0.0).epsilon(1e-9).scale(1.0));
        CHECK(localOf(f, model::detail::centreOf(part(b.faces, "f1:top").shape)).n == doctest::Approx(3.0).epsilon(1e-9));
        CHECK(localOf(f, model::detail::centreOf(part(b.faces, "f1:bottom").shape)).n == doctest::Approx(-3.0).epsilon(1e-9));
    }
}

TEST_CASE("primitive cylinder in a tilted frame: volume, place and caps") {
    const model::Frame f = tilted();
    const auto r = features::buildCylinder(f, -3.0, 4.0, 10.0, 7.0, "f2", "Cylinder f2");
    checkSolid(r, kPi * 25.0 * 7.0, 3);
    const model::BodyShape& b = *r.body;
    const Local c = localOf(f, centreOfMass(b.shape));
    CHECK(c.u == doctest::Approx(-3.0).epsilon(1e-9));
    CHECK(c.v == doctest::Approx(4.0).epsilon(1e-9));
    CHECK(c.n == doctest::Approx(3.5).epsilon(1e-9));
    CHECK(namesOf(b.faces) == std::set<std::string>{"f2:side", "f2:cap+", "f2:cap-"});
    CHECK(localOf(f, model::detail::centreOf(part(b.faces, "f2:cap+").shape)).n == doctest::Approx(7.0).epsilon(1e-9));
    CHECK(localOf(f, model::detail::centreOf(part(b.faces, "f2:cap-").shape)).n == doctest::Approx(0.0).epsilon(1e-9).scale(1.0));
    CHECK(namesOf(b.edges) == std::set<std::string>{"f2:edge:rim+", "f2:edge:rim-", "f2:edge:seam"});
    CHECK(namesOf(b.vertices) == std::set<std::string>{"f2:vertex:seam+", "f2:vertex:seam-"});
}

TEST_CASE("primitive cylinder with a negative height: cap+ is the end on the plane") {
    const model::Frame f = tilted();
    const auto r = features::buildCylinder(f, 0.0, 0.0, 6.0, -9.0, "f2", "Cylinder f2");
    checkSolid(r, kPi * 9.0 * 9.0, 3);
    CHECK(localOf(f, model::detail::centreOf(part(r.body->faces, "f2:cap+").shape)).n == doctest::Approx(0.0).epsilon(1e-9).scale(1.0));
    CHECK(localOf(f, model::detail::centreOf(part(r.body->faces, "f2:cap-").shape)).n == doctest::Approx(-9.0).epsilon(1e-9));
}

TEST_CASE("primitive sphere in a tilted frame: volume, centre and names") {
    const model::Frame f = tilted();
    const auto r = features::buildSphere(f, 2.0, 3.0, 12.0, "f3", "Sphere f3");
    checkSolid(r, 4.0 / 3.0 * kPi * 216.0, 1);
    const Local c = localOf(f, centreOfMass(r.body->shape));
    CHECK(c.u == doctest::Approx(2.0).epsilon(1e-9));
    CHECK(c.v == doctest::Approx(3.0).epsilon(1e-9));
    CHECK(c.n == doctest::Approx(0.0).epsilon(1e-9).scale(1.0));
    CHECK(namesOf(r.body->faces) == std::set<std::string>{"f3:sphere"});
    CHECK(namesOf(r.body->edges) == std::set<std::string>{"f3:edge:seam", "f3:edge:pole+", "f3:edge:pole-"});
    CHECK(namesOf(r.body->vertices) == std::set<std::string>{"f3:vertex:pole+", "f3:vertex:pole-"});
    // The poles lie on the normal through the centre, six millimetres either way.
    const Local pole = localOf(f, BRep_Tool::Pnt(TopoDS::Vertex(part(r.body->vertices, "f3:vertex:pole+").shape)));
    CHECK(pole.n == doctest::Approx(6.0).epsilon(1e-9));
}

TEST_CASE("primitive torus in a tilted frame: volume, centre and names") {
    const model::Frame f = tilted();
    const auto r = features::buildTorus(f, -1.0, 2.0, 30.0, 8.0, "f4", "Torus f4");
    checkSolid(r, 2.0 * kPi * kPi * 15.0 * 16.0, 1);
    const Local c = localOf(f, centreOfMass(r.body->shape));
    CHECK(c.u == doctest::Approx(-1.0).epsilon(1e-9));
    CHECK(c.v == doctest::Approx(2.0).epsilon(1e-9));
    CHECK(c.n == doctest::Approx(0.0).epsilon(1e-9).scale(1.0));
    CHECK(namesOf(r.body->faces) == std::set<std::string>{"f4:torus"});
    CHECK(namesOf(r.body->edges) == std::set<std::string>{"f4:edge:major", "f4:edge:minor"});
    CHECK(namesOf(r.body->vertices) == std::set<std::string>{"f4:vertex:seam"});
}

TEST_CASE("primitives: random sizes always give valid solids of the formula's volume") {
    // A fixed pseudo-random sequence, so a failure can be reproduced.
    std::uint64_t state = 0x9E3779B97F4A7C15ULL;
    const auto next = [&](double lo, double hi) {
        state = state * 6364136223846793005ULL + 1442695040888963407ULL;
        return lo + (hi - lo) * static_cast<double>(state >> 11) / static_cast<double>(1ULL << 53);
    };
    const model::Frame f = tilted();
    for (int i = 0; i < 20; ++i) {
        const double a = next(0.5, 80.0), b = next(0.5, 80.0), c = next(-60.0, 60.0);
        const double cu = next(-50.0, 50.0), cv = next(-50.0, 50.0);
        INFO("run " << i << ": " << a << " " << b << " " << c);
        if (std::abs(c) < 0.5) continue;
        checkSolid(features::buildBox(f, cu, cv, a, b, c, false, "f1", "Box f1"), features::boxVolume(a, b, c), 6);
        checkSolid(features::buildCylinder(f, cu, cv, a, c, "f1", "Cylinder f1"), features::cylinderVolume(a, c), 3);
        checkSolid(features::buildSphere(f, cu, cv, a, "f1", "Sphere f1"), features::sphereVolume(a), 1);
        const double major = std::max(a, b) + 1.0, minor = std::min(a, b);
        checkSolid(features::buildTorus(f, cu, cv, major, minor, "f1", "Torus f1"), features::torusVolume(major, minor), 1);
    }
}

TEST_CASE("primitives: a cancelled step throws, it never returns a body") {
    const model::Frame f = tilted();
    const CancelCheck always = [] { return true; };
    const auto code = [&](const auto& call) {
        try {
            call();
        } catch (const EngineError& e) {
            return e.code();
        }
        return std::string();
    };
    CHECK(code([&] { features::buildBox(f, 0, 0, 1, 1, 1, false, "f1", "Box f1", always); }) == protocol::err::kCancelled);
    CHECK(code([&] { features::buildCylinder(f, 0, 0, 1, 1, "f1", "Cylinder f1", always); }) == protocol::err::kCancelled);
    CHECK(code([&] { features::buildSphere(f, 0, 0, 1, "f1", "Sphere f1", always); }) == protocol::err::kCancelled);
    CHECK(code([&] { features::buildTorus(f, 0, 0, 2, 1, "f1", "Torus f1", always); }) == protocol::err::kCancelled);
}

// ------------------------------------------------------------------------------------------------ the engine

namespace {

Json planeXy() { return Json{{"kind", "originPlane"}, {"plane", "xy"}}; }
Json planeFace(const std::string& body, const std::string& face) {
    return Json{{"kind", "bodyFace"}, {"face", {{"body", body}, {"face", face}}}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}};
}

Json primitive(const std::string& type, const std::string& id, Json fields, const Json& plane, double cx, double cy, const std::string& operation,
               const std::string& body, const Json& moreTargets = Json()) {
    fields["id"] = id;
    fields["type"] = type;
    fields["name"] = id;
    fields["component"] = "root";
    fields["plane"] = plane;
    fields["center"] = {{"x", cx}, {"y", cy}};
    fields["operation"] = operation;
    fields["body"] = body;
    if (!moreTargets.is_null()) fields["moreTargets"] = moreTargets;
    return fields;
}
Json boxStep(const std::string& id, const Json& plane, double cx, double cy, double w, double d, double h, const std::string& operation = "newBody",
             const std::string& body = "b2") {
    return primitive("box", id, {{"width", mm(w)}, {"depth", mm(d)}, {"height", mm(h)}}, plane, cx, cy, operation, body);
}
Json cylinderStep(const std::string& id, const Json& plane, double cx, double cy, double diameter, double h, const std::string& operation = "newBody",
                  const std::string& body = "b2") {
    return primitive("cylinder", id, {{"diameter", mm(diameter)}, {"height", mm(h)}}, plane, cx, cy, operation, body);
}
Json sphereStep(const std::string& id, const Json& plane, double cx, double cy, double diameter, const std::string& operation = "newBody",
                const std::string& body = "b2") {
    return primitive("sphere", id, {{"diameter", mm(diameter)}}, plane, cx, cy, operation, body);
}
Json torusStep(const std::string& id, const Json& plane, double cx, double cy, double major, double minor, const std::string& operation = "newBody",
               const std::string& body = "b2") {
    return primitive("torus", id, {{"majorDiameter", mm(major)}, {"minorDiameter", mm(minor)}}, plane, cx, cy, operation, body);
}

constexpr double kB1 = 60.0 * 40.0 * 10.0;  // boxDocument: b1 is 60 x 40 x 10 from the origin, its top at z = 10 (face f2:end)

// b1 from boxDocument and the given step, which makes b2 when it is a newBody.
Json withStep(const Json& step, bool makesB2 = true) { return boxDocument(Json::array({step}), makesB2 ? Json::array({body("b2", step["id"])}) : Json::array()); }

// A sync that the engine refuses: the error reply.
Json refused(const Json& doc) {
    Client c;
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "error", r.header.dump());
    return r.header;
}

} // namespace

TEST_CASE("primitive steps on the xy plane: the four kinds make their bodies with the formula's volume and fixed names") {
    Client c;
    const Json doc = boxDocument(Json::array({boxStep("f3", planeXy(), 100, 0, 20, 30, 40, "newBody", "b3"), cylinderStep("f4", planeXy(), 0, 100, 10, 20, "newBody", "b4"),
                                              sphereStep("f5", planeXy(), 0, -100, 12, "newBody", "b5"), torusStep("f6", planeXy(), -100, 0, 30, 8, "newBody", "b6")}),
                                 Json::array({body("b3", "f3"), body("b4", "f4"), body("b5", "f5"), body("b6", "f6")}));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    for (const char* id : {"f3", "f4", "f5", "f6"}) CHECK_MESSAGE(stateOf(r, id) == "ok", stepResult(r, id).dump());
    CHECK(volumeOf(r, "b3") == doctest::Approx(24000.0).epsilon(1e-9));
    CHECK(volumeOf(r, "b4") == doctest::Approx(kPi * 25.0 * 20.0).epsilon(1e-9));
    CHECK(volumeOf(r, "b5") == doctest::Approx(4.0 / 3.0 * kPi * 216.0).epsilon(1e-9));
    CHECK(volumeOf(r, "b6") == doctest::Approx(2.0 * kPi * kPi * 15.0 * 16.0).epsilon(1e-9));
    CHECK(faceNames(r, "b3") == std::set<std::string>{"f3:top", "f3:bottom", "f3:back", "f3:front", "f3:right", "f3:left"});
    CHECK(faceNames(r, "b4") == std::set<std::string>{"f4:side", "f4:cap+", "f4:cap-"});
    CHECK(faceNames(r, "b5") == std::set<std::string>{"f5:sphere"});
    CHECK(faceNames(r, "b6") == std::set<std::string>{"f6:torus"});
    CHECK(edgeNames(r, "b3").size() == 12);
    CHECK(vertexNames(r, "b3").size() == 8);
    // Where the box stands: its top lies 40 mm above the plane, its right side at x = 110, its back at y = 15.
    CHECK(facePlaneOf(r, "b3", "f3:top").point.Z() == doctest::Approx(40.0).epsilon(1e-9));
    CHECK(facePlaneOf(r, "b3", "f3:top").normal.Z() == doctest::Approx(1.0));
    CHECK(facePlaneOf(r, "b3", "f3:right").point.X() == doctest::Approx(110.0).epsilon(1e-9));
    CHECK(facePlaneOf(r, "b3", "f3:back").point.Y() == doctest::Approx(15.0).epsilon(1e-9));
    CHECK(facePlaneOf(r, "b4", "f4:cap+").point.Z() == doctest::Approx(20.0).epsilon(1e-9));
    // The check values of the step are the formula's.
    CHECK(stepResult(r, "f3")["check"]["expectedVolume"] == doctest::Approx(24000.0));
    CHECK(stepResult(r, "f3")["check"]["valid"] == true);
    // Nothing of a sketch: the steps hold no frame and no profile, and no sketch step was added.
    CHECK_FALSE(stepResult(r, "f3").contains("frame"));
    int sketches = 0;
    for (const Json& s : r.header["steps"])
        if (s.contains("frame")) ++sketches;
    CHECK(sketches == 1);  // the sketch f1 of boxDocument
}

TEST_CASE("primitive steps on the xz plane: the roles follow the plane's frame (u = +X, v = +Z, normal = -Y)") {
    Client c;
    const Json plane{{"kind", "originPlane"}, {"plane", "xz"}};
    const Reply r = c.sync(withStep(boxStep("f3", plane, 10, 5, 4, 6, 8)));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK(facePlaneOf(r, "b2", "f3:top").normal.Y() == doctest::Approx(-1.0));
    CHECK(facePlaneOf(r, "b2", "f3:top").point.Y() == doctest::Approx(-8.0).epsilon(1e-9));
    CHECK(facePlaneOf(r, "b2", "f3:right").point.X() == doctest::Approx(12.0).epsilon(1e-9));
    CHECK(facePlaneOf(r, "b2", "f3:back").point.Z() == doctest::Approx(8.0).epsilon(1e-9));
    CHECK(facePlaneOf(r, "b2", "f3:front").point.Z() == doctest::Approx(2.0).epsilon(1e-9));
}

TEST_CASE("primitive steps on a body face: the centre is in the face's sketch coordinates; joined, cut and intersected") {
    Client c;
    // The top of b1 (z = 10, normal +Z, up +Y: u = +X, v = +Y from the model origin). A 10 x 10 x 5 box stands on it at (30, 20).
    {
        const Reply r = c.sync(boxDocument(Json::array({boxStep("f3", planeFace("b1", "f2:end"), 30, 20, 10, 10, 5, "join", "b1")})));
        REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
        CHECK(volumeOf(r, "b1") == doctest::Approx(kB1 + 500.0).epsilon(1e-9));
        CHECK(facePlaneOf(r, "b1", "f3:top").point.Z() == doctest::Approx(15.0).epsilon(1e-9));
        CHECK(facePlaneOf(r, "b1", "f3:right").point.X() == doctest::Approx(35.0).epsilon(1e-9));
        CHECK(stepResult(r, "f3")["check"]["valid"] == true);
        CHECK(bodyResult(r, "b1")["featureId"] == "f3");
    }
    // The same box pointing into the material lies inside b1: a join adds nothing.
    {
        const Reply r = c.sync(boxDocument(Json::array({boxStep("f3", planeFace("b1", "f2:end"), 30, 20, 10, 10, -5, "join", "b1")})));
        CHECK(stateOf(r, "f3") == "error");
        CHECK(problemOf(r, "f3") == "join_adds_nothing");
        CHECK(volumeOf(r, "b1") == doctest::Approx(kB1).epsilon(1e-9));
    }
    // Cut: a cylinder of 10 mm through the whole body (plane z = 0, 10 mm high).
    {
        const Reply r = c.sync(boxDocument(Json::array({cylinderStep("f3", planeXy(), 30, 20, 10, 10, "cut", "b1")})));
        REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
        CHECK(volumeOf(r, "b1") == doctest::Approx(kB1 - kPi * 25.0 * 10.0).epsilon(1e-9));
        CHECK(faceNames(r, "b1").count("f3:side") == 1);
    }
    // A cut that reaches nothing: the cylinder stands far off.
    {
        const Reply r = c.sync(boxDocument(Json::array({cylinderStep("f3", planeXy(), 500, 500, 10, 10, "cut", "b1")})));
        CHECK(stateOf(r, "f3") == "error");
        CHECK(problemOf(r, "f3") == "cut_misses");
    }
    // Intersect: of the 60 x 40 x 10 body only what a 20 x 20 x 20 box shares with it is left (20 x 20 x 10).
    {
        const Reply r = c.sync(boxDocument(Json::array({boxStep("f3", planeXy(), 30, 20, 20, 20, 20, "intersect", "b1")})));
        REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
        CHECK(volumeOf(r, "b1") == doctest::Approx(4000.0).epsilon(1e-9));
    }
    // A tool that touches nothing of the target: intersect_empty.
    {
        const Reply r = c.sync(boxDocument(Json::array({sphereStep("f3", planeXy(), 500, 500, 10, "intersect", "b1")})));
        CHECK(stateOf(r, "f3") == "error");
        CHECK(problemOf(r, "f3") == "intersect_empty");
    }
}

TEST_CASE("primitive steps: sizes the engine refuses are refused as bad_document naming the field, never built") {
    const auto bad = [&](const Json& step, const std::string& field) {
        const Json h = refused(withStep(step));
        INFO(h.dump());
        CHECK(h["code"] == protocol::err::kBadDocument);
        CHECK(h["message"].get<std::string>().find(field) != std::string::npos);
    };
    bad(boxStep("f3", planeXy(), 0, 0, 0, 10, 10), "width");
    bad(boxStep("f3", planeXy(), 0, 0, -5, 10, 10), "width");
    bad(boxStep("f3", planeXy(), 0, 0, 10, 0, 10), "depth");
    bad(boxStep("f3", planeXy(), 0, 0, 10, 10, 0), "height");
    bad(boxStep("f3", planeXy(), 0, 0, 10, 10, 1e-9), "height");
    bad(cylinderStep("f3", planeXy(), 0, 0, 0, 10), "diameter");
    bad(cylinderStep("f3", planeXy(), 0, 0, 10, 0), "height");
    bad(sphereStep("f3", planeXy(), 0, 0, -1), "diameter");
    bad(torusStep("f3", planeXy(), 0, 0, 10, 0), "minorDiameter");
    // The tube as wide as the ring, or wider.
    bad(torusStep("f3", planeXy(), 0, 0, 10, 10), "minorDiameter");
    bad(torusStep("f3", planeXy(), 0, 0, 10, 12), "minorDiameter");
    // A size that is not a length.
    Json wrongUnit = sphereStep("f3", planeXy(), 0, 0, 10);
    wrongUnit["diameter"] = Json{{"value", 10.0}, {"unit", "deg"}};
    bad(wrongUnit, "diameter");
    // Beyond the model extent: limit_exceeded, as for every length.
    const Json huge = refused(withStep(sphereStep("f3", planeXy(), 0, 0, 1e12)));
    CHECK(huge["code"] == protocol::err::kLimitExceeded);
    const Json farOff = refused(withStep(sphereStep("f3", planeXy(), 1e12, 0, 10)));
    CHECK(farOff["code"] == protocol::err::kLimitExceeded);
    // A small but allowed size builds.
    Client c;
    const Reply tiny = c.sync(withStep(boxStep("f3", planeXy(), 0, 0, 0.001, 0.001, 0.001)));
    CHECK(stateOf(tiny, "f3") == "ok");
    // Reaching beyond the model extent although every value is within it: a problem of the step, the others still build.
    const Reply reach = c.sync(withStep(sphereStep("f3", planeXy(), 450000.0, 0, 200000.0)));
    CHECK(stateOf(reach, "f3") == "error");
    CHECK(problemOf(reach, "f3") == "extent_exceeded");
    CHECK(volumeOf(reach, "b1") == doctest::Approx(kB1).epsilon(1e-9));
}

TEST_CASE("primitive steps: a plane that is not there fails the step by name, nothing is guessed") {
    Client c;
    // The face does not exist on b1.
    {
        const Reply r = c.sync(withStep(boxStep("f3", planeFace("b1", "f2:nowhere"), 0, 0, 5, 5, 5)));
        CHECK(stateOf(r, "f3") == "error");
        CHECK(problemOf(r, "f3") == "reference_lost");
        CHECK(stepResult(r, "f3")["problem"]["reference"]["step"] == "f3");
        CHECK(stepResult(r, "f3")["problem"]["reference"]["field"] == "plane.face");
        CHECK_FALSE(hasBody(r, "b2"));
    }
    // A face that is not planar: the side of a cylinder.
    {
        Json doc = boxDocument(Json::array({cylinderStep("f3", planeXy(), 100, 0, 10, 10), boxStep("f4", planeFace("b2", "f3:side"), 0, 0, 5, 5, 5, "newBody", "b3")}),
                               Json::array({body("b2", "f3"), body("b3", "f4")}));
        const Reply r = c.sync(doc);
        CHECK(stateOf(r, "f3") == "ok");
        CHECK(stateOf(r, "f4") == "error");
        CHECK(problemOf(r, "f4") == "face_not_planar");
    }
    // The body whose face it is failed to build: upstream_failed, naming the step that failed.
    {
        Json doc = boxDocument(Json::array({cylinderStep("f3", planeXy(), 500, 500, 10, 10, "cut", "b1"), boxStep("f4", planeFace("b1", "f3:side"), 0, 0, 5, 5, 5)}),
                               Json::array({body("b2", "f4")}));
        const Reply r = c.sync(doc);
        CHECK(problemOf(r, "f3") == "cut_misses");
        CHECK(stateOf(r, "f4") == "error");
        CHECK(problemOf(r, "f4") == "upstream_failed");
        CHECK(stepResult(r, "f4")["problem"]["refs"] == Json::array({"f3"}));
    }
    // A plane on the face of a body that a suppressed step would have made: the step is suppressed with it (needs()).
    {
        Json doc = boxDocument(Json::array({cylinderStep("f3", planeXy(), 100, 0, 10, 10), boxStep("f4", planeFace("b2", "f3:cap+"), 0, 0, 3, 3, 3, "newBody", "b3")}),
                               Json::array({body("b2", "f3"), body("b3", "f4")}));
        stepOf(doc, "f3")["suppressed"] = true;
        const Reply r = c.sync(doc);
        CHECK(stateOf(r, "f3") == "suppressed");
        CHECK(stateOf(r, "f4") == "suppressed");
    }
    // A document naming a body no earlier step creates, or a construction plane that is no such step: bad_document.
    {
        const Json h = refused(withStep(boxStep("f3", planeFace("b9", "f1:x"), 0, 0, 5, 5, 5)));
        CHECK(h["code"] == protocol::err::kBadDocument);
        const Json construction{{"kind", "construction"}, {"step", "f1"}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}};
        CHECK(refused(withStep(boxStep("f3", construction, 0, 0, 5, 5, 5)))["code"] == protocol::err::kBadDocument);
        Json zeroUp = planeFace("b1", "f2:end");
        zeroUp["up"] = {{"x", 0.0}, {"y", 0.0}, {"z", 0.0}};
        CHECK(refused(withStep(boxStep("f3", zeroUp, 0, 0, 5, 5, 5)))["code"] == protocol::err::kBadDocument);
    }
}

TEST_CASE("primitive steps: the cache keeps what did not change, a size or the plane changes the key") {
    Client c;
    Json doc = withStep(boxStep("f3", planeXy(), 100, 0, 20, 30, 40));
    const Reply first = c.sync(doc);
    REQUIRE(stateOf(first, "f3") == "ok");
    CHECK_FALSE(stepResult(first, "f3").value("cached", false));
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f3").value("cached", false));
    CHECK(meshKeyOf(again, "b2") == meshKeyOf(first, "b2"));
    // A size of the box.
    stepOf(doc, "f3")["width"] = mm(21);
    const Reply wider = c.sync(doc);
    CHECK_FALSE(stepResult(wider, "f3").value("cached", false));
    CHECK(meshKeyOf(wider, "b2") != meshKeyOf(first, "b2"));
    CHECK(volumeOf(wider, "b2") == doctest::Approx(21.0 * 30.0 * 40.0).epsilon(1e-9));
    // The centre, and the plane.
    stepOf(doc, "f3")["center"] = {{"x", 101.0}, {"y", 0.0}};
    CHECK(meshKeyOf(c.sync(doc), "b2") != meshKeyOf(wider, "b2"));
    stepOf(doc, "f3")["plane"] = {{"kind", "originPlane"}, {"plane", "yz"}};
    const Reply moved = c.sync(doc);
    CHECK(stateOf(moved, "f3") == "ok");
    CHECK(facePlaneOf(moved, "b2", "f3:top").normal.X() == doctest::Approx(1.0));
    // b1 is the same body throughout (the box never touches it).
    CHECK(meshKeyOf(moved, "b1") == meshKeyOf(first, "b1"));
}

TEST_CASE("primitive steps: the timing of a rebuild stays small") {
    Client c;
    const Json doc = withStep(torusStep("f3", planeXy(), 100, 0, 30, 8));
    c.sync(doc);
    const auto t0 = std::chrono::steady_clock::now();
    Json changed = doc;
    stepOf(changed, "f3")["minorDiameter"] = mm(9);
    const Reply r = c.sync(changed);
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    REQUIRE(stateOf(r, "f3") == "ok");
    // A warning threshold, not a measurement: a torus with its mesh takes a few milliseconds.
    CHECK(ms < 1000.0);
}

// The plane of a primitive goes through the shared resolver (features/geom_ref.hpp resolvePlane). The
// resolver must give the very texts the primitive's own copy gave: the mesh keys of bodies on every kind of plane (the step key holds the
// frame as text) and the whole problem of every way the plane can fail (the key of a failed step holds the problem as text). The pinned
// values were recorded with the primitive's own resolver before the switch.
TEST_CASE("primitive steps: the shared plane resolver keeps every key and message of the primitive's own copy") {
    const Json up{{"x", 0.0}, {"y", 1.0}, {"z", 0.0}};
    const auto offsetPlane = [](const std::string& id, const Json& plane, double distance) {
        return Json{{"id", id},          {"type", "constructionPlane"}, {"name", id},
                    {"component", "root"}, {"visible", true},
                    {"definition", {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}}}};
    };
    const Json construction{{"kind", "construction"}, {"step", "f3"}, {"up", up}};
    const Json onConstruction = boxDocument(Json::array({offsetPlane("f3", planeXy(), 5), boxStep("f4", construction, 3, -2, 4, 6, 8)}), Json::array({body("b2", "f4")}));
    const auto recorded = [](const Json& doc, const char* body) {
        Client c;
        const std::string key = meshKeyOf(c.sync(doc), body);
        MESSAGE("mesh key " << std::string(body) << ": " << key);
        return key;
    };
    // An origin plane, a body face and a construction plane.
    CHECK(recorded(withStep(boxStep("f3", planeXy(), 100, 0, 20, 30, 40)), "b2") == "b82e488a9fe490ed7d0d4f6207184bbf060b2e9fdb707c54989cad6d8f73716e");
    CHECK(recorded(withStep(cylinderStep("f3", planeFace("b1", "f2:end"), 30, 20, 10, 5)), "b2") == "c1e547b795264622ea646c1351e3e96f69181409429063a91a346fd280ef0236");
    CHECK(recorded(onConstruction, "b2") == "cca34f9f82a358eb88a27e0b321a1a8033ddb078cde6bc7d746e9a51d0b06bb1");

    const auto problem = [](const Json& doc, const char* step) {
        Client c;
        const Json p = stepResult(c.sync(doc), step)["problem"];
        MESSAGE("problem " << std::string(step) << ": " << p.dump());
        return p.dump();
    };
    // The face is not there, is not planar, belongs to a body whose step failed; the construction plane failed.
    CHECK(problem(withStep(boxStep("f3", planeFace("b1", "f2:nowhere"), 0, 0, 5, 5, 5)), "f3") == R"({"code":"reference_lost","message":"Box f3: body b1 has no face f2:nowhere and no piece of it at this point of the timeline (an earlier step removed it). Choose the plane again.","refs":["b1","f2:nowhere"],"reference":{"step":"f3","field":"plane.face","kind":"face","body":"b1","name":"f2:nowhere"}})");
    CHECK(problem(boxDocument(Json::array({cylinderStep("f3", planeXy(), 100, 0, 10, 10), boxStep("f4", planeFace("b2", "f3:side"), 0, 0, 5, 5, 5, "newBody", "b3")}),
                              Json::array({body("b2", "f3"), body("b3", "f4")})),
                  "f4") == R"({"code":"face_not_planar","message":"Box f4: the face f3:side of body b2 is not planar; a primitive stands on a plane or a planar face.","refs":["b2","f3:side"]})");
    CHECK(problem(boxDocument(Json::array({cylinderStep("f3", planeXy(), 500, 500, 10, 10, "cut", "b1"), boxStep("f4", planeFace("b1", "f3:side"), 0, 0, 5, 5, 5)}),
                              Json::array({body("b2", "f4")})),
                  "f4") == R"({"code":"upstream_failed","message":"Box f4 stands on the face f3:side, which step f3 makes; that step failed.","refs":["f3"]})");
    CHECK(problem(boxDocument(Json::array({offsetPlane("f3", Json{{"kind", "bodyFace"}, {"face", {{"body", "b1"}, {"face", "f2:nowhere"}}}}, 5), boxStep("f4", construction, 0, 0, 5, 5, 5)}),
                              Json::array({body("b2", "f4")})),
                  "f4") == R"({"code":"upstream_failed","message":"Box f4 stands on the construction plane f3, which failed.","refs":["f3"]})");
}
