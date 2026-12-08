// The thicken step where the border of the chosen faces does not cross the edge between two of them squarely (features/thicken_pieces.hpp):
// the top and one side of a box whose neighbouring vertical edge is rounded, of a slot, and of outlines that turn by any angle. The
// kernel's own offset ended the process on these sets. Every volume is worked out by hand from the lengths, radii and angles of the outline.
// First the real engine with documents (every combination of faces, side and operation), then the kernel side on shapes built here.
#include "features/thicken_ops.hpp"
#include "features/thicken_pieces.hpp"

#include "features/body_operation.hpp"
#include "features/naming_fixture.hpp"
#include "features/thicken_fixture.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <GC_MakeArcOfCircle.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <doctest/doctest.h>

#include <cmath>
#include <functional>
#include <map>
#include <numbers>
#include <set>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::thickening;

namespace {

constexpr double kPi = std::numbers::pi;
constexpr double kHeight = 10.0;

Json thickenStep(const std::string& id, const std::vector<std::string>& faces, double thickness, const std::string& side, const std::string& operation, const std::string& body) {
    Json refs = Json::array();
    for (const std::string& f : faces) refs.push_back({{"body", "b1"}, {"face", f}});
    return Json{{"id", id}, {"type", "thicken"}, {"name", id}, {"component", "root"}, {"faces", refs}, {"thickness", mm(thickness)}, {"side", side},
                {"operation", operation}, {"body", body}};
}

// An upright side of a body: a flat one of a length, or a round one (convex, its axis inside) of a radius and an angle.
struct Side {
    double length = 0.0;
    double radius = 0.0;
    double angle = 0.0;
};

// An upright body: the area of its top, its sides by face name, and the pairs of neighbouring flat sides that meet at a right angle (all
// other neighbours continue each other smoothly).
struct Upright {
    double top = 0.0;
    std::map<std::string, Side> sides;
    std::vector<std::pair<std::string, std::string>> corners;
};

// The area a side has at a distance from itself (negative: inside), per mm of height, summed over the distances from 0 to d.
double layer(const Side& s, double d) {
    if (s.radius == 0.0) return s.length * std::abs(d);
    return s.angle / 2.0 * std::abs((s.radius + d) * (s.radius + d) - s.radius * s.radius);
}

// The volume of faces of the body grown by d to one side (d > 0 outside, d < 0 inside): every layer, plus the mitres outside and less what
// the layers share inside.
double grown(const Upright& b, const std::set<std::string>& faces, double d) {
    const double t = std::abs(d), sign = d > 0.0 ? 1.0 : -1.0;
    double v = 0.0;
    int caps = 0;
    for (const char* cap : {"f2:end", "f2:start"})
        if (faces.count(cap)) {
            ++caps;
            v += b.top * t;
        }
    for (const auto& [name, side] : b.sides)
        if (faces.count(name)) v += layer(side, d) * (kHeight + sign * caps * t);
    for (const auto& [one, other] : b.corners)
        if (faces.count(one) && faces.count(other)) v += sign * t * t * (kHeight + sign * caps * t);
    return v;
}

double thickened(const Upright& b, const std::set<std::string>& faces, double t, const std::string& side) {
    if (side == "outside") return grown(b, faces, t);
    if (side == "inside") return grown(b, faces, -t);
    return grown(b, faces, t / 2.0) + grown(b, faces, -t / 2.0);
}

// The box 60 x 40 x 10 with the vertical edge at the origin rounded by 6: front l1 (54 long), right l2, back l3, left l4 (34 long).
const std::string kRound = "f3:fillet:f2:lateral:p1";
Upright roundedBox() {
    return {60.0 * 40.0 - 36.0 * (1.0 - kPi / 4.0),
            {{"f2:side:l1", {54.0, 0, 0}}, {"f2:side:l2", {40.0, 0, 0}}, {"f2:side:l3", {60.0, 0, 0}}, {"f2:side:l4", {34.0, 0, 0}}, {kRound, {0, 6.0, kPi / 2.0}}},
            {{"f2:side:l1", "f2:side:l2"}, {"f2:side:l2", "f2:side:l3"}, {"f2:side:l3", "f2:side:l4"}}};
}
Json roundedBoxDocument(const Json& step, bool makesBody) {
    const Json fillet{{"id", "f3"}, {"type", "fillet"}, {"name", "f3"}, {"component", "root"},
                      {"sets", Json::array({{{"edges", Json::array({Json{{"body", "b1"}, {"edge", "f2:lateral:p1"}}})}, {"radius", mm(6)}}})}};
    return boxDocument(Json::array({fillet, step}), makesBody ? Json::array({body("b2", "f4")}) : Json::array());
}

// A slot: centres 30 apart, radius 8, 10 high; straight sides l1 (front) and l2 (back), round ones a1 (right) and a2 (left).
Upright slot() {
    return {30.0 * 16.0 + kPi * 64.0, {{"f2:side:l1", {30.0, 0, 0}}, {"f2:side:l2", {30.0, 0, 0}}, {"f2:side:a1", {0, 8.0, kPi}}, {"f2:side:a2", {0, 8.0, kPi}}}, {}};
}
Json slotDocument(const Json& step, bool makesBody) {
    Json s{{"points", Json::array({point("c1", -15, 0), point("c2", 15, 0), point("s1", -15, -8), point("s2", 15, -8), point("e2", 15, 8), point("e1", -15, 8)})},
           {"lines", Json::array({line("l1", "s1", "s2"), line("l2", "e2", "e1")})},
           {"circles", Json::array()},
           {"arcs", Json::array({Json{{"id", "a1"}, {"center", "c2"}, {"start", "s2"}, {"end", "e2"}, {"construction", false}},
                                 Json{{"id", "a2"}, {"center", "c1"}, {"start", "e1"}, {"end", "s1"}, {"construction", false}}})},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"c1", "c2", "s1", "s2", "e2", "e1"}) s["constraints"].push_back(constraint("kk" + std::to_string(++k), "fix", {p}));
    Json bodies = Json::array({body("b1", "f2")});
    if (makesBody) bodies.push_back(body("b2", "f4"));
    return document(Json::array({sketchStep("f1", s), profileExtrude("f2", "f1", "a1,a2,l1,l2", kHeight, "newBody", "b1"), step}), bodies);
}

// One combination as a new body on every side: the state, the check, the volume, the number of faces, and the body it came from.
void checkNewBody(Client& c, const Upright& shape, const std::function<Json(const Json&, bool)>& document, const std::vector<std::string>& faces, double t,
                  std::size_t faceCount) {
    for (const char* direction : {"outside", "inside", "both"}) {
        const std::string side = direction;
        std::string list;
        for (const std::string& f : faces) list += f + " ";
        CAPTURE(list);
        CAPTURE(side);
        CAPTURE(t);
        const Reply r = c.sync(document(thickenStep("f4", faces, t, side, "newBody", "b2"), true));
        INFO(stepResult(r, "f4").dump());
        REQUIRE(stateOf(r, "f4") == "ok");
        CHECK(stepResult(r, "f4")["check"]["valid"] == true);
        CHECK(stepResult(r, "f4")["check"]["solids"] == 1);
        CHECK(volumeOf(r, "b2") == doctest::Approx(thickened(shape, {faces.begin(), faces.end()}, t, side)).epsilon(1e-8));
        std::string names;
        for (const std::string& n : faceNames(r, "b2")) names += n + " ";
        CAPTURE(names);
        CHECK(faceNames(r, "b2").size() == faceCount);
        CHECK(volumeOf(r, "b1") == doctest::Approx(shape.top * kHeight).epsilon(1e-8));
    }
}

} // namespace

// ------------------------------------------------------------------------------------------------ the whole engine

// The number of faces is always: base and offset of every chosen face, and one wall per free edge.
TEST_CASE("thicken border: the top of a box with a rounded vertical edge together with its sides") {
    Client c;
    const Upright box = roundedBox();
    const std::string top = "f2:end", front = "f2:side:l1", right = "f2:side:l2", back = "f2:side:l3", left = "f2:side:l4";
    SUBCASE("a side next to the rounding, alone and with the other one") {
        for (const double t : {0.5, 2.0, 5.0}) {
            checkNewBody(c, box, roundedBoxDocument, {top, front}, t, 4 + 7);
            checkNewBody(c, box, roundedBoxDocument, {top, left}, t, 4 + 7);
        }
        checkNewBody(c, box, roundedBoxDocument, {top, front, left}, 2, 6 + 9);
    }
    SUBCASE("the rounding, alone and with one or both of its neighbours") {
        for (const double t : {0.5, 2.0, 5.0}) checkNewBody(c, box, roundedBoxDocument, {top, kRound}, t, 4 + 7);
        checkNewBody(c, box, roundedBoxDocument, {top, front, kRound}, 2, 6 + 7);
        checkNewBody(c, box, roundedBoxDocument, {top, front, kRound, left}, 2, 8 + 7);
    }
    SUBCASE("two and three sides with corners between them") {
        checkNewBody(c, box, roundedBoxDocument, {top, front, right}, 2, 6 + 7);
        checkNewBody(c, box, roundedBoxDocument, {top, front, right, back}, 2, 8 + 7);
        checkNewBody(c, box, roundedBoxDocument, {top, right, back}, 2, 6 + 7);
    }
    SUBCASE("top and bottom with the side between them") { checkNewBody(c, box, roundedBoxDocument, {top, "f2:start", front}, 2, 6 + 10); }
}

TEST_CASE("thicken border: the top of a slot together with its sides") {
    Client c;
    const Upright s = slot();
    const std::string top = "f2:end", front = "f2:side:l1", back = "f2:side:l2", right = "f2:side:a1", left = "f2:side:a2";
    for (const double t : {0.5, 2.0, 5.0}) {
        checkNewBody(c, s, slotDocument, {top, front}, t, 4 + 6);
        checkNewBody(c, s, slotDocument, {top, right}, t, 4 + 6);
    }
    checkNewBody(c, s, slotDocument, {top, front, back}, 2, 6 + 8);
    checkNewBody(c, s, slotDocument, {top, right, left}, 2, 6 + 8);
    checkNewBody(c, s, slotDocument, {top, front, right}, 2, 6 + 6);
    checkNewBody(c, s, slotDocument, {top, front, right, left}, 2, 8 + 6);
    checkNewBody(c, s, slotDocument, {top, front, right, back, left}, 2, 10 + 4);
}

TEST_CASE("thicken border: join, cut and intersect with the body the faces are from") {
    Client c;
    struct Case {
        Upright shape;
        std::function<Json(const Json&, bool)> document;
        std::vector<std::string> faces;
    };
    const std::vector<Case> cases{{roundedBox(), roundedBoxDocument, {"f2:end", "f2:side:l1"}},
                                  {roundedBox(), roundedBoxDocument, {"f2:end", "f2:side:l1", "f2:side:l2"}},
                                  {roundedBox(), roundedBoxDocument, {"f2:end", kRound}},
                                  {slot(), slotDocument, {"f2:end", "f2:side:l1"}},
                                  {slot(), slotDocument, {"f2:end", "f2:side:a1"}}};
    for (std::size_t i = 0; i < cases.size(); ++i) {
        CAPTURE(i);
        const Case& k = cases[i];
        const std::set<std::string> faces(k.faces.begin(), k.faces.end());
        const double whole = k.shape.top * kHeight;
        const auto run = [&](const char* side, const char* operation) { return c.sync(k.document(thickenStep("f4", k.faces, 2, side, operation, "b1"), false)); };

        const Reply outside = run("outside", "join");
        INFO(stepResult(outside, "f4").dump());
        REQUIRE(stateOf(outside, "f4") == "ok");
        CHECK(volumeOf(outside, "b1") == doctest::Approx(whole + grown(k.shape, faces, 2)).epsilon(1e-8));
        // Half of it lies in the body already.
        const Reply both = run("both", "join");
        REQUIRE(stateOf(both, "f4") == "ok");
        CHECK(volumeOf(both, "b1") == doctest::Approx(whole + grown(k.shape, faces, 1)).epsilon(1e-8));
        const Reply inside = run("inside", "join");
        CHECK(stateOf(inside, "f4") == "error");
        CHECK(problemOf(inside, "f4") == "join_adds_nothing");

        const Reply cut = run("inside", "cut");
        REQUIRE(stateOf(cut, "f4") == "ok");
        CHECK(volumeOf(cut, "b1") == doctest::Approx(whole - grown(k.shape, faces, -2)).epsilon(1e-8));
        const Reply common = run("inside", "intersect");
        REQUIRE(stateOf(common, "f4") == "ok");
        CHECK(volumeOf(common, "b1") == doctest::Approx(grown(k.shape, faces, -2)).epsilon(1e-8));
    }
}

TEST_CASE("thicken border: the faces carry the names of the faces and edges they grow from, whatever the side and the thickness") {
    Client c;
    const auto build = [&](const char* side, double t) {
        const Reply r = c.sync(roundedBoxDocument(thickenStep("f4", {"f2:end", "f2:side:l1"}, t, side, "newBody", "b2"), true));
        INFO(stepResult(r, "f4").dump());
        REQUIRE(stateOf(r, "f4") == "ok");
        return faceNames(r, "b2");
    };
    const std::set<std::string> names = build("outside", 2);
    for (const char* name : {"f4:base:f2:end", "f4:offset:f2:end", "f4:base:f2:side:l1", "f4:offset:f2:side:l1", "f4:wall:f2:end:l2", "f4:wall:f2:end:l3", "f4:wall:f2:end:l4",
                             "f4:wall:f2:start:l1", "f4:wall:f2:lateral:p2"}) {
        CAPTURE(name);
        CHECK(names.count(name) == 1);
    }
    // The two edges of the rounding have a wall too, and the edge between the two faces has none.
    CHECK(names.size() == 11);
    CHECK(names.count("f4:wall:f2:end:l1") == 0);
    CHECK(build("outside", 5) == names);
    CHECK(build("inside", 2) == names);
    CHECK(build("both", 2) == names);
}

TEST_CASE("thicken border: a step on the offset face follows when the rounding, and with it the border, comes and goes") {
    Client c;
    Json doc = roundedBoxDocument(thickenStep("f4", {"f2:end", "f2:side:l1"}, 2, "outside", "newBody", "b2"), true);
    doc["timeline"].push_back(faceExtrude("f5", "b2", "f4:offset:f2:end", 3, "join", "b2"));
    const Reply rounded = c.sync(doc);
    INFO(stepResult(rounded, "f5").dump());
    checkResolved(rounded, "f5");
    const Upright box = roundedBox();
    // The offset of the top is the top and the strip over the front layer.
    CHECK(volumeOf(rounded, "b2") == doctest::Approx(grown(box, {"f2:end", "f2:side:l1"}, 2) + 3.0 * (box.top + 54.0 * 2.0)).epsilon(1e-8));

    Json square = doc;
    for (std::size_t i = 0; i < square["timeline"].size(); ++i)
        if (square["timeline"][i]["id"] == "f3") {
            square["timeline"].erase(i);
            break;
        }
    const Reply plain = c.sync(square);
    checkResolved(plain, "f5");
    CHECK(volumeOf(plain, "b2") == doctest::Approx(2.0 * (2400.0 + 600.0) + 60.0 * 4.0 + 3.0 * (2400.0 + 120.0)).epsilon(1e-8));
}

// ------------------------------------------------------------------------------------------------ the kernel side

namespace {

// An outline pulled up by 5: from the origin along +x to (20, 0), then on as the edges given.
TopoDS_Shape pulledUp(const std::vector<TopoDS_Edge>& rest) {
    BRepBuilderAPI_MakeWire wire;
    wire.Add(BRepBuilderAPI_MakeEdge(gp_Pnt(0, 0, 0), gp_Pnt(20, 0, 0)).Edge());
    for (const TopoDS_Edge& e : rest) wire.Add(e);
    return BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(wire.Wire()).Face(), gp_Vec(0, 0, 5)).Shape();
}
TopoDS_Edge straight(gp_Pnt a, gp_Pnt b) { return BRepBuilderAPI_MakeEdge(a, b).Edge(); }
TopoDS_Edge arc(gp_Pnt a, gp_Pnt middle, gp_Pnt b) { return BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(a, middle, b).Value()).Edge(); }

// The face whose centre lies at a place.
const model::Named* faceAt(const model::BodyShape& body, const gp_Pnt& centre) {
    const model::Named* best = nullptr;
    double nearest = 1e-6;
    for (const model::Named& n : body.faces)
        if (const double d = model::detail::centreOf(n.shape).Distance(centre); d < nearest) {
            nearest = d;
            best = &n;
        }
    return best;
}
const model::Named* topOf(const model::BodyShape& body) {
    for (const model::Named& n : body.faces)
        if (BRepAdaptor_Surface(TopoDS::Face(n.shape)).GetType() == GeomAbs_Plane && std::abs(model::detail::centreOf(n.shape).Z() - 5.0) < 1e-6) return &n;
    return nullptr;
}

} // namespace

TEST_CASE("thicken border: the top and the front of outlines that turn by any angle at the end of the front") {
    // The outline turns by `degrees` at (20, 0) (90: a box, below 0: the outline goes on to the front) for 12 mm, then straight back.
    for (const double degrees : {-89.0, -60.0, -5.0, -0.01, 0.01, 5.0, 30.0, 60.0, 89.999, 90.0, 100.0, 150.0}) {
        CAPTURE(degrees);
        const double a = degrees * kPi / 180.0;
        const gp_Pnt q(20.0 + 12.0 * std::cos(a), 12.0 * std::sin(a), 0);
        const double depth = std::max(q.Y(), 0.0) + 15.0;
        const model::BodyShape body = namedAll(pulledUp({straight({20, 0, 0}, q), straight(q, {q.X(), depth, 0}), straight({q.X(), depth, 0}, {0, depth, 0}), straight({0, depth, 0}, {0, 0, 0})}));
        // The area under the outline (shoelace).
        const double area = (20.0 * q.Y() + q.X() * depth - q.X() * q.Y() + q.X() * depth) / 2.0;
        const model::Named* top = topOf(body);
        const model::Named* front = faceAt(body, {10, 0, 2.5});
        const Made outside = thicken(body, {top, front}, "outside", 2);
        INFO((outside.outcome.problem ? outside.outcome.problem->message : std::string("no problem")));
        REQUIRE(outside.ok);
        CHECK(outside.volume == doctest::Approx(2.0 * area + 200.0 + 20.0 * 4.0).epsilon(1e-8));
        CHECK(outside.outcome.tool->faces.size() == 4 + 7);
        const Made inside = thicken(body, {top, front}, "inside", 2);
        const Made both = thicken(body, {top, front}, "both", 2);
        if (degrees > 90.0) {
            // The layer of the front leaves the body at the sharp corner, so it shares only a part of its length with the layer of the top.
            checkRefused(inside);
            checkRefused(both);
            continue;
        }
        REQUIRE(inside.ok);
        REQUIRE(both.ok);
        CHECK(inside.volume == doctest::Approx(2.0 * area + 200.0 - 20.0 * 4.0).epsilon(1e-8));
        CHECK(both.volume == doctest::Approx(2.0 * area + 200.0).epsilon(1e-8));
    }
}

TEST_CASE("thicken border: half a disc, its flat and its round side with the top") {
    const model::BodyShape body = namedAll(pulledUp({arc({20, 0, 0}, {10, 10, 0}, {0, 0, 0})}));
    const double area = kPi * 50.0;
    const model::Named* top = topOf(body);
    // The flat side: outside the layer stands square on it, inside its ends leave the body through the round side.
    const model::Named* flat = faceAt(body, {10, 0, 2.5});
    const Made outside = thicken(body, {top, flat}, "outside", 2);
    REQUIRE(outside.ok);
    CHECK(outside.volume == doctest::Approx(2.0 * area + 200.0 + 80.0).epsilon(1e-8));
    checkRefused(thicken(body, {top, flat}, "inside", 2));
    checkRefused(thicken(body, {top, flat}, "both", 2));
    // The round side (radius 10, half a turn): its border is square to the edge, the kernel's own offset takes it. The plausibility check
    // has to allow for the mitre along half a circle.
    const model::Named* round = nullptr;
    for (const model::Named& n : body.faces)
        if (BRepAdaptor_Surface(TopoDS::Face(n.shape)).GetType() == GeomAbs_Cylinder) round = &n;
    for (const double t : {0.5, 2.0, 4.0}) {
        CAPTURE(t);
        const double ringOut = kPi / 2.0 * ((10.0 + t) * (10.0 + t) - 100.0), ringIn = kPi / 2.0 * (100.0 - (10.0 - t) * (10.0 - t));
        const Made out = thicken(body, {top, round}, "outside", t);
        REQUIRE(out.ok);
        CHECK(out.volume == doctest::Approx(area * t + ringOut * (5.0 + t)).epsilon(1e-8));
        const Made in = thicken(body, {top, round}, "inside", t);
        REQUIRE(in.ok);
        CHECK(in.volume == doctest::Approx(area * t + ringIn * (5.0 - t)).epsilon(1e-8));
    }
}

TEST_CASE("thicken border: a side next to a hollow round one ended the process without a smooth transition too") {
    // A box 20 x 10 whose back is an arc going in by 6 mm; the right side (10 long) meets it at an angle.
    const model::BodyShape body = namedAll(pulledUp({straight({20, 0, 0}, {20, 10, 0}), arc({20, 10, 0}, {10, 4, 0}, {0, 10, 0}), straight({0, 10, 0}, {0, 0, 0})}));
    // The segment the arc takes off: chord 20, height 6.
    const double r = (100.0 + 36.0) / 12.0;
    const double segment = r * r * std::asin(10.0 / r) - 10.0 * (r - 6.0);
    const Made m = thicken(body, {topOf(body), faceAt(body, {20, 5, 2.5})}, "outside", 2);
    INFO((m.outcome.problem ? m.outcome.problem->message : std::string("no problem")));
    REQUIRE(m.ok);
    CHECK(m.volume == doctest::Approx(2.0 * (200.0 - segment) + 100.0 + 40.0).epsilon(1e-8));
}

TEST_CASE("thicken border: a mitre that reaches a hole of its face is refused, the process goes on") {
    // A plate 20 x 10 x 5 with a hole of radius 2.5 in the middle; 2.5 mm are left between the hole and the front.
    const TopoDS_Shape plate = pulledUp({straight({20, 0, 0}, {20, 10, 0}), straight({20, 10, 0}, {0, 10, 0}), straight({0, 10, 0}, {0, 0, 0})});
    const model::BodyShape body = namedAll(BRepAlgoAPI_Cut(plate, BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(10, 5, -1), gp_Dir(0, 0, 1)), 2.5, 10.0).Shape()).Shape());
    const double area = 200.0 - kPi * 6.25;
    const std::vector<const model::Named*> faces{topOf(body), faceAt(body, {10, 0, 2.5})};
    const Made fits = thicken(body, faces, "both", 4);
    REQUIRE(fits.ok);
    CHECK(fits.volume == doctest::Approx(4.0 * (area + 100.0)).epsilon(1e-8));
    checkRefused(thicken(body, faces, "both", 6));
    checkRefused(thicken(body, faces, "inside", 3));
    const Made outside = thicken(body, faces, "outside", 6);
    REQUIRE(outside.ok);
    CHECK(outside.volume == doctest::Approx(6.0 * (area + 100.0) + 20.0 * 36.0).epsilon(1e-8));
}

TEST_CASE("thicken border: an edge the pieces cannot be mitred along is refused with a reason") {
    // The top with the right side and the hollow back of the body above: right side and back meet at an angle on a straight edge of a
    // curved face.
    const model::BodyShape body = namedAll(pulledUp({straight({20, 0, 0}, {20, 10, 0}), arc({20, 10, 0}, {10, 4, 0}, {0, 10, 0}), straight({0, 10, 0}, {0, 0, 0})}));
    const model::Named* back = nullptr;
    for (const model::Named& n : body.faces)
        if (BRepAdaptor_Surface(TopoDS::Face(n.shape)).GetType() == GeomAbs_Cylinder) back = &n;
    const Made m = thicken(body, {topOf(body), faceAt(body, {20, 5, 2.5}), back}, "outside", 2);
    checkRefused(m);
    CHECK(m.outcome.problem->message.find("neither a straight one between flat faces nor a circle") != std::string::npos);
}

TEST_CASE("thicken border: where the kernel's offset takes a set as a whole, the pieces give the same volume") {
    const model::BodyShape body = namedBox("f1", gp_Pnt(0, 0, 0), gp_Pnt(20, 10, 5));
    std::vector<TopoDS_Face> faces;
    for (const model::Named& n : body.faces) faces.push_back(model::detail::faceInSolid(body, n));
    int compared = 0;
    for (unsigned chosen = 1; chosen < (1u << faces.size()); ++chosen)
        for (const int side : {1, -1, 0}) {
            std::vector<TopoDS_Face> set;
            for (std::size_t i = 0; i < faces.size(); ++i)
                if (chosen >> i & 1u) set.push_back(faces[i]);
            // Two opposite faces alone are two sets, not one.
            if (set.size() < 2) continue;
            features::thicken::ThickParams p;
            p.thickness = 2.0;
            p.growth = side < 0 ? -1.0 : 1.0;
            p.both = side == 0;
            p.what = "Thicken f5";
            CAPTURE(chosen);
            CAPTURE(side);
            CHECK(features::thicken::endsFit(set, p));
            kernel::Interrupt interrupt({});
            const auto whole = features::thicken::thickenWhole(set, p, interrupt);
            const auto pieces = features::thicken::thickenPieces(set, p, interrupt);
            if (!whole.failure.empty()) {
                CHECK(set.size() == 2);
                CHECK_FALSE(pieces.failure.empty());
                continue;
            }
            REQUIRE_MESSAGE(pieces.failure.empty(), pieces.failure);
            CHECK(kernel::measureVolume(pieces.solid) == doctest::Approx(kernel::measureVolume(whole.solid)).epsilon(1e-9));
            CHECK(kernel::inspectShape(pieces.solid).faceCount == kernel::inspectShape(whole.solid).faceCount);
            ++compared;
        }
    CHECK(compared == (63 - 6 - 3) * 3);
}
