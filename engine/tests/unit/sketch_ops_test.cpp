// sketch.curveOps (src/sketch_ops): the ops cuts and offsetApprox, called directly with a command read from its JSON like the
// engine reads it. How the command reads its sketch (bad_document, bad_message) is tested in sketch_format_test.cpp.
// - cuts: the places where curves meet (numbers measured on OCCT's Geom2dAPI_InterCurveCurve with the test curves below), the
//   same places as the vertices of the regions of the same sketch, ellipse arcs over the seam, extensions of lines, arcs and
//   ellipse arcs, projected geometry, the time for 1000 curves;
// - offsetApprox: ellipse and spline offsets within the tolerance (the count of poles), the side of the sign, offset_too_large,
//   curve_not_found, kernel_failed.
#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "model/document.hpp"
#include "model/profiles.hpp"
#include "sketch_ops/curve_set.hpp"
#include "sketch_ops/cuts.hpp"
#include "sketch_ops/offset.hpp"
#include "sketch_ops/sketch_ops.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cmath>
#include <map>
#include <numbers>
#include <set>
#include <string>
#include <vector>

using namespace hc;

namespace {

constexpr double kPi = std::numbers::pi;
using Json = protocol::Json;

// ------------------------------------------------------------------------------------------------ sketch builders

Json pt(const std::string& id, double x, double y) { return Json{{"id", id}, {"x", x}, {"y", y}}; }
Json line(const std::string& id, const std::string& a, const std::string& b, bool construction = false) {
    return Json{{"id", id}, {"p1", a}, {"p2", b}, {"construction", construction}};
}
Json circle(const std::string& id, const std::string& center, double r) { return Json{{"id", id}, {"center", center}, {"radius", r}, {"construction", false}}; }
Json arc(const std::string& id, const std::string& c, const std::string& s, const std::string& e) {
    return Json{{"id", id}, {"center", c}, {"start", s}, {"end", e}, {"construction", false}};
}
Json ellipse(const std::string& id, const std::string& c, const std::string& major, const std::string& minor) {
    return Json{{"id", id}, {"center", c}, {"majorEnd", major}, {"minorEnd", minor}, {"construction", false}};
}
Json ellipseArc(const std::string& id, const std::string& c, const std::string& major, const std::string& minor, const std::string& s, const std::string& e) {
    return Json{{"id", id}, {"center", c}, {"majorEnd", major}, {"minorEnd", minor}, {"start", s}, {"end", e}, {"construction", false}};
}

// The point of an ellipse (centre cx, cy; radii a, b; major axis along the x axis) at the parameter t.
std::pair<double, double> onEllipse(double cx, double cy, double a, double b, double t) { return {cx + a * std::cos(t), cy + b * std::sin(t)}; }

// A sketch under construction: lists keep the order the protocol wants (lines, circles, arcs, ellipses, ellipse arcs, splines, conics).
struct SketchJson {
    Json points = Json::array(), lines = Json::array(), circles = Json::array(), arcs = Json::array(), ellipses = Json::array(), ellipseArcs = Json::array(),
         splines = Json::array(), conics = Json::array(), extra = Json::object();

    SketchJson& p(const std::string& id, double x, double y) {
        points.push_back(pt(id, x, y));
        return *this;
    }
    // A line l from (x1, y1) to (x2, y2) with its two points <id>1 and <id>2.
    SketchJson& l(const std::string& id, double x1, double y1, double x2, double y2) {
        p(id + "1", x1, y1);
        p(id + "2", x2, y2);
        lines.push_back(line(id, id + "1", id + "2"));
        return *this;
    }
    SketchJson& c(const std::string& id, double cx, double cy, double r) {
        p(id + "c", cx, cy);
        circles.push_back(circle(id, id + "c", r));
        return *this;
    }
    // An arc of the circle (cx, cy, r) from the angle a0 to a1 (counter-clockwise).
    SketchJson& a(const std::string& id, double cx, double cy, double r, double a0, double a1) {
        p(id + "c", cx, cy);
        p(id + "s", cx + r * std::cos(a0), cy + r * std::sin(a0));
        p(id + "e", cx + r * std::cos(a1), cy + r * std::sin(a1));
        arcs.push_back(arc(id, id + "c", id + "s", id + "e"));
        return *this;
    }
    // An ellipse (centre cx, cy, major radius ra along +x, minor radius rb).
    SketchJson& e(const std::string& id, double cx, double cy, double ra, double rb) {
        p(id + "c", cx, cy);
        p(id + "a", cx + ra, cy);
        p(id + "b", cx, cy + rb);
        ellipses.push_back(ellipse(id, id + "c", id + "a", id + "b"));
        return *this;
    }
    // The same ellipse turned a quarter (major axis along +y, minor along -x).
    SketchJson& eTall(const std::string& id, double cx, double cy, double ra, double rb) {
        p(id + "c", cx, cy);
        p(id + "a", cx, cy + ra);
        p(id + "b", cx - rb, cy);
        ellipses.push_back(ellipse(id, id + "c", id + "a", id + "b"));
        return *this;
    }
    // An ellipse arc from the parameter t0 to t1 of the ellipse (cx, cy, ra, rb).
    SketchJson& u(const std::string& id, double cx, double cy, double ra, double rb, double t0, double t1) {
        p(id + "c", cx, cy);
        p(id + "a", cx + ra, cy);
        p(id + "b", cx, cy + rb);
        const auto [sx, sy] = onEllipse(cx, cy, ra, rb, t0);
        const auto [ex, ey] = onEllipse(cx, cy, ra, rb, t1);
        p(id + "s", sx, sy);
        p(id + "t", ex, ey);
        ellipseArcs.push_back(ellipseArc(id, id + "c", id + "a", id + "b", id + "s", id + "t"));
        return *this;
    }
    SketchJson& spline(const std::string& id, const std::vector<std::pair<double, double>>& poles, int degree, const std::vector<double>& knots,
                       const std::vector<int>& mults, bool periodic = false) {
        Json ids = Json::array();
        for (std::size_t i = 0; i < poles.size(); ++i) {
            p(id + std::to_string(i), poles[i].first, poles[i].second);
            ids.push_back(id + std::to_string(i));
        }
        Json s{{"id", id}, {"degree", degree}, {"poles", ids}, {"knots", knots}, {"mults", mults}, {"construction", false}};
        if (periodic) s["periodic"] = true;
        splines.push_back(s);
        return *this;
    }
    Json json() const {
        Json s{{"points", points}, {"lines", lines}, {"circles", circles}, {"constraints", Json::array()}};
        if (!arcs.empty()) s["arcs"] = arcs;
        if (!ellipses.empty()) s["ellipses"] = ellipses;
        if (!ellipseArcs.empty()) s["ellipseArcs"] = ellipseArcs;
        if (!splines.empty()) s["splines"] = splines;
        if (!conics.empty()) s["conics"] = conics;
        for (const auto& [key, value] : extra.items()) s[key] = value;
        return s;
    }
};

protocol::SketchCurveOpsCommand command(const Json& sketch, Json op, const Json& projected = Json()) {
    Json msg{{"type", "sketch.curveOps"}, {"sketch", sketch}, {"op", std::move(op)}};
    if (!projected.is_null()) msg["projected"] = projected;
    protocol::SketchCurveOpsCommand c;
    protocol::parse(msg, c);
    return c;
}

const CancelCheck kNeverCancelled = [] { return false; };

protocol::SketchCurveOpsResult cuts(const Json& sketch, const Json& projected = Json()) {
    return sketch_ops::run(command(sketch, Json{{"op", "cuts"}}, projected), kNeverCancelled);
}

protocol::SketchCurveOpsResult offset(const Json& sketch, const std::string& curve, double distance, double tolerance = 0.001) {
    return sketch_ops::run(command(sketch, Json{{"op", "offsetApprox"}, {"curve", curve}, {"distance", distance}, {"tolerance", tolerance}}), kNeverCancelled);
}

const protocol::CurveCuts& of(const protocol::SketchCurveOpsResult& r, const std::string& id) {
    REQUIRE(r.cuts);
    for (const auto& c : *r.cuts)
        if (c.curve == id) return c;
    FAIL("no entry for the curve " << id);
    return r.cuts->front();
}

std::vector<std::string> ids(const protocol::SketchCurveOpsResult& r) {
    std::vector<std::string> out;
    REQUIRE(r.cuts);
    for (const auto& c : *r.cuts) out.push_back(c.curve);
    return out;
}

// The cuts of a curve with the curve `with`.
std::vector<protocol::CurveCut> withCurve(const protocol::CurveCuts& c, const std::string& with) {
    std::vector<protocol::CurveCut> out;
    for (const auto& x : c.cuts)
        if (x.with == with) out.push_back(x);
    return out;
}

// ------------------------------------------------------------------------------------------------ B-splines

// The point of an open clamped B-spline at u (de Boor), from the poles, the distinct knots and their multiplicities.
std::pair<double, double> evalSpline(const protocol::OffsetSpline& s, double u) {
    std::vector<double> knots;
    for (std::size_t i = 0; i < s.knots.size(); ++i)
        for (std::int64_t m = 0; m < s.mults[i]; ++m) knots.push_back(s.knots[i]);
    const std::size_t p = static_cast<std::size_t>(s.degree), n = s.poles.size();
    std::size_t k = p;
    while (k + 1 < n && u >= knots[k + 1]) ++k;
    std::vector<std::pair<double, double>> d;
    for (std::size_t j = 0; j <= p; ++j) d.push_back({s.poles[j + k - p].x, s.poles[j + k - p].y});
    for (std::size_t r = 1; r <= p; ++r)
        for (std::size_t j = p; j >= r; --j) {
            const double den = knots[j + 1 + k - r] - knots[j + k - p];
            const double a = den > 0.0 ? (u - knots[j + k - p]) / den : 0.0;
            d[j] = {(1.0 - a) * d[j - 1].first + a * d[j].first, (1.0 - a) * d[j - 1].second + a * d[j].second};
        }
    return d[p];
}

// Distance of a point from the ellipse (centre 0, 0, radii a, b): the nearest of a fine sampling of it, refined around the best.
double distanceToEllipse(double a, double b, double x, double y) {
    double best = 1e300, bestT = 0.0;
    const int n = 20000;
    for (int i = 0; i < n; ++i) {
        const double t = 2.0 * kPi * i / n;
        const double d = std::hypot(a * std::cos(t) - x, b * std::sin(t) - y);
        if (d < best) {
            best = d;
            bestT = t;
        }
    }
    double lo = bestT - 2.0 * kPi / n, hi = bestT + 2.0 * kPi / n;
    for (int it = 0; it < 80; ++it) {
        const double m1 = lo + (hi - lo) / 3.0, m2 = hi - (hi - lo) / 3.0;
        if (std::hypot(a * std::cos(m1) - x, b * std::sin(m1) - y) < std::hypot(a * std::cos(m2) - x, b * std::sin(m2) - y)) hi = m2;
        else lo = m1;
    }
    return std::hypot(a * std::cos(lo) - x, b * std::sin(lo) - y);
}

// ellipse 20 x 10 at the origin: the curve (smallest radius of curvature 10^2 / 20 = 5 mm).
SketchJson plainEllipse() {
    SketchJson s;
    s.e("e1", 0, 0, 20, 10);
    return s;
}

} // namespace

TEST_CASE("sketch ops: the command sketch.curveOps is part of the protocol") {
    CHECK(std::string(protocol::cmd::kSketchCurveOps) == "sketch.curveOps");
}

// ---------------------------------------------------------------------------------------------------- cuts

TEST_CASE("sketch ops cuts: a line across an ellipse: two crossings at (+-19.0788, 3), listed on both curves") {
    SketchJson s = plainEllipse();
    s.l("l1", -30, 3, 30, 3);
    const auto r = cuts(s.json());
    CHECK(r.op == "cuts");
    CHECK_FALSE(r.problem);
    // The order of the sketch: lines, circles, arcs, ellipses.
    CHECK(ids(r) == std::vector<std::string>{"l1", "e1"});
    const auto& l1 = of(r, "l1");
    REQUIRE(l1.cuts.size() == 2);
    CHECK(l1.cuts[0].x == doctest::Approx(-19.0788).epsilon(1e-6));
    CHECK(l1.cuts[0].y == doctest::Approx(3.0).epsilon(1e-9));
    CHECK(l1.cuts[0].t == doctest::Approx((30.0 - 19.0788) / 60.0).epsilon(1e-6));  // 0 at p1, 1 at p2
    CHECK(l1.cuts[1].x == doctest::Approx(19.0788).epsilon(1e-6));
    CHECK(l1.cuts[1].t == doctest::Approx((30.0 + 19.0788) / 60.0).epsilon(1e-6));
    for (const auto& c : l1.cuts) {
        CHECK(c.with == "e1");
        CHECK(c.kind == "cross");
    }
    // The ellipse: the angle of the whole ellipse from majorEnd, sorted: (19.0788, 3) at asin(0.3), (-19.0788, 3) at pi - asin(0.3).
    const auto& e1 = of(r, "e1");
    REQUIRE(e1.cuts.size() == 2);
    CHECK(e1.cuts[0].t == doctest::Approx(std::asin(0.3)).epsilon(1e-8));
    CHECK(e1.cuts[0].x == doctest::Approx(19.0788).epsilon(1e-6));
    CHECK(e1.cuts[1].t == doctest::Approx(kPi - std::asin(0.3)).epsilon(1e-8));
    CHECK(e1.cuts[0].with == "l1");
    CHECK(e1.cuts[0].kind == "cross");
    // Curves with ends have an extensions entry (empty: nothing lies beyond the line's ends), an ellipse has none.
    REQUIRE(l1.extensions);
    CHECK(l1.extensions->empty());
    CHECK_FALSE(e1.extensions);
}

TEST_CASE("sketch ops cuts: two ellipses cross four times, a line along the top touches the ellipse at (0, 10)") {
    SketchJson s = plainEllipse();
    s.eTall("e2", 0, 0, 15, 8);
    const auto r = cuts(s.json());
    const auto& e1 = of(r, "e1");
    REQUIRE(e1.cuts.size() == 4);
    std::set<std::pair<int, int>> signs;
    for (const auto& c : e1.cuts) {
        CHECK(c.with == "e2");
        CHECK(c.kind == "cross");
        CHECK(std::abs(c.x) == doctest::Approx(6.1869).epsilon(1e-5));
        CHECK(std::abs(c.y) == doctest::Approx(9.5095).epsilon(1e-5));
        signs.insert({c.x > 0 ? 1 : -1, c.y > 0 ? 1 : -1});
    }
    CHECK(signs.size() == 4);
    CHECK(std::is_sorted(e1.cuts.begin(), e1.cuts.end(), [](const auto& a, const auto& b) { return a.t < b.t; }));
    CHECK(of(r, "e2").cuts.size() == 4);

    SketchJson t = plainEllipse();
    t.l("l1", -30, 10, 30, 10);
    const auto rt = cuts(t.json());
    const auto touching = withCurve(of(rt, "e1"), "l1");
    REQUIRE(touching.size() == 1);
    CHECK(touching[0].kind == "touch");
    CHECK(std::abs(touching[0].x) < 1e-6);
    CHECK(touching[0].y == doctest::Approx(10.0).epsilon(1e-9));
    CHECK(touching[0].t == doctest::Approx(kPi / 2.0).epsilon(1e-6));
    REQUIRE(of(rt, "l1").cuts.size() == 1);
    CHECK(of(rt, "l1").cuts[0].t == doctest::Approx(0.5).epsilon(1e-6));
    CHECK(of(rt, "l1").cuts[0].kind == "touch");
}

TEST_CASE("sketch ops cuts: ends: lines meeting at a corner, an end on another curve, an end on a circle; crossings in the middle") {
    SketchJson s;
    s.l("l1", 0, 0, 10, 0);       // the corner with l2 at (10, 0)
    s.l("l2", 10, 0, 10, 10);
    s.l("l3", 4, -5, 4, 5);       // crosses l1 at (4, 0)
    s.l("l4", 20, 0, 30, 0);      // far away
    s.p("q", 20, 5);              // the end of l5, on the circle c1
    s.lines.push_back(line("l5", "q", "l41"));  // from q down to the start of l4, the centre of c1
    s.c("c1", 20, 0, 5);          // l4 runs from its centre across it at (25, 0)
    const auto r = cuts(s.json());
    // l1: end 1 with l2 (shared end), a crossing with l3 at t = 0.4.
    const auto& l1 = of(r, "l1");
    REQUIRE(l1.cuts.size() == 2);
    CHECK(l1.cuts[0].with == "l3");
    CHECK(l1.cuts[0].kind == "cross");
    CHECK(l1.cuts[0].t == doctest::Approx(0.4).epsilon(1e-9));
    CHECK(l1.cuts[1].with == "l2");
    CHECK(l1.cuts[1].kind == "end");
    CHECK(l1.cuts[1].t == 1.0);  // exactly the parameter of the end
    CHECK(l1.cuts[1].x == doctest::Approx(10.0).epsilon(1e-9));
    const auto corner = withCurve(of(r, "l2"), "l1");
    REQUIRE(corner.size() == 1);
    CHECK(corner[0].kind == "end");
    CHECK(corner[0].t == 0.0);
    // l5 ends on the circle (q is on it at (20, 5)): an end on both curves' lists.
    const auto onCircle = withCurve(of(r, "c1"), "l5");
    REQUIRE(onCircle.size() >= 1);
    CHECK(onCircle[0].kind == "end");
    CHECK(onCircle[0].y == doctest::Approx(5.0).epsilon(1e-9));
}

TEST_CASE("sketch ops cuts: a spline crossing itself is listed at both parameters with its own id; a circle and an arc") {
    SketchJson s;
    // The periodic spline of the regions test: a figure of eight through the origin.
    s.spline("n", {{12, 0}, {6, 7}, {-6, -7}, {-12, 0}, {-6, 7}, {6, -7}}, 3, {0, 1, 2, 3, 4, 5, 6}, {1, 1, 1, 1, 1, 1, 1}, true);
    const auto r = cuts(s.json());
    const auto& n = of(r, "n");
    REQUIRE(n.cuts.size() == 2);
    for (const auto& c : n.cuts) {
        CHECK(c.with == "n");
        CHECK(c.kind == "cross");
        CHECK(std::abs(c.x) < 1e-6);
        CHECK(std::abs(c.y) < 1e-6);
    }
    CHECK(n.cuts[0].t < n.cuts[1].t);
    CHECK_FALSE(n.extensions);

    // A circle through an arc's circle: two crossings, the arc's parameter is the angle from its start.
    SketchJson t;
    t.a("r1", 0, 0, 10, 0.0, kPi);   // the upper half circle, from (10, 0) to (-10, 0)
    t.c("c1", 10, 0, 10);            // crosses the circle of r1 at (5, +-8.66)
    const auto rt = cuts(t.json());
    const auto onArc = withCurve(of(rt, "r1"), "c1");
    REQUIRE(onArc.size() >= 1);
    CHECK(onArc[0].t == doctest::Approx(kPi / 3.0).epsilon(1e-9));  // 60 degrees from its start
    CHECK(onArc[0].y == doctest::Approx(10.0 * std::sin(kPi / 3.0)).epsilon(1e-9));
    // c1 passes through the arc's start (10, 0)? No: |(10,0)-(10,0)| = 0 (its centre), the arc's start lies on c1 only at distance 10 from it.
    const auto onCircle = withCurve(of(rt, "c1"), "r1");
    REQUIRE(onCircle.size() >= 1);
    CHECK(onCircle[0].t == doctest::Approx(2.0 * kPi / 3.0).epsilon(1e-9));  // the crossing (5, 8.66) seen from (10, 0): angle 120 degrees
}

TEST_CASE("sketch ops cuts: an ellipse arc over the start of its parameter: t beyond 2 pi, hits outside the arc left out") {
    SketchJson s;
    s.u("u1", 0, 0, 20, 10, 5.0, 8.0);  // from t = 5 over majorEnd (2 pi) up to t = 8 (>2 pi: 1.717 turned)
    // x = 20 cos(1) = 10.806: crossings at t = 1 (not on the arc: the arc has 5 .. 6.283 and 6.283 .. 8, i.e. 0 .. 1.717 again,
    // so it IS on the arc as 2 pi + 1 = 7.283) and at t = 2 pi - 1 = 5.283.
    const double x = 20.0 * std::cos(1.0);
    s.l("l1", x, -30, x, 30);
    const auto r = cuts(s.json());
    const auto& u1 = of(r, "u1");
    const auto hits = withCurve(u1, "l1");
    REQUIRE(hits.size() == 2);
    CHECK(hits[0].t == doctest::Approx(2.0 * kPi - 1.0).epsilon(1e-9));
    CHECK(hits[1].t == doctest::Approx(2.0 * kPi + 1.0).epsilon(1e-9));
    CHECK(hits[0].kind == "cross");
    // The line at the left end of the ellipse (t = pi) is not on the arc (5 .. 8 does not hold pi or 3 pi).
    SketchJson t;
    t.u("u1", 0, 0, 20, 10, 5.0, 8.0);
    t.l("l1", -30, 0, 30, 0);  // crosses the ellipse at t = 0 (= 2 pi, on the arc) and t = pi (not on it)
    const auto rt = cuts(t.json());
    const auto onArc = withCurve(of(rt, "u1"), "l1");
    REQUIRE(onArc.size() == 1);
    CHECK(onArc[0].t == doctest::Approx(2.0 * kPi).epsilon(1e-9));
    CHECK(onArc[0].x == doctest::Approx(20.0).epsilon(1e-9));
}

TEST_CASE("sketch ops cuts: the cuts lie where the pieces of the regions of the same sketch end") {
    // Ellipse, ellipse arc, line, circle, arc, a cubic Bezier: every vertex of a region (every end of a piece) is a cut of the curve it
    // lies on, at the same place and (for the general curves) at the parameter the piece starts and ends at.
    SketchJson s;
    s.e("e1", 0, 0, 20, 10);
    s.u("u1", 30, 0, 12, 8, 4.0, 7.5);
    s.l("l1", -30, 3, 40, 3);
    s.c("c1", 0, 0, 14);
    s.a("r1", 10, 0, 12, 0.3, 2.9);
    s.spline("n", {{-25, -8}, {-5, 18}, {15, -18}, {35, 8}}, 3, {0, 1}, {4, 4});
    const Json sketch = s.json();
    const auto r = cuts(sketch);
    const protocol::SketchCurveOpsCommand c = command(sketch, Json{{"op", "cuts"}});
    const model::SketchInput input = model::readSketch(c.sketch, "sketch", nullptr);
    const model::ProfileResult regions = model::findRegions(input.sketch, input.arcs);
    REQUIRE(regions.regions.size() >= 6);
    std::size_t checked = 0, general = 0;
    const auto check = [&](const model::LoopCurve& lc) {
        const auto& entry = of(r, lc.curve);
        const auto at = [&](model::PlanePoint p, double t, bool hasT) {
            for (const auto& cut : entry.cuts)
                if (std::hypot(cut.x - p.x, cut.y - p.y) <= 1e-6 &&
                    (!hasT || std::abs(cut.t - t) <= 1e-6 || std::abs(std::abs(cut.t - t) - 2.0 * kPi) <= 1e-6))
                    return true;
            return false;
        };
        const bool hasT = lc.general != model::GeneralCurve::None && !lc.from.empty();
        // The piece of a curve cut by nothing but its own ends has no cut at those ends when nothing meets there: the ends of a
        // vertex of one curve only (a curve meeting nowhere) cannot occur in a closed region.
        CHECK_MESSAGE(at(lc.start, lc.reversed ? lc.t1 : lc.t0, hasT), "start of the piece " << lc.id);
        CHECK_MESSAGE(at(lc.end, lc.reversed ? lc.t0 : lc.t1, hasT), "end of the piece " << lc.id);
        ++checked;
        if (hasT) ++general;
    };
    for (const auto& region : regions.regions) {
        for (const auto& lc : region.outer.curves)
            if (!lc.circle && !(lc.general != model::GeneralCurve::None && lc.from.empty())) check(lc);
        for (const auto& hole : region.holes)
            for (const auto& lc : hole.curves)
                if (!lc.circle && !(lc.general != model::GeneralCurve::None && lc.from.empty())) check(lc);
    }
    CHECK(checked >= 20);
    CHECK(general >= 8);
    MESSAGE(checked << " piece ends checked, " << general << " on general curves, " << regions.regions.size() << " regions");
}

TEST_CASE("sketch ops cuts: extensions of a line: both ends, the nearest first, nothing beyond the sketch") {
    SketchJson s;
    s.l("l1", 0, 0, 10, 0);
    s.l("l2", 20, -5, 20, 5);   // beyond p2
    s.l("l3", 30, -5, 30, 5);   // beyond p2, further
    s.l("l4", -7, -5, -7, 5);   // beyond p1
    s.l("l5", 5, 40, 5, 50);    // does not lie on the way
    const auto r = cuts(s.json());
    const auto& l1 = of(r, "l1");
    REQUIRE(l1.extensions);
    REQUIRE(l1.extensions->size() == 3);
    const auto& x = *l1.extensions;
    // start end first (it is listed before the end), per end the nearest first.
    CHECK(x[0].end == "start");
    CHECK(x[0].with == "l4");
    CHECK(x[0].t == doctest::Approx(-0.7).epsilon(1e-9));
    CHECK(x[0].x == doctest::Approx(-7.0).epsilon(1e-9));
    CHECK(x[1].end == "end");
    CHECK(x[1].with == "l2");
    CHECK(x[1].t == doctest::Approx(2.0).epsilon(1e-9));
    CHECK(x[2].end == "end");
    CHECK(x[2].with == "l3");
    CHECK(x[2].t == doctest::Approx(3.0).epsilon(1e-9));
    // The vertical lines l2, l3 extended meet nothing (their extension runs along x = 20, 30: l1 and l4 do not reach there).
    CHECK(of(r, "l2").extensions->empty());
    // A hit of the line itself (the corner of two lines) is a cut, not an extension hit.
    SketchJson t;
    t.l("a", 0, 0, 10, 0);
    t.p("pb", 10, 0);
    t.p("pc", 10, 10);
    t.lines.push_back(line("b", "pb", "pc"));
    const auto rt = cuts(t.json());
    CHECK(of(rt, "a").extensions->empty());
    CHECK(of(rt, "a").cuts.size() == 1);
}

TEST_CASE("sketch ops cuts: extensions of an arc and of an ellipse arc run over their whole circle or ellipse") {
    // The arc from 0 to 90 degrees (radius 10); the line x = -6 crosses the rest of the circle at (-6, 8) (126.87 degrees) and
    // (-6, -8) (233.13 degrees).
    SketchJson s;
    s.a("r1", 0, 0, 10, 0.0, kPi / 2.0);
    s.l("l1", -6, -20, -6, 20);
    const auto r = cuts(s.json());
    const auto& r1 = of(r, "r1");
    REQUIRE(r1.extensions);
    REQUIRE(r1.extensions->size() == 4);
    const double a1 = std::atan2(8.0, -6.0), a2 = std::atan2(-8.0, -6.0) + 2.0 * kPi;
    const auto& x = *r1.extensions;
    // Before the start (clockwise from (10, 0)): (-6, -8) first, at -(2 pi - a2) = a2 - 2 pi, then (-6, 8) at a1 - 2 pi.
    CHECK(x[0].end == "start");
    CHECK(x[0].t == doctest::Approx(a2 - 2.0 * kPi).epsilon(1e-9));
    CHECK(x[0].y == doctest::Approx(-8.0).epsilon(1e-9));
    CHECK(x[1].end == "start");
    CHECK(x[1].t == doctest::Approx(a1 - 2.0 * kPi).epsilon(1e-9));
    // Beyond the end (counter-clockwise from (0, 10)): (-6, 8) first at a1, then (-6, -8) at a2, above the end's t = pi / 2.
    CHECK(x[2].end == "end");
    CHECK(x[2].t == doctest::Approx(a1).epsilon(1e-9));
    CHECK(x[2].y == doctest::Approx(8.0).epsilon(1e-9));
    CHECK(x[3].end == "end");
    CHECK(x[3].t == doctest::Approx(a2).epsilon(1e-9));
    // The line's own hits are crossings with the circle of the arc outside the arc: no cuts of the arc.
    CHECK(r1.cuts.empty());

    // The ellipse arc from t = 0 to pi / 2 of the ellipse 20 x 10 and the line x = -10 (t = 2 pi / 3 and 4 pi / 3).
    SketchJson t;
    t.u("u1", 0, 0, 20, 10, 0.0, kPi / 2.0);
    t.l("l1", -10, -20, -10, 20);
    const auto rt = cuts(t.json());
    const auto& u1 = of(rt, "u1");
    REQUIRE(u1.extensions);
    REQUIRE(u1.extensions->size() == 4);
    const auto& y = *u1.extensions;
    CHECK(y[0].end == "start");
    CHECK(y[0].t == doctest::Approx(4.0 * kPi / 3.0 - 2.0 * kPi).epsilon(1e-9));
    CHECK(y[1].end == "start");
    CHECK(y[1].t == doctest::Approx(2.0 * kPi / 3.0 - 2.0 * kPi).epsilon(1e-9));
    CHECK(y[2].end == "end");
    CHECK(y[2].t == doctest::Approx(2.0 * kPi / 3.0).epsilon(1e-9));
    CHECK(y[3].end == "end");
    CHECK(y[3].t == doctest::Approx(4.0 * kPi / 3.0).epsilon(1e-9));

    // An ellipse arc whose end lies beyond 2 pi (t from 6 to 7.5): the extension beyond the end keeps counting from there.
    SketchJson v;
    v.u("u1", 0, 0, 20, 10, 6.0, 7.5);
    v.l("l1", -10, -20, -10, 20);
    const auto rv = cuts(v.json());
    const auto& ext = *of(rv, "u1").extensions;
    REQUIRE(ext.size() == 4);
    CHECK(ext[2].end == "end");
    CHECK(ext[2].t == doctest::Approx(2.0 * kPi / 3.0 + 2.0 * kPi).epsilon(1e-9));  // above the end's t = 7.5
    CHECK(ext[3].t == doctest::Approx(4.0 * kPi / 3.0 + 2.0 * kPi).epsilon(1e-9));
    CHECK(ext[0].end == "start");
    CHECK(ext[0].t == doctest::Approx(4.0 * kPi / 3.0).epsilon(1e-9));  // below the start's t = 6
    CHECK(ext[1].t == doctest::Approx(2.0 * kPi / 3.0).epsilon(1e-9));
}

TEST_CASE("sketch ops cuts: projected lines, circles and arcs take part, listed last, with their own ids") {
    SketchJson s;
    s.l("l1", -10, 5, 30, 5);
    s.c("c1", 0, 0, 3);
    Json projected{{"points", Json::array({pt("@vertex:a", 0, 0), pt("@vertex:b", 20, 0), pt("@vertex:c", 20, 10), pt("@center:k", 0, 0), pt("@center:w", 0, 10),
                                           pt("@vertex:w1", 0, 0), pt("@vertex:w2", 10, 10)})},
                   {"lines", Json::array({{{"id", "@edge:e1"}, {"p1", "@vertex:a"}, {"p2", "@vertex:b"}}, {{"id", "@edge:e2"}, {"p1", "@vertex:b"}, {"p2", "@vertex:c"}}})},
                   {"circles", Json::array({{{"id", "@edge:k"}, {"center", "@center:k"}, {"radius", 7.0}}})},
                   {"arcs", Json::array({{{"id", "@edge:w"}, {"center", "@center:w"}, {"start", "@vertex:w1"}, {"end", "@vertex:w2"}, {"radius", 10.0}}})}};
    const auto r = cuts(s.json(), projected);
    CHECK(ids(r) == std::vector<std::string>{"l1", "c1", "@edge:e1", "@edge:e2", "@edge:k", "@edge:w"});
    // The own line crosses the projected line e2 (x = 20, y 0..10) at (20, 5), the projected circle (radius 7: y = 5 at x = +-4.9),
    // and the projected arc of radius 10 around (0, 10) (from (0, 0) to (10, 10), the lower right quarter) at (10, 10)? y = 5: x = 8.66.
    const auto withE2 = withCurve(of(r, "l1"), "@edge:e2");
    REQUIRE(withE2.size() == 1);
    CHECK(withE2[0].x == doctest::Approx(20.0).epsilon(1e-9));
    CHECK(withCurve(of(r, "l1"), "@edge:k").size() == 2);
    const auto withArc = withCurve(of(r, "l1"), "@edge:w");
    REQUIRE(withArc.size() == 1);
    CHECK(withArc[0].x == doctest::Approx(10.0 * std::sqrt(0.75)).epsilon(1e-9));
    // The projected line's entry names the own line it meets.
    CHECK(withCurve(of(r, "@edge:e2"), "l1").size() == 1);
    CHECK(of(r, "@edge:e1").extensions);   // projected lines can be extended like own ones
    CHECK_FALSE(of(r, "@edge:k").extensions);
}

TEST_CASE("sketch ops cuts: construction curves and centre lines take part, a curve without length has an empty entry, a text takes no part") {
    SketchJson s;
    s.l("l1", 0, 0, 10, 0);
    s.l("l2", 5, -5, 5, 5);
    s.lines[1]["construction"] = true;
    s.l("l3", 7, 7, 7, 7);  // a point, no line
    s.l("l4", 0, 2, 10, 2);
    s.lines[3]["role"] = "centerline";
    s.lines[3]["construction"] = true;
    // A text with one outline lying across l1, l2 and l4: no entry of its own and no cut of the lines.
    s.p("ta", 3, -1);
    s.p("td", 13, -1);
    s.extra["texts"] = Json::array({{{"id", "t1"},
                                     {"text", "I"},
                                     {"font", "Geist"},
                                     {"weight", 400},
                                     {"height", {{"value", 5.0}, {"unit", "mm"}}},
                                     {"anchor", "ta"},
                                     {"direction", "td"},
                                     {"advance", 10.0},
                                     {"contours", Json::array({{{"path", {0, 1, 0, 1, 2, 0, 1, 2, 5, 1, 1, 5, 3, 1.5, 3, 1, 2, 1, 0}}}})},
                                     {"construction", false}}});
    const auto r = cuts(s.json());
    CHECK(ids(r) == std::vector<std::string>{"l1", "l2", "l3", "l4"});
    const auto toL2 = withCurve(of(r, "l1"), "l2");
    REQUIRE(toL2.size() == 1);
    CHECK(toL2[0].x == doctest::Approx(5.0).epsilon(1e-12));
    CHECK(withCurve(of(r, "l4"), "l2").size() == 1);  // the centre line is cut by the construction line
    CHECK(of(r, "l3").cuts.empty());
    CHECK_FALSE(of(r, "l3").extensions);
    for (const auto& c : *r.cuts)
        for (const auto& cut : c.cuts) CHECK(cut.with != "t1");
}

TEST_CASE("sketch ops cuts: 1000 curves answer in a fraction of the time all their pairs would need (the box test)") {
    // 500 horizontal and 500 vertical lines of length 12 on a 10 mm grid: every line crosses a few neighbours.
    SketchJson s;
    for (int i = 0; i < 500; ++i) {
        const double x = static_cast<double>(i % 25) * 10.0, y = static_cast<double>(i / 25) * 10.0;
        s.l("h" + std::to_string(i), x, y, x + 12.0, y);
        s.l("v" + std::to_string(i), x + 3.0, y - 3.0, x + 3.0, y + 9.0);
    }
    const Json sketch = s.json();
    const auto t0 = std::chrono::steady_clock::now();
    const auto r = cuts(sketch);
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    REQUIRE(r.cuts);
    CHECK(r.cuts->size() == 1000);
    std::size_t total = 0;
    for (const auto& c : *r.cuts) total += c.cuts.size();
    // Every pair whose boxes meet is looked at once: count them for the report (not what the engine does, but what it spares).
    const protocol::SketchCurveOpsCommand c = command(sketch, Json{{"op", "cuts"}});
    const model::SketchInput input = model::readSketch(c.sketch, "sketch", nullptr);
    std::size_t boxPairs = 0;
    for (std::size_t i = 0; i < input.sketch.lines.size(); ++i)
        for (std::size_t j = i + 1; j < input.sketch.lines.size(); ++j) {
            const auto& a = input.sketch.lines[i];
            const auto& b = input.sketch.lines[j];
            const auto pa1 = *input.sketch.point(a.p1), pa2 = *input.sketch.point(a.p2), pb1 = *input.sketch.point(b.p1), pb2 = *input.sketch.point(b.p2);
            if (std::min(pa1.x, pa2.x) > std::max(pb1.x, pb2.x) || std::min(pb1.x, pb2.x) > std::max(pa1.x, pa2.x) || std::min(pa1.y, pa2.y) > std::max(pb1.y, pb2.y) ||
                std::min(pb1.y, pb2.y) > std::max(pa1.y, pa2.y))
                continue;
            ++boxPairs;
        }
    MESSAGE("1000 lines: " << ms << " ms, " << total << " cut entries, " << boxPairs << " of 499500 pairs have meeting boxes");
    CHECK(boxPairs < 20000);
    CHECK(ms < 20000.0);  // far above the measured time; only a guard against the quadratic path (thousands of pairs per curve)
}

// ---------------------------------------------------------------------------------------------------- offsetApprox

TEST_CASE("sketch ops offset: the offset of an ellipse as one B-spline within the tolerance, on the side of the sign") {
    for (const double tol : {1e-3, 1e-4}) {
        for (const double d : {3.0, -3.0}) {
            CAPTURE(tol);
            CAPTURE(d);
            const auto r = offset(plainEllipse().json(), "e1", d, tol);
            CHECK(r.op == "offsetApprox");
            REQUIRE_FALSE(r.problem);
            REQUIRE(r.offset);
            const auto& o = *r.offset;
            CHECK_FALSE(r.cuts);
            CHECK(o.degree <= 5);
            CHECK(o.maxError <= tol);
            CHECK_FALSE(o.periodic);
            // Laid out like a SketchSpline: clamped, knots strictly increasing, poles = sum of mults - degree - 1.
            REQUIRE(o.knots.size() == o.mults.size());
            CHECK(o.mults.front() == o.degree + 1);
            CHECK(o.mults.back() == o.degree + 1);
            std::int64_t sum = 0;
            for (std::size_t i = 0; i < o.knots.size(); ++i) {
                sum += o.mults[i];
                if (i > 0) CHECK(o.knots[i] > o.knots[i - 1]);
            }
            CHECK(static_cast<std::int64_t>(o.poles.size()) == sum - o.degree - 1);
            // The ellipse runs counter-clockwise from majorEnd (20, 0): left (positive) is inwards. The first pole is the start.
            CHECK(o.poles.front().x == doctest::Approx(20.0 - d).epsilon(1e-9));
            CHECK(std::abs(o.poles.front().y) < 1e-9);
            CHECK(o.poles.back().x == doctest::Approx(o.poles.front().x).epsilon(1e-6));  // a closed curve: one place, not periodic
            // Independent measure: the distance of the fit from the ellipse is |d| everywhere to within the tolerance.
            double worst = 0.0;
            for (int i = 0; i <= 2000; ++i) {
                const double u = o.knots.front() + (o.knots.back() - o.knots.front()) * i / 2000.0;
                const auto [x, y] = evalSpline(o, u);
                worst = std::max(worst, std::abs(distanceToEllipse(20.0, 10.0, x, y) - std::abs(d)));
            }
            CHECK(worst <= tol);
            MESSAGE("tol " << tol << ", d " << d << ": degree " << o.degree << ", " << o.poles.size() << " poles, reported " << o.maxError << ", measured " << worst << " mm, " << r.timeMs << " ms");
            // The count of poles (51 and 75 at d = 3; the same order on the other side).
            if (d == 3.0) CHECK(o.poles.size() == (tol == 1e-3 ? 51u : 75u));
        }
    }
}

TEST_CASE("sketch ops offset: offset_too_large at the smallest radius of curvature of the side, from there on") {
    // The ellipse 20 x 10: radius of curvature 10^2 / 20 = 5 mm at the ends of the major axis, on the inner (left) side.
    const auto tooBig = offset(plainEllipse().json(), "e1", 6.0);
    REQUIRE(tooBig.problem);
    CHECK(tooBig.problem->code == "offset_too_large");
    CHECK_FALSE(tooBig.offset);
    REQUIRE(tooBig.problem->values);
    CHECK(tooBig.problem->values->at("distance") == 6.0);
    CHECK(tooBig.problem->values->at("minRadius") == doctest::Approx(5.0).epsilon(1e-9));
    REQUIRE(tooBig.problem->refs);
    CHECK(*tooBig.problem->refs == std::vector<std::string>{"e1"});
    // Exactly the radius: the offset collapses into a point there (a cusp).
    CHECK(offset(plainEllipse().json(), "e1", 5.0).problem->code == "offset_too_large");
    // The outer side never reaches a centre of curvature; the inner one below the radius is fine.
    CHECK_FALSE(offset(plainEllipse().json(), "e1", -6.0).problem);
    CHECK_FALSE(offset(plainEllipse().json(), "e1", -30.0).problem);
    CHECK_FALSE(offset(plainEllipse().json(), "e1", 4.0).problem);
    // A circle: its radius; and a line has no centre at all.
    SketchJson s;
    s.c("c1", 0, 0, 10);
    s.l("l1", 0, 20, 30, 20);
    const auto circleTooBig = offset(s.json(), "c1", 10.0);
    REQUIRE(circleTooBig.problem);
    CHECK(circleTooBig.problem->code == "offset_too_large");
    CHECK(circleTooBig.problem->values->at("minRadius") == doctest::Approx(10.0).epsilon(1e-12));
    CHECK_FALSE(offset(s.json(), "c1", -10.0).problem);
    const auto ofLine = offset(s.json(), "l1", 4.0);
    REQUIRE_FALSE(ofLine.problem);
    REQUIRE(ofLine.offset);
    // The line from (0, 20) to (30, 20): left of it is +y: the fit starts at (0, 24).
    CHECK(ofLine.offset->poles.front().y == doctest::Approx(24.0).epsilon(1e-9));
    CHECK(ofLine.offset->poles.back().x == doctest::Approx(30.0).epsilon(1e-9));
}

TEST_CASE("sketch ops offset: a spline, a conic and an ellipse arc; the side of the sign for an open curve") {
    SketchJson s;
    s.spline("n", {{0, 0}, {10, 15}, {25, -15}, {40, 0}}, 3, {0, 1}, {4, 4});
    s.u("u1", 0, -50, 20, 10, 0.5, 2.5);
    const auto left = offset(s.json(), "n", 2.0);
    REQUIRE_FALSE(left.problem);
    REQUIRE(left.offset);
    // A curve that starts at (0, 0) towards (10, 15): its left is up-left; the first pole is the start moved along its left normal.
    const double ux = 10.0 / std::hypot(10.0, 15.0), uy = 15.0 / std::hypot(10.0, 15.0);
    CHECK(left.offset->poles.front().x == doctest::Approx(-uy * 2.0).epsilon(1e-9));
    CHECK(left.offset->poles.front().y == doctest::Approx(ux * 2.0).epsilon(1e-9));
    CHECK(left.offset->maxError <= 0.001);
    const auto right = offset(s.json(), "n", -2.0);
    REQUIRE(right.offset);
    CHECK(right.offset->poles.front().x == doctest::Approx(uy * 2.0).epsilon(1e-9));
    // An ellipse arc: the same as its ellipse for a stretch of it, started at its own start point.
    const auto arcOffset = offset(s.json(), "u1", 3.0);
    REQUIRE_FALSE(arcOffset.problem);
    REQUIRE(arcOffset.offset);
    const auto [sx, sy] = onEllipse(0, -50, 20, 10, 0.5);
    // The left normal of the ellipse at t is towards the centre: (-(b cos t)/..., ...); check the distance from the start point instead.
    CHECK(std::hypot(arcOffset.offset->poles.front().x - sx, arcOffset.offset->poles.front().y - sy) == doctest::Approx(3.0).epsilon(1e-9));
    CHECK(arcOffset.offset->maxError <= 0.001);
}

TEST_CASE("sketch ops offset: curve_not_found for an id that is no curve; the tightest tolerance still fits") {
    SketchJson s = plainEllipse();
    s.l("l1", 0, 0, 10, 0);
    const auto missing = offset(s.json(), "x9", 1.0);
    REQUIRE(missing.problem);
    CHECK(missing.problem->code == "curve_not_found");
    CHECK(*missing.problem->refs == std::vector<std::string>{"x9"});
    CHECK(offset(s.json(), "l11", 1.0).problem->code == "curve_not_found");  // a point of the line (an id, but no curve)
    // The tightest tolerance (1e-7 mm) still fits the ellipse, with more poles.
    const auto tight = offset(s.json(), "e1", 3.0, 1e-7);
    REQUIRE_FALSE(tight.problem);
    CHECK(tight.offset->maxError <= 1e-7);
    CHECK(tight.offset->poles.size() == 231);
}

TEST_CASE("sketch ops: the ops stop when cancelled") {
    SketchJson s = plainEllipse();
    s.l("l1", -30, 3, 30, 3);
    int calls = 0;
    const CancelCheck cancelNow = [&] {
        ++calls;
        return true;
    };
    CHECK_THROWS_AS(sketch_ops::run(command(s.json(), Json{{"op", "cuts"}}), cancelNow), EngineError);
    CHECK(calls >= 1);
}

TEST_CASE("sketch ops offset: kernel_failed for a spline with a corner and for a spline too long for 200 segments") {
    // A cubic spline whose interior knot has the multiplicity 3 (a corner at (15, 0)): the kernel offsets only curves that are C1.
    SketchJson s;
    s.spline("n", {{0, 0}, {5, 10}, {10, 10}, {15, 0}, {15, -10}, {25, -10}, {30, 0}}, 3, {0, 1, 2}, {4, 3, 4});
    const auto corner = offset(s.json(), "n", 1.0);
    REQUIRE(corner.problem);
    CHECK(corner.problem->code == "kernel_failed");
    REQUIRE(corner.problem->values);
    CHECK(corner.problem->values->count("maxError") == 1);
    CHECK(corner.problem->values->at("tolerance") == 0.001);
    CHECK_FALSE(corner.offset);
    CHECK(corner.problem->message.find("n") != std::string::npos);
    // The kernel's fit stops at 200 segments: a zigzag spline of 26 poles (23 spans) still gets its offset (445 poles), one of 60
    // poles does not, and the problem tells how far the fit was off.
    const auto zigzag = [](int n) {
        std::vector<std::pair<double, double>> poles;
        std::vector<double> knots;
        std::vector<int> mults;
        for (int i = 0; i < n; ++i) poles.push_back({i * 4.0, (i % 2 ? 6.0 : -6.0)});
        for (int k = 0; k <= n - 3; ++k) {
            knots.push_back(k);
            mults.push_back(k == 0 || k == n - 3 ? 4 : 1);
        }
        SketchJson z;
        z.spline("n", poles, 3, knots, mults);
        return z.json();
    };
    const auto ok = offset(zigzag(26), "n", 0.5);
    REQUIRE_FALSE(ok.problem);
    CHECK(ok.offset->poles.size() == 445);
    CHECK(ok.offset->maxError <= 0.001);
    const auto tooLong = offset(zigzag(60), "n", 0.5);
    REQUIRE(tooLong.problem);
    CHECK(tooLong.problem->code == "kernel_failed");
    CHECK(tooLong.problem->values->at("maxError") > 1.0);
    CHECK(tooLong.problem->values->at("tolerance") == 0.001);
    CHECK_FALSE(tooLong.offset);
}

// ---------------------------------------------------------------------------------------------------- offset, cuts and projected curves: further cases

TEST_CASE("sketch ops offset: the offset of a straight spline comes back with degree 2, the same straight curve") {
    // The kernel fits the offset of a straight piece with degree 1; a spline of the sketch has the degree 2 to 5.
    SketchJson s;
    s.spline("S", {{0, 0}, {5, 0}, {10, 0}, {15, 0}, {20, 0}}, 2, {0, 1, 2}, {3, 2, 3});
    const auto r = offset(s.json(), "S", 1.0);
    REQUIRE_FALSE(r.problem);
    REQUIRE(r.offset);
    CHECK(r.offset->degree == 2);
    // Clamped: first and last multiplicity degree + 1, the others at most the degree; the poles add up.
    REQUIRE(r.offset->mults.size() >= 2);
    CHECK(r.offset->mults.front() == 3);
    CHECK(r.offset->mults.back() == 3);
    std::int64_t sum = 0;
    for (std::size_t k = 0; k < r.offset->mults.size(); ++k) {
        sum += r.offset->mults[k];
        if (k > 0 && k + 1 < r.offset->mults.size()) CHECK(r.offset->mults[k] <= 2);
    }
    CHECK(sum == static_cast<std::int64_t>(r.offset->poles.size()) + 3);
    for (const double u : {0.0, 0.25, 0.5, 1.0}) {
        const double at = r.offset->knots.front() + (r.offset->knots.back() - r.offset->knots.front()) * u;
        const auto [x, y] = evalSpline(*r.offset, at);
        CHECK(y == doctest::Approx(1.0).epsilon(1e-12));
        CHECK(x == doctest::Approx(20.0 * u).epsilon(1e-9));
    }
    // A sketch with the answer as its spline is read without complaint (degree 2 is a spline of the sketch).
    SketchJson back;
    std::vector<std::pair<double, double>> poles;
    for (const auto& p : r.offset->poles) poles.push_back({p.x, p.y});
    std::vector<int> mults;
    for (const auto m : r.offset->mults) mults.push_back(static_cast<int>(m));
    back.spline("T", poles, static_cast<int>(r.offset->degree), r.offset->knots, mults);
    CHECK_NOTHROW(model::toSketch(command(back.json(), Json{{"op", "cuts"}}).sketch, "sketch"));
}

TEST_CASE("sketch ops cuts: an answer with more places than the limit is refused as limit_exceeded (curveCuts), not as an internal error") {
    // A grid of 10 horizontal and 10 vertical lines: 100 crossings, each listed at both lines, plus the extension hits.
    SketchJson s;
    for (int i = 0; i < 10; ++i) {
        s.l("h" + std::to_string(i), -1, i * 2.0, 19, i * 2.0);
        s.l("v" + std::to_string(i), i * 2.0, -1, i * 2.0, 19);
    }
    const auto c = command(s.json(), Json{{"op", "cuts"}});
    const model::SketchInput input = model::readSketch(c.sketch, "sketch", nullptr);
    const std::vector<sketch_ops::CurveRec> curves = sketch_ops::collectCurves(input);
    // Within the protocol's limit it answers.
    std::size_t places = 0;
    for (const auto& e : sketch_ops::computeCuts(curves, kNeverCancelled)) places += e.cuts.size() + (e.extensions ? e.extensions->size() : 0);
    CHECK(places >= 200);
    CHECK(sketch_ops::computeCuts(curves, kNeverCancelled, places).size() == 20);
    // One place fewer allowed: refused with the numbers.
    try {
        sketch_ops::computeCuts(curves, kNeverCancelled, places - 1);
        FAIL("the answer was not refused");
    } catch (const EngineError& e) {
        CHECK(e.code() == protocol::err::kLimitExceeded);
        REQUIRE(e.limit());
        CHECK(e.limit()->what == "curveCuts");
        CHECK(e.limit()->allowed == static_cast<double>(places - 1));
        CHECK(e.limit()->actual > static_cast<double>(places - 1));
        CHECK(std::string(e.what()).find(std::to_string(places - 1)) != std::string::npos);
    }
    // Small limits stop already among the crossings.
    CHECK_THROWS_AS(sketch_ops::computeCuts(curves, kNeverCancelled, 10), EngineError);
    CHECK(protocol::kMaxCurveCuts == 100000u);
}

TEST_CASE("sketch ops offset: the curvature check refines only real peaks: none along a circle, the two ends of an ellipse") {
    // Along a circle every sample is a local maximum within rounding; refining each of them cost 4096 searches for nothing.
    const auto circle = model::curves::PlaneCurve::circle({0.0, 0.0}, 5.0);
    int refined = -1;
    CHECK(sketch_ops::detail::sideCurvature(circle, 1.0, &refined) == doctest::Approx(0.2).epsilon(1e-12));
    CHECK(refined == 0);
    CHECK(sketch_ops::detail::sideCurvature(circle, -1.0, &refined) == 0.0);
    // An ellipse 20 x 10: its largest curvature 20 / 10^2 at both ends of the major axis, each a peak that is refined.
    model::LoopEllipse e;
    e.center = {0.0, 0.0};
    e.axis = {1.0, 0.0};
    e.major = 20.0;
    e.minor = 10.0;
    const auto ellipse = model::curves::PlaneCurve::ellipse(e);
    CHECK(sketch_ops::detail::sideCurvature(ellipse, 1.0, &refined) == doctest::Approx(0.2).epsilon(1e-9));
    CHECK(refined >= 1);
    CHECK(refined <= 3);
}

TEST_CASE("sketch ops cuts: an ellipse arc that starts within 1e-9 below 2 pi: its parameters run on beyond 2 pi") {
    // Start at y = -5e-9 on the ellipse 20 x 10 (t = -5e-10, taken as 2 pi - 5e-10), end at t = pi (-20, 0): the arc runs over majorEnd
    // through the top. A vertical line through the centre crosses it at the top (t = 2 pi + pi / 2) and meets its rest at the bottom
    // (t = 3 pi / 2), from both ends. A line from end to start is cut at both ends of the arc.
    SketchJson s;
    s.p("c", 0, 0).p("a", 20, 0).p("b", 0, 10).p("s", 20, -5e-9).p("e", -20, 0);
    s.ellipseArcs.push_back(ellipseArc("u", "c", "a", "b", "s", "e"));
    s.l("L", 0, -20, 0, 20);
    s.lines.push_back(line("M", "e", "s"));
    const auto r = cuts(s.json());
    const auto& u = of(r, "u");
    const auto top = withCurve(u, "L");
    REQUIRE(top.size() == 1);
    CHECK(top[0].t == doctest::Approx(2.0 * kPi + kPi / 2.0).epsilon(1e-12));
    CHECK(top[0].y == doctest::Approx(10.0).epsilon(1e-12));
    CHECK(top[0].kind == "cross");
    const auto ends = withCurve(u, "M");
    REQUIRE(ends.size() == 2);
    CHECK(ends[0].kind == "end");
    CHECK(ends[1].kind == "end");
    CHECK(ends[0].t == doctest::Approx(2.0 * kPi).epsilon(1e-9));
    CHECK(ends[0].t < 2.0 * kPi);
    CHECK(ends[1].t == doctest::Approx(3.0 * kPi).epsilon(1e-12));
    REQUIRE(u.extensions);
    std::vector<protocol::CurveExtensionHit> byL;
    for (const auto& h : *u.extensions)
        if (h.with == "L") byL.push_back(h);
    REQUIRE(byL.size() == 2);
    CHECK(byL[0].end == "start");
    CHECK(byL[0].t == doctest::Approx(1.5 * kPi).epsilon(1e-12));
    CHECK(byL[1].end == "end");
    CHECK(byL[1].t == doctest::Approx(3.5 * kPi).epsilon(1e-12));
    CHECK(byL[1].y == doctest::Approx(-10.0).epsilon(1e-12));
}

TEST_CASE("sketch ops: curve_not_found for a projected curve, kernel_failed with maxError 0 for a curve without a shape, no extensions without length") {
    // A line without length: no shape, no cuts, no extensions.
    SketchJson s;
    s.l("l1", 0, 0, 10, 0);
    s.p("z1", 5, 5).p("z2", 5, 5);
    s.lines.push_back(line("zero", "z1", "z2"));
    const auto r = cuts(s.json());
    const auto& zero = of(r, "zero");
    CHECK(zero.cuts.empty());
    CHECK_FALSE(zero.extensions);
    const auto none = offset(s.json(), "zero", 1.0);
    REQUIRE(none.problem);
    CHECK(none.problem->code == "kernel_failed");
    REQUIRE(none.problem->values);
    CHECK(none.problem->values->at("maxError") == 0.0);
    // A projected line is no own curve: op offsetApprox offsets own curves only.
    Json projected{{"points", Json::array({pt("@vertex:a", 0, 20), pt("@vertex:b", 20, 20)})},
                   {"lines", Json::array({{{"id", "@edge:e1"}, {"p1", "@vertex:a"}, {"p2", "@vertex:b"}}})},
                   {"circles", Json::array()},
                   {"arcs", Json::array()}};
    const auto onFace = sketch_ops::run(command(s.json(), Json{{"op", "offsetApprox"}, {"curve", "@edge:e1"}, {"distance", 1.0}, {"tolerance", 0.001}}, projected),
                                        kNeverCancelled);
    REQUIRE(onFace.problem);
    CHECK(onFace.problem->code == "curve_not_found");
    CHECK(*onFace.problem->refs == std::vector<std::string>{"@edge:e1"});
}
