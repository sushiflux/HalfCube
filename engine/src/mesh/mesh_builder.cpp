#include "mesh/mesh_builder.hpp"

#include "generated/protocol.hpp"
#include "mesh/mesh_edges.hpp"

#include <bit>
#include <charconv>
#include <cmath>
#include <random>
#include <utility>

namespace hc::mesh {

namespace {

// Longer words are no numbers anyone writes.
constexpr std::size_t kLongestNumber = 128;
constexpr std::size_t kFirstSlots = 1024;

std::uint64_t mixed(std::uint64_t v) {
    v += 0x9E3779B97F4A7C15ull;
    v = (v ^ (v >> 30)) * 0xBF58476D1CE4E5B9ull;
    v = (v ^ (v >> 27)) * 0x94D049BB133111EBull;
    return v ^ (v >> 31);
}

// Another one in every run of the engine, so no file can be made whose points all land in the same slots. The order of the points does
// not depend on it.
std::uint64_t runSeed() {
    static const std::uint64_t seed = [] {
        std::random_device random;
        return (static_cast<std::uint64_t>(random()) << 32) ^ random();
    }();
    return seed;
}

bool hasArea(const TriangleMesh& mesh, const Triangle& t) {
    if (hasRepeatedCorner(t)) return false;
    const Point &a = mesh.points[t[0]], &b = mesh.points[t[1]], &c = mesh.points[t[2]];
    const double ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const double vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    // Written so that coordinates too large for the products count as an area; the size of the model is checked later.
    return !(uy * vz - uz * vy == 0.0 && uz * vx - ux * vz == 0.0 && ux * vy - uy * vx == 0.0);
}

} // namespace

ReadLimits ReadLimits::standard() { return {static_cast<std::uint64_t>(protocol::kMaxMeshTriangles)}; }

void unreadable(const char* reason, const std::string& message) { throw EngineError(protocol::err::kMeshUnreadable, message).withReason(reason); }

void tooManyTriangles(std::uint64_t count, const ReadLimits& limits) {
    throw EngineError(protocol::err::kLimitExceeded,
                      "The mesh file has " + std::to_string(count) + " triangles or more; a mesh may have at most " + std::to_string(limits.maxTriangles) + ".")
        .withLimit(LimitInfo("meshTriangles", static_cast<double>(count), static_cast<double>(limits.maxTriangles)));
}

std::string shown(std::string_view word) {
    constexpr std::size_t kMost = 40;
    std::string out;
    for (const char c : word.substr(0, kMost)) out.push_back(c >= ' ' && c <= '~' ? c : '?');
    if (word.size() > kMost) out += "...";
    return out;
}

double readNumber(std::string_view word, const std::string& where) {
    const auto wrong = [&]() { unreadable("syntax", "The mesh file has \"" + shown(word) + "\" in " + where + " where a number must stand."); };
    const auto notFinite = [&]() { unreadable("notFinite", "The mesh file has the coordinate \"" + shown(word) + "\" in " + where + ", which is no finite number."); };
    if (word.size() > kLongestNumber) wrong();
    std::string_view digits = word;
    if (digits.size() > 1 && digits.front() == '+' && digits[1] != '-') digits.remove_prefix(1);
    double value = 0.0;
    const auto [end, problem] = std::from_chars(digits.data(), digits.data() + digits.size(), value);
    if (problem == std::errc::invalid_argument || end != digits.data() + digits.size()) {
        // Some programs write "1.#QNAN" or "-1.#IND" for a value that is no number.
        if (digits.find('#') != std::string_view::npos) notFinite();
        wrong();
    }
    if (problem == std::errc::result_out_of_range) {
        // Too small for a double is 0; too large is no number. from_chars does not say which of the two it was.
        if (!digits.empty() && digits.front() == '-') digits.remove_prefix(1);
        const std::size_t exponent = digits.find_first_of("eE");
        const bool small = exponent != std::string_view::npos ? digits.substr(exponent + 1).starts_with('-') : digits.starts_with('0') || digits.starts_with('.');
        if (!small) notFinite();
        return 0.0;
    }
    if (!std::isfinite(value)) notFinite();
    return value;
}

std::string_view textOf(std::span<const std::uint8_t> file) {
    std::string_view text(reinterpret_cast<const char*>(file.data()), file.size());
    if (text.starts_with("\xEF\xBB\xBF")) text.remove_prefix(3);
    return text;
}

MeshBuilder::MeshBuilder() : seed_(runSeed()), slots_(kFirstSlots, 0) {}

std::size_t MeshBuilder::slotOf(const Point& p) const {
    std::uint64_t h = seed_;
    for (const double v : p) h = mixed(h ^ std::bit_cast<std::uint64_t>(v));
    const std::size_t mask = slots_.size() - 1;
    std::size_t slot = static_cast<std::size_t>(h) & mask;
    while (slots_[slot] != 0 && mesh_.points[slots_[slot] - 1] != p) slot = (slot + 1) & mask;
    return slot;
}

void MeshBuilder::grow() {
    slots_.assign(slots_.size() * 2, 0);
    for (std::size_t i = 0; i < mesh_.points.size(); ++i) slots_[slotOf(mesh_.points[i])] = static_cast<std::uint32_t>(i + 1);
}

std::uint32_t MeshBuilder::point(Point p) {
    for (double& v : p) v += 0.0;  // -0 is the same place as 0
    std::size_t slot = slotOf(p);
    if (slots_[slot] == 0) {
        if ((mesh_.points.size() + 1) * 2 > slots_.size()) {
            grow();
            slot = slotOf(p);
        }
        mesh_.points.push_back(p);
        slots_[slot] = static_cast<std::uint32_t>(mesh_.points.size());
    }
    return slots_[slot] - 1;
}

TriangleMesh MeshBuilder::finish(const CancelCheck& cancelled) {
    if (mesh_.triangles.empty()) unreadable("empty", "The mesh file has no triangles.");
    slots_ = {};
    bool any = false;
    for (std::size_t i = 0; i < mesh_.triangles.size() && !any; ++i) any = hasArea(mesh_, mesh_.triangles[i]);
    if (!any) unreadable("empty", "None of the " + std::to_string(mesh_.triangles.size()) + " triangles of the mesh file has an area: their corners lie on one point or one line.");
    mesh_.points.shrink_to_fit();
    mesh_.triangles.shrink_to_fit();

    bool closed = true;
    forEachEdge(mesh_, cancelled, kReading, [&](std::span<const EdgeUse> uses) {
        if (!closed) return;
        // A triangle with a repeated corner lies on its one edge there and back: it neither opens nor closes the mesh.
        std::size_t up = 0, down = 0;
        for (const EdgeUse& use : uses)
            if (!hasRepeatedCorner(mesh_.triangles[use.triangle()])) ++(runsUp(mesh_, use) ? up : down);
        closed = up == down && up <= 1;
    });
    mesh_.closed = closed;
    return std::move(mesh_);
}

TriangleMesh readMesh(const std::string& format, std::span<const std::uint8_t> file, const ReadLimits& limits, const CancelCheck& cancelled) {
    if (file.empty()) unreadable("empty", "The mesh file is empty (0 bytes).");
    if (format == "3mf") return read3mf(file, limits, cancelled);
    return format == "obj" ? readObj(file, limits, cancelled) : readStl(file, limits, cancelled);
}

} // namespace hc::mesh
