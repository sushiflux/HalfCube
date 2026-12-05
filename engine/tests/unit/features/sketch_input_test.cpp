// What a step reads from a solved sketch (features/sketch_input.hpp): every kind of curve as a kernel edge on the sketch
// plane, chains of curves as one wire, and the problems of curves that are none or do not join.
#include "features/sketch_input.hpp"
#include "model/document.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRep_Tool.hxx>
#include <GCPnts_AbscissaPoint.hxx>
#include <TopExp.hxx>
#include <TopoDS_Vertex.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <string>

using namespace hc;

namespace {

double lengthOf(const TopoDS_Edge& e) {
    BRepAdaptor_Curve c(e);
    return GCPnts_AbscissaPoint::Length(c, 1e-10);
}

gp_Pnt firstOf(const TopoDS_Edge& e) {
    TopoDS_Vertex a, b;
    TopExp::Vertices(e, a, b, true);
    return BRep_Tool::Pnt(a);
}

// A solved sketch on the xz origin plane (sketch u = +X, v = +Z) with one curve of every kind.
features::SketchStepData sample() {
    features::SketchStepData d;
    d.usable = true;
    protocol::OriginPlaneRef xz;
    xz.plane = "xz";
    d.frame = model::frameOf(xz);
    sketch::Sketch& s = d.solved;
    const auto pt = [&](const char* id, double x, double y) {
        sketch::Point p;
        p.id = id;
        p.x = x;
        p.y = y;
        s.points.push_back(p);
    };
    pt("p1", 0, 0);
    pt("p2", 10, 0);
    pt("p3", 10, 10);
    pt("p4", 50, 50);
    pt("c", 0, 0);
    pt("a0", 10, 0);
    pt("a1", 0, 10);
    pt("e0", 20, 0);
    pt("e1", 0, 10);
    pt("e2", 0, -10);
    pt("s0", 0, 0);
    pt("s1", 10, 10);
    pt("s2", 20, 0);
    const auto line = [&](const char* id, const char* a, const char* b) {
        sketch::Line l;
        l.id = id;
        l.p1 = a;
        l.p2 = b;
        s.lines.push_back(l);
    };
    line("l1", "p1", "p2");
    line("l2", "p2", "p3");
    line("l3", "p3", "p4");
    line("l9", "p4", "p4");  // no length
    sketch::Circle circle;
    circle.id = "k1";
    circle.center = "c";
    circle.radius = 5;
    s.circles.push_back(circle);
    sketch::Arc arc;
    arc.id = "a1";
    arc.center = "c";
    arc.start = "a0";
    arc.end = "a1";
    s.arcs.push_back(arc);
    sketch::Ellipse ellipse;
    ellipse.id = "el";
    ellipse.center = "c";
    ellipse.majorEnd = "e0";
    ellipse.minorEnd = "e1";
    s.ellipses.push_back(ellipse);
    sketch::EllipseArc half;
    half.id = "ea";
    half.center = "c";
    half.majorEnd = "e0";
    half.minorEnd = "e1";
    half.start = "e0";
    half.end = "e2";  // counter-clockwise from +u through +v to -v: three quarters
    s.ellipseArcs.push_back(half);
    sketch::Spline spline;
    spline.id = "sp";
    spline.degree = 2;
    spline.poles = {"s0", "s1", "s2"};
    spline.knots = {0.0, 1.0};
    spline.mults = {3, 3};
    s.splines.push_back(spline);
    sketch::Conic conic;
    conic.id = "co";
    conic.start = "s0";
    conic.apex = "s1";
    conic.end = "s2";
    conic.rho = 0.5;
    s.conics.push_back(conic);
    return d;
}

} // namespace

TEST_CASE("sketch input: every kind of sketch curve becomes an edge on the sketch plane, in its own direction") {
    const features::SketchStepData d = sample();
    const auto edge = [&](const char* id) {
        INFO(id);
        auto e = features::sketchCurveEdge(d, id);
        REQUIRE(e);
        CHECK(e->curve == id);
        return e->edge;
    };
    // A line from p1 to p2 along +X (u of the xz plane); one along v goes up +Z.
    CHECK(lengthOf(edge("l1")) == doctest::Approx(10.0));
    const gp_Pnt up = firstOf(edge("l2"));
    CHECK(up.X() == doctest::Approx(10.0));
    CHECK(up.Z() == doctest::Approx(0.0));
    CHECK(lengthOf(edge("k1")) == doctest::Approx(2.0 * std::numbers::pi * 5.0));
    // An arc's radius is |start - center|: a quarter of radius 10.
    CHECK(lengthOf(edge("a1")) == doctest::Approx(std::numbers::pi * 10.0 / 2.0));
    const double ellipse = lengthOf(edge("el"));
    CHECK(ellipse > 2.0 * std::numbers::pi * 10.0);
    CHECK(ellipse < 2.0 * std::numbers::pi * 20.0);
    CHECK(lengthOf(edge("ea")) == doctest::Approx(ellipse * 0.75).epsilon(1e-6));
    // The spline and the conic (a rational quadratic with the middle weight rho / (1 - rho) = 1: the same parabola).
    CHECK(lengthOf(edge("sp")) == doctest::Approx(lengthOf(edge("co"))).epsilon(1e-9));
    CHECK(firstOf(edge("sp")).Distance(gp_Pnt(0, 0, 0)) < 1e-9);

    // Nothing for what is no curve or has no length.
    CHECK_FALSE(features::sketchCurveEdge(d, "p1"));
    CHECK_FALSE(features::sketchCurveEdge(d, "l9"));
    CHECK_FALSE(features::sketchCurveEdge(d, "missing"));
}

TEST_CASE("sketch input: curves joined at their ends are one wire; others are reference_unsuitable naming them") {
    const features::SketchStepData d = sample();
    const auto chain = features::sketchWire(d, "f1", {"l1", "l2", "l3"}, "Sweep f5");
    REQUIRE(chain.wire);
    CHECK_FALSE(chain.problem);
    CHECK(chain.edges.size() == 3);

    // l1 and l3 do not meet.
    const auto apart = features::sketchWire(d, "f1", {"l1", "l3"}, "Sweep f5");
    CHECK_FALSE(apart.wire);
    REQUIRE(apart.problem);
    CHECK(apart.problem->code == "reference_unsuitable");
    CHECK(apart.problem->refs == std::vector<std::string>{"l1", "l3"});
    CHECK(apart.problem->message.find("Sweep f5: the curves l1, l3 of sketch f1 do not form one chain") == 0);

    const auto point = features::sketchWire(d, "f1", {"l1", "p2"}, "Sweep f5");
    REQUIRE(point.problem);
    CHECK(point.problem->code == "reference_unsuitable");
    CHECK(point.problem->refs == std::vector<std::string>{"p2"});

    const auto none = features::sketchWire(d, "f1", {}, "Sweep f5");
    REQUIRE(none.problem);
    CHECK(none.problem->refs == std::vector<std::string>{"f1"});
}
