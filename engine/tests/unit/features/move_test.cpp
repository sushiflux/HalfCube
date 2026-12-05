// The move step: the motions without a document (features/transform_ops.hpp) and the whole step through a rebuild: a vector, a
// turn about an axis, from point to point and a free rigid motion; in place (the body keeps its id and every name) and as a copy (named <name>@<step>);
// several objects moving as one group; the problems it reports by name; the documents it refuses; the cache, a cancel at every check and 20 random bodies
// and motions whose corners are checked against the motion worked out here.
#include "core/errors.hpp"
#include "features/naming_fixture.hpp"
#include "features/transform_ops.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"

#include <doctest/doctest.h>

#include <BRepGProp.hxx>
#include <GProp_GProps.hxx>
#include <gp_Ax1.hxx>
#include <gp_GTrsf.hxx>
#include <gp_Mat.hxx>
#include <gp_Pln.hxx>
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

constexpr double kPi = std::numbers::pi;
constexpr double kB1 = 60.0 * 40.0 * 10.0;  // boxDocument: b1 is 60 x 40 x 10 from the origin

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }
Json originPlane(const char* p) { return {{"kind", "originPlane"}, {"plane", p}}; }
Json originAxis(const char* a) { return {{"kind", "originAxis"}, {"axis", a}}; }
Json originPoint() { return {{"kind", "originPoint"}}; }
Json construction(const char* step) { return {{"kind", "construction"}, {"step", step}}; }
Json cornerRef(const std::string& name, const char* b = "b1") { return {{"kind", "bodyVertex"}, {"vertex", {{"body", b}, {"vertex", name}}}}; }

// The transforms of a move step.
Json translate(double x, double y, double z) { return {{"kind", "translate"}, {"vector", {{"x", mm(x)}, {"y", mm(y)}, {"z", mm(z)}}}}; }
Json rotate(const Json& axis, double angle) { return {{"kind", "rotate"}, {"axis", axis}, {"angle", deg(angle)}}; }
Json pointToPoint(const Json& from, const Json& to) { return {{"kind", "pointToPoint"}, {"from", from}, {"to", to}}; }
Json freeMotion(const std::vector<double>& matrix) { return {{"kind", "free"}, {"matrix", matrix}}; }

Json moveStep(const std::string& id, const Json& objects, const Json& transform, bool copy = false) {
    return {{"id", id}, {"type", "move"}, {"name", id}, {"component", "root"}, {"objects", objects}, {"transform", transform}, {"copy", copy}};
}

Json axisThrough(const std::string& id, const Json& a, const Json& b) {
    return {{"id", id}, {"type", "constructionAxis"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", {{"kind", "twoPoints"}, {"point1", a}, {"point2", b}}}};
}

Json pointAt(const std::string& id, const std::string& vertex) {
    return {{"id", id}, {"type", "constructionPoint"}, {"name", id}, {"component", "root"}, {"visible", true},
            {"definition", {{"kind", "vertex"}, {"vertex", {{"body", "b1"}, {"vertex", vertex}}}}}};
}

// A second body b2 (20 x 10 x 10, created by f4) beside the box.
Json secondBody() {
    return Json::array({sketchStep("f3", suffixed(rectangle(20, 10), "a")), profileExtrude("f4", "f3", "l1a,l2a,l3a,l4a", 10, "newBody", "b2")});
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

// The name of the corner of the body at a place.
std::string cornerAt(const Reply& r, std::string_view body, double x, double y, double z) {
    for (const Corner& c : cornersOf(r, body))
        if (c.at.Distance(gp_Pnt(x, y, z)) < 1e-6) return c.name;
    FAIL("no corner at " << x << ", " << y << ", " << z << " on body " << body);
    return {};
}

// The corners of the body in the answer are exactly `expected`, in any order.
void checkCorners(const Reply& r, std::string_view body, const std::vector<gp_Pnt>& expected, double tolerance = 1e-6) {
    const std::vector<Corner> actual = cornersOf(r, body);
    REQUIRE(actual.size() == expected.size());
    for (const gp_Pnt& e : expected) {
        const bool found = std::any_of(actual.begin(), actual.end(), [&](const Corner& c) { return c.at.Distance(e) < tolerance; });
        CHECK_MESSAGE(found, "no corner at " << e.X() << ", " << e.Y() << ", " << e.Z() << " on body " << body);
    }
}

// The eight corners of the box x0..x1, y0..y1, z0..z1.
std::vector<gp_Pnt> boxCorners(double x1, double y1, double z1) {
    std::vector<gp_Pnt> out;
    for (const double x : {0.0, x1})
        for (const double y : {0.0, y1})
            for (const double z : {0.0, z1}) out.emplace_back(x, y, z);
    return out;
}

std::vector<gp_Pnt> transformed(const std::vector<gp_Pnt>& points, const gp_Trsf& t) {
    std::vector<gp_Pnt> out;
    for (const gp_Pnt& p : points) out.push_back(p.Transformed(t));
    return out;
}

void refused(const Json& doc, const std::string& text, const char* code = "bad_document") {
    INFO(text);
    Client c;
    const Reply r = c.sync(doc);
    CHECK(r.header["type"] == "error");
    CHECK(r.header["code"] == code);
    CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
}

double volumeOfShape(const TopoDS_Shape& s) {
    GProp_GProps g;
    BRepGProp::VolumeProperties(s, g);
    return g.Mass();
}

} // namespace

// ---------------------------------------------------------------------------------------------- the motions without a document

TEST_CASE("transform ops: a vector, a turn, from point to point and a scale put points where the arithmetic says") {
    const gp_Pnt p(10, 20, 30);
    CHECK(p.Transformed(features::translationOf(1, -2, 3)).Distance(gp_Pnt(11, 18, 33)) < 1e-12);
    // Right-hand rule: 90 degrees about +Z takes +X to +Y.
    CHECK(gp_Pnt(1, 0, 0).Transformed(features::rotationAbout(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 90)).Distance(gp_Pnt(0, 1, 0)) < 1e-12);
    // About an axis that does not pass the origin the points of the axis stay.
    const gp_Ax1 shifted(gp_Pnt(5, 5, 0), gp_Dir(0, 0, 1));
    CHECK(gp_Pnt(5, 5, 7).Transformed(features::rotationAbout(shifted, 123)).Distance(gp_Pnt(5, 5, 7)) < 1e-12);
    CHECK(gp_Pnt(6, 5, 0).Transformed(features::rotationAbout(shifted, 90)).Distance(gp_Pnt(5, 6, 0)) < 1e-12);
    CHECK(gp_Pnt(6, 5, 0).Transformed(features::rotationAbout(shifted, -90)).Distance(gp_Pnt(5, 4, 0)) < 1e-12);
    CHECK(gp_Pnt(1, 2, 3).Transformed(features::pointToPoint(gp_Pnt(1, 2, 3), gp_Pnt(-4, 5, 6))).Distance(gp_Pnt(-4, 5, 6)) < 1e-12);
    const gp_Trsf scale = features::scalingAbout(gp_Pnt(10, 0, 0), 2.0);
    CHECK(gp_Pnt(20, 0, 0).Transformed(scale).Distance(gp_Pnt(30, 0, 0)) < 1e-12);
    CHECK(gp_Pnt(10, 0, 0).Transformed(scale).Distance(gp_Pnt(10, 0, 0)) < 1e-12);
}

TEST_CASE("transform ops: a plane goes onto a plane with the normals opposed (or together with flip), an axis onto an axis, by the smallest motion") {
    // A plane z = 5 looking up onto the plane z = 20 looking up: the faces face away from each other, so the body turns over (a half turn).
    const gp_Pln from(gp_Pnt(3, 4, 5), gp_Dir(0, 0, 1));
    const gp_Pln to(gp_Pnt(-1, -1, 20), gp_Dir(0, 0, 1));
    const gp_Trsf opposed = features::planeOntoPlane(from, to, false);
    const gp_Pnt on = from.Location().Transformed(opposed);
    CHECK(on.Z() == doctest::Approx(20.0));
    // A direction of the source plane's normal now points where the target's normal points the other way.
    CHECK(gp_Vec(0, 0, 1).Transformed(opposed).Z() == doctest::Approx(-1.0));
    // Flip: no turn at all, the plane only moves up: its point keeps x and y.
    const gp_Trsf together = features::planeOntoPlane(from, to, true);
    const gp_Pnt up = from.Location().Transformed(together);
    CHECK(up.X() == doctest::Approx(3.0));
    CHECK(up.Y() == doctest::Approx(4.0));
    CHECK(up.Z() == doctest::Approx(20.0));
    CHECK(gp_Vec(0, 0, 1).Transformed(together).Z() == doctest::Approx(1.0));

    // A tilted plane onto a horizontal one: the normal of the source ends up opposite to the target's, and the point lies on the target.
    const gp_Pln tilted(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 1));
    const gp_Pln flat(gp_Pnt(0, 0, 8), gp_Dir(0, 0, 1));
    const gp_Trsf t = features::planeOntoPlane(tilted, flat, false);
    CHECK(gp_Vec(gp_Dir(1, 0, 1)).Transformed(t).Z() == doctest::Approx(-1.0));
    CHECK(gp_Pnt(0, 0, 0).Transformed(t).Z() == doctest::Approx(8.0));

    // An axis onto an axis: a line along X through (0, 5, 0) onto the line along Y through (7, 0, 0).
    const gp_Trsf axes = features::axisOntoAxis(gp_Ax1(gp_Pnt(0, 5, 0), gp_Dir(1, 0, 0)), gp_Ax1(gp_Pnt(7, 0, 0), gp_Dir(0, 1, 0)), false);
    CHECK(gp_Vec(1, 0, 0).Transformed(axes).Y() == doctest::Approx(1.0));
    // The point of the axis moved onto the line and kept its place along it: (0, 5, 0) goes to (7, 5, 0).
    CHECK(gp_Pnt(0, 5, 0).Transformed(axes).Distance(gp_Pnt(7, 5, 0)) < 1e-9);
    const gp_Trsf reversed = features::axisOntoAxis(gp_Ax1(gp_Pnt(0, 5, 0), gp_Dir(1, 0, 0)), gp_Ax1(gp_Pnt(7, 0, 0), gp_Dir(0, 1, 0)), true);
    CHECK(gp_Vec(1, 0, 0).Transformed(reversed).Y() == doctest::Approx(-1.0));
    // Already on it: nothing moves.
    const gp_Ax1 same(gp_Pnt(1, 2, 3), gp_Dir(0, 0, 1));
    CHECK(gp_Pnt(9, 9, 9).Transformed(features::axisOntoAxis(same, same, false)).Distance(gp_Pnt(9, 9, 9)) < 1e-12);
    // Opposite axes (a half turn is needed) still give a rigid motion that does the job.
    const gp_Trsf half = features::axisOntoAxis(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, -1)), false);
    CHECK(gp_Vec(0, 0, 1).Transformed(half).Z() == doctest::Approx(-1.0));
    CHECK(std::abs(half.ScaleFactor()) == doctest::Approx(1.0));
}

TEST_CASE("transform ops: the matrix of a free move is rigid or it is named why not") {
    const std::vector<double> identity{1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0};
    CHECK(features::rigidMatrixFault(identity).empty());
    // A quarter turn about Z and a translation.
    const std::vector<double> quarter{0, -1, 0, 5, 1, 0, 0, 6, 0, 0, 1, 7};
    CHECK(features::rigidMatrixFault(quarter).empty());
    const gp_Trsf t = features::trsfOfMatrix(quarter);
    CHECK(gp_Pnt(1, 0, 0).Transformed(t).Distance(gp_Pnt(5, 7, 7)) < 1e-12);
    // The matrix of a motion gives the motion back (and the motion the matrix).
    const std::vector<double> again = features::matrixOfTrsf(t);
    REQUIRE(again.size() == features::kMoveMatrixSize);
    for (std::size_t i = 0; i < again.size(); ++i) CHECK(again[i] == doctest::Approx(quarter[i]).epsilon(1e-12).scale(1.0));

    CHECK(features::rigidMatrixFault({1, 0, 0}).find("has 3 numbers") != std::string::npos);
    CHECK(features::rigidMatrixFault({1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, std::nan("")}).find("not finite") != std::string::npos);
    // A scale is no rigid motion.
    CHECK(features::rigidMatrixFault({2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0}).find("not orthonormal") != std::string::npos);
    // A shear is none either.
    CHECK(features::rigidMatrixFault({1, 0.1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0}).find("not orthonormal") != std::string::npos);
    // A reflection is orthonormal but turns the solid inside out: the determinant says so.
    CHECK(features::rigidMatrixFault({-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0}).find("mirror image") != std::string::npos);
    // The slack of the document: 1e-10 off passes, 1e-6 off does not.
    CHECK(features::rigidMatrixFault({1 + 1e-10, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0}).empty());
    CHECK_FALSE(features::rigidMatrixFault({1 + 1e-6, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0}).empty());
    // Asking for the motion of a matrix that is none is a programming error, not a quiet repair.
    CHECK_THROWS_AS(features::trsfOfMatrix({2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0}), EngineError);
}

TEST_CASE("transform ops: a body keeps its names under a motion and the result is the plausible one; a scale and a stretch say their volume") {
    const model::BodyShape box = namedBox("f2", gp_Pnt(0, 0, 0), gp_Pnt(60, 40, 10));
    const double volume = volumeOfShape(box.shape);
    REQUIRE(volume == doctest::Approx(kB1));

    const features::KernelStep moved = features::transformedBody(box, features::translationOf(10, 0, 0));
    REQUIRE_FALSE(moved.problem);
    REQUIRE(moved.shape);
    CHECK(volumeOfShape(*moved.shape) == doctest::Approx(kB1).epsilon(1e-9));
    CHECK(moved.expect.volume == doctest::Approx(kB1).epsilon(1e-9));
    CHECK(moved.expect.faceCount == 6);
    CHECK(moved.expect.solidCount == 1);
    // Every face of the box has an image in the history (the names are carried through it).
    for (const model::Named& face : box.faces) {
        INFO("face " << face.name);
        CHECK_FALSE(moved.history.removed(face.shape));
        CHECK(moved.history.modified(face.shape).Extent() == 1);
    }

    // A uniform scale of 2 about a point: the volume is 8 times.
    const features::KernelStep doubled = features::transformedBody(box, features::scalingAbout(gp_Pnt(0, 0, 0), 2.0));
    REQUIRE_FALSE(doubled.problem);
    CHECK(volumeOfShape(*doubled.shape) == doctest::Approx(8.0 * kB1).epsilon(1e-9));
    CHECK(doubled.expect.volume == doctest::Approx(8.0 * kB1).epsilon(1e-9));

    // A stretch (2, 1, 3) has no single factor: the caller says the volume factor, 6.
    gp_GTrsf stretch;
    stretch.SetVectorialPart(gp_Mat(2, 0, 0, 0, 1, 0, 0, 0, 3));
    const features::KernelStep stretched = features::transformedBody(box, stretch, 6.0);
    REQUIRE_FALSE(stretched.problem);
    REQUIRE(stretched.shape);
    CHECK(volumeOfShape(*stretched.shape) == doctest::Approx(6.0 * kB1).epsilon(1e-9));
    CHECK(stretched.expect.volume == doctest::Approx(6.0 * kB1).epsilon(1e-9));
}

// ---------------------------------------------------------------------------------------------- the step in a rebuild: in place

TEST_CASE("move: a vector moves the body in place; id, names, volume and the mesh shape stay, the places change") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    const Reply r = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), translate(10, 5, 3))})));
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(stateOf(r, "f3") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kB1).epsilon(1e-9));
    CHECK(bodyResult(r, "b1")["featureId"] == "f3");
    CHECK(faceNames(r, "b1") == faceNames(plain, "b1"));
    CHECK(edgeNames(r, "b1") == edgeNames(plain, "b1"));
    CHECK(vertexNames(r, "b1") == vertexNames(plain, "b1"));
    CHECK(hasBody(r, "b1"));
    CHECK_FALSE(hasBody(r, "b2"));
    // The face at x = 60 is at x = 70 and still looks out of the material; the top is at z = 13.
    const FacePlane right = facePlaneOf(r, "b1", "f2:side:l2");
    CHECK(right.point.X() == doctest::Approx(70.0));
    CHECK(right.normal.X() == doctest::Approx(1.0));
    CHECK(facePlaneOf(r, "b1", "f2:end").point.Z() == doctest::Approx(13.0));
    CHECK(facePlaneOf(r, "b1", "f2:side:l1").point.Y() == doctest::Approx(5.0));
    checkCorners(r, "b1", transformed(boxCorners(60, 40, 10), features::translationOf(10, 5, 3)));
    CHECK(stepResult(r, "f3")["check"]["valid"] == true);
    CHECK(stepResult(r, "f3")["check"]["volume"].get<double>() == doctest::Approx(kB1));
    // The shape is the same, only elsewhere: the mesh is another one.
    CHECK(meshKeyOf(r, "b1") != meshKeyOf(plain, "b1"));

    // A vector of zero changes nothing at all but the step key; the body is as it was.
    const Reply none = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), translate(0, 0, 0))})));
    REQUIRE(stateOf(none, "f3") == "ok");
    checkCorners(none, "b1", boxCorners(60, 40, 10));

}

TEST_CASE("move: a turn about an axis (the right-hand rule), about an origin axis and about a construction axis through two corners") {
    Client c;
    // 90 degrees about Z: (x, y) goes to (-y, x). The box x 0..60, y 0..40 stands at x -40..0, y 0..60.
    const Reply z = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), rotate(originAxis("z"), 90))})));
    REQUIRE(stateOf(z, "f3") == "ok");
    CHECK(volumeOf(z, "b1") == doctest::Approx(kB1).epsilon(1e-9));
    CHECK(facePlaneOf(z, "b1", "f2:side:l2").point.Y() == doctest::Approx(60.0));
    CHECK(facePlaneOf(z, "b1", "f2:side:l2").normal.Y() == doctest::Approx(1.0));
    CHECK(facePlaneOf(z, "b1", "f2:side:l1").point.X() == doctest::Approx(0.0));
    CHECK(facePlaneOf(z, "b1", "f2:side:l1").normal.X() == doctest::Approx(1.0));
    CHECK(facePlaneOf(z, "b1", "f2:side:l3").point.X() == doctest::Approx(-40.0));
    CHECK(facePlaneOf(z, "b1", "f2:end").normal.Z() == doctest::Approx(1.0));
    gp_Trsf quarter;
    quarter.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), kPi / 2);
    checkCorners(z, "b1", transformed(boxCorners(60, 40, 10), quarter));

    // 180 degrees about X: the box turns over, its top face looks down and stands at z = 0; its bottom at z = -10 looks up... the box was z 0..10, now -10..0.
    const Reply flip = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), rotate(originAxis("x"), 180))})));
    REQUIRE(stateOf(flip, "f3") == "ok");
    CHECK(facePlaneOf(flip, "b1", "f2:end").normal.Z() == doctest::Approx(-1.0));
    CHECK(facePlaneOf(flip, "b1", "f2:end").point.Z() == doctest::Approx(-10.0));
    CHECK(facePlaneOf(flip, "b1", "f2:start").normal.Z() == doctest::Approx(1.0));

    // A negative angle turns the other way, and 360 degrees is no move at all.
    const Reply back = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), rotate(originAxis("z"), -90))})));
    CHECK(facePlaneOf(back, "b1", "f2:side:l2").point.Y() == doctest::Approx(-60.0));
    const Reply full = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), rotate(originAxis("z"), 360))})));
    checkCorners(full, "b1", boxCorners(60, 40, 10), 1e-6);

    // About a construction axis through the corners (0, 0, 0) and (0, 0, 10): the vertical edge at the origin, so the box turns about its own corner.
    const Reply corners = c.sync(boxDocument());
    const std::string lower = cornerAt(corners, "b1", 0, 0, 0), upper = cornerAt(corners, "b1", 0, 0, 10);
    const Reply axis = c.sync(boxDocument(Json::array({axisThrough("f3", cornerRef(lower), cornerRef(upper)), moveStep("f4", Json::array({"b1"}), rotate(construction("f3"), 90))})));
    REQUIRE(stateOf(axis, "f4") == "ok");
    checkCorners(axis, "b1", transformed(boxCorners(60, 40, 10), quarter));
    // The same axis taken the other way round turns the other way.
    const Reply reversed = c.sync(boxDocument(Json::array({axisThrough("f3", cornerRef(upper), cornerRef(lower)), moveStep("f4", Json::array({"b1"}), rotate(construction("f3"), 90))})));
    gp_Trsf backTurn;
    backTurn.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), -kPi / 2);
    checkCorners(reversed, "b1", transformed(boxCorners(60, 40, 10), backTurn));
}

TEST_CASE("move: from point to point, with corners, the origin and a construction point") {
    Client c;
    const Reply box = c.sync(boxDocument());
    const std::string far = cornerAt(box, "b1", 60, 40, 10), near = cornerAt(box, "b1", 60, 0, 10);
    // The far top corner goes to the origin: the box stands at x -60..0, y -40..0, z -10..0.
    const Reply r = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), pointToPoint(cornerRef(far), originPoint()))})));
    REQUIRE(stateOf(r, "f3") == "ok");
    checkCorners(r, "b1", transformed(boxCorners(60, 40, 10), features::translationOf(-60, -40, -10)));
    CHECK(volumeOf(r, "b1") == doctest::Approx(kB1).epsilon(1e-9));

    // A corner to a corner of the same body: the vector between them, (0, -40, 0).
    const Reply between = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), pointToPoint(cornerRef(far), cornerRef(near)))})));
    checkCorners(between, "b1", transformed(boxCorners(60, 40, 10), features::translationOf(0, -40, 0)));

    // A construction point (made at the corner (60, 0, 10) by the step f3).
    const Reply viaPoint = c.sync(boxDocument(Json::array({pointAt("f3", near), moveStep("f4", Json::array({"b1"}), pointToPoint(originPoint(), construction("f3")))})));
    REQUIRE(stateOf(viaPoint, "f4") == "ok");
    checkCorners(viaPoint, "b1", transformed(boxCorners(60, 40, 10), features::translationOf(60, 0, 10)));
}

TEST_CASE("move: a free rigid motion as the handles write it, and the same motion given twice in other ways agrees") {
    Client c;
    // A quarter turn about Z and then (5, 6, 7): the face at x = 60 goes to y = 66, the top to z = 17.
    const Reply r = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), freeMotion({0, -1, 0, 5, 1, 0, 0, 6, 0, 0, 1, 7}))})));
    REQUIRE(stateOf(r, "f3") == "ok");
    CHECK(facePlaneOf(r, "b1", "f2:side:l2").point.Y() == doctest::Approx(66.0));
    CHECK(facePlaneOf(r, "b1", "f2:side:l2").normal.Y() == doctest::Approx(1.0));
    CHECK(facePlaneOf(r, "b1", "f2:end").point.Z() == doctest::Approx(17.0));
    CHECK(volumeOf(r, "b1") == doctest::Approx(kB1).epsilon(1e-9));
    CHECK(faceNames(r, "b1") == faceNames(c.sync(boxDocument()), "b1"));

    // A turn of 37 degrees about a tilted axis through a point, as the matrix of the same gp_Trsf: it must put the corners where that motion does.
    gp_Trsf t;
    t.SetRotation(gp_Ax1(gp_Pnt(3, -2, 5), gp_Dir(1, 2, 3)), 37.0 * kPi / 180.0);
    const Reply tilted = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), freeMotion(features::matrixOfTrsf(t)))})));
    REQUIRE(stateOf(tilted, "f3") == "ok");
    checkCorners(tilted, "b1", transformed(boxCorners(60, 40, 10), t), 1e-6);
    CHECK(volumeOf(tilted, "b1") == doctest::Approx(kB1).epsilon(1e-9));
    // After the turn the face names are the same, the planes are tilted.
    CHECK(faceNames(tilted, "b1").count("f2:side:l2") == 1);
}

// ---------------------------------------------------------------------------------------------- copies

TEST_CASE("move with copy: the body stays, a copy is made in the listed body with the names <name>@<step>") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    const Reply r = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), translate(100, 0, 0), true)}), Json::array({body("b2", "f3")})));
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(stateOf(r, "f3") == "ok");
    // The source is exactly what it was.
    CHECK(meshKeyOf(r, "b1") == meshKeyOf(plain, "b1"));
    CHECK(bodyResult(r, "b1")["featureId"] == "f2");
    CHECK(faceNames(r, "b1") == faceNames(plain, "b1"));
    // The copy stands where the vector puts it, is as big as the source, and is named after it and the step.
    CHECK(bodyResult(r, "b2")["featureId"] == "f3");
    CHECK(volumeOf(r, "b2") == doctest::Approx(kB1).epsilon(1e-9));
    CHECK(faceNames(r, "b2").count("f2:end@f3") == 1);
    CHECK(faceNames(r, "b2").count("f2:side:l2@f3") == 1);
    CHECK(faceNames(r, "b2").size() == 6);
    CHECK(edgeNames(r, "b2").count("f2:lateral:p2@f3") == 1);
    CHECK(vertexNames(r, "b2").size() == 8);
    for (const std::string& n : faceNames(r, "b2")) CHECK(n.ends_with("@f3"));
    CHECK(facePlaneOf(r, "b2", "f2:side:l2@f3").point.X() == doctest::Approx(160.0));
    CHECK(facePlaneOf(r, "b2", "f2:side:l2@f3").normal.X() == doctest::Approx(1.0));
    checkCorners(r, "b2", transformed(boxCorners(60, 40, 10), features::translationOf(100, 0, 0)));
    CHECK(stepResult(r, "f3")["check"]["valid"] == true);

    // A turned copy of the copy: names carry both words, each step adds its own.
    const Reply twice = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), translate(100, 0, 0), true), moveStep("f4", Json::array({"b2"}), rotate(originAxis("z"), 90), true)}),
                                           Json::array({body("b2", "f3"), body("b3", "f4")})));
    REQUIRE(stateOf(twice, "f4") == "ok");
    CHECK(faceNames(twice, "b3").count("f2:side:l2@f3@f4") == 1);
    CHECK(volumeOf(twice, "b3") == doctest::Approx(kB1).epsilon(1e-9));
}

TEST_CASE("move: several objects move as one group; with copy each object gets its copy in the order of the objects") {
    Client c;
    Json steps = secondBody();
    // b2 is 20 x 10 x 10 at the origin, b1 is 60 x 40 x 10; both go 100 up and 7 to the side.
    steps.push_back(moveStep("f5", Json::array({"b2", "b1"}), translate(7, 0, 100)));
    const Reply r = c.sync(boxDocument(steps, Json::array({body("b2", "f4")})));
    REQUIRE(r.header["outcome"] == "ok");
    REQUIRE(stateOf(r, "f5") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kB1).epsilon(1e-9));
    CHECK(volumeOf(r, "b2") == doctest::Approx(2000.0).epsilon(1e-9));
    checkCorners(r, "b1", transformed(boxCorners(60, 40, 10), features::translationOf(7, 0, 100)));
    checkCorners(r, "b2", transformed(boxCorners(20, 10, 10), features::translationOf(7, 0, 100)));
    CHECK(bodyResult(r, "b1")["featureId"] == "f5");
    CHECK(bodyResult(r, "b2")["featureId"] == "f5");

    // As copies: b3 is the copy of b2 (the first object), b4 the copy of b1.
    Json copied = secondBody();
    copied.push_back(moveStep("f5", Json::array({"b2", "b1"}), translate(0, 0, 100), true));
    const Reply c2 = c.sync(boxDocument(copied, Json::array({body("b2", "f4"), body("b3", "f5"), body("b4", "f5")})));
    REQUIRE(stateOf(c2, "f5") == "ok");
    CHECK(volumeOf(c2, "b3") == doctest::Approx(2000.0).epsilon(1e-9));
    CHECK(volumeOf(c2, "b4") == doctest::Approx(kB1).epsilon(1e-9));
    checkCorners(c2, "b3", transformed(boxCorners(20, 10, 10), features::translationOf(0, 0, 100)));
    checkCorners(c2, "b4", transformed(boxCorners(60, 40, 10), features::translationOf(0, 0, 100)));
    CHECK(faceNames(c2, "b3").count("f4:end@f5") == 1);
    CHECK(faceNames(c2, "b4").count("f2:end@f5") == 1);
    // The originals did not move.
    checkCorners(c2, "b1", boxCorners(60, 40, 10));
    checkCorners(c2, "b2", boxCorners(20, 10, 10));
}

// ---------------------------------------------------------------------------------------------- problems and refusals

TEST_CASE("move: problems by name; a reference that is gone is reference_lost naming the field, an object of a failed step is upstream_failed") {
    Client c;
    const Reply box = c.sync(boxDocument());
    const std::string far = cornerAt(box, "b1", 60, 40, 10);

    // A corner that does not exist (a name nothing has): lost, at transform.from; the body stays as it was.
    const Reply lost = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), pointToPoint(cornerRef("f2:end:p99"), originPoint()))})));
    checkLost(lost, "f3", "transform.from");
    checkCorners(lost, "b1", boxCorners(60, 40, 10));
    const Reply lostTo = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), pointToPoint(cornerRef(far), cornerRef("f2:end:p99")))})));
    checkLost(lostTo, "f3", "transform.to");
    const Reply diagonal = c.sync(boxDocument(Json::array({axisThrough("f3", cornerRef(far), originPoint()), moveStep("f4", Json::array({"b1"}), rotate(construction("f3"), 30))})));
    REQUIRE(stateOf(diagonal, "f4") == "ok");

    // An axis whose step failed: upstream_failed at the step that holds it (the construction step names its own problem).
    const Reply brokenAxis = c.sync(boxDocument(Json::array({axisThrough("f3", cornerRef("f2:end:p99"), originPoint()), moveStep("f4", Json::array({"b1"}), rotate(construction("f3"), 30))})));
    CHECK(stateOf(brokenAxis, "f3") == "error");
    CHECK(problemOf(brokenAxis, "f4") == "upstream_failed");
    checkCorners(brokenAxis, "b1", boxCorners(60, 40, 10));

    // An object whose step failed (a mirror at a round face makes no body b2): the move of b2 says upstream_failed.
    const Json hole = sketchStep("f3", disc("h", 30, 20, 5));
    const Json drill = profileExtrude("f4", "f3", "ch", 10, "cut", "b1");
    const Json mirrorAtRound = {{"id", "f5"}, {"type", "mirror"}, {"name", "f5"}, {"component", "root"}, {"source", "bodies"}, {"objects", Json::array({"b1"})},
                                {"plane", {{"kind", "bodyFace"}, {"face", {{"body", "b1"}, {"face", "f4:side:ch"}}}}}, {"operation", "newBody"}, {"body", "b2"}};
    const Reply upstream = c.sync(boxDocument(Json::array({hole, drill, mirrorAtRound, moveStep("f6", Json::array({"b2"}), translate(1, 0, 0))}), Json::array({body("b2", "f5")})));
    CHECK(problemOf(upstream, "f5") == "face_not_planar");
    CHECK(problemOf(upstream, "f6") == "upstream_failed");
    CHECK_FALSE(hasBody(upstream, "b2"));
}

TEST_CASE("move: a body that would leave the model extent fails the step and nothing moves; one body of several fails all") {
    Client c;
    // b1 reaches x = 60 + 499980 = 500040 mm: beyond the extent of 500000 mm.
    const Reply r = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), translate(499980, 0, 0))})));
    CHECK(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "extent_exceeded");
    CHECK(stepResult(r, "f3")["problem"]["values"]["extent"].get<double>() == doctest::Approx(500040.0));
    checkCorners(r, "b1", boxCorners(60, 40, 10));

    // Just inside: fine.
    const Reply inside = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), translate(499900, 0, 0))})));
    CHECK(stateOf(inside, "f3") == "ok");

    // With copy the copy is the one that does not fit: no copy comes out, the source stays.
    const Reply copy = c.sync(boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), translate(499980, 0, 0), true)}), Json::array({body("b2", "f3")})));
    CHECK(problemOf(copy, "f3") == "extent_exceeded");
    CHECK_FALSE(hasBody(copy, "b2"));
    checkCorners(copy, "b1", boxCorners(60, 40, 10));

    // Two objects, one of which would leave: the step fails whole, the other stays where it was too.
    Json steps = secondBody();
    steps.push_back(moveStep("f5", Json::array({"b2", "b1"}), translate(499950, 0, 0)));
    const Reply group = c.sync(boxDocument(steps, Json::array({body("b2", "f4")})));
    CHECK(problemOf(group, "f5") == "extent_exceeded");
    checkCorners(group, "b2", boxCorners(20, 10, 10));
    checkCorners(group, "b1", boxCorners(60, 40, 10));
}

TEST_CASE("move: documents the engine refuses, each with the field and the reason") {
    const auto with = [](const std::function<void(Json&)>& change, const Json& extra = Json::array()) {
        Json m = moveStep("f3", Json::array({"b1"}), translate(10, 0, 0));
        change(m);
        return boxDocument(Json::array({m}), extra);
    };
    refused(with([](Json& m) { m["objects"] = Json::array(); }), "has 0 bodies; it needs at least 1");
    refused(with([](Json& m) { m["objects"] = Json::array({"b1", "b1"}); }), "names the body \"b1\" a second time");
    refused(with([](Json& m) { m["objects"] = Json::array({"b9"}); }), "b9");
    // A body of a later step, or one that is not made yet at this point of the timeline.
    refused(with([](Json& m) { m["copy"] = true; }), "copies 1 bodies, but the components list 0 bodies created by it");
    refused(with([](Json&) {}, Json::array({body("b2", "f3")})), "b2");
    refused(with([](Json& m) { m["copy"] = true; }, Json::array({body("b2", "f3"), body("b3", "f3")})), "copies 1 bodies, but the components list 2 bodies created by it (b2, b3)");
    // The numbers: a length with another unit, a value beyond the extent, an angle with another unit, a matrix that is no rigid motion.
    refused(with([](Json& m) { m["transform"]["vector"]["x"]["unit"] = "deg"; }), "transform.vector.x");
    refused(with([](Json& m) { m["transform"]["vector"]["y"] = mm(600000); }), "transform.vector.y", "limit_exceeded");
    refused(with([](Json& m) { m["transform"] = rotate(originAxis("z"), 30); m["transform"]["angle"]["unit"] = "mm"; }), "needs the unit deg");
    refused(with([](Json& m) { m["transform"] = freeMotion({1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1}); }), "has 11 numbers; a free move needs exactly 12");
    refused(with([](Json& m) { m["transform"] = freeMotion({2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0}); }), "no rigid motion");
    refused(with([](Json& m) { m["transform"] = freeMotion({-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0}); }), "mirror image");
    refused(with([](Json& m) { m["transform"] = freeMotion({1, 0, 0, 700000, 0, 1, 0, 0, 0, 0, 1, 0}); }), "matrix[3]", "limit_exceeded");
    // The references: an axis must be an axis, a point a point.
    refused(with([](Json& m) { m["transform"] = rotate(originPlane("xy"), 30); }), "transform.axis");
    refused(with([](Json& m) { m["transform"] = pointToPoint(originAxis("x"), originPoint()); }), "transform.from");
    refused(with([](Json& m) { m["transform"] = pointToPoint(originPoint(), originPlane("xy")); }), "transform.to");
}

// ---------------------------------------------------------------------------------------------- cache

TEST_CASE("move: the cache keeps the step while nothing changed; it rebuilds when the vector, the axis or the objects change") {
    Client c;
    const Json doc = boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), translate(10, 0, 0))}));
    const Reply first = c.sync(doc);
    REQUIRE(stateOf(first, "f3") == "ok");
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f3").value("cached", false));
    CHECK(again.payload == first.payload);

    Json changed = doc;
    stepOf(changed, "f3")["transform"]["vector"]["x"] = mm(12);
    const Reply shifted = c.sync(changed);
    CHECK_FALSE(stepResult(shifted, "f3").value("cached", false));
    CHECK(facePlaneOf(shifted, "b1", "f2:side:l2").point.X() == doctest::Approx(72.0));

    // A step before it changes (the box is deeper): the move is built again, on the new body.
    Json deeper = doc;
    stepOf(deeper, "f2")["distance"] = mm(20);
    const Reply taller = c.sync(deeper);
    CHECK_FALSE(stepResult(taller, "f3").value("cached", false));
    CHECK(facePlaneOf(taller, "b1", "f2:end").point.Z() == doctest::Approx(20.0));

    // A move about a construction axis follows the axis: a move of the corner it goes through moves the axis and the result.
    const Reply corners = c.sync(boxDocument());
    const std::string lower = cornerAt(corners, "b1", 0, 0, 0), upper = cornerAt(corners, "b1", 0, 0, 10);
    Json turn = boxDocument(Json::array({axisThrough("f3", cornerRef(lower), cornerRef(upper)), moveStep("f4", Json::array({"b1"}), rotate(construction("f3"), 90))}));
    const Reply turned = c.sync(turn);
    REQUIRE(stateOf(turned, "f4") == "ok");
    CHECK(stepResult(c.sync(turn), "f4").value("cached", false));
    // The axis now goes through the corner (60, 0, 0) and (60, 0, 10): the box turns about that edge instead.
    const std::string otherLower = cornerAt(corners, "b1", 60, 0, 0), otherUpper = cornerAt(corners, "b1", 60, 0, 10);
    stepOf(turn, "f3")["definition"]["point1"] = cornerRef(otherLower);
    stepOf(turn, "f3")["definition"]["point2"] = cornerRef(otherUpper);
    const Reply moved = c.sync(turn);
    CHECK_FALSE(stepResult(moved, "f4").value("cached", false));
    gp_Trsf about;
    about.SetRotation(gp_Ax1(gp_Pnt(60, 0, 0), gp_Dir(0, 0, 1)), kPi / 2);
    checkCorners(moved, "b1", transformed(boxCorners(60, 40, 10), about));
}

// ---------------------------------------------------------------------------------------------- cancel and fuzz

TEST_CASE("move cancel: a cancel at any check ends the rebuild with cancelled, and the same model builds the document afterwards") {
    // An in-place move, a turned copy of two bodies, a move to a point and a free move.
    Json steps = secondBody();
    steps.push_back(moveStep("f5", Json::array({"b1"}), translate(5, 5, 5)));
    steps.push_back(moveStep("f6", Json::array({"b1", "b2"}), rotate(originAxis("z"), 45), true));
    steps.push_back(moveStep("f7", Json::array({"b1"}), pointToPoint({{"kind", "originPoint"}}, {{"kind", "originPoint"}})));
    steps.push_back(moveStep("f8", Json::array({"b3"}), freeMotion({0, -1, 0, 5, 1, 0, 0, 6, 0, 0, 1, 7})));
    const Json doc = boxDocument(steps, Json::array({body("b2", "f4"), body("b3", "f6"), body("b4", "f6")}));
    Json msg{{"revision", 1}, {"document", doc}, {"purpose", "commit"}};
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);

    int total = 0;
    {
        model::Model m;
        const auto answer = m.sync(command, [&total] { return ++total, false; });
        REQUIRE(answer.message.steps.size() == 8);
        for (const auto& s : answer.message.steps) REQUIRE_MESSAGE(s.state == "ok", s.featureId);
    }
    REQUIRE(total > 8);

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
        REQUIRE(answer.message.steps.size() == 8);
        for (const auto& s : answer.message.steps) CHECK(s.state == "ok");
    }
}

TEST_CASE("move fuzz: 20 random boxes and motions put every corner where the motion says, the volume stays, never a crash") {
    // A fixed seed, so a failure is the same every run. A box of random size; a vector, a turn about an origin axis, a free motion or from corner to
    // corner; in place or as a copy. The corners of the answer are compared with the corners of the source moved by the same gp_Trsf.
    std::mt19937 rng(20261204u);
    const auto uniform = [&](double lo, double hi) { return std::uniform_real_distribution<double>(lo, hi)(rng); };
    const auto pick = [&](std::size_t n) { return std::uniform_int_distribution<std::size_t>(0, n - 1)(rng); };
    const char* const axes[] = {"x", "y", "z"};
    const gp_Dir axisDirection[] = {gp_Dir(1, 0, 0), gp_Dir(0, 1, 0), gp_Dir(0, 0, 1)};

    Client c;
    int built = 0;
    for (int i = 0; i < 20; ++i) {
        const double w = std::round(uniform(10, 80)), h = std::round(uniform(10, 60)), depth = std::round(uniform(5, 40));
        const double volume = w * h * depth;
        const bool copy = pick(2) == 0;
        gp_Trsf expected;
        Json transform;
        std::string what;
        switch (pick(4)) {
        case 0: {
            const double x = std::round(uniform(-200, 200)), y = std::round(uniform(-200, 200)), z = std::round(uniform(-200, 200));
            expected = features::translationOf(x, y, z);
            transform = translate(x, y, z);
            what = "translate";
            break;
        }
        case 1: {
            const std::size_t a = pick(3);
            const double angle = std::round(uniform(-720, 720));
            expected = features::rotationAbout(gp_Ax1(gp_Pnt(0, 0, 0), axisDirection[a]), angle);
            transform = rotate(originAxis(axes[a]), angle);
            what = "rotate";
            break;
        }
        case 2: {
            expected.SetRotation(gp_Ax1(gp_Pnt(uniform(-50, 50), uniform(-50, 50), uniform(-50, 50)), gp_Dir(uniform(-1, 1), uniform(-1, 1), uniform(0.1, 1))), uniform(-kPi, kPi));
            expected.SetTranslationPart(gp_Vec(uniform(-100, 100), uniform(-100, 100), uniform(-100, 100)));
            transform = freeMotion(features::matrixOfTrsf(expected));
            what = "free";
            break;
        }
        default: {
            expected = features::pointToPoint(gp_Pnt(w, h, depth), gp_Pnt(0, 0, 0));
            transform = pointToPoint(Json(), originPoint());  // the corner reference is filled in below, from the answer of the box
            what = "pointToPoint";
            break;
        }
        }
        INFO("round " << i << ": " << what << (copy ? " as a copy" : " in place") << " (box " << w << " x " << h << " x " << depth << ")");
        Json base = boxDocument(Json::array(), Json::array(), rectangle(w, h));
        stepOf(base, "f2")["distance"] = mm(depth);
        if (what == "pointToPoint") {
            const Reply box = c.sync(base);
            transform["from"] = cornerRef(cornerAt(box, "b1", w, h, depth));
        }
        Json doc = boxDocument(Json::array({moveStep("f3", Json::array({"b1"}), transform, copy)}), copy ? Json::array({body("b2", "f3")}) : Json::array(), rectangle(w, h));
        stepOf(doc, "f2")["distance"] = mm(depth);
        const Reply r = c.sync(doc);
        REQUIRE(r.header["type"] == "modelResult");
        const Json& s = stepResult(r, "f3");
        INFO("step: " << s.dump());
        REQUIRE(s["state"] == "ok");
        CHECK(s["check"]["valid"] == true);
        const char* moved = copy ? "b2" : "b1";
        CHECK(volumeOf(r, moved) == doctest::Approx(volume).epsilon(1e-9));
        checkCorners(r, moved, transformed(boxCorners(w, h, depth), expected), 1e-5);
        if (copy) checkCorners(r, "b1", boxCorners(w, h, depth));
        ++built;
    }
    CHECK(built == 20);
}
