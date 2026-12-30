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
    Finished render(const RenderMessage& job, const View& view, Progress& progress) override {
        instances.assign(view.instances.begin(), view.instances.end());
        eye = view.camera.eye;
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
    std::vector<RenderInstance> instances;
    RenderVec3 eye{};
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
      "textures":[],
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

TEST_CASE("render shell: a picture may have places and a camera of its own, and the scene keeps its own") {
    Fixture f;
    Json large = scene();
    large["radius"] = 2.5;
    large["looks"][0]["fades"] = true;
    f.give(large, payload());
    REQUIRE(f.renderer.scene);
    CHECK(f.renderer.scene->radius == 2.5);
    f.give(job());
    CHECK(f.renderer.instances.size() == 1);
    CHECK(f.renderer.instances[0].matrix[3] == 0.0);
    CHECK(f.renderer.eye.z == 4.0);

    Json other = job();
    other["seed"] = 5;
    other["instances"] = Json::parse(R"([{"mesh":0,"matrix":[0,-1,0,2, 1,0,0,0, 0,0,1,0],"opacity":0.25},{"mesh":0,"matrix":[1,0,0,0, 0,1,0,0, 0,0,1,0]}])");
    other["camera"] = scene()["camera"];
    other["camera"]["eye"]["z"] = 7;
    f.give(other);
    CHECK(f.sent.back().header["type"] == "result");
    REQUIRE(f.renderer.instances.size() == 2);
    CHECK(f.renderer.instances[0].matrix[3] == 2.0);
    CHECK(f.renderer.instances[0].opacity == 0.25);
    CHECK(f.renderer.eye.z == 7.0);
    // Everything may be gone in a picture.
    other["instances"] = Json::array();
    f.give(other);
    CHECK(f.sent.back().header["type"] == "result");
    CHECK(f.renderer.instances.empty());
    // The next picture without places is the scene again.
    f.give(job());
    CHECK(f.renderer.instances.size() == 1);
    CHECK(f.renderer.eye.z == 4.0);

    const auto refused = [&](const std::function<void(Json&)>& change) {
        Json broken = job();
        broken["instances"] = scene()["instances"];
        broken["camera"] = scene()["camera"];
        change(broken);
        f.sent.clear();
        f.give(broken);
        REQUIRE(f.sent.size() == 1);
        CHECK(f.sent[0].header["type"] == "error");
        CHECK(f.sent[0].header["code"] == "bad_message");
    };
    refused([](Json& j) { j["instances"][0]["mesh"] = 1; });
    refused([](Json& j) { j["instances"][0]["matrix"][0] = 2; });
    refused([](Json& j) { j["instances"][0]["matrix"][0] = -1; });
    refused([](Json& j) { j["instances"][0]["opacity"] = 1.5; });
    refused([](Json& j) { j["camera"]["forward"]["z"] = 0.5; });
    refused([](Json& j) { j["camera"]["far"] = 0.001; });
    refused([](Json& j) { j["seed"] = -1; });
    // It is free for the next picture after each of them.
    f.give(job());
    CHECK(f.sent.back().header["type"] == "result");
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

TEST_CASE("render shell: the pictures on surfaces come as raw pixels, of the right kind and length, and within their limits") {
    // A picture of 2 x 1 pixels as a colour and one as a height, behind the triangle.
    const auto pictured = [] {
        Json m = scene();
        m["textures"] = Json::parse(R"([{"width":2,"height":1,"kind":"color","pixels":{"offset":128,"byteLength":8}},{"width":2,"height":1,"kind":"value","pixels":{"offset":144,"byteLength":2}}])");
        m["looks"][0]["surface"] = Json::parse(R"({"color":0,"roughness":1,"height":1,"tileWidth":0.03,"tileHeight":0.02,"rotation":-20,"relief":0.001,"strength":0.5})");
        m["looks"][0]["coat"] = Json::parse(R"({"weight":0.5,"roughness":0.05})");
        m["looks"][0]["glow"] = Json::parse(R"({"r":1,"g":2,"b":0})");
        m["meshes"][0]["origin"] = Json::parse(R"({"x":1,"y":2,"z":3})");
        return m;
    };
    auto bytes = payload();
    put<std::uint8_t>(bytes, 128, {10, 20, 30, 255, 40, 50, 60, 255});
    put<std::uint8_t>(bytes, 144, {0, 200});
    {
        Fixture f;
        f.give(pictured(), bytes);
        REQUIRE(f.renderer.scene);
        const Scene& s = *f.renderer.scene;
        REQUIRE(s.textures.size() == 2);
        CHECK(s.textures[0].channels == 4);
        CHECK(s.textures[0].pixels[4] == 40);
        CHECK(s.textures[1].channels == 1);
        CHECK(s.textures[1].pixels == std::vector<std::uint8_t>{0, 200});
        CHECK(s.meshes[0].origin.z == 3);
    }
    const std::vector<std::pair<const char*, Json>> cases = {
        {"/textures/0/width", 0}, {"/textures/0/width", 3}, {"/textures/0/height", 2}, {"/textures/0/width", kMaxRenderTextureSide + 1}, {"/textures/0/kind", "png"}, {"/textures/0/kind", "value"},
        {"/textures/0/path", "C:/picture.png"}, {"/textures/0/pixels/byteLength", 7}, {"/textures/0/pixels/offset", 4096}, {"/textures/1/pixels/byteLength", 8}, {"/textures", nullptr},
        {"/looks/0/surface/color", 1}, {"/looks/0/surface/color", 2}, {"/looks/0/surface/color", -1}, {"/looks/0/surface/height", 0}, {"/looks/0/surface/roughness", 9},
        {"/looks/0/surface/tileWidth", 0}, {"/looks/0/surface/tileHeight", -1}, {"/looks/0/surface/rotation", 361}, {"/looks/0/surface/relief", 2}, {"/looks/0/surface/strength", 1.5}, {"/looks/0/surface/file", "a.png"},
        {"/looks/0/coat/weight", 1.5}, {"/looks/0/glow/r", -1}};
    for (const auto& [where, value] : cases) {
        CAPTURE(where);
        CAPTURE(value.dump());
        Fixture f;
        Json m = pictured();
        m[Json::json_pointer(where)] = value;
        f.give(m, bytes);
        REQUIRE(f.sent.size() == 1);
        CHECK(f.sent[0].header["code"] == "bad_message");
        CHECK_FALSE(f.renderer.scene);
    }
    // Each picture fits, all together do not: refused by the sizes, before a buffer is looked at.
    Fixture f;
    Json many = pictured();
    many["textures"] = Json::array();
    for (int i = 0; i < 9; ++i)
        many["textures"].push_back({{"width", kMaxRenderTextureSide}, {"height", kMaxRenderTextureSide}, {"kind", "value"}, {"pixels", {{"offset", 0}, {"byteLength", kMaxRenderTextureSide * kMaxRenderTextureSide}}}});
    many["looks"][0].erase("surface");
    f.give(many, bytes);
    CHECK(f.sent.back().header["code"] == "bad_message");
    CHECK_FALSE(f.renderer.scene);
}

TEST_CASE("render shell: a picture of the surroundings comes as raw pixels of the right length, and none of them is too bright") {
    // 4 x 2 pixels behind the triangle.
    const auto message = [](std::int64_t width, std::int64_t height, std::int64_t bytes) {
        Json m = scene();
        m["light"]["surroundings"] = {{"width", width}, {"height", height}, {"pixels", {{"offset", 128}, {"byteLength", bytes}}}, {"rotation", 30}, {"strength", 2}};
        return m;
    };
    const auto pixels = [](std::uint8_t exponent) {
        auto p = payload();
        for (std::size_t i = 0; i < 8; ++i) put<std::uint8_t>(p, 128 + 4 * i, {static_cast<std::uint8_t>(i), 100, 200, exponent});
        return p;
    };
    Fixture f;
    f.give(message(4, 2, 32), pixels(148));
    REQUIRE(f.renderer.scene);
    REQUIRE(f.renderer.scene->surroundings);
    const Surroundings& s = *f.renderer.scene->surroundings;
    CHECK(s.width == 4);
    CHECK(s.height == 2);
    CHECK(s.rotation == 30);
    CHECK(s.strength == 2);
    REQUIRE(s.pixels.size() == 32);
    CHECK(s.pixels[28] == 7);
    CHECK(s.pixels[31] == 148);

    const auto refused = [&](const Json& m, std::vector<std::uint8_t> p) {
        Fixture g;
        g.give(m, std::move(p));
        return g.sent.back().header["type"] == "error" && !g.renderer.scene;
    };
    CHECK_FALSE(refused(message(4, 2, 32), pixels(0)));
    CHECK(refused(message(4, 2, 32), pixels(149)));
    CHECK(refused(message(4, 2, 28), pixels(100)));
    CHECK(refused(message(5, 2, 32), pixels(100)));
    CHECK(refused(message(4097, 2, 32776), pixels(100)));
    CHECK(refused(message(0, 2, 0), pixels(100)));
    auto cut = pixels(100);
    cut.resize(150);
    CHECK(refused(message(4, 2, 32), cut));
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
