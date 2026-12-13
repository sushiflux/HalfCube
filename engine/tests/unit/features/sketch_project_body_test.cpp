// The "Projizieren" command of roadmap 2.4 on the bodies it is meant for: a box with every edge filleted and a cylinder lying on its
// side, whose outlines (features/sketch_project.hpp, outlineOf) must come out exact (lines and arcs, no splines, no mesh error), each
// piece a contour the body really has (the line along the normal through it touches the body, a point just outside misses it); then
// through model.sync: the outline of a filleted box and of a lying cylinder as fixed geometry of a sketch, an edge off the sketch plane
// projected exactly, the rebuild after a value before the sketch changed (the fillet radius, as a parameter edit writes it), and a
// source that a later inserted step takes away (reference_lost, the rest still projected).
#include "features/naming_fixture.hpp"
#include "features/sketch_project.hpp"
#include "model/geometry.hpp"

#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <Geom2dAdaptor_Curve.hxx>
#include <TopExp_Explorer.hxx>
#include <gp_Ax2.hxx>
#include <gp_Lin.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <map>
#include <numbers>
#include <set>
#include <string>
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

// Sketch plane z = 50 above the bodies: normal +Z, u +X, v +Y (top view).
const model::Frame kTop = frameOf(gp_Pnt(0, 0, 50), gp_Dir(0, 0, 1), gp_Dir(1, 0, 0));

double ms(std::chrono::steady_clock::time_point t0) { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(); }

std::map<Kind, int> kinds(const features::SourcedCurves& found) {
    std::map<Kind, int> out;
    for (const auto& c : found.curves) ++out[c.curve.kind];
    return out;
}

// The box 40 x 30 x 20 (bottom at z = 0, centred on the z axis) with every edge filleted r.
TopoDS_Shape filletedBox(double r) {
    TopoDS_Shape box = BRepPrimAPI_MakeBox(gp_Pnt(-20, -15, 0), 40, 30, 20).Shape();
    BRepFilletAPI_MakeFillet f(box);
    for (TopExp_Explorer e(box, TopAbs_EDGE); e.More(); e.Next()) f.Add(r, TopoDS::Edge(e.Current()));
    return f.Shape();
}

// Points of a plane curve: its ends and 9 points between them (a closed curve 10 points round).
std::vector<gp_Pnt2d> samplesOf(const PlaneCurve& c) {
    std::vector<gp_Pnt2d> out;
    switch (c.kind) {
        case Kind::Point: out.push_back(c.start); break;
        case Kind::Line:
            for (int i = 0; i <= 10; ++i) out.push_back(gp_Pnt2d(c.start.XY() + (c.end.XY() - c.start.XY()) * (i / 10.0)));
            break;
        case Kind::Circle:
            for (int i = 0; i < 10; ++i) out.emplace_back(c.center.X() + c.radius * std::cos(0.2 * kPi * i), c.center.Y() + c.radius * std::sin(0.2 * kPi * i));
            break;
        case Kind::Arc: {
            const double a0 = std::atan2(c.start.Y() - c.center.Y(), c.start.X() - c.center.X());
            double a1 = std::atan2(c.end.Y() - c.center.Y(), c.end.X() - c.center.X());
            while (a1 <= a0) a1 += 2.0 * kPi;
            for (int i = 0; i <= 10; ++i) {
                const double a = a0 + (a1 - a0) * i / 10.0;
                out.emplace_back(c.center.X() + c.radius * std::cos(a), c.center.Y() + c.radius * std::sin(a));
            }
            break;
        }
        default: {
            // Ellipses and splines: their end points (enough for the touch check, which judges the curve kinds above in full).
            out.push_back(c.start);
            out.push_back(c.end);
        }
    }
    return out;
}

// How far the line along the frame's normal through the sketch point q passes the body (0 when it touches or enters it).
double rayGap(const TopoDS_Shape& body, const model::Frame& frame, gp_Pnt2d q) {
    const model::Vec3d w = frame.at(q.X(), q.Y());
    const TopoDS_Edge ray = BRepBuilderAPI_MakeEdge(gp_Lin(gp_Pnt(w.x, w.y, w.z), gp_Dir(frame.normal.x, frame.normal.y, frame.normal.z)), -500.0, 500.0).Edge();
    BRepExtrema_DistShapeShape d(ray, body);
    REQUIRE(d.IsDone());
    return d.Value();
}

// Every piece of the outline is a contour the body has: the line along the normal through each sample touches the body, and the
// same line 0.01 mm further out (away from the middle of the shadow; the shadows checked here are convex) misses it.
void checkOutline(const TopoDS_Shape& body, const model::Frame& frame, const features::SourcedCurves& found) {
    std::vector<gp_Pnt2d> all;
    for (const auto& c : found.curves)
        for (const auto& q : samplesOf(c.curve)) all.push_back(q);
    REQUIRE_FALSE(all.empty());
    gp_XY middle(0, 0);
    for (const auto& q : all) middle += q.XY();
    middle /= static_cast<double>(all.size());
    double touch = 0.0, outside = 1e9;
    for (const auto& q : all) {
        touch = std::max(touch, rayGap(body, frame, q));
        gp_XY out = q.XY() - middle;
        out.Normalize();
        outside = std::min(outside, rayGap(body, frame, gp_Pnt2d(q.XY() + out * 0.01)));
    }
    CHECK(touch <= 1e-7);
    CHECK(outside > 1e-3);
}

} // namespace

TEST_CASE("projection command: the outline of a box with every edge filleted, from above and obliquely, is exact") {
    const double r = 5.0;
    const model::BodyShape box = indexed(filletedBox(r));
    // From above: the rounded rectangle 40 x 30 with corner radius 5 - four lines on the side faces, four quarter arcs of the vertical
    // fillets; the tangent edges of the fillets inside the shadow are no part of the outline.
    auto t0 = std::chrono::steady_clock::now();
    const features::SourcedCurves top = features::outlineOf(box, box.shape, kTop, {});
    MESSAGE("filleted box from above (whole outline pipeline): " << ms(t0) << " ms, " << top.curves.size() << " curves");
    REQUIRE_FALSE(top.failure);
    auto k = kinds(top);
    CHECK(k[Kind::Line] == 4);
    CHECK(k[Kind::Arc] == 4);
    CHECK(top.curves.size() == 8);
    double worst = 0.0;
    for (const auto& c : top.curves) {
        CHECK_FALSE(c.source.empty());
        if (c.curve.kind == Kind::Arc) {
            CHECK(std::abs(c.curve.radius - r) <= 1e-12);
            CHECK(std::abs(std::abs(c.curve.center.X()) - 15.0) <= 1e-12);
            CHECK(std::abs(std::abs(c.curve.center.Y()) - 10.0) <= 1e-12);
        }
        // Distance of every sample from the true rounded rectangle (signed distance of a rounded box, 0 on its boundary).
        for (const auto& q : samplesOf(c.curve)) {
            const double qx = std::abs(q.X()) - 15.0, qy = std::abs(q.Y()) - 10.0;
            const double d = std::hypot(std::max(qx, 0.0), std::max(qy, 0.0)) + std::min(std::max(qx, qy), 0.0) - r;
            worst = std::max(worst, std::abs(d));
        }
    }
    MESSAGE("filleted box from above: largest distance from the true outline " << worst << " mm");
    CHECK(worst <= 1e-9);
    checkOutline(box.shape, kTop, top);
    // Obliquely along (1, 1, 2): the outline runs over side faces, edge fillets and the corner blends; whatever kinds it takes, every
    // piece is a contour of the body and nothing is left as a failure.
    const model::Frame oblique = frameOf(gp_Pnt(0, 0, 80), gp_Dir(1, 1, 2), gp_Dir(1, -1, 0));
    t0 = std::chrono::steady_clock::now();
    const features::SourcedCurves skew = features::outlineOf(box, box.shape, oblique, {});
    k = kinds(skew);
    MESSAGE("filleted box obliquely: " << ms(t0) << " ms; lines " << k[Kind::Line] << ", arcs " << k[Kind::Arc] << ", ellipse arcs " << k[Kind::EllipseArc]
                                       << ", splines " << k[Kind::Spline]);
    REQUIRE_FALSE(skew.failure);
    CHECK(skew.curves.size() >= 8);
    checkOutline(box.shape, oblique, skew);
}

TEST_CASE("projection command: the outline of a cylinder lying on its side, seen from above, is its rectangle in four lines") {
    // r 10, length 40 along x, axis at z = 10: from above the rectangle 40 x 20. The long sides are the contours of the cylinder face
    // (named after it), the short sides its end circles seen edge-on (named after those edges) - lines, no splines.
    const model::BodyShape cyl = indexed(BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(-20, 0, 10), gp_Dir(1, 0, 0)), 10, 40).Shape());
    const auto t0 = std::chrono::steady_clock::now();
    const features::SourcedCurves top = features::outlineOf(cyl, cyl.shape, kTop, {});
    MESSAGE("lying cylinder from above (whole outline pipeline): " << ms(t0) << " ms");
    REQUIRE_FALSE(top.failure);
    REQUIRE(top.curves.size() == 4);
    CHECK(kinds(top)[Kind::Line] == 4);
    std::set<std::string> faces, edges;
    double worst = 0.0;
    for (const auto& c : top.curves) {
        const bool alongX = std::abs(c.curve.start.Y() - c.curve.end.Y()) <= 1e-12;
        if (alongX) {
            worst = std::max({worst, std::abs(std::abs(c.curve.start.Y()) - 10.0), std::abs(std::abs(c.curve.start.X()) - 20.0), std::abs(std::abs(c.curve.end.X()) - 20.0)});
            faces.insert(c.source);
        } else {
            worst = std::max({worst, std::abs(std::abs(c.curve.start.X()) - 20.0), std::abs(std::abs(c.curve.start.Y()) - 10.0), std::abs(std::abs(c.curve.end.Y()) - 10.0)});
            edges.insert(c.source);
        }
    }
    CHECK(worst <= 1e-12);
    // Both contours lie on the one cylinder face; the two short sides are two different circle edges.
    CHECK(faces.size() == 1);
    CHECK(faces.begin()->starts_with("s:F"));
    CHECK(edges.size() == 2);
    for (const auto& e : edges) CHECK(e.starts_with("s:E"));
    checkOutline(cyl.shape, kTop, top);
}

// ------------------------------------------------------------------------------------------------ through the engine

namespace {

Json noGeometry() { return Json{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}}; }
Json edgeSource(const std::string& body, const std::string& edge) { return Json{{"kind", "bodyEdge"}, {"edge", {{"body", body}, {"edge", edge}}}}; }
Json bodySource(const std::string& body) { return Json{{"kind", "body"}, {"body", body}}; }
Json projection(const std::string& mode, Json sources) { return Json{{"mode", mode}, {"sources", std::move(sources)}, {"linked", true}}; }
Json planeOf(const std::string& plane) { return Json{{"kind", "originPlane"}, {"plane", plane}}; }

Json projecting(const std::string& id, Json projections, const std::string& plane = "xy") {
    Json s = sketchStep(id, noGeometry(), plane);
    s["projections"] = std::move(projections);
    return s;
}

// Every edge of the box of boxDocument (60 x 40 x 10): the four vertical ones, the four of the top and the four of the bottom.
std::vector<std::string> boxEdges() {
    std::vector<std::string> out;
    for (const char* p : {"p1", "p2", "p3", "p4"}) out.push_back(std::string("f2:lateral:") + p);
    for (const char* side : {"end", "start"})
        for (const char* l : {"l1", "l2", "l3", "l4"}) out.push_back(std::string("f2:") + side + ":" + l);
    return out;
}

Json filletAll(const std::string& id, double r) {
    Json edges = Json::array();
    for (const auto& e : boxEdges()) edges.push_back(Json{{"body", "b1"}, {"edge", e}});
    return Json{{"id", id}, {"type", "fillet"}, {"name", id}, {"component", "root"}, {"sets", Json::array({Json{{"edges", edges}, {"radius", mm(r)}}})}};
}

std::set<std::string> idsIn(const Json& list) {
    std::set<std::string> out;
    for (const Json& e : list) out.insert(e["id"].get<std::string>());
    return out;
}

const Json* pointIn(const Json& projected, const std::string& id) {
    for (const Json& p : projected["points"])
        if (p["id"] == id) return &p;
    return nullptr;
}

// The area of the one region the projected geometry bounds on its own, from sketch.solve (profiles), or -1 when it is not exactly one.
double regionArea(Client& c, const Json& projected, const std::string& plane = "xy") {
    const Reply r = c.call(Json{{"type", "sketch.solve"}, {"sketch", noGeometry()}, {"plane", planeOf(plane)}, {"projected", projected}, {"profiles", true}});
    REQUIRE(r.header["type"] == "sketchSolveResult");
    return r.header["profiles"].size() == 1 ? r.header["profiles"][0]["area"].get<double>() : -1.0;
}

} // namespace

TEST_CASE("projection command through model.sync: the outline of a filleted box follows the fillet radius under the same ids") {
    Client c;
    // The box 60 x 40 x 10, every edge filleted r 3, then a sketch on the plane xy (the body's underside) with the box's outline.
    Json doc = boxDocument(Json::array({filletAll("f3", 3), projecting("f4", Json::array({projection("silhouette", Json::array({bodySource("b1")}))}))}));
    const Reply first = c.sync(doc);
    const Json& s3 = stepResult(first, "f4");
    INFO(s3.dump().substr(0, 2000));
    REQUIRE(stateOf(first, "f3") == "ok");
    REQUIRE(s3["state"] == "ok");
    const Json& p3 = s3["projected"];
    CHECK(p3["lines"].size() == 4);
    REQUIRE(p3["arcs"].size() == 4);
    CHECK(p3["circles"].empty());
    CHECK(p3.value("splines", Json::array()).empty());
    CHECK(p3.value("ellipseArcs", Json::array()).empty());
    for (const Json& a : p3["arcs"]) {
        CHECK(a["radius"].get<double>() == doctest::Approx(3.0).epsilon(1e-12));
        CHECK(a["id"].get<std::string>().starts_with("@edge:b1/@sil:"));
        CHECK(a["projection"] == 0);
        CHECK(a["source"] == 0);
    }
    // The outline bounds the shadow exactly: 60 x 40 less the four corners a radius r takes off.
    CHECK(regionArea(c, p3) == doctest::Approx(2400.0 - (4.0 - kPi) * 9.0).epsilon(1e-9));

    // The radius becomes 4 (what the application writes after a parameter or the fillet value changed; 5 would let the fillets of the
    // top and the bottom meet in the 10 mm high box and fail the fillet): the rebuild works the outline out again under the same ids, with
    // the new radius.
    stepOf(doc, "f3")["sets"][0]["radius"] = mm(4);
    const Reply second = c.sync(doc);
    REQUIRE(stateOf(second, "f3") == "ok");
    const Json& s5 = stepResult(second, "f4");
    INFO(s5.dump().substr(0, 2000));
    REQUIRE(s5["state"] == "ok");
    CHECK_FALSE(s5.value("cached", false));
    const Json& p5 = s5["projected"];
    CHECK(idsIn(p5["lines"]) == idsIn(p3["lines"]));
    CHECK(idsIn(p5["arcs"]) == idsIn(p3["arcs"]));
    CHECK(idsIn(p5["points"]) == idsIn(p3["points"]));
    for (const Json& a : p5["arcs"]) CHECK(a["radius"].get<double>() == doctest::Approx(4.0).epsilon(1e-12));
    CHECK(regionArea(c, p5) == doctest::Approx(2400.0 - (4.0 - kPi) * 16.0).epsilon(1e-9));
}

TEST_CASE("projection command through model.sync: an edge off the sketch plane is projected exactly onto it") {
    Client c;
    // The top edge over l3 (y = 40, z = 10) on the plane xz (y = 0): 40 mm away from the plane, it becomes the line of length 60 at height
    // 10 between the projections of its two vertices. The vertical edge at p3 (along z, 40 mm away too) becomes the line of length 10 at
    // x = 60; the edge over l2 (x = 60, along y) runs along the normal of xz and becomes one point.
    const Json doc = boxDocument(Json::array({projecting(
        "f3", Json::array({projection("project", Json::array({edgeSource("b1", "f2:end:l3"), edgeSource("b1", "f2:lateral:p3"), edgeSource("b1", "f2:end:l2")}))}),
        "xz")}));
    const Reply r = c.sync(doc);
    const Json& s = stepResult(r, "f3");
    INFO(s.dump().substr(0, 2000));
    REQUIRE(s["state"] == "ok");
    const Json& p = s["projected"];
    REQUIRE(p["lines"].size() == 2);
    const auto lengthOf = [&](const Json& l) {
        const Json* a = pointIn(p, l["p1"].get<std::string>());
        const Json* b = pointIn(p, l["p2"].get<std::string>());
        REQUIRE(a);
        REQUIRE(b);
        return std::hypot((*a)["x"].get<double>() - (*b)["x"].get<double>(), (*a)["y"].get<double>() - (*b)["y"].get<double>());
    };
    std::map<std::string, double> lengths;
    for (const Json& l : p["lines"]) lengths[l["id"].get<std::string>()] = lengthOf(l);
    REQUIRE(lengths.count("@edge:b1/f2:end:l3") == 1);
    REQUIRE(lengths.count("@edge:b1/f2:lateral:p3") == 1);
    CHECK(lengths["@edge:b1/f2:end:l3"] == doctest::Approx(60.0).epsilon(1e-12));
    CHECK(lengths["@edge:b1/f2:lateral:p3"] == doctest::Approx(10.0).epsilon(1e-12));
    // Every end point is a vertex of the body (named after it), the edge along the normal gave no curve of its own, and each point's
    // coordinates are exact: |u| is 0 or 60, |v| is 0 or 10.
    for (const Json& pt : p["points"]) {
        CHECK(pt["id"].get<std::string>().starts_with("@vertex:b1/f2:"));
        const double u = std::abs(pt["x"].get<double>()), v = std::abs(pt["y"].get<double>());
        CHECK(std::min(u, std::abs(u - 60.0)) <= 1e-12);
        CHECK(std::min(v, std::abs(v - 10.0)) <= 1e-12);
    }
    CHECK(idsIn(p["lines"]).count("@edge:b1/f2:end:l2") == 0);
}

TEST_CASE("projection command through model.sync: the outline of a cylinder primitive lying on its side") {
    Client c;
    // A cylinder d 20, h 40 standing on the plane xz (its axis along the normal of xz, so lying along y), centred at u 0, v 15: seen from
    // the plane xy it is the rectangle 20 x 40.
    Json cyl{{"id", "f1"}, {"type", "cylinder"}, {"name", "f1"}, {"component", "root"}, {"plane", planeOf("xz")}, {"center", {{"x", 0.0}, {"y", 15.0}}},
             {"diameter", mm(20)}, {"height", mm(40)}, {"operation", "newBody"}, {"body", "b1"}};
    const Json doc = document(Json::array({cyl, projecting("f2", Json::array({projection("silhouette", Json::array({bodySource("b1")}))}))}),
                              Json::array({body("b1", "f1")}));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f1") == "ok", stepResult(r, "f1").dump());
    const Json& s = stepResult(r, "f2");
    INFO(s.dump().substr(0, 2000));
    REQUIRE(s["state"] == "ok");
    const Json& p = s["projected"];
    CHECK(p["lines"].size() == 4);
    CHECK(p["arcs"].empty());
    CHECK(p.value("splines", Json::array()).empty());
    double u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const Json& pt : p["points"]) {
        u0 = std::min(u0, pt["x"].get<double>());
        u1 = std::max(u1, pt["x"].get<double>());
        v0 = std::min(v0, pt["y"].get<double>());
        v1 = std::max(v1, pt["y"].get<double>());
    }
    CHECK(u1 - u0 == doctest::Approx(20.0).epsilon(1e-12));
    CHECK(v1 - v0 == doctest::Approx(40.0).epsilon(1e-12));
    CHECK(regionArea(c, p) == doctest::Approx(800.0).epsilon(1e-9));
}

TEST_CASE("projection command through model.sync: a source a step inserted before the sketch takes away is reference_lost, the rest stays") {
    Client c;
    // One projection with two sources: the top edge over l1 and the whole body. Then a fillet of every edge is inserted before the sketch:
    // the edge is gone (reference_lost, a warning, nothing guessed in its place), the outline is still there, now rounded.
    Json doc = boxDocument(Json::array({projecting("f4", Json::array({projection("project", Json::array({edgeSource("b1", "f2:end:l1"), bodySource("b1")}))}))}));
    const Reply before = c.sync(doc);
    REQUIRE(stateOf(before, "f4") == "ok");
    CHECK(idsIn(stepResult(before, "f4")["projected"]["lines"]).count("@edge:b1/f2:end:l1") == 1);
    doc["timeline"].insert(doc["timeline"].begin() + 2, filletAll("f3", 2));
    const Reply after = c.sync(doc);
    const Json& s = stepResult(after, "f4");
    INFO(s.dump().substr(0, 2000));
    REQUIRE(stateOf(after, "f3") == "ok");
    CHECK(s["state"] == "warning");
    REQUIRE(s.contains("problem"));
    CHECK(s["problem"]["code"] == "reference_lost");
    CHECK(s["problem"]["reference"]["field"] == "projections[0].sources[0].edge.edge");
    const Json& p = s["projected"];
    CHECK(idsIn(p["lines"]).count("@edge:b1/f2:end:l1") == 0);
    CHECK(p["lines"].size() == 4);
    CHECK(p["arcs"].size() == 4);
    for (const Json& a : p["arcs"]) {
        CHECK(a["radius"].get<double>() == doctest::Approx(2.0).epsilon(1e-12));
        CHECK(a["source"] == 1);
    }
}
