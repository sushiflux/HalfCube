// Replace spike: replace face. OCCT has no operator for it; this measures one way built from ordinary booleans only (a patent rule for
// replace face asks exactly for that, no cell graph): the column over the source face S, split by the (extended) target surface T.
//   Beyond = the piece of the column beyond T (the side away from the body),  Inside = the column above S that is not beyond T,
//   result = (body - Beyond) + Inside.
// So the body ends at T inside the outline of S: it grows up to T where T lies outside, it is cut back where T lies inside. Neighbour
// faces are continued straight along the normal of S (the column's walls), not along their own surfaces; a drafted neighbour shows a
// step. Cases: planes above, below and tilted, a cylinder surface, a target that does not cover the face, a drafted box, a face with holes.
#include "common.hpp"

#include <BRepAlgoAPI_Splitter.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepOffsetAPI_DraftAngle.hxx>
#include <BRepClass3d_SolidClassifier.hxx>
#include <Geom_CylindricalSurface.hxx>
#include <Geom_Plane.hxx>
#include <gp_Cylinder.hxx>
#include <gp_Pln.hxx>

#include <cstdlib>
#include <functional>

using namespace b5;

namespace {

constexpr double kFar = 1000;

bool inside(const TopoDS_Shape& solid, const gp_Pnt& p) {
    BRepClass3d_SolidClassifier c(solid, p, 1e-7);
    return c.State() == TopAbs_IN;
}

TopoDS_Shape replaceFace(const char* label, const TopoDS_Shape& body, const TopoDS_Face& S, const TopoDS_Face& Tbig, double want) {
    std::printf("%s\n", label);
    TopoDS_Shape out;
    guarded(label, [&] {
        Timer t;
        BRepAdaptor_Surface sf(S);
        gp_Dir n = sf.Plane().Axis().Direction();
        if (S.Orientation() == TopAbs_REVERSED) n.Reverse();
        const gp_Pnt sc = centroid(S);
        gp_Trsf down;
        down.SetTranslation(gp_Vec(n) * -kFar);
        const TopoDS_Shape low = BRepBuilderAPI_Transform(S, down, true).Shape();
        const TopoDS_Shape column = BRepPrimAPI_MakePrism(low, gp_Vec(n) * (2 * kFar)).Shape();
        BRepAlgoAPI_Splitter sp;
        NCollection_List<TopoDS_Shape> args, tools;
        args.Append(column);
        tools.Append(Tbig);
        sp.SetArguments(args);
        sp.SetTools(tools);
        sp.Build();
        std::vector<TopoDS_Shape> pieces;
        for (TopExp_Explorer e(sp.Shape(), TopAbs_SOLID); e.More(); e.Next()) pieces.push_back(e.Current());
        std::printf("  column split into %zu piece(s)\n", pieces.size());
        if (pieces.size() < 2) {
            std::printf("  the target does not cut the column: refused (replace_face_misses)\n");
            return;
        }
        // Beyond: every piece that holds the far outer end of the column's axis line.
        const gp_Pnt farOut = sc.Translated(gp_Vec(n) * (0.99 * kFar));
        TopoDS_Shape beyond;
        for (const auto& p : pieces)
            if (inside(p, farOut)) beyond = p;
        if (beyond.IsNull()) {
            std::printf("  no piece holds the outer end: refused\n");
            return;
        }
        // The target must separate the outer end of the column from its inner end; a surface that does not cover the face (a small
        // cylinder) leaves one piece that holds both ends.
        if (inside(beyond, sc.Translated(gp_Vec(n) * (-0.99 * kFar)))) {
            std::printf("  the piece beyond the target also holds the inner end: the target does not cover the face, refused (replace_face_misses)\n");
            return;
        }
        // A target that bends back into the column can leave several outer pieces; only the one at the far end is taken here.
        const TopoDS_Shape up = BRepPrimAPI_MakePrism(S, gp_Vec(n) * kFar).Shape();
        const TopoDS_Shape insidePart = BRepAlgoAPI_Cut(up, beyond).Shape();
        const TopoDS_Shape trimmed = BRepAlgoAPI_Cut(body, beyond).Shape();
        BRepAlgoAPI_Fuse fuse(trimmed, insidePart);
        out = fuse.Shape();
        // One solid when the result is connected.
        TopoDS_Shape solid;
        int n_ = 0;
        for (TopExp_Explorer e(out, TopAbs_SOLID); e.More(); e.Next()) ++n_, solid = e.Current();
        const double ms = t.ms();
        std::printf("  %s", facts(out).c_str());
        if (want > 0) std::printf("  expected %.6f rel %.2e", want, rel(volume(out), want));
        std::printf("  %.2f ms\n", ms);
        // History of the last fuse: the faces of both inputs as they come out.
        std::vector<TopoDS_Shape> reached;
        for (const auto& in : {trimmed, insidePart})
            for (TopExp_Explorer e(in, TopAbs_FACE); e.More(); e.Next()) {
                if (fuse.IsDeleted(e.Current())) continue;
                const auto& m = fuse.Modified(e.Current());
                if (m.IsEmpty()) reached.push_back(e.Current());
                else addList(reached, m);
            }
        std::printf("  fuse history: %s\n", coverage(out, reached).c_str());
    });
    return out;
}

TopoDS_Face bigPlane(const gp_Pln& p) { return BRepBuilderAPI_MakeFace(p, -kFar * 3, kFar * 3, -kFar * 3, kFar * 3).Face(); }

} // namespace

int main() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::printf("Replace spike: replace face (column over the face, split by the target, ordinary booleans)\n\n");
    const double a = 60, b = 40, h = 10;
    const TopoDS_Shape B = box(0, 0, 0, a, b, h);
    const TopoDS_Face top = faceNear(B, gp_Pnt(30, 20, h));
    replaceFace("R1 box 60x40x10, top face -> plane z=15 (grows)", B, top, bigPlane(gp_Pln(gp_Pnt(0, 0, 15), gp_Dir(0, 0, 1))), a * b * 15);
    replaceFace("R2 top face -> plane z=6 (cut back)", B, top, bigPlane(gp_Pln(gp_Pnt(0, 0, 6), gp_Dir(0, 0, 1))), a * b * 6);
    {
        // z = 12 + 0.1 x  -> crosses the old top at x = -20 (outside), the body ends between 12 and 18.
        const gp_Dir nrm(-0.1, 0, 1);
        replaceFace("R3 top face -> tilted plane z = 12 + 0.1 x", B, top, bigPlane(gp_Pln(gp_Pnt(0, 0, 12), nrm)), b * (12 * a + 0.05 * a * a));
        // z = 4 + 0.2 x: below the old top for x < 30, above it beyond.
        replaceFace("R3b top face -> tilted plane z = 4 + 0.2 x (crosses the old top)", B, top, bigPlane(gp_Pln(gp_Pnt(0, 0, 4), gp_Dir(-0.2, 0, 1))),
                    b * (4 * a + 0.1 * a * a));
    }
    {
        // Cylinder surface, axis along y through (30, *, -40), radius 52: the top becomes an arc z = -40 + sqrt(52^2 - (x-30)^2).
        const double R = 52, zc = -40;
        const auto F = [&](double u) { return 0.5 * u * std::sqrt(R * R - u * u) + 0.5 * R * R * std::asin(u / R); };
        const double want = b * (zc * a + F(30) - F(-30));
        Handle(Geom_CylindricalSurface) cyl = new Geom_CylindricalSurface(gp_Ax3(gp_Pnt(30, -kFar, zc), gp_Dir(0, 1, 0)), R);
        const TopoDS_Face T = BRepBuilderAPI_MakeFace(cyl, 0, 2 * kPi, 0, 2 * kFar, 1e-7).Face();
        replaceFace("R4 top face -> cylinder surface (axis along y, r=52, 12 mm above the axis line at x=30)", B, top, T, want);
        // A cylinder too small to cover the face: r=25 ends inside the face outline.
        Handle(Geom_CylindricalSurface) small = new Geom_CylindricalSurface(gp_Ax3(gp_Pnt(30, -kFar, -15), gp_Dir(0, 1, 0)), 25);
        replaceFace("R5 top face -> cylinder r=25 that does not cover the whole face", B, top,
                    BRepBuilderAPI_MakeFace(small, 0, 2 * kPi, 0, 2 * kFar, 1e-7).Face(), -1);
    }
    {
        // Drafted box (sides lean in 3 deg, height 30): replacing the top with z=35 continues the walls straight up, not along the draft.
        const TopoDS_Shape B3 = box(0, 0, 0, a, b, 30);
        BRepOffsetAPI_DraftAngle dr(B3);
        for (TopExp_Explorer e(B3, TopAbs_FACE); e.More(); e.Next())
            if (std::abs(BRepAdaptor_Surface(TopoDS::Face(e.Current())).Plane().Axis().Direction().Z()) < 0.5)
                dr.Add(TopoDS::Face(e.Current()), gp_Dir(0, 0, 1), 3 * kPi / 180, gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)));
        dr.Build();
        const TopoDS_Shape D = dr.Shape();
        const double k = std::tan(3 * kPi / 180);
        const auto A = [&](double z) { const double d = z * k; return (a - 2 * d) * (b - 2 * d); };
        const double drafted = 35.0 / 6 * (A(0) + 4 * A(17.5) + A(35));
        replaceFace("R6 drafted box (3 deg, h=30), top -> plane z=35 (expected value: walls continued along the draft)", D, faceNear(D, gp_Pnt(30, 20, 30)),
                    bigPlane(gp_Pln(gp_Pnt(0, 0, 35), gp_Dir(0, 0, 1))), drafted);
    }
    {
        TopoDS_Shape P = box(0, 0, 0, 100, 60, 10);
        for (int i = 0; i < 5; ++i)
            for (int j = 0; j < 4; ++j) {
                gp_Ax2 ax(gp_Pnt(15 + i * 17.5, 12 + j * 12, -1), gp_Dir(0, 0, 1));
                P = BRepAlgoAPI_Cut(P, BRepPrimAPI_MakeCylinder(ax, 3, 12).Shape()).Shape();
            }
        replaceFace("R7 plate 100x60x10 with 20 holes, top -> plane z=13 (holes continue)", P, faceNear(P, gp_Pnt(1, 1, 10)),
                    bigPlane(gp_Pln(gp_Pnt(0, 0, 13), gp_Dir(0, 0, 1))), (6000 - 20 * 9 * kPi) * 13);
    }
    return 0;
}
