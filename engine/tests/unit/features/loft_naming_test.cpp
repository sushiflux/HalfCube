// The naming rules for the loft step: a step after it that stands on a part of the lofted body keeps it when a
// value before it changes (survives), finds the one piece it names or reports reference_ambiguous when its face was cut in two (pieces),
// reports reference_lost when its face is gone and never takes another one (loss), and a loft leaves the mesh keys of extrusions as they
// were (byte-identical keys; naming_regression_test.cpp stays unchanged).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

// A square of side w around (cx, cy) with fixed corners: points <p>q1..4, lines <p>1..4 (region "<p>1,<p>2,<p>3,<p>4").
Json square(const std::string& p, double w, double cx = 0, double cy = 0) {
    const double h = w / 2;
    const std::vector<std::pair<double, double>> corners{{cx - h, cy - h}, {cx + h, cy - h}, {cx + h, cy + h}, {cx - h, cy + h}};
    Json s{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    for (std::size_t i = 0; i < 4; ++i) {
        const std::string q = p + "q" + std::to_string(i + 1);
        s["points"].push_back(point(q, corners[i].first, corners[i].second));
        s["constraints"].push_back(constraint("k" + q, "fix", {q}));
        s["lines"].push_back(line(p + std::to_string(i + 1), q, p + "q" + std::to_string((i + 1) % 4 + 1)));
    }
    return s;
}
std::string region(const std::string& p) { return p + "1," + p + "2," + p + "3," + p + "4"; }

Json offsetPlane(const std::string& id, double distance) {
    return {{"id", id},
            {"type", "constructionPlane"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"definition", {{"kind", "offset"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"distance", mm(distance)}}}};
}
Json sketchOn(const std::string& id, const std::string& plane, const Json& sketch) {
    return {{"id", id},
            {"type", "sketch"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"plane", {{"kind", "construction"}, {"step", plane}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}}},
            {"sketch", sketch}};
}
Json loft(const std::string& id, const std::string& first, const std::string& firstRegion, const std::string& second, const std::string& secondRegion,
          const std::string& body = "b1") {
    return {{"id", id},
            {"type", "loft"},
            {"name", id},
            {"component", "root"},
            {"sections", Json::array({{{"profile", {{"sketch", first}, {"region", firstRegion}}}}, {{"profile", {{"sketch", second}, {"region", secondRegion}}}}})},
            {"ruled", true},
            {"closed", false},
            {"guide", "none"},
            {"operation", "newBody"},
            {"body", body}};
}

// A square 40 on xy (f1) lofted, ruled, to a square 20 on a plane at height 30 (f2, f3): the loft f4 into b1, then the given steps.
Json postDocument(const Json& steps = Json::array(), double first = 40) {
    Json timeline = Json::array({sketchStep("f1", square("sa", first)), offsetPlane("f2", 30), sketchOn("f3", "f2", square("sb", 20)), loft("f4", "f1", region("sa"), "f3", region("sb"))});
    for (const auto& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f4")}));
}

} // namespace

TEST_CASE("loft naming: steps on its caps and sides survive a change of a section") {
    Client c;
    const Json steps = Json::array({faceExtrude("f5", "b1", "f4:end", 5), faceExtrude("f6", "b1", "f4:start", 5), faceExtrude("f7", "b1", "f4:side:sa2", 2)});
    const Reply before = c.sync(postDocument(steps));
    REQUIRE_MESSAGE(before.header["outcome"] == "ok", stepResult(before, "f5").dump() << stepResult(before, "f6").dump() << stepResult(before, "f7").dump());
    for (const char* id : {"f5", "f6", "f7"}) checkResolved(before, id);
    // The first section gets larger: the caps and the side are the same parts, moved.
    const Reply larger = c.sync(postDocument(steps, 50));
    REQUIRE(larger.header["outcome"] == "ok");
    for (const char* id : {"f5", "f6", "f7"}) checkResolved(larger, id);
    CHECK(volumeOf(larger, "b1") > volumeOf(before, "b1"));
}

TEST_CASE("loft naming: the names of the faces, edges and corners do not depend on the values") {
    Client c;
    const Reply a = c.sync(postDocument());
    const Reply b = c.sync(postDocument(Json::array(), 56));
    REQUIRE(a.header["outcome"] == "ok");
    REQUIRE(b.header["outcome"] == "ok");
    CHECK(faceNames(a, "b1") == std::set<std::string>{"f4:start", "f4:end", "f4:side:sa1", "f4:side:sa2", "f4:side:sa3", "f4:side:sa4"});
    CHECK(faceNames(a, "b1") == faceNames(b, "b1"));
    CHECK(edgeNames(a, "b1") == edgeNames(b, "b1"));
    CHECK(vertexNames(a, "b1") == vertexNames(b, "b1"));
    for (const char* e : {"f4:start:sa1", "f4:end:sa1", "f4:start:sa4", "f4:end:sa4"}) CHECK(edgeNames(a, "b1").count(e) == 1);
}

TEST_CASE("loft naming: a face cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // A band x -2..2 through the whole loft (extruded to both sides of xy) splits it, and the start cap with it, in two.
    Json band = square("sc", 4);
    for (const std::size_t i : {std::size_t{0}, std::size_t{1}}) band["points"][i]["y"] = -100.0;
    for (const std::size_t i : {std::size_t{2}, std::size_t{3}}) band["points"][i]["y"] = 100.0;
    Json cut = profileExtrude("f6", "f5", region("sc"), 300, "cut", "b1");
    cut["extent"] = "symmetric";
    const Reply r = c.sync(postDocument(Json::array({sketchStep("f5", band), cut, faceExtrude("f7", "b1", "f4:start", 2)})));
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    REQUIRE_MESSAGE(stateOf(r, "f6") == "ok", stepResult(r, "f6").dump());
    CHECK(stepResult(r, "f6")["check"]["solids"] == 2);
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f4:start#1") == 1);
    CHECK(faces.count("f4:start#2") == 1);
    CHECK(faces.count("f4:start") == 0);
    checkLost(r, "f7", "face", "reference_ambiguous");
    // Each piece by its own name is found (the plane of its face is reported); the extruded part joins that piece, and the body stays in
    // two solids (a join may not add a solid, it need not make one).
    const Reply joined = c.sync(postDocument(Json::array({sketchStep("f5", band), cut, faceExtrude("f8", "b1", "f4:start#1", 2), faceExtrude("f9", "b1", "f4:start#2", 2)})));
    for (const char* id : {"f8", "f9"}) {
        INFO("step " << id << ": " << stepResult(joined, id).dump());
        CHECK(stateOf(joined, id) == "ok");
        CHECK(stepResult(joined, id)["check"]["solids"] == 2);
        CHECK(stepResult(joined, id).contains("inputPlane"));
    }
    CHECK(stepResult(joined, "f8")["inputPlane"]["point"]["x"].get<double>() < 0.0);
    CHECK(stepResult(joined, "f9")["inputPlane"]["point"]["x"].get<double>() > 0.0);
}

TEST_CASE("loft naming: a face that is gone is reference_lost, never another face") {
    Client c;
    // The face extrusion f5 joins on the end cap and takes its name away; a second step on f4:end has nothing left.
    const Reply twice = c.sync(postDocument(Json::array({faceExtrude("f5", "b1", "f4:end", 5), faceExtrude("f6", "b1", "f4:end", 1)})));
    REQUIRE(twice.header["type"] == "modelResult");
    checkLost(twice, "f6", "face");

    // The first section is another sketch: the sides grown from its curves are gone, the step on one is lost, not moved to a new side.
    Json timeline = Json::array({sketchStep("f8", square("sd", 30)), sketchStep("f1", square("sa", 40)), offsetPlane("f2", 30), sketchOn("f3", "f2", square("sb", 20)),
                                 loft("f4", "f1", region("sa"), "f3", region("sb")), faceExtrude("f5", "b1", "f4:side:sa2", 2)});
    const Reply before = c.sync(document(timeline, Json::array({body("b1", "f4")})));
    REQUIRE_MESSAGE(before.header["outcome"] == "ok", before.header.dump());
    timeline[4]["sections"][0]["profile"] = {{"sketch", "f8"}, {"region", region("sd")}};
    const Reply after = c.sync(document(timeline, Json::array({body("b1", "f4")})));
    REQUIRE(after.header["type"] == "modelResult");
    REQUIRE_MESSAGE(stateOf(after, "f4") == "ok", stepResult(after, "f4").dump());
    CHECK(faceNames(after, "b1").count("f4:side:sd2") == 1);
    checkLost(after, "f5", "face");
}

TEST_CASE("loft naming: a loft in the document leaves the mesh keys of the extrusions around it as they were") {
    Client c;
    const Json without = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}));
    Json with = boxDocument(Json::array({sketchStep("f5", square("sa", 20, 100, 0)), offsetPlane("f6", 30), sketchOn("f7", "f6", square("sb", 10, 100, 0)),
                                         loft("f8", "f5", region("sa"), "f7", region("sb"), "b2"), faceExtrude("f3", "b1", "f2:end", 5)}),
                            Json::array({body("b2", "f8")}));
    const Reply a = c.sync(without);
    Client fresh;
    const Reply b = fresh.sync(with);
    REQUIRE(a.header["outcome"] == "ok");
    REQUIRE_MESSAGE(b.header["outcome"] == "ok", stepResult(b, "f8").dump());
    CHECK(meshKeyOf(a, "b1") == meshKeyOf(b, "b1"));
    CHECK(faceNames(a, "b1") == faceNames(b, "b1"));
    CHECK(edgeNames(a, "b1") == edgeNames(b, "b1"));
    CHECK(vertexNames(a, "b1") == vertexNames(b, "b1"));
}
