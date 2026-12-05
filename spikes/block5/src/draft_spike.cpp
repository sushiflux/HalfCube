// Spike 5e: draft with BRepOffsetAPI_DraftAngle (faces, pull direction, angle, neutral plane), a neutral plane in the middle, faces with
// tangent fillet neighbours, a two-sided draft at a parting line (faces split first), too large angles, free-form faces, and the history
// (ModifiedShape). Expected volumes by Simpson's rule over three cross sections, exact because every cross-section area here is quadratic
// in the height (rectangles, rounded rectangles and circles whose sizes change linearly).
#include "common.hpp"

#include <BRepAlgoAPI_Splitter.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepOffsetAPI_DraftAngle.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <Geom_BSplineCurve.hxx>
#include <NCollection_HArray1.hxx>
#include <gp_Pln.hxx>

#include <functional>

using namespace b5;

namespace {

double simpson(const std::function<double(double)>& A, double z0, double z1) {
    return (z1 - z0) / 6 * (A(z0) + 4 * A(0.5 * (z0 + z1)) + A(z1));
}

struct DraftCase {
    std::vector<TopoDS_Face> faces;
    gp_Dir pull{0, 0, 1};
    double deg = 3;
    gp_Pln neutral{gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)};
};

// Drafts the faces; prints facts against the two candidate volumes (the faces tilting inward or outward along the pull direction).
TopoDS_Shape draft(const char* label, const TopoDS_Shape& body, const std::vector<DraftCase>& cases, double wantIn, double wantOut) {
    std::printf("%s\n", label);
    TopoDS_Shape out;
    guarded(label, [&] {
        Timer t;
        BRepOffsetAPI_DraftAngle mk(body);
        int refused = 0;
        for (const auto& c : cases)
            for (const auto& f : c.faces) {
                mk.Add(f, c.pull, c.deg * kPi / 180, c.neutral);
                if (!mk.AddDone()) {
                    ++refused;
                    std::printf("  Add refused a face (status %d)\n", static_cast<int>(mk.Status()));
                    mk.Remove(f);
                }
            }
        mk.Build();
        const double ms = t.ms();
        std::printf("  done=%s refused=%d %.2f ms\n", mk.IsDone() ? "yes" : "NO", refused, ms);
        if (!mk.IsDone()) return;
        out = mk.Shape();
        const double v = volume(out);
        std::printf("  %s", facts(out).c_str());
        if (wantIn > 0) std::printf("  rel(inward) %.2e", rel(v, wantIn));
        if (wantOut > 0) std::printf("  rel(outward) %.2e", rel(v, wantOut));
        std::printf("\n");
        std::vector<TopoDS_Shape> reached;
        for (TopExp_Explorer e(body, TopAbs_FACE); e.More(); e.Next()) reached.push_back(mk.ModifiedShape(e.Current()));
        std::printf("  ModifiedShape of the input faces: %s\n", coverage(out, reached).c_str());
    });
    return out;
}

std::vector<TopoDS_Face> sideFaces(const TopoDS_Shape& s, double zmid) {
    std::vector<TopoDS_Face> out;
    for (TopExp_Explorer e(s, TopAbs_FACE); e.More(); e.Next()) {
        BRepAdaptor_Surface sf(TopoDS::Face(e.Current()));
        if (sf.GetType() == GeomAbs_Plane && std::abs(sf.Plane().Axis().Direction().Z()) > 0.99) continue;
        const gp_Pnt c = centroid(e.Current());
        if (zmid < 0 || std::abs(c.Z() - zmid) < 1e9) out.push_back(TopoDS::Face(e.Current()));
    }
    return out;
}

} // namespace

int main() {
    std::printf("Spike 5e draft (OCCT BRepOffsetAPI_DraftAngle)\n\n");
    const double a = 60, b = 40, h = 30, k3 = std::tan(3 * kPi / 180);
    const TopoDS_Shape B = box(0, 0, 0, a, b, h);
    const auto rectA = [&](double sgn, double z0, double k) {
        return [=](double z) { const double d = sgn * (z - z0) * k; return (a - 2 * d) * (b - 2 * d); };
    };
    {
        DraftCase c;
        c.faces = sideFaces(B, -1);
        draft("D1 box 60x40x30, four sides, pull +Z, neutral z=0, 3 deg", B, {c}, simpson(rectA(1, 0, k3), 0, h), simpson(rectA(-1, 0, k3), 0, h));
        DraftCase m = c;
        m.neutral = gp_Pln(gp_Pnt(0, 0, 15), gp_Dir(0, 0, 1));
        draft("D2 same, neutral plane z=15", B, {m}, simpson(rectA(1, 15, k3), 0, h), simpson(rectA(-1, 15, k3), 0, h));
        DraftCase one = c;
        one.faces = {faceNear(B, gp_Pnt(60, 20, 15))};
        const double oneIn = a * b * h - 0.5 * h * h * k3 * b, oneOut = a * b * h + 0.5 * h * h * k3 * b;
        draft("D1b one side face only (x=60)", B, {one}, oneIn, oneOut);
        DraftCase big = c;
        big.deg = 45;
        draft("D7 four sides, 45 deg (the 40 mm sides would meet at 20 mm height, the box is 30 high)", B, {big}, -1, -1);
        DraftCase neg = c;
        neg.deg = -3;
        draft("D1c four sides, -3 deg", B, {neg}, simpson(rectA(1, 0, k3), 0, h), simpson(rectA(-1, 0, k3), 0, h));
    }
    // Cylinder side.
    {
        const double R = 20;
        const TopoDS_Shape C = BRepPrimAPI_MakeCylinder(R, h).Shape();
        DraftCase c;
        c.faces = sideFaces(C, -1);
        const auto circ = [&](double sgn) { return [=](double z) { const double r = R - sgn * z * k3; return kPi * r * r; }; };
        draft("D3 cylinder R20 h30, side, 3 deg", C, {c}, simpson(circ(1), 0, h), simpson(circ(-1), 0, h));
    }
    // Filleted vertical edges.
    {
        const double r = 5;
        BRepFilletAPI_MakeFillet mf(B);
        for (TopExp_Explorer e(B, TopAbs_EDGE); e.More(); e.Next()) {
            BRepAdaptor_Curve c(TopoDS::Edge(e.Current()));
            if (std::abs(c.Value(c.FirstParameter()).Z() - c.Value(c.LastParameter()).Z()) > 1) mf.Add(r, TopoDS::Edge(e.Current()));
        }
        const TopoDS_Shape F = mf.Shape();
        const auto rr = [&](double sgn) {
            return [=](double z) { const double d = sgn * z * k3; return (a - 2 * d) * (b - 2 * d) - (4 - kPi) * (r - d) * (r - d); };
        };
        DraftCase all;
        all.faces = sideFaces(F, -1);
        draft("D4 box with vertical edges filleted r=5, sides AND fillet faces, 3 deg", F, {all}, simpson(rr(1), 0, h), simpson(rr(-1), 0, h));
        DraftCase planes;
        for (const auto& f : sideFaces(F, -1))
            if (BRepAdaptor_Surface(f).GetType() == GeomAbs_Plane) planes.faces.push_back(f);
        draft("D5 same body, only the four planar sides (tangent fillet neighbours not given)", F, {planes}, simpson(rr(1), 0, h), simpson(rr(-1), 0, h));
    }
    // Two-sided draft at a parting line z=15: split the side faces first, then draft upper pieces up and lower pieces down.
    std::printf("D6 two-sided draft at the parting line z=15 (split side faces with the plane, then two drafts in one builder)\n");
    guarded("D6", [&] {
        Timer t;
        BRepAlgoAPI_Splitter sp;
        NCollection_List<TopoDS_Shape> args, tools;
        args.Append(B);
        tools.Append(BRepBuilderAPI_MakeFace(gp_Pln(gp_Pnt(0, 0, 15), gp_Dir(0, 0, 1)), -100, 200, -100, 200).Face());
        sp.SetArguments(args);
        sp.SetTools(tools);
        sp.Build();
        TopoDS_Shape split;
        for (TopExp_Explorer e(sp.Shape(), TopAbs_SOLID); e.More(); e.Next()) split = e.Current();
        const int solids = count(sp.Shape(), TopAbs_SOLID);
        std::printf("  splitter: %d solids, %d faces, %.2f ms (a solid split by a plane gives two solids, not split faces)\n", solids,
                    count(sp.Shape(), TopAbs_FACE), t.ms());
    });
    guarded("D6 faces", [&] {
        // Split only the side faces of the one solid: a section edge loop added to the faces (BRepFeat_SplitShape) keeps one solid.
        Timer t;
        BRepAlgoAPI_Splitter sp;
        NCollection_List<TopoDS_Shape> args, tools;
        args.Append(B);
        // The tool is the parting line itself (edges on the faces), so faces are split and the solid stays one.
        BRepBuilderAPI_MakePolygon loop;
        loop.Add(gp_Pnt(0, 0, 15));
        loop.Add(gp_Pnt(60, 0, 15));
        loop.Add(gp_Pnt(60, 40, 15));
        loop.Add(gp_Pnt(0, 40, 15));
        loop.Close();
        tools.Append(loop.Wire());
        sp.SetArguments(args);
        sp.SetTools(tools);
        sp.Build();
        TopoDS_Shape split;
        for (TopExp_Explorer e(sp.Shape(), TopAbs_SOLID); e.More(); e.Next()) split = e.Current();
        std::printf("  edge loop as tool: %d solids, %d faces, valid=%s, %.2f ms\n", count(sp.Shape(), TopAbs_SOLID), count(split, TopAbs_FACE),
                    valid(split) ? "yes" : "NO", t.ms());
        if (split.IsNull()) return;
        DraftCase up, down;
        for (const auto& f : sideFaces(split, -1)) (centroid(f).Z() > 15 ? up : down).faces.push_back(f);
        up.neutral = down.neutral = gp_Pln(gp_Pnt(0, 0, 15), gp_Dir(0, 0, 1));
        down.pull = gp_Dir(0, 0, -1);
        const auto two = [&](double sgn) {
            return [=](double z) { const double d = sgn * std::abs(z - 15) * k3; return (a - 2 * d) * (b - 2 * d); };
        };
        const double wIn = simpson(two(1), 0, 15) + simpson(two(1), 15, 30), wOut = simpson(two(-1), 0, 15) + simpson(two(-1), 15, 30);
        std::printf("  upper faces %zu, lower faces %zu\n", up.faces.size(), down.faces.size());
        draft("  D6 draft of both halves", split, {up, down}, wIn, wOut);
    });
    // Free-form side: an extruded closed spline.
    {
        auto pts = new NCollection_HArray1<gp_Pnt>(1, 6);
        const double xs[6] = {0, 30, 60, 50, 20, -5}, ys[6] = {0, -5, 5, 40, 45, 25};
        for (int i = 0; i < 6; ++i) pts->SetValue(i + 1, gp_Pnt(xs[i], ys[i], 0));
        GeomAPI_Interpolate ip(pts, true, 1e-7);
        ip.Perform();
        const TopoDS_Edge e = BRepBuilderAPI_MakeEdge(ip.Curve()).Edge();
        const TopoDS_Shape S = BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(BRepBuilderAPI_MakeWire(e).Wire()).Face(), gp_Vec(0, 0, 20)).Shape();
        DraftCase c;
        c.faces = sideFaces(S, -1);
        draft("D8 extruded closed spline, side face (B-spline surface), 3 deg", S, {c}, -1, -1);
    }
    // Time: plate with 20 holes, outer sides and hole walls, 2 deg.
    {
        TopoDS_Shape P = box(0, 0, 0, 100, 60, 10);
        for (int i = 0; i < 5; ++i)
            for (int j = 0; j < 4; ++j) {
                gp_Ax2 ax(gp_Pnt(15 + i * 17.5, 12 + j * 12, -1), gp_Dir(0, 0, 1));
                P = BRepAlgoAPI_Cut(P, BRepPrimAPI_MakeCylinder(ax, 3, 12).Shape()).Shape();
            }
        const double k2 = std::tan(2 * kPi / 180);
        DraftCase c;
        c.faces = sideFaces(P, -1);
        c.deg = 2;
        // Outer walls lean in, hole walls lean out (the hole widens upward) for one sign; the other sign the reverse.
        const auto plate = [&](double sgn) {
            return [=](double z) { const double d = sgn * z * k2; return (100 - 2 * d) * (60 - 2 * d) - 20 * kPi * (3 + d) * (3 + d); };
        };
        draft("D9 plate 100x60x10 with 20 holes, outer sides and 20 hole walls, 2 deg (time)", P, {c}, simpson(plate(1), 0, 10),
              simpson(plate(-1), 0, 10));
    }
    return 0;
}
