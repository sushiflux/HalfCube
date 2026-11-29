#include "model/geometry.hpp"

#include "core/errors.hpp"
#include "model/payload.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Common.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepClass_FaceClassifier.hxx>
#include <BRepGProp.hxx>
#include <BRepLib_ToolTriangulatedShape.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepTools.hxx>
#include <BRepTools_History.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <ElSLib.hxx>
#include <GProp_GProps.hxx>
#include <NCollection_IndexedDataMap.hxx>
#include <NCollection_IndexedMap.hxx>
#include <NCollection_List.hxx>
#include <Poly_PolygonOnTriangulation.hxx>
#include <Poly_Triangulation.hxx>
#include <Precision.hxx>
#include <ShapeUpgrade_UnifySameDomain.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Ax2.hxx>
#include <gp_Ax3.hxx>
#include <gp_Circ.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <map>
#include <numbers>
#include <set>
#include <sstream>
#include <stdexcept>
#include <tuple>

namespace hc::model {

namespace {

using Clock = std::chrono::steady_clock;
double msSince(Clock::time_point t0) { return std::chrono::duration<double, std::milli>(Clock::now() - t0).count(); }

using ShapeMap = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;
using AncestorMap = NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher>;

gp_Pnt pnt(Vec3d v) { return gp_Pnt(v.x, v.y, v.z); }
gp_Dir dir(Vec3d v) { return gp_Dir(v.x, v.y, v.z); }

protocol::Problem problem(const char* code, const std::string& message, std::vector<std::string> refs = {}) {
    protocol::Problem p;
    p.code = code;
    p.message = message;
    if (!refs.empty()) p.refs = std::move(refs);
    return p;
}

std::string exactText(double v) {
    char buf[40];
    std::snprintf(buf, sizeof buf, "%.10g", v);
    return buf;
}

// The problem of an extrusion distance the kernel cannot build, or nothing. A distance below OCCT's confusion tolerance is
// geometrically 0 for the kernel; for the smallest ones the square of the prism vector underflows to 0 and OCCT's prism
// then overflows the stack (a crafted project file ended the engine process), so it is refused like an exact 0.
std::optional<protocol::Problem> zeroDistanceProblem(double distance, const std::string& feature) {
    if (std::abs(distance) >= Precision::Confusion()) return std::nullopt;
    if (distance == 0.0) return problem(protocol::problem::kExtrudeZeroDistance, "Extrusion " + feature + ": the distance is 0 mm; an extrusion needs a length.");
    return problem(protocol::problem::kExtrudeZeroDistance, "Extrusion " + feature + ": the distance " + exactText(distance) +
                                                                " mm is below the kernel's precision of " + exactText(Precision::Confusion()) +
                                                                " mm, so it counts as 0 mm; an extrusion needs a length.");
}

constexpr double kMaxExtent = static_cast<double>(protocol::kMaxModelExtentMm);
// Slack of the extent check of a built shape: its bounding box is computed numerically, and a body that ends exactly at
// the limit (a 500 m profile extruded 500 m) must pass.
constexpr double kExtentSlackMm = 1e-3;

// Relative chord deviation of a sketch region's fill (see triangulateRegion).
constexpr double kProfileRelativeDeflection = 1e-5;
// Most segments the outline of one circle gets when the mesher left none on its edge.
constexpr double kMaxRingSegments = 4096.0;

std::string describeFailure() {
    try {
        throw;
    } catch (const Standard_Failure& e) {
        return std::string(e.ExceptionType()) + ": " + (e.what() && *e.what() ? e.what() : "(no message)");
    } catch (const std::exception& e) {
        return e.what();
    }
}

const char* surfaceKind(const TopoDS_Face& f) {
    const BRepAdaptor_Surface s(f, false);
    switch (s.GetType()) {
    case GeomAbs_Plane: return "plane";
    case GeomAbs_Cylinder: return "cylinder";
    case GeomAbs_Cone: return "cone";
    case GeomAbs_Sphere: return "sphere";
    case GeomAbs_Torus: return "torus";
    case GeomAbs_BSplineSurface: return "bspline";
    default: return "other";
    }
}

// The outward normal of a planar face as it sits in its solid: the surface normal (D1U x D1V, the axis of a direct
// placement, its opposite for an indirect one), reversed for a reversed face; in a valid solid it points out of the material.
gp_Dir outwardNormal(const TopoDS_Face& face, const gp_Pln& plane) {
    gp_Dir normal = plane.Axis().Direction();
    if (!plane.Position().Direct()) normal.Reverse();
    if (face.Orientation() == TopAbs_REVERSED) normal.Reverse();
    return normal;
}

protocol::Vec3 vec3(double x, double y, double z) {
    protocol::Vec3 v;
    v.x = x;
    v.y = y;
    v.z = z;
    return v;
}

// Positions of the point groups of the solved sketch.
std::map<std::string, Vec3d> groupPositions(const sketch::Sketch& s, const Frame& frame) {
    std::map<std::string, Vec3d> out;
    for (const auto& p : s.points) out[p.id] = frame.at(p.x, p.y);
    return out;
}

// Every face, edge and vertex of the body must carry exactly one name, every name must hit exactly one part, and no name
// may be used twice. A violation is a bug of our naming, never a user error.
void verifyNames(const BodyShape& body, const std::string& label) {
    std::set<std::string> seen;
    for (const auto& [kind, list, what] : {std::tuple{TopAbs_FACE, &body.faces, "face"}, std::tuple{TopAbs_EDGE, &body.edges, "edge"},
                                           std::tuple{TopAbs_VERTEX, &body.vertices, "vertex"}}) {
        ShapeMap all;
        TopExp::MapShapes(body.shape, kind, all);
        std::vector<int> hits(static_cast<std::size_t>(all.Extent()), 0);
        for (const Named& n : *list) {
            if (!seen.insert(n.name).second) throw EngineError(protocol::err::kInternal, label + ": the name " + n.name + " is given twice.");
            const int index = all.FindIndex(n.shape);
            if (index <= 0) throw EngineError(protocol::err::kInternal, label + ": the name " + n.name + " points at no " + what + " of the result.");
            ++hits[static_cast<std::size_t>(index - 1)];
        }
        for (std::size_t i = 0; i < hits.size(); ++i)
            if (hits[i] != 1)
                throw EngineError(protocol::err::kInternal, label + ": " + what + " " + std::to_string(i + 1) + " of the result has " +
                                                                std::to_string(hits[i]) + " names instead of one.");
    }
}

// The check values of a step and, when the result fails them, the problem.
std::optional<protocol::Problem> checkResult(const kernel::ShapeFacts& facts, const kernel::Expectation& expect, const std::string& label,
                                             protocol::StepCheck& check) {
    check.valid = facts.valid;
    check.volume = facts.volume;
    if (expect.volume) check.expectedVolume = *expect.volume;
    check.faces = facts.faceCount;
    if (expect.faceCount) check.expectedFaces = *expect.faceCount;
    check.solids = facts.solidCount;
    const std::string implausible = kernel::checkPlausible(facts, expect, label);
    if (implausible.empty()) return std::nullopt;
    auto pr = problem(facts.valid ? protocol::problem::kResultImplausible : protocol::problem::kResultInvalid, implausible);
    std::map<std::string, double> values{{"volume", facts.volume}, {"faces", static_cast<double>(facts.faceCount)}, {"solids", static_cast<double>(facts.solidCount)}};
    if (expect.volume) values["expectedVolume"] = *expect.volume;
    if (expect.faceCount) values["expectedFaces"] = static_cast<double>(*expect.faceCount);
    pr.values = std::move(values);
    return pr;
}

} // namespace

// Measured on OCCT 8.0.2 (see the roadmap entry "Feinere Rundungen"): for small circles the angle decides (a 2 mm hole
// gets 36, 72 and 144 segments per full circle), for large circles the deflection. Each level halves the angle and
// lowers the deflection, so the cost grows about 2x (Fine) and 4x to 10x (VeryFine) in triangles and mesh time.
const char* surfaceKindOf(const TopoDS_Face& face) {
    return surfaceKind(face);
}

MeshQuality meshQuality(DisplayAccuracy accuracy) {
    switch (accuracy) {
    case DisplayAccuracy::Normal: return {0.05, 20.0};
    case DisplayAccuracy::Fine: return {0.02, 10.0};
    case DisplayAccuracy::VeryFine: return {0.005, 5.0};
    }
    return {0.05, 20.0};
}

const char* nameOf(DisplayAccuracy accuracy) {
    switch (accuracy) {
    case DisplayAccuracy::Normal: return "normal";
    case DisplayAccuracy::Fine: return "fine";
    case DisplayAccuracy::VeryFine: return "veryFine";
    }
    return "normal";
}

DisplayAccuracy displayAccuracyOf(const std::string& name) {
    for (const DisplayAccuracy a : {DisplayAccuracy::Normal, DisplayAccuracy::Fine, DisplayAccuracy::VeryFine})
        if (name == nameOf(a)) return a;
    throw EngineError(protocol::err::kBadMessage, "The field \"displayAccuracy\" names \"" + name + "\", which is no level this engine knows (normal, fine, veryFine).");
}

ProfileFace buildProfileFace(const RegionInfo& region, const sketch::Sketch& solved, const Frame& frame) {
    ProfileFace pf;
    const auto positions = groupPositions(solved, frame);
    std::map<std::string, TopoDS_Vertex> vertex;
    const auto vertexOf = [&](const std::string& group) {
        auto it = vertex.find(group);
        if (it != vertex.end()) return it->second;
        const TopoDS_Vertex v = BRepBuilderAPI_MakeVertex(pnt(positions.at(group))).Vertex();
        vertex[group] = v;
        pf.vertices.emplace_back(group, v);
        return v;
    };
    const auto wireOf = [&](const Loop& loop, bool hole) {
        BRepBuilderAPI_MakeWire mw;
        for (const LoopCurve& c : loop.curves) {
            if (c.circle) {
                const sketch::Circle* ci = solved.circle(c.id);
                const sketch::Point* center = solved.point(ci->center);
                const gp_Circ circ(gp_Ax2(pnt(frame.at(center->x, center->y)), dir(frame.normal), dir(frame.u)), ci->radius);
                const TopoDS_Edge e = BRepBuilderAPI_MakeEdge(circ).Edge();
                TopoDS_Vertex first, last;
                TopExp::Vertices(e, first, last);
                pf.edges.emplace_back(c.id, e);
                pf.seams.emplace_back(c.id, first);
                // Circles run counter-clockwise around the normal; a hole runs the other way.
                mw.Add(hole ? TopoDS::Edge(e.Reversed()) : e);
            } else {
                // Two statements: the order of function arguments is unspecified, and the vertex order decides the
                // order of the names in the result (MSVC and clang differ).
                const TopoDS_Vertex from = vertexOf(c.from);
                const TopoDS_Vertex to = vertexOf(c.to);
                const TopoDS_Edge e = BRepBuilderAPI_MakeEdge(from, to).Edge();
                pf.edges.emplace_back(c.id, e);
                mw.Add(e);
            }
        }
        if (!mw.IsDone()) throw EngineError(protocol::err::kInternal, "The kernel could not join the curves of a region into a closed wire.");
        return mw.Wire();
    };
    const TopoDS_Wire outer = wireOf(region.outer, false);
    BRepBuilderAPI_MakeFace mf(gp_Pln(gp_Ax3(pnt(frame.origin), dir(frame.normal), dir(frame.u))), outer, true);
    for (const Loop& h : region.holes) mf.Add(wireOf(h, true));
    if (!mf.IsDone()) throw EngineError(protocol::err::kInternal, "The kernel could not build the planar face of region " + region.key + ".");
    pf.face = mf.Face();
    return pf;
}

std::optional<double> extentBeyondLimit(const TopoDS_Shape& shape) {
    Bnd_Box box;
    BRepBndLib::AddOptimal(shape, box, false, false);
    if (box.IsVoid()) return std::nullopt;
    double x0 = 0, y0 = 0, z0 = 0, x1 = 0, y1 = 0, z1 = 0;
    box.Get(x0, y0, z0, x1, y1, z1);
    const double reach = std::max({std::abs(x0), std::abs(y0), std::abs(z0), std::abs(x1), std::abs(y1), std::abs(z1)});
    if (!(reach <= kMaxExtent + kExtentSlackMm)) return reach;
    return std::nullopt;
}

namespace {

// Width or height of the region's outer loop, whichever is larger (mm); holes lie inside it.
double regionSize(const RegionInfo& region, const sketch::Sketch& solved) {
    double x0 = 0.0, y0 = 0.0, x1 = 0.0, y1 = 0.0;
    bool any = false;
    const auto add = [&](double x, double y) {
        x0 = any ? std::min(x0, x) : x;
        y0 = any ? std::min(y0, y) : y;
        x1 = any ? std::max(x1, x) : x;
        y1 = any ? std::max(y1, y) : y;
        any = true;
    };
    for (const LoopCurve& c : region.outer.curves) {
        if (c.circle) {
            const sketch::Circle* ci = solved.circle(c.id);
            const sketch::Point* m = ci ? solved.point(ci->center) : nullptr;
            if (!m) continue;
            add(m->x - ci->radius, m->y - ci->radius);
            add(m->x + ci->radius, m->y + ci->radius);
        } else if (const sketch::Point* p = solved.point(c.from)) {
            add(p->x, p->y);
        }
    }
    return any ? std::max(x1 - x0, y1 - y0) : 0.0;
}

} // namespace

RegionTriangles triangulateRegion(const RegionInfo& region, const sketch::Sketch& solved) {
    // On the xy frame the model coordinates are the sketch coordinates.
    const Frame flat{{0, 0, 0}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
    const ProfileFace pf = buildProfileFace(region, solved, flat);
    // The fill only marks the region on screen, so its chord deviation grows with the region: at least the body's Normal
    // deflection, at most 1/100000 of the region's size. Up to 5 m nothing changes; a 500 m circle took 1.4 s to mesh with
    // the fixed 0.05 mm and is visually the same with 1/100000 of its size (less than a pixel while the whole region is in view).
    const MeshQuality bodyQuality = meshQuality(DisplayAccuracy::Normal);
    const MeshQuality sketchQuality{std::max(bodyQuality.deflection, regionSize(region, solved) * kProfileRelativeDeflection), bodyQuality.angleDeg};
    BRepMesh_IncrementalMesh mesher(pf.face, sketchQuality.deflection, false, sketchQuality.angleDeg * std::numbers::pi / 180.0, false);
    RegionTriangles out;
    TopLoc_Location loc;
    const occ::handle<Poly_Triangulation>& tri = BRep_Tool::Triangulation(pf.face, loc);
    const gp_Trsf tr = loc.Transformation();
    if (!tri.IsNull()) {
        for (int k = 1; k <= tri->NbNodes(); ++k) {
            gp_Pnt p = tri->Node(k);
            if (!loc.IsIdentity()) p.Transform(tr);
            out.uv.push_back(static_cast<float>(p.X()));
            out.uv.push_back(static_cast<float>(p.Y()));
        }
        for (int t = 1; t <= tri->NbTriangles(); ++t) {
            int a = 0, b = 0, c = 0;
            tri->Triangle(t).Get(a, b, c);
            const auto ua = static_cast<std::size_t>(a - 1), ub = static_cast<std::size_t>(b - 1), uc = static_cast<std::size_t>(c - 1);
            const double area = (out.uv[2 * ub] - out.uv[2 * ua]) * (out.uv[2 * uc + 1] - out.uv[2 * ua + 1]) -
                                (out.uv[2 * uc] - out.uv[2 * ua]) * (out.uv[2 * ub + 1] - out.uv[2 * ua + 1]);
            // Counter-clockwise seen from the normal, whatever orientation the face has.
            out.indices.push_back(static_cast<std::uint32_t>(ua));
            out.indices.push_back(static_cast<std::uint32_t>(area >= 0 ? ub : uc));
            out.indices.push_back(static_cast<std::uint32_t>(area >= 0 ? uc : ub));
        }

    }

    // Outlines of the loops. Lines contribute their start point; a circle contributes the corner points the mesher
    // gave its edge, so the outline and the fill meet exactly.
    const auto outline = [&](const Loop& loop, bool hole) {
        std::vector<float> pts;
        const auto push = [&pts](double u, double v) {
            pts.push_back(static_cast<float>(u));
            pts.push_back(static_cast<float>(v));
        };
        for (const LoopCurve& c : loop.curves) {
            if (!c.circle) {
                const sketch::Point* p = solved.point(c.from);
                push(p->x, p->y);
                continue;
            }
            std::vector<float> ring;
            for (const auto& [id, edge] : pf.edges) {
                if (id != c.id) continue;
                if (tri.IsNull()) break;
                const occ::handle<Poly_PolygonOnTriangulation>& poly = BRep_Tool::PolygonOnTriangulation(edge, tri, loc);
                if (poly.IsNull()) break;
                const auto& nodes = poly->Nodes();
                for (int j = nodes.Lower(); j <= nodes.Upper(); ++j) {
                    gp_Pnt pt = tri->Node(nodes(j));
                    if (!loc.IsIdentity()) pt.Transform(tr);
                    ring.push_back(static_cast<float>(pt.X()));
                    ring.push_back(static_cast<float>(pt.Y()));
                }
                // A closed edge repeats its first node at the end.
                if (ring.size() >= 4 && ring[0] == ring[ring.size() - 2] && ring[1] == ring[ring.size() - 1]) ring.resize(ring.size() - 2);
                break;
            }
            if (ring.size() < 6) {
                // The mesher left no polygon on this edge: cut the circle with the same chord deviation and angle.
                const sketch::Circle* ci = solved.circle(c.id);
                const sketch::Point* m = solved.point(ci->center);
                const double step = std::min(2.0 * std::acos(std::max(0.0, 1.0 - sketchQuality.deflection / ci->radius)), sketchQuality.angleDeg * std::numbers::pi / 180.0);
                // Clamped as a double before the cast: a step of 0 (a huge radius) gives an infinite count, and casting an
                // infinite or NaN value to int is undefined behaviour.
                const double wanted = std::ceil(2.0 * std::numbers::pi / step);
                const int n = std::isfinite(wanted) ? static_cast<int>(std::clamp(wanted, 8.0, kMaxRingSegments)) : static_cast<int>(kMaxRingSegments);
                ring.clear();
                for (int j = 0; j < n; ++j) {
                    const double a = 2.0 * std::numbers::pi * j / n;
                    ring.push_back(static_cast<float>(m->x + ci->radius * std::cos(a)));
                    ring.push_back(static_cast<float>(m->y + ci->radius * std::sin(a)));
                }
            }
            // The nodes run counter-clockwise (along the circle); a hole runs clockwise.
            if (hole)
                for (std::size_t j = ring.size() / 2; j-- > 0;) push(ring[2 * j], ring[2 * j + 1]);
            else
                pts.insert(pts.end(), ring.begin(), ring.end());
        }
        return pts;
    };
    out.loops.push_back(outline(region.outer, false));
    for (const Loop& h : region.holes) out.loops.push_back(outline(h, true));
    return out;
}

ExtrudeOutcome extrudeRegion(const RegionInfo& region, const sketch::Sketch& solved, const Frame& frame, const ExtrudeParams& p) {
    ExtrudeOutcome out;
    const std::string& f = p.featureId;
    if (auto zero = zeroDistanceProblem(p.distance, f)) {
        out.problem = std::move(*zero);
        return out;
    }
    const bool symmetric = p.extent == "symmetric";
    // symmetric: the distance is the total thickness, half of it on each side of the sketch plane. The profile is
    // built directly on the plane moved to the -n side, so no extra move operation with its own history exists.
    const double thickness = std::abs(p.distance);
    const Frame base = symmetric ? frame.offset(-thickness / 2.0) : frame;
    const Vec3d along = symmetric ? frame.normal * thickness : frame.normal * p.distance;

    try {
        const ProfileFace pf = buildProfileFace(region, solved, base);
        const kernel::ShapeFacts faceFacts = kernel::inspectShape(pf.face);
        if (!faceFacts.valid) {
            out.problem = problem(protocol::problem::kResultInvalid, "Extrusion " + f + ": the profile face of region " + region.key +
                                                                         " is not valid (" + faceFacts.faults + ").",
                                  {region.key});
            return out;
        }
        BRepPrimAPI_MakePrism prism(pf.face, gp_Vec(along.x, along.y, along.z), false, true);
        if (!prism.IsDone()) {
            out.problem = problem(protocol::problem::kKernelFailed, "Extrusion " + f + ": the kernel did not build the prism.");
            return out;
        }
        BodyShape body;
        body.shape = prism.Shape();
        body.history.step = f;

        // Names, in a fixed order: caps, then per curve its side face and the cap edges, per point the lateral edge.
        body.faces.push_back({f + ":start", prism.FirstShape()});
        body.faces.push_back({f + ":end", prism.LastShape()});
        OpHistory::Entry profileEntry{"profile", "generated", {f + ":start", f + ":end"}};
        for (const auto& [id, edge] : pf.edges) {
            const NCollection_List<TopoDS_Shape>& gen = prism.Generated(edge);
            if (gen.Extent() != 1)
                throw EngineError(protocol::err::kInternal, "Extrusion " + f + ": the kernel generated " + std::to_string(gen.Extent()) +
                                                                " faces from the edge of " + id + " instead of one.");
            body.faces.push_back({f + ":side:" + id, gen.First()});
            body.edges.push_back({f + ":start:" + id, prism.FirstShape(edge)});
            body.edges.push_back({f + ":end:" + id, prism.LastShape(edge)});
            body.history.entries.push_back({id, "generated", {f + ":side:" + id, f + ":start:" + id, f + ":end:" + id}});
        }
        const auto vertexNames = [&](const std::string& role, const std::string& id, const TopoDS_Vertex& v) {
            const NCollection_List<TopoDS_Shape>& gen = prism.Generated(v);
            if (gen.Extent() != 1)
                throw EngineError(protocol::err::kInternal, "Extrusion " + f + ": the kernel generated " + std::to_string(gen.Extent()) +
                                                                " edges from the vertex of " + id + " instead of one.");
            const std::string tail = role.empty() ? id : role + ":" + id;
            body.edges.push_back({f + ":" + (role.empty() ? "lateral" : role) + ":" + id, gen.First()});
            body.vertices.push_back({f + ":start:" + tail, prism.FirstShape(v)});
            body.vertices.push_back({f + ":end:" + tail, prism.LastShape(v)});
            body.history.entries.push_back({id, "generated", {body.edges.back().name}});
        };
        for (const auto& [group, v] : pf.vertices) vertexNames("", group, v);
        for (const auto& [circle, v] : pf.seams) vertexNames("seam", circle, v);
        body.history.entries.insert(body.history.entries.begin(), profileEntry);

        verifyNames(body, "Extrusion " + f);

        const kernel::ShapeFacts facts = kernel::inspectShape(body.shape);
        kernel::Expectation expect;
        expect.volume = region.area * thickness;
        expect.faceCount = static_cast<int>(region.curveCount() + 2);
        protocol::StepCheck check;
        check.valid = facts.valid;
        check.volume = facts.volume;
        check.expectedVolume = *expect.volume;
        check.faces = facts.faceCount;
        check.expectedFaces = *expect.faceCount;
        check.solids = facts.solidCount;
        out.check = check;
        const std::string implausible = kernel::checkPlausible(facts, expect, "Extrusion " + f);
        if (!implausible.empty()) {
            auto pr = problem(facts.valid ? protocol::problem::kResultImplausible : protocol::problem::kResultInvalid, implausible);
            pr.values = std::map<std::string, double>{{"volume", facts.volume},
                                                       {"expectedVolume", *expect.volume},
                                                       {"faces", static_cast<double>(facts.faceCount)},
                                                       {"expectedFaces", static_cast<double>(*expect.faceCount)},
                                                       {"solids", static_cast<double>(facts.solidCount)}};
            out.problem = pr;
            return out;
        }
        out.body = std::move(body);
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        out.problem = problem(protocol::problem::kKernelFailed, "Extrusion " + f + ": the kernel failed (" + describeFailure() + ").");
    }
    return out;
}

namespace {

// The face of `body` that `named` points at, oriented as it lies in the solid (that orientation says which side is
// outside); the named shape may carry the orientation of the builder that made it.
TopoDS_Face faceInSolid(const BodyShape& body, const Named& named) {
    ShapeMap faces;
    TopExp::MapShapes(body.shape, TopAbs_FACE, faces);
    const int index = faces.FindIndex(named.shape);
    if (index <= 0) throw EngineError(protocol::err::kInternal, "The face " + named.name + " is no face of its body.");
    return TopoDS::Face(faces.FindKey(index));
}

// The plane of a face as it sits in its solid, or nothing for a face that is not planar. The point is the centre of the face
// area when that lies on the face; for a ring or an L shape it does not, and then it is the grid point inside the face nearest
// to that centre (32 x 32 points over the parameter range, classified against the boundary). No mesh is needed, so the face of
// an unmeshed body state gets the same point as the meshed one.
std::optional<protocol::FacePlane> planeOfFace(const TopoDS_Face& face) {
    const BRepAdaptor_Surface surface(face, true);
    if (surface.GetType() != GeomAbs_Plane) return std::nullopt;
    const gp_Pln pln = surface.Plane();
    const gp_Dir normal = outwardNormal(face, pln);
    GProp_GProps fp;
    BRepGProp::SurfaceProperties(face, fp);
    const gp_Pnt centre = fp.CentreOfMass();
    gp_Pnt point = centre;
    const double tolerance = BRep_Tool::Tolerance(face);
    double u = 0.0, v = 0.0;
    ElSLib::Parameters(pln, centre, u, v);
    if (BRepClass_FaceClassifier(face, gp_Pnt2d(u, v), tolerance).State() != TopAbs_IN) {
        double u0 = 0.0, u1 = 0.0, v0 = 0.0, v1 = 0.0;
        BRepTools::UVBounds(face, u0, u1, v0, v1);
        constexpr int kGrid = 32;
        double best = -1.0;
        for (int i = 0; i < kGrid; ++i)
            for (int j = 0; j < kGrid; ++j) {
                const double gu = u0 + (u1 - u0) * (i + 0.5) / kGrid;
                const double gv = v0 + (v1 - v0) * (j + 0.5) / kGrid;
                if (BRepClass_FaceClassifier(face, gp_Pnt2d(gu, gv), tolerance).State() != TopAbs_IN) continue;
                const gp_Pnt candidate = surface.Value(gu, gv);
                const double d = candidate.SquareDistance(centre);
                if (best < 0.0 || d < best) {
                    best = d;
                    point = candidate;
                }
            }
    }
    protocol::FacePlane plane;
    plane.point = vec3(point.X(), point.Y(), point.Z());
    plane.normal = vec3(normal.X(), normal.Y(), normal.Z());
    return plane;
}

// Persistent names of the parts of one kind of a body, by their index in TopExp::MapShapes order (filled into `all`).
std::vector<std::string> namesByIndex(const TopoDS_Shape& shape, const std::vector<Named>& list, TopAbs_ShapeEnum kind, ShapeMap& all) {
    TopExp::MapShapes(shape, kind, all);
    std::vector<std::string> out(static_cast<std::size_t>(all.Extent()));
    for (const Named& n : list) {
        const int index = all.FindIndex(n.shape);
        if (index > 0) out[static_cast<std::size_t>(index - 1)] = n.name;
    }
    return out;
}

gp_Pnt centreOf(const TopoDS_Shape& s) {
    if (s.ShapeType() == TopAbs_VERTEX) return BRep_Tool::Pnt(TopoDS::Vertex(s));
    GProp_GProps props;
    if (s.ShapeType() == TopAbs_FACE) BRepGProp::SurfaceProperties(s, props);
    else BRepGProp::LinearProperties(s, props);
    return props.CentreOfMass();
}

// Order of pieces that share one name: by position, x first, then y, then z. More stable than the order a kernel
// algorithm happens to list them in, which can change with unrelated parts of the model.
bool placedBefore(const gp_Pnt& a, const gp_Pnt& b) {
    constexpr double eps = 1e-7;
    if (std::abs(a.X() - b.X()) > eps) return a.X() < b.X();
    if (std::abs(a.Y() - b.Y()) > eps) return a.Y() < b.Y();
    if (std::abs(a.Z() - b.Z()) > eps) return a.Z() < b.Z();
    return false;
}

double volumeOf(const TopoDS_Shape& s) {
    GProp_GProps props;
    BRepGProp::VolumeProperties(s, props);
    return props.Mass();
}

std::string kernelErrors(const BRepAlgoAPI_BooleanOperation& op) {
    std::ostringstream os;
    op.DumpErrors(os);
    std::string text = os.str();
    std::replace(text.begin(), text.end(), '\n', ' ');
    while (!text.empty() && text.back() == ' ') text.pop_back();
    return text.empty() ? "no error text" : text;
}

// The name a piece was cut from: a name without its #1, #2 ... suffixes.
std::string baseName(const std::string& name) { return name.substr(0, name.find('#')); }

// Carries the names of the inputs onto the parts of one kind of an operation's result, through that operation's own
// history: gone(s) says the part was removed, modified(s) lists what became of it (empty: unchanged). The lists are taken
// in order, so where parts become one the name of the first list wins. Parts no input name reaches stay empty in the
// returned list (index order of TopExp::MapShapes on the result).
// combined (optional): set for the parts that received two or more pieces of one split name (same baseName).
template <class Gone, class ModifiedOf>
std::vector<std::string> carryNames(Gone gone, ModifiedOf modifiedOf, const ShapeMap& all, const std::vector<const std::vector<Named>*>& inputs,
                                    OpHistory& history, std::vector<bool>* combined = nullptr) {
    std::vector<std::string> nameAt(static_cast<std::size_t>(all.Extent()));
    if (combined) combined->assign(nameAt.size(), false);
    for (const std::vector<Named>* list : inputs) {
        for (const Named& n : *list) {
            std::vector<TopoDS_Shape> images;
            if (!gone(n.shape)) {
                const NCollection_List<TopoDS_Shape>& modified = modifiedOf(n.shape);
                if (modified.IsEmpty()) {
                    if (all.Contains(n.shape)) images.push_back(n.shape);
                } else {
                    for (const TopoDS_Shape& s : modified)
                        if (all.Contains(s) && std::none_of(images.begin(), images.end(), [&](const TopoDS_Shape& x) { return x.IsSame(s); }))
                            images.push_back(s);
                }
            }
            if (images.empty()) {
                history.entries.push_back({n.name, "deleted", {}});
                continue;
            }
            if (images.size() > 1)
                std::stable_sort(images.begin(), images.end(),
                                 [](const TopoDS_Shape& a, const TopoDS_Shape& b) { return placedBefore(centreOf(a), centreOf(b)); });
            std::vector<std::string> outputs;
            for (std::size_t k = 0; k < images.size(); ++k) {
                const auto at = static_cast<std::size_t>(all.FindIndex(images[k]) - 1);
                std::string& slot = nameAt[at];
                if (slot.empty()) slot = images.size() == 1 ? n.name : n.name + "#" + std::to_string(k + 1);
                else if (combined && baseName(slot) == baseName(n.name)) (*combined)[at] = true;
                outputs.push_back(slot);
            }
            if (outputs.size() != 1 || outputs[0] != n.name) history.entries.push_back({n.name, "modified", std::move(outputs)});
        }
    }
    return nameAt;
}

// Names for result parts that no input name reached: <prefix>:<sorted names of the neighbours joined by |>, with #1,
// #2 ... by position when several parts get the same text. Neighbours: the faces at an edge, the edges at a vertex;
// faces have none (neighbourKind TopAbs_SHAPE).
void nameTheRest(const TopoDS_Shape& result, TopAbs_ShapeEnum kind, TopAbs_ShapeEnum neighbourKind, const ShapeMap& all, std::vector<std::string>& nameAt,
                 const ShapeMap& neighbours, const std::vector<std::string>& neighbourNames, const std::string& prefix, OpHistory& history) {
    AncestorMap ancestors;
    if (neighbourKind != TopAbs_SHAPE) TopExp::MapShapesAndAncestors(result, kind, neighbourKind, ancestors);
    std::map<std::string, std::vector<int>> byText;
    for (int i = 1; i <= all.Extent(); ++i) {
        if (!nameAt[static_cast<std::size_t>(i - 1)].empty()) continue;
        std::set<std::string> around;
        const int k = neighbourKind == TopAbs_SHAPE ? 0 : ancestors.FindIndex(all(i));
        if (k > 0)
            for (const TopoDS_Shape& a : ancestors(k)) {
                const int j = neighbours.FindIndex(a);
                if (j > 0 && !neighbourNames[static_cast<std::size_t>(j - 1)].empty()) around.insert(neighbourNames[static_cast<std::size_t>(j - 1)]);
            }
        std::string text = prefix;
        for (const std::string& a : around) text += (text.size() == prefix.size() ? ":" : "|") + a;
        byText[text].push_back(i);
    }
    for (auto& [text, indices] : byText) {
        if (indices.size() > 1)
            std::stable_sort(indices.begin(), indices.end(), [&](int a, int b) { return placedBefore(centreOf(all(a)), centreOf(all(b))); });
        for (std::size_t k = 0; k < indices.size(); ++k) {
            const std::string name = indices.size() == 1 ? text : text + "#" + std::to_string(k + 1);
            nameAt[static_cast<std::size_t>(indices[k] - 1)] = name;
            history.entries.push_back({"", "generated", {name}});
        }
    }
}

// A merge pass lost track of a part: no input name reaches it. Never expected; reported as a kernel failure of the
// step rather than given an invented name.
struct NamingLost : std::runtime_error {
    using std::runtime_error::runtime_error;
};

// The single solid of a result, or the result itself when it holds no solid or several.
TopoDS_Shape singleSolid(const TopoDS_Shape& shape) {
    int solids = 0;
    TopoDS_Shape solid;
    for (TopExp_Explorer e(shape, TopAbs_SOLID); e.More(); e.Next(), ++solids) solid = e.Current();
    return solids == 1 ? solid : shape;
}

// The names of `in` carried onto `shape`, the result of one operation whose inputs are all listed in `in`, through that
// operation's history (see carryNames). Names of this step (they start with "<step>:") are taken last, so where a part
// of the body and a part of the extruded part become one, the body's name wins. newParts: parts no input name reaches
// get names after their neighbours (nameTheRest); without it such a part throws NamingLost.
template <class Gone, class ModifiedOf>
BodyShape carryBody(const TopoDS_Shape& shape, const BodyShape& in, Gone gone, ModifiedOf modifiedOf, const std::string& step, bool newParts,
                    OpHistory& history) {
    const std::string own = step + ":";
    const auto split = [&](const std::vector<Named>& list) {
        std::pair<std::vector<Named>, std::vector<Named>> out;
        for (const Named& n : list) (n.name.rfind(own, 0) == 0 ? out.second : out.first).push_back(n);
        return out;
    };
    const auto faceLists = split(in.faces);
    const auto edgeLists = split(in.edges);
    const auto vertexLists = split(in.vertices);
    ShapeMap faces, edges, vertices;
    TopExp::MapShapes(shape, TopAbs_FACE, faces);
    TopExp::MapShapes(shape, TopAbs_EDGE, edges);
    TopExp::MapShapes(shape, TopAbs_VERTEX, vertices);
    std::vector<bool> faceWhole, edgeWhole, vertexWhole;
    std::vector<std::string> faceNames = carryNames(gone, modifiedOf, faces, {&faceLists.first, &faceLists.second}, history, &faceWhole);
    std::vector<std::string> edgeNames = carryNames(gone, modifiedOf, edges, {&edgeLists.first, &edgeLists.second}, history, &edgeWhole);
    std::vector<std::string> vertexNames = carryNames(gone, modifiedOf, vertices, {&vertexLists.first, &vertexLists.second}, history, &vertexWhole);
    // A part made whole again from all the pieces of one split name gets that name back (f2:end#1 and f2:end#2 merged into
    // one face is f2:end again), so a reference to the whole part keeps working. Only when no other piece of it is left.
    for (const auto& [names, whole] : {std::pair{&faceNames, &faceWhole}, std::pair{&edgeNames, &edgeWhole}, std::pair{&vertexNames, &vertexWhole}}) {
        for (std::size_t i = 0; i < names->size(); ++i) {
            if (!(*whole)[i]) continue;
            const std::string base = baseName((*names)[i]);
            if (base == (*names)[i]) continue;
            bool alone = true;
            for (std::size_t j = 0; j < names->size() && alone; ++j)
                if (j != i && baseName((*names)[j]) == base) alone = false;
            if (!alone) continue;
            history.entries.push_back({(*names)[i], "modified", {base}});
            (*names)[i] = base;
        }
    }
    if (newParts) {
        const ShapeMap none;
        nameTheRest(shape, TopAbs_FACE, TopAbs_SHAPE, faces, faceNames, none, {}, step + ":face", history);
        nameTheRest(shape, TopAbs_EDGE, TopAbs_FACE, edges, edgeNames, faces, faceNames, step + ":edge", history);
        nameTheRest(shape, TopAbs_VERTEX, TopAbs_EDGE, vertices, vertexNames, edges, edgeNames, step + ":vertex", history);
    }
    BodyShape out;
    out.shape = shape;
    for (const auto& [all, names, list, what] : {std::tuple{&faces, &faceNames, &out.faces, "face"}, std::tuple{&edges, &edgeNames, &out.edges, "edge"},
                                                 std::tuple{&vertices, &vertexNames, &out.vertices, "vertex"}}) {
        for (int i = 1; i <= all->Extent(); ++i) {
            const std::string& name = (*names)[static_cast<std::size_t>(i - 1)];
            if (name.empty()) throw NamingLost(std::string("the merge left a ") + what + " that no name of the body reaches");
            list->push_back({name, (*all)(i)});
        }
    }
    return out;
}

// One merge pass with ShapeUpgrade_UnifySameDomain, names carried through its own history.
BodyShape unifyPass(const BodyShape& in, bool edges, bool faces, const std::vector<TopoDS_Shape>& keep, const std::string& step, OpHistory& history) {
    ShapeUpgrade_UnifySameDomain unify(in.shape, edges, faces, false);
    for (const TopoDS_Shape& k : keep) unify.KeepShape(k);
    unify.Build();
    const occ::handle<BRepTools_History>& h = unify.History();
    static const NCollection_List<TopoDS_Shape> unchanged;
    const auto gone = [&](const TopoDS_Shape& s) { return !h.IsNull() && h->IsRemoved(s); };
    const auto modifiedOf = [&](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& { return h.IsNull() ? unchanged : h->Modified(s); };
    return carryBody(singleSolid(unify.Shape()), in, gone, modifiedOf, step, false, history);
}

// Merges faces that lie on the same surface and edges that lie on the same curve after a join, so a face extruded again
// and joined gives one side face per side instead of two. It only merges across edges where a face of the body meets a
// face of the extruded part (the faces of this step carry names starting with "<step>:"), or two pieces of one face the
// fuse cut apart; faces of the body that were separate before the join (two collinear sketch lines give two side faces)
// stay separate, and so do their names.
// Pure post-processing of the finished result: the geometry stays the same, only faces and edges are joined. Two
// passes, each with its own history: faces first (every other edge is kept), then edges; in a closed solid only the
// vertices the face merge left with two edges can merge edges.
BodyShape mergeSameDomain(const BodyShape& in, const std::string& step, OpHistory& history) {
    const std::string own = step + ":";
    ShapeMap faces, edges;
    const std::vector<std::string> faceNames = namesByIndex(in.shape, in.faces, TopAbs_FACE, faces);
    TopExp::MapShapes(in.shape, TopAbs_EDGE, edges);
    AncestorMap edgeFaces;
    TopExp::MapShapesAndAncestors(in.shape, TopAbs_EDGE, TopAbs_FACE, edgeFaces);
    std::vector<TopoDS_Shape> keep;
    for (int i = 1; i <= edges.Extent(); ++i) {
        std::set<int> around;
        const int k = edgeFaces.FindIndex(edges(i));
        if (k > 0)
            for (const TopoDS_Shape& f : edgeFaces(k)) around.insert(faces.FindIndex(f));
        // Across this edge two faces may merge when one is the body's and one the extruded part's, or when both are pieces
        // of one face that the fuse cut apart (same baseName).
        std::vector<std::string> pair;
        for (const int j : around)
            if (j > 0) pair.push_back(faceNames[static_cast<std::size_t>(j - 1)]);
        const auto mine = [&](const std::string& n) { return n.rfind(own, 0) == 0; };
        const bool mayMerge = pair.size() == 2 && (mine(pair[0]) != mine(pair[1]) || baseName(pair[0]) == baseName(pair[1]));
        if (!mayMerge) keep.push_back(edges(i));
    }
    const BodyShape facesMerged = unifyPass(in, false, true, keep, step, history);
    return unifyPass(facesMerged, true, false, {}, step, history);
}

} // namespace

std::optional<protocol::FacePlane> facePlaneOf(const BodyShape& body, const Named& face) {
    return planeOfFace(faceInSolid(body, face));
}

ExtrudeOutcome extrudeFace(const BodyShape& source, const Named& named, const std::string& bodyId, const ExtrudeParams& p) {
    ExtrudeOutcome out;
    const std::string& f = p.featureId;
    if (auto zero = zeroDistanceProblem(p.distance, f)) {
        out.problem = std::move(*zero);
        return out;
    }
    try {
        const TopoDS_Face face = faceInSolid(source, named);
        const BRepAdaptor_Surface surface(face, true);
        if (surface.GetType() != GeomAbs_Plane) {
            out.problem = problem(protocol::problem::kFaceNotPlanar,
                                  "Extrusion " + f + ": the face " + named.name + " of body " + bodyId + " is not planar (" + surfaceKind(face) +
                                      "); only planar faces can be extruded.",
                                  {bodyId, named.name});
            return out;
        }
        const gp_Dir normal = outwardNormal(face, surface.Plane());

        const bool symmetric = p.extent == "symmetric";
        const double thickness = std::abs(p.distance);
        const gp_Vec n(normal);
        gp_Trsf move;
        if (symmetric) move.SetTranslation(n * (-thickness / 2.0));
        // A copy (also when nothing moves), so the prism shares no topology with the body and the body stays as it is.
        BRepBuilderAPI_Transform placed(face, move, true);
        if (!placed.IsDone()) {
            out.problem = problem(protocol::problem::kKernelFailed, "Extrusion " + f + ": the kernel could not copy the face " + named.name + ".");
            return out;
        }
        const TopoDS_Face base = TopoDS::Face(placed.Shape());
        const gp_Vec along = symmetric ? n * thickness : n * p.distance;
        BRepPrimAPI_MakePrism prism(base, along, false, true);
        if (!prism.IsDone()) {
            out.problem = problem(protocol::problem::kKernelFailed, "Extrusion " + f + ": the kernel did not build the prism.");
            return out;
        }

        ShapeMap sourceEdges, sourceVertices;
        const std::vector<std::string> edgeNames = namesByIndex(source.shape, source.edges, TopAbs_EDGE, sourceEdges);
        const std::vector<std::string> vertexNames = namesByIndex(source.shape, source.vertices, TopAbs_VERTEX, sourceVertices);
        const auto nameIn = [&](const ShapeMap& all, const std::vector<std::string>& names, const TopoDS_Shape& s, const char* what) {
            const int index = all.FindIndex(s);
            if (index <= 0 || names[static_cast<std::size_t>(index - 1)].empty())
                throw EngineError(protocol::err::kInternal, "Extrusion " + f + ": " + what + " of the face " + named.name + " has no name.");
            return names[static_cast<std::size_t>(index - 1)];
        };

        BodyShape body;
        body.shape = prism.Shape();
        body.history.step = f;
        body.faces.push_back({f + ":start", prism.FirstShape()});
        body.faces.push_back({f + ":end", prism.LastShape()});
        body.history.entries.push_back({named.name, "generated", {f + ":start", f + ":end"}});
        // The face's own parts in TopExp order; the names do not depend on that order, only the order of the lists does.
        ShapeMap faceEdges, faceVertices;
        TopExp::MapShapes(face, TopAbs_EDGE, faceEdges);
        TopExp::MapShapes(face, TopAbs_VERTEX, faceVertices);
        for (int i = 1; i <= faceEdges.Extent(); ++i) {
            const std::string en = nameIn(sourceEdges, edgeNames, faceEdges(i), "an edge");
            const TopoDS_Shape copy = placed.ModifiedShape(faceEdges(i));
            const NCollection_List<TopoDS_Shape>& gen = prism.Generated(copy);
            if (gen.Extent() != 1)
                throw EngineError(protocol::err::kInternal, "Extrusion " + f + ": the kernel generated " + std::to_string(gen.Extent()) +
                                                                " faces from the edge " + en + " instead of one.");
            body.faces.push_back({f + ":side:" + en, gen.First()});
            body.edges.push_back({f + ":start:" + en, prism.FirstShape(copy)});
            body.edges.push_back({f + ":end:" + en, prism.LastShape(copy)});
            body.history.entries.push_back({en, "generated", {f + ":side:" + en, f + ":start:" + en, f + ":end:" + en}});
        }
        for (int i = 1; i <= faceVertices.Extent(); ++i) {
            const std::string vn = nameIn(sourceVertices, vertexNames, faceVertices(i), "a vertex");
            const TopoDS_Shape copy = placed.ModifiedShape(faceVertices(i));
            const NCollection_List<TopoDS_Shape>& gen = prism.Generated(copy);
            if (gen.Extent() != 1)
                throw EngineError(protocol::err::kInternal, "Extrusion " + f + ": the kernel generated " + std::to_string(gen.Extent()) +
                                                                " edges from the vertex " + vn + " instead of one.");
            body.edges.push_back({f + ":lateral:" + vn, gen.First()});
            body.vertices.push_back({f + ":start:" + vn, prism.FirstShape(copy)});
            body.vertices.push_back({f + ":end:" + vn, prism.LastShape(copy)});
            body.history.entries.push_back({vn, "generated", {f + ":lateral:" + vn}});
        }
        verifyNames(body, "Extrusion " + f);

        GProp_GProps area;
        BRepGProp::SurfaceProperties(face, area);
        kernel::Expectation expect;
        expect.volume = area.Mass() * thickness;
        expect.faceCount = faceEdges.Extent() + 2;
        protocol::StepCheck check;
        out.problem = checkResult(kernel::inspectShape(body.shape), expect, "Extrusion " + f, check);
        out.check = check;
        if (!out.problem) out.body = std::move(body);
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        out.problem = problem(protocol::problem::kKernelFailed, "Extrusion " + f + ": the kernel failed (" + describeFailure() + ").");
    }
    return out;
}

ExtrudeOutcome joinInto(const BodyShape& target, const BodyShape& tool, const std::string& featureId, const std::string& targetId) {
    ExtrudeOutcome out;
    const std::string& f = featureId;
    const std::string label = "Extrusion " + f + " (join to body " + targetId + ")";
    try {
        NCollection_List<TopoDS_Shape> arguments, tools;
        arguments.Append(target.shape);
        tools.Append(tool.shape);
        // Non-destructive: the boolean must not touch the tolerances of its inputs, which are cached results of earlier
        // steps (the body of an earlier step stays exactly as it was).
        BRepAlgoAPI_Fuse fuse;
        fuse.SetArguments(arguments);
        fuse.SetTools(tools);
        fuse.SetNonDestructive(true);
        fuse.Build();
        if (!fuse.IsDone() || fuse.HasErrors()) {
            out.problem = problem(protocol::problem::kKernelFailed, label + ": the kernel did not fuse the extruded part (" + kernelErrors(fuse) + ").");
            return out;
        }
        TopoDS_Shape result = fuse.Shape();
        int solids = 0;
        TopoDS_Shape solid;
        for (TopExp_Explorer e(result, TopAbs_SOLID); e.More(); e.Next(), ++solids) solid = e.Current();
        if (solids == 1) result = solid;  // the fuse answers with a compound; the body is the solid itself

        const kernel::ShapeFacts facts = kernel::inspectShape(result);
        protocol::StepCheck check;
        check.valid = facts.valid;
        check.volume = facts.volume;
        check.faces = facts.faceCount;
        check.solids = facts.solidCount;
        out.check = check;
        if (!facts.valid) {
            out.problem = problem(protocol::problem::kResultInvalid, label + ": the result is not a valid solid (" + facts.faults + ").");
            return out;
        }
        if (facts.solidCount != 1) {
            out.problem = problem(protocol::problem::kJoinDisjoint,
                                  label + ": the extruded part does not touch the body, so the result has " + std::to_string(facts.solidCount) +
                                      " separate solids instead of one.",
                                  {targetId});
            out.problem->values = std::map<std::string, double>{{"solids", static_cast<double>(facts.solidCount)}};
            return out;
        }
        const double targetVolume = volumeOf(target.shape);
        const double toolVolume = volumeOf(tool.shape);
        if (!(facts.volume - targetVolume > 1e-6 * toolVolume)) {
            out.problem = problem(protocol::problem::kJoinAddsNothing,
                                  label + ": the extruded part lies inside the body; the join adds no material (volume " + exactText(facts.volume) +
                                      " mm^3, body before " + exactText(targetVolume) + " mm^3).",
                                  {targetId});
            out.problem->values = std::map<std::string, double>{{"volume", facts.volume}, {"targetVolume", targetVolume}};
            return out;
        }
        // Independent of the fuse: inclusion-exclusion with the common volume of the two inputs.
        BRepAlgoAPI_Common common;
        common.SetArguments(arguments);
        common.SetTools(tools);
        common.SetNonDestructive(true);
        common.Build();
        if (!common.IsDone() || common.HasErrors()) {
            out.problem = problem(protocol::problem::kKernelFailed,
                                  label + ": the kernel did not compute the common volume for the check (" + kernelErrors(common) + ").");
            return out;
        }
        kernel::Expectation expect;
        expect.volume = targetVolume + toolVolume - volumeOf(common.Shape());
        out.problem = checkResult(facts, expect, label, check);
        out.check = check;
        if (out.problem) return out;

        // Names on the fused result (the body's first, so it wins where its parts and the extruded part's become one),
        // then the merge of faces on one surface and edges on one curve, each with its own history.
        OpHistory history;
        history.step = f;
        history.entries = tool.history.entries;
        BodyShape inputs;
        inputs.faces = target.faces;
        inputs.faces.insert(inputs.faces.end(), tool.faces.begin(), tool.faces.end());
        inputs.edges = target.edges;
        inputs.edges.insert(inputs.edges.end(), tool.edges.begin(), tool.edges.end());
        inputs.vertices = target.vertices;
        inputs.vertices.insert(inputs.vertices.end(), tool.vertices.begin(), tool.vertices.end());
        const auto gone = [&](const TopoDS_Shape& s) { return fuse.IsDeleted(s); };
        const auto modifiedOf = [&](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& { return fuse.Modified(s); };
        const BodyShape fused = carryBody(result, inputs, gone, modifiedOf, f, true, history);
        verifyNames(fused, label);
        BodyShape body = mergeSameDomain(fused, f, history);
        body.history = std::move(history);

        // Every check again on the merged result: the merge may only join faces and edges, never change the solid.
        const kernel::ShapeFacts merged = kernel::inspectShape(body.shape);
        protocol::StepCheck mergedCheck;
        out.problem = checkResult(merged, expect, label + " after merging faces", mergedCheck);
        out.check = mergedCheck;
        if (out.problem) return out;
        if (merged.faceCount > facts.faceCount || body.edges.size() > fused.edges.size() || body.vertices.size() > fused.vertices.size()) {
            out.problem = problem(protocol::problem::kResultImplausible, label + ": merging faces gave " + std::to_string(merged.faceCount) +
                                                                             " faces from " + std::to_string(facts.faceCount) +
                                                                             "; a merge can only make fewer faces, edges and vertices.");
            out.problem->values = std::map<std::string, double>{{"volume", merged.volume},
                                                                 {"expectedVolume", *expect.volume},
                                                                 {"faces", static_cast<double>(merged.faceCount)},
                                                                 {"solids", static_cast<double>(merged.solidCount)}};
            return out;
        }
        verifyNames(body, label);
        out.body = std::move(body);
    } catch (const EngineError&) {
        throw;
    } catch (const NamingLost& e) {
        out.problem = problem(protocol::problem::kKernelFailed, label + ": " + e.what() + ".");
    } catch (const Standard_Failure&) {
        out.problem = problem(protocol::problem::kKernelFailed, label + ": the kernel failed (" + describeFailure() + ").");
    }
    return out;
}

MeshedBody meshBody(const BodyShape& body, const std::string& bodyId, const std::string& featureId, const std::string& meshKey, DisplayAccuracy accuracy) {
    MeshedBody out;
    auto t0 = Clock::now();
    const MeshQuality quality = meshQuality(accuracy);
    BRepMesh_IncrementalMesh mesher(body.shape, quality.deflection, false, quality.angleDeg * std::numbers::pi / 180.0, false);
    out.meshMs = msSince(t0);
    t0 = Clock::now();

    std::vector<float> pos, nrm, edgePts;
    std::vector<std::uint32_t> idx, triFace;
    protocol::BodyResult& info = out.info;
    // The named faces come from the prism builder; their orientation inside the solid (which decides which side is
    // outside) is the one the solid itself has.
    ShapeMap solidFaces;
    TopExp::MapShapes(body.shape, TopAbs_FACE, solidFaces);
    for (const Named& n : body.faces) {
        const TopoDS_Face face = TopoDS::Face(solidFaces.FindKey(solidFaces.FindIndex(n.shape)));
        protocol::BodyFace bf;
        bf.name = n.name;
        bf.surface = surfaceKind(face);
        bf.triangleStart = static_cast<std::int64_t>(triFace.size());
        TopLoc_Location loc;
        const occ::handle<Poly_Triangulation>& tri = BRep_Tool::Triangulation(face, loc);
        if (!tri.IsNull()) {
            BRepLib_ToolTriangulatedShape::ComputeNormals(face, tri);
            const gp_Trsf tr = loc.Transformation();
            const bool rev = face.Orientation() == TopAbs_REVERSED;
            const auto base = static_cast<std::uint32_t>(pos.size() / 3);
            for (int k = 1; k <= tri->NbNodes(); ++k) {
                gp_Pnt pt = tri->Node(k);
                gp_Dir nd = tri->Normal(k);
                if (!loc.IsIdentity()) {
                    pt.Transform(tr);
                    nd.Transform(tr);
                }
                if (rev) nd.Reverse();
                for (double c : {pt.X(), pt.Y(), pt.Z()}) pos.push_back(static_cast<float>(c));
                for (double c : {nd.X(), nd.Y(), nd.Z()}) nrm.push_back(static_cast<float>(c));
            }
            const auto faceIndex = static_cast<std::uint32_t>(info.faces.size());
            for (int t = 1; t <= tri->NbTriangles(); ++t) {
                int a = 0, b = 0, c = 0;
                tri->Triangle(t).Get(a, b, c);
                if (rev) std::swap(b, c);  // counter-clockwise seen from outside
                idx.push_back(base + static_cast<std::uint32_t>(a - 1));
                idx.push_back(base + static_cast<std::uint32_t>(b - 1));
                idx.push_back(base + static_cast<std::uint32_t>(c - 1));
                triFace.push_back(faceIndex);
            }
        }
        bf.triangleCount = static_cast<std::int64_t>(triFace.size()) - bf.triangleStart;
        if (auto plane = planeOfFace(face)) bf.plane = std::move(*plane);
        info.faces.push_back(bf);
    }

    // Visible edges as polylines from the edge polygons on a face triangulation, so they match the shaded mesh.
    // Seams (the closed edge of a cylinder) are left out.
    AncestorMap edgeFaces;
    TopExp::MapShapesAndAncestors(body.shape, TopAbs_EDGE, TopAbs_FACE, edgeFaces);
    for (const Named& n : body.edges) {
        const TopoDS_Edge edge = TopoDS::Edge(n.shape);
        if (BRep_Tool::Degenerated(edge)) continue;
        const int k = edgeFaces.FindIndex(edge);
        if (k <= 0 || edgeFaces(k).IsEmpty()) continue;
        const TopoDS_Face face = TopoDS::Face(edgeFaces(k).First());
        if (BRep_Tool::IsClosed(edge, face)) continue;
        TopLoc_Location loc;
        const occ::handle<Poly_Triangulation>& tri = BRep_Tool::Triangulation(face, loc);
        if (tri.IsNull()) continue;
        const occ::handle<Poly_PolygonOnTriangulation>& poly = BRep_Tool::PolygonOnTriangulation(edge, tri, loc);
        if (poly.IsNull()) continue;
        const gp_Trsf tr = loc.Transformation();
        protocol::BodyEdge be;
        be.name = n.name;
        be.pointStart = static_cast<std::int64_t>(edgePts.size() / 3);
        const auto& nodes = poly->Nodes();
        for (int j = nodes.Lower(); j <= nodes.Upper(); ++j) {
            gp_Pnt pt = tri->Node(nodes(j));
            if (!loc.IsIdentity()) pt.Transform(tr);
            for (double c : {pt.X(), pt.Y(), pt.Z()}) edgePts.push_back(static_cast<float>(c));
        }
        be.pointCount = static_cast<std::int64_t>(edgePts.size() / 3) - be.pointStart;
        info.edges.push_back(be);
    }

    PayloadWriter w;
    info.mesh.vertexCount = static_cast<std::int64_t>(pos.size() / 3);
    info.mesh.triangleCount = static_cast<std::int64_t>(triFace.size());
    info.mesh.edgePointCount = static_cast<std::int64_t>(edgePts.size() / 3);
    info.mesh.positions = w.add(pos);
    info.mesh.normals = w.add(nrm);
    info.mesh.indices = w.add(idx);
    info.mesh.triangleFace = w.add(triFace);
    info.mesh.edgePoints = w.add(edgePts);
    out.block = std::move(w.bytes());

    GProp_GProps vp, sp;
    BRepGProp::VolumeProperties(body.shape, vp);
    BRepGProp::SurfaceProperties(body.shape, sp);
    Bnd_Box bb;
    BRepBndLib::AddOptimal(body.shape, bb, false, false);
    double x0 = 0, y0 = 0, z0 = 0, x1 = 0, y1 = 0, z1 = 0;
    bb.Get(x0, y0, z0, x1, y1, z1);
    info.bodyId = bodyId;
    info.featureId = featureId;
    info.meshKey = meshKey;
    info.preview = false;
    info.volume = vp.Mass();
    info.area = sp.Mass();
    info.bbox.min.x = x0;
    info.bbox.min.y = y0;
    info.bbox.min.z = z0;
    info.bbox.max.x = x1;
    info.bbox.max.y = y1;
    info.bbox.max.z = z1;
    out.encodeMs = msSince(t0);
    return out;
}

} // namespace hc::model
