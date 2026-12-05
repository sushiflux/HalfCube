// The naming rules for the sweep step: a step after it that stands on a part of the swept body keeps it when
// a value before it changes (survives), finds the one piece it names or reports reference_ambiguous when its face was cut in two
// (pieces), reports reference_lost when its face is gone and never takes another one (loss), and a sweep leaves the mesh keys of
// extrusions as they were (byte-identical keys; naming_regression_test.cpp stays unchanged).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

// A rectangle x0..x1 by y0..y1 with fixed corners: points q1..q4, lines m1..m4 (region "m1,m2,m3,m4").
Json block(double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point("q1", x0, y0), point("q2", x1, y0), point("q3", x1, y1), point("q4", x0, y1)})},
           {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint("kq" + std::to_string(++k), "fix", {p}));
    return s;
}

// Fixed straight lines from (u0, v0) to (u1, v1), each with its own two points: the curves l1, l2 ... (ids with the suffix).
Json lines(const std::vector<std::vector<double>>& segments, const std::string& s = "") {
    Json sk{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    int n = 0;
    for (const auto& g : segments) {
        ++n;
        const std::string a = "pa" + std::to_string(n) + s, b = "pb" + std::to_string(n) + s;
        sk["points"].push_back(point(a, g[0], g[1]));
        sk["points"].push_back(point(b, g[2], g[3]));
        sk["lines"].push_back(line("l" + std::to_string(n) + s, a, b));
        sk["constraints"].push_back(constraint("ka" + std::to_string(n) + s, "fix", {a}));
        sk["constraints"].push_back(constraint("kb" + std::to_string(n) + s, "fix", {b}));
    }
    return sk;
}

Json sweep(const std::string& id, const std::string& profileSketch, const std::string& pathSketch, const std::string& curve, const std::string& body = "b1") {
    return {{"id", id},
            {"type", "sweep"},
            {"name", id},
            {"component", "root"},
            {"profiles", Json::array({{{"sketch", profileSketch}, {"region", "m1,m2,m3,m4"}}})},
            {"path", Json::array({{{"kind", "sketchCurve"}, {"sketch", pathSketch}, {"curve", curve}}})},
            {"orientation", "frenet"},
            {"operation", "newBody"},
            {"body", body}};
}

// A cutter: the block (suffix "c") extruded to both sides of the xy plane, cutting b1.
Json cutter(const std::string& id, const std::string& sketch, double thickness) {
    Json s = profileExtrude(id, sketch, "m1c,m2c,m3c,m4c", thickness, "cut", "b1");
    s["extent"] = "symmetric";
    return s;
}

// A square 10 x 10 around the origin swept up 100 mm (f1 the square, f2 the path, f3 the sweep into b1), then the given steps.
Json postDocument(const Json& steps = Json::array()) {
    Json timeline = Json::array({sketchStep("f1", block(-5, -5, 5, 5)), sketchStep("f2", lines({{0, 0, 0, 100}, {0, 0, 0, 60}}), "xz"), sweep("f3", "f1", "f2", "l1")});
    for (const auto& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f3")}));
}

} // namespace

TEST_CASE("sweep naming: steps on its caps and sides survive a change of the path, the profile and the twist") {
    Client c;
    Json doc = postDocument(Json::array({faceExtrude("f4", "b1", "f3:end", 5), faceExtrude("f5", "b1", "f3:start", 5), faceExtrude("f6", "b1", "f3:side:m2:l1", 4)}));
    const Reply before = c.sync(doc);
    REQUIRE_MESSAGE(before.header["outcome"] == "ok", stepResult(before, "f3").dump());
    for (const char* id : {"f4", "f5", "f6"}) checkResolved(before, id);
    // The caps are extruded flush with the sides, which makes the side one face of the whole length 100 + 5 + 5.
    CHECK(volumeOf(before, "b1") == doctest::Approx(10000.0 + 500.0 + 500.0 + 4.0 * 10.0 * 110.0).epsilon(1e-9));

    // The path gets longer: the caps and the side are the same parts, larger.
    stepOf(doc, "f2")["sketch"]["points"][1]["y"] = 150.0;
    const Reply longer = c.sync(doc);
    REQUIRE(longer.header["outcome"] == "ok");
    for (const char* id : {"f4", "f5", "f6"}) checkResolved(longer, id);
    CHECK(volumeOf(longer, "b1") == doctest::Approx(15000.0 + 500.0 + 500.0 + 4.0 * 10.0 * 160.0).epsilon(1e-9));

    // The profile gets wider (its corners move).
    stepOf(doc, "f1")["sketch"]["points"][1]["x"] = 10.0;
    stepOf(doc, "f1")["sketch"]["points"][2]["x"] = 10.0;
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    for (const char* id : {"f4", "f5", "f6"}) checkResolved(wider, id);

    // A twist turns the profile, not the names: the caps stay the caps (a twisted side is no plane any more, so no step stands on it).
    Json twisted = postDocument(Json::array({faceExtrude("f4", "b1", "f3:end", 5), faceExtrude("f5", "b1", "f3:start", 5)}));
    stepOf(twisted, "f3")["twist"] = Json{{"value", 30.0}, {"unit", "deg"}};
    const Reply turned = c.sync(twisted);
    REQUIRE_MESSAGE(turned.header["outcome"] == "ok", stepResult(turned, "f3").dump());
    for (const char* id : {"f4", "f5"}) checkResolved(turned, id);
}

TEST_CASE("sweep naming: the names of the faces and the corners do not depend on the values") {
    Client c;
    const Reply a = c.sync(postDocument());
    Json bigger = postDocument();
    stepOf(bigger, "f1")["sketch"]["points"][2]["x"] = 8.0;
    stepOf(bigger, "f1")["sketch"]["points"][1]["x"] = 8.0;
    stepOf(bigger, "f2")["sketch"]["points"][1]["y"] = 120.0;
    const Reply b = c.sync(bigger);
    REQUIRE(a.header["outcome"] == "ok");
    REQUIRE(b.header["outcome"] == "ok");
    CHECK(faceNames(a, "b1") == faceNames(b, "b1"));
    CHECK(edgeNames(a, "b1") == edgeNames(b, "b1"));
    CHECK(vertexNames(a, "b1") == vertexNames(b, "b1"));
}

TEST_CASE("sweep naming: a face cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // The end cap (x -5..5) is cut by a band x -1..1 running through all of the body: pieces #1 (x < -1) and #2 (x > 1).
    const Json band = Json::array({sketchStep("f4", suffixed(block(-1, -10, 1, 10), "c")), cutter("f5", "f4", 300)});
    const auto after = [&](const Json& more) {
        Json steps = band;
        for (const Json& s : more) steps.push_back(s);
        return postDocument(steps);
    };
    const Reply r = c.sync(after(Json::array({faceExtrude("f6", "b1", "f3:end", 2)})));
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    REQUIRE_MESSAGE(stateOf(r, "f5") == "ok", stepResult(r, "f5").dump());
    CHECK(stepResult(r, "f5")["check"]["solids"] == 2);
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f3:end#1") == 1);
    CHECK(faces.count("f3:end#2") == 1);
    CHECK(faces.count("f3:end") == 0);
    checkLost(r, "f6", "face", "reference_ambiguous");
    CHECK(stepResult(r, "f6")["problem"]["reference"]["pieces"] == Json::array({"f3:end#1", "f3:end#2"}));
    CHECK(faces.count("f3:start#1") == 1);
    // Each piece by its own name is found; the extruded part joins that piece and the body stays in two solids.
    const Reply joined = c.sync(after(Json::array({faceExtrude("f7", "b1", "f3:end#1", 2), faceExtrude("f8", "b1", "f3:end#2", 2)})));
    for (const char* id : {"f7", "f8"}) {
        INFO("step " << id << ": " << stepResult(joined, id).dump());
        CHECK(stateOf(joined, id) == "ok");
        CHECK(stepResult(joined, id)["check"]["solids"] == 2);
        CHECK(stepResult(joined, id).contains("inputPlane"));
    }
    CHECK(stepResult(joined, "f7")["inputPlane"]["point"]["x"].get<double>() < 0.0);
    CHECK(stepResult(joined, "f8")["inputPlane"]["point"]["x"].get<double>() > 0.0);
}

TEST_CASE("sweep naming: a face that is gone is reference_lost, never another face") {
    Client c;
    // The face extrusion f4 joins on the end cap and takes its name away; a second step on f3:end has nothing left.
    const Reply twice = c.sync(postDocument(Json::array({faceExtrude("f4", "b1", "f3:end", 5), faceExtrude("f5", "b1", "f3:end", 1)})));
    REQUIRE(twice.header["type"] == "modelResult");
    checkLost(twice, "f5", "face");

    // The path is another curve: the sides along l1 are gone, the step standing on one is lost, not moved to a side along l2.
    Json doc = postDocument(Json::array({faceExtrude("f4", "b1", "f3:side:m2:l1", 4)}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    stepOf(doc, "f3")["path"] = Json::array({{{"kind", "sketchCurve"}, {"sketch", "f2"}, {"curve", "l2"}}});
    const Reply after = c.sync(doc);
    REQUIRE(after.header["type"] == "modelResult");
    REQUIRE_MESSAGE(stateOf(after, "f3") == "ok", stepResult(after, "f3").dump());
    CHECK(faceNames(after, "b1").count("f3:side:m2:l2") == 1);
    checkLost(after, "f4", "face");
}

TEST_CASE("sweep naming: a sweep in the document leaves the mesh keys of the extrusions around it as they were") {
    // The box of an older document with and without a sweep of a second body: the box keeps its key, names and mesh.
    Client c;
    const Json without = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}));
    Json with = boxDocument(Json::array({sketchStep("f5", block(-5, -5, 5, 5)), sketchStep("f6", lines({{0, 0, 0, 40}}, "u"), "xz"), sweep("f7", "f5", "f6", "l1u", "b2"),
                                         faceExtrude("f3", "b1", "f2:end", 5)}),
                            Json::array({body("b2", "f7")}));
    const Reply a = c.sync(without);
    Client fresh;
    const Reply b = fresh.sync(with);
    REQUIRE(a.header["outcome"] == "ok");
    REQUIRE_MESSAGE(b.header["outcome"] == "ok", stepResult(b, "f7").dump());
    CHECK(meshKeyOf(a, "b1") == meshKeyOf(b, "b1"));
    CHECK(faceNames(a, "b1") == faceNames(b, "b1"));
    CHECK(edgeNames(a, "b1") == edgeNames(b, "b1"));
    CHECK(vertexNames(a, "b1") == vertexNames(b, "b1"));
}
