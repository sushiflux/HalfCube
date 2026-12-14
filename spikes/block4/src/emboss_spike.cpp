// Emboss spike: emboss and engrave a planar profile on a curved face by projection (no wrapping), with plain B-rep booleans:
//   slab = the target face thickened by the depth (BRepOffset_MakeOffset, thickening), outwards for emboss, inwards for
//          engrave;
//   tool = slab ∩ prism of the profile along the projection direction;
//   body ∪ tool (emboss) or body − tool (engrave).
// Checked with the engine's result check and against the tool volume computed analytically for a rectangle on a cylinder.
// Faces: cylinder (analytic), sphere, and a B-spline face (a lofted wave).
#include "common.hpp"

#include <BRepOffset_MakeOffset.hxx>
#include <BRepLib.hxx>
#include <TopoDS_Solid.hxx>
#include <BRepOffsetAPI_ThruSections.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <NCollection_HArray1.hxx>
#include <gp_Trsf.hxx>

using namespace b4;

namespace {

// A face of the shape whose surface is of the given type and whose centre lies nearest to p.
TopoDS_Face faceOfType(const TopoDS_Shape& s, GeomAbs_SurfaceType type) {
    for (TopExp_Explorer e(s, TopAbs_FACE); e.More(); e.Next()) {
        BRepAdaptor_Surface a(TopoDS::Face(e.Current()));
        if (a.GetType() == type) return TopoDS::Face(e.Current());
    }
    return {};
}

TopoDS_Shape slabOf(const TopoDS_Face& f, double depth) {
    BRepOffset_MakeOffset off;
    off.Initialize(f, depth, 1e-7, BRepOffset_Skin, false, false, GeomAbs_Intersection, true);
    off.MakeOffsetShape();
    if (!off.IsDone()) return {};
    // A thickened face can come out as an inside-out solid (its volume then counts negative inside GProp); a boolean with
    // it finds nothing. Orient it so its material is inside.
    TopoDS_Shape s = off.Shape();
    for (TopExp_Explorer e(s, TopAbs_SOLID); e.More(); e.Next()) {
        TopoDS_Solid so = TopoDS::Solid(e.Current());
        GProp_GProps p;
        BRepGProp::VolumeProperties(so, p);
        if (p.Mass() < 0) {
            std::printf("    (slab came out inside-out, volume %.3f; reversed)\n", p.Mass());
            BRepLib::OrientClosedSolid(so);
            return so;
        }
    }
    return s;
}

// A face built in XY, turned and moved like profileAt.
TopoDS_Face profileFaceAt(const TopoDS_Face& fXY, double y0) {
    gp_Trsf t;
    t.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0)), kPi / 2);
    gp_Trsf m;
    m.SetTranslation(gp_Vec(0, y0, 0));
    return TopoDS::Face(BRepBuilderAPI_Transform(BRepBuilderAPI_Transform(fXY, t, true).Shape(), m, true).Shape());
}

// Profile in the plane y = y0 (normal -Y), as a face built in XY then turned: x stays x, the sketch v axis becomes z.
TopoDS_Face profileAt(const TopoDS_Wire& wXY, double y0) {
    gp_Trsf t;
    t.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0)), kPi / 2);  // y -> z
    gp_Trsf m;
    m.SetTranslation(gp_Vec(0, y0, 0));
    TopoDS_Wire w = TopoDS::Wire(BRepBuilderAPI_Transform(BRepBuilderAPI_Transform(wXY, t, true).Shape(), m, true).Shape());
    return face(w);
}

void run(const char* what, const TopoDS_Shape& body, const TopoDS_Face& target, const TopoDS_Face& profile, double reach, double depth,
         double analyticTool) {
    for (bool emboss : {true, false}) {
        guarded(what, [&] {
            Timer t;
            const TopoDS_Shape slab = slabOf(target, emboss ? depth : -depth);
            const double msSlab = t.ms();
            if (slab.IsNull() || !valid(slab)) {
                std::printf("  %s %s: slab failed or invalid (%s)\n", what, emboss ? "emboss" : "engrave", facts(slab).c_str());
                return;
            }
            BRepPrimAPI_MakePrism prism(profile, gp_Vec(0, -reach, 0));
            BRepAlgoAPI_Common tool(slab, prism.Shape());
            const double msTool = t.ms();
            const double vBody = volume(body);
            TopoDS_Shape result;
            if (emboss) result = BRepAlgoAPI_Fuse(body, tool.Shape()).Shape();
            else result = BRepAlgoAPI_Cut(body, tool.Shape()).Shape();
            const double ms = t.ms();
            const double vTool = volume(tool.Shape());
            const double dv = volume(result) - vBody;
            std::printf("  %-34s %-7s slab %.1f ms, tool %.1f ms, total %.1f ms\n    tool %s\n    result %s\n    dV %.6f vs tool %.6f%s\n", what,
                        emboss ? "emboss" : "engrave", msSlab, msTool, ms, facts(tool.Shape()).c_str(), facts(result).c_str(), dv, emboss ? vTool : -vTool,
                        analyticTool > 0 ? "" : "");
            if (analyticTool > 0) {
                // engrave: the inner slab is between r-d and r, analytic value differs; report emboss only
                if (emboss) std::printf("    analytic tool volume %.6f, rel.dev %.2e\n", analyticTool, (vTool - analyticTool) / analyticTool);
            }
        });
    }
}

// Area between the circles of radius r and r + d for |x| <= w/2 on the side y > 0.
double ringStrip(double r, double d, double w) {
    const auto F = [](double x, double R) { return (x * std::sqrt(R * R - x * x) + R * R * std::asin(x / R)) / 2; };
    const double a = w / 2;
    return 2 * (F(a, r + d) - F(a, r));
}

} // namespace

int main() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::printf("Emboss spike: emboss / engrave by projection with booleans (slab of the face ∩ prism of the profile)\n");
    // Cylinder r20, h60, axis Z; profile in the plane y = 30, projected along -Y onto the front half.
    const TopoDS_Shape cyl = BRepPrimAPI_MakeCylinder(20, 60).Shape();
    const TopoDS_Face side = faceOfType(cyl, GeomAbs_Cylinder);
    run("cylinder r20, rect 10x6", cyl, side, profileAt(rectWire(10, 6, 0, 0, 30), 30), 30, 1.0, ringStrip(20, 1, 10) * 6);
    run("cylinder r20, circle r4", cyl, side, profileAt(circleWire(4, 0, 0, 30), 30), 30, 1.0, -1);
    run("cylinder r20, 'L' polygon", cyl, side,
        profileAt(polygon({gp_Pnt(-6, 22, 0), gp_Pnt(-2, 22, 0), gp_Pnt(-2, 34, 0), gp_Pnt(6, 34, 0), gp_Pnt(6, 38, 0), gp_Pnt(-6, 38, 0)}), 30), 30, 0.5, -1);
    run("cylinder r20, ring r6 with hole r3", cyl, side, profileFaceAt(face(circleWire(6, 0, 0, 30), {circleWire(3, 0, 0, 30)}), 30), 30, 1.0, -1);
    // Profile reaching past the face's border onto the top face (z 55..65 crosses z = 60).
    run("cylinder r20, rect over the top edge", cyl, side, profileAt(rectWire(10, 10, 0, 0, 60), 30), 30, 1.0, -1);
    // Sphere r20, profile in y = 30.
    const TopoDS_Shape sph = BRepPrimAPI_MakeSphere(20).Shape();
    run("sphere r20, rect 10x6", sph, faceOfType(sph, GeomAbs_Sphere), profileAt(rectWire(10, 6, 0, 0, 0), 30), 30, 1.0, -1);
    // B-spline face: loft through three wavy open curves, closed into a solid by a box below: simpler, take a lofted solid.
    {
        const auto wave = [](double z, double amp) {
            occ::handle<NCollection_HArray1<gp_Pnt>> p = new NCollection_HArray1<gp_Pnt>(1, 5);
            for (int i = 0; i < 5; ++i) p->SetValue(i + 1, gp_Pnt(-30 + 15 * i, 20 + amp * std::sin(i * 1.3), z));
            GeomAPI_Interpolate ip(p, false, 1e-7);
            ip.Perform();
            return ip.Curve();
        };
        BRepOffsetAPI_ThruSections l(false, false);
        for (int k = 0; k < 3; ++k) l.AddWire(BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(wave(30.0 * k, 3 + k))).Wire());
        l.Build();
        TopoDS_Face bs;
        for (TopExp_Explorer e(l.Shape(), TopAbs_FACE); e.More(); e.Next()) bs = TopoDS::Face(e.Current());
        // Thicken that face 10 mm towards -Y into a solid body to emboss on.
        BRepOffset_MakeOffset off;
        off.Initialize(bs, -10, 1e-7, BRepOffset_Skin, false, false, GeomAbs_Intersection, true);
        off.MakeOffsetShape();
        const TopoDS_Shape body = off.Shape();
        std::printf("  B-spline body (thickened loft face): %s\n", facts(body).c_str());
        TopoDS_Face front;
        double bestY = -1e9;
        for (TopExp_Explorer e(body, TopAbs_FACE); e.More(); e.Next()) {
            BRepAdaptor_Surface a(TopoDS::Face(e.Current()));
            if (a.GetType() != GeomAbs_BSplineSurface) continue;
            const gp_Pnt c = a.Value((a.FirstUParameter() + a.LastUParameter()) / 2, (a.FirstVParameter() + a.LastVParameter()) / 2);
            if (area(e.Current()) < 2000) continue;  // the two large faces only, not the side strips
            if (c.Y() > bestY) bestY = c.Y(), front = TopoDS::Face(e.Current());
        }
        std::printf("  front face centre y %.3f, slab +1: %s, slab -1: %s\n", bestY, facts(slabOf(front, 1)).c_str(), facts(slabOf(front, -1)).c_str());
        run("B-spline face, rect 10x6", body, front, profileAt(rectWire(10, 6, 0, 0, 30), 40), 30, 1.0, -1);
    }
    return 0;
}
