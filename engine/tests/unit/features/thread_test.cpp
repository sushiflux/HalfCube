// The thread step, cosmetic: where a thread lies on a cylindrical face (features/thread_ops.hpp, on
// kernel solids of their own) and the step through a whole rebuild (bolt and plate with a hole): the body stays exactly as it was,
// the face is checked (cylinder, outer or inner as stored, the offset leaves something of it), the structural checks of the
// document and the cancel. The cases M3, M10 outer and inner, M24 as placements; the modelled thread (both ends,
// 66 turns and the rest) is tested in thread_model_test.cpp.
#include "core/errors.hpp"
#include "features/naming_fixture.hpp"
#include "features/thread_ops.hpp"
#include "timeline_support.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <doctest/doctest.h>

#include <cmath>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
namespace th = hc::features::thread;

namespace {

// The cylindrical faces of a solid, oriented as they lie in it (the explorer hands them so).
std::vector<TopoDS_Face> cylinders(const TopoDS_Shape& solid) {
    std::vector<TopoDS_Face> out;
    for (TopExp_Explorer e(solid, TopAbs_FACE); e.More(); e.Next()) {
        const TopoDS_Face f = TopoDS::Face(e.Current());
        if (BRepAdaptor_Surface(f).GetType() == GeomAbs_Cylinder) out.push_back(f);
    }
    return out;
}

TopoDS_Face firstPlane(const TopoDS_Shape& solid) {
    for (TopExp_Explorer e(solid, TopAbs_FACE); e.More(); e.Next())
        if (BRepAdaptor_Surface(TopoDS::Face(e.Current())).GetType() == GeomAbs_Plane) return TopoDS::Face(e.Current());
    FAIL("no planar face");
    return {};
}

// A shaft of diameter d and height h standing on the xy plane, its axis +Z.
TopoDS_Shape shaft(double d, double h) { return BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), d / 2.0, h).Shape(); }

// A block 40 x 40 x h with a hole of diameter d along Z through its middle.
TopoDS_Shape plateWithHole(double d, double h) {
    const TopoDS_Shape block = BRepPrimAPI_MakeBox(gp_Pnt(-20, -20, 0), gp_Pnt(20, 20, h)).Shape();
    const TopoDS_Shape hole = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, -1), gp_Dir(0, 0, 1)), d / 2.0, h + 2).Shape();
    BRepAlgoAPI_Cut cut(block, hole);
    REQUIRE(cut.IsDone());
    return cut.Shape();
}

th::ThreadInput input(double pitch, bool internal = false) {
    th::ThreadInput in;
    in.what = "Thread f9";
    in.step = "f9";
    in.body = "b1";
    in.face = "f2:side:c1";
    in.found = "f2:side:c1";
    in.pitch = pitch;
    in.internal = internal;
    return in;
}

double along(const protocol::Vec3& v, int axis) { return axis == 0 ? v.x : axis == 1 ? v.y : v.z; }

// ISO 68-1 basic profile: the minor diameter is the major one minus 5 sqrt(3)/8 x pitch (1.082532 x pitch).
double minorOf(double major, double pitch) { return major - 5.0 * std::sqrt(3.0) / 8.0 * pitch; }

Json discSketch(double r) { return disc("1", 0, 0, r); }

// A bolt: a disc of radius r on the xy plane extruded `height` into the new body b1 (side face f2:side:c1), then the steps.
Json boltDocument(double r, double height, const Json& steps = Json::array()) {
    Json timeline = Json::array({sketchStep("f1", discSketch(r)), profileExtrude("f2", "f1", "c1", height, "newBody", "b1")});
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

Json threadStep(const std::string& id, const std::string& face, double pitch, bool internal, Json extra = Json::object()) {
    Json s{{"id", id},
           {"type", "thread"},
           {"name", id},
           {"component", "root"},
           {"face", {{"body", "b1"}, {"face", face}}},
           {"standard", "isoMetric"},
           {"size", "M10"},
           {"pitch", mm(pitch)},
           {"fit", internal ? "6H" : "6g"},
           {"full", true},
           {"modelled", false},
           {"internal", internal}};
    for (auto it = extra.begin(); it != extra.end(); ++it) s[it.key()] = it.value();
    return s;
}

} // namespace

// ------------------------------------------------------------------------------------------------ the placement (thread_ops)

TEST_CASE("thread placement: the basic profile is 5/8 H deep (ISO 68-1)") {
    CHECK(th::profileDepth(1.5) == doctest::Approx(0.811898816).epsilon(1e-9));
    CHECK(th::profileDepth(1.0) == doctest::Approx(5.0 * std::sqrt(3.0) / 16.0).epsilon(1e-15));
}

TEST_CASE("thread placement: the side of a shaft is an outer cylinder, the wall of a hole an inner one") {
    const auto outer = cylinders(shaft(10, 20));
    REQUIRE(outer.size() == 1);
    const auto c = th::cylinderFace(outer.front());
    REQUIRE(c);
    CHECK_FALSE(c->internal);
    CHECK(c->radius == doctest::Approx(5));
    CHECK(c->length == doctest::Approx(20));
    CHECK(c->start.Z() == doctest::Approx(0).epsilon(1e-12));
    CHECK(c->direction.Z() == doctest::Approx(1));

    const auto inner = cylinders(plateWithHole(8.5, 15));
    REQUIRE(inner.size() == 1);
    const auto h = th::cylinderFace(inner.front());
    REQUIRE(h);
    CHECK(h->internal);
    CHECK(h->radius == doctest::Approx(4.25));
    CHECK(h->length == doctest::Approx(15));

    CHECK_FALSE(th::cylinderFace(firstPlane(shaft(10, 20))));
}

TEST_CASE("thread placement: M3, M10 and M24 over a whole shaft, the diameters of the basic profile") {
    const struct {
        double d, pitch, height;
    } sizes[] = {{3, 0.5, 6}, {10, 1.5, 15}, {24, 3, 39}};
    for (const auto& s : sizes) {
        CAPTURE(s.d);
        th::ThreadInput in = input(s.pitch);
        in.diameter = s.d;
        const auto out = th::placeThread(cylinders(shaft(s.d, s.height)).front(), in);
        REQUIRE(out.geometry);
        const protocol::ThreadGeometry& g = *out.geometry;
        CHECK(g.faceDiameter == doctest::Approx(s.d));
        CHECK(g.majorDiameter == doctest::Approx(s.d));
        CHECK(g.minorDiameter == doctest::Approx(minorOf(s.d, s.pitch)).epsilon(1e-12));
        CHECK(g.length == doctest::Approx(s.height));
        CHECK(along(g.origin, 2) == doctest::Approx(0).epsilon(1e-12));
        CHECK(along(g.direction, 2) == doctest::Approx(1));
        CHECK(g.pitch == s.pitch);
        CHECK_FALSE(g.internal);
        CHECK_FALSE(g.clipped.has_value());
        CHECK(g.face.body == "b1");
        CHECK(g.face.face == "f2:side:c1");
    }
}

TEST_CASE("thread placement: M10 inner in a tap-drill hole of 8.5 mm, with and without the stored diameter") {
    const TopoDS_Face wall = cylinders(plateWithHole(8.5, 15)).front();
    th::ThreadInput in = input(1.5, true);
    in.diameter = 10.0;
    const auto stored = th::placeThread(wall, in);
    REQUIRE(stored.geometry);
    CHECK(stored.geometry->internal);
    CHECK(stored.geometry->faceDiameter == doctest::Approx(8.5));
    CHECK(stored.geometry->majorDiameter == doctest::Approx(10));
    CHECK(stored.geometry->minorDiameter == doctest::Approx(8.376202).epsilon(1e-6));
    // Without a size the face counts as the minor diameter of the thread.
    in.diameter.reset();
    const auto derived = th::placeThread(wall, in);
    REQUIRE(derived.geometry);
    CHECK(derived.geometry->minorDiameter == doctest::Approx(8.5));
    CHECK(derived.geometry->majorDiameter == doctest::Approx(8.5 + 5.0 * std::sqrt(3.0) / 8.0 * 1.5));
}

TEST_CASE("thread placement: length, offset, the other end, and a thread that is longer than the face") {
    const TopoDS_Face side = cylinders(shaft(10, 20)).front();
    th::ThreadInput in = input(1.5);
    in.full = false;
    in.length = 8;
    in.offset = 2;
    auto out = th::placeThread(side, in);
    REQUIRE(out.geometry);
    CHECK(along(out.geometry->origin, 2) == doctest::Approx(2));
    CHECK(along(out.geometry->direction, 2) == doctest::Approx(1));
    CHECK(out.geometry->length == doctest::Approx(8));
    CHECK_FALSE(out.geometry->clipped.has_value());

    in.reversed = true;
    out = th::placeThread(side, in);
    REQUIRE(out.geometry);
    CHECK(along(out.geometry->origin, 2) == doctest::Approx(18));
    CHECK(along(out.geometry->direction, 2) == doctest::Approx(-1));
    CHECK(out.geometry->length == doctest::Approx(8));

    // A face whose axis runs against the kernel's begins at the other end, with the same thread on it.
    in.against = true;
    out = th::placeThread(side, in);
    REQUIRE(out.geometry);
    CHECK(along(out.geometry->origin, 2) == doctest::Approx(2));
    CHECK(along(out.geometry->direction, 2) == doctest::Approx(1));
    in.reversed = false;
    out = th::placeThread(side, in);
    REQUIRE(out.geometry);
    CHECK(along(out.geometry->origin, 2) == doctest::Approx(18));
    CHECK(along(out.geometry->direction, 2) == doctest::Approx(-1));
    in.against = false;

    // 30 mm from 5 mm on a face of 20 mm: shortened to the 15 mm that are left.
    in.length = 30;
    in.offset = 5;
    out = th::placeThread(side, in);
    REQUIRE(out.geometry);
    CHECK(out.geometry->length == doctest::Approx(15));
    CHECK(out.geometry->clipped == true);

    // A full thread ignores length and offset.
    in.full = true;
    out = th::placeThread(side, in);
    REQUIRE(out.geometry);
    CHECK(out.geometry->length == doctest::Approx(20));
    CHECK(along(out.geometry->origin, 2) == doctest::Approx(0).epsilon(1e-12));
}

TEST_CASE("thread placement: thread_not_cylinder for a plane, the wrong side and an offset that leaves nothing") {
    const TopoDS_Shape solid = shaft(10, 20);
    auto out = th::placeThread(firstPlane(solid), input(1.5));
    REQUIRE(out.problem);
    CHECK_FALSE(out.geometry);
    CHECK(out.problem->code == "thread_not_cylinder");
    CHECK(out.problem->refs == std::vector<std::string>{"b1", "f2:side:c1"});
    REQUIRE(out.problem->reference);
    CHECK(out.problem->reference->field == "face");
    CHECK(out.problem->reference->step == "f9");
    CHECK(out.problem->message.find("not cylindrical") != std::string::npos);

    // Stored as an inner thread, but the face is the outside of a shaft (and the other way round).
    out = th::placeThread(cylinders(solid).front(), input(1.5, true));
    REQUIRE(out.problem);
    CHECK(out.problem->code == "thread_not_cylinder");
    REQUIRE(out.problem->values);
    CHECK(out.problem->values->at("internal") == 0.0);
    out = th::placeThread(cylinders(plateWithHole(8.5, 15)).front(), input(1.5, false));
    REQUIRE(out.problem);
    CHECK(out.problem->values->at("internal") == 1.0);

    th::ThreadInput in = input(1.5);
    in.full = false;
    in.length = 5;
    in.offset = 20;
    out = th::placeThread(cylinders(solid).front(), in);
    REQUIRE(out.problem);
    CHECK(out.problem->code == "thread_not_cylinder");
    CHECK(out.problem->values->at("faceLength") == doctest::Approx(20));
    CHECK(out.problem->values->at("offset") == 20.0);
}

TEST_CASE("thread placement: a cancel after the kernel read the face throws, it never answers") {
    th::ThreadInput in = input(1.5);
    in.cancelled = [] { return true; };
    try {
        (void)th::placeThread(cylinders(shaft(10, 20)).front(), in);
        FAIL("a cancelled placement returned");
    } catch (const EngineError& e) {
        CHECK(std::string(e.code()) == "cancelled");
    }
}

// ------------------------------------------------------------------------------------------------ the step in a rebuild

TEST_CASE("thread step: a cosmetic outer thread on a bolt is recorded; the body stays byte for byte as it was") {
    Client c;
    const Reply plain = c.sync(boltDocument(5, 20));
    REQUIRE(plain.header["outcome"] == "ok");
    Client c2;
    const Reply threaded = c2.sync(boltDocument(5, 20, Json::array({threadStep("f3", "f2:side:c1", 1.5, false, {{"diameter", mm(10)}})})));
    INFO(threaded.header.dump());
    REQUIRE(threaded.header["outcome"] == "ok");
    CHECK(stateOf(threaded, "f3") == "ok");
    CHECK_FALSE(stepResult(threaded, "f3").contains("problem"));
    // Nothing of the body changes: its step, its mesh key, its mesh.
    CHECK(bodyResult(threaded, "b1")["featureId"] == "f2");
    CHECK(meshKeyOf(threaded, "b1") == meshKeyOf(plain, "b1"));
    CHECK(volumeOf(threaded, "b1") == volumeOf(plain, "b1"));
    CHECK(threaded.payload == plain.payload);
    // The same again comes from the cache.
    const Reply again = c2.sync(boltDocument(5, 20, Json::array({threadStep("f3", "f2:side:c1", 1.5, false, {{"diameter", mm(10)}})})));
    CHECK(stepResult(again, "f3").value("cached", false));
}

TEST_CASE("thread step: an inner thread in the wall of a hole, partial and from the other end") {
    Client c;
    const Json partial = threadStep("f3", "f2:side:c1", 1.5, true, {{"full", false}, {"length", mm(6)}, {"offset", mm(1)}, {"reversed", true}, {"diameter", mm(10)}});
    const Reply r = c.sync(plateDocument(4.25, Json::array({partial})));
    INFO(r.header.dump());
    CHECK(stateOf(r, "f3") == "ok");
    // The same face stored as an outer thread is refused by name, with the field to choose again.
    const Reply wrong = c.sync(plateDocument(4.25, Json::array({threadStep("f3", "f2:side:c1", 1.5, false)})));
    CHECK(problemOf(wrong, "f3") == "thread_not_cylinder");
    const Json& p = stepResult(wrong, "f3")["problem"];
    CHECK(p["refs"] == Json::array({"b1", "f2:side:c1"}));
    CHECK(p["values"]["internal"] == 1.0);
    CHECK(p["reference"]["field"] == "face");
    // A thread longer than the hole is shortened to it and still works.
    const Reply longer = c.sync(plateDocument(4.25, Json::array({threadStep("f3", "f2:side:c1", 1.5, true, {{"full", false}, {"length", mm(25)}})})));
    CHECK(stateOf(longer, "f3") == "ok");
    // An offset as long as the hole leaves nothing.
    const Reply beyond = c.sync(plateDocument(4.25, Json::array({threadStep("f3", "f2:side:c1", 1.5, true, {{"full", false}, {"length", mm(5)}, {"offset", mm(10)}})})));
    CHECK(problemOf(beyond, "f3") == "thread_not_cylinder");
    CHECK(stepResult(beyond, "f3")["problem"]["values"]["faceLength"].get<double>() == doctest::Approx(10));
}

TEST_CASE("thread step: a planar face is no place for a thread, cosmetic or modelled") {
    Client c;
    const Reply flat = c.sync(boltDocument(5, 20, Json::array({threadStep("f3", "f2:end", 1.5, false)})));
    CHECK(problemOf(flat, "f3") == "thread_not_cylinder");
    CHECK(stateOf(flat, "f3") == "error");
    const Reply modelled = c.sync(boltDocument(5, 20, Json::array({threadStep("f3", "f2:end", 1.5, false, {{"modelled", true}})})));
    CHECK(problemOf(modelled, "f3") == "thread_not_cylinder");
    // The body is there either way.
    CHECK(hasBody(modelled, "b1"));
}

TEST_CASE("thread step: structural errors are refused with the path") {
    Client c;
    const auto refused = [&](Json extra, const std::string& text) {
        INFO(text);
        const Reply r = c.sync(boltDocument(5, 20, Json::array({threadStep("f3", "f2:side:c1", 1.5, false, std::move(extra))})));
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
    };
    refused({{"pitch", mm(0)}}, "document.timeline[2].pitch.value (f3) is 0.000000 mm; a pitch must be greater than 0.");
    refused({{"size", ""}}, "document.timeline[2].size (f3) is empty");
    refused({{"standard", ""}}, "document.timeline[2].standard (f3) is empty");
    refused({{"length", mm(5)}}, "document.timeline[2].length (f3) is given, but the thread runs over the whole face");
    refused({{"offset", mm(1)}}, "document.timeline[2].offset (f3) is given");
    refused({{"reversed", true}}, "document.timeline[2].reversed (f3) is given");
    refused({{"full", false}}, "document.timeline[2].length (f3) is missing");
    refused({{"full", false}, {"length", mm(-2)}}, "a length must be greater than 0");
    refused({{"full", false}, {"length", mm(5)}, {"offset", mm(-1)}}, "an offset must be 0 or more");
    refused({{"diameter", mm(0)}}, "a diameter must be greater than 0");
    refused({{"face", {{"body", "b7"}, {"face", "f2:side:c1"}}}}, "names the body \"b7\", which no earlier step of the timeline creates");
    refused({{"pitch", Json{{"value", 1.5}, {"unit", "deg"}}}}, "document.timeline[2].pitch (f3)");
}

TEST_CASE("thread step: a step after the thread that stands on the bolt is built as without it") {
    Client c;
    const Json steps = Json::array({threadStep("f3", "f2:side:c1", 1.5, false), faceExtrude("f4", "b1", "f2:end", 5)});
    const Reply r = c.sync(boltDocument(5, 20, steps));
    INFO(r.header.dump());
    CHECK(stateOf(r, "f3") == "ok");
    CHECK(stateOf(r, "f4") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(std::acos(-1.0) * 25.0 * 25.0).epsilon(1e-6));
}
