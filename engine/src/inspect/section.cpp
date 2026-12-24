// inspect.sectionProperties: area and centre of the faces a plane cuts out of bodies. A body with exact faces is cut by the kernel; a
// body made of triangles is measured on them, without the kernel.
#include "core/errors.hpp"
#include "inspect/commands.hpp"
#include "inspect/inspect_geometry.hpp"
#include "mesh/mesh_body.hpp"
#include "model/placement.hpp"

#include <NCollection_IndexedDataMap.hxx>
#include <NCollection_IndexedMap.hxx>
#include <TopAbs_ShapeEnum.hxx>
#include <TopExp.hxx>
#include <TopLoc_Location.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>
#include <gp_XYZ.hxx>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <map>
#include <numbers>
#include <numeric>
#include <optional>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace hc::inspect {

namespace {

// A point of a mesh this near to the plane lies on it (mm): the tolerance the kernel uses for exact bodies.
constexpr double kOnPlane = 1e-7;
// How many triangles are read between two looks at the cancel flag.
constexpr std::size_t kCancelStep = 1 << 16;

struct Section {
    std::int64_t pieces = 0;
    double area = 0.0;
    std::optional<gp_Pnt> center;
};

// Faces that meet in an edge are one piece: a plane that lies on two faces of a body side by side gives both of them.
std::int64_t connectedPieces(const std::vector<TopoDS_Face>& faces) {
    std::vector<std::size_t> group(faces.size());
    std::iota(group.begin(), group.end(), std::size_t{0});
    const auto root = [&group](std::size_t i) {
        while (group[i] != i) i = group[i] = group[group[i]];
        return i;
    };
    NCollection_IndexedDataMap<TopoDS_Shape, std::size_t, TopTools_ShapeMapHasher> firstFace;
    for (std::size_t f = 0; f < faces.size(); ++f) {
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> edges;
        TopExp::MapShapes(faces[f], TopAbs_EDGE, edges);
        for (int e = 1; e <= edges.Extent(); ++e) {
            if (const std::size_t* other = firstFace.Seek(edges(e))) group[root(f)] = root(*other);
            else firstFace.Add(edges(e), f);
        }
    }
    std::int64_t pieces = 0;
    for (std::size_t f = 0; f < faces.size(); ++f) pieces += root(f) == f ? 1 : 0;
    return pieces;
}

// Nothing when the kernel could not cut the solid or measure what it cut out.
std::optional<Section> sectionOfSolid(const TopoDS_Shape& solid, const gp_Pln& plane, const InspectContext& context) {
    const std::optional<std::vector<TopoDS_Face>> faces = capOf(solid, plane, context.cancelled(), context.what());
    if (!faces) return std::nullopt;
    Section out;
    gp_XYZ moment(0, 0, 0);
    for (const TopoDS_Face& face : *faces) {
        const AreaOfShape part = areaOf(face);
        if (!std::isfinite(part.area) || part.area < 0.0) return std::nullopt;
        out.area += part.area;
        if (part.center) moment += part.center->XYZ() * part.area;
    }
    if (out.area > 0.0) {
        out.center = gp_Pnt(moment / out.area);
        out.pieces = connectedPieces(*faces);
    }
    return out;
}

// One point of the outline a plane cuts out of a mesh: a point of the mesh that lies on the plane (both numbers are that point), or the
// crossing on an edge (its two ends, the smaller number first). Triangles that share an edge share the point without comparing places.
using CutPoint = std::pair<std::uint32_t, std::uint32_t>;

// The section of a closed mesh; nothing when the outline does not close (a mesh with a gap at the plane). What the plane shows is the
// solid just below it, and the faces that lie on the plane with the solid above them: together the plane's whole share of the solid, as
// the kernel gives it for an exact body. A mesh whose triangles all face inwards is the same solid, read with its triangles turned round.
std::optional<Section> sectionOfMesh(const mesh::TriangleMesh& mesh, const gp_Pln& plane, const InspectContext& context) {
    const gp_XYZ origin = plane.Location().XYZ(), normal = plane.Axis().Direction().XYZ();
    const gp_XYZ xAxis = plane.XAxis().Direction().XYZ(), yAxis = normal.Crossed(xAxis);
    const auto at = [&mesh](std::uint32_t i) { return gp_XYZ(mesh.points[i][0], mesh.points[i][1], mesh.points[i][2]); };
    std::vector<double> height(mesh.points.size());
    for (std::size_t i = 0; i < height.size(); ++i) {
        const double h = (at(static_cast<std::uint32_t>(i)) - origin) * normal;
        height[i] = std::abs(h) <= kOnPlane ? 0.0 : h;
    }

    // Directed pieces of the outline, the material on their left seen against the normal. Opposite pieces cancel each other.
    std::map<std::pair<CutPoint, CutPoint>, int> pieces;
    const auto add = [&pieces](const CutPoint& from, const CutPoint& to) {
        if (from == to) return;
        const auto back = pieces.find({to, from});
        if (back == pieces.end()) ++pieces[{from, to}];
        else if (--back->second == 0) pieces.erase(back);
    };
    const auto crossing = [&height](std::uint32_t a, std::uint32_t b) -> CutPoint {
        if (height[a] == 0.0) return {a, a};
        if (height[b] == 0.0) return {b, b};
        return {std::min(a, b), std::max(a, b)};
    };
    const bool turned = mesh::facesInwards(mesh);
    for (std::size_t t = 0; t < mesh.triangles.size(); ++t) {
        if (t % kCancelStep == 0) context.stopIfCancelled();
        mesh::Triangle tri = mesh.triangles[t];
        if (turned) std::swap(tri[1], tri[2]);
        if (height[tri[0]] == 0.0 && height[tri[1]] == 0.0 && height[tri[2]] == 0.0) {
            // Lies on the plane. Looking down, it is the underside of solid above the plane: its outline belongs to the section, turned round.
            const gp_XYZ facing = (at(tri[1]) - at(tri[0])).Crossed(at(tri[2]) - at(tri[0]));
            if (facing * normal < 0.0)
                for (std::size_t k = 0; k < 3; ++k) add({tri[(k + 1) % 3], tri[(k + 1) % 3]}, {tri[k], tri[k]});
            continue;
        }
        // A point on the plane counts as above it, so the outline is the one of the solid just below.
        std::optional<CutPoint> up, down;
        for (std::size_t k = 0; k < 3; ++k) {
            const std::uint32_t a = tri[k], b = tri[(k + 1) % 3];
            const bool above = height[a] >= 0.0, nextAbove = height[b] >= 0.0;
            if (above == nextAbove) continue;
            (nextAbove ? up : down) = crossing(a, b);
        }
        // Seen from outside the triangle runs counter-clockwise: with the solid on its left the outline runs from where it comes down to where it goes up.
        if (up && down) add(*down, *up);
    }

    if (pieces.empty()) return Section{};
    struct Flat {
        double x = 0.0, y = 0.0;
    };
    const auto inModel = [&](const CutPoint& p) {
        gp_XYZ where = at(p.first);
        if (p.first != p.second) {
            const double ha = height[p.first], hb = height[p.second];
            where += (at(p.second) - where) * (ha / (ha - hb));
        }
        return where;
    };
    // Measured from a point of the outline: the plane's own point can lie far away, and the sums below would then lose their last digits.
    const gp_XYZ base = inModel(pieces.begin()->first.first);
    std::map<CutPoint, Flat> places;
    const auto place = [&](const CutPoint& p) {
        const auto known = places.find(p);
        if (known != places.end()) return known->second;
        const gp_XYZ where = inModel(p) - base;
        return places[p] = Flat{where * xAxis, where * yAxis};
    };
    std::map<CutPoint, std::vector<CutPoint>> next;
    for (const auto& [piece, count] : pieces)
        for (int k = 0; k < count; ++k) next[piece.first].push_back(piece.second);

    // Follow the outline; where several pieces go on from a point (two areas that touch there), the sharpest turn to the left stays on the
    // same area. Each area has one outline that runs round it counter-clockwise; its holes run the other way.
    Section out;
    double momentX = 0.0, momentY = 0.0;
    std::size_t steps = 0;
    while (!next.empty()) {
        const CutPoint start = next.begin()->first;
        CutPoint from = start;
        std::optional<CutPoint> before;
        double twice = 0.0;
        do {
            if (++steps % kCancelStep == 0) context.stopIfCancelled();
            const auto ways = next.find(from);
            if (ways == next.end()) return std::nullopt;
            std::size_t best = 0;
            const Flat here = place(from);
            if (before && ways->second.size() > 1) {
                const Flat last = place(*before);
                const double back = std::atan2(last.y - here.y, last.x - here.x);
                double bestTurn = 10.0;
                for (std::size_t k = 0; k < ways->second.size(); ++k) {
                    const Flat to = place(ways->second[k]);
                    double turn = std::fmod(back - std::atan2(to.y - here.y, to.x - here.x) + 4.0 * std::numbers::pi, 2.0 * std::numbers::pi);
                    if (turn <= 0.0) turn += 2.0 * std::numbers::pi;
                    if (turn < bestTurn) {
                        bestTurn = turn;
                        best = k;
                    }
                }
            }
            const CutPoint to = ways->second[best];
            ways->second.erase(ways->second.begin() + static_cast<std::ptrdiff_t>(best));
            if (ways->second.empty()) next.erase(ways);
            const Flat there = place(to);
            const double cross = here.x * there.y - there.x * here.y;
            twice += cross;
            momentX += (here.x + there.x) * cross;
            momentY += (here.y + there.y) * cross;
            before = from;
            from = to;
        } while (from != start);
        out.area += 0.5 * twice;
        if (twice > 0.0) ++out.pieces;
    }
    if (out.area > 0.0) out.center = gp_Pnt(base + xAxis * (momentX / (6.0 * out.area)) + yAxis * (momentY / (6.0 * out.area)));
    else out = Section{};
    return out;
}

protocol::Problem notComputed(std::string message) {
    protocol::Problem problem;
    problem.code = protocol::problem::kKernelFailed;
    problem.message = std::move(message);
    return problem;
}

} // namespace

model::Answer<protocol::SectionPropertiesResult> sectionProperties(const protocol::InspectSectionPropertiesCommand& command, const InspectContext& context) {
    const auto started = std::chrono::steady_clock::now();
    std::set<std::string> seen;
    std::vector<const BuiltBody*> bodies;
    if (command.bodies.empty()) throw EngineError(protocol::err::kBadMessage, context.what() + " needs at least one body.");
    const std::vector<TopLoc_Location> at = model::locationsOf(command.at, command.bodies.size(), context.what());
    for (const std::string& id : command.bodies) {
        if (!seen.insert(id).second && !command.at) throw EngineError(protocol::err::kBadMessage, context.what() + " names the body \"" + id + "\" twice.");
        bodies.push_back(&context.body(id));
    }
    const protocol::Vec3 &point = command.plane.point, &normal = command.plane.normal;
    for (const double number : {point.x, point.y, point.z, normal.x, normal.y, normal.z})
        if (!std::isfinite(number)) throw EngineError(protocol::err::kBadMessage, context.what() + " needs a plane with finite numbers.");
    // The largest part goes out first, so a very short or very long normal neither vanishes nor overflows when it is squared.
    const double largest = std::max({std::abs(normal.x), std::abs(normal.y), std::abs(normal.z)});
    if (!(largest > 0.0)) throw EngineError(protocol::err::kBadMessage, context.what() + " needs a plane whose normal is not zero.");
    const gp_Pln plane(gp_Pnt(point.x, point.y, point.z), gp_Dir(normal.x / largest, normal.y / largest, normal.z / largest));

    model::Answer<protocol::SectionPropertiesResult> answer;
    answer.message.revision = context.revision();
    for (std::size_t i = 0; i < bodies.size(); ++i) {
        const BuiltBody* body = bodies[i];
        context.stopIfCancelled();
        // The plane goes into the coordinates of the body and the centre comes back: the body itself, exact or a mesh, is cut where it was built.
        const gp_Trsf place = at[i].Transformation();
        const gp_Pln own = at[i].IsIdentity() ? plane : plane.Transformed(place.Inverted());
        protocol::SectionBody entry;
        entry.body = body->id;
        entry.meshKey = body->meshKey();
        const std::optional<Section> section = body->isMesh() ? sectionOfMesh(*body->shape->mesh, own, context) : sectionOfSolid(body->shape->shape, own, context);
        if (!section) {
            entry.problem = notComputed(body->isMesh() ? "The mesh of body \"" + body->id + "\" is open where the plane cuts it, so the section has no area."
                                                       : "The kernel could not compute the section of body \"" + body->id + "\".");
        } else {
            entry.pieces = section->pieces;
            entry.area = section->area;
            if (section->center) {
                const gp_Pnt center = at[i].IsIdentity() ? *section->center : section->center->Transformed(place);
                entry.center = protocol::Vec3{center.X(), center.Y(), center.Z()};
            }
        }
        answer.message.bodies.push_back(std::move(entry));
    }
    answer.message.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count();
    return answer;
}

} // namespace hc::inspect
