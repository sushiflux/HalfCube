#include "features/thicken_ops.hpp"

#include "features/feature.hpp"
#include "features/thicken_pieces.hpp"
#include "kernel/interrupt.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"
#include "naming/edge_direction.hpp"
#include "naming/face_direction.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Common.hxx>
#include <BRepBndLib.hxx>
#include <BRepGProp.hxx>
#include <BRepGProp_Face.hxx>
#include <BRepLProp_CLProps.hxx>
#include <BRepLProp_SLProps.hxx>
#include <BRepTools.hxx>
#include <BRepTopAdaptor_FClass2d.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <GProp_GProps.hxx>
#include <GeomAbs_CurveType.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <NCollection_List.hxx>
#include <Precision.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Edge.hxx>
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
// The solids of two groups of faces overlap when they share more than this of the smaller one.
constexpr double kSharedShare = 1e-7;
// How close the volume is to the one worked out from the faces, where that is exact.
constexpr double kExactShare = 1e-6;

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
    std::optional<double> volume;  // worked out from the faces; nothing when unknown
    double slack = 0.0;
};

struct GroupInput {
    std::vector<TopoDS_Face> faces;                 // as the body holds them (orientation in the solid)
    std::vector<std::string> faceNames;             // their persistent names
    const std::vector<std::string>* edgeNameAt;     // names of the body's edges by index in `bodyEdges`
    const ShapeMap* bodyEdges;
};

ThickParams thickParams(const Params& p, const std::string& what) {
    ThickParams tp;
    tp.thickness = p.thickness;
    tp.growth = p.side == "inside" ? -1.0 : 1.0;
    tp.both = p.side == "both";
    tp.what = what;
    return tp;
}

Built buildGroup(const GroupInput& in, const Params& p, const std::string& what) {
    Built out;
    const std::string& f = p.step;
    kernel::Interrupt interrupt(p.cancelled);

    const ThickSet made = thickenSet(in.faces, thickParams(p, what), interrupt);
    if (!made.failure.empty()) {
        out.problem = makeProblem(protocol::problem::kThickenFailed, what + ": " + made.failure, {p.bodyId});
        return out;
    }
    out.solid = made.solid;
    out.volume = made.volume;
    out.slack = made.slack;

    ShapeMap faces, edges, vertices;
    TopExp::MapShapes(out.solid, TopAbs_FACE, faces);
    TopExp::MapShapes(out.solid, TopAbs_EDGE, edges);
    TopExp::MapShapes(out.solid, TopAbs_VERTEX, vertices);
    std::vector<std::string> faceNames(static_cast<std::size_t>(faces.Extent())), edgeNames(static_cast<std::size_t>(edges.Extent())),
        vertexNames(static_cast<std::size_t>(vertices.Extent()));

    // The faces each selected face became.
    std::set<int> baseIndex, offsetIndex;
    for (std::size_t i = 0; i < in.faces.size(); ++i) {
        const std::string& source = in.faceNames[i];
        const auto baseNames = nameParts(made.base[i], f + ":base:" + source, faces, faceNames);
        const auto offsetNames = nameParts(made.offset[i], f + ":offset:" + source, faces, faceNames);
        if (baseNames.empty() || offsetNames.empty()) {
            out.problem = makeProblem(protocol::problem::kThickenFailed,
                                      what + ": the kernel gave no " + std::string(baseNames.empty() ? "base" : "offset") + " face for the face " + source +
                                          "; the thickness does not fit this face.",
                                      {p.bodyId, source});
            return out;
        }
        for (const TopoDS_Shape& s : made.base[i]) baseIndex.insert(faces.FindIndex(s));
        for (const TopoDS_Shape& s : made.offset[i]) offsetIndex.insert(faces.FindIndex(s));
        std::vector<std::string> names = baseNames;
        names.insert(names.end(), offsetNames.begin(), offsetNames.end());
        out.history.push_back({source, "generated", std::move(names)});
    }
    baseIndex.erase(0);
    offsetIndex.erase(0);

    // The walls along the free edges, and the steps at the ends of edges between two selected faces.
    const auto nameAlong = [&](const std::vector<AlongEdge>& list, const char* role) {
        for (const AlongEdge& along : list) {
            const int at = in.bodyEdges->FindIndex(along.edge);
            if (at <= 0 || (*in.edgeNameAt)[static_cast<std::size_t>(at - 1)].empty())
                throw EngineError(protocol::err::kInternal, what + ": an edge of the selected faces has no name on its body.");
            const std::string& edgeName = (*in.edgeNameAt)[static_cast<std::size_t>(at - 1)];
            const auto names = nameParts(along.faces, f + role + edgeName, faces, faceNames);
            if (!names.empty()) out.history.push_back({edgeName, "generated", names});
        }
    };
    nameAlong(made.walls, ":wall:");
    nameAlong(made.ends, ":end:");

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
    interrupt.throwIfStopped(what);
    return out;
}

// Whether two solids have a part in common; solids that only touch have none.
bool overlap(const TopoDS_Solid& a, const TopoDS_Solid& b, kernel::Interrupt& interrupt, const std::string& what) {
    Bnd_Box boxA, boxB;
    BRepBndLib::Add(a, boxA);
    BRepBndLib::Add(b, boxB);
    if (boxA.IsOut(boxB)) return false;
    NCollection_List<TopoDS_Shape> arguments, tools;
    arguments.Append(a);
    tools.Append(b);
    BRepAlgoAPI_Common common;
    common.SetArguments(arguments);
    common.SetTools(tools);
    common.SetNonDestructive(true);
    common.Build(interrupt.range());
    interrupt.throwIfStopped(what);
    if (!common.IsDone() || common.HasErrors()) return true;
    const double shared = model::detail::solidCount(common.Shape()) == 0 ? 0.0 : kernel::measureVolume(common.Shape());
    interrupt.throwIfStopped(what);
    return shared > kSharedShare * std::min(kernel::measureVolume(a), kernel::measureVolume(b));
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

    // A curved edge where two of them meet at an angle is such a corner spread along the edge (a quarter circle between faces at a right
    // angle: pi / 8 x thickness^3).
    const double turn = turnOfMitres(faces, thickParams(p, what));

    ShapeMap bodyEdges;
    const std::vector<std::string> edgeNameAt = model::detail::namesByIndex(body.shape, body.edges, TopAbs_EDGE, bodyEdges);

    BodyShape tool;
    tool.history.step = p.step;
    std::vector<TopoDS_Solid> solids;
    std::vector<std::string> firstNames;  // by solid: a face it grew from
    double baseArea = 0.0, offsetArea = 0.0, slack = 0.0;
    std::optional<double> exact = 0.0;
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
        for (std::size_t i = 0; i < solids.size(); ++i) {
            kernel::Interrupt interrupt(p.cancelled);
            if (!overlap(solids[i], built.solid, interrupt, what)) continue;
            out.problem = makeProblem(protocol::problem::kThickenFailed,
                                      what + ": the faces " + firstNames[i] + " and " + in.faceNames.front() + " are not connected, but at a thickness of " + exactText(p.thickness) +
                                          " mm they grow into each other. Take a smaller thickness, or thicken them in two steps.",
                                      {p.bodyId, firstNames[i], in.faceNames.front()});
            return out;
        }
        solids.push_back(built.solid);
        firstNames.push_back(in.faceNames.front());
        if (exact && built.volume) *exact += *built.volume;
        else exact.reset();
        slack += built.slack;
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
    // Every edge comes from an offset of faces of the body.
    naming::directByFaces(tool, std::vector<bool>(tool.edges.size(), true));
    // A round face made from a round face of the body keeps the direction of its axis.
    naming::directLike(tool.faces, named);

    out.expect.solidCount = static_cast<int>(solids.size());
    if (exact) {
        out.expect.volume = *exact;
        out.expect.relativeTolerance = kExactShare + slack / *exact;
        out.tool = std::move(tool);
        return out;
    }

    // Where the volume cannot be worked out (free-form faces, faces that meet at an angle along any curve), it is estimated from the areas.
    // The solid between a base and an offset surface holds the area of the surfaces in between, which grows (or shrinks) steadily
    // from one to the other: with flat faces and straight edges exactly, so the mean of both areas times the thickness is its
    // volume. Curved faces and edges bend that growth; the error of the mean is at most (thickness x curvature)^2 / 6 of the volume
    // (the area of the surface at a distance s is a quadratic in s whose last coefficient the curvatures bound), taken with some room.
    out.expect.volume = p.thickness * (baseArea + offsetArea) / 2.0;
    out.expect.relativeTolerance = flat ? 1e-5 : 2e-4 + (p.thickness * bend) * (p.thickness * bend) / 4.0;
    // Each corner of three or more faces: up to 2 x thickness^3 (a right-angled one is 0.5 x), with the volume as the measure.
    // A curved edge at an angle: thickness^3 per radian it turns.
    if ((cornerCount > 0 || turn > 0.0) && *out.expect.volume > 0.0)
        out.expect.relativeTolerance += (cornerCount * 2.0 + turn) * p.thickness * p.thickness * p.thickness / *out.expect.volume;
    out.tool = std::move(tool);
    return out;
}

} // namespace hc::features::thicken
