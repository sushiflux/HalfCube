// STL, as bytes and as text.
#include "mesh/mesh_builder.hpp"
#include "mesh/mesh_edges.hpp"

#include <algorithm>
#include <array>
#include <bit>
#include <cmath>
#include <cstring>
#include <string>
#include <string_view>

namespace hc::mesh {

namespace {

// 80 bytes of any content and the number of triangles; then for each triangle its normal, three corners (12 floats) and 2 bytes of any content.
constexpr std::size_t kHeaderBytes = 84;
constexpr std::size_t kTriangleBytes = 50;

static_assert(std::endian::native == std::endian::little, "binary STL is little-endian, and so are the targets");

std::uint32_t countOf(std::span<const std::uint8_t> file) {
    std::uint32_t count = 0;
    std::memcpy(&count, file.data() + 80, sizeof count);
    return count;
}

std::uint64_t lengthFor(std::uint64_t triangles) { return kHeaderBytes + kTriangleBytes * triangles; }

TriangleMesh readBinary(std::span<const std::uint8_t> file, const ReadLimits& limits, const CancelCheck& cancelled) {
    const std::uint32_t count = countOf(file);
    if (count == 0 && file.size() == kHeaderBytes) unreadable("empty", "The STL file says that it has 0 triangles.");
    // The length first: a wrong count must not be taken for a large mesh.
    if (file.size() != lengthFor(count))
        unreadable("truncated", "The STL file says that it has " + std::to_string(count) + " triangles and must then be " + std::to_string(lengthFor(count)) +
                                    " bytes long; it is " + std::to_string(file.size()) + " bytes long.");
    if (count > limits.maxTriangles) tooManyTriangles(count, limits);

    MeshBuilder mesh;
    mesh.reserveTriangles(count);
    for (std::size_t k = 0; k < count; ++k) {
        if (k % kCancelEvery == 0) throwIfCancelled(cancelled, kReading);
        // The stored normal is not read: the corners give it, and many programs write zeros.
        std::array<float, 9> corners{};
        std::memcpy(corners.data(), file.data() + kHeaderBytes + k * kTriangleBytes + 12, sizeof corners);
        Triangle t{};
        for (std::size_t i = 0; i < 3; ++i) {
            const Point p{corners[3 * i], corners[3 * i + 1], corners[3 * i + 2]};
            for (const double v : p)
                if (!std::isfinite(v)) unreadable("notFinite", "Corner " + std::to_string(i + 1) + " of triangle " + std::to_string(k + 1) + " of the STL file has a coordinate that is no finite number.");
            t[i] = mesh.point(p);
        }
        mesh.triangle(t);
    }
    return mesh.finish(cancelled);
}

// The words of the text one after the other, with the line they stand in. Lines end with \n, \r\n or \r.
class Words {
public:
    explicit Words(std::string_view text) : text_(text) {}

    // Empty at the end of the text.
    std::string_view next() {
        while (at_ < text_.size() && (isBlank(text_[at_]) || isLineEnd(text_[at_]))) step();
        const std::size_t from = at_;
        while (at_ < text_.size() && !isBlank(text_[at_]) && !isLineEnd(text_[at_])) ++at_;
        return text_.substr(from, at_ - from);
    }
    // Goes to the end of the line: the name of a solid can be anything.
    void skipLine() {
        while (at_ < text_.size() && !isLineEnd(text_[at_])) ++at_;
    }
    std::string where() const { return "line " + std::to_string(line_); }

private:
    void step() {
        if (text_[at_] == '\n' || (text_[at_] == '\r' && (at_ + 1 == text_.size() || text_[at_ + 1] != '\n'))) ++line_;
        ++at_;
    }

    std::string_view text_;
    std::size_t at_ = 0;
    std::size_t line_ = 1;
};

bool same(std::string_view word, std::string_view lower) {
    return word.size() == lower.size() &&
           std::equal(word.begin(), word.end(), lower.begin(), [](char a, char b) { return (a >= 'A' && a <= 'Z' ? static_cast<char>(a - 'A' + 'a') : a) == b; });
}

TriangleMesh readText(std::string_view text, const ReadLimits& limits, const CancelCheck& cancelled) {
    Words words(text);
    MeshBuilder mesh;
    const auto next = [&]() {
        const std::string_view word = words.next();
        if (word.empty())
            unreadable("truncated", "The STL file ends in " + words.where() + " in the middle of its text, after " + std::to_string(mesh.triangles()) + " complete triangles; its end is missing.");
        return word;
    };
    const auto expect = [&](std::string_view word, std::string_view wanted) {
        if (!same(word, wanted))
            unreadable("syntax", "The STL file has \"" + shown(word) + "\" in " + words.where() + " where \"" + std::string(wanted) + "\" must stand.");
    };
    std::size_t steps = 0;
    // One or more solids one after the other; they become one mesh.
    for (std::string_view solid = words.next(); !solid.empty(); solid = words.next()) {
        expect(solid, "solid");
        words.skipLine();
        for (;;) {
            if (steps++ % kCancelEvery == 0) throwIfCancelled(cancelled, kReading);
            const std::string_view word = next();
            if (same(word, "endsolid")) {
                words.skipLine();
                break;
            }
            expect(word, "facet");
            expect(next(), "normal");
            // The stored normal is not read: the corners give it, and some programs write "nan" for a small triangle.
            for (int i = 0; i < 3; ++i) next();
            expect(next(), "outer");
            expect(next(), "loop");
            if (mesh.triangles() >= limits.maxTriangles) tooManyTriangles(mesh.triangles() + 1, limits);
            Triangle t{};
            for (std::uint32_t& corner : t) {
                expect(next(), "vertex");
                Point p{};
                for (double& v : p) {
                    const std::string_view number = next();
                    v = readNumber(number, words.where());
                }
                corner = mesh.point(p);
            }
            expect(next(), "endloop");
            expect(next(), "endfacet");
            mesh.triangle(t);
        }
    }
    return mesh.finish(cancelled);
}

} // namespace

TriangleMesh readStl(std::span<const std::uint8_t> file, const ReadLimits& limits, const CancelCheck& cancelled) {
    // Binary files may start with "solid" too, so the first word says nothing: a file whose length fits its count is binary. No text fits:
    // four characters of text are a count far beyond what a file can hold.
    if (file.size() >= kHeaderBytes && file.size() == lengthFor(countOf(file))) return readBinary(file, limits, cancelled);
    std::string_view text = textOf(file);
    while (!text.empty() && (isBlank(text.front()) || isLineEnd(text.front()))) text.remove_prefix(1);
    // Text holds no zero bytes; the count of a binary file does, unless it is beyond every limit.
    constexpr std::size_t kLookAt = 1024;
    const bool zeros = text.substr(0, kLookAt).find('\0') != std::string_view::npos;
    if (!zeros && text.size() >= 5 && same(text.substr(0, 5), "solid")) return readText(textOf(file), limits, cancelled);
    if (file.size() < kHeaderBytes)
        unreadable("truncated", "The file is " + std::to_string(file.size()) + " bytes long and no STL text: an STL file that is not text has at least " + std::to_string(kHeaderBytes) + " bytes.");
    // Text of another kind is no damaged STL file.
    const std::span<const std::uint8_t> start = file.first(std::min(kLookAt, file.size()));
    const bool printable = std::all_of(start.begin(), start.end(), [](std::uint8_t c) { return c >= 32 || (c >= 9 && c <= 13); });
    if (printable) unreadable("syntax", "The file is text but does not begin with \"solid\": it is no STL file.");
    return readBinary(file, limits, cancelled);
}

} // namespace hc::mesh
