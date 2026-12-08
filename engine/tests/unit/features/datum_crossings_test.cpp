// The crossings of two curves and of a curve and a plane (features/datum_geometry.hpp) against a count that uses no solver: random wavy splines,
// conics and lines in one plane, drawn as fine polylines whose segments are tested one by one. Every crossing has to be found, whichever of the two
// curves is the first, because a missed one gives all later ones another number. Then curves that only just touch, which count once, and pairs of
// closed curves that turn steadily, whose first crossing may not change sides.
#include "features/datum_geometry.hpp"

#include <doctest/doctest.h>

#include <BRepAdaptor_Curve.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRep_Tool.hxx>
#include <Geom_BSplineCurve.hxx>
#include <NCollection_Array1.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Elips.hxx>
#include <gp_Hypr.hxx>
#include <gp_Parab.hxx>
#include <gp_Pln.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <functional>
#include <numbers>
#include <optional>
#include <random>
#include <string>
#include <vector>

using namespace hc;
namespace datum = hc::features::datum;

namespace {

constexpr double kPi = std::numbers::pi;

TopoDS_Edge reversed(const TopoDS_Edge& e) { return TopoDS::Edge(e.Reversed()); }
TopoDS_Edge seg(const gp_Pnt& a, const gp_Pnt& b) { return BRepBuilderAPI_MakeEdge(a, b).Edge(); }
TopoDS_Edge circle(double r, const gp_Pnt& at = gp_Pnt(0, 0, 0), const gp_Dir& n = gp_Dir(0, 0, 1)) { return BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(at, n), r)).Edge(); }

// A clamped cubic B-spline with even knots; closed when the first and the last pole are the same point.
TopoDS_Edge spline(const std::vector<gp_Pnt>& poles) {
    constexpr int kDegree = 3;
    const int n = static_cast<int>(poles.size()), spans = n - kDegree;
    NCollection_Array1<gp_Pnt> p(1, n);
    for (int i = 1; i <= n; ++i) p(i) = poles[static_cast<std::size_t>(i - 1)];
    NCollection_Array1<double> knots(1, spans + 1);
    NCollection_Array1<int> mults(1, spans + 1);
    for (int i = 1; i <= spans + 1; ++i) {
        knots(i) = static_cast<double>(i - 1) / spans;
        mults(i) = i == 1 || i == spans + 1 ? kDegree + 1 : 1;
    }
    const occ::handle<Geom_BSplineCurve> c = new Geom_BSplineCurve(p, knots, mults, kDegree);
    return BRepBuilderAPI_MakeEdge(occ::handle<Geom_Curve>(c)).Edge();
}

// Where two curves in the plane z = 0 cross, along the first: every segment of one polyline against every segment of the other. Nothing when
// the answer depends on how fine the polylines are (a pair that nearly touches).
std::optional<std::vector<gp_Pnt>> counted(const TopoDS_Edge& first, const TopoDS_Edge& second) {
    const auto at = [&](int n, int m) {
        const auto points = [](const TopoDS_Edge& e, int parts) {
            const BRepAdaptor_Curve c(e);
            std::vector<gp_Pnt> out;
            // A little off the ends of even steps, so a corner of one polyline does not fall onto the other.
            for (int i = 0; i <= parts; ++i) out.push_back(c.Value(c.FirstParameter() + (c.LastParameter() - c.FirstParameter()) * i / parts));
            return out;
        };
        const std::vector<gp_Pnt> a = points(first, n), b = points(second, BRepAdaptor_Curve(second).GetType() == GeomAbs_Line ? 1 : m);
        std::vector<gp_Pnt> out;
        for (std::size_t i = 0; i + 1 < a.size(); ++i) {
            const double x0 = std::min(a[i].X(), a[i + 1].X()), x1 = std::max(a[i].X(), a[i + 1].X());
            for (std::size_t k = 0; k + 1 < b.size(); ++k) {
                if (std::max(b[k].X(), b[k + 1].X()) < x0 || std::min(b[k].X(), b[k + 1].X()) > x1) continue;
                const auto side = [](const gp_Pnt& p, const gp_Pnt& q, const gp_Pnt& r) { return (q.X() - p.X()) * (r.Y() - p.Y()) - (q.Y() - p.Y()) * (r.X() - p.X()); };
                const double s0 = side(b[k], b[k + 1], a[i]), s1 = side(b[k], b[k + 1], a[i + 1]);
                const double t0 = side(a[i], a[i + 1], b[k]), t1 = side(a[i], a[i + 1], b[k + 1]);
                if ((s0 < 0) == (s1 < 0) || (t0 < 0) == (t1 < 0)) continue;
                const double t = s0 / (s0 - s1);
                out.push_back(gp_Pnt(a[i].XYZ() * (1 - t) + a[i + 1].XYZ() * t));
            }
        }
        return out;
    };
    const std::vector<gp_Pnt> coarse = at(1201, 1103), fine = at(2411, 2203);
    if (coarse.size() != fine.size()) return std::nullopt;
    for (std::size_t i = 0; i < fine.size(); ++i) {
        if (coarse[i].Distance(fine[i]) > 0.05) return std::nullopt;
        for (std::size_t k = 0; k < i; ++k)
            if (fine[i].Distance(fine[k]) < 0.2) return std::nullopt;
    }
    return fine;
}

struct Random {
    std::mt19937 bits{20261207};  // its output is fixed by the standard, unlike that of the distributions
    double operator()(double from, double to) { return from + (to - from) * (static_cast<double>(bits()) / 4294967296.0); }
};

// Both orders of a pair, also turned and moved out of the plane of the polylines; failures are counted per kind so one message names all of them.
struct Tally {
    std::string name;
    int pairs = 0, wrong = 0, crossings = 0;
    std::string first{};  // the first wrong answer

    void pair(const TopoDS_Edge& a, const TopoDS_Edge& b) {
        const auto want = counted(a, b);
        if (!want) return;
        gp_Trsf turn, shift;
        turn.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(1, 2, -0.5)), 0.7);
        shift.SetTranslation(gp_Vec(12, -7, 31));
        const gp_Trsf placed = shift * turn;
        ++pairs;
        crossings += static_cast<int>(want->size());
        for (const bool swap : {false, true})
            for (const bool moved : {false, true}) {
                const auto put = [&](const TopoDS_Edge& e) { return moved ? TopoDS::Edge(BRepBuilderAPI_Transform(e, placed, true).Shape()) : e; };
                const datum::CurveCrossings x = swap ? datum::curveIntersections(put(b), put(a)) : datum::curveIntersections(put(a), put(b));
                bool good = x.points.size() == want->size();
                for (const gp_Pnt& w : *want)
                    good = good && std::any_of(x.points.begin(), x.points.end(), [&](const gp_Pnt& p) { return p.Distance(moved ? w.Transformed(placed) : w) < 0.05; });
                if (good) continue;
                ++wrong;
                if (first.empty()) first = "pair " + std::to_string(pairs) + (swap ? ", swapped" : "") + (moved ? ", moved" : "") + ": " + std::to_string(x.points.size()) + " instead of " + std::to_string(want->size());
            }
    }
    void check(int atLeast) const {
        INFO(name << ": " << wrong << " wrong answers in " << pairs << " pairs with " << crossings << " crossings; " << first);
        CHECK(wrong == 0);
        CHECK(pairs >= atLeast);
    }
};

std::vector<gp_Pnt> wave(Random& rnd, int poles, double step = 30, double high = 90) {
    std::vector<gp_Pnt> out;
    for (int i = 0; i < poles; ++i) out.emplace_back(step * (i + rnd(0, 0.6)) - step * poles / 2.0, rnd(0, high) * (i % 2 ? 1 : -1), 0);
    return out;
}
// Poles round the origin at changing distances, so the curve goes in and out; closed.
std::vector<gp_Pnt> star(Random& rnd, int poles, double size = 60) {
    std::vector<gp_Pnt> out;
    for (int i = 0; i < poles; ++i) {
        const double r = size * (i % 2 ? rnd(0.9, 1.4) : rnd(0.3, 0.7)), a = 2 * kPi * i / poles;
        out.emplace_back(r * std::cos(a), r * std::sin(a), 0);
    }
    out.push_back(out.front());
    return out;
}
gp_Ax2 turned(double x, double y, double angle) { return gp_Ax2(gp_Pnt(x, y, 0), gp_Dir(0, 0, 1), gp_Dir(std::cos(angle), std::sin(angle), 0)); }

} // namespace

TEST_CASE("datum crossings: every crossing of a random wavy spline is found, with every kind of curve, whichever is the first") {
    Random rnd;
    for (int poles : {4, 5, 6, 8, 10, 14, 20}) {
        INFO("poles " << poles);
        Tally line{"line"}, round{"circle"}, oval{"ellipse"}, other{"spline"}, loop{"closed spline"}, parab{"parabola"}, hyper{"hyperbola"};
        for (int k = 0; k < 40; ++k) {
            const TopoDS_Edge s = spline(wave(rnd, poles));
            const double y = rnd(-20, 20), slope = rnd(-0.2, 0.2), far = 20.0 * poles + 300;
            line.pair(s, seg(gp_Pnt(-far, y - slope * far, 0), gp_Pnt(far, y + slope * far, 0)));
            if (k % 4) continue;
            round.pair(s, circle(rnd(20, 14.0 * poles), gp_Pnt(rnd(-20, 20), rnd(-20, 20), 0)));
            const double major = rnd(30, 14.0 * poles);
            oval.pair(s, BRepBuilderAPI_MakeEdge(gp_Elips(turned(rnd(-20, 20), rnd(-20, 20), rnd(0, kPi)), major, major * rnd(0.1, 0.9))).Edge());
            other.pair(s, spline(wave(rnd, 6, 5.0 * poles, 30)));
            loop.pair(s, spline(star(rnd, 8)));
            parab.pair(s, BRepBuilderAPI_MakeEdge(gp_Parab(turned(rnd(-20, 20), rnd(-20, 20), rnd(0, kPi)), rnd(3, 20)), -500, 500).Edge());
            hyper.pair(s, BRepBuilderAPI_MakeEdge(gp_Hypr(turned(rnd(-20, 20), rnd(-20, 20), rnd(0, kPi)), rnd(5, 20), rnd(5, 20)), -5.5, 5.5).Edge());
        }
        line.check(25);
        for (const Tally* t : {&round, &oval, &other, &loop, &parab, &hyper}) t->check(5);
    }
}

TEST_CASE("datum crossings: every crossing of conics, lines and closed splines with one another is found") {
    Random rnd;
    Tally lineOval{"line and ellipse"}, lineLoop{"line and closed spline"}, lineParab{"line and parabola"}, lineHyper{"line and hyperbola"}, circleOval{"circle and ellipse"}, ovals{"two ellipses"}, loops{"two closed splines"},
        ovalLoop{"ellipse and closed spline"};
    for (int k = 0; k < 60; ++k) {
        const auto oval = [&] {
            const double major = rnd(20, 70);
            return BRepBuilderAPI_MakeEdge(gp_Elips(turned(rnd(-15, 15), rnd(-15, 15), rnd(0, kPi)), major, major * rnd(0.1, 0.9))).Edge();
        };
        const double a = rnd(0, kPi), off = rnd(-15, 15);
        const gp_Pnt on(-off * std::sin(a), off * std::cos(a), 0);
        const gp_Vec far(5000 * std::cos(a), 5000 * std::sin(a), 0);
        const TopoDS_Edge l = seg(on.Translated(-far), on.Translated(far));
        lineOval.pair(l, oval());
        lineLoop.pair(l, spline(star(rnd, 14)));
        // As far as a line of this length can cross them.
        lineParab.pair(l, BRepBuilderAPI_MakeEdge(gp_Parab(turned(rnd(-20, 20), rnd(-20, 20), a + rnd(0.6, 2.4)), rnd(3, 20)), -400, 400).Edge());
        lineHyper.pair(l, BRepBuilderAPI_MakeEdge(gp_Hypr(turned(rnd(-20, 20), rnd(-20, 20), a + rnd(1.3, 1.8)), rnd(5, 20), rnd(5, 20)), -4, 4).Edge());
        circleOval.pair(circle(rnd(15, 50), gp_Pnt(rnd(-15, 15), rnd(-15, 15), 0)), oval());
        ovals.pair(oval(), oval());
        if (k % 3 == 0) {
            loops.pair(spline(star(rnd, 10)), spline(star(rnd, 8)));
            ovalLoop.pair(oval(), spline(star(rnd, 10)));
        }
    }
    for (const Tally* t : {&lineOval, &lineLoop, &lineParab, &lineHyper, &circleOval, &ovals}) t->check(20);
    loops.check(8);
    ovalLoop.check(8);
}

TEST_CASE("datum crossings: a spline in space meets a line, a circle and an ellipse that pass through points of it") {
    Random rnd;
    int wrong = 0;
    for (int k = 0; k < 60; ++k) {
        std::vector<gp_Pnt> poles = wave(rnd, 6 + k % 9);
        for (gp_Pnt& p : poles) p.SetZ(rnd(-60, 60));
        const TopoDS_Edge s = spline(poles);
        const BRepAdaptor_Curve c(s);
        const gp_Pnt p = c.Value(rnd(0.05, 0.3)), q = c.Value(rnd(0.4, 0.6)), r = c.Value(rnd(0.7, 0.95));
        // The circle round the triangle of the three points.
        const gp_Vec a(r, p), b(r, q), n = a.Crossed(b);
        const gp_Pnt centre = r.Translated((b.Crossed(n) * a.SquareMagnitude() + n.Crossed(a) * b.SquareMagnitude()) / (2 * n.SquareMagnitude()));
        const gp_Vec x(centre, p);
        const TopoDS_Edge round = BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(centre, gp_Dir(n), gp_Dir(x)), x.Magnitude())).Edge();
        // An ellipse through two of them: around their middle, the line between them its major axis.
        const gp_Pnt middle((p.XYZ() + q.XYZ()) * 0.5);
        const TopoDS_Edge oval = BRepBuilderAPI_MakeEdge(gp_Elips(gp_Ax2(middle, gp_Dir(n), gp_Dir(gp_Vec(middle, q))), middle.Distance(q), middle.Distance(q) * 0.4)).Edge();
        const struct {
            TopoDS_Edge edge;
            std::vector<gp_Pnt> through;
        } others[] = {{seg(p, p.Translated(gp_Vec(p, q) * 0.1)), {p, q}}, {round, {p, q, r}}, {oval, {p, q}}};
        for (const auto& o : others)
            for (const bool swap : {false, true}) {
                const auto found = swap ? datum::curveIntersections(o.edge, s) : datum::curveIntersections(s, o.edge);
                bool good = found.points.size() == o.through.size();
                for (const gp_Pnt& w : o.through) good = good && std::any_of(found.points.begin(), found.points.end(), [&](const gp_Pnt& g) { return g.Distance(w) < 2e-6; });
                wrong += good ? 0 : 1;
            }
    }
    CHECK(wrong == 0);
}

TEST_CASE("datum crossings: curves that touch, or come as close as the tolerance, cross once, and from a real overlap on twice") {
    const std::vector<gp_Pnt> arch{gp_Pnt(0, 0, 0), gp_Pnt(5, 20, 0), gp_Pnt(15, 20, 0), gp_Pnt(20, 0, 0)};  // up to (10, 15)
    const TopoDS_Edge oval = BRepBuilderAPI_MakeEdge(gp_Elips(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1), gp_Dir(0, 1, 0)), 10, 6)).Edge();
    const auto flat = [](double y) { return seg(gp_Pnt(-20, y, 0), gp_Pnt(30, y, 0)); };
    const gp_Pnt top(0, 10, 0), peak(10, 15, 0), side(10, 0, 0);
    struct Case {
        std::string name;
        std::function<std::vector<gp_Pnt>(double)> crossings;  // with the second curve this much (mm) beyond the touch
        gp_Pnt touch;
    };
    const auto two = [](const TopoDS_Edge& a, const TopoDS_Edge& b) { return datum::curveIntersections(a, b).points; };
    const std::vector<Case> cases{
        {"circle and line", [&](double d) { return two(circle(10), flat(10 - d)); }, top},
        {"line and circle", [&](double d) { return two(flat(10 - d), circle(10)); }, top},
        // The touch lies where the parameter of the circle begins.
        {"circle and line at its start", [&](double d) { return two(circle(10), seg(gp_Pnt(10 - d, -5, 0), gp_Pnt(10 - d, 5, 0))); }, side},
        {"two circles", [&](double d) { return two(circle(10), circle(8, gp_Pnt(18 - d, 0, 0))); }, side},
        {"two circles, one in the other", [&](double d) { return two(circle(10), circle(8, gp_Pnt(2 + d, 0, 0))); }, side},
        {"ellipse and line", [&](double d) { return two(oval, flat(10 - d)); }, top},
        {"ellipse and circle", [&](double d) { return two(oval, circle(4, gp_Pnt(0, 14 - d, 0))); }, top},
        {"spline and line", [&](double d) { return two(spline(arch), flat(15 - d)); }, peak},
        {"line and spline", [&](double d) { return two(flat(15 - d), spline(arch)); }, peak},
        {"spline and circle", [&](double d) { return two(spline(arch), circle(4, gp_Pnt(10, 19 - d, 0))); }, peak},
        {"circle and plane", [&](double d) { return datum::curvePlaneIntersections(circle(10), gp_Pln(gp_Pnt(0, 10 - d, 0), gp_Dir(0, 1, 0))).points; }, top},
        {"circle and plane at its start", [&](double d) { return datum::curvePlaneIntersections(circle(10), gp_Pln(gp_Pnt(10 - d, 0, 0), gp_Dir(1, 0, 0))).points; }, side},
        {"ellipse and plane", [&](double d) { return datum::curvePlaneIntersections(oval, gp_Pln(gp_Pnt(0, 10 - d, 0), gp_Dir(0, 1, 0))).points; }, top},
        {"spline and plane", [&](double d) { return datum::curvePlaneIntersections(spline(arch), gp_Pln(gp_Pnt(0, 15 - d, 0), gp_Dir(0, 1, 0))).points; }, peak},
    };
    for (const Case& c : cases) {
        INFO(c.name);
        for (double d : {0.0, 1e-13, 1e-11, 1e-10, 1e-9, 1e-8, 1e-7, 5e-7, 9e-7, -1e-13, -1e-11, -1e-10, -1e-9, -1e-8, -1e-7, -5e-7, -9e-7}) {
            INFO("overlap " << d);
            const std::vector<gp_Pnt> x = c.crossings(d);
            CHECK(x.size() == 1);
            for (const gp_Pnt& p : x) CHECK(p.Distance(c.touch) < 2e-5);
        }
        for (double d : {3e-6, 1e-5, 1e-3}) {
            INFO("overlap " << d);
            CHECK(c.crossings(d).size() == 2);
            CHECK(c.crossings(-d).empty());
        }
    }
}

TEST_CASE("datum crossings: a spline that touches a line between two crossings keeps their numbers") {
    // The wave goes up through y = 0, has a top, a low point that just reaches y = 0 or not, another top, and comes down through it.
    const std::vector<gp_Pnt> poles{gp_Pnt(0, -10, 0), gp_Pnt(10, 30, 0), gp_Pnt(20, 10, 0), gp_Pnt(30, 10, 0), gp_Pnt(40, 10, 0), gp_Pnt(50, 30, 0), gp_Pnt(60, -10, 0)};
    std::vector<gp_Pnt> low = poles;
    low[3].SetY(0);
    // The height of the low point in the middle (symmetric), taken off so it lies at 0.
    const double height = BRepAdaptor_Curve(spline(low)).Value(0.5).Y();
    for (double off : {0.0, 1e-12, -1e-12, 1e-9, -1e-9, 5e-7, -5e-7}) {
        INFO("off by " << off);
        const TopoDS_Edge s = spline(low), l = seg(gp_Pnt(-5, height + off, 0), gp_Pnt(65, height + off, 0));
        for (const bool swap : {false, true}) {
            const auto x = swap ? datum::curveIntersections(l, s) : datum::curveIntersections(s, l);
            REQUIRE(x.points.size() == 3);
            CHECK(x.points[1].Distance(gp_Pnt(30, height, 0)) < 2e-5);
            CHECK(x.points[0].X() < 15);
            CHECK(x.points[2].X() > 45);
        }
    }
}

TEST_CASE("datum crossings: the first crossing of two closed curves in different planes stays on its side while one of them turns or moves") {
    const double start = 3, end = 177;
    // a, b: the two curves for a value; the first crossing may move by at most 5 mm from one value to the next.
    const auto steady = [](const std::string& name, double from, double to, double by, const std::function<datum::CurveCrossings(double)>& at) {
        INFO(name);
        std::optional<gp_Pnt> last;
        int jumps = 0;
        for (double v = from; v <= to + 1e-9; v += by) {
            const auto x = at(v);
            REQUIRE_MESSAGE(x.points.size() == 2, v);
            if (last && last->Distance(x.points[0]) > 5) ++jumps;
            last = x.points[0];
        }
        CHECK(jumps == 0);
    };
    const auto tilted = [](double deg) { return gp_Dir(0, -std::sin(deg * kPi / 180), std::cos(deg * kPi / 180)); };
    const auto oval = [&](double deg, double minor) { return BRepBuilderAPI_MakeEdge(gp_Elips(gp_Ax2(gp_Pnt(0, 0, 0), tilted(deg), gp_Dir(1, 0, 0)), 10, minor)).Edge(); };
    for (bool back : {false, true}) {
        const auto way = [&](const TopoDS_Edge& e) { return back ? reversed(e) : e; };
        steady("second circle turns", start, end, 3, [&](double a) { return datum::curveIntersections(way(circle(10)), circle(10, gp_Pnt(0, 0, 0), tilted(a))); });
        steady("first circle turns", start, end, 3, [&](double a) { return datum::curveIntersections(way(circle(10, gp_Pnt(0, 0, 0), tilted(a))), circle(10)); });
        steady("second ellipse turns", start, end, 3, [&](double a) { return datum::curveIntersections(way(circle(10)), oval(a, 4)); });
        steady("first ellipse turns", start, end, 3, [&](double a) { return datum::curveIntersections(way(oval(a, 4)), circle(10)); });
        steady("second circle upright, its centre moves", -8, 8, 0.5, [&](double h) { return datum::curveIntersections(way(circle(10)), circle(std::hypot(10, h), gp_Pnt(0, 0, h), gp_Dir(0, -1, 0))); });
        steady("first circle moves, second upright", -8, 8, 0.5, [&](double y) { return datum::curveIntersections(way(circle(std::hypot(10, y), gp_Pnt(0, y, 0))), circle(10, gp_Pnt(0, 0, 0), gp_Dir(0, -1, 0))); });
        // In one plane the first one is where the curve goes into the other.
        steady("one plane, the second circle goes round the first", 0, 360, 5, [&](double a) {
            return datum::curveIntersections(way(circle(10)), circle(9, gp_Pnt(12 * std::cos(a * kPi / 180), 12 * std::sin(a * kPi / 180), 0)));
        });
    }
    // With the planes apart it does not matter how the kernel stores the second curve, only the way it runs: the same circle about the other
    // normal, run the other way, is the same curve.
    const gp_Dir n = tilted(40);
    const auto one = datum::curveIntersections(circle(10), circle(10, gp_Pnt(0, 0, 0), n));
    const auto same = datum::curveIntersections(circle(10), reversed(circle(10, gp_Pnt(0, 0, 0), n.Reversed())));
    REQUIRE(one.points.size() == 2);
    REQUIRE(same.points.size() == 2);
    CHECK(one.points[0].Distance(same.points[0]) < 1e-6);
}
