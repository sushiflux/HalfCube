// Sketches on a planar body face, through model.sync and sketch.solve exactly as a client sends them: the frame rule
// (shared table with the app), the face found by its persistent name at every rebuild, the face's edges as projected
// fixed geometry that own geometry binds to with ordinary constraints, regions bounded by projected edges, joining a
// region to the face's body, and every failure a named problem or a refused message, never a guess.
#include "core/engine.hpp"
#include "generated/protocol.hpp"
#include "model/profiles.hpp"
#include "model/sketch_plane.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <fstream>
#include <map>
#include <numbers>
#include <set>
#include <sstream>
#include <string>
#include <string_view>
#include <utility>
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
    Reply sync(const Json& document) {
        return call(Json{{"type", "model.sync"}, {"revision", ++revision_}, {"document", document}, {"purpose", "commit"}});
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
Json vec3(double x, double y, double z) { return Json{{"x", x}, {"y", y}, {"z", z}}; }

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

// A circle of radius r around a fixed centre (cx, cy) in sketch coordinates.
Json disc(double cx, double cy, double r) {
    return Json{{"points", Json::array({point("q1", cx, cy)})},
                {"lines", Json::array()},
                {"circles", Json::array({{{"id", "c1"}, {"center", "q1"}, {"radius", r}, {"construction", false}}})},
                {"constraints", Json::array({constraint("k10", "fix", {"q1"}), dimension("d10", "radius", {"c1"}, mm(r))})}};
}

Json emptySketch() {
    return Json{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
}

Json originSketch(const std::string& id, const Json& sketch, const std::string& plane = "xy") {
    return Json{{"id", id}, {"type", "sketch"}, {"name", id}, {"component", "root"}, {"visible", true},
                {"plane", {{"kind", "originPlane"}, {"plane", plane}}}, {"sketch", sketch}};
}

Json facePlane(const std::string& body, const std::string& face, const Json& up) {
    return Json{{"kind", "bodyFace"}, {"face", {{"body", body}, {"face", face}}}, {"up", up}};
}

Json faceSketch(const std::string& id, const std::string& face, const Json& sketch, const Json& up = vec3(0, 1, 0), const std::string& body = "b1") {
    return Json{{"id", id}, {"type", "sketch"}, {"name", id}, {"component", "root"}, {"visible", true}, {"plane", facePlane(body, face, up)}, {"sketch", sketch}};
}

Json profileExtrude(const std::string& id, const std::string& sketch, const std::string& region, double distance, const std::string& operation,
                    const std::string& body) {
    return Json{{"id", id}, {"type", "extrude"}, {"name", id}, {"component", "root"}, {"profile", {{"sketch", sketch}, {"region", region}}},
                {"extent", "oneSide"}, {"distance", mm(distance)}, {"operation", operation}, {"body", body}};
}

Json faceExtrude(const std::string& id, const std::string& face, double distance) {
    return Json{{"id", id}, {"type", "extrude"}, {"name", id}, {"component", "root"}, {"face", {{"body", "b1"}, {"face", face}}},
                {"extent", "oneSide"}, {"distance", mm(distance)}, {"operation", "join"}, {"body", "b1"}};
}

Json body(const std::string& id, const std::string& createdBy) { return Json{{"id", id}, {"name", id}, {"createdBy", createdBy}, {"visible", true}}; }

// A box width x 40 x height (sketch f1, new body b1 from f2), then the given steps; extra bodies after b1.
Json boxDocument(const Json& steps, const Json& extraBodies = Json::array(), double height = 10.0, const Json& sketch = rectangle()) {
    Json bodies = Json::array({body("b1", "f2")});
    for (const auto& b : extraBodies) bodies.push_back(b);
    Json timeline = Json::array({originSketch("f1", sketch), profileExtrude("f2", "f1", "l1,l2,l3,l4", height, "newBody", "b1")});
    for (const auto& s : steps) timeline.push_back(s);
    return Json{{"format", 1},
                {"documentId", "doc-face-sketch"},
                {"settings", {{"lengthUnit", "mm"}}},
                {"nextId", 100},
                {"parameters", Json::array()},
                {"components", Json::array({{{"id", "root"}, {"name", "Teil"}, {"bodies", bodies}}})},
                {"timeline", timeline}};
}

const Json& stepOf(const Reply& r, std::string_view id) {
    for (const Json& s : r.header["steps"])
        if (s["featureId"] == std::string(id)) return s;
    FAIL("no step " << id);
    return r.header;
}

const Json& bodyResult(const Reply& r, std::string_view id) {
    for (const Json& b : r.header["bodies"])
        if (b["bodyId"] == std::string(id)) return b;
    FAIL("no body " << id);
    return r.header;
}

std::set<std::string> names(const Json& list) {
    std::set<std::string> s;
    for (const auto& e : list) s.insert(e["name"].get<std::string>());
    return s;
}

// The projected point at (x, y) in sketch coordinates, or an empty string.
std::string projectedAt(const Json& projected, double x, double y) {
    for (const Json& p : projected["points"])
        if (std::abs(p["x"].get<double>() - x) < 1e-9 && std::abs(p["y"].get<double>() - y) < 1e-9) return p["id"].get<std::string>();
    return {};
}

std::string projectedLineThrough(const Json& projected, const std::string& a, const std::string& b) {
    for (const Json& l : projected["lines"])
        if ((l["p1"] == a && l["p2"] == b) || (l["p1"] == b && l["p2"] == a)) return l["id"].get<std::string>();
    return {};
}

model::Vec3d v3(const Json& j) { return {j["x"].get<double>(), j["y"].get<double>(), j["z"].get<double>()}; }

void checkVec(model::Vec3d a, const Json& expected, double tol, const std::string& what) {
    INFO(what);
    CHECK(std::abs(a.x - expected["x"].get<double>()) <= tol);
    CHECK(std::abs(a.y - expected["y"].get<double>()) <= tol);
    CHECK(std::abs(a.z - expected["z"].get<double>()) <= tol);
}

void checkFrame(const Json& frame, model::Vec3d origin, model::Vec3d u, model::Vec3d v, model::Vec3d n) {
    const double tol = 1e-9;
    for (const auto& [name, want] : {std::pair{"origin", origin}, std::pair{"u", u}, std::pair{"v", v}, std::pair{"normal", n}}) {
        INFO(name);
        CHECK(std::abs(frame[name]["x"].get<double>() - want.x) < tol);
        CHECK(std::abs(frame[name]["y"].get<double>() - want.y) < tol);
        CHECK(std::abs(frame[name]["z"].get<double>() - want.z) < tol);
    }
}

Json readFixture(const std::string& file) {
    std::ifstream in(std::string(HC_ENGINE_FIXTURES_DIR) + "/" + file, std::ios::binary);
    REQUIRE(in.good());
    std::stringstream ss;
    ss << in.rdbuf();
    return Json::parse(ss.str());
}

constexpr double kPi = std::numbers::pi;

} // namespace

TEST_CASE("face sketch frame: the shared table of the default up direction and the frame rule") {
    const Json table = readFixture("face-sketch-frames.json");
    const double tol = table["tolerance"].get<double>();
    REQUIRE(table["defaultUp"].size() >= 5);
    REQUIRE(table["frames"].size() >= 8);
    for (const Json& c : table["defaultUp"]) {
        INFO(c["name"].get<std::string>());
        checkVec(model::defaultSketchUp(v3(c["normal"])), c["up"], tol, "up");
    }
    for (const Json& c : table["frames"]) {
        INFO(c["name"].get<std::string>());
        bool turned = false;
        const model::Frame f = model::faceSketchFrame(v3(c["point"]), v3(c["normal"]), v3(c["up"]), turned);
        CHECK(turned == c["turned"].get<bool>());
        checkVec(f.origin, c["frame"]["origin"], tol, "origin");
        checkVec(f.u, c["frame"]["u"], tol, "u");
        checkVec(f.v, c["frame"]["v"], tol, "v");
        checkVec(f.normal, c["frame"]["normal"], tol, "normal");
    }
}

TEST_CASE("face sketch: a circle on the top face of the box joined into the box (frame, volume, names)") {
    Client client;
    const Json doc = boxDocument(Json::array({faceSketch("f3", "f2:end", disc(20, 20, 5)), profileExtrude("f4", "f3", "c1", 5, "join", "b1")}));
    const Reply r = client.sync(doc);
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(r.header["outcome"] == "ok");
    // The origin plane sketch has its frame too.
    checkFrame(stepOf(r, "f1")["frame"], {0, 0, 0}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1});
    CHECK_FALSE(stepOf(r, "f1").contains("projected"));
    const Json& s = stepOf(r, "f3");
    CHECK(s["state"] == "ok");
    checkFrame(s["frame"], {0, 0, 10}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1});
    REQUIRE(r.header["bodies"].size() == 1);
    const Json& b = bodyResult(r, "b1");
    CHECK(b["featureId"] == "f4");
    CHECK(b["volume"].get<double>() == doctest::Approx(60.0 * 40.0 * 10.0 + kPi * 25.0 * 5.0).epsilon(1e-6));
    CHECK(b["bbox"]["max"]["z"].get<double>() == doctest::Approx(15.0));
    const auto faces = names(b["faces"]);
    CHECK(faces.count("f4:side:c1") == 1);
    CHECK(faces.count("f4:end") == 1);
    CHECK(faces.count("f2:end") == 1);  // the top face with the boss on it keeps its name
    CHECK(stepOf(r, "f4")["check"]["solids"] == 1);
}

TEST_CASE("face sketch: the face's edges come as projected fixed geometry with ids from the edge and vertex names") {
    Client client;
    const Reply r = client.sync(boxDocument(Json::array({faceSketch("f3", "f2:end", emptySketch())})));
    const Json& s = stepOf(r, "f3");
    CHECK(s["state"] == "ok");
    REQUIRE(s.contains("projected"));
    const Json& p = s["projected"];
    CHECK(p["lines"].size() == 4);
    CHECK(p["points"].size() == 4);
    CHECK(p["circles"].empty());
    CHECK(p["arcs"].empty());
    std::vector<std::string> ids;
    for (const Json& l : p["lines"]) {
        const std::string id = l["id"].get<std::string>();
        CHECK(id.starts_with("@edge:f2:end:"));
        // The face's own edges come from no projection (ProjectedOrigin absent).
        CHECK_FALSE(l.contains("projection"));
        CHECK_FALSE(l.contains("source"));
        ids.push_back(id);
    }
    CHECK(std::is_sorted(ids.begin(), ids.end()));
    // The corners lie where the box's top face is, in the frame of the face (here like the plane xy).
    const std::string a = projectedAt(p, 0, 0), b = projectedAt(p, 60, 0), c = projectedAt(p, 60, 40), d = projectedAt(p, 0, 40);
    for (const std::string& id : {a, b, c, d}) CHECK(id.starts_with("@vertex:"));
    CHECK_FALSE(projectedLineThrough(p, a, b).empty());
    CHECK_FALSE(projectedLineThrough(p, b, c).empty());
    CHECK_FALSE(projectedLineThrough(p, c, d).empty());
    CHECK_FALSE(projectedLineThrough(p, d, a).empty());
    CHECK(projectedLineThrough(p, a, c).empty());

    // A circular face: one projected circle with its centre.
    Json discDoc = boxDocument(Json::array({faceSketch("f3", "f2:end", emptySketch())}), Json::array(), 10.0, disc(0, 0, 15));
    discDoc["timeline"][1]["profile"]["region"] = "c1";
    const Reply rd = client.sync(discDoc);
    const Json& pd = stepOf(rd, "f3")["projected"];
    REQUIRE(pd["circles"].size() == 1);
    CHECK(pd["circles"][0]["id"] == "@edge:f2:end:c1");
    CHECK(pd["circles"][0]["center"] == "@center:f2:end:c1");
    CHECK(pd["circles"][0]["radius"].get<double>() == doctest::Approx(15.0));
    REQUIRE(pd["points"].size() == 1);
    CHECK(std::abs(pd["points"][0]["x"].get<double>()) < 1e-9);
    CHECK(std::abs(pd["points"][0]["y"].get<double>()) < 1e-9);
}


TEST_CASE("face sketch: a face notched by a cylinder brings a projected arc, counter-clockwise from start to end") {
    // A cylinder r 10 around the corner (60, 40), 20 high, joined to the box: the top face loses a quarter disc and its
    // outline gets an arc from (50, 40) to (60, 30) around (60, 40).
    Client client;
    const Json doc = boxDocument(Json::array({originSketch("f3", disc(60, 40, 10)), profileExtrude("f4", "f3", "c1", 20, "join", "b1"),
                                              faceSketch("f5", "f2:end", emptySketch())}));
    const Reply r = client.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    const Json& p = stepOf(r, "f5")["projected"];
    CHECK(p["lines"].size() == 4);
    CHECK(p["circles"].empty());
    REQUIRE(p["arcs"].size() == 1);
    const Json& arc = p["arcs"][0];
    CHECK(arc["radius"].get<double>() == doctest::Approx(10.0));
    CHECK(arc["start"] == projectedAt(p, 50, 40));
    CHECK(arc["end"] == projectedAt(p, 60, 30));
    CHECK(arc["center"] == projectedAt(p, 60, 40));
    CHECK(arc["center"].get<std::string>().starts_with("@center:"));
    // The arc bounds the face's region like its lines: the face minus the quarter disc joins as a plate on top.
    std::string region;
    {
        std::vector<std::string> ids{arc["id"].get<std::string>()};
        for (const Json& l : p["lines"]) ids.push_back(l["id"].get<std::string>());
        model::sortKeyIds(ids);
        for (const auto& id : ids) region += (region.empty() ? "" : ",") + id;
    }
    Json plate = doc;
    plate["timeline"].push_back(profileExtrude("f6", "f5", region, 5, "join", "b1"));
    const Reply joined = client.sync(plate);
    CHECK(joined.header["outcome"] == "ok");
    CHECK(bodyResult(joined, "b1")["volume"].get<double>() ==
          doctest::Approx(bodyResult(r, "b1")["volume"].get<double>() + (60.0 * 40.0 - kPi * 100.0 / 4.0) * 5.0).epsilon(1e-6));
    // Its end points are references like any point; a constraint on the arc itself is left out (the solver has no arcs of
    // the face), like one on an edge the face does not have.
    Json sketch = emptySketch();
    sketch["points"].push_back(point("q7", 40, 35));
    sketch["constraints"].push_back(constraint("k71", "coincident", {"q7", arc["start"].get<std::string>()}));
    Json bound = doc;
    bound["timeline"][4]["sketch"] = sketch;
    const Reply rb = client.sync(bound);
    CHECK(stepOf(rb, "f5")["state"] == "ok");
    sketch["constraints"].push_back(constraint("k72", "pointOnCurve", {"q7", arc["id"].get<std::string>()}));
    bound["timeline"][4]["sketch"] = sketch;
    const Reply onArc = client.sync(bound);
    REQUIRE(onArc.header["type"] == "modelResult");
    CHECK(stepOf(onArc, "f5")["state"] == "warning");
    CHECK(stepOf(onArc, "f5")["problem"]["code"] == "projected_lost");
    CHECK(stepOf(onArc, "f5")["problem"]["refs"] == Json::array({"k72", arc["id"]}));
}

TEST_CASE("face sketch: the sketch follows its face when an earlier step changes the box height") {
    Client client;
    const Json steps = Json::array({faceSketch("f3", "f2:end", disc(20, 20, 5)), profileExtrude("f4", "f3", "c1", 5, "join", "b1")});
    client.sync(boxDocument(steps));
    const Reply r = client.sync(boxDocument(steps, Json::array(), 20.0));
    CHECK(r.header["outcome"] == "ok");
    const Json& s = stepOf(r, "f3");
    CHECK_FALSE(s["cached"].get<bool>());
    checkFrame(s["frame"], {0, 0, 20}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1});
    const Json& b = bodyResult(r, "b1");
    CHECK(b["bbox"]["max"]["z"].get<double>() == doctest::Approx(25.0));
    CHECK(b["volume"].get<double>() == doctest::Approx(60.0 * 40.0 * 20.0 + kPi * 25.0 * 5.0).epsilon(1e-6));
}

TEST_CASE("face sketch: a change that leaves the face as it was comes from the cache with the same mesh key") {
    Client client;
    const Json steps = Json::array({faceSketch("f3", "f2:end", disc(20, 20, 5)), profileExtrude("f4", "f3", "c1", 5, "newBody", "b2")});
    const Reply first = client.sync(boxDocument(steps, Json::array({body("b2", "f4")})));
    REQUIRE(first.header["outcome"] == "ok");
    CHECK(first.header["bodies"].size() == 2);
    const std::string key = bodyResult(first, "b2")["meshKey"].get<std::string>();
    // A construction line in the box sketch: the box is built again, its top face and edges stay the same.
    Json boxSketch = rectangle();
    boxSketch["points"].push_back(point("p9", 10, 10));
    boxSketch["points"].push_back(point("p10", 20, 30));
    boxSketch["lines"].push_back(Json{{"id", "l9"}, {"p1", "p9"}, {"p2", "p10"}, {"construction", true}});
    const Reply second = client.sync(boxDocument(steps, Json::array({body("b2", "f4")}), 10.0, boxSketch));
    CHECK_FALSE(stepOf(second, "f2")["cached"].get<bool>());
    CHECK(stepOf(second, "f3")["cached"].get<bool>());
    CHECK(stepOf(second, "f4")["cached"].get<bool>());
    CHECK(bodyResult(second, "b2")["meshKey"] == key);
}

TEST_CASE("face sketch: a lost face, a consumed face, a curved face and a failed body are named problems") {
    Client client;
    SUBCASE("a face name the body never had") {
        const Reply r = client.sync(boxDocument(Json::array({faceSketch("f3", "f2:side:l9", disc(20, 20, 5)),
                                                             profileExtrude("f4", "f3", "c1", 5, "join", "b1")})));
        const Json& s = stepOf(r, "f3");
        CHECK(s["state"] == "error");
        CHECK(s["problem"]["code"] == "reference_lost");
        CHECK(s["problem"]["refs"] == Json::array({"b1", "f2:side:l9"}));
        CHECK(s["problem"]["reference"] == Json{{"step", "f3"}, {"field", "plane.face"}, {"kind", "face"}, {"body", "b1"}, {"name", "f2:side:l9"}});
        CHECK_FALSE(s.contains("frame"));
        CHECK_FALSE(s.contains("projected"));
        CHECK(stepOf(r, "f4")["problem"]["code"] == "upstream_failed");
        CHECK(stepOf(r, "f4")["problem"]["refs"] == Json::array({"f3"}));
        CHECK(bodyResult(r, "b1")["featureId"] == "f2");
    }
    SUBCASE("the top face consumed by an earlier face extrusion") {
        const Reply r = client.sync(boxDocument(Json::array({faceExtrude("f3", "f2:end", 5), faceSketch("f4", "f2:end", disc(20, 20, 5))})));
        CHECK(stepOf(r, "f3")["state"] == "ok");
        CHECK(stepOf(r, "f4")["problem"]["code"] == "reference_lost");
        // The new top face carries the sketch instead, 5 mm higher.
        const Reply ok = client.sync(boxDocument(Json::array({faceExtrude("f3", "f2:end", 5), faceSketch("f4", "f3:end", disc(20, 20, 5))})));
        CHECK(stepOf(ok, "f4")["state"] == "ok");
        checkFrame(stepOf(ok, "f4")["frame"], {0, 0, 15}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1});
    }
    SUBCASE("the side of a cylinder is not planar") {
        Json doc = boxDocument(Json::array({faceSketch("f3", "f2:side:c1", emptySketch())}), Json::array(), 10.0, disc(0, 0, 15));
        doc["timeline"][1]["profile"]["region"] = "c1";
        const Reply r = client.sync(doc);
        CHECK(stepOf(r, "f3")["problem"]["code"] == "face_not_planar");
        CHECK(stepOf(r, "f3")["problem"]["refs"] == Json::array({"b1", "f2:side:c1"}));
    }
    SUBCASE("the body's step failed") {
        Json sketch = rectangle();
        sketch["constraints"].push_back(dimension("d9", "distance", {"l1"}, mm(70)));  // contradicts d1
        const Reply r = client.sync(boxDocument(Json::array({faceSketch("f3", "f2:end", disc(20, 20, 5))}), Json::array(), 10.0, sketch));
        CHECK(stepOf(r, "f2")["state"] == "error");
        CHECK(stepOf(r, "f3")["problem"]["code"] == "upstream_failed");
        CHECK(stepOf(r, "f3")["problem"]["refs"] == Json::array({"f2"}));
    }
    SUBCASE("a face made by a step that failed") {
        Json far = faceExtrude("f3", "f2:end", 5);
        far["face"]["face"] = "f2:side:l9";  // fails: reference_lost
        const Reply r = client.sync(boxDocument(Json::array({far, faceSketch("f4", "f3:end", emptySketch())})));
        CHECK(stepOf(r, "f3")["state"] == "error");
        CHECK(stepOf(r, "f4")["problem"]["code"] == "upstream_failed");
        CHECK(stepOf(r, "f4")["problem"]["refs"] == Json::array({"f3"}));
    }
}

TEST_CASE("face sketch: a stored up direction along the face normal chooses the axes again with a warning") {
    Client client;
    const Reply r = client.sync(boxDocument(Json::array({faceSketch("f3", "f2:end", disc(20, 20, 5), vec3(0, 0, 1))})));
    const Json& s = stepOf(r, "f3");
    CHECK(s["state"] == "warning");
    CHECK(s["problem"]["code"] == "sketch_plane_turned");
    CHECK(s["problem"]["refs"] == Json::array({"b1", "f2:end"}));
    checkFrame(s["frame"], {0, 0, 10}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1});
    CHECK(r.header["outcome"] == "warning");
}

TEST_CASE("face sketch: the document is refused when the face's body is not there before the sketch or up is no direction") {
    Client client;
    const auto refused = [&](const Json& doc, const std::string& path) {
        const Reply r = client.sync(doc);
        REQUIRE(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find(path) != std::string::npos);
    };
    // The sketch comes before the step that creates its body.
    Json early = boxDocument(Json::array());
    early["timeline"].insert(early["timeline"].begin(), faceSketch("f0", "f2:end", emptySketch()));
    refused(early, "document.timeline[0].plane.face.body");
    refused(boxDocument(Json::array({faceSketch("f3", "f2:end", emptySketch(), vec3(0, 1, 0), "b7")})), "document.timeline[2].plane.face.body");
    refused(boxDocument(Json::array({faceSketch("f3", "f2:end", emptySketch(), vec3(0, 0, 0))})), "document.timeline[2].plane.up");
    refused(boxDocument(Json::array({faceSketch("f3", "", emptySketch())})), "document.timeline[2].plane.face.face");
    // Own lines use own points; projected points are bound with a constraint.
    Json sketch = emptySketch();
    sketch["points"].push_back(point("q1", 1, 1));
    sketch["lines"].push_back(line("l9", "q1", "@vertex:f2:end:p1"));
    refused(boxDocument(Json::array({faceSketch("f3", "f2:end", sketch)})), "document.timeline[2].sketch.lines[0]");
}

TEST_CASE("face sketch: a region of the face sketch makes a new body or joins the face's body") {
    Client client;
    const Json sketch = faceSketch("f3", "f2:end", disc(20, 20, 5));
    const Reply separate = client.sync(boxDocument(Json::array({sketch, profileExtrude("f4", "f3", "c1", 5, "newBody", "b2")}), Json::array({body("b2", "f4")})));
    CHECK(separate.header["outcome"] == "ok");
    CHECK(separate.header["bodies"].size() == 2);
    CHECK(bodyResult(separate, "b2")["volume"].get<double>() == doctest::Approx(kPi * 25.0 * 5.0).epsilon(1e-6));
    const Reply joined = client.sync(boxDocument(Json::array({sketch, profileExtrude("f4", "f3", "c1", 5, "join", "b1")})));
    CHECK(joined.header["bodies"].size() == 1);
    // A negative distance pushes into the box: nothing is added.
    const Reply inside = client.sync(boxDocument(Json::array({sketch, profileExtrude("f4", "f3", "c1", -5, "join", "b1")})));
    CHECK(stepOf(inside, "f4")["problem"]["code"] == "join_adds_nothing");
}

TEST_CASE("face sketch: projected edges bound regions, and a ring between face outline and circle joins as a wall") {
    Client client;
    const Reply r = client.sync(boxDocument(Json::array({faceSketch("f3", "f2:end", disc(20, 20, 5))})));
    const Json& p = stepOf(r, "f3")["projected"];
    std::vector<std::string> outline;
    for (const Json& l : p["lines"]) outline.push_back(l["id"].get<std::string>());
    std::sort(outline.begin(), outline.end());
    std::string ring;
    for (const auto& id : outline) ring += (ring.empty() ? "" : ",") + id;
    ring += "|c1";

    // The regions as sketch.solve reports them with the frame and projected geometry of the sync.
    const Reply solved = client.call(Json{{"type", "sketch.solve"}, {"sketch", disc(20, 20, 5)}, {"plane", facePlane("b1", "f2:end", vec3(0, 1, 0))},
                                          {"frame", stepOf(r, "f3")["frame"]}, {"projected", p}, {"profiles", true}});
    REQUIRE(solved.header["type"] == "sketchSolveResult");
    CHECK(solved.header["status"] == "solved");
    std::set<std::string> keys;
    for (const Json& region : solved.header["profiles"]) keys.insert(region["key"].get<std::string>());
    CHECK(keys == std::set<std::string>{"c1", ring});
    // Projected geometry is fixed: not listed among the solved points and element states, but the ring is determined.
    CHECK(solved.header["points"].size() == 1);
    for (const auto& [id, state] : solved.header["entities"].items()) CHECK_FALSE(id.starts_with("@"));
    for (const Json& region : solved.header["profiles"]) CHECK(region["determined"].get<bool>());

    const Reply wall = client.sync(boxDocument(Json::array({faceSketch("f3", "f2:end", disc(20, 20, 5)), profileExtrude("f4", "f3", ring, 5, "join", "b1")})));
    REQUIRE(wall.header["outcome"] == "ok");
    const Json& b = bodyResult(wall, "b1");
    CHECK(b["volume"].get<double>() == doctest::Approx(60.0 * 40.0 * 15.0 - kPi * 25.0 * 5.0).epsilon(1e-6));
    CHECK(b["bbox"]["max"]["z"].get<double>() == doctest::Approx(15.0));
    CHECK(stepOf(wall, "f4")["check"]["solids"] == 1);
}

TEST_CASE("face sketch: own geometry bound to a projected corner follows the face when the box gets wider") {
    // q1 coincident with the corner (width, 40) of the top face, q2 fixed: the line between them follows the corner.
    const auto document = [](double width) {
        Json sketch = emptySketch();
        sketch["points"] = Json::array({point("q1", 55, 35), point("q2", 10, 10)});
        sketch["lines"] = Json::array({line("l20", "q2", "q1")});
        sketch["constraints"] = Json::array({constraint("k20", "fix", {"q2"})});
        return boxDocument(Json::array({faceSketch("f3", "f2:end", sketch)}), Json::array(), 10.0, rectangle(width));
    };
    Client client;
    const Reply r60 = client.sync(document(60));
    const std::string corner = projectedAt(stepOf(r60, "f3")["projected"], 60, 40);
    REQUIRE_FALSE(corner.empty());
    Json bound = document(80);
    bound["timeline"][2]["sketch"]["constraints"].push_back(constraint("k21", "coincident", {"q1", corner}));
    const Reply r80 = client.sync(bound);
    const Json& s = stepOf(r80, "f3");
    CHECK(s["state"] == "ok");
    CHECK(projectedAt(s["projected"], 80, 40) == corner);  // the same vertex name, moved

    // The sketch as the editor solves it, with the projected geometry of the last sync.
    const Reply solved = client.call(Json{{"type", "sketch.solve"}, {"sketch", bound["timeline"][2]["sketch"]}, {"plane", bound["timeline"][2]["plane"]},
                                          {"frame", s["frame"]}, {"projected", s["projected"]}});
    REQUIRE(solved.header["status"] == "solved");
    for (const Json& p : solved.header["points"]) {
        if (p["id"] != "q1") continue;
        CHECK(p["x"].get<double>() == doctest::Approx(80.0));
        CHECK(p["y"].get<double>() == doctest::Approx(40.0));
    }
    CHECK(solved.header["entities"]["q1"] == "full");
    CHECK(solved.header["dof"] == 0);
}

TEST_CASE("face sketch: a constraint on an edge the face no longer has is left out and named, nothing is guessed") {
    Client client;
    Json sketch = disc(20, 20, 5);
    sketch["points"].push_back(point("q5", 5, 5));
    sketch["constraints"].push_back(constraint("k30", "pointOnCurve", {"q5", "@edge:f2:end:l99"}));
    const Json doc = boxDocument(Json::array({faceSketch("f3", "f2:end", sketch)}));
    const Reply r = client.sync(doc);
    const Json& s = stepOf(r, "f3");
    CHECK(s["state"] == "warning");
    CHECK(s["problem"]["code"] == "projected_lost");
    CHECK(s["problem"]["refs"] == Json::array({"k30", "@edge:f2:end:l99"}));
    // sketch.solve says the same and marks the constraint.
    const Reply solved = client.call(Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", doc["timeline"][2]["plane"]}, {"frame", s["frame"]},
                                          {"projected", s["projected"]}});
    CHECK(solved.header["status"] == "solved");
    CHECK(solved.header["problem"]["code"] == "projected_lost");
    CHECK(solved.header["constraints"]["k30"] == "lost");
    // On an origin plane there is no projected geometry at all.
    Json origin = doc;
    origin["timeline"][2] = originSketch("f3", sketch);
    CHECK(stepOf(client.sync(origin), "f3")["problem"]["code"] == "projected_lost");
}

TEST_CASE("face sketch: a contradiction with projected geometry is an ordinary named conflict") {
    Client client;
    const Reply r = client.sync(boxDocument(Json::array({faceSketch("f3", "f2:end", emptySketch())})));
    const Json& s = stepOf(r, "f3");
    const Json& p = s["projected"];
    const std::string a = projectedAt(p, 0, 0), b = projectedAt(p, 60, 0);
    Json sketch = emptySketch();
    sketch["points"] = Json::array({point("q1", 1, 1)});
    sketch["constraints"] = Json::array({constraint("k1", "coincident", {"q1", a}), constraint("k2", "coincident", {"q1", b})});
    const Reply solved = client.call(Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", facePlane("b1", "f2:end", vec3(0, 1, 0))},
                                          {"frame", s["frame"]}, {"projected", p}});
    CHECK(solved.header["status"] == "conflicting");
    CHECK(solved.header["problem"]["code"] == "sketch_conflicting");
    CHECK_FALSE(solved.header["conflicting"].empty());
    // A driving dimension between two projected points has nothing to solve and is refused; as a reference dimension it
    // only measures, after solving.
    Json fixedOnly = emptySketch();
    fixedOnly["constraints"] = Json::array({dimension("d81", "distance", {a, b}, mm(60))});
    const auto solveFixed = [&](const Json& sk) {
        return client.call(Json{{"type", "sketch.solve"}, {"sketch", sk}, {"plane", facePlane("b1", "f2:end", vec3(0, 1, 0))}, {"frame", s["frame"]}, {"projected", p}});
    };
    const Reply refused = solveFixed(fixedOnly);
    CHECK(refused.header["type"] == "error");
    CHECK(refused.header["code"] == "bad_document");
    CHECK(refused.header["message"].get<std::string>().find("reference dimension") != std::string::npos);
    fixedOnly["constraints"][0]["driving"] = false;
    fixedOnly["constraints"].push_back(dimension("d82", "distance", {projectedLineThrough(p, b, projectedAt(p, 60, 40))}, mm(1)));
    fixedOnly["constraints"][1]["driving"] = false;
    const Reply measured = solveFixed(fixedOnly);
    REQUIRE(measured.header["type"] == "sketchSolveResult");
    CHECK(measured.header["status"] == "solved");
    CHECK(measured.header["reference"]["d81"].get<double>() == doctest::Approx(60.0).epsilon(1e-12));
    CHECK(measured.header["reference"]["d82"].get<double>() == doctest::Approx(40.0).epsilon(1e-12));
    // The same in the document: the sketch step is ok.
    Json withReference = boxDocument(Json::array({faceSketch("f3", "f2:end", fixedOnly)}));
    CHECK(stepOf(client.sync(withReference), "f3")["state"] == "ok");
}

TEST_CASE("face sketch: sketch.solve needs the frame for a body face and refuses it for an origin plane") {
    Client client;
    const Json plane = facePlane("b1", "f2:end", vec3(0, 1, 0));
    const Json frame = Json{{"origin", vec3(0, 0, 10)}, {"u", vec3(1, 0, 0)}, {"v", vec3(0, 1, 0)}, {"normal", vec3(0, 0, 1)}};
    const auto solve = [&](Json extra) {
        Json msg{{"type", "sketch.solve"}, {"sketch", disc(20, 20, 5)}, {"plane", plane}};
        for (auto it = extra.begin(); it != extra.end(); ++it) msg[it.key()] = it.value();
        return client.call(msg).header;
    };
    const Json ok = solve(Json{{"frame", frame}});
    REQUIRE(ok["type"] == "sketchSolveResult");
    CHECK(ok["frame"] == frame);
    const auto badMessage = [&](const Json& reply, const std::string& field) {
        CHECK(reply["type"] == "error");
        CHECK(reply["code"] == "bad_message");
        CHECK(reply["message"].get<std::string>().find(field) != std::string::npos);
    };
    badMessage(solve(Json::object()), "frame");
    Json longU = frame;
    longU["u"] = vec3(2, 0, 0);
    badMessage(solve(Json{{"frame", longU}}), "frame.u");
    Json slanted = frame;
    slanted["v"] = vec3(std::sqrt(0.5), std::sqrt(0.5), 0);
    badMessage(solve(Json{{"frame", slanted}}), "frame");
    Json leftHanded = frame;
    leftHanded["normal"] = vec3(0, 0, -1);
    badMessage(solve(Json{{"frame", leftHanded}}), "normal = u x v");
    Json badProjected{{"points", Json::array({point("p1", 0, 0)})}, {"lines", Json::array()}, {"circles", Json::array()}, {"arcs", Json::array()}};
    badMessage(solve(Json{{"frame", frame}, {"projected", badProjected}}), "projected.points[0].id");
    badProjected["points"] = Json::array({point("@vertex:a", 0, 0)});
    badProjected["lines"] = Json::array({Json{{"id", "@edge:x"}, {"p1", "@vertex:a"}, {"p2", "@vertex:b"}}});
    badMessage(solve(Json{{"frame", frame}, {"projected", badProjected}}), "projected.lines[0].p2");
    // Dragging a projected point is no request.
    Json projected{{"points", Json::array({point("@vertex:a", 0, 0)})}, {"lines", Json::array()}, {"circles", Json::array()}, {"arcs", Json::array()}};
    badMessage(solve(Json{{"frame", frame}, {"projected", projected}, {"drag", {{"points", Json::array({point("@vertex:a", 5, 5)})}}}}), "drag.points[0].id");

    const Json origin{{"kind", "originPlane"}, {"plane", "xy"}};
    const Reply withFrame = client.call(Json{{"type", "sketch.solve"}, {"sketch", disc(20, 20, 5)}, {"plane", origin}, {"frame", frame}});
    badMessage(withFrame.header, "frame");
    // A sketch on any plane can have projected geometry (SketchFeature.projections): it is
    // checked like that of a face, and a bad one is still refused.
    const Reply withProjected = client.call(Json{{"type", "sketch.solve"}, {"sketch", disc(20, 20, 5)}, {"plane", origin}, {"projected", projected}});
    CHECK(withProjected.header["type"] == "sketchSolveResult");
    badMessage(client.call(Json{{"type", "sketch.solve"}, {"sketch", disc(20, 20, 5)}, {"plane", origin}, {"projected", badProjected}}).header, "projected.lines[0].p2");
}

TEST_CASE("face sketch: a constraint on a projected edge that is now of another kind is left out and named, the document is not refused") {
    // Own line n1 tied to the bottom edge of the top face; then the base sketch draws a circle with the id l1 instead of the
    // rectangle, so the edge f2:end:l1 of the top face is a circle.
    Json sketch = emptySketch();
    sketch["points"] = Json::array({point("q1", 5, 5), point("q2", 15, 5), point("q3", 0, 0)});
    sketch["lines"] = Json::array({line("n1", "q1", "q2")});
    sketch["constraints"] = Json::array({constraint("k81", "equal", {"n1", "@edge:f2:end:l1"}), constraint("k82", "parallel", {"n1", "@edge:f2:end:l1"}),
                                          constraint("k83", "pointOnCurve", {"q3", "@edge:f2:end:l1"})});
    Client client;
    const Json doc = boxDocument(Json::array({faceSketch("f3", "f2:end", sketch)}));
    {
        const Reply first = client.sync(doc);
        INFO(first.header.dump().substr(0, 1500));
        CHECK(stepOf(first, "f3")["state"] == "ok");
    }

    Json round = doc;
    round["timeline"][0]["sketch"] = Json{{"points", Json::array({point("p1", 30, 20)})},
                                          {"lines", Json::array()},
                                          {"circles", Json::array({{{"id", "l1"}, {"center", "p1"}, {"radius", 15.0}, {"construction", false}}})},
                                          {"constraints", Json::array({constraint("k1", "fix", {"p1"})})}};
    round["timeline"][1]["profile"]["region"] = "l1";
    const Reply r = client.sync(round);
    REQUIRE(r.header["type"] == "modelResult");
    const Json& s = stepOf(r, "f3");
    REQUIRE(s["projected"]["circles"].size() == 1);
    CHECK(s["projected"]["circles"][0]["id"] == "@edge:f2:end:l1");
    CHECK(s["state"] == "warning");
    CHECK(s["problem"]["code"] == "projected_lost");
    // equal and parallel need a line; pointOnCurve takes the circle as well and stays.
    CHECK(s["problem"]["refs"] == Json::array({"k81", "k82", "@edge:f2:end:l1"}));
    const Reply solved = client.call(Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", round["timeline"][2]["plane"]}, {"frame", s["frame"]},
                                          {"projected", s["projected"]}});
    REQUIRE(solved.header["type"] == "sketchSolveResult");
    CHECK(solved.header["constraints"]["k81"] == "lost");
    CHECK(solved.header["constraints"]["k82"] == "lost");
    CHECK(solved.header["constraints"]["k83"] != "lost");
    // A wrong kind on own geometry is still a wrong document.
    Json own = sketch;
    own["circles"] = Json::array({{{"id", "c9"}, {"center", "q3"}, {"radius", 2.0}, {"construction", false}}});
    own["constraints"] = Json::array({constraint("k84", "equal", {"n1", "c9"})});
    Json ownDoc = doc;
    ownDoc["timeline"][2]["sketch"] = own;
    const Reply refused = client.sync(ownDoc);
    CHECK(refused.header["type"] == "error");
    CHECK(refused.header["code"] == "bad_document");
}

namespace {

Json solveOn(Client& client, const Json& sketch, const Json& plane, const Json* step = nullptr) {
    Json msg{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", plane}, {"profiles", true}};
    if (step) {
        msg["frame"] = (*step)["frame"];
        msg["projected"] = (*step)["projected"];
    }
    return client.call(msg).header;
}

// Region key -> area of a sketch.solve answer.
std::map<std::string, double> regionAreas(const Json& reply) {
    std::map<std::string, double> out;
    for (const Json& region : reply["profiles"]) out[region["key"].get<std::string>()] = region["area"].get<double>();
    return out;
}

std::string otherKey(const std::map<std::string, double>& areas, const std::string& known) {
    for (const auto& [key, area] : areas)
        if (key != known) return key;
    return {};
}

// Joins each region of the face sketch f3 on its own as a plate 5 mm high and checks the volume it adds.
void joinEach(Client& client, const Json& doc, const std::map<std::string, double>& areas) {
    for (const auto& [key, area] : areas) {
        INFO(key);
        Json joined = doc;
        joined["timeline"].push_back(profileExtrude("f4", "f3", key, 5, "join", "b1"));
        const Reply j = client.sync(joined);
        INFO(stepOf(j, "f4").dump().substr(0, 1500));
        CHECK(j.header["outcome"] == "ok");
        CHECK(stepOf(j, "f4")["state"] == "ok");
        CHECK(bodyResult(j, "b1")["volume"].get<double>() == doctest::Approx(60.0 * 40.0 * 10.0 + area * 5.0).epsilon(1e-6));
    }
}

} // namespace

TEST_CASE("face sketch regions: a rectangle in a corner of the face is a region of its own, the rest of the face another; both join") {
    Client client;
    const Reply base = client.sync(boxDocument(Json::array({faceSketch("f3", "f2:end", emptySketch())})));
    const Json& p = stepOf(base, "f3")["projected"];
    const std::string corner = projectedAt(p, 0, 0);
    const std::string bottom = projectedLineThrough(p, corner, projectedAt(p, 60, 0));
    const std::string left = projectedLineThrough(p, corner, projectedAt(p, 0, 40));
    REQUIRE_FALSE(bottom.empty());
    REQUIRE_FALSE(left.empty());
    Json sketch = emptySketch();
    sketch["points"] = Json::array({point("q1", 0, 0), point("q2", 20, 0), point("q3", 20, 10), point("q4", 0, 10)});
    sketch["lines"] = Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")});
    sketch["constraints"] = Json::array({constraint("k91", "coincident", {"q1", corner}), constraint("k92", "pointOnCurve", {"q2", bottom}),
                                          constraint("k93", "pointOnCurve", {"q4", left})});
    const Json doc = boxDocument(Json::array({faceSketch("f3", "f2:end", sketch)}));
    const Reply r = client.sync(doc);
    REQUIRE(stepOf(r, "f3")["state"] == "ok");
    const auto areas = regionAreas(solveOn(client, sketch, doc["timeline"][2]["plane"], &stepOf(r, "f3")));
    REQUIRE(areas.size() == 2);
    REQUIRE(areas.count("m1,m2,m3,m4"));
    CHECK(areas.at("m1,m2,m3,m4") == doctest::Approx(200.0).epsilon(1e-9));
    const std::string rest = otherKey(areas, "m1,m2,m3,m4");
    INFO(rest);
    CHECK(areas.at(rest) == doctest::Approx(2200.0).epsilon(1e-9));
    // The rest: the pieces of the two projected edges beyond the rectangle (the own lines m1 and m4 stand for the parts
    // they lie on), the two other edges whole, and m2, m3.
    CHECK(rest.find(bottom + "[") != std::string::npos);
    CHECK(rest.find(left + "[") != std::string::npos);
    CHECK(rest.find("m2") != std::string::npos);
    CHECK(rest.find("m3") != std::string::npos);
    CHECK(rest.find("m1") == std::string::npos);
    CHECK(rest.find("m4") == std::string::npos);
    joinEach(client, doc, areas);
}

TEST_CASE("face sketch regions: a line across the face splits it into two regions, both join") {
    Client client;
    const Reply base = client.sync(boxDocument(Json::array({faceSketch("f3", "f2:end", emptySketch())})));
    const Json& p = stepOf(base, "f3")["projected"];
    const std::string bottom = projectedLineThrough(p, projectedAt(p, 0, 0), projectedAt(p, 60, 0));
    const std::string top = projectedLineThrough(p, projectedAt(p, 60, 40), projectedAt(p, 0, 40));
    Json sketch = emptySketch();
    sketch["points"] = Json::array({point("q1", 20, 0), point("q2", 20, 40)});
    sketch["lines"] = Json::array({line("n1", "q1", "q2")});
    sketch["constraints"] = Json::array({constraint("k94", "pointOnCurve", {"q1", bottom}), constraint("k95", "pointOnCurve", {"q2", top}),
                                          constraint("k96", "vertical", {"n1"})});
    const Json doc = boxDocument(Json::array({faceSketch("f3", "f2:end", sketch)}));
    const Reply r = client.sync(doc);
    REQUIRE(stepOf(r, "f3")["state"] == "ok");
    const auto areas = regionAreas(solveOn(client, sketch, doc["timeline"][2]["plane"], &stepOf(r, "f3")));
    REQUIRE(areas.size() == 2);
    std::vector<double> sizes;
    for (const auto& [key, area] : areas) {
        CHECK(key.find("n1") != std::string::npos);
        sizes.push_back(area);
    }
    std::sort(sizes.begin(), sizes.end());
    CHECK(sizes[0] == doctest::Approx(800.0).epsilon(1e-9));
    CHECK(sizes[1] == doctest::Approx(1600.0).epsilon(1e-9));
    joinEach(client, doc, areas);
}

TEST_CASE("face sketch regions: a circle touching an edge of the face is a region, the rest of the face another") {
    Client client;
    const Reply base = client.sync(boxDocument(Json::array({faceSketch("f3", "f2:end", emptySketch())})));
    const Json& p = stepOf(base, "f3")["projected"];
    const std::string bottom = projectedLineThrough(p, projectedAt(p, 0, 0), projectedAt(p, 60, 0));
    const Json doc = boxDocument(Json::array({faceSketch("f3", "f2:end", disc(20, 5, 5))}));
    const Reply r = client.sync(doc);
    REQUIRE(stepOf(r, "f3")["state"] == "ok");
    const auto areas = regionAreas(solveOn(client, disc(20, 5, 5), doc["timeline"][2]["plane"], &stepOf(r, "f3")));
    REQUIRE(areas.size() == 2);
    // The circle is cut where it touches the edge: one piece all around, from that point back to it.
    const std::string touch = bottom + "*c1";
    const std::string inner = "c1[" + touch + "~" + touch + "]";
    REQUIRE(areas.count(inner));
    CHECK(areas.at(inner) == doctest::Approx(kPi * 25.0).epsilon(1e-9));
    const std::string rest = otherKey(areas, inner);
    INFO(rest);
    CHECK(areas.at(rest) == doctest::Approx(2400.0 - kPi * 25.0).epsilon(1e-9));
    CHECK(rest.find(inner) != std::string::npos);
    CHECK(rest.find(bottom + "[") != std::string::npos);
    joinEach(client, doc, areas);
}

TEST_CASE("regions: two crossing rectangles on an origin plane give three regions with names from the crossing curves") {
    Json sketch = emptySketch();
    sketch["points"] = Json::array({point("p1", 0, 0), point("p2", 40, 0), point("p3", 40, 30), point("p4", 0, 30), point("r1", 20, 10),
                                    point("r2", 60, 10), point("r3", 60, 50), point("r4", 20, 50)});
    sketch["lines"] = Json::array({line("l1", "p1", "p2"), line("l2", "p2", "p3"), line("l3", "p3", "p4"), line("l4", "p4", "p1"), line("m1", "r1", "r2"),
                                   line("m2", "r2", "r3"), line("m3", "r3", "r4"), line("m4", "r4", "r1")});
    Client client;
    const Json xy{{"kind", "originPlane"}, {"plane", "xy"}};
    const Json reply = solveOn(client, sketch, xy);
    CHECK_FALSE(reply.contains("problem"));
    const auto areas = regionAreas(reply);
    const std::string overlap = "l2[l2*m1~p3],l3[p3~l3*m4],m1[r1~l2*m1],m4[l3*m4~r1]";
    REQUIRE(areas.size() == 3);
    REQUIRE(areas.count(overlap));
    CHECK(areas.at(overlap) == doctest::Approx(400.0).epsilon(1e-9));
    for (const auto& [key, area] : areas)
        if (key != overlap) CHECK((area == doctest::Approx(800.0).epsilon(1e-9) || area == doctest::Approx(1200.0).epsilon(1e-9)));
    // The same keys a second time, and the overlap extrudes with side faces named after the pieces.
    CHECK(regionAreas(solveOn(client, sketch, xy)) == areas);
    Json doc = boxDocument(Json::array(), Json::array(), 10.0, sketch);
    doc["timeline"][1]["profile"]["region"] = overlap;
    const Reply r = client.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(bodyResult(r, "b1")["volume"].get<double>() == doctest::Approx(4000.0).epsilon(1e-9));
    CHECK(stepOf(r, "f2")["check"]["faces"] == 6);
}

TEST_CASE("regions: a line through a circle cuts it into two halves, numbered along the line") {
    Json sketch = emptySketch();
    sketch["points"] = Json::array({point("q0", 0, 0), point("a1", -20, 0), point("a2", 20, 0)});
    sketch["lines"] = Json::array({line("l1", "a1", "a2")});
    sketch["circles"] = Json::array({{{"id", "c1"}, {"center", "q0"}, {"radius", 10.0}, {"construction", false}}});
    Client client;
    const auto areas = regionAreas(solveOn(client, sketch, Json{{"kind", "originPlane"}, {"plane", "xy"}}));
    // #1 is the crossing nearer the start of l1 (x = -10), #2 the other; the circle runs counter-clockwise from #2 over the top.
    const std::string upper = "c1[c1*l1#2~c1*l1#1],l1[c1*l1#1~c1*l1#2]";
    const std::string lower = "c1[c1*l1#1~c1*l1#2],l1[c1*l1#1~c1*l1#2]";
    REQUIRE(areas.size() == 2);
    REQUIRE(areas.count(upper));
    REQUIRE(areas.count(lower));
    CHECK(areas.at(upper) == doctest::Approx(50.0 * kPi).epsilon(1e-9));
    CHECK(areas.at(lower) == doctest::Approx(50.0 * kPi).epsilon(1e-9));
    Json doc = boxDocument(Json::array(), Json::array(), 10.0, sketch);
    doc["timeline"][1]["profile"]["region"] = upper;
    const Reply r = client.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(bodyResult(r, "b1")["volume"].get<double>() == doctest::Approx(500.0 * kPi).epsilon(1e-6));
    CHECK(stepOf(r, "f2")["check"]["faces"] == 4);
}

TEST_CASE("regions: 10000 lines, apart, in crossing chains and as a crossing grid") {
    using Clock = std::chrono::steady_clock;
    const auto square = [](sketch::Sketch& s, const std::string& name, double x, double y, double size) {
        const double xs[] = {x, x + size, x + size, x};
        const double ys[] = {y, y, y + size, y + size};
        for (std::size_t k = 0; k < 4; ++k) s.points.push_back({name + "p" + std::to_string(k), xs[k], ys[k], false});
        for (std::size_t k = 0; k < 4; ++k)
            s.lines.push_back({name + "l" + std::to_string(k), name + "p" + std::to_string(k), name + "p" + std::to_string((k + 1) % 4), false, false});
    };
    const auto timed = [](const sketch::Sketch& s, const char* what) {
        const auto t0 = Clock::now();
        const model::ProfileResult result = model::findRegions(s);
        const double ms = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
        MESSAGE(std::string(what) << ": " << s.lines.size() << " lines, " << result.regions.size() << " regions, " << ms << " ms");
        return std::pair{result.regions.size(), ms};
    };
    sketch::Sketch apart;  // 2500 squares 10 x 10 in a 50 x 50 grid, 20 apart
    for (int i = 0; i < 2500; ++i) square(apart, "a" + std::to_string(i) + "_", 20.0 * (i % 50), 20.0 * (i / 50), 10.0);
    const auto [apartRegions, apartMs] = timed(apart, "apart");
    CHECK(apartRegions == 2500);
    sketch::Sketch chains;  // 50 rows of 50 squares, each overlapping the next one by 3 mm
    for (int i = 0; i < 2500; ++i) square(chains, "c" + std::to_string(i) + "_", 7.0 * (i % 50), 20.0 * (i / 50), 10.0);
    const auto [chainRegions, chainMs] = timed(chains, "crossing chains");
    CHECK(chainRegions == 50 * 99);
    sketch::Sketch grid;  // 100 horizontal and 100 vertical lines: 10000 crossings
    for (int i = 0; i < 100; ++i) {
        const std::string n = std::to_string(i);
        grid.points.push_back({"h" + n + "a", -1.0, i * 1.0, false});
        grid.points.push_back({"h" + n + "b", 100.0, i * 1.0, false});
        grid.points.push_back({"v" + n + "a", i * 1.0, -1.0, false});
        grid.points.push_back({"v" + n + "b", i * 1.0, 100.0, false});
        grid.lines.push_back({"h" + n, "h" + n + "a", "h" + n + "b", false, false});
        grid.lines.push_back({"v" + n, "v" + n + "a", "v" + n + "b", false, false});
    }
    const auto [gridRegions, gridMs] = timed(grid, "crossing grid");
    CHECK(gridRegions == 99 * 99);
    CHECK(apartMs < 10000.0);
    CHECK(chainMs < 10000.0);
    CHECK(gridMs < 10000.0);

    // Through sketch.solve, at the document limit of 10000 points, lines and circles: 1250 squares in crossing chains (25 rows
    // of 50), with the fill triangles and outlines of every region.
    Json chained = emptySketch();
    for (int i = 0; i < 1250; ++i) {
        const std::string n = "s" + std::to_string(i) + "_";
        const double x = 7.0 * (i % 50), y = 20.0 * (i / 50);
        const double xs[] = {x, x + 10, x + 10, x};
        const double ys[] = {y, y, y + 10, y + 10};
        for (std::size_t k = 0; k < 4; ++k) chained["points"].push_back(point(n + "p" + std::to_string(k), xs[k], ys[k]));
        for (std::size_t k = 0; k < 4; ++k) chained["lines"].push_back(line(n + "l" + std::to_string(k), n + "p" + std::to_string(k), n + "p" + std::to_string((k + 1) % 4)));
    }
    Client client;
    const Json solved = solveOn(client, chained, Json{{"kind", "originPlane"}, {"plane", "xy"}});
    REQUIRE(solved["type"] == "sketchSolveResult");
    CHECK(solved["profiles"].size() == 25 * 99);
    MESSAGE("sketch.solve, 1250 squares in crossing chains: " << solved["profiles"].size() << " regions, profilesMs " << solved["profilesMs"].get<double>()
                                                                 << " ms, timeMs " << solved["timeMs"].get<double>() << " ms");
}

TEST_CASE("regions: an extrusion of a document from before the split keeps its region around two crossing curves") {
    // The frame l1..l4 with a circle and a line crossing it inside. The earlier rule left both out, so the frame was the region
    // "l1,l2,l3,l4" without holes; now the circle and the line cut each other and make holes in the frame.
    Json sketch = rectangle();
    sketch["points"].push_back(point("q8", 30, 20));
    sketch["points"].push_back(point("q9", 20, 20));
    sketch["points"].push_back(point("q10", 40, 20));
    sketch["circles"].push_back({{"id", "c8"}, {"center", "q8"}, {"radius", 5.0}, {"construction", false}});
    sketch["lines"].push_back(line("n8", "q9", "q10"));
    Client client;
    const auto areas = regionAreas(solveOn(client, sketch, Json{{"kind", "originPlane"}, {"plane", "xy"}}));
    CHECK_FALSE(areas.count("l1,l2,l3,l4"));
    CHECK(areas.size() == 3);  // the frame with the two halves of the disc as holes, and the two halves
    const Reply r = client.sync(boxDocument(Json::array(), Json::array(), 10.0, sketch));
    INFO(r.header.dump().substr(0, 1500));
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(bodyResult(r, "b1")["volume"].get<double>() == doctest::Approx(24000.0).epsilon(1e-9));
}

namespace {

// A triangle reaching 490 m from the origin in x and y (within the model extent), with the line l1 from (490 m, -490 m) to
// (-490 m, 490 m): its side face f2:side:l1 has the normal (1, 1, 0) / sqrt(2) and passes through the origin, so the frame
// origin is the model origin and the corners lie 692.96 m from it along u.
Json farTriangle() {
    return Json{{"points", Json::array({point("p1", 490000, -490000), point("p2", -490000, 490000), point("p3", -490000, -490000)})},
                {"lines", Json::array({line("l1", "p1", "p2"), line("l2", "p2", "p3"), line("l3", "p3", "p1")})},
                {"circles", Json::array()},
                {"constraints", Json::array()}};
}

Json farTriangleDocument(const Json& steps) {
    Json doc = boxDocument(steps, Json::array(), 10.0, farTriangle());
    doc["timeline"][1]["profile"]["region"] = "l1,l2,l3";
    return doc;
}

std::size_t projectedCount(const Json& projected) {
    return projected["points"].size() + projected["lines"].size() + projected["circles"].size() + projected["arcs"].size();
}

} // namespace

TEST_CASE("face sketch limits: projected geometry beyond 500 m in sketch coordinates is solved; own geometry tied there fails only its step") {
    Client client;
    const Json plane = facePlane("b1", "f2:side:l1", vec3(0, 0, 1));
    const Reply r = client.sync(farTriangleDocument(Json::array({faceSketch("f3", "f2:side:l1", disc(0, 5, 2), vec3(0, 0, 1)),
                                                                 profileExtrude("f4", "f3", "c1", 5, "join", "b1")})));
    INFO(r.header.dump().substr(0, 1500));
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(r.header["outcome"] == "ok");
    const Json& sketch = stepOf(r, "f3");
    CHECK(sketch["state"] == "ok");
    std::string far;
    for (const Json& p : sketch["projected"]["points"])
        if (p["x"].get<double>() < -static_cast<double>(protocol::kMaxModelExtentMm)) far = p["id"].get<std::string>();
    REQUIRE_FALSE(far.empty());
    CHECK(stepOf(r, "f4")["state"] == "ok");

    // sketch.solve takes the same projected geometry back.
    const Json solved = solveOn(client, disc(0, 5, 2), plane, &sketch);
    CHECK(solved["type"] == "sketchSolveResult");
    CHECK(solved["status"] == "solved");

    // Own geometry stays within the extent: a point tied to the far corner cannot be solved there. Only this sketch step fails
    // (and the extrusion of its region); the rest of the document is built.
    Json tied = disc(0, 5, 2);
    tied["points"].push_back(point("q2", 0, 0));
    tied["constraints"].push_back(constraint("k20", "coincident", {"q2", far}));
    const Reply t = client.sync(farTriangleDocument(Json::array({faceSketch("f3", "f2:side:l1", tied, vec3(0, 0, 1)),
                                                                 profileExtrude("f4", "f3", "c1", 5, "join", "b1")})));
    INFO(t.header.dump().substr(0, 1500));
    REQUIRE(t.header["type"] == "modelResult");
    CHECK(stepOf(t, "f2")["state"] == "ok");
    CHECK(stepOf(t, "f3")["state"] == "error");
    CHECK(stepOf(t, "f3")["problem"]["code"] == "extent_exceeded");
    CHECK(stepOf(t, "f4")["problem"]["code"] == "upstream_failed");
    CHECK(bodyResult(t, "b1")["volume"].get<double>() > 0.0);
}

TEST_CASE("face sketch limits: own and projected elements are counted apart, each against its own limit") {
    Client client;
    // A polygon of 4000 lines: its end face brings 4000 projected lines and 4000 vertices, the sketch on it has 2001 own points.
    constexpr std::size_t kSides = 4000;
    Json polygon = emptySketch();
    for (std::size_t i = 0; i < kSides; ++i) {
        const double a = 2.0 * kPi * static_cast<double>(i) / static_cast<double>(kSides);
        polygon["points"].push_back(point("p" + std::to_string(i), 1000.0 * std::cos(a), 1000.0 * std::sin(a)));
    }
    for (std::size_t i = 0; i < kSides; ++i)
        polygon["lines"].push_back(line("l" + std::to_string(i), "p" + std::to_string(i), "p" + std::to_string((i + 1) % kSides)));
    const Json regions = solveOn(client, polygon, Json{{"kind", "originPlane"}, {"plane", "xy"}});
    REQUIRE(regions["profiles"].size() == 1);
    Json points = emptySketch();
    for (std::size_t i = 0; i < 2001; ++i)
        points["points"].push_back(point("q" + std::to_string(i), static_cast<double>(i % 40) * 10.0, static_cast<double>(i / 40) * 10.0));
    Json doc = boxDocument(Json::array({faceSketch("f3", "f2:end", points)}), Json::array(), 10.0, polygon);
    doc["timeline"][1]["profile"]["region"] = regions["profiles"][0]["key"];
    const Reply r = client.sync(doc);
    INFO(r.header.dump().substr(0, 800));
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(r.header["outcome"] == "ok");
    const Json& sketch = stepOf(r, "f3");
    CHECK(sketch["state"] == "ok");
    CHECK(projectedCount(sketch["projected"]) == 2 * kSides);

    // sketch.solve counts them apart as well: 10000 own points with the 8000 projected elements pass.
    Json full = emptySketch();
    for (std::size_t i = 0; i < protocol::kMaxSketchGeometry; ++i) full["points"].push_back(point("q" + std::to_string(i), static_cast<double>(i), 0.0));
    const Reply solved = client.call(Json{{"type", "sketch.solve"}, {"sketch", full}, {"plane", doc["timeline"][2]["plane"]}, {"frame", sketch["frame"]},
                                          {"projected", sketch["projected"]}, {"diagnose", false}});
    CHECK(solved.header["type"] == "sketchSolveResult");
}

TEST_CASE("face sketch limits: more projected elements than maxProjectedGeometry fail the sketch step with a named problem") {
    const auto points = [](std::size_t n) {
        protocol::ProjectedGeometry p;
        for (std::size_t i = 0; i < n; ++i) {
            protocol::ProjectedPoint pt;
            pt.id = "@vertex:v" + std::to_string(i);
            pt.x = static_cast<double>(i);
            pt.y = 0.0;
            p.points.push_back(pt);
        }
        return p;
    };
    CHECK_FALSE(model::projectedLimitProblem(points(protocol::kMaxProjectedGeometry), "f3", "b1", "f2:end"));
    const auto many = model::projectedLimitProblem(points(protocol::kMaxProjectedGeometry + 1), "f3", "b1", "f2:end");
    REQUIRE(many);
    CHECK(many->code == "projected_too_many");
    CHECK(many->refs == std::vector<std::string>{"b1", "f2:end"});
    CHECK(many->values->at("count") == 10001.0);
    CHECK(many->values->at("allowed") == 10000.0);
    // Within maxProjectedReachMm nothing is wrong (a face within the model extent stays inside it); beyond it, never expected,
    // the step fails with extent_exceeded.
    protocol::ProjectedGeometry far = points(1);
    far.points[0].x = static_cast<double>(protocol::kMaxProjectedReachMm);
    CHECK_FALSE(model::projectedLimitProblem(far, "f3", "b1", "f2:end"));
    far.points[0].x = static_cast<double>(protocol::kMaxProjectedReachMm) + 1.0;
    const auto beyond = model::projectedLimitProblem(far, "f3", "b1", "f2:end");
    REQUIRE(beyond);
    CHECK(beyond->code == "extent_exceeded");

    // sketch.solve refuses more than maxProjectedGeometry with their own limit name.
    Client client;
    const Json plane = facePlane("b1", "f2:end", vec3(0, 1, 0));
    const Json frame = Json{{"origin", vec3(0, 0, 10)}, {"u", vec3(1, 0, 0)}, {"v", vec3(0, 1, 0)}, {"normal", vec3(0, 0, 1)}};
    const Json projected = protocol::toJsonValue(points(protocol::kMaxProjectedGeometry + 1));
    const Reply refused = client.call(Json{{"type", "sketch.solve"}, {"sketch", disc(20, 20, 5)}, {"plane", plane}, {"frame", frame}, {"projected", projected}});
    REQUIRE(refused.header["type"] == "error");
    CHECK(refused.header["code"] == "limit_exceeded");
    CHECK(refused.header["limit"]["what"] == "projectedGeometry");
    CHECK(refused.header["limit"]["actual"].get<double>() == 10001.0);
}

TEST_CASE("face sketch regions: the region rule from before the split never applies to a sketch on a body face") {
    // A square inside the top face, extruded as region n1..n4. A circle with a line through it, drawn inside the square later,
    // splits the square's region: its key no longer exists. Documents of the earlier rule had no face sketches, so the key is
    // not looked up by that rule (which left the crossing circle and line out and kept a solid square).
    Json square = emptySketch();
    square["points"] = Json::array({point("m1", 10, 10), point("m2", 30, 10), point("m3", 30, 30), point("m4", 10, 30)});
    square["lines"] = Json::array({line("n1", "m1", "m2"), line("n2", "m2", "m3"), line("n3", "m3", "m4"), line("n4", "m4", "m1")});
    Client client;
    const Reply plain =
        client.sync(boxDocument(Json::array({faceSketch("f3", "f2:end", square), profileExtrude("f4", "f3", "n1,n2,n3,n4", 5, "join", "b1")})));
    INFO(plain.header.dump().substr(0, 1500));
    REQUIRE(stepOf(plain, "f4")["state"] == "ok");

    Json crossed = square;
    crossed["points"].push_back(point("q8", 20, 20));
    crossed["points"].push_back(point("q9", 15, 20));
    crossed["points"].push_back(point("q10", 25, 20));
    crossed["circles"].push_back({{"id", "c8"}, {"center", "q8"}, {"radius", 4.0}, {"construction", false}});
    crossed["lines"].push_back(line("n8", "q9", "q10"));
    const Reply r =
        client.sync(boxDocument(Json::array({faceSketch("f3", "f2:end", crossed), profileExtrude("f4", "f3", "n1,n2,n3,n4", 5, "join", "b1")})));
    INFO(r.header.dump().substr(0, 1500));
    CHECK(stepOf(r, "f4")["state"] == "error");
    CHECK(stepOf(r, "f4")["problem"]["code"] == "profile_not_found");
}
