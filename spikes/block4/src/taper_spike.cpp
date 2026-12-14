// Taper spike: extrusion with a taper angle. Three ways, each judged with the engine's own result check and against an expected
// volume from Simpson's rule over three offset cross sections (exact when the cross-section area is quadratic in the height,
// which it is for polygons, circles and arcs offset with sharp corners):
//   DP  LocOpe_DPrism(face, height, angle)                       (TKFeat)
//   DR  BRepPrimAPI_MakePrism, then BRepOffsetAPI_DraftAngle on every side face, neutral plane = sketch plane
//   LO  BRepOffsetAPI_ThruSections, ruled, between the profile and its offset at the top (no holes possible)
#include "common.hpp"

#include <BRepOffsetAPI_DraftAngle.hxx>
#include <BRepOffsetAPI_MakeOffset.hxx>
#include <BRepOffsetAPI_ThruSections.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepTools_WireExplorer.hxx>
#include <BRep_Builder.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <Geom_BSplineCurve.hxx>
#include <LocOpe_DPrism.hxx>
#include <NCollection_HArray1.hxx>
#include <gp_Pln.hxx>
#include <gp_Trsf.hxx>
#include <BRepBuilderAPI_Transform.hxx>

using namespace b4;

namespace {

// The profile face offset inwards by d (negative d: outwards), sharp corners, then moved up by z; null on failure.
TopoDS_Shape offsetFace(const TopoDS_Face& f, double d, double z) {
    if (std::abs(d) < 1e-12) {
        gp_Trsf t;
        t.SetTranslation(gp_Vec(0, 0, z));
        return BRepBuilderAPI_Transform(f, t, true).Shape();
    }
    BRepOffsetAPI_MakeOffset off(f, GeomAbs_Intersection);
    off.Perform(-d);
    if (!off.IsDone()) return {};
    // MakeOffset gives wires; rebuild a face with the outer one first (largest bounding box) and the others as holes.
    std::vector<TopoDS_Wire> wires;
    for (TopExp_Explorer e(off.Shape(), TopAbs_WIRE); e.More(); e.Next()) wires.push_back(TopoDS::Wire(e.Current()));
    if (wires.empty()) return {};
    double best = -1;
    size_t outer = 0;
    for (size_t i = 0; i < wires.size(); ++i) {
        const double a = std::abs(area(BRepBuilderAPI_MakeFace(wires[i], true).Face()));
        if (a > best) best = a, outer = i;
    }
    BRepBuilderAPI_MakeFace mf(wires[outer], true);
    for (size_t i = 0; i < wires.size(); ++i)
        if (i != outer) {
            TopoDS_Wire w = wires[i];
            // A hole must run against the outer loop; try as given, flip when the area grows.
            mf.Add(w);
        }
    TopoDS_Face res = mf.Face();
    const double a1 = area(res);
    if (wires.size() > 1 && a1 > best + 1e-9) {
        BRepBuilderAPI_MakeFace mf2(wires[outer], true);
        for (size_t i = 0; i < wires.size(); ++i)
            if (i != outer) mf2.Add(TopoDS::Wire(wires[i].Reversed()));
        res = mf2.Face();
    }
    gp_Trsf t;
    t.SetTranslation(gp_Vec(0, 0, z));
    return BRepBuilderAPI_Transform(res, t, true).Shape();
}

double expectedVolume(const TopoDS_Face& f, double h, double angleDeg) {
    const double t = std::tan(angleDeg * kPi / 180.0);
    const TopoDS_Shape a0 = offsetFace(f, 0, 0), am = offsetFace(f, h / 2 * t, 0), a1 = offsetFace(f, h * t, 0);
    if (a0.IsNull() || am.IsNull() || a1.IsNull()) return -1;
    return h / 6.0 * (std::abs(area(a0)) + 4 * std::abs(area(am)) + std::abs(area(a1)));
}

void report(const char* method, const TopoDS_Shape& s, double ms, double expect, const std::string& cov) {
    if (s.IsNull()) {
        std::printf("    %-3s no result (%.2f ms)\n", method, ms);
        return;
    }
    const double v = volume(s);
    std::printf("    %-3s %.2f ms  %s  rel.dev=%.2e  %s\n", method, ms, facts(s).c_str(), expect > 0 ? (v - expect) / expect : -1.0, cov.c_str());
}

void run(const char* name, const TopoDS_Face& f, double h, double angleDeg) {
    std::printf("  %s, height %.0f, angle %+.0f deg: base area %.4f, expected (Simpson) %.6f\n", name, h, angleDeg, area(f),
                expectedVolume(f, h, angleDeg));
    const double expect = expectedVolume(f, h, angleDeg);
    // DP: try the angle with both signs once to learn the convention; report the one that shrinks for a positive angle.
    guarded("DP", [&] {
        Timer t;
        LocOpe_DPrism dp(f, h, angleDeg * kPi / 180.0);
        const double ms = t.ms();
        if (!dp.IsDone()) {
            std::printf("    DP  not done (%.2f ms)\n", ms);
            return;
        }
        std::vector<TopoDS_Shape> reached{dp.FirstShape(), dp.LastShape()};
        for (TopExp_Explorer e(f, TopAbs_EDGE); e.More(); e.Next()) addList(reached, dp.Shapes(e.Current()));
        report("DP", dp.Shape(), ms, expect, coverage(dp.Shape(), reached));
    });
    guarded("DR", [&] {
        Timer t;
        BRepPrimAPI_MakePrism prism(f, gp_Vec(0, 0, h), false, true);
        BRepOffsetAPI_DraftAngle draft(prism.Shape());
        const gp_Pln neutral(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1));
        int added = 0, refused = 0;
        std::vector<TopoDS_Shape> sides;
        for (TopExp_Explorer e(f, TopAbs_EDGE); e.More(); e.Next()) addList(sides, prism.Generated(e.Current()));
        for (const auto& side : sides) {
            draft.Add(TopoDS::Face(side), gp_Dir(0, 0, 1), angleDeg * kPi / 180.0, neutral);
            if (draft.AddDone()) ++added;
            else {
                ++refused;
                draft.Remove(TopoDS::Face(draft.ProblematicShape()));
            }
        }
        draft.Build();
        const double ms = t.ms();
        if (!draft.IsDone()) {
            std::printf("    DR  not done (%.2f ms), side faces added %d, refused %d\n", ms, added, refused);
            return;
        }
        std::vector<TopoDS_Shape> reached;
        int listed = 0;
        for (const auto& side : sides) {
            listed += draft.Modified(side).Extent();
            reached.push_back(draft.ModifiedShape(side));
        }
        reached.push_back(draft.ModifiedShape(prism.FirstShape()));
        reached.push_back(draft.ModifiedShape(prism.LastShape()));
        std::printf("    DR  Modified() lists %d shapes for %zu side faces; ModifiedShape() used\n", listed, sides.size());
        char extra[64];
        std::snprintf(extra, sizeof extra, "  (sides drafted %d, refused %d)", added, refused);
        report("DR", draft.Shape(), ms, expect, coverage(draft.Shape(), reached) + extra);
    });
    guarded("LO", [&] {
        int wires = 0;
        for (TopExp_Explorer e(f, TopAbs_WIRE); e.More(); e.Next()) ++wires;
        if (wires != 1) {
            std::printf("    LO  skipped (profile with holes: ThruSections takes one wire per section)\n");
            return;
        }
        Timer t;
        const TopoDS_Shape top = offsetFace(f, h * std::tan(angleDeg * kPi / 180.0), h);
        if (top.IsNull()) {
            std::printf("    LO  offset of the profile failed\n");
            return;
        }
        BRepOffsetAPI_ThruSections loft(true, true);
        TopoDS_Wire w0;
        for (TopExp_Explorer e(f, TopAbs_WIRE); e.More(); e.Next()) w0 = TopoDS::Wire(e.Current());
        TopoDS_Wire w1;
        for (TopExp_Explorer e(top, TopAbs_WIRE); e.More(); e.Next()) w1 = TopoDS::Wire(e.Current());
        loft.AddWire(w0);
        loft.AddWire(w1);
        loft.Build();
        const double ms = t.ms();
        if (!loft.IsDone()) {
            std::printf("    LO  not done (%.2f ms)\n", ms);
            return;
        }
        std::vector<TopoDS_Shape> reached{loft.FirstShape(), loft.LastShape()};
        for (TopExp_Explorer e(w0, TopAbs_EDGE); e.More(); e.Next()) addList(reached, loft.Generated(e.Current()));
        report("LO", loft.Shape(), ms, expect, coverage(loft.Shape(), reached));
    });
}

TopoDS_Face splineFace() {
    const gp_Pnt pts[] = {gp_Pnt(20, 0, 0), gp_Pnt(10, 12, 0), gp_Pnt(-8, 14, 0), gp_Pnt(-20, 2, 0), gp_Pnt(-10, -12, 0), gp_Pnt(8, -10, 0)};
    occ::handle<NCollection_HArray1<gp_Pnt>> arr = new NCollection_HArray1<gp_Pnt>(1, 6);
    for (int i = 0; i < 6; ++i) arr->SetValue(i + 1, pts[i]);
    GeomAPI_Interpolate ip(arr, true, 1e-7);
    ip.Perform();
    TopoDS_Edge e = BRepBuilderAPI_MakeEdge(ip.Curve());
    return face(BRepBuilderAPI_MakeWire(e).Wire());
}

// LO for a profile with holes: a ruled loft of the outer loop (shrinking) minus a ruled loft of each hole (growing).
void loWithHoles(const char* name, const TopoDS_Wire& outer, const std::vector<TopoDS_Wire>& holes, double h, double angleDeg) {
    guarded("LOH", [&] {
        const double d = h * std::tan(angleDeg * kPi / 180.0);
        const TopoDS_Face full = face(outer, holes);
        const double expect = expectedVolume(full, h, angleDeg);
        Timer t;
        const auto loftOf = [&](const TopoDS_Wire& w, double off) -> TopoDS_Shape {
            const TopoDS_Shape top = offsetFace(face(w), off, h);
            if (top.IsNull()) return {};
            TopoDS_Wire w1;
            for (TopExp_Explorer e(top, TopAbs_WIRE); e.More(); e.Next()) w1 = TopoDS::Wire(e.Current());
            BRepOffsetAPI_ThruSections l(true, true);
            l.AddWire(w);
            l.AddWire(w1);
            l.Build();
            return l.IsDone() ? l.Shape() : TopoDS_Shape();
        };
        TopoDS_Shape s = loftOf(outer, d);
        for (const auto& hw : holes) {
            const TopoDS_Shape hl = loftOf(hw, -d);
            if (s.IsNull() || hl.IsNull()) {
                s.Nullify();
                break;
            }
            s = BRepAlgoAPI_Cut(s, hl).Shape();
        }
        const double ms = t.ms();
        std::printf("  %s, LO outer minus hole lofts, angle %+.0f:\n", name, angleDeg);
        report("LOH", s, ms, expect, "");
    });
}

} // namespace

int main() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::printf("Taper spike: extrusion with taper (DP LocOpe_DPrism, DR prism + DraftAngle, LO ruled ThruSections)\n");
    struct Case {
        const char* name;
        TopoDS_Face f;
    };
    const std::vector<Case> cases = {
        {"rectangle 40x20", face(rectWire(40, 20))},
        {"circle r10", face(circleWire(10))},
        {"rectangle 40x30 with hole r5", face(rectWire(40, 30), {circleWire(5)})},
        {"slot L30 r8", face(slotWire(30, 8))},
        {"L shape 40x40 leg 15", face(polygon({gp_Pnt(0, 0, 0), gp_Pnt(40, 0, 0), gp_Pnt(40, 15, 0), gp_Pnt(15, 15, 0), gp_Pnt(15, 40, 0), gp_Pnt(0, 40, 0)}))},
        {"closed spline", splineFace()},
    };
    for (const auto& c : cases)
        for (double a : {5.0, 20.0, -5.0}) run(c.name, c.f, 10.0, a);
    std::printf("  -- taper that closes the profile (inset 7.3 mm > half width 5 mm):\n");
    run("square 10x10", face(rectWire(10, 10)), 20.0, 20.0);
    std::printf("  -- 20 holes, angle 3 deg (time):\n");
    {
        std::vector<TopoDS_Wire> holes;
        for (int i = 0; i < 5; ++i)
            for (int j = 0; j < 4; ++j) holes.push_back(circleWire(2, 0, -40 + 20 * i, -15 + 10 * j));
        run("plate 100x50 with 20 holes", face(rectWire(100, 50), holes), 10.0, 3.0);
    }
    std::printf("  -- holes and free-form loops through LO (loft per loop, holes cut):\n");
    for (double a : {5.0, 20.0, -5.0}) loWithHoles("rectangle 40x30 with hole r5", rectWire(40, 30), {circleWire(5)}, 10.0, a);
    {
        TopoDS_Wire sw;
        for (TopExp_Explorer e(splineFace(), TopAbs_WIRE); e.More(); e.Next()) sw = TopoDS::Wire(e.Current());
        for (double a : {5.0, 10.0}) loWithHoles("closed spline with hole r4", sw, {circleWire(4)}, 10.0, a);
    }
    return 0;
}
