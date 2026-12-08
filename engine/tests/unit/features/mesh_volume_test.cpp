// The volume of a body in the reply (model/mesh.cpp): measured like every check of a step (kernel::measureVolume), so a body with
// B-spline walls gets its exact volume, and what that costs on a large free-form body next to the other work done for the same shape,
// wherever the body stands in the model.
#include "features/coil_ops.hpp"
#include "features/naming_fixture.hpp"
#include "kernel/shape_check.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_GTransform.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepGProp.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRep_Builder.hxx>
#include <GProp_GProps.hxx>
#include <TopLoc_Location.hxx>
#include <TopoDS_Compound.hxx>
#include <gp_Ax2.hxx>
#include <gp_GTrsf.hxx>
#include <gp_Mat.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <doctest/doctest.h>

#include <chrono>
#include <cmath>
#include <numbers>
#include <utility>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;

double msSince(std::chrono::steady_clock::time_point t0) { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(); }

} // namespace

TEST_CASE("mesh volume: a body with B-spline walls gets its exact volume in the reply, at a cost of the order of its step check") {
    // A plate 200 x 100 x 10 with 20 through holes of radius 3, stretched by 1.5 along y: the hole walls become B-spline surfaces
    // (an elliptic cylinder has no analytic form in the kernel), the plate's faces stay planes. Volume: (plate - holes) * 1.5.
    TopoDS_Compound holes;
    BRep_Builder builder;
    builder.MakeCompound(holes);
    for (int i = 0; i < 10; ++i)
        for (int j = 0; j < 2; ++j)
            builder.Add(holes, BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(10.0 + 20.0 * i, 30.0 + 40.0 * j, -1), gp_Dir(0, 0, 1)), 3.0, 12.0).Shape());
    BRepAlgoAPI_Cut cut(BRepPrimAPI_MakeBox(200, 100, 10).Shape(), holes);
    REQUIRE(cut.IsDone());
    gp_GTrsf stretch;
    stretch.SetVectorialPart(gp_Mat(1, 0, 0, 0, 1.5, 0, 0, 0, 1));
    BRepBuilderAPI_GTransform transform(cut.Shape(), stretch, true);
    REQUIRE(transform.IsDone());
    const TopoDS_Shape plate = transform.Shape();
    const double exact = (200.0 * 100.0 * 10.0 - 20.0 * kPi * 9.0 * 10.0) * 1.5;

    auto t0 = std::chrono::steady_clock::now();
    GProp_GProps gauss;
    BRepGProp::VolumeProperties(plate, gauss);
    const double gaussMs = msSince(t0);

    t0 = std::chrono::steady_clock::now();
    const double measured = kernel::measureVolume(plate);
    const double measuredMs = msSince(t0);

    t0 = std::chrono::steady_clock::now();
    const kernel::ShapeFacts facts = kernel::inspectShape(plate);
    const double checkMs = msSince(t0);

    t0 = std::chrono::steady_clock::now();
    BRepMesh_IncrementalMesh mesh(plate, 0.05, false, 20.0 * kPi / 180.0, true);
    const double meshMs = msSince(t0);

    MESSAGE("plate with 20 B-spline holes: fixed Gauss rule " << gaussMs << " ms, " << (gauss.Mass() - exact) / exact << " relative; measureVolume " << measuredMs
                                                              << " ms, " << (measured - exact) / exact << " relative; whole step check " << checkMs
                                                              << " ms; display mesh " << meshMs << " ms");
    CHECK(facts.valid);
    CHECK(measured == doctest::Approx(exact).epsilon(1e-9));
    // The step check measures the same volume the same way: the reply and the check agree exactly.
    CHECK(facts.volume == measured);
}

TEST_CASE("mesh volume: the reply's volume of a cylinder stretched per axis is the exact one, the same as the step's check") {
    Client c;
    // A cylinder of radius 10 and height 20, scaled by 2, 3 and 0.5: an elliptic cylinder with a B-spline wall, volume 3 times the cylinder.
    const Json cylinder = Json{{"id", "f3"}, {"type", "cylinder"}, {"name", "f3"}, {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                               {"center", {{"x", 100.0}, {"y", 0.0}}}, {"diameter", mm(20)}, {"height", mm(20)}, {"operation", "newBody"}, {"body", "b2"}};
    const Json scale = Json{{"id", "f4"}, {"type", "scale"}, {"name", "f4"}, {"component", "root"}, {"bodies", {"b2"}}, {"point", {{"kind", "originPoint"}}},
                            {"factors", {{"x", {{"value", 2.0}}}, {"y", {{"value", 3.0}}}, {"z", {{"value", 0.5}}}}}};
    const Reply r = c.sync(boxDocument(Json::array({cylinder, scale}), Json::array({body("b2", "f3")})));
    INFO(stepResult(r, "f4").dump());
    REQUIRE(stateOf(r, "f4") == "ok");
    const double exact = kPi * 100.0 * 20.0 * 3.0;
    CHECK(volumeOf(r, "b2") == doctest::Approx(exact).epsilon(1e-9));
    CHECK(volumeOf(r, "b2") == stepResult(r, "f4")["check"]["volume"].get<double>());
    // A body without free-form geometry is measured with the fixed rule, as before.
    CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 40.0 * 10.0).epsilon(1e-12));
}

TEST_CASE("mesh volume: a coil is measured as fast away from the world origin as on it, with the same volume") {
    // Three whole turns: the two round ends lie in one plane with the axis, and so does the middle of the coil's vertices. The share of
    // such an end in the volume is 0, which away from the origin is a rounding error instead of an exact 0.
    const auto coilAt = [](const model::Vec3d& origin) {
        features::coil::Params p;
        p.step = "f1";
        p.plane = {origin, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
        p.diameter = 10.0;
        p.kind = features::coil::Kind::RevolutionsHeight;
        p.revolutions = 3.0;
        p.height = 10.0;
        p.section = features::coil::Section::Circular;
        p.sectionSize = 1.0;
        features::coil::Outcome made = features::coil::buildCoil(p);
        REQUIRE(made.body);
        return made.body->shape;
    };
    const auto measure = [](const TopoDS_Shape& shape) {
        const auto t0 = std::chrono::steady_clock::now();
        const double volume = kernel::measureVolume(shape);
        return std::pair{volume, msSince(t0)};
    };
    // Pappus-Guldin: the area of the wire times the way of its centre round the axis.
    const double exact = kPi * 0.25 * 3.0 * 2.0 * kPi * 5.0;
    const auto [atOrigin, originMs] = measure(coilAt({0, 0, 0}));
    CHECK(atOrigin == doctest::Approx(exact).epsilon(1e-4));
    for (const model::Vec3d& origin : {model::Vec3d{50, 40, 0}, model::Vec3d{50, 40, 30}, model::Vec3d{-200, 100, 7}, model::Vec3d{1000, 1000, 1000}}) {
        const auto [volume, ms] = measure(coilAt(origin));
        MESSAGE("coil at " << origin.x << ", " << origin.y << ", " << origin.z << ": " << ms << " ms (on the origin " << originMs << " ms)");
        CHECK(volume == doctest::Approx(atOrigin).epsilon(1e-9));
        // It took about 80 times as long.
        CHECK(ms < 5.0 * originMs + 200.0);
    }
}

TEST_CASE("mesh volume: planar faces with holes, turned round or cut by splines count with their exact share, wherever the body stands") {
    // A box with a through hole stretched along y (B-spline wall, planes with an elliptic hole), also as a cavity: its faces are reversed.
    gp_GTrsf stretch;
    stretch.SetVectorialPart(gp_Mat(1, 0, 0, 0, 2.0, 0, 0, 0, 1));
    for (const gp_Vec& away : {gp_Vec(0, 0, 0), gp_Vec(53.1, -41.7, 29.3), gp_Vec(-900.3, 870.1, 1000.7)}) {
        for (const bool through : {true, false}) {
            const TopoDS_Shape tool = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(10, 5, through ? -1.0 : 2.0), gp_Dir(0, 0, 1)), 3.0, through ? 12.0 : 5.0).Shape();
            BRepAlgoAPI_Cut cut(BRepPrimAPI_MakeBox(20, 10, 10).Shape(), tool);
            REQUIRE(cut.IsDone());
            BRepBuilderAPI_GTransform transform(cut.Shape(), stretch, true);
            REQUIRE(transform.IsDone());
            gp_Trsf shift;
            shift.SetTranslation(away);
            // Once with the geometry moved, once with a location on the shape.
            const TopoDS_Shape copied = BRepBuilderAPI_Transform(transform.Shape(), shift, true).Shape();
            const TopoDS_Shape located = transform.Shape().Moved(TopLoc_Location(shift));
            const double exact = (20.0 * 10.0 * 10.0 - kPi * 9.0 * (through ? 10.0 : 5.0)) * 2.0;
            CHECK(kernel::hasFreeForm(copied));
            CHECK(kernel::measureVolume(copied) == doctest::Approx(exact).epsilon(1e-9));
            CHECK(kernel::measureVolume(located) == doctest::Approx(exact).epsilon(1e-9));
            CHECK(kernel::measureVolume(copied.Reversed()) == doctest::Approx(-exact).epsilon(1e-9));
        }
    }
}
