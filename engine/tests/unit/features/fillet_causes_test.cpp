// What stops a fillet, and what must not: edges a boolean left that are too short for the kernel to walk along (features/tiny_edges.hpp), and the causes a
// refusal names (Problem.reason): a face too narrow for the radius, the one edge of a set that fails, edges that only fail together, surfaces that
// miss each other. Every refusal leaves the body as it was, its tolerances included.
#include "features/naming_fixture.hpp"
#include "features/fillet_room.hpp"
#include "features/tiny_edges.hpp"
#include "features/tolerance_keeper.hpp"

#include <BRepPrimAPI_MakeBox.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Vertex.hxx>
#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json filletSet(const std::vector<std::string>& edges, double radius) {
    Json refs = Json::array();
    for (const std::string& e : edges) refs.push_back(Json{{"body", "b1"}, {"edge", e}});
    return Json{{"edges", refs}, {"radius", mm(radius)}};
}

Json filletStep(const std::string& id, const std::vector<Json>& sets) {
    return Json{{"id", id}, {"type", "fillet"}, {"name", id}, {"component", "root"}, {"sets", Json(sets)}};
}

Json arcOf(const std::string& id, const char* center, const char* start, const char* end) {
    return Json{{"id", id}, {"center", center}, {"start", start}, {"end", end}, {"construction", false}};
}

// Every point where it is; the centres of the arcs (c1, oc1 ...) follow from the ends and stay where they start.
Json fixed(Json sketch) {
    sketch["constraints"] = Json::array();
    for (const Json& p : sketch["points"])
        if (p["id"].get<std::string>().find('c') == std::string::npos) sketch["constraints"].push_back(constraint("k" + p["id"].get<std::string>(), "fix", {p["id"].get<std::string>()}));
    return sketch;
}

// A panel with an arched outer face, 220 deep and 356 high, trimmed to an outline with corners of radius 26. The blank is `over` mm larger than
// the outline all round, on the same arch, so the trimmed body is the same for every `over`; at 0 its edges and those of the outline lie on each other.
constexpr double kArchRadius = (110.0 * 110.0 + 36.0) / 12.0;
Json panel(double over, const Json& steps) {
    const double half = 110.0 + over, centre = 42.0 - kArchRadius, x = centre + std::sqrt(kArchRadius * kArchRadius - half * half);
    const Json section = fixed(Json{{"points", Json::array({point("p1", 17, -half), point("p2", x, -half), point("p3", x, half), point("p4", 17, half), point("c1", centre, 0)})},
                                    {"lines", Json::array({line("l1", "p1", "p2"), line("l2", "p3", "p4"), line("l3", "p4", "p1")})},
                                    {"circles", Json::array()},
                                    {"arcs", Json::array({arcOf("a1", "c1", "p2", "p3")})}});
    const Json outline = fixed(Json{{"points", Json::array({point("op1", -84, 0), point("op2", 84, 0), point("op3", 110, 26), point("op4", 110, 330), point("op5", 84, 356), point("op6", -84, 356),
                                                            point("op7", -110, 330), point("op8", -110, 26), point("oc1", 84, 26), point("oc2", 84, 330), point("oc3", -84, 330), point("oc4", -84, 26)})},
                                    {"lines", Json::array({line("ol1", "op1", "op2"), line("ol2", "op3", "op4"), line("ol3", "op5", "op6"), line("ol4", "op7", "op8")})},
                                    {"circles", Json::array()},
                                    {"arcs", Json::array({arcOf("oa1", "oc1", "op2", "op3"), arcOf("oa2", "oc2", "op4", "op5"), arcOf("oa3", "oc3", "op6", "op7"), arcOf("oa4", "oc4", "op8", "op1")})}});
    Json blank = profileExtrude("f2", "f1", "a1,l1,l2,l3", 356 + 2 * over, "newBody", "b1");
    blank["startOffset"] = mm(-over);
    if (over == 0.0) blank.erase("startOffset");
    Json timeline = Json::array({sketchStep("f1", section), blank, sketchStep("f3", outline, "yz"), profileExtrude("f4", "f3", "oa1,oa2,oa3,oa4,ol1,ol2,ol3,ol4", 80, "intersect", "b1")});
    for (const Json& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

// A box 60 x 40 x 10 with a floor lowered by 5 at its front (y = 0), between the front and a round wall that runs into it without an angle at
// x = 20: the floor ends there in a tip. The foot of the wall and the front edge of the floor meet in that tip.
Json tipDocument(const Json& steps) {
    const double y = 40.0 - std::sqrt(40.0 * 40.0 - 30.0 * 30.0);
    const Json floor = fixed(Json{{"points", Json::array({point("op1", 20, 0), point("op2", 50, 0), point("op3", 50, y), point("oc1", 20, 40)})},
                                  {"lines", Json::array({line("ol1", "op1", "op2"), line("ol2", "op2", "op3")})},
                                  {"circles", Json::array()},
                                  {"arcs", Json::array({arcOf("oa1", "oc1", "op1", "op3")})}});
    Json plane = sketchStep("f3", floor);
    Json cut = profileExtrude("f4", "f3", "oa1,ol1,ol2", 10, "cut", "b1");
    cut["startOffset"] = mm(5);
    Json all = Json::array({plane, cut});
    for (const Json& s : steps) all.push_back(s);
    return boxDocument(all);
}

// The edge of b1 whose name has all the parts.
std::string edgeWith(const Reply& r, const std::vector<std::string>& parts) {
    std::vector<std::string> found;
    for (const std::string& n : edgeNames(r, "b1"))
        if (std::all_of(parts.begin(), parts.end(), [&](const std::string& p) { return n.find(p) != std::string::npos; })) found.push_back(n);
    INFO("edges with the parts: " << Json(found).dump() << " of " << Json(edgeNames(r, "b1")).dump());
    REQUIRE(found.size() == 1);
    return found.front();
}

const Json& problemIn(const Reply& r, const char* step) {
    const Json& s = stepResult(r, step);
    INFO(s.dump());
    REQUIRE(s["state"] == "error");
    return s["problem"];
}

double volumeBefore(const Json& doc) {
    Client c;
    return volumeOf(c.sync(doc), "b1");
}

} // namespace

// ------------------------------------------------------------------------------------------------ edges too short for the kernel

TEST_CASE("fillet: a body trimmed with an outline exactly as large as itself is rounded like one trimmed from a larger blank") {
    Client c;
    const Reply plain = c.sync(panel(0, Json::array()));
    INFO(plain.header.dump().substr(0, 1500));
    REQUIRE(plain.header["outcome"] == "ok");
    // The trim cut the vertical edges of the blank a few millionths of a millimetre beside the ends of the outline's straight sides.
    REQUIRE(edgeNames(plain, "b1").count("f2:lateral:p2#1") == 1);
    const std::string rim = edgeWith(plain, {"f2:start:a1"});
    for (const double radius : {1.0, 3.5, 10.0}) {
        INFO("radius " << radius);
        const Reply r = c.sync(panel(0, Json::array({filletStep("f5", {filletSet({rim}, radius)})})));
        INFO(stepResult(r, "f5").dump());
        REQUIRE(stateOf(r, "f5") == "ok");
        CHECK(stepResult(r, "f5")["check"]["valid"] == true);
        CHECK(stepResult(r, "f5")["check"]["solids"] == 1);
        Client other;
        const Reply larger = other.sync(panel(3, Json::array()));
        const Reply rounded = other.sync(panel(3, Json::array({filletStep("f5", {filletSet({edgeWith(larger, {"f2:side:a1", "f4:side:ol1"})}, radius)})})));
        REQUIRE(stateOf(rounded, "f5") == "ok");
        CHECK(volumeOf(r, "b1") == doctest::Approx(volumeOf(rounded, "b1")).epsilon(1e-7));
        CHECK(volumeOf(r, "b1") < volumeOf(plain, "b1"));
        CHECK(faceNames(r, "b1").size() == faceNames(rounded, "b1").size());
        // Every face of the body keeps its name.
        for (const std::string& n : faceNames(plain, "b1")) CHECK_MESSAGE(faceNames(r, "b1").count(n) == 1, n);
    }
}

TEST_CASE("fillet: edges too short for the kernel may be named in the set, and change nothing for a radius that has no room") {
    Client c;
    const Reply plain = c.sync(panel(0, Json::array()));
    std::vector<std::string> outer;
    for (const std::string& n : edgeNames(plain, "b1"))
        if (n.find("f2:lateral:p2") == 0 || n.find("f2:lateral:p3") == 0 || n.find("f2:side:a1") != std::string::npos || n == "f2:start:a1" || n == "f2:end:a1") outer.push_back(n);
    REQUIRE(outer.size() == 12);
    const Reply r = c.sync(panel(0, Json::array({filletStep("f5", {filletSet(outer, 3.5)})})));
    INFO(stepResult(r, "f5").dump());
    CHECK(stateOf(r, "f5") == "ok");
    // The corners of the outline have the radius 26.
    const Reply large = c.sync(panel(0, Json::array({filletStep("f5", {filletSet(outer, 30)})})));
    CHECK(problemIn(large, "f5")["code"] == "fillet_failed");
    CHECK(volumeOf(large, "b1") == volumeOf(plain, "b1"));
}

TEST_CASE("tiny edges: a body without any is left alone") {
    Client c;
    model::BodyShape box;
    box.shape = BRepPrimAPI_MakeBox(10.0, 10.0, 1.0).Shape();
    CHECK_FALSE(features::withoutTinyEdges(box, "f2").has_value());
    // A small body is not a body of tiny edges.
    box.shape = BRepPrimAPI_MakeBox(10.0, 10.0, 2.0 * features::kTinyEdgeMm).Shape();
    CHECK_FALSE(features::withoutTinyEdges(box, "f2").has_value());
}

// ------------------------------------------------------------------------------------------------ the causes a refusal names

TEST_CASE("fillet: the one edge of a set that has no room is named, with the room it needs") {
    Client c;
    // The vertical edge has room for 12 mm, the top edge not: the wall below it is 10 high.
    const Reply r = c.sync(boxDocument(Json::array({filletStep("f3", {filletSet({"f2:lateral:p3", "f2:end:l1"}, 12)})})));
    const Json& problem = problemIn(r, "f3");
    CHECK(problem["code"] == "fillet_failed");
    CHECK(problem.value("reason", "") == "fillet_narrow");
    CHECK(problem["values"]["set"] == 1);
    CHECK(problem["values"]["edge"] == 2);
    CHECK(problem["values"]["edgeLength"].get<double>() == doctest::Approx(60));
    CHECK(problem["values"]["reach"].get<double>() == doctest::Approx(12));
    CHECK(problem["values"]["narrow"].get<double>() == doctest::Approx(60));
}

TEST_CASE("fillet: edges that can each be rounded alone but not together say so") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({filletStep("f3", {filletSet({"f2:end:l1", "f2:start:l1"}, 6)})})));
    const Json& problem = problemIn(r, "f3");
    CHECK(problem["code"] == "fillet_failed");
    CHECK(problem.value("reason", "") == "fillet_edges_together");
    CHECK(problem["values"]["radius"] == 6);
}

TEST_CASE("fillet: a floor that ends in a tip is rounded along its front, but not together with the foot of the wall that meets it in the tip") {
    Client c;
    const Reply plain = c.sync(tipDocument(Json::array()));
    INFO(stepResult(plain, "f4").dump());
    REQUIRE(stateOf(plain, "f4") == "ok");
    const std::string front = edgeWith(plain, {"f4:start:ol1"}), foot = edgeWith(plain, {"f4:start:oa1"});
    const double before = volumeBefore(tipDocument(Json::array()));
    const double corner = 1.0 - std::numbers::pi / 4.0;

    const Reply alone = c.sync(tipDocument(Json::array({filletStep("f5", {filletSet({front}, 1.2)})})));
    INFO(stepResult(alone, "f5").dump());
    REQUIRE(stateOf(alone, "f5") == "ok");
    // 30 mm of edge at the most, less where the floor ends in the tip.
    CHECK(before - volumeOf(alone, "b1") > corner * 1.44 * 20.0);
    CHECK(before - volumeOf(alone, "b1") < corner * 1.44 * 30.0 * (1 + 1e-6));

    // The foot alone has room as well. Together the two fillets lie on top of each other in the tip: the kernel calls that done and its result passes
    // BRepCheck_Analyzer, but only because a corner there got a tolerance of more than a tenth of a millimetre.
    REQUIRE(stateOf(c.sync(tipDocument(Json::array({filletStep("f5", {filletSet({foot}, 1.2)})}))), "f5") == "ok");
    for (const double radius : {0.1, 0.3, 1.2}) {
        INFO("radius " << radius);
        const Reply both = c.sync(tipDocument(Json::array({filletStep("f5", {filletSet({front, foot}, radius)})})));
        const Json& problem = problemIn(both, "f5");
        INFO(problem.dump());
        CHECK(problem["code"] == "fillet_failed");
        CHECK(problem.value("reason", "") == "fillet_edges_together");
        CHECK(volumeOf(both, "b1") == before);
    }
    // The refusals left nothing behind: the front alone is what it was.
    const Reply again = c.sync(tipDocument(Json::array({filletStep("f5", {filletSet({front}, 1.2)})})));
    CHECK(volumeOf(again, "b1") == volumeOf(alone, "b1"));
}

TEST_CASE("tolerance keeper: puts the tolerances back unless the result is taken") {
    const TopoDS_Shape box = BRepPrimAPI_MakeBox(10.0, 10.0, 10.0).Shape();
    const double before = features::largestTolerance(box);
    const TopoDS_Vertex corner = TopoDS::Vertex(TopExp_Explorer(box, TopAbs_VERTEX).Current());
    {
        const features::ToleranceKeeper keeper(box);
        BRep_Builder().UpdateVertex(corner, 0.2);
        CHECK(features::largestTolerance(box) == 0.2);
    }
    CHECK(features::largestTolerance(box) == before);
    {
        features::ToleranceKeeper keeper(box);
        BRep_Builder().UpdateVertex(corner, 0.2);
        keeper.accept();
    }
    CHECK(features::largestTolerance(box) == 0.2);
}
