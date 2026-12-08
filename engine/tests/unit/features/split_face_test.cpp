// The split face step in cases SF1 to SF3 and the rules of its protocol entry: only the chosen
// faces are cut, the body stays one solid with the same volume and its id, a cut face becomes the pieces <name>#k, its neighbours keep their
// names, a tool that misses or only reaches part way across is split_misses. The box b1 is 60 x 40 x 10 (x 0..60, y 0..40, z 0..10).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <numbers>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kBox = 60.0 * 40.0 * 10.0;

Json originPlane(const char* plane) { return Json{{"kind", "originPlane"}, {"plane", plane}}; }
Json originAxis(const char* axis) { return Json{{"kind", "originAxis"}, {"axis", axis}}; }
Json construction(const std::string& step) { return Json{{"kind", "construction"}, {"step", step}}; }

Json offsetPlane(const std::string& id, const Json& plane, double distance) {
    return Json{{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true},
                {"definition", {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}}}};
}

Json faceRefs(const std::string& body, const std::vector<std::string>& faces) {
    Json out = Json::array();
    for (const std::string& f : faces) out.push_back({{"body", body}, {"face", f}});
    return out;
}

Json splitFace(const std::string& id, const std::vector<std::string>& faces, const Json& tool, const std::string& body = "b1") {
    return Json{{"id", id}, {"type", "splitFace"}, {"name", id}, {"component", "root"}, {"faces", faceRefs(body, faces)}, {"tool", tool}};
}

Json planeTool(const Json& plane) { return Json{{"kind", "plane"}, {"plane", plane}}; }
Json faceTool(const std::string& body, const std::string& face) { return Json{{"kind", "face"}, {"face", {{"body", body}, {"face", face}}}}; }
Json curvesTool(const std::string& sketch, const std::vector<std::string>& curves, const char* project, const Json& direction = Json()) {
    Json t{{"kind", "curves"}, {"sketch", sketch}, {"curves", curves}, {"project", project}};
    if (!direction.is_null()) t["direction"] = direction;
    return t;
}

// A rectangle with every corner fixed (region "<p>1,<p>2,<p>3,<p>4").
Json fixedRectangle(const std::string& id, const std::string& p, double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point(p + "q1", x0, y0), point(p + "q2", x1, y0), point(p + "q3", x1, y1), point(p + "q4", x0, y1)})},
           {"lines", Json::array({line(p + "1", p + "q1", p + "q2"), line(p + "2", p + "q2", p + "q3"), line(p + "3", p + "q3", p + "q4"), line(p + "4", p + "q4", p + "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* q : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint(p + "k" + std::to_string(++k), "fix", {p + q}));
    return sketchStep(id, s, "xy");
}
std::string region(const std::string& p) { return p + "1," + p + "2," + p + "3," + p + "4"; }

// One fixed line from (x0, y0) to (x1, y1) on a plane (curve "<p>l").
Json fixedLine(const std::string& id, const std::string& p, double x0, double y0, double x1, double y1, const std::string& plane = "xy") {
    Json s{{"points", Json::array({point(p + "a", x0, y0), point(p + "b", x1, y1)})},
           {"lines", Json::array({line(p + "l", p + "a", p + "b")})},
           {"circles", Json::array()},
           {"constraints", Json::array({constraint(p + "ka", "fix", {p + "a"}), constraint(p + "kb", "fix", {p + "b"})})}};
    return sketchStep(id, s, plane);
}

std::size_t piecesOf(const std::set<std::string>& names, const std::string& face) {
    std::size_t n = 0;
    for (const std::string& name : names) n += name.rfind(face + "#", 0) == 0 ? 1U : 0U;
    return n;
}

} // namespace

TEST_CASE("split face: a plane across the top face cuts it in two, its neighbours keep their names, the volume stays (SF1)") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({offsetPlane("f3", originPlane("yz"), 25), splitFace("f4", {"f2:end"}, planeTool(construction("f3")))})));
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f4").dump());
    CHECK(stateOf(r, "f4") == "ok");
    const auto faces = faceNames(r, "b1");
    CHECK(faces.size() == 7);
    CHECK(faces.count("f2:end") == 0);
    CHECK(piecesOf(faces, "f2:end") == 2);
    for (const char* kept : {"f2:start", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"}) CHECK(faces.count(kept) == 1);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBox).epsilon(1e-12));
    CHECK(stepResult(r, "f4")["check"]["solids"] == 1);
}

TEST_CASE("split face: a face of another body reaching across cuts, part way across is split_misses (SF2)") {
    // b2: a block x 20..30, z 0..30, across the whole box in y (y -5..45); its face at x = 30 is f6:side:bk2.
    Json across = boxDocument(Json::array({fixedRectangle("f5", "bk", 20, -5, 30, 45), profileExtrude("f6", "f5", region("bk"), 30, "newBody", "b2"),
                                           splitFace("f7", {"f2:end"}, faceTool("b2", "f6:side:bk2"))}),
                              Json::array({body("b2", "f6")}));
    Client c;
    const Reply r = c.sync(across);
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f7").dump());
    CHECK(stateOf(r, "f7") == "ok");
    CHECK(faceNames(r, "b1").size() == 7);
    CHECK(piecesOf(faceNames(r, "b1"), "f2:end") == 2);
    CHECK(faceNames(r, "b1").count("f2:side:l1") == 1);
    CHECK(faceNames(r, "b1").count("f2:side:l3") == 1);
    CHECK(volumeOf(r, "b2") == doctest::Approx(10.0 * 50.0 * 30.0).epsilon(1e-9));

    // The block only y 10..20: its face crosses the top face part way and is never extended.
    Json partWay = boxDocument(Json::array({fixedRectangle("f5", "bk", 20, 10, 30, 20), profileExtrude("f6", "f5", region("bk"), 30, "newBody", "b2"),
                                            splitFace("f7", {"f2:end"}, faceTool("b2", "f6:side:bk2"))}),
                               Json::array({body("b2", "f6")}));
    const Reply partial = c.sync(partWay);
    CHECK(stateOf(partial, "f7") == "error");
    CHECK(problemOf(partial, "f7") == "split_misses");
    CHECK(faceNames(partial, "b1").count("f2:end") == 1);
}

TEST_CASE("split face: the side of a cylinder cut by the plane through its axis (SF3)") {
    const Json doc = document(Json::array({sketchStep("f1", disc("1", 0, 0, 10)), profileExtrude("f2", "f1", "c1", 10, "newBody", "b1")}), Json::array({body("b1", "f2")}));
    Client c;
    const Reply plain = c.sync(doc);
    REQUIRE(plain.header["outcome"] == "ok");
    std::string side;
    for (const std::string& n : faceNames(plain, "b1"))
        if (n != "f2:end" && n != "f2:start") side = n;
    REQUIRE_FALSE(side.empty());

    Json split = doc;
    split["timeline"].push_back(splitFace("f3", {side}, planeTool(originPlane("yz"))));
    const Reply r = c.sync(split);
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f3").dump());
    CHECK(stateOf(r, "f3") == "ok");
    CHECK(faceNames(r, "b1").size() >= 4);
    CHECK(piecesOf(faceNames(r, "b1"), side) >= 2);
    CHECK(faceNames(r, "b1").count("f2:end") == 1);
    CHECK(volumeOf(r, "b1") == doctest::Approx(std::numbers::pi * 100.0 * 10.0).epsilon(1e-9));
}

TEST_CASE("split face: sketch curves projected along a direction and along the normals cut the top face") {
    Client c;
    // A line across the box at x = 25 on the XY plane, projected along Z onto the top face.
    const Reply along = c.sync(boxDocument(Json::array({fixedLine("f3", "s", 25, -5, 25, 45), splitFace("f4", {"f2:end"}, curvesTool("f3", {"sl"}, "along", originAxis("z")))})));
    REQUIRE(along.header["outcome"] == "ok");
    INFO(stepResult(along, "f4").dump());
    CHECK(stateOf(along, "f4") == "ok");
    CHECK(piecesOf(faceNames(along, "b1"), "f2:end") == 2);

    // A circle inside the top face: the disc and the rest.
    const Reply circle = c.sync(boxDocument(Json::array({sketchStep("f3", disc("1", 30, 20, 5)), splitFace("f4", {"f2:end"}, curvesTool("f3", {"c1"}, "along", originAxis("z")))})));
    REQUIRE(circle.header["outcome"] == "ok");
    INFO(stepResult(circle, "f4").dump());
    CHECK(stateOf(circle, "f4") == "ok");
    CHECK(faceNames(circle, "b1").size() == 7);
    CHECK(volumeOf(circle, "b1") == doctest::Approx(kBox).epsilon(1e-12));

    // Along the normals: the line drawn on the XY plane lands on the bottom face straight below it.
    const Reply normal = c.sync(boxDocument(Json::array({fixedLine("f3", "s", 25, -5, 25, 45), splitFace("f4", {"f2:start"}, curvesTool("f3", {"sl"}, "normal"))})));
    REQUIRE(normal.header["outcome"] == "ok");
    INFO(stepResult(normal, "f4").dump());
    CHECK(stateOf(normal, "f4") == "ok");
    CHECK(piecesOf(faceNames(normal, "b1"), "f2:start") == 2);
}

TEST_CASE("split face: a tool that misses or ends inside the face is split_misses, and the body stays as it was") {
    Client c;
    const Reply misses = c.sync(boxDocument(Json::array({offsetPlane("f3", originPlane("yz"), 100), splitFace("f4", {"f2:end"}, planeTool(construction("f3")))})));
    CHECK(stateOf(misses, "f4") == "error");
    CHECK(problemOf(misses, "f4") == "split_misses");
    CHECK(stepResult(misses, "f4")["problem"]["refs"] == Json::array({"b1", "f2:end"}));
    CHECK(faceNames(misses, "b1").count("f2:end") == 1);

    const Reply shortLine = c.sync(boxDocument(Json::array({fixedLine("f3", "s", 25, 10, 25, 20), splitFace("f4", {"f2:end"}, curvesTool("f3", {"sl"}, "along", originAxis("z")))})));
    CHECK(problemOf(shortLine, "f4") == "split_misses");
    CHECK(faceNames(shortLine, "b1").size() == 6);

    // A plane through an edge of the face only touches it.
    const Reply edge = c.sync(boxDocument(Json::array({splitFace("f4", {"f2:end"}, planeTool(originPlane("yz")))})));
    CHECK(problemOf(edge, "f4") == "split_misses");
}

TEST_CASE("split face: only the chosen faces are cut, a plane through the whole box cuts nothing else") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({offsetPlane("f3", originPlane("yz"), 25), splitFace("f4", {"f2:end", "f2:side:l1"}, planeTool(construction("f3")))})));
    REQUIRE(stateOf(r, "f4") == "ok");
    const auto faces = faceNames(r, "b1");
    CHECK(piecesOf(faces, "f2:end") == 2);
    CHECK(piecesOf(faces, "f2:side:l1") == 2);
    CHECK(faces.count("f2:start") == 1);
    CHECK(faces.count("f2:side:l3") == 1);
    CHECK(faces.size() == 8);
}

TEST_CASE("split face: a body in two pieces after a cut keeps both pieces, only the chosen face of one piece is split") {
    Client c;
    // A slot x 20..30 cut through the whole box leaves b1 as two solids (x 0..20 and x 30..60); its top face is now f2:end#1 and f2:end#2.
    const Json cut = boxDocument(Json::array({fixedRectangle("f5", "bm", 20, -5, 30, 45), profileExtrude("f6", "f5", region("bm"), 10, "cut", "b1")}));
    const Reply pieces = c.sync(cut);
    REQUIRE_MESSAGE(stateOf(pieces, "f6") == "ok", stepResult(pieces, "f6").dump());
    REQUIRE(stepResult(pieces, "f6")["check"]["solids"] == 2);
    REQUIRE(faceNames(pieces, "b1").count("f2:end#1") == 1);

    // A plane at x = 10 splits the top face of the left piece.
    Json doc = cut;
    doc["timeline"].push_back(offsetPlane("f7", originPlane("yz"), 10));
    doc["timeline"].push_back(splitFace("f8", {"f2:end#1"}, planeTool(construction("f7"))));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f8") == "ok", stepResult(r, "f8").dump());
    CHECK(stepResult(r, "f8")["check"]["solids"] == 2);
    CHECK(volumeOf(r, "b1") == doctest::Approx(50.0 * 40.0 * 10.0).epsilon(1e-12));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f2:end#1") == 0);
    CHECK(piecesOf(faces, "f2:end#1") == 2);
    CHECK(faces.count("f2:end#2") == 1);
    CHECK(faces.size() == faceNames(pieces, "b1").size() + 1);
}

TEST_CASE("split face: an unchanged step comes from the cache; the document check refuses a body tool") {
    Client c;
    Json doc = boxDocument(Json::array({offsetPlane("f3", originPlane("yz"), 25), splitFace("f4", {"f2:end"}, planeTool(construction("f3")))}));
    REQUIRE(stateOf(c.sync(doc), "f4") == "ok");
    CHECK(stepResult(c.sync(doc), "f4")["cached"] == true);
    stepOf(doc, "f3")["definition"]["distance"] = mm(30);
    CHECK(stepResult(c.sync(doc), "f4")["cached"] == false);

    Json bodyAsTool = doc;
    stepOf(bodyAsTool, "f4")["tool"] = Json{{"kind", "body"}, {"body", "b1"}};
    const Reply refused = c.sync(bodyAsTool);
    CHECK(refused.header["type"] == "error");
    CHECK(refused.header["message"].get<std::string>().find("is a body") != std::string::npos);
}
