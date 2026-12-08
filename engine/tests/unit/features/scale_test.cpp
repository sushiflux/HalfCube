// The scale step (features/scale.cpp, kernel side features/transform_ops.hpp): bodies scaled about a point, evenly or by one factor per axis.
// The volumes are worked out by hand (an even scaling multiplies the volume by f^3, one per axis by fx * fy * fz); every result goes through the
// plausibility check of modify_body.hpp. An even scaling (BRepBuilderAPI_Transform) keeps every analytic surface; a scaling by a different factor per
// axis (BRepBuilderAPI_GTransform) turns the faces and edges into B-splines, so the flat faces get their plane back (flattenPlanarFaces).
// The naming rules are in scale_naming_test.cpp.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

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
constexpr double kBox = 60.0 * 40.0 * 10.0;  // b1 of boxDocument: 60 x 40 x 10 from the origin

Json originPoint() { return Json{{"kind", "originPoint"}}; }

Json scaleStep(const std::string& id, const std::vector<std::string>& bodies, const Json& point, double factor) {
    return Json{{"id", id}, {"type", "scale"}, {"name", id}, {"component", "root"}, {"bodies", bodies}, {"point", point}, {"factor", {{"value", factor}}}};
}

Json scaleAxes(const std::string& id, const std::vector<std::string>& bodies, const Json& point, double x, double y, double z) {
    return Json{{"id", id}, {"type", "scale"}, {"name", id}, {"component", "root"}, {"bodies", bodies}, {"point", point},
                {"factors", {{"x", {{"value", x}}}, {"y", {{"value", y}}}, {"z", {{"value", z}}}}}};
}

// The corner of a body at (x, y, z), as a reference a step can take as a point.
Json cornerOf(const Reply& r, const std::string& body, double x, double y, double z) {
    for (const Json& v : bodyResult(r, body)["vertices"]) {
        const Json& p = v["point"];
        if (std::abs(p["x"].get<double>() - x) < 1e-6 && std::abs(p["y"].get<double>() - y) < 1e-6 && std::abs(p["z"].get<double>() - z) < 1e-6)
            return Json{{"kind", "bodyVertex"}, {"vertex", {{"body", body}, {"vertex", v["name"].get<std::string>()}}}};
    }
    FAIL("no corner at " << x << ", " << y << ", " << z << " on body " << body);
    return Json();
}

std::set<std::string> surfacesOf(const Reply& r, const std::string& body) {
    std::set<std::string> out;
    for (const Json& f : bodyResult(r, body)["faces"]) out.insert(f["surface"].get<std::string>());
    return out;
}

[[maybe_unused]] std::string surfaceOfFace(const Reply& r, const std::string& body, const std::string& face) {
    for (const Json& f : bodyResult(r, body)["faces"])
        if (f["name"] == face) return f["surface"].get<std::string>();
    FAIL("no face " << face << " on body " << body);
    return {};
}

// The volume the step itself measured on its result. The volume of a body in the reply (model/mesh.cpp) is measured the same way (the adaptive rule
// for free-form shapes), so both are exact also for a wall that is a B-spline (a cylinder or a sphere scaled by a different factor per axis).
double checkVolume(const Reply& r, const std::string& step) { return stepResult(r, step)["check"]["volume"].get<double>(); }

double extent(const Reply& r, const std::string& body, const char* end, const char* axis) { return bodyResult(r, body)["bbox"][end][axis].get<double>(); }

// b1 = the box; b2 = a cylinder r 10, h 20 from the xy plane at (100, 0) (a primitive); b3 = a sphere of diameter 20 at (0, 100).
Json withB2(const Json& steps) {
    Json cylinder = Json{{"id", "f9"}, {"type", "cylinder"}, {"name", "f9"}, {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                         {"center", {{"x", 100.0}, {"y", 0.0}}}, {"diameter", mm(20)}, {"height", mm(20)}, {"operation", "newBody"}, {"body", "b2"}};
    Json all = Json::array({cylinder});
    for (const auto& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f9")}));
}

Json withSphere(const Json& steps) {
    Json sphere = Json{{"id", "f8"}, {"type", "sphere"}, {"name", "f8"}, {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                       {"center", {{"x", 0.0}, {"y", 100.0}}}, {"diameter", mm(20)}, {"operation", "newBody"}, {"body", "b3"}};
    Json all = Json::array({sphere});
    for (const auto& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b3", "f8")}));
}

} // namespace

TEST_CASE("scale: an even scaling of a box about the origin multiplies every length, keeps every plane and every name") {
    Client c;
    const Reply before = c.sync(boxDocument());
    REQUIRE(before.header["outcome"] == "ok");
    const Reply after = c.sync(boxDocument(Json::array({scaleStep("f3", {"b1"}, originPoint(), 2.0)})));
    INFO(stepResult(after, "f3").dump());
    REQUIRE(after.header["outcome"] == "ok");
    CHECK(stateOf(after, "f3") == "ok");
    CHECK(volumeOf(after, "b1") == doctest::Approx(kBox * 8.0).epsilon(1e-9));
    CHECK(extent(after, "b1", "min", "x") == doctest::Approx(0.0).epsilon(1e-9));
    CHECK(extent(after, "b1", "max", "x") == doctest::Approx(120.0).epsilon(1e-6));
    CHECK(extent(after, "b1", "max", "y") == doctest::Approx(80.0).epsilon(1e-6));
    CHECK(extent(after, "b1", "max", "z") == doctest::Approx(20.0).epsilon(1e-6));
    // The kernel keeps what an even scaling keeps: only planes, every name as it was.
    CHECK(surfacesOf(after, "b1") == std::set<std::string>{"plane"});
    CHECK(faceNames(after, "b1") == faceNames(before, "b1"));
    CHECK(edgeNames(after, "b1") == edgeNames(before, "b1"));
    CHECK(vertexNames(after, "b1") == vertexNames(before, "b1"));
    // The check the step reports: the expected volume and the faces of the body before.
    const Json& check = stepResult(after, "f3")["check"];
    CHECK(check["valid"] == true);
    CHECK(check["expectedVolume"].get<double>() == doctest::Approx(kBox * 8.0).epsilon(1e-9));
    CHECK(check["faces"] == 6);
    CHECK(check["expectedFaces"] == 6);
    CHECK(check["solids"] == 1);
}

TEST_CASE("scale: the fixed point stays where it is, a corner of the body as the point, a factor below 1, a factor of 1") {
    Client c;
    const Reply first = c.sync(boxDocument());
    // About the far top corner (60, 40, 10), halved: the body shrinks towards it.
    const Json corner = cornerOf(first, "b1", 60, 40, 10);
    const Reply r = c.sync(boxDocument(Json::array({scaleStep("f3", {"b1"}, corner, 0.5)})));
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox / 8.0).epsilon(1e-9));
    CHECK(extent(r, "b1", "min", "x") == doctest::Approx(30.0).epsilon(1e-6));
    CHECK(extent(r, "b1", "min", "y") == doctest::Approx(20.0).epsilon(1e-6));
    CHECK(extent(r, "b1", "min", "z") == doctest::Approx(5.0).epsilon(1e-6));
    CHECK(extent(r, "b1", "max", "x") == doctest::Approx(60.0).epsilon(1e-6));
    CHECK(extent(r, "b1", "max", "z") == doctest::Approx(10.0).epsilon(1e-6));

    // A factor of 1 is a scaling like another: the body is the same.
    const Reply one = c.sync(boxDocument(Json::array({scaleStep("f3", {"b1"}, originPoint(), 1.0)})));
    REQUIRE(one.header["outcome"] == "ok");
    CHECK(volumeOf(one, "b1") == doctest::Approx(kBox).epsilon(1e-12));
    CHECK(faceNames(one, "b1") == faceNames(first, "b1"));
}

TEST_CASE("scale: one factor per axis stretches a box, the flat faces stay planes and carry a sketch and an extrusion again") {
    Client c;
    const Reply before = c.sync(boxDocument());
    const Reply r = c.sync(boxDocument(Json::array({scaleAxes("f3", {"b1"}, originPoint(), 2.0, 0.5, 3.0)})));
    INFO(stepResult(r, "f3").dump());
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox * 3.0).epsilon(1e-9));
    CHECK(extent(r, "b1", "max", "x") == doctest::Approx(120.0).epsilon(1e-6));
    CHECK(extent(r, "b1", "max", "y") == doctest::Approx(20.0).epsilon(1e-6));
    CHECK(extent(r, "b1", "max", "z") == doctest::Approx(30.0).epsilon(1e-6));
    // Every face is flat, so every face is a plane again (the kernel made them B-splines).
    CHECK(surfacesOf(r, "b1") == std::set<std::string>{"plane"});
    CHECK(faceNames(r, "b1") == faceNames(before, "b1"));
    CHECK(edgeNames(r, "b1") == edgeNames(before, "b1"));
    CHECK(vertexNames(r, "b1") == vertexNames(before, "b1"));
    CHECK(facePlaneOf(r, "b1", "f2:end").point.Z() == doctest::Approx(30.0).epsilon(1e-6));
    CHECK(facePlaneOf(r, "b1", "f2:end").normal.Z() == doctest::Approx(1.0));

    // A sketch on the scaled top face and an extrusion of the face (120 x 20 mm, 5 mm high) work as on any plane.
    Json doc = boxDocument(Json::array({scaleAxes("f3", {"b1"}, originPoint(), 2.0, 0.5, 3.0), faceSketchStep("f4", "b1", "f2:end", disc("1", 10, 10, 3)),
                                        faceExtrude("f5", "b1", "f2:end", 5.0, "join", "b1")}));
    const Reply used = c.sync(doc);
    INFO(used.header.dump());
    REQUIRE(used.header["outcome"] == "ok");
    CHECK(stateOf(used, "f4") == "ok");
    CHECK(stateOf(used, "f5") == "ok");
    CHECK(volumeOf(used, "b1") == doctest::Approx(kBox * 3.0 + 120.0 * 20.0 * 5.0).epsilon(1e-9));
}

TEST_CASE("scale: a cylinder keeps its cylinder when the scaling is even, and is exact when it is not") {
    Client c;
    const double v = kPi * 10.0 * 10.0 * 20.0;
    const Reply plain = c.sync(withB2(Json::array()));
    REQUIRE(plain.header["outcome"] == "ok");
    REQUIRE(volumeOf(plain, "b2") == doctest::Approx(v).epsilon(1e-9));

    const Reply even = c.sync(withB2(Json::array({scaleStep("f3", {"b2"}, originPoint(), 3.0)})));
    INFO(stepResult(even, "f3").dump());
    REQUIRE(even.header["outcome"] == "ok");
    CHECK(volumeOf(even, "b2") == doctest::Approx(v * 27.0).epsilon(1e-9));
    CHECK(surfacesOf(even, "b2") == std::set<std::string>{"plane", "cylinder"});
    // Equal factors in the three axes are an even scaling: the same kernel call, the same surfaces.
    const Reply equal = c.sync(withB2(Json::array({scaleAxes("f3", {"b2"}, originPoint(), 3.0, 3.0, 3.0)})));
    REQUIRE(equal.header["outcome"] == "ok");
    CHECK(surfacesOf(equal, "b2") == std::set<std::string>{"plane", "cylinder"});
    CHECK(volumeOf(equal, "b2") == doctest::Approx(v * 27.0).epsilon(1e-9));

    // One factor per axis: the caps are planes again, the wall (an elliptic cylinder, not a surface the kernel has by name) a B-spline. The volume is exact.
    const Reply axes = c.sync(withB2(Json::array({scaleAxes("f3", {"b2"}, originPoint(), 2.0, 3.0, 0.5)})));
    INFO(stepResult(axes, "f3").dump());
    REQUIRE(axes.header["outcome"] == "ok");
    CHECK(checkVolume(axes, "f3") == doctest::Approx(v * 3.0).epsilon(1e-9));
    CHECK(volumeOf(axes, "b2") == doctest::Approx(v * 3.0).epsilon(1e-9));
    CHECK(surfacesOf(axes, "b2") == std::set<std::string>{"plane", "bspline"});
    CHECK(faceNames(axes, "b2") == faceNames(plain, "b2"));
}

TEST_CASE("scale: a sphere is scaled evenly and keeps its sphere") {
    Client c;
    const double v = 4.0 / 3.0 * kPi * 10.0 * 10.0 * 10.0;
    const Reply plain = c.sync(withSphere(Json::array()));
    REQUIRE(plain.header["outcome"] == "ok");
    const Reply r = c.sync(withSphere(Json::array({scaleStep("f3", {"b3"}, originPoint(), 0.5)})));
    INFO(stepResult(r, "f3").dump());
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(volumeOf(r, "b3") == doctest::Approx(v / 8.0).epsilon(1e-9));
    CHECK(surfacesOf(r, "b3") == std::set<std::string>{"sphere"});
    CHECK(faceNames(r, "b3") == faceNames(plain, "b3"));
    CHECK(edgeNames(r, "b3") == edgeNames(plain, "b3"));
    CHECK(vertexNames(r, "b3") == vertexNames(plain, "b3"));
    // Stretched, the sphere becomes an ellipsoid; its volume is exact all the same.
    const Reply axes = c.sync(withSphere(Json::array({scaleAxes("f3", {"b3"}, originPoint(), 2.0, 1.0, 0.5)})));
    REQUIRE(axes.header["outcome"] == "ok");
    CHECK(checkVolume(axes, "f3") == doctest::Approx(v).epsilon(1e-9));
    CHECK(volumeOf(axes, "b3") == doctest::Approx(v).epsilon(1e-9));
    CHECK(faceNames(axes, "b3") == faceNames(plain, "b3"));
}

TEST_CASE("scale: several bodies at once, each under its own id with its own names, the check of the step adds them up") {
    Client c;
    const Reply plain = c.sync(withB2(Json::array()));
    const Reply r = c.sync(withB2(Json::array({scaleStep("f3", {"b1", "b2"}, originPoint(), 2.0)})));
    INFO(stepResult(r, "f3").dump());
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox * 8.0).epsilon(1e-9));
    CHECK(volumeOf(r, "b2") == doctest::Approx(kPi * 100.0 * 20.0 * 8.0).epsilon(1e-9));
    CHECK(faceNames(r, "b1") == faceNames(plain, "b1"));
    CHECK(faceNames(r, "b2") == faceNames(plain, "b2"));
    const Json& check = stepResult(r, "f3")["check"];
    CHECK(check["volume"].get<double>() == doctest::Approx((kBox + kPi * 100.0 * 20.0) * 8.0).epsilon(1e-9));
    CHECK(check["faces"] == 9);
    CHECK(check["solids"] == 2);
}

TEST_CASE("scale: a body that fails fails the whole step, and no body of it is changed") {
    Client c;
    // 9000 about the origin: b1 reaches 540000 mm, beyond the model extent (500000 mm); b2 (at x 90..110) would reach 990000 as well. A small body at the
    // origin is the one that stays within it: a sphere of diameter 20 at the origin (b3 lies at y 100: 900000, too).
    Json tiny = Json{{"id", "f9"}, {"type", "sphere"}, {"name", "f9"}, {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                     {"center", {{"x", 0.0}, {"y", 0.0}}}, {"diameter", mm(2)}, {"operation", "newBody"}, {"body", "b2"}};
    const Json doc = boxDocument(Json::array({tiny, scaleStep("f3", {"b2", "b1"}, originPoint(), 9000.0)}), Json::array({body("b2", "f9")}));
    const Reply r = c.sync(doc);
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "error");
    CHECK(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "extent_exceeded");
    // The problem names the body that does not fit and the reach; the other body is as it was (the sphere of diameter 2: 4.19 mm^3).
    const Json& problem = stepResult(r, "f3")["problem"];
    CHECK(problem["refs"][0] == "b1");
    CHECK(problem["values"]["extent"].get<double>() == doctest::Approx(60.0 * 9000.0).epsilon(1e-9));
    CHECK(volumeOf(r, "b2") == doctest::Approx(4.0 / 3.0 * kPi).epsilon(1e-9));
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox).epsilon(1e-9));
}

TEST_CASE("scale: a scaling that leaves the model extent is refused before the kernel runs, one that stays inside is built") {
    Client c;
    // 60 mm x 8000 = 480000 mm: inside the extent of 500000 mm.
    const Reply inside = c.sync(boxDocument(Json::array({scaleStep("f3", {"b1"}, originPoint(), 8000.0)})));
    INFO(stepResult(inside, "f3").dump());
    REQUIRE(inside.header["outcome"] == "ok");
    CHECK(volumeOf(inside, "b1") == doctest::Approx(kBox * 8000.0 * 8000.0 * 8000.0).epsilon(1e-9));
    // 60 x 8400 = 504000 mm: beyond it.
    const Reply beyond = c.sync(boxDocument(Json::array({scaleStep("f3", {"b1"}, originPoint(), 8400.0)})));
    CHECK(stateOf(beyond, "f3") == "error");
    CHECK(problemOf(beyond, "f3") == "extent_exceeded");
    CHECK(volumeOf(beyond, "b1") == doctest::Approx(kBox).epsilon(1e-9));
    // One axis alone is enough.
    const Reply oneAxis = c.sync(boxDocument(Json::array({scaleAxes("f3", {"b1"}, originPoint(), 1.0, 1.0, 60000.0)})));
    CHECK(problemOf(oneAxis, "f3") == "extent_exceeded");
    // The fixed point moves the result: 8000 about the far corner (60, 40, 10) keeps the far corner and reaches 480000 mm to the other side.
    const Reply first = c.sync(boxDocument());
    const Reply about = c.sync(boxDocument(Json::array({scaleStep("f3", {"b1"}, cornerOf(first, "b1", 60, 40, 10), 8000.0)})));
    REQUIRE(about.header["outcome"] == "ok");
    CHECK(extent(about, "b1", "min", "x") == doctest::Approx(60.0 - 60.0 * 8000.0).epsilon(1e-6));
}

TEST_CASE("scale: a body that ends within the slack of the extent check is built, and a later scaling that does not grow it is too") {
    Client c;
    // 60 mm in x scaled to 500000.0005 mm: half a micrometre beyond the extent, within the slack the check of a built body allows (1 micrometre).
    const double reach = 500000.0005;
    Json doc = boxDocument(Json::array({scaleAxes("f3", {"b1"}, originPoint(), reach / 60.0, 1.0, 1.0)}));
    const Reply edge = c.sync(doc);
    INFO(stepResult(edge, "f3").dump());
    REQUIRE(stateOf(edge, "f3") == "ok");
    CHECK(extent(edge, "b1", "max", "x") == doctest::Approx(reach).epsilon(1e-12));

    // The same body scaled by 1, and by 0.5 in y only: neither grows it in x, so neither is refused before the kernel runs.
    doc["timeline"].push_back(scaleStep("f4", {"b1"}, originPoint(), 1.0));
    doc["timeline"].push_back(scaleAxes("f5", {"b1"}, originPoint(), 1.0, 0.5, 1.0));
    const Reply again = c.sync(doc);
    INFO(stepResult(again, "f4").dump());
    INFO(stepResult(again, "f5").dump());
    CHECK(stateOf(again, "f4") == "ok");
    CHECK(stateOf(again, "f5") == "ok");
    CHECK(extent(again, "b1", "max", "x") == doctest::Approx(reach).epsilon(1e-12));

    // Beyond the slack the scaling is still refused before the kernel.
    const Reply beyond = c.sync(boxDocument(Json::array({scaleAxes("f3", {"b1"}, originPoint(), 500000.01 / 60.0, 1.0, 1.0)})));
    CHECK(problemOf(beyond, "f3") == "extent_exceeded");
}

TEST_CASE("scale: a factor of 0, below the smallest, negative, two ways at once, none, no body, a body twice are refused as a document") {
    Client c;
    SUBCASE("factor 0") {
        const Reply r = c.sync(boxDocument(Json::array({scaleStep("f3", {"b1"}, originPoint(), 0.0)})));
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find("f3") != std::string::npos);
    }
    SUBCASE("negative") {
        const Reply r = c.sync(boxDocument(Json::array({scaleStep("f3", {"b1"}, originPoint(), -2.0)})));
        CHECK(r.header["code"] == "bad_document");
    }
    SUBCASE("below the smallest factor") {
        const Reply r = c.sync(boxDocument(Json::array({scaleStep("f3", {"b1"}, originPoint(), 1e-7)})));
        CHECK(r.header["code"] == "bad_document");
    }
    SUBCASE("the smallest factor is taken") {
        const Reply r = c.sync(boxDocument(Json::array({scaleStep("f3", {"b1"}, originPoint(), 1e-6)})));
        INFO(r.header.dump());
        CHECK(r.header["type"] != "error");
    }
    SUBCASE("one of the three axes is 0") {
        const Reply r = c.sync(boxDocument(Json::array({scaleAxes("f3", {"b1"}, originPoint(), 2.0, 0.0, 1.0)})));
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find("factors.y") != std::string::npos);
    }
    SUBCASE("a factor that is no number") {
        Json doc = boxDocument(Json::array({scaleStep("f3", {"b1"}, originPoint(), 2.0)}));
        stepOf(doc, "f3")["factor"]["value"] = Json(nullptr);
        const Reply r = c.sync(doc);
        CHECK(r.header["type"] == "error");
    }
    SUBCASE("both factor and factors") {
        Json step = scaleStep("f3", {"b1"}, originPoint(), 2.0);
        step["factors"] = {{"x", {{"value", 1.0}}}, {"y", {{"value", 1.0}}}, {"z", {{"value", 1.0}}}};
        const Reply r = c.sync(boxDocument(Json::array({step})));
        CHECK(r.header["code"] == "bad_document");
    }
    SUBCASE("neither") {
        Json step = scaleStep("f3", {"b1"}, originPoint(), 2.0);
        step.erase("factor");
        const Reply r = c.sync(boxDocument(Json::array({step})));
        CHECK(r.header["code"] == "bad_document");
    }
    SUBCASE("no body") {
        const Reply r = c.sync(boxDocument(Json::array({scaleStep("f3", {}, originPoint(), 2.0)})));
        CHECK(r.header["code"] == "bad_document");
    }
    SUBCASE("a body no step makes") {
        const Reply r = c.sync(boxDocument(Json::array({scaleStep("f3", {"b9"}, originPoint(), 2.0)})));
        CHECK(r.header["code"] == "bad_document");
    }
    SUBCASE("a body twice") {
        const Reply r = c.sync(boxDocument(Json::array({scaleStep("f3", {"b1", "b1"}, originPoint(), 2.0)})));
        CHECK(r.header["code"] == "bad_document");
    }
    SUBCASE("a plane as the point") {
        const Reply r = c.sync(boxDocument(Json::array({scaleStep("f3", {"b1"}, Json{{"kind", "originPlane"}, {"plane", "xy"}}, 2.0)})));
        CHECK(r.header["code"] == "bad_document");
    }
}

TEST_CASE("scale: a step after the scaling sees the scaled body, the cache keeps what did not change, a change of the point or the factor rebuilds") {
    Client c;
    Json doc = boxDocument(Json::array({scaleStep("f3", {"b1"}, originPoint(), 2.0)}));
    const Reply first = c.sync(doc);
    REQUIRE(first.header["outcome"] == "ok");
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f3").value("cached", false));
    CHECK(meshKeyOf(again, "b1") == meshKeyOf(first, "b1"));

    stepOf(doc, "f3")["factor"]["value"] = 3.0;
    const Reply changed = c.sync(doc);
    CHECK_FALSE(stepResult(changed, "f3").value("cached", false));
    CHECK(volumeOf(changed, "b1") == doctest::Approx(kBox * 27.0).epsilon(1e-9));
    CHECK(meshKeyOf(changed, "b1") != meshKeyOf(first, "b1"));

    // The fixed point as a corner of the body follows the corner when the box changes.
    const Reply plain = c.sync(boxDocument());
    Json cornerDoc = boxDocument(Json::array({scaleStep("f3", {"b1"}, cornerOf(plain, "b1", 60, 40, 10), 2.0)}));
    const Reply atCorner = c.sync(cornerDoc);
    REQUIRE(atCorner.header["outcome"] == "ok");
    CHECK(extent(atCorner, "b1", "max", "x") == doctest::Approx(60.0).epsilon(1e-6));
    stepOf(cornerDoc, "f2")["distance"] = mm(20);
    const Reply taller = c.sync(cornerDoc);
    REQUIRE(taller.header["outcome"] == "ok");
    CHECK(extent(taller, "b1", "max", "z") == doctest::Approx(20.0).epsilon(1e-6));
    CHECK(volumeOf(taller, "b1") == doctest::Approx(kBox * 2.0 * 8.0).epsilon(1e-9));
}

TEST_CASE("scale: a step that needs a suppressed body is suppressed, one that needs a failed step reports it") {
    Client c;
    Json doc = boxDocument(Json::array({scaleStep("f3", {"b1"}, originPoint(), 2.0)}));
    stepOf(doc, "f2")["suppressed"] = true;
    const Reply r = c.sync(doc);
    CHECK(stateOf(r, "f3") == "suppressed");
    CHECK(problemOf(r, "f3") == "upstream_suppressed");

    // A body whose step failed (an extrusion of 0 mm): the scaling cannot work on it.
    Json failedDoc = boxDocument(Json::array({scaleStep("f3", {"b1"}, originPoint(), 2.0)}));
    stepOf(failedDoc, "f2")["distance"] = mm(0);
    const Reply failed = c.sync(failedDoc);
    CHECK(stateOf(failed, "f2") == "error");
    CHECK(stateOf(failed, "f3") == "error");
    CHECK(problemOf(failed, "f3") == "upstream_failed");
}

TEST_CASE("scale: random factors never crash, every result is checked, and the volume is the product of the factors") {
    Client c;
    std::uint64_t state = 0x2545F4914F6CDD1DULL;
    const auto next = [&] {
        state = state * 6364136223846793005ULL + 1442695040888963407ULL;
        return static_cast<double>(state >> 11) / static_cast<double>(1ULL << 53);
    };
    const auto factor = [&] { return std::pow(10.0, -2.0 + 4.0 * next()); };  // 0.01 .. 100
    for (int i = 0; i < 20; ++i) {
        const bool even = next() < 0.4;
        const double x = factor(), y = even ? x : factor(), z = even ? x : factor();
        const bool cylinder = next() < 0.5;
        const std::string body = cylinder ? "b2" : "b1";
        const Json step = even ? scaleStep("f3", {body}, originPoint(), x) : scaleAxes("f3", {body}, originPoint(), x, y, z);
        const Reply r = c.sync(withB2(Json::array({step})));
        INFO("input " << i << ": " << (even ? "even " : "axes ") << x << ", " << y << ", " << z << " on " << body << ": " << stepResult(r, "f3").dump());
        const double v0 = cylinder ? kPi * 100.0 * 20.0 : kBox;
        if (stateOf(r, "f3") == "ok") {
            // A cylinder stretched by different factors has a B-spline wall; the reply measures it like the step's check (see checkVolume).
            CHECK(volumeOf(r, body) == doctest::Approx(v0 * x * y * z).epsilon(1e-6));
            CHECK(checkVolume(r, "f3") == doctest::Approx(v0 * x * y * z).epsilon(1e-6));
            CHECK(stepResult(r, "f3")["check"]["valid"] == true);
        } else {
            // A named problem, never a crash: the body is as it was.
            CHECK_FALSE(problemOf(r, "f3").empty());
            CHECK(volumeOf(r, body) == doctest::Approx(v0).epsilon(1e-9));
        }
    }
}
