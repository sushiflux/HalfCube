// The modelled thread: the groove of the ISO basic profile swept along a helix and cut from the body of
// its face (features/thread_model.hpp). On kernel solids of their own: the thread cases with these bodies
// (M10 x 1.5 outer, ends inside and through both ends, M3, M24, 66 turns, M10 inner), the removed volume against Cavalieri, the ends
// (free, bounded by a shoulder or the bottom of a blind hole), the limits (size, turns), the cancel and 20 random threads. Through a
// whole rebuild: the step cuts the body, its problems, and naming rule 6 (the flank pieces only as a set).
#include "core/errors.hpp"
#include "features/naming_fixture.hpp"
#include "features/thread_model.hpp"
#include "features/thread_ops.hpp"
#include "naming/resolve.hpp"
#include "timeline_support.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Common.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <GProp_GProps.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <numbers>
#include <optional>
#include <random>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
namespace th = hc::features::thread;

namespace {

double volumeOfShape(const TopoDS_Shape& s) {
    GProp_GProps props;
    BRepGProp::VolumeProperties(s, props);
    return props.Mass();
}

// The cylindrical face of a solid whose radius is r (oriented as it lies in the solid).
TopoDS_Face cylinderOf(const TopoDS_Shape& solid, double r) {
    for (TopExp_Explorer e(solid, TopAbs_FACE); e.More(); e.Next()) {
        const BRepAdaptor_Surface s(TopoDS::Face(e.Current()));
        if (s.GetType() == GeomAbs_Cylinder && std::abs(s.Cylinder().Radius() - r) < 1e-9) return TopoDS::Face(e.Current());
    }
    FAIL("no cylinder of radius " << r);
    return {};
}

TopoDS_Shape shaft(double r, double h) { return BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), r, h).Shape(); }

// A block 30 x 30 x h (centred on the z axis) with a hole of radius r along z from z0 up through its top.
TopoDS_Shape blockWithHole(double r, double h, double z0 = -1.0) {
    const TopoDS_Shape block = BRepPrimAPI_MakeBox(gp_Pnt(-15, -15, 0), gp_Pnt(15, 15, h)).Shape();
    const TopoDS_Shape hole = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, z0), gp_Dir(0, 0, 1)), r, h + 1.0 - z0).Shape();
    BRepAlgoAPI_Cut cut(block, hole);
    REQUIRE(cut.IsDone());
    return cut.Shape();
}

// A bolt: a shank of radius r from z = 0 to 20 and a head of radius 8 from 20 to 25.
TopoDS_Shape bolt(double r) {
    const TopoDS_Shape shank = shaft(r, 20);
    const TopoDS_Shape head = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 20), gp_Dir(0, 0, 1)), 8, 5).Shape();
    BRepAlgoAPI_Fuse fuse(shank, head);
    REQUIRE(fuse.IsDone());
    return fuse.Shape();
}

struct Ask {
    double pitch = 1.5;
    bool internal = false;
    std::optional<double> diameter;
    bool full = true;
    double length = 0.0;
    double offset = 0.0;
    CancelCheck cancelled;
};

// A thread over the whole face.
Ask whole(double pitch, bool internal = false, std::optional<double> diameter = std::nullopt) {
    Ask a;
    a.pitch = pitch;
    a.internal = internal;
    a.diameter = diameter;
    return a;
}

// A thread of a length from an offset.
Ask part(double pitch, double length, double offset, bool internal = false, std::optional<double> diameter = std::nullopt) {
    Ask a = whole(pitch, internal, diameter);
    a.full = false;
    a.length = length;
    a.offset = offset;
    return a;
}

struct Made {
    th::ThreadOutcome placed;
    th::ModelOutcome model;
    TopoDS_Shape result;      // the body with the groove cut out (null when the groove failed)
    double removed = 0.0;     // its volume taken from the body
    double expected = 0.0;    // Cavalieri: what the groove takes from a plain shaft or wall over the part of the slab on the face
    double ms = 0.0;          // groove and cut
    double grooveMs = 0.0;    // the groove alone (sweep, common, names, check)
    double toolVolume = 0.0;
};

// Places, builds and cuts a modelled thread on `face` of `body` (as the step does, without a document).
Made modelThread(const TopoDS_Shape& body, const TopoDS_Face& face, const Ask& a) {
    Made m;
    th::ThreadInput in;
    in.what = "Thread f9";
    in.step = "f9";
    in.body = "b1";
    in.face = "f2:side:c1";
    in.found = in.face;
    in.pitch = a.pitch;
    in.diameter = a.diameter;
    in.internal = a.internal;
    in.full = a.full;
    in.length = a.length;
    in.offset = a.offset;
    m.placed = th::placeThread(face, in);
    REQUIRE_MESSAGE(m.placed.geometry, (m.placed.problem ? m.placed.problem->message : std::string()));
    const protocol::ThreadGeometry& g = *m.placed.geometry;

    th::ModelInput mi;
    mi.what = in.what;
    mi.step = in.step;
    mi.face = in.face;
    mi.geometry = g;
    mi.faceRadius = m.placed.cylinder.radius;
    mi.cancelled = a.cancelled;
    if (m.placed.startsAtFaceEnd) mi.startKind = th::endKindOf(body, face, g, true);
    if (m.placed.endsAtFaceEnd) mi.endKind = th::endKindOf(body, face, g, false);
    const auto t0 = std::chrono::steady_clock::now();
    m.model = th::buildGroove(mi);
    m.grooveMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    if (!m.model.tool) return m;
    BRepAlgoAPI_Cut cut(body, m.model.tool->shape);
    REQUIRE(cut.IsDone());
    m.result = cut.Shape();
    m.ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    m.removed = volumeOfShape(body) - volumeOfShape(m.result);
    m.toolVolume = volumeOfShape(m.model.tool->shape);

    // The face along the thread's axis, from the thread's origin: the slab counts only where the face is.
    const gp_Vec d(g.direction.x, g.direction.y, g.direction.z);
    const gp_Pnt o(g.origin.x, g.origin.y, g.origin.z);
    const gp_Pnt faceEnd = m.placed.cylinder.start.Translated(gp_Vec(m.placed.cylinder.direction) * m.placed.cylinder.length);
    const double fa = gp_Vec(o, m.placed.cylinder.start).Dot(d), fb = gp_Vec(o, faceEnd).Dot(d);
    const double from = std::max(m.model.slabStart, std::min(fa, fb)), to = std::min(m.model.slabEnd, std::max(fa, fb));
    const th::Section s = th::materialSection(m.model.groove, m.placed.cylinder.radius);
    m.expected = s.area * 2.0 * std::numbers::pi * s.centroidRadius * (to - from) / a.pitch;
    return m;
}

void checkCut(const Made& m, double relative = 1e-4) {
    REQUIRE_MESSAGE(m.model.tool, (m.model.problem ? m.model.problem->message : std::string()));
    CHECK(BRepCheck_Analyzer(m.result).IsValid());
    CHECK(m.removed > 0.0);
    // The approximation error of the swept faces is relative to the whole groove; where the face lies close to the root, the cut
    // takes only a small part of it, so the bound is taken relative to the larger of the two.
    INFO("removed " << m.removed << ", Cavalieri " << m.expected << ", groove " << m.toolVolume);
    CHECK(std::abs(m.removed - m.expected) <= relative * std::max(m.expected, m.toolVolume));
}

// The names of the tool's faces that start with <step>:<role>.
std::vector<std::string> roleNames(const model::BodyShape& tool, const std::string& role) {
    std::vector<std::string> out;
    for (const auto& f : tool.faces)
        if (f.name == "f9:" + role || hc::naming::isPieceOf(f.name, "f9:" + role)) out.push_back(f.name);
    return out;
}

// ------------------------------------------------------------------------------------------------ documents

Json boltDocument(double r, double height, const Json& steps = Json::array()) {
    Json timeline = Json::array({sketchStep("f1", disc("1", 0, 0, r)), profileExtrude("f2", "f1", "c1", height, "newBody", "b1")});
    for (const auto& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

// A plate 60 x 40 x 10 with a hole of radius r at (30, 20) (its wall f2:side:c1), then the steps.
Json plateDocument(double r, const Json& steps = Json::array()) {
    Json plate = rectangle();
    const Json hole = disc("1", 30, 20, r);
    for (const char* list : {"points", "circles", "constraints"})
        for (const auto& e : hole[list]) plate[list].push_back(e);
    Json doc = boxDocument(steps, Json::array(), plate);
    doc["timeline"][1]["profile"]["region"] = "l1,l2,l3,l4|c1";
    return doc;
}

Json modelledStep(const std::string& id, double pitch, bool internal, Json extra = Json::object()) {
    Json s{{"id", id},
           {"type", "thread"},
           {"name", id},
           {"component", "root"},
           {"face", {{"body", "b1"}, {"face", "f2:side:c1"}}},
           {"standard", "isoMetric"},
           {"size", "M10"},
           {"pitch", mm(pitch)},
           {"fit", internal ? "6H" : "6g"},
           {"full", true},
           {"modelled", true},
           {"internal", internal}};
    for (auto it = extra.begin(); it != extra.end(); ++it) s[it.key()] = it.value();
    return s;
}

double minorRadius(double major, double pitch) { return major / 2.0 - th::profileDepth(pitch); }
double kCylinderBolt(double r, double h) { return std::numbers::pi * r * r * h; }

} // namespace

// ------------------------------------------------------------------------------------------------ the groove

TEST_CASE("modelled thread: the groove is the space between the teeth of the basic profile") {
    // Outer M10 x 1.5 on a face at the major diameter: bottom P/4 at the minor radius, 7/8 P wide at the major one (the crest
    // flat P/8 is what is left of the pitch).
    const th::Groove outer = th::grooveOf(10, 1.5, false, 5.0);
    CHECK(outer.bottomRadius == doctest::Approx(minorRadius(10, 1.5)).epsilon(1e-12));
    CHECK(outer.bottomWidth == doctest::Approx(1.5 / 4.0));
    CHECK(th::grooveWidth(outer, 5.0) == doctest::Approx(1.5 * 7.0 / 8.0).epsilon(1e-12));
    CHECK(outer.openRadius == doctest::Approx(5.0 + 0.05 * 1.5));
    CHECK(outer.spineRadius > outer.bottomRadius);
    CHECK(outer.spineRadius < outer.openRadius);
    // Inner M10 x 1.5 on a hole at the minor diameter: bottom P/8 at the major radius, 3/4 P wide at the minor one (crest P/4).
    const th::Groove inner = th::grooveOf(10, 1.5, true, minorRadius(10, 1.5));
    CHECK(inner.bottomRadius == doctest::Approx(5.0));
    CHECK(inner.bottomWidth == doctest::Approx(1.5 / 8.0));
    CHECK(th::grooveWidth(inner, minorRadius(10, 1.5)) == doctest::Approx(1.5 * 0.75).epsilon(1e-12));
    CHECK(inner.openRadius < minorRadius(10, 1.5));
    // Never as wide as the pitch, at the limits of the sizes either.
    CHECK(th::grooveWidth(th::grooveOf(10, 1.5, false, 5.0 + 0.04 * 1.5), 5.0 + 0.09 * 1.5) < 1.5);
    const th::Groove wide = th::grooveOf(10, 1.5, true, minorRadius(10, 1.5) - 0.1 * 1.5);
    CHECK(th::grooveWidth(wide, wide.openRadius) < 0.93 * 1.5);
    // The trapezium's area and centroid (the whole groove; the part inside the face is smaller).
    const th::Section all = th::grooveSection(outer);
    const double h = outer.openRadius - outer.bottomRadius;
    const double w2 = th::grooveWidth(outer, outer.openRadius);
    CHECK(all.area == doctest::Approx(0.5 * (outer.bottomWidth + w2) * h).epsilon(1e-12));
    CHECK(all.centroidRadius == doctest::Approx(outer.bottomRadius + h * (outer.bottomWidth + 2 * w2) / (3 * (outer.bottomWidth + w2))).epsilon(1e-12));
    CHECK(th::materialSection(outer, 5.0).area < all.area);
}

TEST_CASE("modelled thread: the size has to fit the face") {
    CHECK(th::sizeProblem(5.0, 10, 1.5, false).empty());
    CHECK(th::sizeProblem(minorRadius(10, 1.5) + 0.01, 10, 1.5, false).empty());
    CHECK_FALSE(th::sizeProblem(minorRadius(10, 1.5), 10, 1.5, false).empty());
    CHECK_FALSE(th::sizeProblem(5.0 + 0.05 * 1.5, 10, 1.5, false).empty());
    CHECK(th::sizeProblem(minorRadius(10, 1.5), 10, 1.5, true).empty());
    CHECK(th::sizeProblem(4.25, 10, 1.5, true).empty());
    CHECK_FALSE(th::sizeProblem(5.0, 10, 1.5, true).empty());
    CHECK_FALSE(th::sizeProblem(minorRadius(10, 1.5) - 0.11 * 1.5, 10, 1.5, true).empty());
    // A pitch so coarse that nothing is left in the core.
    CHECK_FALSE(th::sizeProblem(0.5, 1.0, 1.0, false).empty());
}

// ------------------------------------------------------------------------------------------------ the thread cases

TEST_CASE("modelled thread: M10 x 1.5 outer, 15 mm with both ends inside the face") {
    const TopoDS_Shape body = shaft(5, 20);
    const Made m = modelThread(body, cylinderOf(body, 5), part(1.5, 15, 2.5));
    checkCut(m);
    CHECK(m.model.slabStart == 0.0);
    CHECK(m.model.slabEnd == doctest::Approx(15));
    MESSAGE("M10 15 mm inside: removed " << m.removed << " mm3, Cavalieri " << m.expected << ", relative " << (m.removed - m.expected) / m.expected
                                         << ", " << m.ms << " ms");
}

TEST_CASE("modelled thread: M10 x 1.5 outer through both ends of the shaft") {
    const TopoDS_Shape body = shaft(5, 20);
    const Made m = modelThread(body, cylinderOf(body, 5), whole(1.5));
    checkCut(m);
    // Both ends are free (the shaft ends there): the groove runs a quarter pitch past them.
    CHECK(m.model.slabStart == doctest::Approx(-0.375));
    CHECK(m.model.slabEnd == doctest::Approx(20.375));
    MESSAGE("M10 through: relative " << (m.removed - m.expected) / m.expected << ", " << m.ms << " ms");
}

TEST_CASE("modelled thread: M3 x 0.5 outer, 6 mm") {
    const TopoDS_Shape body = shaft(1.5, 8);
    const Made m = modelThread(body, cylinderOf(body, 1.5), part(0.5, 6, 1));
    checkCut(m);
    MESSAGE("M3 6 mm: relative " << (m.removed - m.expected) / m.expected << ", " << m.ms << " ms");
}

TEST_CASE("modelled thread: M24 x 3 outer, 39 mm") {
    const TopoDS_Shape body = shaft(12, 50);
    const Made m = modelThread(body, cylinderOf(body, 12), part(3, 39, 5));
    checkCut(m);
    MESSAGE("M24 39 mm: relative " << (m.removed - m.expected) / m.expected << ", " << m.ms << " ms");
}

TEST_CASE("modelled thread: M10 x 1.5 outer, 99 mm (66 turns); above 3 s only a warning") {
    const TopoDS_Shape body = shaft(5, 110);
    const Made m = modelThread(body, cylinderOf(body, 5), part(1.5, 99, 5));
    checkCut(m);
    CHECK(m.model.turns == doctest::Approx(66));
    MESSAGE("M10 66 turns: relative " << (m.removed - m.expected) / m.expected << ", groove and cut " << m.ms << " ms (groove " << m.grooveMs << " ms), "
                                      << m.model.tool->faces.size() << " faces in the groove");
    if (m.ms > 3000.0) WARN_MESSAGE(false, "the 66-turn thread took " << m.ms << " ms (threshold 3 s)");
}

TEST_CASE("modelled thread: M10 x 1.5 inner, 15 mm in a hole at the minor diameter") {
    const double r = minorRadius(10, 1.5);
    const TopoDS_Shape body = blockWithHole(r, 20);
    const Made m = modelThread(body, cylinderOf(body, r), part(1.5, 15, 2.5, true, 10.0));
    checkCut(m);
    MESSAGE("M10 inner 15 mm: relative " << (m.removed - m.expected) / m.expected << ", " << m.ms << " ms");
}

// ------------------------------------------------------------------------------------------------ the ends

TEST_CASE("modelled thread: a shoulder bounds the thread, the head stays as it was") {
    const TopoDS_Shape body = bolt(5);
    const TopoDS_Face face = cylinderOf(body, 5);
    const Made m = modelThread(body, face, whole(1.5));
    checkCut(m);
    // The face runs from z = 0 (the tip: free) to z = 20 (the head: bounded); which end is the start follows the face's axis.
    const bool up = m.placed.geometry->direction.z > 0.0;
    const th::EndKind tip = up ? th::endKindOf(body, face, *m.placed.geometry, true) : th::endKindOf(body, face, *m.placed.geometry, false);
    const th::EndKind head = up ? th::endKindOf(body, face, *m.placed.geometry, false) : th::endKindOf(body, face, *m.placed.geometry, true);
    CHECK(tip == th::EndKind::Free);
    CHECK(head == th::EndKind::Bounded);
    // Nothing of the head is taken: the part of the result above z = 20 is the whole head.
    const TopoDS_Shape above = BRepPrimAPI_MakeBox(gp_Pnt(-20, -20, 20), gp_Pnt(20, 20, 30)).Shape();
    BRepAlgoAPI_Common headPart(m.result, above);
    REQUIRE(headPart.IsDone());
    CHECK(volumeOfShape(headPart.Shape()) == doctest::Approx(std::numbers::pi * 64.0 * 5.0).epsilon(1e-9));
}

TEST_CASE("modelled thread: the bottom of a blind hole bounds an inner thread, its mouth leaves it free") {
    const double r = minorRadius(10, 1.5);
    const TopoDS_Shape body = blockWithHole(r, 20, 5.0);  // the hole from z = 5 to the top
    const TopoDS_Face face = cylinderOf(body, r);
    const Made m = modelThread(body, face, whole(1.5, true, 10.0));
    checkCut(m);
    const bool up = m.placed.geometry->direction.z > 0.0;
    CHECK(th::endKindOf(body, face, *m.placed.geometry, up) == th::EndKind::Bounded);   // the bottom at z = 5
    CHECK(th::endKindOf(body, face, *m.placed.geometry, !up) == th::EndKind::Free);     // the mouth at z = 20
    // Nothing below the bottom of the hole is taken.
    const TopoDS_Shape below = BRepPrimAPI_MakeBox(gp_Pnt(-20, -20, -1), gp_Pnt(20, 20, 5)).Shape();
    BRepAlgoAPI_Common floor(m.result, below);
    REQUIRE(floor.IsDone());
    CHECK(volumeOfShape(floor.Shape()) == doctest::Approx(30.0 * 30.0 * 5.0).epsilon(1e-9));
}

// ------------------------------------------------------------------------------------------------ names

TEST_CASE("modelled thread: the groove's faces are named by role, the flanks in pieces along the axis") {
    const TopoDS_Shape body = shaft(5, 20);
    const Made shortOne = modelThread(body, cylinderOf(body, 5), part(1.5, 4.5, 2));
    const Made longOne = modelThread(body, cylinderOf(body, 5), part(1.5, 15, 2));
    REQUIRE(shortOne.model.tool);
    REQUIRE(longOne.model.tool);
    for (const Made* m : {&shortOne, &longOne}) {
        const model::BodyShape& tool = *m->model.tool;
        for (const auto& f : tool.faces) {
            INFO(f.name);
            static const std::vector<std::string> kRoles = {"flank+", "flank-", "root", "open", "start", "end"};
            const bool known = std::any_of(kRoles.begin(), kRoles.end(), [&](const std::string& role) { return f.name == "f9:" + role || hc::naming::isPieceOf(f.name, "f9:" + role); });
            CHECK(known);
        }
        CHECK_FALSE(roleNames(tool, "start").empty());
        CHECK_FALSE(roleNames(tool, "end").empty());
        CHECK_FALSE(roleNames(tool, "root").empty());
    }
    // The flank pieces grow with the length (one or more per turn): rule 6 lets later steps take them only as a set.
    const std::size_t few = roleNames(*shortOne.model.tool, "flank+").size(), many = roleNames(*longOne.model.tool, "flank+").size();
    MESSAGE("flank+ pieces: " << few << " for 3 turns, " << many << " for 10 turns");
    CHECK(many > few);
    // As a set the plain role name takes every piece; as a single reference it is ambiguous.
    const hc::naming::NameIndex index(longOne.model.tool->faces);
    const hc::naming::Resolution set = index.resolve("f9:flank+", hc::naming::RefUse::Set);
    REQUIRE(set.found());
    CHECK(set.parts.size() == many);
    CHECK(index.resolve("f9:flank+", hc::naming::RefUse::Single).status == hc::naming::Resolution::Status::Ambiguous);
}

// ------------------------------------------------------------------------------------------------ limits and cancel

TEST_CASE("modelled thread: more than 96 turns and a face of the wrong size are refused by name") {
    const TopoDS_Shape body = shaft(5, 160);
    const Made tooLong = modelThread(body, cylinderOf(body, 5), part(1.5, 150, 0));
    REQUIRE(tooLong.model.problem);
    CHECK(tooLong.model.problem->code == protocol::problem::kThreadTooLong);
    CHECK(tooLong.model.problem->values->at("turns") == doctest::Approx(100));
    CHECK_FALSE(tooLong.model.tool);

    // M12 x 1.75 on a 10 mm shaft: the shaft lies below the minor diameter (10.1 mm), the groove would cut nothing.
    const TopoDS_Shape small = shaft(5, 20);
    const Made mismatch = modelThread(small, cylinderOf(small, 5), whole(1.75, false, 12.0));
    REQUIRE(mismatch.model.problem);
    CHECK(mismatch.model.problem->code == protocol::problem::kThreadSizeMismatch);
    CHECK(mismatch.model.problem->values->at("faceDiameter") == doctest::Approx(10));
    CHECK(mismatch.model.problem->values->at("majorDiameter") == doctest::Approx(12));
    CHECK(*mismatch.model.problem->refs == std::vector<std::string>{"b1", "f2:side:c1"});
    CHECK(mismatch.model.problem->reference->field == "face");
}

TEST_CASE("modelled thread: a cancelled build throws, it never returns a groove") {
    const TopoDS_Shape body = shaft(5, 20);
    const TopoDS_Face face = cylinderOf(body, 5);
    for (const int after : {0, 1, 2, 4, 8}) {
        INFO("cancelled after " << after << " checks");
        int asked = 0;
        try {
            Ask a = whole(1.5);
            a.cancelled = [&] { return ++asked > after; };
            const Made m = modelThread(body, face, a);
            // A check asked fewer times than `after` lets the build finish; then it must be whole.
            CHECK(asked <= after + 1);
            CHECK(m.model.tool);
        } catch (const EngineError& e) {
            CHECK(e.code() == protocol::err::kCancelled);
        }
    }
}

TEST_CASE("modelled thread fuzz: 20 random threads give a valid cut of the Cavalieri volume or a clean problem") {
    std::mt19937 rng(20261203u);
    const auto uniform = [&](double a, double b) { return std::uniform_real_distribution<double>(a, b)(rng); };
    int built = 0;
    for (int i = 0; i < 20; ++i) {
        const double major = uniform(3.0, 30.0);
        const double pitch = major * uniform(0.06, 0.16);
        const bool internal = std::uniform_int_distribution<int>(0, 1)(rng) == 1;
        const double minorR = minorRadius(major, pitch);
        // Mostly a face that fits, now and then one a little outside the limits.
        const double faceRadius = internal ? minorR + uniform(-0.14, 0.4) * pitch : major / 2.0 + uniform(-0.6, 0.06) * pitch;
        const double height = uniform(2.0, 12.0) * pitch;
        const bool full = std::uniform_int_distribution<int>(0, 2)(rng) == 0;
        const double offset = full ? 0.0 : uniform(0.0, 0.3) * height;
        const double length = full ? 0.0 : uniform(0.5, 1.2) * (height - offset);
        INFO("case " << i << ": major " << major << " pitch " << pitch << (internal ? " inner" : " outer") << " face r " << faceRadius << " height "
                     << height << " offset " << offset << " length " << length);
        const TopoDS_Shape body = internal ? blockWithHole(faceRadius, height) : shaft(faceRadius, height);
        const Made m = modelThread(body, cylinderOf(body, faceRadius), full ? whole(pitch, internal, major) : part(pitch, length, offset, internal, major));
        const bool fits = th::sizeProblem(faceRadius, major, pitch, internal).empty();
        if (!fits) {
            REQUIRE(m.model.problem);
            CHECK(m.model.problem->code == protocol::problem::kThreadSizeMismatch);
            continue;
        }
        checkCut(m);
        ++built;
    }
    MESSAGE(built << " of 20 random threads built");
    CHECK(built >= 12);
}

// ------------------------------------------------------------------------------------------------ the step

TEST_CASE("thread step, modelled: the groove is cut from the bolt, the volume falls by Cavalieri") {
    Client c;
    const Reply plain = c.sync(boltDocument(5, 20));
    const Reply r = c.sync(boltDocument(5, 20, Json::array({modelledStep("f3", 1.5, false, {{"diameter", mm(10)}})})));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    const th::Groove g = th::grooveOf(10, 1.5, false, 5.0);
    const th::Section s = th::materialSection(g, 5.0);
    const double expected = s.area * 2.0 * std::numbers::pi * s.centroidRadius * 20.0 / 1.5;
    CHECK(volumeOf(plain, "b1") - volumeOf(r, "b1") == doctest::Approx(expected).epsilon(1e-4));
    const auto faces = faceNames(r, "b1");
    for (const char* role : {"f3:flank+", "f3:flank-", "f3:root"})
        CHECK_MESSAGE(std::any_of(faces.begin(), faces.end(), [&](const std::string& n) { return n == role || hc::naming::isPieceOf(n, role); }), role);
    // The open side of the groove lies in the air and is gone with the cut.
    CHECK_FALSE(std::any_of(faces.begin(), faces.end(), [](const std::string& n) { return n.starts_with("f3:open"); }));
    // The bolt's own faces keep their names: the crest stays f2:side:c1 (or its pieces), the ends f2:end and f2:start.
    CHECK(std::any_of(faces.begin(), faces.end(), [](const std::string& n) { return n == "f2:side:c1" || hc::naming::isPieceOf(n, "f2:side:c1"); }));
    CHECK(faces.contains("f2:end"));
}

TEST_CASE("thread step, modelled: an inner thread in the plate's hole") {
    Client c;
    const double r = minorRadius(10, 1.5);
    const Reply plain = c.sync(plateDocument(r));
    const Reply t = c.sync(plateDocument(r, Json::array({modelledStep("f3", 1.5, true, {{"diameter", mm(10)}})})));
    REQUIRE_MESSAGE(stateOf(t, "f3") == "ok", stepResult(t, "f3").dump());
    const th::Groove g = th::grooveOf(10, 1.5, true, r);
    const th::Section s = th::materialSection(g, r);
    CHECK(volumeOf(plain, "b1") - volumeOf(t, "b1") == doctest::Approx(s.area * 2.0 * std::numbers::pi * s.centroidRadius * 10.0 / 1.5).epsilon(1e-4));
}

TEST_CASE("thread step, modelled: problems name the step; a failed thread leaves the body as it was") {
    Client c;
    const Reply plain = c.sync(boltDocument(5, 160));
    const Reply tooLong = c.sync(boltDocument(5, 160, Json::array({modelledStep("f3", 1.5, false)})));
    CHECK(problemOf(tooLong, "f3") == "thread_too_long");
    CHECK(stepResult(tooLong, "f3")["problem"]["values"]["turns"].get<double>() == doctest::Approx(160.0 / 1.5));
    CHECK(volumeOf(tooLong, "b1") == doctest::Approx(volumeOf(plain, "b1")).epsilon(1e-12));

    const Reply mismatch = c.sync(boltDocument(5, 20, Json::array({modelledStep("f3", 1.75, false, {{"diameter", mm(12)}, {"size", "M12"}})})));
    CHECK(problemOf(mismatch, "f3") == "thread_size_mismatch");
    CHECK(stepResult(mismatch, "f3")["problem"]["refs"] == Json::array({"b1", "f2:side:c1"}));
    CHECK(stepResult(mismatch, "f3")["problem"]["reference"]["field"] == "face");
}

TEST_CASE("thread step, modelled: later steps on the bolt still find their faces (rules 1 to 3) and the flanks only as a set (rule 6)") {
    Client c;
    const Json steps = Json::array({modelledStep("f3", 1.5, false, {{"diameter", mm(10)}}), faceExtrude("f4", "b1", "f2:end", 5)});
    const Reply r = c.sync(boltDocument(5, 20, steps));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());

    // The flank pieces of a longer thread are more: a stored piece name would point at another flank after a change of length.
    const auto flankPieces = [&](double height) {
        const Reply x = c.sync(boltDocument(5, height, Json::array({modelledStep("f3", 1.5, false, {{"diameter", mm(10)}})})));
        REQUIRE_MESSAGE(stateOf(x, "f3") == "ok", stepResult(x, "f3").dump());
        std::size_t n = 0;
        for (const std::string& name : faceNames(x, "b1"))
            if (name == "f3:flank+" || hc::naming::isPieceOf(name, "f3:flank+")) ++n;
        return n;
    };
    const std::size_t at10 = flankPieces(10), at20 = flankPieces(20);
    MESSAGE("flank+ pieces on the bolt: " << at10 << " at 10 mm, " << at20 << " at 20 mm");
    CHECK(at20 > at10);

    // The groove cuts the crest of the shaft into a helical strip that the kernel splits at the seam of the cylinder, about once per
    // turn (with the ends of the thread inside the face too): a later reference to that one face is ambiguous and names the
    // pieces (rule 2), nothing is guessed.
    Json cosmetic = modelledStep("f5", 1.5, false, {{"diameter", mm(10)}});
    cosmetic["modelled"] = false;
    for (const Json& thread : {modelledStep("f3", 1.5, false, {{"diameter", mm(10)}}),
                               modelledStep("f3", 1.5, false, {{"diameter", mm(10)}, {"full", false}, {"length", mm(10)}, {"offset", mm(4)}})}) {
        const Reply after = c.sync(boltDocument(5, 20, Json::array({thread, cosmetic})));
        CHECK(problemOf(after, "f5") == "reference_ambiguous");
        CHECK(stepResult(after, "f5")["problem"]["reference"]["pieces"].size() > 1);
    }
}

TEST_CASE("thread step, modelled: 66 turns through a whole rebuild; above 3 s only a warning") {
    Client c;
    const Json thread = modelledStep("f3", 1.5, false, {{"diameter", mm(10)}, {"full", false}, {"length", mm(99)}, {"offset", mm(5)}});
    const auto t0 = std::chrono::steady_clock::now();
    const Reply r = c.sync(boltDocument(5, 110, Json::array({thread})));
    const double total = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    const double ms = stepResult(r, "f3")["ms"].get<double>();
    MESSAGE("66-turn thread step: " << ms << " ms (whole rebuild " << total << " ms)");
    if (ms > 3000.0) WARN_MESSAGE(false, "the 66-turn thread step took " << ms << " ms (threshold 3 s)");
    // The groove has far more faces than features/combine_ops.hpp kParallelBooleanFaces, so its cut and the cut's check ran on several
    // threads: the result is the one of the Cavalieri volume and the same in a fresh engine, byte for byte (names, mesh, volumes).
    const th::Groove g = th::grooveOf(10, 1.5, false, 5.0);
    const th::Section sec = th::materialSection(g, 5.0);
    CHECK(kCylinderBolt(5, 110) - volumeOf(r, "b1") == doctest::Approx(sec.area * 2.0 * std::numbers::pi * sec.centroidRadius * 99.0 / 1.5).epsilon(1e-4));
    Client fresh;
    const Reply again = fresh.sync(boltDocument(5, 110, Json::array({thread})));
    CHECK(again.payload == r.payload);
    CHECK(faceNames(again, "b1") == faceNames(r, "b1"));
    CHECK(volumeOf(again, "b1") == volumeOf(r, "b1"));
}

// StepStatus.threads: a thread step that built publishes where its thread lies, cosmetic and modelled alike, for
// the view (it draws a cosmetic thread from it) and the dialogs; a cached answer keeps it; a failed thread step and every other step have none.
TEST_CASE("thread step: StepStatus.threads carries where the thread lies, cosmetic and modelled; none when it failed") {
    Client c;
    const double minor = 10.0 - 2.0 * th::profileDepth(1.5);
    const auto checkThreads = [&](const Reply& r, bool modelled) {
        INFO((modelled ? "modelled" : "cosmetic"));
        const Json& s = stepResult(r, "f3");
        REQUIRE_MESSAGE(s["state"] == "ok", s.dump());
        REQUIRE(s.contains("threads"));
        REQUIRE(s["threads"].size() == 1);
        const Json& g = s["threads"][0];
        CHECK(g["face"]["body"] == "b1");
        CHECK(g["face"]["face"] == "f2:side:c1");
        CHECK(g["pitch"].get<double>() == doctest::Approx(1.5));
        CHECK(g["faceDiameter"].get<double>() == doctest::Approx(10.0).epsilon(1e-9));
        CHECK(g["majorDiameter"].get<double>() == doctest::Approx(10.0).epsilon(1e-9));
        CHECK(g["minorDiameter"].get<double>() == doctest::Approx(minor).epsilon(1e-9));
        CHECK(g["internal"] == false);
        // Over the whole bolt: 20 mm along the z axis, from one of its ends.
        CHECK(g["length"].get<double>() == doctest::Approx(20.0).epsilon(1e-9));
        CHECK(std::abs(g["direction"]["z"].get<double>()) == doctest::Approx(1.0));
        CHECK(g["origin"]["x"].get<double>() == doctest::Approx(0.0));
        CHECK(g["origin"]["y"].get<double>() == doctest::Approx(0.0));
        const double z0 = g["origin"]["z"].get<double>();
        CHECK((std::abs(z0) < 1e-9 || std::abs(z0 - 20.0) < 1e-9));
        // The extrusion that made the bolt publishes no thread.
        CHECK_FALSE(stepResult(r, "f2").contains("threads"));
    };
    Json cosmetic = modelledStep("f3", 1.5, false, {{"diameter", mm(10)}});
    cosmetic["modelled"] = false;
    const Json doc = boltDocument(5, 20, Json::array({cosmetic}));
    checkThreads(c.sync(doc), false);
    const Reply cached = c.sync(doc);
    CHECK(stepResult(cached, "f3").value("cached", false));
    checkThreads(cached, false);
    checkThreads(c.sync(boltDocument(5, 20, Json::array({modelledStep("f3", 1.5, false, {{"diameter", mm(10)}})}))), true);

    // A thread on a planar face fails: no threads, cosmetic or modelled.
    for (const bool modelled : {false, true}) {
        Json flat = modelledStep("f3", 1.5, false);
        flat["face"]["face"] = "f2:end";
        flat["modelled"] = modelled;
        const Reply r = c.sync(boltDocument(5, 20, Json::array({flat})));
        CHECK(stateOf(r, "f3") == "error");
        CHECK_FALSE(stepResult(r, "f3").contains("threads"));
    }
}

// A pitch that leaves less than a tenth of the nominal diameter as the core is refused, cosmetic as well as modelled, with the numbers the
// text names; at the limit itself the thread is built. The body stays as it was.
TEST_CASE("thread step: a pitch that leaves no core is refused, cosmetic and modelled") {
    Client c;
    const double allowed = th::largestPitch(10.0);
    CHECK(10.0 - 2.0 * th::profileDepth(allowed) == doctest::Approx(1.0).epsilon(1e-12));
    CHECK_FALSE(th::pitchProblem("T", "f3", 10.0, allowed).has_value());
    CHECK(th::pitchProblem("T", "f3", 10.0, allowed * 1.001).has_value());
    for (const bool modelled : {false, true}) {
        INFO(modelled);
        const auto synced = [&](double pitch) {
            Json step = modelledStep("f3", pitch, false, {{"diameter", mm(10)}});
            step["modelled"] = modelled;
            return c.sync(boltDocument(5, 20, Json::array({step})));
        };
        const Reply fine = synced(allowed);
        CHECK_MESSAGE(stateOf(fine, "f3") == "ok", stepResult(fine, "f3").dump());
        for (const double pitch : {allowed + 0.01, 9.5, 40.0}) {
            const Reply r = synced(pitch);
            const Json& s = stepResult(r, "f3");
            INFO(s.dump());
            CHECK(s["state"] == "error");
            CHECK(s["problem"]["code"] == "thread_size_mismatch");
            CHECK(s["problem"]["refs"] == Json::array({"f3"}));
            CHECK(s["problem"]["values"]["pitch"].get<double>() == doctest::Approx(pitch));
            CHECK(s["problem"]["values"]["majorDiameter"].get<double>() == doctest::Approx(10.0));
            CHECK(s["problem"]["values"]["allowed"].get<double>() == doctest::Approx(allowed));
            CHECK_FALSE(s.contains("threads"));
        }
        CHECK(stateOf(synced(1.5), "f3") == "ok");
    }
}

// Naming rule 6: the flanks, the root and the flat ends of a modelled thread come in pieces whose number follows
// the thread's length, so another step may name them only as a set. A single reference to such a role, by its name, by one piece or by the
// exact name of a role that has only one face now, is refused with reference_unsuitable naming the field; nothing is guessed. A name of
// which nothing is left stays reference_lost, and the bolt's own faces are found as before.
TEST_CASE("thread step, modelled: a single reference to a flank, the root or an end is refused with reference_unsuitable") {
    Client c;
    // 10 mm of thread starting 4 mm into the 20 mm bolt: both ends lie inside the face, so f3:start and f3:end exist.
    const Json thread = modelledStep("f3", 1.5, false, {{"diameter", mm(10)}, {"full", false}, {"length", mm(10)}, {"offset", mm(4)}});
    const auto refused = [&](const Json& step, const std::string& field, const std::string& name) {
        const Reply r = c.sync(boltDocument(5, 20, Json::array({thread, step})));
        REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
        const Json& s = stepResult(r, step["id"].get<std::string>());
        INFO(s.dump());
        CHECK(s["state"] == "error");
        CHECK(s["problem"]["code"] == "reference_unsuitable");
        CHECK(s["problem"]["refs"] == Json::array({"b1", name}));
        CHECK(s["problem"]["reference"]["field"] == field);
        CHECK(s["problem"]["reference"]["name"] == name);
    };
    // The role by its name (several pieces), one piece of it, and an end (its exact name).
    Json onRoot = modelledStep("f5", 1.5, false, {{"diameter", mm(10)}});
    onRoot["modelled"] = false;
    onRoot["face"]["face"] = "f3:root";
    refused(onRoot, "face", "f3:root");
    refused(faceExtrude("f5", "b1", "f3:flank+#1", 1), "face", "f3:flank+#1");
    refused(faceExtrude("f5", "b1", "f3:start", 1), "face", "f3:start");
    refused(faceSketchStep("f5", "b1", "f3:end", Json{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}}),
            "plane.face", "f3:end");

    // A piece that is not there: reference_lost as for any name. The bolt's own end face: found as before.
    const Reply lost = c.sync(boltDocument(5, 20, Json::array({thread, faceExtrude("f5", "b1", "f3:flank-#999", 1)})));
    CHECK(problemOf(lost, "f5") == "reference_lost");
    const Reply fine = c.sync(boltDocument(5, 20, Json::array({thread, faceExtrude("f5", "b1", "f2:end", 1)})));
    CHECK(stateOf(fine, "f5") == "ok");
}
