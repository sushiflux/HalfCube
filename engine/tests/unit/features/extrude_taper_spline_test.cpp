// A taper on outlines with free curves that have corners (features/taper_outline.hpp). A corner that opens beside a free curve is where the kernel's own
// offset gives nothing. The volumes are compared with the area law of the moved outline, worked out here from the curve itself: each curve goes on
// straight past its ends, so a corner with the turning angle e adds d^2 (tan(e / 2) - e / 2) to what the rounded offset has.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <array>
#include <cmath>
#include <numbers>
#include <set>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;
using Poles = std::array<std::pair<double, double>, 4>;

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }
double tanOf(double degrees) { return std::tan(degrees * kPi / 180.0); }

// The cubic through its four poles: position, first and second derivative.
std::array<double, 6> bezier(const Poles& p, double t) {
    const double u = 1 - t;
    const auto of = [&](auto get) {
        const double a = get(p[0]), b = get(p[1]), c = get(p[2]), d = get(p[3]);
        return std::array<double, 3>{u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d, 3 * (u * u * (b - a) + 2 * u * t * (c - b) + t * t * (d - c)),
                                     6 * (u * (c - 2 * b + a) + t * (d - 2 * c + b))};
    };
    const auto x = of([](const auto& q) { return q.first; }), y = of([](const auto& q) { return q.second; });
    return {x[0], y[0], x[1], y[1], x[2], y[2]};
}

// Twice the area between the curve and the origin, and its length.
std::pair<double, double> measured(const Poles& p) {
    double area2 = 0.0, length = 0.0;
    constexpr int n = 20000;
    for (int i = 0; i < n; ++i) {
        const auto v = bezier(p, (i + 0.5) / n);
        area2 += (v[0] * v[3] - v[1] * v[2]) / n;
        length += std::hypot(v[2], v[3]) / n;
    }
    return {area2, length};
}

double smallestRadius(const Poles& p) {
    double least = 1e9;
    for (int i = 0; i <= 2000; ++i) {
        const auto v = bezier(p, i / 2000.0);
        least = std::min(least, std::pow(std::hypot(v[2], v[3]), 3) / std::abs(v[2] * v[5] - v[3] * v[4]));
    }
    return least;
}

// A closed outline: the spline n<s> from its first pole to its last, then straight lines l<s>1, l<s>2 ... through `back` and to the first pole.
Json closed(const std::string& s, const Poles& p, const std::vector<std::pair<double, double>>& back = {}) {
    Json out{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    Json poles = Json::array();
    const auto add = [&](const std::string& id, double x, double y) {
        out["points"].push_back(point(id, x, y));
        out["constraints"].push_back(constraint("k" + id, "fix", {id}));
    };
    for (std::size_t i = 0; i < p.size(); ++i) {
        const std::string id = "w" + s + std::to_string(i + 1);
        add(id, p[i].first, p[i].second);
        poles.push_back(id);
    }
    std::string from = "w" + s + "4";
    for (std::size_t i = 0; i <= back.size(); ++i) {
        const std::string to = i < back.size() ? "v" + s + std::to_string(i + 1) : "w" + s + "1";
        if (i < back.size()) add(to, back[i].first, back[i].second);
        out["lines"].push_back(line("l" + s + std::to_string(i + 1), from, to));
        from = to;
    }
    out["splines"] = Json::array({{{"id", "n" + s}, {"degree", 3}, {"poles", poles}, {"knots", {0.0, 1.0}}, {"mults", {4, 4}}, {"construction", false}}});
    return out;
}

Json tapering(const Json& sketch, const std::string& region, double distance, double taper, const Json& extra = Json::object()) {
    Json step = profileExtrude("f2", "f1", region, distance, "newBody", "b1");
    step["extent"] = "oneSide";
    step["taper"] = deg(taper);
    for (auto it = extra.begin(); it != extra.end(); ++it) step[it.key()] = it.value();
    return document(Json::array({sketchStep("f1", sketch), step}), Json::array({body("b1", "f2")}));
}

// A key: a straight edge 40 long and a curve over it, walked with the inside on the right. Its two corners are alike.
constexpr Poles kKey{{{-20, 0}, {-10, 14}, {10, 14}, {20, 0}}};

// The volume when the outline moves outwards by d = t z.
double widened(double length, double t) {
    const auto [area2, arc] = measured(kKey);
    const double a0 = std::abs(area2) / 2.0, perimeter = arc + 40.0, e = kPi - std::atan2(14.0, 10.0);
    const double c = kPi - e * 2.0 / 2.0 + 2.0 * std::tan(e / 2.0);
    return a0 * length + perimeter * t * length * length / 2.0 + c * t * t * length * length * length / 3.0;
}

void checkNormal(const gp_Dir& n, double x, double y, double z) {
    INFO("normal (" << n.X() << ", " << n.Y() << ", " << n.Z() << ") expected (" << x << ", " << y << ", " << z << ")");
    CHECK(n.Dot(gp_Dir(x, y, z)) == doctest::Approx(1.0).epsilon(1e-9));
}

void checkOk(const Reply& r, const char* step = "f2") {
    const Json& s = stepResult(r, step);
    INFO(s.dump());
    REQUIRE(s["state"] == "ok");
    CHECK(s["check"]["valid"] == true);
    CHECK(s["check"]["solids"] == 1);
}

} // namespace

TEST_CASE("extrude taper: an outline of a spline and a line widens, one face per curve") {
    Client c;
    for (const double taper : {-0.5, -4.0, -8.0}) {
        INFO("taper " << taper);
        const Reply r = c.sync(tapering(closed("", kKey), "l1,n", 10, taper));
        checkOk(r);
        // The loft joins the two ends of a wall by straight lines, so beside a corner a curved wall lies a little off the taper, the more the wider it opens
        // (up to 0.05 mm, kTaperWallMm).
        CHECK(volumeOf(r, "b1") == doctest::Approx(widened(10, tanOf(-taper))).epsilon(taper < -5 ? 5e-4 : 1e-4));
        CHECK(faceNames(r, "b1") == std::set<std::string>{"f2:start", "f2:end", "f2:side:l1", "f2:side:n"});
        // The wall of the line is a plane that leans by exactly the angle: outwards and down.
        checkNormal(facePlaneOf(r, "b1", "f2:side:l1").normal, 0, -std::cos(taper * kPi / 180.0), std::sin(taper * kPi / 180.0));
    }
}

TEST_CASE("extrude taper: downwards and on both sides, an outline with a spline widens the same way") {
    Client c;
    const Reply down = c.sync(tapering(closed("", kKey), "l1,n", -10, -4));
    checkOk(down);
    CHECK(volumeOf(down, "b1") == doctest::Approx(widened(10, tanOf(4))).epsilon(1e-4));
    const Reply both = c.sync(tapering(closed("", kKey), "l1,n", 10, -4, {{"extent", "symmetric"}}));
    checkOk(both);
    CHECK(volumeOf(both, "b1") == doctest::Approx(2.0 * widened(5, tanOf(4))).epsilon(1e-4));
}

TEST_CASE("extrude taper: a hole with a spline widens where the material shrinks") {
    Json sketch = closed("", kKey);
    const Json plate = rectangle(80, 60);
    for (Json p : plate["points"]) {
        p["x"] = p["x"].get<double>() - 40;
        p["y"] = p["y"].get<double>() - 25;
        sketch["points"].push_back(p);
        sketch["constraints"].push_back(constraint("q" + p["id"].get<std::string>(), "fix", {p["id"].get<std::string>()}));
    }
    for (Json l : plate["lines"]) {
        l["id"] = "m" + l["id"].get<std::string>();
        sketch["lines"].push_back(l);
    }
    Client c;
    const Reply solved = c.call(Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"profiles", true}});
    std::string region;
    for (const Json& p : solved.header["profiles"])
        if (p["key"].get<std::string>().find('|') != std::string::npos) region = p["key"].get<std::string>();
    INFO(solved.header.dump());
    REQUIRE_FALSE(region.empty());
    const Reply r = c.sync(tapering(sketch, region, 10, 4));
    checkOk(r);
    const double t = tanOf(4), plateVolume = 80.0 * 60.0 * 10 - 280.0 * t * 50 + 4.0 * t * t * 1000.0 / 3.0;
    CHECK(volumeOf(r, "b1") == doctest::Approx(plateVolume - widened(10, t)).epsilon(1e-4));
}

TEST_CASE("extrude taper: an outline with a dip closes where the dip has reached its centre of curvature, and says where") {
    // A block with a dip in its top: widening fills the dip.
    constexpr Poles dip{{{-20, 20}, {-5, 2}, {5, 2}, {20, 20}}};
    const Json sketch = closed("", dip, {{20, -10}, {-20, -10}});
    const double radius = smallestRadius(dip);
    Client c;
    // Nothing closes before the dip has moved by its smallest radius.
    const Reply less = c.sync(tapering(sketch, "l1,l2,l3,n", 10, -std::atan(0.1 * radius / 10.0) * 180.0 / kPi));
    checkOk(less);
    const double taper = std::atan(2.0 * radius / 10.0) * 180.0 / kPi;
    const Reply more = c.sync(tapering(sketch, "l1,l2,l3,n", 10, -taper));
    INFO(stepResult(more, "f2").dump());
    REQUIRE(problemOf(more, "f2") == "taper_closes");
    CHECK(stepResult(more, "f2")["problem"]["values"]["distance"].get<double>() == doctest::Approx(5.0).epsilon(0.02));
}

TEST_CASE("extrude taper: a wall the loft cannot put where the taper has it is refused with that reason, never with a closing distance") {
    Client c;
    const Reply r = c.sync(tapering(closed("", kKey), "l1,n", 10, -60));
    const Json& s = stepResult(r, "f2");
    INFO(s.dump());
    REQUIRE(s["state"] == "error");
    CHECK(s["problem"]["code"] == "taper_unsupported");
    CHECK(s["problem"]["message"].get<std::string>().find("beside the taper") != std::string::npos);
}

TEST_CASE("extrude taper: the largest angle of an outline with a spline is found, also from an angle that cannot be built") {
    Client c;
    const Json doc = tapering(closed("", kKey), "l1,n", 10, -60);
    REQUIRE(problemOf(c.sync(doc), "f2") == "taper_unsupported");
    const Reply r = c.call(Json{{"type", "model.maxValue"}, {"document", doc}, {"step", "f2"}, {"field", "taper"}, {"tolerance", 0.01}});
    INFO(r.header.dump());
    REQUIRE(r.header.value("state", "") == "found");
    const double most = std::floor(r.header["valid"].get<double>() * 100.0) / 100.0;
    CHECK(most > 8.0);
    CHECK(most < 60.0);
    CHECK(stateOf(c.sync(tapering(closed("", kKey), "l1,n", 10, -most)), "f2") == "ok");
}
