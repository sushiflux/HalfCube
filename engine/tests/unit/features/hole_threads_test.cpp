// StepStatus.threads beyond the plain hole: the nominal diameter a hole stores, holes that are in pieces, and the copies patterns, mirrors and
// moves make of tapped holes. A copy of a tapped hole is a tapped hole: every thread is reported once, by the step that made it, where its face is.
#include "cache/step_memory.hpp"
#include "features/naming_fixture.hpp"
#include "features/thread_ops.hpp"
#include "model/model.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json originPlane(const std::string& plane) { return {{"kind", "originPlane"}, {"plane", plane}}; }
Json step(const std::string& id, const std::string& type) { return {{"id", id}, {"type", type}, {"name", id}, {"component", "root"}}; }

// The points for holes on the top (z 10) of the box 60 x 40 x 10: pc1, pc2 ...
Json points(const std::vector<std::pair<double, double>>& at) {
    Json sketch{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    for (std::size_t i = 0; i < at.size(); ++i) {
        const Json d = disc(std::to_string(i + 1), at[i].first, at[i].second, 1);
        for (const char* list : {"points", "circles", "constraints"})
            for (const Json& e : d[list]) sketch[list].push_back(e);
    }
    return faceSketchStep("f3", "b1", "f2:end", sketch);
}

// The step f4: holes of 5 for M6 at the points, 8 deep (0: through all), the thread over `length` (0: over the whole wall).
Json tapped(std::size_t count = 1, double depth = 8, double length = 6) {
    Json h = step("f4", "hole");
    Json at = Json::array();
    for (std::size_t i = 1; i <= count; ++i) at.push_back({{"kind", "sketchPoint"}, {"sketch", "f3"}, {"point", "pc" + std::to_string(i)}});
    h.update({{"placement", {{"kind", "points"}, {"points", at}}}, {"holeType", "simple"}, {"diameter", mm(5)}, {"body", "b1"},
              {"thread", {{"standard", "isoMetric"}, {"size", "M6"}, {"pitch", mm(1)}, {"diameter", mm(6)}, {"fit", "6H"}}}});
    if (depth > 0) h["depth"] = mm(depth);
    else h["throughAll"] = true;
    if (length > 0) h["thread"]["length"] = mm(length);
    return h;
}

Json row(const std::string& id, const std::string& source, const Json& objects, int count, double spacing, const std::string& operation, const std::string& target,
         const std::string& axis = "x") {
    Json s = step(id, "pattern");
    s.update({{"source", source}, {"objects", objects}, {"layout", "rectangular"}, {"direction1", {{"kind", "originAxis"}, {"axis", axis}}}, {"count1", {{"value", count}}},
              {"distribution", "spacing"}, {"spacing1", mm(spacing)}, {"operation", operation}, {"body", target}});
    return s;
}

Json mirrored(const std::string& id, const std::string& source, const Json& objects, const Json& plane, const std::string& operation, const std::string& target) {
    Json s = step(id, "mirror");
    s.update({{"source", source}, {"objects", objects}, {"plane", plane}, {"operation", operation}, {"body", target}});
    return s;
}

Json moved(const std::string& id, const Json& objects, double x, double y, double z, bool copy = false) {
    Json s = step(id, "move");
    s.update({{"objects", objects}, {"transform", {{"kind", "translate"}, {"vector", {{"x", mm(x)}, {"y", mm(y)}, {"z", mm(z)}}}}}, {"copy", copy}});
    return s;
}

// A slot along x through the whole box, open to y 0 and as far as y `deep`, from z 4 to z 6.
std::vector<Json> slot(double deep = 30) {
    Json r{{"points", Json::array({point("q1", -5, 4), point("q2", 65, 4), point("q3", 65, 6), point("q4", -5, 6)})},
           {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array({constraint("h1", "fix", {"q1"}), constraint("h2", "fix", {"q2"}), constraint("h3", "fix", {"q3"}), constraint("h4", "fix", {"q4"})})}};
    return {sketchStep("f30", r, "xz"), profileExtrude("f31", "f30", "m1,m2,m3,m4", -deep, "cut", "b1")};
}

Json all(std::vector<Json> steps, const std::vector<Json>& more = {}) {
    Json out = Json::array();
    for (const Json& s : steps) out.push_back(s);
    for (const Json& s : more) out.push_back(s);
    return out;
}

Reply built(Client& c, const Json& doc) {
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    for (const Json& s : r.header["steps"]) REQUIRE_MESSAGE(s["state"] == "ok", s.dump());
    return r;
}

std::string rounded(double v) {
    const long long n = std::llround(v * 1000);
    std::string s = std::to_string(n / 1000);
    if (n % 1000 == 0) return s;
    char part[8];
    std::snprintf(part, sizeof part, ".%03lld", std::abs(n % 1000));
    return (n < 0 && n / 1000 == 0 ? "-" : "") + s + part;
}

// The threads of a step: "<body> <face> from x y z along x y z over <length>", in the order they are reported.
std::vector<std::string> threadsOf(const Reply& r, const std::string& id, const char* field = "threads") {
    std::vector<std::string> out;
    const Json& s = stepResult(r, id);
    if (!s.contains(field)) return out;
    for (const Json& t : s[field]) {
        std::string text = t["face"]["body"].get<std::string>() + " " + t["face"]["face"].get<std::string>() + " from";
        for (const char* axis : {"x", "y", "z"}) text += " " + rounded(t["origin"][axis].get<double>());
        text += " along";
        for (const char* axis : {"x", "y", "z"}) text += " " + rounded(t["direction"][axis].get<double>());
        out.push_back(text + " over " + rounded(t["length"].get<double>()));
    }
    return out;
}

using Lines = std::vector<std::string>;

// Where the threads of a step are at the end of the timeline, as the view reads it.
Lines nowOf(const Reply& r, const std::string& id) { return threadsOf(r, id, stepResult(r, id).contains("threadsNow") ? "threadsNow" : "threads"); }
bool saysNow(const Reply& r, const std::string& id) { return stepResult(r, id).contains("threadsNow"); }

Json turned(const std::string& id, const Json& objects, const std::string& axis, double angle) {
    Json s = step(id, "move");
    s.update({{"objects", objects}, {"copy", false},
              {"transform", {{"kind", "rotate"}, {"axis", {{"kind", "originAxis"}, {"axis", axis}}}, {"angle", {{"value", angle}, {"unit", "deg"}}}}}});
    return s;
}

Json scaled(const std::string& id, const Json& bodies, double factor) {
    Json s = step(id, "scale");
    s.update({{"bodies", bodies}, {"point", {{"kind", "originPoint"}}}, {"factor", {{"value", factor}}}});
    return s;
}

Json boltThread(const std::string& id, bool reversed, bool modelled = false) {
    Json s = step(id, "thread");
    s.update({{"face", {{"body", "b2"}, {"face", "f11:side:cb"}}}, {"standard", "isoMetric"}, {"size", "M10"}, {"pitch", mm(1.5)}, {"diameter", mm(10)}, {"fit", "6g"},
              {"full", false}, {"length", mm(9)}, {"internal", false}, {"modelled", modelled}});
    if (reversed) s["reversed"] = true;
    return s;
}

} // namespace

TEST_CASE("hole threads: the nominal diameter is the stored one, whatever the hole was drilled to") {
    Client c;
    for (const double drilled : {6.75, 6.8, 7.0}) {
        Json hole = tapped();
        hole["diameter"] = mm(drilled);
        hole["thread"].update({{"size", "M8"}, {"pitch", mm(1.25)}, {"diameter", mm(8)}});
        const Reply r = built(c, boxDocument(all({points({{30, 20}}), hole, row("f5", "steps", {"f4"}, 2, 15, "cut", "b1")})));
        for (const char* id : {"f4", "f5"}) {
            REQUIRE(threadsOf(r, id).size() == 1);
            const Json& t = stepResult(r, id)["threads"][0];
            CHECK(t["majorDiameter"].get<double>() == 8.0);
            CHECK(t["minorDiameter"].get<double>() == doctest::Approx(8.0 - 2.0 * features::thread::profileDepth(1.25)).epsilon(1e-12));
            CHECK(t["faceDiameter"].get<double>() == doctest::Approx(drilled).epsilon(1e-12));
        }
    }
    // A document without it: worked out from the hole, as before.
    Json old = tapped();
    old["diameter"] = mm(6.75);
    old["thread"].update({{"size", "M8"}, {"pitch", mm(1.25)}});
    old["thread"].erase("diameter");
    const Reply r = built(c, boxDocument(all({points({{30, 20}}), old})));
    CHECK(stepResult(r, "f4")["threads"][0]["majorDiameter"].get<double>() == doctest::Approx(6.75 + 2.0 * features::thread::profileDepth(1.25)).epsilon(1e-12));
}

TEST_CASE("hole threads: a pattern and a mirror of the hole step report the threads of their holes") {
    Client c;
    const std::vector<Json> hole{points({{10, 10}}), tapped()};
    const Reply r = built(c, boxDocument(all(hole, {row("f5", "steps", {"f4"}, 3, 15, "cut", "b1"), row("f6", "steps", {"f5"}, 2, 10, "cut", "b1", "y")})));
    CHECK(threadsOf(r, "f4") == Lines{"b1 f4:hole:pc1:wall from 10 10 10 along 0 0 -1 over 6"});
    CHECK(threadsOf(r, "f5") == Lines{"b1 f4:hole:pc1:wall@f5.1 from 25 10 10 along 0 0 -1 over 6", "b1 f4:hole:pc1:wall@f5.2 from 40 10 10 along 0 0 -1 over 6"});
    // The pattern of a pattern copies its copies.
    CHECK(threadsOf(r, "f6") == Lines{"b1 f4:hole:pc1:wall@f5.1@f6.1 from 25 20 10 along 0 0 -1 over 6", "b1 f4:hole:pc1:wall@f5.2@f6.1 from 40 20 10 along 0 0 -1 over 6"});
    // The names are those of faces of the body.
    for (const char* id : {"f4", "f5", "f6"})
        for (const Json& t : stepResult(r, id)["threads"]) CHECK(faceNames(r, "b1").count(t["face"]["face"].get<std::string>()) == 1);

    // Left out places take their threads along and rename no other.
    Json skipped = row("f5", "steps", {"f4"}, 3, 15, "cut", "b1");
    skipped["skipped"] = Json::array({{{"index1", 1}}});
    CHECK(threadsOf(built(c, boxDocument(all(hole, {skipped}))), "f5") == Lines{"b1 f4:hole:pc1:wall@f5.2 from 40 10 10 along 0 0 -1 over 6"});

    const Json plane{{"id", "f7"}, {"type", "constructionPlane"}, {"name", "f7"}, {"component", "root"}, {"visible", true},
                     {"definition", {{"kind", "offset"}, {"plane", originPlane("yz")}, {"distance", mm(30)}}}};
    const Reply m = built(c, boxDocument(all(hole, {plane, mirrored("f8", "steps", {"f4"}, {{"kind", "construction"}, {"step", "f7"}}, "cut", "b1")})));
    CHECK(threadsOf(m, "f8") == Lines{"b1 f4:hole:pc1:wall@f8.m from 50 10 10 along 0 0 -1 over 6"});
}

TEST_CASE("hole threads: a thread over the whole wall is as long as the wall is where the copy lies, a copy beside the body has none") {
    Client c;
    // Over x 40 the box is only 6 high.
    const Json step1 = profileExtrude("f41", "f40", "m1,m2,m3,m4", -50, "cut", "b1");
    const Json low = sketchStep("f40", {{"points", Json::array({point("q1", 40, 6), point("q2", 70, 6), point("q3", 70, 20), point("q4", 40, 20)})},
                                        {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
                                        {"circles", Json::array()},
                                        {"constraints", Json::array({constraint("h1", "fix", {"q1"}), constraint("h2", "fix", {"q2"}), constraint("h3", "fix", {"q3"}), constraint("h4", "fix", {"q4"})})}}, "xz");
    const auto threads = [&](double length) {
        return threadsOf(built(c, boxDocument(all({low, step1, points({{10, 10}}), tapped(1, 0, length), row("f5", "steps", {"f4"}, 4, 20, "cut", "b1")}))), "f5");
    };
    CHECK(threads(0) == Lines{"b1 f4:hole:pc1:wall@f5.1 from 30 10 10 along 0 0 -1 over 10", "b1 f4:hole:pc1:wall@f5.2 from 50 10 6 along 0 0 -1 over 6"});
    // Tapped to the same depth: what lies above the step is air.
    CHECK(threads(7) == Lines{"b1 f4:hole:pc1:wall@f5.1 from 30 10 10 along 0 0 -1 over 7", "b1 f4:hole:pc1:wall@f5.2 from 50 10 6 along 0 0 -1 over 3"});
}

TEST_CASE("hole threads: copies of a body have its threads, also after it was moved, turned over or joined") {
    Client c;
    const std::vector<Json> hole{points({{10, 10}, {40, 10}}), tapped(2)};
    const auto doc = [&](std::vector<Json> more, const Json& bodies = Json::array()) { return boxDocument(all(hole, more), bodies); };
    const Reply row2 = built(c, doc({row("f5", "bodies", {"b1"}, 2, 100, "newBody", "b2")}, Json::array({body("b2", "f5")})));
    CHECK(threadsOf(row2, "f5") == Lines{"b2 f4:hole:pc1:wall@f5.1 from 110 10 10 along 0 0 -1 over 6", "b2 f4:hole:pc2:wall@f5.1 from 140 10 10 along 0 0 -1 over 6"});

    // Moved first: the thread is where the hole is now, and the image begins at its mouth.
    const Reply after = built(c, doc({moved("f5", {"b1"}, 0, 0, 5), mirrored("f6", "bodies", {"b1"}, originPlane("xy"), "newBody", "b2")}, Json::array({body("b2", "f6")})));
    CHECK(threadsOf(after, "f5").empty());
    CHECK(threadsOf(after, "f6") == Lines{"b2 f4:hole:pc1:wall@f6.m from 10 10 -15 along 0 0 1 over 6", "b2 f4:hole:pc2:wall@f6.m from 40 10 -15 along 0 0 1 over 6"});

    // Joined to the body it is the image of: only the image is new.
    const Reply joined = built(c, doc({mirrored("f6", "bodies", {"b1"}, originPlane("yz"), "join", "b1")}));
    CHECK(threadsOf(joined, "f4").size() == 2);
    CHECK(threadsOf(joined, "f6") == Lines{"b1 f4:hole:pc1:wall@f6.m from -10 10 10 along 0 0 -1 over 6", "b1 f4:hole:pc2:wall@f6.m from -40 10 10 along 0 0 -1 over 6"});

    // A moved copy, and a copy of that.
    const Reply copy = built(c, doc({moved("f5", {"b1"}, 0, 100, 0, true), row("f6", "bodies", {"b2"}, 2, 100, "newBody", "b3")}, Json::array({body("b2", "f5"), body("b3", "f6")})));
    CHECK(threadsOf(copy, "f5") == Lines{"b2 f4:hole:pc1:wall@f5 from 10 110 10 along 0 0 -1 over 6", "b2 f4:hole:pc2:wall@f5 from 40 110 10 along 0 0 -1 over 6"});
    CHECK(threadsOf(copy, "f6") == Lines{"b3 f4:hole:pc1:wall@f5@f6.1 from 110 110 10 along 0 0 -1 over 6", "b3 f4:hole:pc2:wall@f5@f6.1 from 140 110 10 along 0 0 -1 over 6"});
}

TEST_CASE("hole threads: a hole in pieces has one thread from its mouth, whether it was cut before or after, and so have its copies") {
    Client c;
    std::vector<Json> before = slot();
    before.push_back(points({{10, 10}, {40, 35}}));
    for (const double length : {0.0, 7.0}) {
        before.push_back(tapped(2, 0, length));
        before.push_back(row("f5", "steps", {"f4"}, 2, 15, "cut", "b1"));
        const Reply r = built(c, boxDocument(all(before)));
        const std::string over = length > 0 ? "7" : "10";
        CHECK(threadsOf(r, "f4") == Lines{"b1 f4:hole:pc1:wall from 10 10 10 along 0 0 -1 over " + over, "b1 f4:hole:pc2:wall from 40 35 10 along 0 0 -1 over " + over});
        CHECK(threadsOf(r, "f5") == Lines{"b1 f4:hole:pc1:wall@f5.1 from 25 10 10 along 0 0 -1 over " + over, "b1 f4:hole:pc2:wall@f5.1 from 55 35 10 along 0 0 -1 over " + over});
        const std::set<std::string> faces = faceNames(r, "b1");
        CHECK(faces.count("f4:hole:pc1:wall#1") == 1);
        CHECK(faces.count("f4:hole:pc1:wall#2") == 1);
        CHECK(faces.count("f4:hole:pc2:wall") == 1);
        before.resize(before.size() - 2);
    }
    // Cut later: the step of the hole says the same as without the cut, and a copy of the cut body has one thread for each hole.
    std::vector<Json> after{points({{10, 10}}), tapped(1, 0, 7)};
    for (const Json& s : slot()) after.push_back(s);
    after.push_back(row("f5", "bodies", {"b1"}, 2, 100, "newBody", "b2"));
    const Reply r = built(c, boxDocument(all(after), Json::array({body("b2", "f5")})));
    CHECK(threadsOf(r, "f4") == Lines{"b1 f4:hole:pc1:wall from 10 10 10 along 0 0 -1 over 7"});
    CHECK(threadsOf(r, "f5") == Lines{"b2 f4:hole:pc1:wall@f5.1 from 110 10 10 along 0 0 -1 over 7"});
}

TEST_CASE("hole threads: a hole across the plane of a mirror keeps its one thread, one that grows gets the new part") {
    Client c;
    // Half a hole at the edge of the box: with the image it is a whole one.
    const Reply half = built(c, boxDocument(all({points({{0, 20}, {30, 20}}), tapped(2), mirrored("f5", "bodies", {"b1"}, originPlane("yz"), "join", "b1")})));
    CHECK(threadsOf(half, "f4").size() == 2);
    CHECK(threadsOf(half, "f5") == Lines{"b1 f4:hole:pc2:wall@f5.m from -30 20 10 along 0 0 -1 over 6"});
    // A hole right through the box, and the image of the box below it: twice as deep.
    const Reply deep = built(c, boxDocument(all({points({{30, 20}}), tapped(1, 0, 0), mirrored("f5", "bodies", {"b1"}, originPlane("xy"), "join", "b1")})));
    CHECK(threadsOf(deep, "f4") == Lines{"b1 f4:hole:pc1:wall from 30 20 10 along 0 0 -1 over 10"});
    const Json& t = stepResult(deep, "f5")["threads"];
    REQUIRE(t.size() == 1);
    CHECK(t[0]["length"].get<double>() == doctest::Approx(10.0).epsilon(1e-9));
    const double from = t[0]["origin"]["z"].get<double>(), to = from + 10.0 * t[0]["direction"]["z"].get<double>();
    CHECK(std::min(from, to) == doctest::Approx(-10.0).epsilon(1e-9));
    CHECK(std::abs(std::max(from, to)) < 1e-9);
}

TEST_CASE("hole threads: what is no tapped hole of that size gets no thread") {
    Client c;
    const std::vector<Json> hole{points({{10, 10}}), tapped()};
    // Smaller copies.
    Json shrinking = row("f5", "steps", {"f4"}, 3, 15, "cut", "b1");
    shrinking["sizeEnd"] = {{"value", 50}};
    CHECK(threadsOf(built(c, boxDocument(all(hole, {shrinking}))), "f5").empty());
    // The drill as a body: a pin.
    CHECK(threadsOf(built(c, boxDocument(all(hole, {row("f5", "steps", {"f4"}, 2, 100, "newBody", "b2")}), Json::array({body("b2", "f5")}))), "f5").empty());
    // A hole without a thread, and a modelled thread, whose groove is copied with the body.
    Json plain = tapped();
    plain.erase("thread");
    const Reply none = built(c, boxDocument(all({points({{10, 10}}), plain}, {row("f5", "steps", {"f4"}, 2, 15, "cut", "b1")})));
    CHECK_FALSE(stepResult(none, "f5").contains("threads"));
    Json groove = step("f5", "thread");
    groove.update({{"face", {{"body", "b1"}, {"face", "f4:hole:pc1:wall"}}}, {"standard", "isoMetric"}, {"size", "M6"}, {"pitch", mm(1)}, {"diameter", mm(6)}, {"fit", "6H"},
                   {"full", true}, {"internal", true}, {"modelled", true}});
    const Json copies = row("f6", "bodies", {"b1"}, 2, 100, "newBody", "b2");
    CHECK(threadsOf(built(c, boxDocument(all(hole, {groove, copies}), Json::array({body("b2", "f6")}))), "f6").empty());
    // The hole step alone is copied without what was put on its hole later.
    CHECK(threadsOf(built(c, boxDocument(all(hole, {groove, row("f6", "steps", {"f4"}, 2, 15, "cut", "b1")}))), "f6") ==
          Lines{"b1 f4:hole:pc1:wall@f6.1 from 25 10 10 along 0 0 -1 over 6"});
}

TEST_CASE("hole threads: the thread of a bolt and one put on a plain hole are copied with their body") {
    Client c;
    const std::vector<Json> bolt{sketchStep("f10", disc("b", 100, 0, 5)), profileExtrude("f11", "f10", "cb", 30, "newBody", "b2")};
    Json thread = step("f12", "thread");
    thread.update({{"face", {{"body", "b2"}, {"face", "f11:side:cb"}}}, {"standard", "isoMetric"}, {"size", "M10"}, {"pitch", mm(1.5)}, {"diameter", mm(10)}, {"fit", "6g"},
                   {"full", false}, {"length", mm(12)}, {"offset", mm(2)}, {"reversed", true}, {"internal", false}, {"modelled", false}});
    std::vector<Json> steps = bolt;
    steps.push_back(thread);
    steps.push_back(mirrored("f13", "bodies", {"b2"}, originPlane("xy"), "newBody", "b3"));
    const Reply r = built(c, boxDocument(all(steps), Json::array({body("b2", "f11"), body("b3", "f13")})));
    const Lines own = threadsOf(r, "f12"), copy = threadsOf(r, "f13");
    REQUIRE(own.size() == 1);
    REQUIRE(copy.size() == 1);
    const Json &a = stepResult(r, "f12")["threads"][0], &b = stepResult(r, "f13")["threads"][0];
    CHECK(b["face"]["body"] == "b3");
    CHECK(b["internal"] == false);
    CHECK(b["length"].get<double>() == doctest::Approx(12.0).epsilon(1e-9));
    CHECK(b["origin"]["z"].get<double>() == doctest::Approx(-a["origin"]["z"].get<double>()).epsilon(1e-9));
    CHECK(b["direction"]["z"].get<double>() == doctest::Approx(-a["direction"]["z"].get<double>()).epsilon(1e-9));
}

TEST_CASE("hole threads: with several targets each body reports the copies it has, and an aligned copy has the threads of its body") {
    Client c;
    const std::vector<Json> two{sketchStep("f10", disc("b", 100, 10, 10)), profileExtrude("f11", "f10", "cb", 10, "newBody", "b2"), points({{10, 10}}), tapped()};
    Json cut = row("f5", "steps", {"f4"}, 3, 45, "cut", "b1");
    cut["moreTargets"] = Json::array({"b2"});
    CHECK(threadsOf(built(c, boxDocument(all(two, {cut}), Json::array({body("b2", "f11")}))), "f5") ==
          Lines{"b1 f4:hole:pc1:wall@f5.1 from 55 10 10 along 0 0 -1 over 6", "b2 f4:hole:pc1:wall@f5.2 from 100 10 10 along 0 0 -1 over 6"});

    Json align = step("f5", "align");
    align.update({{"objects", {"b1"}}, {"from", originPlane("xy")}, {"to", originPlane("xy")}, {"flip", false}, {"copy", true}});
    const Lines copy = threadsOf(built(c, boxDocument(all({points({{10, 10}}), tapped()}, {align}), Json::array({body("b2", "f5")}))), "f5");
    REQUIRE(copy.size() == 1);
    CHECK(copy.front().rfind("b2 f4:hole:pc1:wall@f5 from ", 0) == 0);
}

TEST_CASE("hole threads: a changed thread reaches the copies without new meshes, and saved steps bring them back") {
    const auto doc = [](double length) {
        return boxDocument(all({points({{10, 10}}), tapped(1, 8, length), row("f5", "steps", {"f4"}, 3, 15, "cut", "b1"), moved("f6", {"b1"}, 0, 0, 5),
                                mirrored("f7", "bodies", {"b1"}, originPlane("yz"), "newBody", "b2"), moved("f8", {"b2"}, 0, 100, 0, true)}),
                           Json::array({body("b2", "f7"), body("b3", "f8")}));
    };
    Client c;
    const Reply first = built(c, doc(6)), again = built(c, doc(6)), changed = built(c, doc(4));
    CHECK(threadsOf(first, "f5").size() == 2);
    CHECK(threadsOf(first, "f7").size() == 3);
    CHECK(threadsOf(first, "f8").size() == 3);
    for (const char* id : {"f4", "f5", "f7", "f8"}) {
        CHECK(stepResult(again, id)["cached"] == true);
        CHECK(stepResult(again, id)["threads"] == stepResult(first, id)["threads"]);
        REQUIRE(threadsOf(changed, id).size() == threadsOf(first, id).size());
        for (const Json& t : stepResult(changed, id)["threads"]) CHECK(t["length"].get<double>() == doctest::Approx(4.0).epsilon(1e-9));
    }
    for (const char* id : {"b1", "b2", "b3"}) CHECK(meshKeyOf(changed, id) == meshKeyOf(first, id));

    const CancelCheck never = [] { return false; };
    model::Model saving, loading;
    const Reply fresh = syncModel(saving, doc(6), 1);
    std::size_t count = 0;
    const std::vector<std::uint8_t> bytes = saving.saveSteps(never, count);
    CHECK(count == 6);
    loading.loadSteps(bytes, never);
    // Only the last copy is made anew: what the loaded steps publish has to reach it.
    Json more = doc(6);
    stepOf(more, "f8")["transform"]["vector"]["y"] = mm(200);
    const Reply loaded = syncModel(loading, more, 1);
    for (const char* id : {"f4", "f5", "f7"}) {
        CHECK(stepResult(loaded, id)["cached"] == true);
        CHECK(stepResult(loaded, id)["threads"] == stepResult(fresh, id)["threads"]);
    }
    CHECK(stepResult(loaded, "f8")["cached"] == false);
    CHECK(threadsOf(loaded, "f8").size() == 3);
}

TEST_CASE("threads now: a body moved, turned and aligned after its hole takes the thread along, the report of the step stays") {
    Client c;
    const std::vector<Json> hole{points({{10, 10}}), tapped()};
    const std::string own = "b1 f4:hole:pc1:wall from 10 10 10 along 0 0 -1 over 6";
    const auto after = [&](const std::vector<Json>& more) { return built(c, boxDocument(all(hole, more))); };
    // Nothing moved it: nothing to say.
    CHECK_FALSE(saysNow(after({}), "f4"));

    const Reply once = after({moved("f5", {"b1"}, 0, 0, 5)});
    CHECK(threadsOf(once, "f4") == Lines{own});
    CHECK(nowOf(once, "f4") == Lines{"b1 f4:hole:pc1:wall from 10 10 15 along 0 0 -1 over 6"});
    const Reply several = after({moved("f5", {"b1"}, 0, 0, 5), turned("f6", {"b1"}, "x", 90), moved("f7", {"b1"}, 100, 0, 0)});
    CHECK(threadsOf(several, "f4") == Lines{own});
    CHECK(nowOf(several, "f4") == Lines{"b1 f4:hole:pc1:wall from 110 -15 10 along 0 1 0 over 6"});
    CHECK(stepResult(several, "f4")["cached"] == true);

    // Turned onto itself by an align: the plane of the ground onto the one of the side.
    Json align = step("f5", "align");
    align.update({{"objects", {"b1"}}, {"from", originPlane("xy")}, {"to", originPlane("yz")}, {"flip", false}, {"copy", false}});
    const Reply aligned = after({align});
    REQUIRE(nowOf(aligned, "f4").size() == 1);
    CHECK(saysNow(aligned, "f4"));
    CHECK(std::abs(std::abs(stepResult(aligned, "f4")["threadsNow"][0]["direction"]["x"].get<double>()) - 1.0) < 1e-9);

    // Taken back, switched off, behind the marker: where the step made it, and from the cache without the old answer in it.
    const Reply back = after({moved("f5", {"b1"}, 0, 0, 5), moved("f6", {"b1"}, 0, 0, -5)});
    CHECK_FALSE(saysNow(back, "f4"));
    Json off = moved("f5", {"b1"}, 0, 0, 5);
    off["suppressed"] = true;
    CHECK_FALSE(saysNow(c.sync(boxDocument(all(hole, {off}))), "f4"));
    Json rolled = boxDocument(all(hole, {moved("f5", {"b1"}, 0, 0, 5), moved("f6", {"b1"}, 0, 0, 5)}));
    CHECK(nowOf(c.sync(rolled), "f4") == Lines{"b1 f4:hole:pc1:wall from 10 10 20 along 0 0 -1 over 6"});
    rolled["rollbackBefore"] = "f6";
    CHECK(nowOf(c.sync(rolled), "f4") == Lines{"b1 f4:hole:pc1:wall from 10 10 15 along 0 0 -1 over 6"});
    rolled["rollbackBefore"] = "f5";
    CHECK_FALSE(saysNow(c.sync(rolled), "f4"));
}

TEST_CASE("threads now: copies move with their body, a body that goes into another takes its threads there") {
    Client c;
    const std::vector<Json> hole{points({{10, 10}}), tapped()};
    const Reply r = built(c, boxDocument(all(hole, {row("f5", "steps", {"f4"}, 3, 15, "cut", "b1"), mirrored("f6", "bodies", {"b1"}, originPlane("yz"), "newBody", "b2"),
                                                    moved("f7", {"b1"}, 0, 0, 5), moved("f8", {"b2"}, 0, 100, 0)}),
                                         Json::array({body("b2", "f6")})));
    CHECK(nowOf(r, "f5") == Lines{"b1 f4:hole:pc1:wall@f5.1 from 25 10 15 along 0 0 -1 over 6", "b1 f4:hole:pc1:wall@f5.2 from 40 10 15 along 0 0 -1 over 6"});
    REQUIRE(nowOf(r, "f6").size() == 3);
    CHECK(nowOf(r, "f6").front() == "b2 f4:hole:pc1:wall@f6.m from -10 110 10 along 0 0 -1 over 6");

    Json join = step("f12", "combine");
    join.update({{"target", "b2"}, {"tools", {"b1"}}, {"operation", "join"}, {"keepTools", false}});
    const Reply in = built(c, boxDocument(all(hole, {sketchStep("f10", disc("b", 60, 20, 8)), profileExtrude("f11", "f10", "cb", 30, "newBody", "b2"), join}), Json::array({body("b2", "f11")})));
    CHECK(nowOf(in, "f4") == Lines{"b2 f4:hole:pc1:wall from 10 10 10 along 0 0 -1 over 6"});
}

TEST_CASE("threads now: a scaled thread is none of its size any more, scaled back it is again") {
    Client c;
    const std::vector<Json> hole{points({{10, 10}}), tapped()};
    const Reply twice = built(c, boxDocument(all(hole, {scaled("f5", {"b1"}, 2)})));
    CHECK(threadsOf(twice, "f4").size() == 1);
    CHECK(saysNow(twice, "f4"));
    CHECK(nowOf(twice, "f4").empty());
    CHECK_FALSE(saysNow(built(c, boxDocument(all(hole, {scaled("f5", {"b1"}, 1)}))), "f4"));
    CHECK_FALSE(saysNow(built(c, boxDocument(all(hole, {scaled("f5", {"b1"}, 2), scaled("f6", {"b1"}, 0.5)}))), "f4"));
    // Longer along its axis only: it is as wide as before, but its pitch is not.
    Json tall = scaled("f5", {"b1"}, 1);
    tall.erase("factor");
    tall["factors"] = {{"x", {{"value", 1}}}, {"y", {{"value", 1}}}, {"z", {{"value", 2}}}};
    CHECK(nowOf(built(c, boxDocument(all(hole, {tall}))), "f4").empty());
}

TEST_CASE("threads now: what is cut from the hole later is taken from its thread") {
    Client c;
    const auto open = [&](double from, double to) {
        Json r{{"points", Json::array({point("q1", -5, from), point("q2", 65, from), point("q3", 65, to), point("q4", -5, to)})},
               {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
               {"circles", Json::array()},
               {"constraints", Json::array({constraint("h1", "fix", {"q1"}), constraint("h2", "fix", {"q2"}), constraint("h3", "fix", {"q3"}), constraint("h4", "fix", {"q4"})})}};
        const Reply cut = built(c, boxDocument(all({points({{10, 10}}), tapped()}, {sketchStep("f30", r, "xz"), profileExtrude("f31", "f30", "m1,m2,m3,m4", -20, "cut", "b1")})));
        CHECK(threadsOf(cut, "f4") == Lines{"b1 f4:hole:pc1:wall from 10 10 10 along 0 0 -1 over 6"});
        return nowOf(cut, "f4");
    };
    CHECK(open(8, 12) == Lines{"b1 f4:hole:pc1:wall from 10 10 8 along 0 0 -1 over 4"});  // its mouth
    CHECK(open(1, 12).empty());                                                            // all of it
}

TEST_CASE("threads now: a stud keeps the threads of both its ends, also as a copy, and a thread put on a hole takes the place of the one it had") {
    Client c;
    const std::vector<Json> stud{sketchStep("f10", disc("b", 100, 0, 5)), profileExtrude("f11", "f10", "cb", 30, "newBody", "b2"), boltThread("f12", false), boltThread("f13", true)};
    const auto with = [&](const std::vector<Json>& more, const Json& bodies) { return built(c, boxDocument(all(stud, more), bodies)); };
    const Reply r = with({moved("f14", {"b2"}, 0, 0, 7), mirrored("f15", "bodies", {"b2"}, originPlane("yz"), "newBody", "b3")}, Json::array({body("b2", "f11"), body("b3", "f15")}));
    REQUIRE(nowOf(r, "f12").size() == 1);
    REQUIRE(nowOf(r, "f13").size() == 1);
    CHECK(nowOf(r, "f12") != nowOf(r, "f13"));
    for (const char* id : {"f12", "f13"})
        CHECK(stepResult(r, id)["threadsNow"][0]["origin"]["z"].get<double>() == doctest::Approx(stepResult(r, id)["threads"][0]["origin"]["z"].get<double>() + 7.0).epsilon(1e-12));
    CHECK(threadsOf(r, "f15").size() == 2);

    // One end modelled: its groove is in the body, the other end is still a thread to be drawn, in the copy as well.
    std::vector<Json> half{stud[0], stud[1], boltThread("f12", false), boltThread("f13", true, true), moved("f14", {"b2"}, 0, 0, 7), row("f15", "bodies", {"b2"}, 2, 50, "newBody", "b3")};
    const Reply m = built(c, boxDocument(all(half), Json::array({body("b2", "f11"), body("b3", "f15")})));
    CHECK(nowOf(m, "f12").size() == 1);
    CHECK_FALSE(saysNow(m, "f13"));
    CHECK(threadsOf(m, "f15").size() == 1);

    Json fine = step("f5", "thread");
    fine.update({{"face", {{"body", "b1"}, {"face", "f4:hole:pc1:wall"}}}, {"standard", "isoMetricFine"}, {"size", "M6x0.5"}, {"pitch", mm(0.5)}, {"diameter", mm(6)}, {"fit", "6H"},
                 {"full", true}, {"internal", true}, {"modelled", false}});
    const Reply over = c.sync(boxDocument(all({points({{10, 10}}), tapped()}, {fine})));
    if (stepResult(over, "f5")["state"] == "ok") {
        CHECK(nowOf(over, "f4").empty());
        CHECK(nowOf(over, "f5").size() == 1);
    } else {
        FAIL(stepResult(over, "f5").dump());
    }
}

TEST_CASE("threads now: a hole and its image have one thread at each mouth, and both follow the body") {
    Client c;
    const std::vector<Json> through{points({{30, 20}}), tapped(1, 0, 6), mirrored("f5", "bodies", {"b1"}, originPlane("xy"), "join", "b1")};
    const Reply still = built(c, boxDocument(all(through)));
    CHECK_FALSE(saysNow(still, "f4"));
    CHECK_FALSE(saysNow(still, "f5"));
    const Reply r = built(c, boxDocument(all(through, {moved("f6", {"b1"}, 0, 0, 2)})));
    CHECK(nowOf(r, "f4") == Lines{"b1 f4:hole:pc1:wall from 30 20 12 along 0 0 -1 over 6"});
    CHECK(nowOf(r, "f5") == Lines{"b1 f4:hole:pc1:wall@f5.m from 30 20 -8 along 0 0 1 over 6"});
}

TEST_CASE("threads now: holes that lie on each other share the wall, and each stretch of it has one thread") {
    Client c;
    // The body once more, 5 higher and joined: both holes are one of 15, tapped from 15 to 9 and from 10 to 4.
    const std::vector<Json> into{points({{30, 20}}), tapped(1, 0, 6), row("f5", "bodies", {"b1"}, 2, 5, "join", "b1", "z")};
    const Reply still = built(c, boxDocument(all(into)));
    CHECK_FALSE(saysNow(still, "f4"));
    CHECK_FALSE(saysNow(still, "f5"));
    const Reply r = built(c, boxDocument(all(into, {moved("f6", {"b1"}, 0, 0, 2)})));
    CHECK(nowOf(r, "f4") == Lines{"b1 f4:hole:pc1:wall from 30 20 12 along 0 0 -1 over 6"});
    CHECK(nowOf(r, "f5") == Lines{"b1 f4:hole:pc1:wall@f5.1#2 from 30 20 17 along 0 0 -1 over 5"});
}

TEST_CASE("threads now: pieces of a wall that grew together again are still the wall of its thread") {
    Client c;
    // A rod with a thread over a part of it, holes across it that cut its wall into pieces, and a sheet along it that closes some of the gaps.
    const auto solid = [](const std::string& id, const std::string& type, const std::string& plane, double x, double y, Json size, const std::string& operation) {
        Json s = step(id, type);
        s.update(size);
        s.update({{"plane", originPlane(plane)}, {"center", {{"x", x}, {"y", y}}}, {"operation", operation}, {"body", "b2"}});
        return s;
    };
    Json thread = step("f7", "thread");
    thread.update({{"face", {{"body", "b2"}, {"face", "f3:side"}}}, {"standard", "isoMetric"}, {"size", "M24"}, {"pitch", mm(3)}, {"diameter", mm(24)}, {"fit", "6g"}, {"full", false}, {"length", mm(80)},
                   {"internal", false}, {"modelled", false}});
    Json holes = row("f5", "steps", {"f4"}, 7, 15, "cut", "b2", "z");
    const std::vector<Json> rod{solid("f3", "cylinder", "xy", -2, 0, {{"diameter", mm(24)}, {"height", mm(105)}}, "newBody"), thread,
                                solid("f4", "cylinder", "xz", 4, 7.5, {{"diameter", mm(2)}, {"height", mm(12)}}, "cut"), holes,
                                solid("f6", "box", "yz", 0, 0, {{"width", mm(48)}, {"depth", mm(300)}, {"height", mm(1)}}, "join")};
    const Json bodies = Json::array({body("b2", "f3")});
    const Reply still = built(c, document(all(rod), bodies));
    bool grown = false;
    for (const Json& b : still.header["bodies"])
        for (const Json& f : b["faces"]) grown = grown || (f.contains("absorbed") && f["name"].get<std::string>().rfind("f3:side", 0) == 0);
    REQUIRE(grown);
    CHECK_FALSE(saysNow(still, "f7"));
    const Reply r = built(c, document(all(rod, {moved("f8", {"b2"}, 10, 0, 5)}), bodies));
    REQUIRE(threadsOf(r, "f7").size() == 1);
    REQUIRE(nowOf(r, "f7").size() == 1);
    const Json &was = stepResult(r, "f7")["threads"][0], &now = stepResult(r, "f7")["threadsNow"][0];
    CHECK(now["origin"]["x"].get<double>() == doctest::Approx(was["origin"]["x"].get<double>() + 10.0).epsilon(1e-9));
    CHECK(now["origin"]["z"].get<double>() == doctest::Approx(was["origin"]["z"].get<double>() + 5.0).epsilon(1e-9));
    CHECK(now["length"].get<double>() == doctest::Approx(80.0).epsilon(1e-9));
}
