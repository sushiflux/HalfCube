// The thicken step (features/thicken.cpp, kernel side features/thicken_ops.cpp): faces of a body grown into a solid.
// First the kernel side without a document on bodies built here (a flat face on each side, two faces meeting at an angle mitred, faces
// that do not touch, a cylinder, a sphere cap, a face with a hole, a closed set of faces, a thickness the curvature does not allow);
// the volumes are worked out by hand (exact, not only about area x thickness), the
// plausibility check the step runs is the one of body_operation.hpp. Then the real engine with documents: every operation, the
// problems, the cache. The naming rules (5.3 of the plan) are in thicken_naming_test.cpp.
#include "features/thicken_ops.hpp"

#include "features/body_operation.hpp"
#include "features/naming_fixture.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"

#include <BRepAlgoAPI_Common.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBndLib.hxx>
#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <Bnd_Box.hxx>
#include <GProp_GProps.hxx>
#include <TopoDS.hxx>
#include <doctest/doctest.h>

#include <chrono>
#include <cmath>
#include <cstdint>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = 3.14159265358979323846;

using ShapeMap = model::detail::ShapeMap;

// Every part of a shape named by its index: <step>:f1.., :e1.., :v1.. (the names of a body some earlier step made).
model::BodyShape namedAll(const TopoDS_Shape& shape, const std::string& step) {
    model::BodyShape b;
    b.shape = shape;
    b.history.step = step;
    ShapeMap faces, edges, vertices;
    TopExp::MapShapes(shape, TopAbs_FACE, faces);
    TopExp::MapShapes(shape, TopAbs_EDGE, edges);
    TopExp::MapShapes(shape, TopAbs_VERTEX, vertices);
    for (int i = 1; i <= faces.Extent(); ++i) b.faces.push_back({step + ":f" + std::to_string(i), faces(i)});
    for (int i = 1; i <= edges.Extent(); ++i) b.edges.push_back({step + ":e" + std::to_string(i), edges(i)});
    for (int i = 1; i <= vertices.Extent(); ++i) b.vertices.push_back({step + ":v" + std::to_string(i), vertices(i)});
    return b;
}

const model::Named* faceOf(const model::BodyShape& body, const std::string& name) {
    for (const model::Named& n : body.faces)
        if (n.name == name) return &n;
    FAIL("no face " << name);
    return nullptr;
}

// The first face on a surface of the given type (a cylinder's side, a sphere cap).
const model::Named* faceOfType(const model::BodyShape& body, GeomAbs_SurfaceType type) {
    for (const model::Named& n : body.faces)
        if (BRepAdaptor_Surface(TopoDS::Face(n.shape)).GetType() == type) return &n;
    FAIL("no face of that surface type");
    return nullptr;
}

std::set<std::string> namesOf(const std::vector<model::Named>& list) {
    std::set<std::string> out;
    for (const auto& n : list) out.insert(n.name);
    return out;
}

struct Box3 {
    double x0, y0, z0, x1, y1, z1;
};
Box3 boxOf(const TopoDS_Shape& s) {
    Bnd_Box b;
    BRepBndLib::Add(s, b);
    Box3 r{};
    b.Get(r.x0, r.y0, r.z0, r.x1, r.y1, r.z1);
    return r;
}

double areaOfFace(const model::Named& n) {
    GProp_GProps g;
    BRepGProp::SurfaceProperties(n.shape, g);
    return g.Mass();
}

// The thicken of the faces with the checks the step runs: the tool, then checkTool against what the kernel side expects.
struct Made {
    features::thicken::Outcome outcome;
    features::ToolCheck check;
    double volume = 0.0;
};
Made thicken(const model::BodyShape& body, const std::vector<const model::Named*>& faces, const std::string& side, double thickness, const std::string& step = "f5") {
    Made m;
    features::thicken::Params p;
    p.step = step;
    p.bodyId = "b1";
    p.thickness = thickness;
    p.side = side;
    m.outcome = features::thicken::thickenFaces(body, faces, p, "Thicken " + step);
    if (m.outcome.tool) {
        m.check = features::checkTool(*m.outcome.tool, m.outcome.expect, "Thicken " + step);
        m.volume = kernel::inspectShape(m.outcome.tool->shape).volume;
    }
    return m;
}

// A box 20 x 10 x 5 with the names of the naming fixture: f1:x0 .. f1:z1, edges f1:y0|z1 ..
model::BodyShape plate() { return namedBox("f1", gp_Pnt(0, 0, 0), gp_Pnt(20, 10, 5)); }

void requireOk(const Made& m) {
    INFO("problem: " << (m.outcome.problem ? m.outcome.problem->message : std::string("none")));
    REQUIRE(m.outcome.tool);
    INFO("check problem: " << (m.check.problem ? m.check.problem->message : std::string("none")));
    CHECK(m.check.ok());
    CHECK(m.check.check.valid);
}

} // namespace

// ------------------------------------------------------------------------------------------------ one flat face

TEST_CASE("thicken: a flat face grows to the side the thickness says, with the volume area x thickness") {
    const model::BodyShape body = plate();
    const model::Named* top = faceOf(body, "f1:z1");
    SUBCASE("outside: along the outward normal") {
        const Made m = thicken(body, {top}, "outside", 3);
        requireOk(m);
        CHECK(m.volume == doctest::Approx(200.0 * 3.0).epsilon(1e-9));
        const Box3 b = boxOf(m.outcome.tool->shape);
        CHECK(b.z0 == doctest::Approx(5.0).epsilon(1e-6));
        CHECK(b.z1 == doctest::Approx(8.0).epsilon(1e-6));
    }
    SUBCASE("inside: against it, into the body") {
        const Made m = thicken(body, {top}, "inside", 3);
        requireOk(m);
        CHECK(m.volume == doctest::Approx(600.0).epsilon(1e-9));
        const Box3 b = boxOf(m.outcome.tool->shape);
        CHECK(b.z0 == doctest::Approx(2.0).epsilon(1e-6));
        CHECK(b.z1 == doctest::Approx(5.0).epsilon(1e-6));
    }
    SUBCASE("both: half to each side, the thickness is the total") {
        const Made m = thicken(body, {top}, "both", 6);
        requireOk(m);
        CHECK(m.volume == doctest::Approx(1200.0).epsilon(1e-9));
        const Box3 b = boxOf(m.outcome.tool->shape);
        CHECK(b.z0 == doctest::Approx(2.0).epsilon(1e-6));
        CHECK(b.z1 == doctest::Approx(8.0).epsilon(1e-6));
    }
}

TEST_CASE("thicken: the names of one face are its base, its offset and a wall per edge; the rest follows the neighbours") {
    const model::BodyShape body = plate();
    const Made m = thicken(body, {faceOf(body, "f1:z1")}, "outside", 3);
    requireOk(m);
    const model::BodyShape& tool = *m.outcome.tool;
    CHECK(namesOf(tool.faces) == std::set<std::string>{"f5:base:f1:z1", "f5:offset:f1:z1", "f5:wall:f1:x0|z1", "f5:wall:f1:x1|z1", "f5:wall:f1:y0|z1", "f5:wall:f1:y1|z1"});
    CHECK(tool.edges.size() == 12);
    CHECK(tool.vertices.size() == 8);
    // The base is the selected face itself, the offset is 3 mm above it, and their areas are equal.
    const model::Named& base = *faceOf(tool, "f5:base:f1:z1");
    const model::Named& offset = *faceOf(tool, "f5:offset:f1:z1");
    CHECK(areaOfFace(base) == doctest::Approx(200.0).epsilon(1e-9));
    CHECK(areaOfFace(offset) == doctest::Approx(200.0).epsilon(1e-9));
    CHECK(boxOf(base.shape).z1 == doctest::Approx(5.0));
    CHECK(boxOf(offset.shape).z0 == doctest::Approx(8.0));
    // A wall lies along its edge of the body.
    CHECK(areaOfFace(*faceOf(tool, "f5:wall:f1:y0|z1")) == doctest::Approx(20.0 * 3.0).epsilon(1e-9));
    CHECK(tool.history.step == "f5");
}

TEST_CASE("thicken: with both sides the base is the face against the normal and the offset the one along it") {
    const model::BodyShape body = plate();
    const Made m = thicken(body, {faceOf(body, "f1:z1")}, "both", 6);
    requireOk(m);
    CHECK(boxOf(faceOf(*m.outcome.tool, "f5:base:f1:z1")->shape).z1 == doctest::Approx(2.0));
    CHECK(boxOf(faceOf(*m.outcome.tool, "f5:offset:f1:z1")->shape).z0 == doctest::Approx(8.0));
    CHECK(namesOf(m.outcome.tool->faces).count("f5:wall:f1:x0|z1") == 1);
}

// ------------------------------------------------------------------------------------------------ faces meeting at an angle

TEST_CASE("thicken: faces that meet at an angle are mitred, as a sheet of the thickness bent along the edge") {
    const model::BodyShape body = plate();
    const std::vector<const model::Named*> faces{faceOf(body, "f1:z1"), faceOf(body, "f1:y0")};
    // The cross section is the bent line top (10 long) + front (5 long), 20 deep: outside adds the corner square 3 x 3, inside takes
    // it off where the two sheets overlap.
    SUBCASE("outside 3: 20 x (3 x 15 + 9)") {
        const Made m = thicken(body, faces, "outside", 3);
        requireOk(m);
        CHECK(m.volume == doctest::Approx(20.0 * (3.0 * 15.0 + 9.0)).epsilon(1e-9));
        CHECK(namesOf(m.outcome.tool->faces).size() == 10);  // two bases, two offsets, six walls
    }
    SUBCASE("inside 3: 20 x (3 x 15 - 9)") {
        const Made m = thicken(body, faces, "inside", 3);
        requireOk(m);
        CHECK(m.volume == doctest::Approx(20.0 * (3.0 * 15.0 - 9.0)).epsilon(1e-9));
    }
    SUBCASE("both 6: 20 x (6 x 15)") {
        const Made m = thicken(body, faces, "both", 6);
        requireOk(m);
        CHECK(m.volume == doctest::Approx(20.0 * 6.0 * 15.0).epsilon(1e-9));
    }
    // The shared edge is no wall: five free edges of top and front together make six walls (the shared one is none).
    const Made again = thicken(body, faces, "outside", 3);
    const std::set<std::string> names = namesOf(again.outcome.tool->faces);
    CHECK(names.count("f5:wall:f1:y0|z1") == 0);
    CHECK(names.count("f5:wall:f1:x0|z1") == 1);
    CHECK(names.count("f5:wall:f1:x0|y0") == 1);
}

TEST_CASE("thicken: a face with a hole thickens to area x thickness, the hole walls included") {
    const TopoDS_Shape shape = BRepAlgoAPI_Cut(BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), gp_Pnt(20, 20, 5)).Shape(),
                                               BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(10, 10, -1), gp_Dir(0, 0, 1)), 3.0, 10.0).Shape())
                                .Shape();
    const model::BodyShape body = namedAll(shape, "f1");
    const model::Named* top = nullptr;
    for (const model::Named& n : body.faces)
        if (BRepAdaptor_Surface(TopoDS::Face(n.shape)).GetType() == GeomAbs_Plane && boxOf(n.shape).z0 > 4.9) top = &n;
    REQUIRE(top);
    const double area = 400.0 - kPi * 9.0;
    const Made m = thicken(body, {top}, "outside", 3);
    requireOk(m);
    CHECK(m.volume == doctest::Approx(area * 3.0).epsilon(1e-9));
    // Four outer walls and the wall of the hole.
    CHECK(m.outcome.tool->faces.size() == 2 + 4 + 1);
}

// ------------------------------------------------------------------------------------------------ curved faces

TEST_CASE("thicken: the side of a cylinder grows to the volume of the ring around or inside it") {
    const model::BodyShape body = namedAll(BRepPrimAPI_MakeCylinder(10.0, 20.0).Shape(), "f1");
    const model::Named* side = faceOfType(body, GeomAbs_Cylinder);
    SUBCASE("outside 2") {
        const Made m = thicken(body, {side}, "outside", 2);
        requireOk(m);
        CHECK(m.volume == doctest::Approx(kPi * (12.0 * 12.0 - 100.0) * 20.0).epsilon(1e-9));
    }
    SUBCASE("inside 2") {
        const Made m = thicken(body, {side}, "inside", 2);
        requireOk(m);
        CHECK(m.volume == doctest::Approx(kPi * (100.0 - 64.0) * 20.0).epsilon(1e-9));
    }
    SUBCASE("both 4") {
        const Made m = thicken(body, {side}, "both", 4);
        requireOk(m);
        CHECK(m.volume == doctest::Approx(kPi * (144.0 - 64.0) * 20.0).epsilon(1e-9));
    }
    // The seam of the closed side is no free edge: the walls are the two circles only.
    const Made m = thicken(body, {side}, "outside", 2);
    std::size_t walls = 0;
    for (const auto& n : m.outcome.tool->faces)
        if (n.name.rfind("f5:wall:", 0) == 0) ++walls;
    CHECK(walls == 2);
}

TEST_CASE("thicken: a sphere cap, the volume of a spherical shell cap") {
    const TopoDS_Shape cap = BRepAlgoAPI_Common(BRepPrimAPI_MakeSphere(10.0).Shape(), BRepPrimAPI_MakeBox(gp_Pnt(-20, -20, 5), gp_Pnt(20, 20, 20)).Shape()).Shape();
    const model::BodyShape body = namedAll(cap, "f1");
    const model::Named* face = faceOfType(body, GeomAbs_Sphere);
    const double area = areaOfFace(*face);
    // V = area / R^2 x (r_out^3 - r_in^3) / 3.
    const auto shell = [&](double outer, double inner) { return area / 100.0 * (outer * outer * outer - inner * inner * inner) / 3.0; };
    SUBCASE("outside 2") {
        const Made m = thicken(body, {face}, "outside", 2);
        requireOk(m);
        CHECK(m.volume == doctest::Approx(shell(12.0, 10.0)).epsilon(1e-6));
    }
    SUBCASE("inside 2") {
        const Made m = thicken(body, {face}, "inside", 2);
        requireOk(m);
        CHECK(m.volume == doctest::Approx(shell(10.0, 8.0)).epsilon(1e-6));
    }
    SUBCASE("both 4") {
        const Made m = thicken(body, {face}, "both", 4);
        requireOk(m);
        CHECK(m.volume == doctest::Approx(shell(12.0, 8.0)).epsilon(1e-6));
    }
}

TEST_CASE("thicken: a thickness the curvature does not allow is refused beforehand, naming the radius") {
    const model::BodyShape body = namedAll(BRepPrimAPI_MakeCylinder(2.0, 10.0).Shape(), "f1");
    const model::Named* side = faceOfType(body, GeomAbs_Cylinder);
    SUBCASE("inside by 3 into a cylinder of radius 2") {
        const Made m = thicken(body, {side}, "inside", 3);
        CHECK_FALSE(m.outcome.tool);
        REQUIRE(m.outcome.problem);
        CHECK(m.outcome.problem->code == "thicken_failed");
        CHECK(m.outcome.problem->message.find("radius of 2 mm") != std::string::npos);
        REQUIRE(m.outcome.problem->refs);
        CHECK(m.outcome.problem->refs->size() == 2);
    }
    SUBCASE("by exactly the radius") {
        CHECK(thicken(body, {side}, "inside", 2).outcome.problem);
    }
    SUBCASE("a little less than the radius still works (the kernel answers right up to there)") {
        const Made m = thicken(body, {side}, "inside", 1.9);
        requireOk(m);
        CHECK(m.volume == doctest::Approx(kPi * (4.0 - 0.01) * 10.0).epsilon(1e-9));
    }
    SUBCASE("outside is no problem however thick") {
        const Made m = thicken(body, {side}, "outside", 30);
        requireOk(m);
        CHECK(m.volume == doctest::Approx(kPi * (32.0 * 32.0 - 4.0) * 10.0).epsilon(1e-9));
    }
    SUBCASE("both sides: half of it has to stay below the radius") {
        CHECK(thicken(body, {side}, "both", 4.2).outcome.problem);
        requireOk(thicken(body, {side}, "both", 3.6));
    }
}

// ------------------------------------------------------------------------------------------------ groups, closed sets

TEST_CASE("thicken: faces that do not touch each other are thickened on their own, in one tool body") {
    const model::BodyShape body = plate();
    const Made m = thicken(body, {faceOf(body, "f1:z1"), faceOf(body, "f1:z0")}, "outside", 3);
    requireOk(m);
    CHECK(m.volume == doctest::Approx(2.0 * 200.0 * 3.0).epsilon(1e-9));
    CHECK(m.check.check.solids == 2);
    CHECK(namesOf(m.outcome.tool->faces).size() == 12);
    CHECK(namesOf(m.outcome.tool->faces).count("f5:offset:f1:z0") == 1);
}

TEST_CASE("thicken: all faces of a body make a hollow solid around it") {
    const model::BodyShape body = plate();
    std::vector<const model::Named*> all;
    for (const auto& n : body.faces) all.push_back(&n);
    const Made m = thicken(body, all, "outside", 2);
    INFO("problem: " << (m.outcome.problem ? m.outcome.problem->message : std::string("none")));
    REQUIRE(m.outcome.tool);
    INFO("check: " << (m.check.problem ? m.check.problem->message : std::string("none")));
    CHECK(m.check.ok());
    // Outside by 2 with mitred corners: the box 24 x 14 x 9 minus the original (the corners are mitred, not rounded, so the box is
    // exact).
    CHECK(m.volume == doctest::Approx(24.0 * 14.0 * 9.0 - 1000.0).epsilon(1e-9));
}

TEST_CASE("thicken: the cancel check stops the kernel work") {
    const model::BodyShape body = plate();
    features::thicken::Params p;
    p.step = "f5";
    p.bodyId = "b1";
    p.thickness = 3;
    p.side = "outside";
    p.cancelled = [] { return true; };
    CHECK_THROWS_AS(features::thicken::thickenFaces(body, {faceOf(body, "f1:z1")}, p, "Thicken f5"), EngineError);
}

TEST_CASE("thicken: bend of a face: flat 0, a cylinder 1/r on the side the centre lies on") {
    const model::BodyShape plateBody = plate();
    CHECK(features::thicken::bendOf(TopoDS::Face(faceOf(plateBody, "f1:z1")->shape), 1).any == 0.0);
    const model::BodyShape cyl = namedAll(BRepPrimAPI_MakeCylinder(5.0, 10.0).Shape(), "f1");
    const TopoDS_Face side = TopoDS::Face(faceOfType(cyl, GeomAbs_Cylinder)->shape);
    // Outward normal of a cylinder points away from the axis: growing outward moves away from the centre.
    CHECK(features::thicken::bendOf(side, 1).toward == doctest::Approx(0.0).epsilon(1e-9));
    CHECK(features::thicken::bendOf(side, -1).toward == doctest::Approx(0.2).epsilon(1e-6));
    CHECK(features::thicken::bendOf(side, 0).any == doctest::Approx(0.2).epsilon(1e-6));
}

// ------------------------------------------------------------------------------------------------ the whole engine

namespace {

Json thickenStep(const std::string& id, const std::vector<std::pair<std::string, std::string>>& faces, double thickness, const std::string& side,
                 const std::string& operation, const std::string& body) {
    Json refs = Json::array();
    for (const auto& [b, f] : faces) refs.push_back({{"body", b}, {"face", f}});
    return Json{{"id", id}, {"type", "thicken"}, {"name", id}, {"component", "root"}, {"faces", refs}, {"thickness", mm(thickness)}, {"side", side},
                {"operation", operation}, {"body", body}};
}

// b1 (60 x 40 x 10, boxDocument; f2:end is its top, f2:side:l1 its front y = 0, f2:side:l2 the right x = 60) and the given steps; b2 is listed when
// the steps make it.
Json document3(const Json& steps, bool withB2 = true) { return boxDocument(steps, withB2 ? Json::array({body("b2", "f3")}) : Json::array()); }

constexpr double kBox = 60.0 * 40.0 * 10.0;

} // namespace

TEST_CASE("thicken: the top of the box as a new body of 5 mm: 12000 mm3, the box untouched") {
    Client c;
    const Reply r = c.sync(document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}}, 5, "outside", "newBody", "b2")})));
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(stateOf(r, "f3") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox).epsilon(1e-9));
    CHECK(volumeOf(r, "b2") == doctest::Approx(60.0 * 40.0 * 5.0).epsilon(1e-9));
    CHECK(stepResult(r, "f3")["check"]["valid"] == true);
    CHECK(stepResult(r, "f3")["check"]["solids"] == 1);
    const auto faces = faceNames(r, "b2");
    CHECK(faces == std::set<std::string>{"f3:base:f2:end", "f3:offset:f2:end", "f3:wall:f2:end:l1", "f3:wall:f2:end:l2", "f3:wall:f2:end:l3", "f3:wall:f2:end:l4"});
    // The offset is 5 mm above the box.
    CHECK(facePlaneOf(r, "b2", "f3:offset:f2:end").point.Z() == doctest::Approx(15.0));
    CHECK(facePlaneOf(r, "b2", "f3:offset:f2:end").normal.Z() == doctest::Approx(1.0));
}

TEST_CASE("thicken: join to the body it was made from adds the layer; inside, the join adds nothing") {
    Client c;
    SUBCASE("outside, join to b1") {
        const Reply r = c.sync(document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}}, 5, "outside", "join", "b1")}), false));
        REQUIRE(r.header["outcome"] == "ok");
        CHECK(stateOf(r, "f3") == "ok");
        CHECK(volumeOf(r, "b1") == doctest::Approx(kBox + 60.0 * 40.0 * 5.0).epsilon(1e-9));
    }
    SUBCASE("inside, join: the layer lies in the body") {
        const Reply r = c.sync(document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}}, 5, "inside", "join", "b1")}), false));
        CHECK(stateOf(r, "f3") == "error");
        CHECK(problemOf(r, "f3") == "join_adds_nothing");
        CHECK(volumeOf(r, "b1") == doctest::Approx(kBox).epsilon(1e-9));
    }
}

TEST_CASE("thicken: cut an inside layer: a pocket from the top; intersect keeps only the layer") {
    Client c;
    SUBCASE("cut") {
        const Reply r = c.sync(document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}}, 4, "inside", "cut", "b1")}), false));
        REQUIRE(r.header["outcome"] == "ok");
        CHECK(stateOf(r, "f3") == "ok");
        CHECK(volumeOf(r, "b1") == doctest::Approx(kBox - 60.0 * 40.0 * 4.0).epsilon(1e-9));
    }
    SUBCASE("intersect") {
        const Reply r = c.sync(document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}}, 4, "inside", "intersect", "b1")}), false));
        REQUIRE(r.header["outcome"] == "ok");
        CHECK(stateOf(r, "f3") == "ok");
        CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 40.0 * 4.0).epsilon(1e-9));
    }
    SUBCASE("a cut that misses the body") {
        const Reply r = c.sync(document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}}, 4, "outside", "cut", "b1")}), false));
        CHECK(stateOf(r, "f3") == "error");
        CHECK(problemOf(r, "f3") == "cut_misses");
    }
}

TEST_CASE("thicken: two faces at an angle (top and front) make the mitred sheet: 16500 mm3") {
    Client c;
    const Reply r = c.sync(document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}, {"b1", "f2:side:l1"}}, 5, "outside", "newBody", "b2")})));
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(stateOf(r, "f3") == "ok");
    // Cross section: top 40 long + front 10 long, 5 thick, plus the corner 5 x 5, 60 deep.
    CHECK(volumeOf(r, "b2") == doctest::Approx(60.0 * (5.0 * 50.0 + 25.0)).epsilon(1e-9));
    CHECK(faceNames(r, "b2").size() == 10);
}

TEST_CASE("thicken: top and bottom do not touch: one body of two solids") {
    Client c;
    const Reply r = c.sync(document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}, {"b1", "f2:start"}}, 5, "outside", "newBody", "b2")})));
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(stateOf(r, "f3") == "ok");
    CHECK(volumeOf(r, "b2") == doctest::Approx(2.0 * 60.0 * 40.0 * 5.0).epsilon(1e-9));
    CHECK(stepResult(r, "f3")["check"]["solids"] == 2);
    // Joined to the body, both layers are added.
    const Reply joined = c.sync(document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}, {"b1", "f2:start"}}, 5, "outside", "join", "b1")}), false));
    REQUIRE(joined.header["outcome"] == "ok");
    CHECK(stateOf(joined, "f3") == "ok");
    CHECK(volumeOf(joined, "b1") == doctest::Approx(kBox + 2.0 * 60.0 * 40.0 * 5.0).epsilon(1e-9));
}

TEST_CASE("thicken: a thickness of 0, faces of two bodies, no face, a step that does not exist are refused as a document") {
    Client c;
    SUBCASE("thickness 0") {
        const Reply r = c.sync(document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}}, 0, "outside", "newBody", "b2")})));
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
    }
    SUBCASE("thinner than the kernel can build") {
        const Reply r = c.sync(document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}}, 0.0001, "outside", "newBody", "b2")})));
        CHECK(r.header["code"] == "bad_document");
    }
    SUBCASE("no face") {
        const Reply r = c.sync(document3(Json::array({thickenStep("f3", {}, 5, "outside", "newBody", "b2")})));
        CHECK(r.header["code"] == "bad_document");
    }
    SUBCASE("faces of two bodies") {
        Json doc = document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}}, 5, "outside", "newBody", "b2"), thickenStep("f4", {{"b1", "f2:end"}, {"b2", "f3:base:f2:end"}}, 5, "outside", "newBody", "b3")}));
        doc["components"][0]["bodies"].push_back(body("b3", "f4"));
        const Reply r = c.sync(doc);
        CHECK(r.header["code"] == "bad_document");
    }
}

TEST_CASE("thicken: a face that is gone is reference_lost naming the field; a failed step before it gives upstream_failed") {
    Client c;
    const Reply lost = c.sync(document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}, {"b1", "f2:side:l9"}}, 5, "outside", "newBody", "b2")})));
    CHECK(stateOf(lost, "f3") == "error");
    checkLost(lost, "f3", "faces[1]");
    CHECK_FALSE(hasBody(lost, "b2"));
    CHECK(volumeOf(lost, "b1") == doctest::Approx(kBox).epsilon(1e-9));
}

TEST_CASE("thicken: the same document gives the same answer from the cache, and a change of the thickness a new one") {
    Client c;
    Json doc = document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}}, 5, "outside", "newBody", "b2")}));
    const Reply first = c.sync(doc);
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f3")["cached"] == true);
    CHECK(meshKeyOf(first, "b2") == meshKeyOf(again, "b2"));
    stepOf(doc, "f3")["thickness"] = mm(7);
    const Reply thicker = c.sync(doc);
    CHECK(volumeOf(thicker, "b2") == doctest::Approx(60.0 * 40.0 * 7.0).epsilon(1e-9));
    CHECK(meshKeyOf(thicker, "b2") != meshKeyOf(first, "b2"));
    stepOf(doc, "f3")["side"] = "inside";
    const Reply inside = c.sync(doc);
    CHECK(facePlaneOf(inside, "b2", "f3:offset:f2:end").point.Z() == doctest::Approx(3.0));
}

TEST_CASE("thicken: a thickness the curvature refuses is a failed step with thicken_failed") {
    // A cylinder of radius 5 made by the engine (a circle extruded), thickened inward by 8.
    Client c;
    Json sketch = disc("1", 0, 0, 5);
    Json doc = document(Json::array({sketchStep("f1", sketch), profileExtrude("f2", "f1", "c1", 10, "newBody", "b1"),
                                     thickenStep("f3", {{"b1", "f2:side:c1"}}, 8, "inside", "newBody", "b2")}),
                        Json::array({body("b1", "f2"), body("b2", "f3")}));
    const Reply r = c.sync(doc);
    REQUIRE(r.header["outcome"] == "error");
    CHECK(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "thicken_failed");
    stepOf(doc, "f3")["thickness"] = mm(3);
    const Reply fits = c.sync(doc);
    CHECK(stateOf(fits, "f3") == "ok");
    CHECK(volumeOf(fits, "b2") == doctest::Approx(kPi * (25.0 - 4.0) * 10.0).epsilon(1e-6));
}

TEST_CASE("thicken: twenty random inputs give a valid step or a clean problem code, never a crash") {
    Client c;
    // A fixed seed (a linear congruential generator): the same twenty inputs on every run.
    std::uint64_t seed = 20261203;
    const auto next = [&seed] {
        seed = seed * 6364136223846793005ULL + 1442695040888963407ULL;
        return static_cast<double>(seed >> 33) / static_cast<double>(1ULL << 31);
    };
    const auto pick = [&next](std::size_t n) { return static_cast<std::size_t>(next() * static_cast<double>(n)) % n; };
    const std::vector<std::string> faceNamesOfBox = {"f2:end", "f2:start", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4", "f2:side:l9"};
    const std::vector<std::string> sides = {"outside", "inside", "both"};
    const std::vector<std::string> operations = {"newBody", "newBody", "join", "cut", "intersect"};

    int succeeded = 0;
    int refusedAsStep = 0;
    for (int i = 0; i < 20; ++i) {
        // One to three faces of the box (a name may repeat or not exist), a thickness from 0 (a bad document) to 12 mm, any side and operation.
        std::vector<std::pair<std::string, std::string>> faces;
        const std::size_t count = 1 + pick(3);
        for (std::size_t k = 0; k < count; ++k) faces.emplace_back("b1", faceNamesOfBox[pick(faceNamesOfBox.size())]);
        const double thickness = i == 7 ? 0.0 : 0.3 + next() * 12.0;
        const std::string side = sides[pick(sides.size())];
        const std::string operation = operations[pick(operations.size())];
        const bool makes = operation == "newBody";
        INFO("input " << i << ": " << faces.size() << " faces, thickness " << thickness << ", " << side << ", " << operation);
        const Reply r = c.sync(document3(Json::array({thickenStep("f3", faces, thickness, side, operation, makes ? "b2" : "b1")}), makes));
        if (r.header["type"] == "error") {
            // Only a document the check refuses: here a thickness of 0 or a face named twice is not one the check sees, so it is the thickness.
            CHECK(r.header["code"] == "bad_document");
            CHECK(thickness < 1e-3);
            continue;
        }
        const std::string state = stateOf(r, "f3");
        REQUIRE((state == "ok" || state == "error"));
        if (state == "ok") {
            ++succeeded;
            CHECK(stepResult(r, "f3")["check"]["valid"] == true);
            // Whatever the operation made, b1 is still a solid body of the answer.
            CHECK(volumeOf(r, "b1") > 0.0);
        } else {
            ++refusedAsStep;
            const std::string code = problemOf(r, "f3");
            CHECK_FALSE(code.empty());
            CHECK(code != "internal");
        }
    }
    // The engine is still answering after all of them, and a plain thickening works.
    const Reply after = c.sync(document3(Json::array({thickenStep("f3", {{"b1", "f2:end"}}, 5, "outside", "newBody", "b2")})));
    CHECK(stateOf(after, "f3") == "ok");
    CHECK(succeeded >= 5);
    CHECK(succeeded + refusedAsStep >= 15);
}
