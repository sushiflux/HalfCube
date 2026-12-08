// The direction of the axis of a round face that other steps turn around or count along (naming/face_direction.hpp): it belongs to the name of the
// face. It turns with the body that has the face, through a whole turn and without ever changing sides, and a step before the one that uses it
// that only changes something else leaves it as it is. Built through model.sync with the steps of a timeline.
#include "features/construction_point_fixture.hpp"

#include "naming/face_direction.hpp"

#include <doctest/doctest.h>

#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Dir.hxx>
#include <gp_Vec.hxx>

#include <cmath>
#include <map>
#include <numbers>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::points;

namespace {

Json step(const std::string& id, const char* type, Json fields) {
    fields["id"] = id;
    fields["type"] = type;
    fields["name"] = id;
    fields["component"] = "root";
    return fields;
}
Json partOf(const std::string& b, const char* kind, const std::string& name) { return {{"body", b}, {kind, name}}; }
Json list(const std::vector<Json>& items) { return Json(items); }
Json axisStep(const std::string& id, const std::string& b, const std::string& face) {
    Json s = step(id, "constructionAxis", {{"definition", {{"kind", "faceAxis"}, {"face", partOf(b, "face", face)}}}});
    s["visible"] = true;
    return s;
}
gp_Dir directionOf(const Reply& r, const std::string& id) {
    const Json& s = stepResult(r, id);
    INFO("step " << id << ": " << s.dump());
    REQUIRE(s.contains("datum"));
    const Json& d = s["datum"]["direction"];
    return gp_Dir(d["x"].get<double>(), d["y"].get<double>(), d["z"].get<double>());
}

// A sketch on the plane f1, which stands on the x axis; its v direction is the x axis, so the sketch turns with the plane.
Json onTilted(const std::string& id, const Json& sketch, const std::string& plane = "f1") {
    Json s = sketchOnPlane(id, plane, sketch);
    s["plane"]["up"] = {{"x", 1.0}, {"y", 0.0}, {"z", 0.0}};
    return s;
}
Json tiltedRef(const std::string& plane = "f1") { return {{"kind", "construction"}, {"step", plane}, {"up", {{"x", 1.0}, {"y", 0.0}, {"z", 0.0}}}}; }
// A block with its corners fixed (lines <tag>l1..4).
Json block(const std::string& tag, double x0, double y0, double x1, double y1) {
    Figure f(tag);
    f.line(x0, y0, x1, y0).line(x1, y0, x1, y1).line(x1, y1, x0, y1).line(x0, y1, x0, y0);
    Json s = f.json();
    // One point per corner.
    const std::string p = tag + "p";
    const std::string corner[4] = {p + "1", p + "3", p + "5", p + "7"};
    Json points = Json::array(), fixed = Json::array();
    for (int k : {0, 2, 4, 6}) {
        points.push_back(s["points"][static_cast<std::size_t>(k)]);
        fixed.push_back(s["constraints"][static_cast<std::size_t>(k)]);
    }
    s["points"] = points;
    s["constraints"] = fixed;
    for (std::size_t k = 0; k < 4; ++k) {
        s["lines"][k]["p1"] = corner[k];
        s["lines"][k]["p2"] = corner[(k + 1) % 4];
    }
    return s;
}
std::string blockRegion(const std::string& t) { return t + "l1," + t + "l2," + t + "l3," + t + "l4"; }
Json extrude(const std::string& id, const std::string& sketch, const std::string& region, double d, const std::string& operation, const std::string& b, Json more = Json::object()) {
    Json s = profileExtrude(id, sketch, region, d, operation, b);
    for (const auto& [k, v] : more.items()) s[k] = v;
    return s;
}
Json cylinder(double d = 20, Json more = Json::object()) { return list({onTilted("f3", disc("1", 5, 3, 10)), extrude("f4", "f3", "c1", d, "newBody", "b1", more)}); }
Json with(Json steps, const std::vector<Json>& more) {
    for (const Json& s : more) steps.push_back(s);
    return steps;
}
Json revolved(const char* extent, double angle) {
    Figure axis("x");
    axis.line(0, 0, 0, 30);
    return list({onTilted("f2", axis.json()), onTilted("f3", block("q", 10, 0, 20, 8)),
                 step("f4", "revolve", {{"profiles", list({{{"sketch", "f3"}, {"region", blockRegion("q")}}})}, {"axis", curveRef("f2", "xl1")}, {"extent", extent}, {"angle", deg(angle)},
                                        {"operation", "newBody"}, {"body", "b1"}})});
}
Json primitive(const char* type, Json fields) {
    fields["plane"] = tiltedRef();
    fields["center"] = {{"x", 5.0}, {"y", 3.0}};
    fields["operation"] = "newBody";
    fields["body"] = "b1";
    return list({step("f4", type, fields)});
}
Json fillet(const std::string& id, const std::string& edge, double r) {
    return step(id, "fillet", {{"sets", list({{{"edges", list({partOf("b1", "edge", edge)})}, {"radius", mm(r)}}})}});
}
Json box(double d = 20) { return list({onTilted("f3", block("q", 0, 0, 30, 20)), extrude("f4", "f3", blockRegion("q"), d, "newBody", "b1")}); }

struct Made {
    const char* name;
    Json steps;  // from f3 on; the body is b1
};
std::vector<Made> everyMaker() {
    Figure path("w"), upright("w"), bent("w");
    path.line(0, 0, 0, 30);
    upright.line(0, 0, -30, 0);
    bent.arc(0, 0, 30, 0, 0, 30);
    const Json sweep = step("f6", "sweep", {{"profiles", list({{{"sketch", "f3"}, {"region", "c1"}}})}, {"path", list({curveRef("f5", "wl1")})}, {"orientation", "frenet"},
                                            {"operation", "newBody"}, {"body", "b1"}});
    const auto pipe = [&](const char* curve) {
        return step("f6", "pipe", {{"path", list({curveRef("f5", curve)})}, {"section", "circular"}, {"sectionSize", mm(6)}, {"hollow", true}, {"wall", mm(1)}, {"operation", "newBody"}, {"body", "b1"}});
    };
    Json hole = step("f6", "hole", {{"placement", {{"kind", "points"}, {"points", list({sketchPointRef("f5", "pc2")})}}}, {"holeType", "countersink"}, {"diameter", mm(6)}, {"depth", mm(12)},
                                    {"countersinkDiameter", mm(10)}, {"countersinkAngle", deg(90)}, {"body", "b1"}});
    Json topSketch = faceSketchStep("f5", "b1", "f4:end", disc("2", 5, 5, 1));
    topSketch["plane"]["up"] = {{"x", 1.0}, {"y", 0.0}, {"z", 0.0}};
    const Json shell = step("f6", "shell", {{"body", "b1"}, {"openFaces", list({partOf("b1", "face", "f4:end")})}, {"thickness", mm(1)}, {"side", "inside"}});
    const Json chamfer = step("f6", "chamfer", {{"sets", list({{{"edges", list({partOf("b1", "edge", "f4:end:c1")})}, {"kind", "equal"}, {"distance", mm(2)}}})}});
    const Json thicken = step("f6", "thicken", {{"faces", list({partOf("b1", "face", "f4:side:c1")})}, {"thickness", mm(2)}, {"side", "outside"}, {"operation", "newBody"}, {"body", "b2"}});
    const Json offset = step("f6", "offsetFace", {{"faces", list({partOf("b1", "face", "f4:side:c1")})}, {"distance", mm(1)}, {"tool", "offsetFace"}});
    const Json turned = step("f6", "move", {{"objects", Json::array({"b1"})}, {"transform", {{"kind", "rotate"}, {"axis", originAxis("y")}, {"angle", deg(100)}}}, {"copy", false}});
    return {{"a circle extruded", cylinder()},
            {"a circle extruded to the other side", cylinder(-20)},
            {"a circle extruded with a taper", cylinder(20, {{"taper", deg(5)}})},
            {"a circle extruded with a taper to the other side", cylinder(-20, {{"taper", deg(5)}})},
            {"a circle extruded to both sides", cylinder(20, {{"extent", "symmetric"}})},
            {"a full revolution", revolved("full", 360)},
            {"a revolution of 120 degrees", revolved("angle", 120)},
            {"a revolution of -120 degrees", revolved("angle", -120)},
            {"a cylinder", primitive("cylinder", {{"diameter", mm(20)}, {"height", mm(15)}})},
            {"a cylinder down", primitive("cylinder", {{"diameter", mm(20)}, {"height", mm(-15)}})},
            {"a torus", primitive("torus", {{"majorDiameter", mm(40)}, {"minorDiameter", mm(8)}})},
            {"a rounded edge of a box", with(box(), {fillet("f6", "f4:lateral:qp1", 4)})},
            {"a rounded edge along the top of a box", with(box(), {fillet("f6", "f4:end:ql1", 4)})},
            {"a rounded rim", with(cylinder(), {fillet("f6", "f4:end:c1", 2)})},
            {"a chamfered rim", with(cylinder(), {chamfer})},
            {"a shell", with(cylinder(), {shell})},
            {"a face moved", with(cylinder(), {offset})},
            {"a thickened wall", with(cylinder(), {thicken})},
            {"a hole", with(box(), {topSketch, hole})},
            {"a sweep along a line", with(list({onTilted("f3", disc("1", 5, 3, 4))}), {planeStep("f2", {{"kind", "angle"}, {"axis", originAxis("x")}, {"plane", construction("f1")}, {"angle", deg(90)}}),
                                                                                         onTilted("f5", upright.json(), "f2"), sweep})},
            {"a pipe along a line", list({onTilted("f5", path.json()), pipe("wl1")})},
            {"a pipe along an arc", list({onTilted("f5", bent.json()), pipe("wa1")})},
            {"a cylinder turned", with(cylinder(), {turned})}};
}

// The round faces of every body of an answer (body, face).
std::vector<std::pair<std::string, std::string>> roundFaces(const Reply& r) {
    std::vector<std::pair<std::string, std::string>> out;
    for (const Json& b : r.header["bodies"])
        for (const Json& f : b["faces"])
            if (f["surface"] == "cylinder" || f["surface"] == "cone" || f["surface"] == "torus") out.emplace_back(b["bodyId"].get<std::string>(), f["name"].get<std::string>());
    return out;
}

Json documentOf(const Json& steps, double tilt) {
    Json all = Json::array({tiltedPlane("f1", tilt)});
    bool second = false;
    std::string maker, maker2;
    for (const Json& s : steps) {
        all.push_back(s);
        if (s.contains("body") && s["body"] == "b1" && maker.empty()) maker = s["id"];
        if (s.contains("body") && s["body"] == "b2") second = true, maker2 = s["id"];
    }
    Json bodies = Json::array({body("b1", maker)});
    if (second) bodies.push_back(body("b2", maker2));
    return document(all, bodies);
}

} // namespace

TEST_CASE("face direction: the rules on single faces") {
    const auto faceOf = [](const TopoDS_Shape& s, GeomAbs_SurfaceType type) {
        for (TopExp_Explorer e(s, TopAbs_FACE); e.More(); e.Next())
            if (BRepAdaptor_Surface(TopoDS::Face(e.Current())).GetType() == type) return TopoDS::Face(e.Current());
        FAIL("no such face");
        return TopoDS_Face();
    };
    const auto wall = [&](const gp_Pnt& at, const gp_Dir& d, double r) { return faceOf(BRepPrimAPI_MakeCylinder(gp_Ax2(at, d), r, 10).Shape(), GeomAbs_Cylinder); };
    const gp_Pnt o(1, 2, 3);
    const gp_Dir up(0.6, 0, 0.8), down = up.Reversed();
    const TopoDS_Face rising = wall(o, up, 5), falling = wall(o, down, 5);

    // The kernel's axis, turned round by the flag; no axis without a round surface about one.
    CHECK(hc::naming::directedAxis({"a", rising, false})->Direction().Dot(up) == doctest::Approx(1.0));
    CHECK(hc::naming::directedAxis({"a", rising, true})->Direction().Dot(up) == doctest::Approx(-1.0));
    CHECK_FALSE(hc::naming::surfaceAxis(faceOf(BRepPrimAPI_MakeCylinder(5, 10).Shape(), GeomAbs_Plane)));
    CHECK_FALSE(hc::naming::surfaceAxis(faceOf(BRepPrimAPI_MakeSphere(5).Shape(), GeomAbs_Sphere)));

    // A name that goes over to a face the kernel built the other way round: the flag makes up for it.
    for (const bool against : {false, true}) {
        CHECK(hc::naming::carriedAgainstAxis({"a", rising, against}, rising) == against);
        CHECK(hc::naming::carriedAgainstAxis({"a", rising, against}, falling) == !against);
    }
    // From the curve the face is made of: right-hand rule round the axis, its own direction along it, nothing anywhere else.
    const TopoDS_Edge round = BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(o, up), 5)).Edge();
    CHECK(hc::naming::againstAxisBy(round, rising) == std::optional<bool>(false));
    CHECK(hc::naming::againstAxisBy(round, falling) == std::optional<bool>(true));
    CHECK(hc::naming::againstAxisBy(TopoDS::Edge(round.Reversed()), rising) == std::optional<bool>(true));
    const TopoDS_Edge along = BRepBuilderAPI_MakeEdge(gp_Pnt(50, 0, 0), gp_Pnt(50, 0, 0).Translated(gp_Vec(down) * 7)).Edge();
    CHECK(hc::naming::againstAxisBy(along, rising) == std::optional<bool>(true));
    CHECK(hc::naming::againstAxisBy(TopoDS::Edge(along.Reversed()), rising) == std::optional<bool>(false));
    CHECK_FALSE(hc::naming::againstAxisBy(BRepBuilderAPI_MakeEdge(gp_Pnt(0, 0, 0), gp_Pnt(0, 5, 0)).Edge(), rising));
    CHECK_FALSE(hc::naming::againstAxisBy(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(9, 9, 9), up), 5)).Edge(), rising));
    // From a round face on the same line.
    CHECK(hc::naming::againstAxisLike({"a", rising, true}, wall(o, up, 4)) == std::optional<bool>(true));
    CHECK(hc::naming::againstAxisLike({"a", rising, true}, wall(o, down, 4)) == std::optional<bool>(false));
    CHECK_FALSE(hc::naming::againstAxisLike({"a", rising, true}, wall(gp_Pnt(9, 2, 3), up, 4)));
}

TEST_CASE("face direction: the axis of a round face turns with the plane its body stands on, through a whole turn, whatever step made it") {
    for (const Made& m : everyMaker()) {
        INFO(std::string(m.name));
        Client c;
        const Reply flat = c.sync(documentOf(m.steps, 0));
        REQUIRE_MESSAGE(flat.header["type"] == "modelResult", flat.header.dump());
        REQUIRE_MESSAGE(flat.header["outcome"] == "ok", flat.header["steps"].dump());
        const auto faces = roundFaces(flat);
        REQUIRE_FALSE(faces.empty());
        Json steps = m.steps;
        for (std::size_t i = 0; i < faces.size(); ++i) steps.push_back(axisStep("f" + std::to_string(50 + i), faces[i].first, faces[i].second));
        std::vector<gp_Dir> start;
        const bool moved = std::string(m.name) == "a cylinder turned";
        const Reply first = c.sync(documentOf(steps, 0));
        for (std::size_t i = 0; i < faces.size(); ++i) start.push_back(directionOf(first, "f" + std::to_string(50 + i)));
        for (int tilt = 5; tilt <= 360; tilt += 5) {
            INFO("tilted by " << tilt);
            const Reply r = c.sync(documentOf(steps, tilt));
            for (std::size_t i = 0; i < faces.size(); ++i) {
                INFO(faces[i].second);
                gp_Dir expected = start[i];
                const gp_Ax1 x(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0)), y(gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0));
                // The body of the last maker is turned about the y axis after the tilt.
                if (moved) expected.Rotate(y, -100.0 * std::numbers::pi / 180.0);
                expected.Rotate(x, tilt * std::numbers::pi / 180.0);
                if (moved) expected.Rotate(y, 100.0 * std::numbers::pi / 180.0);
                CHECK(directionOf(r, "f" + std::to_string(50 + i)).Dot(expected) == doctest::Approx(1.0));
            }
        }
    }
}

TEST_CASE("face direction: extruding or revolving to the other side leaves the axis as it is") {
    Client c;
    const auto axisOf = [&](Json steps, const std::string& face) {
        steps.push_back(axisStep("f50", "b1", face));
        return directionOf(c.sync(documentOf(steps, 20)), "f50");
    };
    const gp_Dir up = axisOf(cylinder(), "f4:side:c1");
    // The axis of a circle that was extruded stands on its sketch the way the normal of the sketch does.
    CHECK(up.Z() == doctest::Approx(std::cos(20.0 * std::numbers::pi / 180.0)));
    for (const Json& other : {cylinder(-20), cylinder(20, {{"taper", deg(5)}}), cylinder(-20, {{"taper", deg(5)}}), cylinder(-20, {{"taper", deg(-5)}}), cylinder(20, {{"extent", "symmetric"}})})
        CHECK(axisOf(other, "f4:side:c1").Dot(up) == doctest::Approx(1.0));
    const gp_Dir about = axisOf(revolved("full", 360), "f4:side:ql2");
    for (double angle : {120.0, -120.0, -300.0, 45.0}) CHECK(axisOf(revolved("angle", angle), "f4:side:ql2").Dot(about) == doctest::Approx(1.0));
    // The axis of a revolution runs the way the line it was made around does: the v direction of the sketch, along the x axis.
    CHECK(about.X() == doctest::Approx(1.0));
}

TEST_CASE("face direction: steps that change something else on the body leave the axis as it is") {
    Client c;
    const auto cutBlock = [](const char* t, double x0, double y0, double x1, double y1, double d) {
        return std::vector<Json>{onTilted("f7", block(t, x0, y0, x1, y1)), extrude("f8", "f7", blockRegion(t), d, "cut", "b1")};
    };
    const auto pull = [](const char* id, const char* face, double d) { return faceExtrude(id, "b1", face, d); };
    const auto shell = [](const char* side) {
        return step("f7", "shell", {{"body", "b1"}, {"openFaces", Json::array({partOf("b1", "face", "f4:end")})}, {"thickness", mm(1)}, {"side", side}});
    };
    const auto drafted = [](double angle) {
        return step("f7", "draft", {{"faces", Json::array({partOf("b1", "face", "f4:side:c1")})}, {"pull", construction("f1")}, {"angle", deg(angle)}, {"neutral", construction("f1")}});
    };
    struct Between {
        const char* name;
        std::vector<Json> steps;
    };
    const std::vector<Between> between{{"nothing", {}},
                                       {"the top pulled up", {pull("f7", "f4:end", 5)}},
                                       {"the bottom pulled down", {pull("f7", "f4:start", 5)}},
                                       {"both ends pulled", {pull("f7", "f4:end", 5), pull("f8", "f4:start", 5)}},
                                       {"a notch", cutBlock("n", 12, 0, 20, 6, 30)},
                                       {"half of it cut away", cutBlock("n", 5, -20, 20, 20, 30)},
                                       {"half of the top cut away", cutBlock("n", 5, -20, 20, 20, 10)},
                                       {"the rim rounded", {fillet("f7", "f4:end:c1", 2)}},
                                       {"a shell inside", {shell("inside")}},
                                       {"a shell outside", {shell("outside")}},
                                       {"drafted", {drafted(5)}},
                                       {"drafted the other way", {drafted(-5)}},
                                       {"moved outwards", {step("f7", "offsetFace", {{"faces", Json::array({partOf("b1", "face", "f4:side:c1")})}, {"distance", mm(2)}, {"tool", "offsetFace"}})}}};
    for (double height : {20.0, -20.0}) {
        gp_Dir plain(0, 0, 1);
        for (const Between& b : between) {
            INFO(std::string(b.name) << ", extruded by " << height);
            Json steps = with(cylinder(height), b.steps);
            // What is cut away lies on the side the cylinder was extruded to.
            for (Json& s : steps)
                if (s["id"] == "f8" && height < 0 && s["operation"] == "cut") s["distance"]["value"] = -s["distance"]["value"].get<double>();
            steps.push_back(axisStep("f50", "b1", "f4:side:c1"));
            const Reply r = c.sync(documentOf(steps, 30));
            REQUIRE_MESSAGE(r.header["outcome"] == "ok", r.header["steps"].dump());
            if (b.steps.empty()) plain = directionOf(r, "f50");
            CHECK(directionOf(r, "f50").Dot(plain) == doctest::Approx(1.0));
        }
    }
    // The round of an edge of a box, with and without a step before the fillet that makes a new curve for the edge.
    gp_Dir round(0, 0, 1);
    for (const std::vector<Json>& before : {std::vector<Json>{}, {pull("f7", "f4:end", 5)}, {pull("f7", "f4:start", 5)}}) {
        Json steps = with(box(), before);
        steps.push_back(fillet("f9", "f4:lateral:qp1", 4));
        steps.push_back(axisStep("f50", "b1", "f9:fillet:f4:lateral:qp1"));
        const Reply r = c.sync(documentOf(steps, 30));
        REQUIRE_MESSAGE(r.header["outcome"] == "ok", r.header["steps"].dump());
        if (before.empty()) round = directionOf(r, "f50");
        CHECK(directionOf(r, "f50").Dot(round) == doctest::Approx(1.0));
    }
}

TEST_CASE("face direction: a copy has the axis of its original, mirrored or turned with it") {
    Client c;
    const double a = 20.0 * std::numbers::pi / 180.0;
    const gp_Dir axis(0, -std::sin(a), std::cos(a));  // the normal of the plane tilted by 20 degrees
    Json steps = cylinder();
    steps.push_back(step("f5", "mirror", {{"source", "bodies"}, {"objects", Json::array({"b1"})}, {"plane", originPlane("xy")}, {"operation", "newBody"}, {"body", "b2"}}));
    steps.push_back(axisStep("f50", "b1", "f4:side:c1"));
    const Reply probe = c.sync(documentOf(steps, 20));
    REQUIRE_MESSAGE(probe.header["outcome"] == "ok", probe.header["steps"].dump());
    CHECK(directionOf(probe, "f50").Dot(axis) == doctest::Approx(1.0));
    std::string copy;
    for (const auto& [b, f] : roundFaces(probe))
        if (b == "b2") copy = f;
    steps.push_back(axisStep("f51", "b2", copy));
    CHECK(directionOf(c.sync(documentOf(steps, 20)), "f51").Dot(gp_Dir(axis.X(), axis.Y(), -axis.Z())) == doctest::Approx(1.0));
}

TEST_CASE("face direction: every step that takes a round face as an axis gives the same through a whole turn as with the axis as a step of its own") {
    Client c;
    // Each step once with the face and once with the construction axis f5 through it, whose direction is compared with the plane's normal.
    const auto consumers = [](const Json& axis, const std::string& n, const std::string& made) {
        Json out = Json::array();
        const std::string id = "f" + n;
        out.push_back(step(id + "0", "pattern", {{"source", "bodies"}, {"objects", Json::array({"b8"})}, {"layout", "circular"}, {"axis", axis}, {"count1", {{"value", 2}}}, {"distribution", "spacing"},
                                                 {"spacing1", deg(30)}, {"operation", "newBody"}, {"body", made + "0"}}));
        out.push_back(step(id + "1", "pattern", {{"source", "bodies"}, {"objects", Json::array({"b8"})}, {"layout", "rectangular"}, {"direction1", axis}, {"count1", {{"value", 2}}},
                                                 {"distribution", "spacing"}, {"spacing1", mm(30)}, {"operation", "newBody"}, {"body", made + "1"}}));
        out.push_back(step(id + "2", "move", {{"objects", Json::array({"b8"})}, {"transform", {{"kind", "rotate"}, {"axis", axis}, {"angle", deg(40)}}}, {"copy", true}}));
        out.push_back(step(id + "3", "revolve", {{"profiles", list({{{"sketch", "f7"}, {"region", blockRegion("r")}}})}, {"axis", axis}, {"extent", "angle"}, {"angle", deg(50)},
                                                 {"operation", "newBody"}, {"body", made + "3"}}));
        Json system = step(id + "4", "coordinateSystem", {{"definition", {{"kind", "axes"}, {"origin", kOriginPoint}, {"xAxis", axis}, {"second", "y"}, {"secondAxis", originAxis("x")}}}});
        system["visible"] = true;
        out.push_back(system);
        Json leaning = planeStep(id + "5", {{"kind", "angle"}, {"axis", axis}, {"plane", construction("f6")}, {"angle", deg(25)}});
        out.push_back(leaning);
        return out;
    };
    for (int tilt = 0; tilt <= 360; tilt += 10) {
        INFO("tilted by " << tilt);
        const double a = tilt * std::numbers::pi / 180.0;
        // The cylinder stands on the origin, so its axis lies in the plane f6 through the x axis at a right angle to f1 and in the sketch on it.
        Json steps = list({onTilted("f3", disc("1", 0, 0, 10)), extrude("f4", "f3", "c1", 20, "newBody", "b1"), axisStep("f5", "b1", "f4:side:c1"),
                           planeStep("f6", {{"kind", "angle"}, {"axis", originAxis("x")}, {"plane", construction("f1")}, {"angle", deg(90)}}), onTilted("f7", block("r", 20, 20, 24, 26), "f6"),
                           onTilted("f8", block("s", 30, 0, 34, 4)), extrude("f9", "f8", blockRegion("s"), 4, "newBody", "b8")});
        Json bodies = Json::array({body("b1", "f4"), body("b8", "f9")});
        for (const auto& [axis, n, made] : {std::tuple{faceRef("b1", "f4:side:c1"), std::string("2"), std::string("b2")}, std::tuple{construction("f5"), std::string("3"), std::string("b3")}}) {
            for (const Json& s : consumers(axis, n, made)) steps.push_back(s);
            for (const char* k : {"0", "1", "2", "3"}) bodies.push_back(body(made + k, "f" + n + k));
        }
        Json all = Json::array({tiltedPlane("f1", tilt)});
        for (const Json& s : steps) all.push_back(s);
        const Reply r = c.sync(document(all, bodies));
        REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
        REQUIRE_MESSAGE(r.header["outcome"] == "ok", r.header["steps"].dump());
        CHECK(directionOf(r, "f5").Dot(gp_Dir(0, -std::sin(a), std::cos(a))) == doctest::Approx(1.0));
        for (const char* k : {"0", "1", "2", "3"}) {
            INFO("step " << k);
            const Json &one = bodyResult(r, "b2" + std::string(k))["bbox"], &two = bodyResult(r, "b3" + std::string(k))["bbox"];
            for (const char* end : {"min", "max"})
                for (const char* axis : {"x", "y", "z"}) CHECK(std::abs(one[end][axis].get<double>() - two[end][axis].get<double>()) < 1e-6);
        }
        const Json &one = stepResult(r, "f24")["frame"], &two = stepResult(r, "f34")["frame"];
        CHECK(one["u"]["y"].get<double>() == doctest::Approx(-std::sin(a)).scale(1.0));
        CHECK(one["u"]["z"].get<double>() == doctest::Approx(std::cos(a)).scale(1.0));
        for (const char* v : {"u", "v", "normal"})
            for (const char* axis : {"x", "y", "z"}) CHECK(one[v][axis].get<double>() == doctest::Approx(two[v][axis].get<double>()).scale(1.0));
        CHECK(directionOf(r, "f25").Dot(directionOf(r, "f35")) == doctest::Approx(1.0));
    }
}

TEST_CASE("face direction: the round faces of a thickened wall keep the axis direction of the wall they are made from") {
    // The wall of a circle extruded to the other side runs against the axis the kernel stores; the offset of it must not fall back to the kernel's
    // own sense (thicken_ops.cpp takes it over from the source face, naming::directLike).
    for (const double depth : {20.0, -20.0}) {
        INFO("extruded by " << depth);
        Client c;
        const Json thicken = step("f6", "thicken", {{"faces", list({partOf("b1", "face", "f4:side:c1")})}, {"thickness", mm(2)}, {"side", "outside"}, {"operation", "newBody"}, {"body", "b2"}});
        const Json steps = with(cylinder(depth), {thicken});
        for (const int tilt : {0, 35, 200}) {
            INFO("tilted by " << tilt);
            const Reply flat = c.sync(documentOf(steps, tilt));
            REQUIRE_MESSAGE(flat.header["type"] == "modelResult", flat.header.dump());
            REQUIRE_MESSAGE(flat.header["outcome"] == "ok", flat.header["steps"].dump());
            // Every round face of the new body, each as the axis of a construction step beside the axis of the source wall.
            Json withAxes = steps;
            withAxes.push_back(axisStep("f50", "b1", "f4:side:c1"));
            std::vector<std::string> made;
            for (const auto& [bodyId, face] : roundFaces(flat))
                if (bodyId == "b2") {
                    withAxes.push_back(axisStep("f" + std::to_string(51 + made.size()), "b2", face));
                    made.push_back("f" + std::to_string(51 + made.size()));
                }
            REQUIRE(made.size() >= 2);  // the base and the offset wall
            const Reply r = c.sync(documentOf(withAxes, tilt));
            REQUIRE_MESSAGE(r.header["outcome"] == "ok", r.header["steps"].dump());
            const gp_Dir source = directionOf(r, "f50");
            for (const std::string& id : made) {
                INFO("axis step " << id);
                CHECK(directionOf(r, id).Dot(source) == doctest::Approx(1.0));
            }
        }
    }
}

TEST_CASE("face direction: a face made by the round face of another body runs the way that one does, whichever way its kernel surface was built") {
    // The same cylinder stands through the back of a block, drawn below it and extruded up or drawn above it and extruded down.
    const Json face = partOf("b5", "face", "f8:side:c1");
    const auto split = [](const Json& tool, bool extend) { return step("f9", "splitBody", {{"body", "b1"}, {"tools", list({tool})}, {"extendTool", extend}}); };
    const struct {
        const char* name;
        Json step;
        const char* made;
        bool splits;
    } users[] = {{"replace face", step("f9", "replaceFace", {{"faces", list({partOf("b1", "face", "f4:side:ql3")})}, {"target", {{"kind", "bodyFace"}, {"face", face}}}}), "f9:target", false},
                 {"split by the face", split({{"kind", "face"}, {"face", face}}, false), "f9:cut", true},
                 {"split by the extended face", split({{"kind", "face"}, {"face", face}}, true), "f9:cut", true},
                 {"split by the body", split({{"kind", "body"}, {"body", "b5"}}, false), "f9:cut", true}};
    for (const bool below : {true, false}) {
        Json standing = sketchOnPlane("f7", "f6", disc("1", 15, -20, 35));
        standing["plane"]["up"] = {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}};
        Json steps = list({sketchStep("f3", block("q", 0, 0, 30, 20)), extrude("f4", "f3", blockRegion("q"), 10, "newBody", "b1"), offsetPlane("f6", originPlane("xy"), below ? -20 : 40),
                           standing, extrude("f8", "f7", "c1", below ? 60 : -60, "newBody", "b5")});
        for (const auto& user : users)
            for (const char* on : {"b1", "b6"}) {
                if (!user.splits && std::string(on) == "b6") continue;
                INFO(std::string(user.name) << ", tool from below: " << below << ", body " << std::string(on));
                Json all = steps;
                all.push_back(user.step);
                all.push_back(axisStep("f10", "b5", "f8:side:c1"));
                all.push_back(axisStep("f11", on, user.made));
                Json bodies = Json::array({body("b1", "f4"), body("b5", "f8")});
                if (user.splits) bodies.push_back(body("b6", "f9"));
                Client c;
                const Reply r = c.sync(document(all, bodies));
                REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
                REQUIRE_MESSAGE(r.header["outcome"] == "ok", r.header["steps"].dump());
                CHECK(directionOf(r, "f10").Z() == doctest::Approx(1.0));
                CHECK(directionOf(r, "f11").Z() == doctest::Approx(1.0));
            }
    }
}
