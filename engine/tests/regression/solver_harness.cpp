#include "solver_harness.hpp"

#include <cmath>
#include <cstdint>
#include <stdexcept>

namespace hc::regression {

Harness::Harness() : engine_(out_, EngineOptions{}) {
    engine_.receive(Json{{"type", "hello"}, {"id", 1}, {"protocol", protocol::kVersion}, {"protocolId", protocol::kProtocolId}, {"client", "solver regression"}}.dump(), {});
    while (engine_.runNext(false)) {
    }
    if (out_.messages.empty() || out_.messages.back().value("type", "") != "helloResult") throw std::runtime_error("the engine did not answer hello");
    out_.messages.clear();
}

Json Harness::solve(const Json& sketch, const Json& drag, bool diagnose, bool profiles) {
    const std::int64_t id = nextId_++;
    Json request{{"type", "sketch.solve"}, {"id", id}, {"sketch", sketch}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"diagnose", diagnose}, {"profiles", profiles}};
    if (!drag.is_null()) request["drag"] = drag;
    const std::string text = request.dump();
    const auto t0 = std::chrono::steady_clock::now();
    engine_.receive(text, {});
    while (engine_.runNext(false)) {
    }
    wallMs_ = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    Json answer;
    for (const Json& m : out_.messages)
        if (m.contains("replyTo") && m["replyTo"] == id) answer = m;
    out_.messages.clear();
    if (answer.is_null()) throw std::runtime_error("the engine gave no answer to sketch.solve");
    if (record) record->push_back(answer);
    return answer;
}

// ------------------------------------------------------------------------------------------------ builders

namespace {

Json quantity(double v, const char* unit) { return Json{{"value", v}, {"unit", unit}}; }

// mulberry32: the same generator as the catalogue's builder, so the grids look like its P cases.
class Rng {
public:
    explicit Rng(std::uint32_t seed) : a_(seed) {}
    double next() {  // [0, 1)
        a_ += 0x6d2b79f5u;
        std::uint32_t t = a_;
        t = (t ^ (t >> 15)) * (1u | t);
        t = (t + ((t ^ (t >> 7)) * (61u | t))) ^ t;
        return static_cast<double>(t ^ (t >> 14)) / 4294967296.0;
    }
    double offset(double size) { return (next() - 0.5) * 2.0 * size; }

private:
    std::uint32_t a_;
};

} // namespace

void SketchBuilder::point(const std::string& id, double x, double y) { points.push_back(Json{{"id", id}, {"x", x}, {"y", y}}); }

void SketchBuilder::line(const std::string& id, const std::string& p1, const std::string& p2, bool construction) {
    lines.push_back(Json{{"id", id}, {"p1", p1}, {"p2", p2}, {"construction", construction}});
}

void SketchBuilder::constraint(const std::string& id, const std::string& kind, std::vector<std::string> refs) {
    constraints.push_back(Json{{"id", id}, {"kind", kind}, {"refs", refs}});
}

void SketchBuilder::dimension(const std::string& id, const std::string& kind, std::vector<std::string> refs, double value, bool driving) {
    constraints.push_back(Json{{"id", id},
                               {"kind", kind},
                               {"refs", refs},
                               {"value", quantity(value, kind == "angle" ? "deg" : "mm")},
                               {"driving", driving},
                               {"label", {{"x", 0.0}, {"y", 0.0}}}});
}

Json SketchBuilder::json() const {
    Json j{{"points", points}, {"lines", lines}, {"circles", circles}, {"constraints", constraints}};
    if (!arcs.empty()) j["arcs"] = arcs;
    if (!splines.empty()) j["splines"] = splines;
    if (!conics.empty()) j["conics"] = conics;
    if (!patterns.empty()) j["patterns"] = patterns;
    return j;
}

GridInfo rectangleGrid(int rows, int cols, std::uint32_t seed, bool fixCorner) {
    Rng rng(seed);
    SketchBuilder b;
    GridInfo info;
    const auto width = [](int r, int k) { return 8.0 + ((r * 7 + k * 3) % 7); };
    const auto height = [](int r, int k) { return 6.0 + ((r * 5 + k * 2) % 5); };
    const auto name = [](int r, int k, const char* part) { return "R" + std::to_string(r) + "_" + std::to_string(k) + part; };
    for (int r = 0; r < rows; ++r)
        for (int k = 0; k < cols; ++k) {
            double x = 0.0, y = 0.0;
            for (int j = 0; j < k; ++j) x += width(r, j);
            for (int j = 0; j < r; ++j) y += height(j, 0);
            const double w = width(r, k), h = height(r, k);
            b.point(name(r, k, "BL"), x + rng.offset(1.5), y + rng.offset(1.5));
            b.point(name(r, k, "BR"), x + w + rng.offset(1.5), y + rng.offset(1.5));
            b.point(name(r, k, "TR"), x + w + rng.offset(1.5), y + h + rng.offset(1.5));
            b.point(name(r, k, "TL"), x + rng.offset(1.5), y + h + rng.offset(1.5));
            b.line(name(r, k, "b"), name(r, k, "BL"), name(r, k, "BR"));
            b.line(name(r, k, "r"), name(r, k, "BR"), name(r, k, "TR"));
            b.line(name(r, k, "t"), name(r, k, "TR"), name(r, k, "TL"));
            b.line(name(r, k, "l"), name(r, k, "TL"), name(r, k, "BL"));
        }
    int n = 0;
    const auto id = [&n](const char* what) { return std::string(what) + std::to_string(n++); };
    for (int r = 0; r < rows; ++r)
        for (int k = 0; k < cols; ++k) {
            b.constraint(id("h"), "horizontal", {name(r, k, "b")});
            b.constraint(id("h"), "horizontal", {name(r, k, "t")});
            b.constraint(id("v"), "vertical", {name(r, k, "r")});
            b.constraint(id("v"), "vertical", {name(r, k, "l")});
            b.dimension(id("w"), "distance", {name(r, k, "b")}, width(r, k));
            b.dimension(id("t"), "distance", {name(r, k, "l")}, height(r, k));
            if (r == 0 && k == 0) {
                if (fixCorner) b.constraint(id("f"), "fix", {name(r, k, "BL")});
            } else if (k > 0) {
                b.constraint(id("j"), "coincident", {name(r, k, "BL"), name(r, k - 1, "BR")});
            } else {
                b.constraint(id("j"), "coincident", {name(r, k, "BL"), name(r - 1, k, "TL")});
            }
        }
    info.sketch = b.json();
    info.rectangles = static_cast<std::size_t>(rows) * static_cast<std::size_t>(cols);
    info.unknowns = info.rectangles * 8 - (fixCorner ? 2 : 0);
    info.cornerPoint = name(0, 0, "BL");
    info.cornerX = b.points[0]["x"].get<double>();
    info.cornerY = b.points[0]["y"].get<double>();
    return info;
}

GridInfo rectangleCopies(int places, bool pattern, bool fixCorner) {
    constexpr double kSpacing = 30.0, kWidth = 10.0, kHeight = 7.0;
    SketchBuilder b;
    GridInfo info;
    Rng rng(77);
    const char* corners[4] = {"BL", "BR", "TR", "TL"};
    const double cx[4] = {0.0, kWidth, kWidth, 0.0}, cy[4] = {0.0, 0.0, kHeight, kHeight};
    const auto part = [](int place, const char* what) { return (place == 0 ? "S" : "C" + std::to_string(place)) + what; };
    for (int p = 0; p < places; ++p) {
        const double dx = p * kSpacing;
        const double jitter = p == 0 ? 0.3 : 0.2;
        for (int c = 0; c < 4; ++c) b.point(part(p, corners[c]), dx + cx[c] + rng.offset(jitter), cy[c] + rng.offset(jitter));
        b.line(part(p, "b"), part(p, "BL"), part(p, "BR"));
        b.line(part(p, "r"), part(p, "BR"), part(p, "TR"));
        b.line(part(p, "t"), part(p, "TR"), part(p, "TL"));
        b.line(part(p, "l"), part(p, "TL"), part(p, "BL"));
    }
    b.constraint("sh1", "horizontal", {"Sb"});
    b.constraint("sh2", "horizontal", {"St"});
    b.constraint("sv1", "vertical", {"Sr"});
    b.constraint("sv2", "vertical", {"Sl"});
    b.dimension("sw", "distance", {"Sb"}, kWidth);
    b.dimension("sh", "distance", {"Sl"}, kHeight);
    if (fixCorner) b.constraint("sf", "fix", {"SBL"});
    if (pattern) {
        Json instances = Json::array();
        for (int p = 1; p < places; ++p)
            instances.push_back(Json{{"index", {p, 0}}, {"copies", {part(p, "b"), part(p, "r"), part(p, "t"), part(p, "l")}}});
        b.patterns.push_back(Json{{"id", "array"},
                                  {"kind", "rectangular"},
                                  {"sources", {"Sb", "Sr", "St", "Sl"}},
                                  {"count1", places},
                                  {"direction1", quantity(0.0, "deg")},
                                  {"spacing1", quantity(kSpacing, "mm")},
                                  {"instances", instances}});
    } else {
        for (int p = 1; p < places; ++p)
            for (int c = 0; c < 4; ++c) {
                b.dimension("x" + std::to_string(p) + corners[c], "distanceX", {part(0, corners[c]), part(p, corners[c])}, p * kSpacing);
                b.dimension("y" + std::to_string(p) + corners[c], "distanceY", {part(0, corners[c]), part(p, corners[c])}, 0.0);
            }
    }
    info.sketch = b.json();
    info.rectangles = static_cast<std::size_t>(places);
    info.unknowns = info.rectangles * 8 - (fixCorner ? 2 : 0);
    info.cornerPoint = "SBL";
    info.cornerX = b.points[0]["x"].get<double>();
    info.cornerY = b.points[0]["y"].get<double>();
    return info;
}

} // namespace hc::regression
