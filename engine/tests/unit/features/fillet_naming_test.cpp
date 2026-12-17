// The naming rules for the fillet step: the fillet keeps its edges and the faces it made when a value before it
// changes (survives, the box 60 -> 80 wide), an edge cut in two by an earlier cut is rounded with both pieces (a set) while a single
// reference to a fillet face cut in two later is ambiguous, an edge that is gone is reference_lost and never replaced by another one
// (loss, also after a flush union), the faces of the edges a chain takes along carry those edges' own names, and a rebuild gives the same
// bytes (determinism). The face names the fillet makes: <step>:fillet:<edge name> for the face of each edge of a chain, <step>:corner:<vertex
// name> for a corner face.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <string>
#include <tuple>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;
double cornerArea(double r) { return r * r * (1.0 - kPi / 4.0); }

Json edgeRef(const std::string& name) { return Json{{"body", "b1"}, {"edge", name}}; }

Json filletStep(const std::string& id, const std::vector<std::string>& edges, double radius) {
    Json refs = Json::array();
    for (const std::string& e : edges) refs.push_back(edgeRef(e));
    return Json{{"id", id}, {"type", "fillet"}, {"name", id}, {"component", "root"}, {"sets", Json::array({{{"edges", refs}, {"radius", mm(radius)}}})}};
}

// A construction axis through the axis of a round face: a single reference to one face, which must name exactly one.
Json faceAxis(const std::string& id, const std::string& face) {
    return Json{{"id", id}, {"type", "constructionAxis"}, {"name", id}, {"component", "root"}, {"visible", true},
                {"definition", {{"kind", "faceAxis"}, {"face", {{"body", "b1"}, {"face", face}}}}}};
}

// A rectangle with every corner fixed (region "<p>1,<p>2,<p>3,<p>4").
Json cutSketch(const std::string& id, const std::string& p, double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point(p + "q1", x0, y0), point(p + "q2", x1, y0), point(p + "q3", x1, y1), point(p + "q4", x0, y1)})},
           {"lines", Json::array({line(p + "1", p + "q1", p + "q2"), line(p + "2", p + "q2", p + "q3"), line(p + "3", p + "q3", p + "q4"), line(p + "4", p + "q4", p + "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* q : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint(p + "k" + std::to_string(++k), "fix", {p + q}));
    return sketchStep(id, s, "xy");
}

// A post across the box: x 20..30, y -5..45, cut through, so the box is in two pieces (x < 20 and x > 30).
Json post(const std::string& sketchId) { return cutSketch(sketchId, "bm", 20, -5, 30, 45); }
Json postCut(const std::string& sketchId, const std::string& cutId) { return profileExtrude(cutId, sketchId, "bm1,bm2,bm3,bm4", 10, "cut", "b1"); }

// The axis (origin, direction) a construction axis step reports.
gp_Pnt axisOrigin(const Reply& r, const std::string& step) {
    const Json& d = stepResult(r, step)["datum"];
    return gp_Pnt(d["origin"]["x"].get<double>(), d["origin"]["y"].get<double>(), d["origin"]["z"].get<double>());
}

} // namespace

TEST_CASE("fillet naming: the fillet keeps its edges and faces when the box grows 60 -> 80, the volume moves by the formula") {
    Client c;
    const double f = 3;
    const auto build = [&](double width) {
        return c.sync(boxDocument(Json::array({filletStep("f3", {"f2:end:l1", "f2:end:l2"}, f), faceAxis("f4", "f3:fillet:f2:end:l2")}), Json::array(), rectangle(width, 40)));
    };
    const Reply narrow = build(60);
    INFO(narrow.header.dump());
    REQUIRE(narrow.header["outcome"] == "ok");
    checkResolved(narrow, "f4");
    const auto faces = faceNames(narrow, "b1");
    CHECK(faces.count("f3:fillet:f2:end:l1") == 1);
    CHECK(faces.count("f3:fillet:f2:end:l2") == 1);
    // The faces the fillet trimmed keep their names; none of them is renamed after the fillet.
    for (const char* kept : {"f2:start", "f2:end", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"}) CHECK(faces.count(kept) == 1);
    // The axis of the fillet face of l2 (the top edge at x = 60) runs along y at x = 60 - r, z = 10 - r.
    CHECK(axisOrigin(narrow, "f4").X() == doctest::Approx(60.0 - f).epsilon(1e-9));
    CHECK(axisOrigin(narrow, "f4").Z() == doctest::Approx(10.0 - f).epsilon(1e-9));

    const Reply wide = build(80);
    INFO(wide.header.dump());
    REQUIRE(wide.header["outcome"] == "ok");
    checkResolved(wide, "f4");
    // Same names on every part, the same edges rounded: the fillet face of l2 moved with its edge to x = 80.
    CHECK(faceNames(wide, "b1") == faces);
    CHECK(edgeNames(wide, "b1") == edgeNames(narrow, "b1"));
    CHECK(vertexNames(wide, "b1") == vertexNames(narrow, "b1"));
    CHECK(axisOrigin(wide, "f4").X() == doctest::Approx(80.0 - f).epsilon(1e-9));
    // 20 mm more box, and the fillet of l1 is 20 mm longer; the corner where the two fillets meet is the same.
    CHECK(volumeOf(wide, "b1") - volumeOf(narrow, "b1") == doctest::Approx(20.0 * 40.0 * 10.0 - 20.0 * cornerArea(f)).epsilon(1e-9));
}

TEST_CASE("fillet naming: an edge an earlier cut split is rounded with both pieces, each piece has its own face, one piece can be named alone") {
    Client c;
    const double f = 2;
    const Reply both = c.sync(boxDocument(Json::array({post("f7"), postCut("f7", "f8"), filletStep("f3", {"f2:end:l1"}, f)})));
    INFO(both.header.dump());
    REQUIRE_MESSAGE(stateOf(both, "f3") == "ok", stepResult(both, "f3").dump());
    // The box without the post is 20 + 30 wide; the two pieces of the edge are 20 and 30 long.
    CHECK(volumeOf(both, "b1") == doctest::Approx((20.0 + 30.0) * 40.0 * 10.0 - cornerArea(f) * (20.0 + 30.0)).epsilon(1e-9));
    const auto faces = faceNames(both, "b1");
    CHECK(faces.count("f3:fillet:f2:end:l1#1") == 1);
    CHECK(faces.count("f3:fillet:f2:end:l1#2") == 1);
    CHECK(stepResult(both, "f3")["check"]["solids"] == 2);

    const Reply second = c.sync(boxDocument(Json::array({post("f7"), postCut("f7", "f8"), filletStep("f3", {"f2:end:l1#2"}, f)})));
    REQUIRE_MESSAGE(stateOf(second, "f3") == "ok", stepResult(second, "f3").dump());
    CHECK(volumeOf(second, "b1") == doctest::Approx((20.0 + 30.0) * 40.0 * 10.0 - cornerArea(f) * 30.0).epsilon(1e-9));
    const auto only = faceNames(second, "b1");
    CHECK(only.count("f3:fillet:f2:end:l1#2") == 1);
    CHECK(only.count("f3:fillet:f2:end:l1#1") == 0);
}

TEST_CASE("fillet naming: a fillet face cut in two by a later cut has pieces, a single reference to the whole name is ambiguous, one piece works") {
    Client c;
    Json doc = boxDocument(Json::array({filletStep("f3", {"f2:end:l1"}, 2), post("f7"), postCut("f7", "f8"), faceAxis("f4", "f3:fillet:f2:end:l1")}));
    const Reply cut = c.sync(doc);
    INFO(cut.header.dump());
    const auto faces = faceNames(cut, "b1");
    CHECK(stateOf(cut, "f3") == "ok");
    CHECK(stateOf(cut, "f8") == "ok");
    CHECK(faces.count("f3:fillet:f2:end:l1#1") == 1);
    CHECK(faces.count("f3:fillet:f2:end:l1#2") == 1);
    CHECK(faces.count("f3:fillet:f2:end:l1") == 0);
    checkLost(cut, "f4", "definition.face", "reference_ambiguous");

    doc["timeline"].back() = faceAxis("f4", "f3:fillet:f2:end:l1#1");
    checkResolved(c.sync(doc), "f4");
}

TEST_CASE("fillet naming: an edge that is gone is reference_lost naming the set and the edge, never replaced by another") {
    Client c;
    // A name that never existed.
    checkLost(c.sync(boxDocument(Json::array({filletStep("f3", {"f2:end:l9"}, 2)}))), "f3", "sets[0].edges[0]");

    // The second set names the missing edge: the field says which set.
    Json second = boxDocument(Json::array({filletStep("f3", {"f2:end:l1"}, 2)}));
    second["timeline"].back()["sets"].push_back(Json{{"edges", Json::array({edgeRef("f2:end:l9")})}, {"radius", mm(1)}});
    checkLost(c.sync(second), "f3", "sets[1].edges[0]");

    // A strip cut away along the edge l1 (x -5..65, y -5..5): the edge is gone with it, and the new edge at y = 5 is not taken in its place.
    const Reply gone = c.sync(boxDocument(Json::array({cutSketch("f7", "bm", -5, -5, 65, 5), postCut("f7", "f8"), filletStep("f3", {"f2:end:l1"}, 2)})));
    INFO(gone.header.dump());
    checkLost(gone, "f3", "sets[0].edges[0]");
    CHECK(volumeOf(gone, "b1") == doctest::Approx(60.0 * 35.0 * 10.0).epsilon(1e-9));
}

TEST_CASE("fillet naming: a flush union before it makes the edge vanish into a face, reference_lost, never a guess") {
    Client c;
    // A second box b2 (x 60..80, same height) joined flush against the wall x = 60: the top edge l2 (x = 60) lies inside the joined top face.
    Json join = cutSketch("f7", "bm", 60, 0, 80, 40);
    Json doc = boxDocument(Json::array({join, profileExtrude("f8", "f7", "bm1,bm2,bm3,bm4", 10, "join", "b1"), filletStep("f3", {"f2:end:l2"}, 2)}));
    const Reply r = c.sync(doc);
    INFO(r.header.dump());
    CHECK(stateOf(r, "f8") == "ok");
    checkLost(r, "f3", "sets[0].edges[0]");
    CHECK(volumeOf(r, "b1") == doctest::Approx(80.0 * 40.0 * 10.0).epsilon(1e-9));
}

TEST_CASE("fillet naming: an earlier fillet makes a chain; the fillet faces of the edges it takes along carry their own names") {
    Client c;
    // A vertical fillet at p3 joins l2 and l3 into one smooth chain over its arc; a fillet of l2 alone rounds all three.
    const Reply r = c.sync(boxDocument(Json::array({filletStep("f3", {"f2:lateral:p3"}, 5), filletStep("f4", {"f2:end:l2"}, 1)})));
    INFO(r.header.dump());
    REQUIRE_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f4:fillet:f2:end:l2") == 1);
    CHECK(faces.count("f4:fillet:f2:end:l3") == 1);
    // The arc's own name: the edge between the first fillet's face and the top.
    std::string arc;
    for (const std::string& e : edgeNames(c.sync(boxDocument(Json::array({filletStep("f3", {"f2:lateral:p3"}, 5)}))), "b1"))
        if (e.find("f3:fillet:f2:lateral:p3") != std::string::npos && e.find("f2:end") != std::string::npos) arc = e;
    REQUIRE_MESSAGE(!arc.empty(), "no arc edge on the top");
    CHECK(faces.count("f4:fillet:" + arc) == 1);
    int made = 0;
    for (const auto& n : faces)
        if (n.starts_with("f4:fillet:")) ++made;
    CHECK(made == 3);
}

TEST_CASE("fillet naming: a rebuild gives the same bytes, in a fresh engine and from the cache") {
    const Json doc = boxDocument(Json::array({filletStep("f3", {"f2:end:l2", "f2:end:l3", "f2:lateral:p3"}, 2), faceAxis("f4", "f3:fillet:f2:end:l2")}));
    Client a;
    const Reply first = a.sync(doc);
    REQUIRE(first.header["outcome"] == "ok");
    const Reply cached = a.sync(doc);
    CHECK(cached.payload == first.payload);
    CHECK(meshKeyOf(cached, "b1") == meshKeyOf(first, "b1"));
    Client b;
    const Reply fresh = b.sync(doc);
    CHECK(fresh.payload == first.payload);
    CHECK(meshKeyOf(fresh, "b1") == meshKeyOf(first, "b1"));
    CHECK(faceNames(fresh, "b1") == faceNames(first, "b1"));
}

TEST_CASE("fillet naming: the box before the fillet keeps its key, the extrusion step before it is the cached step it was") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
    const Reply rounded = c.sync(boxDocument(Json::array({filletStep("f3", {"f2:end:l1"}, 2)})));
    CHECK(stepResult(rounded, "f2")["cached"] == true);
    CHECK(meshKeyOf(rounded, "b1") != meshKeyOf(plain, "b1"));
    CHECK(volumeOf(rounded, "b1") == doctest::Approx(60.0 * 40.0 * 10.0 - cornerArea(2) * 60.0).epsilon(1e-9));
}
