// Thread spike (and its helix): a modelled ISO metric thread as a helical sweep cut from a cylinder (external) or from the
// wall of a hole (internal). Spines:
//   A  exact helix: a 2D line on a cylindrical surface (BRepBuilderAPI_MakeEdge(Geom2d_Line, Geom_CylindricalSurface))
//   B  HelixBRep_BuilderHelix (TKHelix, B-spline approximation of the helix)
// Sweep: BRepOffsetAPI_MakePipeShell with a fixed binormal (the thread axis), MakeSolid, then cut. Simplified profile: a sharp
// 60 degree V (no root radius), apex on the minor (external) or major (internal) radius, opening past the surface.
// Expected removed volume (Cavalieri for a screw motion): area of the profile inside the material x 2 pi x its centroid radius
// x (thread length / pitch), exact while the profile turns do not overlap and the thread ends inside the body or runs
// through both end faces.
#include "common.hpp"

#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepLib.hxx>
#include <BRepOffsetAPI_MakePipeShell.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <Geom2d_Line.hxx>
#include <Geom_CylindricalSurface.hxx>
#include <HelixBRep_BuilderHelix.hxx>
#include <NCollection_Array1.hxx>
#include <gp_Ax3.hxx>

using namespace b4;

namespace {

TopoDS_Wire helixExact(double r, double pitch, double z0, double length) {
    occ::handle<Geom_CylindricalSurface> s = new Geom_CylindricalSurface(gp_Ax3(gp_Pnt(0, 0, z0), gp_Dir(0, 0, 1), gp_Dir(1, 0, 0)), r);
    occ::handle<Geom2d_Line> l = new Geom2d_Line(gp_Pnt2d(0, 0), gp_Dir2d(2 * kPi, pitch));
    const double turns = length / pitch;
    const double par = turns * std::sqrt(4 * kPi * kPi + pitch * pitch);
    TopoDS_Edge e = BRepBuilderAPI_MakeEdge(l, s, 0.0, par);
    BRepLib::BuildCurves3d(e, 1e-7, GeomAbs_C2, 14, 200);
    return BRepBuilderAPI_MakeWire(e).Wire();
}

TopoDS_Wire helixBuilder(double r, double pitch, double z0, double length, double* tol) {
    HelixBRep_BuilderHelix b;
    NCollection_Array1<double> pitches(1, 1), turns(1, 1);
    pitches(1) = pitch;
    turns(1) = length / pitch;
    b.SetParameters(gp_Ax3(gp_Pnt(0, 0, z0), gp_Dir(0, 0, 1), gp_Dir(1, 0, 0)), 2 * r, pitches, turns);
    b.SetApproxParameters(1e-6, 8, GeomAbs_C2);
    b.Perform();
    *tol = b.ToleranceReached();
    if (b.ErrorStatus() != 0) return {};
    TopoDS_Wire w;
    for (TopExp_Explorer e(b.Shape(), TopAbs_WIRE); e.More(); e.Next()) w = TopoDS::Wire(e.Current());
    if (w.IsNull()) {
        BRepBuilderAPI_MakeWire mw;
        for (TopExp_Explorer e(b.Shape(), TopAbs_EDGE); e.More(); e.Next()) mw.Add(TopoDS::Edge(e.Current()));
        w = mw.Wire();
    }
    return w;
}

// The V profile in the XZ plane at height z0: apex at radius ra, opening towards rOpen (outwards when rOpen > ra).
TopoDS_Wire vProfile(double ra, double rOpen, double z0) {
    const double half = std::abs(rOpen - ra) * std::tan(kPi / 6);
    return polygon({gp_Pnt(ra, 0, z0), gp_Pnt(rOpen, 0, z0 - half), gp_Pnt(rOpen, 0, z0 + half)});
}

void thread(const char* what, const TopoDS_Shape& body, bool external, double rMajor, double pitch, double z0, double length, bool exact, double bodyH = 1e9) {
    guarded(what, [&] {
        // ISO 68-1 basic profile: H = 0.866 P; external minor radius d3/2 = d/2 - 0.6134 P, internal minor D1/2 = D/2 - 0.5413 P.
        const double ra = external ? rMajor - 0.6134 * pitch : rMajor;
        const double rIn = external ? rMajor : rMajor - 0.5413 * pitch;  // the other end of the depth inside the material
        const double rOpen = external ? rMajor + 0.3 * pitch : rIn - 0.2 * pitch;
        Timer t;
        double tol = 0;
        const TopoDS_Wire spine = exact ? helixExact(ra, pitch, z0, length) : helixBuilder(ra, pitch, z0, length, &tol);
        const double msSpine = t.ms();
        if (spine.IsNull()) {
            std::printf("  %s: no spine\n", what);
            return;
        }
        const TopoDS_Wire prof = vProfile(ra, rOpen, z0);
        BRepOffsetAPI_MakePipeShell pipe(spine);
        pipe.SetMode(gp_Dir(0, 0, 1));
        pipe.Add(prof, false, false);
        pipe.Build();
        if (!pipe.IsDone()) {
            std::printf("  %s: sweep not done, status %d\n", what, static_cast<int>(pipe.GetStatus()));
            return;
        }
        pipe.MakeSolid();
        const double msSweep = t.ms() - msSpine;
        const TopoDS_Shape tool = pipe.Shape();
        std::vector<TopoDS_Shape> reached{pipe.FirstShape(), pipe.LastShape()};
        for (TopExp_Explorer e(prof, TopAbs_EDGE); e.More(); e.Next()) addList(reached, pipe.Generated(e.Current()));
        const std::string cov = coverage(tool, reached);
        Timer tc;
        BRepAlgoAPI_Cut cut(body, tool);
        const double msCut = tc.ms();
        const double dv = volume(body) - volume(cut.Shape());
        // area and centroid radius of the V inside the material (between ra and rIn)
        const double depth = std::abs(rIn - ra);
        const double base = 2 * depth * std::tan(kPi / 6);
        const double a = 0.5 * base * depth;
        const double rc = external ? ra + 2.0 / 3.0 * depth : ra - 2.0 / 3.0 * depth;
        const double expect = a * 2 * kPi * rc * ((std::min(z0 + length, bodyH) - std::max(z0, 0.0)) / pitch);
        std::printf("  %-40s spine %.1f ms%s, sweep %.1f ms, cut %.1f ms\n    tool   %s  %s\n    result %s\n    removed %.5f, expected %.5f, rel.dev %.2e\n",
                    what, msSpine, exact ? "" : (" (tol " + std::to_string(tol) + ")").c_str(), msSweep, msCut, facts(tool).c_str(), cov.c_str(),
                    facts(cut.Shape()).c_str(), dv, expect, (dv - expect) / expect);
    });
}

} // namespace

int main() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::printf("Thread spike: modelled thread as a helical sweep (A exact helix on a cylinder, B HelixBRep_BuilderHelix)\n");
    const TopoDS_Shape m10 = BRepPrimAPI_MakeCylinder(5, 20).Shape();
    for (bool exact : {true, false}) {
        std::printf(" spine %s\n", exact ? "A exact" : "B HelixBRep");
        thread("M10x1.5 ext, 15 mm, ends inside", m10, true, 5, 1.5, 2.5, 15, exact);
        thread("M10x1.5 ext, runs through both ends", m10, true, 5, 1.5, -3.0, 26, exact, 20);
        const TopoDS_Shape m3 = BRepPrimAPI_MakeCylinder(1.5, 8).Shape();
        thread("M3x0.5 ext, 6 mm, ends inside", m3, true, 1.5, 0.5, 1.0, 6, exact);
        const TopoDS_Shape m24 = BRepPrimAPI_MakeCylinder(12, 50).Shape();
        thread("M24x3 ext, 39 mm, ends inside", m24, true, 12, 3.0, 5.0, 39, exact);
        const TopoDS_Shape longCyl = BRepPrimAPI_MakeCylinder(5, 110).Shape();
        thread("M10x1.5 ext, 99 mm (66 turns)", longCyl, true, 5, 1.5, 5.0, 99, exact);
        // internal: block 30x30x20 centred on the axis with a hole of the minor diameter D1 = 10 - 1.0825 * 1.5
        const TopoDS_Shape block = BRepPrimAPI_MakeBox(gp_Pnt(-15, -15, 0), 30, 30, 20).Shape();
        const TopoDS_Shape nut = BRepAlgoAPI_Cut(block, BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, -1), gp_Dir(0, 0, 1)), 5 - 0.5413 * 1.5, 22).Shape()).Shape();
        thread("M10x1.5 int, 15 mm, ends inside", nut, false, 5, 1.5, 2.5, 15, exact);
    }
    return 0;
}
