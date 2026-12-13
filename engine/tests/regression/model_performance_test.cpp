// Timing of a model with many timeline steps (roadmap 3.8): a plate with 120 blind holes (a sketch on the top face and a hole step
// each), six rows of cut holes made by patterns, the four outer top edges rounded and the four bottom edges chamfered. That is about
// 260 steps, the size of a long real history. What is measured is the whole answer to model.sync as the application waits for it:
// the rebuild of the steps that are not in the step cache, the checks, the display meshes and writing the answer.
//
//   first build        every step is built (a fresh engine);
//   late change        the radius of the fillet at the end: everything before it comes from the cache, the last two steps are built;
//   middle change      the diameter of a hole in the middle: the half after it is built again;
//   early change       the diameter of the first hole: all steps after it are built again (what a user pays for changing a first step);
//   going back         the document used just before: every step from the cache.
//
// The model is built, not simulated: the bodies of an incremental answer must be those of a fresh engine for the same document, so
// the test also proves the cache gives the same result for 260 steps as the plain rebuild. The thresholds are about three times the
// time measured on a fast desktop PC (see the constants), rounded up; they catch a change that makes a rebuild several times slower or
// that makes an incremental rebuild build steps it should have taken from the cache, not a few percent. A slower machine or one under
// load may need larger values. Debug builds skip the test: the thresholds are for an optimised build.
#include "timeline_support.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <iomanip>
#include <iostream>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

#ifdef NDEBUG
constexpr bool kOptimized = true;
#else
constexpr bool kOptimized = false;
#endif

// What the thresholds guard (milliseconds of the whole model.sync answer). Measured on a fast desktop PC (Windows 11, MSVC 19.44, Release,
// 262 steps, 2026-12-13, two sessions): first build 13.2 to 17.4 s, late change 1.5 to 2.1 s (median of five 1.5 and 1.9), middle change 10.3 to
// 15.7 s, early change 14.3 to 16.6 s, going back 0.6 to 2.2 s. Thresholds are about three times the typical values. The cost of a step grows with the holes already in the
// plate (a boolean on a body of many faces), which is why the middle change costs most of a full build.
constexpr double kFullBuildMaxMs = 40000;
constexpr double kLateChangeMaxMs = 4500;
constexpr double kMiddleChangeMaxMs = 35000;
constexpr double kEarlyChangeMaxMs = 50000;
constexpr double kBackMaxMs = 3500;

constexpr int kColumns = 12;
constexpr int kRows = 10;
constexpr int kPatternRows = 6;
constexpr double kPlateWidth = 340.0;
constexpr double kPlateDepth = 220.0;
constexpr double kPlateHeight = 10.0;

std::string numbered(const char* prefix, int n) {
    char text[16];
    std::snprintf(text, sizeof text, "%s%03d", prefix, n);
    return text;
}

Json holeStep(const std::string& id, const std::string& sketch, const std::string& point, double diameter) {
    return Json{{"id", id}, {"type", "hole"}, {"name", id}, {"component", "root"},
                {"placement", {{"kind", "points"}, {"points", Json::array({Json{{"kind", "sketchPoint"}, {"sketch", sketch}, {"point", point}}})}}},
                {"holeType", "simple"}, {"diameter", mm(diameter)}, {"depth", mm(3)}, {"body", "b1"}};
}

Json edgeList(const std::vector<std::string>& names) {
    Json edges = Json::array();
    for (const std::string& n : names) edges.push_back(Json{{"body", "b1"}, {"edge", n}});
    return edges;
}

// The plate with all its steps. `firstHole`, `middleHole` and `radius` are the three values the test changes: the diameter of the
// first and of the 60th hole and the radius of the fillet.
struct Values {
    double firstHole = 6.0;
    double middleHole = 6.0;
    double radius = 2.0;
};

Json manySteps(const Values& v) {
    Json steps = Json::array({sketchStep("f001", rectangle(kPlateWidth, kPlateDepth)), profileExtrude("f002", "f001", "l1,l2,l3,l4", kPlateHeight, "newBody", "b1")});
    int holes = 0;
    for (int j = 0; j < kRows; ++j)
        for (int i = 0; i < kColumns; ++i) {
            const std::string tag = numbered("a", holes);
            const double diameter = holes == 0 ? v.firstHole : holes == 60 ? v.middleHole : 6.0;
            steps.push_back(faceSketchStep(numbered("s", holes), "b1", "f002:end", disc(tag, 15.0 + 28.0 * i, 10.0 + 15.0 * j, 3.0)));
            steps.push_back(holeStep(numbered("h", holes), numbered("s", holes), "pc" + tag, diameter));
            ++holes;
        }
    // Rows of through holes made by a pattern each: a disc cut through the plate (a sketch on the xy plane), then the pattern of that cut.
    for (int k = 0; k < kPatternRows; ++k) {
        const std::string tag = numbered("p", k);
        steps.push_back(sketchStep(numbered("t", k), disc(tag, 15.0, 168.0 + 8.0 * k, 2.0)));
        steps.push_back(profileExtrude(numbered("u", k), numbered("t", k), "c" + tag, kPlateHeight, "cut", "b1"));
        steps.push_back(Json{{"id", numbered("q", k)}, {"type", "pattern"}, {"name", numbered("q", k)}, {"component", "root"}, {"source", "steps"},
                             {"objects", Json::array({numbered("u", k)})}, {"layout", "rectangular"}, {"direction1", {{"kind", "originAxis"}, {"axis", "x"}}},
                             {"count1", {{"value", 8}}}, {"distribution", "spacing"}, {"spacing1", mm(30)}, {"operation", "cut"}, {"body", "b1"}});
    }
    steps.push_back(Json{{"id", "z001"}, {"type", "fillet"}, {"name", "z001"}, {"component", "root"},
                         {"sets", Json::array({Json{{"edges", edgeList({"f002:end:l1", "f002:end:l2", "f002:end:l3", "f002:end:l4"})}, {"radius", mm(v.radius)}}})}});
    steps.push_back(Json{{"id", "z002"}, {"type", "chamfer"}, {"name", "z002"}, {"component", "root"},
                         {"sets", Json::array({Json{{"edges", edgeList({"f002:start:l1", "f002:start:l2", "f002:start:l3", "f002:start:l4"})},
                                                    {"kind", "equal"}, {"distance", mm(1)}}})}});
    return document(steps, Json::array({body("b1", "f002")}));
}

double msSince(std::chrono::steady_clock::time_point t0) { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(); }

double median(std::vector<double> v) {
    std::sort(v.begin(), v.end());
    return v[v.size() / 2];
}

bool cached(const Reply& r, const std::string& step) { return stepResult(r, step)["cached"] == true; }

// How many steps of the answer came from the cache.
int cachedCount(const Reply& r) {
    int n = 0;
    for (const Json& s : r.header["steps"]) n += s.value("cached", false) ? 1 : 0;
    return n;
}

struct Timed {
    Reply reply;
    double ms;
};

Timed timedSync(Client& c, const Json& document) {
    const auto t0 = std::chrono::steady_clock::now();
    Reply reply = c.sync(document);
    return {std::move(reply), msSince(t0)};
}

void report(const char* what, const std::vector<double>& ms, double threshold) {
    const double m = median(ms);
    std::cout << std::fixed << std::setprecision(1) << "model performance: " << what << ": median " << m << " ms of";
    for (const double v : ms) std::cout << " " << v;
    std::cout << " ms, threshold " << threshold << " ms\n";
    CHECK_MESSAGE(m <= threshold, what << " took " << m << " ms, threshold " << threshold << " ms");
}

} // namespace

TEST_CASE("model performance: a plate of about 260 steps, built, changed late, in the middle and early, and taken back") {
    if (!kOptimized) {
        MESSAGE("skipped: the thresholds are for an optimised build");
        return;
    }
    const Json base = manySteps(Values{});
    const int stepCount = static_cast<int>(base["timeline"].size());
    REQUIRE(stepCount >= 250);
    REQUIRE(stepCount <= 300);
    std::cout << "model performance: " << stepCount << " steps\n";

    // First build: a fresh engine every run.
    std::vector<double> full;
    double volume = 0.0;
    for (int run = 0; run < 2; ++run) {
        Client c;
        const Timed t = timedSync(c, base);
        REQUIRE_MESSAGE(t.reply.header["outcome"] == "ok", t.reply.header["steps"].dump());
        CHECK(cachedCount(t.reply) == 0);
        for (const Json& s : t.reply.header["steps"]) CHECK_MESSAGE(s["state"] == "ok", s.dump());
        volume = bodyResult(t.reply, "b1")["volume"].get<double>();
        full.push_back(t.ms);
    }
    report("first build", full, kFullBuildMaxMs);
    // 120 blind holes, 48 through holes, the rounded and the chamfered edges: well below the plain plate, well above half of it.
    const double plate = kPlateWidth * kPlateDepth * kPlateHeight;
    CHECK(volume < plate);
    CHECK(volume > 0.9 * plate);

    Client c;
    REQUIRE(c.sync(base).header["outcome"] == "ok");

    // Late change: the radius of the fillet, a value never used before each time.
    std::vector<double> late;
    for (int run = 1; run <= 5; ++run) {
        Values v;
        v.radius = 2.0 + 0.25 * run;
        const Timed t = timedSync(c, manySteps(v));
        REQUIRE_MESSAGE(t.reply.header["outcome"] == "ok", t.reply.header["steps"].dump());
        // Everything before the fillet comes from the cache, the fillet and the chamfer after it are built.
        CHECK(cachedCount(t.reply) == stepCount - 2);
        CHECK_FALSE(cached(t.reply, "z001"));
        CHECK_FALSE(cached(t.reply, "z002"));
        CHECK(cached(t.reply, "q005"));
        late.push_back(t.ms);
    }
    report("late change (fillet radius)", late, kLateChangeMaxMs);

    // Middle change: the 60th hole, a diameter never used before. The 59 holes before it and the plate come from the cache.
    std::vector<double> middle;
    for (int run = 1; run <= 2; ++run) {
        Values v;
        v.middleHole = 6.0 + 0.1 * run;
        const Timed t = timedSync(c, manySteps(v));
        REQUIRE_MESSAGE(t.reply.header["outcome"] == "ok", t.reply.header["steps"].dump());
        CHECK(cached(t.reply, "h059"));
        CHECK_FALSE(cached(t.reply, "h060"));
        CHECK_FALSE(cached(t.reply, "z002"));
        middle.push_back(t.ms);
    }
    report("middle change (hole 60)", middle, kMiddleChangeMaxMs);

    // Early change: the first hole. Every step after it is built again; the plate and the first sketch come from the cache.
    std::vector<double> early;
    Values earlyValues;
    for (int run = 1; run <= 2; ++run) {
        earlyValues.firstHole = 6.0 + 0.1 * run;
        const Timed t = timedSync(c, manySteps(earlyValues));
        REQUIRE_MESSAGE(t.reply.header["outcome"] == "ok", t.reply.header["steps"].dump());
        CHECK(cached(t.reply, "f002"));
        CHECK(cached(t.reply, "s000"));
        CHECK_FALSE(cached(t.reply, "h000"));
        CHECK_FALSE(cached(t.reply, "z002"));
        early.push_back(t.ms);
    }
    report("early change (hole 1)", early, kEarlyChangeMaxMs);

    // The incremental answer is the answer of a fresh engine for the same document, byte for byte in the bodies.
    {
        Client fresh;
        const Reply want = fresh.sync(manySteps(earlyValues));
        const Reply got = c.sync(manySteps(earlyValues));
        CHECK(cachedCount(got) == stepCount);
        CHECK(bodyResult(got, "b1")["volume"] == bodyResult(want, "b1")["volume"]);
        CHECK(bodyResult(got, "b1")["meshKey"] == bodyResult(want, "b1")["meshKey"]);
        CHECK(bodyResult(got, "b1")["faces"] == bodyResult(want, "b1")["faces"]);
        CHECK(bodyResult(got, "b1")["edges"] == bodyResult(want, "b1")["edges"]);
    }

    // Going back: a document, another one, the first again. Every step of the first comes from the cache and the answer is the first one. (The
    // cache keeps a bounded number of results per step, so "back" means the document used just before, not one from long ago.)
    std::vector<double> back;
    for (int run = 1; run <= 3; ++run) {
        Values first, second;
        first.radius = 5.0 + 0.5 * run;
        second.radius = first.radius + 0.25;
        const Reply a = c.sync(manySteps(first));
        REQUIRE(a.header["outcome"] == "ok");
        REQUIRE(c.sync(manySteps(second)).header["outcome"] == "ok");
        const Timed t = timedSync(c, manySteps(first));
        REQUIRE(t.reply.header["outcome"] == "ok");
        CHECK(cachedCount(t.reply) == stepCount);
        CHECK(bodyResult(t.reply, "b1")["volume"] == bodyResult(a, "b1")["volume"]);
        CHECK(bodyResult(t.reply, "b1")["meshKey"] == bodyResult(a, "b1")["meshKey"]);
        back.push_back(t.ms);
    }
    report("going back to the document used before", back, kBackMaxMs);
}
