#include "features/shell_ops.hpp"

#include "features/combine_ops.hpp"
#include "features/feature.hpp"
#include "features/thicken_ops.hpp"
#include "kernel/interrupt.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_Copy.hxx>
#include <BRepGProp.hxx>
#include <BRepGProp_Face.hxx>
#include <BRepLProp_CLProps.hxx>
#include <BRepLib.hxx>
#include <BRepOffset_MakeOffset.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepTools.hxx>
#include <BRepTools_History.hxx>
#include <BRepTopAdaptor_FClass2d.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <ChFi3d.hxx>
#include <GProp_GProps.hxx>
#include <Geom2d_Curve.hxx>
#include <GeomAbs_CurveType.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <IntCurvesFace_ShapeIntersector.hxx>
#include <NCollection_List.hxx>
#include <Precision.hxx>
#include <ShapeUpgrade_UnifySameDomain.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shell.hxx>
#include <TopoDS_Solid.hxx>
#include <gp_Lin.hxx>
#include <gp_Pnt2d.hxx>

#include <algorithm>
#include <cmath>
#include <map>
#include <memory>
#include <optional>
#include <set>
#include <unordered_map>
#include <utility>

namespace hc::features::shell {

using model::BodyShape;
using model::Named;
using model::detail::AncestorMap;
using model::detail::exactText;
using model::detail::ShapeMap;

namespace {

// A wall that gets this close to the radius of curvature on the side it grows to is refused (the rule of the thicken step,
// features/thicken_ops.cpp: beyond it the kernel gives a plausible but wrong solid, at it an invalid one).
constexpr double kCollapseShare = 1.0 - 1e-4;
// The tolerance of the offsets: with it every case of shell_test.cpp is exact.
constexpr double kOffsetTolerance = 1e-6;
// Points along an edge where the normals of its two faces are compared.
constexpr int kEdgeSamples = 5;
// Two faces stand at a right angle along an edge when the cosine between their normals stays below this at every sample.
constexpr double kRightAngleCos = 1e-6;
// Two planar faces continue each other when their normals agree this closely (one plane split into two faces).
constexpr double kSamePlaneCos = 1.0 - 1e-12;
// Points per direction of the grid on a face from which the rays of the depth check start (inside the face only).
constexpr int kRayGrid = 5;
// A ray starts this far from its face, so the face it starts on is not its own first hit.
constexpr double kRayStart = 1e-5;
// Walls that come closer than this to each other (or to another part of the body) count as meeting.
constexpr double kMeetGap = 1e-4;
// Points along a curved edge for its curvature.
constexpr int kEdgeBendSamples = 9;

// What a face of the body becomes in the shell.
enum class Role {
    Wall,    // it stays: the outside of a wall, its offset the inside
    Extend,  // open: offset by 0 outside and pushed out by the thickness inside, so the cavity passes through it
    Prism,   // open, continuing smoothly into a face that stays: offset like the walls, the lid between cut away as a prism
};

using ImageMap = std::unordered_map<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher, TopTools_ShapeMapHasher>;

void appendOnce(NCollection_List<TopoDS_Shape>& out, const TopoDS_Shape& s) {
    for (const TopoDS_Shape& x : out)
        if (x.IsSame(s)) return;
    out.Append(s);
}

double areaOf(const TopoDS_Shape& face) {
    GProp_GProps props;
    if (kernel::hasFreeForm(face)) BRepGProp::SurfaceProperties(face, props, 1e-9);
    else BRepGProp::SurfaceProperties(face, props);
    return props.Mass();
}

// The largest curvature of a curved edge (a curved edge bends the walls along it).
double edgeBend(const TopoDS_Edge& edge) {
    if (BRep_Tool::Degenerated(edge)) return 0.0;
    const BRepAdaptor_Curve curve(edge);
    if (curve.GetType() == GeomAbs_Line) return 0.0;
    double worst = 0.0;
    const double a = curve.FirstParameter(), b = curve.LastParameter();
    if (!std::isfinite(a) || !std::isfinite(b)) return 0.0;
    for (int i = 0; i < kEdgeBendSamples; ++i) {
        const double u = a + (b - a) * (i + 0.5) / kEdgeBendSamples;
        BRepLProp_CLProps props(curve, u, 2, Precision::Confusion());
        if (props.IsTangentDefined()) worst = std::max(worst, std::abs(props.Curvature()));
    }
    return worst;
}

bool isPlane(const TopoDS_Face& face) { return BRepAdaptor_Surface(face, false).GetType() == GeomAbs_Plane; }

// The outward normal of a face (oriented as in its solid) at the point of an edge at the share `at` (0 to 1) of its range.
std::optional<gp_Dir> normalOnEdge(const TopoDS_Edge& edge, const TopoDS_Face& face, double at) {
    double first = 0.0, last = 0.0;
    const occ::handle<Geom2d_Curve> pc = BRep_Tool::CurveOnSurface(edge, face, first, last);
    if (pc.IsNull()) return std::nullopt;
    const gp_Pnt2d uv = pc->Value(first + (last - first) * at);
    BRepGProp_Face outward(face);
    gp_Pnt p;
    gp_Vec n;
    outward.Normal(uv.X(), uv.Y(), p, n);
    if (n.Magnitude() < 1e-12) return std::nullopt;
    return gp_Dir(n);
}

// The smallest and the largest cosine between the outward normals of two faces along their common edge; nothing where a normal
// is not defined.
std::optional<std::pair<double, double>> normalCosines(const TopoDS_Edge& edge, const TopoDS_Face& f1, const TopoDS_Face& f2) {
    double lo = 1.0, hi = -1.0;
    for (int i = 0; i < kEdgeSamples; ++i) {
        const double at = (i + 0.5) / kEdgeSamples;
        const auto n1 = normalOnEdge(edge, f1, at);
        const auto n2 = normalOnEdge(edge, f2, at);
        if (!n1 || !n2) return std::nullopt;
        const double c = n1->Dot(*n2);
        lo = std::min(lo, c);
        hi = std::max(hi, c);
    }
    return std::pair{lo, hi};
}

// Two faces continue each other smoothly along their edge, as the offset algorithm judges it (BRepOffset_Analyse: a continuity the
// kernel stored, ChFi3d::IsTangentFaces for curved faces); two planes only when they lie in one plane.
bool smoothAlong(const TopoDS_Edge& edge, const TopoDS_Face& f1, const TopoDS_Face& f2) {
    if (BRep_Tool::Continuity(edge, f1, f2) != GeomAbs_C0) return true;
    if (isPlane(f1) && isPlane(f2)) {
        const auto c = normalCosines(edge, f1, f2);
        return c && c->first >= kSamePlaneCos;
    }
    return ChFi3d::IsTangentFaces(edge, f1, f2);
}

bool rightAngleAlong(const TopoDS_Edge& edge, const TopoDS_Face& f1, const TopoDS_Face& f2) {
    const auto c = normalCosines(edge, f1, f2);
    return c && std::max(std::abs(c->first), std::abs(c->second)) <= kRightAngleCos;
}

const char* offsetErrorText(BRepOffset_Error error) {
    switch (error) {
    case BRepOffset_BadNormalsOnGeometry: return "the kernel finds no normal on one of the faces";
    case BRepOffset_C0Geometry: return "one of the faces is not smooth (it has a kink)";
    case BRepOffset_NullOffset: return "the offset is zero";
    case BRepOffset_NotConnectedShell: return "the faces of the body are not connected";
    case BRepOffset_CannotTrimEdges:
    case BRepOffset_CannotFuseVertices:
    case BRepOffset_CannotExtentEdge: return "the offset faces cannot be joined at the edges of the body (the wall is too thick for them)";
    case BRepOffset_MixedConnectivity: return "two faces meet partly smoothly and partly at an angle along one edge";
    default: return "the kernel gives no reason";
    }
}

// The one solid of an offset result: the solid it holds, or its one closed shell made a solid (turned so its volume is positive).
std::optional<TopoDS_Solid> solidOf(const TopoDS_Shape& shape) {
    std::vector<TopoDS_Shape> solids, shells;
    for (TopExp_Explorer e(shape, TopAbs_SOLID); e.More(); e.Next()) solids.push_back(e.Current());
    TopoDS_Solid out;
    if (solids.size() == 1) {
        out = TopoDS::Solid(solids.front());
    } else if (solids.empty()) {
        for (TopExp_Explorer e(shape, TopAbs_SHELL); e.More(); e.Next()) shells.push_back(e.Current());
        if (shells.size() != 1 || !BRep_Tool::IsClosed(shells.front())) return std::nullopt;
        BRep_Builder builder;
        builder.MakeSolid(out);
        builder.Add(out, shells.front());
    } else {
        return std::nullopt;
    }
    if (!BRepLib::OrientClosedSolid(out)) return std::nullopt;
    return out;
}

TopoDS_Shell onlyShellOf(const TopoDS_Shape& solid) {
    TopoDS_Shell shell;
    for (TopExp_Explorer e(solid, TopAbs_SHELL); e.More(); e.Next()) shell = TopoDS::Shell(e.Current());
    return shell;
}

// A point inside a face and its outward normal, on a grid over the face's parameter range.
struct FacePoint {
    gp_Pnt at;
    gp_Dir normal;
};

std::vector<FacePoint> gridOf(const TopoDS_Face& face) {
    std::vector<FacePoint> out;
    double u0 = 0, u1 = 0, v0 = 0, v1 = 0;
    BRepTools::UVBounds(face, u0, u1, v0, v1);
    if (!std::isfinite(u0) || !std::isfinite(u1) || !std::isfinite(v0) || !std::isfinite(v1)) return out;
    BRepTopAdaptor_FClass2d inside(face, Precision::Confusion());
    BRepGProp_Face outward(face);
    for (int i = 0; i < kRayGrid; ++i)
        for (int j = 0; j < kRayGrid; ++j) {
            const double u = u0 + (u1 - u0) * (i + 0.5) / kRayGrid, v = v0 + (v1 - v0) * (j + 0.5) / kRayGrid;
            if (inside.Perform(gp_Pnt2d(u, v)) != TopAbs_IN) continue;
            gp_Pnt p;
            gp_Vec n;
            outward.Normal(u, v, p, n);
            if (n.Magnitude() < 1e-12) continue;
            out.push_back({p, gp_Dir(n)});
        }
    return out;
}

// The faces of the body with their names, roles and neighbours.
struct BodyFaces {
    ShapeMap faces;                  // TopExp::MapShapes order, oriented as in the solid
    std::vector<std::string> names;  // by index - 1
    std::vector<Role> roles;
    std::vector<std::set<int>> neighbours;  // faces that share an edge (indexes)
    ShapeMap edges;
    std::vector<std::string> edgeNames;
};

// Everything the shell is built with, kept alive until the names are carried (KernelStep::keep): the history of the result is
// read from these builders.
struct Work {
    bool outerIsBody = true;  // inside: the outer solid is the body itself
    bool innerIsCopy = false; // outside: the inner solid is a plain copy of the body
    std::unique_ptr<BRepBuilderAPI_Copy> outerCopy, innerCopy;
    std::unique_ptr<BRepOffset_MakeOffset> outerOffset, innerOffset;
    std::vector<std::unique_ptr<BRepPrimAPI_MakePrism>> prisms;
    std::vector<std::unique_ptr<BRepOffset_MakeOffset>> thickened;
    std::unique_ptr<BRepAlgoAPI_Cut> cut;
    std::unique_ptr<ShapeUpgrade_UnifySameDomain> unify;
    ImageMap history;  // a part of the body -> its parts in the result (the answers of the step's history)

    // A part of the body -> the same part in a copy (nothing when the copy does not hold it).
    static NCollection_List<TopoDS_Shape> inCopy(const BRepBuilderAPI_Copy& copy, const TopoDS_Shape& s) {
        NCollection_List<TopoDS_Shape> out;
        try {
            const TopoDS_Shape c = copy.ModifiedShape(s);
            if (!c.IsNull()) out.Append(c);
        } catch (const Standard_Failure&) {
            // Standard_NoSuchObject: not a part of the copied shape.
        }
        return out;
    }

    // A part of the copy -> what the offset made of it (faces, edges and vertices; only parts of the offset result).
    static NCollection_List<TopoDS_Shape> throughOffset(BRepOffset_MakeOffset& offset, const NCollection_List<TopoDS_Shape>& in) {
        NCollection_List<TopoDS_Shape> out;
        for (const TopoDS_Shape& s : in) {
            // Generated answers with a list it overwrites on the next call: copied at once.
            const NCollection_List<TopoDS_Shape> made = offset.Generated(s);
            for (const TopoDS_Shape& m : made) appendOnce(out, m);
        }
        return out;
    }

    // A part of the body -> its parts in the outer solid.
    NCollection_List<TopoDS_Shape> outerOf(const TopoDS_Shape& s) {
        if (outerIsBody) {
            NCollection_List<TopoDS_Shape> out;
            out.Append(s);
            return out;
        }
        return throughOffset(*outerOffset, inCopy(*outerCopy, s));
    }

    // A part of the body -> its parts in the inner solid.
    NCollection_List<TopoDS_Shape> innerOf(const TopoDS_Shape& s) {
        if (innerIsCopy) return inCopy(*innerCopy, s);
        return throughOffset(*innerOffset, inCopy(*innerCopy, s));
    }

    // Parts of the outer or inner solid (or of a prism) -> their parts after the boolean, then after the merge of the rim strips.
    NCollection_List<TopoDS_Shape> afterCut(const NCollection_List<TopoDS_Shape>& in) const {
        if (!cut) return in;
        NCollection_List<TopoDS_Shape> out;
        for (const TopoDS_Shape& s : in) {
            if (cut->IsDeleted(s)) continue;
            const NCollection_List<TopoDS_Shape>& m = cut->Modified(s);
            if (m.IsEmpty()) appendOnce(out, s);
            else
                for (const TopoDS_Shape& x : m) appendOnce(out, x);
        }
        return out;
    }

    NCollection_List<TopoDS_Shape> afterUnify(const NCollection_List<TopoDS_Shape>& in) const {
        if (!unify) return in;
        const occ::handle<BRepTools_History>& h = unify->History();
        if (h.IsNull()) return in;
        NCollection_List<TopoDS_Shape> out;
        for (const TopoDS_Shape& s : in) {
            if (h->IsRemoved(s)) continue;
            const NCollection_List<TopoDS_Shape>& m = h->Modified(s);
            if (m.IsEmpty()) appendOnce(out, s);
            else
                for (const TopoDS_Shape& x : m) appendOnce(out, x);
        }
        return out;
    }

    NCollection_List<TopoDS_Shape> finalOf(const NCollection_List<TopoDS_Shape>& in) const { return afterUnify(afterCut(in)); }

    // The answer of the step's history for a part of the body: its parts in the result (outside of the walls). Kept, because the
    // history hands out references.
    const NCollection_List<TopoDS_Shape>& resultOf(const TopoDS_Shape& s) {
        if (const auto it = history.find(s); it != history.end()) return it->second;
        // A node-based map: the reference stays valid when later answers are added.
        return history.emplace(s, finalOf(outerOf(s))).first->second;
    }
};

} // namespace

KernelStep shellBody(const BodyShape& body, const std::vector<const Named*>& open, const Params& p, const std::string& what) {
    KernelStep k;
    if (!(p.thickness >= kMinThicknessMm) || !std::isfinite(p.thickness))
        throw EngineError(protocol::err::kInternal, what + ": the wall thickness is below " + exactText(kMinThicknessMm) + " mm.");
    if (p.side != "inside" && p.side != "outside" && p.side != "both") throw EngineError(protocol::err::kInternal, what + ": the side \"" + p.side + "\" is unknown.");
    const double t = p.thickness;
    const auto refuse = [&](const char* code, const std::string& text, std::vector<std::string> refs) {
        k.problem = makeProblem(code, what + ": " + text, std::move(refs));
    };
    kernel::Interrupt interrupt(p.cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped(what); };

    // How far the walls reach out of the body (the outer offset, 0 or more) and into it (the inner offset, 0 or less).
    const double outward = p.side == "inside" ? 0.0 : p.side == "outside" ? t : t / 2.0;
    const double inward = p.side == "outside" ? 0.0 : p.side == "inside" ? -t : -t / 2.0;

    // ---- The body: one solid of one shell.
    std::vector<TopoDS_Shape> solids;
    for (TopExp_Explorer e(body.shape, TopAbs_SOLID); e.More(); e.Next()) solids.push_back(e.Current());
    if (solids.size() != 1) {
        refuse(protocol::problem::kShellFailed,
               "the body has " + std::to_string(solids.size()) + " solids; a shell hollows out a body of one solid.", {});
        return k;
    }
    const TopoDS_Solid solid = TopoDS::Solid(solids.front());
    int shellCount = 0;
    for (TopExp_Explorer e(solid, TopAbs_SHELL); e.More(); e.Next()) ++shellCount;
    if (shellCount != 1) {
        refuse(protocol::problem::kShellFailed, "the body is hollow already (its solid has " + std::to_string(shellCount) + " shells).", {});
        return k;
    }

    // ---- The faces, their roles and their neighbours.
    BodyFaces bf;
    bf.names = model::detail::namesByIndex(solid, body.faces, TopAbs_FACE, bf.faces);
    bf.edgeNames = model::detail::namesByIndex(solid, body.edges, TopAbs_EDGE, bf.edges);
    const int faceCount = bf.faces.Extent();
    const auto face = [&](int i) { return TopoDS::Face(bf.faces(i)); };
    const auto nameOf = [&](int i) -> const std::string& { return bf.names[static_cast<std::size_t>(i - 1)]; };
    std::vector<bool> isOpen(static_cast<std::size_t>(faceCount + 1), false);
    for (const Named* n : open) {
        const int at = bf.faces.FindIndex(n->shape);
        if (at <= 0) throw EngineError(protocol::err::kInternal, what + ": the open face " + n->name + " is no face of the body.");
        isOpen[static_cast<std::size_t>(at)] = true;
    }
    int openCount = 0;
    for (int i = 1; i <= faceCount; ++i)
        if (isOpen[static_cast<std::size_t>(i)]) ++openCount;
    if (openCount == faceCount) {
        refuse(protocol::problem::kShellFailed, "every face of the body is open, so no wall would be left.", {});
        return k;
    }
    bf.neighbours.assign(static_cast<std::size_t>(faceCount + 1), {});

    // The edges between two different faces, with whether they continue each other smoothly.
    struct EdgeFaces {
        TopoDS_Edge edge;
        int a = 0, b = 0;
        bool smooth = false;
    };
    std::vector<EdgeFaces> between;
    {
        AncestorMap edgeFaces;
        TopExp::MapShapesAndAncestors(solid, TopAbs_EDGE, TopAbs_FACE, edgeFaces);
        for (int i = 1; i <= edgeFaces.Extent(); ++i) {
            const TopoDS_Edge edge = TopoDS::Edge(edgeFaces.FindKey(i));
            if (BRep_Tool::Degenerated(edge)) continue;
            std::set<int> at;
            for (const TopoDS_Shape& f : edgeFaces(i)) at.insert(bf.faces.FindIndex(f));
            at.erase(0);
            if (at.size() != 2) continue;  // a seam (one face on both sides)
            EdgeFaces ef;
            ef.edge = edge;
            ef.a = *at.begin();
            ef.b = *at.rbegin();
            ef.smooth = smoothAlong(edge, face(ef.a), face(ef.b));
            bf.neighbours[static_cast<std::size_t>(ef.a)].insert(ef.b);
            bf.neighbours[static_cast<std::size_t>(ef.b)].insert(ef.a);
            between.push_back(ef);
        }
    }
    stopHere();

    // Open faces that continue each other smoothly are one opening; it is cut as prisms when one of its faces continues smoothly into
    // a face that stays, otherwise its faces are pushed through.
    std::map<int, int> parent;
    const auto root = [&](int i) {
        for (auto it = parent.find(i); it != parent.end(); it = parent.find(i)) i = it->second;
        return i;
    };
    for (const EdgeFaces& ef : between)
        if (ef.smooth && isOpen[static_cast<std::size_t>(ef.a)] && isOpen[static_cast<std::size_t>(ef.b)]) {
            const int ra = root(ef.a), rb = root(ef.b);
            if (ra != rb) parent[std::max(ra, rb)] = std::min(ra, rb);
        }
    std::set<int> prismGroups;
    // For a refusal: the open face and the face it continues into.
    std::map<int, int> smoothInto;
    for (const EdgeFaces& ef : between) {
        if (!ef.smooth) continue;
        const bool oa = isOpen[static_cast<std::size_t>(ef.a)], ob = isOpen[static_cast<std::size_t>(ef.b)];
        if (oa == ob) continue;
        const int o = oa ? ef.a : ef.b;
        prismGroups.insert(root(o));
        smoothInto.emplace(o, oa ? ef.b : ef.a);
    }
    bf.roles.assign(static_cast<std::size_t>(faceCount + 1), Role::Wall);
    bool anyExtend = false, anyPrism = false;
    for (int i = 1; i <= faceCount; ++i) {
        if (!isOpen[static_cast<std::size_t>(i)]) continue;
        const bool prism = prismGroups.count(root(i)) > 0;
        bf.roles[static_cast<std::size_t>(i)] = prism ? Role::Prism : Role::Extend;
        (prism ? anyPrism : anyExtend) = true;
    }
    const auto roleOf = [&](int i) { return bf.roles[static_cast<std::size_t>(i)]; };
    // A prism's sides stand at a right angle to its face, so every face that stays and meets a prism face at an angle must stand at a
    // right angle to it; otherwise a lip of the wall would be left (or the wall cut into).
    for (const EdgeFaces& ef : between) {
        if (ef.smooth) continue;
        for (const auto& [o, w] : {std::pair{ef.a, ef.b}, std::pair{ef.b, ef.a}}) {
            if (roleOf(o) != Role::Prism || roleOf(w) != Role::Wall) continue;
            if (rightAngleAlong(ef.edge, face(o), face(w))) continue;
            const auto into = smoothInto.find(o);
            const std::string smoothText = into != smoothInto.end() ? "continues smoothly into the face " + nameOf(into->second) + ", which stays, and " : "";
            refuse(protocol::problem::kShellFailed,
                   "the open face " + nameOf(o) + " " + smoothText + "meets the face " + nameOf(w) +
                       " at an angle that is not a right angle; such an opening cannot be cut with walls of one thickness. Open the face it continues into as well, "
                       "or round or remove the edge.",
                   {nameOf(o), nameOf(w)});
            return k;
        }
    }
    stopHere();

    // ---- Before the kernel: the curvature of every face against the wall on the side it grows to.
    const bool innerOffset = inward < 0.0;
    {
        double worst = 0.0;
        int worstFace = 0;
        bool half = false;
        for (int i = 1; i <= faceCount; ++i) {
            if (p.cancelled && p.cancelled()) throw EngineError(protocol::err::kCancelled, what + " was cancelled.");
            const Role role = roleOf(i);
            double bend = 0.0, reach = 0.0;
            if (role == Role::Extend) {
                // Pushed out by the thickness in the inner solid; offset by 0 in the outer one.
                if (!innerOffset) continue;
                bend = thicken::bendOf(face(i), 1).toward;
                reach = t;
            } else if (p.side == "both") {
                bend = thicken::bendOf(face(i), 0).any;
                reach = t / 2.0;
            } else {
                bend = thicken::bendOf(face(i), p.side == "outside" ? 1 : -1).toward;
                reach = t;
            }
            if (bend > 0.0 && reach * bend >= kCollapseShare && bend > worst) {
                worst = bend;
                worstFace = i;
                half = role != Role::Extend && p.side == "both";
            }
        }
        if (worstFace > 0) {
            const double radius = 1.0 / worst;
            refuse(protocol::problem::kShellTooThick,
                   "the face " + nameOf(worstFace) + " curves with a radius of " + exactText(radius) + " mm toward the side the wall grows to, so " +
                       (half ? "half of the wall" : "the wall") + " must stay thinner than " + exactText(radius) + " mm there; it is " +
                       exactText(half ? t / 2.0 : t) + " mm.",
                   {nameOf(worstFace)});
            k.problem->values = std::map<std::string, double>{{"radius", radius}, {"thickness", t}};
            return k;
        }
    }

    // ---- Before the kernel: walls that would meet another part of the body. Rays from points inside every face, into the body
    // (walls growing inward) and out of it (walls growing outward, and an opening pushed out through the body). Faces that share an edge
    // meet in a mitre, which the offset builds; only faces apart from each other are compared.
    {
        // How far a face moves into the body in the inner solid (an opening pushed through moves out of it) and out of it in the outer one.
        const auto moveIn = [&](int i) { return roleOf(i) == Role::Extend ? (innerOffset ? -t : 0.0) : -inward; };
        const auto moveOut = [&](int i) { return roleOf(i) == Role::Extend ? 0.0 : outward; };
        IntCurvesFace_ShapeIntersector rays;
        rays.Load(solid, Precision::Confusion());
        struct Hit {
            double distance = 0.0;
            int face = 0;
        };
        const auto firstHit = [&](const gp_Pnt& from, const gp_Dir& along, int self) -> std::optional<Hit> {
            rays.Perform(gp_Lin(from, along), kRayStart, Precision::Infinite());
            if (!rays.IsDone()) return std::nullopt;
            std::optional<Hit> best;
            for (int h = 1; h <= rays.NbPnt(); ++h) {
                const double w = rays.WParameter(h);
                if (!(w > kRayStart)) continue;
                if (!best || w < best->distance) best = Hit{w, bf.faces.FindIndex(rays.Face(h))};
            }
            if (best && best->face != self && bf.neighbours[static_cast<std::size_t>(self)].count(best->face)) return std::nullopt;
            return best;
        };
        for (int i = 1; i <= faceCount; ++i) {
            stopHere();
            if (p.cancelled && p.cancelled()) throw EngineError(protocol::err::kCancelled, what + " was cancelled.");
            const Role role = roleOf(i);
            const double in = moveIn(i), out = moveOut(i);
            const double push = role == Role::Extend && innerOffset ? t : 0.0;
            if (!(in > 0.0) && !(out > 0.0) && !(push > 0.0)) continue;
            for (const FacePoint& fp : gridOf(face(i))) {
                if (in > 0.0) {
                    if (const auto hit = firstHit(fp.at, fp.normal.Reversed(), i); hit && hit->face > 0) {
                        // An open face ahead: the cavity reaches up to it, so only this wall has to fit.
                        const double other = roleOf(hit->face) == Role::Extend ? 0.0 : std::max(moveIn(hit->face), 0.0);
                        if (in + other >= hit->distance - kMeetGap) {
                            refuse(protocol::problem::kShellFailed,
                                   "the body is only " + exactText(hit->distance) + " mm thick between the faces " + nameOf(i) + " and " + nameOf(hit->face) +
                                       ", too thin for walls of " + exactText(p.side == "both" ? t / 2.0 : t) + " mm on the inside of both.",
                                   {nameOf(i), nameOf(hit->face)});
                            k.problem->values = std::map<std::string, double>{{"thickness", t}, {"depth", hit->distance}};
                            return k;
                        }
                    }
                }
                if (out > 0.0 || push > 0.0) {
                    if (const auto hit = firstHit(fp.at, fp.normal, i); hit && hit->face > 0) {
                        const double reach = push > 0.0 ? push : out + std::max(moveOut(hit->face), 0.0);
                        if (reach >= hit->distance - kMeetGap) {
                            const std::string text = push > 0.0 ? "the opening at the face " + nameOf(i) + " lies only " + exactText(hit->distance) +
                                                                      " mm from the face " + nameOf(hit->face) +
                                                                      " of the body, closer than the wall is thick; the cavity would cut into it."
                                                                : "the faces " + nameOf(i) + " and " + nameOf(hit->face) + " are only " + exactText(hit->distance) +
                                                                      " mm apart, too close for walls of " + exactText(out) + " mm on the outside of both.";
                            refuse(protocol::problem::kShellFailed, text, {nameOf(i), nameOf(hit->face)});
                            k.problem->values = std::map<std::string, double>{{"thickness", t}, {"depth", hit->distance}};
                            return k;
                        }
                    }
                }
            }
        }
    }

    // ---- The kernel: the outer and the inner solid.
    auto work = std::make_shared<Work>();
    k.keep = work;
    const auto offsetFailed = [&](const char* which, BRepOffset_Error error) {
        refuse(protocol::problem::kShellFailed,
               std::string("the kernel cannot build the ") + which + " face of the walls at " + exactText(t) + " mm (" + offsetErrorText(error) + ").", {});
    };
    std::optional<TopoDS_Solid> outer, inner;
    try {
        if (outward > 0.0) {
            work->outerIsBody = false;
            work->outerCopy = std::make_unique<BRepBuilderAPI_Copy>(solid, true, false);
            stopHere();
            work->outerOffset = std::make_unique<BRepOffset_MakeOffset>();
            work->outerOffset->Initialize(work->outerCopy->Shape(), outward, kOffsetTolerance, BRepOffset_Skin, false, false, GeomAbs_Intersection, false, false);
            for (int i = 1; i <= faceCount; ++i)
                if (roleOf(i) == Role::Extend)
                    for (const TopoDS_Shape& c : Work::inCopy(*work->outerCopy, bf.faces(i))) work->outerOffset->SetOffsetOnFace(TopoDS::Face(c), 0.0);
            work->outerOffset->MakeOffsetShape(interrupt.range());
            stopHere();
            if (!work->outerOffset->IsDone()) {
                offsetFailed("outer", work->outerOffset->Error());
                return k;
            }
            outer = solidOf(work->outerOffset->Shape());
            if (!outer) {
                refuse(protocol::problem::kShellFailed, "the kernel built no closed outer face of the walls.", {});
                return k;
            }
        } else {
            outer = solid;
        }
        stopHere();
        work->innerCopy = std::make_unique<BRepBuilderAPI_Copy>(solid, true, false);
        stopHere();
        if (innerOffset) {
            work->innerOffset = std::make_unique<BRepOffset_MakeOffset>();
            work->innerOffset->Initialize(work->innerCopy->Shape(), inward, kOffsetTolerance, BRepOffset_Skin, false, false, GeomAbs_Intersection, false, false);
            for (int i = 1; i <= faceCount; ++i)
                if (roleOf(i) == Role::Extend)
                    for (const TopoDS_Shape& c : Work::inCopy(*work->innerCopy, bf.faces(i))) work->innerOffset->SetOffsetOnFace(TopoDS::Face(c), t);
            work->innerOffset->MakeOffsetShape(interrupt.range());
            stopHere();
            if (!work->innerOffset->IsDone()) {
                offsetFailed("inner", work->innerOffset->Error());
                return k;
            }
            inner = solidOf(work->innerOffset->Shape());
            if (!inner) {
                refuse(protocol::problem::kShellFailed, "the kernel built no closed inner face of the walls.", {});
                return k;
            }
        } else {
            work->innerIsCopy = true;
            inner = solidOf(work->innerCopy->Shape());
            if (!inner) throw EngineError(protocol::err::kInternal, what + ": the copy of the body is no solid.");
        }
    } catch (const Standard_Failure&) {
        stopHere();
        refuse(protocol::problem::kShellFailed, "the kernel failed while it offset the faces of the body (" + model::detail::describeFailure() + ").", {});
        return k;
    }
    stopHere();

    // ---- The prisms of the openings cut as prisms: the inner image of each such face swept along its outward normal by the thickness
    // (a curved image thickened), from the inside of the wall to its outside.
    struct PrismOf {
        int face = 0;          // the open face of the body
        TopoDS_Face image;     // its image in the inner solid
        std::size_t prism = 0; // index into work->prisms (planar) or work->thickened (curved)
        bool planar = true;
        TopoDS_Shape tool;
    };
    std::vector<PrismOf> cutters;
    if (anyPrism) {
        ShapeMap innerFaces;
        TopExp::MapShapes(*inner, TopAbs_FACE, innerFaces);
        try {
            for (int i = 1; i <= faceCount; ++i) {
                if (roleOf(i) != Role::Prism) continue;
                for (const TopoDS_Shape& img : work->innerOf(bf.faces(i))) {
                    const int at = innerFaces.FindIndex(img);
                    if (at <= 0) continue;
                    // Oriented as in the inner solid: its normal points out of the cavity, toward the open face.
                    const TopoDS_Face image = TopoDS::Face(innerFaces(at));
                    TopoDS_Face oriented = image;
                    for (TopExp_Explorer e(*inner, TopAbs_FACE); e.More(); e.Next())
                        if (e.Current().IsSame(image)) {
                            oriented = TopoDS::Face(e.Current());
                            break;
                        }
                    PrismOf c;
                    c.face = i;
                    c.image = oriented;
                    if (isPlane(oriented)) {
                        BRepGProp_Face g(oriented);
                        double u0 = 0, u1 = 0, v0 = 0, v1 = 0;
                        BRepTools::UVBounds(oriented, u0, u1, v0, v1);
                        gp_Pnt at3;
                        gp_Vec n;
                        g.Normal((u0 + u1) / 2.0, (v0 + v1) / 2.0, at3, n);
                        if (n.Magnitude() < 1e-12) throw EngineError(protocol::err::kInternal, what + ": an open face has no normal.");
                        auto prism = std::make_unique<BRepPrimAPI_MakePrism>(oriented, gp_Vec(gp_Dir(n)) * t, false, true);
                        stopHere();
                        if (!prism->IsDone()) {
                            refuse(protocol::problem::kShellFailed, "the kernel cannot cut the opening at the face " + nameOf(i) + ".", {nameOf(i)});
                            return k;
                        }
                        c.tool = prism->Shape();
                        c.prism = work->prisms.size();
                        work->prisms.push_back(std::move(prism));
                    } else {
                        // As the thicken step thickens a face (features/thicken_ops.cpp): along the face's own normal, a thick solid.
                        auto thick = std::make_unique<BRepOffset_MakeOffset>();
                        thick->Initialize(oriented, t, kOffsetTolerance, BRepOffset_Skin, true, false, GeomAbs_Intersection, true, false);
                        thick->MakeThickSolid(interrupt.range());
                        stopHere();
                        if (!thick->IsDone()) {
                            refuse(protocol::problem::kShellFailed,
                                   "the kernel cannot cut the opening at the face " + nameOf(i) + " (" + offsetErrorText(thick->Error()) + ").", {nameOf(i)});
                            return k;
                        }
                        const auto made = solidOf(thick->Shape());
                        if (!made) {
                            refuse(protocol::problem::kShellFailed, "the kernel cannot cut the opening at the face " + nameOf(i) + ".", {nameOf(i)});
                            return k;
                        }
                        c.tool = *made;
                        c.planar = false;
                        c.prism = work->thickened.size();
                        work->thickened.push_back(std::move(thick));
                    }
                    cutters.push_back(std::move(c));
                }
            }
        } catch (const Standard_Failure&) {
            stopHere();
            refuse(protocol::problem::kShellFailed, "the kernel failed while it cut the openings (" + model::detail::describeFailure() + ").", {});
            return k;
        }
    }
    stopHere();

    // ---- The shell: outer minus inner. Without an opening pushed through, the inner solid lies inside the outer one: one solid of the two
    // shells (no boolean, which fails on such a void for curved bodies); the prisms are cut away from it.
    TopoDS_Shape result;
    try {
        NCollection_List<TopoDS_Shape> arguments, tools;
        if (anyExtend) {
            arguments.Append(*outer);
            tools.Append(*inner);
        } else {
            TopoDS_Solid hollow;
            BRep_Builder builder;
            builder.MakeSolid(hollow);
            builder.Add(hollow, onlyShellOf(*outer));
            builder.Add(hollow, onlyShellOf(*inner).Reversed());
            if (!BRepLib::OrientClosedSolid(hollow)) {
                refuse(protocol::problem::kShellFailed, "the inner face of the walls does not lie inside the outer one.", {});
                return k;
            }
            arguments.Append(hollow);
            result = hollow;
        }
        for (const PrismOf& c : cutters) tools.Append(c.tool);
        if (!tools.IsEmpty()) {
            work->cut = std::make_unique<BRepAlgoAPI_Cut>();
            work->cut->SetArguments(arguments);
            work->cut->SetTools(tools);
            work->cut->SetNonDestructive(true);
            work->cut->SetRunParallel(static_cast<std::size_t>(faceCount) * 2 >= kParallelBooleanFaces);
            work->cut->Build(interrupt.range());
            stopHere();
            if (!work->cut->IsDone() || work->cut->HasErrors()) {
                refuse(protocol::problem::kShellFailed, "the kernel cannot cut the cavity out of the body (" + model::detail::kernelErrors(*work->cut) + ").", {});
                return k;
            }
            result = work->cut->Shape();
        }
    } catch (const Standard_Failure&) {
        stopHere();
        refuse(protocol::problem::kShellFailed, "the kernel failed while it cut the cavity out of the body (" + model::detail::describeFailure() + ").", {});
        return k;
    }
    stopHere();
    {
        int pieces = 0;
        for (TopExp_Explorer e(result, TopAbs_SOLID); e.More(); e.Next()) ++pieces;
        if (pieces == 0) {
            refuse(protocol::problem::kShellFailed, "nothing of the body is left once the cavity is cut out.", {});
            return k;
        }
        if (pieces > 1) {
            refuse(protocol::problem::kShellSplits,
                   "the hollowed body falls apart into " + std::to_string(pieces) + " solids; an opening runs all the way around it.", {p.step});
            return k;
        }
        result = model::detail::singleSolid(result);
    }

    // ---- The rims of prism openings that lie in the plane of an inner wall (a face that stays at a right angle to the open face) are
    // merged into that wall; nothing else is merged.
    std::vector<naming::RolePart> rims;
    if (!cutters.empty()) {
        for (const PrismOf& c : cutters) {
            // The sides of the prism (or of the thickened image), each standing on an edge of the image.
            AncestorMap sideFaces;
            if (!c.planar) TopExp::MapShapesAndAncestors(c.tool, TopAbs_EDGE, TopAbs_FACE, sideFaces);
            ShapeMap seen;
            for (TopExp_Explorer e(bf.faces(c.face), TopAbs_EDGE); e.More(); e.Next()) {
                const TopoDS_Edge edge = TopoDS::Edge(e.Current());
                if (BRep_Tool::Degenerated(edge) || seen.Contains(edge)) continue;
                seen.Add(edge);
                const int at = bf.edges.FindIndex(edge);
                if (at <= 0 || bf.edgeNames[static_cast<std::size_t>(at - 1)].empty()) continue;
                NCollection_List<TopoDS_Shape> sides;
                for (const TopoDS_Shape& imageEdge : work->innerOf(edge)) {
                    bool onImage = false;
                    for (TopExp_Explorer x(c.image, TopAbs_EDGE); x.More() && !onImage; x.Next()) onImage = x.Current().IsSame(imageEdge);
                    if (!onImage) continue;
                    if (c.planar) {
                        for (const TopoDS_Shape& s : work->prisms[c.prism]->Generated(imageEdge))
                            if (s.ShapeType() == TopAbs_FACE) appendOnce(sides, s);
                    } else if (const int j = sideFaces.FindIndex(imageEdge); j > 0) {
                        for (const TopoDS_Shape& s : sideFaces(j))
                            if (!s.IsSame(c.image)) appendOnce(sides, s);
                    }
                }
                if (!sides.IsEmpty()) rims.push_back({p.step + ":rim:" + bf.edgeNames[static_cast<std::size_t>(at - 1)], bf.edgeNames[static_cast<std::size_t>(at - 1)], sides});
            }
        }
        // Inner wall faces and rim faces after the cut: only edges between one of each may vanish in the merge.
        ShapeMap innerAfter, rimAfter;
        for (int i = 1; i <= faceCount; ++i)
            if (roleOf(i) == Role::Wall)
                for (const TopoDS_Shape& s : work->afterCut(work->innerOf(bf.faces(i)))) innerAfter.Add(s);
        for (const naming::RolePart& r : rims)
            for (const TopoDS_Shape& s : work->afterCut(r.shapes)) rimAfter.Add(s);
        try {
            work->unify = std::make_unique<ShapeUpgrade_UnifySameDomain>(result, true, true, false);
            AncestorMap edgeFaces;
            TopExp::MapShapesAndAncestors(result, TopAbs_EDGE, TopAbs_FACE, edgeFaces);
            ShapeMap mergeable;
            for (int i = 1; i <= edgeFaces.Extent(); ++i) {
                int inners = 0, rimsAt = 0, others = 0;
                ShapeMap distinct;
                for (const TopoDS_Shape& f : edgeFaces(i)) distinct.Add(f);
                for (int j = 1; j <= distinct.Extent(); ++j) {
                    if (innerAfter.Contains(distinct(j))) ++inners;
                    else if (rimAfter.Contains(distinct(j))) ++rimsAt;
                    else ++others;
                }
                if (inners == 1 && rimsAt == 1 && others == 0) mergeable.Add(edgeFaces.FindKey(i));
                else work->unify->KeepShape(edgeFaces.FindKey(i));
            }
            ShapeMap mergeVertices;
            for (int i = 1; i <= mergeable.Extent(); ++i) TopExp::MapShapes(mergeable(i), TopAbs_VERTEX, mergeVertices);
            ShapeMap vertices;
            TopExp::MapShapes(result, TopAbs_VERTEX, vertices);
            for (int i = 1; i <= vertices.Extent(); ++i)
                if (!mergeVertices.Contains(vertices(i))) work->unify->KeepShape(vertices(i));
            // ShapeUpgrade_UnifySameDomain takes no range: not stoppable from inside, asked right after.
            work->unify->Build();
            stopHere();
            result = model::detail::singleSolid(work->unify->Shape());
        } catch (const Standard_Failure&) {
            stopHere();
            refuse(protocol::problem::kShellFailed, "the kernel failed while it merged the rims of the openings (" + model::detail::describeFailure() + ").", {});
            return k;
        }
    }
    stopHere();

    // ---- Names: the outside keeps the body's names through the history; the cavity and the rims get role names.
    for (const Named& n : body.faces) {
        const int at = bf.faces.FindIndex(n.shape);
        if (at <= 0) continue;
        k.roles.push_back({p.step + ":inner:" + n.name, n.name, work->finalOf(work->innerOf(bf.faces(at)))});
    }
    for (naming::RolePart& r : rims) {
        r.shapes = work->finalOf(r.shapes);
        k.roles.push_back(std::move(r));
    }
    k.history = naming::ShapeHistory{[w = work.get()](const TopoDS_Shape& s) { return w->resultOf(s).IsEmpty(); },
                                     [w = work.get()](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& { return w->resultOf(s); }};

    // ---- The plausibility: the walls' volume from the areas of their two skins (see the header), with room for corners and curvature.
    {
        ShapeMap resultFaces;
        TopExp::MapShapes(result, TopAbs_FACE, resultFaces);
        ShapeMap outerSkin, innerSkin;
        bool flat = true;
        double bend = 0.0;
        for (int i = 1; i <= faceCount; ++i) {
            if (roleOf(i) != Role::Wall) continue;
            for (const TopoDS_Shape& s : work->finalOf(work->outerOf(bf.faces(i))))
                if (resultFaces.Contains(s)) outerSkin.Add(s);
            for (const TopoDS_Shape& s : work->finalOf(work->innerOf(bf.faces(i))))
                if (resultFaces.Contains(s)) innerSkin.Add(s);
            if (!isPlane(face(i))) flat = false;
            bend = std::max(bend, thicken::bendOf(face(i), 0).any);
            for (TopExp_Explorer e(bf.faces(i), TopAbs_EDGE); e.More(); e.Next()) {
                const double b = edgeBend(TopoDS::Edge(e.Current()));
                if (b > 0.0) flat = false;
                bend = std::max(bend, b);
            }
        }
        double outerArea = 0.0, innerArea = 0.0;
        for (int i = 1; i <= outerSkin.Extent(); ++i) outerArea += areaOf(outerSkin(i));
        for (int i = 1; i <= innerSkin.Extent(); ++i) innerArea += areaOf(innerSkin(i));
        stopHere();
        // Corners: where three walls meet, the mean of the two areas misses up to 2 t^3 (a right-angled one t^3 / 2); where two walls meet an
        // opening at an angle that is not a right angle, a smaller share.
        double corners = 0.0;
        {
            AncestorMap vertexFaces;
            TopExp::MapShapesAndAncestors(solid, TopAbs_VERTEX, TopAbs_FACE, vertexFaces);
            for (int v = 1; v <= vertexFaces.Extent(); ++v) {
                std::set<int> walls, opens;
                for (const TopoDS_Shape& f : vertexFaces(v)) {
                    const int at = bf.faces.FindIndex(f);
                    if (at <= 0) continue;
                    (roleOf(at) == Role::Wall ? walls : opens).insert(at);
                }
                if (walls.size() >= 3) corners += 2.0;
                else if (walls.size() == 2 && !opens.empty()) corners += 0.5;
            }
        }
        const double volume = t * (outerArea + innerArea) / 2.0;
        k.expect.volume = volume;
        k.expect.relativeTolerance = flat ? 1e-5 : 2e-4 + (t * bend) * (t * bend) / 4.0;
        if (volume > 0.0) k.expect.relativeTolerance += corners * t * t * t / volume;
        // shellBody refuses a body of other than one solid above, so one solid is exact here.
        k.expect.solidCount = 1;
    }
    k.shape = result;
    return k;
}

} // namespace hc::features::shell
