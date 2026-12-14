// The 3D curve step through whole rebuilds, as a client sends it: the curve where two surfaces meet, sketch curves projected onto faces,
// a chain of edges, a smooth curve through points; the names of its pieces surviving a change of a dimension before it; sweep, pipe and
// loft along it; and a source that is gone failing the curve and every step on it by name.
//
// The box b1 is 60 x 40 x 10 from the origin (sketch f1, extrusion f2): its top face is f2:end (z = 10), its sides f2:side:l1 (y = 0),
// l2 (x = 60), l3 (y = 40), l4 (x = 0). The cylinder b2 stands on the xy plane around the z axis (sketch f3, extrusion f4), radius 15,
// height 30; its side face is f4:side:cc.
#include "features/curve3d_data.hpp"
#include "features/curve3d_ops.hpp"
#include "features/naming_fixture.hpp"
#include "features/rib_fixture.hpp"
#include "generated/protocol.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRep_Builder.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <gp_Circ.hxx>
#include <gp_Cylinder.hxx>
#include <gp_Pln.hxx>

#include <doctest/doctest.h>

#include <chrono>
#include <cmath>
#include <numbers>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;

Json curve3dStep(const std::string& id, const Json& definition) {
    return {{"id", id}, {"type", "curve3d"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", definition}};
}

Json originPlane(const std::string& plane) { return {{"kind", "originPlane"}, {"plane", plane}}; }
Json faceRef(const std::string& b, const std::string& f) { return {{"kind", "bodyFace"}, {"face", {{"body", b}, {"face", f}}}}; }
Json wholeBody(const std::string& b) { return {{"kind", "body"}, {"body", b}}; }
Json curveRef(const std::string& sketch, const std::string& c) { return {{"kind", "sketchCurve"}, {"sketch", sketch}, {"curve", c}}; }
Json edgeRef(const std::string& b, const std::string& e) { return {{"kind", "bodyEdge"}, {"edge", {{"body", b}, {"edge", e}}}}; }
Json sketchPoint(const std::string& sketch, const std::string& p) { return {{"kind", "sketchPoint"}, {"sketch", sketch}, {"point", p}}; }
Json curve3dRef(const std::string& step) { return {{"kind", "curve3d"}, {"step", step}}; }

// A circle around the origin; its ids carry the prefix (ids are unique in the whole document): <p>pc, <p>cc, <p>kc, <p>dc.
Json circleSketch(double r, const std::string& p = "") {
    return Json{{"points", Json::array({point(p + "pc", 0, 0)})},
                {"lines", Json::array()},
                {"circles", Json::array({{{"id", p + "cc"}, {"center", p + "pc"}, {"radius", r}, {"construction", false}}})},
                {"constraints", Json::array({constraint(p + "kc", "coincident", {p + "pc", "@origin"}), dimension(p + "dc", "radius", {p + "cc"}, mm(r))})}};
}

// Fixed points joined by lines in order: points <p>1.., lines <p>l1...
Json polyline(const std::string& p, const std::vector<std::pair<double, double>>& at) {
    Json s{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    for (std::size_t i = 0; i < at.size(); ++i) {
        const std::string q = p + std::to_string(i + 1);
        s["points"].push_back(point(q, at[i].first, at[i].second));
        s["constraints"].push_back(constraint("k" + q, "fix", {q}));
        if (i > 0) s["lines"].push_back(line(p + "l" + std::to_string(i), p + std::to_string(i), q));
    }
    return s;
}

// The box b1 (f1, f2) and the cylinder b2 (f3, f4) of the given radius and height, then the given steps.
Json twoBodies(const Json& steps, double radius = 15, double height = 30, double boxHeight = 10) {
    Json timeline = Json::array({sketchStep("f1", rectangle()), profileExtrude("f2", "f1", "l1,l2,l3,l4", boxHeight, "newBody", "b1"),
                                 sketchStep("f3", circleSketch(radius)), profileExtrude("f4", "f3", "cc", height, "newBody", "b2")});
    for (const Json& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2"), body("b2", "f4")}));
}

const Json& curveOf(const Reply& r, std::string_view step) {
    const Json& s = stepResult(r, step);
    INFO("step " << step << ": " << s.dump());
    REQUIRE(s["state"] == "ok");
    REQUIRE(s.contains("curve"));
    return s["curve"];
}

std::vector<std::string> pieceNames(const Json& curve) {
    std::vector<std::string> out;
    for (const Json& p : curve["pieces"]) out.push_back(p["name"].get<std::string>());
    return out;
}

// Every point of every piece passes the check.
template <class F>
void everyPoint(const Json& curve, F&& check) {
    for (const Json& p : curve["pieces"])
        for (const Json& q : p["points"]) check(q["x"].get<double>(), q["y"].get<double>(), q["z"].get<double>());
}

} // namespace

TEST_CASE("curve3d intersection: a face cut by a plane gives its lines, a body cut by a plane its closed outline") {
    Client c;
    SUBCASE("the cylinder side cut by the xz plane: two lines of 30, two separate parts") {
        const Reply r = c.sync(twoBodies(Json::array({curve3dStep("f9", {{"kind", "intersection"}, {"first", faceRef("b2", "f4:side:cc")}, {"second", originPlane("xz")}})})));
        const Json& curve = curveOf(r, "f9");
        CHECK(curve["chains"] == 2);
        CHECK(curve["closed"] == false);
        CHECK(curve["length"].get<double>() == doctest::Approx(60.0).epsilon(1e-6));
        CHECK(pieceNames(curve) == std::vector<std::string>{"f9:x:f4:side:cc+plane#1", "f9:x:f4:side:cc+plane#2"});
        everyPoint(curve, [](double x, double y, double) {
            CHECK(std::abs(y) < 1e-6);
            CHECK(std::abs(x) == doctest::Approx(15.0).epsilon(1e-6));
        });
    }
    SUBCASE("two whole bodies: the curve where the cylinder runs through the box") {
        const Reply r = c.sync(twoBodies(Json::array({curve3dStep("f9", {{"kind", "intersection"}, {"first", wholeBody("b2")}, {"second", wholeBody("b1")}})})));
        // The cylinder stands in the corner of the box at the origin: where they meet is a quarter circle on the top of the box (z = 10) and
        // the two lines where the cylinder side runs through the box sides x = 0 and y = 0.
        const Json& curve = curveOf(r, "f9");
        CHECK(curve["length"].get<double>() > 15.0 * kPi / 2.0 - 1e-6);
    }
    SUBCASE("two surfaces that do not meet: curve3d_empty with reason surfaces_miss") {
        Json plane = {{"id", "f8"},
                      {"type", "constructionPlane"},
                      {"name", "f8"},
                      {"component", "root"},
                      {"visible", true},
                      {"definition", {{"kind", "offset"}, {"plane", originPlane("xy")}, {"distance", mm(50)}}}};
        const Reply r = c.sync(twoBodies(Json::array({plane, curve3dStep("f9", {{"kind", "intersection"}, {"first", wholeBody("b2")}, {"second", {{"kind", "construction"}, {"step", "f8"}}}})})));
        const Json& s = stepResult(r, "f9");
        REQUIRE(s["state"] == "error");
        CHECK(s["problem"]["code"] == "curve3d_empty");
        CHECK(s["problem"]["reason"] == "surfaces_miss");
    }
    SUBCASE("a body cut by a construction plane: one closed circle") {
        Json plane = {{"id", "f8"},
                      {"type", "constructionPlane"},
                      {"name", "f8"},
                      {"component", "root"},
                      {"visible", true},
                      {"definition", {{"kind", "offset"}, {"plane", originPlane("xy")}, {"distance", mm(20)}}}};
        const Reply r = c.sync(twoBodies(Json::array({plane, curve3dStep("f9", {{"kind", "intersection"}, {"first", wholeBody("b2")}, {"second", {{"kind", "construction"}, {"step", "f8"}}}})})));
        const Json& curve = curveOf(r, "f9");
        CHECK(curve["chains"] == 1);
        CHECK(curve["closed"] == true);
        CHECK(curve["length"].get<double>() == doctest::Approx(30.0 * kPi).epsilon(1e-6));
        everyPoint(curve, [](double x, double y, double z) {
            CHECK(z == doctest::Approx(20.0).epsilon(1e-9));
            CHECK(std::hypot(x, y) == doctest::Approx(15.0).epsilon(1e-4));
        });
    }
}

TEST_CASE("curve3d intersection: two planes are refused by the document check") {
    Client c;
    const Reply r = c.sync(twoBodies(Json::array({curve3dStep("f9", {{"kind", "intersection"}, {"first", originPlane("xz")}, {"second", originPlane("yz")}})})));
    CHECK(r.header["type"] == "error");
    CHECK(r.header["code"] == "bad_document");
    CHECK(r.header["message"].get<std::string>().find("plane") != std::string::npos);
}

TEST_CASE("curve3d projection: a sketch line laid onto the cylinder along its sketch normal and onto the box top perpendicular to it") {
    Client c;
    SUBCASE("along the sketch normal: both sides of the cylinder are hit") {
        // The sketch on yz (u = +y, v = +z, normal +x): a line from (y -10, z 5) to (y 10, z 5).
        Json timeline = Json::array({sketchStep("f5", polyline("s", {{-10, 5}, {10, 5}}), "yz"),
                                     curve3dStep("f9", {{"kind", "projection"}, {"curves", Json::array({curveRef("f5", "sl1")})}, {"faces", Json::array({faceRef("b2", "f4:side:cc")})}, {"direction", "sketch"}})});
        const Reply r = c.sync(twoBodies(timeline));
        const Json& curve = curveOf(r, "f9");
        CHECK(curve["chains"] == 2);
        // The seam of the cylinder (at +x) cuts the front hit in two: three pieces in two chains, named by their middles.
        CHECK(pieceNames(curve) == std::vector<std::string>{"f9:p:f5/sl1#1", "f9:p:f5/sl1#2", "f9:p:f5/sl1#3"});
        everyPoint(curve, [](double x, double y, double z) {
            CHECK(z == doctest::Approx(5.0).epsilon(1e-6));
            CHECK(std::hypot(x, y) == doctest::Approx(15.0).epsilon(1e-4));
        });
        // Each chain runs the way the line runs (y growing).
        for (const Json& p : curve["pieces"]) CHECK(p["points"].back()["y"].get<double>() > p["points"].front()["y"].get<double>());
    }
    SUBCASE("perpendicular to the face: the line on the xy plane laid onto the box top at z = 10") {
        Json timeline = Json::array({sketchStep("f5", polyline("s", {{50, 10}, {10, 30}}), "xy"),
                                     curve3dStep("f9", {{"kind", "projection"}, {"curves", Json::array({curveRef("f5", "sl1")})}, {"faces", Json::array({faceRef("b1", "f2:end")})}, {"direction", "normal"}})});
        const Reply r = c.sync(twoBodies(timeline));
        const Json& curve = curveOf(r, "f9");
        CHECK(curve["chains"] == 1);
        CHECK(curve["length"].get<double>() == doctest::Approx(std::hypot(40.0, 20.0)).epsilon(1e-6));
        CHECK(pieceNames(curve) == std::vector<std::string>{"f9:p:f5/sl1"});
        const Json& points = curve["pieces"][0]["points"];
        CHECK(points.front()["x"].get<double>() == doctest::Approx(50.0));
        CHECK(points.back()["x"].get<double>() == doctest::Approx(10.0));
        everyPoint(curve, [](double, double, double z) { CHECK(z == doctest::Approx(10.0).epsilon(1e-9)); });
    }
    SUBCASE("a line beside every face: curve3d_empty with reason projection_misses") {
        Json timeline = Json::array({sketchStep("f5", polyline("s", {{100, 100}, {120, 100}}), "xy"),
                                     curve3dStep("f9", {{"kind", "projection"}, {"curves", Json::array({curveRef("f5", "sl1")})}, {"faces", Json::array({faceRef("b1", "f2:end")})}, {"direction", "sketch"}})});
        const Reply r = c.sync(twoBodies(timeline));
        const Json& s = stepResult(r, "f9");
        REQUIRE(s["state"] == "error");
        CHECK(s["problem"]["code"] == "curve3d_empty");
        CHECK(s["problem"]["reason"] == "projection_misses");
    }
}

TEST_CASE("curve3d edges: a chain of box edges in the order chosen, as one curve") {
    Client c;
    // The top edges of the box are named after the top face and the sketch line under them (f2:end:l1 ...); they are there in the model.
    const Reply probe = c.sync(twoBodies(Json::array()));
    const std::set<std::string> edges = edgeNames(probe, "b1");
    std::vector<std::string> top;
    for (const char* side : {"l1", "l2", "l3"})
        if (edges.count(std::string("f2:end:") + side)) top.push_back(std::string("f2:end:") + side);
    REQUIRE(top.size() == 3);
    const Reply r = c.sync(twoBodies(Json::array({curve3dStep("f9", {{"kind", "edges"}, {"edges", Json::array({edgeRef("b1", top[0]), edgeRef("b1", top[1]), edgeRef("b1", top[2])})}})})));
    const Json& curve = curveOf(r, "f9");
    CHECK(curve["chains"] == 1);
    CHECK(curve["closed"] == false);
    CHECK(curve["length"].get<double>() == doctest::Approx(60.0 + 40.0 + 60.0).epsilon(1e-9));
    CHECK(pieceNames(curve) == std::vector<std::string>{"f9:e:" + top[0], "f9:e:" + top[1], "f9:e:" + top[2]});
    everyPoint(curve, [](double, double, double z) { CHECK(z == doctest::Approx(10.0)); });
    SUBCASE("edges that do not meet end to end are refused by the chain rules, never joined by a guess") {
        const Reply gap = c.sync(twoBodies(Json::array({curve3dStep("f9", {{"kind", "edges"}, {"edges", Json::array({edgeRef("b1", top[0]), edgeRef("b1", top[2])})}})})));
        CHECK(stepResult(gap, "f9")["state"] == "error");
    }
}

TEST_CASE("curve3d points: a smooth curve through sketch points in order, open and closed") {
    Client c;
    // Points on the xy sketch and on the xz sketch: (0, 0, 0), (20, 10, 0), (40, 0, 0) and (20, 0, 30).
    Json timeline = Json::array({sketchStep("f5", polyline("s", {{0, 0}, {20, 10}, {40, 0}}), "xy"), sketchStep("f6", polyline("t", {{20, 30}}), "xz")});
    Json points = Json::array({sketchPoint("f5", "s1"), sketchPoint("f5", "s2"), sketchPoint("f5", "s3"), sketchPoint("f6", "t1")});
    timeline.push_back(curve3dStep("f9", {{"kind", "points"}, {"points", points}}));
    SUBCASE("open: from the first point to the last") {
        const Reply r = c.sync(twoBodies(timeline));
        const Json& curve = curveOf(r, "f9");
        CHECK(pieceNames(curve) == std::vector<std::string>{"f9:s"});
        CHECK(curve["closed"] == false);
        const Json& p = curve["pieces"][0]["points"];
        CHECK(p.front()["x"].get<double>() == doctest::Approx(0.0));
        CHECK(p.back()["z"].get<double>() == doctest::Approx(30.0).epsilon(1e-9));
        // The xz sketch: its v is z, its u is x; its normal is -y.
        CHECK(p.back()["x"].get<double>() == doctest::Approx(20.0).epsilon(1e-9));
    }
    SUBCASE("closed: back to the first point") {
        timeline.back()["definition"]["closed"] = true;
        const Reply r = c.sync(twoBodies(timeline));
        const Json& curve = curveOf(r, "f9");
        CHECK(curve["closed"] == true);
        const Json& p = curve["pieces"][0]["points"];
        CHECK(std::hypot(p.front()["x"].get<double>() - p.back()["x"].get<double>(), p.front()["z"].get<double>() - p.back()["z"].get<double>()) < 1e-6);
    }
    SUBCASE("a point given twice: reference_unsuitable with reason curve3d_points_coincide and the numbers of both") {
        timeline.back()["definition"]["points"][2] = sketchPoint("f5", "s1");
        const Reply r = c.sync(twoBodies(timeline));
        const Json& s = stepResult(r, "f9");
        REQUIRE(s["state"] == "error");
        CHECK(s["problem"]["code"] == "reference_unsuitable");
        CHECK(s["problem"]["reason"] == "curve3d_points_coincide");
        CHECK(s["problem"]["values"]["first"] == 1);
        CHECK(s["problem"]["values"]["second"] == 3);
    }
}

TEST_CASE("curve3d naming: the pieces keep their names when a dimension before the curve changes") {
    Client c;
    const Json step = curve3dStep("f9", {{"kind", "intersection"}, {"first", faceRef("b2", "f4:side:cc")}, {"second", originPlane("xz")}});
    const Reply before = c.sync(twoBodies(Json::array({step}), 15, 30));
    const Reply after = c.sync(twoBodies(Json::array({step}), 22, 45));
    CHECK(pieceNames(curveOf(before, "f9")) == pieceNames(curveOf(after, "f9")));
    CHECK(curveOf(after, "f9")["length"].get<double>() == doctest::Approx(90.0).epsilon(1e-6));
    everyPoint(curveOf(after, "f9"), [](double x, double, double) { CHECK(std::abs(x) == doctest::Approx(22.0).epsilon(1e-6)); });
}

TEST_CASE("curve3d along: a sweep, a pipe and a loft take the curve whole and survive a change before it") {
    Client c;
    // The path: the curve of the edges kind from one vertical sketch line (xz sketch, x = 0, z 0..50).
    const Json path = sketchStep("f5", polyline("s", {{0, 0}, {0, 50}}), "xz");
    const Json curve = curve3dStep("f6", {{"kind", "edges"}, {"edges", Json::array({curveRef("f5", "sl1")})}});
    SUBCASE("sweep: a disc of radius 5 along it") {
        Json disc = sketchStep("f7", circleSketch(5, "d"), "xy");
        Json sweep{{"id", "f8"},
                   {"type", "sweep"},
                   {"name", "f8"},
                   {"component", "root"},
                   {"profiles", Json::array({{{"sketch", "f7"}, {"region", "dcc"}}})},
                   {"path", Json::array({curve3dRef("f6")})},
                   {"orientation", "frenet"},
                   {"operation", "newBody"},
                   {"body", "b3"}};
        Json doc = twoBodies(Json::array({path, curve, disc, sweep}));
        doc["components"][0]["bodies"].push_back(body("b3", "f8"));
        const Reply r = c.sync(doc);
        REQUIRE_MESSAGE(r.header["type"] != "error", r.header.dump());
        REQUIRE_MESSAGE(stepResult(r, "f8")["state"] == "ok", stepResult(r, "f8").dump());
        CHECK(volumeOf(r, "b3") == doctest::Approx(kPi * 25.0 * 50.0).epsilon(1e-6));
        const std::set<std::string> faces = faceNames(r, "b3");
        INFO("faces of the sweep: " << Json(faces).dump());
        CHECK(faces.count("f8:side:dcc:f6:e:f5/sl1") == 1);
        // A longer path: the side keeps its name.
        doc["timeline"][4]["sketch"] = polyline("s", {{0, 0}, {0, 70}});
        const Reply longer = c.sync(doc);
        REQUIRE(stepResult(longer, "f8")["state"] == "ok");
        CHECK(volumeOf(longer, "b3") == doctest::Approx(kPi * 25.0 * 70.0).epsilon(1e-6));
        CHECK(faceNames(longer, "b3") == faces);
    }
    SUBCASE("pipe: a round section of 10 along it") {
        Json pipe{{"id", "f8"},   {"type", "pipe"},  {"name", "f8"},         {"component", "root"}, {"path", Json::array({curve3dRef("f6")})},
                  {"section", "circular"}, {"sectionSize", mm(10)}, {"hollow", false}, {"operation", "newBody"}, {"body", "b3"}};
        Json doc = twoBodies(Json::array({path, curve, pipe}));
        doc["components"][0]["bodies"].push_back(body("b3", "f8"));
        const Reply r = c.sync(doc);
        REQUIRE_MESSAGE(r.header["type"] != "error", r.header.dump());
        REQUIRE_MESSAGE(stepResult(r, "f8")["state"] == "ok", stepResult(r, "f8").dump());
        CHECK(volumeOf(r, "b3") == doctest::Approx(kPi * 25.0 * 50.0).epsilon(1e-4));
    }
    SUBCASE("loft: a rail of the points kind through two corners of the sections") {
        // Square 40 on xy (f10) to square 40 on the plane at height 60 (f11, sketch f12); the rail runs through the corner (20, 20) of both.
        Json squares = Json::array();
        const auto square = [](const std::string& p) { return polyline(p, {{-20, -20}, {20, -20}, {20, 20}, {-20, 20}, {-20, -20}}); };
        Json sa = square("ra"), sb = square("rb");
        // Close each square on its first point instead of a fifth point.
        for (Json* s : {&sa, &sb}) {
            (*s)["points"].erase(4);
            (*s)["constraints"].erase(4);
            (*s)["lines"][3]["p2"] = (*s)["lines"][0]["p1"];
        }
        Json plane = {{"id", "f11"},
                      {"type", "constructionPlane"},
                      {"name", "f11"},
                      {"component", "root"},
                      {"visible", true},
                      {"definition", {{"kind", "offset"}, {"plane", originPlane("xy")}, {"distance", mm(60)}}}};
        Json onPlane = {{"id", "f12"},
                        {"type", "sketch"},
                        {"name", "f12"},
                        {"component", "root"},
                        {"visible", true},
                        {"plane", {{"kind", "construction"}, {"step", "f11"}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}}},
                        {"sketch", sb}};
        Json rail = curve3dStep("f13", {{"kind", "points"}, {"points", Json::array({sketchPoint("f10", "ra3"), sketchPoint("f12", "rb3")})}});
        Json loft{{"id", "f14"},
                  {"type", "loft"},
                  {"name", "f14"},
                  {"component", "root"},
                  {"sections", Json::array({{{"profile", {{"sketch", "f10"}, {"region", "ral1,ral2,ral3,ral4"}}}}, {{"profile", {{"sketch", "f12"}, {"region", "rbl1,rbl2,rbl3,rbl4"}}}}})},
                  {"ruled", false},
                  {"closed", false},
                  {"guide", "rails"},
                  {"rails", Json::array({{{"curves", Json::array({curve3dRef("f13")})}}})},
                  {"operation", "newBody"},
                  {"body", "b3"}};
        Json doc = twoBodies(Json::array({sketchStep("f10", sa, "xy"), plane, onPlane, rail, loft}));
        doc["components"][0]["bodies"].push_back(body("b3", "f14"));
        const Reply r = c.sync(doc);
        REQUIRE_MESSAGE(r.header["type"] != "error", r.header.dump());
        REQUIRE_MESSAGE(stepResult(r, "f14")["state"] == "ok", stepResult(r, "f13").dump() << " " << stepResult(r, "f14").dump());
        CHECK(volumeOf(r, "b3") == doctest::Approx(40.0 * 40.0 * 60.0).epsilon(1e-3));
    }
}

TEST_CASE("curve3d broken: a face that is gone fails the curve by name, and the sweep on it with upstream_failed") {
    Client c;
    const Json path = curve3dStep("f6", {{"kind", "intersection"}, {"first", faceRef("b2", "f4:side:nothere")}, {"second", originPlane("xz")}});
    Json pipe{{"id", "f8"},   {"type", "pipe"},  {"name", "f8"},         {"component", "root"}, {"path", Json::array({curve3dRef("f6")})},
              {"section", "circular"}, {"sectionSize", mm(4)}, {"hollow", false}, {"operation", "newBody"}, {"body", "b3"}};
    Json doc = twoBodies(Json::array({path, pipe}));
    doc["components"][0]["bodies"].push_back(body("b3", "f8"));
    const Reply r = c.sync(doc);
    checkLost(r, "f6", "definition.first.face");
    CHECK(problemOf(r, "f8") == "upstream_failed");
    SUBCASE("a curve of two separate parts is no path: curve3d_separate") {
        doc["timeline"][4]["definition"]["first"] = faceRef("b2", "f4:side:cc");
        const Reply two = c.sync(doc);
        REQUIRE(stateOf(two, "f6") == "ok");
        const Json& s = stepResult(two, "f8");
        REQUIRE(s["state"] == "error");
        CHECK(s["problem"]["code"] == "reference_unsuitable");
        CHECK(s["problem"]["reason"] == "curve3d_separate");
    }
}

TEST_CASE("curve3d kernel: pieces are put in order where they meet, from the end that comes first, and never across a fork") {
    using namespace hc::features;
    const auto seg = [](gp_Pnt a, gp_Pnt b, const char* name) { return Curve3dPiece{name, BRepBuilderAPI_MakeEdge(a, b).Edge()}; };
    SUBCASE("three pieces given out of order and direction make one chain from (0, 0, 0)") {
        const curve3d::Made m = curve3d::ordered({seg(gp_Pnt(10, 0, 0), gp_Pnt(10, 10, 0), "b"), seg(gp_Pnt(20, 10, 0), gp_Pnt(10, 10, 0), "c"), seg(gp_Pnt(10, 0, 0), gp_Pnt(0, 0, 0), "a")});
        CHECK(m.chains == 1);
        CHECK(m.closed == false);
        REQUIRE(m.pieces.size() == 3);
        CHECK(m.pieces[0].name == "a");
        CHECK(m.pieces[1].name == "b");
        CHECK(m.pieces[2].name == "c");
    }
    SUBCASE("a closed triangle is one closed chain") {
        const curve3d::Made m = curve3d::ordered({seg(gp_Pnt(0, 0, 0), gp_Pnt(10, 0, 0), "a"), seg(gp_Pnt(0, 10, 0), gp_Pnt(10, 0, 0), "b"), seg(gp_Pnt(0, 10, 0), gp_Pnt(0, 0, 0), "c")});
        CHECK(m.chains == 1);
        CHECK(m.closed == true);
    }
    SUBCASE("three pieces meeting in one point are three chains") {
        const curve3d::Made m = curve3d::ordered({seg(gp_Pnt(0, 0, 0), gp_Pnt(10, 0, 0), "a"), seg(gp_Pnt(0, 0, 0), gp_Pnt(0, 10, 0), "b"), seg(gp_Pnt(0, 0, 0), gp_Pnt(0, 0, 10), "c")});
        CHECK(m.chains == 3);
        CHECK(m.closed == false);
    }
    SUBCASE("the display polyline: a quarter arc stays within 0.01 mm and keeps its direction") {
        const gp_Circ circle(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 100.0);
        const TopoDS_Edge arc = BRepBuilderAPI_MakeEdge(circle, 0.0, kPi / 2).Edge();
        curve3d::Made m;
        m.pieces = {{"q", TopoDS::Edge(arc.Reversed())}};
        m.chains = 1;
        const protocol::Curve3dShape s = curve3d::shapeOf(m);
        REQUIRE(s.pieces.size() == 1);
        const auto& p = s.pieces[0].points;
        REQUIRE(p.size() >= 3);
        CHECK(p.front().y == doctest::Approx(100.0));
        CHECK(p.back().x == doctest::Approx(100.0));
        for (std::size_t i = 0; i + 1 < p.size(); ++i) {
            const double mx = (p[i].x + p[i + 1].x) / 2, my = (p[i].y + p[i + 1].y) / 2;
            CHECK(100.0 - std::hypot(mx, my) <= 0.0101);
        }
        CHECK(s.length == doctest::Approx(50.0 * kPi));
    }
}

// ------------------------------------------------------------------------------------------------ order of the pieces, many pieces, cancelling

namespace {

TopoDS_Edge segmentEdge(gp_Pnt a, gp_Pnt b) { return BRepBuilderAPI_MakeEdge(a, b).Edge(); }

} // namespace

TEST_CASE("curve3d kernel: pieces of thousands of separate chains are put in order in a moment, from the end that comes first") {
    using namespace hc::features;
    // 3000 separate segments of 1 mm, 3 mm apart along x, given in reverse order and every other one turned round: 3000 chains, each a free end
    // pair. A search of all ends for every end (the first version) is hundreds of millions of distance checks per chain.
    constexpr int kCount = 3000;
    std::vector<Curve3dPiece> pieces;
    for (int i = kCount - 1; i >= 0; --i) {
        const gp_Pnt a(3.0 * i, 0, 0), b(3.0 * i + 1.0, 0, 0);
        pieces.push_back({"p" + std::to_string(i), i % 2 ? segmentEdge(a, b) : segmentEdge(b, a)});
    }
    const auto t0 = std::chrono::steady_clock::now();
    const curve3d::Made m = curve3d::ordered(std::move(pieces));
    const double seconds = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
    CHECK(seconds < 5.0);
    CHECK(m.chains == kCount);
    REQUIRE(m.pieces.size() == static_cast<std::size_t>(kCount));
    REQUIRE(m.starts.size() == static_cast<std::size_t>(kCount));
    for (int i = 0; i < kCount; ++i) {
        CHECK(m.starts[static_cast<std::size_t>(i)] == static_cast<std::size_t>(i));
        CHECK(m.pieces[static_cast<std::size_t>(i)].name == "p" + std::to_string(i));
    }
}

TEST_CASE("curve3d intersection: a plate with 400 holes cut by a plane gives the outline and 400 circles, one chain each") {
    using namespace hc::features;
    constexpr int kSide = 20;  // 20 x 20 holes
    constexpr double kPitch = 20.0;
    BRepPrimAPI_MakeBox boxMaker(gp_Pnt(0, 0, 0), kSide * kPitch, kSide * kPitch, 10.0);
    const TopoDS_Shape box = boxMaker.Shape();
    TopoDS_Compound cylinders;
    BRep_Builder builder;
    builder.MakeCompound(cylinders);
    for (int i = 0; i < kSide; ++i)
        for (int j = 0; j < kSide; ++j)
            builder.Add(cylinders, BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt((i + 0.5) * kPitch, (j + 0.5) * kPitch, -1.0), gp_Dir(0, 0, 1)), 4.0, 12.0).Shape());
    BRepAlgoAPI_Cut cut(box, cylinders);
    REQUIRE(cut.IsDone());
    curve3d::Surface plate;
    int n = 0;
    for (TopExp_Explorer ex(cut.Shape(), TopAbs_FACE); ex.More(); ex.Next()) plate.faces.push_back({"p" + std::to_string(++n), TopoDS::Face(ex.Current())});
    REQUIRE(n == 6 + kSide * kSide);
    curve3d::Surface plane;
    plane.plane = gp_Pln(gp_Pnt(0, 0, 5), gp_Dir(0, 0, 1));

    const auto t0 = std::chrono::steady_clock::now();
    const curve3d::Outcome out = curve3d::intersect(plate, plane, "f9", "3D curve f9", {});
    const double seconds = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
    REQUIRE_MESSAGE(out.curve.has_value(), (out.problem ? out.problem->message : std::string("no problem")));
    // The four sides of the plate make one closed outline, each hole one closed circle.
    CHECK(out.curve->chains == 1 + kSide * kSide);
    CHECK(out.curve->starts.size() == static_cast<std::size_t>(out.curve->chains));
    CHECK(out.curve->closed == false);
    CHECK(seconds < 60.0);
    double length = 0;
    for (const protocol::Curve3dPiece& p : curve3d::shapeOf(*out.curve).pieces)
        for (std::size_t i = 0; i + 1 < p.points.size(); ++i)
            length += std::sqrt(std::pow(p.points[i + 1].x - p.points[i].x, 2) + std::pow(p.points[i + 1].y - p.points[i].y, 2) + std::pow(p.points[i + 1].z - p.points[i].z, 2));
    CHECK(length == doctest::Approx(4 * kSide * kPitch + kSide * kSide * 2 * kPi * 4.0).epsilon(1e-3));
}

TEST_CASE("curve3d kernel: ordering stops when the work is cancelled, at the start and while it runs") {
    using namespace hc::features;
    std::vector<Curve3dPiece> pieces;
    for (int i = 0; i < 2000; ++i) pieces.push_back({"p" + std::to_string(i), segmentEdge(gp_Pnt(3.0 * i, 0, 0), gp_Pnt(3.0 * i + 1.0, 0, 0))});
    SUBCASE("cancelled before it starts") {
        try {
            curve3d::ordered(pieces, [] { return true; }, "3D curve f9");
            FAIL("no cancel");
        } catch (const EngineError& e) {
            CHECK(e.code() == protocol::err::kCancelled);
            CHECK(std::string(e.what()).find("3D curve f9") != std::string::npos);
        }
    }
    SUBCASE("cancelled after a number of checks: the ordering asks again and again, it does not run to its end before it looks") {
        int asked = 0;
        CHECK_THROWS_AS(curve3d::ordered(pieces, [&] { return ++asked > 5; }), EngineError);
        CHECK(asked == 6);
    }
    SUBCASE("never cancelled: the same pieces are ordered") { CHECK(curve3d::ordered(pieces, [] { return false; }).chains == 2000); }
}

TEST_CASE("curve3d kernel: where two chains meet in a point of three ends, ordered says where each starts") {
    using namespace hc::features;
    // A leaves (0, 0, 0) for the point N = (10, 0, 0); the loop L starts and ends at N: three ends meet at N. A chain stops at such a point, and the
    // loop, which has no free end, starts a chain of its own at N: it touches the end of the chain before it, with no gap between the two.
    const gp_Pnt n(10, 0, 0);
    const TopoDS_Edge loop = BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(15, 0, 0), gp_Dir(0, 0, 1), gp_Dir(-1, 0, 0)), 5.0)).Edge();
    const curve3d::Made m = curve3d::ordered({{"a", segmentEdge(gp_Pnt(0, 0, 0), n)}, {"loop", loop}});
    CHECK(m.chains == 2);
    CHECK(m.closed == false);
    REQUIRE(m.pieces.size() == 2);
    CHECK(m.pieces[0].name == "a");
    CHECK(m.pieces[1].name == "loop");
    CHECK(m.starts == std::vector<std::size_t>{0, 1});
}

TEST_CASE("curve3d projection: chains that meet in one point are turned each by its own source, not as one") {
    using namespace hc::features;
    // The face z = 0. Source a is a line from the point N = (10, 0, 0) towards (0, 0, 0); source l is a circle round (15, 0, 0) that starts at N
    // and runs on in its own direction. Three ends meet at N, so the projection gives two chains that touch there: a chain of a, which the
    // ordering turns to run from its free end (0, 0, 0) to N, against its source, and a chain of l. Each chain follows its own source.
    const gp_Pnt n(10, 0, 0);
    const TopoDS_Edge a = segmentEdge(n, gp_Pnt(0, 0, 0));
    const TopoDS_Edge l = BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(15, 0, 0), gp_Dir(0, 0, 1), gp_Dir(-1, 0, 0)), 5.0)).Edge();
    const std::vector<curve3d::NamedFace> faces{{"floor", BRepBuilderAPI_MakeFace(gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), -50, 50, -50, 50).Face()}};
    const gp_Dir up(0, 0, 1);
    const curve3d::Outcome out = curve3d::project({{"sa", a, up}, {"sl", l, up}}, faces, true, "f9", "3D curve f9", {});
    REQUIRE_MESSAGE(out.curve.has_value(), (out.problem ? out.problem->message : std::string("no problem")));
    const protocol::Curve3dShape shape = curve3d::shapeOf(*out.curve);
    CHECK(out.curve->chains == 2);
    const protocol::Curve3dPiece* pa = nullptr;
    const protocol::Curve3dPiece* pl = nullptr;
    for (const protocol::Curve3dPiece& p : shape.pieces) {
        if (p.name.find(":p:sa") != std::string::npos) pa = &p;
        if (p.name.find(":p:sl") != std::string::npos) pl = &p;
    }
    REQUIRE(pa != nullptr);
    REQUIRE(pl != nullptr);
    // a runs the way its source runs, from N to the origin.
    CHECK(pa->points.front().x == doctest::Approx(10.0).epsilon(1e-6));
    CHECK(pa->points.back().x == doctest::Approx(0.0).epsilon(1e-6));
    // l leaves N the way its source does: the circle runs counter-clockwise seen from +z about (15, 0), at N towards -y.
    REQUIRE(pl->points.size() >= 3);
    CHECK(pl->points.front().x == doctest::Approx(10.0).epsilon(1e-6));
    CHECK(pl->points[1].y < pl->points.front().y);
}

TEST_CASE("curve3d edges: links with the same name on two bodies get the body in front, the others keep their name") {
    using namespace hc::features;
    const std::vector<std::string> names = curve3d::linkPieceNames("f9", {{"f2:end:l1", "b1", "", ""}, {"f2:end:l1", "b3", "", ""}, {"f2:end:l2", "b1", "", ""}, {"l1", "", "f5", ""}, {"f6:x:a+plane", "", "", "f6"}});
    CHECK(names == std::vector<std::string>{"f9:e:b1/f2:end:l1", "f9:e:b3/f2:end:l1", "f9:e:f2:end:l2", "f9:e:f5/l1", "f9:e:f6:x:a+plane"});
    // One link of a name is the name as it was, so choosing a second edge of another name never renames the first.
    CHECK(curve3d::linkPieceNames("f9", {{"f2:end:l1", "b1", "", ""}}) == std::vector<std::string>{"f9:e:f2:end:l1"});
    // A sketch curve and an edge never share a name (the sketch id is part of it), whatever their curve ids are.
    CHECK(curve3d::linkPieceNames("f9", {{"l1", "", "f5", ""}, {"l1", "", "f7", ""}}) == std::vector<std::string>{"f9:e:f5/l1", "f9:e:f7/l1"});
}

TEST_CASE("rib on a 3D curve: moving a point the curve is made of moves the rib; the rib is not taken from the cache") {
    // The L bracket (floor 0..60 x 0..5, wall 0..5 x 0..60, y -10..10), a smooth curve through three points of the xz plane from the wall to the
    // floor (a 3D curve of the points kind) and a rib along it. The middle point is the one that moves.
    const auto document = [](double midX, double midZ) {
        Json points = Json::array();
        Json constraints = Json::array();
        for (const auto& [id, at] : std::vector<std::pair<std::string, std::pair<double, double>>>{{"s1", {5, 40}}, {"s2", {midX, midZ}}, {"s3", {40, 5}}}) {
            points.push_back(point(id, at.first, at.second));
            constraints.push_back(constraint("k" + id, "fix", {id}));
        }
        Json sketch = sketchStep("f3", Json{{"points", points}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", constraints}}, "xz");
        Json curve = curve3dStep("f4", {{"kind", "points"}, {"points", Json::array({sketchPoint("f3", "s1"), sketchPoint("f3", "s2"), sketchPoint("f3", "s3")})}});
        Json rib = ribfx::ribStep("f5", "f3", "l1");
        rib["curves"] = Json::array({curve3dRef("f4")});
        return ribfx::bracketDocument(Json::array({sketch, curve, rib}));
    };
    Client c;
    const Reply first = c.sync(document(24, 24));
    REQUIRE_MESSAGE(first.header["outcome"] == "ok", first.header.dump());
    INFO(stepResult(first, "f5").dump());
    REQUIRE(stateOf(first, "f4") == "ok");
    REQUIRE(stateOf(first, "f5") == "ok");
    const double before = volumeOf(first, "b1");
    CHECK(before > ribfx::kBracket + 100.0);
    // The same engine, the point moved: the cache holds the first rib, whose key must have changed with the curve.
    const Reply moved = c.sync(document(14, 14));
    REQUIRE(stateOf(moved, "f4") == "ok");
    REQUIRE(stateOf(moved, "f5") == "ok");
    Client fresh;
    const Reply expected = fresh.sync(document(14, 14));
    REQUIRE(stateOf(expected, "f5") == "ok");
    CHECK(volumeOf(expected, "b1") != doctest::Approx(before).epsilon(1e-6));
    CHECK(volumeOf(moved, "b1") == doctest::Approx(volumeOf(expected, "b1")).epsilon(1e-9));
    CHECK(stepResult(moved, "f5")["cached"] == false);
}
