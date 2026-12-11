// What a kernel operation can change in a shape that is only its argument: the tolerances of its parts, which an operation in the
// kernel's usual mode raises in place, and the curves and triangulations its edges and faces carry.
#pragma once

#include <BRep_TEdge.hxx>
#include <BRep_Tool.hxx>
#include <NCollection_IndexedMap.hxx>
#include <Poly_Triangulation.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Shape.hxx>

#include <vector>

namespace hc::testing {

struct ShapeState {
    std::vector<double> tolerances;
    std::vector<int> edgeCurves;      // how many curves each edge carries
    std::vector<const void*> meshes;  // the triangulation object of each face

    explicit ShapeState(const TopoDS_Shape& shape) {
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> vertices, edges, faces;
        TopExp::MapShapes(shape, TopAbs_VERTEX, vertices);
        TopExp::MapShapes(shape, TopAbs_EDGE, edges);
        TopExp::MapShapes(shape, TopAbs_FACE, faces);
        for (int i = 1; i <= vertices.Extent(); ++i) tolerances.push_back(BRep_Tool::Tolerance(TopoDS::Vertex(vertices(i))));
        for (int i = 1; i <= edges.Extent(); ++i) {
            tolerances.push_back(BRep_Tool::Tolerance(TopoDS::Edge(edges(i))));
            edgeCurves.push_back(static_cast<int>(occ::down_cast<BRep_TEdge>(edges(i).TShape())->Curves().Size()));
        }
        for (int i = 1; i <= faces.Extent(); ++i) {
            tolerances.push_back(BRep_Tool::Tolerance(TopoDS::Face(faces(i))));
            TopLoc_Location where;
            meshes.push_back(BRep_Tool::Triangulation(TopoDS::Face(faces(i)), where).get());
        }
    }
    bool operator==(const ShapeState&) const = default;
};

} // namespace hc::testing
