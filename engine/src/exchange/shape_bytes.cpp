#include "exchange/shape_bytes.hpp"

#include "cache/bytes.hpp"

#include <NCollection_IndexedMap.hxx>
#include <TopLoc_Location.hxx>
#include <gp_Trsf.hxx>

#include <algorithm>
#include <cstddef>
#include <cstring>
#include <string_view>
#include <vector>

namespace hc::exchange {

namespace {

using cache::Damaged;
using cache::Reader;

constexpr std::size_t kReal = sizeof(double);
// A knot with how often it counts.
constexpr std::size_t kKnot = kReal + 4;

class Walk {
public:
    explicit Walk(std::span<const std::uint8_t> bytes) : in_(bytes) {}

    void all() {
        literal("\nOpen CASCADE Topology V4, (c) Open Cascade\n");
        places();
        curves2d_ = each("Curve2ds ", [this] { curve(2); });
        curves_ = each("Curves ", [this] { curve(3); });
        polygons_ = each("Polygon3D ", [this] {
            const std::size_t nodes = in_.number<std::uint32_t>();
            const std::size_t reals = flag() ? 4 : 3;
            skipReals(1);
            skip(nodes, reals * kReal);
        });
        each("PolygonOnTriangulations ", [this] {
            const std::size_t nodes = in_.count(4);
            std::uint32_t most = 0;
            for (std::size_t i = 0; i < nodes; ++i) most = std::max(most, numbered(kAnyNode));
            highestNode_.push_back(most);
            skipReals(1);
            if (flag()) skip(nodes, kReal);
        });
        surfaces_ = each("Surfaces ", [this] { surface(); });
        each("Triangulations ", [this] {
            const std::size_t nodes = in_.number<std::uint32_t>();
            const std::size_t triangles = in_.number<std::uint32_t>();
            std::size_t node = 3 * kReal;
            if (flag()) node += 2 * kReal;
            if (flag()) node += 3 * sizeof(float);
            skipReals(1);
            // The kernel makes room for both before it reads either.
            if (nodes > in_.left() / node || triangles > (in_.left() - nodes * node) / 12) throw Damaged("triangles");
            // The corners stand behind the nodes and what lies on the surface, the normals behind the corners.
            const std::size_t behind = node % kReal == 0 ? 0 : nodes * 3 * sizeof(float);
            in_.take(nodes * node - behind);
            for (std::size_t i = 0; i < 3 * triangles; ++i) (void)numbered(nodes);
            in_.take(behind);
            nodes_.push_back(static_cast<std::uint32_t>(nodes));
        });
        // The kind, seven marks and the end of its parts.
        const std::size_t shapes = counted("\nTShapes ", 9);
        for (std::size_t i = 0; i < shapes; ++i) {
            shape();
            in_.take(7);
            while (part(shapes, i)) {}
        }
        // The shapes that were asked for.
        while (in_.left() > 0) (void)part(shapes, shapes);
    }

private:
    void literal(std::string_view text) {
        const auto there = in_.take(text.size());
        if (std::memcmp(there.data(), text.data(), text.size()) != 0) throw Damaged("section");
    }

    // The number behind the name of a section, which ends its line.
    std::size_t counted(std::string_view name, std::size_t least) {
        literal(name);
        std::size_t n = 0;
        for (int digits = 0;; ++digits) {
            const auto c = in_.number<std::uint8_t>();
            if (c == '\n' && digits > 0) break;
            if (c < '0' || c > '9' || digits == 9) throw Damaged("section");
            n = 10 * n + (c - std::size_t{'0'});
        }
        if (n > in_.left() / least) throw Damaged("section");
        return n;
    }

    template <class Entry>
    std::size_t each(std::string_view name, const Entry& entry) {
        const std::size_t count = counted(name, 1);
        for (std::size_t i = 0; i < count; ++i) entry();
        return count;
    }

    // The number of something that is there; the kernel takes it as an index without a look.
    std::uint32_t numbered(std::size_t count) {
        const auto n = in_.number<std::uint32_t>();
        if (n < 1 || n > count) throw Damaged("number");
        return n;
    }
    // The same where 0 stands for none.
    std::uint32_t numberedOrNone(std::size_t count) {
        const auto n = in_.number<std::uint32_t>();
        if (n > count) throw Damaged("number");
        return n;
    }
    void place() { (void)numberedOrNone(places_); }

    // The kernel takes every byte but zero for a yes.
    bool flag() { return in_.number<std::uint8_t>() != 0; }

    void skip(std::size_t n, std::size_t size) {
        if (n > in_.left() / size) throw Damaged("list");
        in_.take(n * size);
    }
    void skipReals(std::size_t n) { skip(n, kReal); }

    std::size_t atLeastOne() {
        const std::size_t n = in_.count();
        if (n == 0) throw Damaged("empty list");
        return n;
    }

    void places() {
        // Which number a place has follows from which ones the kernel takes for the same, so they are made as it makes them; only where they lie is left out.
        NCollection_IndexedMap<TopLoc_Location> made;
        each("Locations ", [&] {
            TopLoc_Location place;
            const auto kind = in_.number<std::uint8_t>();
            if (kind == 1) {
                skipReals(12);
                place = TopLoc_Location(gp_Trsf());
            } else if (kind == 2) {
                int parts = 0;
                for (auto index = in_.number<std::int32_t>(); index != 0; index = in_.number<std::int32_t>()) {
                    const auto power = in_.number<std::int32_t>();
                    if (index < 1 || index > made.Extent() || ++parts > kMostInPlace) throw Damaged("place");
                    const TopLoc_Location& simple = made.FindKey(index);
                    // One that is made of others would grow with every power.
                    if (!simple.NextLocation().IsIdentity()) throw Damaged("place");
                    place = simple.Powered(power) * place;
                }
            } else {
                throw Damaged("place");
            }
            if (!place.IsIdentity()) made.Add(place);
        });
        places_ = static_cast<std::size_t>(made.Extent());
    }

    void curve(std::size_t dimension) {
        // The kinds that hold another curve go round again.
        for (;;) {
            // A point and two or three directions.
            const std::size_t frame = dimension == 2 ? 6 : 12;
            switch (in_.number<std::uint8_t>()) {
            case 1: return skipReals(2 * dimension);  // line
            case 2: return skipReals(frame + 1);      // circle
            case 3: return skipReals(frame + 2);      // ellipse
            case 4: return skipReals(frame + 1);      // parabola
            case 5: return skipReals(frame + 2);      // hyperbola
            case 6: {                                 // Bezier
                const std::size_t pole = (dimension + (flag() ? 1 : 0)) * kReal;
                return skip(in_.number<std::uint16_t>() + std::size_t{1}, pole);
            }
            case 7: {  // B-spline
                const std::size_t pole = (dimension + (flag() ? 1 : 0)) * kReal;
                (void)flag();
                (void)in_.number<std::uint16_t>();
                const std::size_t poles = atLeastOne(), knots = atLeastOne();
                skip(poles, pole);
                return skip(knots, kKnot);
            }
            case 8: skipReals(2); break;                       // trimmed
            case 9: skipReals(dimension == 2 ? 1 : 4); break;  // offset
            default: throw Damaged("curve");
            }
        }
    }

    // Poles in rows; the counts of both directions are multiplied by the kernel before it reads one.
    void net(std::size_t rows, std::size_t inRow, bool rational) {
        const std::size_t pole = (rational ? 4 : 3) * kReal;
        if (rows > in_.left() / pole) throw Damaged("list");
        skip(inRow, rows * pole);
    }

    void surface() {
        for (;;) {
            switch (in_.number<std::uint8_t>()) {
            case 1: return skipReals(12);  // plane
            case 2: return skipReals(13);  // cylinder
            case 3: return skipReals(14);  // cone
            case 4: return skipReals(13);  // sphere
            case 5: return skipReals(14);  // torus
            case 6: skipReals(3); return curve(3);  // drawn along a direction
            case 7: skipReals(6); return curve(3);  // turned about an axis
            case 8: {  // Bezier
                const bool u = flag(), v = flag();
                const std::size_t rows = in_.number<std::uint16_t>() + std::size_t{1}, inRow = in_.number<std::uint16_t>() + std::size_t{1};
                return net(rows, inRow, u || v);
            }
            case 9: {  // B-spline
                const bool u = flag(), v = flag();
                in_.take(2 + 2 * sizeof(std::uint16_t));  // periodic, degrees
                const std::size_t rows = atLeastOne(), inRow = atLeastOne(), uKnots = atLeastOne(), vKnots = atLeastOne();
                net(rows, inRow, u || v);
                skip(uKnots, kKnot);
                return skip(vKnots, kKnot);
            }
            case 10: skipReals(4); break;  // trimmed
            case 11: skipReals(1); break;  // offset
            default: throw Damaged("surface");
            }
        }
    }

    // One shape as part of another, `known` of the `shapes` are read; false at the end of the parts. They are counted from the last one back.
    bool part(std::size_t shapes, std::size_t known) {
        const auto turned = in_.number<std::uint8_t>();
        if (turned == '*') return false;
        const auto back = in_.number<std::uint32_t>();
        if (turned > 3 || back < 1 || back > shapes || shapes - back + 1 > known) throw Damaged("part");
        place();
        return true;
    }

    void shape() {
        switch (in_.number<std::uint8_t>()) {
        case 7: return vertex();
        case 6: return edge();
        case 4: {  // face
            (void)flag();
            skipReals(1);
            (void)numberedOrNone(surfaces_);
            place();
            if (in_.number<std::uint8_t>() == 2) (void)numbered(nodes_.size());
            return;
        }
        case 0: case 1: case 2: case 3: case 5: return;  // made of parts only
        default: throw Damaged("shape");
        }
    }

    void vertex() {
        skipReals(4);
        for (;;) {
            // The kernel looks for a parameter with the kind behind it, and takes the kind first where there is none.
            Reader ahead = in_;
            ahead.take(kReal);
            auto kind = ahead.number<std::uint8_t>();
            if (kind >= 1 && kind <= 3) {
                in_ = ahead;
            } else {
                kind = in_.number<std::uint8_t>();
                if (kind == 0) return;
                skipReals(1);
            }
            switch (kind) {
            case 1: (void)numberedOrNone(curves_); break;
            case 2: (void)numbered(curves2d_); (void)numbered(surfaces_); break;
            case 3: skipReals(1); (void)numbered(surfaces_); break;
            default: throw Damaged("vertex");
            }
            place();
        }
    }

    void edge() {
        skipReals(1);
        in_.take(3);
        for (;;) {
            const auto kind = in_.number<std::uint8_t>();
            switch (kind) {
            case 0: return;
            case 1:  // a curve
                (void)numberedOrNone(curves_);
                place();
                skipReals(2);
                break;
            case 2: case 3:  // a curve on a surface, or the two of a seam
                (void)numbered(curves2d_);
                if (kind == 3) {
                    (void)numbered(curves2d_);
                    in_.take(1);
                }
                (void)numbered(surfaces_);
                place();
                skipReals(2);
                break;
            case 4:  // how two surfaces meet
                in_.take(1);
                for (int side = 0; side < 2; ++side) {
                    (void)numbered(surfaces_);
                    place();
                }
                break;
            case 5:
                (void)numbered(polygons_);
                place();
                break;
            case 6: case 7: {  // along the triangles of a face, or of both sides of a seam
                std::uint32_t most = highestNode_.at(numbered(highestNode_.size()) - 1);
                if (kind == 7) most = std::max(most, highestNode_.at(numbered(highestNode_.size()) - 1));
                if (most > nodes_.at(numbered(nodes_.size()) - 1)) throw Damaged("node");
                place();
                break;
            }
            default: throw Damaged("edge");
            }
        }
    }

    static constexpr std::size_t kAnyNode = 0x7FFFFFFF;

    Reader in_;
    // How many there are of each.
    std::size_t places_ = 0, curves2d_ = 0, curves_ = 0, polygons_ = 0, surfaces_ = 0;
    // Of every line along triangles its highest node, of every set of triangles how many nodes it has.
    std::vector<std::uint32_t> highestNode_, nodes_;
};

} // namespace

bool shapeListsFit(std::span<const std::uint8_t> bytes) {
    try {
        Walk(bytes).all();
        return true;
    } catch (const Damaged&) {
        return false;
    }
}

} // namespace hc::exchange
