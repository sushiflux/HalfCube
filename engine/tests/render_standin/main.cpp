// The stand-in picture program for tests and development, never shipped: the same shell and messages as the real one, behind it a plain ray
// caster that gets clearer with every sample. It lies in its own folder of the build (render-standin-tests) under the name of the real program,
// beside a copy of the sandbox launcher, so it is started exactly like it.
//
// HALFCUBE_TEST_RENDER in the environment makes it misbehave at the first picture: "crash", "hang" (answers nothing any more, not even
// ping), "memory" (error out_of_memory), "memory-exit" (ends with the exit code for no memory), "stubborn" (does not hear a cancel), "slow".
#include "render/shell.hpp"

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <limits>
#include <new>
#include <numbers>
#include <random>
#include <thread>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <tlhelp32.h>
#endif

namespace {

using namespace hc::render;

struct V {
    double x = 0, y = 0, z = 0;
    V operator+(V b) const { return {x + b.x, y + b.y, z + b.z}; }
    V operator-(V b) const { return {x - b.x, y - b.y, z - b.z}; }
    V operator*(double s) const { return {x * s, y * s, z * s}; }
    double operator[](int i) const { return i == 0 ? x : i == 1 ? y : z; }
};
double dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
V unit(V a) { return a * (1.0 / std::sqrt(std::max(dot(a, a), 1e-300))); }
V of(const RenderVec3& v) { return {v.x, v.y, v.z}; }
V of(const RenderRadiance& v) { return {v.r, v.g, v.b}; }
V times(V a, const RenderColor& c) { return {a.x * c.r, a.y * c.g, a.z * c.b}; }

struct Triangle {
    V a, u, v, na, nb, nc;
    std::uint32_t look = 0;
};
struct Node {
    V low, high;
    std::uint32_t first = 0, count = 0;  // count 0: the children are first and first + 1
};
struct Hit {
    double t = std::numeric_limits<double>::infinity(), u = 0, v = 0;
    const Triangle* on = nullptr;
};

// A tree of boxes over the triangles of all instances.
class Tree {
public:
    Tree(const Scene& scene, std::span<const RenderInstance> instances) {
        for (const RenderInstance& at : instances) {
            const Mesh& mesh = scene.meshes[static_cast<std::size_t>(at.mesh)];
            const auto& m = at.matrix;
            const auto turned = [&](const std::vector<float>& from, std::uint32_t i, double shift) {
                const V p{from[i * 3U], from[i * 3U + 1U], from[i * 3U + 2U]};
                return V{m[0] * p.x + m[1] * p.y + m[2] * p.z + m[3] * shift, m[4] * p.x + m[5] * p.y + m[6] * p.z + m[7] * shift, m[8] * p.x + m[9] * p.y + m[10] * p.z + m[11] * shift};
            };
            for (std::size_t t = 0; t * 3 < mesh.indices.size(); ++t) {
                const std::uint32_t i = mesh.indices[t * 3], j = mesh.indices[t * 3 + 1], k = mesh.indices[t * 3 + 2];
                const V a = turned(mesh.positions, i, 1);
                triangles_.push_back({a, turned(mesh.positions, j, 1) - a, turned(mesh.positions, k, 1) - a, turned(mesh.normals, i, 0), turned(mesh.normals, j, 0), turned(mesh.normals, k, 0),
                                      mesh.triangleLooks.empty() ? mesh.look : mesh.triangleLooks[t]});
            }
        }
        // Everything may be gone in a picture.
        if (triangles_.empty()) return;
        nodes_.push_back({});
        split(0, 0, static_cast<std::uint32_t>(triangles_.size()), 0);
    }

    Hit cast(V from, V along, double most, bool any) const {
        Hit hit;
        hit.t = most;
        if (nodes_.empty()) return hit;
        std::array<std::uint32_t, 64> stack{};
        std::size_t depth = 1;
        while (depth > 0) {
            const Node& n = nodes_[stack[--depth]];
            double in = 0, out = hit.t;
            for (int i = 0; i < 3; ++i) {
                const double k = 1.0 / along[i];
                double t0 = (n.low[i] - from[i]) * k, t1 = (n.high[i] - from[i]) * k;
                if (t0 > t1) std::swap(t0, t1);
                if (t0 > in) in = t0;
                if (t1 < out) out = t1;
            }
            if (in > out) continue;
            if (n.count == 0) {
                stack[depth++] = n.first;
                stack[depth++] = n.first + 1;
                continue;
            }
            for (std::uint32_t i = n.first; i < n.first + n.count; ++i) {
                const Triangle& t = triangles_[i];
                const V p = cross(along, t.v);
                const double d = dot(t.u, p);
                if (std::abs(d) < 1e-300) continue;
                const V s = from - t.a;
                const double u = dot(s, p) / d;
                if (u < 0 || u > 1) continue;
                const V q = cross(s, t.u);
                const double v = dot(along, q) / d;
                if (v < 0 || u + v > 1) continue;
                const double at = dot(t.v, q) / d;
                if (at <= 1e-7 || at >= hit.t) continue;
                hit = {at, u, v, &t};
                if (any) return hit;
            }
        }
        return hit;
    }

private:
    void split(std::uint32_t node, std::uint32_t first, std::uint32_t count, int depth) {
        constexpr double endless = std::numeric_limits<double>::infinity();
        V low{endless, endless, endless}, high{-endless, -endless, -endless};
        const auto take = [&](V p) {
            low = {std::min(low.x, p.x), std::min(low.y, p.y), std::min(low.z, p.z)};
            high = {std::max(high.x, p.x), std::max(high.y, p.y), std::max(high.z, p.z)};
        };
        for (std::uint32_t i = first; i < first + count; ++i) {
            const Triangle& t = triangles_[i];
            take(t.a);
            take(t.a + t.u);
            take(t.a + t.v);
        }
        const V margin{1e-9, 1e-9, 1e-9};
        nodes_[node] = {low - margin, high + margin, first, count};
        if (count <= 4 || depth >= 60) return;
        const V size = high - low;
        const int axis = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
        const auto middle = [axis](const Triangle& t) { return 3 * t.a[axis] + t.u[axis] + t.v[axis]; };
        const std::uint32_t half = count / 2;
        const auto begin = triangles_.begin() + first;
        std::nth_element(begin, begin + half, begin + count, [&](const Triangle& a, const Triangle& b) { return middle(a) < middle(b); });
        const auto child = static_cast<std::uint32_t>(nodes_.size());
        nodes_.push_back({});
        nodes_.push_back({});
        nodes_[node].first = child;
        nodes_[node].count = 0;
        split(child, first, half, depth + 1);
        split(child + 1, first + half, count - half, depth + 1);
    }

    std::vector<Triangle> triangles_;
    std::vector<Node> nodes_;
};

// Stops every thread of the process, so that nothing is answered any more.
[[noreturn]] void hang() {
#ifdef _WIN32
    const HANDLE all = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
    THREADENTRY32 entry{};
    entry.dwSize = sizeof entry;
    for (BOOL more = Thread32First(all, &entry); more; more = Thread32Next(all, &entry)) {
        if (entry.th32OwnerProcessID != GetCurrentProcessId() || entry.th32ThreadID == GetCurrentThreadId()) continue;
        if (const HANDLE thread = OpenThread(THREAD_SUSPEND_RESUME, FALSE, entry.th32ThreadID)) SuspendThread(thread);
    }
#endif
    for (;;) std::this_thread::sleep_for(std::chrono::hours(1));
}

struct Light {
    V color;
    double alpha = 1;
};

class StandIn : public Renderer {
public:
    explicit StandIn(std::string mode) : mode_(std::move(mode)) {}

    ReadyMessage describe() override {
        ReadyMessage out;
        out.program = "stand-in";
        out.version = "1";
        out.revision = "stand-in";
        out.devices.push_back({"cpu", "cpu", "Stand-in", true, {}});
        return out;
    }

    void setScene(std::shared_ptr<const Scene> scene) override {
        scene_ = std::move(scene);
    }

    Finished render(const RenderMessage& job, const View& view, Progress& progress) override {
        if (mode_ == "crash") {
            volatile int* nowhere = nullptr;
            *nowhere = 1;
        }
        if (mode_ == "hang") hang();
        if (mode_ == "memory") throw std::bad_alloc();
        if (mode_ == "memory-exit") std::_Exit(kExitOutOfMemory);
        while (mode_ == "stubborn") std::this_thread::sleep_for(std::chrono::seconds(1));

        progress.report("preparing", 0, 0);
        tree_ = std::make_unique<Tree>(*scene_, view.instances);
        camera_ = view.camera;
        lamps_ = view.lamps;
        seed_ = static_cast<std::uint32_t>(job.seed.value_or(0));
        const std::int64_t w = job.size.width, h = job.size.height;
        const std::int64_t samples = std::min<std::int64_t>(job.samples, 64);
        std::vector<float> sum(static_cast<std::size_t>(w * h * 4), 0.0F);
        const auto begin = std::chrono::steady_clock::now();
        std::int64_t done = 0;
        std::string end = "samples";
        while (done < samples && !progress.cancelled()) {
            pass(sum, w, h, done, progress);
            if (progress.cancelled()) break;
            ++done;
            if (mode_ == "slow") std::this_thread::sleep_for(std::chrono::milliseconds(300));
            progress.report("rendering", done, static_cast<double>(done) / static_cast<double>(samples));
            if (done < samples && progress.previewDue()) progress.preview(done, pictureOf(sum, w, h, done));
            if (job.seconds > 0 && std::chrono::duration<double>(std::chrono::steady_clock::now() - begin).count() > job.seconds) {
                end = "time";
                break;
            }
        }
        return {pictureOf(sum, w, h, std::max<std::int64_t>(done, 1)), std::max<std::int64_t>(done, 1), end, "Stand-in"};
    }

private:
    void pass(std::vector<float>& sum, std::int64_t w, std::int64_t h, std::int64_t sample, const Progress& progress) const {
        std::atomic<std::int64_t> next{0};
        const auto rows = [&] {
            for (std::int64_t y = next++; y < h && !progress.cancelled(); y = next++) {
                // The seed names the row and the sample, so the same picture comes out however many threads work.
                std::mt19937 random(static_cast<std::uint32_t>(y * 7919 + sample * 104729 + 1) + seed_ * 15485863U);
                std::uniform_real_distribution<double> r(0, 1);
                for (std::int64_t x = 0; x < w; ++x) {
                    // The first sample goes through the middle of the pixel.
                    const double px = sample == 0 ? 0.5 : r(random), py = sample == 0 ? 0.5 : r(random);
                    const Light l = lightAt((static_cast<double>(x) + px) / static_cast<double>(w), (static_cast<double>(y) + py) / static_cast<double>(h), static_cast<double>(w) / static_cast<double>(h), random);
                    float* out = &sum[static_cast<std::size_t>((y * w + x) * 4)];
                    out[0] += static_cast<float>(l.color.x * l.alpha);
                    out[1] += static_cast<float>(l.color.y * l.alpha);
                    out[2] += static_cast<float>(l.color.z * l.alpha);
                    out[3] += static_cast<float>(l.alpha);
                }
            }
        };
        std::vector<std::thread> threads;
        const unsigned count = std::clamp(std::thread::hardware_concurrency() / 2U, 1U, 8U);
        for (unsigned i = 1; i < count; ++i) threads.emplace_back(rows);
        rows();
        for (std::thread& t : threads) t.join();
    }

    Light lightAt(double u, double v, double aspect, std::mt19937& random) const {
        const RenderCamera& c = camera_;
        const V forward = of(c.forward), up = of(c.up), right = cross(forward, up);
        const double sx = (2 * u - 1) * aspect, sy = 1 - 2 * v;
        V from = of(c.eye), along = forward;
        if (c.projection == "perspective") {
            const double k = std::tan(c.fovY / 2);
            along = forward + right * (sx * k) + up * (sy * k);
            if (c.aperture > 0) {
                std::uniform_real_distribution<double> r(0, 1);
                const double angle = 2 * std::numbers::pi * r(random), radius = c.aperture * std::sqrt(r(random));
                const V shift = right * (std::cos(angle) * radius) + up * (std::sin(angle) * radius);
                along = along * c.focus - shift;
                from = from + shift;
            }
            along = unit(along);
        } else {
            from = from + right * (sx * c.height / 2) + up * (sy * c.height / 2);
        }
        // What is seen where nothing is; a picture of the surroundings also in an orthographic view as a perspective camera sees it.
        const double wide = std::tan(c.fovY / 2);
        const V behind = scene_->surroundings ? sky(c.projection == "perspective" ? along : unit(forward + right * (sx * wide) + up * (sy * wide))) : of(scene_->ground.background);
        const RenderGround& ground = scene_->ground;
        const Hit hit = tree_->cast(from, along, std::numeric_limits<double>::infinity(), false);
        const double toGround = along.z < -1e-9 && from.z > ground.z ? (ground.z - from.z) / along.z : std::numeric_limits<double>::infinity();
        if (hit.on != nullptr && hit.t < toGround) {
            const Triangle& t = *hit.on;
            V normal = unit(t.na * (1 - hit.u - hit.v) + t.nb * hit.u + t.nc * hit.v);
            if (dot(normal, along) > 0) normal = normal * -1;
            const RenderLook& look = scene_->looks[t.look];
            const V at = from + along * hit.t;
            const V soft = times(received(at, normal, random), look.color);
            const V mirrored = times(sky(along - normal * (2 * dot(along, normal))), look.color);
            return {(soft * (1 - look.metalness) + mirrored * look.metalness) * scene_->light.exposure, 1};
        }
        if (std::isfinite(toGround)) {
            const V at = from + along * toGround, up1{0, 0, 1};
            const V open = received(at, up1, random, false), lit = received(at, up1, random, true);
            const double shade = std::clamp((lit.x + lit.y + lit.z) / std::max(open.x + open.y + open.z, 1e-9), 0.0, 1.0);
            if (ground.transparent) return {{}, 1 - shade};
            return {behind * shade * scene_->light.exposure, 1};
        }
        if (ground.transparent) return {{}, 0};
        return {behind * scene_->light.exposure, 1};
    }

    V sky(V d) const {
        if (scene_->surroundings) {
            const Surroundings& s = *scene_->surroundings;
            const double turned = std::atan2(d.x, d.y) + s.rotation * std::numbers::pi / 180;
            const double u = 0.5 + turned / (2 * std::numbers::pi), v = std::acos(std::clamp(d.z, -1.0, 1.0)) / std::numbers::pi;
            const auto x = std::min(s.width - 1, static_cast<std::size_t>((u - std::floor(u)) * static_cast<double>(s.width)));
            const auto y = std::min(s.height - 1, static_cast<std::size_t>(v * static_cast<double>(s.height)));
            const std::uint8_t* p = &s.pixels[(y * s.width + x) * 4];
            const double light = p[3] == 0 ? 0.0 : std::ldexp(s.strength, p[3] - 136);
            return {p[0] * light, p[1] * light, p[2] * light};
        }
        const double k = std::clamp(d.z, 0.0, 1.0);
        return of(scene_->light.horizon) * (1 - k) + of(scene_->light.zenith) * k;
    }

    // The light on a surface divided by pi: the open sky and one point of every lamp.
    V received(V at, V normal, std::mt19937& random, bool shadows = true) const {
        std::uniform_real_distribution<double> r(-0.5, 0.5);
        V out = sky(normal);
        for (const RenderLamp& lamp : scene_->light.lamps) {
            const V right = of(lamp.right), up = of(lamp.up);
            const V to = of(lamp.center) + right * (lamp.width * r(random)) + up * (lamp.height * r(random)) - at;
            const double distance = std::sqrt(dot(to, to));
            const V d = to * (1 / distance);
            const double here = dot(normal, d), there = dot(cross(right, up), d);
            if (here <= 0 || there <= 0) continue;
            if (shadows && tree_->cast(at + normal * 1e-6, d, distance, true).on != nullptr) continue;
            out = out + of(lamp.radiance) * (here * there * lamp.width * lamp.height / (distance * distance * std::numbers::pi));
        }
        for (const RenderOwnLamp& lamp : lamps_) {
            const V to = of(lamp.center) - at;
            const double distance = std::sqrt(dot(to, to));
            const V d = to * (1 / distance);
            const double here = dot(normal, d), there = dot(cross(of(lamp.right), of(lamp.up)), d);
            if (here <= 0 || (lamp.kind != "ball" && there <= 0) || (lamp.angle && there < std::cos(*lamp.angle / 2))) continue;
            if (shadows && tree_->cast(at + normal * 1e-6, d, distance, true).on != nullptr) continue;
            out = out + V{lamp.intensity.r, lamp.intensity.g, lamp.intensity.b} * (here * (lamp.kind == "area" ? there : 1.0) / (distance * distance * std::numbers::pi));
        }
        return out;
    }

    static std::uint8_t byteOf(double linear) {
        const double v = std::clamp(linear, 0.0, 1.0);
        return static_cast<std::uint8_t>(std::lround(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * std::pow(v, 1 / 2.4) - 0.055)));
    }

    static Picture pictureOf(const std::vector<float>& sum, std::int64_t w, std::int64_t h, std::int64_t samples) {
        Picture out{w, h, std::vector<std::uint8_t>(sum.size())};
        for (std::size_t i = 0; i < sum.size(); i += 4) {
            const double alpha = sum[i + 3];
            for (std::size_t k = 0; k < 3; ++k) out.rgba[i + k] = alpha > 0 ? byteOf(sum[i + k] / alpha) : std::uint8_t{0};
            out.rgba[i + 3] = static_cast<std::uint8_t>(std::lround(255 * std::clamp(alpha / static_cast<double>(samples), 0.0, 1.0)));
        }
        return out;
    }

    std::string mode_;
    std::shared_ptr<const Scene> scene_;
    std::unique_ptr<Tree> tree_;
    RenderCamera camera_;
    std::span<const RenderOwnLamp> lamps_;
    std::uint32_t seed_ = 0;
};

} // namespace

int main(int argc, char**) {
    std::string mode;
#ifdef _MSC_VER
    char* text = nullptr;
    std::size_t length = 0;
    if (_dupenv_s(&text, &length, "HALFCUBE_TEST_RENDER") == 0 && text != nullptr) mode = text;
    std::free(text);
#else
    if (const char* text = std::getenv("HALFCUBE_TEST_RENDER")) mode = text;
#endif
    StandIn renderer(mode);
    return runProgram(argc, renderer);
}
