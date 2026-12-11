// The shared measurements of the inspections (inspect/inspect_geometry.hpp), each against its formula: mass properties (also of a
// free-form body, and of a coil away from the world origin, where a careless rule takes seconds), lengths, areas, the faces a plane cuts
// out of a body, and rays against triangles compared with the kernel's own intersector.
#include "features/coil_ops.hpp"
#include "inspect/inspect_fixture.hpp"
#include "inspect/inspect_geometry.hpp"
#include "inspect/surface_integral.hpp"
#include "kernel/shape_check.hpp"
#include "mesh/mesh_body.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_Copy.hxx>
#include <BRepBuilderAPI_GTransform.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRep_Tool.hxx>
#include <GeomAPI_PointsToBSplineSurface.hxx>
#include <Geom_BSplineSurface.hxx>
#include <Geom_Curve.hxx>
#include <IntCurvesFace_ShapeIntersector.hxx>
#include <NCollection_Array2.hxx>
#include <NCollection_List.hxx>
#include <Poly_Triangulation.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Dir.hxx>
#include <gp_Elips.hxx>
#include <gp_GTrsf.hxx>
#include <gp_Lin.hxx>
#include <gp_Pln.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstddef>
#include <numbers>
#include <random>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

constexpr double kPi = std::numbers::pi;

double msSince(std::chrono::steady_clock::time_point t0) { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(); }
double rel(double got, double want) { return std::abs(got - want) / std::abs(want); }

TopoDS_Shape box(double a, double b, double c, const gp_Pnt& at = gp_Pnt(0, 0, 0)) { return BRepPrimAPI_MakeBox(at, a, b, c).Shape(); }

TopoDS_Shape movedBy(const TopoDS_Shape& s, const gp_Vec& v) {
    gp_Trsf t;
    t.SetTranslation(v);
    return BRepBuilderAPI_Transform(s, t, true).Shape();
}

// A box a x b x c with its four vertical edges rounded with the radius r.
TopoDS_Shape roundedBox(double a, double b, double c, double r) {
    const TopoDS_Shape plain = box(a, b, c);
    BRepFilletAPI_MakeFillet fillet(plain);
    for (TopExp_Explorer e(plain, TopAbs_EDGE); e.More(); e.Next()) {
        const TopoDS_Edge edge = TopoDS::Edge(e.Current());
        double first = 0.0, last = 0.0;
        const occ::handle<Geom_Curve> curve = BRep_Tool::Curve(edge, first, last);
        const gp_Pnt p0 = curve->Value(first), p1 = curve->Value(last);
        if (std::abs(p0.X() - p1.X()) < 1e-9 && std::abs(p0.Y() - p1.Y()) < 1e-9) fillet.Add(r, edge);
    }
    return fillet.Shape();
}

// A plate n * pitch square and t thick with a hole of radius r in the middle of every cell.
TopoDS_Shape holedPlate(int n, double pitch, double r, double t) {
    NCollection_List<TopoDS_Shape> arguments, tools;
    arguments.Append(box(n * pitch, n * pitch, t));
    for (int i = 0; i < n; ++i)
        for (int j = 0; j < n; ++j) tools.Append(BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt((i + 0.5) * pitch, (j + 0.5) * pitch, -1.0), gp_Dir(0, 0, 1)), r, t + 2.0).Shape());
    BRepAlgoAPI_Cut cut;
    cut.SetArguments(arguments);
    cut.SetTools(tools);
    cut.Build();
    REQUIRE(cut.IsDone());
    return cut.Shape();
}

// A prism 80 x 60 x 30 with the same B-spline surface on top and below: volume 144000, its centre over (40, 30).
TopoDS_Shape waveSolid() {
    NCollection_Array2<gp_Pnt> points(1, 17, 1, 13);
    for (int i = 1; i <= 17; ++i)
        for (int j = 1; j <= 13; ++j) {
            const double x = (i - 1) * 5.0, y = (j - 1) * 5.0;
            points.SetValue(i, j, gp_Pnt(x, y, 6.0 * std::sin(x / 14.0) * std::cos(y / 11.0) + 0.002 * x * y));
        }
    const GeomAPI_PointsToBSplineSurface approx(points, 3, 8, GeomAbs_C2, 1e-6);
    const TopoDS_Face top = BRepBuilderAPI_MakeFace(occ::handle<Geom_Surface>(approx.Surface()), 1e-7).Face();
    return BRepPrimAPI_MakePrism(top, gp_Vec(0, 0, -30)).Shape();
}

TopoDS_Shape coilAt(const model::Vec3d& origin) {
    features::coil::Params p;
    p.step = "f1";
    p.plane = {origin, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
    p.diameter = 10.0;
    p.kind = features::coil::Kind::RevolutionsHeight;
    p.revolutions = 3.0;
    p.height = 10.0;
    p.section = features::coil::Section::Circular;
    p.sectionSize = 1.0;
    features::coil::Outcome made = features::coil::buildCoil(p);
    REQUIRE(made.body);
    return made.body->shape;
}

// The perimeter of an ellipse (Gauss-Kummer series; 40 terms are far below 1e-15 for radii 2 to 1).
double ellipsePerimeter(double a, double b) {
    const double h = (a - b) * (a - b) / ((a + b) * (a + b));
    double sum = 1.0, coefficient = 1.0, power = 1.0;
    for (int n = 1; n < 40; ++n) {
        coefficient *= (0.5 - (n - 1)) / n;
        power *= h;
        sum += coefficient * coefficient * power;
    }
    return kPi * (a + b) * sum;
}

struct Expected {
    double volume;
    gp_Pnt center;
    double xx, yy, zz, xy = 0.0, xz = 0.0, yz = 0.0;
};

// Centre within `far` mm, every entry of the tensor within `share` of its largest one.
void checkMass(const TopoDS_Shape& shape, const Expected& e, double far, double share) {
    const inspect::MassOfShape m = inspect::massOf(shape);
    CHECK(m.volume == kernel::measureVolume(shape));
    CHECK(rel(m.volume, e.volume) < 1e-9);
    REQUIRE(m.moments);
    CHECK(m.moments->center.Distance(e.center) < far);
    const gp_Mat& i = m.moments->inertia;
    const double size = std::max({e.xx, e.yy, e.zz});
    const double entries[][2] = {{i(1, 1), e.xx}, {i(2, 2), e.yy}, {i(3, 3), e.zz}, {i(1, 2), e.xy}, {i(1, 3), e.xz}, {i(2, 3), e.yz}, {i(2, 1), e.xy}};
    for (const auto& entry : entries) {
        INFO(entry[0] << " instead of " << entry[1]);
        CHECK(std::abs(entry[0] - entry[1]) < share * size);
    }
}

// A mesh of the shape fine enough to be an independent measurement, its nodes joined by place.
mesh::TriangleMesh fineMesh(const TopoDS_Shape& shape, double deflection, double angle) {
    const TopoDS_Shape copy = BRepBuilderAPI_Copy(shape, false, false).Shape();
    BRepMesh_IncrementalMesh mesher(copy, deflection, false, angle, false);
    mesh::TriangleMesh out;
    for (TopExp_Explorer it(copy, TopAbs_FACE); it.More(); it.Next()) {
        TopLoc_Location location;
        const occ::handle<Poly_Triangulation>& tri = BRep_Tool::Triangulation(TopoDS::Face(it.Current()), location);
        REQUIRE_FALSE(tri.IsNull());
        const bool reversed = it.Current().Orientation() == TopAbs_REVERSED;
        for (int k = 1; k <= tri->NbTriangles(); ++k) {
            int a = 0, b = 0, c = 0;
            tri->Triangle(k).Get(a, b, c);
            if (reversed) std::swap(b, c);
            const auto base = static_cast<std::uint32_t>(out.points.size());
            for (const int node : {a, b, c}) {
                const gp_Pnt p = tri->Node(node).Transformed(location.Transformation());
                out.points.push_back({p.X(), p.Y(), p.Z()});
            }
            out.triangles.push_back({base, base + 1, base + 2});
        }
    }
    out.closed = true;  // the boundary nodes of neighbouring faces are the same
    return out;
}

} // namespace

TEST_CASE("inspect geometry: the mass properties of bodies with a formula are exact, also away from the origin") {
    {
        const double a = 60, b = 40, c = 20, v = a * b * c;
        checkMass(box(a, b, c), {v, gp_Pnt(30, 20, 10), v * (b * b + c * c) / 12, v * (a * a + c * c) / 12, v * (a * a + b * b) / 12}, 1e-12, 1e-12);
        checkMass(box(a, b, c, gp_Pnt(9000, -7000, 4000)), {v, gp_Pnt(9030, -6980, 4010), v * (b * b + c * c) / 12, v * (a * a + c * c) / 12, v * (a * a + b * b) / 12}, 1e-8,
                  1e-9);
    }
    {
        const double r = 10, h = 30, v = kPi * r * r * h;
        checkMass(BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(100, -50, 7), gp_Dir(0, 0, 1)), r, h).Shape(),
                  {v, gp_Pnt(100, -50, 22), v * (3 * r * r + h * h) / 12, v * (3 * r * r + h * h) / 12, v * r * r / 2}, 1e-10, 1e-11);
    }
    {
        const double r = 15, v = 4.0 / 3.0 * kPi * r * r * r, i = 0.4 * v * r * r;
        checkMass(BRepPrimAPI_MakeSphere(gp_Pnt(5, 6, 7), r).Shape(), {v, gp_Pnt(5, 6, 7), i, i, i}, 1e-11, 1e-11);
    }
    {
        const double big = 30, r = 6, v = 2 * kPi * kPi * big * r * r, across = v * (big * big / 2 + 5.0 / 8.0 * r * r);
        checkMass(BRepPrimAPI_MakeTorus(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), big, r).Shape(), {v, gp_Pnt(0, 0, 0), across, across, v * (big * big + 0.75 * r * r)}, 1e-11,
                  1e-11);
    }
    {
        // A frustum with the radii 20 (below) and 8: volume and height of the centre, the inertia about the axis from its discs.
        const double r1 = 20, r2 = 8, h = 30, q = r1 * r1 + r1 * r2 + r2 * r2;
        const inspect::MassOfShape m = inspect::massOf(BRepPrimAPI_MakeCone(r1, r2, h).Shape());
        CHECK(rel(m.volume, kPi * h * q / 3) < 1e-12);
        REQUIRE(m.moments);
        CHECK(m.moments->center.Distance(gp_Pnt(0, 0, h * (r1 * r1 + 2 * r1 * r2 + 3 * r2 * r2) / (4 * q))) < 1e-11);
        CHECK(rel(m.moments->inertia(3, 3), kPi * h / 10 * (std::pow(r1, 5) - std::pow(r2, 5)) / (r1 - r2)) < 1e-12);
    }
    {
        const double v = (60.0 * 40.0 - (4 - kPi) * 25) * 20;
        const inspect::MassOfShape m = inspect::massOf(roundedBox(60, 40, 20, 5));
        CHECK(rel(m.volume, v) < 1e-12);
        REQUIRE(m.moments);
        CHECK(m.moments->center.Distance(gp_Pnt(30, 20, 10)) < 1e-10);
    }
}

TEST_CASE("inspect geometry: the products of inertia have the signs of the tensor") {
    // A box 60 x 40 x 20 turned by 30 degrees about the vertical axis through its centre: the integral of x y is
    // V (a^2 - b^2) / 12 sin 30 cos 30 = 48000 * 2000 / 12 * 0.4330 = 3464101.615; the tensor holds it with a minus sign.
    gp_Trsf turn;
    turn.SetRotation(gp_Ax1(gp_Pnt(30, 20, 10), gp_Dir(0, 0, 1)), kPi / 6);
    const inspect::MassOfShape m = inspect::massOf(BRepBuilderAPI_Transform(box(60, 40, 20), turn, true).Shape());
    REQUIRE(m.moments);
    CHECK(m.moments->inertia(1, 2) == doctest::Approx(-3464101.6151377546).epsilon(1e-10));
    CHECK(std::abs(m.moments->inertia(1, 3)) < 1e-6);
}

TEST_CASE("inspect geometry: centre and inertia of a body with free-form walls") {
    // A cylinder of radius 10 and height 30 stretched to twice its size along x: an elliptic cylinder with a B-spline wall.
    gp_GTrsf stretch;
    stretch.SetVectorialPart(gp_Mat(2, 0, 0, 0, 1, 0, 0, 0, 1));
    const TopoDS_Shape elliptic = BRepBuilderAPI_GTransform(BRepPrimAPI_MakeCylinder(10, 30).Shape(), stretch, true).Shape();
    REQUIRE(kernel::hasFreeForm(elliptic));
    const double a = 20, b = 10, h = 30, v = kPi * a * b * h;
    const Expected e{v, gp_Pnt(0, 0, 15), v * (b * b / 4 + h * h / 12), v * (a * a / 4 + h * h / 12), v * (a * a + b * b) / 4};
    checkMass(elliptic, e, 1e-9, 1e-9);
    const gp_Vec away(-913.7, 704.1, 1000.3);
    checkMass(movedBy(elliptic, away), {e.volume, e.center.Translated(away), e.xx, e.yy, e.zz}, 1e-8, 1e-9);

    const TopoDS_Shape wave = waveSolid();
    auto t0 = std::chrono::steady_clock::now();
    const inspect::MassOfShape m = inspect::massOf(wave);
    const double massMs = msSince(t0);
    t0 = std::chrono::steady_clock::now();
    CHECK(kernel::measureVolume(wave) == m.volume);
    const double volumeMs = msSince(t0);
    CHECK(rel(m.volume, 144000.0) < 1e-9);
    REQUIRE(m.moments);
    // Every vertical line through the prism has the length 30, so about the vertical axis it is as heavy as a box.
    const double off = std::hypot(m.moments->center.X() - 40.0, m.moments->center.Y() - 30.0);
    const double turning = rel(m.moments->inertia(3, 3), 144000.0 * (6400 + 3600) / 12), product = std::abs(m.moments->inertia(1, 2)) / m.moments->inertia(3, 3);
    MESSAGE("free-form prism: " << massMs << " ms, of it the volume " << volumeMs << " ms; centre " << off << " mm, inertia about z " << turning << ", product xy " << product
                                << " relative");
    CHECK(off < 1e-6);
    CHECK(turning < 1e-7);
    CHECK(product < 1e-7);
}

TEST_CASE("inspect geometry: a coil away from the origin is measured as fast as on it, with the same centre and inertia") {
    const TopoDS_Shape onOrigin = coilAt({0, 0, 0});
    REQUIRE(kernel::hasFreeForm(onOrigin));
    const auto measure = [](const TopoDS_Shape& shape, double& ms) {
        const auto t0 = std::chrono::steady_clock::now();
        const inspect::MassOfShape m = inspect::massOf(shape);
        ms = msSince(t0);
        REQUIRE(m.moments);
        return m;
    };
    double originMs = 0.0, volumeMs = 0.0;
    const inspect::MassOfShape atOrigin = measure(onOrigin, originMs);
    {
        const auto t0 = std::chrono::steady_clock::now();
        CHECK(kernel::measureVolume(onOrigin) == atOrigin.volume);
        volumeMs = msSince(t0);
    }

    // Against a fine mesh of the same coil: an independent measurement.
    const mesh::TriangleMesh fine = fineMesh(onOrigin, 0.0005, 0.05);
    const std::optional<mesh::MeshMass> reference = mesh::massOf(fine);
    REQUIRE(reference);
    const gp_Mat& i = atOrigin.moments->inertia;
    const double size = std::max({i(1, 1), i(2, 2), i(3, 3)});
    const double entries[] = {i(1, 1), i(2, 2), i(3, 3), i(1, 2), i(1, 3), i(2, 3)};
    double worst = 0.0;
    for (std::size_t k = 0; k < 6; ++k) worst = std::max(worst, std::abs(entries[k] / atOrigin.volume - reference->inertia[k] / reference->volume) * atOrigin.volume / size);
    const double off = atOrigin.moments->center.Distance(gp_Pnt(reference->center[0], reference->center[1], reference->center[2]));
    MESSAGE("coil on the origin: " << originMs << " ms, of it the volume " << volumeMs << " ms; against " << fine.triangles.size() << " triangles (volume "
                                   << rel(reference->volume, atOrigin.volume) << " relative): centre " << off << " mm, inertia " << worst << " relative");
    CHECK(off < 1e-3);
    CHECK(worst < 1e-3);

    for (const model::Vec3d& origin : {model::Vec3d{50, 40, 0}, model::Vec3d{50, 40, 30}, model::Vec3d{-200, 100, 7}, model::Vec3d{1000, 1000, 1000}}) {
        double ms = 0.0;
        const inspect::MassOfShape away = measure(coilAt(origin), ms);
        const gp_Pnt back = away.moments->center.Translated(gp_Vec(-origin.x, -origin.y, -origin.z));
        const gp_Mat& j = away.moments->inertia;
        double change = 0.0;
        for (int r = 1; r <= 3; ++r)
            for (int c = 1; c <= 3; ++c) change = std::max(change, std::abs(j(r, c) - i(r, c)) / size);
        MESSAGE("coil at " << origin.x << ", " << origin.y << ", " << origin.z << ": " << ms << " ms; centre " << back.Distance(atOrigin.moments->center)
                           << " mm, inertia " << change << " relative from the one on the origin");
        CHECK(ms < 5.0 * originMs + 200.0);
        CHECK(away.volume == doctest::Approx(atOrigin.volume).epsilon(1e-9));
        CHECK(back.Distance(atOrigin.moments->center) < 1e-5);
        CHECK(change < 1e-5);
    }
}

TEST_CASE("inspect geometry: what centre and inertia of free-form bodies cost next to the volume that is measured anyway") {
    // The plate: 100 holes stretched along y, so every wall is a B-spline and both large faces have 100 B-spline rims.
    gp_GTrsf stretch;
    stretch.SetVectorialPart(gp_Mat(1, 0, 0, 0, 1.5, 0, 0, 0, 1));
    const TopoDS_Shape plate = BRepBuilderAPI_GTransform(holedPlate(10, 20, 4, 10), stretch, true).Shape();
    const struct {
        const char* name;
        TopoDS_Shape shape;
    } bodies[] = {{"coil", coilAt({50, 40, 0})}, {"prism with a B-spline top", waveSolid()}, {"plate with 100 elliptic holes", plate}};
    for (const auto& b : bodies) {
        REQUIRE(kernel::hasFreeForm(b.shape));
        auto t0 = std::chrono::steady_clock::now();
        const double volume = kernel::measureVolume(b.shape);
        const double volumeMs = msSince(t0);
        t0 = std::chrono::steady_clock::now();
        const auto moments = inspect::volumeMoments(b.shape, gp_Pnt(50, 40, 0), volume, 300.0);
        const double momentsMs = msSince(t0);
        REQUIRE(moments);
        MESSAGE(std::string(b.name) << ": volume " << volumeMs << " ms, moments " << momentsMs << " ms; the volumes of both rules differ by " << rel((*moments)[0], volume) << " relative");
        CHECK(rel((*moments)[0], volume) < 1e-8);
        CHECK(momentsMs < 2.0 * volumeMs + 200.0);
    }
    const double v = (200.0 * 200.0 - 100 * kPi * 16) * 10 * 1.5;
    const inspect::MassOfShape m = inspect::massOf(plate);
    CHECK(rel(m.volume, v) < 1e-9);
    REQUIRE(m.moments);
    CHECK(m.moments->center.Distance(gp_Pnt(100, 150, 5)) < 1e-8);
}

TEST_CASE("inspect geometry: lengths of edges") {
    const gp_Ax2 at(gp_Pnt(1, 2, 3), gp_Dir(0, 0, 1));
    CHECK(inspect::lengthOf(BRepBuilderAPI_MakeEdge(gp_Pnt(0, 0, 0), gp_Pnt(3, 4, 12)).Edge()) == doctest::Approx(13.0).epsilon(1e-14));
    CHECK(inspect::lengthOf(BRepBuilderAPI_MakeEdge(gp_Circ(at, 10)).Edge()) == doctest::Approx(20 * kPi).epsilon(1e-14));
    CHECK(inspect::lengthOf(BRepBuilderAPI_MakeEdge(gp_Elips(at, 20, 10)).Edge()) == doctest::Approx(ellipsePerimeter(20, 10)).epsilon(1e-12));
    // The pole of a sphere is an edge without a length.
    int poles = 0;
    for (TopExp_Explorer e(BRepPrimAPI_MakeSphere(10).Shape(), TopAbs_EDGE); e.More(); e.Next())
        if (BRep_Tool::Degenerated(TopoDS::Edge(e.Current()))) {
            ++poles;
            CHECK(inspect::lengthOf(TopoDS::Edge(e.Current())) == 0.0);
        }
    CHECK(poles > 0);
}

TEST_CASE("inspect geometry: areas") {
    const inspect::AreaOfShape sphere = inspect::areaOf(BRepPrimAPI_MakeSphere(gp_Pnt(500, 0, 0), 15).Shape());
    CHECK(rel(sphere.area, 4 * kPi * 225) < 1e-12);
    REQUIRE(sphere.center);
    CHECK(sphere.center->Distance(gp_Pnt(500, 0, 0)) < 1e-10);
    // The elliptic cylinder has a B-spline wall: its area is the perimeter times the height, plus the two ellipses.
    gp_GTrsf stretch;
    stretch.SetVectorialPart(gp_Mat(2, 0, 0, 0, 1, 0, 0, 0, 1));
    const inspect::AreaOfShape elliptic = inspect::areaOf(BRepBuilderAPI_GTransform(BRepPrimAPI_MakeCylinder(10, 30).Shape(), stretch, true).Shape());
    CHECK(rel(elliptic.area, ellipsePerimeter(20, 10) * 30 + 2 * kPi * 200) < 1e-8);
    CHECK_FALSE(inspect::areaOf(TopoDS_Shape(BRepBuilderAPI_MakeEdge(gp_Pnt(0, 0, 0), gp_Pnt(1, 0, 0)).Edge())).center);
}

TEST_CASE("inspect geometry: the faces a plane cuts out of a body") {
    const auto cut = [](const TopoDS_Shape& solid, const gp_Pln& plane) {
        const auto faces = inspect::capOf(solid, plane);
        REQUIRE(faces);
        double area = 0.0;
        for (const TopoDS_Face& f : *faces) area += inspect::areaOf(f).area;
        return std::pair{faces->size(), area};
    };
    const auto expect = [](const std::pair<std::size_t, double>& got, std::size_t faces, double area, double tolerance = 1e-10) {
        CHECK(got.first == faces);
        CHECK(rel(got.second, area) < tolerance);
    };
    const gp_Dir x(1, 0, 0), y(0, 1, 0), z(0, 0, 1);
    expect(cut(box(60, 40, 20), gp_Pln(gp_Pnt(0, 0, 10), z)), 1, 2400);
    expect(cut(box(60, 40, 20), gp_Pln(gp_Pnt(13.7, 0, 0), x)), 1, 800);
    // The point of the plane may lie anywhere on it.
    expect(cut(box(60, 40, 20), gp_Pln(gp_Pnt(-90000, 70000, 10), z)), 1, 2400);
    expect(cut(BRepPrimAPI_MakeCylinder(10, 40).Shape(), gp_Pln(gp_Pnt(0, 0, 20), gp_Dir(std::sin(kPi / 6), 0, std::cos(kPi / 6)))), 1, kPi * 100 / std::cos(kPi / 6), 1e-8);
    expect(cut(BRepPrimAPI_MakeSphere(15).Shape(), gp_Pln(gp_Pnt(0, 0, 9), z)), 1, kPi * (225 - 81));
    expect(cut(BRepPrimAPI_MakeTorus(30, 6).Shape(), gp_Pln(gp_Pnt(0, 0, 0), y)), 2, 2 * kPi * 36);
    // A ring is one face with a hole.
    expect(cut(BRepPrimAPI_MakeTorus(30, 6).Shape(), gp_Pln(gp_Pnt(0, 0, 0), z)), 1, kPi * (36.0 * 36.0 - 24.0 * 24.0));
    expect(cut(roundedBox(60, 40, 20, 5), gp_Pln(gp_Pnt(0, 0, 10), z)), 1, 2400 - (4 - kPi) * 25);
    expect(cut(waveSolid(), gp_Pln(gp_Pnt(0, 0, -10), z)), 1, 4800, 1e-6);
    const TopoDS_Shape plate = holedPlate(5, 20, 4, 10);
    expect(cut(plate, gp_Pln(gp_Pnt(0, 0, 5), z)), 1, 100.0 * 100.0 - 25 * kPi * 16);
    // Through the middle of a row of five holes: six pieces.
    expect(cut(plate, gp_Pln(gp_Pnt(50, 0, 0), x)), 6, 5 * 12.0 * 10.0);

    // On a face of the body: that face. Just above it, or far away: nothing, which is no failure.
    expect(cut(box(60, 40, 20), gp_Pln(gp_Pnt(0, 0, 20), z)), 1, 2400);
    CHECK(cut(box(60, 40, 20), gp_Pln(gp_Pnt(0, 0, 20.000001), z)).first == 0);
    CHECK(cut(box(60, 40, 20), gp_Pln(gp_Pnt(0, 0, 500), z)).first == 0);
}

TEST_CASE("inspect geometry: cutting a body leaves it as it was, and stops when it is cancelled") {
    const TopoDS_Shape solid = roundedBox(60, 40, 20, 5);
    std::vector<double> before;
    for (TopExp_Explorer v(solid, TopAbs_VERTEX); v.More(); v.Next()) before.push_back(BRep_Tool::Tolerance(TopoDS::Vertex(v.Current())));
    REQUIRE(inspect::capOf(solid, gp_Pln(gp_Pnt(0, 0, 20), gp_Dir(0, 0, 1))));
    std::vector<double> after;
    for (TopExp_Explorer v(solid, TopAbs_VERTEX); v.More(); v.Next()) after.push_back(BRep_Tool::Tolerance(TopoDS::Vertex(v.Current())));
    CHECK(before == after);

    try {
        (void)inspect::capOf(solid, gp_Pln(gp_Pnt(0, 0, 10), gp_Dir(0, 0, 1)), [] { return true; }, "The cut");
        FAIL("not cancelled");
    } catch (const EngineError& e) {
        CHECK(e.code() == "cancelled");
        CHECK(std::string(e.what()) == "The cut was cancelled.");
    }
}

TEST_CASE("inspect geometry: rays against triangles agree with the kernel's intersector") {
    // Planes only, so the triangles are the body: a plate with two steps, cut from boxes.
    const TopoDS_Shape solid = BRepAlgoAPI_Cut(BRepAlgoAPI_Cut(box(60, 40, 20), box(30, 20, 15, gp_Pnt(10, 10, 8))).Shape(), box(20, 60, 6, gp_Pnt(45, -5, -1))).Shape();
    BRepMesh_IncrementalMesh mesher(solid, 0.05, false, 0.35, false);
    const inspect::TriangleBvh tree(inspect::trianglesOf(solid));
    CHECK(tree.triangles() > 20);
    IntCurvesFace_ShapeIntersector exact;
    exact.Load(solid, 1e-9);

    std::mt19937 random(7);
    std::uniform_real_distribution<double> spread(-1.0, 1.0);
    int hits = 0;
    for (int k = 0; k < 1000; ++k) {
        const gp_Pnt from(30 + 80 * spread(random), 20 + 80 * spread(random), 10 + 80 * spread(random));
        const gp_Pnt to(30 + 35 * spread(random), 20 + 25 * spread(random), 10 + 12 * spread(random));
        const gp_Dir direction(gp_Vec(from, to));
        exact.PerformNearest(gp_Lin(from, direction), 1e-9, 1e6);
        const bool met = exact.IsDone() && exact.NbPnt() > 0;
        const auto hit = tree.nearest(from.XYZ(), direction.XYZ());
        CHECK(hit.has_value() == met);
        CHECK(tree.blocked(from.XYZ(), direction.XYZ()) == met);
        if (met && hit) {
            ++hits;
            CHECK(std::abs(hit->distance - exact.WParameter(1)) < 1e-6);
        }
    }
    CHECK(hits > 300);
    CHECK(hits < 1000);
}

TEST_CASE("inspect geometry: rays along box sides, along edges and from a surface") {
    BRepMesh_IncrementalMesh unused;
    const TopoDS_Shape solid = box(10, 10, 10);
    BRepMesh_IncrementalMesh mesher(solid, 0.05, false, 0.35, false);
    const std::vector<gp_XYZ> corners = inspect::trianglesOf(solid);
    const inspect::TriangleBvh tree(corners);
    REQUIRE(tree.triangles() == 12);
    const gp_XYZ up(0, 0, 1);
    // Down the middle of a square: exactly on the diagonal two triangles share, no gap between them.
    for (const double at : {1.0, 2.5, 5.0, 9.0})
        for (const gp_XYZ& from : {gp_XYZ(at, at, 20), gp_XYZ(at, 10 - at, 20)}) {
            const auto hit = tree.nearest(from, gp_XYZ(0, 0, -1));
            REQUIRE(hit);
            CHECK(hit->distance == doctest::Approx(10.0));
            CHECK(hit->triangle < 12);
        }
    // A point on the top face sees nothing above it; one on the bottom face sees the top, and a point of a side wall looks along it.
    CHECK_FALSE(tree.blocked(gp_XYZ(5, 5, 10.0001), up));
    CHECK(tree.blocked(gp_XYZ(5, 5, 0), up));
    CHECK_FALSE(tree.blocked(gp_XYZ(10.0001, 5, 5), up));
    // Away from the body, also with a direction that is not of unit length: distances are in lengths of the direction.
    CHECK_FALSE(tree.nearest(gp_XYZ(5, 5, 20), up));
    const auto twice = tree.nearest(gp_XYZ(5, 4, 20), gp_XYZ(0, 0, -2));
    REQUIRE(twice);
    CHECK(twice->distance == doctest::Approx(5.0));
    // Without triangles nothing is in the way.
    CHECK_FALSE(inspect::TriangleBvh(std::vector<gp_XYZ>{}).blocked(gp_XYZ(0, 0, 0), up));
}

TEST_CASE("inspect geometry: the tree of a plate with many holes is built and asked quickly") {
    const TopoDS_Shape plate = holedPlate(10, 20, 4, 10);
    BRepMesh_IncrementalMesh mesher(plate, 0.05, false, 20.0 * kPi / 180.0, false);
    std::vector<gp_XYZ> corners = inspect::trianglesOf(plate);
    const std::vector<gp_XYZ> points = corners;
    auto t0 = std::chrono::steady_clock::now();
    const inspect::TriangleBvh tree(std::move(corners));
    const double buildMs = msSince(t0);
    t0 = std::chrono::steady_clock::now();
    int blocked = 0;
    for (const gp_XYZ& p : points) blocked += tree.blocked(p + gp_XYZ(0, 0, 1e-4), gp_XYZ(0, 0, 1)) ? 1 : 0;
    const double askMs = msSince(t0);
    MESSAGE(tree.triangles() << " triangles: tree " << buildMs << " ms, " << points.size() << " rays " << askMs << " ms");
    // Every corner of the lower face and of the lower ends of the holes is under the plate or at the rim of a hole.
    CHECK(blocked > 0);
    CHECK(static_cast<std::size_t>(blocked) < points.size());
    CHECK(buildMs + askMs < 5000.0);

    try {
        (void)inspect::TriangleBvh(std::vector<gp_XYZ>(90000, gp_XYZ(0, 0, 0)), [] { return true; }, "The test");
        FAIL("not cancelled");
    } catch (const EngineError& e) {
        CHECK(e.code() == "cancelled");
    }
}

TEST_CASE("inspect geometry: model.sync sends centre and inertia of every body") {
    Client c;
    const Reply r = c.sync(boxDocument());
    REQUIRE(r.header["outcome"] == "ok");
    const Json b = bodyResult(r, "b1");
    CHECK_FALSE(b.contains("kind"));  // only a mesh body names its kind
    REQUIRE(b.contains("mass"));
    const Json& mass = b["mass"];
    const double v = 60.0 * 40.0 * 10.0;
    CHECK(mass["center"]["x"].get<double>() == doctest::Approx(30.0));
    CHECK(mass["center"]["y"].get<double>() == doctest::Approx(20.0));
    CHECK(mass["center"]["z"].get<double>() == doctest::Approx(5.0));
    CHECK(mass["inertia"]["xx"].get<double>() == doctest::Approx(v * (1600 + 100) / 12).epsilon(1e-10));
    CHECK(mass["inertia"]["yy"].get<double>() == doctest::Approx(v * (3600 + 100) / 12).epsilon(1e-10));
    CHECK(mass["inertia"]["zz"].get<double>() == doctest::Approx(v * (3600 + 1600) / 12).epsilon(1e-10));
    for (const char* product : {"xy", "xz", "yz"}) CHECK(std::abs(mass["inertia"][product].get<double>()) < 1e-6);
}
