#include "inspect/sight.hpp"

#include "model/local_points.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <numbers>
#include <numeric>
#include <unordered_map>
#include <utility>

namespace hc::inspect {

namespace {

// How far in front of its triangle a ray starts (mm): enough to be off the triangle itself and off what touches it.
constexpr double kLift = 1e-4;
// A cut closer than this to the border of a piece is not made (mm); it grows when a picture needs more cuts than allowed.
constexpr double kTolerance = 1e-4;
constexpr double kToleranceStep = 8.0;
// A normal this close to a right angle with the direction counts as along it: such a wall is not turned away and covers nothing.
constexpr double kAlong = 1e-6;
// Up to this slope a wall counts as nearly along the direction: its rays start farther out, see liftOf.
constexpr double kNearlyAlong = 0.05;
constexpr std::size_t kCancelEvery = 1024;
constexpr double kInfinite = std::numeric_limits<double>::infinity();
constexpr float kFar = std::numeric_limits<float>::infinity();
constexpr std::uint32_t kNone = std::numeric_limits<std::uint32_t>::max();

struct Flat {
    double x = 0.0, y = 0.0;
};
double cross(const Flat& a, const Flat& b) { return a.x * b.y - a.y * b.x; }

std::uint64_t edgeKey(std::uint32_t a, std::uint32_t b) { return (static_cast<std::uint64_t>(std::min(a, b)) << 32) | std::max(a, b); }

// ------------------------------------------------------------------------------------------------ boxes in a tree

struct Box {
    std::array<float, 3> lo{kFar, kFar, kFar}, hi{-kFar, -kFar, -kFar};

    // Rounded outwards, so the box always holds what was put into it.
    void add(const gp_XYZ& p) {
        for (std::size_t i = 0; i < 3; ++i) {
            const auto c = static_cast<float>(p.Coord(static_cast<int>(i) + 1));
            lo[i] = std::min(lo[i], std::nextafter(c, -kFar));
            hi[i] = std::max(hi[i], std::nextafter(c, kFar));
        }
    }
    void add(const Box& b) {
        for (std::size_t i = 0; i < 3; ++i) {
            lo[i] = std::min(lo[i], b.lo[i]);
            hi[i] = std::max(hi[i], b.hi[i]);
        }
    }
    bool meets(const Box& b) const {
        return lo[0] <= b.hi[0] && b.lo[0] <= hi[0] && lo[1] <= b.hi[1] && b.lo[1] <= hi[1] && lo[2] <= b.hi[2] && b.lo[2] <= hi[2];
    }
};

class BoxTree {
public:
    void build(std::vector<Box> boxes, const CancelCheck& cancelled, const std::string& what) {
        boxes_ = std::move(boxes);
        order_.resize(boxes_.size());
        std::iota(order_.begin(), order_.end(), 0u);
        nodes_.clear();
        if (!boxes_.empty()) split(0, boxes_.size(), cancelled, what);
    }

    // Hands the number of every box that meets `wanted` to found.
    template <class Found>
    void find(const Box& wanted, Found&& found) const {
        if (nodes_.empty()) return;
        // Halved at every level: 64 waiting nodes are enough for any number of boxes.
        std::array<std::uint32_t, 64> stack{};
        std::size_t waiting = 0;
        stack[waiting++] = 0;
        while (waiting > 0) {
            const Node& node = nodes_[stack[--waiting]];
            if (!node.box.meets(wanted)) continue;
            if (node.count == 0) {
                stack[waiting++] = node.first;
                stack[waiting++] = node.second;
                continue;
            }
            for (std::uint32_t i = node.first; i < node.first + node.count; ++i)
                if (boxes_[order_[i]].meets(wanted)) found(order_[i]);
        }
    }

private:
    struct Node {
        Box box;
        std::uint32_t first = 0, second = 0;  // a leaf: its first place in order_; an inner node: its two children
        std::uint32_t count = 0;              // 0: an inner node
    };

    std::uint32_t split(std::size_t first, std::size_t count, const CancelCheck& cancelled, const std::string& what) {
        if (count > 10000) throwIfCancelled(cancelled, what);
        const auto id = static_cast<std::uint32_t>(nodes_.size());
        nodes_.emplace_back();
        Box box;
        for (std::size_t i = first; i < first + count; ++i) box.add(boxes_[order_[i]]);
        nodes_[id].box = box;
        if (count <= 4) {
            nodes_[id].first = static_cast<std::uint32_t>(first);
            nodes_[id].count = static_cast<std::uint32_t>(count);
            return id;
        }
        // Across the direction only: what is asked for is a narrow column along it or a triangle.
        const std::size_t axis = box.hi[0] - box.lo[0] >= box.hi[1] - box.lo[1] ? 0 : 1;
        const auto begin = order_.begin() + static_cast<std::ptrdiff_t>(first);
        const std::size_t half = count / 2;
        std::nth_element(begin, begin + static_cast<std::ptrdiff_t>(half), begin + static_cast<std::ptrdiff_t>(count), [&](std::uint32_t a, std::uint32_t b) {
            return boxes_[a].lo[axis] + boxes_[a].hi[axis] < boxes_[b].lo[axis] + boxes_[b].hi[axis];
        });
        const std::uint32_t left = split(first, half, cancelled, what);
        const std::uint32_t right = split(first + half, count - half, cancelled, what);
        nodes_[id].first = left;
        nodes_[id].second = right;
        return id;
    }

    std::vector<Box> boxes_;
    std::vector<std::uint32_t> order_;
    std::vector<Node> nodes_;
};

// ------------------------------------------------------------------------------------------------ what covers

// The covering surfaces in the frame of the direction (z along it). A connected part of them without a fold is a patch: seen along the
// direction it lies there like a sheet, so a ray that meets it goes on meeting it when it is moved sideways, until it passes a rim of the patch.
class Cover {
public:
    struct Rim {
        std::uint32_t a = 0, b = 0, patch = 0;
    };

    // Takes a triangle unless it runs along the direction; with `outOnly` only when a ray leaves the material through it.
    void add(const std::vector<gp_XYZ>& points, const Corners& t, bool outOnly) {
        const gp_XYZ n = (points[t[1]] - points[t[0]]) ^ (points[t[2]] - points[t[0]]);
        const double length = n.Modulus();
        if (!(length > 0.0) || std::abs(n.Z()) <= kAlong * length) return;
        if (outOnly && n.Z() < 0.0) return;
        triangles_.push_back(t);
        up_.push_back(n.Z() > 0.0 ? 1 : 0);
    }

    // After the last triangle: finds the patches and their rims and puts both into trees. The patches are numbered from `firstPatch` on, below
    // firstPatch + triangles(). The cover keeps `points`.
    void finish(std::uint32_t firstPatch, std::vector<gp_XYZ> points, const CancelCheck& cancelled, const std::string& what) {
        points_ = std::move(points);
        struct Half {
            std::uint64_t key;
            std::uint32_t triangle;
            bool forward;
        };
        std::vector<Half> halves;
        halves.reserve(3 * triangles_.size());
        for (std::uint32_t t = 0; t < triangles_.size(); ++t)
            for (std::size_t c = 0; c < 3; ++c) {
                const std::uint32_t a = triangles_[t][c], b = triangles_[t][(c + 1) % 3];
                halves.push_back(Half{edgeKey(a, b), t, a < b});
            }
        throwIfCancelled(cancelled, what);
        std::sort(halves.begin(), halves.end(), [](const Half& a, const Half& b) { return a.key != b.key ? a.key < b.key : a.triangle < b.triangle; });
        throwIfCancelled(cancelled, what);
        patch_.resize(triangles_.size());
        std::iota(patch_.begin(), patch_.end(), 0u);
        std::vector<Half> open;
        for (std::size_t i = 0; i < halves.size();) {
            std::size_t end = i + 1;
            while (end < halves.size() && halves[end].key == halves[i].key) ++end;
            // Inside a patch exactly two triangles meet, and both show the same side; everywhere else it ends or folds.
            if (end - i == 2 && halves[i].forward != halves[i + 1].forward && up_[halves[i].triangle] == up_[halves[i + 1].triangle])
                patch_[root(halves[i].triangle)] = root(halves[i + 1].triangle);
            else
                open.insert(open.end(), halves.begin() + static_cast<std::ptrdiff_t>(i), halves.begin() + static_cast<std::ptrdiff_t>(end));
            i = end;
        }
        halves = {};
        for (std::uint32_t t = 0; t < patch_.size(); ++t) patch_[t] = root(t);
        for (std::uint32_t& p : patch_) p += firstPatch;
        rims_.reserve(open.size());
        for (const Half& h : open) rims_.push_back(Rim{static_cast<std::uint32_t>(h.key >> 32), static_cast<std::uint32_t>(h.key), patch_[h.triangle]});

        std::vector<Box> boxes(triangles_.size());
        for (std::size_t t = 0; t < triangles_.size(); ++t)
            for (const std::uint32_t c : triangles_[t]) boxes[t].add(points_[c]);
        triangleTree_.build(std::move(boxes), cancelled, what);
        boxes = std::vector<Box>(rims_.size());
        for (std::size_t r = 0; r < rims_.size(); ++r) {
            boxes[r].add(points_[rims_[r].a]);
            boxes[r].add(points_[rims_[r].b]);
            boxes[r].lo[2] = -kFar;  // its shadow reaches down without end
        }
        rimTree_.build(std::move(boxes), cancelled, what);
    }

    std::uint32_t triangles() const { return static_cast<std::uint32_t>(triangles_.size()); }
    const gp_XYZ& point(std::uint32_t i) const { return points_[i]; }

    // Adds the patches above a point, each once.
    void above(const gp_XYZ& p, std::vector<std::uint32_t>& patches) const {
        Box column;
        column.add(p);
        column.hi[2] = kFar;
        triangleTree_.find(column, [&](std::uint32_t t) {
            if (std::find(patches.begin(), patches.end(), patch_[t]) != patches.end()) return;
            const gp_XYZ &a = points_[triangles_[t][0]], &b = points_[triangles_[t][1]], &c = points_[triangles_[t][2]];
            const auto side = [&p](const gp_XYZ& from, const gp_XYZ& to) { return (to.X() - from.X()) * (p.Y() - from.Y()) - (to.Y() - from.Y()) * (p.X() - from.X()); };
            const double turn = up_[t] ? 1.0 : -1.0;
            const double sa = turn * side(b, c), sb = turn * side(c, a), sc = turn * side(a, b), area = sa + sb + sc;
            // The slack keeps a ray from slipping through between two triangles that share an edge.
            const double slack = -1e-12 * area;
            if (!(area > 0.0) || sa < slack || sb < slack || sc < slack) return;
            if ((a.Z() * sa + b.Z() * sb + c.Z() * sc) / area > p.Z()) patches.push_back(patch_[t]);
        });
    }

    // The rims whose shadow can fall into the box.
    template <class Found>
    void rimsOver(const Box& box, Found&& found) const {
        rimTree_.find(box, [&](std::uint32_t i) { found(rims_[i]); });
    }
    template <class Found>
    void trianglesAt(const Box& box, Found&& found) const {
        triangleTree_.find(box, [&](std::uint32_t t) { found(triangles_[t], patch_[t]); });
    }

private:
    std::uint32_t root(std::uint32_t t) {
        while (patch_[t] != t) t = patch_[t] = patch_[patch_[t]];
        return t;
    }

    std::vector<gp_XYZ> points_;
    std::vector<Corners> triangles_;
    std::vector<std::uint8_t> up_;  // 1: its outer side looks along the direction, so a ray leaves the material through it
    std::vector<std::uint32_t> patch_;
    std::vector<Rim> rims_;
    BoxTree triangleTree_, rimTree_;
};

// ------------------------------------------------------------------------------------------------ the cut mesh

// The plane of a triangle with coordinates in it: the first corner at the origin, the second on the x axis, counter-clockwise.
struct Plane {
    gp_XYZ origin, ex, ey, normal;
    std::array<Flat, 3> corner{};
    bool good = false;  // false: the triangle has no area

    Plane(const gp_XYZ& a, const gp_XYZ& b, const gp_XYZ& c) : origin(a), ex(b - a), normal((b - a) ^ (c - a)) {
        const double length = ex.Modulus(), area = normal.Modulus();
        // Thinner than a millionth of a millimetre it has no direction of its own.
        if (!(length > 0.0) || !(area > 1e-6 * std::max(length, (c - a).Modulus()))) return;
        ex /= length;
        normal /= area;
        ey = normal ^ ex;
        corner = {at(a), at(b), at(c)};
        good = true;
    }
    Flat at(const gp_XYZ& p) const {
        const gp_XYZ d = p - origin;
        return Flat{d * ex, d * ey};
    }
    gp_XYZ back(const Flat& p, double lift) const { return origin + ex * p.x + ey * p.y + normal * lift; }
    // The shares of the three corners in a point.
    std::array<double, 3> shares(const Flat& p) const {
        const double s2 = p.y / corner[2].y, s1 = (p.x - s2 * corner[2].x) / corner[1].x;
        return {1.0 - s1 - s2, s1, s2};
    }
};

using Ring = std::vector<std::uint32_t>;

// A line across a triangle on which the answer may change: a piece of the shadow of a rim of the patch, or of the crossing with the patch.
struct Line {
    Flat a, b;
    std::uint32_t patch = 0;
};

// The part of [from, to] where at + by * s is not negative; false when there is none.
bool narrow(double at, double by, double& from, double& to) {
    if (by > 0.0) from = std::max(from, -at / by);
    else if (by < 0.0) to = std::min(to, -at / by);
    else if (at < 0.0) return false;
    return from < to;
}

// Keeps the part of a line inside the triangle.
bool clip(const Plane& plane, Line& line) {
    double from = 0.0, to = 1.0;
    const Flat start = line.a, d{line.b.x - line.a.x, line.b.y - line.a.y};
    for (std::size_t c = 0; c < 3; ++c) {
        const Flat &p = plane.corner[c], &q = plane.corner[(c + 1) % 3];
        const Flat e{q.x - p.x, q.y - p.y};
        if (!narrow(cross(e, Flat{start.x - p.x, start.y - p.y}), cross(e, d), from, to)) return false;
    }
    line.a = Flat{start.x + d.x * from, start.y + d.y * from};
    line.b = Flat{start.x + d.x * to, start.y + d.y * to};
    return std::hypot(line.b.x - line.a.x, line.b.y - line.a.y) > 1e-9;
}

// The middle of the area of a convex ring: away from every side, however close together its points stand.
Flat centreOf(const std::vector<Flat>& ring) {
    double area = 0.0, x = 0.0, y = 0.0;
    for (std::size_t i = 1; i + 1 < ring.size(); ++i) {
        const Flat a{ring[i].x - ring[0].x, ring[i].y - ring[0].y}, b{ring[i + 1].x - ring[0].x, ring[i + 1].y - ring[0].y};
        const double w = cross(a, b);
        area += w;
        x += w * (a.x + b.x) / 3.0;
        y += w * (a.y + b.y) / 3.0;
    }
    return area > 0.0 ? Flat{ring[0].x + x / area, ring[0].y + y / area} : ring[0];
}

struct TooManyCuts {};

class Cutter {
public:
    // places, slopes: the points and the normals of the mesh in the frame of the direction.
    Cutter(const SightMesh& mesh, const std::vector<gp_XYZ>& places, const std::vector<gp_XYZ>& slopes, const Cover& others, const SightSettings& settings, double tolerance,
           const CancelCheck& cancelled, const std::string& what)
        : mesh_(mesh), slopes_(slopes), others_(others), settings_(settings), tolerance_(tolerance), cancelled_(cancelled), what_(what), places_(places), world_(mesh.points) {}

    SightAnswer run() {
        partByFacing();
        coverByItself();
        for (std::size_t i = 0; i < fronts_.size(); ++i) {
            if (i % kCancelEvery == 0) throwIfCancelled(cancelled_, what_);
            if (asked(fronts_[i].triangle)) cutFront(fronts_[i]);
        }
        return write();
    }

private:
    // A part of a triangle: its outline, counter-clockwise seen from outside.
    struct Part {
        std::uint32_t triangle = 0;
        Ring ring;
    };
    struct Piece {
        Part part;
        bool free = false;
    };
    enum class State : std::uint8_t { Open, Free, Covered, Mixed };
    struct Node {
        Ring ring;
        std::vector<Line> lines;
        std::uint32_t left = kNone, right = kNone;
        State state = State::Open;
    };
    struct Lift {
        double own = kLift, others = kLift;
    };

    Corners pointsOf(std::uint32_t triangle) const {
        const Corners& v = mesh_.triangles[triangle];
        return {mesh_.vertexPoint[v[0]], mesh_.vertexPoint[v[1]], mesh_.vertexPoint[v[2]]};
    }
    Plane planeOf(std::uint32_t triangle) const {
        const Corners p = pointsOf(triangle);
        return Plane(places_[p[0]], places_[p[1]], places_[p[2]]);
    }
    bool asked(std::uint32_t triangle) const { return settings_.askedFaces[mesh_.triangleFace[triangle]] != 0; }

    std::uint32_t addPoint(const gp_XYZ& place, const gp_XYZ& world) {
        places_.push_back(place);
        world_.push_back(world);
        return static_cast<std::uint32_t>(places_.size() - 1);
    }

    // Adds to the ring every point its edges were cut at by now, from either side.
    void complete(Ring& ring) {
        if (middles_.empty()) return;
        completed_.clear();
        for (std::size_t i = 0; i < ring.size(); ++i) {
            std::uint32_t from = ring[i];
            completed_.push_back(from);
            waiting_.assign(1, ring[(i + 1) % ring.size()]);
            while (!waiting_.empty()) {
                const auto middle = middles_.find(edgeKey(from, waiting_.back()));
                if (middle != middles_.end()) {
                    waiting_.push_back(middle->second);
                    continue;
                }
                from = waiting_.back();
                waiting_.pop_back();
                if (!waiting_.empty()) completed_.push_back(from);
            }
        }
        ring = completed_;
    }

    // Cuts a complete convex ring where `side` (a signed distance in mm for each of its points) changes its sign. False, and nothing cut, when
    // one part would be narrower than the tolerance. A point of the ring next to the line takes the place of a new one. The cut goes through exactly
    // one point on each side of the ring, new or not: of several neighbours next to the line the first, the others belong to the part that
    // follows. With two of them in both parts the parts would overlap in the sliver between them.
    bool cut(const Ring& ring, const std::vector<double>& side, Ring& plus, Ring& minus) {
        const auto [least, most] = std::minmax_element(side.begin(), side.end());
        if (*most <= tolerance_ || *least >= -tolerance_) return false;
        const double on = 0.5 * tolerance_;
        const std::size_t count = ring.size();
        part_.resize(count);
        for (std::size_t i = 0; i < count; ++i) part_[i] = side[i] > on ? 1 : side[i] < -on ? -1 : 0;
        const auto begin = static_cast<std::size_t>(std::find_if(part_.begin(), part_.end(), [](int p) { return p != 0; }) - part_.begin());
        for (std::size_t k = 1; k < count; ++k) {
            const std::size_t first = (begin + k) % count;
            if (part_[first] != 0) continue;
            std::size_t after = first;
            while (part_[after] == 0) after = (after + 1) % count;
            const int before = part_[(first + count - 1) % count], behind = part_[after];
            // A ring that only comes near the line and goes back is not cut there.
            if (before == behind) part_[first] = behind;
            for (std::size_t i = (first + 1) % count; i != after; i = (i + 1) % count) part_[i] = behind;
        }
        plus.clear();
        minus.clear();
        for (std::size_t i = 0; i < count; ++i) {
            const std::size_t next = (i + 1) % count;
            const double s = side[i], t = side[next];
            if (part_[i] >= 0) plus.push_back(ring[i]);
            if (part_[i] <= 0) minus.push_back(ring[i]);
            if (part_[i] * part_[next] < 0) {
                const double share = s / (s - t);
                const std::uint32_t a = ring[i], b = ring[next];
                const std::uint32_t middle = addPoint(places_[a] * (1.0 - share) + places_[b] * share, world_[a] * (1.0 - share) + world_[b] * share);
                middles_.emplace(edgeKey(a, b), middle);
                plus.push_back(middle);
                minus.push_back(middle);
            }
        }
        return true;
    }

    // Parts every triangle of the body by the normals of the surface: what is turned away from the direction is covered by its own material, and
    // it is what can cover the rest of the body; only the other part is looked at with rays. On a curved face the border runs through the
    // triangles, along the line where the normal, interpolated over the triangle, stands across the direction.
    //
    // Near that line a facet can lean the other way than the surface it stands for. On a round body that does no harm: the surface falls away on
    // the far side, and no ray comes back to it. On a hollow one, the wall of a hole, the surface beyond the line closes over the near side, and a
    // ray from there has to be stopped by the first facet that leans over it, whatever the normals on it say; so such a facet covers as well.
    void partByFacing() {
        std::vector<double> side;
        Ring plus, minus;
        for (std::uint32_t t = 0; t < mesh_.triangles.size(); ++t) {
            if (t % (16 * kCancelEvery) == 0) throwIfCancelled(cancelled_, what_);
            std::array<double, 3> facing{};
            for (std::size_t c = 0; c < 3; ++c) {
                facing[c] = slopes_[mesh_.triangles[t][c]].Z();
                if (std::abs(facing[c]) <= kAlong) facing[c] = 0.0;
            }
            const double least = std::min({facing[0], facing[1], facing[2]}), most = std::max({facing[0], facing[1], facing[2]});
            const Corners p = pointsOf(t);
            Ring ring(p.begin(), p.end());
            bool front = least >= 0.0;
            if (most > 0.0 && least < most) {
                const Plane plane = planeOf(t);
                if (least < 0.0) front = most > -least;
                if (plane.good) {
                    // The interpolated value over the triangle: its rise along the two axes of the plane, and by how much it rises along the direction.
                    const Flat &b = plane.corner[1], &c = plane.corner[2];
                    const double gx = (facing[1] - facing[0]) / b.x, gy = (facing[2] - facing[0] - gx * c.x) / c.y;
                    const bool leansOver = plane.normal.Z() < 0.0 && gx * plane.ex.Z() + gy * plane.ey.Z() < 0.0;
                    if (least < 0.0) {
                        complete(ring);
                        // Over its steepest rise the value is the distance from its zero line.
                        const double slope = std::hypot(gx, gy);
                        side.clear();
                        for (const std::uint32_t i : ring) {
                            const Flat at = plane.at(places_[i]);
                            side.push_back((facing[0] + gx * at.x + gy * at.y) / slope);
                        }
                        if (cut(ring, side, plus, minus)) {
                            if (leansOver) leaning_.push_back(Part{t, plus});
                            fronts_.push_back(Part{t, plus});
                            backs_.push_back(Part{t, minus});
                            continue;
                        }
                    }
                    if (front && leansOver) leaning_.push_back(Part{t, ring});
                }
            }
            (front ? fronts_ : backs_).push_back(Part{t, std::move(ring)});
        }
    }

    void coverByItself() {
        std::vector<Corners> triangles;
        for (std::vector<Part>* parts : {&backs_, &leaning_})
            for (Part& part : *parts) {
                complete(part.ring);
                triangulate(part.ring, triangles);
            }
        for (const Corners& t : triangles) own_.add(places_, t, false);
        own_.finish(others_.triangles(), places_, cancelled_, what_);
        for (Part& back : backs_)
            if (asked(back.triangle)) pieces_.push_back(Piece{std::move(back), false});
        backs_ = {};
        leaning_ = {};
    }

    // Fills a convex ring, some of whose points may lie on a straight line, with triangles; mostly around a new point in the middle.
    void triangulate(const Ring& ring, std::vector<Corners>& out) {
        if (ring.size() == 3) {
            out.push_back({ring[0], ring[1], ring[2]});
            return;
        }
        if (ring.size() == 4) {
            const auto area = [&](std::size_t a, std::size_t b, std::size_t c) { return ((places_[ring[b]] - places_[ring[a]]) ^ (places_[ring[c]] - places_[ring[a]])).Modulus(); };
            const double a012 = area(0, 1, 2), a023 = area(0, 2, 3), a123 = area(1, 2, 3), a130 = area(1, 3, 0);
            const double first = std::min(a012, a023), second = std::min(a123, a130);
            // Not along a diagonal that leaves a triangle without an area.
            if (std::max(first, second) > 0.02 * (a012 + a023)) {
                const std::size_t s = first >= second ? 0 : 1;
                out.push_back({ring[s], ring[s + 1], ring[s + 2]});
                out.push_back({ring[s], ring[s + 2], ring[(s + 3) % 4]});
                return;
            }
        }
        gp_XYZ place(0, 0, 0), world(0, 0, 0);
        for (const std::uint32_t i : ring) {
            place += places_[i];
            world += world_[i];
        }
        const auto count = static_cast<double>(ring.size());
        const std::uint32_t middle = addPoint(place / count, world / count);
        for (std::size_t i = 0; i < ring.size(); ++i) out.push_back({ring[i], ring[(i + 1) % ring.size()], middle});
    }

    // How far in front of a triangle the rays start. On a curved wall that runs (nearly) along the direction the meshes are the problem: the
    // facets of a hole and those of the next hole in line, or of a pin in it, cut the same circle at other places, so straight above a facet
    // there is now and then a sliver of material that does not exist. There the ray starts outside of what the two meshes can be off.
    Lift liftOf(std::uint32_t triangle, const Plane& plane) const {
        Lift lift;
        const double nearly = 1.0 - std::abs(plane.normal.Z()) / kNearlyAlong;
        if (nearly <= 0.0) return lift;
        double sag = 0.0, otherSag = 0.0;
        for (std::size_t c = 0; c < 3; ++c) {
            const std::uint32_t a = mesh_.triangles[triangle][c], b = mesh_.triangles[triangle][(c + 1) % 3];
            // Only the part of the edge along which the normal turns counts: a long edge down the wall of a hole is straight for most of its length.
            const gp_XYZ turned = slopes_[b] - slopes_[a];
            const double turn = turned.Modulus();
            if (turn < 1e-5) continue;
            const double length = std::abs((places_[mesh_.vertexPoint[b]] - places_[mesh_.vertexPoint[a]]) * turned) / turn;
            // An arc of about this length that turns by this angle: its height over the chord, and that of an obstacle of the same radius.
            sag = std::max(sag, length * turn / 8.0);
            const double radius = length / turn, half = settings_.obstacleQuality.angleDeg * std::numbers::pi / 360.0;
            otherSag = std::max(otherSag, std::min(settings_.obstacleQuality.deflection, radius * (1.0 - std::cos(half))));
        }
        lift.own += 1.2 * nearly * sag;
        lift.others += 1.2 * nearly * (sag + otherSag);
        return lift;
    }

    // The lines on a triangle, lifted along its normal, on which the answer can change because of `cover`. With `crossing` also those where the
    // cover passes through the triangle; the faces of one body meet only in their edges, so it never passes through itself.
    void linesOn(const Plane& plane, const Box& box, double lift, double low, double high, const Cover& cover, bool crossing, std::vector<Line>& lines) const {
        const double up = plane.normal.Z();
        const auto distance = [&](const gp_XYZ& p) { return (p - plane.origin) * plane.normal - lift; };
        const auto keep = [&](const gp_XYZ& a, const gp_XYZ& b, std::uint32_t patch) {
            Line line{plane.at(a), plane.at(b), patch};
            if (clip(plane, line)) lines.push_back(line);
        };
        // The shadow of a rim is the wall below it, against the direction; this is where the wall passes through the triangle.
        cover.rimsOver(box, [&](const Cover::Rim& rim) {
            const gp_XYZ a = cover.point(rim.a), along = cover.point(rim.b) - a;
            const double da = distance(a), by = along * plane.normal;
            if (std::abs(up) > 1e-7) {
                double from = 0.0, to = 1.0;
                const double drop = da / up, dropBy = by / up;
                if (!narrow(drop, dropBy, from, to)) return;
                if (!narrow(a.Z() - drop - low, along.Z() - dropBy, from, to)) return;
                if (!narrow(high - a.Z() + drop, dropBy - along.Z(), from, to)) return;
                const auto shadow = [&](double s) { return a + along * s - gp_XYZ(0.0, 0.0, drop + dropBy * s); };
                keep(shadow(from), shadow(to), rim.patch);
            } else {
                // The wall and the triangle both run along the direction: they meet in a line along it, below the point of the rim.
                if (by == 0.0 || da * (da + by) > 0.0) return;
                const gp_XYZ p = a - along * (da / by);
                if (p.Z() > low) keep(gp_XYZ(p.X(), p.Y(), low), gp_XYZ(p.X(), p.Y(), std::min(p.Z(), high)), rim.patch);
            }
        });
        if (!crossing) return;
        cover.trianglesAt(box, [&](const Corners& t, std::uint32_t patch) {
            std::array<double, 3> d{};
            for (std::size_t c = 0; c < 3; ++c) d[c] = distance(cover.point(t[c]));
            std::array<gp_XYZ, 2> ends;
            std::size_t found = 0;
            for (std::size_t c = 0; c < 3 && found < 2; ++c) {
                const std::size_t n = (c + 1) % 3;
                if ((d[c] >= 0.0) == (d[n] >= 0.0)) continue;
                const double s = d[c] / (d[c] - d[n]);
                ends[found++] = cover.point(t[c]) * (1.0 - s) + cover.point(t[n]) * s;
            }
            if (found == 2) keep(ends[0], ends[1], patch);
        });
    }

    // Cuts a part that looks along the direction, or runs along it, into free and covered pieces.
    void cutFront(const Part& front) {
        const Plane plane = planeOf(front.triangle);
        if (!plane.good) {
            // No area, nothing to see; it only closes the mesh.
            pieces_.push_back(Piece{front, false});
            return;
        }
        const Lift lift = liftOf(front.triangle, plane);
        const double most = std::max(lift.own, lift.others) + tolerance_;
        const gp_XYZ margin(most, most, most);
        Box box;
        double low = kInfinite, high = -kInfinite;
        for (const std::uint32_t i : pointsOf(front.triangle)) {
            box.add(places_[i] - margin);
            box.add(places_[i] + margin);
            low = std::min(low, places_[i].Z() - most);
            high = std::max(high, places_[i].Z() + most);
        }
        nodes_.clear();
        nodes_.emplace_back();
        nodes_[0].ring = front.ring;
        linesOn(plane, box, lift.own, low, high, own_, false, nodes_[0].lines);
        linesOn(plane, box, lift.others, low, high, others_, true, nodes_[0].lines);
        for (std::uint32_t i = 0; i < nodes_.size(); ++i) decide(i, plane, lift);

        // Two halves with the same answer are one piece again. Children stand behind their parents.
        for (std::size_t i = nodes_.size(); i-- > 0;) {
            Node& node = nodes_[i];
            if (node.left != kNone) node.state = nodes_[node.left].state == nodes_[node.right].state ? nodes_[node.left].state : State::Mixed;
        }
        waiting_.assign(1, 0);
        while (!waiting_.empty()) {
            Node& node = nodes_[waiting_.back()];
            waiting_.pop_back();
            if (node.state == State::Mixed) {
                waiting_.push_back(node.left);
                waiting_.push_back(node.right);
            } else {
                pieces_.push_back(Piece{Part{front.triangle, std::move(node.ring)}, node.state == State::Free});
            }
        }
    }

    // Finds the answer for a piece, or cuts it in two.
    void decide(std::uint32_t index, const Plane& plane, const Lift& lift) {
        Ring ring = nodes_[index].ring;
        std::vector<Line> lines = std::move(nodes_[index].lines);
        complete(ring);
        flat_.clear();
        for (const std::uint32_t i : ring) flat_.push_back(plane.at(places_[i]));
        const Flat middle = centreOf(flat_);
        patches_.clear();
        own_.above(plane.back(middle, lift.own), patches_);
        others_.above(plane.back(middle, lift.others), patches_);

        while (true) {
            // A patch above the middle that has no line on the piece covers all of it: it could end over the piece only at a rim.
            std::uint32_t wanted = kNone;
            std::size_t fewest = std::numeric_limits<std::size_t>::max();
            for (const std::uint32_t patch : patches_) {
                const auto count = static_cast<std::size_t>(std::count_if(lines.begin(), lines.end(), [&](const Line& l) { return l.patch == patch; }));
                if (count < fewest) {
                    fewest = count;
                    wanted = patch;
                }
            }
            if (fewest == 0 || lines.empty()) {
                nodes_[index].state = patches_.empty() ? State::Free : State::Covered;
                return;
            }
            const std::size_t chosen = choose(lines, wanted);
            const Line line = lines[chosen];
            const Flat d{line.b.x - line.a.x, line.b.y - line.a.y};
            const double length = std::hypot(d.x, d.y);
            const auto sideOf = [&](const Flat& p) { return cross(d, Flat{p.x - line.a.x, p.y - line.a.y}) / length; };
            side_.clear();
            for (const Flat& p : flat_) side_.push_back(sideOf(p));
            Node left, right;
            if (!cut(ring, side_, left.ring, right.ring)) {
                // It runs along the border of the piece.
                lines[chosen] = lines.back();
                lines.pop_back();
                continue;
            }
            if (++cuts_ > settings_.maxCuts) throw TooManyCuts{};
            if (cuts_ % kCancelEvery == 0) throwIfCancelled(cancelled_, what_);
            share(lines, sideOf, left.lines, right.lines);
            nodes_[index].left = static_cast<std::uint32_t>(nodes_.size());
            nodes_[index].right = nodes_[index].left + 1;
            nodes_.push_back(std::move(left));
            nodes_.push_back(std::move(right));
            return;
        }
    }

    // The line to cut along: of the patch `wanted` (kNone: of any), and among a few of them the one that cuts the fewest other lines and leaves
    // about as many on each side. That keeps the pieces few when an outline has many segments.
    std::size_t choose(const std::vector<Line>& lines, std::uint32_t wanted) {
        candidates_.clear();
        for (std::size_t i = 0; i < lines.size(); ++i)
            if (wanted == kNone || lines[i].patch == wanted) candidates_.push_back(i);
        constexpr std::size_t kTried = 6, kAgainst = 48;
        const std::size_t step = std::max<std::size_t>(1, candidates_.size() / kTried), other = std::max<std::size_t>(1, lines.size() / kAgainst);
        std::size_t best = candidates_.front();
        double bestScore = kInfinite;
        for (std::size_t c = step / 2; c < candidates_.size(); c += step) {
            const Line& line = lines[candidates_[c]];
            const Flat d{line.b.x - line.a.x, line.b.y - line.a.y};
            double crossed = 0.0, balance = 0.0;
            for (std::size_t i = 0; i < lines.size(); i += other) {
                const double s = cross(d, Flat{lines[i].a.x - line.a.x, lines[i].a.y - line.a.y}), t = cross(d, Flat{lines[i].b.x - line.a.x, lines[i].b.y - line.a.y});
                if (s * t < 0.0) crossed += 1.0;
                balance += s + t > 0.0 ? 1.0 : -1.0;
            }
            const double score = 4.0 * crossed + std::abs(balance);
            if (score < bestScore) {
                bestScore = score;
                best = candidates_[c];
            }
        }
        return best;
    }

    // Gives the lines of a piece to its two halves; what runs on the cut itself is done.
    template <class SideOf>
    void share(const std::vector<Line>& lines, const SideOf& sideOf, std::vector<Line>& plus, std::vector<Line>& minus) const {
        const double on = 0.5 * tolerance_;
        for (const Line& line : lines) {
            const double s = sideOf(line.a), t = sideOf(line.b);
            if (s >= -on && t >= -on) {
                if (s > on || t > on) plus.push_back(line);
            } else if (s <= on && t <= on) {
                minus.push_back(line);
            } else {
                const double at = s / (s - t);
                const Flat middle{line.a.x + (line.b.x - line.a.x) * at, line.a.y + (line.b.y - line.a.y) * at};
                (s > 0.0 ? plus : minus).push_back(Line{line.a, middle, line.patch});
                (s > 0.0 ? minus : plus).push_back(Line{middle, line.b, line.patch});
            }
        }
    }

    SightAnswer write() {
        SightAnswer out;
        out.tolerance = tolerance_ + kLift;
        out.cuts = cuts_;
        // A vertex of the mesh stays itself; a new point is one vertex for each face it lies on. Each of them once for free and once for covered.
        std::unordered_map<std::uint64_t, std::uint32_t> written;
        written.reserve(mesh_.vertexPoint.size());
        std::vector<Corners> triangles;
        model::LocalPoints points;  // in 64-bit floats until they go out relative to their origin
        for (std::size_t i = 0; i < pieces_.size(); ++i) {
            if (i % (16 * kCancelEvery) == 0) throwIfCancelled(cancelled_, what_);
            Piece& piece = pieces_[i];
            const std::uint32_t triangle = piece.part.triangle;
            const std::uint64_t value = piece.free ? 1 : 0;
            complete(piece.part.ring);
            triangles.clear();
            triangulate(piece.part.ring, triangles);
            const Plane plane = planeOf(triangle);
            const Corners &vertices = mesh_.triangles[triangle], corners = pointsOf(triangle);
            for (const Corners& t : triangles) {
                (piece.free ? out.freeArea : out.coveredArea) += 0.5 * ((places_[t[1]] - places_[t[0]]) ^ (places_[t[2]] - places_[t[0]])).Modulus();
                for (const std::uint32_t p : t) {
                    const auto corner = static_cast<std::size_t>(std::find(corners.begin(), corners.end(), p) - corners.begin());
                    const std::uint64_t name = corner < 3 ? vertices[corner] : ((static_cast<std::uint64_t>(mesh_.triangleFace[triangle]) + 1) << 32) | p;
                    const auto [entry, fresh] = written.try_emplace(2 * name + value, static_cast<std::uint32_t>(out.free.size()));
                    out.indices.push_back(entry->second);
                    if (!fresh) continue;
                    gp_XYZ normal = mesh_.vertexNormal[vertices[corner < 3 ? corner : 0]];
                    if (corner >= 3 && plane.good) {
                        const std::array<double, 3> shares = plane.shares(plane.at(places_[p]));
                        const gp_XYZ mixed = mesh_.vertexNormal[vertices[0]] * shares[0] + mesh_.vertexNormal[vertices[1]] * shares[1] + mesh_.vertexNormal[vertices[2]] * shares[2];
                        const double length = mixed.Modulus();
                        if (length > 1e-6) normal = mixed / length;
                    }
                    points.add(world_[p].X(), world_[p].Y(), world_[p].Z());
                    for (int c = 1; c <= 3; ++c) out.normals.push_back(static_cast<float>(normal.Coord(c)));
                    out.free.push_back(piece.free ? 1 : 0);
                }
            }
        }
        out.origin = points.origin();
        out.positions = points.relativeTo(out.origin);
        return out;
    }

    const SightMesh& mesh_;
    const std::vector<gp_XYZ>& slopes_;
    const Cover& others_;
    const SightSettings& settings_;
    const double tolerance_;
    const CancelCheck& cancelled_;
    const std::string& what_;

    std::vector<gp_XYZ> places_;                                // the points in the frame of the direction, new ones behind those of the mesh
    std::vector<gp_XYZ> world_;                                 // the same points in model coordinates
    std::unordered_map<std::uint64_t, std::uint32_t> middles_;  // the point an edge was cut at
    std::vector<Part> fronts_, backs_, leaning_;                // leaning_: of the front parts those that cover as well
    Cover own_;
    std::vector<Piece> pieces_;
    std::vector<Node> nodes_;
    std::size_t cuts_ = 0;

    // Kept between calls, so the many small ones need no memory of their own.
    Ring completed_, waiting_;
    std::vector<Flat> flat_;
    std::vector<double> side_;
    std::vector<int> part_;  // cut(): 1 and -1 for the two parts, 0 for a point on the cut
    std::vector<std::uint32_t> patches_;
    std::vector<std::size_t> candidates_;
};

} // namespace

std::vector<std::uint32_t> joinPoints(std::vector<gp_XYZ>& points, double tolerance) {
    // Cells much larger than the tolerance: a point looks into its own cell and, close to a wall of it, into the next one.
    const double cell = 16.0 * tolerance;
    const auto cellOf = [cell](double c) { return static_cast<std::int64_t>(std::floor(c / cell)); };
    const auto keyOf = [](std::int64_t x, std::int64_t y, std::int64_t z) {
        return static_cast<std::uint64_t>(x) * 0x9E3779B97F4A7C15ull ^ static_cast<std::uint64_t>(y) * 0xC2B2AE3D27D4EB4Full ^ static_cast<std::uint64_t>(z) * 0x165667B19E3779F9ull;
    };
    std::unordered_multimap<std::uint64_t, std::uint32_t> cells;
    cells.reserve(points.size());
    std::vector<std::uint32_t> place(points.size());
    std::uint32_t count = 0;
    for (std::size_t i = 0; i < points.size(); ++i) {
        const gp_XYZ p = points[i];
        std::uint32_t found = kNone;
        for (std::int64_t x = cellOf(p.X() - tolerance); x <= cellOf(p.X() + tolerance); ++x)
            for (std::int64_t y = cellOf(p.Y() - tolerance); y <= cellOf(p.Y() + tolerance); ++y)
                for (std::int64_t z = cellOf(p.Z() - tolerance); z <= cellOf(p.Z() + tolerance); ++z) {
                    const auto [first, last] = cells.equal_range(keyOf(x, y, z));
                    for (auto it = first; it != last; ++it)
                        if ((points[it->second] - p).SquareModulus() <= tolerance * tolerance) found = std::min(found, it->second);
                }
        if (found == kNone) {
            // Never in front of a point that is still to be read.
            found = count++;
            points[found] = p;
            cells.emplace(keyOf(cellOf(p.X()), cellOf(p.Y()), cellOf(p.Z())), found);
        }
        place[i] = found;
    }
    points.resize(count);
    return place;
}

SightAnswer lookAlong(const SightMesh& mesh, const std::vector<Obstacle>& obstacles, const SightSettings& settings, const CancelCheck& cancelled, const std::string& what) {
    if (mesh.triangles.empty()) return {};
    // A frame with z along the direction and the body around its origin, so the numbers stay small wherever the model stands. For a direction
    // along an axis of the model the other two are axes as well.
    const gp_XYZ ez = settings.direction;
    const double ax = std::abs(ez.X()), ay = std::abs(ez.Y()), az = std::abs(ez.Z());
    const gp_XYZ helper = ax <= ay && ax <= az ? gp_XYZ(1, 0, 0) : ay <= az ? gp_XYZ(0, 1, 0) : gp_XYZ(0, 0, 1);
    gp_XYZ ex = helper - ez * (helper * ez);
    ex /= ex.Modulus();
    const gp_XYZ ey = ez ^ ex;
    const auto turned = [&](const gp_XYZ& v) { return gp_XYZ(v * ex, v * ey, v * ez); };
    gp_XYZ lo(kInfinite, kInfinite, kInfinite), hi(-kInfinite, -kInfinite, -kInfinite);
    for (const gp_XYZ& p : mesh.points)
        for (int c = 1; c <= 3; ++c) {
            lo.SetCoord(c, std::min(lo.Coord(c), p.Coord(c)));
            hi.SetCoord(c, std::max(hi.Coord(c), p.Coord(c)));
        }
    const gp_XYZ origin = (lo + hi) * 0.5;

    std::vector<gp_XYZ> places, slopes;
    places.reserve(mesh.points.size());
    slopes.reserve(mesh.vertexNormal.size());
    Box body;
    for (const gp_XYZ& p : mesh.points) {
        places.push_back(turned(p - origin));
        body.add(places.back() - gp_XYZ(1, 1, 1));
        body.add(places.back() + gp_XYZ(1, 1, 1));
    }
    body.hi[2] = kFar;
    for (const gp_XYZ& n : mesh.vertexNormal) slopes.push_back(turned(n));

    // Only what stands over the body can cover it. A ray that meets a closed surface at all also leaves it, so of a solid the triangles it would
    // leave through are enough; that is right as well for a point inside the other solid or on its surface.
    Cover others;
    std::vector<gp_XYZ> otherPlaces;
    for (const Obstacle& obstacle : obstacles) {
        throwIfCancelled(cancelled, what);
        const auto first = static_cast<std::uint32_t>(otherPlaces.size());
        for (const gp_XYZ& p : obstacle.points) otherPlaces.push_back(turned(p - origin));
        for (std::size_t i = 0; i < obstacle.triangles.size(); ++i) {
            if (i % (64 * kCancelEvery) == 0) throwIfCancelled(cancelled, what);
            const Corners& t = obstacle.triangles[i];
            const Corners moved{t[0] + first, t[1] + first, t[2] + first};
            Box box;
            for (const std::uint32_t c : moved) box.add(otherPlaces[c]);
            if (box.meets(body)) others.add(otherPlaces, moved, obstacle.solid);
        }
    }
    others.finish(0, std::move(otherPlaces), cancelled, what);

    for (double tolerance = kTolerance;; tolerance *= kToleranceStep) {
        try {
            return Cutter(mesh, places, slopes, others, settings, tolerance, cancelled, what).run();
        } catch (const TooManyCuts&) {
            // Once more, coarser. This ends: a piece is never cut into parts narrower than the tolerance.
        }
    }
}

} // namespace hc::inspect
