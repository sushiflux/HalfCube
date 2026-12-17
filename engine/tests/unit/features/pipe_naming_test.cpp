// The naming rules for the pipe step: a step after it that stands on a part of the pipe keeps it when a value
// before it changes (survives), finds the one piece it names or reports reference_ambiguous when its face was cut in two (pieces),
// reports reference_lost when its face is gone and never takes another one (loss), and a pipe leaves the mesh keys of extrusions as
// they were (byte-identical keys; naming_regression_test.cpp stays unchanged).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

// A rectangle x0..x1 by y0..y1 with fixed corners: points q1..q4, lines m1..m4 (region "m1,m2,m3,m4"), ids with a suffix.
Json block(double x0, double y0, double x1, double y1, const std::string& s = "") {
    Json sk{{"points", Json::array({point("q1" + s, x0, y0), point("q2" + s, x1, y0), point("q3" + s, x1, y1), point("q4" + s, x0, y1)})},
            {"lines", Json::array({line("m1" + s, "q1" + s, "q2" + s), line("m2" + s, "q2" + s, "q3" + s), line("m3" + s, "q3" + s, "q4" + s), line("m4" + s, "q4" + s, "q1" + s)})},
            {"circles", Json::array()},
            {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"q1", "q2", "q3", "q4"}) sk["constraints"].push_back(constraint("kq" + std::to_string(++k) + s, "fix", {p + s}));
    return sk;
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

Json pipe(const std::string& id, const std::string& pathSketch, const std::string& curve, const std::string& section = "square", double size = 10.0, const std::string& body = "b1") {
    return {{"id", id},
            {"type", "pipe"},
            {"name", id},
            {"component", "root"},
            {"path", Json::array({{{"kind", "sketchCurve"}, {"sketch", pathSketch}, {"curve", curve}}})},
            {"section", section},
            {"sectionSize", mm(size)},
            {"hollow", false},
            {"operation", "newBody"},
            {"body", body}};
}

// A cutter: the block (suffix "c") extruded to both sides of the xy plane, cutting b1.
Json cutter(const std::string& id, const std::string& sketch, double thickness) {
    Json s = profileExtrude(id, sketch, "m1c,m2c,m3c,m4c", thickness, "cut", "b1");
    s["extent"] = "symmetric";
    return s;
}

// A square pipe of 10 mm along the z axis, 100 mm long (f1 the path sketch, f2 the pipe into b1), then the given steps.
Json postDocument(const Json& steps = Json::array()) {
    Json timeline = Json::array({sketchStep("f1", lines({{0, 0, 0, 100}, {0, 0, 0, 60}}), "xz"), pipe("f2", "f1", "l1")});
    for (const auto& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

} // namespace

TEST_CASE("pipe naming: steps on its caps and sides survive a change of the path, the size and a hollow wall") {
    Client c;
    Json doc = postDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), faceExtrude("f4", "b1", "f2:start", 5), faceExtrude("f5", "b1", "f2:side:o2:l1", 4)}));
    const Reply before = c.sync(doc);
    REQUIRE_MESSAGE(before.header["outcome"] == "ok", stepResult(before, "f2").dump());
    for (const char* id : {"f3", "f4", "f5"}) checkResolved(before, id);
    // The caps are extruded flush with the sides, which makes the side one face of the whole length 100 + 5 + 5.
    CHECK(volumeOf(before, "b1") == doctest::Approx(10000.0 + 500.0 + 500.0 + 4.0 * 10.0 * 110.0).epsilon(1e-9));

    // The path gets longer: the caps and the side are the same parts, larger.
    stepOf(doc, "f1")["sketch"]["points"][1]["y"] = 150.0;
    const Reply longer = c.sync(doc);
    REQUIRE(longer.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4", "f5"}) checkResolved(longer, id);
    CHECK(volumeOf(longer, "b1") == doctest::Approx(15000.0 + 500.0 + 500.0 + 4.0 * 10.0 * 160.0).epsilon(1e-9));

    // The section gets bigger.
    stepOf(doc, "f2")["sectionSize"] = mm(14.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4", "f5"}) checkResolved(wider, id);

    // The pipe becomes hollow: the outer wall and the caps (rings now) are the same parts, so the steps stay where they are.
    Json hollow = postDocument(Json::array({faceExtrude("f3", "b1", "f2:side:o2:l1", 4)}));
    stepOf(hollow, "f2")["hollow"] = true;
    stepOf(hollow, "f2")["wall"] = mm(1.0);
    const Reply ring = c.sync(hollow);
    REQUIRE_MESSAGE(ring.header["outcome"] == "ok", stepResult(ring, "f2").dump());
    checkResolved(ring, "f3");
    CHECK(faceNames(ring, "b1").count("f2:side:i2:l1") == 1);
    CHECK(faceNames(ring, "b1").count("f2:start") == 1);
    CHECK(faceNames(ring, "b1").count("f2:end") == 1);
}

TEST_CASE("pipe naming: the names of the faces, the edges and the corners do not depend on the values") {
    Client c;
    const Reply a = c.sync(postDocument());
    Json bigger = postDocument();
    stepOf(bigger, "f2")["sectionSize"] = mm(16.0);
    stepOf(bigger, "f1")["sketch"]["points"][1]["y"] = 120.0;
    const Reply b = c.sync(bigger);
    REQUIRE(a.header["outcome"] == "ok");
    REQUIRE(b.header["outcome"] == "ok");
    CHECK(faceNames(a, "b1") == faceNames(b, "b1"));
    CHECK(edgeNames(a, "b1") == edgeNames(b, "b1"));
    CHECK(vertexNames(a, "b1") == vertexNames(b, "b1"));
    // Hollow: the same again with another wall.
    Json hollowA = postDocument(), hollowB = postDocument();
    for (Json* d : {&hollowA, &hollowB}) stepOf(*d, "f2")["hollow"] = true;
    stepOf(hollowA, "f2")["wall"] = mm(1.0);
    stepOf(hollowB, "f2")["wall"] = mm(2.0);
    const Reply ha = c.sync(hollowA), hb = c.sync(hollowB);
    REQUIRE(ha.header["outcome"] == "ok");
    REQUIRE(hb.header["outcome"] == "ok");
    CHECK(faceNames(ha, "b1") == faceNames(hb, "b1"));
    CHECK(edgeNames(ha, "b1") == edgeNames(hb, "b1"));
    CHECK(vertexNames(ha, "b1") == vertexNames(hb, "b1"));
}

TEST_CASE("pipe naming: a face cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // The end cap (x -5..5) is cut by a band x -1..1 running through all of the body: pieces #1 (x < -1) and #2 (x > 1).
    const Json band = Json::array({sketchStep("f3", suffixed(block(-1, -10, 1, 10), "c")), cutter("f4", "f3", 300)});
    const auto after = [&](const Json& more) {
        Json steps = band;
        for (const Json& s : more) steps.push_back(s);
        return postDocument(steps);
    };
    const Reply r = c.sync(after(Json::array({faceExtrude("f5", "b1", "f2:end", 2)})));
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    REQUIRE_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());
    CHECK(stepResult(r, "f4")["check"]["solids"] == 2);
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f2:end#1") == 1);
    CHECK(faces.count("f2:end#2") == 1);
    CHECK(faces.count("f2:end") == 0);
    checkLost(r, "f5", "face", "reference_ambiguous");
    CHECK(stepResult(r, "f5")["problem"]["reference"]["pieces"] == Json::array({"f2:end#1", "f2:end#2"}));
    CHECK(faces.count("f2:start#1") == 1);
    // Each piece by its own name is found (the plane of its face is reported); the extruded part joins that piece, and the body stays in
    // two solids (a join may not add a solid, it need not make one).
    const Reply joined = c.sync(after(Json::array({faceExtrude("f6", "b1", "f2:end#1", 2), faceExtrude("f7", "b1", "f2:end#2", 2)})));
    for (const char* id : {"f6", "f7"}) {
        INFO("step " << id << ": " << stepResult(joined, id).dump());
        CHECK(stateOf(joined, id) == "ok");
        CHECK(stepResult(joined, id)["check"]["solids"] == 2);
        CHECK(stepResult(joined, id).contains("inputPlane"));
    }
    CHECK(stepResult(joined, "f6")["inputPlane"]["point"]["x"].get<double>() < 0.0);
    CHECK(stepResult(joined, "f7")["inputPlane"]["point"]["x"].get<double>() > 0.0);
}

TEST_CASE("pipe naming: a face that is gone is reference_lost, never another face") {
    Client c;
    // The face extrusion f3 joins on the end cap and takes its name away; a second step on f2:end has nothing left.
    const Reply twice = c.sync(postDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), faceExtrude("f4", "b1", "f2:end", 1)})));
    REQUIRE(twice.header["type"] == "modelResult");
    checkLost(twice, "f4", "face");

    // The path is another curve: the sides along l1 are gone, the step standing on one is lost, not moved to a side along l2.
    Json doc = postDocument(Json::array({faceExtrude("f3", "b1", "f2:side:o2:l1", 4)}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    stepOf(doc, "f2")["path"] = Json::array({{{"kind", "sketchCurve"}, {"sketch", "f1"}, {"curve", "l2"}}});
    const Reply after = c.sync(doc);
    REQUIRE(after.header["type"] == "modelResult");
    REQUIRE_MESSAGE(stateOf(after, "f2") == "ok", stepResult(after, "f2").dump());
    CHECK(faceNames(after, "b1").count("f2:side:o2:l2") == 1);
    checkLost(after, "f3", "face");

    // The pipe stops being hollow: the inner walls are gone, a step standing on one is lost.
    Json hollow = postDocument(Json::array({faceExtrude("f3", "b1", "f2:side:i2:l1", 1)}));
    stepOf(hollow, "f2")["hollow"] = true;
    stepOf(hollow, "f2")["wall"] = mm(1.0);
    const Reply with = c.sync(hollow);
    REQUIRE_MESSAGE(with.header["type"] == "modelResult", with.header.dump());
    checkResolved(with, "f3");
    // (The extrusion takes the face's name away, so the face is looked for in a document without it.)
    Json plain = postDocument();
    stepOf(plain, "f2")["hollow"] = true;
    stepOf(plain, "f2")["wall"] = mm(1.0);
    CHECK(faceNames(c.sync(plain), "b1").count("f2:side:i2:l1") == 1);
    stepOf(hollow, "f2")["hollow"] = false;
    stepOf(hollow, "f2").erase("wall");
    const Reply solid = c.sync(hollow);
    REQUIRE(solid.header["type"] == "modelResult");
    checkLost(solid, "f3", "face");
}

TEST_CASE("pipe naming: a pipe in the document leaves the mesh keys of the extrusions around it as they were") {
    // The box of an older document with and without a pipe of a second body: the box keeps its key, names and mesh.
    Client c;
    const Json without = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}));
    Json with = boxDocument(Json::array({sketchStep("f5", lines({{0, 0, 0, 40}}, "u"), "xz"), pipe("f6", "f5", "l1u", "circular", 6.0, "b2"), faceExtrude("f3", "b1", "f2:end", 5)}),
                            Json::array({body("b2", "f6")}));
    const Reply a = c.sync(without);
    Client fresh;
    const Reply b = fresh.sync(with);
    REQUIRE(a.header["outcome"] == "ok");
    REQUIRE_MESSAGE(b.header["outcome"] == "ok", stepResult(b, "f6").dump());
    CHECK(meshKeyOf(a, "b1") == meshKeyOf(b, "b1"));
    CHECK(faceNames(a, "b1") == faceNames(b, "b1"));
    CHECK(edgeNames(a, "b1") == edgeNames(b, "b1"));
    CHECK(vertexNames(a, "b1") == vertexNames(b, "b1"));
    // And the recorded key of the extrusion itself (the key text of features/extrude.cpp, hashed): it never changes for a document of an
    // earlier version.
    CHECK(meshKeyOf(c.sync(boxDocument()), "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
}
