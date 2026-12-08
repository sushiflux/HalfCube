// GeomRef (features/geom_ref.hpp) through a whole rebuild: test kinds replace three stubs and publish what they resolved as
// StepStatus.datum, so every kind of reference is checked as the real kinds read it:
//   revolve            resolves its axis (an axis),
//   constructionPlane  resolves the plane of an offset definition (a plane) and publishes the offset plane as
//                      ConstructionStepData, so later references and sketches on it (ConstructionPlaneRef) read it,
//   hole               resolves its first point (a point).
#include "features/construction_data.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

const features::FeatureKind& builtin(const char* type) { return *features::builtinRegistry().find(type); }

features::StepOutcome failedWith(protocol::Problem p) {
    features::StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(p);
    return out;
}

features::StepOutcome withDatum(features::DatumKind kind, const gp_Pnt& o, const gp_Dir* d) {
    auto data = std::make_shared<features::ConstructionStepData>();
    data->kind = kind;
    data->origin = {o.X(), o.Y(), o.Z()};
    if (d) data->direction = {d->X(), d->Y(), d->Z()};
    features::StepOutcome out;
    out.status.state = "ok";
    out.status.datum = features::toProtocol(*data);
    out.data = std::move(data);
    return out;
}

// The checks and needs of the stub, the key from what the reference resolves to (equal text = equal geometry).
template <class Self>
class Resolving : public features::FeatureKind {
public:
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string& path) const override { builtin(type()).check(f, scan, path); }
    std::vector<std::string> needs(const protocol::Feature& f, const features::StepContext& ctx) const override { return builtin(type()).needs(f, ctx); }
    features::StepKey key(const protocol::Feature& f, const features::StepContext& ctx) const override {
        features::StepKey k;
        k.text = std::string("test ") + type() + "\n" + protocol::toJsonValue(f).dump() + "\n" + static_cast<const Self*>(this)->resolve(f, ctx).key;
        return k;
    }
};

class TestRevolve final : public Resolving<TestRevolve> {
public:
    const char* type() const override { return "revolve"; }
    features::ResolvedGeom resolve(const protocol::Feature& feature, const features::StepContext& ctx) const {
        const auto& f = features::as<protocol::RevolveFeature>(feature);
        return features::resolveGeom(f.axis, features::GeomWant::Axis, ctx, {"Revolution " + f.id, f.id, "axis"});
    }
    features::StepOutcome build(const protocol::Feature& f, const features::StepContext& ctx, const features::Resolved*) const override {
        features::ResolvedGeom r = resolve(f, ctx);
        if (r.problem) return failedWith(std::move(*r.problem));
        const gp_Dir d = r.axis->Direction();
        return withDatum(features::DatumKind::Axis, r.axis->Location(), &d);
    }
};

class TestPlane final : public Resolving<TestPlane> {
public:
    const char* type() const override { return "constructionPlane"; }
    bool buildsBodies() const override { return false; }
    features::ResolvedGeom resolve(const protocol::Feature& feature, const features::StepContext& ctx) const {
        const auto& f = features::as<protocol::ConstructionPlaneFeature>(feature);
        const auto& d = std::get<protocol::PlaneOffsetDefinition>(f.definition);
        return features::resolveGeom(d.plane, features::GeomWant::Plane, ctx, {"Construction plane " + f.id, f.id, "definition.plane"});
    }
    features::StepOutcome build(const protocol::Feature& feature, const features::StepContext& ctx, const features::Resolved*) const override {
        features::ResolvedGeom r = resolve(feature, ctx);
        if (r.problem) return failedWith(std::move(*r.problem));
        const auto& f = features::as<protocol::ConstructionPlaneFeature>(feature);
        const double distance = std::get<protocol::PlaneOffsetDefinition>(f.definition).distance.value;
        const gp_Dir n = r.plane->Axis().Direction();
        const gp_Pnt o = r.plane->Location().Translated(gp_Vec(n) * distance);
        return withDatum(features::DatumKind::Plane, o, &n);
    }
};

class TestHole final : public Resolving<TestHole> {
public:
    const char* type() const override { return "hole"; }
    features::ResolvedGeom resolve(const protocol::Feature& feature, const features::StepContext& ctx) const {
        const auto& f = features::as<protocol::HoleFeature>(feature);
        const auto& at = std::get<protocol::HoleAtPoints>(f.placement);
        return features::resolveGeom(at.points.front(), features::GeomWant::Point, ctx, {"Hole " + f.id, f.id, "placement.points[0]"});
    }
    features::StepOutcome build(const protocol::Feature& f, const features::StepContext& ctx, const features::Resolved*) const override {
        features::ResolvedGeom r = resolve(f, ctx);
        if (r.problem) return failedWith(std::move(*r.problem));
        return withDatum(features::DatumKind::Point, *r.point, nullptr);
    }
};

// A step that always fails (kernel_failed), so the tests of what uses a failed construction axis or coordinate system do not depend on
// whether the real kind is built yet.
class Failing final : public features::FeatureKind {
public:
    explicit Failing(const char* type) : type_(type) {}
    const char* type() const override { return type_; }
    bool buildsBodies() const override { return false; }
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string& path) const override { builtin(type()).check(f, scan, path); }
    std::vector<std::string> needs(const protocol::Feature& f, const features::StepContext& ctx) const override { return builtin(type()).needs(f, ctx); }
    features::StepKey key(const protocol::Feature& f, const features::StepContext&) const override {
        features::StepKey k;
        k.text = "test failing step\n" + protocol::toJsonValue(f).dump();
        return k;
    }
    features::StepOutcome build(const protocol::Feature& f, const features::StepContext&, const features::Resolved*) const override {
        const std::string id = features::idOf(f);
        return failedWith(features::makeProblem(protocol::problem::kKernelFailed, "The step " + id + " always fails in this test.", {id}));
    }

private:
    const char* type_;
};

struct Fixture {
    TestRevolve revolve;
    TestPlane plane;
    TestHole hole;
    Failing axis{"constructionAxis"};
    Failing coordinateSystem{"coordinateSystem"};
    ReplacedRegistry kinds{&revolve, &plane, &hole, &axis, &coordinateSystem};
    model::Model m{kinds.registry()};
    std::int64_t revision = 0;
    Reply sync(const Json& doc) { return syncModel(m, doc, ++revision); }
};

// ---------------------------------------------------------------------------------------------- references as JSON

Json originPlane(const char* p) { return {{"kind", "originPlane"}, {"plane", p}}; }
Json originAxis(const char* a) { return {{"kind", "originAxis"}, {"axis", a}}; }
Json originPoint() { return {{"kind", "originPoint"}}; }
Json construction(const char* step) { return {{"kind", "construction"}, {"step", step}}; }
Json face(const char* b, const char* f) { return {{"kind", "bodyFace"}, {"face", {{"body", b}, {"face", f}}}}; }
Json edge(const char* b, const char* e) { return {{"kind", "bodyEdge"}, {"edge", {{"body", b}, {"edge", e}}}}; }
Json vertex(const char* b, const char* v) { return {{"kind", "bodyVertex"}, {"vertex", {{"body", b}, {"vertex", v}}}}; }
Json sketchCurve(const char* s, const char* c) { return {{"kind", "sketchCurve"}, {"sketch", s}, {"curve", c}}; }
Json sketchPoint(const char* s, const char* p) { return {{"kind", "sketchPoint"}, {"sketch", s}, {"point", p}}; }
Json csPart(const char* step, const char* part) { return {{"kind", "coordinateSystem"}, {"step", step}, {"part", part}}; }

// ---------------------------------------------------------------------------------------------- steps

Json revolveStep(const std::string& id, const Json& axis) {
    return {{"id", id},
            {"type", "revolve"},
            {"name", id},
            {"component", "root"},
            {"profiles", Json::array({{{"sketch", "f1"}, {"region", "l1,l2,l3,l4"}}})},
            {"axis", axis},
            {"extent", "full"},
            {"angle", {{"value", 360.0}, {"unit", "deg"}}},
            {"operation", "join"},
            {"body", "b1"}};
}

Json planeStep(const std::string& id, const Json& plane, double distance) {
    return {{"id", id},
            {"type", "constructionPlane"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"definition", {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}}}};
}

Json holeStep(const std::string& id, const Json& point) {
    return {{"id", id},
            {"type", "hole"},
            {"name", id},
            {"component", "root"},
            {"placement", {{"kind", "points"}, {"points", Json::array({point})}}},
            {"holeType", "simple"},
            {"diameter", mm(5.0)},
            {"throughAll", true},
            {"body", "b1"}};
}

// A sweep whose path is the given reference (only its structural check runs in these tests: the path must be a curve).
Json curveStep(const std::string& id, const Json& path) {
    return {{"id", id},
            {"type", "sweep"},
            {"name", id},
            {"component", "root"},
            {"profiles", Json::array({{{"sketch", "f1"}, {"region", "l1,l2,l3,l4"}}})},
            {"path", Json::array({path})},
            {"orientation", "frenet"},
            {"operation", "join"},
            {"body", "b1"}};
}

// A sphere or torus primitive on the xy plane with its centre at (cx, cy, 0), as a new body.
Json roundStep(const std::string& id, const char* type, double cx, double cy, const std::string& body) {
    Json s{{"id", id},
           {"type", type},
           {"name", id},
           {"component", "root"},
           {"plane", originPlane("xy")},
           {"center", {{"x", cx}, {"y", cy}}},
           {"operation", "newBody"},
           {"body", body}};
    if (std::string(type) == "sphere") s["diameter"] = mm(12.0);
    else {
        s["majorDiameter"] = mm(30.0);
        s["minorDiameter"] = mm(8.0);
    }
    return s;
}

// A coordinate system from the origin and the x and z axes (its step always fails in these tests; what reads one that worked is in
// coordinate_system_parts_test.cpp).
Json coordinateSystemStep(const std::string& id) {
    return {{"id", id},
            {"type", "coordinateSystem"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"definition", {{"kind", "axes"}, {"origin", originPoint()}, {"xAxis", originAxis("x")}, {"second", "z"}, {"secondAxis", originAxis("z")}}}};
}

// b1 (box 60 x 40 x 10 from the origin, f1/f2), a disc sketch f3 (circle c1 radius 5 at 100, 20) extruded into b2 by f4,
// then the given steps.
Json withDisc(const Json& steps) {
    Json all = Json::array({sketchStep("f3", disc("1", 100, 20, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2")});
    for (const auto& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f4")}));
}

// ---------------------------------------------------------------------------------------------- reading the datum

struct Datum {
    gp_Pnt origin;
    gp_Dir direction;
};

Datum datumOf(const Reply& r, std::string_view step) {
    const Json& s = stepResult(r, step);
    INFO("step " << step << ": " << s.dump());
    REQUIRE(s["state"] == "ok");
    REQUIRE(s.contains("datum"));
    const Json& d = s["datum"];
    Datum out;
    out.origin = gp_Pnt(d["origin"]["x"].get<double>(), d["origin"]["y"].get<double>(), d["origin"]["z"].get<double>());
    if (d.contains("direction")) out.direction = gp_Dir(d["direction"]["x"].get<double>(), d["direction"]["y"].get<double>(), d["direction"]["z"].get<double>());
    return out;
}

void checkPoint(const gp_Pnt& p, double x, double y, double z) {
    CHECK(p.X() == doctest::Approx(x));
    CHECK(p.Y() == doctest::Approx(y));
    CHECK(p.Z() == doctest::Approx(z));
}

// Parallel (either way) for axes, exactly for plane normals.
void checkLine(const gp_Dir& d, double x, double y, double z) { CHECK(std::abs(d.Dot(gp_Dir(x, y, z))) == doctest::Approx(1.0)); }
void checkDir(const gp_Dir& d, double x, double y, double z) { CHECK(d.Dot(gp_Dir(x, y, z)) == doctest::Approx(1.0)); }

} // namespace

TEST_CASE("geom ref: the origin as a plane, an axis and a point") {
    Fixture t;
    const Reply r = t.sync(boxDocument(Json::array({revolveStep("f3", originAxis("x")), revolveStep("f4", originAxis("y")), revolveStep("f5", originAxis("z")),
                                                    planeStep("f6", originPlane("xy"), 5), planeStep("f7", originPlane("xz"), 0),
                                                    planeStep("f8", originPlane("yz"), 0), holeStep("f9", originPoint())})));
    CHECK(r.header["outcome"] == "ok");
    checkLine(datumOf(r, "f3").direction, 1, 0, 0);
    checkLine(datumOf(r, "f4").direction, 0, 1, 0);
    checkLine(datumOf(r, "f5").direction, 0, 0, 1);
    checkPoint(datumOf(r, "f6").origin, 0, 0, 5);
    checkDir(datumOf(r, "f6").direction, 0, 0, 1);
    checkDir(datumOf(r, "f7").direction, 0, -1, 0);  // the normals of the sketch frames (model::frameOf)
    checkDir(datumOf(r, "f8").direction, 1, 0, 0);
    checkPoint(datumOf(r, "f9").origin, 0, 0, 0);
}

TEST_CASE("geom ref: construction steps chain, and a sketch on a construction plane lies on it") {
    Fixture t;
    // f3: xy moved up 5; f4: f3 moved up 2; f5 a sketch on f4, extruded 10 into b2 by f6.
    Json construction4 = planeStep("f4", construction("f3"), 2);
    Json sketch{{"id", "f5"},     {"type", "sketch"},   {"name", "f5"},
                {"component", "root"}, {"visible", true}, {"plane", {{"kind", "construction"}, {"step", "f4"}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}}},
                {"sketch", suffixed(rectangle(20, 10), "a")}};
    const Json doc = boxDocument(Json::array({planeStep("f3", originPlane("xy"), 5), construction4, sketch,
                                              profileExtrude("f6", "f5", "l1a,l2a,l3a,l4a", 10, "newBody", "b2")}),
                                 Json::array({body("b2", "f6")}));
    const Reply r = t.sync(doc);
    CHECK(r.header["outcome"] == "ok");
    checkPoint(datumOf(r, "f4").origin, 0, 0, 7);
    CHECK(stateOf(r, "f5") == "ok");
    const Json& frame = stepResult(r, "f5")["frame"];
    CHECK(frame["origin"]["z"].get<double>() == doctest::Approx(7.0));
    CHECK(frame["normal"]["z"].get<double>() == doctest::Approx(1.0));
    CHECK(frame["v"]["y"].get<double>() == doctest::Approx(1.0));  // up
    const Json& box = bodyResult(r, "b2")["bbox"];
    CHECK(box["min"]["z"].get<double>() == doctest::Approx(7.0));
    CHECK(box["max"]["z"].get<double>() == doctest::Approx(17.0));
    CHECK(volumeOf(r, "b2") == doctest::Approx(2000.0).epsilon(1e-9));

    // Moving the first plane moves everything on it; the cache sees the change.
    Json higher = doc;
    stepOf(higher, "f3")["definition"]["distance"] = mm(15.0);
    const Reply moved = t.sync(higher);
    CHECK(bodyResult(moved, "b2")["bbox"]["min"]["z"].get<double>() == doctest::Approx(17.0));

    // A construction plane that is not built yet (the stub of constructionAxis cannot be one; a failed plane is): the sketch
    // on it fails with upstream_failed naming the plane, and so does its extrusion.
    Json failing = doc;
    stepOf(failing, "f3")["definition"]["plane"] = face("b1", "f2:side:l9");
    const Reply broken = t.sync(failing);
    CHECK(stateOf(broken, "f3") == "error");
    CHECK(problemOf(broken, "f4") == "upstream_failed");
    CHECK(problemOf(broken, "f5") == "upstream_failed");
    CHECK(stepResult(broken, "f5")["problem"]["refs"] == Json::array({"f4"}));
    CHECK(problemOf(broken, "f6") == "upstream_failed");
}

TEST_CASE("geom ref: body faces as planes and axes") {
    Fixture t;
    const Reply r = t.sync(withDisc(Json::array({planeStep("f5", face("b1", "f2:end"), 0), planeStep("f6", face("b1", "f2:side:l1"), 0),
                                                  revolveStep("f7", face("b2", "f4:side:c1")), revolveStep("f8", face("b1", "f2:end"))})));
    checkPoint(gp_Pnt(0, 0, datumOf(r, "f5").origin.Z()), 0, 0, 10);
    checkDir(datumOf(r, "f5").direction, 0, 0, 1);  // out of the material
    CHECK(datumOf(r, "f6").origin.Y() == doctest::Approx(0.0));
    checkDir(datumOf(r, "f6").direction, 0, -1, 0);
    // The axis of a cylindrical face.
    const Datum cyl = datumOf(r, "f7");
    checkLine(cyl.direction, 0, 0, 1);
    CHECK(cyl.origin.X() == doctest::Approx(100.0));
    CHECK(cyl.origin.Y() == doctest::Approx(20.0));
    // A planar face is no axis: reference_unsuitable naming the field.
    CHECK(problemOf(r, "f8") == "reference_unsuitable");
    CHECK(stepResult(r, "f8")["problem"]["reference"]["field"] == "axis");
    CHECK(stepResult(r, "f8")["problem"]["reference"]["name"] == "f2:end");
}

TEST_CASE("geom ref: body edges as axes and points, vertices as points") {
    Fixture t;
    const Reply r = t.sync(withDisc(Json::array({revolveStep("f5", edge("b1", "f2:lateral:p2")), holeStep("f6", edge("b2", "f4:end:c1")),
                                                  holeStep("f7", vertex("b1", "f2:end:p3")), revolveStep("f8", edge("b2", "f4:end:c1")),
                                                  holeStep("f9", edge("b1", "f2:lateral:p2"))})));
    const Datum straight = datumOf(r, "f5");
    checkLine(straight.direction, 0, 0, 1);
    CHECK(straight.origin.X() == doctest::Approx(60.0));
    CHECK(straight.origin.Y() == doctest::Approx(0.0));
    checkPoint(datumOf(r, "f6").origin, 100, 20, 10);  // the centre of a circular edge
    checkPoint(datumOf(r, "f7").origin, 60, 40, 10);
    // A circle is no axis, a straight edge no point.
    CHECK(problemOf(r, "f8") == "reference_unsuitable");
    CHECK(problemOf(r, "f9") == "reference_unsuitable");
    CHECK(stepResult(r, "f9")["problem"]["reference"]["field"] == "placement.points[0]");
}

TEST_CASE("geom ref: sketch curves and points at their solved place") {
    Fixture t;
    const Reply r = t.sync(withDisc(Json::array({revolveStep("f5", sketchCurve("f1", "l1")), holeStep("f6", sketchCurve("f3", "c1")),
                                                  holeStep("f7", sketchPoint("f1", "p3"))})));
    const Datum line = datumOf(r, "f5");
    checkLine(line.direction, 1, 0, 0);
    CHECK(line.origin.Y() == doctest::Approx(0.0));
    CHECK(line.origin.Z() == doctest::Approx(0.0));
    checkPoint(datumOf(r, "f6").origin, 100, 20, 0);
    checkPoint(datumOf(r, "f7").origin, 60, 40, 0);
}

TEST_CASE("geom ref: a part that is gone is reference_lost, never another one; a part of a failed step is upstream_failed") {
    Fixture t;
    const Reply r = t.sync(withDisc(Json::array({revolveStep("f5", face("b2", "f4:side:c9")), holeStep("f6", vertex("b1", "f2:end:p9"))})));
    checkLost(r, "f5", "axis");
    checkLost(r, "f6", "placement.points[0]");

    // The disc's extrusion fails (its sketch region is gone): references to its faces name that step.
    Json doc = withDisc(Json::array({revolveStep("f5", face("b2", "f4:side:c1"))}));
    stepOf(doc, "f4")["profile"]["region"] = "c7";
    const Reply failed = t.sync(doc);
    CHECK(stateOf(failed, "f4") == "error");
    CHECK(problemOf(failed, "f5") == "upstream_failed");
    CHECK(stepResult(failed, "f5")["problem"]["refs"] == Json::array({"f4"}));

    // A construction step that failed: the test's constructionAxis (FailingAxis) always does.
    Json axis{{"id", "f5"},
              {"type", "constructionAxis"},
              {"name", "f5"},
              {"component", "root"},
              {"visible", true},
              {"definition", {{"kind", "twoPoints"}, {"point1", originPoint()}, {"point2", vertex("b1", "f2:end:p3")}}}};
    const Reply stub = t.sync(withDisc(Json::array({axis, revolveStep("f6", construction("f5"))})));
    CHECK(problemOf(stub, "f5") == "kernel_failed");
    CHECK(problemOf(stub, "f6") == "upstream_failed");
    CHECK(stepResult(stub, "f6")["problem"]["refs"] == Json::array({"f5"}));
}

TEST_CASE("geom ref: references that can never be what the field needs are refused with the path") {
    Fixture t;
    const auto refused = [&](const Json& doc, const std::string& text) {
        INFO(text);
        Json msg{{"revision", ++t.revision}, {"document", doc}, {"purpose", "commit"}};
        protocol::ModelSyncCommand command;
        protocol::parse(msg, command);
        try {
            (void)t.m.sync(command, [] { return false; });
            FAIL("not refused");
        } catch (const EngineError& e) {
            CHECK(e.code() == "bad_document");
            CHECK(std::string(e.what()).find(text) != std::string::npos);
        }
    };
    refused(boxDocument(Json::array({revolveStep("f3", originPlane("xy"))})), "document.timeline[2].axis (f3) is an origin plane, which is never an axis");
    // A body face can be a point (the centre of a sphere or torus, geom ref test below), never a curve.
    refused(boxDocument(Json::array({curveStep("f3", face("b1", "f2:end"))})), "is a body face, which is never a curve");
    refused(boxDocument(Json::array({planeStep("f3", vertex("b1", "f2:end:p1"), 0)})), "is a body vertex, which is never a plane");
    refused(withDisc(Json::array({revolveStep("f5", sketchCurve("f3", "c1"))})), "which is no line of sketch f3; only a line is an axis");
    refused(boxDocument(Json::array({holeStep("f3", sketchCurve("f1", "l1"))})), "which is no circle, arc, ellipse or ellipse arc of sketch f1");
    refused(boxDocument(Json::array({holeStep("f3", sketchPoint("f1", "p9"))})), "which is no point of sketch f1");
    refused(boxDocument(Json::array({revolveStep("f3", sketchCurve("f9", "l1"))})), "refers to \"f9\", which is no sketch earlier in the timeline");
    // A construction reference to a step of the wrong kind or a later one.
    refused(boxDocument(Json::array({revolveStep("f3", construction("f2"))})), "which is no constructionAxis step earlier in the timeline");
    refused(boxDocument(Json::array({revolveStep("f3", construction("f4")), planeStep("f4", originPlane("xy"), 0)})),
            "which is no constructionAxis step earlier in the timeline");
    // A body part of a body that does not exist yet.
    refused(boxDocument(Json::array({revolveStep("f3", edge("b2", "f4:lateral:p1")), profileExtrude("f4", "f1", "l1,l2,l3,l4", 10, "newBody", "b2")}),
                        Json::array({body("b2", "f4")})),
            "names the body \"b2\", which no earlier step of the timeline creates");
}

TEST_CASE("geom ref: a sphere or torus face as a point is its centre; any other face is reference_unsuitable") {
    Fixture t;
    const Json doc = boxDocument(Json::array({roundStep("f3", "sphere", 100, 0, "b3"), roundStep("f4", "torus", -100, 20, "b4"),
                                              holeStep("f5", face("b3", "f3:sphere")), holeStep("f6", face("b4", "f4:torus")), holeStep("f7", face("b1", "f2:end"))}),
                                 Json::array({body("b3", "f3"), body("b4", "f4")}));
    const Reply r = t.sync(doc);
    checkPoint(datumOf(r, "f5").origin, 100, 0, 0);
    checkPoint(datumOf(r, "f6").origin, -100, 20, 0);
    CHECK(problemOf(r, "f7") == "reference_unsuitable");
    CHECK(stepResult(r, "f7")["problem"]["reference"]["field"] == "placement.points[0]");
    CHECK(stepResult(r, "f7")["problem"]["reference"]["name"] == "f2:end");
    CHECK(stepResult(r, "f7")["problem"]["message"].get<std::string>().find("is no sphere or torus, so it has no centre") != std::string::npos);
}

TEST_CASE("geom ref: parts of a coordinate system load, need their step, and fail with it") {
    Fixture t;
    // An axis, a point and a sketch plane of the coordinate system f3, which fails, so all three fail with it.
    Json sketch{{"id", "f6"},
                {"type", "sketch"},
                {"name", "f6"},
                {"component", "root"},
                {"visible", true},
                {"plane", {{"kind", "coordinateSystem"}, {"step", "f3"}, {"part", "xz"}}},
                {"sketch", suffixed(rectangle(), "a")}};
    const Json doc = boxDocument(Json::array({coordinateSystemStep("f3"), revolveStep("f4", csPart("f3", "x")), holeStep("f5", csPart("f3", "origin")), sketch}));
    const Reply r = t.sync(doc);
    CHECK(problemOf(r, "f3") == "kernel_failed");
    for (const char* id : {"f4", "f5", "f6"}) {
        INFO(id);
        CHECK(problemOf(r, id) == "upstream_failed");
        CHECK(stepResult(r, id)["problem"]["refs"] == Json::array({"f3"}));
    }
    // Suppressing the coordinate system suppresses what uses it (needs()).
    Json off = doc;
    stepOf(off, "f3")["suppressed"] = true;
    const Reply quiet = t.sync(off);
    for (const char* id : {"f4", "f5", "f6"}) CHECK(stateOf(quiet, id) == "suppressed");
}

TEST_CASE("geom ref: a part of a coordinate system that cannot serve the field, or no coordinate system, is refused with the path") {
    Fixture t;
    const auto refused = [&](const Json& doc, const std::string& text) {
        INFO(text);
        Json msg{{"revision", ++t.revision}, {"document", doc}, {"purpose", "commit"}};
        protocol::ModelSyncCommand command;
        protocol::parse(msg, command);
        try {
            (void)t.m.sync(command, [] { return false; });
            FAIL("not refused");
        } catch (const EngineError& e) {
            CHECK(e.code() == "bad_document");
            CHECK(std::string(e.what()).find(text) != std::string::npos);
        }
    };
    refused(boxDocument(Json::array({coordinateSystemStep("f3"), revolveStep("f4", csPart("f3", "xy"))})),
            "document.timeline[3].axis (f4) names the part xy of a coordinate system, which is a plane; this field needs an axis.");
    refused(boxDocument(Json::array({coordinateSystemStep("f3"), holeStep("f4", csPart("f3", "z"))})), "names the part z of a coordinate system, which is an axis");
    refused(boxDocument(Json::array({revolveStep("f3", csPart("f2", "x"))})), "refers to \"f2\", which is no coordinateSystem step earlier in the timeline");
    refused(boxDocument(Json::array({revolveStep("f3", csPart("f4", "x")), coordinateSystemStep("f4")})), "which is no coordinateSystem step earlier in the timeline");
    refused(boxDocument(Json::array({coordinateSystemStep("f3"), curveStep("f4", csPart("f3", "x"))})), "is a part of a coordinate system, which is never a curve");
}
