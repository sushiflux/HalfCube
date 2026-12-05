// The plane of the coil step: the coil resolves its plane through the placement every kind on a PlaneRef
// shares (features/geom_ref.hpp resolvePlane), so a single reference to a role that exists only as a set (the flanks, root and ends of a
// modelled thread, naming rule 6) is refused with reference_unsuitable, and the messages and the cache key of a coil on a plane, a
// planar face or a curved face are the ones the coil had before.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json scalar(double v) { return Json{{"value", v}}; }
Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }

Json upY() { return Json{{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}; }
Json onFace(const std::string& body, const std::string& face) { return Json{{"kind", "bodyFace"}, {"face", {{"body", body}, {"face", face}}}, {"up", upY()}}; }

// A coil of 3 turns, 12 mm high, 8 mm wide with a 1 mm wire, standing on `plane` at the origin of that plane.
Json coilStep(const std::string& id, const Json& plane, const std::string& bodyId) {
    return Json{{"id", id},
                {"type", "coil"},
                {"name", id},
                {"component", "root"},
                {"plane", plane},
                {"center", {{"x", 0.0}, {"y", 0.0}}},
                {"diameter", mm(8)},
                {"coilType", "revolutionsHeight"},
                {"revolutions", scalar(3)},
                {"height", mm(12)},
                {"pitch", mm(4)},
                {"angle", deg(0)},
                {"section", "circular"},
                {"sectionSize", mm(1)},
                {"operation", "newBody"},
                {"body", bodyId}};
}

// A bolt of radius 5 and the given height (f1 sketch, f2 extrusion, body b1), then the steps; `made` are the bodies they make, as
// {body, step} pairs.
Json boltDocument(double height, const Json& steps, const std::vector<std::pair<std::string, std::string>>& made = {}) {
    Json timeline = Json::array({sketchStep("f1", disc("1", 0, 0, 5)), profileExtrude("f2", "f1", "c1", height, "newBody", "b1")});
    for (const auto& s : steps) timeline.push_back(s);
    Json bodies = Json::array({body("b1", "f2")});
    for (const auto& [b, by] : made) bodies.push_back(body(b, by));
    return document(timeline, bodies);
}

Json modelledThread(const std::string& id) {
    return Json{{"id", id},
                {"type", "thread"},
                {"name", id},
                {"component", "root"},
                {"face", {{"body", "b1"}, {"face", "f2:side:c1"}}},
                {"standard", "isoMetric"},
                {"size", "M10"},
                {"pitch", mm(1.5)},
                {"fit", "6g"},
                {"full", false},
                {"modelled", true},
                {"internal", false},
                {"diameter", mm(10)},
                {"length", mm(10)},
                {"offset", mm(4)}};
}

} // namespace

TEST_CASE("coil plane: a single reference to the flank, the root or an end of a modelled thread is reference_unsuitable naming plane.face") {
    Client c;
    const Json thread = modelledThread("f3");
    for (const char* name : {"f3:flank+", "f3:flank+#1", "f3:flank-", "f3:root", "f3:start", "f3:end"}) {
        INFO(name);
        const Reply r = c.sync(boltDocument(20, Json::array({thread, coilStep("f4", onFace("b1", name), "b2")}), {{"b2", "f4"}}));
        REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
        const Json& s = stepResult(r, "f4");
        INFO(s.dump());
        CHECK(s["state"] == "error");
        CHECK(s["problem"]["code"] == "reference_unsuitable");
        CHECK(s["problem"]["refs"] == Json::array({"b1", name}));
        CHECK(s["problem"]["reference"]["field"] == "plane.face");
        CHECK(s["problem"]["reference"]["name"] == name);
        CHECK(s["problem"]["reference"]["step"] == "f4");
    }
    // A piece that is not there stays reference_lost, and the bolt's own end face is found as before.
    CHECK(problemOf(c.sync(boltDocument(20, Json::array({thread, coilStep("f4", onFace("b1", "f3:flank-#999"), "b2")}), {{"b2", "f4"}})), "f4") == "reference_lost");
    const Reply fine = c.sync(boltDocument(20, Json::array({thread, coilStep("f4", onFace("b1", "f2:end"), "b2")}), {{"b2", "f4"}}));
    CHECK_MESSAGE(stateOf(fine, "f4") == "ok", stepResult(fine, "f4").dump());
    CHECK(hasBody(fine, "b2"));
}

TEST_CASE("coil plane: the messages of a curved face and a face of a step that failed are the coil's own") {
    Client c;
    // The side of a bolt is no plane.
    const Reply curved = c.sync(boltDocument(20, Json::array({coilStep("f3", onFace("b1", "f2:side:c1"), "b2")}), {{"b2", "f3"}}));
    CHECK(problemOf(curved, "f3") == "face_not_planar");
    CHECK(stepResult(curved, "f3")["problem"]["message"] ==
          "Coil f3: the face f2:side:c1 of body b1 is not planar; a coil stands on a plane or a planar face.");
    CHECK(stepResult(curved, "f3")["problem"]["refs"] == Json::array({"b1", "f2:side:c1"}));
    // A face of a body that an earlier coil that failed was to build: upstream_failed naming that step.
    Json broken = coilStep("f3", Json{{"kind", "originPlane"}, {"plane", "xy"}}, "b2");
    broken["height"] = mm(1);  // 3 turns of a 1 mm wire in 1 mm: the turns run into each other
    const Reply up = c.sync(boltDocument(20, Json::array({broken, coilStep("f4", onFace("b2", "f3:end"), "b3")}), {{"b2", "f3"}, {"b3", "f4"}}));
    CHECK(stateOf(up, "f3") == "error");
    CHECK(problemOf(up, "f4") == "upstream_failed");
}

TEST_CASE("coil plane: a coil on a planar face builds there, is cached, and moves with the face") {
    Client c;
    Json doc = boltDocument(20, Json::array({coilStep("f3", onFace("b1", "f2:end"), "b2")}), {{"b2", "f3"}});
    const Reply first = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(first, "f3") == "ok", stepResult(first, "f3").dump());
    const std::string key = meshKeyOf(first, "b2");
    CHECK(stepResult(c.sync(doc), "f3").value("cached", false));
    // The face is 10 mm higher: the frame differs, so the coil is built again and stands there.
    doc["timeline"][1]["distance"] = mm(30);
    const Reply moved = c.sync(doc);
    CHECK(stateOf(moved, "f3") == "ok");
    CHECK_FALSE(stepResult(moved, "f3").value("cached", false));
    CHECK(meshKeyOf(moved, "b2") != key);
}
