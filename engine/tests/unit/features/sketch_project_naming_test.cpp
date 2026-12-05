// The naming rules for the projections of a sketch: a projection keeps its sources and its
// ids when a value before it changes (survives), takes every piece of an edge a step before it cut in two, each under its own
// id (pieces), reports reference_lost for a source that is gone and never projects another part in its place (loss), and a
// sketch with projections leaves the mesh keys of the bodies as they were (byte-identical keys; naming_regression_test.cpp
// stays unchanged).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json noGeometry() { return Json{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}}; }

Json edgeSource(const std::string& body, const std::string& edge) { return Json{{"kind", "bodyEdge"}, {"edge", {{"body", body}, {"edge", edge}}}}; }
Json bodySource(const std::string& body) { return Json{{"kind", "body"}, {"body", body}}; }

Json projecting(const std::string& id, Json projections) {
    Json s = sketchStep(id, noGeometry());
    s["projections"] = std::move(projections);
    return s;
}

Json projectEdge(const std::string& id, const std::string& edge) {
    return projecting(id, Json::array({{{"mode", "project"}, {"sources", Json::array({edgeSource("b1", edge)})}, {"linked", true}}}));
}

// A rectangle x0..x1 by y0..y1 with fixed corners: points q1..q4, lines m1..m4.
Json block(double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point("q1", x0, y0), point("q2", x1, y0), point("q3", x1, y1), point("q4", x0, y1)})},
           {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint("kq" + std::to_string(++k), "fix", {p}));
    return s;
}

std::set<std::string> ids(const Json& list) {
    std::set<std::string> out;
    for (const Json& e : list) out.insert(e["id"].get<std::string>());
    return out;
}

} // namespace

TEST_CASE("sketch projection naming: a projected edge and an outline keep their ids when the body before them changes") {
    Client c;
    Json doc = boxDocument(Json::array({projectEdge("f3", "f2:end:l1"),
                                        projecting("f4", Json::array({{{"mode", "silhouette"}, {"sources", Json::array({bodySource("b1")})}, {"linked", true}}}))}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4"}) checkResolved(before, id);
    // The box gets wider (60 -> 80): the same edge, longer; the outline the same pieces under the same ids.
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4"}) checkResolved(wider, id);
    const Json& edgeLine = stepResult(wider, "f3")["projected"]["lines"];
    REQUIRE(edgeLine.size() == 1);
    CHECK(edgeLine[0]["id"] == "@edge:b1/f2:end:l1");
    CHECK(ids(stepResult(wider, "f3")["projected"]["points"]) == ids(stepResult(before, "f3")["projected"]["points"]));
    for (const Json& p : stepResult(wider, "f3")["projected"]["points"])
        if (p["id"] == "@vertex:b1/f2:end:p2") CHECK(p["x"].get<double>() == doctest::Approx(80.0));
    CHECK(ids(stepResult(wider, "f4")["projected"]["lines"]) == ids(stepResult(before, "f4")["projected"]["lines"]));
    CHECK(ids(stepResult(wider, "f4")["projected"]["points"]) == ids(stepResult(before, "f4")["projected"]["points"]));
}

TEST_CASE("sketch projection naming: an edge cut in two is projected as both pieces, each under its own id") {
    Client c;
    // A slot x 25..35 cut through the whole box splits its top edge over l1 into two pieces.
    Json cut = profileExtrude("f4", "f3", "m1c,m2c,m3c,m4c", 80, "cut", "b1");
    cut["extent"] = "symmetric";
    const Reply r = c.sync(boxDocument(Json::array({sketchStep("f3", suffixed(block(25, -5, 35, 5), "c")), cut, projectEdge("f5", "f2:end:l1")})));
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    REQUIRE_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());
    const Json& s = stepResult(r, "f5");
    INFO(s.dump());
    CHECK(s["state"] == "ok");
    std::vector<std::pair<double, std::string>> pieces;
    const Json& points = s["projected"]["points"];
    for (const Json& l : s["projected"]["lines"]) {
        double x0 = 0.0, x1 = 0.0;
        for (const Json& p : points) {
            if (p["id"] == l["p1"]) x0 = p["x"].get<double>();
            if (p["id"] == l["p2"]) x1 = p["x"].get<double>();
        }
        pieces.emplace_back(std::min(x0, x1) + std::max(x0, x1), l["id"].get<std::string>());
        CHECK(std::abs(x1 - x0) == doctest::Approx(25.0));
    }
    REQUIRE(pieces.size() == 2);
    std::sort(pieces.begin(), pieces.end());
    CHECK(pieces[0].second.starts_with("@edge:b1/f2:end:l1"));
    CHECK(pieces[1].second.starts_with("@edge:b1/f2:end:l1"));
    CHECK(pieces[0].second != pieces[1].second);
}

TEST_CASE("sketch projection naming: a source that is gone is reference_lost, nothing else is projected in its place") {
    Client c;
    // The face extrusion f3 joins on the top face and takes the name of its edges away.
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), projectEdge("f4", "f2:end:l1")})));
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(edgeNames(r, "b1").count("f2:end:l1") == 0);
    const Json& s = stepResult(r, "f4");
    INFO(s.dump());
    CHECK(s["state"] == "warning");
    REQUIRE(s.contains("problem"));
    CHECK(s["problem"]["code"] == "reference_lost");
    CHECK(s["problem"]["reference"]["step"] == "f4");
    CHECK(s["problem"]["reference"]["field"] == "projections[0].sources[0].edge.edge");
    CHECK(s["problem"]["reference"]["name"] == "f2:end:l1");
    CHECK(s["projected"]["lines"].empty());
    CHECK(s["projected"]["points"].empty());
}

TEST_CASE("sketch projection naming: a sketch with projections leaves the mesh keys of the bodies as they were") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    REQUIRE(plain.header["outcome"] == "ok");
    Client d;
    const Reply projected = d.sync(boxDocument(Json::array({projecting(
        "f3", Json::array({{{"mode", "silhouette"}, {"sources", Json::array({bodySource("b1")})}, {"linked", true}},
                           {{"mode", "intersect"}, {"sources", Json::array({bodySource("b1")})}, {"linked", true}}}))})));
    REQUIRE(projected.header["outcome"] == "ok");
    CHECK(meshKeyOf(projected, "b1") == meshKeyOf(plain, "b1"));
    CHECK(faceNames(projected, "b1") == faceNames(plain, "b1"));
    CHECK(edgeNames(projected, "b1") == edgeNames(plain, "b1"));
}
