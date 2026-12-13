// model.maxValue (model/max_value.hpp): the largest value of a step's number that still builds, found by bisection on the bodies the last
// model.sync left, checked against cases whose limit follows from the geometry:
//
//   MV1  box 60 x 40 x 10, fillet of a top edge            the side face under the edge is 10 high: the limit is just below 10
//   MV2  cylinder r 10 h 30, fillet of the top edge         the top disc has radius 10: the limit is just below 10
//   MV3  box 60 x 40 x 10, shell with the top open          the bottom wall reaches the opening at 10: the limit is just below 10
//   MV4  two edges of a set, one of them limits             the trial of single places names the top edge (element 1) and its middle
//   MV5  offset of the top face inward                      offset_face_through hands its allowed distance on: few tries
//   MV6  offset of the top face outward                     nothing limits it below the diagonal: unbounded
//   MV7  a newer command waits                              interrupted with what is known; going on from there ends where a whole search ends
//   MV8  time limit, cancel, no cached steps, bad paths     timeLimit, cancelled, none, bad_message
//
// The answer of every finished search is checked by building the step at the shown value (rounded down to 0.01) and at invalid.
#include "features/naming_fixture.hpp"
#include "model/max_value.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json filletStep(const std::string& id, const std::vector<std::string>& edges, double radius) {
    Json refs = Json::array();
    for (const std::string& e : edges) refs.push_back(Json{{"body", "b1"}, {"edge", e}});
    return Json{{"id", id}, {"type", "fillet"}, {"name", id}, {"component", "root"}, {"sets", Json::array({Json{{"edges", refs}, {"radius", mm(radius)}}})}};
}

Json shellStep(const std::string& id, const std::vector<std::string>& open, double thickness) {
    Json refs = Json::array();
    for (const std::string& f : open) refs.push_back(Json{{"body", "b1"}, {"face", f}});
    return Json{{"id", id}, {"type", "shell"}, {"name", id}, {"component", "root"}, {"body", "b1"}, {"openFaces", refs}, {"thickness", mm(thickness)}, {"side", "inside"}};
}

Json offsetStep(const std::string& id, const std::string& face, double distance) {
    return Json{{"id", id}, {"type", "offsetFace"}, {"name", id}, {"component", "root"}, {"faces", Json::array({Json{{"body", "b1"}, {"face", face}}})},
                {"distance", mm(distance)}, {"tool", "offsetFace"}};
}

Json cylinderDocument(double r, double h, const Json& steps) {
    Json timeline = Json::array({sketchStep("f1", disc("1", 0, 0, r)), profileExtrude("f2", "f1", "c1", h, "newBody", "b1")});
    for (const Json& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

Json maxCommand(const Json& doc, const std::string& step, const std::string& field, Json extra = Json::object()) {
    Json msg{{"type", "model.maxValue"}, {"document", doc}, {"step", step}, {"field", field}, {"tolerance", 0.002}};
    for (auto it = extra.begin(); it != extra.end(); ++it) msg[it.key()] = it.value();
    return msg;
}

// The document with the step's value at `path` (a quantity) set to v.
Json withValue(Json doc, const std::string& step, const std::string& path, double v) {
    for (Json& s : doc["timeline"])
        if (s["id"] == step) (*model::jsonAtPath(s, path, "field"))["value"] = v;
    return doc;
}

double floor2(double v) { return std::floor(v * 100.0 + 1e-9) / 100.0; }

// A finished search: the shown value (rounded down) builds, invalid fails, and the two are at most the tolerance apart.
void checkFound(Client& c, const Json& doc, const Reply& r, const std::string& step, const std::string& path, double sign = 1.0) {
    const Json& h = r.header;
    REQUIRE_MESSAGE(h["type"] == "maxValueResult", h.dump());
    REQUIRE_MESSAGE(h["state"] == "found", h.dump());
    const double valid = h["valid"].get<double>(), invalid = h["invalid"].get<double>();
    CHECK(invalid > valid);
    CHECK(invalid - valid <= 0.002 + 1e-12);
    const Reply ok = c.sync(withValue(doc, step, path, sign * floor2(valid)));
    CHECK_MESSAGE(stateOf(ok, step) != "error", stepResult(ok, step).dump());
    const Reply bad = c.sync(withValue(doc, step, path, sign * invalid));
    CHECK_MESSAGE(stateOf(bad, step) == "error", stepResult(bad, step).dump());
}

} // namespace

TEST_CASE("max value: the fillet of a top edge of a box 10 high ends just below 10 (MV1)") {
    Client c;
    const Json doc = boxDocument(Json::array({filletStep("f3", {"f2:end:l1"}, 2)}));
    REQUIRE(stateOf(c.sync(doc), "f3") == "ok");
    const Reply r = c.call(maxCommand(doc, "f3", "sets[0].radius", Json{{"isolate", "sets[0].edges"}}));
    INFO(r.header.dump());
    CHECK(r.header["valid"].get<double>() > 9.5);
    CHECK(r.header["valid"].get<double>() <= 10.0);
    CHECK(r.header["tries"].get<int>() <= 20);
    CHECK(r.header["bound"].get<double>() == doctest::Approx(std::sqrt(60.0 * 60.0 + 40.0 * 40.0 + 10.0 * 10.0)).epsilon(1e-6));
    // One edge: it is the place, named and marked in its middle (x 30, y 0, z 10).
    REQUIRE(r.header.contains("limit"));
    const Json& limit = r.header["limit"];
    CHECK(limit["element"] == 0);
    CHECK(limit["kind"] == "edge");
    CHECK(limit["name"] == "f2:end:l1");
    CHECK(limit["point"]["x"].get<double>() == doctest::Approx(30.0));
    CHECK(limit["point"]["y"].get<double>() == doctest::Approx(0.0));
    CHECK(limit["point"]["z"].get<double>() == doctest::Approx(10.0));
    checkFound(c, doc, r, "f3", "sets[0].radius");
}

TEST_CASE("max value: the fillet of the top edge of a cylinder r 10 ends just below 10 (MV2)") {
    Client c;
    const Json doc = cylinderDocument(10, 30, Json::array({filletStep("f3", {"f2:end:c1"}, 2)}));
    REQUIRE(stateOf(c.sync(doc), "f3") == "ok");
    const Reply r = c.call(maxCommand(doc, "f3", "sets[0].radius"));
    INFO(r.header.dump());
    CHECK(r.header["valid"].get<double>() > 9.0);
    CHECK(r.header["valid"].get<double>() <= 10.0);
    checkFound(c, doc, r, "f3", "sets[0].radius");
}

TEST_CASE("max value: the wall of a box 10 high with its top open ends just below 10 (MV3)") {
    Client c;
    const Json doc = boxDocument(Json::array({shellStep("f3", {"f2:end"}, 2)}));
    REQUIRE(stateOf(c.sync(doc), "f3") == "ok");
    const Reply r = c.call(maxCommand(doc, "f3", "thickness"));
    INFO(r.header.dump());
    CHECK(r.header["valid"].get<double>() > 9.0);
    CHECK(r.header["valid"].get<double>() <= 10.0);
    checkFound(c, doc, r, "f3", "thickness");
}

TEST_CASE("max value: of two edges, the one that fails alone is the place (MV4)") {
    Client c;
    // A vertical edge at the far corner (a fillet there can grow to 40) and the top edge over l1 (10 high): the top edge limits.
    const Json doc = boxDocument(Json::array({filletStep("f3", {"f2:lateral:p3", "f2:end:l1"}, 2)}));
    REQUIRE(stateOf(c.sync(doc), "f3") == "ok");
    const Reply r = c.call(maxCommand(doc, "f3", "sets[0].radius", Json{{"isolate", "sets[0].edges"}}));
    INFO(r.header.dump());
    CHECK(r.header["state"] == "found");
    CHECK(r.header["valid"].get<double>() <= 10.0);
    REQUIRE(r.header.contains("limit"));
    CHECK(r.header["limit"]["element"] == 1);
    CHECK(r.header["limit"]["name"] == "f2:end:l1");
    CHECK(r.header["limit"]["problem"] == "fillet_failed");
}

TEST_CASE("max value: the offset of the top face inward takes the allowed distance the step names (MV5)") {
    Client c;
    const Json doc = boxDocument(Json::array({offsetStep("f3", "f2:end", -2)}));
    REQUIRE(stateOf(c.sync(doc), "f3") == "ok");
    const Reply r = c.call(maxCommand(doc, "f3", "distance", Json{{"direction", "down"}, {"knownValid", 2.0}}));
    INFO(r.header.dump());
    CHECK(r.header["direction"] == "down");
    CHECK(r.header["valid"].get<double>() < 10.0);
    CHECK(r.header["valid"].get<double>() > 9.0);
    checkFound(c, doc, r, "f3", "distance", -1.0);
}

TEST_CASE("max value: the offset of the top face outward has no limit below the diagonal (MV6)") {
    Client c;
    const Json doc = boxDocument(Json::array({offsetStep("f3", "f2:end", 2)}));
    REQUIRE(stateOf(c.sync(doc), "f3") == "ok");
    const Reply r = c.call(maxCommand(doc, "f3", "distance"));
    INFO(r.header.dump());
    CHECK(r.header["state"] == "unbounded");
    CHECK(r.header["valid"].get<double>() == doctest::Approx(r.header["bound"].get<double>()));
    CHECK(r.header["tries"].get<int>() == 1);
    CHECK_FALSE(r.header.contains("invalid"));
}

TEST_CASE("max value: a newer command makes the search give way, and it goes on from what it knew (MV7)") {
    // Straight on a model with a yield that answers true from its n-th question on: the search stops there with what it knows.
    model::Model m;
    const Json doc = boxDocument(Json::array({filletStep("f3", {"f2:end:l1"}, 2)}));
    syncModel(m, doc, 1);
    const Json stepJson = doc["timeline"][2];
    const auto run = [&](Json extra, int yieldAt) {
        Json msg = maxCommand(doc, "f3", "sets[0].radius", std::move(extra));
        msg.erase("type");
        protocol::ModelMaxValueCommand command;
        protocol::parse(msg, command);
        int asked = 0;
        return model::maxValue(m, command, stepJson, [] { return false; }, [&] { return yieldAt > 0 && ++asked >= yieldAt; });
    };
    const protocol::MaxValueResult whole = run(Json::object(), 0);
    REQUIRE(whole.state == "found");

    // Interrupted somewhere in the middle, then resumed again and again until it is done: the same answer, never more tries than a whole search.
    protocol::MaxValueResult part = run(Json::object(), 40);
    CHECK(part.state == "interrupted");
    std::int64_t tries = part.tries;
    for (int round = 0; round < 40 && part.state == "interrupted"; ++round) {
        Json extra{{"knownValid", part.valid}};
        if (part.invalid) extra["knownInvalid"] = *part.invalid;
        part = run(extra, 40);
        tries += part.tries;
    }
    REQUIRE(part.state == "found");
    CHECK(part.valid == doctest::Approx(whole.valid).epsilon(0.002));
    CHECK(tries <= whole.tries + 8);

    // Through the engine: a model.sync that waits behind the search makes it answer interrupted at once.
    CaptureOutput out;
    Engine engine(out, EngineOptions{});
    engine.receive(Json{{"type", "hello"}, {"id", 1}, {"protocol", protocol::kVersion}, {"protocolId", protocol::kProtocolId}, {"client", "unit test"}}.dump(), {});
    engine.receive(Json{{"type", "model.sync"}, {"id", 2}, {"revision", 1}, {"document", doc}, {"purpose", "commit"}}.dump(), {});
    while (engine.runNext(false)) {
    }
    Json mv = maxCommand(doc, "f3", "sets[0].radius");
    mv["id"] = 3;
    engine.receive(mv.dump(), {});
    engine.receive(Json{{"type", "model.sync"}, {"id", 4}, {"revision", 2}, {"document", doc}, {"purpose", "preview"}}.dump(), {});
    while (engine.runNext(false)) {
    }
    const Json* answer = nullptr;
    for (const Reply& r : out.replies)
        if (r.header.value("replyTo", 0) == 3) answer = &r.header;
    REQUIRE(answer);
    CHECK((*answer)["state"] == "interrupted");
    CHECK((*answer)["tries"] == 0);
}

TEST_CASE("max value: time limit, cancel, steps not in the cache and wrong paths (MV8)") {
    model::Model m;
    const Json doc = boxDocument(Json::array({filletStep("f3", {"f2:end:l1"}, 2)}));
    const Json stepJson = doc["timeline"][2];
    const auto command = [&](Json extra) {
        Json msg = maxCommand(doc, "f3", "sets[0].radius", std::move(extra));
        msg.erase("type");
        protocol::ModelMaxValueCommand c;
        protocol::parse(msg, c);
        return c;
    };
    const auto never = [] { return false; };

    // Nothing synced yet: the steps before are not in the cache, nothing is tried.
    const protocol::MaxValueResult cold = model::maxValue(m, command(Json::object()), stepJson, never, never);
    CHECK(cold.state == "none");
    CHECK(cold.tries == 0);
    CHECK_FALSE(cold.limit);

    syncModel(m, doc, 1);
    // A time limit of 1 ms ends the search before it is done (the steps before are looked up first).
    const protocol::MaxValueResult late = model::maxValue(m, command(Json{{"timeLimitMs", 1}}), stepJson, never, never);
    CHECK(late.state == "timeLimit");

    // A cancel that comes during the search ends it with the error cancelled.
    int asked = 0;
    CHECK_THROWS_WITH_AS(model::maxValue(m, command(Json::object()), stepJson, [&] { return ++asked >= 30; }, never), doctest::Contains("cancelled"), EngineError);

    // A path that names no quantity, or is not a path, is refused.
    Client c;
    c.sync(doc);
    for (const char* path : {"sets[0].edges", "sets[3].radius", "sets[0]..radius", "sets[x].radius", "nothing"}) {
        const Reply r = c.call(maxCommand(doc, "f3", path));
        CHECK_MESSAGE(r.header["code"] == "bad_message", path);
    }
    const Reply wrongStep = c.call(maxCommand(doc, "f9", "sets[0].radius"));
    CHECK(wrongStep.header["code"] == "bad_message");
}
