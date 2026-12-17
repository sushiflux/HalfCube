// Several cells of a grid of crossing lines in one step: the cells have the same lines around them, so their parts give the same names.
// Each step kind that takes several regions builds one body with a name of its own for every part, names that could be given before stay
// the same, and later steps find the parts again after a reload and after a change of the dimensions.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <numbers>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

// Three upright lines v1..v3 from x = 20 on and three level ones h1..h3 from y = 0 on, w and h apart: four cells, counted from the lower
// left one against the clock.
Json grid(double w = 10.0, double h = 10.0) {
    Json s{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    const auto add = [&](const std::string& id, double x1, double y1, double x2, double y2) {
        s["points"].push_back(point(id + "a", x1, y1));
        s["points"].push_back(point(id + "b", x2, y2));
        s["lines"].push_back(line(id, id + "a", id + "b"));
        s["constraints"].push_back(constraint("k" + id + "a", "fix", {id + "a"}));
        s["constraints"].push_back(constraint("k" + id + "b", "fix", {id + "b"}));
    };
    for (int i = 0; i < 3; ++i) add("v" + std::to_string(i + 1), 20.0 + w * i, 0.0, 20.0 + w * i, 2.0 * h);
    for (int i = 0; i < 3; ++i) add("h" + std::to_string(i + 1), 20.0, h * i, 20.0 + 2.0 * w, h * i);
    return s;
}

const std::vector<std::string> kCells{"h1[h1a~v2a],h2[h2a~h2*v2],v1[h1a~h2a],v2[v2a~h2*v2]", "h1[v2a~h1b],h2[h2*v2~h2b],v2[v2a~h2*v2],v3[h1b~h2b]",
                                      "h2[h2*v2~h2b],h3[v2b~h3b],v2[h2*v2~v2b],v3[h2b~h3b]", "h2[h2a~h2*v2],h3[h3a~v2b],v1[h2a~h3a],v2[h2*v2~v2b]"};

Json extrusion(const std::vector<int>& cells, double taper = 0.0) {
    Json s = profileExtrude("f2", "f1", kCells[static_cast<std::size_t>(cells.front())], 5, "newBody", "b1");
    s["regions"] = Json::array();
    for (std::size_t i = 1; i < cells.size(); ++i) s["regions"].push_back(kCells[static_cast<std::size_t>(cells[i])]);
    if (taper != 0.0) s["taper"] = Json{{"value", taper}, {"unit", "deg"}};
    return s;
}

Json profilesOf(const std::vector<int>& cells) {
    Json out = Json::array();
    for (const int i : cells) out.push_back({{"sketch", "f1"}, {"region", kCells[static_cast<std::size_t>(i)]}});
    return out;
}

Json revolution(const std::vector<int>& cells) {
    return {{"id", "f2"}, {"type", "revolve"}, {"name", "f2"}, {"component", "root"}, {"profiles", profilesOf(cells)}, {"axis", {{"kind", "originAxis"}, {"axis", "y"}}},
            {"extent", "angle"}, {"angle", {{"value", 90.0}, {"unit", "deg"}}}, {"operation", "newBody"}, {"body", "b1"}};
}

Json gridDocument(const Json& step, double w = 10.0, double h = 10.0, const Json& later = Json::array()) {
    Json timeline = Json::array({sketchStep("f1", grid(w, h)), step});
    for (const Json& s : later) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

std::set<std::string> allNames(const Reply& r) {
    std::set<std::string> names;
    std::size_t count = 0;
    for (const char* list : {"faces", "edges", "vertices"})
        for (const Json& part : bodyResult(r, "b1")[list]) {
            names.insert(part["name"].get<std::string>());
            ++count;
        }
    CHECK(names.size() == count);
    return names;
}

void checkGood(const Reply& r, int solids, double volume) {
    INFO(r.header.dump().substr(0, 2000));
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(stepResult(r, "f2")["check"]["valid"] == true);
    CHECK(stepResult(r, "f2")["check"]["solids"] == solids);
    CHECK(volumeOf(r, "b1") == doctest::Approx(volume).epsilon(1e-9));
    for (const std::string& name : allNames(r))
        for (const char c : name) CHECK_MESSAGE(static_cast<unsigned char>(c) >= 0x20, name);
}

// A name with a mark: the one that starts with this text and goes on with "+".
std::string marked(const std::set<std::string>& names, const std::string& start) {
    for (const std::string& name : names)
        if (name.starts_with(start + "+")) return name;
    FAIL("no name starts with " << start << "+");
    return {};
}

} // namespace

TEST_CASE("cells of a grid: every selection in every order is one extrusion") {
    Client c;
    std::vector<int> order{0, 1, 2, 3};
    do {
        for (std::size_t count = 2; count <= 4; ++count) {
            const std::vector<int> cells(order.begin(), order.begin() + static_cast<std::ptrdiff_t>(count));
            CAPTURE(count);
            CAPTURE(order[0] * 1000 + order[1] * 100 + order[2] * 10 + order[3]);
            const bool diagonal = count == 2 && (cells[0] + cells[1]) % 2 == 0;
            checkGood(c.sync(gridDocument(extrusion(cells))), diagonal ? 2 : 1, 500.0 * static_cast<double>(count));
        }
    } while (std::next_permutation(order.begin(), order.end()));
    // With a taper the cells stand apart above the sketch plane and meet only there.
    const Reply cones = c.sync(gridDocument(extrusion({0, 1, 2, 3}, 3.0)));
    REQUIRE(cones.header["outcome"] == "ok");
    CHECK(stepResult(cones, "f2")["check"]["solids"] == 4);
    allNames(cones);
}

TEST_CASE("cells of a grid: names that could be given before stay, a cell added at the end leaves those of the others") {
    Client c;
    // Three cells never gave a name twice: first curve of the region as the tag, no mark.
    const auto three = allNames(c.sync(gridDocument(extrusion({0, 1, 2}))));
    CHECK(three.count("f2:end") == 1);
    CHECK(three.count("f2:end@h1") == 1);
    CHECK(three.count("f2:end@h2") == 1);
    for (const std::string& name : three) CHECK_MESSAGE(name.find('+') == std::string::npos, name);
    // The fourth shares its first curve with the third; only its own caps get a mark.
    const auto four = allNames(c.sync(gridDocument(extrusion({0, 1, 2, 3}))));
    CHECK(four.count("f2:end@h2") == 1);
    std::set<std::string> marks;
    for (const std::string& name : four)
        if (name.find('+') != std::string::npos) marks.insert(name.substr(0, name.find('+')));
    CHECK(marks == std::set<std::string>{"f2:start@h2", "f2:end@h2"});
    // Saved projects hold these names: the mark of a region never changes.
    CHECK(marked(four, "f2:end@h2") == "f2:end@h2+01e970ad7297d78b");
    // What is gone are the walls that lie inside now and the edge they met in.
    std::size_t gone = 0;
    for (const std::string& name : three)
        if (!four.count(name)) {
            ++gone;
            CHECK_MESSAGE((name.starts_with("f2:side:") || name.starts_with("f2:lateral:")), name);
        }
    CHECK(gone == 3);
}

TEST_CASE("cells of a grid: a step on a marked face finds it after a reload and after a change of the dimensions") {
    Client c;
    const Reply plain = c.sync(gridDocument(extrusion({0, 1, 2, 3})));
    const std::string face = marked(allNames(plain), "f2:end@h2");
    const Json onFace = {{"id", "f3"}, {"type", "extrude"}, {"name", "f3"}, {"component", "root"}, {"face", {{"body", "b1"}, {"face", face}}},
                         {"extent", "oneSide"}, {"distance", mm(2)}, {"operation", "join"}, {"body", "b1"}};
    const auto doc = [&](double w, double h) { return gridDocument(extrusion({0, 1, 2, 3}), w, h, Json::array({onFace})); };
    const Reply first = c.sync(doc(10, 10));
    INFO(first.header.dump().substr(0, 2000));
    REQUIRE(first.header["outcome"] == "ok");
    CHECK(volumeOf(first, "b1") == doctest::Approx(2000.0 + 200.0).epsilon(1e-9));
    // A new engine, as after opening the file again, gives the same body down to the bytes of its mesh.
    Client reopened;
    const Reply again = reopened.sync(doc(10, 10));
    REQUIRE(again.header["outcome"] == "ok");
    CHECK(allNames(again) == allNames(first));
    CHECK(again.payload == first.payload);
    // Other dimensions, the same names.
    for (const auto& [w, h] : {std::pair{7.0, 13.0}, std::pair{25.0, 4.0}}) {
        const Reply changed = c.sync(doc(w, h));
        INFO(changed.header.dump().substr(0, 2000));
        REQUIRE(changed.header["outcome"] == "ok");
        CHECK(volumeOf(changed, "b1") == doctest::Approx(4.0 * w * h * 5.0 + w * h * 2.0).epsilon(1e-9));
        CHECK(allNames(changed) == allNames(first));
    }
    // The mark belongs to the cell, not to its place in the list.
    const auto turned = allNames(c.sync(gridDocument(extrusion({0, 2, 1, 3}))));
    CHECK(turned.count(face) == 1);
}

TEST_CASE("cells of a grid: revolutions and sweeps of cells that meet at a corner or along an edge") {
    Client c;
    constexpr double kPi = std::numbers::pi;
    // Cells 0 and 3 reach from x = 20 to 30, cells 1 and 2 from 30 to 40; a quarter turn about the y axis.
    const double inner = kPi * (900.0 - 400.0) * 10.0 / 4.0, outer = kPi * (1600.0 - 900.0) * 10.0 / 4.0;
    checkGood(c.sync(gridDocument(revolution({0, 2}))), 2, inner + outer);
    checkGood(c.sync(gridDocument(revolution({1, 3}))), 2, inner + outer);
    checkGood(c.sync(gridDocument(revolution({0, 2, 3}))), 1, 2.0 * inner + outer);
    checkGood(c.sync(gridDocument(revolution({0, 1, 2, 3}))), 1, 2.0 * (inner + outer));

    const Json upright{{"points", Json::array({point("q1", 20, 0), point("q2", 20, 30)})}, {"lines", Json::array({line("m1", "q1", "q2")})},
                       {"circles", Json::array()}, {"constraints", Json::array()}};
    const auto sweep = [&](const std::vector<int>& cells) {
        const Json step{{"id", "f2"}, {"type", "sweep"}, {"name", "f2"}, {"component", "root"}, {"profiles", profilesOf(cells)},
                        {"path", Json::array({{{"kind", "sketchCurve"}, {"sketch", "f8"}, {"curve", "m1"}}})}, {"orientation", "frenet"}, {"operation", "newBody"}, {"body", "b1"}};
        return document(Json::array({sketchStep("f1", grid()), sketchStep("f8", upright, "xz"), step}), Json::array({body("b1", "f2")}));
    };
    checkGood(c.sync(sweep({0, 2})), 2, 6000.0);
    checkGood(c.sync(sweep({0, 2, 3})), 1, 9000.0);
    checkGood(c.sync(sweep({0, 1, 2, 3})), 1, 12000.0);
}
