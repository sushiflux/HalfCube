// Loft spike: loft (Erhebung). ThruSections between sections of different edge counts and to a point; a loft along a centre
// line (MakePipeShell with several sections); and rails (Führungsschienen), for which OCCT has no direct switch in
// ThruSections:
//   R1  MakePipeShell, spine = straight centre line, SetMode(rail, false, BRepFill_ContactOnBorder): the section is scaled
//       so that it touches the rail (one rail)
//   R2  our own: N intermediate sections, each the start section scaled about the centre line so that its corner lies on
//       the rail at that height, then a smooth ThruSections through all of them
// The measure for rails: the largest distance from points of the rail to the result's faces (0 = the body follows it).
#include "common.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepOffsetAPI_MakePipeShell.hxx>
#include <BRepOffsetAPI_ThruSections.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <GC_MakeArcOfCircle.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <Geom_BSplineCurve.hxx>
#include <NCollection_HArray1.hxx>
#include <gp_Trsf.hxx>

using namespace b4;

namespace {

TopoDS_Wire moved(const TopoDS_Wire& w, const gp_Trsf& t) { return TopoDS::Wire(BRepBuilderAPI_Transform(w, t, true).Shape()); }

void reportLoft(const char* what, BRepOffsetAPI_ThruSections& l, double ms, const std::vector<TopoDS_Wire>& sections) {
    if (!l.IsDone()) {
        std::printf("  %-44s not done (%.2f ms)\n", what, ms);
        return;
    }
    std::vector<TopoDS_Shape> reached{l.FirstShape(), l.LastShape()};
    for (const auto& w : sections)
        for (TopExp_Explorer e(w, TopAbs_EDGE); e.More(); e.Next()) addList(reached, l.Generated(e.Current()));
    std::printf("  %-44s %.2f ms  %s  %s\n", what, ms, facts(l.Shape()).c_str(), coverage(l.Shape(), reached).c_str());
}

double railDeviation(const TopoDS_Shape& body, const TopoDS_Edge& rail) {
    BRepAdaptor_Curve c(rail);
    double worst = 0;
    for (int i = 0; i <= 20; ++i) {
        const double u = c.FirstParameter() + (c.LastParameter() - c.FirstParameter()) * i / 20.0;
        BRepExtrema_DistShapeShape d(BRepBuilderAPI_MakeVertex(c.Value(u)).Vertex(), body);
        // The distance to the solid is 0 inside it; the rail lies on the boundary, so measure to the faces.
        double best = 1e9;
        for (TopExp_Explorer e(body, TopAbs_FACE); e.More(); e.Next()) {
            BRepExtrema_DistShapeShape df(BRepBuilderAPI_MakeVertex(c.Value(u)).Vertex(), e.Current());
            if (df.IsDone()) best = std::min(best, df.Value());
        }
        worst = std::max(worst, best);
    }
    return worst;
}

} // namespace

int main() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::printf("Loft spike: loft\n");
    // a) square 40 at z=0 -> circle r20 at z=40, smooth and ruled
    for (bool ruled : {false, true}) {
        guarded("square->circle", [&] {
            Timer t;
            const TopoDS_Wire a = rectWire(40, 40, 0), b = circleWire(20, 40);
            BRepOffsetAPI_ThruSections l(true, ruled);
            l.CheckCompatibility(true);
            l.AddWire(a);
            l.AddWire(b);
            l.Build();
            reportLoft(ruled ? "square 40 -> circle r20, ruled" : "square 40 -> circle r20, smooth", l, t.ms(), {a, b});
        });
    }
    // b) three sections square -> circle -> square
    guarded("3 sections", [&] {
        Timer t;
        const TopoDS_Wire a = rectWire(40, 40, 0), b = circleWire(15, 30), c = rectWire(30, 30, 60);
        BRepOffsetAPI_ThruSections l(true, false);
        l.AddWire(a);
        l.AddWire(b);
        l.AddWire(c);
        l.Build();
        reportLoft("square 40 -> circle r15 -> square 30", l, t.ms(), {a, b, c});
    });
    // c) square -> point
    guarded("to point", [&] {
        Timer t;
        const TopoDS_Wire a = rectWire(40, 40, 0);
        BRepOffsetAPI_ThruSections l(true, false);
        l.AddWire(a);
        l.AddVertex(BRepBuilderAPI_MakeVertex(gp_Pnt(0, 0, 30)));
        l.Build();
        reportLoft("square 40 -> point (z 30)", l, t.ms(), {a});
        // expected pyramid volume 40*40*30/3 = 16000
        if (l.IsDone()) std::printf("    pyramid expected 16000, rel.dev %.2e\n", (volume(l.Shape()) - 16000) / 16000);
    });
    // c2) sections with an unequal number of edges: hexagon -> square (a patent rule warns about automatic semantic matching)
    guarded("hex->square", [&] {
        Timer t;
        std::vector<gp_Pnt> hex;
        for (int i = 0; i < 6; ++i) hex.emplace_back(20 * std::cos(i * kPi / 3), 20 * std::sin(i * kPi / 3), 0);
        const TopoDS_Wire a = polygon(hex), b = rectWire(20, 20, 30);
        BRepOffsetAPI_ThruSections l(true, false);
        l.CheckCompatibility(true);
        l.AddWire(a);
        l.AddWire(b);
        l.Build();
        reportLoft("hexagon r20 -> square 20 (6 vs 4 edges)", l, t.ms(), {a, b});
    });
    // d) centre line: quarter arc of radius 60 in the XZ plane from (0,0,0) up to (60,0,60), square at the start, circle at the end
    guarded("centreline", [&] {
        Timer t;
        TopoDS_Edge arc = BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(gp_Pnt(0, 0, 0), gp_Pnt(60 - 60 * std::cos(kPi / 4), 0, 60 * std::sin(kPi / 4)), gp_Pnt(60, 0, 60)).Value());
        TopoDS_Wire spine = BRepBuilderAPI_MakeWire(arc).Wire();
        const TopoDS_Wire a = rectWire(20, 20, 0);
        gp_Trsf end;
        end.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0)), kPi / 2);
        gp_Trsf mv;
        mv.SetTranslation(gp_Vec(60, 0, 60));
        const TopoDS_Wire b = moved(moved(circleWire(8, 0), end), mv);
        BRepOffsetAPI_MakePipeShell p(spine);
        p.SetMode(false);
        p.Add(a);
        p.Add(b);
        p.Build();
        const double ms = t.ms();
        if (!p.IsDone()) {
            std::printf("  %-44s not done (%.2f ms), status %d\n", "centre line arc, square 20 -> circle r8", ms, static_cast<int>(p.GetStatus()));
            return;
        }
        p.MakeSolid();
        std::vector<TopoDS_Shape> reached{p.FirstShape(), p.LastShape()};
        for (TopExp_Explorer e(a, TopAbs_EDGE); e.More(); e.Next()) addList(reached, p.Generated(e.Current()));
        std::printf("  %-44s %.2f ms  %s  %s\n", "centre line arc, square 20 -> circle r8", ms, facts(p.Shape()).c_str(), coverage(p.Shape(), reached).c_str());
    });
    // e) rail: square 40 at z=0 to square 20 at z=60, rail from corner (20,20,0) bulging out to (30,30,30) and in to (10,10,60)
    occ::handle<NCollection_HArray1<gp_Pnt>> rp = new NCollection_HArray1<gp_Pnt>(1, 3);
    rp->SetValue(1, gp_Pnt(20, 20, 0));
    rp->SetValue(2, gp_Pnt(30, 30, 30));
    rp->SetValue(3, gp_Pnt(10, 10, 60));
    GeomAPI_Interpolate ip(rp, false, 1e-7);
    ip.Perform();
    const TopoDS_Edge rail = BRepBuilderAPI_MakeEdge(ip.Curve());
    const TopoDS_Wire railWire = BRepBuilderAPI_MakeWire(rail).Wire();
    for (int mode = 0; mode < 3; ++mode) for (bool curv : {false, true}) guarded("R1", [&] {
        const BRepFill_TypeOfContact contact = mode == 0 ? BRepFill_NoContact : mode == 1 ? BRepFill_Contact : BRepFill_ContactOnBorder;
        std::printf("  R1 mode contact=%d curvilinear=%d\n", mode, curv ? 1 : 0);
        Timer t;
        TopoDS_Wire spine = BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(gp_Pnt(0, 0, 0), gp_Pnt(0, 0, 60))).Wire();
        BRepOffsetAPI_MakePipeShell p(spine);
        p.SetMode(railWire, curv, contact);
        p.Add(rectWire(40, 40, 0));
        p.Add(rectWire(20, 20, 60));
        p.Build();
        const double ms = t.ms();
        if (!p.IsDone()) {
            std::printf("  %-44s not done (%.2f ms), status %d\n", "R1 rail via auxiliary spine", ms, static_cast<int>(p.GetStatus()));
            return;
        }
        p.MakeSolid();
        std::printf("  %-44s %.2f ms  %s  rail deviation %.4f mm\n", "R1 rail via auxiliary spine", ms, facts(p.Shape()).c_str(), railDeviation(p.Shape(), rail));
    });
    for (int n : {5, 11, 21}) {
        guarded("R2", [&] {
            Timer t;
            BRepAdaptor_Curve c(rail);
            BRepOffsetAPI_ThruSections l(true, false);
            std::vector<TopoDS_Wire> secs;
            for (int i = 0; i < n; ++i) {
                // the rail point at height z (rail is monotonic in z here; parameter search by bisection)
                const double z = 60.0 * i / (n - 1);
                double lo = c.FirstParameter(), hi = c.LastParameter();
                for (int k = 0; k < 60; ++k) {
                    const double mid = (lo + hi) / 2;
                    (c.Value(mid).Z() < z ? lo : hi) = mid;
                }
                const gp_Pnt q = c.Value((lo + hi) / 2);
                // The start square has its corner at (20,20); the end square was 20 wide: scale so the corner is on the rail.
                const double half = std::max(std::abs(q.X()), std::abs(q.Y()));
                secs.push_back(rectWire(2 * half, 2 * half, z));
                l.AddWire(secs.back());
            }
            l.Build();
            char what[64];
            std::snprintf(what, sizeof what, "R2 own sections from the rail, n=%d", n);
            const double ms = t.ms();
            reportLoft(what, l, ms, secs);
            if (l.IsDone()) std::printf("    rail deviation %.4f mm\n", railDeviation(l.Shape(), rail));
        });
    }
    return 0;
}
