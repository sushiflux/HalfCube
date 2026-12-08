// Shared pieces of the tests of the construction planes tangent, tangentAngle, normalToCurve, twoLines and alongPath (one
// construction_<name>_test.cpp and construction_<name>_naming_test.cpp each): the step and reference builders, documents with a
// cylinder, a cone, a sphere or a torus next to the box, and the readers of the datum a plane step published.
#pragma once

#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>

#include <cmath>
#include <numbers>
#include <string>
#include <string_view>

namespace hc::testing::planes {

// ---------------------------------------------------------------------------------------------------- references

inline Json originPoint() { return {{"kind", "originPoint"}}; }
inline Json originAxis(const char* a) { return {{"kind", "originAxis"}, {"axis", a}}; }
inline Json originPlane(const char* p) { return {{"kind", "originPlane"}, {"plane", p}}; }
inline Json faceRef(const char* b, const char* f) { return {{"body", b}, {"face", f}}; }
inline Json edgeRef(const char* b, const char* e) { return {{"kind", "bodyEdge"}, {"edge", {{"body", b}, {"edge", e}}}}; }
inline Json vertexRef(const std::string& b, const std::string& v) { return {{"kind", "bodyVertex"}, {"vertex", {{"body", b}, {"vertex", v}}}}; }
inline Json sketchCurve(const char* s, const char* c) { return {{"kind", "sketchCurve"}, {"sketch", s}, {"curve", c}}; }
inline Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }
inline Json scalar(double v) { return Json{{"value", v}}; }
inline Json fraction(double t) { return {{"mode", "fraction"}, {"fraction", scalar(t)}}; }
inline Json distanceAlong(double d) { return {{"mode", "distance"}, {"distance", mm(d)}}; }

// ---------------------------------------------------------------------------------------------------- steps

inline Json planeStep(const std::string& id, const Json& definition) {
    return {{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", definition}};
}
inline Json tangentPlane(const std::string& id, const char* body, const char* face, const Json& point) {
    return planeStep(id, {{"kind", "tangent"}, {"face", faceRef(body, face)}, {"point", point}});
}
inline Json tangentAnglePlane(const std::string& id, const char* body, const char* face, const Json& plane, double angle) {
    return planeStep(id, {{"kind", "tangentAngle"}, {"face", faceRef(body, face)}, {"plane", plane}, {"angle", deg(angle)}});
}
inline Json normalToCurvePlane(const std::string& id, const Json& curve, const Json& point) {
    return planeStep(id, {{"kind", "normalToCurve"}, {"curve", curve}, {"point", point}});
}
inline Json twoLinesPlane(const std::string& id, const Json& first, const Json& second) {
    return planeStep(id, {{"kind", "twoLines"}, {"line1", first}, {"line2", second}});
}
inline Json alongPathPlane(const std::string& id, const Json& path, const Json& position, bool flip = false) {
    Json d{{"kind", "alongPath"}, {"path", path}, {"position", position}};
    if (flip) d["flip"] = true;
    return planeStep(id, d);
}
inline Json offsetPlane(const std::string& id, const Json& plane, double distance) {
    return planeStep(id, {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}});
}

// A block from (x0, y0) to (x1, y1) with fixed corners (ids q1..q4, m1..m4): joined to the box it cuts the box's right side in two.
inline Json block(double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point("q1", x0, y0), point("q2", x1, y0), point("q3", x1, y1), point("q4", x0, y1)})},
           {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint("kq" + std::to_string(++k), "fix", {p}));
    return s;
}
// The join of that block to the box b1 (sketch f8, extrusion f9): after it the right side x = 60 and the top edges around it are cut.
inline Json joinBlock() { return Json::array({sketchStep("f8", block(50, 10, 80, 30)), profileExtrude("f9", "f8", "m1,m2,m3,m4", 10, "join", "b1")}); }

// The box b1 (60 x 40 x 10 from the origin) with the given steps behind a disc extruded 10 into the body b2 (sketch f3, step f4: faces
// f4:start, f4:end, f4:side:c1, the circle edges f4:start:c1 and f4:end:c1).
inline Json withDisc(double cx, double cy, double radius, const Json& steps, double taper = 0.0) {
    Json extrude = profileExtrude("f4", "f3", "c1", 10, "newBody", "b2");
    if (taper != 0.0) extrude["taper"] = deg(taper);
    Json all = Json::array({sketchStep("f3", disc("1", cx, cy, radius)), extrude});
    for (const Json& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f4")}));
}

// A primitive of the given kind on the xy plane centred at (cx, cy), as the body b2 made by f3 (faces f3:sphere, f3:torus).
inline Json primitiveStep(const std::string& type, Json fields, double cx, double cy) {
    fields["id"] = "f3";
    fields["type"] = type;
    fields["name"] = "f3";
    fields["component"] = "root";
    fields["plane"] = {{"kind", "originPlane"}, {"plane", "xy"}};
    fields["center"] = {{"x", cx}, {"y", cy}};
    fields["operation"] = "newBody";
    fields["body"] = "b2";
    return fields;
}
inline Json withSphere(double cx, double cy, double diameter, const Json& steps) {
    Json all = Json::array({primitiveStep("sphere", {{"diameter", mm(diameter)}}, cx, cy)});
    for (const Json& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f3")}));
}
inline Json withTorus(double cx, double cy, double major, double minor, const Json& steps) {
    Json all = Json::array({primitiveStep("torus", {{"majorDiameter", mm(major)}, {"minorDiameter", mm(minor)}}, cx, cy)});
    for (const Json& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f3")}));
}

// ---------------------------------------------------------------------------------------------------- reading an answer

// The name of a vertex of a body at a place (the tests do not hard-code the names the engine builds).
inline std::string vertexAt(const Reply& r, std::string_view body, double x, double y, double z) {
    for (const Json& v : bodyResult(r, body)["vertices"]) {
        const Json& p = v["point"];
        if (std::abs(p["x"].get<double>() - x) < 1e-6 && std::abs(p["y"].get<double>() - y) < 1e-6 && std::abs(p["z"].get<double>() - z) < 1e-6)
            return v["name"].get<std::string>();
    }
    FAIL("no vertex at " << x << ", " << y << ", " << z);
    return {};
}

// What a plane step published: a point of the plane and its normal.
struct Plane {
    gp_Pnt origin;
    gp_Dir normal;
};

inline Plane planeOf(const Reply& r, std::string_view step) {
    const Json& s = stepResult(r, step);
    INFO("step " << step << ": " << s.dump());
    REQUIRE(s.contains("datum"));
    const Json& d = s["datum"];
    CHECK(d["kind"] == "plane");
    REQUIRE(d.contains("direction"));
    return {gp_Pnt(d["origin"]["x"].get<double>(), d["origin"]["y"].get<double>(), d["origin"]["z"].get<double>()),
            gp_Dir(d["direction"]["x"].get<double>(), d["direction"]["y"].get<double>(), d["direction"]["z"].get<double>())};
}

// The plane through (x, y, z) with this normal, the sign of the normal included.
inline void checkPlane(const Plane& p, double x, double y, double z, double nx, double ny, double nz) {
    INFO("point (" << p.origin.X() << ", " << p.origin.Y() << ", " << p.origin.Z() << ") normal (" << p.normal.X() << ", " << p.normal.Y() << ", "
                   << p.normal.Z() << ")");
    CHECK(p.origin.Distance(gp_Pnt(x, y, z)) < 1e-9);
    CHECK(p.normal.Dot(gp_Dir(nx, ny, nz)) == doctest::Approx(1.0).epsilon(1e-12));
}

// The distance of a point from the plane, along its normal.
inline double offPlane(const Plane& p, double x, double y, double z) { return gp_Vec(p.origin, gp_Pnt(x, y, z)).Dot(gp_Vec(p.normal)); }

// The step failed with this problem code (and, when one is named, this reason: Problem.reason), the datum is not published.
inline void checkRefused(const Reply& r, std::string_view step, const char* code, const char* reason = nullptr) {
    const Json& s = stepResult(r, step);
    INFO("step " << step << ": " << s.dump());
    CHECK(s["state"] == "error");
    REQUIRE(s.contains("problem"));
    CHECK(s["problem"]["code"] == code);
    CHECK_FALSE(s.contains("datum"));
    if (reason != nullptr) {
        REQUIRE_MESSAGE(s["problem"].contains("reason"), "the problem names no reason, expected " << reason);
        CHECK(s["problem"]["reason"] == reason);
    }
}

} // namespace hc::testing::planes
