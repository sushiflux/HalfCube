// Extruding a planar body face and joining extruded parts to a body, through model.sync exactly as a client sends it:
// the face is found by its persistent name at every rebuild, names are carried through the join, and every failure is
// a named problem or a refused document, never a crash.
#include "core/engine.hpp"
#include "generated/protocol.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <set>
#include <string>
#include <string_view>
#include <vector>

using namespace hc;

namespace {

class CaptureOutput : public Output {
public:
    void send(const std::string& header, const std::vector<std::uint8_t>* payload) override {
        replies.push_back({Json::parse(header), payload ? *payload : std::vector<std::uint8_t>{}});
    }
    struct Reply {
        Json header;
        std::vector<std::uint8_t> payload;
    };
    std::vector<Reply> replies;
};

using Reply = CaptureOutput::Reply;

class Client {
public:
    Client() : engine_(out_, EngineOptions{}) {
        call(Json{{"type", "hello"}, {"protocol", protocol::kVersion}, {"protocolId", protocol::kProtocolId}, {"client", "unit test"}});
    }
    Reply call(Json msg) {
        msg["id"] = ++id_;
        engine_.receive(msg.dump(), {});
        while (engine_.runNext(false)) {
        }
        REQUIRE_FALSE(out_.replies.empty());
        return out_.replies.back();
    }
    Reply sync(const Json& document, Json extra = Json::object()) {
        Json msg{{"type", "model.sync"}, {"revision", ++revision_}, {"document", document}, {"purpose", "commit"}};
        for (auto it = extra.begin(); it != extra.end(); ++it) msg[it.key()] = it.value();
        return call(msg);
    }

private:
    CaptureOutput out_;
    Engine engine_;
    std::int64_t id_ = 0;
    std::int64_t revision_ = 0;
};

Json mm(double v) { return Json{{"value", v}, {"unit", "mm"}}; }
Json point(const std::string& id, double x, double y) { return Json{{"id", id}, {"x", x}, {"y", y}}; }
Json line(const std::string& id, const std::string& a, const std::string& b) { return Json{{"id", id}, {"p1", a}, {"p2", b}, {"construction", false}}; }
Json constraint(const std::string& id, const std::string& kind, std::vector<std::string> refs) { return Json{{"id", id}, {"kind", kind}, {"refs", refs}}; }
Json dimension(const std::string& id, const std::string& kind, std::vector<std::string> refs, Json value) {
    return Json{{"id", id}, {"kind", kind}, {"refs", refs}, {"value", value}, {"driving", true}, {"label", {{"x", 0.0}, {"y", 0.0}}}};
}

// A fully determined rectangle width x height with its corner p1 at the origin (l1 bottom, l2 right, l3 top, l4 left).
Json rectangle(double width = 60.0, double height = 40.0) {
    return Json{{"points", Json::array({point("p1", 0, 0), point("p2", width, 0), point("p3", width, height), point("p4", 0, height)})},
                {"lines", Json::array({line("l1", "p1", "p2"), line("l2", "p2", "p3"), line("l3", "p3", "p4"), line("l4", "p4", "p1")})},
                {"circles", Json::array()},
                {"constraints", Json::array({constraint("k1", "horizontal", {"l1"}), constraint("k2", "horizontal", {"l3"}),
                                             constraint("k3", "vertical", {"l2"}), constraint("k4", "vertical", {"l4"}),
                                             dimension("d1", "distance", {"l1"}, mm(width)), dimension("d2", "distance", {"l2"}, mm(height)),
                                             constraint("k5", "coincident", {"p1", "@origin"})})}};
}

// A circle of radius r around a fixed centre (cx, cy), ids with the given suffix.
Json disc(const std::string& s, double cx, double cy, double r) {
    return Json{{"points", Json::array({point("pc" + s, cx, cy)})},
                {"lines", Json::array()},
                {"circles", Json::array({{{"id", "c" + s}, {"center", "pc" + s}, {"radius", r}, {"construction", false}}})},
                {"constraints", Json::array({constraint("kc" + s, "fix", {"pc" + s}), dimension("dc" + s, "radius", {"c" + s}, mm(r))})}};
}

Json sketchStep(const std::string& id, const Json& sketch) {
    return Json{{"id", id}, {"type", "sketch"}, {"name", id}, {"component", "root"}, {"visible", true},
                {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"sketch", sketch}};
}

Json profileExtrude(const std::string& id, const std::string& sketch, const std::string& region, double distance, const std::string& operation,
                    const std::string& body) {
    return Json{{"id", id}, {"type", "extrude"}, {"name", id}, {"component", "root"}, {"profile", {{"sketch", sketch}, {"region", region}}},
                {"extent", "oneSide"}, {"distance", mm(distance)}, {"operation", operation}, {"body", body}};
}

Json faceExtrude(const std::string& id, const std::string& faceBody, const std::string& face, double distance, const std::string& operation = "join",
                 const std::string& body = "b1", const std::string& extent = "oneSide") {
    return Json{{"id", id}, {"type", "extrude"}, {"name", id}, {"component", "root"}, {"face", {{"body", faceBody}, {"face", face}}},
                {"extent", extent}, {"distance", mm(distance)}, {"operation", operation}, {"body", body}};
}

Json body(const std::string& id, const std::string& createdBy) { return Json{{"id", id}, {"name", id}, {"createdBy", createdBy}, {"visible", true}}; }

// A box 60 x 40 x 10 (sketch f1, new body b1 from f2), then the given steps; extra bodies are listed after b1.
Json boxDocument(const Json& steps, const Json& extraBodies = Json::array(), const Json& sketch = rectangle()) {
    Json bodies = Json::array({body("b1", "f2")});
    for (const auto& b : extraBodies) bodies.push_back(b);
    Json timeline = Json::array({sketchStep("f1", sketch), profileExtrude("f2", "f1", "l1,l2,l3,l4", 10, "newBody", "b1")});
    for (const auto& s : steps) timeline.push_back(s);
    return Json{{"format", 1},
                {"documentId", "doc-face-extrude"},
                {"settings", {{"lengthUnit", "mm"}}},
                {"nextId", 100},
                {"parameters", Json::array()},
                {"components", Json::array({{{"id", "root"}, {"name", "Teil"}, {"bodies", bodies}}})},
                {"timeline", timeline}};
}

std::set<std::string> names(const Json& list) {
    std::set<std::string> s;
    for (const auto& e : list) s.insert(e["name"].get<std::string>());
    return s;
}

// The argument is a view, not a const std::string&: a string literal at the call site then creates no temporary
// that the returned reference could be mistaken to point into.
const Json& bodyResult(const Reply& r, std::string_view id) {
    for (const Json& b : r.header["bodies"])
        if (b["bodyId"] == std::string(id)) return b;
    FAIL("no body " << id);
    return r.header;
}

double coordinate(const Json& b, const char* end, const char* axis) { return b["bbox"][end][axis].get<double>(); }

} // namespace

TEST_CASE("face extrusion: the top face of a box joined again makes the same body taller, with chained names") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)})));
    INFO(r.header.dump().substr(0, 3000));
    REQUIRE(r.header["outcome"] == "ok");
    REQUIRE(r.header["bodies"].size() == 1);  // one body, not a second one
    const Json& b = bodyResult(r, "b1");
    CHECK(b["featureId"] == "f3");
    CHECK(b["volume"].get<double>() == doctest::Approx(60.0 * 40.0 * 15.0).epsilon(1e-9));
    CHECK(coordinate(b, "min", "z") == doctest::Approx(0.0).scale(1.0));
    CHECK(coordinate(b, "max", "z") == doctest::Approx(15.0).epsilon(1e-9));
    const Json& check = r.header["steps"][2]["check"];
    CHECK(check["valid"] == true);
    CHECK(check["solids"] == 1);
    CHECK(check["expectedVolume"].get<double>() == doctest::Approx(36000.0).epsilon(1e-9));
    CHECK(check["faces"] == 6);
    // One side face per side, not two: each side of the box and the prism side above it lie on one plane and are merged, and
    // the merged face keeps the body's name. The old top face lies inside now and has no name any more.
    CHECK(names(b["faces"]) == std::set<std::string>{"f2:start", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4", "f3:end"});
    // The vertical edges are merged as well and keep the body's name; the edges of the new top are named after the body
    // edges they grew from. No edge is left where the old top was.
    const std::set<std::string> edges = names(b["edges"]);
    CHECK(edges.size() == 12);
    CHECK(edges.count("f2:lateral:p1") == 1);
    CHECK(edges.count("f3:lateral:f2:end:p1") == 0);
    CHECK(edges.count("f2:end:l1") == 0);
    CHECK(edges.count("f3:end:f2:end:l1") == 1);
    CHECK(edges.count("f2:start:l1") == 1);
    // The merged side face is found by the body's name (its height is checked by the next test case).
    const Reply area = c.call(Json{{"type", "analysis.surfaceCurvature"}, {"body", "b1"}, {"faces", Json::array({"f2:side:l2"})}, {"accuracy", "fine"}});
    REQUIRE(area.header["faces"].size() == 1);
}

TEST_CASE("face extrusion: a reference to a side face made before the join resolves to the merged face after it") {
    Client c;
    // f4 names the right side of the box as f2 made it (x = 60, 40 x 10 mm); after f3 it is the merged face 40 x 15 mm.
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), faceExtrude("f4", "b1", "f2:side:l2", 10)})));
    INFO(r.header.dump().substr(0, 2000));
    REQUIRE(r.header["outcome"] == "ok");
    const Json& b = bodyResult(r, "b1");
    CHECK(coordinate(b, "max", "x") == doctest::Approx(70.0).epsilon(1e-9));
    CHECK(coordinate(b, "max", "z") == doctest::Approx(15.0).epsilon(1e-9));
    CHECK(b["volume"].get<double>() == doctest::Approx(36000.0 + 40.0 * 15.0 * 10.0).epsilon(1e-9));
    // Top, bottom and the two long sides each merge with the faces of the new part on their plane again.
    CHECK(names(b["faces"]) == std::set<std::string>{"f2:start", "f2:side:l1", "f2:side:l3", "f2:side:l4", "f3:end", "f4:end"});
    CHECK(r.header["steps"][3]["check"]["faces"] == 6);
}

TEST_CASE("merging after a join: faces of the body that were separate before stay separate, with their names") {
    Client c;
    // A bottom side made of two collinear lines (l1, l5) gives two side faces on one plane; the join on top must not merge
    // them, only each of them with the prism side above it.
    Json s{{"points", Json::array({point("p1", 0, 0), point("p5", 30, 0), point("p2", 60, 0), point("p3", 60, 40), point("p4", 0, 40)})},
           {"lines", Json::array({line("l1", "p1", "p5"), line("l5", "p5", "p2"), line("l2", "p2", "p3"), line("l3", "p3", "p4"), line("l4", "p4", "p1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"p1", "p5", "p2", "p3", "p4"}) s["constraints"].push_back(constraint("k" + std::to_string(++k), "fix", {p}));
    Json doc = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}), Json::array(), s);
    doc["timeline"][1]["profile"]["region"] = "l1,l2,l3,l4,l5";
    const Reply r = c.sync(doc);
    INFO(r.header.dump().substr(0, 2000));
    REQUIRE(r.header["outcome"] == "ok");
    const Json& b = bodyResult(r, "b1");
    CHECK(names(b["faces"]) == std::set<std::string>{"f2:start", "f2:side:l1", "f2:side:l5", "f2:side:l2", "f2:side:l3", "f2:side:l4", "f3:end"});
    CHECK(b["volume"].get<double>() == doctest::Approx(36000.0).epsilon(1e-9));
    // The vertical edge between the two faces runs the whole height as one edge with the body's name.
    CHECK(names(b["edges"]).count("f2:lateral:p5") == 1);
    CHECK(names(b["edges"]).count("f3:lateral:f2:end:p5") == 0);
}

TEST_CASE("merging after a join: a block that overlaps the box partly, and one that touches it only along an edge") {
    Client c;
    // A second block x 50..80, y 10..30, z 0..10 overlaps the box by 10 mm: top and bottom lie on the box's planes and
    // merge with them; the box's right side is cut into two pieces (#1 below y = 10, #2 above y = 30).
    const auto block = [](double x0, double y0, double x1, double y1) {
        Json s{{"points", Json::array({point("q1", x0, y0), point("q2", x1, y0), point("q3", x1, y1), point("q4", x0, y1)})},
               {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
               {"circles", Json::array()},
               {"constraints", Json::array()}};
        int k = 0;
        for (const char* p : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint("kq" + std::to_string(++k), "fix", {p}));
        return s;
    };
    const Reply partly = c.sync(boxDocument(Json::array({sketchStep("f3", block(50, 10, 80, 30)), profileExtrude("f4", "f3", "m1,m2,m3,m4", 10, "join", "b1")})));
    INFO(partly.header.dump().substr(0, 3000));
    REQUIRE(partly.header["outcome"] == "ok");
    const Json& b = bodyResult(partly, "b1");
    CHECK(b["volume"].get<double>() == doctest::Approx(24000.0 + 20.0 * 20.0 * 10.0).epsilon(1e-9));
    const Json& check = partly.header["steps"][3]["check"];
    CHECK(check["valid"] == true);
    CHECK(check["solids"] == 1);
    CHECK(check["volume"].get<double>() == doctest::Approx(check["expectedVolume"].get<double>()).epsilon(1e-9));
    CHECK(check["faces"] == 10);
    CHECK(names(b["faces"]) == std::set<std::string>{"f2:start", "f2:end", "f2:side:l1", "f2:side:l2#1", "f2:side:l2#2", "f2:side:l3", "f2:side:l4",
                                                      "f4:side:m1", "f4:side:m2", "f4:side:m3"});

    // A block x 60..80, y 40..60 touches the box only along its vertical edge at x = 60, y = 40: the tops lie on one plane but
    // share no edge. Nothing is merged, and the join is refused as two separate solids, not a crash.
    const Reply edge = c.sync(boxDocument(Json::array({sketchStep("f3", block(60, 40, 80, 60)), profileExtrude("f4", "f3", "m1,m2,m3,m4", 10, "join", "b1")})));
    INFO(edge.header.dump().substr(0, 3000));
    CHECK(edge.header["type"] == "modelResult");
    CHECK(edge.header["steps"][3]["problem"]["code"] == "join_disjoint");
    CHECK(bodyResult(edge, "b1")["featureId"] == "f2");
}

TEST_CASE("face extrusion: a chain of joins, then a changed sketch dimension keeps every reference and every name") {
    Client c;
    const Json steps = Json::array({faceExtrude("f3", "b1", "f2:end", 5), faceExtrude("f4", "b1", "f3:end", 7)});
    const Reply r = c.sync(boxDocument(steps));
    INFO(r.header.dump().substr(0, 2000));
    REQUIRE(r.header["outcome"] == "ok");
    const Json& b = bodyResult(r, "b1");
    CHECK(b["featureId"] == "f4");
    CHECK(b["volume"].get<double>() == doctest::Approx(60.0 * 40.0 * 22.0).epsilon(1e-9));
    // Two joins on top of each other still give one face per side, with the names the box gave them.
    CHECK(names(b["faces"]) == std::set<std::string>{"f2:start", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4", "f4:end"});
    CHECK(names(b["edges"]).size() == 12);
    CHECK(names(b["edges"]).count("f4:end:f3:end:f2:end:l2") == 1);

    // Width 60 -> 80: the region key and every name stay, so both face references still resolve.
    const Reply wider = c.sync(boxDocument(steps, Json::array(), rectangle(80.0, 40.0)));
    REQUIRE(wider.header["outcome"] == "ok");
    const Json& w = bodyResult(wider, "b1");
    CHECK(w["volume"].get<double>() == doctest::Approx(80.0 * 40.0 * 22.0).epsilon(1e-9));
    CHECK(coordinate(w, "max", "x") == doctest::Approx(80.0).epsilon(1e-9));
    CHECK(names(w["faces"]) == names(b["faces"]));
    CHECK(names(w["edges"]) == names(b["edges"]));
    CHECK(w["meshKey"] != b["meshKey"]);
    for (std::size_t i = 0; i < 4; ++i) CHECK(wider.header["steps"][i]["cached"] == false);
}

TEST_CASE("face extrusion: unchanged steps come from the cache, a changed join only rebuilds from there; preview marks the body") {
    Client c;
    const Json doc = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}));
    const Reply first = c.sync(doc);
    REQUIRE(first.header["outcome"] == "ok");
    const Reply again = c.sync(doc);
    for (std::size_t i = 0; i < 3; ++i) CHECK(again.header["steps"][i]["cached"] == true);
    CHECK(again.payload == first.payload);
    CHECK(again.header["bodies"][0]["meshKey"] == first.header["bodies"][0]["meshKey"]);

    const Reply longer = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 8)})));
    CHECK(longer.header["steps"][1]["cached"] == true);
    CHECK(longer.header["steps"][2]["cached"] == false);
    CHECK(bodyResult(longer, "b1")["volume"].get<double>() == doctest::Approx(60.0 * 40.0 * 18.0).epsilon(1e-9));

    const Reply preview = c.sync(doc, Json{{"purpose", "preview"}, {"previewFeatures", Json::array({"f3"})}});
    CHECK(bodyResult(preview, "b1")["preview"] == true);
    // Removing the join brings back the body of f2, from the cache, as it was.
    const Reply undone = c.sync(boxDocument(Json::array()));
    CHECK(undone.header["steps"][1]["cached"] == true);
    CHECK(bodyResult(undone, "b1")["featureId"] == "f2");
    CHECK(bodyResult(undone, "b1")["volume"].get<double>() == doctest::Approx(24000.0).epsilon(1e-9));
}

TEST_CASE("face extrusion: side faces, symmetric extent, a new body from a face and a negative distance") {
    Client c;
    // The right side (l2 at x = 60) grows outward along +X.
    const Reply side = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:side:l2", 10)})));
    REQUIRE(side.header["outcome"] == "ok");
    // Top, bottom and both long sides merge with the new part's faces on their planes; the new end face is f3:end.
    CHECK(names(bodyResult(side, "b1")["faces"]) == std::set<std::string>{"f2:start", "f2:end", "f2:side:l1", "f2:side:l3", "f2:side:l4", "f3:end"});
    CHECK(coordinate(bodyResult(side, "b1"), "max", "x") == doctest::Approx(70.0).epsilon(1e-9));
    CHECK(bodyResult(side, "b1")["volume"].get<double>() == doctest::Approx(24000.0 + 40.0 * 10.0 * 10.0).epsilon(1e-9));

    // Symmetric: half of the 10 mm goes into the body, so only 5 mm are added; the check counts the common volume.
    const Reply sym = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 10, "join", "b1", "symmetric")})));
    REQUIRE(sym.header["outcome"] == "ok");
    CHECK(sym.header["steps"][2]["check"]["faces"] == 6);
    CHECK(bodyResult(sym, "b1")["volume"].get<double>() == doctest::Approx(60.0 * 40.0 * 15.0).epsilon(1e-9));
    CHECK(sym.header["steps"][2]["check"]["expectedVolume"].get<double>() == doctest::Approx(36000.0).epsilon(1e-9));

    // A new body from the bottom face, 4 mm into the material: b2 overlaps b1, b1 stays as it was.
    const Reply inward = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:start", -4, "newBody", "b2")}), Json::array({body("b2", "f3")})));
    REQUIRE(inward.header["outcome"] == "ok");
    REQUIRE(inward.header["bodies"].size() == 2);
    const Json& b2 = bodyResult(inward, "b2");
    CHECK(b2["volume"].get<double>() == doctest::Approx(60.0 * 40.0 * 4.0).epsilon(1e-9));
    CHECK(coordinate(b2, "min", "z") == doctest::Approx(0.0).scale(1.0));
    CHECK(coordinate(b2, "max", "z") == doctest::Approx(4.0).epsilon(1e-9));
    CHECK(names(b2["faces"]).count("f3:side:f2:start:l1") == 1);
    CHECK(bodyResult(inward, "b1")["volume"].get<double>() == doctest::Approx(24000.0).epsilon(1e-9));
    CHECK(inward.header["steps"][2]["check"]["faces"] == 6);
    CHECK(inward.header["steps"][2]["check"]["expectedFaces"] == 6);

    // Joined into the material it adds nothing: refused, the body keeps its last good state.
    const Reply nothing = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", -4)})));
    CHECK(nothing.header["outcome"] == "error");
    CHECK(nothing.header["steps"][2]["problem"]["code"] == "join_adds_nothing");
    CHECK(bodyResult(nothing, "b1")["featureId"] == "f2");
    CHECK(bodyResult(nothing, "b1")["volume"].get<double>() == doctest::Approx(24000.0).epsilon(1e-9));
}

TEST_CASE("join with a sketch profile: an overlapping cylinder is fused and checked against the common volume; a distant one is refused") {
    Client c;
    const double r = 5.0;
    const Json overlap = boxDocument(Json::array({sketchStep("f3", disc("1", 30, 20, r)), profileExtrude("f4", "f3", "c1", 25, "join", "b1")}));
    const Reply fused = c.sync(overlap);
    INFO(fused.header.dump().substr(0, 3000));
    REQUIRE(fused.header["outcome"] == "ok");
    REQUIRE(fused.header["bodies"].size() == 1);
    const Json& b = bodyResult(fused, "b1");
    // The cylinder runs from z = 0 to 25 and is inside the box up to z = 10: 15 mm of it are added.
    CHECK(b["volume"].get<double>() == doctest::Approx(24000.0 + std::numbers::pi * r * r * 15.0).epsilon(1e-6));
    CHECK(coordinate(b, "max", "z") == doctest::Approx(25.0).epsilon(1e-9));
    CHECK(fused.header["steps"][3]["check"]["solids"] == 1);
    // The top face of the box is left with a hole where the cylinder leaves it; it keeps its name.
    CHECK(names(b["faces"]).count("f2:end") == 1);
    CHECK(names(b["faces"]).count("f4:end") == 1);

    const Reply apart = c.sync(boxDocument(Json::array({sketchStep("f3", disc("1", 200, 200, r)), profileExtrude("f4", "f3", "c1", 25, "join", "b1")})));
    CHECK(apart.header["steps"][3]["problem"]["code"] == "join_disjoint");
    CHECK(apart.header["steps"][3]["problem"]["values"]["solids"] == 2);
    CHECK(bodyResult(apart, "b1")["featureId"] == "f2");
}

TEST_CASE("face extrusion: lost, non-planar and upstream faces are named problems, never a crash") {
    Client c;
    const Reply lost = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:side:l9", 5)})));
    CHECK(lost.header["outcome"] == "error");
    CHECK(lost.header["steps"][2]["problem"]["code"] == "reference_lost");
    CHECK(lost.header["steps"][2]["problem"]["refs"] == Json::array({"b1", "f2:side:l9"}));
    CHECK(lost.header["steps"][2]["problem"]["reference"] ==
          Json{{"step", "f3"}, {"field", "face"}, {"kind", "face"}, {"body", "b1"}, {"name", "f2:side:l9"}});
    CHECK(bodyResult(lost, "b1")["featureId"] == "f2");

    // The old top face is inside the body after the first join; extruding it again is refused by name.
    const Reply gone = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), faceExtrude("f4", "b1", "f2:end", 5)})));
    CHECK(gone.header["steps"][2]["state"] == "ok");
    CHECK(gone.header["steps"][3]["problem"]["code"] == "reference_lost");
    CHECK(bodyResult(gone, "b1")["featureId"] == "f3");

    // A face of a step that failed: the failed step is named as the cause.
    const Reply chain = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", -4), faceExtrude("f4", "b1", "f3:end", 5)})));
    CHECK(chain.header["steps"][2]["problem"]["code"] == "join_adds_nothing");
    CHECK(chain.header["steps"][3]["problem"]["code"] == "upstream_failed");
    CHECK(chain.header["steps"][3]["problem"]["refs"] == Json::array({"f3"}));

    // A cylinder face (the wall of a hole) is not planar.
    Json plate = rectangle();
    const Json hole = disc("1", 30, 20, 5);
    for (const char* list : {"points", "circles", "constraints"})
        for (const auto& e : hole[list]) plate[list].push_back(e);
    Json holeDoc = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:side:c1", 5)}), Json::array(), plate);
    holeDoc["timeline"][1]["profile"]["region"] = "l1,l2,l3,l4|c1";
    const Reply curved = c.sync(holeDoc);
    CHECK(curved.header["steps"][1]["state"] == "ok");
    CHECK(curved.header["steps"][2]["problem"]["code"] == "face_not_planar");

    // A body whose creating step failed: every step that needs it fails upstream.
    Json broken = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}));
    broken["timeline"][1]["distance"] = mm(0);
    const Reply up = c.sync(broken);
    CHECK(up.header["steps"][1]["problem"]["code"] == "extrude_zero_distance");
    CHECK(up.header["steps"][2]["problem"]["code"] == "upstream_failed");
    CHECK(up.header["steps"][2]["problem"]["refs"] == Json::array({"f2"}));
    CHECK(up.header["bodies"].empty());

    // A zero distance on a face is the same problem as on a profile.
    const Reply zero = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 0)})));
    CHECK(zero.header["steps"][2]["problem"]["code"] == "extrude_zero_distance");
}

TEST_CASE("extrusion: a distance below the kernel's precision is a zero distance, never a crash (hostile file)") {
    // From a crafted project file: the square of such a distance underflows to 0, and OCCT's prism then overflowed the
    // stack (the engine process died). Profile and face inputs, one side and symmetric, positive and negative.
    Client c;
    for (const double tiny : {1e-200, -1e-200, 5e-324, 1e-9}) {
        CAPTURE(tiny);
        Json fromProfile = boxDocument(Json::array());
        fromProfile["timeline"][1]["distance"] = mm(tiny);
        const Reply profile = c.sync(fromProfile);
        CHECK(profile.header["steps"][1]["problem"]["code"] == "extrude_zero_distance");
        CHECK(profile.header["bodies"].empty());

        fromProfile["timeline"][1]["extent"] = "symmetric";
        const Reply symmetric = c.sync(fromProfile);
        CHECK(symmetric.header["steps"][1]["problem"]["code"] == "extrude_zero_distance");

        const Reply face = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", tiny)})));
        CHECK(face.header["steps"][1]["state"] == "ok");
        CHECK(face.header["steps"][2]["problem"]["code"] == "extrude_zero_distance");
    }
    // The smallest length the kernel distinguishes still builds a body.
    Json thin = boxDocument(Json::array());
    thin["timeline"][1]["distance"] = mm(1e-6);
    CHECK(c.sync(thin).header["steps"][1]["state"] == "ok");
}

TEST_CASE("face extrusion: documents with no input, two inputs, or bodies from later steps are refused with the path") {
    Client c;
    const auto refused = [&](const Json& doc, const std::string& path) {
        const Reply r = c.sync(doc);
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find(path) != std::string::npos);
    };
    Json both = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}));
    both["timeline"][2]["profile"] = {{"sketch", "f1"}, {"region", "l1,l2,l3,l4"}};
    refused(both, "document.timeline[2] (f3) has both profile and face");

    Json neither = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}));
    neither["timeline"][2].erase("face");
    refused(neither, "document.timeline[2] (f3) has neither profile nor face");

    // Joining to a body that only a later step creates, and extruding a face of such a body.
    Json later = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5, "join", "b2"), faceExtrude("f4", "b1", "f2:start", 5, "newBody", "b2")}),
                             Json::array({body("b2", "f4")}));
    refused(later, "document.timeline[2].body (f3)");
    Json laterFace = boxDocument(Json::array({faceExtrude("f3", "b2", "f4:end", 5), faceExtrude("f4", "b1", "f2:start", 5, "newBody", "b2")}),
                                 Json::array({body("b2", "f4")}));
    refused(laterFace, "document.timeline[2].face.body (f3)");

    // A join never creates a body: a body listed as created by a join step is created by nothing.
    Json joinCreates = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5, "join", "b1")}), Json::array({body("b2", "f3")}));
    refused(joinCreates, "\"b2\" as created by \"f3\", but no extrusion in the timeline creates it");

    // "cut" and "intersect" are operations of the extrusion; only a value outside the enum is refused here.
    Json unknownOperation = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5, "bogus")}));
    refused(unknownOperation, "document.timeline[2]");
}

TEST_CASE("analyses read the joined body") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)})));
    REQUIRE(r.header["outcome"] == "ok");
    const Reply a = c.call(Json{{"type", "analysis.surfaceCurvature"}, {"body", "b1"}, {"faces", Json::array({"f3:end", "f2:end"})}, {"accuracy", "fine"}});
    REQUIRE(a.header["type"] == "surfaceCurvatureResult");
    CHECK(a.header["meshKey"] == r.header["bodies"][0]["meshKey"]);
    CHECK(a.header["faces"].size() == 1);
    CHECK(a.header["missingFaces"] == Json::array({"f2:end"}));
}

TEST_CASE("face planes: every planar face carries a point on it and its outward normal, a cylinder face none") {
    Client c;
    // A plate 60 x 40 x 10 with a hole of radius 5 around (30, 20): the top and bottom faces are rings whose area centre lies
    // in the hole, so their point must be moved onto the face.
    Json plate = rectangle();
    const Json hole = disc("1", 30, 20, 5);
    for (const char* list : {"points", "circles", "constraints"})
        for (const auto& e : hole[list]) plate[list].push_back(e);
    Json doc = boxDocument(Json::array(), Json::array(), plate);
    doc["timeline"][1]["profile"]["region"] = "l1,l2,l3,l4|c1";
    const Reply r = c.sync(doc);
    INFO(r.header.dump().substr(0, 3000));
    REQUIRE(r.header["outcome"] == "ok");
    const Json& b = bodyResult(r, "b1");
    struct Expect {
        const char* name;
        double nx, ny, nz;
        // The coordinate the face lies at along its normal axis.
        double at;
    };
    const Expect planar[] = {{"f2:start", 0, 0, -1, 0},  {"f2:end", 0, 0, 1, 10},    {"f2:side:l1", 0, -1, 0, 0},
                             {"f2:side:l2", 1, 0, 0, 60}, {"f2:side:l3", 0, 1, 0, 40}, {"f2:side:l4", -1, 0, 0, 0}};
    std::set<std::string> seen;
    for (const Json& f : b["faces"]) {
        const std::string name = f["name"].get<std::string>();
        INFO(name);
        if (f["surface"] != "plane") {
            CHECK(f["surface"] == "cylinder");
            CHECK_FALSE(f.contains("plane"));
            continue;
        }
        REQUIRE(f.contains("plane"));
        const Json& n = f["plane"]["normal"];
        const Json& p = f["plane"]["point"];
        const double px = p["x"].get<double>(), py = p["y"].get<double>(), pz = p["z"].get<double>();
        for (const Expect& e : planar) {
            if (name != e.name) continue;
            seen.insert(name);
            CHECK(n["x"].get<double>() == doctest::Approx(e.nx).epsilon(1e-12));
            CHECK(n["y"].get<double>() == doctest::Approx(e.ny).epsilon(1e-12));
            CHECK(n["z"].get<double>() == doctest::Approx(e.nz).epsilon(1e-12));
            const double along = e.nx != 0 ? px : e.ny != 0 ? py : pz;
            CHECK(along == doctest::Approx(e.at).epsilon(1e-5));
            // Inside the face's bounds.
            CHECK(px >= -1e-6);
            CHECK(px <= 60 + 1e-6);
            CHECK(py >= -1e-6);
            CHECK(py <= 40 + 1e-6);
            CHECK(pz >= -1e-6);
            CHECK(pz <= 10 + 1e-6);
        }
        if (name == "f2:start" || name == "f2:end") {
            // Not in the hole: at least the hole radius away from its axis.
            CHECK(std::hypot(px - 30.0, py - 20.0) > 5.0);
        }
        if (name == "f2:side:l1") {
            // A plain rectangle: the centre of its area.
            CHECK(px == doctest::Approx(30.0).epsilon(1e-9));
            CHECK(pz == doctest::Approx(5.0).epsilon(1e-9));
        }
    }
    CHECK(seen.size() == 6);

    // The normal of a face grown by a face extrusion points out of the joined body as well.
    const Reply joined = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)})));
    for (const Json& f : bodyResult(joined, "b1")["faces"]) {
        if (f["name"] != "f3:end") continue;
        CHECK(f["plane"]["normal"]["z"].get<double>() == doctest::Approx(1.0).epsilon(1e-12));
        CHECK(f["plane"]["point"]["z"].get<double>() == doctest::Approx(15.0).epsilon(1e-9));
    }
}

TEST_CASE("input plane: a face extrusion reports the plane of the face it started from, also when the join consumed it") {
    Client c;
    Json doc = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), faceExtrude("f4", "b1", "f2:side:l2", -3, "newBody", "b2")}),
                           Json::array({body("b2", "f4")}));
    const Reply ok = c.sync(doc);
    INFO(ok.header.dump().substr(0, 3000));
    REQUIRE(ok.header["outcome"] == "ok");
    const Json& joined = ok.header["steps"][2];
    // The top face of the box is gone after the join (f3:end is the new top), but the step names where it was.
    for (const Json& f : bodyResult(ok, "b1")["faces"]) CHECK(f["name"] != "f2:end");
    REQUIRE(joined.contains("inputPlane"));
    CHECK(joined["inputPlane"]["normal"] == Json{{"x", 0.0}, {"y", 0.0}, {"z", 1.0}});
    CHECK(joined["inputPlane"]["point"]["x"].get<double>() == doctest::Approx(30.0).epsilon(1e-9));
    CHECK(joined["inputPlane"]["point"]["y"].get<double>() == doctest::Approx(20.0).epsilon(1e-9));
    CHECK(joined["inputPlane"]["point"]["z"].get<double>() == doctest::Approx(10.0).epsilon(1e-9));
    // A side face of the joined body, extruded inward into a new body: its plane as b1 had it after f3 (merged side, 15 mm high).
    const Json& side = ok.header["steps"][3];
    REQUIRE(side.contains("inputPlane"));
    CHECK(side["inputPlane"]["normal"]["x"].get<double>() == doctest::Approx(1.0).epsilon(1e-12));
    CHECK(side["inputPlane"]["point"]["x"].get<double>() == doctest::Approx(60.0).epsilon(1e-9));
    CHECK(side["inputPlane"]["point"]["z"].get<double>() == doctest::Approx(7.5).epsilon(1e-9));
    // Sketch inputs carry none.
    CHECK_FALSE(ok.header["steps"][1].contains("inputPlane"));

    // Unchanged by the step's own values, cached or not.
    Json longer = doc;
    longer["timeline"][2]["distance"] = mm(8);
    const Reply again = c.sync(longer);
    CHECK(again.header["steps"][2]["inputPlane"] == joined["inputPlane"]);
    const Reply cached = c.sync(longer);
    CHECK(cached.header["steps"][2]["cached"] == true);
    CHECK(cached.header["steps"][2]["inputPlane"] == joined["inputPlane"]);

    // Present when the join itself fails; absent when the face is not found.
    const Reply nothing = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", -4)})));
    CHECK(nothing.header["steps"][2]["problem"]["code"] == "join_adds_nothing");
    CHECK(nothing.header["steps"][2]["inputPlane"]["normal"]["z"].get<double>() == doctest::Approx(1.0).epsilon(1e-12));
    const Reply lost = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:side:l9", 5)})));
    CHECK(lost.header["steps"][2]["problem"]["code"] == "reference_lost");
    CHECK_FALSE(lost.header["steps"][2].contains("inputPlane"));
}
