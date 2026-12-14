// Split spike: split body, split face, silhouette split, all with BRepAlgoAPI_Splitter.
//   Split body: the body as argument, a tool surface (an extended plane, a body face, an extruded sketch curve) as tool; several solids
//   come out and need a fixed order that survives a change before the step.
//   Split face: only the chosen faces are split, the solid stays one: the tools are edges that lie on those faces (the section of the face
//   with a plane, a curve projected onto the face), so no other face meets them.
//   Silhouette split: the edges where the face's normal is perpendicular to the direction. For planes, cylinders, cones and spheres the
//   silhouette is the section with one plane (exact, the plane meets the face transversally); for other faces it is traced with
//   Contap_Contour (TKHLR) and put on the face as an edge through its (u, v) points.
#include "common.hpp"

#include <BRepAlgoAPI_Section.hxx>
#include <BRepAlgoAPI_Splitter.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepLib.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepProj_Projection.hxx>
#include <BRepTopAdaptor_TopolTool.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <Contap_Contour.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <GeomAPI_ProjectPointOnSurf.hxx>
#include <Geom2dAPI_PointsToBSpline.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom2d_BSplineCurve.hxx>
#include <BRep_Tool.hxx>
#include <BRepLProp_SLProps.hxx>
#include <NCollection_Array1.hxx>
#include <NCollection_HArray1.hxx>
#include <gp_Pln.hxx>

#include <algorithm>
#include <cstdlib>

using namespace b5;

namespace {

struct SplitOut {
    TopoDS_Shape shape;
    std::vector<TopoDS_Shape> solids;
};

SplitOut split(const TopoDS_Shape& arg, const std::vector<TopoDS_Shape>& tools, double& ms) {
    Timer t;
    BRepAlgoAPI_Splitter sp;
    NCollection_List<TopoDS_Shape> a, tl;
    a.Append(arg);
    for (const auto& x : tools) tl.Append(x);
    sp.SetArguments(a);
    sp.SetTools(tl);
    sp.SetNonDestructive(true);
    sp.Build();
    ms = t.ms();
    SplitOut o;
    if (!sp.IsDone() || sp.HasErrors()) return o;
    o.shape = sp.Shape();
    for (TopExp_Explorer e(o.shape, TopAbs_SOLID); e.More(); e.Next()) o.solids.push_back(e.Current());
    return o;
}

// The order rule for the pieces of a split body: by the signed distance of their centroid along the tool's normal (the side the normal
// points to last), ties by x, then y, then z. Printed as the volumes in that order.
std::string ordered(std::vector<TopoDS_Shape> solids, const gp_Dir& n) {
    std::stable_sort(solids.begin(), solids.end(), [&](const TopoDS_Shape& a, const TopoDS_Shape& b) {
        const gp_Pnt ca = centroid(a), cb = centroid(b);
        const double da = gp_Vec(ca.XYZ()).Dot(gp_Vec(n)), db = gp_Vec(cb.XYZ()).Dot(gp_Vec(n));
        if (std::abs(da - db) > 1e-6) return da < db;
        if (std::abs(ca.X() - cb.X()) > 1e-6) return ca.X() < cb.X();
        if (std::abs(ca.Y() - cb.Y()) > 1e-6) return ca.Y() < cb.Y();
        return ca.Z() < cb.Z();
    });
    std::string s;
    char buf[64];
    for (const auto& x : solids) {
        std::snprintf(buf, sizeof buf, "%s%.3f", s.empty() ? "" : ", ", volume(x));
        s += buf;
    }
    return s;
}

void splitBody(const char* label, const TopoDS_Shape& body, const std::vector<TopoDS_Shape>& tools, const gp_Dir& n) {
    std::printf("%s\n", label);
    guarded(label, [&] {
        double ms = 0;
        const SplitOut o = split(body, tools, ms);
        double sum = 0;
        bool allValid = true;
        for (const auto& s : o.solids) sum += volume(s), allValid = allValid && valid(s);
        std::printf("  %zu solid(s), all valid=%s, sum %.6f (body %.6f, rel %.2e), %.2f ms\n  order (along the tool normal, then x, y, z): %s\n",
                    o.solids.size(), allValid ? "yes" : "NO", sum, volume(body), rel(sum, volume(body)), ms, ordered(o.solids, n).c_str());
    });
}

TopoDS_Face bigPlane(const gp_Pln& p, double s = 500) { return BRepBuilderAPI_MakeFace(p, -s, s, -s, s).Face(); }

TopoDS_Shape extrudedLine(gp_Pnt a, gp_Pnt b, double z0, double z1) {
    a.SetZ(z0);
    b.SetZ(z0);
    return BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeEdge(a, b).Edge(), gp_Vec(0, 0, z1 - z0)).Shape();
}

// The edges where a face meets a plane (the plane only meets this face: the tool for splitting just it).
std::vector<TopoDS_Shape> sectionEdges(const TopoDS_Face& f, const gp_Pln& p) {
    BRepAlgoAPI_Section sec(f, bigPlane(p), false);
    sec.ComputePCurveOn1(true);
    sec.Approximation(true);
    sec.Build();
    std::vector<TopoDS_Shape> out;
    for (TopExp_Explorer e(sec.Shape(), TopAbs_EDGE); e.More(); e.Next()) out.push_back(e.Current());
    return out;
}

void splitFaces(const char* label, const TopoDS_Shape& body, const TopoDS_Face& target, const std::vector<TopoDS_Shape>& edges) {
    std::printf("%s\n", label);
    guarded(label, [&] {
        double ms = 0;
        BRepAlgoAPI_Splitter sp;
        NCollection_List<TopoDS_Shape> a, tl;
        a.Append(body);
        for (const auto& x : edges) tl.Append(x);
        sp.SetArguments(a);
        sp.SetTools(tl);
        sp.SetNonDestructive(true);
        Timer t;
        sp.Build();
        ms = t.ms();
        TopoDS_Shape solid;
        int solids = 0;
        for (TopExp_Explorer e(sp.Shape(), TopAbs_SOLID); e.More(); e.Next()) ++solids, solid = e.Current();
        const int pieces = sp.Modified(target).Extent();
        int otherChanged = 0;
        for (TopExp_Explorer e(body, TopAbs_FACE); e.More(); e.Next())
            if (!e.Current().IsSame(target) && !sp.Modified(e.Current()).IsEmpty()) ++otherChanged;
        std::printf("  tool edges %zu; %d solid(s), faces %d -> %d, the chosen face became %d piece(s), other faces changed %d; %s; volume rel %.2e; %.2f ms\n",
                    edges.size(), solids, count(body, TopAbs_FACE), count(solid, TopAbs_FACE), pieces, otherChanged, facts(solid).c_str(),
                    rel(volume(solid), volume(body)), ms);
    });
}

double maxNormalDot(const TopoDS_Face& f, const std::vector<gp_Pnt2d>& uv, const gp_Dir& d) {
    BRepAdaptor_Surface s(f);
    double worst = 0;
    for (const auto& p : uv) {
        BRepLProp_SLProps pr(s, p.X(), p.Y(), 1, 1e-9);
        if (pr.IsNormalDefined()) worst = std::max(worst, std::abs(pr.Normal().Dot(d)));
    }
    return worst;
}

// The silhouette of a face for direction d traced with Contap_Contour: each line as (u, v) points on the face, then an edge through them.
std::vector<TopoDS_Shape> contapEdges(const TopoDS_Face& f, const gp_Dir& d, std::string& report) {
    std::vector<TopoDS_Shape> edges;
    occ::handle<BRepAdaptor_Surface> surf = new BRepAdaptor_Surface(f);
    occ::handle<BRepTopAdaptor_TopolTool> dom = new BRepTopAdaptor_TopolTool(surf);
    Contap_Contour cc;
    Timer t;
    cc.Perform(surf, dom, gp_Vec(d));
    char buf[256];
    std::snprintf(buf, sizeof buf, "contap done=%s lines=%d (%.2f ms)", cc.IsDone() ? "yes" : "NO", cc.IsDone() ? cc.NbLines() : 0, t.ms());
    report = buf;
    if (!cc.IsDone()) return edges;
    occ::handle<Geom_Surface> gs = BRep_Tool::Surface(f);
    for (int i = 1; i <= cc.NbLines(); ++i) {
        const Contap_Line& L = cc.Line(i);
        std::vector<gp_Pnt2d> uv;
        if (L.TypeContour() == Contap_Walking) {
            for (int k = 1; k <= L.NbPnts(); ++k) {
                const gp_Pnt p = L.Point(k).Value();
                GeomAPI_ProjectPointOnSurf pr(p, gs);
                double u, v;
                pr.LowerDistanceParameters(u, v);
                uv.emplace_back(u, v);
            }
        }
        std::snprintf(buf, sizeof buf, "; line %d type %d points %zu", i, static_cast<int>(L.TypeContour()), uv.size());
        report += buf;
        if (uv.size() < 2) continue;
        std::snprintf(buf, sizeof buf, " max|n.d| %.1e", maxNormalDot(f, uv, d));
        report += buf;
        NCollection_Array1<gp_Pnt2d> arr(1, static_cast<int>(uv.size()));
        for (size_t k = 0; k < uv.size(); ++k) arr(static_cast<int>(k) + 1) = uv[k];
        Geom2dAPI_PointsToBSpline fit(arr, 3, 8, GeomAbs_C2, 1e-7);
        if (!fit.IsDone()) continue;
        TopoDS_Edge e = BRepBuilderAPI_MakeEdge(fit.Curve(), gs).Edge();
        BRepLib::BuildCurves3d(e);
        edges.push_back(e);
    }
    return edges;
}

} // namespace

int main() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::printf("Split spike: split body, split face, silhouette split (OCCT BRepAlgoAPI_Splitter)\n\n");
    const TopoDS_Shape B = box(0, 0, 0, 60, 40, 10);
    const gp_Dir X(1, 0, 0);
    splitBody("SB1 box 60x40x10 split by the plane x=25 (extended)", B, {bigPlane(gp_Pln(gp_Pnt(25, 0, 0), X))}, X);
    {
        const TopoDS_Shape moved = box(5, 0, 0, 65, 40, 10);
        splitBody("SB1b the same after a change before: box moved +5 in x (order must stay: small piece first)", moved,
                  {bigPlane(gp_Pln(gp_Pnt(25, 0, 0), X))}, X);
    }
    splitBody("SB2 plane x=80 misses the body", B, {bigPlane(gp_Pln(gp_Pnt(80, 0, 0), X))}, X);
    {
        // A face of another body that does not reach across the box: a 20 x 20 square at x=25, y 0..20, z -5..15.
        const TopoDS_Face small = BRepBuilderAPI_MakeFace(gp_Pln(gp_Pnt(25, 0, 0), X), 0, 20, -5, 15).Face();
        splitBody("SB3 small tool face (does not reach across): not extended", B, {small}, X);
        splitBody("SB3b the same face extended to its whole plane", B, {bigPlane(gp_Pln(gp_Pnt(25, 0, 0), X))}, X);
    }
    {
        const TopoDS_Shape cyl = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(30, 20, -5), gp_Dir(0, 0, 1)), 10, 20).Shape();
        TopoDS_Shape side;
        for (TopExp_Explorer e(cyl, TopAbs_FACE); e.More(); e.Next())
            if (BRepAdaptor_Surface(TopoDS::Face(e.Current())).GetType() == GeomAbs_Cylinder) side = e.Current();
        splitBody("SB4 split by the side face of a cylinder r=10 (another body's face)", B, {side}, X);
    }
    splitBody("SB5 split by two extruded sketch lines x=10 and x=50 (three pieces)", B,
              {extrudedLine(gp_Pnt(10, -10, 0), gp_Pnt(10, 50, 0), -5, 15), extrudedLine(gp_Pnt(50, -10, 0), gp_Pnt(50, 50, 0), -5, 15)}, X);
    splitBody("SB5b the same with the lines at x=12 and x=50 (a change before: same order)", B,
              {extrudedLine(gp_Pnt(12, -10, 0), gp_Pnt(12, 50, 0), -5, 15), extrudedLine(gp_Pnt(50, -10, 0), gp_Pnt(50, 50, 0), -5, 15)}, X);
    {
        // A body that is two lumps already (F3: a cut left two pieces in one body), split by a plane across both.
        const TopoDS_Shape two = BRepAlgoAPI_Cut(B, box(28, -1, -1, 32, 41, 11)).Shape();
        splitBody("SB6 one body of two lumps (x 0..28 and 32..60) split by the plane y=20", two, {bigPlane(gp_Pln(gp_Pnt(0, 20, 0), gp_Dir(0, 1, 0)))},
                  gp_Dir(0, 1, 0));
    }
    // Time: plate with 20 holes split by 4 planes.
    {
        TopoDS_Shape P = box(0, 0, 0, 100, 60, 10);
        for (int i = 0; i < 5; ++i)
            for (int j = 0; j < 4; ++j) {
                gp_Ax2 ax(gp_Pnt(15 + i * 17.5, 12 + j * 12, -1), gp_Dir(0, 0, 1));
                P = BRepAlgoAPI_Cut(P, BRepPrimAPI_MakeCylinder(ax, 3, 12).Shape()).Shape();
            }
        std::vector<TopoDS_Shape> planes;
        for (double x : {20.0, 40.0, 60.0, 80.0}) planes.push_back(bigPlane(gp_Pln(gp_Pnt(x, 0, 0), X)));
        splitBody("SB7 plate with 20 holes split by 4 planes (time)", P, planes, X);
    }

    std::printf("\n--- split face ---\n");
    {
        const TopoDS_Face top = faceNear(B, gp_Pnt(30, 20, 10));
        const TopoDS_Edge circ = BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(30, 20, 10), gp_Dir(0, 0, 1)), 10)).Edge();
        splitFaces("SF1 top face split by a sketch circle r=10 lying on it", B, top, {circ});
        splitFaces("SF2 top face split by the plane x=30 (section edges of the top face only)", B, top, sectionEdges(top, gp_Pln(gp_Pnt(30, 0, 0), X)));
        const TopoDS_Shape C = BRepPrimAPI_MakeCylinder(20, 30).Shape();
        TopoDS_Face side;
        for (TopExp_Explorer e(C, TopAbs_FACE); e.More(); e.Next())
            if (BRepAdaptor_Surface(TopoDS::Face(e.Current())).GetType() == GeomAbs_Cylinder) side = TopoDS::Face(e.Current());
        splitFaces("SF3 cylinder side split by the plane z=15", C, side, sectionEdges(side, gp_Pln(gp_Pnt(0, 0, 15), gp_Dir(0, 0, 1))));
        // A sketch circle r=5 in the plane x=40 (centre y=0, z=15) projected along -x onto the cylinder side.
        const TopoDS_Wire w = BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(40, 0, 15), X), 5)).Edge()).Wire();
        Timer t;
        BRepProj_Projection proj(w, side, gp_Dir(-1, 0, 0));
        std::vector<TopoDS_Shape> on;
        // The projection meets the cylinder twice (front and back); keep the wire nearest to the sketch.
        TopoDS_Shape best;
        double bx = -1e9;
        for (; proj.More(); proj.Next()) {
            const double x = centroid(proj.Current()).X();
            if (x > bx) bx = x, best = proj.Current();
        }
        for (TopExp_Explorer e(best, TopAbs_EDGE); e.More(); e.Next()) on.push_back(e.Current());
        std::printf("  (projection of the circle onto the cylinder: %zu edge(s), %.2f ms)\n", on.size(), t.ms());
        splitFaces("SF4 cylinder side split by a sketch circle projected along -x", C, side, on);
    }

    std::printf("\n--- silhouette split ---\n");
    {
        // Cylinder lying along y, seen from +z: the silhouette is the section with the plane through the axis perpendicular to z.
        const TopoDS_Shape C = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0)), 20, 40).Shape();
        TopoDS_Face side;
        for (TopExp_Explorer e(C, TopAbs_FACE); e.More(); e.Next())
            if (BRepAdaptor_Surface(TopoDS::Face(e.Current())).GetType() == GeomAbs_Cylinder) side = TopoDS::Face(e.Current());
        splitFaces("SS1 lying cylinder, direction z, analytic (section with the plane z=0 through the axis)", C, side,
                   sectionEdges(side, gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1))));
        std::string rep;
        const auto ce = contapEdges(side, gp_Dir(0, 0, 1), rep);
        std::printf("  SS1c Contap on the same face: %s\n", rep.c_str());
        if (!ce.empty()) splitFaces("SS1c lying cylinder split by the Contap lines", C, side, ce);
        const TopoDS_Shape S = BRepPrimAPI_MakeSphere(20).Shape();
        TopoDS_Face sph;
        for (TopExp_Explorer e(S, TopAbs_FACE); e.More(); e.Next()) sph = TopoDS::Face(e.Current());
        splitFaces("SS2 sphere r=20, direction z, analytic (equator plane)", S, sph, sectionEdges(sph, gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1))));
        const auto se = contapEdges(sph, gp_Dir(0, 0, 1), rep);
        std::printf("  SS2c Contap on the sphere: %s\n", rep.c_str());
    }
    {
        // Free-form: an extruded closed spline (B-spline surface) seen from +x: silhouette lines where the profile's tangent is along x.
        auto pts = new NCollection_HArray1<gp_Pnt>(1, 6);
        const double xs[6] = {0, 30, 60, 50, 20, -5}, ys[6] = {0, -5, 5, 40, 45, 25};
        for (int i = 0; i < 6; ++i) pts->SetValue(i + 1, gp_Pnt(xs[i], ys[i], 0));
        GeomAPI_Interpolate ip(pts, true, 1e-7);
        ip.Perform();
        const TopoDS_Edge e = BRepBuilderAPI_MakeEdge(ip.Curve()).Edge();
        const TopoDS_Shape P = BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(BRepBuilderAPI_MakeWire(e).Wire()).Face(), gp_Vec(0, 0, 20)).Shape();
        TopoDS_Face side;
        for (TopExp_Explorer x(P, TopAbs_FACE); x.More(); x.Next())
            if (BRepAdaptor_Surface(TopoDS::Face(x.Current())).GetType() != GeomAbs_Plane) side = TopoDS::Face(x.Current());
        std::string rep;
        const auto ce = contapEdges(side, gp_Dir(1, 0, 0), rep);
        std::printf("SS3 extruded closed spline (surface type %d), direction x: %s\n", static_cast<int>(BRepAdaptor_Surface(side).GetType()), rep.c_str());
        if (!ce.empty()) splitFaces("SS3 split by the Contap lines", P, side, ce);
        // A doubly curved free-form face: the top of a loft between a flat and a domed section is hard to set up here; the sphere above
        // and this ruled spline face are what was measured.
    }
    return 0;
}
