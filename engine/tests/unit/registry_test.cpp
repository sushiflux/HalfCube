// The registry of step kinds: every step type of the protocol has exactly one kind, every kind is reached through
// model.sync, and the rebuild through the registry gives the answers recorded from the engine before it (byte for byte
// in the mesh buffers, the same mesh keys, names, volumes and problem codes).
#include "features/feature.hpp"
#include "timeline_support.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <fstream>
#include <iterator>
#include <set>
#include <sstream>
#include <stdexcept>
#include <string>
#include <variant>

using namespace hc;
using namespace hc::testing;

namespace {

Json readJson(const std::string& path) {
    std::ifstream in(path, std::ios::binary);
    REQUIRE(in.good());
    std::stringstream text;
    text << in.rdbuf();
    return Json::parse(text.str());
}

std::vector<std::uint8_t> readBytes(const std::string& path) {
    std::ifstream in(path, std::ios::binary);
    REQUIRE(in.good());
    return {std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>()};
}

// Differences between an answer and a recorded one, by the rule of the app's contract tests (tests/fixtures/engine/
// recording.ts): timings, revision, replyTo and cached are left out; volume, area and expectedVolume relative 1e-9, the entries of an
// inertia tensor 1e-9 of its largest one, other numbers 1e-6; every other value and every key exactly (a key only one side has is a difference).
void differences(const Json& actual, const Json& expected, const std::string& path, std::vector<std::string>& out) {
    static const std::set<std::string> timing{"timeMs", "profilesMs", "ms", "timings", "replyTo", "cached", "revision"};
    if (expected.is_number() && actual.is_number()) {
        const std::string key = path.substr(path.rfind('.') + 1);
        const double e = expected.get<double>(), a = actual.get<double>();
        const bool relative = key == "volume" || key == "area" || key == "expectedVolume";
        const double tolerance = relative ? 1e-9 * std::max(1.0, std::abs(e)) : 1e-6;
        if (!(std::abs(a - e) <= tolerance)) out.push_back(path + ": " + actual.dump() + " instead of " + expected.dump());
        return;
    }
    if (expected.is_array()) {
        if (!actual.is_array() || actual.size() != expected.size()) {
            out.push_back(path + ": " + std::to_string(actual.size()) + " entries instead of " + std::to_string(expected.size()));
            return;
        }
        for (std::size_t i = 0; i < expected.size(); ++i) differences(actual[i], expected[i], path + "[" + std::to_string(i) + "]", out);
        return;
    }
    if (expected.is_object()) {
        if (!actual.is_object()) {
            out.push_back(path + ": not an object");
            return;
        }
        if (path.ends_with(".inertia") && actual.size() == expected.size()) {
            double size = 1.0;
            for (const Json& e : expected) size = std::max(size, std::abs(e.get<double>()));
            for (auto it = expected.begin(); it != expected.end(); ++it)
                if (!actual.contains(it.key()) || !(std::abs(actual[it.key()].get<double>() - it->get<double>()) <= 1e-9 * size)) out.push_back(path + "." + it.key() + " differs");
            return;
        }
        std::set<std::string> keys;
        for (auto it = expected.begin(); it != expected.end(); ++it) keys.insert(it.key());
        for (auto it = actual.begin(); it != actual.end(); ++it) keys.insert(it.key());
        for (const std::string& k : keys) {
            if (timing.count(k)) continue;
            if (!expected.contains(k) || !actual.contains(k)) {
                out.push_back(path + "." + k + ": present on one side only");
                continue;
            }
            differences(actual[k], expected[k], path + "." + k, out);
        }
        return;
    }
    if (actual != expected) out.push_back(path + ": " + actual.dump() + " instead of " + expected.dump());
}

const char* kRecordedSyncs[] = {"sync-rectangle",   "sync-rectangle-preview", "sync-disc-xz",           "sync-hole-fine",         "sync-hole-symmetric",
                                "sync-hole-very-fine", "sync-face-join",      "sync-face-join-preview", "sync-face-sketch",       "sync-face-sketch-bound",
                                "sync-face-sketch-join", "sync-face-sketch-lost", "sync-face-sketch-split"};

} // namespace

TEST_CASE("registry: every step type of the protocol has exactly one kind, and every kind one step type") {
    const features::Registry& r = features::builtinRegistry();
    constexpr std::size_t variants = std::variant_size_v<protocol::Feature>;
    CHECK(r.kinds().size() == variants);
    std::set<std::string> types;
    [&]<std::size_t... I>(std::index_sequence<I...>) {
        // A default step of each alternative carries its type tag (the generator sets the constant).
        ((types.insert(features::typeOf(protocol::Feature(std::in_place_index<I>))), (void)0), ...);
    }(std::make_index_sequence<variants>{});
    CHECK(types.size() == variants);
    for (const std::string& t : types) {
        INFO(t);
        const features::FeatureKind* kind = r.find(t);
        REQUIRE(kind != nullptr);
        CHECK(std::string(kind->type()) == t);
    }
    // The kinds of today. The sketch, the construction steps, the coordinate system, the 3D curve and the remove step (it only ends bodies) have no
    // bodies.
    CHECK(types == std::set<std::string>{"align",  "box",  "cadImport",  "chamfer",     "coil",   "combine",         "constructionAxis", "constructionPlane",
                                         "constructionPoint", "coordinateSystem", "curve3d", "cylinder", "draft", "emboss", "extrude",  "fillet",   "hole",   "loft",   "meshImport",
                                         "mirror", "move",       "offsetFace",  "pattern", "pipe",           "remove",           "replaceFace",
                                         "revolve", "rib",       "scale",       "shell",  "sketch",          "sphere",           "splitBody",
                                         "splitFace", "splitSilhouette", "sweep", "thicken", "thread",      "torus",            "web"});
    const std::set<std::string> withoutBodies{"sketch", "constructionPlane", "constructionAxis", "constructionPoint", "coordinateSystem", "curve3d", "remove"};
    for (const std::string& t : types) {
        INFO(t);
        CHECK(r.find(t)->buildsBodies() == (withoutBodies.count(t) == 0));
    }

    // A type registered twice is refused.
    features::Registry twice;
    twice.add(*r.find("sketch"));
    CHECK_THROWS_AS(twice.add(*r.find("sketch")), std::logic_error);
    // A step without a kind is an internal error, never a crash.
    CHECK_THROWS_AS((void)twice.of(protocol::Feature(protocol::ExtrudeFeature{})), EngineError);
}

TEST_CASE("registry: every registered kind is reached through model.sync") {
    // One step of each kind that builds: a sketch and an extrusion of it (the stubs are reached in
    // tests/unit/features/body_operation_test.cpp).
    Client c;
    const Reply r = c.sync(boxDocument());
    REQUIRE(r.header["type"] == "modelResult");
    std::set<std::string> reached;
    for (const Json& s : r.header["steps"]) {
        CHECK(s["state"] == "ok");
        reached.insert(s["featureId"].get<std::string>());
    }
    CHECK(reached == std::set<std::string>{"f1", "f2"});
    CHECK(bodyResult(r, "b1")["volume"].get<double>() == doctest::Approx(24000.0).epsilon(1e-9));
}

TEST_CASE("registry: the recorded engine answers come out the same through the registry, the mesh buffers byte for byte") {
    for (const char* name : kRecordedSyncs) {
        INFO(name);
        const std::string base = std::string(HC_ENGINE_FIXTURES_DIR) + "/" + name;
        const Json fixture = readJson(base + ".json");
        Client c;
        Json command = fixture["command"];
        command["revision"] = 1;
        const Reply r = c.call(command);
        REQUIRE(r.header["type"] == "modelResult");
        std::vector<std::string> diff;
        differences(r.header, fixture["reply"], "$", diff);
        CHECK_MESSAGE(diff.empty(), diff.size() << " differences, the first: " << (diff.empty() ? std::string() : diff.front()));
        CHECK_FALSE(r.header.contains("endedBodies"));  // absent when no step ended a body
        if (fixture.contains("payload") && fixture["payload"].is_string()) CHECK(r.payload == readBytes(std::string(HC_ENGINE_FIXTURES_DIR) + "/" + fixture["payload"].get<std::string>()));
    }
}

TEST_CASE("registry: the mesh keys of an old document are unchanged") {
    // Format 1 documents from before the registry; the keys are those of the recorded fixtures.
    const struct {
        const char* fixture;
        const char* meshKey;
    } known[] = {
        {"sync-rectangle", "7f8dd6ad0ab4ed8fe6635467e934df732725ab2c3c530b70289c73cd19882eb2"},
        {"sync-disc-xz", "7491260319a0670bbdf5fbb46590de77c41fe023d18cf467677145252f66ee6b"},
        {"sync-hole-fine", "7c09068197b9e1ca58f4ea1ca97cbf1a24ec8cb6e4e7719e6ffd91b0ca87af49"},
        {"sync-hole-symmetric", "bf2b94f66480cfc4ed3bf912a629ef1b3bab902f55a3f5e5ca609434858948a0"},
        {"sync-face-join", "8ea5309e21de9cee75664777528cc9222ae46cb67e17575560c3ce333a67e48f"},
        {"sync-face-sketch-split", "b66db4dbd8fe0aabd4edc6d6210c710b52cdf9454eb4fcbbab8b7b0ce28efdca"},
    };
    for (const auto& k : known) {
        INFO(k.fixture);
        const Json fixture = readJson(std::string(HC_ENGINE_FIXTURES_DIR) + "/" + k.fixture + ".json");
        Client c;
        Json command = fixture["command"];
        command["revision"] = 1;
        const Reply first = c.call(command);
        REQUIRE(first.header["bodies"].size() == 1);
        CHECK(first.header["bodies"][0]["meshKey"] == k.meshKey);
        // From the cache: the same key again.
        command["revision"] = 2;
        const Reply again = c.call(command);
        CHECK(again.header["bodies"][0]["meshKey"] == k.meshKey);
        CHECK(again.payload == first.payload);
    }
}
