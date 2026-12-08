// Shared pieces of the tests of the construction points (construction_{at,twoCurves,threePlanes,curvePlane,pointAlongPath}
// _test.cpp and _naming_test.cpp): the steps of the five definitions as the client sends them, the references they take, a sketch of
// fixed lines, circles, arcs and splines (so every crossing and every distance is known exactly), and readers of the answer.
#pragma once

#include "features/naming_fixture.hpp"

#include <gp_Pnt.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <initializer_list>
#include <optional>
#include <string>
#include <utility>
#include <vector>

namespace hc::testing::points {

using namespace hc::testing::naming;

// ------------------------------------------------------------------------------------------------ references

inline Json originPlane(const char* p) { return {{"kind", "originPlane"}, {"plane", p}}; }
inline Json originAxis(const char* a) { return {{"kind", "originAxis"}, {"axis", a}}; }
inline const Json kOriginPoint{{"kind", "originPoint"}};
inline Json construction(const std::string& step) { return {{"kind", "construction"}, {"step", step}}; }
inline Json faceRef(const std::string& b, const std::string& f) { return {{"kind", "bodyFace"}, {"face", {{"body", b}, {"face", f}}}}; }
inline Json edgeRef(const std::string& b, const std::string& e) { return {{"kind", "bodyEdge"}, {"edge", {{"body", b}, {"edge", e}}}}; }
inline Json vertexRef(const std::string& b, const std::string& v) { return {{"kind", "bodyVertex"}, {"vertex", {{"body", b}, {"vertex", v}}}}; }
inline Json curveRef(const std::string& sketch, const std::string& curve) { return {{"kind", "sketchCurve"}, {"sketch", sketch}, {"curve", curve}}; }
inline Json sketchPointRef(const std::string& sketch, const std::string& point) { return {{"kind", "sketchPoint"}, {"sketch", sketch}, {"point", point}}; }
inline Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }

// ------------------------------------------------------------------------------------------------ steps

inline Json pointStep(const std::string& id, const Json& definition) {
    return {{"id", id}, {"type", "constructionPoint"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", definition}};
}
inline Json atStep(const std::string& id, const Json& point) { return pointStep(id, {{"kind", "at"}, {"point", point}}); }
inline Json twoCurvesStep(const std::string& id, const Json& curve1, const Json& curve2, std::optional<int> which = std::nullopt) {
    Json d{{"kind", "twoCurves"}, {"curve1", curve1}, {"curve2", curve2}};
    if (which) d["which"] = *which;
    return pointStep(id, d);
}
inline Json threePlanesStep(const std::string& id, const Json& a, const Json& b, const Json& c) {
    return pointStep(id, {{"kind", "threePlanes"}, {"planes", Json::array({a, b, c})}});
}
inline Json curvePlaneStep(const std::string& id, const Json& curve, const Json& plane, std::optional<int> which = std::nullopt) {
    Json d{{"kind", "curvePlane"}, {"curve", curve}, {"plane", plane}};
    if (which) d["which"] = *which;
    return pointStep(id, d);
}
inline Json fraction(double f) { return {{"mode", "fraction"}, {"fraction", {{"value", f}}}}; }
inline Json distance(double d) { return {{"mode", "distance"}, {"distance", mm(d)}}; }
inline Json alongPathStep(const std::string& id, const Json& path, const Json& position, bool flip = false) {
    Json d{{"kind", "alongPath"}, {"path", path}, {"position", position}};
    if (flip) d["flip"] = true;
    return pointStep(id, d);
}
inline Json planeStep(const std::string& id, const Json& definition) {
    return {{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", definition}};
}
inline Json offsetPlane(const std::string& id, const Json& plane, double distanceMm) {
    return planeStep(id, {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distanceMm)}});
}
// The plane through the x axis turned out of the xy plane by `angle` degrees.
inline Json tiltedPlane(const std::string& id, double angle) {
    return planeStep(id, {{"kind", "angle"}, {"axis", originAxis("x")}, {"plane", originPlane("xy")}, {"angle", deg(angle)}});
}
inline Json sketchOnPlane(const std::string& id, const std::string& plane, const Json& sketch) {
    return {{"id", id},
            {"type", "sketch"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"plane", {{"kind", "construction"}, {"step", plane}, {"up", {{"x", 0.0}, {"y", 0.0}, {"z", 1.0}}}}},
            {"sketch", sketch}};
}

// ------------------------------------------------------------------------------------------------ sketches of fixed geometry

// A sketch whose points are all fixed, so every curve lies exactly where it is told to. The ids carry the tag, so more than one figure
// fits into a document: lines <tag>l1, <tag>l2 ...; circles <tag>c1; arcs <tag>a1; splines <tag>n1; points (also the ends and centres)
// <tag>p1 ... in the order they were made.
class Figure {
public:
    explicit Figure(std::string tag) : tag_(std::move(tag)) {
        sketch_ = Json{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    }
    // A line from (x1, y1) to (x2, y2): its curve runs from the first end to the second.
    Figure& line(double x1, double y1, double x2, double y2) {
        const std::string a = fixedPoint(x1, y1), b = fixedPoint(x2, y2);
        sketch_["lines"].push_back(hc::testing::line(tag_ + "l" + std::to_string(++lines_), a, b));
        return *this;
    }
    Figure& circle(double cx, double cy, double r) {
        const std::string c = fixedPoint(cx, cy);
        const std::string id = tag_ + "c" + std::to_string(++circles_);
        sketch_["circles"].push_back(Json{{"id", id}, {"center", c}, {"radius", r}, {"construction", false}});
        sketch_["constraints"].push_back(dimension("d" + id, "radius", {id}, mm(r)));
        return *this;
    }
    // The arc around (cx, cy) from (sx, sy) counter-clockwise to (ex, ey); both ends are as far from the centre as the radius.
    Figure& arc(double cx, double cy, double sx, double sy, double ex, double ey) {
        if (!sketch_.contains("arcs")) sketch_["arcs"] = Json::array();
        const std::string c = fixedPoint(cx, cy), s = fixedPoint(sx, sy), e = fixedPoint(ex, ey);
        sketch_["arcs"].push_back(Json{{"id", tag_ + "a" + std::to_string(++arcs_)}, {"center", c}, {"start", s}, {"end", e}, {"construction", false}});
        return *this;
    }
    // A cubic Bezier curve through its four poles (the first and the last are its ends).
    Figure& spline(const double (&poles)[4][2]) {
        if (!sketch_.contains("splines")) sketch_["splines"] = Json::array();
        Json ids = Json::array();
        for (const auto& p : poles) ids.push_back(fixedPoint(p[0], p[1]));
        sketch_["splines"].push_back(Json{{"id", tag_ + "n" + std::to_string(++splines_)},
                                          {"degree", 3},
                                          {"poles", ids},
                                          {"knots", {0.0, 1.0}},
                                          {"mults", {4, 4}},
                                          {"construction", false}});
        return *this;
    }
    // A point of its own, for a reference to a sketch point; returns its id.
    std::string pointAt(double x, double y) { return fixedPoint(x, y); }
    const Json& json() const { return sketch_; }

private:
    std::string fixedPoint(double x, double y) {
        const std::string id = tag_ + "p" + std::to_string(++points_);
        sketch_["points"].push_back(point(id, x, y));
        sketch_["constraints"].push_back(constraint("k" + id, "fix", {id}));
        return id;
    }
    std::string tag_;
    Json sketch_;
    int points_ = 0, lines_ = 0, circles_ = 0, arcs_ = 0, splines_ = 0;
};

inline Json figureStep(const std::string& id, const std::string& plane, const Figure& figure) { return sketchStep(id, figure.json(), plane); }

// A document with only the given steps (no body).
inline Json stepsDocument(const Json& steps) { return document(steps, Json::array()); }

// ------------------------------------------------------------------------------------------------ changes before a datum

// A block x0..x1, y0..y1 with every corner fixed (points q1..q4, lines m1..m4, region "m1,m2,m3,m4") as a sketch step f3 on the xy plane
// and a join extrusion f4 of 10 mm into b1: it cuts the right side of the box (x = 60) when it overlaps it.
inline Json joinBlock(double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point("q1", x0, y0), point("q2", x1, y0), point("q3", x1, y1), point("q4", x0, y1)})},
           {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint("kq" + std::to_string(++k), "fix", {p}));
    return Json::array({sketchStep("f3", s), profileExtrude("f4", "f3", "m1,m2,m3,m4", 10, "join", "b1")});
}

// Three changes that turn the orientation of a body edge round, as the steps f3 and f4 before a datum:
// a block joined on the top face, a fillet on another edge, a hole through the middle.
inline Json joinOnTop() {
    Json s{{"points", Json::array({point("t1", 10, 10), point("t2", 30, 10), point("t3", 30, 30), point("t4", 10, 30)})},
           {"lines", Json::array({line("n1", "t1", "t2"), line("n2", "t2", "t3"), line("n3", "t3", "t4"), line("n4", "t4", "t1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"t1", "t2", "t3", "t4"}) s["constraints"].push_back(constraint("kt" + std::to_string(++k), "fix", {p}));
    return Json::array({faceSketchStep("f3", "b1", "f2:end", s), profileExtrude("f4", "f3", "n1,n2,n3,n4", 10, "join", "b1")});
}
inline Json filletOtherEdge() {
    return Json::array({Json{{"id", "f3"},
                             {"type", "fillet"},
                             {"name", "f3"},
                             {"component", "root"},
                             {"sets", Json::array({{{"edges", Json::array({{{"body", "b1"}, {"edge", "f2:lateral:p1"}}})}, {"radius", mm(3)}}})}}});
}
inline Json holeInTheMiddle() {
    return Json::array({faceSketchStep("f3", "b1", "f2:end", disc("1", 30, 20, 3)),
                        Json{{"id", "f4"},
                             {"type", "hole"},
                             {"name", "f4"},
                             {"component", "root"},
                             {"placement", {{"kind", "points"}, {"points", Json::array({{{"kind", "sketchPoint"}, {"sketch", "f3"}, {"point", "pc1"}}})}}},
                             {"holeType", "simple"},
                             {"diameter", mm(10)},
                             {"depth", mm(10)},
                             {"body", "b1"}}});
}

// ------------------------------------------------------------------------------------------------ reading an answer

inline gp_Pnt pointOf(const Reply& r, std::string_view step) {
    const Json& s = stepResult(r, step);
    INFO("step " << step << ": " << s.dump());
    REQUIRE(s["state"] == "ok");
    REQUIRE(s.contains("datum"));
    CHECK(s["datum"]["kind"] == "point");
    CHECK_FALSE(s["datum"].contains("direction"));
    const Json& o = s["datum"]["origin"];
    return gp_Pnt(o["x"].get<double>(), o["y"].get<double>(), o["z"].get<double>());
}

// The point of a step is at (x, y, z) within `tol` mm.
inline void checkPointAt(const Reply& r, std::string_view step, double x, double y, double z, double tol = 1e-9) {
    const gp_Pnt p = pointOf(r, step);
    INFO("step " << step << " is at " << p.X() << ", " << p.Y() << ", " << p.Z() << ", expected " << x << ", " << y << ", " << z);
    CHECK(p.Distance(gp_Pnt(x, y, z)) <= tol);
}

// The step is refused with datum_degenerate: its message holds `words`, its reason is the one named (Problem.reason) and its values are exactly
// those named (every one near).
inline void checkDegenerate(const Reply& r, std::string_view step, const std::string& words, const std::vector<std::pair<std::string, double>>& values,
                            const char* reason) {
    const Json& s = stepResult(r, step);
    INFO("step " << step << ": " << s.dump());
    REQUIRE(s["state"] == "error");
    REQUIRE(s.contains("problem"));
    CHECK(s["problem"]["code"] == "datum_degenerate");
    CHECK_FALSE(s.contains("datum"));
    REQUIRE_MESSAGE(s["problem"].contains("reason"), "the problem names no reason, expected " << reason);
    CHECK(s["problem"]["reason"] == reason);
    const std::string message = s["problem"]["message"].get<std::string>();
    CHECK_MESSAGE(message.find(words) != std::string::npos, "the message \"" << message << "\" does not hold \"" << words << "\"");
    if (values.empty()) {
        CHECK_FALSE(s["problem"].contains("values"));
        return;
    }
    REQUIRE(s["problem"].contains("values"));
    CHECK(s["problem"]["values"].size() == values.size());
    for (const auto& [name, expected] : values) {
        REQUIRE_MESSAGE(s["problem"]["values"].contains(name), "no value " << name);
        CHECK(s["problem"]["values"][name].get<double>() == doctest::Approx(expected).epsilon(1e-6).scale(1.0));
    }
}

// Unused point steps leave the mesh keys, the face, edge and vertex names of the bodies as they were.
inline void checkUnusedKeepsKeys(const Json& pointSteps) {
    Client c;
    const Json without = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}));
    Json steps = Json::array();
    for (const Json& s : pointSteps) steps.push_back(s);
    steps.push_back(faceExtrude("f3", "b1", "f2:end", 5));
    const Json with = boxDocument(steps);
    const Reply a = c.sync(without);
    Client fresh;
    const Reply b = fresh.sync(with);
    REQUIRE(a.header["outcome"] == "ok");
    REQUIRE(b.header["outcome"] == "ok");
    CHECK(meshKeyOf(a, "b1") == meshKeyOf(b, "b1"));
    CHECK(faceNames(a, "b1") == faceNames(b, "b1"));
    CHECK(edgeNames(a, "b1") == edgeNames(b, "b1"));
    CHECK(vertexNames(a, "b1") == vertexNames(b, "b1"));
}

} // namespace hc::testing::points
