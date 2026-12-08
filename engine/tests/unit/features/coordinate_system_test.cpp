// The coordinate system step (coordinateSystem), through model.sync exactly as a client sends it: both kinds (an origin with two axes,
// three points), the exact X axis and the right-handed axes that follow from it, the frames of its planes (table shared with the app),
// every refusal with its code, values and words, the cache, its seven parts as references of other steps, sketches on its planes, and a
// cancel at any check. How it follows the bodies is in coordinate_system_naming_test.cpp.
#include "core/errors.hpp"
#include "features/construction_data.hpp"
#include "features/naming_fixture.hpp"
#include "model/model.hpp"

#include <gp_Ax3.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <fstream>
#include <numbers>
#include <random>
#include <sstream>
#include <string>
#include <utility>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using model::Vec3d;

namespace {

Vec3d vecOf(const Json& j) { return {j["x"].get<double>(), j["y"].get<double>(), j["z"].get<double>()}; }
gp_Vec gpOf(const Vec3d& v) { return gp_Vec(v.x, v.y, v.z); }

void checkVec(const Vec3d& v, const Vec3d& expected, double tol = 1e-12) {
    INFO("(" << v.x << ", " << v.y << ", " << v.z << ") against (" << expected.x << ", " << expected.y << ", " << expected.z << ")");
    CHECK(std::abs(v.x - expected.x) < tol);
    CHECK(std::abs(v.y - expected.y) < tol);
    CHECK(std::abs(v.z - expected.z) < tol);
}

// ---------------------------------------------------------------------------------------------- references and steps

Json originPoint() { return {{"kind", "originPoint"}}; }
Json originAxis(const char* a) { return {{"kind", "originAxis"}, {"axis", a}}; }
Json sketchPoint(const char* s, const char* p) { return {{"kind", "sketchPoint"}, {"sketch", s}, {"point", p}}; }
Json sketchLine(const char* s, const char* l) { return {{"kind", "sketchCurve"}, {"sketch", s}, {"curve", l}}; }
Json corner(const char* v) { return {{"kind", "bodyVertex"}, {"vertex", {{"body", "b1"}, {"vertex", v}}}}; }
Json edge(const char* e) { return {{"kind", "bodyEdge"}, {"edge", {{"body", "b1"}, {"edge", e}}}}; }
Json part(const char* step, const char* p) { return {{"kind", "coordinateSystem"}, {"step", step}, {"part", p}}; }

Json constructionStep(const char* id, const char* type, const Json& definition) {
    return {{"id", id}, {"type", type}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", definition}};
}
Json axesDefinition(const Json& origin, const Json& xAxis, const char* second, const Json& secondAxis) {
    return {{"kind", "axes"}, {"origin", origin}, {"xAxis", xAxis}, {"second", second}, {"secondAxis", secondAxis}};
}
Json pointsDefinition(const Json& origin, const Json& xPoint, const Json& planePoint) {
    return {{"kind", "threePoints"}, {"origin", origin}, {"xPoint", xPoint}, {"planePoint", planePoint}};
}
Json system(const char* id, const Json& definition) { return constructionStep(id, "coordinateSystem", definition); }
Json modelAxes() { return axesDefinition(originPoint(), originAxis("x"), "y", originAxis("y")); }

Json offsetPlane(const char* id, const Json& plane, double distance) {
    return constructionStep(id, "constructionPlane", {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}});
}
Json quarterTurn(const char* id, const Json& axis, const Json& plane) {
    return constructionStep(id, "constructionPlane", {{"kind", "angle"}, {"axis", axis}, {"plane", plane}, {"angle", {{"value", 90.0}, {"unit", "deg"}}}});
}
Json twoPointAxis(const char* id, const Json& from, const Json& to) {
    return constructionStep(id, "constructionAxis", {{"kind", "twoPoints"}, {"point1", from}, {"point2", to}});
}

// A sketch with one fixed point, and one with a line between two fixed points; the ids carry the suffix.
Json onePoint(const std::string& s, double u, double v) {
    return {{"points", Json::array({point("p" + s, u, v)})},
            {"lines", Json::array()},
            {"circles", Json::array()},
            {"constraints", Json::array({constraint("k" + s, "fix", {"p" + s})})}};
}
Json oneLine(const std::string& s, double u0, double v0, double u1, double v1) {
    return {{"points", Json::array({point("p" + s, u0, v0), point("q" + s, u1, v1)})},
            {"lines", Json::array({line("l" + s, "p" + s, "q" + s)})},
            {"circles", Json::array()},
            {"constraints", Json::array({constraint("k" + s, "fix", {"p" + s}), constraint("m" + s, "fix", {"q" + s})})}};
}
Json sketchOn(const char* id, const Json& plane, const Json& sketch) {
    Json s = sketchStep(id, sketch);
    s["plane"] = plane;
    return s;
}

Json withoutBodies(const Json& timeline) { return document(timeline, Json::array()); }

// A tilted system that needs no body: the origin at (4, 3, 0), X toward (10, 0, 9), the plane point at (0, 8, 2).
Json tiltedSteps() {
    return Json::array({sketchStep("f1", onePoint("a", 4, 3), "xy"), sketchStep("f2", onePoint("b", 10, 9), "xz"), sketchStep("f3", onePoint("c", 8, 2), "yz"),
                        system("f4", pointsDefinition(sketchPoint("f1", "pa"), sketchPoint("f2", "pb"), sketchPoint("f3", "pc")))});
}

// ---------------------------------------------------------------------------------------------- reading an answer

struct Made {
    Vec3d o, x, y, z;
};

// The axes a step reports, checked to be unit vectors at right angles and right-handed.
Made axesOf(const Reply& r, std::string_view id) {
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    const Json& s = stepResult(r, id);
    INFO(s.dump());
    REQUIRE(s["state"] == "ok");
    REQUIRE(s.contains("frame"));
    CHECK_FALSE(s.contains("datum"));
    const Made m{vecOf(s["frame"]["origin"]), vecOf(s["frame"]["u"]), vecOf(s["frame"]["v"]), vecOf(s["frame"]["normal"])};
    for (const Vec3d& v : {m.x, m.y, m.z}) CHECK(std::abs(gpOf(v).Magnitude() - 1.0) < 1e-12);
    CHECK(std::abs(gpOf(m.x).Dot(gpOf(m.y))) < 1e-12);
    const gp_Vec cross = gpOf(m.x).Crossed(gpOf(m.y));
    checkVec({cross.X(), cross.Y(), cross.Z()}, m.z);
    return m;
}

void checkProblem(const Reply& r, std::string_view id, const char* code, const char* words) {
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    const Json& s = stepResult(r, id);
    INFO(s.dump());
    REQUIRE(s["state"] == "error");
    CHECK_FALSE(s.contains("frame"));
    CHECK(s["problem"]["code"] == code);
    const std::string message = s["problem"]["message"].get<std::string>();
    CHECK(message.find("Coordinate system " + std::string(id)) != std::string::npos);
    CHECK(message.find(words) != std::string::npos);
}
double valueOf(const Reply& r, std::string_view id, const char* name) { return stepResult(r, id)["problem"]["values"][name].get<double>(); }

} // namespace

// ---------------------------------------------------------------------------------------------- the frame table

TEST_CASE("coordinate system frames: the table shared with the app") {
    std::ifstream in(std::string(HC_ENGINE_FIXTURES_DIR) + "/coordinate-system-frames.json", std::ios::binary);
    REQUIRE(in.good());
    std::stringstream text;
    text << in.rdbuf();
    const Json table = Json::parse(text.str());
    const double tol = table["tolerance"].get<double>();
    REQUIRE(table["frames"].size() >= 6);
    for (const Json& c : table["frames"]) {
        INFO(c["name"].get<std::string>());
        const Vec3d o = vecOf(c["system"]["origin"]), x = vecOf(c["system"]["u"]), z = vecOf(c["system"]["normal"]);
        const gp_Ax3 axes(gp_Pnt(o.x, o.y, o.z), gp_Dir(z.x, z.y, z.z), gp_Dir(x.x, x.y, x.z));
        checkVec({axes.YDirection().X(), axes.YDirection().Y(), axes.YDirection().Z()}, vecOf(c["system"]["v"]), tol);
        for (const char* p : {"xy", "xz", "yz"}) {
            INFO(p);
            const model::Frame f = features::coordinateSystemFrame(axes, p);
            const Json& expected = c["planes"][p];
            checkVec(f.origin, vecOf(expected["origin"]), tol);
            checkVec(f.u, vecOf(expected["u"]), tol);
            checkVec(f.v, vecOf(expected["v"]), tol);
            checkVec(f.normal, vecOf(expected["normal"]), tol);
        }
    }
}

// ---------------------------------------------------------------------------------------------- both kinds

TEST_CASE("coordinate system from axes: the model's own axes give the model's own system, with Y or Z as the second") {
    Client c;
    for (const char* second : {"y", "z"}) {
        INFO(second);
        const Made m = axesOf(c.sync(withoutBodies(Json::array({system("f1", axesDefinition(originPoint(), originAxis("x"), second, originAxis(second)))}))), "f1");
        checkVec(m.o, {0, 0, 0});
        checkVec(m.x, {1, 0, 0});
        checkVec(m.y, {0, 1, 0});
        checkVec(m.z, {0, 0, 1});
    }
}

TEST_CASE("coordinate system from axes: each axis can be turned round, and the third follows right-handed") {
    struct Row {
        const char* second;
        bool flipX, flipSecond;
        Vec3d x, y, z;
    };
    const Row rows[] = {{"y", true, false, {-1, 0, 0}, {0, 1, 0}, {0, 0, -1}}, {"y", false, true, {1, 0, 0}, {0, -1, 0}, {0, 0, -1}},
                        {"y", true, true, {-1, 0, 0}, {0, -1, 0}, {0, 0, 1}},  {"z", true, false, {-1, 0, 0}, {0, -1, 0}, {0, 0, 1}},
                        {"z", false, true, {1, 0, 0}, {0, -1, 0}, {0, 0, -1}}, {"z", true, true, {-1, 0, 0}, {0, 1, 0}, {0, 0, -1}}};
    Client c;
    for (const Row& row : rows) {
        INFO(row.second << ", X turned: " << row.flipX << ", second turned: " << row.flipSecond);
        Json definition = axesDefinition(originPoint(), originAxis("x"), row.second, originAxis(row.second));
        if (row.flipX) definition["flipX"] = true;
        if (row.flipSecond) definition["flipSecond"] = true;
        const Made m = axesOf(c.sync(withoutBodies(Json::array({system("f1", definition)}))), "f1");
        checkVec(m.x, row.x);
        checkVec(m.y, row.y);
        checkVec(m.z, row.z);
    }
}

TEST_CASE("coordinate system from axes: X stays exact and a skew second axis is made perpendicular to it") {
    Client c;
    // The second axis runs at 45 degrees to X in the plane xy; neither axis passes through the origin, only their directions count.
    const auto made = [&](const char* second) {
        return axesOf(c.sync(withoutBodies(Json::array({sketchStep("f1", oneLine("a", 5, 7, 15, 17)), sketchStep("f2", onePoint("b", 2, -3)),
                                                        system("f3", axesDefinition(sketchPoint("f2", "pb"), originAxis("x"), second, sketchLine("f1", "la")))}))),
                      "f3");
    };
    const Made y = made("y");
    checkVec(y.o, {2, -3, 0});
    checkVec(y.x, {1, 0, 0});
    checkVec(y.y, {0, 1, 0});
    checkVec(y.z, {0, 0, 1});
    const Made z = made("z");
    checkVec(z.x, {1, 0, 0});
    checkVec(z.y, {0, 0, -1});
    checkVec(z.z, {0, 1, 0});
}

TEST_CASE("coordinate system from three points: X to the second point, Y to the side of the third") {
    Client c;
    const Made box = axesOf(c.sync(boxDocument(Json::array({system("f3", pointsDefinition(corner("f2:end:p2"), corner("f2:end:p3"), corner("f2:end:p1")))}))), "f3");
    checkVec(box.o, {60, 0, 10});
    checkVec(box.x, {0, 1, 0});
    checkVec(box.y, {-1, 0, 0});
    checkVec(box.z, {0, 0, 1});

    const Made m = axesOf(c.sync(withoutBodies(tiltedSteps())), "f4");
    const gp_Pnt o(4, 3, 0), x(10, 0, 9), p(0, 8, 2);
    checkVec(m.o, {4, 3, 0});
    const gp_Dir toX(gp_Vec(o, x));
    checkVec(m.x, {toX.X(), toX.Y(), toX.Z()});
    // The plane point lies in the plane xy of the system, on the side of +Y.
    CHECK(std::abs(gp_Vec(o, p).Dot(gpOf(m.z))) < 1e-12);
    CHECK(gp_Vec(o, p).Dot(gpOf(m.y)) > 1.0);
}

TEST_CASE("coordinate system: edges of a body give the axes, and another coordinate system gives origin and axes") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({system("f3", axesDefinition(corner("f2:end:p3"), edge("f2:end:l3"), "z", edge("f2:lateral:p3"))),
                                                    system("f4", axesDefinition(part("f3", "origin"), part("f3", "y"), "z", part("f3", "x"))),
                                                    system("f5", pointsDefinition(part("f4", "origin"), originPoint(), corner("f2:end:p1")))})));
    const Made first = axesOf(r, "f3");
    checkVec(first.o, {60, 40, 10});
    CHECK(std::abs(first.x.x) == doctest::Approx(1.0));
    CHECK(std::abs(first.z.z) == doctest::Approx(1.0));
    const Made second = axesOf(r, "f4");
    checkVec(second.o, first.o);
    checkVec(second.x, first.y);
    checkVec(second.z, first.x);
    checkVec(second.y, first.z);
    checkVec(axesOf(r, "f5").o, first.o);
}

TEST_CASE("coordinate system fuzz: 20 random triples of points and 20 random pairs of axes give right-handed axes with an exact X") {
    std::mt19937 rng(20261207u);
    const auto uniform = [&](double lo, double hi) { return std::uniform_real_distribution<double>(lo, hi)(rng); };
    Client c;
    for (int i = 0; i < 20; ++i) {
        INFO("round " << i);
        // One point in each origin plane, so the triangle is tilted at random; the axes are the line from the first to the second point
        // and the line from the origin to the third.
        const gp_Pnt a(uniform(5, 90), uniform(5, 90), 0), b(uniform(-90, -5), 0, uniform(5, 90)), p(0, uniform(-90, -5), uniform(-90, -5));
        const bool asZ = i % 2 == 0, flip = i % 3 == 0;
        Json axes = axesDefinition(sketchPoint("f1", "pa"), Json{{"kind", "construction"}, {"step", "f5"}}, asZ ? "z" : "y", sketchLine("f4", "ld"));
        if (flip) axes["flipSecond"] = true;
        const Reply r = c.sync(withoutBodies(Json::array(
            {sketchStep("f1", onePoint("a", a.X(), a.Y()), "xy"), sketchStep("f2", onePoint("b", b.X(), b.Z()), "xz"), sketchStep("f3", onePoint("c", p.Y(), p.Z()), "yz"),
             sketchStep("f4", oneLine("d", 0, 0, p.Y(), p.Z()), "yz"), twoPointAxis("f5", sketchPoint("f1", "pa"), sketchPoint("f2", "pb")),
             system("f6", pointsDefinition(sketchPoint("f1", "pa"), sketchPoint("f2", "pb"), sketchPoint("f3", "pc"))), system("f7", axes)})));
        const gp_Dir x(gp_Vec(a, b));
        const Made points = axesOf(r, "f6");
        checkVec(points.o, {a.X(), a.Y(), a.Z()}, 1e-9);
        checkVec(points.x, {x.X(), x.Y(), x.Z()});
        CHECK(std::abs(gp_Vec(a, p).Dot(gpOf(points.z))) < 1e-9);
        CHECK(gp_Vec(a, p).Dot(gpOf(points.y)) > 0.0);

        // The second axis points to the side of the line and lies in the plane of X and the line.
        const Made lines = axesOf(r, "f7");
        checkVec(lines.x, {x.X(), x.Y(), x.Z()});
        const gp_Vec along = gp_Vec(0, p.Y(), p.Z()).Normalized() * (flip ? -1.0 : 1.0);
        CHECK(along.Dot(gpOf(asZ ? lines.z : lines.y)) > 0.0);
        CHECK(std::abs(along.Dot(gpOf(asZ ? lines.y : lines.z))) < 1e-9);
    }
}

// ---------------------------------------------------------------------------------------------- refusals

TEST_CASE("coordinate system refusal: parallel and nearly parallel axes are datum_degenerate with the angle between them") {
    Client c;
    const auto at = [&](double deg, bool flipX) {
        const double a = deg * std::numbers::pi / 180.0;
        Json definition = axesDefinition(originPoint(), originAxis("x"), "y", sketchLine("f1", "la"));
        if (flipX) definition["flipX"] = true;
        return c.sync(withoutBodies(Json::array({sketchStep("f1", oneLine("a", 0, 0, 100 * std::cos(a), 100 * std::sin(a))), system("f2", definition)})));
    };
    for (const double deg : {0.0, 180.0, 0.99, -0.99, 179.01}) {
        for (const bool flip : {false, true}) {
            INFO(deg << " deg, X turned: " << flip);
            const Reply r = at(deg, flip);
            checkProblem(r, "f2", "datum_degenerate", "its two axes are parallel or nearly parallel");
            CHECK(std::abs(valueOf(r, "f2", "angle") - std::min(std::abs(deg), 180.0 - std::abs(deg))) < 1e-6);
            CHECK(valueOf(r, "f2", "minimum") == doctest::Approx(1.0));
            CHECK(stepResult(r, "f2")["problem"]["reason"] == "axes_nearly_parallel");
        }
    }
    // Just over the limit it is built, with X exact all the same.
    for (const double deg : {1.01, -1.01, 178.99}) {
        INFO(deg << " deg");
        const Made m = axesOf(at(deg, false), "f2");
        checkVec(m.x, {1, 0, 0});
        checkVec(m.y, {0, deg > 0 ? 1.0 : -1.0, 0});
    }
}

TEST_CASE("coordinate system refusal: points in one place or on one line are datum_degenerate with the distance") {
    Client c;
    const auto with = [&](double xu, double xv, double pu, double pv) {
        return c.sync(withoutBodies(Json::array({sketchStep("f1", onePoint("a", xu, xv)), sketchStep("f2", onePoint("b", pu, pv)),
                                                 system("f3", pointsDefinition(originPoint(), sketchPoint("f1", "pa"), sketchPoint("f2", "pb")))})));
    };
    for (const Reply& r : {with(0, 0, 10, 5), with(10, 5, 0, 0), with(10, 5, 10, 5)}) {
        checkProblem(r, "f3", "datum_degenerate", "lie in one place");
        CHECK(stepResult(r, "f3")["problem"]["reason"] == "points_coincide");
    }
    const Reply onLine = with(10, 5, -20, -10);
    checkProblem(onLine, "f3", "datum_degenerate", "lie on one line");
    CHECK(stepResult(onLine, "f3")["problem"]["reason"] == "points_collinear");
    CHECK(valueOf(onLine, "f3", "distance") < 1e-6);
    // A little off the line is enough.
    CHECK(stateOf(with(10, 5, -20, -10.001), "f3") == "ok");
}

TEST_CASE("coordinate system refusal: an origin outside the model is extent_exceeded, whatever its axes are") {
    Client c;
    // Two systems one on the other, each 300 m further along X: the second origin would lie at 600 m.
    const auto at = [](const char* s, const char* p) { return axesDefinition(sketchPoint(s, p), originAxis("x"), "y", originAxis("y")); };
    Json doc = withoutBodies(Json::array({sketchStep("f1", onePoint("a", 300000, 0)), system("f2", at("f1", "pa")), sketchOn("f3", part("f2", "xy"), onePoint("b", 300000, 0)),
                                          system("f4", at("f3", "pb"))}));
    const Reply far = c.sync(doc);
    REQUIRE(stateOf(far, "f2") == "ok");
    REQUIRE(stateOf(far, "f3") == "ok");
    checkProblem(far, "f4", "extent_exceeded", "600000");
    CHECK(valueOf(far, "f4", "extent") == doctest::Approx(600000.0));
    CHECK(valueOf(far, "f4", "allowed") == doctest::Approx(static_cast<double>(protocol::kMaxModelExtentMm)));
    // Both wrong: the place is said first.
    stepOf(doc, "f4")["definition"]["secondAxis"] = originAxis("x");
    checkProblem(c.sync(doc), "f4", "extent_exceeded", "600000");
    stepOf(doc, "f3")["sketch"] = onePoint("b", 1000, 0);
    checkProblem(c.sync(doc), "f4", "datum_degenerate", "parallel");
}

TEST_CASE("coordinate system refusal: a curved edge is no axis (reference_unsuitable at its field)") {
    Client c;
    const auto with = [&](const Json& xAxis, const Json& secondAxis) {
        return c.sync(document(Json::array({sketchStep("f1", disc("a", 0, 0, 10)), profileExtrude("f2", "f1", "ca", 10, "newBody", "b1"),
                                            system("f3", axesDefinition(originPoint(), xAxis, "z", secondAxis))}),
                               Json::array({body("b1", "f2")})));
    };
    checkLost(with(originAxis("x"), edge("f2:end:ca")), "f3", "definition.secondAxis", "reference_unsuitable");
    checkLost(with(edge("f2:end:ca"), originAxis("z")), "f3", "definition.xAxis", "reference_unsuitable");
}

TEST_CASE("coordinate system refusal: a reference that can never fit, or to a step that is not earlier, is a bad document") {
    const Json plane{{"kind", "originPlane"}, {"plane", "xy"}};
    const std::pair<const char*, Json> rows[] = {{"definition.origin", axesDefinition(originAxis("x"), originAxis("x"), "y", originAxis("y"))},
                                                 {"definition.xAxis", axesDefinition(originPoint(), plane, "y", originAxis("y"))},
                                                 {"definition.secondAxis", axesDefinition(originPoint(), originAxis("x"), "y", originPoint())},
                                                 {"definition.origin", pointsDefinition(plane, originPoint(), originPoint())},
                                                 {"definition.xPoint", pointsDefinition(originPoint(), originAxis("x"), originPoint())},
                                                 {"definition.planePoint", pointsDefinition(originPoint(), originPoint(), part("f1", "x"))},
                                                 {"definition.origin", pointsDefinition(part("f2", "origin"), originPoint(), originPoint())},
                                                 {"definition.xPoint", pointsDefinition(originPoint(), part("f3", "origin"), originPoint())}};
    Client c;
    for (const auto& [field, definition] : rows) {
        const Reply r = c.sync(withoutBodies(Json::array({system("f1", modelAxes()), system("f2", definition), system("f3", modelAxes())})));
        INFO(definition.dump() << " -> " << r.header.dump());
        REQUIRE(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find(field) != std::string::npos);
    }
}

// ---------------------------------------------------------------------------------------------- states

TEST_CASE("coordinate system states: cached while nothing it reads changes; its name and eye are not read") {
    Client c;
    Json doc = boxDocument(Json::array({system("f3", axesDefinition(corner("f2:end:p3"), originAxis("x"), "y", originAxis("y")))}));
    CHECK_FALSE(stepResult(c.sync(doc), "f3").value("cached", false));
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f3").value("cached", false));
    checkVec(axesOf(again, "f3").o, {60, 40, 10});
    stepOf(doc, "f3")["name"] = "other";
    stepOf(doc, "f3")["visible"] = false;
    CHECK(stepResult(c.sync(doc), "f3").value("cached", false));
    stepOf(doc, "f3")["definition"]["flipX"] = true;
    const Reply turned = c.sync(doc);
    CHECK_FALSE(stepResult(turned, "f3").value("cached", false));
    checkVec(axesOf(turned, "f3").x, {-1, 0, 0});
}

TEST_CASE("coordinate system states: what stands on it fails and is suppressed with it") {
    Client c;
    Json doc = withoutBodies(Json::array({sketchStep("f1", onePoint("a", 10, 5)), system("f2", pointsDefinition(originPoint(), sketchPoint("f1", "pa"), originPoint())),
                                          sketchOn("f3", part("f2", "xz"), rectangle()), offsetPlane("f4", part("f2", "yz"), 5),
                                          system("f5", axesDefinition(part("f2", "origin"), originAxis("x"), "y", originAxis("y")))}));
    const Reply bad = c.sync(doc);
    checkProblem(bad, "f2", "datum_degenerate", "lie in one place");
    for (const char* id : {"f3", "f4", "f5"}) {
        INFO(id);
        CHECK(problemOf(bad, id) == "upstream_failed");
    }
    stepOf(doc, "f2")["definition"] = modelAxes();
    CHECK(c.sync(doc).header["outcome"] == "ok");
    stepOf(doc, "f2")["suppressed"] = true;
    const Reply off = c.sync(doc);
    for (const char* id : {"f2", "f3", "f4", "f5"}) {
        INFO(id);
        CHECK(stateOf(off, id) == "suppressed");
    }
}

TEST_CASE("coordinate system cancel: a cancel at any check ends the rebuild with cancelled, and the same model builds afterwards") {
    const Json msg{{"revision", 1}, {"document", withoutBodies(tiltedSteps())}, {"purpose", "commit"}};
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);
    int total = 0;
    {
        model::Model m;
        (void)m.sync(command, [&total] { return ++total, false; });
    }
    REQUIRE(total > 0);
    for (int stopAt = 1; stopAt <= total; ++stopAt) {
        INFO("cancelled at check " << stopAt << " of " << total);
        model::Model m;
        int calls = 0;
        try {
            (void)m.sync(command, [&calls, stopAt] { return ++calls == stopAt; });
            FAIL("the rebuild was not cancelled");
        } catch (const EngineError& e) {
            CHECK(e.code() == protocol::err::kCancelled);
        }
        protocol::ModelSyncCommand next = command;
        next.revision = 2;
        const auto answer = m.sync(next, [] { return false; });
        for (const auto& s : answer.message.steps) CHECK(s.state == "ok");
    }
}

// ---------------------------------------------------------------------------------------------- its parts in use

TEST_CASE("coordinate system in use: each of its seven parts is a reference of another step") {
    Client c;
    Json steps = tiltedSteps();
    steps.push_back(offsetPlane("f5", part("f4", "xy"), 3));
    steps.push_back(offsetPlane("f6", part("f4", "xz"), 3));
    steps.push_back(offsetPlane("f7", part("f4", "yz"), 3));
    steps.push_back(quarterTurn("f8", part("f4", "x"), part("f4", "xy")));
    steps.push_back(quarterTurn("f9", part("f4", "y"), part("f4", "xy")));
    steps.push_back(quarterTurn("f10", part("f4", "z"), part("f4", "yz")));
    steps.push_back(twoPointAxis("f11", part("f4", "origin"), originPoint()));
    const Reply r = c.sync(withoutBodies(steps));
    REQUIRE_MESSAGE(r.header["outcome"] == "ok", r.header["steps"].dump());
    const Made m = axesOf(r, "f4");
    const auto direction = [&](const char* id) { return vecOf(stepResult(r, id)["datum"]["direction"]); };
    const auto origin = [&](const char* id) { return vecOf(stepResult(r, id)["datum"]["origin"]); };
    checkVec(direction("f5"), m.z);
    checkVec(origin("f5"), m.o + m.z * 3.0);
    checkVec(direction("f6"), m.y * -1.0);
    checkVec(origin("f6"), m.o + m.y * -3.0);
    checkVec(direction("f7"), m.x);
    checkVec(origin("f7"), m.o + m.x * 3.0);
    // A quarter turn about each axis: Z about X is -Y, Z about Y is X, X about Z is Y.
    checkVec(direction("f8"), m.y * -1.0);
    checkVec(direction("f9"), m.x);
    checkVec(direction("f10"), m.y);
    for (const char* id : {"f8", "f9", "f10"}) checkVec(origin(id), m.o);
    checkVec(direction("f11"), m.o * (-1.0 / gpOf(m.o).Magnitude()));
}

TEST_CASE("coordinate system in use: a sketch on each of its planes has its origin there and the axes of the origin plane of that name") {
    Client c;
    struct Row {
        const char *plane, *sketch, *extrude, *body, *suffix;
    };
    const Row rows[] = {{"xy", "f5", "f6", "b1", "r"}, {"xz", "f7", "f8", "b2", "s"}, {"yz", "f9", "f10", "b3", "t"}};
    Json steps = tiltedSteps(), bodies = Json::array();
    for (const Row& row : rows) {
        const std::string s = row.suffix;
        steps.push_back(sketchOn(row.sketch, part("f4", row.plane), suffixed(rectangle(), s)));
        steps.push_back(profileExtrude(row.extrude, row.sketch, "l1" + s + ",l2" + s + ",l3" + s + ",l4" + s, 10, "newBody", row.body));
        bodies.push_back(body(row.body, row.extrude));
    }
    const Reply r = c.sync(document(steps, bodies));
    REQUIRE_MESSAGE(r.header["outcome"] == "ok", r.header["steps"].dump());
    const Made m = axesOf(r, "f4");
    const gp_Pnt o(m.o.x, m.o.y, m.o.z);
    const Vec3d axes[3][3] = {{m.x, m.y, m.z}, {m.x, m.z, m.y * -1.0}, {m.y, m.z, m.x}};
    for (std::size_t i = 0; i < 3; ++i) {
        const Row& row = rows[i];
        INFO(row.plane);
        const Json& frame = stepResult(r, row.sketch)["frame"];
        checkVec(vecOf(frame["origin"]), m.o);
        checkVec(vecOf(frame["u"]), axes[i][0]);
        checkVec(vecOf(frame["v"]), axes[i][1]);
        checkVec(vecOf(frame["normal"]), axes[i][2]);
        // The body stands there: the wall over the line l2 lies 60 mm along u, the one over l3 40 mm along v, the top 10 mm along the normal.
        const std::string e = row.extrude, s = row.suffix;
        const std::pair<std::string, double> faces[3] = {{e + ":side:l2" + s, 60.0}, {e + ":side:l3" + s, 40.0}, {e + ":end", 10.0}};
        for (std::size_t k = 0; k < 3; ++k) {
            INFO(faces[k].first);
            const FacePlane f = facePlaneOf(r, row.body, faces[k].first);
            checkVec({f.normal.X(), f.normal.Y(), f.normal.Z()}, axes[i][k]);
            CHECK(gp_Vec(o, f.point).Dot(gp_Vec(f.normal)) == doctest::Approx(faces[k].second).epsilon(1e-12));
        }
        CHECK(volumeOf(r, row.body) == doctest::Approx(24000.0));
    }
}
