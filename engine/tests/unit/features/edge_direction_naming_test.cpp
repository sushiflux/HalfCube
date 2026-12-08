// The rules that keep the direction of an edge with its name (naming/edge_direction.hpp), on kernel shapes without a document: an edge is handed
// out the way its name runs, the sense of two curves is told from where they lie along each other, and an edge made from
// scratch runs the way its first face by name goes round it.
#include "features/naming_fixture.hpp"
#include "naming/edge_direction.hpp"

#include <doctest/doctest.h>

#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_Curve.hxx>
#include <NCollection_HArray1.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Elips.hxx>
#include <gp_Pnt.hxx>

#include <vector>

using namespace hc;

namespace {

TopoDS_Edge seg(const gp_Pnt& a, const gp_Pnt& b) { return BRepBuilderAPI_MakeEdge(a, b).Edge(); }
gp_Circ round(double r, double z, bool down) { return gp_Circ(gp_Ax2(gp_Pnt(0, 0, z), gp_Dir(0, 0, down ? -1 : 1)), r); }

TopoDS_Edge spline(std::vector<gp_Pnt> p, bool back) {
    occ::handle<NCollection_HArray1<gp_Pnt>> pts = new NCollection_HArray1<gp_Pnt>(1, static_cast<int>(p.size()));
    for (std::size_t i = 0; i < p.size(); ++i) pts->SetValue(static_cast<int>(i) + 1, p[back ? p.size() - 1 - i : i]);
    GeomAPI_Interpolate ip(pts, false, 1e-9);
    ip.Perform();
    return BRepBuilderAPI_MakeEdge(occ::handle<Geom_Curve>(ip.Curve())).Edge();
}

} // namespace

TEST_CASE("edge direction rules: an edge is handed out the way its name runs, whatever orientation it carries") {
    const TopoDS_Edge e = seg(gp_Pnt(60, 40, 20), gp_Pnt(0, 40, 20));
    for (const TopoDS_Shape& carried : {TopoDS_Shape(e), e.Reversed()})
        for (bool against : {false, true}) {
            model::Named n{"f2:end:l3", carried};
            n.against = against;
            const TopoDS_Edge out = naming::directed(n);
            CHECK(BRep_Tool::Pnt(TopExp::FirstVertex(out, true)).X() == doctest::Approx(against ? 0.0 : 60.0));
            CHECK(BRep_Tool::Pnt(TopExp::LastVertex(out, true)).X() == doctest::Approx(against ? 60.0 : 0.0));
        }
}

TEST_CASE("edge direction rules: the sense of two curves along each other") {
    const gp_Pnt a(0, 0, 0), b(0, 0, 10), longer(0, 0, 15), tilted(0.4, 0, 10);
    CHECK(naming::sameSense(seg(a, b), seg(a, longer)));
    CHECK_FALSE(naming::sameSense(seg(a, b), seg(longer, a)));
    CHECK_FALSE(naming::sameSense(seg(a, b), seg(tilted, a)));
    // The orientation of the edges does not count, only their curves.
    CHECK(naming::sameSense(seg(a, b), TopoDS::Edge(seg(a, longer).Reversed())));

    // Whole circles about one axis, with another radius or height.
    const TopoDS_Edge whole = BRepBuilderAPI_MakeEdge(round(10, 0, false)).Edge();
    CHECK(naming::sameSense(whole, BRepBuilderAPI_MakeEdge(round(12, 3, false)).Edge()));
    CHECK_FALSE(naming::sameSense(whole, BRepBuilderAPI_MakeEdge(round(12, 3, true)).Edge()));
    // A long arc and a short piece at its end: compared where the piece lies, not at the middle of the long one.
    const TopoDS_Edge wide = BRepBuilderAPI_MakeEdge(round(10, 0, false), 0.0, 5.0).Edge();
    CHECK(naming::sameSense(wide, BRepBuilderAPI_MakeEdge(round(10, 0, false), 4.5, 5.0).Edge()));
    CHECK_FALSE(naming::sameSense(wide, BRepBuilderAPI_MakeEdge(round(10, 0, true), -5.0 + 6.283185307179586, -4.5 + 6.283185307179586).Edge()));
    // The same for an ellipse and for splines, one a little beside the other.
    const gp_Elips up(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 20, 10), down(gp_Ax2(gp_Pnt(0, 0, 0.5), gp_Dir(0, 0, -1)), 20, 10);
    CHECK(naming::sameSense(BRepBuilderAPI_MakeEdge(up).Edge(), BRepBuilderAPI_MakeEdge(up).Edge()));
    CHECK_FALSE(naming::sameSense(BRepBuilderAPI_MakeEdge(up).Edge(), BRepBuilderAPI_MakeEdge(down).Edge()));
    const std::vector<gp_Pnt> p{gp_Pnt(0, 0, 0), gp_Pnt(10, 20, 0), gp_Pnt(20, 0, 3), gp_Pnt(10, -10, 5)}, q{gp_Pnt(0, 0, 1), gp_Pnt(10, 21, 1), gp_Pnt(21, 0, 4), gp_Pnt(10, -11, 6)};
    CHECK(naming::sameSense(spline(p, false), spline(q, false)));
    CHECK_FALSE(naming::sameSense(spline(p, false), spline(q, true)));
    // Nothing to compare: an edge without a curve.
    TopoDS_Edge none;
    BRep_Builder().MakeEdge(none);
    CHECK(naming::sameSense(whole, none));
}

TEST_CASE("edge direction rules: an edge that takes over a name runs the way the one before it did") {
    const gp_Pnt a(0, 0, 0), b(0, 0, 10), c(0, 0, 15);
    for (bool against : {false, true})
        for (const TopoDS_Edge& after : {seg(a, c), seg(c, a)}) {
            model::Named before{"f2:lateral:p1", seg(a, b)};
            before.against = against;
            model::Named now{before.name, after};
            now.against = naming::carriedAgainstCurve(before, after);
            const double start = BRep_Tool::Pnt(TopExp::FirstVertex(naming::directed(before), true)).Z(), next = BRep_Tool::Pnt(TopExp::FirstVertex(naming::directed(now), true)).Z();
            CHECK((start < 5) == (next < 5));
        }
}

TEST_CASE("edge direction rules: an edge made from scratch runs the way its first face by name goes round it") {
    model::BodyShape box = testing::naming::namedBox("f1", gp_Pnt(0, 0, 0), gp_Pnt(10, 20, 30));
    naming::directByFaces(box, std::vector<bool>(box.edges.size(), true));
    const auto direction = [&](const char* name) {
        for (const model::Named& n : box.edges)
            if (n.name == name) {
                const TopoDS_Edge e = naming::directed(n);
                return gp_Dir(gp_Vec(BRep_Tool::Pnt(TopExp::FirstVertex(e, true)), BRep_Tool::Pnt(TopExp::LastVertex(e, true))));
            }
        FAIL("no edge " << name);
        return gp_Dir();
    };
    // Seen from outside the face at x = 0 goes round counter-clockwise: at y = 0 it goes up, at y = 20 it comes down.
    CHECK(direction("f1:x0|y0").Z() == doctest::Approx(1.0));
    CHECK(direction("f1:x0|y1").Z() == doctest::Approx(-1.0));
    CHECK(direction("f1:x1|y0").Z() == doctest::Approx(-1.0));
    CHECK(direction("f1:y0|z0").X() == doctest::Approx(1.0));
    // Only the edges asked for are changed.
    model::BodyShape same = box;
    for (model::Named& n : same.edges) n.against = !n.against;
    const std::vector<model::Named> turned = same.edges;
    naming::directByFaces(same, std::vector<bool>(same.edges.size(), false));
    for (std::size_t i = 0; i < turned.size(); ++i) CHECK(same.edges[i].against == turned[i].against);
}
