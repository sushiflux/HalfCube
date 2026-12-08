// The parts of a coordinate system (features/construction_data.hpp): its three planes as frames, each of its seven parts as a datum,
// and what later steps read from a coordinate system step that worked. The frames are checked against the table of the protocol
// (CoordinateSystemPlaneRef): xy has u X, v Y, normal Z; xz u X, v Z, normal -Y; yz u Y, v Z, normal X.
//
// Through the timeline a test kind stands in for the coordinateSystem step and publishes fixed axes, so this test holds whatever the
// built kind does with a definition; everything that reads the coordinate system (construction steps, a sketch, a cylinder) is the
// real kind.
#include "core/errors.hpp"
#include "features/construction_data.hpp"
#include "features/naming_fixture.hpp"
#include "model/model.hpp"

#include <gp_Ax3.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <memory>
#include <numbers>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using features::DatumKind;
using model::Vec3d;

namespace {

// Moved and tilted: origin (5, -6, 7), X (2, 1, -2) / 3, Y (-2, 2, -1) / 3, Z (1, 2, 2) / 3.
const Vec3d kO{5.0, -6.0, 7.0};
const Vec3d kX{2.0 / 3.0, 1.0 / 3.0, -2.0 / 3.0};
const Vec3d kY{-2.0 / 3.0, 2.0 / 3.0, -1.0 / 3.0};
const Vec3d kZ{1.0 / 3.0, 2.0 / 3.0, 2.0 / 3.0};
gp_Ax3 tilted() { return gp_Ax3(gp_Pnt(5, -6, 7), gp_Dir(1, 2, 2), gp_Dir(2, 1, -2)); }

void checkVec(const Vec3d& v, const Vec3d& expected) {
    CHECK(std::abs(v.x - expected.x) < 1e-12);
    CHECK(std::abs(v.y - expected.y) < 1e-12);
    CHECK(std::abs(v.z - expected.z) < 1e-12);
}

Vec3d vecOf(const Json& j) { return {j["x"].get<double>(), j["y"].get<double>(), j["z"].get<double>()}; }

Vec3d at(double x, double y, double z) { return kO + kX * x + kY * y + kZ * z; }

// The coordinate system step of these tests: checks and needs of the real kind, always the same axes.
class FixedCoordinateSystem final : public features::FeatureKind {
public:
    const char* type() const override { return features::kCoordinateSystemStepType; }
    bool buildsBodies() const override { return false; }
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string& path) const override { builtin().check(f, scan, path); }
    std::vector<std::string> needs(const protocol::Feature& f, const features::StepContext& ctx) const override { return builtin().needs(f, ctx); }
    features::StepKey key(const protocol::Feature& f, const features::StepContext&) const override {
        features::StepKey k;
        k.text = "test coordinate system\n" + protocol::toJsonValue(f).dump();
        return k;
    }
    features::StepOutcome build(const protocol::Feature&, const features::StepContext&, const features::Resolved*) const override {
        auto data = std::make_shared<features::CoordinateSystemStepData>();
        data->axes = tilted();
        features::StepOutcome out;
        out.status.state = "ok";
        out.status.frame = model::toProtocol(features::coordinateSystemFrame(data->axes, "xy"));
        out.data = std::move(data);
        return out;
    }

private:
    static const features::FeatureKind& builtin() { return *features::builtinRegistry().find(features::kCoordinateSystemStepType); }
};

struct Fixture {
    FixedCoordinateSystem coordinateSystem;
    ReplacedRegistry kinds{&coordinateSystem};
    model::Model m{kinds.registry()};
    std::int64_t revision = 0;
    Reply sync(const Json& doc) { return syncModel(m, doc, ++revision); }
};

Json part(const char* p) { return {{"kind", "coordinateSystem"}, {"step", "f1"}, {"part", p}}; }

Json coordinateSystemStep() {
    return {{"id", "f1"},
            {"type", "coordinateSystem"},
            {"name", "f1"},
            {"component", "root"},
            {"visible", true},
            {"definition",
             {{"kind", "axes"},
              {"origin", {{"kind", "originPoint"}}},
              {"xAxis", {{"kind", "originAxis"}, {"axis", "x"}}},
              {"second", "z"},
              {"secondAxis", {{"kind", "originAxis"}, {"axis", "z"}}}}}};
}

Json offsetPlane(const std::string& id, const char* p, double distance) {
    return {{"id", id},
            {"type", "constructionPlane"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"definition", {{"kind", "offset"}, {"plane", part(p)}, {"distance", mm(distance)}}}};
}

Json angledPlane(const std::string& id, const char* axis, const char* plane) {
    return {{"id", id},
            {"type", "constructionPlane"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"definition", {{"kind", "angle"}, {"axis", part(axis)}, {"plane", part(plane)}, {"angle", {{"value", 90.0}, {"unit", "deg"}}}}}};
}

// A sketch with the rectangle (0, 0) to (60, 40) on a plane of the coordinate system, extruded by 10 into a body.
Json sketchOn(const std::string& id, const char* plane, const std::string& suffix) {
    return {{"id", id}, {"type", "sketch"}, {"name", id}, {"component", "root"}, {"visible", true}, {"plane", part(plane)}, {"sketch", suffixed(rectangle(), suffix)}};
}

} // namespace

TEST_CASE("coordinate system parts: what each of the seven parts is; any other word is an internal error") {
    for (const char* p : {"xy", "xz", "yz"}) CHECK(features::coordinateSystemPartKind(p) == DatumKind::Plane);
    for (const char* p : {"x", "y", "z"}) CHECK(features::coordinateSystemPartKind(p) == DatumKind::Axis);
    CHECK(features::coordinateSystemPartKind("origin") == DatumKind::Point);
    for (const char* p : {"", "yx", "XY", "normal"}) CHECK_THROWS_AS(features::coordinateSystemPartKind(p), EngineError);
    // Only a plane has a frame.
    for (const char* p : {"x", "origin", "zx"}) CHECK_THROWS_AS(features::coordinateSystemFrame(tilted(), p), EngineError);
}

TEST_CASE("coordinate system frames: with the model's own axes they are the frames of the origin planes") {
    for (const char* p : {"xy", "xz", "yz"}) {
        INFO(p);
        protocol::OriginPlaneRef origin;
        origin.kind = "originPlane";
        origin.plane = p;
        const model::Frame expected = model::frameOf(origin);
        const model::Frame f = features::coordinateSystemFrame(gp_Ax3(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1), gp_Dir(1, 0, 0)), p);
        checkVec(f.origin, expected.origin);
        checkVec(f.u, expected.u);
        checkVec(f.v, expected.v);
        checkVec(f.normal, expected.normal);
    }
}

TEST_CASE("coordinate system frames: moved and tilted, the origin and the axes of the table, right-handed") {
    struct Row {
        const char* plane;
        Vec3d u, v, normal;
    };
    const Row rows[] = {{"xy", kX, kY, kZ}, {"xz", kX, kZ, kY * -1.0}, {"yz", kY, kZ, kX}};
    for (const Row& row : rows) {
        INFO(row.plane);
        const model::Frame f = features::coordinateSystemFrame(tilted(), row.plane);
        checkVec(f.origin, kO);
        checkVec(f.u, row.u);
        checkVec(f.v, row.v);
        checkVec(f.normal, row.normal);
        const gp_Dir n = gp_Dir(f.u.x, f.u.y, f.u.z).Crossed(gp_Dir(f.v.x, f.v.y, f.v.z));
        checkVec(f.normal, {n.X(), n.Y(), n.Z()});
        // The sketch point (10, -4) lies at the origin + 10 u - 4 v.
        checkVec(f.at(10.0, -4.0), kO + row.u * 10.0 + row.v * -4.0);
        // As a datum: the same plane.
        const features::ConstructionStepData d = features::coordinateSystemPart(tilted(), row.plane);
        CHECK(d.kind == DatumKind::Plane);
        checkVec(d.origin, kO);
        checkVec(d.direction, row.normal);
    }
}

TEST_CASE("coordinate system parts: the axes run through the origin along X, Y and Z; the origin is a point") {
    struct Row {
        const char* axis;
        Vec3d direction;
    };
    for (const Row& row : {Row{"x", kX}, Row{"y", kY}, Row{"z", kZ}}) {
        INFO(row.axis);
        const features::ConstructionStepData d = features::coordinateSystemPart(tilted(), row.axis);
        CHECK(d.kind == DatumKind::Axis);
        checkVec(d.origin, kO);
        checkVec(d.direction, row.direction);
    }
    const features::ConstructionStepData o = features::coordinateSystemPart(tilted(), "origin");
    CHECK(o.kind == DatumKind::Point);
    checkVec(o.origin, kO);
}

TEST_CASE("coordinate system through the timeline: construction steps read its planes, axes and origin") {
    Fixture t;
    const Json twoPoints{{"id", "f7"},
                         {"type", "constructionAxis"},
                         {"name", "f7"},
                         {"component", "root"},
                         {"visible", true},
                         {"definition", {{"kind", "twoPoints"}, {"point1", {{"kind", "originPoint"}}}, {"point2", part("origin")}}}};
    const Json doc = document(Json::array({coordinateSystemStep(), offsetPlane("f2", "xy", 3), offsetPlane("f3", "xz", 3), offsetPlane("f4", "yz", 3),
                                           angledPlane("f5", "x", "xy"), angledPlane("f6", "z", "xz"), twoPoints}),
                              Json::array());
    const Reply r = t.sync(doc);
    REQUIRE_MESSAGE(r.header["outcome"] == "ok", r.header["steps"].dump());
    const auto datum = [&](const char* id) { return stepResult(r, id)["datum"]; };
    // Planes: moved along their normals Z, -Y and X.
    checkVec(vecOf(datum("f2")["origin"]), at(0, 0, 3));
    checkVec(vecOf(datum("f2")["direction"]), kZ);
    checkVec(vecOf(datum("f3")["origin"]), at(0, -3, 0));
    checkVec(vecOf(datum("f3")["direction"]), kY * -1.0);
    checkVec(vecOf(datum("f4")["origin"]), at(3, 0, 0));
    checkVec(vecOf(datum("f4")["direction"]), kX);
    // Axes: Z turned by 90 degrees about X is -Y; -Y turned by 90 degrees about Z is X.
    checkVec(vecOf(datum("f5")["origin"]), kO);
    checkVec(vecOf(datum("f5")["direction"]), kY * -1.0);
    checkVec(vecOf(datum("f6")["direction"]), kX);
    // The origin as a point.
    const double length = std::sqrt(110.0);
    checkVec(vecOf(datum("f7")["direction"]), kO * (1.0 / length));
    CHECK(stepResult(t.sync(doc), "f2").value("cached", false));
}

TEST_CASE("coordinate system through the timeline: a sketch and a cylinder on its planes stand at its origin along its axes") {
    Fixture t;
    const Json cylinder{{"id", "f8"},
                        {"type", "cylinder"},
                        {"name", "f8"},
                        {"component", "root"},
                        {"plane", part("xz")},
                        {"center", {{"x", 4.0}, {"y", 2.0}}},
                        {"diameter", mm(6.0)},
                        {"height", mm(5.0)},
                        {"operation", "newBody"},
                        {"body", "b4"}};
    const Json axis{{"id", "f9"},
                    {"type", "constructionAxis"},
                    {"name", "f9"},
                    {"component", "root"},
                    {"visible", true},
                    {"definition", {{"kind", "faceAxis"}, {"face", {{"body", "b4"}, {"face", "f8:side"}}}}}};
    const Json doc = document(Json::array({coordinateSystemStep(), sketchOn("f2", "xy", "a"), profileExtrude("f3", "f2", "l1a,l2a,l3a,l4a", 10, "newBody", "b1"),
                                           sketchOn("f4", "xz", "b"), profileExtrude("f5", "f4", "l1b,l2b,l3b,l4b", 10, "newBody", "b2"), sketchOn("f6", "yz", "c"),
                                           profileExtrude("f7", "f6", "l1c,l2c,l3c,l4c", 10, "newBody", "b3"), cylinder, axis}),
                              Json::array({body("b1", "f3"), body("b2", "f5"), body("b3", "f7"), body("b4", "f8")}));
    const Reply r = t.sync(doc);
    REQUIRE_MESSAGE(r.header["outcome"] == "ok", r.header["steps"].dump());
    struct Row {
        const char *sketch, *extrude, *body, *suffix;
        Vec3d u, v, normal;
    };
    const Row rows[] = {{"f2", "f3", "b1", "a", kX, kY, kZ}, {"f4", "f5", "b2", "b", kX, kZ, kY * -1.0}, {"f6", "f7", "b3", "c", kY, kZ, kX}};
    for (const Row& row : rows) {
        INFO(row.sketch);
        const Json& frame = stepResult(r, row.sketch)["frame"];
        checkVec(vecOf(frame["origin"]), kO);
        checkVec(vecOf(frame["u"]), row.u);
        checkVec(vecOf(frame["v"]), row.v);
        checkVec(vecOf(frame["normal"]), row.normal);
        // The wall over the sketch line l2 (u = 60) faces along u, 60 mm from the origin; the top faces along the normal, 10 mm up.
        const auto distance = [&](const FacePlane& p) {
            return gp_Vec(gp_Pnt(kO.x, kO.y, kO.z), p.point).Dot(gp_Vec(p.normal));
        };
        const FacePlane wall = facePlaneOf(r, row.body, std::string(row.extrude) + ":side:l2" + row.suffix);
        checkVec({wall.normal.X(), wall.normal.Y(), wall.normal.Z()}, row.u);
        CHECK(distance(wall) == doctest::Approx(60.0).epsilon(1e-12));
        const FacePlane top = facePlaneOf(r, row.body, std::string(row.extrude) + ":end");
        checkVec({top.normal.X(), top.normal.Y(), top.normal.Z()}, row.normal);
        CHECK(distance(top) == doctest::Approx(10.0).epsilon(1e-12));
        CHECK(volumeOf(r, row.body) == doctest::Approx(24000.0));
    }
    // The cylinder on the xz plane: its axis runs along -Y through the origin + 4 X + 2 Z.
    CHECK(volumeOf(r, "b4") == doctest::Approx(std::numbers::pi * 9.0 * 5.0));
    const Json& line = stepResult(r, "f9")["datum"];
    const Vec3d d = vecOf(line["direction"]), p = vecOf(line["origin"]), centre = at(4, 0, 2);
    const gp_Vec along(d.x, d.y, d.z), off(p.x - centre.x, p.y - centre.y, p.z - centre.z);
    CHECK(std::abs(along.Dot(gp_Vec(kY.x, kY.y, kY.z))) == doctest::Approx(1.0).epsilon(1e-12));
    CHECK(off.Crossed(along).Magnitude() < 1e-9);
}
