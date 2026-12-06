// The shared geometry of the Block 6 construction definitions (features/datum_geometry.hpp), without a document: the cases the
// plan measured in its spike (Block 6 plan, section 7) with the numbers found there. The foot on a face takes round surfaces
// whole and refuses a foot that is no perpendicular (a point beyond a free-form face), the foot on a curve says when the point lies
// beyond its end, a position along a chain follows the chain's direction (a reversed curve in it, flip, a kink), lines and circles
// cross as whole curves and B-splines only within their edges, and a line in a plane is told apart from a parallel one.
#include "features/datum_geometry.hpp"

#include <doctest/doctest.h>

#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <GC_MakeArcOfCircle.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <GeomAPI_PointsToBSplineSurface.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_BSplineSurface.hxx>
#include <Geom_TrimmedCurve.hxx>
#include <NCollection_Array2.hxx>
#include <NCollection_HArray1.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Vertex.hxx>
#include <BRep_Tool.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Vec.hxx>

#include <cmath>
#include <numbers>
#include <vector>

using namespace hc;
using namespace hc::features;

namespace {

constexpr double kPi = std::numbers::pi;

TopoDS_Edge seg(const gp_Pnt& a, const gp_Pnt& b) { return BRepBuilderAPI_MakeEdge(a, b).Edge(); }
TopoDS_Edge reversed(const TopoDS_Edge& e) { return TopoDS::Edge(e.Reversed()); }
TopoDS_Edge circle(double r, const gp_Pnt& centre = gp_Pnt(0, 0, 0), const gp_Dir& axis = gp_Dir(0, 0, 1)) {
    return BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(centre, axis), r)).Edge();
}

occ::handle<Geom_Curve> interpolate(const std::vector<gp_Pnt>& p) {
    occ::handle<NCollection_HArray1<gp_Pnt>> pts = new NCollection_HArray1<gp_Pnt>(1, static_cast<int>(p.size()));
    for (std::size_t i = 0; i < p.size(); ++i) pts->SetValue(static_cast<int>(i) + 1, p[i]);
    GeomAPI_Interpolate ip(pts, false, 1e-9);
    ip.Perform();
    return ip.Curve();
}
TopoDS_Edge spline(const std::vector<gp_Pnt>& p) { return BRepBuilderAPI_MakeEdge(interpolate(p)).Edge(); }

TopoDS_Face firstFace(const TopoDS_Shape& s, GeomAbs_SurfaceType type) {
    for (TopExp_Explorer x(s, TopAbs_FACE); x.More(); x.Next())
        if (BRepAdaptor_Surface(TopoDS::Face(x.Current())).GetType() == type) return TopoDS::Face(x.Current());
    FAIL("no face of the type");
    return {};
}

// A wavy free-form face over 80 x 60 mm (a B-spline through 17 x 13 points).
double waveZ(double x, double y) { return 6.0 * std::sin(x / 14.0) * std::cos(y / 11.0) + 0.02 * x * y / 10.0; }
TopoDS_Face waveFace() {
    NCollection_Array2<gp_Pnt> pts(1, 17, 1, 13);
    for (int i = 1; i <= 17; ++i)
        for (int j = 1; j <= 13; ++j) {
            const double x = (i - 1) * 5.0, y = (j - 1) * 5.0;
            pts.SetValue(i, j, gp_Pnt(x, y, waveZ(x, y)));
        }
    GeomAPI_PointsToBSplineSurface approx(pts, 3, 8, GeomAbs_C2, 1e-6);
    return BRepBuilderAPI_MakeFace(approx.Surface(), 1e-7).Face();
}

void checkPoint(const gp_Pnt& p, double x, double y, double z, double tol = 1e-9) {
    INFO("point (" << p.X() << ", " << p.Y() << ", " << p.Z() << ") against (" << x << ", " << y << ", " << z << ")");
    CHECK(p.Distance(gp_Pnt(x, y, z)) <= tol);
}
void checkDir(const gp_Dir& d, double x, double y, double z, double tolRad = 1e-12) {
    INFO("direction (" << d.X() << ", " << d.Y() << ", " << d.Z() << ") against (" << x << ", " << y << ", " << z << ")");
    CHECK(d.Angle(gp_Dir(x, y, z)) <= tolRad);
}

protocol::PathPosition fraction(double t) {
    protocol::PathFractionPosition p;
    p.fraction.value = t;
    return p;
}
protocol::PathPosition distance(double mm) {
    protocol::PathDistancePosition p;
    p.distance.value = mm;
    p.distance.unit = "mm";
    return p;
}

// Line (0,0,0)-(40,0,0), quarter arc r 20 around (40,20,0) to (60,20,0), spline on to (90,50,10): the spike's path.
std::vector<TopoDS_Edge> testPath() {
    const occ::handle<Geom_TrimmedCurve> arc =
        GC_MakeArcOfCircle(gp_Pnt(40, 0, 0), gp_Pnt(40 + 20 * std::sin(kPi / 4), 20 - 20 * std::cos(kPi / 4), 0), gp_Pnt(60, 20, 0)).Value();
    return {seg(gp_Pnt(0, 0, 0), gp_Pnt(40, 0, 0)), BRepBuilderAPI_MakeEdge(arc).Edge(), spline({gp_Pnt(60, 20, 0), gp_Pnt(65, 35, 4), gp_Pnt(90, 50, 10)})};
}

} // namespace

// ------------------------------------------------------------------------------------------------ curve direction

TEST_CASE("datum geometry: a body edge runs along its own curve, whatever orientation it carries") {
    const TopoDS_Edge e = seg(gp_Pnt(60, 40, 20), gp_Pnt(0, 40, 20));
    for (const TopoDS_Edge& carried : {e, reversed(e)}) {
        const TopoDS_Edge own = datum::curveOwnDirection(carried);
        CHECK(own.Orientation() == TopAbs_FORWARD);
        checkPoint(BRep_Tool::Pnt(TopExp::FirstVertex(own, true)), 60, 40, 20);
        checkPoint(BRep_Tool::Pnt(TopExp::LastVertex(own, true)), 0, 40, 20);
    }
}

// ------------------------------------------------------------------------------------------------ foot on a face

TEST_CASE("datum geometry: the foot on a cylinder, cone, sphere and torus is the perpendicular with the exact normal") {
    const TopoDS_Face cyl = firstFace(BRepPrimAPI_MakeCylinder(20, 40).Shape(), GeomAbs_Cylinder);
    const double a30 = kPi / 6;
    auto foot = datum::footOnFace(cyl, gp_Pnt(26 * std::cos(a30), 26 * std::sin(a30), 17));
    REQUIRE(foot);
    checkPoint(foot->point, 20 * std::cos(a30), 20 * std::sin(a30), 17);
    checkDir(foot->normal, std::cos(a30), std::sin(a30), 0);
    CHECK(foot->distance == doctest::Approx(6.0));

    // Cone: base radius 20, top radius 8, height 30; the normal leans up by atan(12/30).
    const TopoDS_Face cone = firstFace(BRepPrimAPI_MakeCone(20, 8, 30).Shape(), GeomAbs_Cone);
    foot = datum::footOnFace(cone, gp_Pnt(25 * std::cos(1.92), 25 * std::sin(1.92), 12));
    REQUIRE(foot);
    const double lean = std::atan2(12.0, 30.0);
    checkDir(foot->normal, std::cos(1.92) * std::cos(lean), std::sin(1.92) * std::cos(lean), std::sin(lean), 1e-12);

    // Sphere r 15 around (5, -3, 2), a point inside it: the normal points out from the centre through the point.
    const TopoDS_Face sphere = firstFace(BRepPrimAPI_MakeSphere(gp_Pnt(5, -3, 2), 15).Shape(), GeomAbs_Sphere);
    foot = datum::footOnFace(sphere, gp_Pnt(9, 1, 7));
    REQUIRE(foot);
    const gp_Dir out(gp_Vec(gp_Pnt(5, -3, 2), gp_Pnt(9, 1, 7)));
    checkDir(foot->normal, out.X(), out.Y(), out.Z());
    CHECK(foot->point.Distance(gp_Pnt(5, -3, 2)) == doctest::Approx(15.0));

    // Torus 30 / 6, outer side.
    const TopoDS_Face torus = firstFace(BRepPrimAPI_MakeTorus(30, 6).Shape(), GeomAbs_Torus);
    foot = datum::footOnFace(torus, gp_Pnt(38, 10, 3));
    REQUIRE(foot);
    const gp_Dir radial(foot->point.X(), foot->point.Y(), 0);
    const gp_Dir ring(gp_Vec(gp_Pnt(30 * radial.X(), 30 * radial.Y(), 0), foot->point));
    checkDir(foot->normal, ring.X(), ring.Y(), ring.Z());
    CHECK(gp_Vec(foot->point, gp_Pnt(38, 10, 3)).Crossed(gp_Vec(foot->normal)).Magnitude() < 1e-12);
}

TEST_CASE("datum geometry: round faces count whole: a point above the cylinder's top has its foot on the extension, the nearer one") {
    const TopoDS_Face cyl = firstFace(BRepPrimAPI_MakeCylinder(20, 40).Shape(), GeomAbs_Cylinder);
    const auto foot = datum::footOnFace(cyl, gp_Pnt(30, 0, 70));
    REQUIRE(foot);
    checkPoint(foot->point, 20, 0, 70);
    checkDir(foot->normal, 1, 0, 0);
}

TEST_CASE("datum geometry: no foot on the axis of a cylinder, at the centre of a sphere, or beyond the edge of a free-form face") {
    const TopoDS_Face cyl = firstFace(BRepPrimAPI_MakeCylinder(20, 40).Shape(), GeomAbs_Cylinder);
    CHECK_FALSE(datum::footOnFace(cyl, gp_Pnt(0, 0, 10)));
    const TopoDS_Face sphere = firstFace(BRepPrimAPI_MakeSphere(gp_Pnt(5, -3, 2), 15).Shape(), GeomAbs_Sphere);
    CHECK_FALSE(datum::footOnFace(sphere, gp_Pnt(5, -3, 2)));
    // The kernel answers a point of the face's boundary 17.55 mm away; it is no perpendicular.
    const TopoDS_Face wave = waveFace();
    CHECK_FALSE(datum::footOnFace(wave, gp_Pnt(95, 30, 0)));
    // Above the face: a perpendicular foot, 3 mm below the point's height or less.
    for (double x : {7.0, 23.0, 41.0, 66.0})
        for (double y : {4.0, 29.0, 53.0}) {
            INFO(x << ", " << y);
            const gp_Pnt p(x, y, waveZ(x, y) + 3.0);
            const auto foot = datum::footOnFace(wave, p);
            REQUIRE(foot);
            CHECK(gp_Vec(foot->point, p).Crossed(gp_Vec(foot->normal)).Magnitude() < 1e-9);
            CHECK(foot->distance <= 3.0 + 1e-6);
        }
}

TEST_CASE("datum geometry: the foot on a plane face is the plane's own, also beyond the face") {
    const TopoDS_Face top = firstFace(BRepPrimAPI_MakeCylinder(20, 40).Shape(), GeomAbs_Plane);
    const auto foot = datum::footOnFace(top, gp_Pnt(100, -50, 55));
    REQUIRE(foot);
    CHECK((std::abs(foot->point.Z() - 40.0) < 1e-9 || std::abs(foot->point.Z()) < 1e-9));
    checkPoint(foot->point, 100, -50, foot->point.Z());
}

// ------------------------------------------------------------------------------------------------ foot on a curve

TEST_CASE("datum geometry: the foot on a curve, its tangent in the edge's direction, and a point beyond the end") {
    const TopoDS_Edge line = seg(gp_Pnt(0, 0, 0), gp_Pnt(60, 0, 0));
    auto foot = datum::footOnCurve(line, gp_Pnt(20, 10, 5));
    REQUIRE(foot);
    checkPoint(foot->point, 20, 0, 0);
    checkDir(foot->tangent, 1, 0, 0);
    CHECK(foot->perpendicular);
    foot = datum::footOnCurve(reversed(line), gp_Pnt(20, 10, 5));
    REQUIRE(foot);
    checkDir(foot->tangent, -1, 0, 0);
    // Beyond the end: the foot is the end, and the point is not on the plane perpendicular to the line there (60 mm off in the spike).
    foot = datum::footOnCurve(line, gp_Pnt(120, 0, 30));
    REQUIRE(foot);
    checkPoint(foot->point, 60, 0, 0);
    CHECK_FALSE(foot->perpendicular);
    // Circle r 10: a point outside it, and its centre, where every point of the circle is nearest.
    foot = datum::footOnCurve(circle(10), gp_Pnt(0, 30, 4));
    REQUIRE(foot);
    checkPoint(foot->point, 0, 10, 0);
    checkDir(foot->tangent, -1, 0, 0);
    CHECK(foot->perpendicular);
    CHECK_FALSE(datum::footOnCurve(circle(10), gp_Pnt(0, 0, 0)));
}

// ------------------------------------------------------------------------------------------------ along a chain

TEST_CASE("datum geometry: along a path of a line, an arc and a spline, by share of its length and by distance") {
    const std::vector<TopoDS_Edge> path = testPath();
    const double arcLength = 20 * kPi / 2;
    const datum::ChainPosition start = datum::onChain(path, fraction(0.0), false);
    REQUIRE(start.at);
    const double L = start.length;
    CHECK(L == doctest::Approx(118.460004163).epsilon(1e-9));
    checkPoint(start.at->Location(), 0, 0, 0);
    checkDir(start.at->Direction(), 1, 0, 0);
    for (double t : {0.2, 0.5}) {
        INFO(t);
        const auto p = datum::onChain(path, fraction(t), false);
        REQUIRE(p.at);
        const double s = t * L;
        if (s <= 40) {
            checkPoint(p.at->Location(), s, 0, 0, 1e-12);
            checkDir(p.at->Direction(), 1, 0, 0);
        } else {
            REQUIRE(s <= 40 + arcLength);
            const double phi = (s - 40) / 20;
            checkPoint(p.at->Location(), 40 + 20 * std::sin(phi), 20 - 20 * std::cos(phi), 0, 1e-9);
            checkDir(p.at->Direction(), std::cos(phi), std::sin(phi), 0, 1e-9);
        }
    }
    const auto end = datum::onChain(path, fraction(1.0), false);
    REQUIRE(end.at);
    checkPoint(end.at->Location(), 90, 50, 10, 1e-9);
    // The same place by distance; at the line/arc joint the tangent is the line's (G1 there).
    const auto byDistance = datum::onChain(path, distance(0.2 * L), false);
    REQUIRE(byDistance.at);
    checkPoint(byDistance.at->Location(), 0.2 * L, 0, 0, 1e-9);
    const auto joint = datum::onChain(path, distance(40.0), false);
    REQUIRE(joint.at);
    checkPoint(joint.at->Location(), 40, 0, 0, 1e-9);
    checkDir(joint.at->Direction(), 1, 0, 0, 1e-9);
}

TEST_CASE("datum geometry: a position off the path is refused before the kernel, and the path keeps its length") {
    const std::vector<TopoDS_Edge> path = testPath();
    for (const auto& off : {fraction(1.0000001), fraction(-0.001), distance(-1.0), distance(118.47)}) {
        const auto p = datum::onChain(path, off, false);
        CHECK_FALSE(p.at);
        CHECK(p.length == doctest::Approx(118.460004163).epsilon(1e-9));
    }
    CHECK_FALSE(datum::onChain({}, fraction(0.5), false).at);
}

TEST_CASE("datum geometry: a reversed curve in the chain, flip, a kink and a closed circle") {
    // A line and a line that the chain runs against (it goes from (40, 0) up to (40, 30)): length 70.
    const std::vector<TopoDS_Edge> bent{seg(gp_Pnt(0, 0, 0), gp_Pnt(40, 0, 0)), reversed(seg(gp_Pnt(40, 30, 0), gp_Pnt(40, 0, 0)))};
    auto p = datum::onChain(bent, fraction(0.75), false);
    REQUIRE(p.at);
    CHECK(p.length == doctest::Approx(70.0));
    checkPoint(p.at->Location(), 40, 12.5, 0);
    checkDir(p.at->Direction(), 0, 1, 0);
    // Flipped: the chain starts at (40, 30) and runs back.
    p = datum::onChain(bent, fraction(0.25), true);
    REQUIRE(p.at);
    checkPoint(p.at->Location(), 40, 12.5, 0);
    checkDir(p.at->Direction(), 0, -1, 0);
    // Exactly at the kink: the direction it arrives in (the curve before), both ways round.
    p = datum::onChain(bent, distance(40.0), false);
    REQUIRE(p.at);
    checkPoint(p.at->Location(), 40, 0, 0);
    checkDir(p.at->Direction(), 1, 0, 0);
    p = datum::onChain(bent, distance(30.0), true);
    REQUIRE(p.at);
    checkPoint(p.at->Location(), 40, 0, 0);
    checkDir(p.at->Direction(), 0, -1, 0);
    // A closed circle r 10: 0 and 1 meet, a quarter is a quarter turn from the seam.
    const std::vector<TopoDS_Edge> ring{circle(10)};
    const auto c0 = datum::onChain(ring, fraction(0.0), false), c1 = datum::onChain(ring, fraction(1.0), false), cq = datum::onChain(ring, fraction(0.25), false);
    REQUIRE(c0.at.has_value());
    REQUIRE(c1.at.has_value());
    REQUIRE(cq.at.has_value());
    CHECK(c0.at->Location().Distance(c1.at->Location()) < 1e-9);
    checkPoint(cq.at->Location(), 0, 10, 0, 1e-9);
}

// ------------------------------------------------------------------------------------------------ two curves

TEST_CASE("datum geometry: two curves meeting at a corner, crossing in 3D, and crossing only when extended") {
    auto x = datum::curveIntersections(seg(gp_Pnt(0, 0, 0), gp_Pnt(60, 0, 0)), seg(gp_Pnt(0, 0, 0), gp_Pnt(0, 40, 0)));
    REQUIRE(x.points.size() == 1);
    checkPoint(x.points[0], 0, 0, 0);
    x = datum::curveIntersections(seg(gp_Pnt(-10, 2, -3), gp_Pnt(30, 2, 17)), seg(gp_Pnt(10, -20, 7), gp_Pnt(10, 20, 7)));
    REQUIRE(x.points.size() == 1);
    checkPoint(x.points[0], 10, 2, 7);
    // Lines count whole (F-B6-3): the two segments are 20.6 mm apart, their lines cross.
    x = datum::curveIntersections(seg(gp_Pnt(0, 0, 0), gp_Pnt(10, 0, 0)), seg(gp_Pnt(30, 5, 0), gp_Pnt(30, 20, 0)));
    REQUIRE(x.points.size() == 1);
    checkPoint(x.points[0], 30, 0, 0);
}

TEST_CASE("datum geometry: skew lines and parallel lines have no point, with their distance") {
    auto x = datum::curveIntersections(seg(gp_Pnt(0, 0, 0), gp_Pnt(60, 0, 0)), seg(gp_Pnt(30, -20, 5), gp_Pnt(30, 20, 5)));
    CHECK(x.points.empty());
    CHECK_FALSE(x.parallel);
    CHECK(x.distance == doctest::Approx(5.0));
    x = datum::curveIntersections(seg(gp_Pnt(0, 0, 0), gp_Pnt(60, 0, 0)), seg(gp_Pnt(0, 10, 0), gp_Pnt(60, 10, 0)));
    CHECK(x.points.empty());
    CHECK(x.parallel);
    CHECK(x.distance == doctest::Approx(10.0));
}

TEST_CASE("datum geometry: a line through a circle: four extrema, two crossings, ordered along the first curve") {
    const double h = std::sqrt(225.0 - 9.0);
    const TopoDS_Edge line = seg(gp_Pnt(-30, 3, 0), gp_Pnt(30, 3, 0));
    auto x = datum::curveIntersections(line, circle(15));
    REQUIRE(x.points.size() == 2);
    checkPoint(x.points[0], -h, 3, 0);
    checkPoint(x.points[1], h, 3, 0);
    // The other way along the line: the other order.
    x = datum::curveIntersections(reversed(line), circle(15));
    REQUIRE(x.points.size() == 2);
    checkPoint(x.points[0], h, 3, 0);
    checkPoint(x.points[1], -h, 3, 0);
    // A segment that ends inside the circle still crosses it twice as a whole line.
    x = datum::curveIntersections(seg(gp_Pnt(-30, 3, 0), gp_Pnt(0, 3, 0)), circle(15));
    CHECK(x.points.size() == 2);
}

TEST_CASE("datum geometry: B-splines cross only within their edges") {
    const TopoDS_Edge s1 = spline({gp_Pnt(0, 0, 0), gp_Pnt(10, 5, 0), gp_Pnt(20, 0, 3)});
    const TopoDS_Edge s2 = spline({gp_Pnt(5, -5, 2), gp_Pnt(10, 5, 0), gp_Pnt(12, 15, -1)});
    auto x = datum::curveIntersections(s1, s2);
    REQUIRE(x.points.size() == 1);
    checkPoint(x.points[0], 10, 5, 0, 1e-7);
    // A whole line beyond the spline's end: no crossing, the distance from the end (20, 0, 3) to the line x = 30, z = 3.
    x = datum::curveIntersections(s1, seg(gp_Pnt(30, -5, 3), gp_Pnt(30, 5, 3)));
    CHECK(x.points.empty());
    CHECK(x.distance == doctest::Approx(10.0).epsilon(1e-6));
}

// ------------------------------------------------------------------------------------------------ a curve and a plane

TEST_CASE("datum geometry: a curve crossing a plane; a line in the plane is told apart from a parallel one") {
    const gp_Pln z4(gp_Pnt(0, 0, 4), gp_Dir(0, 0, 1));
    auto x = datum::curvePlaneIntersections(seg(gp_Pnt(0, 0, 0), gp_Pnt(10, 5, 20)), z4);
    REQUIRE(x.points.size() == 1);
    checkPoint(x.points[0], 2, 1, 4);
    // The whole line: it ends before the plane and still crosses it.
    x = datum::curvePlaneIntersections(seg(gp_Pnt(0, 0, 0), gp_Pnt(10, 5, 2)), z4);
    REQUIRE(x.points.size() == 1);
    checkPoint(x.points[0], 20, 10, 4);
    // A spline only within its edge.
    const TopoDS_Edge s = spline({gp_Pnt(0, 0, -10), gp_Pnt(5, 8, 0), gp_Pnt(15, 3, 12)});
    x = datum::curvePlaneIntersections(s, gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)));
    REQUIRE(x.points.size() == 1);
    checkPoint(x.points[0], 5, 8, 0, 1e-9);
    CHECK(datum::curvePlaneIntersections(s, gp_Pln(gp_Pnt(0, 0, 50), gp_Dir(0, 0, 1))).points.empty());
    // A circle crosses twice.
    x = datum::curvePlaneIntersections(circle(10, gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0)), gp_Pln(gp_Pnt(0, 0, 5), gp_Dir(0, 0, 1)));
    REQUIRE(x.points.size() == 2);
    for (const gp_Pnt& p : x.points) CHECK(std::abs(std::abs(p.X()) - std::sqrt(75.0)) < 1e-9);
    CHECK(x.points[0].X() * x.points[1].X() < 0);
    // Parallel, and in the plane (the kernel answers both with no point).
    x = datum::curvePlaneIntersections(seg(gp_Pnt(0, 0, 0), gp_Pnt(10, 0, 0)), z4);
    CHECK(x.points.empty());
    CHECK(x.parallel);
    CHECK_FALSE(x.inPlane);
    x = datum::curvePlaneIntersections(seg(gp_Pnt(0, 0, 4), gp_Pnt(10, 0, 4)), z4);
    CHECK(x.points.empty());
    CHECK(x.inPlane);
    CHECK_FALSE(x.parallel);
}
