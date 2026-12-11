// inspect.minRadius: the smallest radius of curvature of each face and where it is, against the formulas of the shapes. Cylinders, spheres,
// cones, tori and fillets are checked through the engine core (and on shapes of the kernel); the free-form faces are a surface whose smallest
// radius is known in closed form and lies between the points of any grid (a paraboloid patch with its vertex off the grid, an elliptic
// cylinder whose tightest places are the ends of its long axis).
#include "faulty_surface.hpp"
#include "inspect/commands.hpp"
#include "inspect/inspect_fixture.hpp"
#include "inspect/min_radius.hpp"
#include "model/geometry.hpp"

#include <BRepAlgoAPI_Common.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <GeomLProp_SLProps.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_BezierSurface.hxx>
#include <NCollection_Array1.hxx>
#include <NCollection_Array2.hxx>
#include <NCollection_List.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <map>
#include <numbers>
#include <string>
#include <string_view>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

std::string stateOf(const Reply& r, std::string_view step) { return stepResult(r, step)["state"].get<std::string>(); }
std::string meshKeyOf(const Reply& r, std::string_view body) { return bodyResult(r, body)["meshKey"].get<std::string>(); }

}  // namespace

namespace {

constexpr double kPi = std::numbers::pi;

double msSince(std::chrono::steady_clock::time_point t0) { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(); }
double rel(double got, double want) { return std::abs(got - want) / std::abs(want); }

// ---------------------------------------------------------------------------------------------------------- shapes of the kernel

// The faces of a solid with the surface kind (as BodyFace.surface names it), oriented as they sit in the solid.
std::vector<TopoDS_Face> facesOfKind(const TopoDS_Shape& solid, const std::string& kind) {
    std::vector<TopoDS_Face> out;
    for (TopExp_Explorer it(solid, TopAbs_FACE); it.More(); it.Next()) {
        const TopoDS_Face face = TopoDS::Face(it.Current());
        if (kind == model::surfaceKindOf(face)) out.push_back(face);
    }
    return out;
}

TopoDS_Face onlyFaceOfKind(const TopoDS_Shape& solid, const std::string& kind) {
    const auto faces = facesOfKind(solid, kind);
    REQUIRE(faces.size() == 1);
    return faces.front();
}

double distanceFromZAxis(const gp_Pnt& p) { return std::hypot(p.X(), p.Y()); }

// A quadratic Bezier patch of z = a x^2 + b y^2 over [xa, xb] x [ya, yb] (a polynomial of degree 2 in each direction, so the patch is the paraboloid
// exactly). Its principal curvatures at the vertex (0, 0, 0) are 2a and 2b, and they get smaller away from it.
occ::handle<Geom_BezierSurface> paraboloidPatch(double a, double b, double xa, double xb, double ya, double yb) {
    const double x[3] = {xa, 0.5 * (xa + xb), xb};
    const double y[3] = {ya, 0.5 * (ya + yb), yb};
    const double zx[3] = {a * xa * xa, a * xa * xb, a * xb * xb};
    const double zy[3] = {b * ya * ya, b * ya * yb, b * yb * yb};
    NCollection_Array2<gp_Pnt> poles(1, 3, 1, 3);
    for (int i = 0; i < 3; ++i)
        for (int j = 0; j < 3; ++j) poles.SetValue(i + 1, j + 1, gp_Pnt(x[i], y[j], zx[i] + zy[j]));
    return new Geom_BezierSurface(poles);
}

// ---------------------------------------------------------------------------------------------------------------- engine replies

Json filletStep(const std::string& id, const std::vector<std::string>& edges, double radius) {
    Json refs = Json::array();
    for (const std::string& e : edges) refs.push_back(Json{{"body", "b1"}, {"edge", e}});
    return Json{{"id", id}, {"type", "fillet"}, {"name", id}, {"component", "root"}, {"sets", Json::array({Json{{"edges", refs}, {"radius", mm(radius)}}})}};
}

std::vector<std::string> allBoxEdges() {
    std::vector<std::string> edges;
    for (const char* l : {"l1", "l2", "l3", "l4"}) {
        edges.push_back(std::string("f2:end:") + l);
        edges.push_back(std::string("f2:start:") + l);
    }
    for (const char* p : {"p1", "p2", "p3", "p4"}) edges.push_back(std::string("f2:lateral:") + p);
    return edges;
}

Json minRadiusCommand(const std::string& body, const Json& faces = Json()) {
    Json command{{"type", "inspect.minRadius"}, {"body", body}};
    if (!faces.is_null()) command["faces"] = faces;
    return command;
}

// The answer's entry of a face by its name.
const Json& faceEntry(const Reply& r, const std::string& name) {
    for (const Json& f : r.header["faces"])
        if (f["name"] == name) return f;
    FAIL("no face " << name << " in " << r.header.dump());
    return r.header;
}

std::vector<const Json*> entriesOfSurface(const Reply& r, const std::string& surface) {
    std::vector<const Json*> out;
    for (const Json& f : r.header["faces"])
        if (f["surface"] == surface) out.push_back(&f);
    return out;
}

gp_Pnt pointOf(const Json& at) { return gp_Pnt(at["point"]["x"].get<double>(), at["point"]["y"].get<double>(), at["point"]["z"].get<double>()); }

} // namespace

// ------------------------------------------------------------------------------------------------ the shapes of the kernel, faces alone

TEST_CASE("min radius: a plane has no radius, and it says that this is exact") {
    const auto found = inspect::radius::radiiOfFace(facesOfKind(BRepPrimAPI_MakeBox(10, 20, 30).Shape(), "plane").front());
    CHECK_FALSE(found.convex);
    CHECK_FALSE(found.concave);
    CHECK(found.exact);
}

TEST_CASE("min radius: a cylinder is convex with its own radius in every point, a hole in a block concave with the radius of the hole") {
    const TopoDS_Shape cylinder = BRepPrimAPI_MakeCylinder(7.5, 40).Shape();
    const auto boss = inspect::radius::radiiOfFace(onlyFaceOfKind(cylinder, "cylinder"));
    REQUIRE(boss.convex);
    CHECK_FALSE(boss.concave);
    CHECK(boss.exact);
    CHECK(rel(boss.convex->radius, 7.5) < 1e-12);
    CHECK(distanceFromZAxis(boss.convex->point) == doctest::Approx(7.5).epsilon(1e-9));
    CHECK(boss.convex->point.Z() >= -1e-9);
    CHECK(boss.convex->point.Z() <= 40 + 1e-9);

    // A block 60 x 60 x 10 with a hole of radius 5 through its middle: the wall of the hole curves into the material.
    const TopoDS_Shape block = BRepPrimAPI_MakeBox(gp_Pnt(-30, -30, 0), 60, 60, 10).Shape();
    const TopoDS_Shape pin = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, -5), gp_Dir(0, 0, 1)), 5.0, 20).Shape();
    const TopoDS_Shape holed = BRepAlgoAPI_Cut(block, pin).Shape();
    const auto hole = inspect::radius::radiiOfFace(onlyFaceOfKind(holed, "cylinder"));
    REQUIRE(hole.concave);
    CHECK_FALSE(hole.convex);
    CHECK(rel(hole.concave->radius, 5.0) < 1e-12);
    CHECK(distanceFromZAxis(hole.concave->point) == doctest::Approx(5.0).epsilon(1e-9));
}

TEST_CASE("min radius: a sphere has its radius in every point") {
    const auto found = inspect::radius::radiiOfFace(onlyFaceOfKind(BRepPrimAPI_MakeSphere(12.5).Shape(), "sphere"));
    REQUIRE(found.convex);
    CHECK_FALSE(found.concave);
    CHECK(rel(found.convex->radius, 12.5) < 1e-12);
    CHECK(gp_Vec(gp_Pnt(0, 0, 0), found.convex->point).Magnitude() == doctest::Approx(12.5).epsilon(1e-9));
}

TEST_CASE("min radius: a cone is tightest at its small end, radius / cos(half angle), and a cone to its tip tends to 0") {
    // 20 at the bottom, 10 at the top, 30 high: tan(half angle) = 1/3, so the normal section along the circle at the top has the radius 10 / cos.
    const auto frustum = inspect::radius::radiiOfFace(onlyFaceOfKind(BRepPrimAPI_MakeCone(20.0, 10.0, 30.0).Shape(), "cone"));
    REQUIRE(frustum.convex);
    CHECK_FALSE(frustum.concave);
    CHECK(frustum.exact);
    CHECK(rel(frustum.convex->radius, 10.0 * std::sqrt(10.0) / 3.0) < 1e-12);
    CHECK(frustum.convex->point.Z() == doctest::Approx(30.0).epsilon(1e-9));
    CHECK(distanceFromZAxis(frustum.convex->point) == doctest::Approx(10.0).epsilon(1e-9));

    // The same cone as the inside of a hole: concave, and the tightest place is still the small end of the part that is left (z = 30 of the block). The cone
    // runs on from z = -10 to 40 on the same slope, so no face of the block lies in the plane of an end of the cone.
    const TopoDS_Shape block = BRepPrimAPI_MakeBox(gp_Pnt(-40, -40, 0), 80, 80, 30).Shape();
    const TopoDS_Shape longCone = BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(0, 0, -10), gp_Dir(0, 0, 1)), 70.0 / 3.0, 20.0 / 3.0, 50.0).Shape();
    const auto hole = inspect::radius::radiiOfFace(onlyFaceOfKind(BRepAlgoAPI_Cut(block, longCone).Shape(), "cone"));
    REQUIRE(hole.concave);
    CHECK_FALSE(hole.convex);
    CHECK(rel(hole.concave->radius, 10.0 * std::sqrt(10.0) / 3.0) < 1e-9);
    CHECK(hole.concave->point.Z() == doctest::Approx(30.0).epsilon(1e-6));

    // To the tip the circle shrinks to a point: the radius there is 0, so the search runs into the tip.
    const auto pointed = inspect::radius::radiiOfFace(onlyFaceOfKind(BRepPrimAPI_MakeCone(20.0, 0.0, 30.0).Shape(), "cone"));
    REQUIRE(pointed.convex);
    CHECK(pointed.convex->radius < 1e-6);
    CHECK(pointed.convex->point.Z() == doctest::Approx(30.0).epsilon(1e-6));
}

TEST_CASE("min radius: a torus has r everywhere convex and R - r concave at the equator of its hole; a face cut to the outside has no concave radius") {
    const TopoDS_Shape torus = BRepPrimAPI_MakeTorus(30.0, 6.0).Shape();
    const auto full = inspect::radius::radiiOfFace(onlyFaceOfKind(torus, "torus"));
    REQUIRE(full.convex);
    REQUIRE(full.concave);
    CHECK(full.exact);
    CHECK(rel(full.convex->radius, 6.0) < 1e-12);
    // Anywhere on the tube: its distance from the core circle is r.
    CHECK(std::hypot(distanceFromZAxis(full.convex->point) - 30.0, full.convex->point.Z()) == doctest::Approx(6.0).epsilon(1e-9));
    CHECK(rel(full.concave->radius, 24.0) < 1e-9);
    // The concave place is the inner equator: 24 from the axis, at the height of the core circle.
    CHECK(distanceFromZAxis(full.concave->point) == doctest::Approx(24.0).epsilon(1e-6));
    CHECK(full.concave->point.Z() == doctest::Approx(0.0).epsilon(1e-6).scale(1.0));

    // Only the part with x >= 31 is left: it never reaches the inner side (24 from the axis), so nothing of it curves into the material.
    const TopoDS_Shape outer = BRepAlgoAPI_Common(torus, BRepPrimAPI_MakeBox(gp_Pnt(31, -50, -50), 50, 100, 100).Shape()).Shape();
    // The kernel splits the cut tube into a few faces along its seams: every one of them is only convex, and the tube radius is the smallest of them.
    const auto pieces = facesOfKind(outer, "torus");
    REQUIRE_FALSE(pieces.empty());
    double smallestConvex = 1e300;
    for (const TopoDS_Face& piece : pieces) {
        const auto cut = inspect::radius::radiiOfFace(piece);
        CHECK_FALSE(cut.concave);
        if (!cut.convex) continue;
        smallestConvex = std::min(smallestConvex, cut.convex->radius);
        CHECK(cut.convex->point.X() >= 31.0 - 1e-6);
    }
    CHECK(rel(smallestConvex, 6.0) < 1e-12);
}

TEST_CASE("min radius: a free-form face has its smallest radius between the points of the grid, found by refining") {
    // z = x^2 / 16 + y^2 / 40: radius 8 along x and 20 along y at the vertex, the tightest place of the patch. The grid of 101 points has a step of 0.1,
    // and the vertex lies 0.03 from the nearest nodes in both directions.
    const auto patch = paraboloidPatch(1.0 / 16.0, 1.0 / 40.0, -3.13, 6.87, -2.27, 7.73);
    const TopoDS_Face face = BRepBuilderAPI_MakeFace(occ::handle<Geom_Surface>(patch), Precision::Confusion()).Face();
    REQUIRE(face.Orientation() == TopAbs_FORWARD);

    // What the grid alone gives: the smallest radius at any node, with the same curvature function.
    double gridSmallest = 1e300;
    for (int i = 0; i < 101; ++i)
        for (int j = 0; j < 101; ++j) {
            GeomLProp_SLProps props(occ::handle<Geom_Surface>(patch), i / 100.0, j / 100.0, 2, Precision::Confusion());
            REQUIRE(props.IsCurvatureDefined());
            gridSmallest = std::min(gridSmallest, 1.0 / std::max(std::abs(props.MaxCurvature()), std::abs(props.MinCurvature())));
        }
    INFO("grid " << gridSmallest << " exact 8");
    CHECK(rel(gridSmallest, 8.0) > 1e-5);

    // The normal D1u x D1v of the patch points up, into the bowl: seen from outside the patch curves into the material: concave.
    const auto bowl = inspect::radius::radiiOfFace(face);
    REQUIRE(bowl.concave);
    CHECK_FALSE(bowl.convex);
    CHECK_FALSE(bowl.exact);
    CHECK(rel(bowl.concave->radius, 8.0) < 1e-9);
    CHECK(bowl.concave->point.Distance(gp_Pnt(0, 0, 0)) < 1e-5);

    // The same face the other way round curves away from the material: convex, the same radius.
    const auto dome = inspect::radius::radiiOfFace(TopoDS::Face(face.Reversed()));
    REQUIRE(dome.convex);
    CHECK_FALSE(dome.concave);
    CHECK(rel(dome.convex->radius, 8.0) < 1e-9);
    CHECK(dome.convex->point.Distance(gp_Pnt(0, 0, 0)) < 1e-5);
}

TEST_CASE("min radius: a free-form face that is tightest on its boundary has its smallest radius between two points of the boundary scan") {
    // The same patch from x = 0.47 on: the vertex is outside, and the radius grows with the distance from it, so the tightest place is on the edge x = 0.47,
    // at y = 0 by symmetry, which is between two of the 65 points that the scan takes along that edge (0.156 apart from y = -2.27).
    const auto patch = paraboloidPatch(1.0 / 16.0, 1.0 / 40.0, 0.47, 6.87, -2.27, 7.73);
    const TopoDS_Face face = BRepBuilderAPI_MakeFace(occ::handle<Geom_Surface>(patch), Precision::Confusion()).Face();
    const auto found = inspect::radius::radiiOfFace(face);
    REQUIRE(found.concave);
    // The curvature of the paraboloid at (0.47, 0), read from the same surface at the parameters of that point.
    GeomLProp_SLProps props(occ::handle<Geom_Surface>(patch), 0.0, 2.27 / 10.0, 2, Precision::Confusion());
    REQUIRE(props.IsCurvatureDefined());
    const double edge = 1.0 / std::max(std::abs(props.MaxCurvature()), std::abs(props.MinCurvature()));
    CHECK(rel(found.concave->radius, edge) < 1e-9);
    CHECK(found.concave->point.Distance(patch->Value(0.0, 2.27 / 10.0)) < 1e-6);
}

TEST_CASE("min radius: a search that is cancelled stops with the engine's error") {
    const TopoDS_Face face = onlyFaceOfKind(BRepPrimAPI_MakeTorus(30.0, 6.0).Shape(), "torus");
    CHECK_THROWS_AS(inspect::radius::radiiOfFace(face, [] { return true; }, "Command \"inspect.minRadius\""), EngineError);
}

// ------------------------------------------------------------------------------------------------------------- through the engine

TEST_CASE("min radius: a box with all edges rounded to 2 has 12 cylinders and 8 spheres of radius 2, all convex, and no radius on its planes") {
    InspectClient c;
    const Reply synced = c.sync(boxDocument(Json::array({filletStep("f3", allBoxEdges(), 2.0)})));
    REQUIRE_MESSAGE(stateOf(synced, "f3") == "ok", stepResult(synced, "f3").dump());

    const Reply r = c.call(minRadiusCommand("b1"));
    INFO(r.header.dump());
    REQUIRE(r.header["type"] == "minRadiusResult");
    CHECK(r.header["body"] == "b1");
    CHECK(r.header["meshKey"] == meshKeyOf(synced, "b1"));
    CHECK(r.header["revision"] == 1);
    CHECK(r.header["faces"].size() == 26);
    CHECK(r.header["missingFaces"].empty());
    for (const Json& face : r.header["faces"]) {
        // The order of the answer is the order of the body's faces.
        CHECK(face["exact"] == true);
        CHECK_FALSE(face.contains("concave"));
        if (face["surface"] == "plane") {
            CHECK_FALSE(face.contains("convex"));
        } else {
            REQUIRE(face.contains("convex"));
            CHECK(rel(face["convex"]["radius"].get<double>(), 2.0) < 1e-12);
        }
    }
    CHECK(entriesOfSurface(r, "plane").size() == 6);
    CHECK(entriesOfSurface(r, "cylinder").size() == 12);
    CHECK(entriesOfSurface(r, "sphere").size() == 8);

    // The point lies on the fillet: 2 from the axis of the one along the top edge of the front (y = 0, z = 10): the axis runs through (y 2, z 8).
    const Json top = faceEntry(r, "f3:fillet:f2:end:l1");
    const gp_Pnt at = pointOf(top["convex"]);
    CHECK(std::hypot(at.Y() - 2.0, at.Z() - 8.0) == doctest::Approx(2.0).epsilon(1e-9));
    CHECK(at.X() >= 2.0 - 1e-9);
    CHECK(at.X() <= 58.0 + 1e-9);

    // The body is as it was: the same mesh key after the command, and a second command gives the same answer.
    const Reply again = c.call(minRadiusCommand("b1"));
    CHECK(again.header["meshKey"] == r.header["meshKey"]);
    CHECK(again.header["faces"] == r.header["faces"]);
    CHECK(r.header["timeMs"].get<double>() >= 0.0);
}

TEST_CASE("min radius: a request names the faces; a name that finds nothing is missing, a body that is not there is refused") {
    InspectClient c;
    REQUIRE(c.sync(boxDocument(Json::array({filletStep("f3", {"f2:end:l1"}, 3.0)}))).header["outcome"] == "ok");
    const Reply r = c.call(minRadiusCommand("b1", Json::array({"f3:fillet:f2:end:l1", "no:such:face", "f2:start"})));
    REQUIRE(r.header["type"] == "minRadiusResult");
    REQUIRE(r.header["faces"].size() == 2);
    CHECK(r.header["faces"][0]["name"] == "f3:fillet:f2:end:l1");
    CHECK(rel(r.header["faces"][0]["convex"]["radius"].get<double>(), 3.0) < 1e-12);
    CHECK(r.header["faces"][1]["name"] == "f2:start");
    CHECK(r.header["faces"][1]["surface"] == "plane");
    CHECK(r.header["missingFaces"] == Json::array({"no:such:face"}));

    const Reply gone = c.call(minRadiusCommand("b9"));
    CHECK(gone.header["type"] == "error");
    CHECK(gone.header["code"] == "unknown_body");
}

TEST_CASE("min radius: a torus and a sphere body through the engine give r, R - r and the radius of the ball") {
    InspectClient c;
    const auto torus = [](const Json& plane) {
        return Json{{"id", "f5"}, {"type", "torus"}, {"name", "f5"}, {"component", "root"}, {"plane", plane}, {"center", {{"x", -100.0}, {"y", 20.0}}},
                    {"majorDiameter", mm(60.0)}, {"minorDiameter", mm(12.0)}, {"operation", "newBody"}, {"body", "b3"}};
    };
    const Json sphere{{"id", "f6"}, {"type", "sphere"}, {"name", "f6"}, {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                      {"center", {{"x", 0.0}, {"y", 100.0}}}, {"diameter", mm(20)}, {"operation", "newBody"}, {"body", "b4"}};
    const Reply synced = c.sync(boxDocument(Json::array({torus({{"kind", "originPlane"}, {"plane", "xy"}}), sphere}), Json::array({body("b3", "f5"), body("b4", "f6")})));
    REQUIRE_MESSAGE(synced.header["outcome"] == "ok", synced.header.dump());

    const Reply t = c.call(minRadiusCommand("b3"));
    REQUIRE(t.header["faces"].size() == 1);
    const Json& tube = t.header["faces"][0];
    CHECK(tube["surface"] == "torus");
    CHECK(rel(tube["convex"]["radius"].get<double>(), 6.0) < 1e-12);
    CHECK(rel(tube["concave"]["radius"].get<double>(), 24.0) < 1e-9);
    // The concave place is 24 from the axis of the torus, which runs through (-100, 20).
    const gp_Pnt inner = pointOf(tube["concave"]);
    CHECK(std::hypot(inner.X() + 100.0, inner.Y() - 20.0) == doctest::Approx(24.0).epsilon(1e-6));

    const Reply s = c.call(minRadiusCommand("b4"));
    REQUIRE(s.header["faces"].size() == 1);
    CHECK(s.header["faces"][0]["surface"] == "sphere");
    CHECK(rel(s.header["faces"][0]["convex"]["radius"].get<double>(), 10.0) < 1e-12);
    CHECK_FALSE(s.header["faces"][0].contains("concave"));
}

TEST_CASE("min radius: a cylinder stretched into an ellipse is tightest at the ends of its long axis, a radius no mesh point has") {
    InspectClient c;
    // A cylinder of radius 10 at x = 100 scaled by 2, 3 and 0.5 about the origin: an elliptic cylinder around (200, 0) with the half axes 20 (x) and 30 (y).
    // An ellipse is tightest at the ends of its long axis, there with the radius b^2 / a = 20^2 / 30.
    const Json cylinder{{"id", "f3"}, {"type", "cylinder"}, {"name", "f3"}, {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                        {"center", {{"x", 100.0}, {"y", 0.0}}}, {"diameter", mm(20)}, {"height", mm(20)}, {"operation", "newBody"}, {"body", "b2"}};
    const Json scale{{"id", "f4"}, {"type", "scale"}, {"name", "f4"}, {"component", "root"}, {"bodies", {"b2"}}, {"point", {{"kind", "originPoint"}}},
                     {"factors", {{"x", {{"value", 2.0}}}, {"y", {{"value", 3.0}}}, {"z", {{"value", 0.5}}}}}};
    const Reply synced = c.sync(boxDocument(Json::array({cylinder, scale}), Json::array({body("b2", "f3")})));
    REQUIRE_MESSAGE(stateOf(synced, "f4") == "ok", stepResult(synced, "f4").dump());

    const auto t0 = std::chrono::steady_clock::now();
    const Reply r = c.call(minRadiusCommand("b2"));
    const double ms = msSince(t0);
    INFO(r.header.dump() << " in " << ms << " ms");
    const auto walls = entriesOfSurface(r, "bspline");
    REQUIRE(walls.size() == 1);
    const Json& wall = *walls.front();
    CHECK(wall["exact"] == false);
    REQUIRE(wall.contains("convex"));
    CHECK_FALSE(wall.contains("concave"));
    const double want = 20.0 * 20.0 / 30.0;
    CHECK(rel(wall["convex"]["radius"].get<double>(), want) < 1e-9);
    const gp_Pnt at = pointOf(wall["convex"]);
    CHECK(at.X() == doctest::Approx(200.0).epsilon(1e-6));
    CHECK(std::abs(at.Y()) == doctest::Approx(30.0).epsilon(1e-6));
    // The two flat ends have none, and the numbers did not need long.
    CHECK(entriesOfSurface(r, "plane").size() == 2);
    CHECK(ms < 2000.0);
}

TEST_CASE("min radius: a plate with 400 holes gives each hole wall its radius, on 406 faces in well under a second") {
    // A plate of 20 x 20 cells, 20 mm apart, a hole of radius 4 in each, 10 thick: 400 hole walls, top, bottom and four sides.
    const TopoDS_Shape block = BRepPrimAPI_MakeBox(400, 400, 10).Shape();
    NCollection_List<TopoDS_Shape> arguments, tools;
    arguments.Append(block);
    for (int i = 0; i < 20; ++i)
        for (int j = 0; j < 20; ++j) tools.Append(BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt((i + 0.5) * 20.0, (j + 0.5) * 20.0, -1.0), gp_Dir(0, 0, 1)), 4.0, 12.0).Shape());
    BRepAlgoAPI_Cut cut;
    cut.SetArguments(arguments);
    cut.SetTools(tools);
    cut.Build();
    REQUIRE(cut.IsDone());
    const auto t0 = std::chrono::steady_clock::now();
    int faces = 0, holes = 0;
    for (TopExp_Explorer it(cut.Shape(), TopAbs_FACE); it.More(); it.Next()) {
        const auto found = inspect::radius::radiiOfFace(TopoDS::Face(it.Current()));
        ++faces;
        if (!found.concave) continue;
        ++holes;
        CHECK_FALSE(found.convex);
        CHECK(rel(found.concave->radius, 4.0) < 1e-12);
    }
    const double ms = msSince(t0);
    INFO(faces << " faces in " << ms << " ms");
    CHECK(faces == 406);
    CHECK(holes == 400);
    CHECK(ms < 1000.0);
}

TEST_CASE("min radius: a bend in a knot span narrower than the grid is found") {
    // Two straight pieces of 99.5 and 62.5 mm with a rounded right angle between them, all one quadratic B-spline: the bend is a parabola with
    // legs of 0.5 mm, so its smallest radius is 0.5 / sqrt(2). It takes 1 of 163 mm of the parameter range, between two of 101 (and two of 65) even samples.
    const double leg = 0.5, l1 = 100.0 - leg, l2 = 63.0 - leg;
    NCollection_Array1<gp_Pnt> poles(1, 5);
    poles.SetValue(1, gp_Pnt(0, 0, 0));
    poles.SetValue(2, gp_Pnt(l1 / 2, 0, 0));
    poles.SetValue(3, gp_Pnt(100, 0, 0));
    poles.SetValue(4, gp_Pnt(100, leg + l2 / 2, 0));
    poles.SetValue(5, gp_Pnt(100, 63, 0));
    NCollection_Array1<double> knots(1, 4);
    NCollection_Array1<int> multiplicities(1, 4);
    const double at[4] = {0.0, l1, l1 + 2 * leg, l1 + 2 * leg + l2};
    for (int i = 0; i < 4; ++i) {
        knots.SetValue(i + 1, at[i]);
        multiplicities.SetValue(i + 1, i == 0 || i == 3 ? 3 : 1);
    }
    const occ::handle<Geom_Curve> curve(new Geom_BSplineCurve(poles, knots, multiplicities, 2));
    const TopoDS_Face face = TopoDS::Face(BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeEdge(curve).Edge(), gp_Vec(0, 0, 20)).Shape());
    const auto t0 = std::chrono::steady_clock::now();
    const auto found = inspect::radius::radiiOfFace(face);
    MESSAGE("narrow bend: " << msSince(t0) << " ms");
    const auto& spot = found.convex ? found.convex : found.concave;
    REQUIRE(spot);
    CHECK_FALSE((found.convex && found.concave));
    CHECK(rel(spot->radius, leg / std::sqrt(2.0)) < 1e-9);
    CHECK(spot->point.X() == doctest::Approx(100.0 - leg / 4).epsilon(1e-6));
    CHECK(spot->point.Y() == doctest::Approx(leg / 4).epsilon(1e-6));
}

TEST_CASE("min radius: a face the kernel can evaluate nowhere ends the command with the name of the face, never with an answer without it") {
    model::BodyShape shape;
    model::MeshedBody shown;
    shape.shape = faultyFace(10.0, [](double, double) -> gp_Pnt { throw Standard_Failure("no point here"); });
    shape.faces.push_back({"f2:bad", shape.shape});
    std::map<std::string, inspect::BuiltBody> bodies;
    bodies.emplace("b1", inspect::BuiltBody{"b1", &shape, &shown});
    const inspect::InspectContext context("inspect.minRadius", std::move(bodies), 7, model::DisplayAccuracy::Normal, {});
    protocol::InspectMinRadiusCommand command;
    command.body = "b1";
    try {
        (void)inspect::minRadius(command, context);
        FAIL("no error");
    } catch (const EngineError& e) {
        CHECK(e.code() == "internal");
        CHECK(std::string(e.what()).find("f2:bad") != std::string::npos);
    }
}
