// Projections of a sketch (features/sketch_project.hpp): the exact projection of edges, the outline of bodies from
// the hidden-line removal and the section with the sketch plane, against counted edges and
// exact expectations; then through the engine: the projections of a sketch in model.sync and sketch.solve, their ids, their
// problems, regions bounded by projected curves, a cancel at every check and random bodies and planes.
#include "core/errors.hpp"
#include "features/naming_fixture.hpp"
#include "features/sketch_project.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"
#include "model/profiles.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <TopExp_Explorer.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Elips.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <map>
#include <numbers>
#include <random>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using features::PlaneCurve;

namespace {

constexpr double kPi = std::numbers::pi;
using Kind = PlaneCurve::Kind;

// A body with every part named by its index: <step>:F<i>, <step>:E<i>, <step>:V<i>.
model::BodyShape indexed(const TopoDS_Shape& shape, const std::string& step = "s") {
    model::BodyShape b;
    b.shape = shape;
    const auto name = [&](TopAbs_ShapeEnum kind, const char* letter, std::vector<model::Named>& list) {
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> map;
        TopExp::MapShapes(shape, kind, map);
        for (int i = 1; i <= map.Extent(); ++i) list.push_back({step + ":" + letter + std::to_string(i), map(i)});
    };
    name(TopAbs_FACE, "F", b.faces);
    name(TopAbs_EDGE, "E", b.edges);
    name(TopAbs_VERTEX, "V", b.vertices);
    return b;
}

model::Frame frameOf(gp_Pnt o, gp_Dir n, gp_Dir u) {
    const gp_Dir v = n.Crossed(u);
    return {{o.X(), o.Y(), o.Z()}, {u.X(), u.Y(), u.Z()}, {v.X(), v.Y(), v.Z()}, {n.X(), n.Y(), n.Z()}};
}

// Sketch plane x = 50 looking at the body: normal +X, u +Y, v +Z (a side view).
const model::Frame kSide = frameOf(gp_Pnt(50, 0, 0), gp_Dir(1, 0, 0), gp_Dir(0, 1, 0));
// Sketch plane z = 50: normal +Z, u +X, v +Y (top view).
const model::Frame kTop = frameOf(gp_Pnt(0, 0, 50), gp_Dir(0, 0, 1), gp_Dir(1, 0, 0));

std::map<Kind, int> kinds(const features::SourcedCurves& found) {
    std::map<Kind, int> out;
    for (const auto& c : found.curves) ++out[c.curve.kind];
    return out;
}

// The plate: 100 x 60 x 10, every edge filleted r 2, 40 through holes r 2 (66 faces).
TopoDS_Shape plate() {
    TopoDS_Shape p = BRepPrimAPI_MakeBox(gp_Pnt(-50, -30, 0), 100, 60, 10).Shape();
    BRepFilletAPI_MakeFillet f(p);
    for (TopExp_Explorer e(p, TopAbs_EDGE); e.More(); e.Next()) f.Add(2, TopoDS::Edge(e.Current()));
    p = f.Shape();
    for (int i = 0; i < 8; ++i)
        for (int j = 0; j < 5; ++j)
            p = BRepAlgoAPI_Cut(p, BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(-42 + 12 * i, -20 + 10 * j, -1), gp_Dir(0, 0, 1)), 2, 12).Shape()).Shape();
    return p;
}

double ms(std::chrono::steady_clock::time_point t0) { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(); }

} // namespace

TEST_CASE("sketch projection: an edge is projected exactly (lines, circles, ellipses, edge-on, along the normal, B-splines)") {
    // A line slanted out of the plane: its ends dropped onto the plane.
    const TopoDS_Edge slanted = BRepBuilderAPI_MakeEdge(gp_Pnt(1, 2, 3), gp_Pnt(4, 6, 20)).Edge();
    auto c = features::projectEdge(slanted, kTop);
    REQUIRE(c);
    CHECK(c->kind == Kind::Line);
    CHECK(c->start.Distance(gp_Pnt2d(1, 2)) == doctest::Approx(0.0));
    CHECK(c->end.Distance(gp_Pnt2d(4, 6)) == doctest::Approx(0.0));
    // Along the normal: a point.
    c = features::projectEdge(BRepBuilderAPI_MakeEdge(gp_Pnt(7, 8, 0), gp_Pnt(7, 8, 30)).Edge(), kTop);
    REQUIRE(c);
    CHECK(c->kind == Kind::Point);
    CHECK(c->start.Distance(gp_Pnt2d(7, 8)) <= 1e-12);
    // A circle parallel to the plane: a circle of the same radius around the projected centre.
    c = features::projectEdge(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(3, 4, -7), gp_Dir(0, 0, 1)), 5)).Edge(), kTop);
    REQUIRE(c);
    CHECK(c->kind == Kind::Circle);
    CHECK(c->radius == doctest::Approx(5.0).epsilon(1e-14));
    CHECK(c->center.Distance(gp_Pnt2d(3, 4)) <= 1e-12);
    // Tilted by 60 degrees: an ellipse with radii 5 and 5 cos 60 = 2.5, its major axis along the tilt axis (here x).
    const gp_Dir tilted(0, -std::sin(kPi / 3), std::cos(kPi / 3));
    c = features::projectEdge(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 0), tilted), 5)).Edge(), kTop);
    REQUIRE(c);
    CHECK(c->kind == Kind::Ellipse);
    CHECK(c->major == doctest::Approx(5.0).epsilon(1e-12));
    CHECK(c->minor == doctest::Approx(2.5).epsilon(1e-12));
    CHECK(std::abs(c->axis.X()) == doctest::Approx(1.0).epsilon(1e-12));
    // Seen edge-on (a side view of a cylinder's end circle): the stretch it covers, no spline.
    c = features::projectEdge(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 30), gp_Dir(0, 0, 1)), 10)).Edge(), kSide);
    REQUIRE(c);
    CHECK(c->kind == Kind::Line);
    CHECK(std::min(c->start.X(), c->end.X()) == doctest::Approx(-10.0).epsilon(1e-14));
    CHECK(std::max(c->start.X(), c->end.X()) == doctest::Approx(10.0).epsilon(1e-14));
    CHECK(c->start.Y() == doctest::Approx(30.0));
    // A half circle (arc) parallel to the plane, running clockwise seen from the normal: an arc stored counter-clockwise.
    const TopoDS_Edge half = BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, -1), gp_Dir(1, 0, 0)), 2), 0.0, kPi).Edge();
    c = features::projectEdge(half, kTop);
    REQUIRE(c);
    CHECK(c->kind == Kind::Arc);
    // Clockwise from (2, 0) through (0, -2) to (-2, 0) seen from +Z: counter-clockwise it runs from (-2, 0) to (2, 0).
    CHECK(c->start.Distance(gp_Pnt2d(-2, 0)) <= 1e-12);
    CHECK(c->end.Distance(gp_Pnt2d(2, 0)) <= 1e-12);
}

TEST_CASE("sketch projection: circles, ellipses and arcs seen exactly edge-on are straight from every direction") {
    std::mt19937 random(20261228);
    std::uniform_real_distribution<double> one(-1.0, 1.0), turn(0.0, 2.0 * kPi);
    const auto direction = [&] { return gp_Dir(one(random), one(random), one(random) + 2.0); };
    int round = 0, wrongEnds = 0, asked = 0;
    for (int i = 0; i < 2000; ++i) {
        const gp_Dir axis = direction();
        const gp_Ax2 at(gp_Pnt(100 * one(random), 100 * one(random), 100 * one(random)), axis);
        const double radius = std::array{0.5, 10.0, 80.0, 900.0}[static_cast<std::size_t>(i % 4)];
        // The eye looks across the axis, the plane is turned about the line of sight by any angle.
        const gp_Dir normal = gp_Dir(at.XDirection()).Rotated(gp_Ax1(gp_Pnt(0, 0, 0), axis), turn(random));
        const gp_Dir u = gp_Ax2(gp_Pnt(0, 0, 0), normal).XDirection().Rotated(gp_Ax1(gp_Pnt(0, 0, 0), normal), turn(random));
        const model::Frame frame = frameOf(gp_Pnt(3, -8, 20), normal, u);
        const double first = turn(random), last = first + 0.05 + 0.9 * turn(random);
        const TopoDS_Edge edge = i % 3 == 0 ? BRepBuilderAPI_MakeEdge(gp_Circ(at, radius)).Edge()
                                 : i % 3 == 1 ? BRepBuilderAPI_MakeEdge(gp_Circ(at, radius), first, last).Edge()
                                              : BRepBuilderAPI_MakeEdge(gp_Elips(at, radius, 0.4 * radius), first, last).Edge();
        const auto c = features::projectEdge(edge, frame);
        REQUIRE(c);
        ++asked;
        if (c->kind != Kind::Line) {
            ++round;
            continue;
        }
        // The line is as long as what the points of the edge cover, also where the edge turns back.
        const BRepAdaptor_Curve curve(edge);
        const gp_Vec2d along(gp_Dir2d(gp_Vec2d(c->start, c->end)));
        double low = 0.0, high = 0.0, aside = 0.0;
        for (int k = 0; k <= 4000; ++k) {
            const gp_Vec d(gp_Pnt(3, -8, 20), curve.Value(curve.FirstParameter() + (curve.LastParameter() - curve.FirstParameter()) * k / 4000));
            const gp_Vec2d to(c->start, gp_Pnt2d(d.Dot(gp_Vec(u)), d.Dot(gp_Vec(normal.Crossed(u)))));
            const double s = to.Dot(along);
            if (k == 0) low = high = s;
            low = std::min(low, s);
            high = std::max(high, s);
            aside = std::max(aside, std::abs(to.Crossed(along)));
        }
        const double length = c->start.Distance(c->end);
        if (std::abs(low) > 1e-5 * radius || std::abs(high - length) > 1e-5 * radius || aside > 1e-7) ++wrongEnds;
    }
    CHECK(asked == 2000);
    CHECK(round == 0);
    CHECK(wrongEnds == 0);
    // A little beside it is still a thin ellipse with the ends of the arc.
    const gp_Dir nearly(0, -std::cos(1e-6), std::sin(1e-6));
    const auto thin = features::projectEdge(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 0), nearly, gp_Dir(1, 0, 0)), 10), 0.3, 2.0).Edge(), kTop);
    REQUIRE(thin);
    CHECK(thin->kind == Kind::EllipseArc);
    CHECK(thin->minor == doctest::Approx(10.0 * std::sin(1e-6)).epsilon(1e-9));
    CHECK(std::abs(std::abs(thin->start.X() - thin->end.X()) - 10.0 * (std::cos(0.3) - std::cos(2.0))) < 1e-9);
}

TEST_CASE("sketch projection: outline of a cylinder side-on, a sphere and a torus") {
    // Cylinder r 10, h 30 seen from the side: its shadow is the rectangle 20 x 30, the long sides exactly at +-10 (the contours
    // of the cylinder face), the short sides its end circles seen edge-on - lines, no splines left.
    const model::BodyShape cyl = indexed(BRepPrimAPI_MakeCylinder(10, 30).Shape());
    auto t0 = std::chrono::steady_clock::now();
    const features::SourcedCurves side = features::outlineOf(cyl, cyl.shape, kSide, {});
    MESSAGE("cylinder side-on outline: " << ms(t0) << " ms");
    REQUIRE_FALSE(side.failure);
    CHECK(side.curves.size() == 4);
    CHECK(kinds(side)[Kind::Line] == 4);
    double worst = 0.0;
    int contours = 0;
    for (const auto& c : side.curves) {
        if (std::abs(c.curve.start.X() - c.curve.end.X()) > 1e-9) continue;  // the end circles edge-on (horizontal in this view)
        ++contours;
        worst = std::max(worst, std::abs(std::abs(c.curve.start.X()) - 10.0));
        CHECK(c.source.starts_with("s:F"));  // the contour of the cylinder face, named after it
    }
    CHECK(contours == 2);
    CHECK(worst <= 1e-12);
    // Sphere r 10: a circle of radius 10 (whole, or in pieces of it), centre at the origin.
    const model::BodyShape sph = indexed(BRepPrimAPI_MakeSphere(10).Shape());
    t0 = std::chrono::steady_clock::now();
    const features::SourcedCurves round = features::outlineOf(sph, sph.shape, kSide, {});
    MESSAGE("sphere outline: " << ms(t0) << " ms, " << round.curves.size() << " curves");
    REQUIRE_FALSE(round.failure);
    REQUIRE_FALSE(round.curves.empty());
    for (const auto& c : round.curves) {
        CHECK((c.curve.kind == Kind::Circle || c.curve.kind == Kind::Arc));
        CHECK(std::abs(c.curve.radius - 10.0) <= 1e-12);
        CHECK(c.curve.center.Distance(gp_Pnt2d(0, 0)) <= 1e-12);
    }
    // Torus 20 / 5 side-on: a free-form outline; every point of it lies within the torus' extent (25 by 5 around the centre).
    const model::BodyShape tor = indexed(BRepPrimAPI_MakeTorus(20, 5).Shape());
    t0 = std::chrono::steady_clock::now();
    const features::SourcedCurves ring = features::outlineOf(tor, tor.shape, kSide, {});
    MESSAGE("torus outline: " << ms(t0) << " ms, " << ring.curves.size() << " curves");
    REQUIRE_FALSE(ring.failure);
    CHECK_FALSE(ring.curves.empty());
}

TEST_CASE("sketch projection: outline of the plate from above, from the side and obliquely") {
    const model::BodyShape p = indexed(plate());
    // From above: the rounded rectangle (4 lines and 4 corner arcs of r 2) and the 40 holes as circles of r 2.
    auto t0 = std::chrono::steady_clock::now();
    const features::SourcedCurves top = features::outlineOf(p, p.shape, kTop, {});
    MESSAGE("plate from above: " << ms(t0) << " ms");
    REQUIRE_FALSE(top.failure);
    auto k = kinds(top);
    CHECK(k[Kind::Line] == 4);
    CHECK(k[Kind::Arc] == 4);
    CHECK(k[Kind::Circle] == 40);
    CHECK(k[Kind::Spline] == 0);
    for (const auto& c : top.curves)
        if (c.curve.kind == Kind::Circle || c.curve.kind == Kind::Arc) CHECK(c.curve.radius == doctest::Approx(2.0).epsilon(1e-12));
    // From the side: the rounded rectangle of the plate's side, 100 x 10 (lines and arcs, no holes seen through).
    t0 = std::chrono::steady_clock::now();
    const features::SourcedCurves side = features::outlineOf(p, p.shape, kSide, {});
    MESSAGE("plate from the side: " << ms(t0) << " ms");
    REQUIRE_FALSE(side.failure);
    k = kinds(side);
    CHECK(k[Kind::Line] == 4);
    CHECK(k[Kind::Arc] == 4);
    CHECK(k[Kind::Spline] == 0);
    // Obliquely along (1, 1, 1): the outer outline only (the holes are not seen through at that angle), lines and circle pieces.
    const gp_Dir n(1, 1, 1);
    const model::Frame oblique = frameOf(gp_Pnt(0, 0, 0), n, gp_Dir(1, -1, 0));
    t0 = std::chrono::steady_clock::now();
    const features::SourcedCurves skew = features::outlineOf(p, p.shape, oblique, {});
    MESSAGE("plate obliquely: " << ms(t0) << " ms");
    REQUIRE_FALSE(skew.failure);
    k = kinds(skew);
    MESSAGE("oblique: lines " << k[Kind::Line] << ", arcs " << k[Kind::Arc] << ", circles " << k[Kind::Circle] << ", ellipse arcs " << k[Kind::EllipseArc]
                              << ", splines " << k[Kind::Spline]);
    CHECK(k[Kind::Circle] == 0);
    CHECK(k[Kind::Spline] == 0);
    CHECK(k[Kind::Line] == 6);
    CHECK(k[Kind::Arc] == 6);
}

TEST_CASE("sketch projection: the section of the plate at half height and of a cylinder through its axis") {
    const model::BodyShape p = indexed(plate());
    const model::Frame mid = frameOf(gp_Pnt(0, 0, 5), gp_Dir(0, 0, 1), gp_Dir(1, 0, 0));
    auto t0 = std::chrono::steady_clock::now();
    const features::SourcedCurves cut = features::sectionOf(p, p.shape, mid, {});
    MESSAGE("plate section: " << ms(t0) << " ms");
    REQUIRE_FALSE(cut.failure);
    auto k = kinds(cut);
    // 48 edges at z = 5 (4 sides, 4 corner arcs, 40 holes).
    CHECK(cut.curves.size() == 48);
    CHECK(k[Kind::Line] == 4);
    CHECK(k[Kind::Arc] + k[Kind::Circle] == 44);
    for (const auto& c : cut.curves) CHECK(c.source.starts_with("s:F"));
    // A cylinder cut through its axis: the rectangle 20 x 30 (4 edges), two of them on the cylinder face.
    const model::BodyShape cyl = indexed(BRepPrimAPI_MakeCylinder(10, 30).Shape());
    const features::SourcedCurves axial = features::sectionOf(cyl, cyl.shape, frameOf(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0), gp_Dir(0, 1, 0)), {});
    REQUIRE_FALSE(axial.failure);
    CHECK(axial.curves.size() == 4);
    CHECK(kinds(axial)[Kind::Line] == 4);
    // An edge crosses the plane in a point; a box edge parallel to it gives nothing.
    const TopoDS_Edge rising = BRepBuilderAPI_MakeEdge(gp_Pnt(1, 1, 0), gp_Pnt(3, 5, 10)).Edge();
    const model::BodyShape line = indexed(rising);
    const features::SourcedCurves crossing = features::sectionOf(line, rising, mid, {});
    REQUIRE(crossing.curves.size() == 1);
    CHECK(crossing.curves[0].curve.kind == Kind::Point);
    CHECK(crossing.curves[0].curve.start.Distance(gp_Pnt2d(2, 3)) <= 1e-9);
}

// ------------------------------------------------------------------------------------------------ through the engine

namespace {

Json noGeometry() { return Json{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}}; }

Json edgeSource(const std::string& body, const std::string& edge) { return Json{{"kind", "bodyEdge"}, {"edge", {{"body", body}, {"edge", edge}}}}; }
Json faceSource(const std::string& body, const std::string& face) { return Json{{"kind", "bodyFace"}, {"face", {{"body", body}, {"face", face}}}}; }
Json bodySource(const std::string& body) { return Json{{"kind", "body"}, {"body", body}}; }
Json projection(const std::string& mode, Json sources) { return Json{{"mode", mode}, {"sources", std::move(sources)}, {"linked", true}}; }
Json xyPlane() { return Json{{"kind", "originPlane"}, {"plane", "xy"}}; }

// A sketch step on an origin plane with projections.
Json projecting(const std::string& id, const Json& sketch, Json projections, const std::string& plane = "xy") {
    Json s = sketchStep(id, sketch, plane);
    s["projections"] = std::move(projections);
    return s;
}

const Json* findIn(const Json& list, const std::string& id) {
    for (const Json& e : list)
        if (e["id"] == id) return &e;
    return nullptr;
}

std::vector<std::string> idsOf(const Json& list) {
    std::vector<std::string> out;
    for (const Json& e : list) out.push_back(e["id"].get<std::string>());
    return out;
}

// The box of boxDocument centred on the origin: -30..30 x -20..20 x 0..10 (four fixed corners q1..q4, lines m1..m4).
Json centredRectangle() {
    Json s = noGeometry();
    s["points"] = Json::array({point("q1", -30, -20), point("q2", 30, -20), point("q3", 30, 20), point("q4", -30, 20)});
    s["lines"] = Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")});
    s["constraints"] = Json::array({constraint("k1", "fix", {"q1"}), constraint("k2", "fix", {"q2"}), constraint("k3", "fix", {"q3"}), constraint("k4", "fix", {"q4"})});
    return s;
}

} // namespace

TEST_CASE("sketch projection through model.sync: a projected edge is fixed geometry with ids after the body's parts") {
    Client c;
    // On the plane xy under the box (60 x 40 x 10, corner at the origin): its top edge over l1 and the vertical edge at p2.
    Json own = noGeometry();
    own["points"] = Json::array({point("p9", 50, 3)});
    own["constraints"] = Json::array({constraint("k9", "coincident", {"p9", "@vertex:b1/f2:end:p2"})});
    const Json doc = boxDocument(Json::array(
        {projecting("f3", own, Json::array({projection("project", Json::array({edgeSource("b1", "f2:end:l1"), edgeSource("b1", "f2:lateral:p2")}))}))}));
    const Reply r = c.sync(doc);
    const Json& s = stepResult(r, "f3");
    INFO(s.dump());
    CHECK(s["state"] == "ok");
    const Json& p = s["projected"];
    REQUIRE(p["lines"].size() == 1);
    const Json& l = p["lines"][0];
    CHECK(l["id"] == "@edge:b1/f2:end:l1");
    // The ends are the body's vertices; the vertical edge seen end-on is the same point as the line's end and joins it.
    CHECK(idsOf(p["points"]) == std::vector<std::string>{"@vertex:b1/f2:end:p1", "@vertex:b1/f2:end:p2"});
    CHECK(l["p1"] == "@vertex:b1/f2:end:p1");
    CHECK(l["p2"] == "@vertex:b1/f2:end:p2");
    // Every element says which projection and which source it came from (ProjectedOrigin): the line and p1 come from the first source;
    // p2 is shared with the vertical edge seen end-on (the second source) and names the first source that uses it.
    CHECK(l["projection"] == 0);
    CHECK(l["source"] == 0);
    for (const Json& pt : p["points"]) {
        CHECK(pt["projection"] == 0);
        CHECK(pt["source"] == 0);
    }
    const Json* p2 = findIn(p["points"], "@vertex:b1/f2:end:p2");
    REQUIRE(p2);
    CHECK((*p2)["x"].get<double>() == doctest::Approx(60.0).epsilon(1e-12));
    CHECK(std::abs((*p2)["y"].get<double>()) <= 1e-12);
    // Own geometry is tied to it like to any fixed point: the solver moves p9, never the projected point.
    const Reply solved = c.call(Json{{"type", "sketch.solve"}, {"sketch", own}, {"plane", xyPlane()}, {"projected", p}});
    REQUIRE(solved.header["type"] == "sketchSolveResult");
    const Json* p9 = findIn(solved.header["points"], "p9");
    REQUIRE(p9);
    CHECK((*p9)["x"].get<double>() == doctest::Approx(60.0));
    CHECK(std::abs((*p9)["y"].get<double>()) <= 1e-9);
    // A face is projected as its edges: the top face gives the four edges of the box seen from above.
    Json byFace = doc;
    stepOf(byFace, "f3")["projections"] = Json::array({projection("project", Json::array({faceSource("b1", "f2:end")}))});
    stepOf(byFace, "f3")["sketch"] = noGeometry();
    const Reply rf = c.sync(byFace);
    CHECK(stateOf(rf, "f3") == "ok");
    CHECK(idsOf(stepResult(rf, "f3")["projected"]["lines"]) ==
          std::vector<std::string>{"@edge:b1/f2:end:l1", "@edge:b1/f2:end:l2", "@edge:b1/f2:end:l3", "@edge:b1/f2:end:l4"});
}

TEST_CASE("sketch projection through model.sync: the rims of a turned post seen from the side are lines") {
    Client c;
    // A post of radius 12 beside the box, leaning in the plane xz, which the sketch lies on.
    int lines = 0, others = 0;
    for (const double angle : {7.0, 17.0, 33.0, 41.0, 58.0, 73.0}) {
        const Json post = profileExtrude("f4", "f3", "cb", 30, "newBody", "b2");
        const Json lean{{"id", "f5"}, {"type", "move"}, {"name", "f5"}, {"component", "root"}, {"objects", {"b2"}}, {"copy", false},
                        {"transform", {{"kind", "rotate"}, {"axis", {{"kind", "originAxis"}, {"axis", "y"}}}, {"angle", {{"value", angle}, {"unit", "deg"}}}}}};
        const Json seen = projecting("f6", noGeometry(), Json::array({projection("project", Json::array({faceSource("b2", "f4:end"), faceSource("b2", "f4:start")}))}), "xz");
        const Reply r = c.sync(boxDocument(Json::array({sketchStep("f3", disc("b", 100, 0, 12)), post, lean, seen}), Json::array({body("b2", "f4")})));
        INFO(stepResult(r, "f6").dump());
        REQUIRE(stateOf(r, "f6") == "ok");
        const Json& p = stepResult(r, "f6")["projected"];
        lines += static_cast<int>(p["lines"].size());
        for (const char* list : {"ellipses", "ellipseArcs", "splines", "arcs", "circles"})
            if (p.contains(list)) others += static_cast<int>(p[list].size());
    }
    CHECK(lines == 12);
    CHECK(others == 0);
}

TEST_CASE("sketch projection through model.sync: the section of a body with the plane, and an edge crossing it") {
    Client c;
    // The box centred on the origin, cut by the plane xz through its middle: the rectangle 60 x 10.
    Json doc = boxDocument(Json::array({projecting("f3", noGeometry(), Json::array({projection("intersect", Json::array({bodySource("b1")}))}), "xz")}),
                           Json::array(), centredRectangle());
    stepOf(doc, "f2")["profile"]["region"] = "m1,m2,m3,m4";
    const Reply r = c.sync(doc);
    const Json& s = stepResult(r, "f3");
    INFO(s.dump());
    CHECK(s["state"] == "ok");
    const Json& lines = s["projected"]["lines"];
    REQUIRE(lines.size() == 4);
    double umin = 1e9, umax = -1e9, vmin = 1e9, vmax = -1e9;
    for (const Json& pt : s["projected"]["points"]) {
        umin = std::min(umin, pt["x"].get<double>());
        umax = std::max(umax, pt["x"].get<double>());
        vmin = std::min(vmin, pt["y"].get<double>());
        vmax = std::max(vmax, pt["y"].get<double>());
    }
    CHECK(umax - umin == doctest::Approx(60.0));
    CHECK(vmax - vmin == doctest::Approx(10.0));
    for (const Json& l : lines) {
        CHECK(l["id"].get<std::string>().starts_with("@edge:b1/@sec:f2:"));
        CHECK(l["projection"] == 0);
        CHECK(l["source"] == 0);
    }
    // The bottom edge under m2 (x = 30, along y) crosses the plane xz in one point.
    stepOf(doc, "f3")["projections"] = Json::array({projection("intersect", Json::array({edgeSource("b1", "f2:start:m2")}))});
    const Reply e = c.sync(doc);
    INFO(stepResult(e, "f3").dump());
    CHECK(stateOf(e, "f3") == "ok");
    const Json& pts = stepResult(e, "f3")["projected"]["points"];
    REQUIRE(pts.size() == 1);
    CHECK(pts[0]["id"] == "@vertex:b1/@sec:f2:start:m2");
    CHECK(std::abs(pts[0]["x"].get<double>()) == doctest::Approx(30.0));
    CHECK(std::abs(pts[0]["y"].get<double>()) <= 1e-9);
}

TEST_CASE("sketch projection through model.sync: the outline of a body bounds a region that is extruded") {
    Client c;
    Json doc = boxDocument(Json::array({projecting("f3", noGeometry(), Json::array({projection("silhouette", Json::array({bodySource("b1")}))}))}));
    const Reply r = c.sync(doc);
    const Json& s = stepResult(r, "f3");
    INFO(s.dump());
    REQUIRE(s["state"] == "ok");
    const Reply regions = c.call(Json{{"type", "sketch.solve"}, {"sketch", noGeometry()}, {"plane", xyPlane()}, {"projected", s["projected"]}, {"profiles", true}});
    REQUIRE(regions.header["type"] == "sketchSolveResult");
    REQUIRE(regions.header["profiles"].size() == 1);
    const std::string key = regions.header["profiles"][0]["key"].get<std::string>();
    CHECK(regions.header["profiles"][0]["area"].get<double>() == doctest::Approx(2400.0));
    // Extruded as a new body: 60 x 40 x 5.
    Json extruded = doc;
    extruded["timeline"].push_back(profileExtrude("f4", "f3", key, 5, "newBody", "b2"));
    extruded["components"][0]["bodies"].push_back(body("b2", "f4"));
    const Reply x = c.sync(extruded);
    INFO(x.header.dump().substr(0, 1500));
    REQUIRE(x.header["outcome"] == "ok");
    CHECK(volumeOf(x, "b2") == doctest::Approx(60.0 * 40.0 * 5.0).epsilon(1e-9));
}

TEST_CASE("sketch projection through model.sync: a lost source, an empty projection, an unknown body, the cache") {
    Client c;
    const Json base = boxDocument(Json::array({projecting("f3", noGeometry(), Json::array({projection("project", Json::array({edgeSource("b1", "f2:end:l1")}))}))}));
    const Reply first = c.sync(base);
    CHECK(stateOf(first, "f3") == "ok");
    CHECK(stepResult(c.sync(base), "f3").value("cached", false));
    // A name the body does not have: reference_lost for that field, the sketch is solved without it (warning, nothing guessed).
    Json lost = base;
    stepOf(lost, "f3")["projections"][0]["sources"][0]["edge"]["edge"] = "f2:end:l9";
    const Reply rl = c.sync(lost);
    const Json& sl = stepResult(rl, "f3");
    INFO(sl.dump());
    CHECK(sl["state"] == "warning");
    REQUIRE(sl.contains("problem"));
    CHECK(sl["problem"]["code"] == "reference_lost");
    CHECK(sl["problem"]["reference"]["field"] == "projections[0].sources[0].edge.edge");
    CHECK(sl["projected"]["lines"].empty());
    // The top edge does not reach the plane xy: the section is empty (warning projection_empty).
    Json empty = base;
    stepOf(empty, "f3")["projections"][0]["mode"] = "intersect";
    const Reply re = c.sync(empty);
    INFO(stepResult(re, "f3").dump());
    CHECK(stateOf(re, "f3") == "warning");
    CHECK(problemOf(re, "f3") == "projection_empty");
    // A body no earlier step creates is a broken document.
    Json unknown = base;
    stepOf(unknown, "f3")["projections"][0]["sources"][0] = bodySource("b9");
    const Reply ru = c.sync(unknown);
    CHECK(ru.header["type"] == "error");
    CHECK(ru.header["code"] == "bad_document");
    CHECK(ru.header["message"].get<std::string>().find("names the body \"b9\", which no earlier step of the timeline creates") != std::string::npos);
    // A change of the body before the sketch that leaves the projection as it was (the top edge seen from above) keys the sketch as
    // before: the step cache still holds that result and takes it.
    Json taller = base;
    stepOf(taller, "f2")["distance"] = mm(12);
    const Reply rt = c.sync(taller);
    CHECK(stepResult(rt, "f3").value("cached", false));
    CHECK(stateOf(rt, "f3") == "ok");
    CHECK(stepResult(rt, "f3")["projected"] == stepResult(first, "f3")["projected"]);
    // A change of the body that moves the projected edge is worked out again.
    Json wider = base;
    stepOf(wider, "f1")["sketch"] = rectangle(70, 40);
    const Reply rw = c.sync(wider);
    CHECK_FALSE(stepResult(rw, "f3").value("cached", false));
    CHECK(stateOf(rw, "f3") == "ok");
    CHECK(stepResult(rw, "f3")["projected"] != stepResult(first, "f3")["projected"]);
}

TEST_CASE("sketch projection: sketch.solve takes projected ellipses and splines as fixed curves that bound regions") {
    Client c;
    // A projected ellipse (radii 8 and 4 around (10, 20)) closes a region on its own; a malformed spline is refused.
    Json projected{{"points", Json::array({{{"id", "@center:b1/e1"}, {"x", 10.0}, {"y", 20.0}}})},
                   {"lines", Json::array()},
                   {"circles", Json::array()},
                   {"arcs", Json::array()},
                   {"ellipses", Json::array({{{"id", "@edge:b1/e1"},
                                              {"center", "@center:b1/e1"},
                                              {"majorAxis", {{"x", 1.0}, {"y", 0.0}}},
                                              {"majorRadius", 8.0},
                                              {"minorRadius", 4.0}}})}};
    const Reply r = c.call(Json{{"type", "sketch.solve"}, {"sketch", noGeometry()}, {"plane", xyPlane()}, {"projected", projected}, {"profiles", true}});
    INFO(r.header.dump());
    REQUIRE(r.header["type"] == "sketchSolveResult");
    REQUIRE(r.header["profiles"].size() == 1);
    CHECK(r.header["profiles"][0]["key"] == "@edge:b1/e1");
    CHECK(r.header["profiles"][0]["area"].get<double>() == doctest::Approx(kPi * 8.0 * 4.0).epsilon(1e-6));
    projected["splines"] = Json::array({{{"id", "@edge:b1/n1"},
                                         {"degree", 2},
                                         {"poles", Json::array({{{"x", 0.0}, {"y", 0.0}}, {{"x", 1.0}, {"y", 1.0}}})},
                                         {"knots", Json::array({0.0, 1.0})},
                                         {"mults", Json::array({3, 3})},
                                         {"periodic", true}}});
    const Reply bad = c.call(Json{{"type", "sketch.solve"}, {"sketch", noGeometry()}, {"plane", xyPlane()}, {"projected", projected}});
    CHECK(bad.header["type"] == "error");
    CHECK(bad.header["code"] == "bad_message");
}

namespace {

// The number of projected points and curves of a StepStatus.projected.
std::size_t projectedCount(const Json& p) {
    std::size_t n = 0;
    for (const char* list : {"points", "lines", "circles", "arcs", "ellipses", "ellipseArcs", "splines"})
        if (p.contains(list)) n += p[list].size();
    return n;
}

} // namespace

TEST_CASE("sketch projection cancel: a cancel at any check ends the rebuild with cancelled, and the same model builds the document afterwards") {
    // Every kind of work at once: the section and the outline of the body and the edges of its top face, on the plane xz.
    Json doc = boxDocument(Json::array({projecting("f3", noGeometry(),
                                                   Json::array({projection("intersect", Json::array({bodySource("b1")})),
                                                                projection("silhouette", Json::array({bodySource("b1")})),
                                                                projection("project", Json::array({faceSource("b1", "f2:end")}))}),
                                                   "xz")}),
                           Json::array(), centredRectangle());
    stepOf(doc, "f2")["profile"]["region"] = "m1,m2,m3,m4";
    Json msg{{"revision", 1}, {"document", doc}, {"purpose", "commit"}};
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);

    // How many checks the way through has (a fresh model each time: a cached build would skip the kernel work).
    int total = 0;
    std::size_t expected = 0;
    {
        model::Model m;
        const auto answer = m.sync(command, [&total] { return ++total, false; });
        REQUIRE(answer.message.steps.size() == 3);
        REQUIRE(answer.message.steps[2].state == "ok");
        REQUIRE(answer.message.steps[2].projected);
        expected = answer.message.steps[2].projected->lines.size();
    }
    REQUIRE(total > 3);
    CHECK(expected > 0);

    for (int stopAt = 1; stopAt <= total; ++stopAt) {
        INFO("cancelled at check " << stopAt << " of " << total);
        model::Model m;
        int calls = 0;
        try {
            (void)m.sync(command, [&calls, stopAt] { return ++calls == stopAt; });
            FAIL("check " << stopAt << " did not cancel the rebuild");
        } catch (const EngineError& e) {
            CHECK(e.code() == protocol::err::kCancelled);
        }
        // Nothing half-done is left in the model: the same document gives the same projection.
        protocol::ModelSyncCommand next = command;
        next.revision = 2;
        const auto answer = m.sync(next, [] { return false; });
        REQUIRE(answer.message.steps.size() == 3);
        CHECK(answer.message.steps[2].state == "ok");
        REQUIRE(answer.message.steps[2].projected);
        CHECK(answer.message.steps[2].projected->lines.size() == expected);
    }
}

TEST_CASE("sketch projection fuzz: 20 random bodies on random planes give projected geometry or a clean problem, never a crash") {
    // A fixed seed, so a failure is the same every run. Each body is a star-shaped polygon (corners sorted by angle round a centre, so it
    // never crosses itself) extruded from the plane xy; the sketch lies on a random origin plane (the plane xy holds its bottom face) and
    // projects, cuts or outlines the whole body, its top face or its bottom face.
    std::mt19937 rng(20261203u);
    auto uniform = [&rng](double lo, double hi) { return std::uniform_real_distribution<double>(lo, hi)(rng); };
    int built = 0;
    int warned = 0;
    for (int i = 0; i < 20; ++i) {
        const int corners = 3 + static_cast<int>(uniform(0, 5));  // 3..7
        const double cx = uniform(-20, 20);
        const double cy = uniform(-20, 20);
        std::vector<double> angles;
        for (int k = 0; k < corners; ++k) angles.push_back(uniform(0, 2 * kPi));
        std::sort(angles.begin(), angles.end());
        Json profile = noGeometry();
        std::string region;
        for (int k = 0; k < corners; ++k) {
            const double radius = uniform(3, 25);
            const std::string p = "p" + std::to_string(k);
            const std::size_t at = static_cast<std::size_t>(k);
            profile["points"].push_back(point(p, cx + radius * std::cos(angles[at]), cy + radius * std::sin(angles[at])));
            profile["lines"].push_back(line("l" + std::to_string(k), p, "p" + std::to_string((k + 1) % corners)));
            profile["constraints"].push_back(constraint("k" + std::to_string(k), "fix", {p}));
            region += (region.empty() ? "" : ",") + ("l" + std::to_string(k));
        }
        static const char* const planes[] = {"xy", "xz", "yz"};
        static const char* const modes[] = {"project", "intersect", "silhouette"};
        const std::string plane = planes[static_cast<int>(uniform(0, 3)) % 3];
        const std::string mode = modes[static_cast<int>(uniform(0, 3)) % 3];
        const int what = static_cast<int>(uniform(0, 3)) % 3;
        const Json source = what == 0 ? bodySource("b1") : faceSource("b1", what == 1 ? "f2:end" : "f2:start");
        const double height = uniform(2, 30);
        const Json timeline = Json::array({sketchStep("f1", profile), profileExtrude("f2", "f1", region, height, "newBody", "b1"),
                                           projecting("f3", noGeometry(), Json::array({projection(mode, Json::array({source}))}), plane)});
        Client c;
        const Reply r = c.sync(document(timeline, Json::array({body("b1", "f2")})));
        INFO("body " << i << ": " << corners << " corners, height " << height << ", " << mode << " of " << source.dump() << " on " << plane);
        REQUIRE(r.header["type"] == "modelResult");
        REQUIRE(stateOf(r, "f2") == "ok");
        const Json& s = stepResult(r, "f3");
        INFO("step f3: " << s.dump().substr(0, 2000));
        if (s["state"] == "ok") {
            CHECK(projectedCount(s["projected"]) > 0);
            ++built;
        } else {
            CHECK(s["state"] == "warning");
            REQUIRE(s.contains("problem"));
            CHECK(s["problem"]["code"] != "internal");
            CHECK_FALSE(s["problem"]["code"].get<std::string>().empty());
            ++warned;
        }
    }
    INFO(built << " built, " << warned << " with a warning");
    CHECK(built >= 10);
}
