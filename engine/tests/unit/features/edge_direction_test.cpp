// The direction of a body edge that other steps count along (naming/edge_direction.hpp): it belongs to the name of the edge and
// stays the same when a step before the one that uses it changes something else on the body. Built through model.sync with the steps of a timeline.
// The steps that use an edge (a construction axis, a point along it, a coordinate system, a pattern, a sweep, a pipe, a revolution, a
// variable fillet, a loft, a rib) must give the same with and without a step in between that has nothing to do with them.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <initializer_list>
#include <optional>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

const char* const kEdge = "f2:start:l3";

Json edgeRef(const char* edge = kEdge) { return {{"body", "b1"}, {"edge", edge}}; }

Json edgeAxis(const std::string& id, const char* edge = kEdge) {
    return {{"id", id}, {"type", "constructionAxis"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", {{"kind", "edge"}, {"edge", edgeRef(edge)}}}};
}

// A copy of b1 (body b2) 10 mm along the edge from its start.
Json pathPattern(const std::string& id) {
    return {{"id", id},
            {"type", "pattern"},
            {"name", id},
            {"component", "root"},
            {"source", "bodies"},
            {"objects", Json::array({"b1"})},
            {"layout", "path"},
            {"path", Json::array({{{"kind", "bodyEdge"}, {"edge", edgeRef()}}})},
            {"count1", {{"value", 2}}},
            {"distribution", "spacing"},
            {"spacing1", mm(10)},
            {"operation", "newBody"},
            {"body", "b2"}};
}

// A rectangle with every corner fixed (region "<s>1,<s>2,<s>3,<s>4" of lines m<s>...).
Json block(const std::string& s, double x0, double y0, double x1, double y1) {
    Json k{{"points", Json::array({point("q1" + s, x0, y0), point("q2" + s, x1, y0), point("q3" + s, x1, y1), point("q4" + s, x0, y1)})},
           {"lines", Json::array({line("m1" + s, "q1" + s, "q2" + s), line("m2" + s, "q2" + s, "q3" + s), line("m3" + s, "q3" + s, "q4" + s),
                                  line("m4" + s, "q4" + s, "q1" + s)})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    for (const char* p : {"q1", "q2", "q3", "q4"}) k["constraints"].push_back(constraint("k" + std::string(p) + s, "fix", {p + s}));
    return k;
}
std::string region(const std::string& s) { return "m1" + s + ",m2" + s + ",m3" + s + ",m4" + s; }

// The steps that change the box before the axis and the pattern.
Json joinOnTop() {
    // A block x 10..30, y 10..30 on a sketch on the top face, joined 10 mm up.
    return Json::array({faceSketchStep("f3", "b1", "f2:end", block("t", 10, 10, 30, 30)), profileExtrude("f4", "f3", region("t"), 10, "join", "b1")});
}
Json filletOtherEdge() {
    // The vertical edge at (0, 0), far from the top back edge.
    return Json::array({Json{{"id", "f3"},
                             {"type", "fillet"},
                             {"name", "f3"},
                             {"component", "root"},
                             {"sets", Json::array({{{"edges", Json::array({{{"body", "b1"}, {"edge", "f2:lateral:p1"}}})}, {"radius", mm(3)}}})}}});
}
Json holeInTheMiddle() {
    // A hole of 10 mm through the box at (30, 20), placed on a sketch point of the top face.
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

Json withDatums(Json steps) {
    steps.push_back(edgeAxis("f7", "f2:lateral:p4"));
    steps.push_back(edgeAxis("f8"));
    steps.push_back(pathPattern("f9"));
    return steps;
}

struct Direction {
    double startX = 0;   // where the axis starts (its datum origin) along x
    double dirX = 0;     // the axis direction along x (+1 or -1 for this edge)
    double shiftX = 0;   // how far the pattern's copy lies from b1 along x
    double verticalZ = 0; // the direction of the vertical axis f7 along z (+1 or -1)
};

Direction directionOf(const Reply& r) {
    REQUIRE(stateOf(r, "f7") == "ok");
    REQUIRE(stateOf(r, "f8") == "ok");
    REQUIRE(stateOf(r, "f9") == "ok");
    const Json& datum = stepResult(r, "f8")["datum"];
    Direction d;
    d.startX = datum["origin"]["x"].get<double>();
    d.dirX = datum["direction"]["x"].get<double>();
    d.verticalZ = stepResult(r, "f7")["datum"]["direction"]["z"].get<double>();
    // The copy is b1 moved along the path; its bounding box moved by the same amount.
    d.shiftX = bodyResult(r, "b2")["bbox"]["min"]["x"].get<double>() - bodyResult(r, "b1")["bbox"]["min"]["x"].get<double>();
    return d;
}

} // namespace

TEST_CASE("edge direction: a single body edge runs along its own curve; a join, a fillet elsewhere or a hole do not turn it round") {
    Client c;
    const Json copy = Json::array({body("b2", "f9")});
    const Direction plain = directionOf(c.sync(boxDocument(withDatums(Json::array()), copy)));
    // The edge is the bottom back edge of the box, from x = 60 to x = 0 or the other way; it is horizontal.
    CHECK(std::abs(plain.dirX) == doctest::Approx(1.0));
    CHECK(std::abs(plain.shiftX) == doctest::Approx(10.0).epsilon(1e-3));
    // The axis starts at the end it runs away from, and the copy moved the way the axis points.
    CHECK(plain.startX == doctest::Approx(plain.dirX > 0 ? 0.0 : 60.0));
    CHECK(plain.shiftX * plain.dirX > 0);

    struct Variant {
        const char* name;
        Json steps;
    };
    const Variant variants[] = {{"a block joined on the top", joinOnTop()}, {"a fillet on the vertical edge at (0, 0)", filletOtherEdge()}, {"a hole through the middle", holeInTheMiddle()}};
    for (const Variant& v : variants) {
        INFO(v.name);
        const Reply r = c.sync(boxDocument(withDatums(v.steps), copy));
        REQUIRE(r.header["outcome"] == "ok");
        const Direction d = directionOf(r);
        CHECK(d.dirX == doctest::Approx(plain.dirX));
        CHECK(d.startX == doctest::Approx(plain.startX));
        CHECK(d.shiftX == doctest::Approx(plain.shiftX).epsilon(1e-3));
        CHECK(d.verticalZ == doctest::Approx(plain.verticalZ));
    }

    // A taller or wider box: the same edge, still the same way round (it starts at the same end, x = 0 or x = width).
    Json taller = boxDocument(withDatums(Json::array()), copy);
    stepOf(taller, "f2")["distance"] = mm(30.0);
    const Direction t = directionOf(c.sync(taller));
    CHECK(t.dirX == doctest::Approx(plain.dirX));
    CHECK(t.shiftX == doctest::Approx(plain.shiftX).epsilon(1e-3));
    CHECK(t.verticalZ == doctest::Approx(plain.verticalZ));
}

namespace {

Json step(const std::string& id, const char* type, Json fields) {
    fields["id"] = id;
    fields["type"] = type;
    fields["name"] = id;
    fields["component"] = "root";
    return fields;
}
Json bodyEdge(const std::string& edge) { return {{"kind", "bodyEdge"}, {"edge", {{"body", "b1"}, {"edge", edge}}}}; }
Json degrees(double v) { return {{"value", v}, {"unit", "deg"}}; }
Json faceList(std::initializer_list<const char*> faces) {
    Json out = Json::array();
    for (const char* f : faces) out.push_back({{"body", "b1"}, {"face", f}});
    return out;
}
Json shell(const char* side) { return step("x1", "shell", {{"body", "b1"}, {"openFaces", faceList({"f2:start"})}, {"thickness", mm(1)}, {"side", side}}); }
Json offsetOf(std::initializer_list<const char*> faces, double d) {
    return step("x1", "offsetFace", {{"faces", faceList(faces)}, {"distance", mm(d)}, {"tool", "offsetFace"}});
}

// Steps that change the box and leave the vertical edge at each corner where it is, at most longer at one end or moved by 1 mm.
struct Between {
    const char* name;
    Json steps;
};
std::vector<Between> unrelated() {
    Json filled = Json::array({sketchStep("x1", block("n", 25, -10, 35, 12)), profileExtrude("x2", "x1", region("n"), 10, "cut", "b1"),
                               sketchStep("x3", block("m", 25, 0, 35, 12)), profileExtrude("x4", "x3", region("m"), 10, "join", "b1")});
    return {{"nothing", Json::array()},
            {"the top face pulled up", Json::array({faceExtrude("x1", "b1", "f2:end", 5)})},
            {"the top face pulled up twice", Json::array({faceExtrude("x1", "b1", "f2:end", 5), faceExtrude("x2", "b1", "x1:end", 5)})},
            {"the top face moved", Json::array({offsetOf({"f2:end"}, 3)})},
            {"a side moved", Json::array({offsetOf({"f2:side:l1"}, 1)})},
            {"a shell inside", Json::array({shell("inside")})},
            {"a shell outside", Json::array({shell("outside")})},
            {"a notch cut and filled", filled},
            {"a block joined on the top", joinOnTop()}};
}

gp_Pnt pointOf(const Reply& r, const char* id) {
    INFO(stepResult(r, id).dump());
    REQUIRE(stepResult(r, id).contains("datum"));
    const Json& o = stepResult(r, id)["datum"]["origin"];
    return {o["x"].get<double>(), o["y"].get<double>(), o["z"].get<double>()};
}
Json along(const std::string& id, const std::string& edge, double share) {
    return step(id, "constructionPoint",
                {{"visible", true}, {"definition", {{"kind", "alongPath"}, {"path", Json::array({bodyEdge(edge)})}, {"position", {{"mode", "fraction"}, {"fraction", {{"value", share}}}}}}}});
}

// The steps of the box document with `between` before `after`, built in a fresh engine.
Reply built(const Json& between, const Json& after, const Json& bodies = Json::array()) {
    Json steps = between;
    for (const Json& s : after) steps.push_back(s);
    Client c;
    const Reply r = c.sync(boxDocument(steps, bodies));
    REQUIRE(r.header["type"] == "modelResult");
    for (const Json& s : r.header["steps"]) {
        INFO(s.dump());
        REQUIRE(s["state"] != "error");
    }
    return r;
}

// A plate with round ends, 60 x 20 x 10: lines l1 (y = 0) and l3 (y = 20), half circles a1 about (50, 10) and a2 about (10, 10).
Json roundPlate() {
    Json plate{{"points", Json::array({point("a", 10, 0), point("b", 50, 0), point("c", 50, 20), point("d", 10, 20), point("e", 50, 10), point("g", 10, 10)})},
               {"lines", Json::array({line("l1", "a", "b"), line("l3", "c", "d")})},
               {"circles", Json::array()},
               {"arcs", Json::array({{{"id", "a1"}, {"center", "e"}, {"start", "b"}, {"end", "c"}, {"construction", false}},
                                     {{"id", "a2"}, {"center", "g"}, {"start", "d"}, {"end", "a"}, {"construction", false}}})},
               {"constraints", Json::array()}};
    for (const char* p : {"a", "b", "c", "d", "e", "g"}) plate["constraints"].push_back(constraint("k" + std::string(p), "fix", {p}));
    return Json::array({sketchStep("f1", plate), profileExtrude("f2", "f1", "a1,a2,l1,l3", 10, "newBody", "b1")});
}

struct Box {
    gp_Pnt min, max;
};
Box boundsOf(const Reply& r, const char* id) {
    const Json& b = bodyResult(r, id)["bbox"];
    return {{b["min"]["x"].get<double>(), b["min"]["y"].get<double>(), b["min"]["z"].get<double>()},
            {b["max"]["x"].get<double>(), b["max"]["y"].get<double>(), b["max"]["z"].get<double>()}};
}

} // namespace

TEST_CASE("edge direction: every edge of the box runs the same way after a step that has nothing to do with it") {
    const char* const edges[] = {"f2:lateral:p1", "f2:lateral:p2", "f2:lateral:p3", "f2:lateral:p4", "f2:start:l1", "f2:start:l2", "f2:start:l3", "f2:start:l4",
                                 "f2:end:l1",     "f2:end:l2",     "f2:end:l3",     "f2:end:l4"};
    for (double height : {10.0, -10.0})
        for (const char* edge : edges) {
            std::optional<gp_Vec> plain;
            for (const Between& b : unrelated()) {
                INFO(edge << ", extruded by " << height << ", after: " << b.name);
                Json steps = b.steps;
                steps.push_back(along("y1", edge, 0.0));
                steps.push_back(along("y2", edge, 1.0));
                Json doc = boxDocument(steps);
                stepOf(doc, "f2")["distance"] = mm(height);
                Client c;
                const Reply r = c.sync(doc);
                REQUIRE(r.header["type"] == "modelResult");
                // A step that replaces or cuts the edge says so; it is never another edge, and never the same one turned round.
                if (stateOf(r, "y1") == "error") {
                    CHECK((problemOf(r, "y1") == "reference_lost" || problemOf(r, "y1") == "reference_ambiguous"));
                    continue;
                }
                const gp_Vec now(pointOf(r, "y1"), pointOf(r, "y2"));
                if (!plain) plain = now;
                CHECK(now.Normalized().Dot(plain->Normalized()) > 0.99);
            }
        }
}

TEST_CASE("edge direction: what a step counts along a vertical edge starts at the same end after the top face was pulled up") {
    // Both edges whose curve the merge of the old and the new side faces turns round, and one that it leaves as it is.
    for (const char* edge : {"f2:lateral:p1", "f2:lateral:p4", "f2:lateral:p2"})
        for (const Between& b : unrelated()) {
            INFO(edge << ", after: " << b.name);
            const double x = std::string(edge) == "f2:lateral:p2" ? 60 : 0, y = std::string(edge) == "f2:lateral:p4" ? 40 : 0;

            // A point 2 mm along the edge, an axis and a coordinate system on it.
            Json point = along("y1", edge, 0);
            point["definition"]["position"] = {{"mode", "distance"}, {"distance", mm(2)}};
            const Json axis = edgeAxis("y2", edge);
            const Json system = step("y3", "coordinateSystem",
                                     {{"visible", true},
                                      {"definition",
                                       {{"kind", "axes"}, {"origin", {{"kind", "originPoint"}}}, {"xAxis", bodyEdge(edge)}, {"second", "y"}, {"secondAxis", {{"kind", "originAxis"}, {"axis", "x"}}}}}});
            Reply r = built(b.steps, Json::array({point, axis, system}));
            const double bottom = boundsOf(r, "b1").min.Z();
            CHECK(pointOf(r, "y1").Z() == doctest::Approx(bottom + 2.0));
            CHECK(stepResult(r, "y2")["datum"]["direction"]["z"].get<double>() == doctest::Approx(1.0));
            // X of the coordinate system lies on the edge, Y on the x axis: Z is the y axis.
            CHECK(stepResult(r, "y3")["frame"]["u"]["z"].get<double>() == doctest::Approx(1.0));
            CHECK(stepResult(r, "y3")["frame"]["normal"]["y"].get<double>() == doctest::Approx(1.0));

            // A pattern along it, as a path and as a direction: the copy lies 3 mm and 30 mm higher.
            Json path = step("y1", "pattern",
                             {{"source", "bodies"}, {"objects", Json::array({"b1"})}, {"layout", "path"}, {"path", Json::array({bodyEdge(edge)})}, {"count1", {{"value", 2}}},
                              {"distribution", "spacing"}, {"spacing1", mm(3)}, {"operation", "newBody"}, {"body", "b2"}});
            r = built(b.steps, Json::array({path}), Json::array({body("b2", "y1")}));
            CHECK(boundsOf(r, "b2").min.Z() - boundsOf(r, "b1").min.Z() == doctest::Approx(3.0).epsilon(1e-3));
            path["layout"] = "rectangular";
            path.erase("path");
            path["direction1"] = bodyEdge(edge);
            path["spacing1"] = mm(30);
            r = built(b.steps, Json::array({path}), Json::array({body("b2", "y1")}));
            CHECK(boundsOf(r, "b2").min.Z() - boundsOf(r, "b1").min.Z() == doctest::Approx(30.0).epsilon(1e-3));

            // A sweep with a profile that gets smaller, at the start of the edge: the small end is the top one.
            const Json profile{{"sketch", "y0"}, {"region", region("w")}};
            const Json small = sketchStep("y0", block("w", x - 2, y - 2, x + 2, y + 2));
            r = built(b.steps,
                      Json::array({small, step("y1", "sweep",
                                               {{"profiles", Json::array({profile})}, {"path", Json::array({bodyEdge(edge)})}, {"orientation", "frenet"}, {"scale", {{"value", 0.5}}},
                                                {"operation", "newBody"}, {"body", "b2"}})}),
                      Json::array({body("b2", "y1")}));
            CHECK(facePlaneOf(r, "b2", "y1:start").normal.Z() == doctest::Approx(-1.0));
            CHECK(facePlaneOf(r, "b2", "y1:end").normal.Z() == doctest::Approx(1.0));
            CHECK(facePlaneOf(r, "b2", "y1:end").point.Z() > facePlaneOf(r, "b2", "y1:start").point.Z() + 5.0);

            // A pipe: its start face is the lower one.
            r = built(b.steps,
                      Json::array({step("y1", "pipe",
                                        {{"path", Json::array({bodyEdge(edge)})}, {"section", "square"}, {"sectionSize", mm(2)}, {"hollow", false}, {"operation", "newBody"}, {"body", "b2"}})}),
                      Json::array({body("b2", "y1")}));
            CHECK(facePlaneOf(r, "b2", "y1:start").point.Z() == doctest::Approx(bottom));
            CHECK(facePlaneOf(r, "b2", "y1:start").normal.Z() == doctest::Approx(-1.0));
            CHECK(facePlaneOf(r, "b2", "y1:end").normal.Z() == doctest::Approx(1.0));
        }
}

TEST_CASE("edge direction: a revolution about a body edge turns the same way") {
    for (const Between& b : unrelated()) {
        // A side moved by a millimetre takes the edge out of the plane of the sketch, which the revolution refuses.
        if (std::string(b.name) == "a side moved" || std::string(b.name) == "a shell outside") continue;
        INFO(b.name);
        // A square in the xz plane at x -20 to -15, turned 90 degrees about the edge x = 0, y = 0 that runs up: from -x to -y.
        const Reply r = built(b.steps,
                              Json::array({sketchStep("y0", block("w", -20, 1, -15, 6), "xz"),
                                           step("y1", "revolve",
                                                {{"profiles", Json::array({{{"sketch", "y0"}, {"region", region("w")}}})}, {"axis", bodyEdge("f2:lateral:p1")}, {"extent", "angle"},
                                                 {"angle", degrees(90)}, {"operation", "newBody"}, {"body", "b2"}})}),
                              Json::array({body("b2", "y1")}));
        CHECK(boundsOf(r, "b2").min.Y() == doctest::Approx(-20.0).epsilon(1e-3));
        CHECK(boundsOf(r, "b2").max.Y() == doctest::Approx(0.0).epsilon(1e-3));
    }
}

TEST_CASE("edge direction: a variable fillet starts with its radius at the same end") {
    for (const char* edge : {"f2:lateral:p1", "f2:lateral:p4", "f2:lateral:p2"})
        for (const Between& b : unrelated()) {
            // A block on the top changes nothing at the edge, a notch that was filled neither.
            INFO(edge << ", after: " << b.name);
            const Reply r = built(b.steps, Json::array({step("y1", "fillet",
                                                             {{"sets", Json::array({{{"edges", Json::array({{{"body", "b1"}, {"edge", edge}}})},
                                                                                     {"radius", mm(0.4)},
                                                                                     {"variable", {{"kind", "linear"}, {"end", mm(0.9)}}}}})}})}));
            // The corner points of the round: closer to the corner of the box at the bottom (0.4 mm) than at the top (0.9 mm).
            const Box box = boundsOf(r, "b1");
            const double x = std::string(edge) == "f2:lateral:p2" ? box.max.X() : box.min.X(), y = std::string(edge) == "f2:lateral:p4" ? box.max.Y() : box.min.Y();
            const auto radiusAt = [&](double z) {
                double nearest = 1e9;
                for (const Json& v : bodyResult(r, "b1")["vertices"]) {
                    const Json& p = v["point"];
                    if (std::abs(p["z"].get<double>() - z) < 1e-6) nearest = std::min(nearest, std::hypot(p["x"].get<double>() - x, p["y"].get<double>() - y));
                }
                return nearest;
            };
            CHECK(radiusAt(box.min.Z()) == doctest::Approx(0.4).epsilon(1e-3));
            if (std::string(b.name) != "a block joined on the top") CHECK(radiusAt(box.max.Z()) == doctest::Approx(0.9).epsilon(1e-3));
        }
}

TEST_CASE("edge direction: a variable fillet round a closed chain starts at the same end of its first edge and goes the same way") {
    // The whole rim of the top, from the start of a1 at (50, 0) counter-clockwise: 1 mm there, 1.6 mm at its end at (50, 20), 0.6 mm at (10, 20).
    const double half = 10 * std::acos(-1.0), round = 2 * half + 80;
    const auto at = [&](double length, double r) { return Json{{"at", length / round}, {"radius", mm(r)}}; };
    for (const Between& b : std::vector<Between>{{"nothing", Json::array()}, {"the top face moved", Json::array({offsetOf({"f2:end"}, 3)})}}) {
        INFO("after: " << b.name);
        Json steps = roundPlate();
        for (const Json& s : b.steps) steps.push_back(s);
        steps.push_back(step("y1", "fillet",
                             {{"sets", Json::array({{{"edges", Json::array({{{"body", "b1"}, {"edge", "f2:end:a1"}}})},
                                                     {"radius", mm(1)},
                                                     {"variable", {{"kind", "points"}, {"points", Json::array({at(half, 1.6), at(half + 40, 0.6)})}}}}})}}));
        Client c;
        const Reply r = c.sync(document(steps, Json::array({body("b1", "f2")})));
        INFO(stepResult(r, "y1").dump());
        REQUIRE(stateOf(r, "y1") != "error");
        // How far the round reaches into the top face next to a place of the rim.
        const double top = boundsOf(r, "b1").max.Z();
        const auto radiusAt = [&](double x, double y) {
            double nearest = 1e9;
            for (const Json& v : bodyResult(r, "b1")["vertices"]) {
                const Json& p = v["point"];
                if (std::abs(p["z"].get<double>() - top) < 1e-6) nearest = std::min(nearest, std::hypot(p["x"].get<double>() - x, p["y"].get<double>() - y));
            }
            return nearest;
        };
        CHECK(radiusAt(50, 0) == doctest::Approx(1.0).epsilon(1e-3));
        CHECK(radiusAt(50, 20) == doctest::Approx(1.6).epsilon(1e-3));
        CHECK(radiusAt(10, 20) == doctest::Approx(0.6).epsilon(1e-3));
    }
}

TEST_CASE("edge direction: a rib along a single round edge of the body keeps its side") {
    // The edge f2:end:a1 of the top of the plate is the half circle about (50, 10). The wall of 1 mm stands on the
    // inner side of it (left of the edge, which runs counter-clockwise); on the other side it would not touch the plate at all.
    const Json rib = step("y1", "rib",
                          {{"curves", Json::array({bodyEdge("f2:end:a1")})}, {"thickness", mm(1)}, {"side", "one"}, {"direction", "normal"}, {"depth", mm(3)}, {"body", "b1"}});
    for (const char* type : {"rib", "web"})
        for (const Between& b : std::vector<Between>{{"nothing", Json::array()}, {"the top face moved", Json::array({offsetOf({"f2:end"}, 3)})}, {"a shell outside", Json::array({shell("outside")})}}) {
            INFO(type << ", after: " << b.name);
            Json steps = roundPlate();
            for (const Json& s : b.steps) steps.push_back(s);
            Client c;
            const double before = volumeOf(c.sync(document(steps, Json::array({body("b1", "f2")}))), "b1");
            steps.push_back(rib);
            steps.back()["type"] = type;
            const Reply r = c.sync(document(steps, Json::array({body("b1", "f2")})));
            INFO(stepResult(r, "y1").dump());
            REQUIRE(stateOf(r, "y1") != "error");
            // Half a ring of 1 mm inside the edge (radius 10, 11 after the shell), 3 mm high.
            const double radius = std::string(b.name) == "a shell outside" ? 11.0 : 10.0;
            CHECK(volumeOf(r, "b1") - before == doctest::Approx(std::acos(-1.0) / 2 * (radius * radius - (radius - 1) * (radius - 1)) * 3).epsilon(1e-6));
        }
}

TEST_CASE("edge direction: a loft along a single body edge is the same with the edge longer at its end or turned round by the kernel") {
    // Two squares with one corner on the edge, 8 mm apart, guided by the edge as a rail.
    for (const char* edge : {"f2:lateral:p1", "f2:lateral:p4"})
        for (const Between& b : unrelated()) {
            // The edge moves off the corners of the squares.
            if (std::string(b.name) == "a side moved" || std::string(b.name) == "a shell outside") continue;
            INFO(edge << ", after: " << b.name);
            const double y = std::string(edge) == "f2:lateral:p4" ? 40 : 0;
            Json upper = sketchStep("y1", block("v", -3, y - 3, 0, y));
            upper["plane"] = {{"kind", "construction"}, {"step", "y0"}, {"up", {{"x", 0}, {"y", 1}, {"z", 0}}}};
            const Reply r = built(b.steps,
                                  Json::array({step("y0", "constructionPlane", {{"visible", true}, {"definition", {{"kind", "offset"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"distance", mm(8)}}}}),
                                               upper, sketchStep("y2", block("w", -5, y - 5, 0, y)),
                                               step("y3", "loft",
                                                    {{"sections", Json::array({{{"profile", {{"sketch", "y2"}, {"region", region("w")}}}}, {{"profile", {{"sketch", "y1"}, {"region", region("v")}}}}})},
                                                     {"ruled", false}, {"closed", false}, {"guide", "rails"}, {"rails", Json::array({{{"curves", Json::array({bodyEdge(edge)})}}})},
                                                     {"operation", "newBody"}, {"body", "b2"}})}),
                                  Json::array({body("b2", "y3")}));
            // A frustum: h / 3 (A + B + sqrt(A B)).
            CHECK(volumeOf(r, "b2") == doctest::Approx(8.0 / 3.0 * (25 + 9 + 15)).epsilon(1e-6));
        }
}
