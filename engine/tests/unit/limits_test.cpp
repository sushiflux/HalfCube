// The model limits (protocol constants maxModelExtentMm, maxSketchConstraints, maxSketchGeometry): every length and
// coordinate of a sketch or a document is refused beyond them with limit_exceeded and its LimitDetail, a non-finite value
// with bad_document, all before the solver or the geometry kernel runs; geometry that a solve or a face extrusion carries
// beyond the extent fails with the problem extent_exceeded. Also the guards of the float-to-int conversions.
#include "core/engine.hpp"
#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "model/document.hpp"
#include "sketch/sketch_solver.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <limits>
#include <string>
#include <vector>

using namespace hc;

namespace {

constexpr double kLimit = static_cast<double>(protocol::kMaxModelExtentMm);

class CaptureOutput : public Output {
public:
    void send(const std::string& header, const std::vector<std::uint8_t>* /*payload*/) override { replies.push_back(Json::parse(header)); }
    std::vector<Json> replies;
};

class Client {
public:
    Client() : engine_(out_, EngineOptions{}) {
        call(Json{{"type", "hello"}, {"protocol", protocol::kVersion}, {"protocolId", protocol::kProtocolId}, {"client", "unit test"}});
    }
    Json call(Json msg) {
        msg["id"] = ++id_;
        engine_.receive(msg.dump(), {});
        while (engine_.runNext(false)) {
        }
        REQUIRE_FALSE(out_.replies.empty());
        return out_.replies.back();
    }
    Json solve(const Json& sketch, Json extra = Json::object()) {
        Json msg{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}};
        for (auto it = extra.begin(); it != extra.end(); ++it) msg[it.key()] = it.value();
        return call(msg);
    }
    Json sync(const Json& document) {
        return call(Json{{"type", "model.sync"}, {"revision", ++revision_}, {"document", document}, {"purpose", "commit"}});
    }

private:
    CaptureOutput out_;
    Engine engine_;
    std::int64_t id_ = 0;
    std::int64_t revision_ = 0;
};

Json mm(double v) { return Json{{"value", v}, {"unit", "mm"}}; }
Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }
Json point(const std::string& id, double x, double y) { return Json{{"id", id}, {"x", x}, {"y", y}}; }
Json line(const std::string& id, const std::string& a, const std::string& b) { return Json{{"id", id}, {"p1", a}, {"p2", b}, {"construction", false}}; }
Json circle(const std::string& id, const std::string& center, double r) { return Json{{"id", id}, {"center", center}, {"radius", r}, {"construction", false}}; }
Json constraint(const std::string& id, const std::string& kind, std::vector<std::string> refs) { return Json{{"id", id}, {"kind", kind}, {"refs", refs}}; }
Json dimension(const std::string& id, const std::string& kind, std::vector<std::string> refs, Json value, bool driving = true) {
    return Json{{"id", id}, {"kind", kind}, {"refs", refs}, {"value", value}, {"driving", driving}, {"label", {{"x", 0.0}, {"y", 0.0}}}};
}
Json sketchOf(Json points, Json lines = Json::array(), Json circles = Json::array(), Json constraints = Json::array()) {
    return Json{{"points", std::move(points)}, {"lines", std::move(lines)}, {"circles", std::move(circles)}, {"constraints", std::move(constraints)}};
}

// A fully determined square of side `size` with its corner p1 at (x0, y0).
Json square(double size, double x0 = 0.0, double y0 = 0.0) {
    return sketchOf(Json::array({point("p1", x0, y0), point("p2", x0 + size, y0), point("p3", x0 + size, y0 + size), point("p4", x0, y0 + size)}),
                  Json::array({line("l1", "p1", "p2"), line("l2", "p2", "p3"), line("l3", "p3", "p4"), line("l4", "p4", "p1")}), Json::array(),
                  Json::array({constraint("k1", "horizontal", {"l1"}), constraint("k2", "horizontal", {"l3"}), constraint("k3", "vertical", {"l2"}),
                               constraint("k4", "vertical", {"l4"}), dimension("d1", "distance", {"l1"}, mm(size)),
                               dimension("d2", "distance", {"l2"}, mm(size)), constraint("k5", "fix", {"p1"})}));
}

Json sketchStep(const std::string& id, const Json& s) {
    return Json{{"id", id}, {"type", "sketch"}, {"name", id}, {"component", "root"}, {"visible", true},
                {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"sketch", s}};
}
Json profileExtrude(const std::string& id, const std::string& sk, const std::string& region, double distance, const std::string& extent = "oneSide") {
    return Json{{"id", id}, {"type", "extrude"}, {"name", id}, {"component", "root"}, {"profile", {{"sketch", sk}, {"region", region}}},
                {"extent", extent}, {"distance", mm(distance)}, {"operation", "newBody"}, {"body", "b1"}};
}
Json faceExtrude(const std::string& id, const std::string& face, double distance) {
    return Json{{"id", id}, {"type", "extrude"}, {"name", id}, {"component", "root"}, {"face", {{"body", "b1"}, {"face", face}}},
                {"extent", "oneSide"}, {"distance", mm(distance)}, {"operation", "join"}, {"body", "b1"}};
}
Json document(Json timeline, Json parameters = Json::array()) {
    return Json{{"format", 1},
                {"documentId", "doc-limits"},
                {"settings", {{"lengthUnit", "mm"}}},
                {"nextId", 100},
                {"parameters", std::move(parameters)},
                {"components", Json::array({{{"id", "root"}, {"name", "Teil"}, {"bodies", Json::array({{{"id", "b1"}, {"name", "B"}, {"createdBy", "f2"}, {"visible", true}}})}}})},
                {"timeline", std::move(timeline)}};
}
// A square sketch f1 extruded by f2 into body b1.
Json squareDocument(double size, double distance, const std::string& extent = "oneSide", const Json& parameters = Json::array()) {
    return document(Json::array({sketchStep("f1", square(size)), profileExtrude("f2", "f1", "l1,l2,l3,l4", distance, extent)}), parameters);
}

void checkLimitError(const Json& r, const std::string& what, double actual, double allowed) {
    REQUIRE(r["type"] == "error");
    CHECK(r["code"] == protocol::err::kLimitExceeded);
    REQUIRE(r.contains("limit"));
    CHECK(r["limit"]["what"] == what);
    CHECK(r["limit"]["actual"].get<double>() == doctest::Approx(actual));
    CHECK(r["limit"]["allowed"].get<double>() == allowed);
}

Json stepOf(const Json& r, const std::string& id) {
    for (const auto& s : r["steps"])
        if (s["featureId"] == id) return s;
    FAIL("step " << id << " missing");
    return {};
}

} // namespace

TEST_CASE("limits: the protocol constants are the owner's decision of 2026-11-29") {
    CHECK(protocol::kMaxModelExtentMm == 500000u);
    CHECK(protocol::kMaxSketchConstraints == 10000u);
    CHECK(protocol::kMaxSketchGeometry == 10000u);
    // The owner's decision of 2026-11-30: projected geometry of a face sketch has its own limit of the same size.
    CHECK(protocol::kMaxProjectedGeometry == 10000u);
    CHECK(protocol::kMaxProjectedReachMm == 2u * protocol::kMaxModelExtentMm);
}

TEST_CASE("limits: point coordinates at the model extent pass, beyond it sketch.solve refuses them") {
    Client c;
    SUBCASE("500000 mm passes") {
        const Json r = c.solve(sketchOf(Json::array({point("p1", kLimit, -kLimit)})));
        CHECK(r["type"] == "sketchSolveResult");
        CHECK(r["status"] == "solved");
    }
    SUBCASE("500000.001 mm is refused") {
        const Json r = c.solve(sketchOf(Json::array({point("p1", 0.0, kLimit + 0.001)})));
        checkLimitError(r, "modelExtent", kLimit + 0.001, kLimit);
        CHECK(r["message"].get<std::string>().find("sketch.points[0].y (p1)") != std::string::npos);
        CHECK(r["message"].get<std::string>().find("500000 mm (500 m)") != std::string::npos);
    }
    SUBCASE("-500000.001 mm is refused with its absolute value") {
        checkLimitError(c.solve(sketchOf(Json::array({point("p1", -kLimit - 0.001, 0.0)}))), "modelExtent", kLimit + 0.001, kLimit);
    }
    SUBCASE("1e170 mm is refused") {
        checkLimitError(c.solve(sketchOf(Json::array({point("p1", 1e170, 0.0)}))), "modelExtent", 1e170, kLimit);
    }
}

TEST_CASE("limits: circle radii and length dimensions at the extent pass, beyond it they are refused") {
    Client c;
    SUBCASE("a circle of radius 500000 mm at the origin is solved and gets its region quickly") {
        const Json r = c.solve(sketchOf(Json::array({point("p1", 0.0, 0.0)}), Json::array(), Json::array({circle("c1", "p1", kLimit)})),
                               Json{{"diagnose", true}, {"profiles", true}});
        REQUIRE(r["type"] == "sketchSolveResult");
        CHECK(r["status"] == "solved");
        REQUIRE(r["profiles"].size() == 1);
        // The fill deflection follows the region size: before, the fixed 0.05 mm took 1.4 s for this circle.
        CHECK(r["profilesMs"].get<double>() < 500.0);
        MESSAGE("500 m circle profile: " << r["profilesMs"].get<double>() << " ms, " << r["profiles"][0]["fill"]["triangleCount"] << " triangles");
    }
    SUBCASE("radius 500000.001 mm is refused") {
        checkLimitError(c.solve(sketchOf(Json::array({point("p1", 0.0, 0.0)}), Json::array(), Json::array({circle("c1", "p1", kLimit + 0.001)}))),
                        "modelExtent", kLimit + 0.001, kLimit);
    }
    SUBCASE("radius 1e170 mm is refused before any kernel call (it crashed OCCT)") {
        checkLimitError(c.solve(sketchOf(Json::array({point("p1", 0.0, 0.0)}), Json::array(), Json::array({circle("c1", "p1", 1e170)})),
                                Json{{"diagnose", true}, {"profiles", true}}),
                        "modelExtent", 1e170, kLimit);
    }
    const Json ends = Json::array({point("p1", 0.0, 0.0), point("p2", 100.0, 0.0)});
    const Json oneLine = Json::array({line("l1", "p1", "p2")});
    SUBCASE("a length dimension of 500000 mm passes") {
        const Json r = c.solve(sketchOf(ends, oneLine, Json::array(), Json::array({constraint("k1", "coincident", {"p1", "@origin"}), constraint("k2", "horizontal", {"l1"}),
                                                                                 dimension("d1", "distance", {"l1"}, mm(kLimit))})));
        REQUIRE(r["type"] == "sketchSolveResult");
        CHECK(r["status"] == "solved");
    }
    SUBCASE("a length dimension of 500000.001 mm is refused, also a reference dimension and a negative distanceX") {
        checkLimitError(c.solve(sketchOf(ends, oneLine, Json::array(), Json::array({dimension("d1", "distance", {"l1"}, mm(kLimit + 0.001))}))), "modelExtent",
                        kLimit + 0.001, kLimit);
        checkLimitError(c.solve(sketchOf(ends, oneLine, Json::array(), Json::array({dimension("d1", "distance", {"l1"}, mm(kLimit + 0.001), false)}))),
                        "modelExtent", kLimit + 0.001, kLimit);
        checkLimitError(c.solve(sketchOf(ends, oneLine, Json::array(), Json::array({dimension("d1", "distanceX", {"p1", "p2"}, mm(-kLimit - 0.001))}))),
                        "modelExtent", kLimit + 0.001, kLimit);
    }
    SUBCASE("a diameter of 1e170 mm is refused") {
        checkLimitError(c.solve(sketchOf(Json::array({point("p1", 0.0, 0.0)}), Json::array(), Json::array({circle("c1", "p1", 5.0)}),
                                       Json::array({dimension("d1", "diameter", {"c1"}, mm(1e170))}))),
                        "modelExtent", 1e170, kLimit);
    }
    SUBCASE("angles are no lengths: an angle of 600000 degrees is no limit_exceeded") {
        const Json r = c.solve(sketchOf(ends, oneLine, Json::array(), Json::array({dimension("d1", "angle", {"@axisU", "l1"}, deg(600000.0))})));
        CHECK(r["type"] == "sketchSolveResult");
    }
}

TEST_CASE("limits: drag targets beyond the extent are refused") {
    Client c;
    const Json s = sketchOf(Json::array({point("p1", 0.0, 0.0)}));
    const Json ok = c.solve(s, Json{{"drag", {{"points", Json::array({{{"id", "p1"}, {"x", kLimit}, {"y", 0.0}}})}}}});
    REQUIRE(ok["type"] == "sketchSolveResult");
    CHECK(ok["status"] == "solved");
    checkLimitError(c.solve(s, Json{{"drag", {{"points", Json::array({{{"id", "p1"}, {"x", 0.0}, {"y", kLimit + 0.001}}})}}}}), "modelExtent", kLimit + 0.001,
                    kLimit);
}

TEST_CASE("limits: 10000 constraints pass, 10001 are refused before the solver runs") {
    Client c;
    // Reference dimensions never reach planegcs, so 10000 of them solve at once; the limit counts them anyway.
    const auto many = [](std::size_t n) {
        Json list = Json::array();
        for (std::size_t i = 0; i < n; ++i) list.push_back(dimension("d" + std::to_string(i), "distance", {"p1", "p2"}, mm(1.0), false));
        return sketchOf(Json::array({point("p1", 0.0, 0.0), point("p2", 3.0, 4.0)}), Json::array(), Json::array(), list);
    };
    const Json passed = c.solve(many(protocol::kMaxSketchConstraints), Json{{"diagnose", false}});
    REQUIRE(passed["type"] == "sketchSolveResult");
    CHECK(passed["status"] == "solved");
    CHECK(passed["reference"]["d9999"].get<double>() == doctest::Approx(5.0));
    const Json refused = c.solve(many(protocol::kMaxSketchConstraints + 1));
    checkLimitError(refused, "sketchConstraints", 10001.0, 10000.0);
    CHECK(refused["message"].get<std::string>().find("sketch.constraints has 10001 constraints and dimensions") != std::string::npos);

    // The same in a document: checkDocument refuses it before anything is rebuilt.
    checkLimitError(c.sync(document(Json::array({sketchStep("f1", many(protocol::kMaxSketchConstraints + 1))}))), "sketchConstraints", 10001.0, 10000.0);
}

TEST_CASE("limits: 10000 points, lines and circles pass, 10001 are refused") {
    Client c;
    const auto points = [](std::size_t n) {
        Json list = Json::array();
        for (std::size_t i = 0; i < n; ++i) list.push_back(point("p" + std::to_string(i), static_cast<double>(i), 0.0));
        return sketchOf(list);
    };
    const Json passed = c.solve(points(protocol::kMaxSketchGeometry), Json{{"diagnose", false}});
    REQUIRE(passed["type"] == "sketchSolveResult");
    CHECK(passed["status"] == "solved");
    checkLimitError(c.solve(points(protocol::kMaxSketchGeometry + 1)), "sketchGeometry", 10001.0, 10000.0);
}

TEST_CASE("limits: model.sync refuses lengths beyond the extent in the document before rebuilding") {
    Client c;
    SUBCASE("an extrusion of exactly 500000 mm builds its body (the extent check of the body has slack for its bounding box)") {
        const Json r = c.sync(squareDocument(10.0, kLimit));
        REQUIRE(r["type"] == "modelResult");
        CHECK(r["outcome"] == "ok");
        CHECK(r["bodies"].size() == 1);
    }
    SUBCASE("a symmetric extrusion with a total thickness of 500000 mm builds") {
        const Json r = c.sync(squareDocument(10.0, kLimit, "symmetric"));
        REQUIRE(r["type"] == "modelResult");
        CHECK(r["outcome"] == "ok");
    }
    SUBCASE("500000.001 mm is refused, one side or symmetric") {
        const Json r = c.sync(squareDocument(10.0, kLimit + 0.001));
        checkLimitError(r, "modelExtent", kLimit + 0.001, kLimit);
        CHECK(r["message"].get<std::string>().find("document.timeline[1].distance.value (f2)") != std::string::npos);
        checkLimitError(c.sync(squareDocument(10.0, -kLimit - 0.001, "symmetric")), "modelExtent", kLimit + 0.001, kLimit);
    }
    SUBCASE("1e170 mm is refused") { checkLimitError(c.sync(squareDocument(10.0, 1e170)), "modelExtent", 1e170, kLimit); }
    SUBCASE("a sketch radius of 1e170 mm with an extrusion is refused before OCCT (it crashed the engine)") {
        const Json s = sketchOf(Json::array({point("p1", 0.0, 0.0)}), Json::array(), Json::array({circle("c1", "p1", 1e170)}));
        const Json r = c.sync(document(Json::array({sketchStep("f1", s), profileExtrude("f2", "f1", "c1", 10.0)})));
        checkLimitError(r, "modelExtent", 1e170, kLimit);
        CHECK(r["message"].get<std::string>().find("document.timeline[0].sketch.circles[0].radius (c1)") != std::string::npos);
    }
    SUBCASE("a length parameter beyond the extent is refused, an angle parameter is not") {
        const Json lengthParameter = Json::array({{{"id", "x1"}, {"name", "L"}, {"value", mm(kLimit + 0.001)}}});
        checkLimitError(c.sync(squareDocument(10.0, 5.0, "oneSide", lengthParameter)), "modelExtent", kLimit + 0.001, kLimit);
        const Json angleParameter = Json::array({{{"id", "x1"}, {"name", "A"}, {"value", deg(kLimit + 1.0)}}});
        CHECK(c.sync(squareDocument(10.0, 5.0, "oneSide", angleParameter))["type"] == "modelResult");
    }
}

TEST_CASE("limits: a solution that leaves the extent is not solved (extent_exceeded), the document is not rebuilt from it") {
    Client c;
    // Every value is within the limit, but the dimensions add up to 800000 mm.
    const Json chain = sketchOf(Json::array({point("p1", 0.0, 0.0), point("p2", 10.0, 0.0), point("p3", 20.0, 0.0)}), Json::array(), Json::array(),
                              Json::array({constraint("k1", "coincident", {"p1", "@origin"}), dimension("d1", "distanceX", {"p1", "p2"}, mm(400000.0)),
                                           dimension("d2", "distanceX", {"p2", "p3"}, mm(400000.0))}));
    const Json r = c.solve(chain, Json{{"diagnose", true}, {"profiles", true}});
    REQUIRE(r["type"] == "sketchSolveResult");
    CHECK(r["status"] == "failed");
    REQUIRE(r.contains("problem"));
    CHECK(r["problem"]["code"] == protocol::problem::kExtentExceeded);
    CHECK(r["problem"]["refs"] == Json::array({"p3"}));
    CHECK(r["problem"]["values"]["extent"].get<double>() == doctest::Approx(800000.0));
    CHECK(r["problem"]["values"]["allowed"].get<double>() == kLimit);
    // The geometry comes back as sent and there are no regions.
    for (const auto& p : r["points"])
        if (p["id"] == "p3") CHECK(p["x"].get<double>() == 20.0);
    CHECK(r["profiles"].empty());

    SUBCASE("a circle counts with its rim") {
        const Json rim = sketchOf(Json::array({point("p1", 400000.0, 0.0)}), Json::array(), Json::array({circle("c1", "p1", 200000.0)}));
        const Json rr = c.solve(rim, Json{{"diagnose", true}, {"profiles", true}});
        CHECK(rr["status"] == "failed");
        CHECK(rr["problem"]["code"] == protocol::problem::kExtentExceeded);
        CHECK(rr["problem"]["refs"] == Json::array({"c1"}));
        CHECK(rr["problem"]["values"]["extent"].get<double>() == doctest::Approx(600000.0));
    }
    SUBCASE("in model.sync the sketch step fails and its extrusion is upstream_failed") {
        const Json m = c.sync(document(Json::array({sketchStep("f1", chain), profileExtrude("f2", "f1", "l1,l2,l3,l4", 10.0)})));
        REQUIRE(m["type"] == "modelResult");
        CHECK(stepOf(m, "f1")["problem"]["code"] == protocol::problem::kExtentExceeded);
        CHECK(stepOf(m, "f2")["problem"]["code"] == protocol::problem::kUpstreamFailed);
        CHECK(m["bodies"].empty());
    }
}

TEST_CASE("limits: a face extruded beyond the extent builds nothing (extent_exceeded)") {
    Client c;
    // The box ends exactly at z = 500000; its top face extruded further leaves the extent.
    const Json r = c.sync(document(Json::array({sketchStep("f1", square(10.0)), profileExtrude("f2", "f1", "l1,l2,l3,l4", kLimit), faceExtrude("f3", "f2:end", 1.0)})));
    REQUIRE(r["type"] == "modelResult");
    CHECK(stepOf(r, "f2")["state"] == "ok");
    const Json f3 = stepOf(r, "f3");
    CHECK(f3["state"] == "error");
    CHECK(f3["problem"]["code"] == protocol::problem::kExtentExceeded);
    CHECK(f3["problem"]["values"]["extent"].get<double>() == doctest::Approx(kLimit + 1.0).epsilon(1e-6));
    // The body stays as the step before left it.
    CHECK(r["bodies"].size() == 1);

    // Back into the material is fine.
    const Json inward = c.sync(document(Json::array({sketchStep("f1", square(10.0)), profileExtrude("f2", "f1", "l1,l2,l3,l4", kLimit), faceExtrude("f3", "f2:start", 5.0)})));
    CHECK(stepOf(inward, "f3")["state"] == "ok");
}

TEST_CASE("limits: non-finite values are refused as bad_document by the C++ entry points") {
    const double inf = std::numeric_limits<double>::infinity();
    const double nan = std::numeric_limits<double>::quiet_NaN();
    for (const double bad : {inf, -inf, nan}) {
        CAPTURE(bad);
        sketch::Sketch s;
        s.points.push_back({"p1", bad, 0.0, false});
        CHECK_THROWS_AS(sketch::solve(s), sketch::SketchError);
        try {
            sketch::solve(s);
        } catch (const sketch::SketchLimitError&) {
            FAIL("a non-finite value is no limit: limit_exceeded needs a finite actual value");
        } catch (const sketch::SketchError& e) {
            CHECK(std::string(e.what()).find("not a finite number") != std::string::npos);
        }

        sketch::Sketch r;
        r.points.push_back({"p1", 0.0, 0.0, false});
        r.circles.push_back({"c1", "p1", bad, false});
        CHECK_THROWS_AS(sketch::solve(r), sketch::SketchError);

        sketch::Sketch d;
        d.points.push_back({"p1", 0.0, 0.0, false});
        d.points.push_back({"p2", 1.0, 0.0, false});
        sketch::Constraint dim;
        dim.id = "d1";
        dim.type = sketch::ConstraintType::Distance;
        dim.refs = {"p1", "p2"};
        dim.value = bad;
        d.constraints.push_back(dim);
        CHECK_THROWS_AS(sketch::solve(d), sketch::SketchError);

        // The document check: the parser already refuses non-finite numbers (bad_message), so build the document directly.
        protocol::ModelSyncCommand command;
        protocol::parse(Json{{"revision", 1}, {"document", squareDocument(10.0, 5.0)}, {"purpose", "commit"}}, command);
        protocol::HalfCubeDocument doc = command.document;
        std::get<protocol::ExtrudeFeature>(doc.timeline[1]).distance.value = bad;
        try {
            model::checkDocument(doc);
            FAIL("checkDocument accepted a non-finite distance");
        } catch (const EngineError& e) {
            CHECK(e.code() == protocol::err::kBadDocument);
            CHECK(std::string(e.what()).find("not a finite number") != std::string::npos);
        }
        doc = command.document;
        std::get<protocol::SketchFeature>(doc.timeline[0]).sketch.points[2].y = bad;
        CHECK_THROWS_AS(model::checkDocument(doc), EngineError);
    }
}

TEST_CASE("limits: checkModelExtent at the boundary") {
    CHECK_NOTHROW(model::checkModelExtent(kLimit, "x"));
    CHECK_NOTHROW(model::checkModelExtent(-kLimit, "x"));
    CHECK_NOTHROW(model::checkModelExtent(0.0, "x"));
    for (const double v : {kLimit + 0.001, -kLimit - 0.001, 1e170, -1e308}) {
        CAPTURE(v);
        try {
            model::checkModelExtent(v, "where");
            FAIL("accepted");
        } catch (const EngineError& e) {
            CHECK(e.code() == protocol::err::kLimitExceeded);
            REQUIRE(e.limit().has_value());
            CHECK(e.limit()->what == "modelExtent");
            CHECK(e.limit()->actual == std::abs(v));
            CHECK(e.limit()->allowed == kLimit);
        }
    }
}

TEST_CASE("limits: a drag step length that makes the step count infinite does not reach the int conversion") {
    sketch::Sketch s;
    s.points.push_back({"p1", 0.0, 0.0, false});
    sketch::SolveOptions options;
    options.drag.push_back({"p1", 10.0, 0.0});
    // 10 mm / 1e-320 mm is infinite as a double; the count is clamped before it becomes an int.
    options.maxDragStepMm = 1e-320;
    const sketch::SolveResult r = sketch::solve(s, options);
    CHECK(r.status == sketch::SolveStatus::Solved);
    REQUIRE(r.drag.has_value());
    CHECK(r.drag->steps == options.maxDragSteps);
    CHECK(r.geometry.points[0].x == doctest::Approx(10.0));
}

TEST_CASE("limits: the frame of a face sketch is refused beyond the extent, its projected geometry only beyond maxProjectedReachMm") {
    Client c;
    const Json plane{{"kind", "bodyFace"}, {"face", {{"body", "b1"}, {"face", "f2:end"}}}, {"up", {{"x", 0}, {"y", 1}, {"z", 0}}}};
    const auto frameAt = [](double z) {
        return Json{{"origin", {{"x", 0}, {"y", 0}, {"z", z}}}, {"u", {{"x", 1}, {"y", 0}, {"z", 0}}}, {"v", {{"x", 0}, {"y", 1}, {"z", 0}}},
                    {"normal", {{"x", 0}, {"y", 0}, {"z", 1}}}};
    };
    const Json sketch{{"points", Json::array({point("p1", 1, 1)})}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    const Json atLimit = c.solve(sketch, Json{{"plane", plane}, {"frame", frameAt(kLimit)}});
    CHECK(atLimit["type"] == "sketchSolveResult");
    const Json beyond = c.solve(sketch, Json{{"plane", plane}, {"frame", frameAt(kLimit + 1.0)}});
    CHECK(beyond["code"] == "limit_exceeded");
    CHECK(beyond["limit"]["what"] == "modelExtent");
    CHECK(beyond["message"].get<std::string>().find("frame.origin.z") != std::string::npos);

    // Projected geometry is exempt from the extent in sketch coordinates (a face within it reaches up to sqrt(3) times it from the
    // frame origin); only beyond maxProjectedReachMm it is nothing a model.sync answers.
    const double reach = static_cast<double>(protocol::kMaxProjectedReachMm);
    Json projected{{"points", Json::array({point("@vertex:a", kLimit + 1.0, 0)})}, {"lines", Json::array()}, {"circles", Json::array()}, {"arcs", Json::array()}};
    const Json beyondExtent = c.solve(sketch, Json{{"plane", plane}, {"frame", frameAt(0)}, {"projected", projected}});
    CHECK(beyondExtent["type"] == "sketchSolveResult");
    projected["points"][0]["x"] = reach;
    CHECK(c.solve(sketch, Json{{"plane", plane}, {"frame", frameAt(0)}, {"projected", projected}})["type"] == "sketchSolveResult");
    projected["points"][0]["x"] = reach + 1.0;
    const Json far = c.solve(sketch, Json{{"plane", plane}, {"frame", frameAt(0)}, {"projected", projected}});
    CHECK(far["code"] == "bad_message");
    CHECK(far["message"].get<std::string>().find("projected.points[0].x") != std::string::npos);
}
