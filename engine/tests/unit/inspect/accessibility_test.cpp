// analysis.accessibility: which part of a body can be seen along a direction. What is checked is the picture itself, the cut triangles of the
// answer: that they still are the surface of the body without a gap, and that points anywhere inside them have the answer that follows from the
// shapes. That answer comes from a formula (the shadow of a box, a ball, an edge, a hole) or, for parts without a handy formula, from rays against
// the exact surfaces of the kernel, which share nothing with the triangles and rules of the command.
#include "inspect/commands.hpp"
#include "inspect/inspect_fixture.hpp"
#include "inspect/sight.hpp"
#include "faulty_surface.hpp"
#include "model/geometry.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <IntCurvesFace_ShapeIntersector.hxx>
#include <NCollection_IndexedMap.hxx>
#include <NCollection_List.hxx>
#include <Poly_Triangulation.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Dir.hxx>
#include <gp_Lin.hxx>
#include <gp_Pnt.hxx>
#include <gp_XYZ.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <deque>
#include <functional>
#include <map>
#include <memory>
#include <numbers>
#include <optional>
#include <random>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

using ShapeMap = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;
using Answer = model::Answer<protocol::AccessibilityResult>;
constexpr double kPi = std::numbers::pi;

double msSince(std::chrono::steady_clock::time_point t0) { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(); }

// Every face named in order, as the extrusion names them.
model::BodyShape named(const TopoDS_Shape& shape) {
    model::BodyShape body;
    body.shape = shape;
    ShapeMap faces, edges;
    TopExp::MapShapes(shape, TopAbs_FACE, faces);
    TopExp::MapShapes(shape, TopAbs_EDGE, edges);
    for (int i = 1; i <= faces.Extent(); ++i) body.faces.push_back({"face" + std::to_string(i), faces(i)});
    for (int i = 1; i <= edges.Extent(); ++i) body.edges.push_back({"edge" + std::to_string(i), edges(i)});
    return body;
}

TopoDS_Shape box(double x0, double y0, double z0, double x1, double y1, double z1) { return BRepPrimAPI_MakeBox(gp_Pnt(x0, y0, z0), gp_Pnt(x1, y1, z1)).Shape(); }

// A cylinder along z; `seam` turns the place where its face begins, and with it the facets of its mesh.
TopoDS_Shape rod(double x, double y, double z0, double z1, double r, double seam = 0.0) {
    return BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(x, y, z0), gp_Dir(0, 0, 1), gp_Dir(std::cos(seam), std::sin(seam), 0)), r, z1 - z0).Shape();
}

TopoDS_Shape cutOf(const TopoDS_Shape& solid, const std::vector<TopoDS_Shape>& tools) {
    NCollection_List<TopoDS_Shape> arguments, list;
    arguments.Append(solid);
    for (const TopoDS_Shape& tool : tools) list.Append(tool);
    BRepAlgoAPI_Cut cut;
    cut.SetArguments(arguments);
    cut.SetTools(list);
    cut.Build();
    REQUIRE(cut.IsDone());
    return cut.Shape();
}

TopoDS_Shape fused(const TopoDS_Shape& a, const TopoDS_Shape& b) {
    BRepAlgoAPI_Fuse fuse(a, b);
    REQUIRE(fuse.IsDone());
    return fuse.Shape();
}

// A plate nx * pitch by ny * pitch and t thick with a hole of radius r in the middle of every cell.
TopoDS_Shape holedPlate(int nx, int ny, double pitch, double r, double t, double z = 0.0) {
    std::vector<TopoDS_Shape> tools;
    for (int i = 0; i < nx; ++i)
        for (int j = 0; j < ny; ++j) tools.push_back(rod((i + 0.5) * pitch, (j + 0.5) * pitch, z - 1.0, z + t + 1.0, r));
    return cutOf(box(0.0, 0.0, z, nx * pitch, ny * pitch, z + t), tools);
}

// The bodies of a model as the last model.sync would hand them to a command, built here from shapes.
class Scene {
public:
    void add(const std::string& id, const TopoDS_Shape& shape) {
        Item& item = items_.emplace_back();
        item.id = id;
        item.shape = named(shape);
        item.display = model::meshBody(item.shape, id, "f1", "key-" + id, model::DisplayAccuracy::Normal);
    }
    // A body made of the triangles of a mesh file.
    void addMesh(const std::string& id, std::shared_ptr<const mesh::TriangleMesh> mesh) {
        Item& item = items_.emplace_back();
        item.id = id;
        item.shape.mesh = std::move(mesh);
        item.display.info.meshKey = "key-" + id;
    }
    model::BodyShape& shape(const std::string& id) { return find(id).shape; }
    const model::MeshedBody& display(const std::string& id) { return find(id).display; }

    inspect::InspectContext context(CancelCheck cancelled = {}) const {
        std::map<std::string, inspect::BuiltBody> bodies;
        for (const Item& item : items_) bodies.emplace(item.id, inspect::BuiltBody{item.id, &item.shape, &item.display});
        return inspect::InspectContext("analysis.accessibility", std::move(bodies), 7, model::DisplayAccuracy::Normal, std::move(cancelled));
    }

private:
    struct Item {
        std::string id;
        model::BodyShape shape;
        model::MeshedBody display;
    };
    Item& find(const std::string& id) {
        for (Item& item : items_)
            if (item.id == id) return item;
        FAIL("no body " << id);
        return items_.front();
    }
    std::deque<Item> items_;  // stable addresses
};

protocol::AnalysisAccessibilityCommand command(const std::string& body, const gp_XYZ& d, const std::string& accuracy = "fine") {
    protocol::AnalysisAccessibilityCommand c;
    c.body = body;
    c.direction = protocol::Vec3{d.X(), d.Y(), d.Z()};
    c.accuracy = accuracy;
    return c;
}

// A number from lo to hi, the same with every standard library (the distributions of <random> are not).
double pick(std::mt19937& random, double lo, double hi) { return lo + (hi - lo) * (static_cast<double>(random()) / 4294967296.0); }

// A hilly sheet over the square from 0 to 80 with side * side * 2 triangles and noise: seen from the side it folds over itself everywhere.
std::shared_ptr<mesh::TriangleMesh> roughSheet(int side, unsigned seed) {
    auto hills = std::make_shared<mesh::TriangleMesh>();
    std::mt19937 random(seed);
    const double step = 80.0 / side, noise = 0.75 * step;
    for (int i = 0; i <= side; ++i)
        for (int j = 0; j <= side; ++j) {
            const double x = step * i, y = step * j;
            const double dx = pick(random, -noise, noise), dy = pick(random, -noise, noise), dz = pick(random, -noise, noise);
            hills->points.push_back({x + dx, y + dy, 60.0 + 8.0 * std::sin(x / 6.0) * std::cos(y / 7.0) + dz});
        }
    const auto at = [side](int i, int j) { return static_cast<std::uint32_t>(i * (side + 1) + j); };
    for (int i = 0; i < side; ++i)
        for (int j = 0; j < side; ++j) {
            hills->triangles.push_back({at(i, j), at(i + 1, j), at(i + 1, j + 1)});
            hills->triangles.push_back({at(i, j), at(i + 1, j + 1), at(i, j + 1)});
        }
    return hills;
}

gp_XYZ unit(double x, double y, double z) {
    gp_XYZ v(x, y, z);
    v /= v.Modulus();
    return v;
}
const gp_XYZ kUp(0, 0, 1), kDown(0, 0, -1), kRight(1, 0, 0);

// A place on the picture: where it is, the normal of the surface there, and what the picture says.
struct Spot {
    gp_XYZ at, normal;
    bool free = false;
    bool flat = false;  // on a flat face, so exactly on the surface and not only on a facet of it
};

// The picture: the triangles of an answer. `position` is relative to `origin` (AccessibilityMesh.origin), as the answer sends it.
struct Picture {
    std::vector<float> position, normal;
    gp_XYZ origin;
    std::vector<std::uint32_t> index;
    std::vector<std::uint8_t> free;
    double freeArea = 0.0, coveredArea = 0.0, tolerance = 0.0;

    explicit Picture(const Answer& a) : freeArea(a.message.freeArea), coveredArea(a.message.coveredArea), tolerance(a.message.borderTolerance) {
        const auto read = [&a](const protocol::BufferRef& ref, auto& out) {
            REQUIRE(static_cast<std::size_t>(ref.offset + ref.byteLength) <= a.payload.size());
            out.resize(static_cast<std::size_t>(ref.byteLength) / sizeof(out[0]));
            if (!out.empty()) std::memcpy(out.data(), a.payload.data() + ref.offset, out.size() * sizeof(out[0]));
        };
        read(a.message.mesh.positions, position);
        origin = gp_XYZ(a.message.mesh.origin.x, a.message.mesh.origin.y, a.message.mesh.origin.z);
        read(a.message.mesh.normals, normal);
        read(a.message.mesh.indices, index);
        read(a.message.mesh.free, free);
        REQUIRE(position.size() == 3 * free.size());
        REQUIRE(normal.size() == position.size());
        REQUIRE(static_cast<std::int64_t>(free.size()) == a.message.mesh.vertexCount);
        REQUIRE(static_cast<std::int64_t>(index.size()) == 3 * a.message.mesh.triangleCount);
        for (std::size_t i = 0; i < index.size(); ++i) REQUIRE(index[i] < free.size());
    }
    std::size_t triangles() const { return index.size() / 3; }
    gp_XYZ at(std::size_t v) const { return origin + gp_XYZ(position[3 * v], position[3 * v + 1], position[3 * v + 2]); }
    gp_XYZ normalAt(std::size_t v) const { return gp_XYZ(normal[3 * v], normal[3 * v + 1], normal[3 * v + 2]); }
    double areaOf(std::size_t t) const { return 0.5 * ((at(index[3 * t + 1]) - at(index[3 * t])) ^ (at(index[3 * t + 2]) - at(index[3 * t]))).Modulus(); }
    bool isFree(std::size_t t) const { return free[index[3 * t]] != 0; }
    gp_XYZ middle(std::size_t t) const { return (at(index[3 * t]) + at(index[3 * t + 1]) + at(index[3 * t + 2])) / 3.0; }
    double area(const std::function<bool(const gp_XYZ& middle, const gp_XYZ& normal)>& where, bool onlyFree) const {
        double sum = 0.0;
        for (std::size_t t = 0; t < triangles(); ++t)
            if ((!onlyFree || isFree(t)) && where(middle(t), normalAt(index[3 * t]))) sum += areaOf(t);
        return sum;
    }

    // Random places spread evenly over the area, and at least one inside every triangle, so no small piece is left out.
    std::vector<Spot> spots(std::size_t count) const {
        std::vector<Spot> out;
        std::mt19937 random(4711);
        double all = 0.0;
        for (std::size_t t = 0; t < triangles(); ++t) all += areaOf(t);
        for (std::size_t t = 0; t < triangles(); ++t) {
            const auto here = static_cast<std::size_t>(std::ceil(areaOf(t) / all * static_cast<double>(count)));
            for (std::size_t i = 0; i < here; ++i) {
                double b = pick(random, 0.0, 1.0), c = pick(random, 0.0, 1.0);
                if (b + c > 1.0) {
                    b = 1.0 - b;
                    c = 1.0 - c;
                }
                const std::size_t v0 = index[3 * t], v1 = index[3 * t + 1], v2 = index[3 * t + 2];
                gp_XYZ n = normalAt(v0) * (1.0 - b - c) + normalAt(v1) * b + normalAt(v2) * c;
                const bool flat = (normalAt(v0) - normalAt(v1)).Modulus() + (normalAt(v0) - normalAt(v2)).Modulus() < 1e-6;
                out.push_back(Spot{at(v0) * (1.0 - b - c) + at(v1) * b + at(v2) * c, n / n.Modulus(), isFree(t), flat});
            }
        }
        return out;
    }
};

// What every picture has to be: no triangle with two answers, unit normals on the side the triangle faces, areas that add up, and, for a whole
// body, a closed surface: every edge runs once in each direction, between the pieces too, so nothing can shine through.
void checkMesh(const Picture& p, bool closed = true) {
    std::size_t mixed = 0, badNormal = 0;
    double sum[2] = {0.0, 0.0};
    std::map<std::array<float, 3>, std::uint32_t> places;
    std::vector<std::uint32_t> place(p.free.size());
    for (std::size_t v = 0; v < p.free.size(); ++v) {
        place[v] = places.emplace(std::array<float, 3>{p.position[3 * v], p.position[3 * v + 1], p.position[3 * v + 2]}, static_cast<std::uint32_t>(places.size())).first->second;
        badNormal += std::abs(p.normalAt(v).Modulus() - 1.0) > 1e-5;
    }
    std::map<std::pair<std::uint32_t, std::uint32_t>, int> edges;
    for (std::size_t t = 0; t < p.triangles(); ++t) {
        const std::uint32_t a = p.index[3 * t], b = p.index[3 * t + 1], c = p.index[3 * t + 2];
        mixed += p.free[a] != p.free[b] || p.free[b] != p.free[c];
        sum[p.isFree(t) ? 1 : 0] += p.areaOf(t);
        const std::array<std::uint32_t, 3> at{place[a], place[b], place[c]};
        // A triangle the rounding to single precision has pressed flat connects two points only.
        for (std::size_t i = 0; i < 3; ++i) {
            const std::uint32_t from = at[i], to = at[(i + 1) % 3];
            if (from < to) ++edges[{from, to}];
            if (from > to) --edges[{to, from}];
        }
    }
    CHECK(mixed == 0);
    CHECK(badNormal == 0);
    CHECK(sum[1] == doctest::Approx(p.freeArea).epsilon(1e-3));
    CHECK(sum[0] == doctest::Approx(p.coveredArea).epsilon(1e-3));
    if (closed) CHECK(std::count_if(edges.begin(), edges.end(), [](const auto& e) { return e.second != 0; }) == 0);
}

// Compares the picture with what a formula says about its spots; nothing: the border lies so close that either answer is right.
struct Verdict {
    std::size_t decisive = 0, wrong = 0, free = 0, covered = 0, border = 0;
};
Verdict compare(const std::vector<Spot>& spots, const std::function<std::optional<bool>(const Spot&)>& expected) {
    Verdict v;
    std::size_t told = 0;
    for (const Spot& s : spots) {
        const std::optional<bool> want = expected(s);
        if (!want) {
            ++v.border;
            continue;
        }
        ++v.decisive;
        ++(*want ? v.free : v.covered);
        if (*want == s.free) continue;
        ++v.wrong;
        if (told++ < 5) MESSAGE("wrong at " << s.at.X() << " " << s.at.Y() << " " << s.at.Z() << ", normal " << s.normal.X() << " " << s.normal.Y() << " " << s.normal.Z() << ", says " << s.free);
    }
    return v;
}

// true / false by the sign of a distance, nothing within `slack` of the border.
std::optional<bool> decided(double inside, double slack) {
    if (std::abs(inside) <= slack) return std::nullopt;
    return inside > 0.0;
}

// Rays against the exact faces of every body (curves and surfaces of the kernel, no triangles). On a curved face they start above the surface, so
// that the facets of the picture do not matter. A spot is decisive when the way is the same from it and from the places around it on the surface,
// as far away as the border may be off there: the tolerance seen along the direction is longer along a face that is tilted against it.
class ExactRays {
public:
    explicit ExactRays(const std::vector<TopoDS_Shape>& solids) {
        for (const TopoDS_Shape& s : solids) rays_.emplace_back().Load(s, Precision::Confusion());
    }
    std::optional<bool> freeAt(const Spot& s, const gp_XYZ& d, double tolerance) {
        const double facing = s.normal * d;
        if (facing < -0.03) return false;
        if (facing < 0.03 && std::abs(facing) > 1e-12) return std::nullopt;  // where a curved face turns away; exactly along the direction is a wall
        gp_XYZ u = s.normal ^ (std::abs(s.normal.Z()) < 0.9 ? gp_XYZ(0, 0, 1) : gp_XYZ(1, 0, 0));
        u /= u.Modulus();
        const double above = s.flat ? 1e-3 : 0.025, reach = 2e-3 + 2.0 * (tolerance + above) / (facing > 0.03 ? facing : 1.0);
        const gp_XYZ v = s.normal ^ u, from = s.at + s.normal * above;
        const bool free = open(from, d);
        // Between two shadows there can be a strip or a corner of light narrower than the reach. So before the picture is called wrong the places
        // around the spot are many, near and far; where it agrees four of them only tell how close the border is.
        const bool agrees = free == s.free;
        for (const double part : {1.0, 0.4, 0.1})
            for (int i = 0; i < 12 && (!agrees || part == 1.0); i += agrees ? 3 : 1) {
                const double angle = i * kPi / 6.0;
                const gp_XYZ beside = (u * std::cos(angle) + v * std::sin(angle)) * (part * reach);
                if (open(onSurface(from + beside, s.normal, above, reach), d) != free) return std::nullopt;
            }
        return free;
    }

private:
    // A place beside a spot of a curved face is in the air or inside the material; this brings it back to the same height over the surface.
    gp_XYZ onSurface(const gp_XYZ& at, const gp_XYZ& normal, double above, double reach) {
        double nearest = 0.5 * reach;
        bool found = false;
        for (IntCurvesFace_ShapeIntersector& ray : rays_) {
            ray.Perform(gp_Lin(gp_Pnt(at), gp_Dir(normal)), -nearest - above, nearest - above);
            for (int i = 1; ray.IsDone() && i <= ray.NbPnt(); ++i) {
                const double away = ray.WParameter(i) + above;
                if (std::abs(away) > std::abs(nearest)) continue;
                nearest = away;
                found = true;
            }
            if (found) return at + normal * nearest;
        }
        return at;
    }
    bool open(const gp_XYZ& from, const gp_XYZ& d) {
        for (IntCurvesFace_ShapeIntersector& ray : rays_) {
            ray.Perform(gp_Lin(gp_Pnt(from), gp_Dir(d)), 0.0, 1e6);
            if (ray.IsDone() && ray.NbPnt() > 0) return false;
        }
        return true;
    }
    std::deque<IntCurvesFace_ShapeIntersector> rays_;
};

// The area of the convex hull of points in a plane.
double hullArea(std::vector<std::array<double, 2>> p) {
    std::sort(p.begin(), p.end());
    std::vector<std::array<double, 2>> hull;
    for (int pass = 0; pass < 2; ++pass) {
        const std::size_t start = hull.size();
        for (const auto& q : p) {
            while (hull.size() >= start + 2) {
                const auto &a = hull[hull.size() - 2], &b = hull.back();
                if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
                hull.pop_back();
            }
            hull.push_back(q);
        }
        hull.pop_back();
        std::reverse(p.begin(), p.end());
    }
    double area = 0.0;
    for (std::size_t i = 0; i < hull.size(); ++i) {
        const auto &a = hull[i], &b = hull[(i + 1) % hull.size()];
        area += 0.5 * (a[0] * b[1] - a[1] * b[0]);
    }
    return area;
}

} // namespace

TEST_CASE("accessibility: the shadow of a box in the middle of a plate, from a tall box down to one smaller than a hair") {
    // The plate is one flat face whose triangles have their corners at its corners; the box covers none of them.
    for (const double size : {20.0, 1.0, 0.05}) {
        for (const double x0 : {0.0, 1000.0, 100000.0}) {
            CAPTURE(size);
            CAPTURE(x0);
            Scene scene;
            scene.add("plate", box(x0, 0, 0, x0 + 100, 80, 10));
            const double bx = x0 + 37.3, by = 41.7;
            scene.add("block", box(bx, by, 25, bx + size, by + size, 30));
            const Picture p(inspect::accessibility(command("plate", kUp), scene.context()));
            // The points are sent relative to an origin near the plate (localOriginFreeMm), so even at 100 m they keep single precision of
            // the plate's own size: no piece is pressed flat and the border stays as sharp as near the model origin.
            checkMesh(p);
            const double step = 2.0 * 100.0 * 6e-8;
            CHECK(p.tolerance < 1e-3 + 2.0 * step);
            CHECK(p.coveredArea == doctest::Approx(100.0 * 80.0 + size * size).epsilon(1e-6));
            const double covered = p.area([](const gp_XYZ&, const gp_XYZ& n) { return n.Z() > 0.5; }, false) - p.area([](const gp_XYZ&, const gp_XYZ& n) { return n.Z() > 0.5; }, true);
            CHECK(std::abs(covered - size * size) <= 4.0 * size * (p.tolerance + step) + 1e-6);
            const Verdict v = compare(p.spots(20000), [&](const Spot& s) -> std::optional<bool> {
                if (s.normal.Z() < -0.5) return false;
                if (s.normal.Z() < 0.5) return true;
                const double inside = std::min({s.at.X() - bx, bx + size - s.at.X(), s.at.Y() - by, by + size - s.at.Y()});
                return decided(-inside, p.tolerance + step);
            });
            CHECK(v.wrong == 0);
            CHECK(v.decisive > 10000);
        }
    }
}

TEST_CASE("accessibility: a ball over a plate throws a round shadow") {
    constexpr double kR = 12.0;
    Scene scene;
    scene.add("plate", box(-50, -50, 0, 50, 50, 10));
    scene.add("ball", BRepPrimAPI_MakeSphere(gp_Pnt(3, -4, 40), kR).Shape());
    for (const gp_XYZ& d : {kUp, unit(0.4, -0.2, 1.0)}) {
        CAPTURE(d.X());
        const Picture p(inspect::accessibility(command("plate", d), scene.context()));
        checkMesh(p);
        // Seen along the direction the shadow is a circle around the line through the middle of the ball.
        const auto fromAxis = [&](const gp_XYZ& at) { return ((at - gp_XYZ(3, -4, 40)) ^ d).Modulus(); };
        CHECK(p.tolerance < 0.06);
        const Verdict v = compare(p.spots(40000), [&](const Spot& s) -> std::optional<bool> {
            const double facing = s.normal * d;
            if (facing < -1e-6) return false;
            return s.normal.Z() > 0.5 ? decided(fromAxis(s.at) - kR, p.tolerance) : std::optional<bool>(true);
        });
        CHECK(v.wrong == 0);
        CHECK(v.covered > 1000);
        const auto top = [](const gp_XYZ&, const gp_XYZ& n) { return n.Z() > 0.5; };
        const double covered = p.area(top, false) - p.area(top, true), shadow = kPi * kR * kR / d.Z();
        CHECK(covered <= shadow * (1.0 + 1e-6));
        CHECK(covered >= shadow - 2.0 * kPi * kR * p.tolerance / d.Z());
    }
}

TEST_CASE("accessibility: the shadow of a box along a slanted direction") {
    Scene scene;
    scene.add("plate", box(-100, -100, -10, 100, 100, 0));
    scene.add("block", box(-5, -8, 20, 10, 7, 32));
    for (const gp_XYZ& d : {unit(0.5, 0.25, 1.0), unit(-1.0, 0.8, 1.0), unit(0.01, 0.0, 1.0)}) {
        CAPTURE(d.X());
        CAPTURE(d.Y());
        // Each corner of the box falls against the direction onto the plane z = 0; the shadow is the hull of the eight places.
        std::vector<std::array<double, 2>> corners;
        for (const double x : {-5.0, 10.0})
            for (const double y : {-8.0, 7.0})
                for (const double z : {20.0, 32.0}) corners.push_back({x - z * d.X() / d.Z(), y - z * d.Y() / d.Z()});
        const double shadow = hullArea(corners);
        const Picture p(inspect::accessibility(command("plate", d), scene.context()));
        checkMesh(p);
        const auto top = [](const gp_XYZ&, const gp_XYZ& n) { return n.Z() > 0.5; };
        CHECK(p.area(top, false) - p.area(top, true) == doctest::Approx(shadow).epsilon(1e-4));
        // A point is covered when its line passes through the box: the ranges in which it is between each pair of sides overlap.
        const Verdict v = compare(p.spots(30000), [&](const Spot& s) -> std::optional<bool> {
            if (s.normal * d < -1e-6) return false;
            if (s.normal.Z() < 0.5) return true;
            const auto through = [&](double grow) {
                double from = 0.0, to = 1e9;
                const std::array<double, 3> o{s.at.X(), s.at.Y(), s.at.Z()}, w{d.X(), d.Y(), d.Z()}, lo{-5, -8, 20}, hi{10, 7, 32};
                for (std::size_t a = 0; a < 3; ++a) {
                    if (w[a] == 0.0) {
                        if (o[a] < lo[a] - grow || o[a] > hi[a] + grow) return false;
                        continue;
                    }
                    const double t1 = (lo[a] - grow - o[a]) / w[a], t2 = (hi[a] + grow - o[a]) / w[a];
                    from = std::max(from, std::min(t1, t2));
                    to = std::min(to, std::max(t1, t2));
                }
                return from < to;
            };
            const bool larger = through(2.0 * p.tolerance), smaller = through(-2.0 * p.tolerance);
            if (larger != smaller) return std::nullopt;
            return !larger;
        });
        CHECK(v.wrong == 0);
        CHECK(v.covered > 100);
    }
}

TEST_CASE("accessibility: an overhang covers the floor up to its edge, and the edge may be slanted") {
    // A plate, a wall on its left and a roof over a part of it, the front edge of the roof running at an angle.
    Scene scene;
    scene.add("b1", cutOf(fused(fused(box(-40, -30, 0, 40, 30, 10), box(-40, -30, 10, -30, 30, 40)), box(-40, -30, 40, 12, 30, 48)),
                          {[] {
                              gp_Trsf turn;
                              turn.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 0.3);
                              return TopoDS_Shape(box(0, -100, 39, 100, 100, 49).Moved(TopLoc_Location(turn)));
                          }()}));
    const Picture p(inspect::accessibility(command("b1", kUp), scene.context()));
    checkMesh(p);
    CHECK(p.tolerance < 1e-3);
    const Verdict v = compare(p.spots(40000), [&](const Spot& s) -> std::optional<bool> {
        if (s.normal.Z() < -0.5) return false;
        // Under the roof: left of its front edge, the line through the origin turned by 0.3 from the y axis, and right of the wall.
        const double beyond = s.at.X() * std::cos(0.3) + s.at.Y() * std::sin(0.3);
        if (s.normal.Z() > 0.5 && s.at.Z() < 20) return decided(beyond, 2.0 * p.tolerance);
        // The walls between floor and roof stand under it as well: the inner one, and the sides of the roof and of the outer walls do not.
        if (s.normal.X() > 0.99 && std::abs(s.at.X() + 30.0) < 1e-3) return false;
        return true;
    });
    CHECK(v.wrong == 0);
    CHECK(v.free > 1000);
    CHECK(v.covered > 1000);
}

TEST_CASE("accessibility: an undercut is covered from above and free from the side it opens to") {
    Scene scene;
    // A block 30 x 20 x 20 with a slot across its +x side: height 6 (z 7 to 13), depth 10 (x 20 to 30), open at both ends in y.
    scene.add("b1", cutOf(box(0, 0, 0, 30, 20, 20), {box(20, -1, 7, 31, 21, 13)}));
    const auto inSlot = [](const gp_XYZ& at) { return at.X() > 19.99 && at.Z() > 6.99 && at.Z() < 13.01; };
    const auto isFloor = [&](const Spot& s) { return s.normal.Z() > 0.99 && inSlot(s.at); };
    const auto isCeiling = [&](const Spot& s) { return s.normal.Z() < -0.99 && inSlot(s.at); };
    const auto isBack = [&](const Spot& s) { return s.normal.X() > 0.99 && std::abs(s.at.X() - 20.0) < 1e-3; };
    const auto check = [&](const gp_XYZ& d, const std::function<bool(const Spot&)>& expected) {
        CAPTURE(d.X());
        CAPTURE(d.Y());
        CAPTURE(d.Z());
        const Picture p(inspect::accessibility(command("b1", d), scene.context()));
        checkMesh(p);
        const Verdict v = compare(p.spots(5000), [&](const Spot& s) -> std::optional<bool> { return s.normal * d < -1e-6 ? false : expected(s); });
        CHECK(v.wrong == 0);
        CHECK(v.free > 100);
        CHECK(v.covered > 100);
    };
    check(kUp, [&](const Spot& s) { return !isFloor(s) && !isBack(s); });   // the lip covers the floor and the back wall
    check(kRight, [&](const Spot&) { return true; });                       // open to +x; floor and ceiling run along it
    check(gp_XYZ(0, 1, 0), [&](const Spot&) { return true; });              // open at the end
    check(kRight * -1.0, [&](const Spot& s) { return !isFloor(s) && !isCeiling(s); });  // the back wall of the slot stands in the way
}

TEST_CASE("accessibility: a hole seen at a slant is free down to where its own wall covers it") {
    // A block 40 x 40 x 20 with a hole of radius 5 right through it. A point of the wall sees out when its line crosses the hole and leaves through
    // the opening before it meets the wall on the other side.
    constexpr double kR = 5.0, kDepth = 20.0;
    Scene scene;
    scene.add("b1", cutOf(box(0, 0, 0, 40, 40, kDepth), {rod(20, 20, -1, kDepth + 1, kR)}));
    for (const gp_XYZ& d : {unit(0.3, 0.1, 1.0), unit(-0.2, 0.45, 1.0), unit(0.0, -0.15, 1.0)}) {
        CAPTURE(d.X());
        CAPTURE(d.Y());
        const Picture p(inspect::accessibility(command("b1", d), scene.context()));
        checkMesh(p);
        CHECK(p.tolerance < 0.03);
        const double across = std::hypot(d.X(), d.Y()) / d.Z();  // how far the line moves sideways for each mm it rises
        std::size_t wall = 0;
        const Verdict v = compare(p.spots(60000), [&](const Spot& s) -> std::optional<bool> {
            const double ax = s.at.X() - 20.0, ay = s.at.Y() - 20.0;
            if (std::abs(s.normal.Z()) > 0.5 || std::hypot(ax, ay) > kR + 0.5) return s.normal * d > -1e-6;
            ++wall;
            // Where the line leaves the block, seen from the middle of the hole, has to be inside the circle.
            const double up = (kDepth - s.at.Z()) / d.Z(), ox = ax + up * d.X(), oy = ay + up * d.Y();
            const double facing = -(ax * d.X() + ay * d.Y()) / (kR * std::hypot(d.X(), d.Y()));
            // At the two sides of the hole the line grazes the wall, and what the facets are off is seen magnified.
            if (std::abs(facing) < 0.12) return std::nullopt;
            if (facing < 0.0) return false;
            return decided(kR - std::hypot(ox, oy), 2.0 * p.tolerance);
        });
        CAPTURE(across);
        CHECK(wall > 1000);
        CHECK(v.wrong == 0);
        CHECK(v.border < v.decisive / 8);
    }
}

TEST_CASE("accessibility: round bodies are covered exactly where they turn away") {
    // A convex body can only be covered by itself where it turns away: half of a ball, half of a rod. The border runs through the triangles.
    constexpr double kR = 10.0;
    for (const gp_XYZ& d : {kUp, unit(0.3, -0.5, 0.8), unit(-0.7, 0.2, 0.1), unit(0.01, 0.02, 1.0)}) {
        CAPTURE(d.X());
        Scene scene;
        scene.add("ball", BRepPrimAPI_MakeSphere(gp_Pnt(7, 0, 0), kR).Shape());
        scene.add("rod", BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 100, 0), gp_Dir(1, 0, 0)), 6.0, 50.0).Shape());
        scene.add("ring", BRepPrimAPI_MakeTorus(gp_Ax2(gp_Pnt(0, 0, 100), gp_Dir(0, 0, 1)), 20.0, 5.0).Shape());
        protocol::AnalysisAccessibilityCommand c = command("ball", d);
        c.obstacles = std::vector<std::string>{};
        const Picture ball(inspect::accessibility(c, scene.context()));
        checkMesh(ball);
        Verdict v = compare(ball.spots(30000), [&](const Spot& s) { return decided((s.at - gp_XYZ(7, 0, 0)) * d, 0.03); });
        CHECK(v.wrong == 0);
        CHECK(ball.freeArea == doctest::Approx(2.0 * kPi * kR * kR).epsilon(3e-3));
        CHECK(ball.coveredArea == doctest::Approx(2.0 * kPi * kR * kR).epsilon(3e-3));
        c.body = "rod";
        const Picture rodSeen(inspect::accessibility(c, scene.context()));
        checkMesh(rodSeen);
        v = compare(rodSeen.spots(30000), [&](const Spot& s) -> std::optional<bool> {
            if (std::abs(s.normal.X()) > 0.5) return s.normal.X() * d.X() > -1e-6;
            return decided(s.at.Z() * d.Z() + (s.at.Y() - 100.0) * d.Y(), 0.03 * std::hypot(d.Y(), d.Z()));
        });
        CHECK(v.wrong == 0);
        // A ring seen from above covers nothing but its own underside; from the slant the far side of the tube covers the hole. Exact rays.
        c.body = "ring";
        const Picture ring(inspect::accessibility(c, scene.context()));
        checkMesh(ring);
        if (d.Z() == 1.0) CHECK(ring.freeArea == doctest::Approx(ring.coveredArea).epsilon(1e-3));
        ExactRays rays({scene.shape("ring").shape});
        v = compare(ring.spots(2000), [&](const Spot& s) { return rays.freeAt(s, d, ring.tolerance); });
        CHECK(v.wrong == 0);
        CHECK(v.decisive > 1200);
    }
}

TEST_CASE("accessibility: a tilted and a curved face under a box") {
    // A rod along x and a wedge-like tilted box, both under the same block, seen along a slant: compared with exact rays.
    Scene scene;
    scene.add("rod", BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(-40, 0, 0), gp_Dir(1, 0, 0)), 15.0, 80.0).Shape());
    gp_Trsf tilt;
    tilt.SetRotation(gp_Ax1(gp_Pnt(0, 60, 0), gp_Dir(1, 0.3, 0)), 0.6);
    scene.add("tilted", box(-40, 40, -5, 40, 80, 5).Moved(TopLoc_Location(tilt)));
    scene.add("block", box(-7, -100, 60, 9, 100, 70));
    for (const char* id : {"rod", "tilted"})
        for (const gp_XYZ& d : {kUp, unit(0.35, 0.2, 1.0)}) {
            CAPTURE(id);
            CAPTURE(d.X());
            const Picture p(inspect::accessibility(command(id, d), scene.context()));
            checkMesh(p);
            ExactRays rays({scene.shape("rod").shape, scene.shape("tilted").shape, scene.shape("block").shape});
            Verdict v = compare(p.spots(4000), [&](const Spot& s) { return rays.freeAt(s, d, p.tolerance); });
            CHECK(v.wrong == 0);
            CHECK(v.decisive > 3000);
            CHECK(v.covered > 500);
            if (d.Z() < 1.0) continue;
            // From straight above the borders are the two lines x = -7 and x = 9, on every face that looks up.
            v = compare(p.spots(40000), [&](const Spot& s) -> std::optional<bool> {
                if (s.normal.Z() < 0.05) return std::nullopt;
                return decided(-std::min(s.at.X() + 7.0, 9.0 - s.at.X()), 1e-3);
            });
            CHECK(v.wrong == 0);
            CHECK(v.free > 1000);
            CHECK(v.covered > 1000);
        }
}

TEST_CASE("accessibility: a plate with 400 holes seen from above, from below, from the side and at a slant") {
    constexpr double kSize = 400.0, kThick = 10.0, kR = 4.0;
    Scene scene;
    scene.add("b1", holedPlate(20, 20, 20.0, kR, kThick));
    const auto context = scene.context();
    const double sheet = kSize * kSize - 400.0 * kPi * kR * kR, walls = 400.0 * 2.0 * kPi * kR * kThick, outer = 4.0 * kSize * kThick;
    const auto look = [&](const gp_XYZ& d) {
        const auto t0 = std::chrono::steady_clock::now();
        const Answer a = inspect::accessibility(command("b1", d), context);
        MESSAGE("seen along " << d.X() << " " << d.Y() << " " << d.Z() << ": " << msSince(t0) << " ms, " << a.message.mesh.triangleCount << " triangles, " << a.payload.size() / 1024 << " KiB");
        CHECK(a.message.body == "b1");
        CHECK(a.message.meshKey == "key-b1");
        CHECK(a.message.revision == 7);
        CHECK(a.message.obstacles.empty());
        const Picture p(a);
        checkMesh(p);
        CHECK(p.freeArea + p.coveredArea == doctest::Approx(2.0 * sheet + walls + outer).epsilon(1e-3));
        return p;
    };
    const auto isHole = [](const Spot& s) { return std::hypot(std::remainder(s.at.X() - 10.0, 20.0), std::remainder(s.at.Y() - 10.0, 20.0)) < kR + 0.1; };
    // From above and from below: the face that looks there and every wall, in the holes too, is free; the other face is covered.
    for (const gp_XYZ& d : {kUp, kDown}) {
        const Picture p = look(d);
        CHECK(p.freeArea == doctest::Approx(sheet + walls + outer).epsilon(1e-3));
        CHECK(compare(p.spots(50000), [&](const Spot& s) -> std::optional<bool> { return s.normal * d > -0.5; }).wrong == 0);
    }
    // From the side: top and underside run along it and are free, the holes are closed by their own far wall, and of the outer walls only the
    // one turned away is covered.
    const Picture side = look(kRight);
    Verdict v = compare(side.spots(50000), [&](const Spot& s) -> std::optional<bool> {
        if (std::abs(s.normal.Z()) > 0.5) return true;
        if (isHole(s)) return std::abs(s.normal.X()) < 0.05 ? std::nullopt : std::optional<bool>(false);
        return s.normal.X() > -0.5;
    });
    CHECK(v.wrong == 0);
    look(unit(1.0, 0.3, 0.0));
    // At a slant: the opening has to lie on the line, as for a single hole.
    const gp_XYZ d = unit(0.3, 0.1, 1.0);
    const Picture slant = look(d);
    v = compare(slant.spots(100000), [&](const Spot& s) -> std::optional<bool> {
        if (std::abs(s.normal.Z()) > 0.5 || !isHole(s)) return s.normal * d > -1e-6;
        const double ax = std::remainder(s.at.X() - 10.0, 20.0), ay = std::remainder(s.at.Y() - 10.0, 20.0), up = (kThick - s.at.Z()) / d.Z();
        const double facing = -(ax * d.X() + ay * d.Y()) / (kR * std::hypot(d.X(), d.Y()));
        if (std::abs(facing) < 0.12) return std::nullopt;
        if (facing < 0.0) return false;
        return decided(kR - std::hypot(ax + up * d.X(), ay + up * d.Y()), 2.0 * slant.tolerance);
    });
    CHECK(v.wrong == 0);
    CHECK(v.free > 10000);
}

TEST_CASE("accessibility: a plate under a plate with 400 holes: light falls through every hole") {
    Scene scene;
    scene.add("floor", box(-10, -10, -10, 410, 410, 0));
    scene.add("sieve", holedPlate(20, 20, 20.0, 4.0, 10.0, 50.0));
    const auto t0 = std::chrono::steady_clock::now();
    const Answer a = inspect::accessibility(command("floor", kUp), scene.context());
    MESSAGE("a floor under 400 holes: " << msSince(t0) << " ms, " << a.message.mesh.triangleCount << " triangles");
    const Picture p(a);
    checkMesh(p);
    const auto top = [](const gp_XYZ&, const gp_XYZ& n) { return n.Z() > 0.5; };
    CHECK(p.area(top, true) == doctest::Approx(420.0 * 420.0 - 400.0 * 400.0 + 400.0 * kPi * 16.0).epsilon(2e-2));
    const Verdict v = compare(p.spots(60000), [&](const Spot& s) -> std::optional<bool> {
        if (s.normal.Z() < -0.5) return false;
        if (s.normal.Z() < 0.5) return true;
        const double inPlate = std::min({s.at.X(), s.at.Y(), 400.0 - s.at.X(), 400.0 - s.at.Y()});
        const double inHole = 4.0 - std::hypot(std::remainder(s.at.X() - 10.0, 20.0), std::remainder(s.at.Y() - 10.0, 20.0));
        return decided(inPlate < 0.0 ? -inPlate : std::max(-inPlate, inHole), p.tolerance);
    });
    CHECK(v.wrong == 0);
    CHECK(v.free > 10000);
    CHECK(v.covered > 10000);
}

TEST_CASE("accessibility: parts of several kinds together against rays on the exact surfaces") {
    Scene scene;
    scene.add("b1", cutOf(holedPlate(3, 3, 20.0, 4.0, 10.0), {BRepPrimAPI_MakeSphere(gp_Pnt(20, 20, 12), 6.0).Shape(), box(40, -1, 3, 61, 25, 6)}));
    scene.add("lid", cutOf(box(5, -5, 18, 40, 70, 22), {rod(20, 30, 17, 23, 7.0)}));
    scene.add("ball", BRepPrimAPI_MakeSphere(gp_Pnt(50, 45, 25), 5.0).Shape());
    ExactRays rays({scene.shape("b1").shape, scene.shape("lid").shape, scene.shape("ball").shape});
    for (const gp_XYZ& d : {kUp, unit(0.3, 0.1, 1.0), unit(-1.0, 0.4, 0.2), kDown, unit(1.0, 1.0, 1.0), unit(0.05, -0.9, 0.3)}) {
        CAPTURE(d.X());
        CAPTURE(d.Y());
        CAPTURE(d.Z());
        const Picture p(inspect::accessibility(command("b1", d), scene.context()));
        checkMesh(p);
        const Verdict v = compare(p.spots(4000), [&](const Spot& s) { return rays.freeAt(s, d, p.tolerance); });
        CHECK(v.wrong == 0);
        CHECK(v.decisive > 2000);
        CHECK(v.free > 100);
        CHECK(v.covered > 100);
    }
}

TEST_CASE("accessibility: a body that stands in another one covers what is inside it") {
    Scene scene;
    scene.add("plate", box(-50, -50, 0, 50, 50, 10));
    // The ball is sunk into the plate to just below its middle: the plate is covered as far as the ball reaches over it.
    scene.add("low", BRepPrimAPI_MakeSphere(gp_Pnt(-20, 0, 4), 12.0).Shape());   // middle below the top face: the cut circle counts
    scene.add("high", BRepPrimAPI_MakeSphere(gp_Pnt(20, 0, 15), 12.0).Shape());  // middle above it: the full width of the ball counts
    scene.add("foot", box(-10, 25, 10, 10, 35, 30));                             // stands on the plate
    scene.add("flush", box(-10, -35, 2, 10, -25, 10));                           // sunk in, its top in the same plane
    const Picture p(inspect::accessibility(command("plate", kUp), scene.context()));
    checkMesh(p);
    const double cutCircle = std::sqrt(12.0 * 12.0 - 6.0 * 6.0);
    const Verdict v = compare(p.spots(60000), [&](const Spot& s) -> std::optional<bool> {
        if (s.normal.Z() < -0.5) return false;
        if (s.normal.Z() < 0.5) return true;
        const double low = cutCircle - std::hypot(s.at.X() + 20.0, s.at.Y()), high = 12.0 - std::hypot(s.at.X() - 20.0, s.at.Y());
        const double foot = std::min({s.at.X() + 10.0, 10.0 - s.at.X(), s.at.Y() - 25.0, 35.0 - s.at.Y()});
        // Where the ball passes through the plate at a slant, the facets are off by more across the direction.
        return decided(-std::max({low, high, foot}), 2.0 * p.tolerance);
    });
    CHECK(v.wrong == 0);
    CHECK(v.covered > 3000);
}

TEST_CASE("accessibility: walls along the direction: holes in line and a pin in a hole have no stripes") {
    // Two plates with holes on one axis whose facets stand at other angles, joined by a wall, so they are one body.
    Scene scene;
    TopoDS_Shape both = fused(fused(box(0, 0, 0, 40, 40, 10), box(0, 0, 30, 40, 40, 40)), box(0, 0, 10, 5, 40, 30));
    both = cutOf(both, {rod(22, 20, -1, 11, 6.0, 0.0), rod(22, 20, 29, 41, 6.0, 0.07)});
    scene.add("b1", both);
    const auto isBore = [](const Spot& s) { return std::abs(s.normal.Z()) < 0.1 && std::hypot(s.at.X() - 22.0, s.at.Y() - 20.0) < 6.1; };
    for (const gp_XYZ& d : {kUp, kDown}) {
        const Picture p(inspect::accessibility(command("b1", d), scene.context()));
        checkMesh(p);
        std::size_t bore = 0, boreFree = 0;
        for (const Spot& s : p.spots(50000)) {
            if (!isBore(s)) continue;
            ++bore;
            boreFree += s.free;
        }
        CHECK(bore > 1000);
        CHECK(boreFree == bore);
    }
    // A pin that fills the upper hole: both holes are closed from above, the lower one stays open from below.
    scene.add("pin", rod(22, 20, 30, 45, 6.0, 0.11));
    const Picture above(inspect::accessibility(command("b1", kUp), scene.context()));
    checkMesh(above);
    std::size_t open = 0, bore = 0;
    for (const Spot& s : above.spots(50000)) {
        if (!isBore(s)) continue;
        ++bore;
        open += s.free;
    }
    CHECK(bore > 1000);
    CHECK(open == 0);
    const Picture below(inspect::accessibility(command("b1", kDown), scene.context()));
    Verdict v = compare(below.spots(50000), [&](const Spot& s) -> std::optional<bool> {
        if (!isBore(s)) return std::nullopt;
        return s.at.Z() < 20.0;
    });
    CHECK(v.wrong == 0);
    // A pin with 0.2 mm of air around it leaves the walls open: the line runs through the gap.
    Scene loose;
    loose.add("b1", both);
    loose.add("pin", rod(22, 20, 30, 45, 5.8, 0.11));
    const Picture gap(inspect::accessibility(command("b1", kUp), loose.context()));
    v = compare(gap.spots(50000), [&](const Spot& s) -> std::optional<bool> {
        if (!isBore(s)) return std::nullopt;
        return true;
    });
    CHECK(v.wrong == 0);
    CHECK(v.free > 1000);
}

TEST_CASE("accessibility: the floor of a small pit is free from above, also 100 m away from the origin") {
    for (const double x : {0.0, 1000.0, 100000.0}) {
        CAPTURE(x);
        Scene scene;
        scene.add("b1", cutOf(box(x, 0, 0, x + 10, 10, 5), {box(x + 5, 5, 3, x + 5.3, 5.3, 10)}));
        const Picture p(inspect::accessibility(command("b1", kUp), scene.context()));
        checkMesh(p);
        CHECK(p.coveredArea == doctest::Approx(100.0).epsilon(1e-6));
        // Top with the floor of the pit, the outer walls and the walls of the pit.
        CHECK(p.freeArea == doctest::Approx(100.0 + 4.0 * 50.0 + 4.0 * 0.3 * 2.0).epsilon(1e-6));
    }
}

TEST_CASE("accessibility: a body inside another is covered from every side; without the other it is free") {
    for (const bool hollow : {false, true}) {
        CAPTURE(hollow);
        Scene scene;
        scene.add("outer", hollow ? cutOf(box(0, 0, 0, 40, 40, 40), {box(10, 10, 10, 30, 30, 30)}) : box(0, 0, 0, 40, 40, 40));
        scene.add("inner", box(18, 18, 18, 22, 22, 22));
        const auto context = scene.context();
        for (const gp_XYZ& d : {gp_XYZ(1, 0, 0), gp_XYZ(-1, 0, 0), gp_XYZ(0, 1, 0), gp_XYZ(0, -1, 0), gp_XYZ(0, 0, 1), gp_XYZ(0, 0, -1), gp_XYZ(1, 2, 3)}) {
            CAPTURE(d.X());
            const Answer a = inspect::accessibility(command("inner", d), context);
            CHECK(a.message.freeArea == 0.0);
            CHECK(a.message.coveredArea == doctest::Approx(96.0));
            // Nothing had to be cut: the triangles of the box, two for each side.
            CHECK(a.message.mesh.triangleCount == 12);
            CHECK(a.message.mesh.vertexCount == 24);
            REQUIRE(a.message.obstacles.size() == 1);
            CHECK(a.message.obstacles[0].body == "outer");
            CHECK(a.message.obstacles[0].meshKey == "key-outer");
        }
        // Told that nothing covers it, the body sees only itself: from +z the underside is turned away, the rest is free.
        protocol::AnalysisAccessibilityCommand alone = command("inner", kUp);
        alone.obstacles = std::vector<std::string>{};
        const Answer a = inspect::accessibility(alone, context);
        CHECK(a.message.obstacles.empty());
        CHECK(a.message.freeArea == doctest::Approx(80.0));
        CHECK(a.message.coveredArea == doctest::Approx(16.0));
        // The body itself in the list, twice, changes nothing; the answer names the others only.
        alone.obstacles = std::vector<std::string>{"inner", "outer", "outer"};
        const Answer listed = inspect::accessibility(alone, context);
        CHECK(listed.message.freeArea == 0.0);
        CHECK(listed.message.obstacles.size() == 1);
    }
}

TEST_CASE("accessibility: a body made of triangles covers like any other, open or turned inside out") {
    Scene scene;
    scene.add("cube", box(0, 0, 0, 10, 10, 10));
    // A roof of two triangles over a part of the cube, in both windings, and a closed box of triangles facing inwards.
    auto roof = std::make_shared<mesh::TriangleMesh>();
    roof->points = {{2, 3, 20}, {15, 3, 20}, {15, 8, 20}, {2, 8, 20}};
    roof->triangles = {{0, 1, 2}, {0, 3, 2}};
    scene.addMesh("roof", roof);
    const auto context = scene.context();
    const Picture p(inspect::accessibility(command("cube", kUp), context));
    checkMesh(p);
    CHECK(p.coveredArea == doctest::Approx(100.0 + 8.0 * 5.0 + 5.0 * 10.0).epsilon(1e-4));  // underside, shadow on the top, and on the side below the roof
    CHECK(inspect::accessibility(command("cube", kDown), context).message.freeArea == doctest::Approx(500.0));
    Scene inverted;
    inverted.add("cube", box(0, 0, 0, 10, 10, 10));
    auto block = std::make_shared<mesh::TriangleMesh>();
    block->points = {{2, 3, 20}, {6, 3, 20}, {6, 8, 20}, {2, 8, 20}, {2, 3, 25}, {6, 3, 25}, {6, 8, 25}, {2, 8, 25}};
    block->triangles = {{0, 1, 2}, {0, 2, 3}, {4, 6, 5}, {4, 7, 6}, {0, 5, 1}, {0, 4, 5}, {1, 6, 2}, {1, 5, 6}, {2, 7, 3}, {2, 6, 7}, {3, 4, 0}, {3, 7, 4}};
    block->closed = true;
    inverted.addMesh("block", block);
    CHECK(inspect::accessibility(command("cube", kUp), inverted.context()).message.coveredArea == doctest::Approx(100.0 + 20.0).epsilon(1e-4));
    // The roof is no body to colour.
    try {
        inspect::accessibility(command("roof", kUp), context);
        FAIL("a mesh body must be refused as the target");
    } catch (const EngineError& e) {
        CHECK(std::string(e.code()) == protocol::err::kUnsuitableBody);
    }
}

TEST_CASE("accessibility: a large mesh with a rough surface covers in good time and within bounds") {
    Scene scene;
    scene.add("plate", box(-60, -60, -10, 140, 140, 0));
    scene.addMesh("hills", roughSheet(400, 7));
    for (const gp_XYZ& d : {kUp, unit(1.0, 0.2, 0.9)}) {
        const auto t0 = std::chrono::steady_clock::now();
        const Answer a = inspect::accessibility(command("plate", d), scene.context());
        MESSAGE("320000 rough triangles over a plate, seen along " << d.X() << " " << d.Y() << " " << d.Z() << ": " << msSince(t0) << " ms, " << a.message.mesh.triangleCount << " triangles");
        const Picture p(a);
        checkMesh(p);
        if (d.Z() < 1.0) continue;
        CHECK(p.coveredArea == doctest::Approx(200.0 * 200.0 + 80.0 * 80.0).epsilon(1e-2));
        const Verdict v = compare(p.spots(20000), [&](const Spot& s) -> std::optional<bool> {
            if (s.normal.Z() < 0.5) return s.normal.Z() > -0.5;
            return decided(-std::min({s.at.X(), s.at.Y(), 80.0 - s.at.X(), 80.0 - s.at.Y()}), 0.2);
        });
        CHECK(v.wrong == 0);
    }
}

TEST_CASE("accessibility: the pieces of a face do not overlap where two corners of a piece lie next to a cut") {
    // Sheets and directions with such places; one point more on both sides of a cut left three or four edges without a partner in each of them.
    struct Run {
        int side;
        unsigned seed;
        gp_XYZ direction;
    };
    const auto own = [](unsigned seed, int side) {
        // The direction follows the numbers of the sheet.
        std::mt19937 random(seed);
        random.discard(static_cast<unsigned long long>(3 * (side + 1) * (side + 1)));
        const double x = pick(random, -1, 1), y = pick(random, -1, 1), z = pick(random, 0.4, 1);
        return unit(x, y, z);
    };
    for (const Run& run : {Run{100, 29, own(29, 100)}, Run{100, 37, kUp}, Run{100, 81, unit(1.0, 0.2, 0.9)}, Run{100, 103, kUp}, Run{100, 147, unit(1.0, 0.2, 0.9)},
                           Run{400, 8, own(8, 400)}, Run{400, 16, kUp}}) {
        CAPTURE(run.side);
        CAPTURE(run.seed);
        Scene scene;
        scene.add("plate", box(-60, -60, -10, 140, 140, 0));
        scene.addMesh("hills", roughSheet(run.side, run.seed));
        const Picture p(inspect::accessibility(command("plate", run.direction), scene.context()));
        checkMesh(p);
        // The pieces are the faces again, to the last sliver.
        CHECK(std::abs(p.freeArea + p.coveredArea - 88000.0) < 1e-7);
    }
}

TEST_CASE("accessibility: a face without triangles is a named failure, not a hole in the picture") {
    for (const std::string faulty : {"plate", "roof"}) {
        CAPTURE(faulty);
        Scene scene;
        scene.add("plate", box(0, 0, 0, 20, 20, 5));
        scene.add("roof", box(5, 5, 20, 15, 15, 22));
        // A face more the mesher gives up on: its surface has no points.
        model::BodyShape& shape = scene.shape(faulty);
        const TopoDS_Face face = faultyFace(20.0, [](double, double) -> gp_Pnt { throw Standard_Failure("no point"); });
        BRep_Builder builder;
        TopoDS_Compound all;
        builder.MakeCompound(all);
        builder.Add(all, shape.shape);
        builder.Add(all, face);
        shape.shape = all;
        shape.faces.push_back({"broken", face});
        try {
            inspect::accessibility(command("plate", kUp), scene.context());
            FAIL("no failure");
        } catch (const EngineError& e) {
            CHECK(std::string(e.code()) == protocol::err::kInternal);
            CHECK(std::string(e.what()).find(" of body " + faulty + " into triangles") != std::string::npos);
        }
    }
}

TEST_CASE("accessibility: when a picture needs too many cuts it is made coarser and says so") {
    // A comb of 60 teeth over a plate, seen with a limit far below what its shadow needs.
    inspect::SightMesh plate;
    plate.points = {gp_XYZ(0, 0, 0), gp_XYZ(60, 0, 0), gp_XYZ(60, 20, 0), gp_XYZ(0, 20, 0)};
    plate.vertexPoint = {0, 1, 2, 3};
    plate.vertexNormal.assign(4, kUp);
    plate.triangles = {{0, 1, 2}, {0, 2, 3}};
    plate.triangleFace = {0, 0};
    inspect::Obstacle comb;
    comb.solid = false;
    for (std::uint32_t i = 0; i < 60; ++i) {
        const double x = i + 0.3;
        for (const gp_XYZ& p : {gp_XYZ(x, 5, 9), gp_XYZ(x + 0.4, 5, 9), gp_XYZ(x + 0.4, 15, 9), gp_XYZ(x, 15, 9)}) comb.points.push_back(p);
        comb.triangles.push_back({4 * i, 4 * i + 1, 4 * i + 2});
        comb.triangles.push_back({4 * i, 4 * i + 2, 4 * i + 3});
    }
    inspect::SightSettings settings;
    settings.direction = kUp;
    settings.askedFaces = {1};
    const inspect::SightAnswer exact = inspect::lookAlong(plate, {comb}, settings, {}, "test");
    CHECK(exact.coveredArea == doctest::Approx(60.0 * 0.4 * 10.0).epsilon(1e-3));
    CHECK(exact.tolerance < 1e-3);
    settings.maxCuts = 40;
    const inspect::SightAnswer coarse = inspect::lookAlong(plate, {comb}, settings, {}, "test");
    CHECK(coarse.cuts <= 40);
    CHECK(coarse.tolerance > exact.tolerance);
    CHECK(coarse.freeArea + coarse.coveredArea == doctest::Approx(1200.0).epsilon(1e-6));
}

TEST_CASE("accessibility: only some faces: the answer has those faces and the others still cover") {
    Scene scene;
    scene.add("b1", cutOf(box(0, 0, 0, 30, 20, 20), {box(20, -1, 7, 31, 21, 13)}));
    // The floor of the slot is the only face of 10 x 20 whose middle stands at z = 7.
    std::string floorName;
    for (const model::Named& face : scene.shape("b1").faces) {
        protocol::AnalysisAccessibilityCommand one = command("b1", kUp);
        one.faces = std::vector<std::string>{face.name};
        const Picture p(inspect::accessibility(one, scene.context()));
        REQUIRE(p.triangles() > 0);
        if (std::abs(p.middle(0).Z() - 7.0) < 1e-3 && p.normalAt(0).Z() > 0.99) floorName = face.name;
    }
    REQUIRE_FALSE(floorName.empty());

    protocol::AnalysisAccessibilityCommand c = command("b1", kUp);
    c.faces = std::vector<std::string>{floorName, "face999"};
    const Answer a = inspect::accessibility(c, scene.context());
    CHECK(a.message.missingFaces == std::vector<std::string>{"face999"});
    // The face itself looks up, but the lip over it (a face that was not asked for) covers it.
    CHECK(a.message.freeArea == 0.0);
    CHECK(a.message.coveredArea == doctest::Approx(200.0));
    c.direction = protocol::Vec3{1, 0, 0};
    const Answer side = inspect::accessibility(c, scene.context());
    CHECK(side.message.freeArea == doctest::Approx(200.0));
    CHECK(side.message.coveredArea == 0.0);

    // Faces that find nothing: no triangles, no work.
    c.faces = std::vector<std::string>{"face999"};
    const Answer none = inspect::accessibility(c, scene.context());
    CHECK(none.message.mesh.vertexCount == 0);
    CHECK(none.message.mesh.free.byteLength == 0);
    CHECK(none.message.missingFaces.size() == 1);
}

TEST_CASE("accessibility: the command stops when it is cancelled, whatever it is doing") {
    // A new body each time, so the mesh of an earlier question does not shorten the way.
    const auto sceneOf = [] {
        auto scene = std::make_unique<Scene>();
        scene->add("b1", holedPlate(3, 3, 20.0, 4.0, 10.0));
        scene->add("lid", box(5, -5, 18, 40, 70, 22));
        return scene;
    };
    const protocol::AnalysisAccessibilityCommand c = command("b1", gp_XYZ(0.3, 0.1, 1));
    // First count how often the command asks, then stop it at several of those asks.
    std::int64_t asks = 0;
    const Answer whole = inspect::accessibility(c, sceneOf()->context([&] {
        ++asks;
        return false;
    }));
    REQUIRE(whole.message.mesh.vertexCount > 0);
    REQUIRE(asks > 4);
    for (const std::int64_t stopAt : {std::int64_t{1}, asks / 4, asks / 2, asks - 1, asks}) {
        CAPTURE(stopAt);
        const auto scene = sceneOf();
        std::int64_t seen = 0;
        try {
            inspect::accessibility(c, scene->context([&] { return ++seen >= stopAt; }));
            FAIL("the command went on after it was cancelled");
        } catch (const EngineError& e) {
            CHECK(std::string(e.code()) == protocol::err::kCancelled);
        }
        // What was stopped leaves nothing behind that a later question could take for complete.
        CHECK(inspect::accessibility(c, scene->context()).payload == whole.payload);
    }
}

TEST_CASE("accessibility: the second look at a body needs no new mesh, and a changed body gets one") {
    Scene scene;
    scene.add("b1", holedPlate(6, 6, 20.0, 4.0, 10.0));
    std::int64_t first = 0, second = 0;
    const Answer a = inspect::accessibility(command("b1", kUp), scene.context([&] { return ++first < 0; }));
    const Answer b = inspect::accessibility(command("b1", kUp), scene.context([&] { return ++second < 0; }));
    CHECK(a.payload == b.payload);
    CHECK(second < first);
    // The other accuracy is another mesh; the same id with another shape is another body.
    CHECK(inspect::accessibility(command("b1", kUp, "veryFine"), scene.context()).message.mesh.triangleCount > a.message.mesh.triangleCount);
    Scene changed;
    changed.add("b1", box(0, 0, 0, 10, 10, 10));
    CHECK(inspect::accessibility(command("b1", kUp), changed.context()).message.freeArea == doctest::Approx(500.0));
}

TEST_CASE("accessibility: nothing of the bodies is changed") {
    Scene scene;
    scene.add("b1", holedPlate(3, 3, 20.0, 4.0, 10.0));
    scene.add("lid", box(5, -5, 18, 40, 70, 22));
    std::vector<const Poly_Triangulation*> triangulations;
    for (const auto& face : scene.shape("b1").faces) {
        TopLoc_Location location;
        triangulations.push_back(BRep_Tool::Triangulation(TopoDS::Face(face.shape), location).get());
    }
    const std::vector<std::uint8_t> before = scene.display("b1").block;
    inspect::accessibility(command("b1", kUp, "veryFine"), scene.context());
    CHECK(scene.display("b1").block == before);
    std::size_t i = 0;
    for (const auto& face : scene.shape("b1").faces) {
        TopLoc_Location location;
        CHECK(BRep_Tool::Triangulation(TopoDS::Face(face.shape), location).get() == triangulations[i++]);
    }
}

TEST_CASE("accessibility: through the engine: the answer is a mesh of the body, and bad input is named") {
    InspectClient c;
    const Reply synced = c.sync(boxDocument());
    REQUIRE(synced.header["outcome"] == "ok");
    const Json& body = synced.header["bodies"][0];

    const Json up{{"type", "analysis.accessibility"}, {"body", "b1"}, {"direction", {{"x", 0}, {"y", 0}, {"z", 3}}}, {"accuracy", "fine"}};
    const Reply r = c.call(up);
    INFO(r.header.dump());
    REQUIRE(r.header["type"] == "accessibilityResult");
    CHECK(r.header["body"] == "b1");
    CHECK(r.header["meshKey"] == body["meshKey"]);
    CHECK(r.header["accuracy"] == "fine");
    CHECK(r.header["obstacles"].empty());
    CHECK(r.header["missingFaces"].empty());
    CHECK(r.header["freeArea"].get<double>() + r.header["coveredArea"].get<double>() == doctest::Approx(body["area"].get<double>()));
    // A box from above: the 4 points of the top and the 16 of the walls are free, the 4 of the underside are not.
    CHECK(r.header["mesh"]["vertexCount"] == 24);
    CHECK(r.header["mesh"]["triangleCount"] == 12);
    const auto offset = r.header["mesh"]["free"]["offset"].get<std::size_t>();
    REQUIRE(r.payload.size() >= offset + 24);
    CHECK(std::count(r.payload.begin() + static_cast<std::ptrdiff_t>(offset), r.payload.begin() + static_cast<std::ptrdiff_t>(offset) + 24, std::uint8_t{1}) == 20);

    // The same answer for the same question and for a direction that is only longer.
    CHECK(c.call(up).payload == r.payload);
    Json longer = up;
    longer["direction"] = {{"x", 0}, {"y", 0}, {"z", 1e-3}};
    CHECK(c.call(longer).payload == r.payload);
    // However long or short, as long as it is a number.
    for (const double z : {1e200, 1e-200, 1.7e308, 5e-324}) {
        longer["direction"] = {{"x", 0}, {"y", 0}, {"z", z}};
        CHECK(c.call(longer).payload == r.payload);
    }

    Json zero = up;
    zero["direction"] = {{"x", 0}, {"y", 0}, {"z", 0}};
    Reply bad = c.call(zero);
    CHECK(bad.header["type"] == "error");
    CHECK(bad.header["code"] == "bad_message");
    Json missingBody = up;
    missingBody["body"] = "b9";
    bad = c.call(missingBody);
    CHECK(bad.header["code"] == "unknown_body");
    Json missingObstacle = up;
    missingObstacle["obstacles"] = Json::array({"b9"});
    bad = c.call(missingObstacle);
    CHECK(bad.header["code"] == "unknown_body");
    Json listed = up;
    listed["obstacles"] = Json::array({"b1"});
    const Reply self = c.call(listed);
    CHECK(self.header["type"] == "accessibilityResult");
    CHECK(self.header["obstacles"].empty());
    CHECK(c.call(Json{{"type", "ping"}}).header["type"] == "pong");
}
