// Bodies at a place (OccurrencePlace) in the inspecting commands: inspect.measure with aAt and bAt, inspect.interference and inspect.sectionProperties with at.
// Distances, volumes and centres are compared with formulas, a body placed twice is measured against itself, and every command without a place answers as before.
#include "inspect/inspect_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <limits>
#include <numbers>
#include <string>

using namespace hc;
using namespace hc::testing;

namespace {

Json vec(double x, double y, double z) { return Json{{"x", x}, {"y", y}, {"z", z}}; }
Json place(double x, double y, double z, Json turn = Json{{"x", 0.0}, {"y", 0.0}, {"z", 0.0}, {"w", 1.0}}) { return Json{{"move", vec(x, y, z)}, {"turn", turn}}; }
Json aboutZ(double degrees) {
    const double half = degrees * std::numbers::pi / 360.0;
    return Json{{"x", 0.0}, {"y", 0.0}, {"z", std::sin(half)}, {"w", std::cos(half)}};
}

// A cube of 10 mm (b1) with a corner at the origin.
struct Cube {
    InspectClient c;
    Reply synced;
    Cube() : synced(c.sync(boxDocument(Json::array(), Json::array(), rectangle(10.0, 10.0)))) { REQUIRE_MESSAGE(synced.header["outcome"] == "ok", synced.header.dump()); }

    // The face whose outward normal is the given one.
    std::string face(double x, double y, double z) {
        for (const Json& f : bodyResult(synced, "b1")["faces"]) {
            const Json item = measure(Json{{"a", faceRef(f["name"])}}).header["a"];
            if (std::abs(item["direction"]["x"].get<double>() - x) + std::abs(item["direction"]["y"].get<double>() - y) + std::abs(item["direction"]["z"].get<double>() - z) < 1e-9) return f["name"];
        }
        FAIL("no such face");
        return {};
    }
    static Json bodyRef() { return Json{{"kind", "body"}, {"body", "b1"}}; }
    static Json faceRef(const std::string& name) { return Json{{"kind", "bodyFace"}, {"face", {{"body", "b1"}, {"face", name}}}}; }
    Reply measure(Json msg) {
        msg["type"] = "inspect.measure";
        return c.call(msg);
    }
    std::string code(Json msg) {
        const Reply r = c.call(std::move(msg));
        return r.header["type"] == "error" ? r.header["code"].get<std::string>() : std::string("ok");
    }
};

void near(const Json& p, double x, double y, double z) {
    CHECK(p["x"].get<double>() == doctest::Approx(x).epsilon(1e-9));
    CHECK(p["y"].get<double>() == doctest::Approx(y).epsilon(1e-9));
    CHECK(p["z"].get<double>() == doctest::Approx(z).epsilon(1e-9));
}

} // namespace

TEST_CASE("placed bodies: the distance of one body to itself at another place, and of its faces") {
    Cube cube;
    const Reply r = cube.measure({{"a", Cube::bodyRef()}, {"b", Cube::bodyRef()}, {"bAt", place(25, 0, 0)}});
    REQUIRE_MESSAGE(r.header["type"] == "measureResult", r.header.dump());
    CHECK(r.header["pair"]["distance"].get<double>() == doctest::Approx(15.0).epsilon(1e-12));
    CHECK(r.header["pair"]["from"]["x"].get<double>() == doctest::Approx(10.0));
    CHECK(r.header["pair"]["to"]["x"].get<double>() == doctest::Approx(25.0));
    // The corner of the cube turned by 45 degrees about the z axis points to the first one: it stands at y = 20, half a diagonal to each side.
    const Reply turned = cube.measure({{"a", Cube::bodyRef()}, {"b", Cube::bodyRef()}, {"bAt", place(5, 30, 0, aboutZ(45))}});
    CHECK(turned.header["pair"]["distance"].get<double>() == doctest::Approx(20.0).epsilon(1e-12));

    const std::string right = cube.face(1, 0, 0), top = cube.face(0, 0, 1);
    const Reply faces = cube.measure({{"a", Cube::faceRef(right)}, {"b", Cube::faceRef(right)}, {"aAt", place(0, 0, 0)}, {"bAt", place(30, 4, 0, aboutZ(90))}});
    near(faces.header["a"]["direction"], 1, 0, 0);
    near(faces.header["b"]["direction"], 0, 1, 0);
    CHECK(faces.header["b"]["area"].get<double>() == doctest::Approx(100.0));
    CHECK(faces.header["pair"]["angleDeg"].get<double>() == doctest::Approx(90.0));
    // Two faces of the body meet in an edge only when both are at the same place.
    const Reply same = cube.measure({{"a", Cube::faceRef(right)}, {"b", Cube::faceRef(top)}, {"aAt", place(7, 8, 9, aboutZ(30))}, {"bAt", place(7, 8, 9, aboutZ(30))}});
    CHECK(same.header["pair"]["sharedEdgeLength"].get<double>() == doctest::Approx(10.0));
    const Reply apart = cube.measure({{"a", Cube::faceRef(right)}, {"b", Cube::faceRef(top)}, {"aAt", place(7, 8, 9)}, {"bAt", place(7, 8, 30)}});
    CHECK_FALSE(apart.header["pair"].contains("sharedEdgeLength"));
}

TEST_CASE("placed bodies: a place of geometry in coordinates, a turn that is none and a place out of reach are refused") {
    Cube cube;
    const Json point{{"kind", "point"}, {"at", vec(0, 0, 0)}};
    CHECK(cube.code({{"type", "inspect.measure"}, {"a", point}, {"aAt", place(1, 0, 0)}}) == "bad_message");
    CHECK(cube.code({{"type", "inspect.measure"}, {"a", Cube::bodyRef()}, {"bAt", place(1, 0, 0)}}) == "bad_message");
    CHECK(cube.code({{"type", "inspect.measure"}, {"a", Cube::bodyRef()}, {"aAt", place(1, 0, 0, {{"x", 0.0}, {"y", 0.0}, {"z", 0.0}, {"w", 2.0}})}}) == "bad_message");
    CHECK(cube.code({{"type", "inspect.measure"}, {"a", Cube::bodyRef()}, {"aAt", place(1, 0, 0, {{"x", 0.0}, {"y", 0.0}, {"z", 0.0}, {"w", 0.0}})}}) == "bad_message");
    CHECK(cube.code({{"type", "inspect.measure"}, {"a", Cube::bodyRef()}, {"aAt", place(1e9, 0, 0)}}) == "limit_exceeded");
    CHECK(cube.code({{"type", "inspect.interference"}, {"bodies", {"b1", "b1"}}, {"at", Json::array({place(1, 0, 0)})}}) == "bad_message");
    CHECK(cube.code({{"type", "inspect.interference"}, {"bodies", {"b1", "b1"}}}) == "bad_message");
    const Json plane{{"point", vec(0, 0, 5)}, {"normal", vec(0, 0, 1)}};
    CHECK(cube.code({{"type", "inspect.sectionProperties"}, {"bodies", {"b1", "b1"}}, {"plane", plane}}) == "bad_message");
    CHECK(cube.code({{"type", "inspect.sectionProperties"}, {"bodies", {"b1"}}, {"plane", plane}, {"at", Json::array()}}) == "bad_message");
}

TEST_CASE("placed bodies: one body at several places overlaps itself, and the pairs say which entries they are") {
    Cube cube;
    const Json at = Json::array({place(0, 0, 0), place(7, 6, 5), place(100, 0, 0), place(110, 0, 0, aboutZ(0)), place(7, 6, 5)});
    const Reply r = cube.c.call(Json{{"type", "inspect.interference"}, {"bodies", {"b1", "b1", "b1", "b1", "b1"}}, {"at", at}, {"touching", true}});
    REQUIRE_MESSAGE(r.header["type"] == "interferenceResult", r.header.dump());
    REQUIRE(r.header["pairs"].size() == 3);
    const auto entries = [](const Json& p) { return std::pair(p["aEntry"].get<int>(), p["bEntry"].get<int>()); };
    CHECK(entries(r.header["pairs"][0]) == std::pair(0, 1));
    CHECK(r.header["pairs"][0]["volume"].get<double>() == doctest::Approx(3.0 * 4.0 * 5.0).epsilon(1e-9));
    near(r.header["pairs"][0]["bbox"]["min"], 7, 6, 5);
    near(r.header["pairs"][0]["bbox"]["max"], 10, 10, 10);
    CHECK(entries(r.header["pairs"][1]) == std::pair(0, 4));
    // Twice at one place: the whole body, where it lies.
    CHECK(entries(r.header["pairs"][2]) == std::pair(1, 4));
    CHECK(r.header["pairs"][2]["volume"].get<double>() == doctest::Approx(1000.0).epsilon(1e-9));
    near(r.header["pairs"][2]["bbox"]["min"], 7, 6, 5);
    REQUIRE(r.header["touching"].size() == 1);
    CHECK(entries(r.header["touching"][0]) == std::pair(2, 3));
    CHECK(r.header["failed"].empty());
    CHECK(r.header["bodies"].size() == 5);

    // Looking at moved bodies leaves the body as it was: the next model.sync gives the same mesh, byte for byte.
    const Reply again = cube.c.sync(boxDocument(Json::array(), Json::array(), rectangle(10.0, 10.0)));
    CHECK(again.payload == cube.synced.payload);
}

TEST_CASE("placed bodies: the section of a turned and moved body has its area and its centre where the body lies") {
    Cube cube;
    // Turned by 90 degrees about z the cube covers x -10..0: moved by 50 that is 40..50. The plane x = 42 cuts it, not the body where it was built.
    const Reply r = cube.c.call(Json{{"type", "inspect.sectionProperties"}, {"bodies", {"b1", "b1"}}, {"plane", {{"point", vec(42, 0, 0)}, {"normal", vec(1, 0, 0)}}},
                                     {"at", Json::array({place(50, 20, 7, aboutZ(90)), place(0, 0, 0)})}});
    REQUIRE_MESSAGE(r.header["type"] == "sectionPropertiesResult", r.header.dump());
    REQUIRE(r.header["bodies"].size() == 2);
    CHECK(r.header["bodies"][0]["area"].get<double>() == doctest::Approx(100.0).epsilon(1e-9));
    near(r.header["bodies"][0]["center"], 42, 25, 12);
    CHECK(r.header["bodies"][1]["area"].get<double>() == 0.0);
}

TEST_CASE("placed bodies: a command without places answers without entries, as before") {
    InspectClient c;
    const Json doc = boxDocument(Json::array({sketchStep("f3", disc("1", 55, 20, 10)), profileExtrude("f4", "f3", "c1", 20, "newBody", "b2")}), Json::array({body("b2", "f4")}));
    REQUIRE(c.sync(doc).header["outcome"] == "ok");
    const Json msg{{"type", "inspect.interference"}, {"bodies", {"b1", "b2"}}};
    Json plain = c.call(msg).header;
    REQUIRE(plain["pairs"].size() == 1);
    CHECK_FALSE(plain["pairs"][0].contains("aEntry"));
    CHECK_FALSE(plain["pairs"][0].contains("bEntry"));
    Json moved = msg;
    moved["at"] = Json::array({place(0, 0, 0), place(0, 0, 0)});
    Json placed = c.call(moved).header;
    CHECK(placed["pairs"][0]["volume"] == plain["pairs"][0]["volume"]);
}
