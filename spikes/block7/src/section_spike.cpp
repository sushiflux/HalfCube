// 7b Section analysis: the cap faces where a plane cuts a body, computed in the kernel (so they are exact and their area is known),
// two ways: (A) BRepAlgoAPI_Common of the solid with a large planar face, which leaves the part of the face inside the solid;
// (B) BRepAlgoAPI_Section of the solid with the plane, edges joined to wires and wires to faces (BOPAlgo_Tools). Area against the
// formula, time of the boolean, time of meshing the cap for the view; then the large plate, and a plane through a face of the body.
#include "common.hpp"

#include <BOPAlgo_Tools.hxx>
#include <BRepAlgoAPI_Common.hxx>
#include <BRepAlgoAPI_Section.hxx>
#include <BRepBuilderAPI_Copy.hxx>
#include <BRepGProp.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <GProp_GProps.hxx>
#include <Poly_Triangulation.hxx>
#include <gp_Pln.hxx>

using namespace b7;

namespace {

TopoDS_Face bigFace(const gp_Pln& pl, double half) { return BRepBuilderAPI_MakeFace(pl, -half, half, -half, half).Face(); }

double areaOf(const TopoDS_Shape& s) {
    GProp_GProps p;
    BRepGProp::SurfaceProperties(s, p);
    return p.Mass();
}

int trianglesAfterMesh(const TopoDS_Shape& faces, double deflection, double angleDeg, double& ms) {
    const TopoDS_Shape copy = BRepBuilderAPI_Copy(faces, false, false).Shape();
    const auto t0 = Clock::now();
    BRepMesh_IncrementalMesh m(copy, deflection, false, angleDeg * kPi / 180.0, false);
    ms = msSince(t0);
    int n = 0;
    for (TopExp_Explorer e(copy, TopAbs_FACE); e.More(); e.Next()) {
        TopLoc_Location loc;
        const auto tri = BRep_Tool::Triangulation(TopoDS::Face(e.Current()), loc);
        if (!tri.IsNull()) n += tri->NbTriangles();
    }
    return n;
}

void sectionCase(const char* name, const TopoDS_Shape& solid, const gp_Pln& pl, double want, double half = 1000.0) {
    // (A) common with a face
    TopoDS_Shape capA;
    bool okA = false;
    const double tA = msPerCall([&] {
        BRepAlgoAPI_Common c(solid, bigFace(pl, half));
        c.SetRunParallel(false);
        okA = c.IsDone() && !c.HasErrors();
        capA = c.Shape();
    }, 50);
    // (B) section edges -> wires -> faces
    TopoDS_Shape capB;
    bool okB = false;
    int edgesB = 0;
    const double tB = msPerCall([&] {
        BRepAlgoAPI_Section s(solid, pl, false);
        s.SetRunParallel(false);
        s.ComputePCurveOn1(false);
        s.Approximation(false);
        s.Build();
        okB = s.IsDone() && !s.HasErrors();
        edgesB = countOf(s.Shape(), TopAbs_EDGE);
        TopoDS_Shape wires, faces;
        BOPAlgo_Tools::EdgesToWires(s.Shape(), wires, false);
        okB = okB && BOPAlgo_Tools::WiresToFaces(wires, faces);
        capB = faces;
    }, 50);
    double meshMs = 0;
    const int tris = okA ? trianglesAfterMesh(capA, 0.02, 10.0, meshMs) : 0;
    const double aA = okA ? areaOf(capA) : -1, aB = okB ? areaOf(capB) : -1;
    std::printf("  %-40s A common: ok %d faces %d area rel %.1e %.2f ms | B section: ok %d edges %d faces %d area rel %.1e %.2f ms | cap mesh fine %d tris %.2f ms\n", name,
                okA, countOf(capA, TopAbs_FACE), want > 0 ? rel(aA, want) : aA, tA, okB, edgesB, countOf(capB, TopAbs_FACE), want > 0 ? rel(aB, want) : aB, tB, tris, meshMs);
}

} // namespace

int main() {
    std::printf("== 7b section caps: area of the cap against the formula\n");
    sectionCase("box 60x40x20 at z 10", box(60, 40, 20), gp_Pln(gp_Pnt(0, 0, 10), gp::DZ()), 60.0 * 40.0);
    sectionCase("box 60x40x20 at x 13.7", box(60, 40, 20), gp_Pln(gp_Pnt(13.7, 0, 0), gp::DX()), 40.0 * 20.0);
    {
        // Cylinder r10 h40, plane through its middle tilted 30 degrees: an ellipse pi r (r / cos 30).
        const TopoDS_Shape cyl = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 0), gp::DZ()), 10, 40).Shape();
        const gp_Dir n(std::sin(kPi / 6), 0, std::cos(kPi / 6));
        sectionCase("cylinder r10, plane tilted 30 deg", cyl, gp_Pln(gp_Pnt(0, 0, 20), n), kPi * 10 * 10 / std::cos(kPi / 6));
    }
    sectionCase("sphere r15, plane 9 off centre", BRepPrimAPI_MakeSphere(15).Shape(), gp_Pln(gp_Pnt(0, 0, 9), gp::DZ()), kPi * (225 - 81));
    sectionCase("torus R30 r6, plane through its axis", BRepPrimAPI_MakeTorus(30, 6).Shape(), gp_Pln(gp_Pnt(0, 0, 0), gp::DY()), 2 * kPi * 36);
    sectionCase("torus R30 r6, plane z 0 (ring)", BRepPrimAPI_MakeTorus(30, 6).Shape(), gp_Pln(gp_Pnt(0, 0, 0), gp::DZ()), kPi * (36.0 * 36.0 - 24.0 * 24.0));
    sectionCase("box, plane on its top face z 20", box(60, 40, 20), gp_Pln(gp_Pnt(0, 0, 20), gp::DZ()), 60.0 * 40.0);
    sectionCase("box, plane just above z 20.000001", box(60, 40, 20), gp_Pln(gp_Pnt(0, 0, 20.000001), gp::DZ()), -1);
    sectionCase("box 4 rounded edges r5 at z 10", roundedBox(60, 40, 20, 5), gp_Pln(gp_Pnt(0, 0, 10), gp::DZ()), 60.0 * 40.0 - (4 - kPi) * 25);
    sectionCase("free-form top prism at z -10", waveSolid(), gp_Pln(gp_Pnt(0, 0, -10), gp::DZ()), 80.0 * 60.0);
    sectionCase("free-form top prism at x 33 (through the B-spline)", waveSolid(), gp_Pln(gp_Pnt(33, 0, 0), gp::DX()), -1);
    {
        const TopoDS_Shape plate = holedPlate(20, 20, 20, 4, 10);
        sectionCase("plate 400 holes, plane z 5", plate, gp_Pln(gp_Pnt(0, 0, 5), gp::DZ()), 400.0 * 400.0 - 400 * kPi * 16);
        // x = 210 passes through the centres of a row of 20 holes: 20 strips of 10 x (20 - 8) plus nothing else.
        sectionCase("plate 400 holes, plane x 210 (hole row)", plate, gp_Pln(gp_Pnt(210, 0, 0), gp::DX()), 20 * 12.0 * 10.0);
        // A tilted plane through the whole plate.
        const gp_Dir n(0.3, 0.2, 0.932737905);
        sectionCase("plate 400 holes, tilted plane", plate, gp_Pln(gp_Pnt(200, 200, 5), n), -1);
        // What the cap mesh costs against the display mesh of the body itself (which has two faces with the same 400 holes).
        BRepAlgoAPI_Common c(plate, bigFace(gp_Pln(gp_Pnt(0, 0, 5), gp::DZ()), 1000));
        for (const auto& [label, defl, ang] : {std::tuple{"normal", 0.05, 20.0}, std::tuple{"fine", 0.02, 10.0}}) {  // veryFine (first run): cap 58402 tris 7319.7 ms, body 232012 tris 15204.7 ms
            double capMs = 0, bodyMs = 0;
            const int capTris = trianglesAfterMesh(c.Shape(), defl, ang, capMs);
            const int bodyTris = trianglesAfterMesh(plate, defl, ang, bodyMs);
            std::printf("  plate cap mesh %-8s %6d tris %8.1f ms | whole plate body %7d tris %8.1f ms\n", label, capTris, capMs, bodyTris, bodyMs);
        }
    }
    std::printf("\n== 7b cap from the display mesh instead (slice the triangles with the plane; what the app could do on its own)\n");
    {
        const TopoDS_Shape plate = holedPlate(20, 20, 20, 4, 10);
        const TopoDS_Shape cyl = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 0), gp::DZ()), 10, 40).Shape();
        const gp_Dir tilt(std::sin(kPi / 6), 0, std::cos(kPi / 6));
        struct Case {
            const char* name;
            TopoDS_Shape s;
            gp_Pln pl;
            double want;
        };
        const Case cases[] = {
            {"plate 400 holes z 5", plate, gp_Pln(gp_Pnt(0, 0, 5), gp::DZ()), 400.0 * 400.0 - 400 * kPi * 16},
            {"cylinder r10 tilted 30", cyl, gp_Pln(gp_Pnt(0, 0, 20), tilt), kPi * 100 / std::cos(kPi / 6)},
            {"sphere r15 at 9", BRepPrimAPI_MakeSphere(15).Shape(), gp_Pln(gp_Pnt(0, 0, 9), gp::DZ()), kPi * (225 - 81)},
        };
        for (const Case& c : cases)
            for (const auto& [label, defl, ang] : {std::tuple{"normal", 0.05, 20.0}, std::tuple{"fine", 0.02, 10.0}}) {
                const TopoDS_Shape copy = BRepBuilderAPI_Copy(c.s, false, false).Shape();
                BRepMesh_IncrementalMesh m(copy, defl, false, ang * kPi / 180.0, false);
                // Gather the triangles in model coordinates with outward normals (a REVERSED face flips its winding).
                std::vector<gp_Pnt> tri;
                for (TopExp_Explorer e(copy, TopAbs_FACE); e.More(); e.Next()) {
                    const TopoDS_Face f = TopoDS::Face(e.Current());
                    TopLoc_Location loc;
                    const auto t = BRep_Tool::Triangulation(f, loc);
                    if (t.IsNull()) continue;
                    const bool rev = f.Orientation() == TopAbs_REVERSED;
                    for (int k = 1; k <= t->NbTriangles(); ++k) {
                        int a = 0, b = 0, d = 0;
                        t->Triangle(k).Get(a, b, d);
                        if (rev) std::swap(b, d);
                        for (int idx : {a, b, d}) tri.push_back(t->Node(idx).Transformed(loc.Transformation()));
                    }
                }
                const gp_XYZ n = c.pl.Axis().Direction().XYZ(), o = c.pl.Location().XYZ();
                double area = 0;
                int segs = 0;
                const auto t0 = Clock::now();
                for (std::size_t k = 0; k + 2 < tri.size(); k += 3) {
                    const gp_XYZ p[3] = {tri[k].XYZ(), tri[k + 1].XYZ(), tri[k + 2].XYZ()};
                    const double s[3] = {(p[0] - o) * n, (p[1] - o) * n, (p[2] - o) * n};
                    gp_XYZ hit[2];
                    int h = 0;
                    for (int i = 0; i < 3 && h < 2; ++i) {
                        const int j = (i + 1) % 3;
                        if ((s[i] < 0) != (s[j] < 0)) hit[h++] = p[i] + (p[j] - p[i]) * (s[i] / (s[i] - s[j]));
                    }
                    if (h != 2) continue;
                    const gp_XYZ tn = (p[1] - p[0]) ^ (p[2] - p[0]);
                    gp_XYZ a = hit[0] - o, b = hit[1] - o;
                    if ((b - a) * (n ^ tn) < 0) std::swap(a, b);
                    area += 0.5 * ((a ^ b) * n);
                    ++segs;
                }
                std::printf("  %-24s %-6s %7zu tris: %6d segments, area rel %.1e, slice %.2f ms\n", c.name, label, tri.size() / 3, segs, rel(std::abs(area), c.want), msSince(t0));
            }
    }
    {
        // 40 separate bodies (a 8 x 5 grid of rounded boxes), each cut by the same plane: the time of a section over a whole model.
        std::vector<TopoDS_Shape> bodies;
        for (int i = 0; i < 8; ++i)
            for (int j = 0; j < 5; ++j) {
                TopoDS_Shape s = roundedBox(30, 20, 15, 3);
                gp_Trsf t;
                t.SetTranslation(gp_Vec(i * 40.0, j * 30.0, 0));
                bodies.push_back(s.Moved(TopLoc_Location(t)));
            }
        const gp_Pln pl(gp_Pnt(0, 0, 7.5), gp::DZ());
        const auto t0 = Clock::now();
        double area = 0;
        for (const auto& b : bodies) {
            BRepAlgoAPI_Common c(b, bigFace(pl, 1000));
            c.SetRunParallel(false);
            area += areaOf(c.Shape());
        }
        std::printf("  40 rounded boxes, one plane, one common each: area rel %.1e, %.1f ms total\n", rel(area, 40 * (600.0 - (4 - kPi) * 9)), msSince(t0));
    }
    return 0;
}
