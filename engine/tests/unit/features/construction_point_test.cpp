// The construction point step (features/construction_point.cpp) and the corner-based definitions as a whole: a point at a corner
// of a body, where it lies, what it does when the corner moves, is gone or the body fails, the cache key; and the three definitions
// (point, axis through two points, plane through three) under a cancel at every check and under 20 random choices of corners.
#include "core/errors.hpp"
#include "features/naming_fixture.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <random>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json pointStep(const std::string& id, const std::string& body, const std::string& vertex) {
    return {{"id", id}, {"type", "constructionPoint"}, {"name", id}, {"component", "root"}, {"visible", true},
            {"definition", {{"kind", "vertex"}, {"vertex", {{"body", body}, {"vertex", vertex}}}}}};
}
Json vertexRef(const std::string& name) { return {{"kind", "bodyVertex"}, {"vertex", {{"body", "b1"}, {"vertex", name}}}}; }
Json axisStep(const std::string& id, const Json& a, const Json& b) {
    return {{"id", id}, {"type", "constructionAxis"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", {{"kind", "twoPoints"}, {"point1", a}, {"point2", b}}}};
}
Json planeStep(const std::string& id, const Json& a, const Json& b, const Json& c) {
    return {{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", {{"kind", "threePoints"}, {"points", Json::array({a, b, c})}}}};
}

struct Corner {
    std::string name;
    gp_Pnt at;
};

std::vector<Corner> cornersOf(const Reply& r, std::string_view body) {
    std::vector<Corner> out;
    for (const Json& v : bodyResult(r, body)["vertices"]) {
        const Json& p = v["point"];
        out.push_back({v["name"].get<std::string>(), gp_Pnt(p["x"].get<double>(), p["y"].get<double>(), p["z"].get<double>())});
    }
    return out;
}

const Corner& cornerAt(const std::vector<Corner>& all, double x, double y, double z) {
    for (const Corner& c : all)
        if (c.at.Distance(gp_Pnt(x, y, z)) < 1e-6) return c;
    FAIL("no corner at " << x << ", " << y << ", " << z);
    return all.front();
}

gp_Pnt datumPoint(const Reply& r, std::string_view step) {
    const Json& s = stepResult(r, step);
    INFO("step " << step << ": " << s.dump());
    REQUIRE(s["state"] == "ok");
    REQUIRE(s.contains("datum"));
    CHECK(s["datum"]["kind"] == "point");
    // A point has no direction.
    CHECK_FALSE(s["datum"].contains("direction"));
    const Json& o = s["datum"]["origin"];
    return gp_Pnt(o["x"].get<double>(), o["y"].get<double>(), o["z"].get<double>());
}

} // namespace

TEST_CASE("construction point: at a corner of the box, in the corner's place, and it makes no body") {
    Client c;
    const std::vector<Corner> box = cornersOf(c.sync(boxDocument()), "b1");
    REQUIRE(box.size() == 8);
    const Corner& farTop = cornerAt(box, 60, 40, 10);
    const Corner& origin = cornerAt(box, 0, 0, 0);
    const Reply r = c.sync(boxDocument(Json::array({pointStep("f3", "b1", farTop.name), pointStep("f4", "b1", origin.name)})));
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(datumPoint(r, "f3").Distance(gp_Pnt(60, 40, 10)) < 1e-9);
    CHECK(datumPoint(r, "f4").Distance(gp_Pnt(0, 0, 0)) < 1e-9);
    CHECK(r.header["bodies"].size() == 1);
    CHECK_FALSE(stepResult(r, "f3").contains("check"));
}

TEST_CASE("construction point: follows its corner when the box changes, comes from the cache otherwise, can be switched off") {
    Client c;
    const std::vector<Corner> box = cornersOf(c.sync(boxDocument()), "b1");
    Json doc = boxDocument(Json::array({pointStep("f3", "b1", cornerAt(box, 60, 40, 10).name)}));
    REQUIRE(c.sync(doc).header["outcome"] == "ok");
    // The box gets higher and wider: the corner is the same one.
    stepOf(doc, "f2")["distance"] = mm(30.0);
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply moved = c.sync(doc);
    REQUIRE(moved.header["outcome"] == "ok");
    CHECK(datumPoint(moved, "f3").Distance(gp_Pnt(80, 40, 30)) < 1e-9);
    // A new name and the eye leave the key alone.
    stepOf(doc, "f3")["name"] = "Punkt oben";
    stepOf(doc, "f3")["visible"] = false;
    const Reply renamed = c.sync(doc);
    CHECK(stepResult(renamed, "f3").value("cached", false));
    // A change that moves the corner builds the point again.
    stepOf(doc, "f2")["distance"] = mm(31.0);
    CHECK_FALSE(stepResult(c.sync(doc), "f3").value("cached", false));
    // Switched off.
    stepOf(doc, "f3")["suppressed"] = true;
    CHECK(stateOf(c.sync(doc), "f3") == "suppressed");
}

TEST_CASE("construction point: a corner that is gone is reference_lost, a name that fits no body is refused, later steps follow") {
    Client c;
    const std::vector<Corner> box = cornersOf(c.sync(boxDocument()), "b1");
    const std::string top = cornerAt(box, 60, 40, 10).name;
    // The face extrusion on the whole top takes the top corners away (they lie inside the taller body now).
    const Reply lost = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), pointStep("f4", "b1", top), axisStep("f5", {{"kind", "originPoint"}}, {{"kind", "construction"}, {"step", "f4"}})})));
    REQUIRE(lost.header["type"] == "modelResult");
    checkLost(lost, "f4", "definition.vertex");
    CHECK(problemOf(lost, "f5") == "upstream_failed");
    CHECK(stepResult(lost, "f5")["problem"]["refs"] == Json::array({"f4"}));
    // Before the extrusion the same corner is fine.
    const Reply early = c.sync(boxDocument(Json::array({pointStep("f4", "b1", top), faceExtrude("f3", "b1", "f2:end", 5)})));
    CHECK(stateOf(early, "f4") == "ok");
    // A body no earlier step creates is a bad document.
    const Reply bad = c.sync(boxDocument(Json::array({pointStep("f3", "b7", top)})));
    CHECK(bad.header["type"] == "error");
    CHECK(bad.header["code"] == "bad_document");
}

// ---------------------------------------------------------------------------------------------- cancel and fuzz

namespace {

// A box and the three definitions on its corners: a point, an axis through two points and a plane through three.
Json threeKindsDocument(const std::vector<Corner>& box) {
    const std::string a = cornerAt(box, 0, 0, 0).name, b = cornerAt(box, 60, 0, 10).name, d = cornerAt(box, 60, 40, 10).name;
    return boxDocument(Json::array({pointStep("f3", "b1", d), axisStep("f4", vertexRef(a), {{"kind", "construction"}, {"step", "f3"}}), planeStep("f5", vertexRef(a), vertexRef(b), vertexRef(d))}));
}

} // namespace

TEST_CASE("construction points cancel: a cancel at any check ends the rebuild with cancelled, and the same model builds the document afterwards") {
    Client c;
    const Json doc = threeKindsDocument(cornersOf(c.sync(boxDocument()), "b1"));
    Json msg{{"revision", 1}, {"document", doc}, {"purpose", "commit"}};
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);

    int total = 0;
    {
        model::Model m;
        const auto answer = m.sync(command, [&total] { return ++total, false; });
        REQUIRE(answer.message.steps.size() == 5);
        for (const auto& s : answer.message.steps) REQUIRE(s.state == "ok");
    }
    REQUIRE(total > 5);

    for (int stopAt = 1; stopAt <= total; ++stopAt) {
        INFO("cancelled at check " << stopAt << " of " << total);
        model::Model m;
        int calls = 0;
        try {
            (void)m.sync(command, [&calls, stopAt] { return ++calls == stopAt; });
            FAIL("check " << stopAt << " did not cancel the rebuild");
        } catch (const EngineError& e) {
            CHECK(e.code() == protocol::err::kCancelled);
        }
        // Nothing half-done is left in the model: the same document builds.
        protocol::ModelSyncCommand next = command;
        next.revision = 2;
        const auto answer = m.sync(next, [] { return false; });
        REQUIRE(answer.message.steps.size() == 5);
        for (const auto& s : answer.message.steps) CHECK(s.state == "ok");
    }
}

TEST_CASE("construction points fuzz: 20 random choices of corners give a datum that holds them or a clean problem, never a crash") {
    // A fixed seed, so a failure is the same every run. The box has a corner in the middle of its front side, so three corners on one line
    // come up as well as repeated points and the origin.
    Client c;
    Json sketch{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    const double xs[] = {0, 30, 60, 60, 0}, ys[] = {0, 0, 0, 40, 40};
    for (int k = 0; k < 5; ++k) {
        sketch["points"].push_back(point("p" + std::to_string(k + 1), xs[k], ys[k]));
        sketch["constraints"].push_back(constraint("k" + std::to_string(k + 1), "fix", {"p" + std::to_string(k + 1)}));
    }
    for (int k = 0; k < 5; ++k) sketch["lines"].push_back(line("l" + std::to_string(k + 1), "p" + std::to_string(k + 1), "p" + std::to_string((k + 1) % 5 + 1)));
    const auto stripBox = [&](const Json& steps) {
        Json doc = boxDocument(steps, Json::array(), sketch);
        stepOf(doc, "f2")["profile"]["region"] = "l1,l2,l3,l4,l5";
        return doc;
    };
    const std::vector<Corner> box = cornersOf(c.sync(stripBox(Json::array())), "b1");
    REQUIRE(box.size() == 10);

    std::mt19937 rng(20261203u);
    const auto pick = [&]() -> std::pair<Json, gp_Pnt> {
        const std::size_t i = std::uniform_int_distribution<std::size_t>(0, box.size())(rng);
        if (i == box.size()) return {Json{{"kind", "originPoint"}}, gp_Pnt(0, 0, 0)};
        return {vertexRef(box[i].name), box[i].at};
    };
    int built = 0, refused = 0;
    for (int i = 0; i < 20; ++i) {
        const auto [ra, pa] = pick();
        const auto [rb, pb] = pick();
        const auto [rc, pc] = pick();
        INFO("round " << i);
        const Reply r = c.sync(stripBox(Json::array({axisStep("f3", ra, rb), planeStep("f4", ra, rb, rc)})));
        REQUIRE(r.header["type"] == "modelResult");
        for (const char* id : {"f3", "f4"}) {
            const Json& s = stepResult(r, id);
            INFO("step " << id << ": " << s.dump());
            if (s["state"] == "ok") {
                REQUIRE(s.contains("datum"));
                const Json& d = s["datum"];
                const gp_Pnt o(d["origin"]["x"].get<double>(), d["origin"]["y"].get<double>(), d["origin"]["z"].get<double>());
                const gp_Vec n(d["direction"]["x"].get<double>(), d["direction"]["y"].get<double>(), d["direction"]["z"].get<double>());
                CHECK(n.Magnitude() == doctest::Approx(1.0));
                if (std::string(id) == "f4") {
                    for (const gp_Pnt& p : {pa, pb, pc}) CHECK(std::abs(gp_Vec(o, p).Dot(n)) < 1e-9);
                } else {
                    // Both points lie on the line.
                    for (const gp_Pnt& p : {pa, pb}) CHECK(gp_Vec(o, p).Crossed(n).Magnitude() < 1e-9);
                }
                ++built;
            } else {
                REQUIRE(s.contains("problem"));
                CHECK(s["problem"]["code"] == "datum_degenerate");
                CHECK(s["problem"].contains("reason"));
                ++refused;
            }
        }
    }
    INFO(built << " built, " << refused << " refused");
    CHECK(built >= 10);
}
