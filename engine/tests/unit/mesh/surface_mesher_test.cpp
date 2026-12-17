// How faces are cut into triangles (kernel/surface_mesher.hpp): the triangles stay within the deflection of the true surface, with far
// fewer of them than the kernel's mesher makes on cones, tori and free-form surfaces, and neighbouring faces meet in the same points.
#include "kernel/surface_mesher.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_Copy.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepOffsetAPI_MakePipeShell.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeRevol.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRep_Tool.hxx>
#include <GeomAPI_PointsToBSpline.hxx>
#include <Geom_BSplineCurve.hxx>
#include <NCollection_Array1.hxx>
#include <Poly_Triangulation.hxx>
#include <Precision.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <array>
#include <cmath>
#include <functional>
#include <map>
#include <numbers>
#include <string>
#include <utility>
#include <vector>

using namespace hc;

namespace {

constexpr double kPi = std::numbers::pi;

struct Quality {
    std::string name;
    double deflection;
    double angle;
};
// The three display levels (model::meshQuality).
const Quality kLevels[]{{"normal", 0.05, 20.0}, {"fine", 0.02, 10.0}, {"very fine", 0.005, 5.0}};

void cutByKernel(const TopoDS_Shape& shape, const Quality& q) {
    BRepMesh_IncrementalMesh mesher;
    mesher.SetShape(shape);
    mesher.ChangeParameters().Deflection = q.deflection;
    mesher.ChangeParameters().Angle = q.angle * kPi / 180.0;
    mesher.Perform();
}

struct Measured {
    int triangles = 0;
    double farthest = 0.0;  // of a point of a triangle from the surface
};

// Points all over every triangle, each with the nearest point of the surface (Gauss-Newton from the parameters between the nodes).
Measured measure(const TopoDS_Shape& shape) {
    Measured out;
    for (TopExp_Explorer ex(shape, TopAbs_FACE); ex.More(); ex.Next()) {
        const TopoDS_Face face = TopoDS::Face(ex.Current());
        const BRepAdaptor_Surface surface(face, false);
        TopLoc_Location location;
        const occ::handle<Poly_Triangulation>& mesh = BRep_Tool::Triangulation(face, location);
        REQUIRE_FALSE(mesh.IsNull());
        out.triangles += mesh->NbTriangles();
        if (surface.GetType() == GeomAbs_Plane) continue;
        constexpr int kParts = 6;
        for (int t = 1; t <= mesh->NbTriangles(); ++t) {
            int n[3];
            mesh->Triangle(t).Get(n[0], n[1], n[2]);
            gp_XYZ at[3];
            gp_XY uv[3];
            for (int k = 0; k < 3; ++k) {
                at[k] = mesh->Node(n[k]).Transformed(location.Transformation()).XYZ();
                uv[k] = mesh->UVNode(n[k]).XY();
            }
            for (int i = 0; i <= kParts; ++i)
                for (int j = 0; i + j <= kParts; ++j) {
                    const double a = double(i) / kParts, b = double(j) / kParts, c = 1.0 - a - b;
                    const gp_XYZ flat = at[0] * a + at[1] * b + at[2] * c;
                    gp_XY w = uv[0] * a + uv[1] * b + uv[2] * c;
                    double nearest = 1e9;
                    for (int step = 0; step < 6; ++step) {
                        gp_Pnt p;
                        gp_Vec su, sv;
                        surface.D1(w.X(), w.Y(), p, su, sv);
                        const gp_Vec r(p, gp_Pnt(flat));
                        nearest = std::min(nearest, r.Magnitude());
                        const double e = su.Dot(su), f = su.Dot(sv), g = sv.Dot(sv), det = e * g - f * f;
                        if (det < 1e-18) break;
                        w += gp_XY((r.Dot(su) * g - r.Dot(sv) * f) / det, (r.Dot(sv) * e - r.Dot(su) * f) / det);
                    }
                    out.farthest = std::max(out.farthest, nearest);
                }
        }
    }
    return out;
}

// Every side of a triangle belongs to exactly two triangles when nodes at the same place count as one: no gaps between the faces.
bool isClosed(const TopoDS_Shape& shape) {
    std::map<std::array<double, 3>, int> places;
    std::map<std::pair<int, int>, int> sides;
    for (TopExp_Explorer ex(shape, TopAbs_FACE); ex.More(); ex.Next()) {
        TopLoc_Location location;
        const occ::handle<Poly_Triangulation>& mesh = BRep_Tool::Triangulation(TopoDS::Face(ex.Current()), location);
        if (mesh.IsNull()) return false;
        const auto place = [&](int i) {
            const gp_Pnt p = mesh->Node(i).Transformed(location.Transformation());
            return places.try_emplace({p.X(), p.Y(), p.Z()}, static_cast<int>(places.size())).first->second;
        };
        for (int t = 1; t <= mesh->NbTriangles(); ++t) {
            int n[3];
            mesh->Triangle(t).Get(n[0], n[1], n[2]);
            const int p[3]{place(n[0]), place(n[1]), place(n[2])};
            if (p[0] == p[1] || p[1] == p[2] || p[2] == p[0]) continue;  // at a pole, where one side has no length
            for (int k = 0; k < 3; ++k) ++sides[std::minmax(p[k], p[(k + 1) % 3])];
        }
    }
    return std::all_of(sides.begin(), sides.end(), [](const auto& s) { return s.second == 2; });
}

TopoDS_Shape bend(double bendRadius, double radius) { return BRepPrimAPI_MakeTorus(bendRadius, radius, 0.5 * kPi).Shape(); }

// The rounded rim of a disc.
TopoDS_Shape rim(double radius, double height, double rounding) {
    const TopoDS_Shape disc = BRepPrimAPI_MakeCylinder(radius, height).Shape();
    BRepFilletAPI_MakeFillet fillet(disc);
    for (TopExp_Explorer ex(disc, TopAbs_EDGE); ex.More(); ex.Next())
        if (std::abs(BRep_Tool::Pnt(TopExp::FirstVertex(TopoDS::Edge(ex.Current()))).Z() - height) < 1e-9 &&
            std::abs(BRep_Tool::Pnt(TopExp::LastVertex(TopoDS::Edge(ex.Current()))).Z() - height) < 1e-9) {
            fillet.Add(rounding, TopoDS::Edge(ex.Current()));
            break;
        }
    return fillet.Shape();
}

TopoDS_Shape roundedBox() {
    const TopoDS_Shape box = BRepPrimAPI_MakeBox(60.0, 40.0, 20.0).Shape();
    BRepFilletAPI_MakeFillet fillet(box);
    for (TopExp_Explorer ex(box, TopAbs_EDGE); ex.More(); ex.Next()) fillet.Add(4.0, TopoDS::Edge(ex.Current()));
    return fillet.Shape();
}

// A round cable along a free curve with straight and bent parts.
TopoDS_Shape cable(double radius) {
    const gp_Pnt through[]{{0, 0, 0}, {0, 0, 60}, {0, 10, 90}, {20, 40, 100}, {60, 60, 100}, {120, 60, 100}, {160, 30, 80}, {160, 0, 20}};
    NCollection_Array1<gp_Pnt> points(1, 8);
    for (int i = 0; i < 8; ++i) points.SetValue(i + 1, through[i]);
    const occ::handle<Geom_BSplineCurve> curve = GeomAPI_PointsToBSpline(points, 3, 8, GeomAbs_C2, 0.01).Curve();
    gp_Pnt start;
    gp_Vec along;
    curve->D1(curve->FirstParameter(), start, along);
    BRepOffsetAPI_MakePipeShell sweep(BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(curve).Edge()).Wire());
    sweep.Add(BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(start, gp_Dir(along)), radius)).Edge()).Wire());
    sweep.Build();
    REQUIRE(sweep.IsDone());
    REQUIRE(sweep.MakeSolid());
    return sweep.Shape();
}

struct Case {
    std::string name;
    std::function<TopoDS_Shape()> make;
    double share;  // at most this share of the kernel's triangles at the level "normal"
};

const std::vector<Case>& cases() {
    static const std::vector<Case> all{
        {"the bend of a pipe", [] { return bend(40, 10); }, 0.75},
        {"a ring", [] { return BRepPrimAPI_MakeTorus(40, 10).Shape(); }, 0.75},
        {"a ring thicker than its hole", [] { return BRepPrimAPI_MakeTorus(12, 10).Shape(); }, 0.85},
        {"a small rounding on a large disc", [] { return rim(85, 10, 2); }, 0.6},
        {"a box with every edge rounded", [] { return roundedBox(); }, 1.0},
        {"a cone without its tip", [] { return BRepPrimAPI_MakeCone(150, 190, 380).Shape(); }, 0.25},
        {"a cable along a free curve", [] { return cable(1.5); }, 0.5},
    };
    return all;
}

} // namespace

TEST_CASE("surface mesher: the triangles stay within the deflection on every kind of surface and level") {
    for (const Case& c : cases())
        for (const Quality& q : kLevels) {
            const TopoDS_Shape shape = c.make();
            kernel::meshSurfaces(shape, q.deflection, q.angle * kPi / 180.0, Message_ProgressRange());
            const Measured m = measure(shape);
            INFO(c.name << ", " << q.name << ": " << m.triangles << " triangles, farthest " << m.farthest);
            CHECK(m.farthest <= 1.05 * q.deflection);
            CHECK(isClosed(shape));
        }
}

TEST_CASE("surface mesher: far fewer triangles than the kernel sets, and none of them further away") {
    for (const Case& c : cases()) {
        const TopoDS_Shape ours = c.make(), kernels = c.make();
        kernel::meshSurfaces(ours, 0.05, 20.0 * kPi / 180.0, Message_ProgressRange());
        cutByKernel(kernels, kLevels[0]);
        const Measured a = measure(ours), b = measure(kernels);
        INFO(c.name << ": " << a.triangles << " triangles instead of " << b.triangles << ", farthest " << a.farthest << " instead of " << b.farthest);
        CHECK(a.triangles <= c.share * b.triangles);
        CHECK(a.farthest <= std::max(b.farthest, 0.05));
    }
}

TEST_CASE("surface mesher: the edges keep the points of the kernel, and the faces meet in them") {
    for (const Case& c : cases()) {
        const TopoDS_Shape ours = c.make();
        const TopoDS_Shape kernels = BRepBuilderAPI_Copy(ours, true, false).Shape();
        kernel::meshSurfaces(ours, 0.05, 20.0 * kPi / 180.0, Message_ProgressRange());
        cutByKernel(kernels, kLevels[0]);
        INFO(c.name);
        // The points of an edge as its first face has them.
        const auto pointsOf = [](const TopoDS_Shape& shape) {
            std::vector<std::vector<std::array<double, 3>>> out;
            for (TopExp_Explorer f(shape, TopAbs_FACE); f.More(); f.Next())
                for (TopExp_Explorer e(f.Current(), TopAbs_EDGE); e.More(); e.Next()) {
                    TopLoc_Location location;
                    const occ::handle<Poly_Triangulation>& mesh = BRep_Tool::Triangulation(TopoDS::Face(f.Current()), location);
                    const auto polygon = BRep_Tool::PolygonOnTriangulation(TopoDS::Edge(e.Current()), mesh, location);
                    if (polygon.IsNull()) continue;
                    std::vector<std::array<double, 3>> points;
                    for (int i = 1; i <= polygon->NbNodes(); ++i) {
                        const gp_Pnt p = mesh->Node(polygon->Node(i));
                        points.push_back({p.X(), p.Y(), p.Z()});
                    }
                    out.push_back(std::move(points));
                }
            return out;
        };
        CHECK(pointsOf(ours) == pointsOf(kernels));
        CHECK(isClosed(ours));
    }
}

TEST_CASE("surface mesher: a cylinder and faces that end in a tip are cut as the kernel does") {
    // A pointed arch turned around its axis: a free curve that meets the axis at an angle.
    const auto dome = [] {
        NCollection_Array1<gp_Pnt> points(1, 4);
        points.SetValue(1, gp_Pnt(20, 0, 0));
        points.SetValue(2, gp_Pnt(18, 0, 12));
        points.SetValue(3, gp_Pnt(10, 0, 22));
        points.SetValue(4, gp_Pnt(0, 0, 28));
        const occ::handle<Geom_BSplineCurve> curve = GeomAPI_PointsToBSpline(points, 3, 8, GeomAbs_C2, 0.01).Curve();
        return TopoDS_Shape(BRepPrimAPI_MakeRevol(BRepBuilderAPI_MakeEdge(curve).Edge(), gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1))).Shape());
    };
    const std::vector<std::function<TopoDS_Shape()>> same{dome, [] { return BRepPrimAPI_MakeCylinder(10.0, 50.0).Shape(); }, [] { return BRepPrimAPI_MakeCone(10.0, 0.0, 20.0).Shape(); }};
    for (const auto& make : same) {
        const TopoDS_Shape ours = make(), kernels = make();
        kernel::meshSurfaces(ours, 0.05, 20.0 * kPi / 180.0, Message_ProgressRange());
        cutByKernel(kernels, kLevels[0]);
        const Measured a = measure(ours), b = measure(kernels);
        CHECK(a.triangles == b.triangles);
        CHECK(a.farthest == b.farthest);
    }
}

TEST_CASE("surface mesher: the same shape gives the same triangles every time") {
    for (const Case& c : cases()) {
        const auto triangles = [&] {
            const TopoDS_Shape shape = c.make();
            kernel::meshSurfaces(shape, 0.05, 20.0 * kPi / 180.0, Message_ProgressRange());
            std::vector<double> out;
            for (TopExp_Explorer ex(shape, TopAbs_FACE); ex.More(); ex.Next()) {
                TopLoc_Location location;
                const occ::handle<Poly_Triangulation>& mesh = BRep_Tool::Triangulation(TopoDS::Face(ex.Current()), location);
                for (int i = 1; i <= mesh->NbNodes(); ++i)
                    for (int k = 1; k <= 3; ++k) out.push_back(mesh->Node(i).Coord(k));
                for (int t = 1; t <= mesh->NbTriangles(); ++t)
                    for (int k = 1; k <= 3; ++k) out.push_back(mesh->Triangle(t)(k));
            }
            return out;
        };
        INFO(c.name);
        CHECK(triangles() == triangles());
    }
}
