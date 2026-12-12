#include "model/geometry.hpp"

#include "core/errors.hpp"
#include "features/edge_chains.hpp"
#include "inspect/inspect_geometry.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/local_points.hpp"
#include "model/payload.hpp"
#include "model/shape_tools.hpp"
#include "naming/resolve.hpp"

#include <BRepBndLib.hxx>
#include <BRepLib_ToolTriangulatedShape.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRep_CurveRepresentation.hxx>
#include <BRep_TEdge.hxx>
#include <BRep_TFace.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <Poly_Polygon3D.hxx>
#include <Poly_PolygonOnTriangulation.hxx>
#include <Poly_Triangulation.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <gp_Trsf.hxx>

#include <algorithm>
#include <chrono>
#include <numbers>
#include <utility>
#include <vector>

namespace hc::model {

using namespace detail;

namespace {

using Clock = std::chrono::steady_clock;
double msSince(Clock::time_point t0) { return std::chrono::duration<double, std::milli>(Clock::now() - t0).count(); }

// What BRepMesh_IncrementalMesh writes into a shape in place, recorded before it runs so a cancelled mesh can be undone.
// The mesher stores the triangulation of each face as soon as that face is done (BRepMesh_BaseMeshAlgo::Perform), also a
// partial one when the break comes inside the face; the polygons of the edges on those triangulations only at the end
// (BRepMesh_ModelPostProcessor). Before that it removes the triangulations and edge polygons it finds outdated
// (BRepMesh_ModelPreProcessor). The body's shape is a cached step result whose faces are shared with earlier and later
// body states, and the next mesher call reuses every face triangulation it finds with matching parameters: a partial one
// left by a cancel would be taken as complete. So faces and edges get back exactly what they had: the same triangulation
// objects, the same edge representation objects, the same state flags.
class MeshWrites {
public:
    explicit MeshWrites(const TopoDS_Shape& shape) {
        ShapeMap faces, edges;
        TopExp::MapShapes(shape, TopAbs_FACE, faces);
        TopExp::MapShapes(shape, TopAbs_EDGE, edges);
        faces_.reserve(static_cast<std::size_t>(faces.Extent()));
        for (int i = 1; i <= faces.Extent(); ++i) {
            const occ::handle<BRep_TFace> tf = occ::down_cast<BRep_TFace>(faces(i).TShape());
            if (tf.IsNull()) continue;
            faces_.push_back(FaceState{tf, tf->Triangulations(), tf->ActiveTriangulation(), tf->Modified(), tf->Checked()});
        }
        edges_.reserve(static_cast<std::size_t>(edges.Extent()));
        for (int i = 1; i <= edges.Extent(); ++i) {
            const occ::handle<BRep_TEdge> te = occ::down_cast<BRep_TEdge>(edges(i).TShape());
            if (te.IsNull()) continue;
            EdgeState e{te, te->Curves(), {}, te->Modified(), te->Checked()};
            // The only representation BRep_Builder changes in place instead of replacing it is the 3D polygon.
            for (const occ::handle<BRep_CurveRepresentation>& cr : e.curves)
                if (cr->IsPolygon3D()) e.polygons.emplace_back(cr, cr->Polygon3D());
            edges_.push_back(std::move(e));
        }
    }

    void restore() const {
        for (const FaceState& f : faces_) {
            f.face->Triangulations(f.triangulations, f.active);
            f.face->Modified(f.modified);
            f.face->Checked(f.checked);
        }
        for (const EdgeState& e : edges_) {
            e.edge->ChangeCurves() = e.curves;
            for (const auto& [cr, polygon] : e.polygons) cr->Polygon3D(polygon);
            e.edge->Modified(e.modified);
            e.edge->Checked(e.checked);
        }
    }

private:
    struct FaceState {
        occ::handle<BRep_TFace> face;
        NCollection_List<occ::handle<Poly_Triangulation>> triangulations;
        occ::handle<Poly_Triangulation> active;
        bool modified;
        bool checked;
    };
    struct EdgeState {
        occ::handle<BRep_TEdge> edge;
        NCollection_List<occ::handle<BRep_CurveRepresentation>> curves;
        std::vector<std::pair<occ::handle<BRep_CurveRepresentation>, occ::handle<Poly_Polygon3D>>> polygons;
        bool modified;
        bool checked;
    };
    std::vector<FaceState> faces_;
    std::vector<EdgeState> edges_;
};

void encodeMesh(const BodyShape& body, const kernel::Interrupt& interrupt, const std::string& what, MeshedBody& out);

} // namespace

// Measured on OCCT 8.0.2: for small circles the angle decides (a 2 mm hole
// gets 36, 72 and 144 segments per full circle), for large circles the deflection. Each level halves the angle and
// lowers the deflection, so the cost grows about 2x (Fine) and 4x to 10x (VeryFine) in triangles and mesh time.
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

MeshedBody meshBody(const BodyShape& body, const std::string& bodyId, const std::string& featureId, const std::string& meshKey, DisplayAccuracy accuracy,
                    const CancelCheck& cancelled) {
    MeshedBody out;
    auto t0 = Clock::now();
    const MeshQuality quality = meshQuality(accuracy);
    kernel::Interrupt interrupt(cancelled);
    const std::string what = "Meshing body " + bodyId;
    interrupt.throwIfStopped(what);
    const MeshWrites before(body.shape);
    // Stopped anywhere from here to the end (inside the mesher, which returns with IMeshData_UserBreak and whatever faces it
    // finished, or while the result is read): nothing of this mesh stays on the shape, and the command ends with cancelled.
    // Any other exception undoes the mesh as well.
    try {
        // The parameters the five-argument constructor sets (deflection, angle, absolute, not parallel), here with the range
        // of the running command; the mesh itself does not change by that.
        BRepMesh_IncrementalMesh mesher;
        mesher.SetShape(body.shape);
        IMeshTools_Parameters& parameters = mesher.ChangeParameters();
        parameters.Deflection = quality.deflection;
        parameters.Angle = quality.angleDeg * std::numbers::pi / 180.0;
        parameters.Relative = false;
        parameters.InParallel = false;
        mesher.Perform(interrupt.range());
        interrupt.throwIfStopped(what);
        out.meshMs = msSince(t0);
        t0 = Clock::now();
        encodeMesh(body, interrupt, what, out);
    } catch (...) {
        before.restore();
        throw;
    }
    out.encodeMs = msSince(t0);
    out.info.bodyId = bodyId;
    out.info.featureId = featureId;
    out.info.meshKey = meshKey;
    out.info.preview = false;
    return out;
}

namespace {

// The buffers, faces, edges, volume, area and bounding box of a meshed body. Asks the interrupt once per face (a face's plane
// point can take seconds, see planeOfFace), within the grid search of that point, every 256 edges and before the mass
// properties.
void encodeMesh(const BodyShape& body, const kernel::Interrupt& interrupt, const std::string& what, MeshedBody& out) {
    const auto stopHere = [&] { interrupt.throwIfStopped(what); };

    // Positions and edge points in 64-bit floats until the end, where they go out relative to one origin near the body (BodyMesh.origin).
    LocalPoints pos, edgePts;
    std::vector<float> nrm;
    std::vector<std::uint32_t> idx, triFace;
    protocol::BodyResult& info = out.info;
    // The named faces come from the prism builder; their orientation inside the solid (which decides which side is
    // outside) is the one the solid itself has.
    ShapeMap solidFaces;
    TopExp::MapShapes(body.shape, TopAbs_FACE, solidFaces);
    // The name a new reference stores (BodyFace.refName), sent only where it differs from the name.
    const naming::NameIndex faceNames(body.faces);
    for (const Named& n : body.faces) {
        stopHere();
        const TopoDS_Face face = TopoDS::Face(solidFaces.FindKey(solidFaces.FindIndex(n.shape)));
        protocol::BodyFace bf;
        bf.name = n.name;
        if (std::string shortest = faceNames.shortestName(n); shortest != n.name) bf.refName = std::move(shortest);
        // The names that went into this face (BodyFace.absorbed), so the app can show the face a reference finds through them.
        if (!n.absorbed.empty()) {
            std::vector<std::string> absorbed = n.absorbed;
            std::sort(absorbed.begin(), absorbed.end());
            absorbed.erase(std::unique(absorbed.begin(), absorbed.end()), absorbed.end());
            bf.absorbed = std::move(absorbed);
        }
        bf.surface = surfaceKind(face);
        bf.triangleStart = static_cast<std::int64_t>(triFace.size());
        TopLoc_Location loc;
        const occ::handle<Poly_Triangulation>& tri = BRep_Tool::Triangulation(face, loc);
        if (!tri.IsNull()) {
            BRepLib_ToolTriangulatedShape::ComputeNormals(face, tri);
            const gp_Trsf tr = loc.Transformation();
            const bool rev = face.Orientation() == TopAbs_REVERSED;
            const auto base = static_cast<std::uint32_t>(pos.size());
            for (int k = 1; k <= tri->NbNodes(); ++k) {
                gp_Pnt pt = tri->Node(k);
                gp_Dir nd = tri->Normal(k);
                if (!loc.IsIdentity()) {
                    pt.Transform(tr);
                    nd.Transform(tr);
                }
                if (rev) nd.Reverse();
                pos.add(pt);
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
        if (auto plane = planeOfFace(face, stopHere)) bf.plane = std::move(*plane);
        info.faces.push_back(bf);
    }

    // Visible edges as polylines from the edge polygons on a face triangulation, so they match the shaded mesh.
    // Seams (the closed edge of a cylinder) are left out.
    AncestorMap edgeFaces;
    TopExp::MapShapesAndAncestors(body.shape, TopAbs_EDGE, TopAbs_FACE, edgeFaces);
    std::size_t edgesSeen = 0;
    ShapeMap shownEdges;  // the edges sent above, for the vertices below
    const naming::NameIndex edgeNames(body.edges);
    // The tangent chain of each edge (BodyEdge.chain); a body without a vertex where a chain can continue costs one tangency
    // test per edge (features/edge_chains.hpp).
    const std::vector<int> chains = features::edgeChains(body, stopHere);
    for (const Named& n : body.edges) {
        if (++edgesSeen % 256 == 0) stopHere();
        const TopoDS_Edge edge = TopoDS::Edge(n.shape);
        if (BRep_Tool::Degenerated(edge)) continue;
        const int k = edgeFaces.FindIndex(edge);
        if (k <= 0 || edgeFaces(k).IsEmpty()) continue;
        const TopoDS_Face face = TopoDS::Face(edgeFaces(k).First());
        if (BRep_Tool::IsClosed(edge, face)) continue;
        // On the first of its faces that has triangles: a face the mesher could not cut must not take its edges with it.
        TopLoc_Location loc;
        occ::handle<Poly_Triangulation> tri;
        occ::handle<Poly_PolygonOnTriangulation> poly;
        for (const TopoDS_Shape& f : edgeFaces(k)) {
            tri = BRep_Tool::Triangulation(TopoDS::Face(f), loc);
            if (!tri.IsNull()) poly = BRep_Tool::PolygonOnTriangulation(edge, tri, loc);
            if (!poly.IsNull()) break;
        }
        if (poly.IsNull()) continue;
        const gp_Trsf tr = loc.Transformation();
        protocol::BodyEdge be;
        be.name = n.name;
        if (std::string shortest = edgeNames.shortestName(n); shortest != n.name) be.refName = std::move(shortest);
        if (const int chain = chains[static_cast<std::size_t>(&n - body.edges.data())]; chain > 0) be.chain = chain;
        be.curve = curveKind(edge);
        be.pointStart = static_cast<std::int64_t>(edgePts.size());
        const auto& nodes = poly->Nodes();
        for (int j = nodes.Lower(); j <= nodes.Upper(); ++j) {
            gp_Pnt pt = tri->Node(nodes(j));
            if (!loc.IsIdentity()) pt.Transform(tr);
            edgePts.add(pt);
        }
        be.pointCount = static_cast<std::int64_t>(edgePts.size()) - be.pointStart;
        info.edges.push_back(be);
        shownEdges.Add(edge);
    }

    // The corners a user can pick (BodyResult.vertices): every named vertex at an end of a shown edge that has two different
    // ends. The single vertex of a closed edge (the rim of a cylinder, a whole circle) is where the kernel happens to start
    // that edge, not a corner of the body, so it is left out unless a shown open edge ends there too.
    AncestorMap vertexEdges;
    TopExp::MapShapesAndAncestors(body.shape, TopAbs_VERTEX, TopAbs_EDGE, vertexEdges);
    const naming::NameIndex vertexNames(body.vertices);
    std::vector<protocol::BodyVertex> corners;
    for (const Named& n : body.vertices) {
        const int k = vertexEdges.FindIndex(n.shape);
        if (k <= 0) continue;
        bool corner = false;
        for (const TopoDS_Shape& e : vertexEdges(k)) {
            if (!shownEdges.Contains(e)) continue;
            TopoDS_Vertex first, last;
            TopExp::Vertices(TopoDS::Edge(e), first, last);
            if (!first.IsSame(last)) corner = true;
        }
        if (!corner) continue;
        protocol::BodyVertex bv;
        bv.name = n.name;
        if (std::string shortest = vertexNames.shortestName(n); shortest != n.name) bv.refName = std::move(shortest);
        const gp_Pnt p = BRep_Tool::Pnt(TopoDS::Vertex(n.shape));
        bv.point.x = p.X();
        bv.point.y = p.Y();
        bv.point.z = p.Z();
        corners.push_back(std::move(bv));
    }
    info.vertices = std::move(corners);

    PayloadWriter w;
    info.mesh.vertexCount = static_cast<std::int64_t>(pos.size());
    info.mesh.triangleCount = static_cast<std::int64_t>(triFace.size());
    info.mesh.edgePointCount = static_cast<std::int64_t>(edgePts.size());
    info.mesh.origin = LocalPoints::originOf({&pos, &edgePts});
    info.mesh.positions = w.add(pos.relativeTo(info.mesh.origin));
    info.mesh.normals = w.add(nrm);
    info.mesh.indices = w.add(idx);
    info.mesh.triangleFace = w.add(triFace);
    info.mesh.edgePoints = w.add(edgePts.relativeTo(info.mesh.origin));
    out.block = std::move(w.bytes());

    stopHere();
    // The volume as every check of a step measures it (kernel::measureVolume): the adaptive rule for a body with free-form geometry,
    // so a wall that is a B-spline (a cylinder scaled by a different factor per axis) is not up to one percent off as with the fixed
    // Gauss rule; a body without free-form geometry gets exactly the value of before. The check of the step that made the body measured
    // the same shape the same way, so the cost is of that order (tests/unit/features/mesh_volume_test.cpp measures both). Centre and
    // inertia come with it (inspect::massOf). The area follows the same rule (inspect::areaOf), and inspect.measure gives this very number.
    Bnd_Box bb;
    BRepBndLib::AddOptimal(body.shape, bb, false, false);
    double x0 = 0, y0 = 0, z0 = 0, x1 = 0, y1 = 0, z1 = 0;
    bb.Get(x0, y0, z0, x1, y1, z1);
    const inspect::MassOfShape mass = inspect::massOf(body.shape);
    info.volume = mass.volume;
    if (mass.moments) {
        const gp_Mat& i = mass.moments->inertia;
        protocol::BodyMass m;
        m.center.x = mass.moments->center.X();
        m.center.y = mass.moments->center.Y();
        m.center.z = mass.moments->center.Z();
        m.inertia.xx = i(1, 1);
        m.inertia.yy = i(2, 2);
        m.inertia.zz = i(3, 3);
        m.inertia.xy = i(1, 2);
        m.inertia.xz = i(1, 3);
        m.inertia.yz = i(2, 3);
        info.mass = m;
    }
    info.area = inspect::areaOf(body.shape).area;
    info.bbox.min.x = x0;
    info.bbox.min.y = y0;
    info.bbox.min.z = z0;
    info.bbox.max.x = x1;
    info.bbox.max.y = y1;
    info.bbox.max.z = z1;
}

} // namespace

} // namespace hc::model
