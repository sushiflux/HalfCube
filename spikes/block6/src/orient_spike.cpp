// Block 6 orientation spike: a body edge used as a path (plane or point along a path at a fraction of its length) or as the first edge
// of "point through two edges" needs a start that stays the same when a step before changes. The engine keeps a body's named edges
// as TopExp::MapShapes finds them in the solid (engine/src/naming/carry.cpp), so their orientation is that of the first face that
// uses them. This spike builds the same box several ways (other height, other width, a join on top, a fillet on another edge, a hole)
// and reports, for three edges found by position, where the edge starts as MapShapes hands it out.
#include "common.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <NCollection_IndexedMap.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS_Vertex.hxx>
#include <gp_Circ.hxx>

using namespace b6;

namespace {

using Map = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;

TopoDS_Shape prismBox(double w, double d, double h) {
    BRepBuilderAPI_MakePolygon p(gp_Pnt(0, 0, 0), gp_Pnt(w, 0, 0), gp_Pnt(w, d, 0), gp_Pnt(0, d, 0), true);
    return BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(p.Wire()).Face(), gp_Vec(0, 0, h)).Shape();
}

// The edge (as MapShapes hands it out) whose middle is nearest to p, and its start.
std::string startOf(const TopoDS_Shape& s, const gp_Pnt& p) {
    Map edges;
    TopExp::MapShapes(s, TopAbs_EDGE, edges);
    TopoDS_Edge best;
    double d = 1e300;
    for (int i = 1; i <= edges.Extent(); ++i) {
        const TopoDS_Edge e = TopoDS::Edge(edges(i));
        BRepAdaptor_Curve c(e);
        const gp_Pnt m = c.Value(0.5 * (c.FirstParameter() + c.LastParameter()));
        if (m.Distance(p) < d) d = m.Distance(p), best = e;
    }
    const TopoDS_Vertex v = TopExp::FirstVertex(best, true);
    // The start of the edge's own curve, its orientation flag ignored (the edge taken FORWARD).
    const TopoDS_Vertex g = TopExp::FirstVertex(TopoDS::Edge(best.Oriented(TopAbs_FORWARD)), true);
    return vec3(BRep_Tool::Pnt(v).XYZ()) + (best.Orientation() == TopAbs_REVERSED ? " R" : " F") + ", curve starts " + vec3(BRep_Tool::Pnt(g).XYZ());
}

void report(const char* name, const TopoDS_Shape& s, double w, double d, double h) {
    std::printf("%s\n   bottom front: %s\n   vertical (w,d): %s\n   top back: %s\n", name, startOf(s, gp_Pnt(w / 2, 0, 0)).c_str(),
                startOf(s, gp_Pnt(w, d, h / 2)).c_str(), startOf(s, gp_Pnt(w / 2, d, h)).c_str());
}

} // namespace

int main() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::printf("== where a named edge starts, by how the box was made (MapShapes order, TopExp::FirstVertex with orientation)\n");
    report("B1 prism 60 x 40 x 20", prismBox(60, 40, 20), 60, 40, 20);
    report("B2 height 30", prismBox(60, 40, 30), 60, 40, 30);
    report("B3 width 80", prismBox(80, 40, 20), 80, 40, 20);
    {
        const TopoDS_Shape j = BRepAlgoAPI_Fuse(prismBox(60, 40, 20), BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(BRepBuilderAPI_MakePolygon(
                                                    gp_Pnt(10, 10, 20), gp_Pnt(30, 10, 20), gp_Pnt(30, 30, 20), gp_Pnt(10, 30, 20), true).Wire()).Face(),
                                                    gp_Vec(0, 0, 10)).Shape())
                                     .Shape();
        report("B4 join of a block on the top", j, 60, 40, 20);
    }
    {
        const TopoDS_Shape b = prismBox(60, 40, 20);
        BRepFilletAPI_MakeFillet f(b);
        // Round the vertical edge at (0, 0).
        Map edges;
        TopExp::MapShapes(b, TopAbs_EDGE, edges);
        for (int i = 1; i <= edges.Extent(); ++i) {
            BRepAdaptor_Curve c(TopoDS::Edge(edges(i)));
            const gp_Pnt m = c.Value(0.5 * (c.FirstParameter() + c.LastParameter()));
            if (m.Distance(gp_Pnt(0, 0, 10)) < 1e-6) f.Add(3, TopoDS::Edge(edges(i)));
        }
        report("B5 fillet on the vertical edge at (0,0)", f.Shape(), 60, 40, 20);
    }
    {
        const TopoDS_Shape h = BRepAlgoAPI_Cut(prismBox(60, 40, 20), BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(30, 20, -1), gp_Dir(0, 0, 1)), 5, 30).Shape()).Shape();
        report("B6 hole through the middle", h, 60, 40, 20);
    }
    {
        // The same rectangle drawn in the other order (clockwise): a sketch redrawn or a profile whose loop the engine reverses.
        BRepBuilderAPI_MakePolygon p(gp_Pnt(0, 0, 0), gp_Pnt(0, 40, 0), gp_Pnt(60, 40, 0), gp_Pnt(60, 0, 0), true);
        report("B7 profile loop the other way round", BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(p.Wire()).Face(), gp_Vec(0, 0, 20)).Shape(), 60, 40, 20);
    }
    std::printf("== the seam (start) of a circular edge, by the radius and by the circle's own x axis\n");
    for (double r : {10.0, 14.0}) {
        const TopoDS_Shape c = BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1), gp_Dir(1, 0, 0)), r)).Edge()).Wire()).Face(),
                                                     gp_Vec(0, 0, 20))
                                 .Shape();
        std::printf("C r %4.1f top circle starts at %s\n", r, startOf(c, gp_Pnt(-r, 0, 20)).c_str());
    }
    const TopoDS_Shape c2 = BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1), gp_Dir(0, 1, 0)), 10)).Edge()).Wire()).Face(),
                                                  gp_Vec(0, 0, 20))
                              .Shape();
    std::printf("C r 10.0, circle x axis +Y: top circle starts at %s\n", startOf(c2, gp_Pnt(-10, 0, 20)).c_str());
    return 0;
}
