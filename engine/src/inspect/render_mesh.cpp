// render.mesh: the triangles of a body for a rendered picture, as fine as the level veryFine.
//
// The mesher stores its triangles on the faces, and those of the body carry the display mesh. So the body is copied without its triangles first and
// the copy is cut: the surfaces are shared and not changed, the display mesh and what the next rebuild finds in its cache stay as they are.
#include "inspect/commands.hpp"

#include "kernel/interrupt.hpp"
#include "model/local_points.hpp"
#include "model/payload.hpp"

#include <BRepBuilderAPI_Copy.hxx>
#include <BRepLib_ToolTriangulatedShape.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRep_Tool.hxx>
#include <NCollection_IndexedMap.hxx>
#include <Poly_Triangulation.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Trsf.hxx>

#include <numbers>
#include <utility>
#include <vector>

namespace hc::inspect {

model::Answer<protocol::RenderMeshResult> renderMesh(const protocol::RenderMeshCommand& command, const InspectContext& context) {
    const BuiltBody& built = context.solid(command.body);
    const model::BodyShape& body = *built.shape;
    BRepBuilderAPI_Copy copier(body.shape, false, false);
    const TopoDS_Shape copy = copier.Shape();
    NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> copied;
    TopExp::MapShapes(copy, TopAbs_FACE, copied);
    context.stopIfCancelled();

    const model::MeshQuality quality = model::meshQuality(model::DisplayAccuracy::VeryFine);
    kernel::Interrupt interrupt(context.cancelled());
    BRepMesh_IncrementalMesh mesher;
    mesher.SetShape(copy);
    mesher.ChangeParameters().Deflection = quality.deflection;
    mesher.ChangeParameters().Angle = quality.angleDeg * std::numbers::pi / 180.0;
    mesher.ChangeParameters().Relative = false;
    mesher.ChangeParameters().InParallel = false;
    mesher.Perform(interrupt.range());
    interrupt.throwIfStopped(context.what());

    model::LocalPoints points;
    std::vector<float> normals;
    std::vector<std::uint32_t> indices, faceOf;
    for (std::size_t i = 0; i < body.faces.size(); ++i) {
        context.stopIfCancelled();
        // The copy of the named face with the orientation it has in the copied solid (which side is outside).
        const int index = copied.FindIndex(copier.ModifiedShape(body.faces[i].shape));
        if (index <= 0) throw EngineError(protocol::err::kInternal, "Render mesh: the copy of the body has no face for " + body.faces[i].name + ".");
        const TopoDS_Face& face = TopoDS::Face(copied.FindKey(index));
        TopLoc_Location location;
        const occ::handle<Poly_Triangulation>& mesh = BRep_Tool::Triangulation(face, location);
        // A hair-thin face the mesher leaves out is missing in the display mesh as well.
        if (mesh.IsNull()) continue;
        BRepLib_ToolTriangulatedShape::ComputeNormals(face, mesh);
        const gp_Trsf place = location.Transformation();
        const bool reversed = face.Orientation() == TopAbs_REVERSED;
        const auto first = static_cast<std::uint32_t>(points.size());
        for (int k = 1; k <= mesh->NbNodes(); ++k) {
            points.add(mesh->Node(k).Transformed(place));
            gp_Dir normal = mesh->Normal(k).Transformed(place);
            if (reversed) normal.Reverse();
            for (const double c : {normal.X(), normal.Y(), normal.Z()}) normals.push_back(static_cast<float>(c));
        }
        for (int k = 1; k <= mesh->NbTriangles(); ++k) {
            int a = 0, b = 0, c = 0;
            mesh->Triangle(k).Get(a, b, c);
            if (reversed) std::swap(b, c);
            for (const int corner : {a, b, c}) indices.push_back(first + static_cast<std::uint32_t>(corner - 1));
            faceOf.push_back(static_cast<std::uint32_t>(i));
        }
    }

    model::Answer<protocol::RenderMeshResult> answer;
    protocol::RenderMeshResult& out = answer.message;
    out.body = built.id;
    out.meshKey = built.meshKey();
    out.revision = context.revision();
    out.vertexCount = static_cast<std::int64_t>(points.size());
    out.triangleCount = static_cast<std::int64_t>(faceOf.size());
    out.origin = points.origin();
    model::PayloadWriter payload;
    out.positions = payload.add(points.relativeTo(out.origin));
    out.normals = payload.add(normals);
    out.indices = payload.add(indices);
    out.triangleFace = payload.add(faceOf);
    answer.payload = std::move(payload.bytes());
    return answer;
}

} // namespace hc::inspect
