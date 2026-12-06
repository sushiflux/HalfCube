// 7e Draft analysis and minimum radius from the analysis mesh (the mesh the engine already sends for zebra and curvature map: normals and
// principal curvatures at every node, computed from the surface), against the formula and against a dense sampling of the surface;
// 7f trimmed isocurves (Geom2dHatch_Hatcher on the face's own boundary); 7g ray casts for accessibility (and, as a by-product, wall
// thickness) with IntCurvesFace_ShapeIntersector.
#include "common.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_Copy.hxx>
#include <BRepLProp_SLProps.hxx>
#include <BRepLib_ToolTriangulatedShape.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepOffsetAPI_DraftAngle.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRepTools.hxx>
#include <Geom2dAdaptor_Curve.hxx>
#include <Geom2dHatch_Hatcher.hxx>
#include <Geom2dHatch_Intersector.hxx>
#include <Geom2d_Line.hxx>
#include <Geom2d_TrimmedCurve.hxx>
#include <HatchGen_Domain.hxx>
#include <IntCurvesFace_ShapeIntersector.hxx>
#include <Poly_Triangulation.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <gp_Lin.hxx>
#include <gp_Pln.hxx>

#include <limits>
#include <map>

using namespace b7;

namespace {

struct Node {
    gp_Pnt p;
    gp_Dir n;          // outward
    double k1 = 0, k2 = 0;  // principal curvatures, sign as the protocol (convex positive); defined only when ok
    bool ok = false;
    int face = 0;
    GeomAbs_SurfaceType type = GeomAbs_OtherSurface;
};

// Mesh a copy of the shape like analysis.cpp (deflection, angle, absolute) and collect each node with its normal and curvatures.
std::vector<Node> analysisNodes(const TopoDS_Shape& s, double deflection, double angleDeg, double& ms) {
    const TopoDS_Shape copy = BRepBuilderAPI_Copy(s, false, false).Shape();
    const auto t0 = Clock::now();
    BRepMesh_IncrementalMesh m(copy, deflection, false, angleDeg * kPi / 180.0, false);
    std::vector<Node> out;
    int fi = 0;
    for (TopExp_Explorer e(copy, TopAbs_FACE); e.More(); e.Next(), ++fi) {
        const TopoDS_Face f = TopoDS::Face(e.Current());
        TopLoc_Location loc;
        const auto tri = BRep_Tool::Triangulation(f, loc);
        if (tri.IsNull()) continue;
        BRepLib_ToolTriangulatedShape::ComputeNormals(f, tri);
        const bool rev = f.Orientation() == TopAbs_REVERSED;
        const BRepAdaptor_Surface surf(f, false);
        for (int k = 1; k <= tri->NbNodes(); ++k) {
            Node n;
            n.p = tri->Node(k).Transformed(loc.Transformation());
            gp_Dir d = tri->Normal(k);
            d.Transform(loc.Transformation());
            n.n = rev ? d.Reversed() : d;
            n.face = fi;
            n.type = surf.GetType();
            if (tri->HasUVNodes()) {
                try {
                    const gp_Pnt2d uv = tri->UVNode(k);
                    BRepLProp_SLProps props(surf, uv.X(), uv.Y(), 2, Precision::Confusion());
                    if (props.IsCurvatureDefined()) {
                        const double sign = rev ? 1.0 : -1.0;
                        const double a = sign * props.MaxCurvature(), b = sign * props.MinCurvature();
                        n.k1 = std::max(a, b);
                        n.k2 = std::min(a, b);
                        n.ok = true;
                    }
                } catch (const Standard_Failure&) {
                }
            }
            out.push_back(n);
        }
    }
    ms = msSince(t0);
    return out;
}

// Draft angle of a normal against the pull direction: 90 deg minus the angle between them (0 = a wall parallel to the pull, positive =
// the face opens towards the pull, 90 = a face looking straight at the pull direction).
double draftDeg(const gp_Dir& n, const gp_Dir& pull) { return 90.0 - n.Angle(pull) * 180.0 / kPi; }

void draftCase(const char* name, const TopoDS_Shape& s, const gp_Dir& pull, const std::function<double(const Node&)>& truth) {
    double ms = 0;
    const auto nodes = analysisNodes(s, 0.02, 10.0, ms);
    double worst = 0;
    std::map<int, std::pair<double, double>> perFace;
    for (const Node& n : nodes) {
        const double d = draftDeg(n.n, pull);
        const double want = truth(n);
        if (!std::isnan(want)) worst = std::max(worst, std::abs(d - want));
        auto [it, fresh] = perFace.try_emplace(n.face, d, d);
        it->second.first = std::min(it->second.first, d);
        it->second.second = std::max(it->second.second, d);
    }
    std::printf("  %-36s nodes %6zu, worst draft error at a node %.1e deg, mesh+props %.1f ms; per face min..max:", name, nodes.size(), worst, ms);
    for (const auto& [f, mm] : perFace) std::printf(" [%.3f..%.3f]", mm.first, mm.second);
    std::printf("\n");
}

double minRadiusAtNodes(const std::vector<Node>& nodes) {
    double best = std::numeric_limits<double>::infinity();
    for (const Node& n : nodes) {
        if (!n.ok) continue;
        const double k = std::max(std::abs(n.k1), std::abs(n.k2));
        if (k > 1e-12) best = std::min(best, 1.0 / k);
    }
    return best;
}

// Smallest radius of curvature of a face by sampling its parameter range on an n x n grid (the reference for free-form faces).
double minRadiusDense(const TopoDS_Face& f, int n) {
    const BRepAdaptor_Surface s(f, false);
    double best = std::numeric_limits<double>::infinity();
    const double u0 = s.FirstUParameter(), u1 = s.LastUParameter(), v0 = s.FirstVParameter(), v1 = s.LastVParameter();
    for (int i = 0; i <= n; ++i)
        for (int j = 0; j <= n; ++j) {
            BRepLProp_SLProps p(s, u0 + (u1 - u0) * i / n, v0 + (v1 - v0) * j / n, 2, Precision::Confusion());
            if (!p.IsCurvatureDefined()) continue;
            const double k = std::max(std::abs(p.MaxCurvature()), std::abs(p.MinCurvature()));
            if (k > 1e-12) best = std::min(best, 1.0 / k);
        }
    return best;
}

// Trimmed isocurves of one face: nIso lines in u and in v (in the middle of equal steps, as OCCT's own iso builder places them), each cut
// to the parts inside the face. Returns the number of segments; perIso gets the segment count of each line.
int isoSegments(const TopoDS_Face& face, int nIso, std::vector<int>& perIso, double& ms) {
    const auto t0 = Clock::now();
    double u0, u1, v0, v1;
    BRepTools::UVBounds(face, u0, u1, v0, v1);
    Geom2dHatch_Hatcher h(Geom2dHatch_Intersector(1e-10, 1e-10), 1e-10, 1e-8, true, true);
    for (TopExp_Explorer e(face, TopAbs_EDGE); e.More(); e.Next()) {
        const TopoDS_Edge ed = TopoDS::Edge(e.Current());
        double a = 0, b = 0;
        const auto pc = BRep_Tool::CurveOnSurface(ed, face, a, b);
        if (pc.IsNull() || std::abs(a - b) < Precision::PConfusion()) continue;
        h.AddElement(Geom2dAdaptor_Curve(new Geom2d_TrimmedCurve(pc, a, b)), ed.Orientation());
    }
    std::vector<int> ids;
    for (int i = 0; i < nIso; ++i) ids.push_back(h.AddHatching(Geom2dAdaptor_Curve(new Geom2d_Line(gp_Pnt2d(u0 + (u1 - u0) * (i + 0.5) / nIso, 0), gp_Dir2d(0, 1)))));
    for (int i = 0; i < nIso; ++i) ids.push_back(h.AddHatching(Geom2dAdaptor_Curve(new Geom2d_Line(gp_Pnt2d(0, v0 + (v1 - v0) * (i + 0.5) / nIso), gp_Dir2d(1, 0)))));
    h.Trim();
    int total = 0;
    perIso.clear();
    for (const int id : ids) {
        int n = -1;
        if (h.TrimDone(id) && !h.TrimFailed(id)) {
            h.ComputeDomains(id);
            if (h.IsDone(id)) n = h.NbDomains(id);
        }
        perIso.push_back(n);
        if (n > 0) total += n;
    }
    ms = msSince(t0);
    return total;
}

TopoDS_Face faceOfType(const TopoDS_Shape& s, GeomAbs_SurfaceType t, const std::function<bool(const TopoDS_Face&)>& extra = nullptr) {
    for (TopExp_Explorer e(s, TopAbs_FACE); e.More(); e.Next()) {
        const TopoDS_Face f = TopoDS::Face(e.Current());
        if (BRepAdaptor_Surface(f).GetType() == t && (!extra || extra(f))) return f;
    }
    return {};
}

} // namespace

int main() {
    const gp_Dir up(0, 0, 1);
    std::printf("== 7e draft angle at the nodes of the analysis mesh (fine: 0.02 mm, 10 deg), pull +Z\n");
    {
        const TopoDS_Shape bx = box(60, 40, 20);
        BRepOffsetAPI_DraftAngle d(bx);
        const gp_Pln neutral(gp_Pnt(0, 0, 0), up);
        for (TopExp_Explorer e(bx, TopAbs_FACE); e.More(); e.Next()) {
            const TopoDS_Face f = TopoDS::Face(e.Current());
            const gp_Dir n = BRepAdaptor_Surface(f).Plane().Axis().Direction();
            if (std::abs(n.Dot(up)) < 1e-9) d.Add(f, up, 3.0 * kPi / 180.0, neutral);
        }
        d.Build();
        // Side walls lean inwards going up: their draft against +Z is 3 deg; top 90, bottom -90.
        draftCase("box 60x40x20, sides drafted 3 deg", d.Shape(), up, [&](const Node& n) {
            const double c = n.n.Dot(up);
            return std::abs(c) > 0.99 ? (c > 0 ? 90.0 : -90.0) : 3.0;
        });
    }
    {
        const double r1 = 20, r2 = 8, h = 30, half = std::atan((r1 - r2) / h) * 180.0 / kPi;
        draftCase("cone frustum 20/8 h30", BRepPrimAPI_MakeCone(r1, r2, h).Shape(), up, [&](const Node& n) {
            const double c = n.n.Dot(up);
            return n.type == GeomAbs_Cone ? half : (c > 0 ? 90.0 : -90.0);
        });
        std::printf("    (cone wall expected %.6f deg)\n", half);
    }
    {
        const gp_Pnt c(5, 6, 7);
        draftCase("sphere r15", BRepPrimAPI_MakeSphere(c, 15).Shape(), up, [&](const Node& n) {
            return draftDeg(gp_Dir(gp_Vec(c, n.p)), up);
        });
    }

    std::printf("\n== 7e minimum radius of curvature at the nodes of the analysis mesh against the truth\n");
    for (const auto& [label, defl, ang] : {std::tuple{"fine", 0.02, 10.0}, std::tuple{"veryFine", 0.005, 5.0}}) {
        double ms = 0;
        const auto rb = analysisNodes(fullyRoundedBox(60, 40, 20, 2), defl, ang, ms);
        std::printf("  box all edges r2 %-8s: min radius %.12g (want 2), %zu nodes, %.1f ms\n", label, minRadiusAtNodes(rb), rb.size(), ms);
        const auto tor = analysisNodes(BRepPrimAPI_MakeTorus(30, 6).Shape(), defl, ang, ms);
        std::printf("  torus R30 r6 %-8s    : min radius %.12g (want 6), %zu nodes, %.1f ms\n", label, minRadiusAtNodes(tor), tor.size(), ms);
        if (defl > 0.01) {  // veryFine in the first run: 231224 nodes, 14782.3 ms, min radius 4
            const auto plate = analysisNodes(holedPlate(20, 20, 20, 4, 10), defl, ang, ms);
            std::printf("  plate 400 holes r4 %-8s: min radius %.12g (want 4), %zu nodes, %.1f ms\n", label, minRadiusAtNodes(plate), plate.size(), ms);
        }
        const TopoDS_Shape w = waveSolid();
        const auto wn = analysisNodes(w, defl, ang, ms);
        const TopoDS_Face top = faceOfType(w, GeomAbs_BSplineSurface);
        std::vector<Node> topNodes;
        for (const Node& n : wn)
            if (n.type == GeomAbs_BSplineSurface) topNodes.push_back(n);
        const auto t0 = Clock::now();
        const double dense = minRadiusDense(top, 600);
        const double denseMs = msSince(t0);
        std::printf("  free-form top %-8s   : min radius at %zu nodes %.10g, dense 601x601 sampling %.10g (rel %.1e, %.0f ms), mesh+props %.1f ms\n", label,
                    topNodes.size(), minRadiusAtNodes(topNodes), dense, rel(minRadiusAtNodes(topNodes), dense), denseMs, ms);
    }

    std::printf("\n== 7f trimmed isocurves (20 lines in u and 20 in v; segments per face)\n");
    {
        const TopoDS_Shape plate = holedPlate(20, 20, 20, 4, 10);
        const TopoDS_Face top = faceOfType(plate, GeomAbs_Plane, [](const TopoDS_Face& f) {
            double a, b, c, d;
            BRepTools::UVBounds(f, a, b, c, d);
            return BRepAdaptor_Surface(f).Value((a + b) / 2, (c + d) / 2).Z() > 9.9;
        });
        std::vector<int> per;
        double ms = 0;
        double u0, u1, v0, v1;
        BRepTools::UVBounds(top, u0, u1, v0, v1);
        const int n = isoSegments(top, 20, per, ms);
        std::printf("  plate top face (400 holes; uv %.6g..%.6g x %.6g..%.6g): %d segments, %.1f ms; first iso %d, 11th %d, 21st %d\n", u0, u1, v0, v1, n, ms,
                    per[0], per[10], per[20]);
        const TopoDS_Face wf = faceOfType(waveSolid(), GeomAbs_BSplineSurface);
        const int nw = isoSegments(wf, 20, per, ms);
        std::printf("  free-form face: %d segments (want 40), %.2f ms\n", nw, ms);
        const TopoDS_Face hole = faceOfType(plate, GeomAbs_Cylinder);
        const int nh = isoSegments(hole, 20, per, ms);
        std::printf("  one hole wall (cylinder with seam): %d segments (want 40), %.2f ms\n", nh, ms);
        const auto t0 = Clock::now();
        int all = 0;
        for (TopExp_Explorer e(plate, TopAbs_FACE); e.More(); e.Next()) all += isoSegments(TopoDS::Face(e.Current()), 20, per, ms);
        std::printf("  every face of the plate (406): %d segments, %.1f ms\n", all, msSince(t0));
    }

    std::printf("\n== 7g ray casts (IntCurvesFace_ShapeIntersector): accessibility from +Z, wall thickness along -normal\n");
    {
        const TopoDS_Shape plate = holedPlate(20, 20, 20, 4, 10);
        auto t0 = Clock::now();
        IntCurvesFace_ShapeIntersector ix;
        ix.Load(plate, 1e-7);
        const double loadMs = msSince(t0);
        // 200 x 200 rays straight down from above the plate: the share that meets the top face is 1 - 400 pi 16 / 160000.
        int hits = 0, rays = 0;
        t0 = Clock::now();
        for (int i = 0; i < 200; ++i)
            for (int j = 0; j < 200; ++j) {
                const gp_Lin l(gp_Pnt(1.0 + i * 1.99, 1.0 + j * 1.99, 50), gp_Dir(0, 0, -1));
                ix.PerformNearest(l, 0.0, 1e6);
                ++rays;
                if (ix.IsDone() && ix.NbPnt() > 0) ++hits;
            }
        const double rayMs = msSince(t0);
        std::printf("  plate 400 holes: load %.1f ms, %d rays down, %d hit (share %.4f, area share %.4f), %.2f us per ray\n", loadMs, rays, hits, double(hits) / rays,
                    1.0 - 400 * kPi * 16 / 160000.0, rayMs * 1000.0 / rays);
        // Accessibility from +Z at the analysis-mesh nodes (normal accuracy): a node is reachable when a ray from just off it towards +Z meets nothing.
        double ms = 0;
        const auto nodes = analysisNodes(plate, 0.05, 20.0, ms);
        int seen = 0, blocked = 0;
        std::map<std::string, std::pair<int, int>> byKind;
        t0 = Clock::now();
        // Every 20th node only (the first run did all 58424 in 49.5 s, the same per-node time and the same counts per kind).
        for (std::size_t q = 0; q < nodes.size(); q += 20) {
            const Node& n = nodes[q];
            const gp_Pnt start = n.p.Translated(gp_Vec(n.n.XYZ() * 1e-4));
            ix.PerformNearest(gp_Lin(start, up), 0.0, 1e6);
            const bool free = !(ix.IsDone() && ix.NbPnt() > 0);
            free ? ++seen : ++blocked;
            const std::string kind = n.type == GeomAbs_Cylinder ? "hole wall" : (n.n.Dot(up) > 0.5 ? "top" : (n.n.Dot(up) < -0.5 ? "bottom" : "side"));
            auto& c = byKind[kind];
            free ? ++c.first : ++c.second;
        }
        const double accMs = msSince(t0);
        std::printf("  accessibility +Z at every 20th of %zu nodes: %d reachable, %d blocked, %.1f ms (%.2f us per node);", nodes.size(), seen, blocked, accMs, accMs * 1000.0 / (seen + blocked));
        for (const auto& [k, c] : byKind) std::printf(" %s %d/%d", k.c_str(), c.first, c.first + c.second);
        std::printf("\n");
        // Wall thickness: from each top-face node along -normal, the nearest other hit.
        double worst = 0;
        int counted = 0;
        t0 = Clock::now();
        for (std::size_t q = 0; q < nodes.size(); q += 20) {
            const Node& n = nodes[q];
            if (n.n.Dot(up) < 0.99) continue;
            ix.PerformNearest(gp_Lin(n.p, n.n.Reversed()), 1e-6, 1e6);
            if (ix.IsDone() && ix.NbPnt() > 0) {
                worst = std::max(worst, std::abs(ix.WParameter(1) - 10.0));
                ++counted;
            }
        }
        std::printf("  wall thickness from %d top nodes: worst error against 10 mm %.1e, %.1f ms\n", counted, worst, msSince(t0));
    }
    {
        // The same accessibility test against the triangles of the display mesh (normal) through a small bounding-volume hierarchy of
        // our own: what a mesh-based test costs instead of the B-rep intersector.
        const TopoDS_Shape plate = holedPlate(20, 20, 20, 4, 10);
        double ms = 0;
        const auto nodes = analysisNodes(plate, 0.05, 20.0, ms);
        const TopoDS_Shape copy = BRepBuilderAPI_Copy(plate, false, false).Shape();
        BRepMesh_IncrementalMesh m(copy, 0.05, false, 20.0 * kPi / 180.0, false);
        std::vector<gp_XYZ> tv;
        for (TopExp_Explorer e(copy, TopAbs_FACE); e.More(); e.Next()) {
            TopLoc_Location loc;
            const auto t = BRep_Tool::Triangulation(TopoDS::Face(e.Current()), loc);
            if (t.IsNull()) continue;
            for (int k = 1; k <= t->NbTriangles(); ++k) {
                int a, b, c;
                t->Triangle(k).Get(a, b, c);
                for (int idx : {a, b, c}) tv.push_back(t->Node(idx).Transformed(loc.Transformation()).XYZ());
            }
        }
        const int nt = static_cast<int>(tv.size() / 3);
        struct BNode {
            gp_XYZ lo, hi;
            int left = -1, right = -1, first = 0, count = 0;
        };
        std::vector<int> order(static_cast<std::size_t>(nt));
        for (int i = 0; i < nt; ++i) order[static_cast<std::size_t>(i)] = i;
        std::vector<BNode> bvh;
        const auto centre = [&](int t) { return (tv[3 * t] + tv[3 * t + 1] + tv[3 * t + 2]) / 3.0; };
        auto t0 = Clock::now();
        std::function<int(int, int)> build = [&](int first, int count) -> int {
            BNode n;
            n.lo = gp_XYZ(1e300, 1e300, 1e300);
            n.hi = gp_XYZ(-1e300, -1e300, -1e300);
            for (int i = first; i < first + count; ++i)
                for (int c = 0; c < 3; ++c) {
                    const gp_XYZ& p = tv[3 * order[static_cast<std::size_t>(i)] + c];
                    n.lo.SetCoord(std::min(n.lo.X(), p.X()), std::min(n.lo.Y(), p.Y()), std::min(n.lo.Z(), p.Z()));
                    n.hi.SetCoord(std::max(n.hi.X(), p.X()), std::max(n.hi.Y(), p.Y()), std::max(n.hi.Z(), p.Z()));
                }
            const int id = static_cast<int>(bvh.size());
            bvh.push_back(n);
            if (count <= 4) {
                bvh[static_cast<std::size_t>(id)].first = first;
                bvh[static_cast<std::size_t>(id)].count = count;
                return id;
            }
            const gp_XYZ ext = n.hi - n.lo;
            const int axis = ext.X() > ext.Y() ? (ext.X() > ext.Z() ? 1 : 3) : (ext.Y() > ext.Z() ? 2 : 3);
            const auto mid = order.begin() + first + count / 2;
            std::nth_element(order.begin() + first, mid, order.begin() + first + count, [&](int a, int b) { return centre(a).Coord(axis) < centre(b).Coord(axis); });
            const int l = build(first, count / 2);
            const int r = build(first + count / 2, count - count / 2);
            bvh[static_cast<std::size_t>(id)].left = l;
            bvh[static_cast<std::size_t>(id)].right = r;
            return id;
        };
        build(0, nt);
        const double buildMs = msSince(t0);
        // Does a ray from o along d meet any triangle at t > 0? (Moller-Trumbore, slab test on the boxes.)
        const auto blocked = [&](const gp_XYZ& o, const gp_XYZ& d) {
            int stack[128], sp = 0;
            stack[sp++] = 0;
            while (sp) {
                const BNode& n = bvh[static_cast<std::size_t>(stack[--sp])];
                double tmin = 0, tmax = 1e300;
                bool miss = false;
                for (int a = 1; a <= 3 && !miss; ++a) {
                    const double inv = 1.0 / d.Coord(a);
                    double t1 = (n.lo.Coord(a) - o.Coord(a)) * inv, t2 = (n.hi.Coord(a) - o.Coord(a)) * inv;
                    if (t1 > t2) std::swap(t1, t2);
                    tmin = std::max(tmin, t1);
                    tmax = std::min(tmax, t2);
                    miss = tmin > tmax;
                }
                if (miss) continue;
                if (n.left < 0) {
                    for (int i = n.first; i < n.first + n.count; ++i) {
                        const int t = order[static_cast<std::size_t>(i)];
                        const gp_XYZ &p0 = tv[3 * t], e1 = tv[3 * t + 1] - p0, e2 = tv[3 * t + 2] - p0;
                        const gp_XYZ pv = d ^ e2;
                        const double det = e1 * pv;
                        if (std::abs(det) < 1e-14) continue;
                        const gp_XYZ tq = o - p0;
                        const double u = (tq * pv) / det;
                        if (u < 0 || u > 1) continue;
                        const gp_XYZ qv = tq ^ e1;
                        const double v = (d * qv) / det;
                        if (v < 0 || u + v > 1) continue;
                        if ((e2 * qv) / det > 1e-9) return true;
                    }
                } else {
                    stack[sp++] = n.left;
                    stack[sp++] = n.right;
                }
            }
            return false;
        };
        int seen = 0;
        std::map<std::string, std::pair<int, int>> byKind;
        t0 = Clock::now();
        for (const Node& n : nodes) {
            const bool free = !blocked(n.p.XYZ() + n.n.XYZ() * 1e-4, up.XYZ());
            if (free) ++seen;
            const std::string kind = n.type == GeomAbs_Cylinder ? "hole wall" : (n.n.Dot(up) > 0.5 ? "top" : (n.n.Dot(up) < -0.5 ? "bottom" : "side"));
            auto& c = byKind[kind];
            free ? ++c.first : ++c.second;
        }
        const double rayMs = msSince(t0);
        std::printf("  same plate, own triangle BVH over %d display triangles (build %.1f ms): %zu nodes, %d reachable, %.1f ms (%.3f us per node);", nt, buildMs,
                    nodes.size(), seen, rayMs, rayMs * 1000.0 / nodes.size());
        for (const auto& [k, c] : byKind) std::printf(" %s %d/%d", k.c_str(), c.first, c.first + c.second);
        std::printf("\n");
    }
    {
        const TopoDS_Shape w = waveSolid();
        IntCurvesFace_ShapeIntersector ix;
        ix.Load(w, 1e-7);
        int hits = 0;
        const auto t0 = Clock::now();
        for (int i = 0; i < 100; ++i)
            for (int j = 0; j < 100; ++j) {
                ix.PerformNearest(gp_Lin(gp_Pnt(0.4 + i * 0.792, 0.3 + j * 0.594, 50), gp_Dir(0, 0, -1)), 0.0, 1e6);
                if (ix.IsDone() && ix.NbPnt() > 0) {
                    ++hits;
                }
            }
        std::printf("  free-form top prism: 10000 rays down, %d hit, %.2f us per ray\n", hits, msSince(t0) * 1000.0 / 10000.0);
    }
    return 0;
}
