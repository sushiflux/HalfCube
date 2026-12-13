// Spike 4o: projecting a whole body into a sketch (its outline and edges seen along the sketch normal), the intersection of
// a body with the sketch plane, and the time these take.
//   HLR  HLRBRep_Algo + HLRBRep_HLRToShape (exact, TKHLR): visible sharp edges, visible outlines (silhouettes), hidden ones
//   POLY HLRBRep_PolyAlgo on the triangulation (BRepMesh first), same output classes
//   SEC  BRepAlgoAPI_Section of the body with the sketch plane
// Accuracy: the silhouette of a cylinder seen side-on are two lines at +-r; of a sphere a circle of radius r; measured as the
// largest distance of the outline's points from the expected curve.
// Roadmap 2.4 (2026-12-12) adds the two bodies of the "Projizieren" command check: a box with every edge filleted and a cylinder
// lying on its side seen from above, each exact against PolyAlgo on two mesh qualities (the display default 0.05 mm / 20 deg and a
// fine 0.005 mm / 5 deg); the outline error of PolyAlgo seen obliquely is measured against the exact outline itself.
#include "common.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepBuilderAPI_Copy.hxx>
#include <BRep_Builder.hxx>
#include <BRepAlgoAPI_Section.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepTools.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <HLRAlgo_Projector.hxx>
#include <HLRBRep_Algo.hxx>
#include <HLRBRep_HLRToShape.hxx>
#include <HLRBRep_PolyAlgo.hxx>
#include <HLRBRep_PolyHLRToShape.hxx>
#include <gp_Pln.hxx>

#include <functional>
#include <vector>

using namespace b4;

namespace {

int edges(const TopoDS_Shape& s) { return count(s, TopAbs_EDGE); }

// How many edges of s lie on lines, circles, ellipses, B-splines and other curves: what the sketch would have to hold.
std::string types(const TopoDS_Shape& s) {
    int l = 0, c = 0, e = 0, b = 0, o = 0;
    for (TopExp_Explorer x(s, TopAbs_EDGE); x.More(); x.Next()) {
        switch (BRepAdaptor_Curve(TopoDS::Edge(x.Current())).GetType()) {
            case GeomAbs_Line: ++l; break;
            case GeomAbs_Circle: ++c; break;
            case GeomAbs_Ellipse: ++e; break;
            case GeomAbs_BSplineCurve: case GeomAbs_BezierCurve: ++b; break;
            default: ++o;
        }
    }
    char buf[96];
    std::snprintf(buf, sizeof buf, "[line %d, circle %d, ellipse %d, bspline %d, other %d]", l, c, e, b, o);
    return buf;
}

// Largest |f(point)| over 20 points of every edge of s (projected 2D result: x, y in the projector's frame).
double worst(const TopoDS_Shape& s, const std::function<double(const gp_Pnt&)>& f) {
    double w = 0;
    for (TopExp_Explorer e(s, TopAbs_EDGE); e.More(); e.Next()) {
        BRepAdaptor_Curve c(TopoDS::Edge(e.Current()));
        for (int i = 0; i <= 20; ++i) w = std::max(w, std::abs(f(c.Value(c.FirstParameter() + (c.LastParameter() - c.FirstParameter()) * i / 20.0))));
    }
    return w;
}

void hlr(const char* what, const TopoDS_Shape& body, const gp_Ax2& view, const std::function<double(const gp_Pnt&)>& outlineError) {
    guarded(what, [&] {
        Timer t;
        occ::handle<HLRBRep_Algo> algo = new HLRBRep_Algo();
        algo->Add(body);
        algo->Projector(HLRAlgo_Projector(view));
        algo->Update();
        algo->Hide();
        HLRBRep_HLRToShape out(algo);
        const TopoDS_Shape vis = out.VCompound(), visOut = out.OutLineVCompound(), hid = out.HCompound(), hidOut = out.OutLineHCompound();
        const double ms = t.ms();
        std::printf("  HLR  %-30s %8.1f ms  visible %d, visible outline %d, hidden %d, hidden outline %d edges", what, ms, edges(vis), edges(visOut),
                    edges(hid), edges(hidOut));
        if (outlineError && !visOut.IsNull()) std::printf(", outline error %.2e mm", worst(visOut, outlineError));
        std::printf(" %s %s", types(vis).c_str(), types(visOut).c_str());
        std::printf("\n");
    });
    guarded(what, [&] {
        Timer t;
        BRepMesh_IncrementalMesh mesh(body, 0.05, false, 20.0 * kPi / 180.0);
        const double msMesh = t.ms();
        occ::handle<HLRBRep_PolyAlgo> algo = new HLRBRep_PolyAlgo(body);
        algo->Projector(HLRAlgo_Projector(view));
        algo->Update();
        HLRBRep_PolyHLRToShape out;
        out.Update(algo);
        const TopoDS_Shape vis = out.VCompound(), visOut = out.OutLineVCompound();
        const double ms = t.ms();
        std::printf("  POLY %-30s %8.1f ms (mesh %.1f)  visible %d, visible outline %d edges", what, ms, msMesh, edges(vis), edges(visOut));
        if (outlineError && !visOut.IsNull()) std::printf(", outline error %.2e mm", worst(visOut, outlineError));
        std::printf("\n");
    });
}

// Largest distance of 20 points of every edge of probe from the shape exact (both in the projector's plane): how far an outline
// strays from the exact one where no closed formula exists.
double strays(const TopoDS_Shape& probe, const TopoDS_Shape& exact) {
    double w = 0;
    for (TopExp_Explorer e(probe, TopAbs_EDGE); e.More(); e.Next()) {
        BRepAdaptor_Curve c(TopoDS::Edge(e.Current()));
        for (int i = 0; i <= 20; ++i) {
            const gp_Pnt p = c.Value(c.FirstParameter() + (c.LastParameter() - c.FirstParameter()) * i / 20.0);
            BRepExtrema_DistShapeShape d(BRepBuilderAPI_MakeVertex(gp_Pnt(p.X(), p.Y(), 0)).Vertex(), exact);
            if (d.IsDone()) w = std::max(w, d.Value());
        }
    }
    return w;
}

// Largest distance of the points on from the shape edges (both in the projector's plane): how well edges cover a known outline.
double uncovered(const std::vector<gp_Pnt>& on, const TopoDS_Shape& edges) {
    double w = 0;
    for (const gp_Pnt& p : on) {
        BRepExtrema_DistShapeShape d(BRepBuilderAPI_MakeVertex(p).Vertex(), edges);
        if (d.IsDone()) w = std::max(w, d.Value());
    }
    return w;
}

TopoDS_Shape together(std::initializer_list<TopoDS_Shape> parts) {
    TopoDS_Compound all;
    BRep_Builder b;
    b.MakeCompound(all);
    for (const TopoDS_Shape& s : parts)
        if (!s.IsNull()) b.Add(all, s);
    return all;
}

// The visible edges of the exact hidden-line removal (outlines, sharp and smooth edges: the boundary of the shadow is among them)
// and of PolyAlgo at two mesh qualities, each with its time. Error: with points on the known outline (on, in the projector's plane),
// the largest distance of such a point from the edges found (how far the found edges miss the true outline); without, the largest
// distance of PolyAlgo's outline from the exact edges.
void compare(const char* what, const TopoDS_Shape& body, const gp_Ax2& view, const std::vector<gp_Pnt>& on) {
    TopoDS_Shape exact;
    guarded(what, [&] {
        Timer t;
        occ::handle<HLRBRep_Algo> algo = new HLRBRep_Algo();
        algo->Add(body);
        algo->Projector(HLRAlgo_Projector(view));
        algo->Update();
        algo->Hide();
        HLRBRep_HLRToShape out(algo);
        const TopoDS_Shape visOut = out.OutLineVCompound(), vis = out.VCompound(), smooth = out.Rg1LineVCompound();
        const double ms = t.ms();
        exact = together({visOut, vis, smooth});
        std::printf("  HLR  %-34s %8.2f ms  outline %d, sharp %d, smooth %d edges %s", what, ms, edges(visOut), edges(vis), edges(smooth), types(exact).c_str());
        if (!on.empty()) std::printf(", error %.2e mm", uncovered(on, exact));
        std::printf("\n");
    });
    for (const auto& [lin, ang] : {std::pair{0.05, 20.0}, std::pair{0.005, 5.0}}) {
        guarded(what, [&] {
            const TopoDS_Shape copy = BRepBuilderAPI_Copy(body).Shape();
            BRepTools::Clean(copy);
            Timer t;
            BRepMesh_IncrementalMesh mesh(copy, lin, false, ang * kPi / 180.0);
            const double msMesh = t.ms();
            occ::handle<HLRBRep_PolyAlgo> algo = new HLRBRep_PolyAlgo(copy);
            algo->Projector(HLRAlgo_Projector(view));
            algo->Update();
            HLRBRep_PolyHLRToShape out;
            out.Update(algo);
            const TopoDS_Shape visOut = out.OutLineVCompound(), vis = out.VCompound();
            const double ms = t.ms();
            const double err = !on.empty() ? uncovered(on, together({visOut, vis})) : (exact.IsNull() ? -1.0 : strays(visOut, exact));
            std::printf("  POLY %-34s %8.2f ms (mesh %.2f, %.3f mm / %.0f deg)  outline %d, sharp %d edges, error %.2e mm\n", what, ms, msMesh, lin, ang,
                        edges(visOut), edges(vis), err);
        });
    }
}

// Points on a rounded rectangle centred on the origin (half sizes hx, hy, corner radius r), 40 per side and per corner.
std::vector<gp_Pnt> roundedRectangle(double hx, double hy, double r) {
    std::vector<gp_Pnt> out;
    for (int i = 0; i <= 40; ++i) {
        const double s = -1.0 + 2.0 * i / 40.0;
        for (const double sign : {-1.0, 1.0}) {
            out.emplace_back(s * (hx - r), sign * hy, 0);
            out.emplace_back(sign * hx, s * (hy - r), 0);
        }
        const double a = 0.5 * kPi * i / 40.0;
        for (const double sx : {-1.0, 1.0})
            for (const double sy : {-1.0, 1.0}) out.emplace_back(sx * (hx - r + r * std::cos(a)), sy * (hy - r + r * std::sin(a)), 0);
    }
    return out;
}

void section(const char* what, const TopoDS_Shape& body, const gp_Pln& pl) {
    guarded(what, [&] {
        Timer t;
        BRepAlgoAPI_Section sec(body, pl, true);
        const double ms = t.ms();
        std::printf("  SEC  %-30s %8.1f ms  %d edges\n", what, ms, edges(sec.Shape()));
    });
}

} // namespace

int main() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::printf("Spike 4o: project body (HLR exact, PolyAlgo on the mesh), section with the sketch plane\n");
    // Sketch plane x = 50, normal -X looking at the body: the projector looks along -X, its x axis is +Y, y axis +Z.
    const gp_Ax2 side(gp_Pnt(50, 0, 0), gp_Dir(1, 0, 0), gp_Dir(0, 1, 0));
    const TopoDS_Shape cyl = BRepPrimAPI_MakeCylinder(10, 30).Shape();
    hlr("cylinder r10 h30, side-on", cyl, side, [](const gp_Pnt& p) { return std::abs(p.X()) - 10; });
    const TopoDS_Shape sph = BRepPrimAPI_MakeSphere(10).Shape();
    hlr("sphere r10", sph, side, [](const gp_Pnt& p) { return std::sqrt(p.X() * p.X() + p.Y() * p.Y()) - 10; });
    const TopoDS_Shape tor = BRepPrimAPI_MakeTorus(20, 5).Shape();
    hlr("torus 20/5, side-on", tor, side, nullptr);
    // a plate 100x60x10 with 40 through holes r2 and every edge of the plate's outline filleted r2
    TopoDS_Shape plate = BRepPrimAPI_MakeBox(gp_Pnt(-50, -30, 0), 100, 60, 10).Shape();
    {
        BRepFilletAPI_MakeFillet f(plate);
        for (TopExp_Explorer e(plate, TopAbs_EDGE); e.More(); e.Next()) f.Add(2, TopoDS::Edge(e.Current()));
        plate = f.Shape();
        for (int i = 0; i < 8; ++i)
            for (int j = 0; j < 5; ++j)
                plate = BRepAlgoAPI_Cut(plate, BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(-42 + 12 * i, -20 + 10 * j, -1), gp_Dir(0, 0, 1)), 2, 12).Shape()).Shape();
    }
    std::printf("  plate: %s\n", facts(plate).c_str());
    const gp_Ax2 top(gp_Pnt(0, 0, 50), gp_Dir(0, 0, 1), gp_Dir(1, 0, 0));
    hlr("plate, 40 holes, top view", plate, top, nullptr);
    hlr("plate, 40 holes, side view", plate, side, nullptr);
    const gp_Ax2 iso(gp_Pnt(0, 0, 0), gp_Dir(1, 1, 1), gp_Dir(1, -1, 0));
    hlr("plate, 40 holes, oblique", plate, iso, nullptr);
    section("plate at z = 5", plate, gp_Pln(gp_Pnt(0, 0, 5), gp_Dir(0, 0, 1)));
    section("cylinder at x = 0", cyl, gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0)));
    // Roadmap 2.4: a box 40 x 30 x 20 with every edge filleted r 5 (bottom at z = 0, centred on the z axis), and a cylinder r 10,
    // length 40, lying along x (axis at z = 10). The top view of the box is the rounded rectangle 40 x 30 with corner radius 5, of
    // the cylinder the rectangle 40 x 20.
    std::printf("Roadmap 2.4: filleted box and lying cylinder\n");
    TopoDS_Shape box = BRepPrimAPI_MakeBox(gp_Pnt(-20, -15, 0), 40, 30, 20).Shape();
    {
        BRepFilletAPI_MakeFillet f(box);
        for (TopExp_Explorer e(box, TopAbs_EDGE); e.More(); e.Next()) f.Add(5, TopoDS::Edge(e.Current()));
        box = f.Shape();
    }
    std::printf("  filleted box: %s\n", facts(box).c_str());
    compare("filleted box, top view", box, top, roundedRectangle(20, 15, 5));
    compare("filleted box, oblique (1,1,1)", box, iso, {});
    const TopoDS_Shape lying = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(-20, 0, 10), gp_Dir(1, 0, 0)), 10, 40).Shape();
    compare("cylinder lying along x, top view", lying, top, roundedRectangle(20, 10, 0));
    compare("cylinder lying along x, oblique", lying, iso, {});
    return 0;
}
