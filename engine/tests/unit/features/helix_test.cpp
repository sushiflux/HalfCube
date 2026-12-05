// The helix helper (features/helix.hpp, shared by the coil and the modelled thread): the spine of a helix or a flat spiral, the
// sweep of a profile along it and the volume the sweep must have. Direct tests of the kernel side in a tilted frame, with the
// volumes of the thread bodies below as the expectation.
#include "features/helix.hpp"

#include "generated/protocol.hpp"
#include "kernel/shape_check.hpp"

#include <BRepAdaptor_CompCurve.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepGProp.hxx>
#include <BRep_Tool.hxx>
#include <GProp_GProps.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Wire.hxx>
#include <doctest/doctest.h>
#include <gp_Ax3.hxx>
#include <gp_Pnt.hxx>

#include <chrono>
#include <cmath>
#include <numbers>

using namespace hc;
using namespace hc::features;

namespace {

constexpr double kPi = std::numbers::pi;

helix::Spec zSpec(double radius, double pitch, double turns, double z0 = 0.0) {
    helix::Spec s;
    s.frame = gp_Ax3(gp_Pnt(0, 0, z0), gp_Dir(0, 0, 1), gp_Dir(1, 0, 0));
    s.radius = radius;
    s.pitch = pitch;
    s.turns = turns;
    return s;
}

double lengthOf(const TopoDS_Wire& wire) {
    GProp_GProps props;
    BRepGProp::LinearProperties(wire, props);
    return props.Mass();
}

// The point of the spine at a fraction of its length's parameter range (the curve is parametrised by its own parameter, which runs
// with the angle for a helix of constant radius; for the tests only the two ends and one measured point are needed).
gp_Pnt endOf(const TopoDS_Wire& wire, bool last) {
    BRepAdaptor_CompCurve curve(wire);
    return curve.Value(last ? curve.LastParameter() : curve.FirstParameter());
}

// The profile of the thread: a V with its apex on the spine and its opening outwards, in the XZ plane at height z0.
TopoDS_Wire vProfile(double ra, double rOpen, double z0) {
    const double half = std::abs(rOpen - ra) * std::tan(kPi / 6);
    BRepBuilderAPI_MakePolygon polygon;
    polygon.Add(gp_Pnt(ra, 0, z0));
    polygon.Add(gp_Pnt(rOpen, 0, z0 - half));
    polygon.Add(gp_Pnt(rOpen, 0, z0 + half));
    polygon.Close();
    return polygon.Wire();
}

} // namespace

TEST_CASE("helix geometry: length, advance and end radius follow from the spec") {
    const helix::Geometry g = helix::geometryOf(zSpec(5.0, 1.5, 10.0));
    CHECK(g.angle == doctest::Approx(20.0 * kPi));
    CHECK(g.advance == doctest::Approx(15.0));
    CHECK(g.endRadius == doctest::Approx(5.0));
    CHECK(g.length == doctest::Approx(10.0 * std::hypot(2.0 * kPi * 5.0, 1.5)).epsilon(1e-9));

    // A cone: the radius changes by tan(taper) per mm of advance.
    helix::Spec cone = zSpec(5.0, 2.0, 4.0);
    cone.taper = 10.0 * kPi / 180.0;
    const helix::Geometry c = helix::geometryOf(cone);
    CHECK(c.endRadius == doctest::Approx(5.0 + std::tan(cone.taper) * 8.0).epsilon(1e-12));

    // A flat spiral: nothing advances, the radius grows by the pitch per turn.
    helix::Spec flat = zSpec(5.0, 2.0, 3.0);
    flat.flat = true;
    const helix::Geometry f = helix::geometryOf(flat);
    CHECK(f.advance == 0.0);
    CHECK(f.endRadius == doctest::Approx(11.0).epsilon(1e-12));
    // Archimedean spiral r = r0 + a t: the length is a/2 (t sqrt(1 + u^2) + asinh u) with u = (r0 + a t) / a, from t = 0 to the end.
    const double a = 2.0 / (2.0 * kPi);
    const auto arc = [&](double r) { return a / 2.0 * (r / a * std::sqrt(1.0 + r * r / (a * a)) + std::asinh(r / a)); };
    CHECK(f.length == doctest::Approx(arc(11.0) - arc(5.0)).epsilon(1e-8));
}

TEST_CASE("helix turn shift is the move of the profile one turn later") {
    helix::Spec s = zSpec(5.0, 2.0, 4.0);
    s.taper = 5.0 * kPi / 180.0;
    const helix::TurnShift shift = helix::turnShiftOf(s);
    CHECK(shift.axial == doctest::Approx(2.0));
    CHECK(shift.radial == doctest::Approx(2.0 * std::tan(s.taper)));
    s.flat = true;
    const helix::TurnShift flat = helix::turnShiftOf(s);
    CHECK(flat.axial == 0.0);
    CHECK(flat.radial == doctest::Approx(2.0));
}

TEST_CASE("helix specProblem names what makes no helix") {
    CHECK(helix::specProblem(zSpec(5.0, 1.5, 3.0)).empty());
    CHECK_FALSE(helix::specProblem(zSpec(0.0, 1.5, 3.0)).empty());
    CHECK_FALSE(helix::specProblem(zSpec(5.0, 0.0, 3.0)).empty());
    CHECK_FALSE(helix::specProblem(zSpec(5.0, 1.5, 0.0)).empty());
    helix::Spec wide = zSpec(5.0, 1.5, 3.0);
    wide.taper = 90.0 * kPi / 180.0;
    CHECK_FALSE(helix::specProblem(wide).empty());
    // A cone that narrows to the axis before it ends.
    helix::Spec narrow = zSpec(1.0, 10.0, 5.0);
    narrow.taper = -30.0 * kPi / 180.0;
    const std::string problem = helix::specProblem(narrow);
    CHECK(problem.find("narrows to the axis") != std::string::npos);
}

TEST_CASE("helix spine: position, length and handedness in a tilted frame") {
    // z axis first: the start point lies on the X direction, a right-handed helix turns counter-clockwise seen against the advance.
    for (const bool left : {false, true}) {
        helix::Spec s = zSpec(5.0, 1.5, 2.25, 3.0);
        s.leftHanded = left;
        const helix::Spine spine = helix::makeSpine(s, {}, "Test");
        REQUIRE(spine.failure.empty());
        CHECK(spine.tolerance <= 1e-5);
        const gp_Pnt a = endOf(spine.wire, false), b = endOf(spine.wire, true);
        CHECK(a.Distance(gp_Pnt(5.0, 0.0, 3.0)) < 1e-6);
        // Two and a quarter turns: a quarter turn past the start, 2.25 pitches up.
        CHECK(b.Distance(gp_Pnt(0.0, left ? -5.0 : 5.0, 3.0 + 2.25 * 1.5)) < 1e-5);
        CHECK(lengthOf(spine.wire) == doctest::Approx(helix::geometryOf(s).length).epsilon(1e-6));
    }
    // The same helix in a tilted frame is the same curve moved: the end point follows the frame.
    const gp_Dir axis(1.0 / 3.0, 2.0 / 3.0, 2.0 / 3.0), x(2.0 / 3.0, 1.0 / 3.0, -2.0 / 3.0);
    helix::Spec t;
    t.frame = gp_Ax3(gp_Pnt(5.0, -7.0, 3.0), axis, x);
    t.radius = 4.0;
    t.pitch = 2.0;
    t.turns = 3.5;
    const helix::Spine spine = helix::makeSpine(t, {}, "Test");
    REQUIRE(spine.failure.empty());
    const gp_Pnt a = endOf(spine.wire, false), b = endOf(spine.wire, true);
    const gp_Pnt expectedStart = gp_Pnt(5.0, -7.0, 3.0).Translated(gp_Vec(x) * 4.0);
    CHECK(a.Distance(expectedStart) < 1e-6);
    // Half a turn later the point lies opposite the start, seven advances of one pitch along the axis.
    const gp_Pnt expectedEnd = gp_Pnt(5.0, -7.0, 3.0).Translated(gp_Vec(x) * -4.0 + gp_Vec(axis) * 7.0);
    CHECK(b.Distance(expectedEnd) < 1e-5);
}

TEST_CASE("helix spine of a cone and a flat spiral end where the numbers say") {
    helix::Spec cone = zSpec(5.0, 2.0, 4.0);
    cone.taper = 10.0 * kPi / 180.0;
    const helix::Spine c = helix::makeSpine(cone, {}, "Test");
    REQUIRE(c.failure.empty());
    const helix::Geometry cg = helix::geometryOf(cone);
    const gp_Pnt ce = endOf(c.wire, true);
    CHECK(std::hypot(ce.X(), ce.Y()) == doctest::Approx(cg.endRadius).epsilon(1e-5));
    CHECK(ce.Z() == doctest::Approx(8.0).epsilon(1e-6));
    CHECK(lengthOf(c.wire) == doctest::Approx(cg.length).epsilon(1e-5));

    helix::Spec flat = zSpec(5.0, 2.0, 3.0);
    flat.flat = true;
    const helix::Spine f = helix::makeSpine(flat, {}, "Test");
    REQUIRE(f.failure.empty());
    const gp_Pnt fs = endOf(f.wire, false), fe = endOf(f.wire, true);
    CHECK(fs.Distance(gp_Pnt(5.0, 0.0, 0.0)) < 1e-9);
    CHECK(fe.Distance(gp_Pnt(11.0, 0.0, 0.0)) < 1e-7);
    CHECK(lengthOf(f.wire) == doctest::Approx(helix::geometryOf(flat).length).epsilon(1e-6));
}

TEST_CASE("helix sweep reaches the volume of the thread (M10x1.5, 10 turns, V profile)") {
    // Spine B (HelixBRep_BuilderHelix): the tool of the first row has the volume 340.025184 and 32 faces; the exact helix
    // gave 340.025461. Pappus: area x 2 pi x centroid radius x turns.
    const double ra = 5.0 - 0.6134 * 1.5, rOpen = 5.0 + 0.3 * 1.5, z0 = 2.5;
    helix::Spec s = zSpec(ra, 1.5, 10.0, z0);
    const helix::Sweep sweep = helix::sweepAlongHelix(vProfile(ra, rOpen, z0), s, {}, "Test");
    REQUIRE(sweep.failure.empty());
    const kernel::ShapeFacts facts = kernel::inspectShape(sweep.solid);
    CHECK(facts.valid);
    CHECK(facts.solidCount == 1);
    CHECK(facts.volume == doctest::Approx(340.025184).epsilon(1e-6));
    CHECK(facts.volume == doctest::Approx(340.025461).epsilon(2e-6));
    // The V is a triangle of base 2 d tan(30 deg) and height d with d = rOpen - ra; its centroid lies 2/3 d from the apex.
    const double d = rOpen - ra;
    const double area = 0.5 * 2.0 * d * std::tan(kPi / 6) * d;
    CHECK(facts.volume == doctest::Approx(helix::sweptVolume(s, area, ra + 2.0 / 3.0 * d)).epsilon(1e-5));
    // Both caps and a face per edge of the profile are found.
    CHECK_FALSE(sweep.startFace.IsNull());
    CHECK_FALSE(sweep.endFace.IsNull());
    REQUIRE(sweep.sides.size() == 3);
    std::size_t sideFaces = 0;
    for (const auto& list : sweep.sides) {
        CHECK_FALSE(list.empty());
        sideFaces += list.size();
    }
    CHECK(static_cast<int>(sideFaces) + 2 == facts.faceCount);
}

TEST_CASE("helix sweep: the volume of a swept profile is Pappus' for a cone and a left-handed helix") {
    const double ra = 6.0;
    helix::Spec s = zSpec(ra, 5.0, 3.0);
    s.taper = -8.0 * kPi / 180.0;
    s.leftHanded = true;
    // A 1 x 1 square on the spine, 5 mm pitch: the turns are clear of each other.
    BRepBuilderAPI_MakePolygon polygon;
    polygon.Add(gp_Pnt(ra - 0.5, 0, -0.5));
    polygon.Add(gp_Pnt(ra + 0.5, 0, -0.5));
    polygon.Add(gp_Pnt(ra + 0.5, 0, 0.5));
    polygon.Add(gp_Pnt(ra - 0.5, 0, 0.5));
    polygon.Close();
    const helix::Sweep sweep = helix::sweepAlongHelix(polygon.Wire(), s, {}, "Test");
    REQUIRE(sweep.failure.empty());
    const kernel::ShapeFacts facts = kernel::inspectShape(sweep.solid);
    CHECK(facts.valid);
    CHECK(facts.volume == doctest::Approx(helix::sweptVolume(s, 1.0, ra)).epsilon(1e-4));
}

TEST_CASE("helix sweep of a flat spiral: a round wire swept along it") {
    helix::Spec s = zSpec(8.0, 3.0, 4.0);
    s.flat = true;
    // The profile in the XZ plane standing on the spine start (8, 0, 0); the wire is 1 mm thick.
    BRepBuilderAPI_MakePolygon polygon;
    polygon.Add(gp_Pnt(7.5, 0, -0.5));
    polygon.Add(gp_Pnt(8.5, 0, -0.5));
    polygon.Add(gp_Pnt(8.5, 0, 0.5));
    polygon.Add(gp_Pnt(7.5, 0, 0.5));
    polygon.Close();
    const helix::Sweep sweep = helix::sweepAlongHelix(polygon.Wire(), s, {}, "Test");
    REQUIRE(sweep.failure.empty());
    const kernel::ShapeFacts facts = kernel::inspectShape(sweep.solid);
    CHECK(facts.valid);
    CHECK(facts.volume == doctest::Approx(helix::sweptVolume(s, 1.0, 8.0)).epsilon(1e-4));
}

TEST_CASE("helix: a cancelled build throws, it never returns a spine") {
    const CancelCheck always = [] { return true; };
    try {
        helix::makeSpine(zSpec(5.0, 1.5, 3.0), always, "Test");
        FAIL("a cancelled build returned");
    } catch (const EngineError& e) {
        CHECK(e.code() == protocol::err::kCancelled);
    }
}
