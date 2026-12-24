// The picture program's messages, limits and order of things, with a renderer that only pretends to calculate.
#include "render/shell.hpp"

#include <doctest/doctest.h>

#include <cstring>
#include <limits>
#include <new>
#include <random>

using namespace hc::render;

namespace {

struct Sent {
    Json header;
    std::vector<std::uint8_t> payload;
};

class Pretender : public Renderer {
public:
    ReadyMessage describe() override {
        ReadyMessage out;
        out.program = "stand-in";
        out.version = "test";
        out.devices.push_back({"cpu", "cpu", "Test", true, {}});
        return out;
    }
    void setScene(std::shared_ptr<const Scene> s) override { scene = std::move(s); }
    Finished render(const RenderMessage& job, Progress& progress) override {
        const Picture picture{job.size.width, job.size.height, std::vector<std::uint8_t>(static_cast<std::size_t>(job.size.width * job.size.height * 4), 7)};
        progress.report("rendering", 1, 0.5);
        if (preview) progress.preview(1, picture);
        if (during) during();
        if (noMemory) throw std::bad_alloc();
        if (deviceFails) throw RenderFailure("device_failed", "The device is gone.", "raw \xff text");
        if (wrongSize) return {Picture{1, 1, {0, 0, 0, 0}}, 1, "samples", "Test"};
        return {picture, 5, "noise", "Test"};
    }
    std::shared_ptr<const Scene> scene;
    std::function<void()> during;
    bool preview = true, noMemory = false, deviceFails = false, wrongSize = false;
};

struct Fixture {
    Pretender renderer;
    std::vector<Sent> sent;
    std::function<void(const Json&)> heard;  // what the reader of the answers does at once
    Shell shell{renderer, [this](const std::string& h, std::span<const std::uint8_t> p) {
                    sent.push_back({Json::parse(h), {p.begin(), p.end()}});
                    if (heard) heard(sent.back().header);
                }};
    void give(const Json& m, std::vector<std::uint8_t> payload = {}) {
        shell.receive(m.dump(), std::move(payload));
        shell.runWaiting();
    }
    std::vector<std::string> types() const {
        std::vector<std::string> out;
        for (const Sent& s : sent) out.push_back(s.header["type"]);
        return out;
    }
};

template <class T>
void put(std::vector<std::uint8_t>& to, std::size_t at, std::initializer_list<T> values) {
    if (to.size() < at + values.size() * sizeof(T)) to.resize(at + values.size() * sizeof(T));
    std::memcpy(to.data() + at, values.begin(), values.size() * sizeof(T));
}

// One triangle: positions at 0, normals at 48, indices at 96, looks at 112.
std::vector<std::uint8_t> payload() {
    std::vector<std::uint8_t> p;
    put<float>(p, 0, {0, 0, 0, 1, 0, 0, 0, 1, 0});
    put<float>(p, 48, {0, 0, 1, 0, 0, 1, 0, 0, 1});
    put<std::uint32_t>(p, 96, {0, 1, 2});
    put<std::uint32_t>(p, 112, {0});
    return p;
}

Json scene() {
    return Json::parse(R"({"type":"scene","scene":3,
      "meshes":[{"vertexCount":3,"triangleCount":1,"positions":{"offset":0,"byteLength":36},"normals":{"offset":48,"byteLength":36},
                 "indices":{"offset":96,"byteLength":12},"look":0,"triangleLooks":{"offset":112,"byteLength":4}}],
      "instances":[{"mesh":0,"matrix":[1,0,0,0, 0,1,0,0, 0,0,1,0]}],
      "looks":[{"color":{"r":1,"g":1,"b":1},"metalness":0,"roughness":0.5,"transmission":0,"ior":1.5,"opacity":1}],
      "light":{"zenith":{"r":1,"g":1,"b":1},"horizon":{"r":1,"g":1,"b":1},"exposure":1,
               "lamps":[{"center":{"x":0,"y":0,"z":5},"right":{"x":1,"y":0,"z":0},"up":{"x":0,"y":1,"z":0},"width":1,"height":1,"radiance":{"r":9,"g":9,"b":9}}]},
      "ground":{"z":0,"color":{"r":1,"g":1,"b":1},"roughness":1,"mirror":false,"background":{"r":1,"g":1,"b":1},"transparent":false},
      "camera":{"projection":"perspective","eye":{"x":0,"y":0,"z":4},"forward":{"x":0,"y":0,"z":-1},"up":{"x":0,"y":1,"z":0},
                "fovY":0.6,"height":1,"near":0.01,"far":100,"aperture":0,"focus":4}})");
}

Json job(int id = 9) {
    return {{"type", "render"}, {"job", id}, {"scene", 3}, {"size", {{"width", 16}, {"height", 20}}}, {"samples", 8}, {"noiseThreshold", 0.1}, {"seconds", 0}, {"denoise", true}};
}

} // namespace

TEST_CASE("render shell: hello, scene and picture in order") {
    Fixture f;
    f.give({{"type", "hello"}, {"protocolVersion", kRenderProtocolVersion}});
    f.give(scene(), payload());
    REQUIRE(f.renderer.scene);
    CHECK(f.renderer.scene->meshes[0].indices == std::vector<std::uint32_t>{0, 1, 2});
    CHECK(f.renderer.scene->meshes[0].positions[3] == 1.0F);
    f.give(job());
    CHECK(f.types() == std::vector<std::string>{"ready", "sceneReady", "progress", "preview", "result"});
    CHECK(f.sent[3].payload.size() == 16u * 20u * 4u);
    CHECK(f.sent[4].payload.size() == 16u * 20u * 4u);
    CHECK(f.sent[4].header["end"] == "noise");
    // What the shell writes is what the readers of the protocol take.
    for (const Sent& s : f.sent) CHECK_NOTHROW(readFromProgram(s.header, s.payload.size()));
}

TEST_CASE("render shell: cancel keeps the last whole picture, ping is answered meanwhile, a second picture is refused") {
    Fixture f;
    f.give(scene(), payload());
    f.renderer.during = [&f] {
        f.shell.receive(R"({"type":"ping","id":4})", {});
        f.shell.receive(job(10).dump(), {});
        f.shell.receive(R"({"type":"cancel","job":8})", {});  // another job: nothing happens
        f.shell.receive(R"({"type":"cancel","job":9})", {});
    };
    f.give(job());
    CHECK(f.types() == std::vector<std::string>{"sceneReady", "progress", "preview", "pong", "error", "cancelled"});
    CHECK(f.sent[4].header["code"] == "busy");
    CHECK(f.sent[4].header["job"] == 10);
    CHECK(f.sent[5].payload == f.sent[2].payload);
    f.sent.clear();
    f.renderer.preview = false;
    f.give(job());
    CHECK(f.sent.back().header["type"] == "cancelled");
    CHECK_FALSE(f.sent.back().header.contains("pixels"));
    // A cancel that was meant for the one before does not stop the next one.
    f.renderer.during = nullptr;
    f.shell.receive(R"({"type":"cancel","job":9})", {});
    f.give(job(11));
    CHECK(f.sent.back().header["type"] == "result");
}

TEST_CASE("render shell: a picture asked for the moment the one before is answered can be cancelled") {
    Fixture f;
    f.give(scene(), payload());
    f.heard = [&f](const Json& answer) {
        if (answer["type"] == "result" && answer["job"] == 9) f.shell.receive(job(10).dump(), {});
    };
    f.renderer.during = [&f] { f.shell.receive(R"({"type":"cancel","job":10})", {}); };
    f.give(job(9));
    CHECK(f.sent.back().header["job"] == 10);
    CHECK(f.sent.back().header["type"] == "cancelled");
}

TEST_CASE("render shell: failures are answers and the next picture works") {
    Fixture f;
    f.give(job());
    CHECK(f.sent.back().header["code"] == "bad_message");  // no scene yet
    f.give(scene(), payload());
    f.renderer.noMemory = true;
    f.give(job());
    CHECK(f.sent.back().header["code"] == "out_of_memory");
    CHECK(f.sent.back().header["job"] == 9);
    f.renderer.noMemory = false;
    f.renderer.deviceFails = true;
    f.give(job());
    CHECK(f.sent.back().header["code"] == "device_failed");
    f.renderer.deviceFails = false;
    f.renderer.wrongSize = true;
    f.give(job());
    CHECK(f.sent.back().header["code"] == "internal");
    f.renderer.wrongSize = false;
    f.give(job());
    CHECK(f.sent.back().header["type"] == "result");
}

TEST_CASE("render shell: every limit of a message holds") {
    const std::vector<std::pair<const char*, Json>> cases = {
        {"/scene", 0}, {"/scene", 1.5}, {"/scene", 1e300}, {"/scene", "3"}, {"/meshes", Json::array()}, {"/instances", Json::array()}, {"/looks", Json::array()},
        {"/meshes/0/vertexCount", 4}, {"/meshes/0/vertexCount", 2}, {"/meshes/0/vertexCount", kMaxRenderVertices}, {"/meshes/0/triangleCount", 2}, {"/meshes/0/look", 1},
        {"/meshes/0/positions/offset", 4}, {"/meshes/0/positions/offset", -16}, {"/meshes/0/indices/offset", 1024}, {"/meshes/0/indices/byteLength", kMaxRenderPayloadBytes},
        {"/meshes/0/triangleLooks/byteLength", 0}, {"/instances/0/mesh", 1}, {"/instances/0/mesh", -1}, {"/instances/0/matrix/0", 2}, {"/instances/0/matrix/0", -1},
        {"/instances/0/matrix/3", 1e9}, {"/instances/0/matrix", Json::array({1, 0, 0})}, {"/looks/0/ior", 0.5}, {"/looks/0/color/r", 1.1}, {"/looks/0/unknown", 1},
        {"/light/exposure", 0}, {"/light/lamps/0/width", 0}, {"/light/lamps/0/up/x", 1}, {"/ground/roughness", nullptr}, {"/camera/projection", "fisheye"}, {"/camera/fovY", 4},
        {"/camera/up/z", 1}, {"/camera/far", 0.001}, {"/unknown", 1}};
    for (const auto& [where, value] : cases) {
        CAPTURE(where);
        CAPTURE(value.dump());
        Fixture f;
        Json m = scene();
        m[Json::json_pointer(where)] = value;
        f.give(m, payload());
        REQUIRE(f.sent.size() == 1);
        CHECK(f.sent[0].header["type"] == "error");
        CHECK(f.sent[0].header["code"] == "bad_message");
        CHECK_FALSE(f.renderer.scene);
    }
    for (const auto& [where, value] : std::vector<std::pair<const char*, Json>>{{"/size/width", 8193}, {"/size/width", 15}, {"/size/height", 0}, {"/samples", 0}, {"/samples", kMaxRenderSamples + 1},
                                                                               {"/noiseThreshold", -1}, {"/seconds", 1e9}, {"/denoise", 1}, {"/job", 0}}) {
        CAPTURE(where);
        Fixture f;
        f.give(scene(), payload());
        Json m = job();
        m[Json::json_pointer(where)] = value;
        f.give(m);
        CHECK(f.sent.back().header["code"] == "bad_message");
    }
    Fixture f;
    f.give(scene(), payload());
    Json large = job();
    large["size"] = {{"width", 8192}, {"height", 8192}};
    f.give(large);
    CHECK(f.sent.back().header["code"] == "bad_message");  // each side fits, the number of pixels does not
}

TEST_CASE("render shell: bad numbers in the buffers are refused") {
    const auto refused = [](std::vector<std::uint8_t> p) {
        Fixture f;
        f.give(scene(), std::move(p));
        return f.sent.back().header["type"] == "error" && !f.renderer.scene;
    };
    CHECK_FALSE(refused(payload()));
    auto p = payload();
    put<float>(p, 4, {std::numeric_limits<float>::quiet_NaN()});
    CHECK(refused(p));
    p = payload();
    put<float>(p, 4, {std::numeric_limits<float>::infinity()});
    CHECK(refused(p));
    p = payload();
    put<float>(p, 48, {1e6F});
    CHECK(refused(p));
    p = payload();
    put<std::uint32_t>(p, 100, {3});
    CHECK(refused(p));
    p = payload();
    put<std::uint32_t>(p, 112, {1});
    CHECK(refused(p));
    CHECK(refused({}));
}

TEST_CASE("render shell: changed and random messages never get through half checked and never end the program") {
    std::mt19937 random(20240611);
    const std::string base = scene().dump(), jobText = job().dump();
    const auto bytes = payload();
    int taken = 0;
    for (int i = 0; i < 20000; ++i) {
        Fixture f;
        std::string text = i % 4 == 0 ? jobText : base;
        const int changes = 1 + static_cast<int>(random() % 4);
        for (int k = 0; k < changes; ++k) {
            const std::size_t at = random() % text.size();
            switch (random() % 4) {
            case 0: text[at] = static_cast<char>(random() % 256); break;
            case 1: text.erase(at, 1 + random() % 8); break;
            case 2: text.insert(at, 1, "0123456789-.e[]{}\","[random() % 18]); break;
            default: text.insert(at, text.substr(random() % text.size(), random() % 40)); break;
            }
            if (text.empty()) text = "{";
        }
        auto p = bytes;
        if (i % 3 == 0) p[random() % p.size()] = static_cast<std::uint8_t>(random());
        if (i % 7 == 0) p.resize(random() % (p.size() + 1));
        f.shell.receive(text, p);
        f.shell.runWaiting();
        for (const Sent& s : f.sent) CHECK_NOTHROW(readFromProgram(s.header, s.payload.size()));
        if (f.renderer.scene) {
            ++taken;
            for (const Mesh& m : f.renderer.scene->meshes)
                for (const std::uint32_t v : m.indices) REQUIRE(v * 3 + 2 < m.positions.size());
        }
    }
    CHECK(taken > 0);  // some changes do no harm
}
