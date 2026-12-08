// The construction point definitions (at, twoCurves, threePlanes, curvePlane, alongPath) together: later steps read their
// points (an axis and a plane through them), the rebuild stops at every check when it is cancelled and builds the same document
// afterwards, and random choices of the edges and faces of the box give the point a formula says or a named refusal, never a crash.
#include "core/errors.hpp"
#include "features/construction_point_fixture.hpp"
#include "model/model.hpp"

#include <doctest/doctest.h>

#include <gp_Vec.hxx>

#include <cmath>
#include <random>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::points;

namespace {

// The twelve edges of the box 60 x 40 x 10 (a point and a direction each, the whole line), by their names.
struct BoxEdge {
    const char* name;
    gp_Pnt at;
    gp_Vec along;
};
const BoxEdge kEdges[] = {
    {"f2:end:l1", gp_Pnt(0, 0, 10), gp_Vec(60, 0, 0)},   {"f2:end:l2", gp_Pnt(60, 0, 10), gp_Vec(0, 40, 0)},  {"f2:end:l3", gp_Pnt(60, 40, 10), gp_Vec(-60, 0, 0)},
    {"f2:end:l4", gp_Pnt(0, 40, 10), gp_Vec(0, -40, 0)}, {"f2:start:l1", gp_Pnt(0, 0, 0), gp_Vec(60, 0, 0)},  {"f2:start:l2", gp_Pnt(60, 0, 0), gp_Vec(0, 40, 0)},
    {"f2:start:l3", gp_Pnt(60, 40, 0), gp_Vec(-60, 0, 0)}, {"f2:start:l4", gp_Pnt(0, 40, 0), gp_Vec(0, -40, 0)}, {"f2:lateral:p1", gp_Pnt(0, 0, 0), gp_Vec(0, 0, 10)},
    {"f2:lateral:p2", gp_Pnt(60, 0, 0), gp_Vec(0, 0, 10)}, {"f2:lateral:p3", gp_Pnt(60, 40, 0), gp_Vec(0, 0, 10)}, {"f2:lateral:p4", gp_Pnt(0, 40, 0), gp_Vec(0, 0, 10)}};

// The six faces: an axis (0 x, 1 y, 2 z) and where the plane stands on it.
struct BoxFace {
    const char* name;
    int axis;
    double at;
};
const BoxFace kFaces[] = {{"f2:start", 2, 0}, {"f2:end", 2, 10}, {"f2:side:l1", 1, 0}, {"f2:side:l2", 0, 60}, {"f2:side:l3", 1, 40}, {"f2:side:l4", 0, 0}};

double along(const gp_Pnt& p, int axis) { return axis == 0 ? p.X() : axis == 1 ? p.Y() : p.Z(); }
double along(const gp_Vec& v, int axis) { return axis == 0 ? v.X() : axis == 1 ? v.Y() : v.Z(); }

} // namespace

TEST_CASE("construction points: a later step reads the point of every definition") {
    Client c;
    // An axis from the origin through the crossing of two edges, and a plane through three points of different definitions.
    Json axis{{"id", "f9"}, {"type", "constructionAxis"}, {"name", "f9"}, {"component", "root"}, {"visible", true},
              {"definition", {{"kind", "twoPoints"}, {"point1", kOriginPoint}, {"point2", construction("f4")}}}};
    Json plane{{"id", "f10"}, {"type", "constructionPlane"}, {"name", "f10"}, {"component", "root"}, {"visible", true},
               {"definition", {{"kind", "threePoints"}, {"points", Json::array({construction("f5"), construction("f6"), construction("f7")})}}}};
    const Reply r = c.sync(boxDocument(Json::array(
        {atStep("f3", vertexRef("b1", "f2:end:p3")), twoCurvesStep("f4", edgeRef("b1", "f2:end:l2"), edgeRef("b1", "f2:end:l3")),
         threePlanesStep("f5", faceRef("b1", "f2:end"), faceRef("b1", "f2:side:l2"), faceRef("b1", "f2:side:l1")), curvePlaneStep("f6", edgeRef("b1", "f2:lateral:p4"), faceRef("b1", "f2:end")),
         alongPathStep("f7", Json::array({edgeRef("b1", "f2:end:l1")}), fraction(0.5)), axis, plane})));
    REQUIRE(r.header["outcome"] == "ok");
    checkPointAt(r, "f3", 60, 40, 10);
    checkPointAt(r, "f4", 60, 40, 10);
    checkPointAt(r, "f5", 60, 0, 10);
    checkPointAt(r, "f6", 0, 40, 10);
    checkPointAt(r, "f7", 30, 0, 10);
    // The axis from the origin to the corner (60, 40, 10); the plane z = 10 through the three points.
    const Json& a = stepResult(r, "f9")["datum"];
    CHECK(a["direction"]["x"].get<double>() == doctest::Approx(60.0 / std::sqrt(60.0 * 60 + 40 * 40 + 10 * 10)));
    const Json& p = stepResult(r, "f10")["datum"];
    CHECK(std::abs(p["direction"]["z"].get<double>()) == doctest::Approx(1.0));
    CHECK(p["origin"]["z"].get<double>() == doctest::Approx(10.0));
}

TEST_CASE("construction points cancel: a cancel at any check ends the rebuild with cancelled, and the same model builds the document afterwards") {
    Client c;
    const Json doc = boxDocument(Json::array(
        {atStep("f3", vertexRef("b1", "f2:end:p3")), twoCurvesStep("f4", edgeRef("b1", "f2:end:l2"), edgeRef("b1", "f2:end:l3")),
         threePlanesStep("f5", faceRef("b1", "f2:end"), faceRef("b1", "f2:side:l2"), faceRef("b1", "f2:side:l1")), curvePlaneStep("f6", edgeRef("b1", "f2:lateral:p4"), faceRef("b1", "f2:end")),
         alongPathStep("f7", Json::array({edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l2")}), distance(70))}));
    Json msg{{"revision", 1}, {"document", doc}, {"purpose", "commit"}};
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);

    int total = 0;
    {
        model::Model m;
        const auto answer = m.sync(command, [&total] { return ++total, false; });
        REQUIRE(answer.message.steps.size() == 7);
        for (const auto& s : answer.message.steps) REQUIRE(s.state == "ok");
    }
    REQUIRE(total > 7);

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
        REQUIRE(answer.message.steps.size() == 7);
        for (const auto& s : answer.message.steps) CHECK(s.state == "ok");
    }
}

TEST_CASE("construction points fuzz: 20 random pairs of box edges give the crossing a formula gives, or a named refusal") {
    Client c;
    std::mt19937 rng(20261207u);
    const std::size_t count = sizeof kEdges / sizeof kEdges[0];
    std::vector<std::pair<std::size_t, std::size_t>> picks;
    Json steps = Json::array();
    for (int i = 0; i < 20; ++i) {
        const std::size_t a = std::uniform_int_distribution<std::size_t>(0, count - 1)(rng), b = std::uniform_int_distribution<std::size_t>(0, count - 1)(rng);
        picks.emplace_back(a, b);
        steps.push_back(twoCurvesStep("f" + std::to_string(3 + i), edgeRef("b1", kEdges[a].name), edgeRef("b1", kEdges[b].name)));
    }
    const Reply r = c.sync(boxDocument(steps));
    REQUIRE(r.header["type"] == "modelResult");
    int crossing = 0, refused = 0;
    for (int i = 0; i < 20; ++i) {
        const BoxEdge& a = kEdges[picks[static_cast<std::size_t>(i)].first];
        const BoxEdge& b = kEdges[picks[static_cast<std::size_t>(i)].second];
        const std::string id = "f" + std::to_string(3 + i);
        INFO("step " << id << ": " << a.name << " x " << b.name << ": " << stepResult(r, id).dump());
        const gp_Vec cross = a.along.Crossed(b.along);
        const gp_Vec between(a.at, b.at);
        const bool parallel = cross.Magnitude() < 1e-9 * a.along.Magnitude() * b.along.Magnitude();
        const bool skew = !parallel && std::abs(between.Dot(cross)) / cross.Magnitude() > 1e-6;
        if (parallel || skew) {
            CHECK(stateOf(r, id) == "error");
            CHECK(problemOf(r, id) == "datum_degenerate");
            CHECK(stepResult(r, id)["problem"]["reason"] == (!parallel ? "curves_skew" : between.Crossed(a.along).Magnitude() < 1e-6 * a.along.Magnitude() ? "curves_identical" : "curves_parallel"));
            ++refused;
            continue;
        }
        // p1 + t d1 with t = ((p2 - p1) x d2) . (d1 x d2) / |d1 x d2|^2.
        const double t = between.Crossed(b.along).Dot(cross) / cross.SquareMagnitude();
        const gp_Pnt expected = a.at.Translated(a.along * t);
        checkPointAt(r, id, expected.X(), expected.Y(), expected.Z(), 1e-9);
        ++crossing;
    }
    INFO(crossing << " crossings, " << refused << " refused");
    CHECK(crossing >= 5);
    CHECK(refused >= 5);
}

TEST_CASE("construction points fuzz: 20 random triples of box faces and 20 random edge and face pairs give the point a formula gives, or a named refusal") {
    Client c;
    std::mt19937 rng(20261208u);
    const std::size_t faces = sizeof kFaces / sizeof kFaces[0], edges = sizeof kEdges / sizeof kEdges[0];
    const auto pickFace = [&] { return std::uniform_int_distribution<std::size_t>(0, faces - 1)(rng); };
    const auto pickEdge = [&] { return std::uniform_int_distribution<std::size_t>(0, edges - 1)(rng); };
    std::vector<std::vector<std::size_t>> triples;
    std::vector<std::pair<std::size_t, std::size_t>> pairs;
    Json steps = Json::array();
    for (int i = 0; i < 20; ++i) {
        triples.push_back({pickFace(), pickFace(), pickFace()});
        steps.push_back(threePlanesStep("f" + std::to_string(3 + i), faceRef("b1", kFaces[triples.back()[0]].name), faceRef("b1", kFaces[triples.back()[1]].name),
                                        faceRef("b1", kFaces[triples.back()[2]].name)));
    }
    for (int i = 0; i < 20; ++i) {
        pairs.emplace_back(pickEdge(), pickFace());
        steps.push_back(curvePlaneStep("f" + std::to_string(23 + i), edgeRef("b1", kEdges[pairs.back().first].name), faceRef("b1", kFaces[pairs.back().second].name)));
    }
    const Reply r = c.sync(boxDocument(steps));
    REQUIRE(r.header["type"] == "modelResult");

    int met = 0, apart = 0;
    for (int i = 0; i < 20; ++i) {
        const auto& t = triples[static_cast<std::size_t>(i)];
        const std::string id = "f" + std::to_string(3 + i);
        INFO("step " << id << ": " << kFaces[t[0]].name << ", " << kFaces[t[1]].name << ", " << kFaces[t[2]].name << ": " << stepResult(r, id).dump());
        // The planes of the box are axis-aligned: they meet in one point exactly when the three stand on three different axes.
        if (kFaces[t[0]].axis == kFaces[t[1]].axis || kFaces[t[0]].axis == kFaces[t[2]].axis || kFaces[t[1]].axis == kFaces[t[2]].axis) {
            CHECK(problemOf(r, id) == "datum_degenerate");
            CHECK(stepResult(r, id)["problem"]["reason"] == "three_planes_two_parallel");
            ++apart;
            continue;
        }
        double xyz[3] = {0, 0, 0};
        for (const std::size_t f : t) xyz[kFaces[f].axis] = kFaces[f].at;
        checkPointAt(r, id, xyz[0], xyz[1], xyz[2], 1e-9);
        ++met;
    }
    INFO(met << " points, " << apart << " refused");
    CHECK(met >= 2);
    CHECK(apart >= 5);

    int cut = 0, missed = 0;
    for (int i = 0; i < 20; ++i) {
        const BoxEdge& e = kEdges[pairs[static_cast<std::size_t>(i)].first];
        const BoxFace& f = kFaces[pairs[static_cast<std::size_t>(i)].second];
        const std::string id = "f" + std::to_string(23 + i);
        INFO("step " << id << ": " << e.name << " x " << f.name << ": " << stepResult(r, id).dump());
        // The line meets the plane exactly when it does not run parallel to it; it lies in it when it also starts in it.
        const double rate = along(e.along, f.axis);
        if (std::abs(rate) < 1e-12) {
            CHECK(problemOf(r, id) == "datum_degenerate");
            CHECK(stepResult(r, id)["problem"]["reason"] == (std::abs(f.at - along(e.at, f.axis)) < 1e-9 ? "curve_in_plane" : "line_parallel_to_plane"));
            ++missed;
            continue;
        }
        const double t = (f.at - along(e.at, f.axis)) / rate;
        const gp_Pnt expected = e.at.Translated(e.along * t);
        checkPointAt(r, id, expected.X(), expected.Y(), expected.Z(), 1e-9);
        ++cut;
    }
    INFO(cut << " points, " << missed << " refused");
    CHECK(cut >= 5);
    CHECK(missed >= 5);
}
