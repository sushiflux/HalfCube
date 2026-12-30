// Saved steps (cache/step_memory.hpp): the results of a timeline written as bytes and taken in by another run. The answer is the same to the
// last byte as a fresh calculation, also when the document changed meanwhile; bytes that are damaged are refused or harmless, never a crash.
// And the bodies of one rebuild meshed on several threads (model/mesh_bodies.hpp): the same bytes as one after the other.
#include "cache/step_memory.hpp"
#include "core/workers.hpp"
#include "exchange/fault_guard.hpp"
#include "features/naming_fixture.hpp"
#include "kernel/surface_mesher.hpp"
#include "model/mesh_bodies.hpp"

#include <TopLoc_Location.hxx>
#include <gp_Trsf.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <atomic>
#include <cstdint>
#include <optional>
#include <random>
#include <string>
#include <string_view>
#include <thread>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

const CancelCheck kNever = [] { return false; };
using Bytes = std::vector<std::uint8_t>;

// A plate with a post on its top face, a bore through the plate and a second body next to it.
Json part(double thickness = 10.0, double post = 12.0, double radius = 4.0) {
    Json plate = profileExtrude("f2", "f1", "l1,l2,l3,l4", thickness, "newBody", "b1");
    plate["name"] = "Geheimname";
    return document(Json::array({sketchStep("f1", rectangle()), plate, faceSketchStep("f3", "b1", "f2:end", disc("a", 10, 10, 5)),
                                 profileExtrude("f4", "f3", "ca", post, "join", "b1"), sketchStep("f5", disc("b", 45, 20, radius)),
                                 profileExtrude("f6", "f5", "cb", 50, "cut", "b1"), sketchStep("f7", disc("c", 120, 0, 8)),
                                 profileExtrude("f8", "f7", "cc", 20, "newBody", "b2")}),
                    Json::array({body("b1", "f2"), body("b2", "f8")}));
}

Bytes saved(const Json& doc) {
    model::Model m;
    syncModel(m, doc, 1);
    std::size_t steps = 0;
    Bytes bytes = m.saveSteps(kNever, steps);
    CHECK(steps == 4);  // the sketches are built again
    return bytes;
}

// What an answer says, without the times and whether a step came from the cache.
Json factsOf(const Reply& r) {
    Json h = r.header;
    h.erase("timings");
    for (Json& s : h["steps"]) {
        s.erase("ms");
        s.erase("cached");
    }
    return h;
}

void checkSame(const Reply& a, const Reply& b) {
    CHECK(factsOf(a) == factsOf(b));
    CHECK(a.payload == b.payload);
}

bool cachedStep(const Reply& r, const std::string& id) {
    for (const Json& s : r.header["steps"])
        if (s["featureId"] == id) return s["cached"].get<bool>();
    FAIL("no step " << id);
    return false;
}

// Refused as no saved steps, or taken in; then a rebuild has to end like any other.
enum class Outcome { Refused, Taken };
Outcome tryLoad(const Bytes& bytes, const Json& doc) {
    model::Model m;
    try {
        m.loadSteps(bytes, kNever);
    } catch (const EngineError& e) {
        CHECK(e.code() == protocol::err::kBadMessage);
        return Outcome::Refused;
    }
    const Reply r = syncModel(m, doc, 1);
    CHECK(r.header["steps"].size() == doc["timeline"].size());
    return Outcome::Taken;
}

} // namespace

TEST_CASE("saved steps: another run gives the same answer to the last byte and builds nothing with shapes again") {
    const Json doc = part();
    const Bytes bytes = saved(doc);
    model::Model fresh;
    const Reply expected = syncModel(fresh, doc, 1);
    model::Model m;
    CHECK(m.loadSteps(bytes, kNever) == 4);
    const Reply r = syncModel(m, doc, 1);
    checkSame(r, expected);
    for (const char* id : {"f2", "f4", "f6", "f8"}) CHECK(cachedStep(r, id));

    // What was taken in is kept like any result: saved once more it gives the same answer again.
    std::size_t steps = 0;
    const Bytes again = m.saveSteps(kNever, steps);
    CHECK(steps == 4);
    model::Model third;
    third.loadSteps(again, kNever);
    checkSame(syncModel(third, doc, 1), expected);
}

TEST_CASE("saved steps: a document that changed since is built from what still holds") {
    const Bytes bytes = saved(part());
    const auto check = [&](const Json& doc, const std::vector<std::string>& kept, const std::vector<std::string>& built) {
        model::Model fresh, m;
        m.loadSteps(bytes, kNever);
        const Reply r = syncModel(m, doc, 1);
        checkSame(r, syncModel(fresh, doc, 1));
        for (const auto& id : kept) CHECK_MESSAGE(cachedStep(r, id), id);
        for (const auto& id : built) CHECK_MESSAGE(!cachedStep(r, id), id);
    };
    check(part(10, 12, 6), {"f2", "f4", "f8"}, {"f6"});
    check(part(10, 15), {"f2", "f8"}, {"f4", "f6"});
    check(part(14), {"f8"}, {"f2", "f4", "f6"});
    Json without = part();
    stepOf(without, "f4")["suppressed"] = true;
    check(without, {"f2", "f8"}, {"f6"});
}

TEST_CASE("saved steps: a modelled thread that was loaded is the same step for what is built on it") {
    // A bolt with a groove; what comes behind it refers to the groove in every way the kind of its result matters.
    Json thread{{"id", "f3"}, {"type", "thread"}, {"name", "f3"}, {"component", "root"}, {"face", {{"body", "b1"}, {"face", "f2:side:cb"}}}, {"standard", "isoMetric"}, {"size", "M10"},
                {"pitch", {{"value", 1.5}, {"unit", "mm"}}}, {"diameter", {{"value", 10}, {"unit", "mm"}}}, {"fit", "6g"}, {"full", false}, {"length", {{"value", 6}, {"unit", "mm"}}},
                {"internal", false}, {"modelled", true}};
    const auto doc = [&](const std::vector<Json>& more, Json bodies = Json::array()) {
        Json steps = Json::array({sketchStep("f1", disc("b", 0, 0, 5)), profileExtrude("f2", "f1", "cb", 30, "newBody", "b1"), thread});
        for (const Json& s : more) steps.push_back(s);
        bodies.insert(bodies.begin(), body("b1", "f2"));
        return document(steps, bodies);
    };
    model::Model first;
    syncModel(first, doc({}), 1);
    std::size_t count = 0;
    const Bytes bytes = first.saveSteps(kNever, count);
    REQUIRE(count == 2);

    const auto on = [](const std::string& id, const std::string& face) {
        return faceSketchStep(id, "b1", face, disc("d", 0, 0, 1));
    };
    const Json copies{{"id", "f5"}, {"type", "mirror"}, {"name", "f5"}, {"component", "root"}, {"source", "steps"}, {"objects", {"f3"}}, {"plane", {{"kind", "originPlane"}, {"plane", "yz"}}},
                      {"operation", "newBody"}, {"body", "b2"}};
    std::size_t refused = 0;
    for (const Json& more : {on("f4", "f3:root"), on("f4", "f3:flank+"), on("f4", "f3:start"), on("f4", "f3:end"), copies}) {
        const Json d = doc({more}, more["id"] == "f5" ? Json::array({body("b2", "f5")}) : Json::array());
        model::Model fresh, loaded;
        loaded.loadSteps(bytes, kNever);
        const Reply a = syncModel(fresh, d, 1), b = syncModel(loaded, d, 1);
        CHECK(cachedStep(b, "f3"));
        CHECK_MESSAGE(factsOf(a) == factsOf(b), a.header["steps"].back().dump() << " and loaded " << b.header["steps"].back().dump());
        if (a.header["steps"].back().contains("problem") && a.header["steps"].back()["problem"]["code"] == "reference_unsuitable") ++refused;
    }
    CHECK(refused == 3);  // the thread starts at the free end of the bolt: there is no face "start"
}

TEST_CASE("saved steps: a change in the same run after loading, and the way back") {
    const Json doc = part();
    model::Model m, fresh;
    m.loadSteps(saved(doc), kNever);
    syncModel(m, doc, 1);
    syncModel(fresh, doc, 1);
    checkSame(syncModel(m, part(10, 12, 7), 2), syncModel(fresh, part(10, 12, 7), 2));
    checkSame(syncModel(m, doc, 3), syncModel(fresh, doc, 3));
}

TEST_CASE("saved steps: no name the user gave is readable in them") {
    const Bytes bytes = saved(part());
    const std::string_view text(reinterpret_cast<const char*>(bytes.data()), bytes.size());
    CHECK(text.find("Geheimname") == std::string_view::npos);
    CHECK(text.find("doc-timeline") == std::string_view::npos);
}

TEST_CASE("saved steps: nothing to save before the first rebuild, and a cancel ends saving and loading") {
    model::Model empty;
    std::size_t steps = 7;
    empty.saveSteps(kNever, steps);
    CHECK(steps == 0);

    const Json doc = part();
    const Bytes bytes = saved(doc);
    const CancelCheck always = [] { return true; };
    model::Model m;
    syncModel(m, doc, 1);
    CHECK_THROWS_AS(m.saveSteps(always, steps), EngineError);
    CHECK_THROWS_AS(m.loadSteps(bytes, always), EngineError);
    checkSame(syncModel(m, doc, 2), [&] {
        model::Model fresh;
        syncModel(fresh, doc, 1);
        return syncModel(fresh, doc, 2);
    }());
}

TEST_CASE("saved steps: bytes that were cut off are refused") {
    const Json doc = part();
    const Bytes bytes = saved(doc);
    CHECK(tryLoad({}, doc) == Outcome::Refused);
    for (std::size_t n = 1; n < bytes.size(); n += std::max<std::size_t>(1, bytes.size() / 400))
        CHECK_MESSAGE(tryLoad(Bytes(bytes.begin(), bytes.begin() + static_cast<std::ptrdiff_t>(n)), doc) == Outcome::Refused, n);
    Bytes longer = bytes;
    longer.push_back(0);
    CHECK(tryLoad(longer, doc) == Outcome::Refused);
}

// Only changes before and behind the block the kernel reads: damage inside that block can end in a memory fault of the kernel, after which an
// engine ends itself, so it is tried in processes of its own (tests/fuzz, kind "steps").
TEST_CASE("saved steps: changed bytes are refused or harmless") {
    const Json doc = part();
    const Bytes bytes = saved(doc);
    for (const std::size_t at : {std::size_t{0}, std::size_t{8}, std::size_t{20}}) {  // the mark, the layout, the build
        Bytes b = bytes;
        b[at] ^= 1;
        CHECK_MESSAGE(tryLoad(b, doc) == Outcome::Refused, at);
    }
    // Bytes from before the keys were hashed with SHA-256.
    Bytes older = bytes;
    older[8] = 1;
    CHECK(tryLoad(older, doc) == Outcome::Refused);
    // Bytes of an engine that cut the faces into triangles another way: the build names it, and the meshes are in the bytes.
    const std::string cut = " mesh " + std::to_string(kernel::kMeshRevision);
    const std::size_t named = std::string_view(reinterpret_cast<const char*>(bytes.data()), bytes.size()).find(cut);
    REQUIRE(named < 200);
    older = bytes;
    older[named + cut.size() - 1] -= 1;
    CHECK(tryLoad(older, doc) == Outcome::Refused);
    // The kernel's block ends with its list of shapes; what follows are the steps.
    const std::string_view text(reinterpret_cast<const char*>(bytes.data()), bytes.size());
    const std::size_t steps = text.find("f2", text.rfind("TShapes"));
    REQUIRE(steps < bytes.size());
    std::mt19937 random(20261216);
    std::size_t refused = 0;
    for (int i = 0; i < 400; ++i) {
        Bytes b = bytes;
        const std::size_t at = steps + random() % (i % 2 == 0 ? std::min<std::size_t>(3000, b.size() - steps) : b.size() - steps);
        const auto place = b.begin() + static_cast<std::ptrdiff_t>(at);
        switch (i % 4) {
        case 0: *place ^= static_cast<std::uint8_t>(1u << (random() % 8)); break;
        case 1: std::fill(place, b.begin() + static_cast<std::ptrdiff_t>(std::min(b.size(), at + 4)), std::uint8_t{0xFF}); break;
        case 2: b.erase(place); break;
        default: b.insert(place, static_cast<std::uint8_t>(random())); break;
        }
        if (tryLoad(b, doc) == Outcome::Refused) ++refused;
    }
    MESSAGE("refused " << refused << " of 400");
    CHECK(refused > 200);
    CHECK_FALSE(exchange::kernelFaulted());
}

TEST_CASE("saved steps: names that are no UTF-8 are refused, no answer could hold them") {
    const Json doc = part();
    const Bytes bytes = saved(doc);
    const std::string_view text(reinterpret_cast<const char*>(bytes.data()), bytes.size());
    const std::size_t name = text.find("f2:side:l1", text.rfind("TShapes"));
    REQUIRE(name < bytes.size());
    // A byte no text has, the start of a longer sign without its rest, a rest without its start, a sign written longer than it is, half a pair.
    for (const std::string_view bad : {"\xFF", "\xC3", "\x80", "\xC0\xAF", "\xED\xA0\x80", "\xF4\x90\x80\x80"}) {
        Bytes b = bytes;
        for (std::size_t i = 0; i < bad.size(); ++i) b[name + 3 + i] = static_cast<std::uint8_t>(bad[i]);
        model::Model m;
        CHECK_THROWS_AS(m.loadSteps(b, kNever), EngineError);
    }
    // What is a sign of several bytes is a name like any other.
    Bytes b = bytes;
    b[name + 3] = 0xC3;
    b[name + 4] = 0xA4;
    model::Model m;
    CHECK(m.loadSteps(b, kNever) == 4);
}

TEST_CASE("bodies meshed on several threads: the same bytes as one after the other, also when they share parts") {
    const auto make = [] {
        std::vector<model::BodyShape> bodies;
        for (int i = 0; i < 40; ++i) bodies.push_back(namedBox("f" + std::to_string(i), gp_Pnt(50.0 * i, 0, 0), gp_Pnt(50.0 * i + 20, 30, 10 + i)));
        // The first five again, moved: they share every face and edge with the originals.
        for (std::size_t i = 0; i < 5; ++i) {
            gp_Trsf away;
            away.SetTranslation(gp_Vec(0, 500, 0));
            model::BodyShape copy = bodies[i];
            const TopLoc_Location to(away);
            copy.shape.Move(to);
            for (auto* list : {&copy.faces, &copy.edges, &copy.vertices})
                for (model::Named& n : *list) n.shape.Move(to);
            bodies.push_back(std::move(copy));
        }
        return bodies;
    };
    const std::vector<model::BodyShape> one = make(), many = make();
    std::vector<model::BodyToMesh> list;
    for (std::size_t i = 0; i < many.size(); ++i) list.push_back({&many[i], "b" + std::to_string(i), "f" + std::to_string(i), "k" + std::to_string(i)});
    std::vector<std::optional<model::MeshedBody>> made(many.size());
    model::meshBodies(list, model::DisplayAccuracy::Normal, kNever, [&](std::size_t i, model::MeshedBody m) { made[i] = std::move(m); }, [](std::size_t) {});
    for (std::size_t i = 0; i < one.size(); ++i) {
        const model::MeshedBody alone = model::meshBody(one[i], list[i].bodyId, list[i].stepId, list[i].meshKey);
        REQUIRE(made[i]);
        CHECK(made[i]->block == alone.block);
        CHECK(made[i]->info.volume == alone.info.volume);
    }

    int asked = 0;
    const std::vector<model::BodyShape> third = make();
    for (std::size_t i = 0; i < third.size(); ++i) list[i].body = &third[i];
    CHECK_THROWS_AS(model::meshBodies(list, model::DisplayAccuracy::Normal, [&] { return ++asked > 1; }, [](std::size_t, model::MeshedBody) {}, [](std::size_t) {}), EngineError);
}

TEST_CASE("workers: every piece runs exactly once, and the waiting is done by the caller") {
    CHECK(workersFor(0) <= 1);
    CHECK(workersFor(1) == 1);
    CHECK(workersFor(1000) <= 16);
    std::vector<std::atomic<int>> runs(200);
    const std::thread::id caller = std::this_thread::get_id();
    bool own = true;
    runOnWorkers(runs.size(), 8, [&](std::size_t i) { ++runs[i]; }, [&] { own = own && std::this_thread::get_id() == caller; });
    CHECK(std::all_of(runs.begin(), runs.end(), [](const std::atomic<int>& n) { return n == 1; }));
    CHECK(own);
}
