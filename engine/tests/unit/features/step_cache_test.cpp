// The step cache of the rebuild (model/model.hpp): several results per step, each under the step's whole key (its own inputs
// and the keys of everything it read) and never outliving the entries it was built from, a bound on the results per step and a
// memory budget for the results kept besides the latest one. Going back to an earlier value takes every step from the
// cache again and gives byte for byte the first answer; a change before a step never brings back a stale result.
#include "features/naming_fixture.hpp"
#include "model/shape_tools.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <map>
#include <string>
#include <vector>

#if defined(_WIN32)
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <psapi.h>
#endif

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json edgeRefs(const std::vector<std::string>& names) {
    Json edges = Json::array();
    for (const std::string& n : names) edges.push_back(Json{{"body", "b1"}, {"edge", n}});
    return edges;
}

Json filletStep(const std::string& id, const std::vector<std::string>& edges, double radius) {
    return Json{{"id", id}, {"type", "fillet"}, {"name", id}, {"component", "root"},
                {"sets", Json::array({Json{{"edges", edgeRefs(edges)}, {"radius", mm(radius)}}})}};
}

Json chamferStep(const std::string& id, const std::vector<std::string>& edges, double distance) {
    return Json{{"id", id}, {"type", "chamfer"}, {"name", id}, {"component", "root"},
                {"sets", Json::array({Json{{"edges", edgeRefs(edges)}, {"kind", "equal"}, {"distance", mm(distance)}}})}};
}

// A plate 100 x 60 x 10 with twenty holes of radius 2 (f1, f2), its four top outer edges rounded with `radius` (f3, the value a
// slider moves), then the top edges of the holes rounded (f4) and their bottom edges chamfered (f5): two heavy steps after the one
// that changes.
Json platePipeline(double radius) {
    Json sketch = rectangle(100, 60);
    std::string region = "l1,l2,l3,l4";
    std::vector<std::string> top, bottom;
    int n = 0;
    for (int i = 0; i < 5; ++i)
        for (int j = 0; j < 4; ++j) {
            char id[12];
            std::snprintf(id, sizeof id, "%02d", ++n);
            const Json hole = disc(id, 15.0 + 17.5 * i, 10.0 + 13.0 * j, 2.0);
            for (const char* list : {"points", "circles", "constraints"})
                for (const Json& e : hole[list]) sketch[list].push_back(e);
            region += std::string("|c") + id;
            top.push_back(std::string("f2:end:c") + id);
            bottom.push_back(std::string("f2:start:c") + id);
        }
    return document(Json::array({sketchStep("f1", sketch), profileExtrude("f2", "f1", region, 10, "newBody", "b1"),
                                 filletStep("f3", {"f2:end:l1", "f2:end:l2", "f2:end:l3", "f2:end:l4"}, radius), filletStep("f4", top, 1.0),
                                 chamferStep("f5", bottom, 0.5)}),
                    Json::array({body("b1", "f2")}));
}

// The box 60 x 40 x `height` (f1, f2), one vertical edge rounded with `radius` (f3), a sketch on the top face that the fillet changed
// (f4) and a boss extruded from it into the body (f5): the later steps find their face by its name.
Json boxWithBoss(double radius, double height = 10.0) {
    Json doc = boxDocument(Json::array({filletStep("f3", {"f2:lateral:p3"}, radius), faceSketchStep("f4", "b1", "f2:end", disc("1", 20, 20, 5)),
                                        profileExtrude("f5", "f4", "c1", 4, "join", "b1")}));
    stepOf(doc, "f2")["distance"] = mm(height);
    return doc;
}

bool cached(const Reply& r, std::string_view step) { return stepResult(r, step)["cached"] == true; }

double msSince(std::chrono::steady_clock::time_point t0) {
    return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
}

// model.sync on a model with a cancel check; the EngineError of a cancel passes through.
Reply syncWith(model::Model& m, const Json& document, std::int64_t revision, const CancelCheck& cancelled) {
    protocol::ModelSyncCommand command;
    protocol::parse(Json{{"revision", revision}, {"document", document}, {"purpose", "commit"}}, command);
    const auto answer = m.sync(command, cancelled);
    Json header = Json::object();
    protocol::writeFields(header, answer.message);
    return {header, answer.payload};
}

// What the cache must never change: the steps' states and the bodies with every name, mesh key and buffer place, and the buffers.
void checkSameAnswer(const Reply& got, const Reply& want) {
    REQUIRE(got.header["steps"].size() == want.header["steps"].size());
    for (std::size_t i = 0; i < want.header["steps"].size(); ++i) {
        Json a = got.header["steps"][i], b = want.header["steps"][i];
        for (Json* s : {&a, &b}) {
            s->erase("cached");
            s->erase("ms");
        }
        CHECK(a == b);
    }
    CHECK(got.header["bodies"] == want.header["bodies"]);
    CHECK(got.payload == want.payload);
}

#if defined(_WIN32)
std::size_t privateBytes() {
    PROCESS_MEMORY_COUNTERS_EX pmc{};
    pmc.cb = sizeof pmc;
    return GetProcessMemoryInfo(GetCurrentProcess(), reinterpret_cast<PROCESS_MEMORY_COUNTERS*>(&pmc), sizeof pmc) ? pmc.PrivateUsage : 0;
}
#endif

// ------------------------------------------------------------------------------------------------ the rod of naming_order_test.cpp

Json solid(const std::string& id, const std::string& type, const std::string& plane, double x, double y, const Json& size, const std::string& operation) {
    Json j{{"id", id}, {"type", type}, {"name", id}, {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", plane}}}, {"center", {{"x", x}, {"y", y}}},
           {"operation", operation}, {"body", "b2"}};
    for (auto it = size.begin(); it != size.end(); ++it) j[it.key()] = it.value();
    return j;
}

// A rod with a row of holes of the given diameter across it, then a thin sheet along it that lets pieces of its wall grow together:
// names there are decided by the order of the body's lists, so the rebuild combines the holes one after the other (CachedStep keys
// with "one tool after the other"). Axes through the faces of the wall refer to them by name.
Json rodDocument(double holeDiameter, const std::vector<std::string>& wallFaces) {
    Json steps = Json::array({solid("f3", "cylinder", "xy", -2, 0, {{"diameter", mm(24)}, {"height", mm(105)}}, "newBody"),
                              solid("f4", "cylinder", "xz", 4, 7.5, {{"diameter", mm(holeDiameter)}, {"height", mm(12)}}, "cut"),
                              Json{{"id", "f5"}, {"type", "pattern"}, {"name", "f5"}, {"component", "root"}, {"source", "steps"}, {"objects", {"f4"}},
                                   {"layout", "rectangular"}, {"direction1", {{"kind", "originAxis"}, {"axis", "z"}}}, {"count1", {{"value", 7}}},
                                   {"distribution", "spacing"}, {"spacing1", mm(15)}, {"operation", "cut"}, {"body", "b2"}},
                              solid("f6", "box", "yz", 0, 0, {{"width", mm(48)}, {"depth", mm(300)}, {"height", mm(1)}}, "join")});
    int n = 0;
    for (const std::string& face : wallFaces)
        steps.push_back(Json{{"id", "f" + std::to_string(7 + n++)}, {"type", "constructionAxis"}, {"name", "axis"}, {"component", "root"}, {"visible", true},
                             {"definition", {{"kind", "faceAxis"}, {"face", {{"body", "b2"}, {"face", face}}}}}});
    return document(steps, Json::array({body("b2", "f3")}));
}

// Every part of the bodies the last sync built, by name, and where it is.
std::map<std::string, gp_Pnt> partsOf(const model::Model& m) {
    std::map<std::string, gp_Pnt> out;
    const inspect::InspectContext context = m.inspectContext("test", [] { return false; });
    const model::BodyShape& shape = *context.solid("b2").shape;
    for (const auto& [kind, list] : {std::pair{"face", &shape.faces}, std::pair{"edge", &shape.edges}, std::pair{"vertex", &shape.vertices}})
        for (const model::Named& p : *list) out[std::string(kind) + " " + p.name] = model::detail::centreOf(p.shape);
    return out;
}

bool sameParts(const std::map<std::string, gp_Pnt>& a, const std::map<std::string, gp_Pnt>& b) {
    if (a.size() != b.size()) return false;
    for (const auto& [name, at] : a) {
        const auto it = b.find(name);
        if (it == b.end() || it->second.Distance(at) > 1e-7) return false;
    }
    return true;
}

} // namespace

TEST_CASE("step cache: the hash that stands for a key is the whole SHA-256") {
    CHECK(features::hashOfKey("sketch\nf1") == "63f06371b6d25db9cd8e1dadfea50b7f816550ed10363fcc8ca1630b3d531d87");
    CHECK(features::hashOfKey("sketch\nf2") != features::hashOfKey("sketch\nf1"));
}

TEST_CASE("step cache: going back to an earlier value takes every step from the cache and gives the first answer byte for byte") {
    Client c;
    const Reply r2 = c.sync(boxWithBoss(2));
    REQUIRE_MESSAGE(r2.header["outcome"] == "ok", r2.header["steps"].dump());
    const Reply r3 = c.sync(boxWithBoss(3));
    REQUIRE(r3.header["outcome"] == "ok");
    CHECK(cached(r3, "f2"));
    for (const char* step : {"f3", "f4", "f5"}) CHECK_FALSE(cached(r3, step));
    CHECK(meshKeyOf(r3, "b1") != meshKeyOf(r2, "b1"));

    // Back to 2: every step comes from the cache, with the names, meshes and mesh keys of the first answer.
    const Reply back = c.sync(boxWithBoss(2));
    for (const char* step : {"f1", "f2", "f3", "f4", "f5"}) CHECK(cached(back, step));
    checkSameAnswer(back, r2);
    // And to 3 again.
    const Reply forth = c.sync(boxWithBoss(3));
    for (const char* step : {"f3", "f4", "f5"}) CHECK(cached(forth, step));
    checkSameAnswer(forth, r3);
}

TEST_CASE("step cache: a change before a step misses its earlier results and gives what a fresh engine gives") {
    model::Model m;
    std::int64_t rev = 0;
    const Reply h10r2 = syncModel(m, boxWithBoss(2, 10), ++rev);
    REQUIRE(h10r2.header["outcome"] == "ok");
    (void)syncModel(m, boxWithBoss(3, 10), ++rev);
    // The fillet radius is one the cache holds, but the box under it is taller now: nothing after the box can come from the cache.
    const Reply h12r2 = syncModel(m, boxWithBoss(2, 12), ++rev);
    REQUIRE(h12r2.header["outcome"] == "ok");
    CHECK(cached(h12r2, "f1"));
    for (const char* step : {"f2", "f3", "f4", "f5"}) CHECK_FALSE(cached(h12r2, step));
    CHECK(volumeOf(h12r2, "b1") > volumeOf(h10r2, "b1"));
    model::Model fresh;
    checkSameAnswer(h12r2, syncModel(fresh, boxWithBoss(2, 12), 1));
    // Back to the first document: all from the cache, the first answer again.
    const Reply again = syncModel(m, boxWithBoss(2, 10), ++rev);
    for (const char* step : {"f1", "f2", "f3", "f4", "f5"}) CHECK(cached(again, step));
    checkSameAnswer(again, h10r2);
}

TEST_CASE("step cache: a step keeps at most CacheLimits::entriesPerStep results, the least recently used goes first") {
    model::Model m;
    m.cacheLimits(model::CacheLimits{2, std::size_t{1} << 30});
    std::int64_t rev = 0;
    const Reply r1 = syncModel(m, boxWithBoss(1), ++rev);
    REQUIRE(r1.header["outcome"] == "ok");
    (void)syncModel(m, boxWithBoss(2), ++rev);
    (void)syncModel(m, boxWithBoss(3), ++rev);
    // Two results per step: radius 1 was the oldest and went, and with it what was built from it.
    const model::CacheStats stats = m.cacheStats();
    CHECK(stats.entries <= 2 * stats.steps);
    const Reply back1 = syncModel(m, boxWithBoss(1), ++rev);
    for (const char* step : {"f3", "f4", "f5"}) CHECK_FALSE(cached(back1, step));
    checkSameAnswer(back1, r1);
    // Radius 3 was used after radius 2, so it is still there.
    const Reply back3 = syncModel(m, boxWithBoss(3), ++rev);
    for (const char* step : {"f3", "f4", "f5"}) CHECK(cached(back3, step));
}

TEST_CASE("step cache: the memory budget evicts the least recently used earlier results first; with no budget it is the single-entry cache") {
    std::int64_t rev = 0;
    SUBCASE("no budget: only the latest result of each step") {
        model::Model m;
        m.cacheLimits(model::CacheLimits{4, 0});
        (void)syncModel(m, boxWithBoss(2), ++rev);
        (void)syncModel(m, boxWithBoss(3), ++rev);
        CHECK(m.cacheStats().spareEntries == 0);
        CHECK(m.cacheStats().entries == m.cacheStats().steps);
        const Reply back = syncModel(m, boxWithBoss(2), ++rev);
        CHECK(cached(back, "f2"));
        for (const char* step : {"f3", "f4", "f5"}) CHECK_FALSE(cached(back, step));
    }
    SUBCASE("a budget one byte short of the earlier results: the oldest of them goes, the more recent ones stay") {
        model::Model m;
        (void)syncModel(m, boxWithBoss(1), ++rev);
        (void)syncModel(m, boxWithBoss(2), ++rev);
        (void)syncModel(m, boxWithBoss(3), ++rev);
        const model::CacheStats all = m.cacheStats();
        CHECK(all.spareEntries == 6);  // f3, f4 and f5 of radius 1 and 2
        CHECK(all.spareBytes > 0);
        m.cacheLimits(model::CacheLimits{4, all.spareBytes - 1});
        const model::CacheStats cut = m.cacheStats();
        CHECK(cut.spareBytes <= all.spareBytes - 1);
        CHECK(cut.spareEntries == 3);  // f3 of radius 1 went, and f4 and f5 built from it with it
        const Reply r2 = syncModel(m, boxWithBoss(2), ++rev);
        for (const char* step : {"f3", "f4", "f5"}) CHECK(cached(r2, step));
        // f3 of radius 1 is built again under its old key, so f4 and f5 have their old keys too; but their old results were built from
        // the evicted entry (other shapes), so they are built again as well.
        const Reply r1 = syncModel(m, boxWithBoss(1), ++rev);
        for (const char* step : {"f3", "f4", "f5"}) CHECK_FALSE(cached(r1, step));
        CHECK(m.cacheStats().spareBytes <= all.spareBytes - 1);
    }
    SUBCASE("the estimate counts the display meshes and grows with the shapes") {
        model::Model m;
        (void)syncModel(m, platePipeline(2), ++rev);
        (void)syncModel(m, platePipeline(3), ++rev);
        const model::CacheStats plate = m.cacheStats();
        model::Model small;
        (void)syncModel(small, boxWithBoss(2), ++rev);
        (void)syncModel(small, boxWithBoss(3), ++rev);
        CHECK(plate.spareBytes > small.cacheStats().spareBytes);
        MESSAGE("estimated earlier results: plate " << plate.spareEntries << " entries " << plate.spareBytes / 1024 << " KiB, box "
                                                    << small.cacheStats().spareEntries << " entries " << small.cacheStats().spareBytes / 1024 << " KiB");
    }
}

TEST_CASE("step cache: names decided by the order of a body's lists stay those of one tool after the other, built and on a cache hit") {
    // The axes refer to the faces of the wall by the names one tool after the other gives (naming_order_test.cpp).
    std::vector<std::string> wall;
    {
        model::Model m;
        m.combineInTurn(model::Model::InTurn::Always);
        const Reply r = syncModel(m, rodDocument(2, {}), 1);
        for (const Json& face : bodyResult(r, "b2")["faces"])
            if (face["name"].get<std::string>().rfind("f3:side", 0) == 0) wall.push_back(face["name"].get<std::string>());
    }
    REQUIRE(wall.size() >= 2);
    const auto reference = [&](double d) {
        model::Model m;
        m.combineInTurn(model::Model::InTurn::Always);
        (void)syncModel(m, rodDocument(d, wall), 1);
        return partsOf(m);
    };
    model::Model m;
    std::int64_t rev = 0;
    const Reply a = syncModel(m, rodDocument(2, wall), ++rev);
    CHECK_MESSAGE(a.header["outcome"] == "ok", a.header["steps"].dump());
    CHECK(sameParts(partsOf(m), reference(2)));
    (void)syncModel(m, rodDocument(2.5, wall), ++rev);
    CHECK(sameParts(partsOf(m), reference(2.5)));
    // Back to 2. A new value walks the timeline a second time here (the holes have to be cut one after the other, which the first
    // walk finds out), and that walk builds every step again: the results of 2 were built from the entries before it and go. So
    // this sync builds again, and the names are those of one tool after the other.
    const Reply back = syncModel(m, rodDocument(2, wall), ++rev);
    CHECK(back.header["outcome"] == "ok");
    CHECK(sameParts(partsOf(m), reference(2)));
    // The same document again: every step from the cache, the cutting step under its key "one tool after the other", the same names.
    const Reply same = syncModel(m, rodDocument(2, wall), ++rev);
    for (const Json& s : same.header["steps"]) CHECK_MESSAGE(s["cached"] == true, s["featureId"]);
    checkSameAnswer(same, back);
    CHECK(sameParts(partsOf(m), reference(2)));
}

TEST_CASE("step cache: a cancel at any point leaves the cache so that every later answer is the one without the cancel") {
    model::Model reference;
    const Reply want2 = syncModel(reference, boxWithBoss(2), 1);
    const Reply want3 = syncModel(reference, boxWithBoss(3), 2);
    REQUIRE(want3.header["outcome"] == "ok");

    model::Model m;
    m.cacheLimits(model::CacheLimits{2, 0});  // tight limits, so results are evicted while the cancelled walks hold theirs
    std::int64_t rev = 0;
    (void)syncModel(m, boxWithBoss(2), ++rev);
    // How often a sync with a new radius polls the cancel check (between steps, inside the solver, the kernel calls and the mesher).
    int total = 0;
    (void)syncWith(m, boxWithBoss(2.4), ++rev, [&] { return ++total < 0; });
    REQUIRE(total > 10);
    // Cancels spread over all of them, the last poll included.
    const int stride = std::max(1, total / 80);
    int cancels = 0, points = 0;
    for (int at = 1; at <= total; at = at == total ? total + 1 : std::min(total, at + stride)) {
        CAPTURE(at);
        ++points;
        // A new radius with a cancel at the at-th poll, then the two documents of the reference without one. A radius never used
        // before, so f3, f4 and f5 are built and every poll of the walk and the mesh is reached in turn.
        int polls = 0;
        try {
            (void)syncWith(m, boxWithBoss(2.5 + 0.001 * at), ++rev, [&] { return ++polls >= at; });
        } catch (const EngineError& e) {
            REQUIRE(e.code() == "cancelled");
            ++cancels;
        }
        checkSameAnswer(syncModel(m, boxWithBoss(2), ++rev), want2);
        checkSameAnswer(syncModel(m, boxWithBoss(3), ++rev), want3);
    }
    // Nearly every point cancels (a new radius polls about as often as the counted one).
    CHECK(cancels + 2 >= points);
    MESSAGE(cancels << " cancels at " << total << " polls");
}

TEST_CASE("step cache: timing of a slider moved back and forth (fillet radius 2, 3, 2, 3, 2 before two heavy steps)") {
    Client c;
    std::string line;
#if defined(_WIN32)
    const std::size_t before = privateBytes();
#endif
    for (const double r : {2.0, 3.0, 2.0, 3.0, 2.0}) {
        const auto t0 = std::chrono::steady_clock::now();
        const Reply reply = c.sync(platePipeline(r));
        const double ms = msSince(t0);
        REQUIRE_MESSAGE(reply.header["outcome"] == "ok", reply.header["steps"].dump());
        char part[64];
        std::snprintf(part, sizeof part, "r %.0f: %.1f ms%s; ", r, ms, stepResult(reply, "f5")["cached"] == true ? " (cached)" : "");
        line += part;
    }
    MESSAGE("step cache timing: " << line);
#if defined(_WIN32)
    MESSAGE("private bytes of the process grew by " << (privateBytes() - before) / 1024 << " KiB over the five syncs");
#endif
}
