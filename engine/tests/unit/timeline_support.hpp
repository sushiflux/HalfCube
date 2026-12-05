// Documents and a client for the tests of the rebuild (registry, timeline states, combining, naming): messages exactly
// as a client sends them, through the engine core or straight to a model::Model with its own step kinds.
#pragma once

#include "core/engine.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"

#include <doctest/doctest.h>

#include <cstdint>
#include <set>
#include <string>
#include <string_view>
#include <vector>

namespace hc::testing {

inline Json mm(double v) { return Json{{"value", v}, {"unit", "mm"}}; }
inline Json point(const std::string& id, double x, double y) { return Json{{"id", id}, {"x", x}, {"y", y}}; }
inline Json line(const std::string& id, const std::string& a, const std::string& b) {
    return Json{{"id", id}, {"p1", a}, {"p2", b}, {"construction", false}};
}
inline Json constraint(const std::string& id, const std::string& kind, std::vector<std::string> refs) { return Json{{"id", id}, {"kind", kind}, {"refs", refs}}; }
inline Json dimension(const std::string& id, const std::string& kind, std::vector<std::string> refs, Json value) {
    return Json{{"id", id}, {"kind", kind}, {"refs", refs}, {"value", value}, {"driving", true}, {"label", {{"x", 0.0}, {"y", 0.0}}}};
}

// A fully determined rectangle width x height with its corner p1 at the origin (l1 bottom, l2 right, l3 top, l4 left).
inline Json rectangle(double width = 60.0, double height = 40.0) {
    return Json{{"points", Json::array({point("p1", 0, 0), point("p2", width, 0), point("p3", width, height), point("p4", 0, height)})},
                {"lines", Json::array({line("l1", "p1", "p2"), line("l2", "p2", "p3"), line("l3", "p3", "p4"), line("l4", "p4", "p1")})},
                {"circles", Json::array()},
                {"constraints", Json::array({constraint("k1", "horizontal", {"l1"}), constraint("k2", "horizontal", {"l3"}),
                                             constraint("k3", "vertical", {"l2"}), constraint("k4", "vertical", {"l4"}),
                                             dimension("d1", "distance", {"l1"}, mm(width)), dimension("d2", "distance", {"l2"}, mm(height)),
                                             constraint("k5", "coincident", {"p1", "@origin"})})}};
}

// A circle of radius r around a fixed centre (cx, cy), ids with the given suffix.
inline Json disc(const std::string& s, double cx, double cy, double r) {
    return Json{{"points", Json::array({point("pc" + s, cx, cy)})},
                {"lines", Json::array()},
                {"circles", Json::array({{{"id", "c" + s}, {"center", "pc" + s}, {"radius", r}, {"construction", false}}})},
                {"constraints", Json::array({constraint("kc" + s, "fix", {"pc" + s}), dimension("dc" + s, "radius", {"c" + s}, mm(r))})}};
}

inline Json sketchStep(const std::string& id, const Json& sketch, const std::string& plane = "xy") {
    return Json{{"id", id}, {"type", "sketch"}, {"name", id}, {"component", "root"}, {"visible", true},
                {"plane", {{"kind", "originPlane"}, {"plane", plane}}}, {"sketch", sketch}};
}

inline Json faceSketchStep(const std::string& id, const std::string& body, const std::string& face, const Json& sketch) {
    return Json{{"id", id},
                {"type", "sketch"},
                {"name", id},
                {"component", "root"},
                {"visible", true},
                {"plane", {{"kind", "bodyFace"}, {"face", {{"body", body}, {"face", face}}}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}}},
                {"sketch", sketch}};
}

inline Json profileExtrude(const std::string& id, const std::string& sketch, const std::string& region, double distance, const std::string& operation,
                           const std::string& body) {
    return Json{{"id", id}, {"type", "extrude"}, {"name", id}, {"component", "root"}, {"profile", {{"sketch", sketch}, {"region", region}}},
                {"extent", "oneSide"}, {"distance", mm(distance)}, {"operation", operation}, {"body", body}};
}

inline Json faceExtrude(const std::string& id, const std::string& faceBody, const std::string& face, double distance, const std::string& operation = "join",
                        const std::string& body = "b1") {
    return Json{{"id", id}, {"type", "extrude"}, {"name", id}, {"component", "root"}, {"face", {{"body", faceBody}, {"face", face}}},
                {"extent", "oneSide"}, {"distance", mm(distance)}, {"operation", operation}, {"body", body}};
}

inline Json body(const std::string& id, const std::string& createdBy) { return Json{{"id", id}, {"name", id}, {"createdBy", createdBy}, {"visible", true}}; }

inline Json document(const Json& timeline, const Json& bodies) {
    return Json{{"format", 2},
                {"documentId", "doc-timeline"},
                {"settings", {{"lengthUnit", "mm"}}},
                {"nextId", 100},
                {"parameters", Json::array()},
                {"components", Json::array({{{"id", "root"}, {"name", "Teil"}, {"bodies", bodies}}})},
                {"timeline", timeline}};
}

// A box 60 x 40 x 10 (sketch f1, new body b1 from f2), then the given steps; extra bodies are listed after b1.
inline Json boxDocument(const Json& steps = Json::array(), const Json& extraBodies = Json::array(), const Json& sketch = rectangle()) {
    Json bodies = Json::array({body("b1", "f2")});
    for (const auto& b : extraBodies) bodies.push_back(b);
    Json timeline = Json::array({sketchStep("f1", sketch), profileExtrude("f2", "f1", "l1,l2,l3,l4", 10, "newBody", "b1")});
    for (const auto& s : steps) timeline.push_back(s);
    return document(timeline, bodies);
}

// The step entry of a document by id, to switch fields on and off.
inline Json& stepOf(Json& doc, std::string_view id) {
    for (Json& s : doc["timeline"])
        if (s["id"] == std::string(id)) return s;
    FAIL("no step " << id);
    return doc;
}

struct Reply {
    Json header;
    std::vector<std::uint8_t> payload;
};

class CaptureOutput : public Output {
public:
    void send(const std::string& header, const std::vector<std::uint8_t>* payload) override {
        replies.push_back({Json::parse(header), payload ? *payload : std::vector<std::uint8_t>{}});
    }
    std::vector<Reply> replies;
};

// The engine core with the built-in step kinds, spoken to as a client does.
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

// model.sync straight on a model (which may have step kinds of its own); EngineError passes through.
inline Reply syncModel(model::Model& m, const Json& document, std::int64_t revision, Json extra = Json::object()) {
    Json msg{{"revision", revision}, {"document", document}, {"purpose", "commit"}};
    for (auto it = extra.begin(); it != extra.end(); ++it) msg[it.key()] = it.value();
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);
    const auto answer = m.sync(command, [] { return false; });
    Json header = Json::object();
    protocol::writeFields(header, answer.message);
    return {header, answer.payload};
}

inline std::set<std::string> names(const Json& list) {
    std::set<std::string> s;
    for (const auto& e : list) s.insert(e["name"].get<std::string>());
    return s;
}

// The argument is a view, not a const std::string&: a string literal at the call site then creates no temporary that the
// returned reference could be mistaken to point into.
inline const Json& bodyResult(const Reply& r, std::string_view id) {
    for (const Json& b : r.header["bodies"])
        if (b["bodyId"] == std::string(id)) return b;
    FAIL("no body " << id);
    return r.header;
}

inline const Json& stepResult(const Reply& r, std::string_view id) {
    for (const Json& s : r.header["steps"])
        if (s["featureId"] == std::string(id)) return s;
    FAIL("no step " << id);
    return r.header;
}

} // namespace hc::testing
