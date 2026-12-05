#include "features/thicken_ops.hpp"

#include "features/feature.hpp"
#include "kernel/interrupt.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_Copy.hxx>
#include <BRepGProp.hxx>
#include <BRepGProp_Face.hxx>
#include <BRepLProp_CLProps.hxx>
#include <BRepLProp_SLProps.hxx>
#include <BRepLib.hxx>
#include <BRepOffset_MakeOffset.hxx>
#include <BRepTools.hxx>
#include <BRepTopAdaptor_FClass2d.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <GProp_GProps.hxx>
#include <GeomAbs_CurveType.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <NCollection_IndexedDataMap.hxx>
#include <NCollection_List.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Shell.hxx>
#include <TopoDS_Solid.hxx>
#include <gp_Pnt2d.hxx>

#include <algorithm>
#include <cmath>
#include <map>
#include <set>

namespace hc::features::thicken {

using model::BodyShape;
using model::Named;
using model::detail::exactText;
using model::detail::ShapeMap;

namespace {

// A thickness that gets this close to the radius of curvature on the side it grows to is refused: the kernel gives a plausible but
// wrong solid beyond it and an invalid one at it (measured: a cylinder of radius 2 offset inward by 3 gave a volume of 94.2 instead
// of nothing, by 2 an invalid solid, by 1.9 the right one).
constexpr double kCollapseShare = 1.0 - 1e-4;
// Points per direction of the curvature sample of a curved face (inside the face only).
constexpr int kBendGrid = 9;
// Points along a curved edge.
constexpr int kEdgeSamples = 9;

double areaOf(const TopoDS_Shape& face) {
    GProp_GProps props;
    if (kernel::hasFreeForm(face)) BRepGProp::SurfaceProperties(face, props, 1e-9);
    else BRepGProp::SurfaceProperties(face, props);
    return props.Mass();
}

// The largest curvature of a curved edge (an edge of a face meeting another one at an angle bends the mitre with it).
double edgeBend(const TopoDS_Edge& edge) {
    if (BRep_Tool::Degenerated(edge)) return 0.0;
    const BRepAdaptor_Curve curve(edge);
    if (curve.GetType() == GeomAbs_Line) return 0.0;
    double worst = 0.0;
    const double a = curve.FirstParameter(), b = curve.LastParameter();
    if (!std::isfinite(a) || !std::isfinite(b)) return 0.0;
    for (int i = 0; i < kEdgeSamples; ++i) {
        const double u = a + (b - a) * (i + 0.5) / kEdgeSamples;
        BRepLProp_CLProps props(curve, u, 2, Precision::Confusion());
        if (props.IsTangentDefined()) worst = std::max(worst, std::abs(props.Curvature()));
    }
    return worst;
}

// The faces of the selection that touch along an edge, as groups (indexes into the list), in the order of their first face. A
// closed surface's seam joins a face with itself, which changes nothing.
std::vector<std::vector<std::size_t>> groupsOf(const std::vector<TopoDS_Face>& faces) {
    std::vector<std::size_t> parent(faces.size());
    for (std::size_t i = 0; i < parent.size(); ++i) parent[i] = i;
    const auto root = [&](std::size_t i) {
        while (parent[i] != i) i = parent[i] = parent[parent[i]];
        return i;
    };
    ShapeMap seen;
    std::vector<std::size_t> owner;
    for (std::size_t i = 0; i < faces.size(); ++i)
        for (TopExp_Explorer ex(faces[i], TopAbs_EDGE); ex.More(); ex.Next()) {
            if (BRep_Tool::Degenerated(TopoDS::Edge(ex.Current()))) continue;
            const int at = seen.Add(ex.Current());
            if (static_cast<std::size_t>(at) > owner.size()) {
                owner.push_back(i);
            } else {
                const std::size_t a = root(owner[static_cast<std::size_t>(at - 1)]), b = root(i);
                if (a != b) parent[std::max(a, b)] = std::min(a, b);
            }
        }
    std::map<std::size_t, std::vector<std::size_t>> byRoot;
    for (std::size_t i = 0; i < faces.size(); ++i) byRoot[root(i)].push_back(i);
    std::vector<std::vector<std::size_t>> out;
    for (auto& [r, members] : byRoot) out.push_back(std::move(members));
    std::sort(out.begin(), out.end(), [](const auto& a, const auto& b) { return a.front() < b.front(); });
    return out;
}

const char* offsetErrorText(BRepOffset_Error error) {
    switch (error) {
    case BRepOffset_BadNormalsOnGeometry: return "the kernel finds no normal on one of the faces";
    case BRepOffset_C0Geometry: return "one of the faces is not smooth (it has a kink)";
    case BRepOffset_NullOffset: return "the offset is zero";
    case BRepOffset_NotConnectedShell: return "the faces are not connected";
    case BRepOffset_CannotTrimEdges:
    case BRepOffset_CannotFuseVertices:
    case BRepOffset_CannotExtentEdge: return "the offset faces cannot be joined at the edges of the faces (the thickness is too large for them)";
    case BRepOffset_MixedConnectivity: return "two faces meet partly smoothly and partly at an angle along one edge";
    default: return "the kernel gives no reason";
    }
}

// Gives the name to the parts (faces of the result that have no name yet); more than one part: each takes #1, #2 ... by position.
// Returns the names given, in position order.
std::vector<std::string> nameParts(const std::vector<TopoDS_Shape>& parts, const std::string& name, const ShapeMap& all, std::vector<std::string>& nameAt) {
    std::vector<TopoDS_Shape> fresh;
    for (const TopoDS_Shape& s : parts) {
        const int at = all.FindIndex(s);
        if (at > 0 && nameAt[static_cast<std::size_t>(at - 1)].empty() &&
            std::none_of(fresh.begin(), fresh.end(), [&](const TopoDS_Shape& f) { return f.IsSame(s); }))
            fresh.push_back(s);
    }
    if (fresh.size() > 1)
        std::stable_sort(fresh.begin(), fresh.end(), [](const TopoDS_Shape& a, const TopoDS_Shape& b) {
            return model::detail::placedBefore(model::detail::centreOf(a), model::detail::centreOf(b));
        });
    std::vector<std::string> given;
    for (std::size_t i = 0; i < fresh.size(); ++i) {
        const std::string text = fresh.size() == 1 ? name : name + "#" + std::to_string(i + 1);
        nameAt[static_cast<std::size_t>(all.FindIndex(fresh[i]) - 1)] = text;
        given.push_back(text);
    }
    return given;
}

// One connected group of faces thickened: the solid, its names and the figures the plausibility check needs.
struct Built {
    std::optional<protocol::Problem> problem;
    TopoDS_Solid solid;
    std::vector<Named> faces, edges, vertices;
    std::vector<model::OpHistory::Entry> history;
    double baseArea = 0.0, offsetArea = 0.0;
};

struct GroupInput {
    std::vector<TopoDS_Face> faces;                 // as the body holds them (orientation in the solid)
    std::vector<std::string> faceNames;             // their persistent names
    const std::vector<std::string>* edgeNameAt;     // names of the body's edges by index in `bodyEdges`
    const ShapeMap* bodyEdges;
};

Built buildGroup(const GroupInput& in, const Params& p, const std::string& what) {
    Built out;
    const std::string& f = p.step;
    kernel::Interrupt interrupt(p.cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped(what); };
    const auto fail = [&](const std::string& message, std::vector<std::string> refs = {}) {
        out.problem = makeProblem(protocol::problem::kThickenFailed, what + ": " + message, std::move(refs));
        return std::move(out);
    };

    // The shell of the faces, copied: the body's geometry is not ours to touch. The faces share the body's edges, so no sewing.
    TopoDS_Shell shell;
    BRep_Builder builder;
    builder.MakeShell(shell);
    for (const TopoDS_Face& face : in.faces) builder.Add(shell, face);
    BRepBuilderAPI_Copy copy(shell, true, false);
    stopHere();
    const TopoDS_Shape copied = copy.Shape();

    // Free edges of the faces: the ones that only one face holds (a seam is held twice by its own face; poles are degenerate).
    std::vector<TopoDS_Edge> freeEdges;
    {
        ShapeMap edges;
        std::vector<int> count;
        for (const TopoDS_Face& face : in.faces)
            for (TopExp_Explorer ex(face, TopAbs_EDGE); ex.More(); ex.Next()) {
                const TopoDS_Edge edge = TopoDS::Edge(ex.Current());
                if (BRep_Tool::Degenerated(edge)) continue;
                const int at = edges.Add(edge);
                if (static_cast<std::size_t>(at) > count.size()) count.push_back(0);
                ++count[static_cast<std::size_t>(at - 1)];
            }
        for (int i = 1; i <= edges.Extent(); ++i)
            if (count[static_cast<std::size_t>(i - 1)] == 1) freeEdges.push_back(TopoDS::Edge(edges(i)));
    }

    // The kernel: with both sides the shell is moved half the thickness against its normals first, then thickened by all of it.
    const bool both = p.side == "both";
    const double distance = p.side == "inside" ? -p.thickness : p.thickness;
    BRepOffset_MakeOffset shift, thick;
    TopoDS_Shape thickInput = copied;
    try {
        if (both) {
            shift.Initialize(copied, -p.thickness / 2.0, 1e-4, BRepOffset_Skin, true, false, GeomAbs_Intersection, false, false);
            shift.MakeOffsetShape(interrupt.range());
            stopHere();
            if (!shift.IsDone()) return fail(std::string("the faces cannot be moved half the thickness to the other side (") + offsetErrorText(shift.Error()) + ").", {p.bodyId});
            thickInput = shift.Shape();
        }
        thick.Initialize(thickInput, both ? p.thickness : distance, 1e-4, BRepOffset_Skin, true, false, GeomAbs_Intersection, true, false);
        thick.MakeThickSolid(interrupt.range());
        stopHere();
        if (!thick.IsDone()) return fail(std::string("the faces cannot be thickened by ") + exactText(p.thickness) + " mm (" + offsetErrorText(thick.Error()) + ").", {p.bodyId});
    } catch (const Standard_Failure&) {
        stopHere();
        return fail("the kernel failed while thickening (" + model::detail::describeFailure() + ").", {p.bodyId});
    }

    // One solid; a hollow result (a closed set of faces) is one solid with an inner shell.
    std::vector<TopoDS_Shape> solids;
    for (TopExp_Explorer ex(thick.Shape(), TopAbs_SOLID); ex.More(); ex.Next()) solids.push_back(ex.Current());
    if (solids.size() != 1) return fail(std::string("the kernel built ") + std::to_string(solids.size()) + " solids instead of one.", {p.bodyId});
    out.solid = TopoDS::Solid(solids.front());
    // The offset in the direction of the normal comes back with its shell turned inward (a negative volume); turn it right.
    if (!BRepLib::OrientClosedSolid(out.solid)) return fail("the solid the kernel built cannot be oriented.", {p.bodyId});
    stopHere();

    ShapeMap faces, edges, vertices;
    TopExp::MapShapes(out.solid, TopAbs_FACE, faces);
    TopExp::MapShapes(out.solid, TopAbs_EDGE, edges);
    TopExp::MapShapes(out.solid, TopAbs_VERTEX, vertices);
    std::vector<std::string> faceNames(static_cast<std::size_t>(faces.Extent())), edgeNames(static_cast<std::size_t>(edges.Extent())),
        vertexNames(static_cast<std::size_t>(vertices.Extent()));

    // The faces: what the history says each selected face became.
    std::set<int> baseIndex, offsetIndex;
    for (std::size_t i = 0; i < in.faces.size(); ++i) {
        const std::string& source = in.faceNames[i];
        const TopoDS_Shape start = copy.ModifiedShape(in.faces[i]);
        std::vector<TopoDS_Shape> base, offset;
        if (both) {
            for (const TopoDS_Shape& s : shift.Generated(start)) base.push_back(s);
        } else {
            base.push_back(start);
        }
        for (const TopoDS_Shape& b : base)
            for (const TopoDS_Shape& o : thick.Generated(b))
                if (o.ShapeType() == TopAbs_FACE) offset.push_back(o);
        const auto baseNames = nameParts(base, f + ":base:" + source, faces, faceNames);
        const auto offsetNames = nameParts(offset, f + ":offset:" + source, faces, faceNames);
        if (baseNames.empty() || offsetNames.empty())
            return fail("the kernel gave no " + std::string(baseNames.empty() ? "base" : "offset") + " face for the face " + source +
                            "; the thickness does not fit this face.",
                        {p.bodyId, source});
        for (const TopoDS_Shape& s : base) baseIndex.insert(faces.FindIndex(s));
        for (const TopoDS_Shape& s : offset) offsetIndex.insert(faces.FindIndex(s));
        std::vector<std::string> made = baseNames;
        made.insert(made.end(), offsetNames.begin(), offsetNames.end());
        out.history.push_back({source, "generated", std::move(made)});
    }
    baseIndex.erase(0);
    offsetIndex.erase(0);

    // The walls: along every free edge the one face of the result that is neither base nor offset.
    NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher> around;
    TopExp::MapShapesAndAncestors(out.solid, TopAbs_EDGE, TopAbs_FACE, around);
    for (const TopoDS_Edge& edge : freeEdges) {
        const int at = in.bodyEdges->FindIndex(edge);
        if (at <= 0 || (*in.edgeNameAt)[static_cast<std::size_t>(at - 1)].empty())
            throw EngineError(protocol::err::kInternal, what + ": an edge of the selected faces has no name on its body.");
        const std::string& edgeName = (*in.edgeNameAt)[static_cast<std::size_t>(at - 1)];
        const TopoDS_Shape start = copy.ModifiedShape(edge);
        std::vector<TopoDS_Shape> ends;
        if (both) {
            for (const TopoDS_Shape& s : shift.Generated(start)) ends.push_back(s);
        } else {
            ends.push_back(start);
        }
        std::vector<TopoDS_Shape> walls;
        for (const TopoDS_Shape& e : ends) {
            const int k = around.FindIndex(e);
            if (k <= 0) continue;
            for (const TopoDS_Shape& a : around(k)) {
                const int index = faces.FindIndex(a);
                if (index > 0 && !baseIndex.count(index) && !offsetIndex.count(index)) walls.push_back(a);
            }
        }
        const auto names = nameParts(walls, f + ":wall:" + edgeName, faces, faceNames);
        if (!names.empty()) out.history.push_back({edgeName, "generated", names});
    }

    // Everything else, named after the neighbours (a wall the kernel gave no edge for, the edges and corners of the result).
    const ShapeMap none;
    model::OpHistory scratch;
    naming::nameTheRest(out.solid, TopAbs_FACE, TopAbs_SHAPE, faces, faceNames, none, {}, f + ":face", scratch);
    naming::nameTheRest(out.solid, TopAbs_EDGE, TopAbs_FACE, edges, edgeNames, faces, faceNames, f + ":edge", scratch);
    naming::nameTheRest(out.solid, TopAbs_VERTEX, TopAbs_EDGE, vertices, vertexNames, edges, edgeNames, f + ":vertex", scratch);
    for (const auto& entry : scratch.entries) out.history.push_back(entry);
    for (int i = 1; i <= faces.Extent(); ++i) out.faces.push_back({faceNames[static_cast<std::size_t>(i - 1)], faces(i)});
    for (int i = 1; i <= edges.Extent(); ++i) out.edges.push_back({edgeNames[static_cast<std::size_t>(i - 1)], edges(i)});
    for (int i = 1; i <= vertices.Extent(); ++i) out.vertices.push_back({vertexNames[static_cast<std::size_t>(i - 1)], vertices(i)});

    for (const int index : baseIndex) out.baseArea += areaOf(faces(index));
    for (const int index : offsetIndex) out.offsetArea += areaOf(faces(index));
    stopHere();
    return out;
}

} // namespace

Bend bendOf(const TopoDS_Face& face, int growth) {
    Bend out;
    const BRepAdaptor_Surface surface(face);
    if (surface.GetType() == GeomAbs_Plane) return out;
    double u0 = 0, u1 = 0, v0 = 0, v1 = 0;
    BRepTools::UVBounds(face, u0, u1, v0, v1);
    if (!std::isfinite(u0) || !std::isfinite(u1) || !std::isfinite(v0) || !std::isfinite(v1)) return out;
    BRepTopAdaptor_FClass2d inside(face, Precision::Confusion());
    BRepGProp_Face outward(face);
    for (int i = 0; i < kBendGrid; ++i)
        for (int j = 0; j < kBendGrid; ++j) {
            // Inner points of the range only: a pole of a sphere has no curvature to ask for.
            const double u = u0 + (u1 - u0) * (i + 0.5) / kBendGrid, v = v0 + (v1 - v0) * (j + 0.5) / kBendGrid;
            if (inside.Perform(gp_Pnt2d(u, v)) != TopAbs_IN) continue;
            BRepLProp_SLProps props(surface, u, v, 2, Precision::Confusion());
            if (!props.IsNormalDefined() || !props.IsCurvatureDefined()) continue;
            gp_Pnt at;
            gp_Vec n;
            outward.Normal(u, v, at, n);
            if (n.Magnitude() < Precision::Confusion()) continue;
            // The curvatures are measured against the surface's own normal; the face's outward normal can be the opposite one. The
            // centre of a curvature lies on the side of the normal when it is positive, so moving along the outward normal by `growth`
            // goes toward the centre when growth * (alignment) * curvature is positive.
            const double alignment = props.Normal().Dot(gp_Dir(n)) >= 0.0 ? 1.0 : -1.0;
            for (const double k : {props.MaxCurvature(), props.MinCurvature()}) {
                out.any = std::max(out.any, std::abs(k));
                if (growth != 0) out.toward = std::max(out.toward, growth * alignment * k);
            }
        }
    return out;
}

Outcome thickenFaces(const BodyShape& body, const std::vector<const Named*>& named, const Params& p, const std::string& what) {
    Outcome out;
    if (named.empty()) throw EngineError(protocol::err::kInternal, what + ": no face to thicken.");
    if (!(p.thickness > 0.0) || !std::isfinite(p.thickness)) throw EngineError(protocol::err::kInternal, what + ": the thickness is not greater than 0.");
    const int growth = p.side == "outside" ? 1 : p.side == "inside" ? -1 : 0;
    const double reach = p.side == "both" ? p.thickness / 2.0 : p.thickness;

    std::vector<TopoDS_Face> faces;
    std::vector<std::string> names;
    for (const Named* n : named) {
        faces.push_back(model::detail::faceInSolid(body, *n));
        names.push_back(n->name);
    }

    // A thickness the curvature of a face does not allow, found before the kernel gives a wrong solid for it.
    double bend = 0.0;
    bool flat = true;
    for (std::size_t i = 0; i < faces.size(); ++i) {
        if (p.cancelled && p.cancelled()) throw EngineError(protocol::err::kCancelled, what + " was cancelled.");
        const Bend b = bendOf(faces[i], growth);
        if (BRepAdaptor_Surface(faces[i]).GetType() != GeomAbs_Plane) flat = false;
        const double worst = growth == 0 ? b.any : b.toward;
        bend = std::max(bend, b.any);
        if (worst > 0.0 && reach * worst >= kCollapseShare) {
            const double radius = 1.0 / worst;
            out.problem = makeProblem(protocol::problem::kThickenFailed,
                                      what + ": the face " + names[i] + " curves with a radius of " + exactText(radius) + " mm toward the side the thickness grows to, so " +
                                          (growth == 0 ? "half of the thickness" : "the thickness") + " must stay below " + exactText(radius) + " mm there; it is " +
                                          exactText(reach) + " mm.",
                                      {p.bodyId, names[i]});
            return out;
        }
        for (TopExp_Explorer ex(faces[i], TopAbs_EDGE); ex.More(); ex.Next()) {
            const double e = edgeBend(TopoDS::Edge(ex.Current()));
            if (e > 0.0) flat = false;
            bend = std::max(bend, e);
        }
    }

    // Vertices where three or more of the selected faces meet: the mean of the two areas misses the volume of such a corner by a share of
    // thickness^3 (a mitred cube corner: half of it), which the plausibility check has to allow.
    int cornerCount = 0;
    {
        ShapeMap corners;
        std::map<int, std::set<std::size_t>> touching;
        for (std::size_t i = 0; i < faces.size(); ++i)
            for (TopExp_Explorer ex(faces[i], TopAbs_VERTEX); ex.More(); ex.Next()) touching[corners.Add(ex.Current())].insert(i);
        for (const auto& entry : touching)
            if (entry.second.size() >= 3) ++cornerCount;
    }

    ShapeMap bodyEdges;
    const std::vector<std::string> edgeNameAt = model::detail::namesByIndex(body.shape, body.edges, TopAbs_EDGE, bodyEdges);

    BodyShape tool;
    tool.history.step = p.step;
    std::vector<TopoDS_Solid> solids;
    double baseArea = 0.0, offsetArea = 0.0;
    for (const std::vector<std::size_t>& group : groupsOf(faces)) {
        GroupInput in;
        for (const std::size_t i : group) {
            in.faces.push_back(faces[i]);
            in.faceNames.push_back(names[i]);
        }
        in.edgeNameAt = &edgeNameAt;
        in.bodyEdges = &bodyEdges;
        Built built = buildGroup(in, p, what);
        if (built.problem) {
            out.problem = std::move(built.problem);
            return out;
        }
        solids.push_back(built.solid);
        baseArea += built.baseArea;
        offsetArea += built.offsetArea;
        for (Named& n : built.faces) tool.faces.push_back(std::move(n));
        for (Named& n : built.edges) tool.edges.push_back(std::move(n));
        for (Named& n : built.vertices) tool.vertices.push_back(std::move(n));
        for (auto& e : built.history) tool.history.entries.push_back(std::move(e));
    }
    if (solids.size() == 1) {
        tool.shape = solids.front();
    } else {
        TopoDS_Compound compound;
        BRep_Builder builder;
        builder.MakeCompound(compound);
        for (const TopoDS_Solid& s : solids) builder.Add(compound, s);
        tool.shape = compound;
    }

    // The solid between a base and an offset surface holds the area of the surfaces in between, which grows (or shrinks) steadily
    // from one to the other: with flat faces and straight edges exactly, so the mean of both areas times the thickness is its
    // volume. Curved faces and edges bend that growth; the error of the mean is at most (thickness x curvature)^2 / 6 of the volume
    // (the area of the surface at a distance s is a quadratic in s whose last coefficient the curvatures bound), taken with some room.
    out.expect.volume = p.thickness * (baseArea + offsetArea) / 2.0;
    out.expect.relativeTolerance = flat ? 1e-5 : 2e-4 + (p.thickness * bend) * (p.thickness * bend) / 4.0;
    // Each corner of three or more faces: up to 2 x thickness^3 (a right-angled one is 0.5 x), with the volume as the measure.
    if (cornerCount > 0 && *out.expect.volume > 0.0) out.expect.relativeTolerance += cornerCount * 2.0 * p.thickness * p.thickness * p.thickness / *out.expect.volume;
    out.expect.solidCount = static_cast<int>(solids.size());
    out.tool = std::move(tool);
    return out;
}

} // namespace hc::features::thicken
