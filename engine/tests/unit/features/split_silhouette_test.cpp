// The split along the silhouette step in cases SS1 to SS3: the silhouette of a face seen from a
// direction is the line on it where its normal is perpendicular to the direction; a cylinder and a sphere are cut by exact plane sections, a
// free-form face (an extruded spline) and a torus by the lines Contap_Contour traces. Planes and faces seen edge-on everywhere are never
// split; when no chosen face has a silhouette line the step is silhouette_none. The body keeps its id, one solid and its volume.
#include "features/naming_fixture.hpp"
#include "features/split_ops.hpp"
#include "kernel/interrupt.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRep_Tool.hxx>
#include <GeomAPI_PointsToBSpline.hxx>
#include <GeomAPI_ProjectPointOnSurf.hxx>
#include <GeomLProp_SLProps.hxx>
#include <Geom_BSplineCurve.hxx>
#include <NCollection_Array1.hxx>
#include <TopExp_Explorer.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;

Json originPlane(const char* plane) { return Json{{"kind", "originPlane"}, {"plane", plane}}; }
Json originAxis(const char* axis) { return Json{{"kind", "originAxis"}, {"axis", axis}}; }

Json primitive(const std::string& type, const std::string& id, Json fields, const char* plane, const std::string& body) {
    fields["id"] = id;
    fields["type"] = type;
    fields["name"] = id;
    fields["component"] = "root";
    fields["plane"] = originPlane(plane);
    fields["center"] = {{"x", 0.0}, {"y", 0.0}};
    fields["operation"] = "newBody";
    fields["body"] = body;
    return fields;
}

Json silhouetteOfFaces(const std::string& id, const std::string& body, const std::vector<std::string>& faces, const Json& direction) {
    Json refs = Json::array();
    for (const std::string& f : faces) refs.push_back({{"body", body}, {"face", f}});
    return Json{{"id", id}, {"type", "splitSilhouette"}, {"name", id}, {"component", "root"}, {"faces", refs}, {"direction", direction}};
}
Json silhouetteOfBody(const std::string& id, const std::string& body, const Json& direction) {
    return Json{{"id", id}, {"type", "splitSilhouette"}, {"name", id}, {"component", "root"}, {"body", body}, {"direction", direction}};
}

// One step that makes body b1, then the given steps.
Json oneBody(const Json& first, const Json& after = Json::array()) {
    Json timeline = Json::array({first});
    for (const Json& s : after) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", first["id"].get<std::string>())}));
}

// A closed periodic cubic spline through eight poles on an ellipse (a smooth convex free-form curve, region "n1").
Json blob() {
    Json s{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    Json poles = Json::array();
    for (int i = 0; i < 8; ++i) {
        const double a = 2.0 * kPi * i / 8.0;
        const std::string id = "q" + std::to_string(i + 1);
        s["points"].push_back(point(id, 20.0 * std::cos(a), 12.0 * std::sin(a)));
        s["constraints"].push_back(constraint("kq" + std::to_string(i + 1), "fix", {id}));
        poles.push_back(id);
    }
    s["splines"] = Json::array({{{"id", "n1"}, {"degree", 3}, {"poles", poles}, {"knots", {0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0}},
                                 {"mults", {1, 1, 1, 1, 1, 1, 1, 1, 1}}, {"periodic", true}, {"construction", false}}});
    return s;
}

std::string sideOf(const Reply& r, const std::string& body) {
    for (const std::string& n : faceNames(r, body))
        if (n.find(":side") != std::string::npos || n.find(":lateral") != std::string::npos) return n;
    return {};
}

std::size_t piecesOf(const std::set<std::string>& names, const std::string& face) {
    std::size_t n = 0;
    for (const std::string& name : names) n += name.rfind(face + "#", 0) == 0 ? 1U : 0U;
    return n;
}

} // namespace

TEST_CASE("split silhouette: a lying cylinder seen from above is cut along its two side lines (SS1)") {
    // A cylinder d 20 x 60 standing on the YZ plane: its axis is X.
    const Json cylinder = primitive("cylinder", "f1", {{"diameter", mm(20)}, {"height", mm(60)}}, "yz", "b1");
    Client c;
    const Reply plain = c.sync(oneBody(cylinder));
    REQUIRE(plain.header["outcome"] == "ok");
    const std::size_t before = faceNames(plain, "b1").size();
    const Reply r = c.sync(oneBody(cylinder, Json::array({silhouetteOfBody("f2", "b1", originPlane("xy"))})));
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f2").dump());
    CHECK(stateOf(r, "f2") == "ok");
    CHECK(faceNames(r, "b1").size() > before);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * 100.0 * 60.0).epsilon(1e-9));
    CHECK(stepResult(r, "f2")["check"]["solids"] == 1);

    // Seen along its axis the side is silhouette everywhere and no line: the planes are never split either.
    const Reply along = c.sync(oneBody(cylinder, Json::array({silhouetteOfBody("f2", "b1", originAxis("x"))})));
    CHECK(problemOf(along, "f2") == "silhouette_none");
    CHECK(faceNames(along, "b1").size() == before);
}

TEST_CASE("split silhouette: a sphere is cut along its great circle perpendicular to the direction (SS2)") {
    const Json sphere = primitive("sphere", "f1", {{"diameter", mm(20)}}, "xy", "b1");
    Client c;
    const Reply plain = c.sync(oneBody(sphere));
    REQUIRE(plain.header["outcome"] == "ok");
    const std::size_t before = faceNames(plain, "b1").size();
    const Reply r = c.sync(oneBody(sphere, Json::array({silhouetteOfBody("f2", "b1", originAxis("z"))})));
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f2").dump());
    CHECK(stateOf(r, "f2") == "ok");
    CHECK(faceNames(r, "b1").size() == before + 1);
    CHECK(volumeOf(r, "b1") == doctest::Approx(4.0 / 3.0 * kPi * 1000.0).epsilon(1e-9));
}

TEST_CASE("split silhouette: the free-form side of an extruded spline is cut along the traced lines (SS3)") {
    const Json doc = document(Json::array({sketchStep("f1", blob()), profileExtrude("f2", "f1", "n1", 10, "newBody", "b1")}), Json::array({body("b1", "f2")}));
    Client c;
    const Reply plain = c.sync(doc);
    REQUIRE(plain.header["outcome"] == "ok");
    const std::string side = sideOf(plain, "b1");
    REQUIRE_FALSE(side.empty());
    const double volume = volumeOf(plain, "b1");

    Json split = doc;
    split["timeline"].push_back(silhouetteOfFaces("f3", "b1", {side}, originAxis("x")));
    const Reply r = c.sync(split);
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f3").dump());
    CHECK(stateOf(r, "f3") == "ok");
    CHECK(piecesOf(faceNames(r, "b1"), side) >= 2);
    CHECK(faceNames(r, "b1").count("f2:end") == 1);
    // The volume the step checks (exact, from the B-spline surfaces) is the volume before; the volume of the answer is measured on the mesh,
    // which the new edges change a little.
    const Json& check = stepResult(r, "f3")["check"];
    CHECK(check["volume"].get<double>() == doctest::Approx(check["expectedVolume"].get<double>()).epsilon(1e-9));
    CHECK(volumeOf(r, "b1") == doctest::Approx(volume).epsilon(1e-3));
}

TEST_CASE("split silhouette: a torus seen along its axis is cut along its outer and inner equator (traced)") {
    const Json torus = primitive("torus", "f1", {{"majorDiameter", mm(40)}, {"minorDiameter", mm(10)}}, "xy", "b1");
    Client c;
    const Reply plain = c.sync(oneBody(torus));
    REQUIRE(plain.header["outcome"] == "ok");
    const std::size_t before = faceNames(plain, "b1").size();
    const Reply r = c.sync(oneBody(torus, Json::array({silhouetteOfBody("f2", "b1", originAxis("z"))})));
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f2").dump());
    CHECK(stateOf(r, "f2") == "ok");
    CHECK(faceNames(r, "b1").size() >= before + 1);
    CHECK(volumeOf(r, "b1") == doctest::Approx(2.0 * kPi * kPi * 20.0 * 25.0).epsilon(1e-6));
}

TEST_CASE("split silhouette: a lying cylinder cut in two pieces keeps both pieces, each side is cut along its side lines") {
    // A cylinder d 20 x 60 along X, and a box x 25..35 (y -20..20, z -20..20) cut out of it: b1 is two half-length cylinders, x 0..25 and 35..60.
    const Json cylinder = primitive("cylinder", "f1", {{"diameter", mm(20)}, {"height", mm(60)}}, "yz", "b1");
    Json gap = primitive("box", "f2", {{"width", mm(10)}, {"depth", mm(40)}, {"height", mm(40)}, {"symmetric", true}}, "xy", "b1");
    gap["center"] = {{"x", 30.0}, {"y", 0.0}};
    gap["operation"] = "cut";
    Client c;
    const Reply pieces = c.sync(oneBody(cylinder, Json::array({gap})));
    REQUIRE_MESSAGE(stateOf(pieces, "f2") == "ok", stepResult(pieces, "f2").dump());
    REQUIRE(stepResult(pieces, "f2")["check"]["solids"] == 2);
    const std::size_t before = faceNames(pieces, "b1").size();

    const Reply r = c.sync(oneBody(cylinder, Json::array({gap, silhouetteOfBody("f3", "b1", originPlane("xy"))})));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK(stepResult(r, "f3")["check"]["solids"] == 2);
    CHECK(faceNames(r, "b1").size() > before);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * 100.0 * 50.0).epsilon(1e-9));
}

TEST_CASE("split silhouette: a box has no silhouette line from any direction, a plane face never") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({silhouetteOfBody("f3", "b1", originAxis("z"))})));
    CHECK(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "silhouette_none");
    CHECK(stepResult(r, "f3")["problem"]["refs"] == Json::array({"b1"}));
    const Reply faces = c.sync(boxDocument(Json::array({silhouetteOfFaces("f3", "b1", {"f2:end", "f2:side:l1"}, originAxis("x"))})));
    CHECK(problemOf(faces, "f3") == "silhouette_none");
    CHECK(stepResult(faces, "f3")["problem"]["refs"] == Json::array({"b1", "f2:end", "f2:side:l1"}));
    CHECK(volumeOf(faces, "b1") == doctest::Approx(24000.0));
}

TEST_CASE("split silhouette: an unchanged step comes from the cache, another direction does not; the document check wants one of faces and body") {
    const Json cylinder = primitive("cylinder", "f1", {{"diameter", mm(20)}, {"height", mm(60)}}, "yz", "b1");
    Json doc = oneBody(cylinder, Json::array({silhouetteOfBody("f2", "b1", originPlane("xy"))}));
    Client c;
    REQUIRE(stateOf(c.sync(doc), "f2") == "ok");
    CHECK(stepResult(c.sync(doc), "f2")["cached"] == true);
    stepOf(doc, "f2")["direction"] = originAxis("y");
    const Reply other = c.sync(doc);
    CHECK(stepResult(other, "f2")["cached"] == false);
    CHECK(stateOf(other, "f2") == "ok");

    Json both = doc;
    stepOf(both, "f2")["faces"] = Json::array({{{"body", "b1"}, {"face", "f1:end"}}});
    const Reply refused = c.sync(both);
    CHECK(refused.header["type"] == "error");
    CHECK(refused.header["message"].get<std::string>().find("both faces and body") != std::string::npos);
}

TEST_CASE("split silhouette: the traced lines on a free-form face lie where n.d = 0, the exact sections of analytic faces too") {
    // An open B-spline wave (x swings while y runs on) extruded along Z: a free-form face whose silhouette seen along Y are the lines where the
    // wave turns (dx = 0 there, so the normal is perpendicular to Y).
    NCollection_Array1<gp_Pnt> points(1, 9);
    for (int i = 0; i < 9; ++i) points(i + 1) = gp_Pnt(8.0 * std::sin(kPi * i / 4.0), 5.0 * i, 0.0);
    GeomAPI_PointsToBSpline fit(points);
    REQUIRE(fit.IsDone());
    const TopoDS_Shape wall = BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeEdge(fit.Curve()).Edge(), gp_Vec(0, 0, 10)).Shape();
    TopoDS_Face face;
    for (TopExp_Explorer e(wall, TopAbs_FACE); e.More(); e.Next()) face = TopoDS::Face(e.Current());
    REQUIRE_FALSE(face.IsNull());

    // The largest |n.d| at 21 points along every edge, measured on the face itself.
    const auto worstAlong = [&](const std::vector<TopoDS_Edge>& edges, const gp_Dir& d) {
        const occ::handle<Geom_Surface> surface = BRep_Tool::Surface(face);
        double worst = 0.0;
        for (const TopoDS_Edge& e : edges) {
            const BRepAdaptor_Curve curve(e);
            for (int k = 0; k <= 20; ++k) {
                const gp_Pnt p = curve.Value(curve.FirstParameter() + (curve.LastParameter() - curve.FirstParameter()) * k / 20.0);
                GeomAPI_ProjectPointOnSurf proj(p, surface);
                double u = 0, v = 0;
                proj.LowerDistanceParameters(u, v);
                GeomLProp_SLProps props(surface, u, v, 1, 1e-9);
                worst = std::max(worst, std::abs(props.Normal().Dot(d)));
            }
        }
        return worst;
    };
    kernel::Interrupt interrupt({});
    const gp_Dir y(0, 1, 0);
    const features::split::Silhouette wave = features::split::silhouetteOf(face, y, interrupt, "test");
    CHECK(wave.kind == features::split::SilhouetteKind::Lines);
    CHECK(wave.edges.size() >= 2);
    CHECK(wave.worstDot < 1e-6);
    CHECK(worstAlong(wave.edges, y) < 1e-4);
    MESSAGE("traced wave: " << wave.edges.size() << " lines, largest |n.d| on the traced points " << wave.worstDot << ", along the fitted edges " << worstAlong(wave.edges, y));

    // Seen along Z the extruded face is edge-on everywhere: no line.
    CHECK(features::split::silhouetteOf(face, gp_Dir(0, 0, 1), interrupt, "test").kind == features::split::SilhouetteKind::Whole);

    // A sphere: the exact great circle.
    TopoDS_Face sphere;
    for (TopExp_Explorer e(BRepPrimAPI_MakeSphere(10.0).Shape(), TopAbs_FACE); e.More(); e.Next()) sphere = TopoDS::Face(e.Current());
    const features::split::Silhouette circle = features::split::silhouetteOf(sphere, gp_Dir(0, 0, 1), interrupt, "test");
    CHECK(circle.kind == features::split::SilhouetteKind::Lines);
    for (const TopoDS_Edge& e : circle.edges) {
        const BRepAdaptor_Curve curve(e);
        CHECK(std::abs(curve.Value(curve.FirstParameter()).Z()) < 1e-9);
        CHECK(std::abs(curve.Value((curve.FirstParameter() + curve.LastParameter()) / 2).Z()) < 1e-9);
    }
}
