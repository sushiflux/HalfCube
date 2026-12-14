// Press/pull spike: press/pull and offset face. One face moves along its normal and its neighbours follow (they are extended or trimmed, no
// new prism): BRepOffset_MakeOffset with offset 0 for the body and SetOffsetOnFace for the chosen faces. Compared with the way the app
// already has (a prism of the face, joined or cut), on a plain box, a drafted box (neighbours lean), a face with a hole, a cylinder side,
// a fillet face, a face next to a fillet, and too far into the body. Volumes exact (prisms, frustums by Simpson, cylinders).
#include "common.hpp"

#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepBuilderAPI_MakeSolid.hxx>
#include <BRepLib.hxx>
#include <BRepOffsetAPI_DraftAngle.hxx>
#include <BRepOffset_MakeOffset.hxx>
#include <TopoDS_Solid.hxx>
#include <gp_Pln.hxx>

#include <cstdlib>
#include <functional>

using namespace b5;

namespace {

double simpson(const std::function<double(double)>& A, double z0, double z1) {
    return (z1 - z0) / 6 * (A(z0) + 4 * A(0.5 * (z0 + z1)) + A(z1));
}

TopoDS_Shape offsetFaces(const char* label, const TopoDS_Shape& body, const std::vector<std::pair<TopoDS_Face, double>>& moves, double want,
                         GeomAbs_JoinType join = GeomAbs_Intersection) {
    std::printf("%s\n", label);
    TopoDS_Shape out;
    guarded(label, [&] {
        Timer t;
        BRepOffset_MakeOffset mk;
        mk.Initialize(body, 0.0, 1e-6, BRepOffset_Skin, false, false, join, false);
        for (const auto& [f, d] : moves) mk.SetOffsetOnFace(f, d);
        mk.MakeOffsetShape();
        const double ms = t.ms();
        std::printf("  done=%s error=%d %.2f ms\n", mk.IsDone() ? "yes" : "NO", static_cast<int>(mk.Error()), ms);
        if (!mk.IsDone()) return;
        out = mk.Shape();
        std::printf("  raw result type %d, %d faces; BRepCheck on the raw result ...", static_cast<int>(out.ShapeType()), count(out, TopAbs_FACE));
        const bool rawOk = valid(out);
        std::printf(" %s\n", rawOk ? "valid" : "INVALID (not closed into a solid)");
        if (!rawOk) return;
        // An offset shape of a solid comes back as a solid or a shell; make it a solid and orient it.
        if (out.ShapeType() != TopAbs_SOLID) {
            TopoDS_Shape solid;
            for (TopExp_Explorer e(out, TopAbs_SOLID); e.More(); e.Next()) solid = e.Current();
            if (solid.IsNull()) {
                BRepBuilderAPI_MakeSolid ms;
                for (TopExp_Explorer e(out, TopAbs_SHELL); e.More(); e.Next()) ms.Add(TopoDS::Shell(e.Current()));
                if (ms.IsDone()) solid = ms.Solid();
            }
            if (!solid.IsNull()) out = solid;
        }
        if (out.ShapeType() == TopAbs_SOLID) {
            TopoDS_Solid s = TopoDS::Solid(out);
            BRepLib::OrientClosedSolid(s);
            out = s;
        }
        std::printf("  result type %d, %d shells, %d faces; checking ...", static_cast<int>(out.ShapeType()), count(out, TopAbs_SHELL), count(out, TopAbs_FACE));
        const bool ok = valid(out);
        std::printf(" BRepCheck %s;", ok ? "valid" : "INVALID");
        const double v = volume(out);
        std::printf(" volume done\n  %s", facts(out).c_str());
        if (want > 0) std::printf("  expected %.6f rel %.2e", want, rel(v, want));
        std::printf("\n");
        std::vector<TopoDS_Shape> reached;
        const BRepAlgo_Image& img = mk.OffsetFacesFromShapes();
        for (TopExp_Explorer e(body, TopAbs_FACE); e.More(); e.Next())
            if (img.HasImage(e.Current())) addList(reached, img.Image(e.Current()));
        std::printf("  offset images of the input faces: %s\n", coverage(out, reached).c_str());
    });
    return out;
}

// The way the app has today: a prism of the face along its outward normal, joined (d > 0) or cut (d < 0).
void prismWay(const char* label, const TopoDS_Shape& body, const TopoDS_Face& f, double d, double want) {
    std::printf("%s\n", label);
    guarded(label, [&] {
        Timer t;
        BRepAdaptor_Surface sf(f);
        gp_Dir n = sf.Plane().Axis().Direction();
        if (f.Orientation() == TopAbs_REVERSED) n.Reverse();
        const TopoDS_Shape p = BRepPrimAPI_MakePrism(f, gp_Vec(n) * d).Shape();
        const TopoDS_Shape r = d > 0 ? BRepAlgoAPI_Fuse(body, p).Shape() : BRepAlgoAPI_Cut(body, p).Shape();
        std::printf("  %s expected %.6f rel %.2e, %.2f ms\n", facts(r).c_str(), want, rel(volume(r), want), t.ms());
    });
}

} // namespace

int main() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::printf("Press/pull spike: press/pull and offset face (OCCT BRepOffset_MakeOffset::SetOffsetOnFace)\n\n");
    const double a = 60, b = 40, h = 30;
    const TopoDS_Shape B = box(0, 0, 0, a, b, h);
    const TopoDS_Face top = faceNear(B, gp_Pnt(30, 20, h));
    offsetFaces("P1 box 60x40x30, top face +5", B, {{top, 5.0}}, a * b * (h + 5));
    offsetFaces("P1b top face -5", B, {{top, -5.0}}, a * b * (h - 5));
    offsetFaces("P1c top +5 and side x=60 +3 together", B, {{top, 5.0}, {faceNear(B, gp_Pnt(60, 20, 15)), 3.0}}, (a + 3) * b * (h + 5));
    prismWay("P1-prism top face +5 as a joined prism (today's way)", B, top, 5.0, a * b * (h + 5));

    // Drafted box: sides lean in by 3 deg; pulling the top up must continue the leaning sides.
    {
        const double k = std::tan(3 * kPi / 180);
        BRepOffsetAPI_DraftAngle dr(B);
        for (TopExp_Explorer e(B, TopAbs_FACE); e.More(); e.Next()) {
            BRepAdaptor_Surface sf(TopoDS::Face(e.Current()));
            if (std::abs(sf.Plane().Axis().Direction().Z()) < 0.5) dr.Add(TopoDS::Face(e.Current()), gp_Dir(0, 0, 1), 3 * kPi / 180, gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)));
        }
        dr.Build();
        const TopoDS_Shape D = dr.Shape();
        const auto A = [&](double z) { const double d = z * k; return (a - 2 * d) * (b - 2 * d); };
        offsetFaces("P2 drafted box (3 deg), top face +5: sides continue", D, {{faceNear(D, gp_Pnt(30, 20, h)), 5.0}}, simpson(A, 0, h + 5));
        prismWay("P2-prism same with a prism (step at the old top)", D, faceNear(D, gp_Pnt(30, 20, h)), 5.0, simpson(A, 0, h + 5));
    }
    // Face with a hole.
    {
        const TopoDS_Shape H = BRepAlgoAPI_Cut(B, BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(30, 20, -1), gp_Dir(0, 0, 1)), 5, h + 2).Shape()).Shape();
        offsetFaces("P3 box with a through hole r=5, top face +5", H, {{faceNear(H, gp_Pnt(5, 5, h)), 5.0}}, (a * b - 25 * kPi) * (h + 5));
        offsetFaces("P3b hole wall (cylinder) -2 (the hole grows to r=7)", H, {{faceNear(H, gp_Pnt(35, 20, 15)), -2.0}}, (a * b - 49 * kPi) * h);
        offsetFaces("P3c hole wall +2 (the hole shrinks to r=3)", H, {{faceNear(H, gp_Pnt(35, 20, 15)), 2.0}}, (a * b - 9 * kPi) * h);
    }
    // Cylinder side.
    {
        const double R = 20;
        const TopoDS_Shape C = BRepPrimAPI_MakeCylinder(R, h).Shape();
        offsetFaces("P4 cylinder R20 h30, side +2", C, {{faceNear(C, gp_Pnt(R, 0, 15)), 2.0}}, kPi * 22 * 22 * h);
    }
    // Fillet face and a face next to a fillet.
    {
        BRepFilletAPI_MakeFillet mf(B);
        mf.Add(5.0, edgeNear(B, gp_Pnt(60, 40, 15)));
        const TopoDS_Shape F = mf.Shape();
        const TopoDS_Face fil = faceNear(F, gp_Pnt(60 - 5 + 5 * std::cos(kPi / 4), 40 - 5 + 5 * std::sin(kPi / 4), 15));
        std::printf("  (fillet face surface type %d, 1 = cylinder)\n", static_cast<int>(BRepAdaptor_Surface(fil).GetType()));
        offsetFaces("P5 fillet face (r=5) +2 alone", F, {{fil, 2.0}}, -1);
        offsetFaces("P5b fillet face -2 alone", F, {{fil, -2.0}}, -1);
        const double V0 = a * b * h - cornerArea(5) * h;
        offsetFaces("P6 side face x=60 next to the fillet, +3 (the fillet is tangent to it)", F, {{faceNear(F, gp_Pnt(60, 10, 15)), 3.0}}, -1);
        offsetFaces("P6b top face next to the fillet's end, +5", F, {{faceNear(F, gp_Pnt(30, 20, h)), 5.0}}, V0 + (a * b - cornerArea(5)) * 5);
    }
    // Too far into the body.
    offsetFaces("P7 top face -30 (the whole height)", B, {{top, -30.0}}, -1);
    // Crashes the process (access violation in MakeOffsetShape's result: done=yes, error 0, then reading the shape fails), so it only
    // runs on request.
    if (std::getenv("HC_B5_PP_THROUGH")) offsetFaces("P7b top face -35 (through the bottom)", B, {{top, -35.0}}, -1);
    else std::printf("P7b top face -35 (through the bottom): skipped, crashes the process (set HC_B5_PP_THROUGH=1)\n");
    offsetFaces("P7c top face -29.9 (just short of the bottom)", B, {{top, -29.9}}, a * b * 0.1);
    // Time: plate with 20 holes, top face +3.
    {
        TopoDS_Shape P = box(0, 0, 0, 100, 60, 10);
        for (int i = 0; i < 5; ++i)
            for (int j = 0; j < 4; ++j) {
                gp_Ax2 ax(gp_Pnt(15 + i * 17.5, 12 + j * 12, -1), gp_Dir(0, 0, 1));
                P = BRepAlgoAPI_Cut(P, BRepPrimAPI_MakeCylinder(ax, 3, 12).Shape()).Shape();
            }
        offsetFaces("P8 plate 100x60x10 with 20 holes, top face +3 (holes follow)", P, {{faceNear(P, gp_Pnt(1, 1, 10)), 3.0}},
                    (6000 - 20 * 9 * kPi) * 13);
    }
    return 0;
}
