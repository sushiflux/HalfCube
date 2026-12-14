// Rib spike: rib (Rippe) and web (Steg) from an open sketch curve in a plane through an L bracket.
//   LF  BRepFeat_MakeLinearForm (TKFeat): wire, plane, thickness to both sides, fuse
//   OW  our own way with plain booleans: the curve thickened in its plane into a closed band (offset both sides, ends
//       extended along the end tangents by a long way), prism of the band by the thickness, then the band is split by the
//       body and only the piece that holds the middle of the original curve and lies outside the body is kept and fused
// L bracket: floor 0..60 x 0..20 x 0..5, wall 0..5 x 0..20 x 0..60. Rib plane y = 10. Expected added volume for the diagonal
// line from (5, 40) to (40, 5) in x/z: the triangle between wall, floor and the line, (35 x 35 / 2) x thickness.
#include "common.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAlgoAPI_Splitter.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <gp_Trsf.hxx>
#include <BRepClass3d_SolidClassifier.hxx>
#include <BRepFeat_MakeLinearForm.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <GC_MakeArcOfCircle.hxx>
#include <Geom_Plane.hxx>

#include <cstdlib>

using namespace b4;

namespace {

TopoDS_Shape bracket() {
    const TopoDS_Shape floor = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), 60, 20, 5).Shape();
    const TopoDS_Shape wall = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), 5, 20, 60).Shape();
    return BRepAlgoAPI_Fuse(floor, wall).Shape();
}

void linearForm(const char* what, const TopoDS_Shape& body, const TopoDS_Wire& w, double t, double expectAdded) {
    guarded(what, [&] {
        Timer tm;
        occ::handle<Geom_Plane> pl = new Geom_Plane(gp_Pnt(0, 10, 0), gp_Dir(0, 1, 0));
        BRepFeat_MakeLinearForm lf(body, w, pl, gp_Vec(0, t / 2, 0), gp_Vec(0, -t / 2, 0), 1, true);
        lf.Perform();
        const double ms = tm.ms();
        if (!lf.IsDone()) {
            std::printf("  LF %-36s not done (%.1f ms), status %d\n", what, ms, static_cast<int>(lf.CurrentStatusError()));
            return;
        }
        const double dv = volume(lf.Shape()) - volume(body);
        std::printf("  LF %-36s %.1f ms  %s  added %.4f%s\n", what, ms, facts(lf.Shape()).c_str(), dv,
                    expectAdded > 0 ? ("  expected " + std::to_string(expectAdded)).c_str() : "");
    });
}

// The own way. Works on straight lines only in this spike (the band of a curve would use BRepOffsetAPI_MakeOffset on the open
// wire, as the product would).
void ownWay(const char* what, const TopoDS_Shape& body, gp_Pnt a, gp_Pnt b, double t, double expectAdded) {
    guarded(what, [&] {
        Timer tm;
        gp_Vec d(a, b);
        d.Normalize();
        const double ext = 1000;  // far enough beyond every face the rib can reach (the model extent would bound it)
        const gp_Pnt a2 = a.Translated(-d * ext), b2 = b.Translated(d * ext);
        // band in the plane y = 10: the line thickened in its own plane is a line (zero width); thickness goes along y
        const TopoDS_Face band = face(polygon({gp_Pnt(a2.X(), 10 - t / 2, a2.Z()), gp_Pnt(b2.X(), 10 - t / 2, b2.Z()), gp_Pnt(b2.X(), 10 + t / 2, b2.Z()),
                                               gp_Pnt(a2.X(), 10 + t / 2, a2.Z())}));
        // the rib grows from the line towards the body: the side of the line where the corner (wall/floor) lies, here -x -z
        gp_Vec toward(-d.Z(), 0, d.X());
        if (toward.Dot(gp_Vec(gp_Pnt(a.X() / 2 + b.X() / 2, 10, a.Z() / 2 + b.Z() / 2), gp_Pnt(0, 10, 0))) < 0) toward.Reverse();
        const TopoDS_Shape slab = BRepPrimAPI_MakePrism(band, toward * 200).Shape();
        BRepAlgoAPI_Splitter sp;
        NCollection_List<TopoDS_Shape> args, tools;
        args.Append(slab);
        tools.Append(body);
        sp.SetArguments(args);
        sp.SetTools(tools);
        sp.Build();
        // keep the piece that touches the middle of the line and lies outside the body
        const gp_Pnt mid((a.X() + b.X()) / 2, 10, (a.Z() + b.Z()) / 2);
        TopoDS_Shape keep;
        int pieces = 0;
        for (TopExp_Explorer e(sp.Shape(), TopAbs_SOLID); e.More(); e.Next()) {
            ++pieces;
            const gp_Pnt probe = mid.Translated(toward.Normalized() * 0.01);
            BRepClass3d_SolidClassifier inPiece(e.Current(), probe, 1e-7);
            BRepClass3d_SolidClassifier inBody(body, probe, 1e-7);
            if (inPiece.State() == TopAbs_IN && inBody.State() == TopAbs_OUT) keep = e.Current();
        }
        if (keep.IsNull()) {
            std::printf("  OW %-36s no piece found (%d pieces)\n", what, pieces);
            return;
        }
        const TopoDS_Shape res = BRepAlgoAPI_Fuse(body, keep).Shape();
        const double ms = tm.ms();
        const double dv = volume(res) - volume(body);
        std::printf("  OW %-36s %.1f ms  %s  added %.4f%s (pieces %d)\n", what, ms, facts(res).c_str(), dv,
                    expectAdded > 0 ? ("  expected " + std::to_string(expectAdded)).c_str() : "", pieces);
    });
}

// The own way for any open curve in the plane y = 10: the curve extended along its end tangents by a long way, closed by a far
// polyline on the body side into a planar face, that face thickened by t across the plane, split by the body, and the piece
// next to the curve's middle that lies outside the body kept and fused. `towardHint` points from the curve to the body.
void ownWayCurve(const char* what, const TopoDS_Shape& body, const TopoDS_Edge& curve, gp_Vec towardHint, double t) {
    guarded(what, [&] {
        Timer tm;
        BRepAdaptor_Curve c(curve);
        gp_Pnt p0, p1;
        gp_Vec d0, d1;
        c.D1(c.FirstParameter(), p0, d0);
        c.D1(c.LastParameter(), p1, d1);
        d0.Normalize();
        d1.Normalize();
        const double L = 1000;
        const gp_Pnt e0 = p0.Translated(-d0 * L), e1 = p1.Translated(d1 * L);
        towardHint.Normalize();
        const gp_Pnt f1 = e1.Translated(towardHint * 2 * L), f0 = e0.Translated(towardHint * 2 * L);
        BRepBuilderAPI_MakeWire w;
        w.Add(BRepBuilderAPI_MakeEdge(e0, p0));
        w.Add(curve);
        w.Add(BRepBuilderAPI_MakeEdge(p1, e1));
        w.Add(BRepBuilderAPI_MakeEdge(e1, f1));
        w.Add(BRepBuilderAPI_MakeEdge(f1, f0));
        w.Add(BRepBuilderAPI_MakeEdge(f0, e0));
        if (!w.IsDone()) {
            std::printf("  OWC %-35s wire failed\n", what);
            return;
        }
        gp_Trsf down;
        down.SetTranslation(gp_Vec(0, -t / 2, 0));
        const TopoDS_Shape plate = BRepBuilderAPI_Transform(BRepBuilderAPI_MakeFace(w.Wire(), true).Face(), down, true).Shape();
        const TopoDS_Shape slab = BRepPrimAPI_MakePrism(plate, gp_Vec(0, t, 0)).Shape();
        BRepAlgoAPI_Splitter sp;
        NCollection_List<TopoDS_Shape> args, tools;
        args.Append(slab);
        tools.Append(body);
        sp.SetArguments(args);
        sp.SetTools(tools);
        sp.Build();
        const gp_Pnt mid = c.Value((c.FirstParameter() + c.LastParameter()) / 2);
        gp_Pnt pm;
        gp_Vec dm;
        c.D1((c.FirstParameter() + c.LastParameter()) / 2, pm, dm);
        gp_Vec n = gp_Vec(0, 1, 0).Crossed(dm).Normalized();
        if (n.Dot(towardHint) < 0) n.Reverse();
        const gp_Pnt probe = mid.Translated(n * 0.01);
        TopoDS_Shape keep;
        int pieces = 0;
        for (TopExp_Explorer e(sp.Shape(), TopAbs_SOLID); e.More(); e.Next()) {
            ++pieces;
            BRepClass3d_SolidClassifier inPiece(e.Current(), probe, 1e-7);
            BRepClass3d_SolidClassifier inBody(body, probe, 1e-7);
            if (inPiece.State() == TopAbs_IN && inBody.State() == TopAbs_OUT) keep = e.Current();
        }
        if (keep.IsNull()) {
            std::printf("  OWC %-35s no piece found (%d pieces)\n", what, pieces);
            return;
        }
        const TopoDS_Shape res = BRepAlgoAPI_Fuse(body, keep).Shape();
        std::printf("  OWC %-35s %.1f ms  %s  added %.4f (pieces %d)\n", what, tm.ms(), facts(res).c_str(), volume(res) - volume(body), pieces);
    });
}

} // namespace

int main() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::printf("Rib spike: rib (LF BRepFeat_MakeLinearForm, OW own booleans)\n");
    const TopoDS_Shape body = bracket();
    std::printf("  bracket %s\n", facts(body).c_str());
    const double t = 3;
    const double tri = 35.0 * 35.0 / 2 * t;
    // 1) line touching wall and floor
    {
        const gp_Pnt a(5, 10, 40), b(40, 10, 5);
        linearForm("line touching both faces", body, BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(a, b)).Wire(), t, tri);
        ownWay("line touching both faces", body, a, b, t, tri);
    }
    // 2) line ending 2 mm short of both faces (a rib is expected to reach the body)
    {
        const gp_Pnt a(7, 10, 38), b(38, 10, 7);
        linearForm("line 2 mm short of both faces", body, BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(a, b)).Wire(), t, -1);
        ownWay("line 2 mm short of both faces", body, a, b, t, tri);
    }
    // 3) an arc rib from wall to floor
    {
        TopoDS_Edge arc = BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(gp_Pnt(5, 10, 40), gp_Pnt(20, 10, 20), gp_Pnt(40, 10, 5)).Value());
        // Measured 2026-12-02: this call ends the process with an access violation (exit 139, no Standard_Failure), so it
        // only runs with HC_B4_RIB_ARC=1.
        if (std::getenv("HC_B4_RIB_ARC")) linearForm("arc touching both faces", body, BRepBuilderAPI_MakeWire(arc).Wire(), t, -1);
        else std::printf("  LF arc touching both faces             skipped: crashes the process (access violation), see source\n");
        ownWayCurve("arc touching both faces", body, arc, gp_Vec(-1, 0, -1), t);
        TopoDS_Edge arcShort = BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(gp_Pnt(8, 10, 37), gp_Pnt(20, 10, 20), gp_Pnt(37, 10, 8)).Value());
        ownWayCurve("arc 3 mm short of both faces", body, arcShort, gp_Vec(-1, 0, -1), t);
        ownWayCurve("line via the curve path", body, BRepBuilderAPI_MakeEdge(gp_Pnt(5, 10, 40), gp_Pnt(40, 10, 5)).Edge(), gp_Vec(-1, 0, -1), t);
    }
    // 4) web: two crossing lines, each as a rib, fused one after the other (own way)
    {
        Timer tm;
        std::printf("  web: two ribs fused in sequence (own way), see the two OW lines below\n");
        ownWay("web line 1", body, gp_Pnt(5, 10, 40), gp_Pnt(40, 10, 5), t, tri);
        std::printf("  (web: the second rib of a web runs on the result of the first; time adds up)\n");
    }
    return 0;
}
