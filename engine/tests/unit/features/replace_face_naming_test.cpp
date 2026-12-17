// The naming rules for the replace face step: every face of the body the booleans leave keeps its name (a side
// face that grew keeps it, the walls of the column are merged into it); the replaced faces lose theirs; the faces on the target are
// <step>:target (made whole again when the target crossed the old face); a step that stands on the target face keeps it when a value
// before it changes (survives); a face the steps before cut in two is replaced with both pieces (a set); a face that is gone is
// reference_lost, and a step on a replaced face is too; a failed step leaves the key of the body as it was; the key of a changed body is
// recorded byte for byte.
#include "features/naming_fixture.hpp"
#include "features/replace_face_ops.hpp"
#include "naming/carry.hpp"

#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepExtrema_DistShapeShape.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
namespace fr = hc::features::face_replace;

namespace {

Json originPlane(const char* p) { return Json{{"kind", "originPlane"}, {"plane", p}}; }
Json construction(const char* step) { return Json{{"kind", "construction"}, {"step", step}}; }
Json faceRef(const std::string& body, const std::string& face) { return Json{{"kind", "bodyFace"}, {"face", {{"body", body}, {"face", face}}}}; }

Json planeStep(const std::string& id, const Json& definition) {
    return Json{{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", definition}};
}
Json offsetPlane(const std::string& id, const Json& plane, double distance) {
    return planeStep(id, {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}});
}
// A plane through the x axis, tilted from the plane by the angle (right-hand rule about +X: from xy toward -Y).
Json anglePlane(const std::string& id, const Json& plane, double angle) {
    return planeStep(id, {{"kind", "angle"},
                          {"axis", {{"kind", "originAxis"}, {"axis", "x"}}},
                          {"plane", plane},
                          {"angle", Json{{"value", angle}, {"unit", "deg"}}}});
}

Json replaceStep(const std::string& id, const std::vector<std::string>& faces, const Json& target) {
    Json refs = Json::array();
    for (const std::string& f : faces) refs.push_back({{"body", "b1"}, {"face", f}});
    return Json{{"id", id}, {"type", "replaceFace"}, {"name", id}, {"component", "root"}, {"faces", refs}, {"target", target}};
}

// A post across the box: x 20..30, y -5..45 (a rectangle with every corner fixed; region "bm1,bm2,bm3,bm4"). Cut through the whole height it
// parts the box in two and cuts its top in two.
Json postSketch(const std::string& id) {
    Json s{{"points", Json::array({point("bq1", 20, -5), point("bq2", 30, -5), point("bq3", 30, 45), point("bq4", 20, 45)})},
           {"lines", Json::array({line("bm1", "bq1", "bq2"), line("bm2", "bq2", "bq3"), line("bm3", "bq3", "bq4"), line("bm4", "bq4", "bq1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"bq1", "bq2", "bq3", "bq4"}) s["constraints"].push_back(constraint("kb" + std::to_string(++k), "fix", {p}));
    return sketchStep(id, s, "xy");
}

std::set<std::string> withPrefix(const std::set<std::string>& names, const std::string& prefix) {
    std::set<std::string> out;
    for (const auto& n : names)
        if (n.starts_with(prefix)) out.insert(n);
    return out;
}

std::set<std::string> namesOf(const std::vector<model::Named>& parts) {
    std::set<std::string> out;
    for (const model::Named& n : parts) out.insert(n.name);
    return out;
}

const model::Named* faceAt(const model::BodyShape& body, gp_Pnt p) {
    const TopoDS_Shape vertex = BRepBuilderAPI_MakeVertex(p).Shape();
    for (const model::Named& f : body.faces) {
        BRepExtrema_DistShapeShape d(f.shape, vertex);
        if (d.IsDone() && d.Value() < 1e-6) return &f;
    }
    FAIL("no face through the point");
    return nullptr;
}

} // namespace

TEST_CASE("replace face naming: the kernel's history and role: the side faces keep their names, the walls merge into them") {
    // namedBox names the faces s:x0 .. s:z1; the top s:z1 up to z = 15.
    const model::BodyShape box = namedBox("s", gp_Pnt(0, 0, 0), gp_Pnt(60, 40, 10));
    fr::Params p;
    p.step = "f9";
    p.what = "Replace face f9";
    p.bodyId = "b1";
    p.target.plane = gp_Pln(gp_Pnt(0, 0, 15), gp_Dir(0, 0, 1));
    const std::vector<const model::Named*> top{faceAt(box, gp_Pnt(30, 20, 10))};
    const features::KernelStep k = fr::replaceFaces(features::ModifyInput{box, {top}}, p);
    REQUIRE(k.shape.has_value());
    model::OpHistory history;
    history.step = "f9";
    const model::BodyShape carried = hc::naming::carryBody(*k.shape, box, k.history, k.roles, "f9", true, history);
    // Before the merge: the four walls are new faces, named by their place.
    CHECK(namesOf(carried.faces) == std::set<std::string>{"s:x0", "s:x1", "s:y0", "s:y1", "s:z0", "f9:target", "f9:face#1", "f9:face#2", "f9:face#3", "f9:face#4"});
    const model::BodyShape merged = hc::naming::mergeSameDomain(carried, "f9", history);
    CHECK(namesOf(merged.faces) == std::set<std::string>{"s:x0", "s:x1", "s:y0", "s:y1", "s:z0", "f9:target"});
    // The bottom edges and corners keep their names; the top ones are new.
    const auto edges = namesOf(merged.edges);
    for (const char* e : {"s:x0|z0", "s:x1|z0", "s:y0|z0", "s:y1|z0"}) CHECK(edges.contains(e));
    CHECK(merged.edges.size() == 12);
    CHECK(merged.vertices.size() == 8);
}

TEST_CASE("replace face naming: a tilted target, also one that crosses the old top, gives one target face (made whole again)") {
    Client c;
    // A plane tilted about the x axis, moved up by 5 along its normal: z = (5 + y sin a) / cos a. At 5 degrees it stays below the old top
    // (8.52 at the back): the top is cut back everywhere. At 10 degrees it crosses the old top at y = 27.9: cut back in front, grown behind,
    // and the two faces on the target become one again.
    for (const double angle : {5.0, 10.0}) {
        const Reply r = c.sync(boxDocument(Json::array({anglePlane("f3", originPlane("xy"), angle), offsetPlane("f4", construction("f3"), 5),
                                                        replaceStep("f5", {"f2:end"}, construction("f4"))})));
        INFO("angle " << angle << ": " << stepResult(r, "f5").dump());
        REQUIRE(stateOf(r, "f5") == "ok");
        CHECK(withPrefix(faceNames(r, "b1"), "f5:") == std::set<std::string>{"f5:target"});
        CHECK_FALSE(faceNames(r, "b1").contains("f2:end"));
        const double a = angle * std::numbers::pi / 180.0;
        CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * (5.0 * 40.0 + std::sin(a) * 800.0) / std::cos(a)).epsilon(1e-9));
        CHECK(stepResult(r, "f5")["check"]["faces"] == 6);
    }
}

TEST_CASE("replace face naming: a step on the target face survives a change of the target and of the box") {
    Client c;
    Json doc = boxDocument(Json::array({offsetPlane("f3", originPlane("xy"), 15), replaceStep("f4", {"f2:end"}, construction("f3")),
                                        offsetPlane("f5", faceRef("b1", "f4:target"), 5)}));
    const Reply first = c.sync(doc);
    INFO(first.header.dump());
    REQUIRE(first.header["outcome"] == "ok");
    checkResolved(first, "f5");

    stepOf(doc, "f3")["definition"]["distance"] = mm(20);
    const Reply higher = c.sync(doc);
    checkResolved(higher, "f5");
    CHECK(volumeOf(higher, "b1") == doctest::Approx(60.0 * 40.0 * 20.0).epsilon(1e-9));
    // Down below the old top: cut back instead of grown, the name is the same.
    stepOf(doc, "f3")["definition"]["distance"] = mm(4);
    const Reply lower = c.sync(doc);
    checkResolved(lower, "f5");
    CHECK(volumeOf(lower, "b1") == doctest::Approx(60.0 * 40.0 * 4.0).epsilon(1e-9));
    stepOf(doc, "f1")["sketch"] = rectangle(80, 40);
    const Reply wider = c.sync(doc);
    checkResolved(wider, "f4");
    checkResolved(wider, "f5");
    CHECK(volumeOf(wider, "b1") == doctest::Approx(80.0 * 40.0 * 4.0).epsilon(1e-9));
}

TEST_CASE("replace face naming: a face the steps before cut in two is replaced with both pieces") {
    Client c;
    // The post cuts the box into two solids and its top into two pieces; the step takes both.
    const Json doc = boxDocument(Json::array({postSketch("f7"), profileExtrude("f8", "f7", "bm1,bm2,bm3,bm4", 10, "cut", "b1"), offsetPlane("f3", originPlane("xy"), 15),
                                              replaceStep("f9", {"f2:end"}, construction("f3"))}));
    const Reply r = c.sync(doc);
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    REQUIRE(stateOf(r, "f9") == "ok");
    CHECK(withPrefix(faceNames(r, "b1"), "f2:end").empty());
    CHECK(withPrefix(faceNames(r, "b1"), "f9:target") == std::set<std::string>{"f9:target#1", "f9:target#2"});
    // Both halves (20 and 30 wide) grew to 15.
    CHECK(volumeOf(r, "b1") == doctest::Approx(50.0 * 40.0 * 15.0).epsilon(1e-9));
    CHECK(stepResult(r, "f9")["check"]["solids"] == 2);
}

TEST_CASE("replace face naming: a face that is gone is reference_lost; so is a step on the face the replace took away") {
    Client c;
    Json doc = boxDocument(Json::array({offsetPlane("f3", originPlane("xy"), 15), replaceStep("f4", {"f2:end", "f2:side:l5"}, construction("f3"))}));
    checkLost(c.sync(doc), "f4", "faces[1]");
    stepOf(doc, "f4")["faces"] = Json::array({{{"body", "b1"}, {"face", "f2:end"}}});
    CHECK(stateOf(c.sync(doc), "f4") == "ok");

    doc["timeline"].push_back(offsetPlane("f5", faceRef("b1", "f2:end"), 5));
    checkLost(c.sync(doc), "f5", "definition.plane");
}

TEST_CASE("replace face naming: a failed replace leaves the key of the body as it was; the key of a changed body is recorded") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    const Reply failed = c.sync(boxDocument(Json::array({replaceStep("f3", {"f2:end"}, originPlane("xz"))})));
    CHECK(stateOf(failed, "f3") == "error");
    CHECK(meshKeyOf(failed, "b1") == meshKeyOf(plain, "b1"));
    // Byte for byte, in a fresh engine and from the cache.
    checkMeshKey(boxDocument(Json::array({offsetPlane("f3", originPlane("xy"), 15), replaceStep("f4", {"f2:end"}, construction("f3"))})), "b1", "829b067fd62c8331b778b24cfa424bb6ffdebd2a2c363dac64bd33bb5532bbed");
}
