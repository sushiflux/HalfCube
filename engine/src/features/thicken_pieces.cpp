#include "features/thicken_pieces.hpp"

#include "features/thicken_net.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"

#include <BOPAlgo_CheckerSI.hxx>
#include <BOPDS_DS.hxx>
#include <BOPTools_AlgoTools3D.hxx>
#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_BuilderAlgo.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_Copy.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRepGProp_Face.hxx>
#include <BRepLib.hxx>
#include <BRepOffset_MakeOffset.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeRevol.hxx>
#include <BRepTools.hxx>
#include <BRepTools_History.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <GeomAbs_CurveType.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <Geom_ElementarySurface.hxx>
#include <Geom_RectangularTrimmedSurface.hxx>
#include <Geom_Surface.hxx>
#include <IntCurvesFace_ShapeIntersector.hxx>
#include <IntTools_Context.hxx>
#include <Precision.hxx>
#include <ShapeUpgrade_UnifySameDomain.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopLoc_Location.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Shell.hxx>
#include <TopoDS_Vertex.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Circ.hxx>
#include <gp_Lin.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <map>
#include <optional>
#include <set>
#include <utility>

namespace hc::features::thicken {

using model::detail::AncestorMap;
using model::detail::exactText;
using model::detail::ShapeMap;

namespace {

constexpr double kPi = 3.14159265358979323846;
constexpr std::array<TopAbs_ShapeEnum, 3> kParts{TopAbs_FACE, TopAbs_EDGE, TopAbs_VERTEX};
// Steps along a curved edge whose turn is measured.
constexpr int kTurnSamples = 32;
// The volume of the fused pieces agrees with the sum to this share.
constexpr double kVolumeShare = 1e-6;
// How far beside a face it is asked what covers the place, mm (above the tolerance of the offset).
constexpr double kBesideFace = 1e-3;

// Whether the mitres that end at one vertex meet the walls there at one point.
bool mitresEndWell(const Net& net, const std::vector<TopoDS_Face>& faces, const std::vector<EdgeEnd>& here, double reach) {
    std::vector<EdgeEnd> angled, open;
    for (const EdgeEnd& e : here) {
        if (net.edges[e.edge].isFree()) open.push_back(e);
        else if (net.edges[e.edge].angled) angled.push_back(e);
    }
    if (angled.empty() || open.empty()) return true;  // nothing mitred, or a corner inside the set
    std::vector<gp_Vec> walls;
    for (const EdgeEnd& e : open) {
        const auto w = flatWall(net, faces, e);
        if (!w) return false;
        walls.push_back(*w);
    }
    if (std::all_of(walls.begin(), walls.end(), [&](const gp_Vec& w) { return w.Crossed(walls.front()).Magnitude() <= kSameDirection; })) {
        // One plane for all, and all faces on the same side of it. With faces on both sides (around the corner of a step) the walls would lie
        // against each other inside the solid.
        std::optional<double> sideOfFirst;
        for (const EdgeEnd& e : open) {
            const auto into = intoFace(net.edges[e.edge], faces[net.edges[e.edge].faces.front()], net.parameter(e));
            if (!into) return false;
            const double side = into->Dot(walls.front());
            if (side * sideOfFirst.value_or(side) <= 0.0) return false;
            sideOfFirst = side;
        }
        // A mitre that runs along in that plane has no end in it.
        return std::all_of(angled.begin(), angled.end(), [&](const EdgeEnd& e) {
            const auto d = net.away(e);
            return d && std::abs(d->Dot(walls.front())) > kSameDirection;
        });
    }
    // Walls in different planes: the mitre (a straight one) has to meet them all at one point.
    if (angled.size() != 1) return false;
    const SetEdge& e = net.edges[angled.front().edge];
    if (BRepAdaptor_Curve(e.edge).GetType() != GeomAbs_Line) return false;
    const auto d = net.away(angled.front());
    const auto a = net.normal(faces, angled.front(), e.faces[0]), b = net.normal(faces, angled.front(), e.faces[1]);
    if (!d || !a || !b || 1.0 + a->Dot(*b) < kSharpestFold) return false;
    const gp_Vec m = mitreOf(*a, *b);
    std::optional<double> met;
    for (const gp_Vec& w : walls) {
        const double across = d->Dot(w);
        if (std::abs(across) < kSameDirection) return false;
        const double along = -m.Dot(w) / across;
        if (met && std::abs(along - *met) * reach > kSamePoint) return false;
        met = met.value_or(along);
    }
    return true;
}

// Whether two shapes have the same number of faces, edges and vertices.
bool sameNet(const TopoDS_Shape& a, const TopoDS_Shape& b) {
    return std::all_of(std::begin(kParts), std::end(kParts), [&](TopAbs_ShapeEnum kind) {
        ShapeMap ofA, ofB;
        TopExp::MapShapes(a, kind, ofA);
        TopExp::MapShapes(b, kind, ofB);
        return ofA.Extent() == ofB.Extent();
    });
}

// How often a solid covers a point, counted along a ray: 1 inside, 0 outside, 2 where it reaches into itself. Nothing when every ray tried
// runs along a face or through an edge.
std::optional<int> coverage(IntCurvesFace_ShapeIntersector& faces, const gp_Pnt& p) {
    for (const gp_Dir& way : {gp_Dir(0.31, 0.83, 0.47), gp_Dir(-0.71, 0.23, 0.66), gp_Dir(0.53, -0.37, -0.76), gp_Dir(-0.19, -0.58, 0.79), gp_Dir(0.87, 0.41, -0.28)}) {
        faces.Perform(gp_Lin(p, way), 0.0, Precision::Infinite());
        if (!faces.IsDone()) continue;
        int count = 0;
        bool clear = true;
        for (int i = 1; i <= faces.NbPnt() && clear; ++i) {
            gp_Pnt at;
            gp_Vec n;
            BRepGProp_Face(faces.Face(i)).Normal(faces.UParameter(i), faces.VParameter(i), at, n);
            const double across = n.Magnitude() > 1e-12 ? n.Normalized().Dot(gp_Vec(way)) : 0.0;
            clear = faces.State(i) == TopAbs_IN && std::abs(across) > 1e-3;
            count += across > 0.0 ? 1 : -1;
        }
        if (clear) return count;
    }
    return std::nullopt;
}

// Whether a solid reaches into itself or lies against itself: parts of its faces have material on their outer side.
bool reachesItself(const TopoDS_Shape& solid, double thickness, kernel::Interrupt& interrupt, const std::string& what) {
    BOPAlgo_CheckerSI checker;
    NCollection_List<TopoDS_Shape> arguments;
    arguments.Append(solid);
    checker.SetArguments(arguments);
    checker.SetNonDestructive(true);
    checker.Perform(interrupt.range());
    interrupt.throwIfStopped(what);
    if (!checker.HasErrors() && checker.DS().Interferences().IsEmpty()) return false;

    // Parts that are no neighbours touch. Walls that end in one line do so in a right solid too. The faces cut at all contacts: each piece has
    // the same on its outer side everywhere.
    ShapeMap faces;
    TopExp::MapShapes(solid, TopAbs_FACE, faces);
    NCollection_List<TopoDS_Shape> parts;
    for (int i = 1; i <= faces.Extent(); ++i) parts.Append(faces(i));
    BRepAlgoAPI_BuilderAlgo cut;
    cut.SetArguments(parts);
    cut.SetNonDestructive(true);
    cut.Build(interrupt.range());
    interrupt.throwIfStopped(what);
    if (!cut.IsDone() || cut.HasErrors()) return true;
    IntCurvesFace_ShapeIntersector rays;
    rays.Load(solid, Precision::Confusion());
    const occ::handle<IntTools_Context> context = new IntTools_Context;
    const double beside = std::min(kBesideFace, thickness / 100.0);
    for (int i = 1; i <= faces.Extent(); ++i) {
        const TopoDS_Face face = TopoDS::Face(faces(i));
        NCollection_List<TopoDS_Shape> pieces = cut.Modified(face);
        if (pieces.IsEmpty()) pieces.Append(face);
        for (const TopoDS_Shape& piece : pieces) {
            interrupt.throwIfStopped(what);
            gp_Pnt at;
            gp_Pnt2d uv;
            if (BOPTools_AlgoTools3D::PointInFace(TopoDS::Face(piece), at, uv, context) != 0) continue;
            gp_Vec n;
            BRepGProp_Face(face).Normal(uv.X(), uv.Y(), at, n);
            if (n.Magnitude() < 1e-12) continue;
            n.Normalize();
            const auto outer = coverage(rays, at.Translated(n * beside)), inner = coverage(rays, at.Translated(n * -beside));
            if ((outer && *outer != 0) || (inner && *inner != 1)) return true;
        }
    }
    return false;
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

// ------------------------------------------------------------------------------------------------ the pieces

// What a face of a piece is in the result. The order is the order of precedence where faces of several pieces become one.
enum class Role { Base, Offset, Wall, End };
// base and offset: the index of the chosen face; wall and end: the index of the edge in the net.
using Label = std::pair<Role, std::size_t>;
using Labelled = std::vector<std::pair<TopoDS_Shape, Label>>;

struct Piece {
    TopoDS_Shape solid;
    Labelled faces;  // the faces that can be on the outside of the result
};

// The mitre at an edge between two faces at a distance along their normals (negative: against them), as two halves that meet in the mitre
// plane, each with the outer face of its chosen face.
struct Mitre {
    std::string failure;
    std::array<Piece, 2> halves;                        // of SetEdge::faces[0] and [1]
    std::array<std::array<TopoDS_Shape, 2>, 2> ends;    // [half][0 at the first end of the edge, 1 at the last]; null on a whole circle
    double volume = 0.0;
};

Mitre mitreAlong(const SetEdge& e, const std::vector<TopoDS_Face>& faces, double distance, Role role) {
    Mitre out;
    const BRepAdaptor_Curve curve(e.edge);
    const BRepAdaptor_Surface s0(faces[e.faces[0]]), s1(faces[e.faces[1]]);
    const bool line = curve.GetType() == GeomAbs_Line && s0.GetType() == GeomAbs_Plane && s1.GetType() == GeomAbs_Plane;
    const bool turned = curve.GetType() == GeomAbs_Circle && turnedAround(s0, curve.Circle().Axis()) && turnedAround(s1, curve.Circle().Axis());
    const auto a = normalAt(e.edge, faces[e.faces[0]], e.first), b = normalAt(e.edge, faces[e.faces[1]], e.first);
    if ((!line && !turned) || !a || !b) {
        out.failure = "those two meet at an angle along an edge that is neither a straight one between flat faces nor a circle both are turned around";
        return out;
    }
    if (1.0 + a->Dot(*b) < kSharpestFold) {
        out.failure = "those two are folded onto each other too sharply";
        return out;
    }
    const gp_Pnt p = curve.Value(e.first);
    const gp_Pnt mitre = p.Translated(mitreOf(*a, *b) * distance);
    if (turned) {
        // The cross section must stay on its side of the axis.
        const gp_Pnt centre = curve.Circle().Location();
        if (gp_Vec(centre, mitre).Dot(gp_Vec(centre, p).Normalized()) < kSamePoint) {
            out.failure = "their offset reaches the axis of the edge between them";
            return out;
        }
    }
    for (std::size_t h = 0; h < 2; ++h) {
        const TopoDS_Vertex v0 = BRepBuilderAPI_MakeVertex(p).Vertex();
        const TopoDS_Vertex v1 = BRepBuilderAPI_MakeVertex(p.Translated((h == 0 ? *a : *b) * distance)).Vertex();
        const TopoDS_Vertex v2 = BRepBuilderAPI_MakeVertex(mitre).Vertex();
        const TopoDS_Edge in = BRepBuilderAPI_MakeEdge(v0, v1).Edge();
        const TopoDS_Edge outer = BRepBuilderAPI_MakeEdge(v1, v2).Edge();
        const TopoDS_Edge back = BRepBuilderAPI_MakeEdge(v2, v0).Edge();
        const TopoDS_Wire wire = BRepBuilderAPI_MakeWire(in, outer, back).Wire();
        const TopoDS_Face section = BRepBuilderAPI_MakeFace(wire, true).Face();
        TopoDS_Shape made;
        NCollection_List<TopoDS_Shape> outerFaces;
        if (line) {
            BRepPrimAPI_MakePrism sweep(section, gp_Vec(p, curve.Value(e.last)));
            made = sweep.Shape();
            outerFaces = sweep.Generated(outer);
            out.ends[h] = {sweep.FirstShape(), sweep.LastShape()};
        } else if (e.last - e.first >= 2.0 * kPi - 1e-9) {
            BRepPrimAPI_MakeRevol sweep(section, curve.Circle().Axis());
            made = sweep.Shape();
            outerFaces = sweep.Generated(outer);
        } else {
            BRepPrimAPI_MakeRevol sweep(section, curve.Circle().Axis(), e.last - e.first);
            made = sweep.Shape();
            outerFaces = sweep.Generated(outer);
            out.ends[h] = {sweep.FirstShape(), sweep.LastShape()};
        }
        TopoDS_Solid solid;
        for (TopExp_Explorer ex(made, TopAbs_SOLID); ex.More(); ex.Next()) solid = TopoDS::Solid(ex.Current());
        if (solid.IsNull() || !BRepLib::OrientClosedSolid(solid)) {
            out.failure = "the mitre between them cannot be built";
            return out;
        }
        out.volume += kernel::measureVolume(solid);
        out.halves[h].solid = solid;
        for (const TopoDS_Shape& f : outerFaces)
            if (f.ShapeType() == TopAbs_FACE) out.halves[h].faces.push_back({f, Label{role, e.faces[h]}});
    }
    return out;
}

// The corner between three planes through one point: their outward normals and the chosen faces they belong to.
struct Corner {
    gp_Pnt at;
    std::array<gp_Vec, 3> normals;
    std::array<std::size_t, 3> faces{};
};

// The body between the corner, the three mitres and the point where the planes offset by the distance meet. Nothing when the planes have
// no such point or the body is none.
std::optional<Piece> cornerPiece(const Corner& c, double distance, Role role) {
    const gp_Vec &a = c.normals[0], &b = c.normals[1], &n = c.normals[2];
    const double det = a.Dot(b.Crossed(n));
    if (std::abs(det) < 1e-6) return std::nullopt;
    const gp_Vec tip = (b.Crossed(n) + n.Crossed(a) + a.Crossed(b)) / det;
    // The points: 0 the corner, 1 to 3 its offsets along the normals, 4 to 6 the mitres of the pairs (a b, b n, n a), 7 the tip.
    const std::array<gp_Vec, 8> way{gp_Vec(0, 0, 0), a, b, n, mitreOf(a, b), mitreOf(b, n), mitreOf(n, a), tip};
    std::array<gp_Pnt, 8> point;
    std::array<TopoDS_Vertex, 8> vertex;
    gp_XYZ middle(0, 0, 0);
    for (std::size_t i = 0; i < 8; ++i) {
        point[i] = c.at.Translated(way[i] * distance);
        vertex[i] = BRepBuilderAPI_MakeVertex(point[i]).Vertex();
        middle += point[i].XYZ() / 8.0;
    }
    std::map<std::pair<std::size_t, std::size_t>, TopoDS_Edge> edges;
    const auto edgeOf = [&](std::size_t i, std::size_t k) {
        const std::pair<std::size_t, std::size_t> key(std::min(i, k), std::max(i, k));
        const auto it = edges.find(key);
        if (it != edges.end()) return it->second;
        const TopoDS_Edge made = BRepBuilderAPI_MakeEdge(vertex[key.first], vertex[key.second]).Edge();
        edges.emplace(key, made);
        return made;
    };
    // The first three are the outer faces, in the order of the normals.
    const std::array<std::array<std::size_t, 4>, 6> quads{{{{1, 4, 7, 6}}, {{2, 5, 7, 4}}, {{3, 6, 7, 5}}, {{0, 1, 4, 2}}, {{0, 2, 5, 3}}, {{0, 3, 6, 1}}}};
    Piece out;
    TopoDS_Shell shell;
    BRep_Builder builder;
    builder.MakeShell(shell);
    for (std::size_t q = 0; q < quads.size(); ++q) {
        std::array<std::size_t, 4> order = quads[q];
        gp_Vec normal = gp_Vec(point[order[0]], point[order[2]]).Crossed(gp_Vec(point[order[1]], point[order[3]]));
        if (normal.Magnitude() < 1e-12) return std::nullopt;
        if (normal.Dot(gp_Vec(gp_Pnt(middle), point[order[0]])) < 0.0) {
            std::swap(order[1], order[3]);
            normal.Reverse();
        }
        // The wire runs around the outward normal, each edge taken in that direction.
        TopoDS_Wire wire;
        builder.MakeWire(wire);
        for (std::size_t k = 0; k < 4; ++k) {
            const std::size_t from = order[k], to = order[(k + 1) % 4];
            builder.Add(wire, edgeOf(from, to).Oriented(from < to ? TopAbs_FORWARD : TopAbs_REVERSED));
        }
        wire.Closed(true);
        BRepBuilderAPI_MakeFace face(gp_Pln(point[order[0]], gp_Dir(normal)), wire, true);
        if (!face.IsDone()) return std::nullopt;
        builder.Add(shell, face.Face());
        if (q < 3) out.faces.push_back({face.Face(), Label{role, c.faces[q]}});
    }
    shell.Closed(true);
    TopoDS_Solid solid;
    builder.MakeSolid(solid);
    builder.Add(solid, shell);
    if (!BRepLib::OrientClosedSolid(solid)) return std::nullopt;
    out.solid = solid;
    return out;
}

// The label of every face of a shape (the index order of TopExp::MapShapes, filled into all); nothing for a face the list does not hold.
std::vector<std::optional<Label>> labelsOf(const TopoDS_Shape& shape, const Labelled& list, ShapeMap& all) {
    TopExp::MapShapes(shape, TopAbs_FACE, all);
    std::vector<std::optional<Label>> labels(static_cast<std::size_t>(all.Extent()));
    for (const auto& entry : list) {
        const int at = all.FindIndex(entry.first);
        if (at <= 0) continue;
        std::optional<Label>& l = labels[static_cast<std::size_t>(at - 1)];
        if (!l || entry.second < *l) l = entry.second;
    }
    return labels;
}

// Turns the cylinder or cone under a face around its own axis until the place its angles are counted from lies opposite the face. The
// merge of the kernel leaves faces apart when the outline of the one they make runs over that place. The shape does not change. The face
// must not share its surface with another one (a copy does not).
void turnOriginAway(const TopoDS_Face& face) {
    TopLoc_Location place;
    occ::handle<Geom_Surface> surface = BRep_Tool::Surface(face, place);
    while (const auto trimmed = occ::down_cast<Geom_RectangularTrimmedSurface>(surface)) surface = trimmed->BasisSurface();
    const auto basis = occ::down_cast<Geom_ElementarySurface>(surface);
    const GeomAbs_SurfaceType type = BRepAdaptor_Surface(face).GetType();
    if (!basis || (type != GeomAbs_Cylinder && type != GeomAbs_Cone)) return;
    // All the way around: there is a seam, and the merge knows about seams.
    for (TopExp_Explorer ex(face, TopAbs_EDGE); ex.More(); ex.Next())
        if (BRep_Tool::IsClosed(TopoDS::Edge(ex.Current()), face)) return;
    double first = 0.0, last = 0.0, low = 0.0, high = 0.0;
    BRepTools::UVBounds(face, first, last, low, high);
    const double angle = (first + last) / 2.0 - kPi;
    const auto turned = occ::down_cast<Geom_ElementarySurface>(basis->Copy());
    // The angles of a left-handed system run the other way around its axis.
    turned->Rotate(basis->Axis(), basis->Position().Direct() ? angle : -angle);
    putOnSurface(face, occ::handle<Geom_Surface>(turned), angle);
}

// The pieces fused into one solid in which the pieces of one face are one face again. Fills the solid and the lists of `out`, or its
// failure.
void joinPieces(const std::vector<Piece>& pieces, const Net& net, std::size_t faceCount, const ThickParams& p, kernel::Interrupt& interrupt, ThickSet& out) {
    const auto stopHere = [&] { interrupt.throwIfStopped(p.what); };
    NCollection_List<TopoDS_Shape> arguments, tools;
    arguments.Append(pieces.front().solid);
    for (std::size_t i = 1; i < pieces.size(); ++i) tools.Append(pieces[i].solid);
    BRepAlgoAPI_Fuse fuse;
    fuse.SetArguments(arguments);
    fuse.SetTools(tools);
    fuse.SetNonDestructive(true);
    fuse.Build(interrupt.range());
    stopHere();
    if (!fuse.IsDone() || fuse.HasErrors()) {
        out.failure = "the thickened faces cannot be joined (" + model::detail::kernelErrors(fuse) + ").";
        return;
    }
    // A copy: the faces of the fuse can be those of the body, and turnOriginAway writes into them.
    BRepBuilderAPI_Copy copy(fuse.Shape());
    const TopoDS_Shape fused = copy.Shape();
    if (const int solids = model::detail::solidCount(fused); solids != 1) {
        out.failure = "the thickened faces join to " + std::to_string(solids) + " solids instead of one.";
        return;
    }

    // What each face of the result is. Where faces of several pieces become one, the first role counts.
    ShapeMap inFuse;
    TopExp::MapShapes(fuse.Shape(), TopAbs_FACE, inFuse);
    Labelled afterFuse;
    for (const Piece& piece : pieces)
        for (const auto& entry : piece.faces) {
            if (fuse.IsDeleted(entry.first)) continue;
            const NCollection_List<TopoDS_Shape> became = fuse.Modified(entry.first);
            if (became.IsEmpty() && inFuse.Contains(entry.first)) afterFuse.push_back({copy.ModifiedShape(entry.first), entry.second});
            for (const TopoDS_Shape& s : became)
                if (inFuse.Contains(s)) afterFuse.push_back({copy.ModifiedShape(s), entry.second});
        }
    ShapeMap fusedFaces;
    const std::vector<std::optional<Label>> labels = labelsOf(fused, afterFuse, fusedFaces);
    if (std::any_of(labels.begin(), labels.end(), [](const std::optional<Label>& l) { return !l.has_value(); })) {
        out.failure = "two of the faces meet at an angle and the solids they grow to overlap only partly there.";
        return;
    }

    for (std::size_t i = 0; i < labels.size(); ++i)
        if (std::count(labels.begin(), labels.end(), labels[i]) > 1) turnOriginAway(TopoDS::Face(fusedFaces(static_cast<int>(i) + 1)));

    // Only an edge between two pieces of one face, wall or end may go.
    ShapeUpgrade_UnifySameDomain merge(fused, true, true, false);
    AncestorMap edgeFaces;
    TopExp::MapShapesAndAncestors(fused, TopAbs_EDGE, TopAbs_FACE, edgeFaces);
    ShapeMap freed;
    for (int i = 1; i <= edgeFaces.Extent(); ++i) {
        std::set<int> at;
        for (const TopoDS_Shape& f : edgeFaces(i)) at.insert(fusedFaces.FindIndex(f));
        const bool one = at.size() == 2 && *at.begin() > 0 && labels[static_cast<std::size_t>(*at.begin() - 1)] == labels[static_cast<std::size_t>(*at.rbegin() - 1)];
        if (one) TopExp::MapShapes(edgeFaces.FindKey(i), TopAbs_VERTEX, freed);
        else merge.KeepShape(edgeFaces.FindKey(i));
    }
    ShapeMap corners;
    TopExp::MapShapes(fused, TopAbs_VERTEX, corners);
    for (int i = 1; i <= corners.Extent(); ++i)
        if (!freed.Contains(corners(i))) merge.KeepShape(corners(i));
    // ShapeUpgrade_UnifySameDomain takes no range: not stoppable from inside, asked right after.
    merge.Build();
    stopHere();
    const TopoDS_Shape single = model::detail::singleSolid(merge.Shape());
    if (single.IsNull() || single.ShapeType() != TopAbs_SOLID) {
        out.failure = "the thickened faces join to no solid.";
        return;
    }
    out.solid = TopoDS::Solid(single);
    Labelled afterMerge;
    for (int i = 1; i <= fusedFaces.Extent(); ++i) {
        const Label label = *labels[static_cast<std::size_t>(i - 1)];
        const NCollection_List<TopoDS_Shape> became = merge.History()->Modified(fusedFaces(i));
        if (became.IsEmpty()) afterMerge.push_back({fusedFaces(i), label});
        for (const TopoDS_Shape& s : became) afterMerge.push_back({s, label});
    }

    ShapeMap all;
    const std::vector<std::optional<Label>> finals = labelsOf(out.solid, afterMerge, all);
    out.base.assign(faceCount, {});
    out.offset.assign(faceCount, {});
    std::map<std::size_t, std::vector<TopoDS_Shape>> walls, ends;
    for (int i = 1; i <= all.Extent(); ++i) {
        const std::optional<Label>& l = finals[static_cast<std::size_t>(i - 1)];
        if (!l) {
            out.failure = "the kernel lost track of a face while it joined the thickened faces.";
            return;
        }
        switch (l->first) {
        case Role::Base: out.base[l->second].push_back(all(i)); break;
        case Role::Offset: out.offset[l->second].push_back(all(i)); break;
        case Role::Wall: walls[l->second].push_back(all(i)); break;
        case Role::End: ends[l->second].push_back(all(i)); break;
        }
    }
    for (const auto& entry : walls) out.walls.push_back({net.edges[entry.first].edge, entry.second});
    for (const auto& entry : ends) out.ends.push_back({net.edges[entry.first].edge, entry.second});
}

} // namespace

bool endsFit(const std::vector<TopoDS_Face>& faces, const ThickParams& p) {
    if (faces.size() < 2) return true;
    const Net net = netOf(faces, p);
    const double reach = p.both ? p.thickness / 2.0 : p.thickness;
    return std::all_of(net.at.begin(), net.at.end(), [&](const std::vector<EdgeEnd>& here) { return mitresEndWell(net, faces, here, reach); });
}

double turnOfMitres(const std::vector<TopoDS_Face>& faces, const ThickParams& p) {
    if (faces.size() < 2) return 0.0;
    double turn = 0.0;
    for (const SetEdge& e : netOf(faces, p).edges) {
        if (!e.angled) continue;
        const BRepAdaptor_Curve curve(e.edge);
        if (curve.GetType() == GeomAbs_Line) continue;
        std::optional<gp_Vec> before;
        for (int k = 0; k <= kTurnSamples; ++k) {
            gp_Pnt at;
            gp_Vec d;
            curve.D1(e.first + (e.last - e.first) * k / kTurnSamples, at, d);
            if (d.Magnitude() < 1e-12) continue;
            if (before) turn += before->Angle(d);
            before = d;
        }
    }
    return turn;
}

ThickSet thickenWhole(const std::vector<TopoDS_Face>& faces, const ThickParams& p, kernel::Interrupt& interrupt) {
    ThickSet out;
    const auto stopHere = [&] { interrupt.throwIfStopped(p.what); };
    const auto fail = [&](const std::string& why) {
        out.failure = why;
        return std::move(out);
    };

    // What the kernel's offset cannot take is found before it is asked: it ends the process, or gives a solid turned inside out.
    const Net net = netOf(faces, p);
    if (std::string why = foldsOver(net, faces, p); !why.empty()) {
        out.tooThick = true;
        return fail(why);
    }
    stopHere();

    // The shell of the faces, copied: the body's geometry is not ours to touch. The faces share the body's edges, so no sewing.
    TopoDS_Shell shell;
    BRep_Builder builder;
    builder.MakeShell(shell);
    for (const TopoDS_Face& face : faces) builder.Add(shell, face);
    BRepBuilderAPI_Copy copy(shell, true, false);
    stopHere();
    const TopoDS_Shape copied = copy.Shape();

    // Free edges of the faces: the ones that only one face holds (a seam is held twice by its own face; poles are degenerate).
    std::vector<TopoDS_Edge> freeEdges;
    {
        ShapeMap edges;
        std::vector<int> count;
        for (const TopoDS_Face& face : faces)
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
    BRepOffset_MakeOffset shift, thick;
    TopoDS_Shape thickInput = copied;
    try {
        if (p.both) {
            shift.Initialize(copied, -p.thickness / 2.0, kOffsetTolerance, BRepOffset_Skin, true, false, GeomAbs_Intersection, false, false);
            shift.MakeOffsetShape(interrupt.range());
            stopHere();
            if (!shift.IsDone()) return fail(std::string("the faces cannot be moved half the thickness to the other side (") + offsetErrorText(shift.Error()) + ").");
            thickInput = shift.Shape();
            if (thickInput.IsNull()) return fail("the kernel gave no shape for the faces moved half the thickness to the other side.");
            // Moved that far a mitre can reach a hole or another border of its faces, and the kernel then fills the hole or cuts a face
            // apart. Thickening such a set ends the process like an end that does not fit.
            if (!sameNet(copied, thickInput) || !BRepCheck_Analyzer(thickInput).IsValid())
                return fail("moved half the thickness to the other side, the faces reach a hole or another border of theirs; the thickness is too large for them.");
        }
        thick.Initialize(thickInput, p.growth * p.thickness, kOffsetTolerance, BRepOffset_Skin, true, false, GeomAbs_Intersection, true, false);
        thick.MakeThickSolid(interrupt.range());
        stopHere();
        if (!thick.IsDone()) return fail(std::string("the faces cannot be thickened by ") + exactText(p.thickness) + " mm (" + offsetErrorText(thick.Error()) + ").");
    } catch (const Standard_Failure&) {
        stopHere();
        return fail("the kernel failed while thickening (" + model::detail::describeFailure() + ").");
    }

    // One solid; a hollow result (a closed set of faces) is one solid with an inner shell.
    std::vector<TopoDS_Shape> solids;
    for (TopExp_Explorer ex(thick.Shape(), TopAbs_SOLID); ex.More(); ex.Next()) solids.push_back(ex.Current());
    if (solids.size() != 1) return fail(std::string("the kernel built ") + std::to_string(solids.size()) + " solids instead of one.");
    out.solid = TopoDS::Solid(solids.front());
    // The offset in the direction of the normal comes back with its shell turned inward (a negative volume); turn it right.
    if (!BRepLib::OrientClosedSolid(out.solid)) return fail("the solid the kernel built cannot be oriented.");
    stopHere();

    // The volume worked out from the faces, and no part of the solid in another one: the kernel checks neither, and a solid that reaches
    // into itself (the layers of two faces that are not neighbours) has the right volume, the shared part counted twice. A single plane,
    // cylinder, cone, sphere or torus cannot.
    if (const auto between = volumeBetween(net, faces, p)) {
        out.volume = between->value;
        out.slack = between->slack;
    }
    if (BRepCheck_Analyzer(out.solid).IsValid()) {
        stopHere();
        if (out.volume) {
            const double volume = kernel::measureVolume(out.solid);
            if (!(std::abs(volume - *out.volume) <= kVolumeShare * *out.volume + out.slack))
                return fail("the kernel built a solid of " + exactText(volume) + " mm^3 instead of " + exactText(*out.volume) + " mm^3; the thickness does not fit the faces.");
        }
        if ((faces.size() > 1 || !out.volume) && reachesItself(out.solid, p.thickness, interrupt, p.what))
            return fail("the thickness is too large for the faces: what grows from one of them reaches what grows from another.");
        stopHere();
    }

    // The faces: what the history says each selected face became.
    ShapeMap known;
    for (const TopoDS_Face& face : faces) {
        const TopoDS_Shape start = copy.ModifiedShape(face);
        std::vector<TopoDS_Shape> base, offset;
        if (p.both) {
            for (const TopoDS_Shape& s : shift.Generated(start)) base.push_back(s);
        } else {
            base.push_back(start);
        }
        for (const TopoDS_Shape& b : base)
            for (const TopoDS_Shape& o : thick.Generated(b))
                if (o.ShapeType() == TopAbs_FACE) offset.push_back(o);
        for (const TopoDS_Shape& s : base) known.Add(s);
        for (const TopoDS_Shape& s : offset) known.Add(s);
        out.base.push_back(std::move(base));
        out.offset.push_back(std::move(offset));
    }

    // The walls: along every free edge the one face of the result that is neither base nor offset.
    AncestorMap around;
    TopExp::MapShapesAndAncestors(out.solid, TopAbs_EDGE, TopAbs_FACE, around);
    for (const TopoDS_Edge& edge : freeEdges) {
        const TopoDS_Shape start = copy.ModifiedShape(edge);
        std::vector<TopoDS_Shape> ends;
        if (p.both) {
            for (const TopoDS_Shape& s : shift.Generated(start)) ends.push_back(s);
        } else {
            ends.push_back(start);
        }
        AlongEdge wall;
        wall.edge = edge;
        for (const TopoDS_Shape& e : ends) {
            const int k = around.FindIndex(e);
            if (k <= 0) continue;
            for (const TopoDS_Shape& a : around(k))
                if (!known.Contains(a)) wall.faces.push_back(a);
        }
        out.walls.push_back(std::move(wall));
    }
    return out;
}

ThickSet thickenPieces(const std::vector<TopoDS_Face>& faces, const ThickParams& p, kernel::Interrupt& interrupt) {
    ThickSet out;
    const auto stopHere = [&] { interrupt.throwIfStopped(p.what); };
    const auto fail = [&](const std::string& why) {
        out.failure = why;
        return std::move(out);
    };
    // Why the pieces are needed, at the start of every reason why they do not work either.
    const std::string step = "two of the faces meet at an angle, the border of the faces does not cross their edge squarely, and ";
    const Net net = netOf(faces, p);
    if (!net.clean) return fail(step + "a face has no clear direction at one of the edges.");

    // ---- The parts: the faces that continue each other smoothly (part: the lowest index of a face in it).
    std::vector<std::size_t> part(faces.size());
    for (std::size_t i = 0; i < part.size(); ++i) part[i] = i;
    for (bool changed = true; changed;) {
        changed = false;
        for (const SetEdge& e : net.edges) {
            if (e.isFree() || e.angled || part[e.faces[0]] == part[e.faces[1]]) continue;
            part[e.faces[0]] = part[e.faces[1]] = std::min(part[e.faces[0]], part[e.faces[1]]);
            changed = true;
        }
    }
    const auto splits = [&](const SetEdge& e) { return e.angled && part[e.faces[0]] != part[e.faces[1]]; };

    std::vector<Piece> pieces;
    std::vector<bool> bent;  // by piece: it has a curved face
    double expected = 0.0;
    ShapeMap edgeIndex;  // index - 1: the edge of the net
    for (const SetEdge& e : net.edges) edgeIndex.Add(e.edge);
    for (const std::size_t root : std::set<std::size_t>(part.begin(), part.end())) {
        std::vector<TopoDS_Face> own;
        std::vector<std::size_t> index;
        for (std::size_t i = 0; i < faces.size(); ++i)
            if (part[i] == root) {
                own.push_back(faces[i]);
                index.push_back(i);
            }
        if (!endsFit(own, p)) return fail(step + "those two continue each other smoothly elsewhere, so they cannot be thickened one by one.");
        ThickSet made = thickenWhole(own, p, interrupt);
        if (!made.failure.empty()) return made;
        if (!BRepCheck_Analyzer(made.solid).IsValid()) return fail("the kernel built no valid solid for one of the faces.");
        stopHere();
        expected += kernel::measureVolume(made.solid);
        Piece piece;
        piece.solid = made.solid;
        for (std::size_t k = 0; k < own.size(); ++k) {
            for (const TopoDS_Shape& s : made.base[k]) piece.faces.push_back({s, Label{Role::Base, index[k]}});
            for (const TopoDS_Shape& s : made.offset[k]) piece.faces.push_back({s, Label{Role::Offset, index[k]}});
        }
        for (const AlongEdge& w : made.walls) {
            const int at = edgeIndex.FindIndex(w.edge);
            // A wall on an edge to another chosen face lies against that face's piece, or in its base face.
            if (at <= 0 || !net.edges[static_cast<std::size_t>(at - 1)].isFree()) continue;
            for (const TopoDS_Shape& s : w.faces) piece.faces.push_back({s, Label{Role::Wall, static_cast<std::size_t>(at - 1)}});
        }
        pieces.push_back(std::move(piece));
        bent.push_back(std::any_of(own.begin(), own.end(), [](const TopoDS_Face& f) { return BRepAdaptor_Surface(f).GetType() != GeomAbs_Plane; }));
    }
    if (pieces.size() < 2) return fail("the faces continue each other smoothly and cannot be thickened one by one.");
    // The parts with a curved face first: where the wall of a flat part lies in the base of a curved one, the fuse keeps the surface of the
    // first, and the pieces of the curved base are on one surface then.
    {
        std::vector<Piece> sorted;
        for (const bool curved : {true, false})
            for (std::size_t i = 0; i < pieces.size(); ++i)
                if (bent[i] == curved) sorted.push_back(std::move(pieces[i]));
        pieces = std::move(sorted);
    }

    // ---- Each edge between two parts: on which side the gap is (1 outside, at a convex edge; -1 inside, at a concave one).
    std::vector<int> gapSide(net.edges.size(), 0);
    for (std::size_t i = 0; i < net.edges.size(); ++i) {
        const SetEdge& e = net.edges[i];
        if (!splits(e)) continue;
        const auto side = gapSideOf(e, faces);
        if (!side) return fail(step + "a face has no clear direction at one of the edges.");
        gapSide[i] = *side;
    }

    // The wall an end face of a mitre's half lies in: a wall of its own part first, then one of another part at the same corner. Where it
    // lies in none it is a face of its own.
    const auto labelOfEnd = [&](std::size_t edge, bool atFirst, std::size_t face) -> Label {
        for (const std::vector<EdgeEnd>& here : net.at) {
            const auto self = std::find_if(here.begin(), here.end(), [&](const EdgeEnd& e) { return e.edge == edge && e.atFirst == atFirst; });
            if (self == here.end()) continue;
            const auto across = net.away(*self);
            if (!across) break;
            for (const bool own : {true, false})
                for (const EdgeEnd& o : here) {
                    if (!net.edges[o.edge].isFree() || (part[net.edges[o.edge].faces.front()] == part[face]) != own) continue;
                    const auto w = flatWall(net, faces, o);
                    if (w && w->Crossed(*across).Magnitude() <= kSameDirection) return Label{Role::Wall, o.edge};
                }
        }
        return Label{Role::End, edge};
    };

    // ---- The mitres: pieces on the side of the gap, the volume the parts share on the other side.
    for (std::size_t i = 0; i < net.edges.size(); ++i) {
        const SetEdge& e = net.edges[i];
        if (!splits(e)) continue;
        for (const double distance : distancesOf(p)) {
            const bool gap = distance * gapSide[i] > 0.0;
            if (!gap) {
                const auto a = normalAt(e.edge, faces[e.faces[0]], e.first), b = normalAt(e.edge, faces[e.faces[1]], e.first);
                if (!a || !b || a->Dot(*b) < -kSameDirection)
                    return fail(step + "those two meet at a sharp angle on the side the thickness grows to, so each would grow through the other.");
            }
            Mitre m = mitreAlong(e, faces, distance, p.both && distance < 0.0 ? Role::Base : Role::Offset);
            stopHere();
            if (!m.failure.empty()) return fail(step + m.failure + ".");
            if (!gap) {
                expected -= m.volume;
                continue;
            }
            expected += m.volume;
            for (std::size_t h = 0; h < 2; ++h) {
                for (const bool atFirst : {true, false}) {
                    const TopoDS_Shape& face = m.ends[h][atFirst ? 0 : 1];
                    if (!face.IsNull() && face.ShapeType() == TopAbs_FACE) m.halves[h].faces.push_back({face, labelOfEnd(i, atFirst, e.faces[h])});
                }
                pieces.push_back(std::move(m.halves[h]));
            }
        }
    }

    // ---- The corners where mitres meet.
    for (const std::vector<EdgeEnd>& here : net.at) {
        std::vector<EdgeEnd> meeting;
        for (const EdgeEnd& e : here)
            if (splits(net.edges[e.edge])) meeting.push_back(e);
        if (meeting.size() < 2) continue;
        std::vector<gp_Vec> normals;
        std::vector<std::size_t> owners;
        bool flat = true;
        for (const EdgeEnd& e : meeting)
            for (const std::size_t f : net.edges[e.edge].faces) {
                const auto n = net.normal(faces, e, f);
                if (!n) return fail(step + "a face has no clear direction at one of the corners.");
                if (BRepAdaptor_Surface(faces[f]).GetType() != GeomAbs_Plane) flat = false;
                if (std::any_of(normals.begin(), normals.end(), [&](const gp_Vec& m) { return m.Angle(*n) <= smoothAngle(p); })) continue;
                normals.push_back(*n);
                owners.push_back(f);
            }
        // Two directions: the mitre runs on along the next edge with the same cross section.
        if (meeting.size() == 2 && normals.size() == 2) continue;
        if (meeting.size() != 3 || normals.size() != 3 || !flat)
            return fail(step + "the faces meet at a corner that is not one of three flat faces.");
        Corner corner;
        corner.at = net.point(meeting.front());
        for (std::size_t k = 0; k < 3; ++k) {
            corner.normals[k] = normals[k];
            corner.faces[k] = owners[k];
        }
        const bool square = std::abs(normals[0].Dot(normals[1])) <= kSameDirection && std::abs(normals[1].Dot(normals[2])) <= kSameDirection &&
                            std::abs(normals[2].Dot(normals[0])) <= kSameDirection;
        const int side = gapSide[meeting[0].edge];
        const bool alike = gapSide[meeting[1].edge] == side && gapSide[meeting[2].edge] == side;
        if (!alike && !square) return fail(step + "three of the faces meet at a corner that has raised and hollow edges and is not square.");
        for (const double distance : distancesOf(p)) {
            if (!alike) {
                // A square corner with convex and concave edges: what meets there (two mitres, or a mitre and a part) shares its cube once.
                expected -= std::abs(distance * distance * distance);
                continue;
            }
            auto piece = cornerPiece(corner, distance, p.both && distance < 0.0 ? Role::Base : Role::Offset);
            if (!piece) return fail(step + "the corner between three of the faces cannot be filled.");
            // On the side of the gap the piece is added. On the other side the parts share it in pairs, which was taken off once too often.
            expected += kernel::measureVolume(piece->solid);
            if (distance * side > 0.0) pieces.push_back(std::move(*piece));
        }
    }

    // ---- One solid of all the pieces, checked against their sum.
    for (const Piece& piece : pieces)
        if (!BRepCheck_Analyzer(piece.solid).IsValid()) return fail("a part of the thickened faces is no valid solid.");
    stopHere();
    try {
        joinPieces(pieces, net, faces.size(), p, interrupt, out);
    } catch (const Standard_Failure&) {
        stopHere();
        return fail("the kernel failed while it joined the thickened faces (" + model::detail::describeFailure() + ").");
    }
    if (!out.failure.empty()) return out;
    if (!BRepCheck_Analyzer(out.solid).IsValid()) return fail("the thickened faces join to no valid solid.");
    const double volume = kernel::measureVolume(out.solid);
    stopHere();
    if (!(std::abs(volume - expected) <= kVolumeShare * expected))
        return fail(step + "the solids they grow to reach into each other further than along that edge (" + exactText(volume) + " mm^3 instead of " +
                    exactText(expected) + " mm^3).");
    out.volume = expected;
    return out;
}

ThickSet thickenSet(const std::vector<TopoDS_Face>& faces, const ThickParams& p, kernel::Interrupt& interrupt) {
    if (!endsFit(faces, p)) return thickenPieces(faces, p, interrupt);
    ThickSet whole = thickenWhole(faces, p, interrupt);
    if (whole.failure.empty() || whole.tooThick || faces.size() < 2) return whole;
    ThickSet pieces = thickenPieces(faces, p, interrupt);
    return pieces.failure.empty() ? pieces : whole;
}

} // namespace hc::features::thicken
