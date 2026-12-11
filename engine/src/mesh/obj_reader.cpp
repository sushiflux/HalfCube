// OBJ: the points (v) and the faces (f) of the file. Everything else in it (texture coordinates, normals, groups, materials, lines, free-form
// surfaces) is passed over.
#include "mesh/mesh_builder.hpp"
#include "mesh/mesh_edges.hpp"

#include <algorithm>
#include <array>
#include <bit>
#include <charconv>
#include <cmath>
#include <string_view>
#include <utility>
#include <vector>

namespace hc::mesh {

namespace {

// The statements of the file one after the other. A backslash at the end of a line continues it.
class Statements {
public:
    Statements(std::string_view text, const CancelCheck& cancelled) : text_(text), cancelled_(cancelled) {}

    // Goes to the next statement that is v or f; its first word is kind(). False at the end of the file.
    bool next() {
        while (at_ < text_.size()) {
            if (++seen_ % kCancelEvery == 0) throwIfCancelled(cancelled_, kReading);
            line_ = nextLine_;
            const std::string_view first = word();
            if (first == "v" || first == "f") {
                kind_ = first.front();
                return true;
            }
            finishLine();
        }
        return false;
    }
    char kind() const { return kind_; }
    // The next word of the statement, empty at its end.
    std::string_view word() {
        for (;;) {
            while (at_ < text_.size() && isBlank(text_[at_])) ++at_;
            const std::size_t after = continued();
            if (after == 0) break;
            at_ = after;
            ++nextLine_;
        }
        if (at_ < text_.size() && text_[at_] == '#') toLineEnd();
        const std::size_t from = at_;
        while (at_ < text_.size() && !isBlank(text_[at_]) && !isLineEnd(text_[at_]) && continued() == 0) ++at_;
        return text_.substr(from, at_ - from);
    }
    // Leaves the line. What a backslash continues of a statement nobody reads further starts with no v or f and is passed over as well; a
    // name that ends with a backslash must not swallow the line after it.
    void finishLine() {
        toLineEnd();
        if (at_ < text_.size()) {
            at_ += lineEndAt(at_);
            ++nextLine_;
        }
    }
    std::string where() const { return "line " + std::to_string(line_); }

private:
    std::size_t lineEndAt(std::size_t at) const {
        if (at >= text_.size() || !isLineEnd(text_[at])) return 0;
        return text_[at] == '\r' && at + 1 < text_.size() && text_[at + 1] == '\n' ? 2 : 1;
    }
    // The place after a backslash and the end of the line behind it; 0 when there is none here.
    std::size_t continued() const {
        if (at_ >= text_.size() || text_[at_] != '\\') return 0;
        const std::size_t end = lineEndAt(at_ + 1);
        return end == 0 ? 0 : at_ + 1 + end;
    }
    void toLineEnd() {
        while (at_ < text_.size() && !isLineEnd(text_[at_])) ++at_;
    }

    std::string_view text_;
    const CancelCheck& cancelled_;
    std::size_t at_ = 0;
    std::size_t line_ = 1, nextLine_ = 1;
    std::size_t seen_ = 0;
    char kind_ = ' ';
};

// A set of point numbers that also knows how many of them come before one: the points that are used are stored close together without a
// table as long as the points of the file.
class UsedPoints {
public:
    explicit UsedPoints(std::size_t count) : bits_(count / 64 + 1, 0) {}

    void add(std::size_t i) { bits_[i / 64] |= std::uint64_t{1} << (i % 64); }
    bool has(std::size_t i) const { return (bits_[i / 64] >> (i % 64) & 1u) != 0; }
    // Call it once everything is added; returns how many there are.
    std::size_t number() {
        before_.assign(bits_.size(), 0);
        std::size_t sum = 0;
        for (std::size_t w = 0; w < bits_.size(); ++w) {
            before_[w] = static_cast<std::uint32_t>(sum);
            sum += static_cast<std::size_t>(std::popcount(bits_[w]));
        }
        return sum;
    }
    std::size_t rank(std::size_t i) const {
        const std::uint64_t below = (std::uint64_t{1} << (i % 64)) - 1;
        return before_[i / 64] + static_cast<std::size_t>(std::popcount(bits_[i / 64] & below));
    }

private:
    std::vector<std::uint64_t> bits_;
    std::vector<std::uint32_t> before_;
};

// Cuts faces with more than three corners into triangles.
class FaceCutter {
public:
    // corners: the places of the corners in order. Calls triangle(i, j, k) with their indices, always corners.size() - 2 times.
    template <class Emit>
    void cut(const std::vector<Point>& corners, Emit&& triangle) {
        const std::size_t n = corners.size();
        if (n > 3 && !fansOut(corners) && n <= kMostCorners && budget_ > 0 && clipEars(corners)) {
            for (const auto& t : ears_) triangle(t[0], t[1], t[2]);
            return;
        }
        for (std::size_t i = 1; i + 1 < n; ++i) triangle(std::size_t{0}, i, i + 1);
    }

private:
    // Larger faces with an inward corner, and those after the whole file used up its share of work, are cut as a fan from the first corner:
    // the work for one face grows with more than the square of its corners, and a file must not be able to keep the engine busy with it.
    static constexpr std::size_t kMostCorners = 2048;
    static constexpr std::int64_t kWork = 400'000'000;

    using Flat = std::array<double, 2>;

    static double turn(const Flat& a, const Flat& b, const Flat& c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }

    // The corners seen along the axis the face faces most, counter-clockwise; empty when the face has no area.
    void flatten(const std::vector<Point>& corners) {
        Point normal{};
        for (std::size_t i = 0; i < corners.size(); ++i) {
            const Point &a = corners[i], &b = corners[(i + 1) % corners.size()], &o = corners[0];
            for (std::size_t k = 0; k < 3; ++k) {
                const std::size_t u = (k + 1) % 3, v = (k + 2) % 3;
                normal[k] += (a[u] - o[u]) * (b[v] - o[v]) - (a[v] - o[v]) * (b[u] - o[u]);
            }
        }
        std::size_t axis = 0;
        for (std::size_t k = 1; k < 3; ++k)
            if (std::abs(normal[k]) > std::abs(normal[axis])) axis = k;
        flat_.clear();
        if (!(std::abs(normal[axis]) > 0.0)) return;
        std::size_t u = (axis + 1) % 3, v = (axis + 2) % 3;
        if (normal[axis] < 0.0) std::swap(u, v);
        for (const Point& p : corners) flat_.push_back({p[u] - corners[0][u], p[v] - corners[0][v]});
    }

    // Whether the triangles from the first corner cover the face: none of them is turned over.
    bool fansOut(const std::vector<Point>& corners) {
        flatten(corners);
        for (std::size_t i = 1; i + 1 < flat_.size(); ++i)
            if (turn(flat_[0], flat_[i], flat_[i + 1]) < 0.0) return false;
        return true;
    }

    // Cuts off one corner after the other whose triangle holds no other corner. False when none is left to cut off (an outline that crosses
    // itself) or the work is used up.
    bool clipEars(const std::vector<Point>& corners) {
        ears_.clear();
        left_.resize(corners.size());
        for (std::size_t i = 0; i < left_.size(); ++i) left_[i] = i;
        std::size_t at = 0, misses = 0;
        while (left_.size() > 3) {
            const std::size_t n = left_.size();
            budget_ -= static_cast<std::int64_t>(1 + n / 16);
            const std::size_t a = left_[(at + n - 1) % n], b = left_[at % n], c = left_[(at + 1) % n];
            if (budget_ <= 0) return false;
            bool ear = turn(flat_[a], flat_[b], flat_[c]) > 0.0;
            if (ear) {
                budget_ -= static_cast<std::int64_t>(n);
                for (const std::size_t p : left_) {
                    if (p == a || p == b || p == c || flat_[p] == flat_[a] || flat_[p] == flat_[b] || flat_[p] == flat_[c]) continue;
                    if (turn(flat_[a], flat_[b], flat_[p]) >= 0.0 && turn(flat_[b], flat_[c], flat_[p]) >= 0.0 && turn(flat_[c], flat_[a], flat_[p]) >= 0.0) {
                        ear = false;
                        break;
                    }
                }
            } else if (turn(flat_[a], flat_[b], flat_[c]) == 0.0 && misses >= n) {
                ear = true;  // a corner in the middle of a straight side, when nothing better is left
            }
            if (!ear) {
                if (++misses > 2 * n) return false;
                at = (at + 1) % n;
                continue;
            }
            ears_.push_back({a, b, c});
            left_.erase(left_.begin() + static_cast<std::ptrdiff_t>(at % n));
            misses = 0;
            at %= left_.size();
        }
        ears_.push_back({left_[0], left_[1], left_[2]});
        return true;
    }

    std::int64_t budget_ = kWork;
    std::vector<Flat> flat_;
    std::vector<std::size_t> left_;
    std::vector<std::array<std::size_t, 3>> ears_;
};

// The point number (from 0) a corner of a face names: "7", "7/1", "7/1/3" or "7//3"; the part before the first slash counts. Negative
// numbers count back from the last point before the face.
std::size_t pointOf(std::string_view word, std::size_t pointsBefore, std::size_t pointsInFile, const std::string& where) {
    const std::string_view number = word.substr(0, word.find('/'));
    std::int64_t index = 0;
    const auto [end, problem] = std::from_chars(number.data(), number.data() + number.size(), index);
    if (problem == std::errc::invalid_argument || end != number.data() + number.size())
        unreadable("syntax", "The OBJ file has \"" + shown(word) + "\" in " + where + " where the number of a point must stand.");
    const bool known = problem == std::errc{} && (index > 0 ? static_cast<std::uint64_t>(index) <= pointsInFile : index < 0 && index >= -static_cast<std::int64_t>(pointsBefore));
    if (!known)
        unreadable("badIndex", "The face in " + where + " of the OBJ file names the point " + shown(number) + "; " +
                                   (problem == std::errc{} && index < 0 ? "before it there are " + std::to_string(pointsBefore) + " points."
                                                                        : "the file has the points 1 to " + std::to_string(pointsInFile) + "."));
    return index > 0 ? static_cast<std::size_t>(index) - 1 : pointsBefore - static_cast<std::size_t>(-index);
}

} // namespace

TriangleMesh readObj(std::span<const std::uint8_t> file, const ReadLimits& limits, const CancelCheck& cancelled) {
    const std::string_view text = textOf(file);
    if (const std::size_t zero = text.find('\0'); zero != std::string_view::npos)
        unreadable("syntax", "The file has a zero byte at byte " + std::to_string(zero + (file.size() - text.size()) + 1) + "; OBJ files are text, so it is no OBJ file or a damaged one.");

    // First the counts, so that nothing is kept of a file that is too large: at most maxTriangles triangles have at most three times as
    // many corners, and only the points they use are stored.
    std::size_t points = 0;
    std::uint64_t faces = 0, triangles = 0;
    for (Statements s(text, cancelled); s.next(); s.finishLine()) {
        if (s.kind() == 'v') {
            ++points;
            continue;
        }
        std::uint64_t corners = 0;
        while (!s.word().empty())
            if (++corners % kCancelEvery == 0) throwIfCancelled(cancelled, kReading);
        if (corners < 3) unreadable("syntax", "The face in " + s.where() + " of the OBJ file has " + std::to_string(corners) + " corners; a face has at least 3.");
        ++faces;
        triangles += corners - 2;
        if (triangles > limits.maxTriangles) tooManyTriangles(triangles, limits);
    }
    if (faces == 0)
        unreadable("empty", points == 0 ? "The file has no points and no faces that could be read as OBJ." : "The OBJ file has " + std::to_string(points) + " points but no faces (lines with \"f\").");

    // The corners of all faces one after the other, and where each face ends.
    std::vector<std::uint32_t> corners;
    std::vector<std::uint32_t> ends;
    corners.reserve(static_cast<std::size_t>(triangles + 2 * faces));
    ends.reserve(static_cast<std::size_t>(faces));
    UsedPoints used(points);
    std::size_t before = 0;
    for (Statements s(text, cancelled); s.next(); s.finishLine()) {
        if (s.kind() == 'v') {
            ++before;
            continue;
        }
        for (std::string_view word = s.word(); !word.empty(); word = s.word()) {
            const std::size_t i = pointOf(word, before, points, s.where());
            used.add(i);
            corners.push_back(static_cast<std::uint32_t>(i));
        }
        ends.push_back(static_cast<std::uint32_t>(corners.size()));
    }

    // Every point is read, also one no face uses: a broken file is not half accepted.
    std::vector<Point> places;
    places.reserve(used.number());
    std::size_t index = 0;
    for (Statements s(text, cancelled); s.next(); s.finishLine()) {
        if (s.kind() != 'v') continue;
        Point p{};
        for (double& v : p) {
            const std::string_view word = s.word();
            if (word.empty()) unreadable("syntax", "The point in " + s.where() + " of the OBJ file has fewer than 3 coordinates.");
            v = readNumber(word, s.where());
        }
        if (used.has(index++)) places.push_back(p);
    }

    MeshBuilder mesh;
    mesh.reserveTriangles(static_cast<std::size_t>(triangles));
    FaceCutter cutter;
    std::vector<Point> outline;
    std::vector<std::uint32_t> numbers;
    std::size_t from = 0;
    for (std::size_t f = 0; f < ends.size(); ++f) {
        if (f % kCancelEvery == 0) throwIfCancelled(cancelled, kReading);
        outline.clear();
        numbers.clear();
        for (; from < ends[f]; ++from) {
            outline.push_back(places[used.rank(corners[from])]);
            numbers.push_back(mesh.point(outline.back()));
        }
        cutter.cut(outline, [&](std::size_t a, std::size_t b, std::size_t c) { mesh.triangle({numbers[a], numbers[b], numbers[c]}); });
    }
    return mesh.finish(cancelled);
}

} // namespace hc::mesh
