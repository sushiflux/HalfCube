// The point planeOfFace gives for a planar face (FacePlane.point): on the face, inside its boundary and away from it, for the
// shapes the old grid search was slow or wrong on (many holes, a ring, an L shape, a thin sliver whose centre lies outside,
// a curved outline), the same point as the old 32 x 32 grid search wherever that found one, and a time that does not grow
// with the number of holes the way the grid search did. The old search is kept here as the reference.
#include "model/shape_tools.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRepClass_FaceClassifier.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepGProp.hxx>
#include <BRepTools.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <ElSLib.hxx>
#include <GProp_GProps.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <gp_Circ.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt2d.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <numbers>
#include <string>
#include <vector>

using namespace hc;

namespace {

using Clock = std::chrono::steady_clock;

// The least distance from the point to the boundary of the face the tests demand: far above the kernel's tolerance (1e-7), below
// half the width of the thinnest sliver here (0.02 mm).
constexpr double kMinClearanceMm = 1e-3;

double msSince(Clock::time_point t0) { return std::chrono::duration<double, std::milli>(Clock::now() - t0).count(); }

// ------------------------------------------------------------------------------------------------ the faces

TopoDS_Wire polygon(const std::vector<gp_Pnt>& points) {
    BRepBuilderAPI_MakePolygon poly;
    for (const gp_Pnt& p : points) poly.Add(p);
    poly.Close();
    REQUIRE(poly.IsDone());
    return poly.Wire();
}

TopoDS_Wire circle(double cx, double cy, double r) {
    BRepBuilderAPI_MakeEdge edge(gp_Circ(gp_Ax2(gp_Pnt(cx, cy, 0.0), gp::DZ()), r));
    REQUIRE(edge.IsDone());
    return BRepBuilderAPI_MakeWire(edge.Edge()).Wire();
}

// A planar face (the z = 0 plane, normal +z) from a counter-clockwise outer wire and counter-clockwise hole wires.
TopoDS_Face faceOf(const TopoDS_Wire& outer, const std::vector<TopoDS_Wire>& holes = {}) {
    BRepBuilderAPI_MakeFace make(gp_Pln(gp::XOY()), outer);
    for (const TopoDS_Wire& h : holes) make.Add(TopoDS::Wire(h.Reversed()));
    REQUIRE(make.IsDone());
    const TopoDS_Face face = make.Face();
    REQUIRE(BRepCheck_Analyzer(face).IsValid());
    return face;
}

TopoDS_Wire squareWire(double side) { return polygon({{0, 0, 0}, {side, 0, 0}, {side, side, 0}, {0, side, 0}}); }

// A square plate of `side` with n x n round holes of radius r on a grid of pitch side / n; odd n puts a hole on the centre.
TopoDS_Face holedSquare(double side, int n, double r) {
    std::vector<TopoDS_Wire> holes;
    for (int i = 0; i < n; ++i)
        for (int j = 0; j < n; ++j) holes.push_back(circle((i + 0.5) * side / n, (j + 0.5) * side / n, r));
    return faceOf(squareWire(side), holes);
}

// A C shape: the ring between radius ri and ro without the wedge of half angle `gap` around the +x axis. Its centre of
// area lies in the middle opening, off the face.
TopoDS_Face cShape(double ro, double ri, double gap) {
    const double a0 = gap, a1 = 2.0 * std::numbers::pi - gap;
    const gp_Ax2 axes(gp::Origin(), gp::DZ());
    const auto at = [](double r, double a) { return gp_Pnt(r * std::cos(a), r * std::sin(a), 0.0); };
    BRepBuilderAPI_MakeWire wire;
    wire.Add(BRepBuilderAPI_MakeEdge(gp_Circ(axes, ro), a0, a1).Edge());
    wire.Add(BRepBuilderAPI_MakeEdge(at(ro, a1), at(ri, a1)).Edge());
    wire.Add(BRepBuilderAPI_MakeEdge(gp_Circ(axes, ri), a0, a1).Edge());
    wire.Add(BRepBuilderAPI_MakeEdge(at(ri, a0), at(ro, a0)).Edge());
    REQUIRE(wire.IsDone());
    return faceOf(wire.Wire());
}

struct Case {
    std::string name;
    TopoDS_Face face;
    bool needsSearch;  // the centre of the face's area is not on the face
};

// ------------------------------------------------------------------------------------------------ the old search

// The grid search planeOfFace did before: the classifier of the kernel built anew for each of up to 32 x 32 grid points, the
// grid point nearest to the centre of area that lies inside the face (the centre itself when that does).
gp_Pnt oldPoint(const TopoDS_Face& face, bool& found) {
    const BRepAdaptor_Surface surface(face, true);
    const gp_Pln pln = surface.Plane();
    GProp_GProps fp;
    BRepGProp::SurfaceProperties(face, fp);
    const gp_Pnt centre = fp.CentreOfMass();
    gp_Pnt point = centre;
    const double tolerance = BRep_Tool::Tolerance(face);
    double u = 0.0, v = 0.0;
    ElSLib::Parameters(pln, centre, u, v);
    found = true;
    if (BRepClass_FaceClassifier(face, gp_Pnt2d(u, v), tolerance).State() == TopAbs_IN) return point;
    found = false;
    double u0 = 0.0, u1 = 0.0, v0 = 0.0, v1 = 0.0;
    BRepTools::UVBounds(face, u0, u1, v0, v1);
    constexpr int kGrid = 32;
    double best = -1.0;
    for (int i = 0; i < kGrid; ++i)
        for (int j = 0; j < kGrid; ++j) {
            const double gu = u0 + (u1 - u0) * (i + 0.5) / kGrid;
            const double gv = v0 + (v1 - v0) * (j + 0.5) / kGrid;
            if (BRepClass_FaceClassifier(face, gp_Pnt2d(gu, gv), tolerance).State() != TopAbs_IN) continue;
            const gp_Pnt candidate = surface.Value(gu, gv);
            const double d = candidate.SquareDistance(centre);
            if (best < 0.0 || d < best) {
                best = d;
                point = candidate;
                found = true;
            }
        }
    return point;
}

// ------------------------------------------------------------------------------------------------ the measures

// The least distance of a point to any edge of the face.
double boundaryDistance(const TopoDS_Face& face, const gp_Pnt& p) {
    BRep_Builder builder;
    TopoDS_Compound edges;
    builder.MakeCompound(edges);
    for (TopExp_Explorer e(face, TopAbs_EDGE); e.More(); e.Next()) builder.Add(edges, e.Current());
    BRepExtrema_DistShapeShape distance(BRepBuilderAPI_MakeVertex(p).Shape(), edges);
    REQUIRE(distance.IsDone());
    return distance.Value();
}

bool isInside(const TopoDS_Face& face, const gp_Pnt& p) {
    const BRepAdaptor_Surface surface(face, true);
    double u = 0.0, v = 0.0;
    ElSLib::Parameters(surface.Plane(), p, u, v);
    return BRepClass_FaceClassifier(face, gp_Pnt2d(u, v), BRep_Tool::Tolerance(face)).State() == TopAbs_IN;
}

std::vector<Case> cases() {
    std::vector<Case> out;
    out.push_back({"1 hole (centre in the hole)", holedSquare(100, 1, 10), true});
    out.push_back({"25 holes (centre in a hole)", holedSquare(100, 5, 5), true});
    out.push_back({"625 holes (centre in a hole)", holedSquare(200, 25, 2), true});
    out.push_back({"annulus 50 / 40", faceOf(circle(0, 0, 50), {circle(0, 0, 40)}), true});
    out.push_back({"L shape", faceOf(polygon({{0, 0, 0}, {100, 0, 0}, {100, 20, 0}, {20, 20, 0}, {20, 100, 0}, {0, 100, 0}})), true});
    // Arms 0.02 wide and 100 long: no cell centre of a 32 x 32 grid falls into them, so the old search gave the centre, off the face.
    out.push_back({"thin L sliver (0.02 wide)", faceOf(polygon({{0, 0, 0}, {100, 0, 0}, {100, 0.02, 0}, {0.02, 0.02, 0}, {0.02, 100, 0}, {0, 100, 0}})), true});
    // Two diagonal strips of 0.03 height meeting at an apex: the centre lies below the apex, off the face.
    out.push_back({"thin chevron (0.03 high)", faceOf(polygon({{0, 0, 0}, {50, 50, 0}, {100, 0, 0}, {100, 0.03, 0}, {50, 50.03, 0}, {0, 0.03, 0}})), true});
    out.push_back({"eccentric ring (curved outline)", faceOf(circle(0, 0, 50), {circle(8, 0, 40)}), true});
    out.push_back({"C shape (curved outline)", cShape(50, 40, 0.2), true});
    out.push_back({"square (centre on the face)", faceOf(squareWire(100)), false});
    return out;
}

} // namespace

TEST_CASE("plane of face: the point lies inside the face and away from its boundary, the same as the old grid search where that found one") {
    std::printf("\n%-34s %6s %9s %9s  %-26s %-26s %s\n", "case", "edges", "old ms", "new ms", "old point", "new point", "clearance old / new");
    for (const Case& c : cases()) {
        CAPTURE(c.name);
        int edges = 0;
        for (TopExp_Explorer e(c.face, TopAbs_EDGE); e.More(); e.Next()) ++edges;

        bool oldFound = false;
        auto t0 = Clock::now();
        const gp_Pnt before = oldPoint(c.face, oldFound);
        const double oldMs = msSince(t0);

        double newMs = 1e30;
        std::optional<protocol::FacePlane> plane;
        for (int run = 0; run < 3; ++run) {
            t0 = Clock::now();
            plane = model::detail::planeOfFace(c.face);
            newMs = std::min(newMs, msSince(t0));
        }
        REQUIRE(plane);
        const gp_Pnt after(plane->point.x, plane->point.y, plane->point.z);
        const double oldClear = oldFound ? boundaryDistance(c.face, before) : -1.0;
        const double newClear = boundaryDistance(c.face, after);
        std::printf("%-34s %6d %9.1f %9.2f  (%9.4f,%9.4f,%4.1f) (%9.4f,%9.4f,%4.1f)  %s / %.5f\n", c.name.c_str(), edges, oldMs, newMs, before.X(), before.Y(),
                    before.Z(), after.X(), after.Y(), after.Z(), oldFound ? std::to_string(oldClear).c_str() : "none (centre off the face)", newClear);

        // The case is what it says: the centre of the face's area is off the face exactly where a search is needed.
        GProp_GProps props;
        BRepGProp::SurfaceProperties(c.face, props);
        CHECK(isInside(c.face, props.CentreOfMass()) == !c.needsSearch);

        // The point lies on the face's plane, inside its boundary and clear of it.
        CHECK(std::abs(after.Z()) < 1e-9);
        CHECK(isInside(c.face, after));
        CHECK(newClear > kMinClearanceMm);

        // Where the old search found a point, the new one is that very point (the nearest grid point inside, or the centre).
        if (oldFound) {
            CHECK(after.Distance(before) < 1e-9);
        } else {
            CHECK_FALSE(isInside(c.face, before));
        }
        // The reversed face (a face as it sits in a solid, facing the other way) gives the same point and the opposite normal.
        const auto flipped = model::detail::planeOfFace(TopoDS::Face(c.face.Reversed()));
        REQUIRE(flipped);
        CHECK(flipped->point.x == doctest::Approx(plane->point.x));
        CHECK(flipped->point.y == doctest::Approx(plane->point.y));
        CHECK(flipped->normal.z == doctest::Approx(-plane->normal.z));
    }
}

TEST_CASE("plane of face: a face with 625 holes gets its point in a fraction of the time the grid search needed") {
    const TopoDS_Face face = holedSquare(200, 25, 2);
    const auto t0 = Clock::now();
    const auto plane = model::detail::planeOfFace(face);
    const double ms = msSince(t0);
    REQUIRE(plane);
    MESSAGE("625 holes: " << ms << " ms (the grid search needed about 1500 ms)");
    // Far above what it takes (a few milliseconds) and far below the 1500 ms of the grid search, so a slow machine does not fail it.
    CHECK(ms < 500.0);
    CHECK(isInside(face, gp_Pnt(plane->point.x, plane->point.y, plane->point.z)));
}
