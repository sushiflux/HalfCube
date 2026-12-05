// Regions with general curves (ellipses, splines, conics, text outlines): findRegions on solved geometry given directly
// (no solver), the planar face of each region, its triangles and outlines, and the extrusion of it; and through sketch.solve
// whether a region of a text is determined.
#include "core/engine.hpp"
#include "model/geometry.hpp"
#include "model/profile_curves.hpp"
#include "model/profiles.hpp"
#include "profiles_curves_glyphs.hpp"

#include <BRepCheck_Analyzer.hxx>
#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRep_Tool.hxx>
#include <GCPnts_QuasiUniformDeflection.hxx>
#include <GCPnts_TangentialDeflection.hxx>
#include <GProp_GProps.hxx>
#include <Geom2dAdaptor_Curve.hxx>
#include <Geom2d_Circle.hxx>
#include <Geom2d_Ellipse.hxx>
#include <gp_Ax22d.hxx>
#include <gp_Circ2d.hxx>
#include <gp_Elips2d.hxx>
#include <gp_Vec.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <array>
#include <cmath>
#include <numbers>
#include <optional>
#include <set>
#include <string>
#include <tuple>
#include <vector>

using namespace hc;

namespace {

constexpr double kPi = std::numbers::pi;
const model::Frame kFlat{{0, 0, 0}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}};

void addPoint(sketch::Sketch& s, const std::string& id, double x, double y) { s.points.push_back({id, x, y, false}); }
void addLine(sketch::Sketch& s, const std::string& id, const std::string& a, const std::string& b) { s.lines.push_back({id, a, b, false, false, false}); }

// An ellipse e<id> around (cx, cy), major radius a along the angle `angle`, minor radius b.
void addEllipse(sketch::Sketch& s, const std::string& id, double cx, double cy, double a, double b, double angle = 0.0) {
    addPoint(s, id + "c", cx, cy);
    addPoint(s, id + "a", cx + a * std::cos(angle), cy + a * std::sin(angle));
    addPoint(s, id + "b", cx - b * std::sin(angle), cy + b * std::cos(angle));
    s.ellipses.push_back({id, id + "c", id + "a", id + "b", false});
}

// The point of an ellipse (centre (cx, cy), radii a and b, major axis along `angle`) at the parameter t.
std::pair<double, double> onEllipse(double cx, double cy, double a, double b, double angle, double t) {
    const double x = a * std::cos(t), y = b * std::sin(t);
    return {cx + x * std::cos(angle) - y * std::sin(angle), cy + x * std::sin(angle) + y * std::cos(angle)};
}

// An ellipse arc <id> of such an ellipse from the parameter t0 to t1 (counter-clockwise): the points <id>c, <id>a and <id>b of the
// whole ellipse and <id>s, <id>e at the ends of the arc, lying exactly on it.
void addEllipseArc(sketch::Sketch& s, const std::string& id, double cx, double cy, double a, double b, double angle, double t0, double t1,
                   bool construction = false) {
    addPoint(s, id + "c", cx, cy);
    addPoint(s, id + "a", cx + a * std::cos(angle), cy + a * std::sin(angle));
    addPoint(s, id + "b", cx - b * std::sin(angle), cy + b * std::cos(angle));
    const auto [sx, sy] = onEllipse(cx, cy, a, b, angle, t0);
    const auto [ex, ey] = onEllipse(cx, cy, a, b, angle, t1);
    addPoint(s, id + "s", sx, sy);
    addPoint(s, id + "e", ex, ey);
    s.ellipseArcs.push_back({id, id + "c", id + "a", id + "b", id + "s", id + "e", construction});
}

std::vector<std::string> keys(const model::ProfileResult& r) {
    std::vector<std::string> k;
    for (const auto& region : r.regions) k.push_back(region.key);
    return k;
}

double totalArea(const model::ProfileResult& r) {
    double a = 0.0;
    for (const auto& region : r.regions) a += region.area;
    return a;
}

// The kernel face of the region: valid, and its area equals the area findRegions computed. GProp with a tolerance: it
// integrates every knot span of a B-spline edge on its own; without one it takes one Gauss rule over the whole edge
// (BRepGProp_Gauss::Compute), which is off by about 1e-4 for a spline of several spans.
void checkFace(const model::RegionInfo& region, double tolerance = 1e-9) {
    INFO(region.key);
    const model::ProfileFace pf = model::buildProfileFace(region, kFlat);
    const kernel::ShapeFacts facts = kernel::inspectShape(pf.face);
    CHECK_MESSAGE(facts.valid, facts.faults);
    GProp_GProps props;
    BRepGProp::SurfaceProperties(pf.face, props, 1e-10);
    CHECK(props.Mass() == doctest::Approx(region.area).epsilon(tolerance));
}

// The extrusion of the region: valid (BRepCheck_Analyzer), one solid, volume = area x height and one side face per edge
// (extrudeRegion checks all of it and names every face, edge and vertex once). Nothing when extrudeRegion refused it (a
// failed check), so the checks after it still run.
std::optional<model::BodyShape> extrude(const model::RegionInfo& region, double height = 5.0) {
    INFO(region.key);
    // The prism of the face alone: valid, its volume area x height. Measured with GProp's adaptive Gauss-Kronrod rule: its
    // Gauss rules (with or without a tolerance) are off by up to 5 % on side faces over B-spline edges (a letter "t": 82.52
    // instead of 78.48 mm^3), as their integration does not follow the knots of the extruded curve. Gauss-Kronrod itself
    // stops within about 2e-7 (the "8": 176.901752 instead of 176.901713 mm^3), hence 1e-6 as in the plausibility check.
    {
        const model::ProfileFace pf = model::buildProfileFace(region, kFlat);
        const TopoDS_Shape prism = BRepPrimAPI_MakePrism(pf.face, gp_Vec(0.0, 0.0, height)).Shape();
        CHECK(BRepCheck_Analyzer(prism).IsValid());
        GProp_GProps props;
        BRepGProp::VolumePropertiesGK(prism, props, 1e-10);
        CHECK(props.Mass() == doctest::Approx(region.area * height).epsilon(1e-6));
    }
    model::ExtrudeParams p;
    p.featureId = "f9";
    p.extent = "oneSide";
    p.distance = height;
    const model::ExtrudeOutcome out = model::extrudeRegion(region, kFlat, p);
    if (out.problem) FAIL_CHECK(out.problem->message);
    if (!out.body) return std::nullopt;
    REQUIRE(out.check);
    CHECK(out.check->valid);
    CHECK(out.check->volume == doctest::Approx(region.area * height).epsilon(1e-6));
    return out.body;
}

// The outlines of the region's triangles: closed, outer loop counter-clockwise, holes clockwise, and the area they enclose
// close to the region's: they are chords of the curves at most the display deflection (0.05 mm) away, so the areas differ
// by less than the outline's length times that deflection.
void checkLoops(const model::RegionInfo& region) {
    INFO(region.key);
    const model::RegionTriangles tri = model::triangulateRegion(region);
    REQUIRE(tri.loops.size() == 1 + region.holes.size());
    CHECK(!tri.indices.empty());
    double sum = 0.0, length = 0.0;
    for (std::size_t l = 0; l < tri.loops.size(); ++l) {
        const auto& pts = tri.loops[l];
        REQUIRE(pts.size() >= 6);
        double a = 0.0;
        for (std::size_t i = 0; i < pts.size() / 2; ++i) {
            const std::size_t j = (i + 1) % (pts.size() / 2);
            a += 0.5 * (static_cast<double>(pts[2 * i]) * pts[2 * j + 1] - static_cast<double>(pts[2 * j]) * pts[2 * i + 1]);
            length += std::hypot(static_cast<double>(pts[2 * j]) - pts[2 * i], static_cast<double>(pts[2 * j + 1]) - pts[2 * i + 1]);
        }
        if (l == 0) CHECK(a > 0.0);
        else CHECK(a < 0.0);
        sum += a;
    }
    CHECK(std::abs(sum - region.area) <= 0.05 * length + 1e-6 * region.area);
}

// ---- text

// A text t<n> of one glyph at the origin, baseline along +x.
void addText(sketch::Sketch& s, const std::string& id, const glyphs::Glyph& g, double x = 0.0, double y = 0.0) {
    addPoint(s, id + "a", x, y);
    addPoint(s, id + "d", x + g.advance, y);
    sketch::Text t;
    t.id = id;
    t.anchor = id + "a";
    t.direction = id + "d";
    t.advance = g.advance;
    for (const auto& path : g.contours) {
        sketch::TextContour c{path[1], path[2], {}};
        for (std::size_t k = 3; k < path.size();) {
            const int code = static_cast<int>(path[k]);
            const double* v = &path[k + 1];
            if (code == 1) c.segments.push_back({sketch::SegmentKind::Line, 0, 0, 0, 0, v[0], v[1]});
            else if (code == 2) c.segments.push_back({sketch::SegmentKind::Quadratic, v[0], v[1], 0, 0, v[2], v[3]});
            else c.segments.push_back({sketch::SegmentKind::Cubic, v[0], v[1], v[2], v[3], v[4], v[5]});
            k += code == 1 ? 3u : code == 2 ? 5u : 7u;
        }
        t.contours.push_back(std::move(c));
    }
    s.texts.push_back(std::move(t));
}

// An independent measure of a glyph by the nonzero rule: its outlines flattened to polygons (chord deviation below 1e-8 mm),
// then scanlines across them, every scanline adding the length where the winding number is not 0. Shares no code with
// findRegions.
struct Flat {
    std::vector<std::array<double, 4>> edges;  // x0 y0 x1 y1
    double y0 = 1e300, y1 = -1e300;
};

Flat flatten(const glyphs::Glyph& g, double dx = 0.0, double dy = 0.0) {
    Flat f;
    for (const auto& path : g.contours) {
        double sx = path[1] + dx, sy = path[2] + dy, cx = sx, cy = sy;
        const auto edge = [&](double x, double y) {
            f.edges.push_back({cx, cy, x, y});
            f.y0 = std::min({f.y0, cy, y});
            f.y1 = std::max({f.y1, cy, y});
            cx = x;
            cy = y;
        };
        for (std::size_t k = 3; k < path.size();) {
            const int code = static_cast<int>(path[k]);
            const double* v = &path[k + 1];
            if (code == 1) {
                edge(v[0] + dx, v[1] + dy);
            } else {
                REQUIRE(code == 2);  // Geist has no cubic pieces
                const double ax = cx, ay = cy, qx = v[0] + dx, qy = v[1] + dy, ex = v[2] + dx, ey = v[3] + dy;
                const double bend = std::hypot(ax - 2 * qx + ex, ay - 2 * qy + ey);
                const int n = std::max(1, static_cast<int>(std::ceil(std::sqrt(bend / (8.0 * 1e-8)))));
                for (int i = 1; i <= n; ++i) {
                    const double u = static_cast<double>(i) / n, w = 1.0 - u;
                    edge(w * w * ax + 2 * w * u * qx + u * u * ex, w * w * ay + 2 * w * u * qy + u * u * ey);
                }
            }
            k += code == 1 ? 3u : 5u;
        }
        if (cx != sx || cy != sy) edge(sx, sy);
    }
    return f;
}

int windingAt(const Flat& f, double x, double y) {
    int w = 0;
    for (const auto& e : f.edges)
        if ((e[1] > y) != (e[3] > y) && x < e[0] + (e[2] - e[0]) * (y - e[1]) / (e[3] - e[1])) w += e[3] > e[1] ? 1 : -1;
    return w;
}

// Area where the winding number is not 0, between y = from and y = to (all of it by default).
double nonzeroArea(const Flat& f, double from = -1e300, double to = 1e300) {
    from = std::max(from, f.y0);
    to = std::min(to, f.y1);
    const int n = 200000;
    const double dy = (to - from) / n;
    std::vector<std::array<double, 4>> sorted = f.edges;
    std::sort(sorted.begin(), sorted.end(), [](const auto& a, const auto& b) { return std::min(a[1], a[3]) < std::min(b[1], b[3]); });
    std::vector<std::pair<double, int>> hits;
    std::vector<std::array<double, 4>> active;
    std::size_t next = 0;
    double area = 0.0;
    for (int i = 0; i < n; ++i) {
        const double y = from + (i + 0.5) * dy;
        while (next < sorted.size() && std::min(sorted[next][1], sorted[next][3]) <= y) active.push_back(sorted[next++]);
        std::erase_if(active, [&](const auto& e) { return std::max(e[1], e[3]) < y; });
        hits.clear();
        for (const auto& e : active)
            if ((e[1] > y) != (e[3] > y)) hits.push_back({e[0] + (e[2] - e[0]) * (y - e[1]) / (e[3] - e[1]), e[3] > e[1] ? 1 : -1});
        std::sort(hits.begin(), hits.end());
        int w = 0;
        for (std::size_t k = 0; k + 1 < hits.size(); ++k) {
            w += hits[k].second;
            if (w != 0) area += (hits[k + 1].first - hits[k].first) * dy;
        }
    }
    return area;
}

// A point inside the region (the centroid of its largest fill triangle).
std::pair<double, double> insidePoint(const model::RegionInfo& region) {
    const model::RegionTriangles tri = model::triangulateRegion(region);
    double best = -1.0, bx = 0.0, by = 0.0;
    for (std::size_t t = 0; t + 2 < tri.indices.size(); t += 3) {
        const auto p = [&](std::size_t k) { return std::pair<double, double>{tri.uv[2 * tri.indices[t + k]], tri.uv[2 * tri.indices[t + k] + 1]}; };
        const auto [ax, ay] = p(0);
        const auto [cx, cy] = p(1);
        const auto [ex, ey] = p(2);
        const double a = std::abs((cx - ax) * (ey - ay) - (ex - ax) * (cy - ay));
        if (a > best) {
            best = a;
            bx = (ax + cx + ex) / 3.0;
            by = (ay + cy + ey) / 3.0;
        }
    }
    return {bx, by};
}

// Every region of a lone glyph is either the letter (inside by the nonzero rule) or a counter; the letter regions together
// have the glyph's nonzero area.
struct GlyphRegions {
    std::vector<const model::RegionInfo*> letter, counters;
};

GlyphRegions sortGlyph(const model::ProfileResult& r, const Flat& flat) {
    GlyphRegions g;
    for (const auto& region : r.regions) {
        const auto [x, y] = insidePoint(region);
        (windingAt(flat, x, y) != 0 ? g.letter : g.counters).push_back(&region);
    }
    return g;
}

} // namespace

// ---------------------------------------------------------------------------------------------------- the analytic path

TEST_CASE("profiles curves: construction arcs and centre lines bound nothing; lines, circles and arcs keep their keys") {
    sketch::Sketch s;
    addPoint(s, "p1", 0, 0);
    addPoint(s, "p2", 20, 0);
    addPoint(s, "p3", 20, 10);
    addPoint(s, "p4", 0, 10);
    addPoint(s, "pm", 10, 10);
    addLine(s, "l1", "p1", "p2");
    addLine(s, "l2", "p2", "p3");
    addLine(s, "l3", "p4", "p1");
    // Top: an arc from p3 over the top to p4, and a construction arc and a centre line across the rectangle.
    s.arcs.push_back({"r1", "pm", "p3", "p4", 10.0, false, false});
    s.arcs.push_back({"r2", "pm", "p2", "p1", std::hypot(10.0, 10.0), true, false});
    s.lines.push_back({"l9", "p1", "p3", true, false, true});
    const auto r = model::findRegions(s);
    REQUIRE(keys(r) == std::vector<std::string>{"l1,l2,l3,r1"});
    CHECK(r.regions[0].area == doctest::Approx(200.0 + 50.0 * kPi).epsilon(1e-12));
    CHECK(r.regions[0].curveCount() == 4);
}

// ---------------------------------------------------------------------------------------------------- ellipses

TEST_CASE("profiles curves: an ellipse alone is one region with the area pi a b; its face and extrusion are valid") {
    sketch::Sketch s;
    addEllipse(s, "e1", 3, -2, 10, 5, 0.3);
    const auto r = model::findRegions(s);
    REQUIRE(keys(r) == std::vector<std::string>{"e1"});
    const auto& region = r.regions[0];
    CHECK(region.area == doctest::Approx(kPi * 50.0).epsilon(1e-12));
    REQUIRE(region.outer.curves.size() == 1);
    CHECK(region.outer.curves[0].general == model::GeneralCurve::Ellipse);
    CHECK(region.outerIds() == std::vector<std::string>{"e1"});
    checkFace(region);
    checkLoops(region);
    const auto body = extrude(region);
    REQUIRE(body);
    std::set<std::string> faces;
    for (const auto& f : body->faces) faces.insert(f.name);
    CHECK(faces == std::set<std::string>{"f9:start", "f9:end", "f9:side:e1"});
}

TEST_CASE("profiles curves: a line across an ellipse cuts it at e1*l1#1 and #2, counted along the line") {
    sketch::Sketch s;
    addEllipse(s, "e1", 0, 0, 10, 5);
    addPoint(s, "p1", -20, 1);
    addPoint(s, "p2", 20, 1);
    addLine(s, "l1", "p1", "p2");
    const auto r = model::findRegions(s);
    // The line runs from p1 (left) to p2: #1 at the left, #2 at the right, whatever the ellipse parameter says (its seam at
    // majorEnd is never crossed by the numbering).
    CHECK(keys(r) == std::vector<std::string>{"e1[e1*l1#1~e1*l1#2],l1[e1*l1#1~e1*l1#2]", "e1[e1*l1#2~e1*l1#1],l1[e1*l1#1~e1*l1#2]"});
    CHECK(totalArea(r) == doctest::Approx(kPi * 50.0).epsilon(1e-9));
    // The cap above the line: the elliptic segment.
    const double t = std::asin(0.2);
    const double cap = 0.5 * 10.0 * 5.0 * (kPi - 2.0 * t - std::sin(kPi - 2.0 * t));
    REQUIRE(r.regions.size() == 2);
    CHECK(r.regions[1].area == doctest::Approx(cap).epsilon(1e-9));
    for (const auto& region : r.regions) {
        checkFace(region);
        checkLoops(region);
        extrude(region);
    }

    // Only a dimension changes (the major radius): the same keys.
    sketch::Sketch wider = s;
    wider.points[1].x = 12.0;
    CHECK(keys(model::findRegions(wider)) == keys(r));
}

TEST_CASE("profiles curves: a circle and an ellipse that meet twice keep their keys while the ellipse moves across the seam of the circle") {
    // The circle c1 (radius 10 at the origin) and the ellipse e2 (centre (10, cy), radii 6 and 3). At cy = 0 the two crossings
    // lie on both sides of the circle's angle 0, at cy = 5 both above it: numbered by the parameter of c1 they changed places.
    // Named around the line between the centres they stay.
    std::vector<std::string> first;
    for (const double cy : {0.0, 2.0, 5.0, -2.0}) {
        CAPTURE(cy);
        sketch::Sketch s;
        addPoint(s, "c1c", 0, 0);
        s.circles.push_back({"c1", "c1c", 10.0, false, false});
        addEllipse(s, "e2", 10, cy, 6, 3);
        const auto r = model::findRegions(s);
        REQUIRE(r.regions.size() == 3);
        for (const auto& region : r.regions) checkFace(region);
        if (first.empty()) first = keys(r);
        else CHECK(keys(r) == first);
    }
    MESSAGE("keys: " << first[0] << " | " << first[1] << " | " << first[2]);
    // #1 lies left of the line from the centre of c1 to the centre of e2, i.e. above it.
    CHECK(std::find(first.begin(), first.end(), "c1[c1*e2#2~c1*e2#1],e2[c1*e2#1~c1*e2#2]") != first.end());

    // Two ellipses the same way: e2 slides along e1 past e1's major end (its seam), the keys stay.
    std::vector<std::string> pair;
    for (const double cy : {0.0, 3.0, -3.0}) {
        CAPTURE(cy);
        sketch::Sketch s;
        addEllipse(s, "e1", 0, 0, 10, 5);
        addEllipse(s, "e2", 12, cy, 5, 3);
        const auto r = model::findRegions(s);
        REQUIRE(r.regions.size() == 3);
        if (pair.empty()) pair = keys(r);
        else CHECK(keys(r) == pair);
    }
}

TEST_CASE("profiles curves: a line touching an ellipse cuts it at the touching point; the line bounds nothing") {
    sketch::Sketch s;
    addEllipse(s, "e1", 0, 0, 10, 5);
    addPoint(s, "p1", -20, 5);
    addPoint(s, "p2", 20, 5);
    addLine(s, "l1", "p1", "p2");
    const auto r = model::findRegions(s);
    REQUIRE(keys(r) == std::vector<std::string>{"e1[e1*l1~e1*l1]"});
    CHECK(r.regions[0].area == doctest::Approx(kPi * 50.0).epsilon(1e-9));
    checkFace(r.regions[0]);
    extrude(r.regions[0]);
}

TEST_CASE("profiles curves: two crossed ellipses meet four times and make five regions") {
    sketch::Sketch s;
    addEllipse(s, "e1", 0, 0, 10, 5);
    addEllipse(s, "e2", 0, 0, 10, 5, kPi / 2.0);
    const auto r = model::findRegions(s);
    REQUIRE(r.regions.size() == 5);
    std::set<std::string> vertices;
    for (const auto& region : r.regions)
        for (const auto& c : region.outer.curves) vertices.insert(c.from);
    CHECK(vertices == std::set<std::string>{"e1*e2#1", "e1*e2#2", "e1*e2#3", "e1*e2#4"});
    // Union of both: 2 pi a b minus the middle, the middle counted once.
    const auto middle = std::find_if(r.regions.begin(), r.regions.end(), [](const auto& x) { return x.outer.curves.size() == 4; });
    REQUIRE(middle != r.regions.end());
    CHECK(totalArea(r) == doctest::Approx(2.0 * kPi * 50.0 - middle->area).epsilon(1e-9));
    for (const auto& region : r.regions) {
        checkFace(region);
        extrude(region);
    }
}

// ---------------------------------------------------------------------------------------------------- ellipse arcs

// Area between an elliptic arc of the parameter range `sweep` and its chord: the affine image of a circular segment.
double ellipseSegment(double a, double b, double sweep) { return 0.5 * a * b * (sweep - std::sin(sweep)); }

TEST_CASE("profiles ellipse arcs: a half ellipse arc and the line across its ends make one region, the half ellipse") {
    sketch::Sketch s;
    addEllipseArc(s, "u1", 0, 0, 10, 5, 0.0, 0.0, kPi);
    addLine(s, "l1", "u1e", "u1s");
    const auto r = model::findRegions(s);
    REQUIRE(keys(r) == std::vector<std::string>{"l1,u1"});
    const auto& region = r.regions[0];
    CHECK(region.area == doctest::Approx(0.5 * kPi * 50.0).epsilon(1e-12));
    CHECK(region.curveCount() == 2);
    // Walked counter-clockwise: the arc from its start to its end, then the line back; the arc is a piece of the whole ellipse.
    REQUIRE(region.outer.curves.size() == 2);
    const auto& arc = *std::find_if(region.outer.curves.begin(), region.outer.curves.end(), [](const auto& c) { return c.id == "u1"; });
    CHECK(arc.general == model::GeneralCurve::Ellipse);
    CHECK_FALSE(arc.reversed);
    CHECK(arc.t0 == doctest::Approx(0.0).epsilon(1e-12));
    CHECK(arc.t1 == doctest::Approx(kPi).epsilon(1e-12));
    CHECK(arc.from == "u1s");
    CHECK(arc.to == "u1e");
    checkFace(region);
    checkLoops(region);
    const auto body = extrude(region);
    REQUIRE(body);
    std::set<std::string> faces;
    for (const auto& f : body->faces) faces.insert(f.name);
    CHECK(faces == std::set<std::string>{"f9:start", "f9:end", "f9:side:l1", "f9:side:u1"});
}

TEST_CASE("profiles ellipse arcs: an ellipse arc over the start of the parameter (the end beyond 2 pi) closed by a line, turned and moved") {
    // The arc from t = 5.0 to 5.0 + 3.0 = 8.0 passes majorEnd (t = 2 pi). Its segment: the same formula for any range.
    for (const double angle : {0.0, 0.7, -2.0}) {
        CAPTURE(angle);
        sketch::Sketch s;
        addEllipseArc(s, "u1", 3, -2, 10, 5, angle, 5.0, 8.0);
        addLine(s, "l1", "u1e", "u1s");
        const auto r = model::findRegions(s);
        REQUIRE(keys(r) == std::vector<std::string>{"l1,u1"});
        const auto& region = r.regions[0];
        CHECK(region.area == doctest::Approx(ellipseSegment(10, 5, 3.0)).epsilon(1e-10));
        const auto& arc = *std::find_if(region.outer.curves.begin(), region.outer.curves.end(), [](const auto& c) { return c.id == "u1"; });
        CHECK(arc.t0 == doctest::Approx(5.0).epsilon(1e-12));
        CHECK(arc.t1 == doctest::Approx(8.0).epsilon(1e-12));
        checkFace(region);
        checkLoops(region);
        extrude(region);
    }
}

TEST_CASE("profiles ellipse arcs: a line across an ellipse arc cuts it; the pieces are named like those of an arc and keep their keys") {
    // The arc from 7 pi / 4 over majorEnd and the top to 5 pi / 4 (270 degrees); the line y = 1 crosses it at t = asin(0.2) and
    // pi - asin(0.2), #1 on the left (the line runs from p1 left to p2 right). Only the cap above the line is closed.
    const auto build = [](double a) {
        sketch::Sketch s;
        addEllipseArc(s, "u1", 0, 0, a, 5, 0.0, 7.0 * kPi / 4.0, 5.0 * kPi / 4.0 + 2.0 * kPi);
        addPoint(s, "p1", -20, 1);
        addPoint(s, "p2", 20, 1);
        addLine(s, "l1", "p1", "p2");
        return s;
    };
    const sketch::Sketch s = build(10);
    const auto r = model::findRegions(s);
    REQUIRE(r.regions.size() == 1);
    CHECK(r.regions[0].key == "l1[l1*u1#1~l1*u1#2],u1[l1*u1#2~l1*u1#1]");
    const double t = std::asin(0.2);
    CHECK(r.regions[0].area == doctest::Approx(ellipseSegment(10, 5, kPi - 2.0 * t)).epsilon(1e-9));
    checkFace(r.regions[0]);
    checkLoops(r.regions[0]);
    extrude(r.regions[0]);
    // Only a dimension changes (the major radius, the ends of the arc stay on the ellipse by their parameter): the same key.
    CHECK(keys(model::findRegions(build(12))) == keys(r));
    CHECK(keys(model::findRegions(build(7))) == keys(r));
}

TEST_CASE("profiles ellipse arcs: a circle across an ellipse arc: the crossings are numbered along the arc from its start") {
    sketch::Sketch s;
    addEllipseArc(s, "u1", 0, 0, 10, 5, 0.0, 0.3, kPi - 0.3);  // the top of the ellipse, from the right to the left
    addPoint(s, "c1c", 0, 0);
    s.circles.push_back({"c1", "c1c", 6.0, false, false});
    const auto r = model::findRegions(s);
    // The circle (radius 6) meets the arc at x = +-3.83 (y = 4.62); #1 is the one nearer the arc's start (the right one). Two
    // regions: the lens between the circle's top and the arc, and the part of the disc under the arc.
    REQUIRE(r.regions.size() == 2);
    MESSAGE(r.regions[0].key << " | " << r.regions[1].key);
    CHECK(keys(r) == std::vector<std::string>{"c1[c1*u1#1~c1*u1#2],u1[c1*u1#1~c1*u1#2]", "c1[c1*u1#2~c1*u1#1],u1[c1*u1#1~c1*u1#2]"});
    for (const auto& region : r.regions) {
        checkFace(region);
        checkLoops(region);
        extrude(region);
    }
    // The lens by Simpson's rule over x between the crossings (|x| < x0); the rest of the disc is the other region.
    const double x0 = std::sqrt((1.0 - 36.0 / 25.0) / (1.0 / 100.0 - 1.0 / 25.0));
    double lens = 0.0;
    const int n = 20000;
    for (int i = 0; i <= n; ++i) {
        const double x = -x0 + 2.0 * x0 * i / n;
        const double f = std::sqrt(36.0 - x * x) - 5.0 * std::sqrt(1.0 - x * x / 100.0);
        lens += f * (i == 0 || i == n ? 1.0 : (i % 2 ? 4.0 : 2.0));
    }
    lens *= 2.0 * x0 / n / 3.0;
    CHECK(r.regions[0].area == doctest::Approx(lens).epsilon(1e-9));
    CHECK(r.regions[1].area == doctest::Approx(kPi * 36.0 - lens).epsilon(1e-9));
}

TEST_CASE("profiles ellipse arcs: a line ending on an ellipse arc cuts it there (a T), the half ellipse falls into two regions") {
    sketch::Sketch s;
    addEllipseArc(s, "u1", 0, 0, 10, 5, 0.0, 0.0, kPi);
    addLine(s, "l1", "u1e", "u1s");
    addPoint(s, "q", 0, 0);   // on l1
    addPoint(s, "t", 0, 5);   // on the arc (t = pi / 2)
    addLine(s, "l2", "q", "t");
    const auto r = model::findRegions(s);
    // l2 ends at q on l1 and at t on the arc: it cuts both there, the pieces carry the names of those points.
    REQUIRE(r.regions.size() == 2);
    CHECK(r.regions[0].area == doctest::Approx(0.25 * kPi * 50.0).epsilon(1e-9));
    CHECK(r.regions[1].area == doctest::Approx(0.25 * kPi * 50.0).epsilon(1e-9));
    for (const auto& region : r.regions) {
        MESSAGE(region.key);
        checkFace(region);
        extrude(region);
    }
}

// The lens between the right half of the ellipse 10 x 5 and the right half of the circle of radius 5, both around the origin:
// they touch at (0, -5) and (0, 5), where they share their end points. Both end points lie `off` mm beyond the curves along
// their common normal (the solver of an offset chain holds a tangential joint only that accurately).
sketch::Sketch tangentLens(double off) {
    sketch::Sketch s;
    addEllipseArc(s, "u1", 0, 0, 10, 5, 0.0, 3.0 * kPi / 2.0, 5.0 * kPi / 2.0);
    for (auto& p : s.points) {
        if (p.id == "u1s") p.y = -5.0 - off;
        if (p.id == "u1e") p.y = 5.0 + off;
    }
    addPoint(s, "a1c", 0, 0);
    s.arcs.push_back({"a1", "a1c", "u1s", "u1e", 5.0, false, false});
    return s;
}

TEST_CASE("profiles ellipse arcs: an ellipse arc and an arc tangent at both ends close a lens; the key and the area hold") {
    const auto r = model::findRegions(tangentLens(0.0));
    REQUIRE(keys(r) == std::vector<std::string>{"a1,u1"});
    const auto& region = r.regions[0];
    CHECK(region.area == doctest::Approx(0.5 * kPi * 50.0 - 0.5 * kPi * 25.0).epsilon(1e-12));
    CHECK(region.curveCount() == 2);
    // The ellipse arc runs from t = 3 pi / 2 to 5 pi / 2: over its seam.
    const auto& arc = *std::find_if(region.outer.curves.begin(), region.outer.curves.end(), [](const auto& c) { return c.id == "u1"; });
    CHECK(arc.t0 == doctest::Approx(3.0 * kPi / 2.0).epsilon(1e-12));
    CHECK(arc.t1 == doctest::Approx(5.0 * kPi / 2.0).epsilon(1e-12));
    checkFace(region);
    checkLoops(region);
    extrude(region);
}

TEST_CASE("profiles ellipse arcs: tangential joints that are only held to 1e-5 mm still give the lens (touching distance)") {
    // Measured: the end points lie `off` beyond both curves, which touch (are tangent) at the places 'off' away from them. Up to
    // the touching distance (1e-6 mm; two vertices closer than 2e-6 are one) the end point and the tangent contact are one vertex
    // and the key is the plain "a1,u1". Beyond it the contact is a vertex of its own (a1*u1#1, #2) and the two slivers between
    // it and the end point bound nothing: still the one region of the same area and a valid face, but a longer key. Keys of
    // regions that depend on tangential joints held only to 1e-5 mm therefore can change when the solver lands on the other
    // side of that distance (the offset of a chain with tangent arcs); the region and its face never break.
    const double exact = 0.5 * kPi * 50.0 - 0.5 * kPi * 25.0;
    for (const double off : {1e-9, 1e-7, 5e-7, 1e-6, 2e-6, 5e-6, 1e-5, 2e-5}) {
        CAPTURE(off);
        const auto r = model::findRegions(tangentLens(off));
        REQUIRE(r.regions.size() == 1);
        CHECK(r.regions[0].area == doctest::Approx(exact).epsilon(1e-9));
        if (off <= 1e-6) CHECK(r.regions[0].key == "a1,u1");
        else CHECK(r.regions[0].key == "a1[a1*u1#1~a1*u1#2],u1[a1*u1#1~a1*u1#2]");
        checkFace(r.regions[0], 1e-7);
        extrude(r.regions[0]);
    }
}

TEST_CASE("profiles ellipse arcs: the same joints of a line and an arc (the exact formulas): lines 1e-5 mm off the circle still close the D") {
    // A D: the right half of the circle of radius 5 and three lines; the lines at the tangential joints lie `off` mm outside the
    // circle (off > 0: they miss it) or inside it (off < 0: they would cross it, but only where the arc does not run). The
    // existing exact formulas for lines and arcs keep the key at every offset measured (up to 1e-5 mm).
    const auto build = [](double off) {
        sketch::Sketch s;
        addPoint(s, "c", 0, 0);
        addPoint(s, "b", 0, -5.0 - off);
        addPoint(s, "t", 0, 5.0 + off);
        addPoint(s, "lb", -8, -5.0 - off);
        addPoint(s, "lt", -8, 5.0 + off);
        s.arcs.push_back({"a1", "c", "b", "t", 5.0, false, false});
        addLine(s, "l1", "t", "lt");
        addLine(s, "l2", "lt", "lb");
        addLine(s, "l3", "lb", "b");
        return s;
    };
    for (const double off : {0.0, 1e-7, 1e-6, 5e-6, 1e-5, -1e-7, -1e-6, -5e-6, -1e-5}) {
        CAPTURE(off);
        const auto r = model::findRegions(build(off));
        std::string text;
        for (const auto& region : r.regions) text += region.key + " (" + std::to_string(region.area) + ") ";
        MESSAGE("off " << off << ": " << r.regions.size() << " regions: " << text);
        REQUIRE(r.regions.size() == 1);
        CHECK(r.regions[0].area == doctest::Approx(80.0 + 0.5 * kPi * 25.0).epsilon(1e-5));  // the corners moved by off
        CHECK(r.regions[0].key == "a1,l1,l2,l3");
    }
}

TEST_CASE("profiles ellipse arcs: construction ellipse arcs and ellipse arcs without length between their ends bound nothing") {
    sketch::Sketch s;
    addEllipseArc(s, "u1", 0, 0, 10, 5, 0.0, 0.0, kPi, true);
    addLine(s, "l1", "u1e", "u1s");
    CHECK(model::findRegions(s).regions.empty());
    // An arc whose end is the point group of its start (a coincident constraint) is skipped like such an arc of a circle.
    sketch::Sketch t;
    addEllipseArc(t, "u1", 0, 0, 10, 5, 0.0, 0.0, kPi);
    t.constraints.push_back({});
    t.constraints.back().type = sketch::ConstraintType::Coincident;
    t.constraints.back().refs = {"u1s", "u1e"};
    t.constraints.back().driving = true;
    CHECK(model::findRegions(t).regions.empty());
}

TEST_CASE("profiles ellipse arcs: PlaneCurve of an ellipse arc: parameters of the whole ellipse, crossings only on the arc, box over the seam") {
    model::LoopEllipse e;
    e.center = {1.0, 2.0};
    e.axis = {1.0, 0.0};
    e.major = 10.0;
    e.minor = 5.0;
    // From t = 5 to 8 (over the major end at 2 pi).
    const auto arc = model::curves::PlaneCurve::ellipseArc(e, 5.0, 8.0);
    CHECK_FALSE(arc.periodic());
    CHECK(arc.first() == doctest::Approx(5.0).epsilon(1e-15));
    CHECK(arc.last() == doctest::Approx(8.0).epsilon(1e-15));
    const auto whole = model::curves::PlaneCurve::ellipse(e);
    for (const double t : {5.0, 6.0, 2.0 * kPi, 7.0, 8.0}) {
        CAPTURE(t);
        CHECK(arc.value(t).x == doctest::Approx(whole.value(t).x).epsilon(1e-13));
        CHECK(arc.value(t).y == doctest::Approx(whole.value(t).y).epsilon(1e-13));
    }
    double x0 = 0, y0 = 0, x1 = 0, y1 = 0;
    arc.box(x0, y0, x1, y1);
    CHECK(x1 >= 11.0 - 1e-9);                       // majorEnd (11, 2) lies on the arc
    CHECK(y1 >= 7.0 - 1e-9);                         // the top (1, 7) at t = 5 pi / 2 = 7.85
    CHECK(y0 <= 2.0 + 5.0 * std::sin(5.0) + 1e-9);   // the start
    // A vertical line x = 1 crosses the whole ellipse at t = pi / 2 (1.57, before the arc), 3 pi / 2 (4.71, before it) and
    // 5 pi / 2 (7.85, inside it): one hit, at the parameter beyond 2 pi, at the top (1, 7).
    const auto line = model::curves::PlaneCurve::line({1.0, -20.0}, {1.0, 20.0});
    const auto hits = model::curves::intersect(arc, line, 1e-6, 1e-5);
    REQUIRE(hits.size() == 1);
    CHECK(hits[0].ta == doctest::Approx(5.0 * kPi / 2.0).epsilon(1e-9));
    CHECK(hits[0].p.y == doctest::Approx(7.0).epsilon(1e-9));
    // x = 1 + 10 cos 1: t = 1 (before the arc), 2 pi - 1 = 5.28 and 2 pi + 1 = 7.28 (both inside it), in this order.
    const double x = 1.0 + 10.0 * std::cos(1.0);
    const auto hits2 = model::curves::intersect(arc, model::curves::PlaneCurve::line({x, -20.0}, {x, 20.0}), 1e-6, 1e-5);
    REQUIRE(hits2.size() == 2);
    CHECK(hits2[0].ta == doctest::Approx(2.0 * kPi - 1.0).epsilon(1e-9));
    CHECK(hits2[1].ta == doctest::Approx(2.0 * kPi + 1.0).epsilon(1e-9));
    // Ranges the kernel curve cannot hold are refused.
    CHECK_THROWS_AS(model::curves::PlaneCurve::ellipseArc(e, 7.0, 8.0), std::invalid_argument);
    CHECK_THROWS_AS(model::curves::PlaneCurve::ellipseArc(e, 1.0, 1.0), std::invalid_argument);
    CHECK_THROWS_AS(model::curves::PlaneCurve::ellipseArc(e, 1.0, 1.0 + 2.0 * kPi), std::invalid_argument);
}

// ---------------------------------------------------------------------------------------------------- splines, conics

TEST_CASE("profiles curves: a spline closed by a line, a conic closed by a line, a periodic spline alone") {
    SUBCASE("spline and line") {
        sketch::Sketch s;
        for (const auto& [id, x, y] : {std::tuple{"s0", 0.0, 0.0}, std::tuple{"s1", 3.0, 12.0}, std::tuple{"s2", 10.0, -20.0}, std::tuple{"s3", 15.0, 10.0},
                                       std::tuple{"s4", 20.0, 0.0}})
            addPoint(s, id, x, y);
        sketch::Spline sp;
        sp.id = "n1";
        sp.degree = 3;
        sp.poles = {"s0", "s1", "s2", "s3", "s4"};
        sp.knots = {0.0, 1.0, 2.0};
        sp.mults = {4, 1, 4};
        s.splines.push_back(sp);
        addLine(s, "l1", "s4", "s0");
        const auto r = model::findRegions(s);
        REQUIRE(!r.regions.empty());
        double sum = 0.0;
        for (const auto& region : r.regions) {
            checkFace(region);
            checkLoops(region);
            extrude(region);
            sum += region.area;
        }
        // The spline crosses the line: more than one region, their keys from the crossings.
        CHECK(r.regions.size() >= 2);
        CHECK(sum > 0.0);
    }
    SUBCASE("spline above a line: one region l1,n1") {
        sketch::Sketch s;
        for (const auto& [id, x, y] : {std::tuple{"s0", 0.0, 0.0}, std::tuple{"s1", 3.0, 12.0}, std::tuple{"s2", 9.0, 4.0}, std::tuple{"s3", 15.0, 10.0},
                                       std::tuple{"s4", 20.0, 0.0}})
            addPoint(s, id, x, y);
        sketch::Spline sp;
        sp.id = "n1";
        sp.degree = 3;
        sp.poles = {"s0", "s1", "s2", "s3", "s4"};
        sp.knots = {0.0, 1.0, 2.0};
        sp.mults = {4, 1, 4};
        s.splines.push_back(sp);
        addLine(s, "l1", "s4", "s0");
        const auto r = model::findRegions(s);
        REQUIRE(keys(r) == std::vector<std::string>{"l1,n1"});
        checkFace(r.regions[0]);
        checkLoops(r.regions[0]);
        extrude(r.regions[0]);
    }
    SUBCASE("conic and line") {
        sketch::Sketch s;
        addPoint(s, "c0", 0, 0);
        addPoint(s, "c1", 10, 10);
        addPoint(s, "c2", 20, 0);
        s.conics.push_back({"o1", "c0", "c1", "c2", 0.3, false});
        addLine(s, "l1", "c2", "c0");
        const auto r = model::findRegions(s);
        REQUIRE(keys(r) == std::vector<std::string>{"l1,o1"});
        checkFace(r.regions[0]);
        checkLoops(r.regions[0]);
        extrude(r.regions[0]);
    }
    SUBCASE("periodic spline") {
        sketch::Sketch s;
        const std::vector<std::pair<double, double>> pts{{10, 0}, {8, 8}, {0, 12}, {-9, 7}, {-11, -2}, {-4, -9}, {6, -8}};
        sketch::Spline sp;
        sp.id = "n1";
        sp.degree = 3;
        sp.periodic = true;
        for (std::size_t i = 0; i < pts.size(); ++i) {
            addPoint(s, "s" + std::to_string(i), pts[i].first, pts[i].second);
            sp.poles.push_back("s" + std::to_string(i));
        }
        for (std::size_t i = 0; i <= pts.size(); ++i) {
            sp.knots.push_back(static_cast<double>(i));
            sp.mults.push_back(1);
        }
        s.splines.push_back(sp);
        const auto r = model::findRegions(s);
        REQUIRE(keys(r) == std::vector<std::string>{"n1"});
        checkFace(r.regions[0]);
        checkLoops(r.regions[0]);
        const model::ProfileFace pf = model::buildProfileFace(r.regions[0], kFlat);
        REQUIRE(pf.seams.size() == 1);
        CHECK(pf.seams[0].first == "n1");
        if (const auto body = extrude(r.regions[0]))
            CHECK(std::any_of(body->edges.begin(), body->edges.end(), [](const auto& e) { return e.name == "f9:seam:n1"; }));
    }
}

TEST_CASE("profiles curves: a spline crossing itself (figure of eight) gives two regions, the loops told apart by +2") {
    sketch::Sketch s;
    const std::vector<std::pair<double, double>> pts{{12, 0}, {6, 7}, {-6, -7}, {-12, 0}, {-6, 7}, {6, -7}};
    sketch::Spline sp;
    sp.id = "n1";
    sp.degree = 3;
    sp.periodic = true;
    for (std::size_t i = 0; i < pts.size(); ++i) {
        addPoint(s, "s" + std::to_string(i), pts[i].first, pts[i].second);
        sp.poles.push_back("s" + std::to_string(i));
    }
    for (std::size_t i = 0; i <= pts.size(); ++i) {
        sp.knots.push_back(static_cast<double>(i));
        sp.mults.push_back(1);
    }
    s.splines.push_back(sp);
    const auto r = model::findRegions(s);
    CHECK(keys(r) == std::vector<std::string>{"n1[n1*n1~n1*n1]", "n1[n1*n1~n1*n1]+2"});
    REQUIRE(r.regions.size() == 2);
    CHECK(r.regions[0].area == doctest::Approx(r.regions[1].area).epsilon(1e-9));  // symmetric about the origin
    for (const auto& region : r.regions) {
        checkFace(region);
        checkLoops(region);
        extrude(region);
    }
}

// ---------------------------------------------------------------------------------------------------- text

TEST_CASE("profiles curves: the letters H, t, o and 8 of Geist are one letter region each, counters as holes and regions") {
    struct Case {
        const char* name;
        const glyphs::Glyph* glyph;
        std::size_t holes;
    };
    for (const Case& c : {Case{"H", &glyphs::kGlyphH, 0}, Case{"t", &glyphs::kGlyphT, 0}, Case{"o", &glyphs::kGlyphO, 1}, Case{"8", &glyphs::kGlyph8, 2}}) {
        INFO("letter " << c.name);
        sketch::Sketch s;
        addText(s, "t1", *c.glyph);
        const auto r = model::findRegions(s);
        const Flat flat = flatten(*c.glyph);
        const GlyphRegions g = sortGlyph(r, flat);
        REQUIRE(g.letter.size() == 1);
        CHECK(g.letter[0]->holes.size() == c.holes);
        CHECK(g.counters.size() == c.holes);
        // Every curve of the letter is an outline of the text.
        for (const auto& id : g.letter[0]->outerIds()) CHECK(model::elementOf(id) == "t1");
        CHECK(g.letter[0]->area == doctest::Approx(nonzeroArea(flat)).epsilon(1e-5));
        for (const auto& region : r.regions) {
            checkFace(region, 1e-7);
            checkLoops(region);
            extrude(region);
        }
    }
}

// Raw glyph outlines as the font has them, not merged: one outline per letter whose strokes run over each other, so the
// outline crosses itself and small loops lie inside the strokes (winding -2). Made like profiles_curves_glyphs.hpp from
// Geist-Variable.woff2 (wght 100 and 400), each coordinate times 10 / 710 and rounded to 1e-6 mm.
TEST_CASE("profiles curves: a raw outline crossing itself (L and H of Geist Thin, L of Geist Regular) is cut and merged by the nonzero rule") {
    struct Case {
        const char* name;
        glyphs::Glyph glyph;
    };
    const Case cases[] = {
        {"L wght 100", glyphs::Glyph{7.746479, {{0, 1.352113, 0, 1, 1.352113, 10, 1, 1.802817, 10, 1, 1.802817, 0.295775, 1, 1.704225, 0.422535, 1, 7.183099, 0.422535, 1, 7.183099, 0}}}},
        {"H wght 100", glyphs::Glyph{9.521127, {{0, 1.352113, 0, 1, 1.352113, 10, 1, 1.802817, 10, 1, 1.802817, 5.211268, 1, 1.676056, 5.338028, 1, 7.830986, 5.338028, 1, 7.71831, 5.211268, 1, 7.71831, 10, 1, 8.169014, 10, 1, 8.169014, 0, 1, 7.71831, 0, 1, 7.71831, 5.056338, 1, 7.830986, 4.915493, 1, 1.676056, 4.915493, 1, 1.802817, 5.056338, 1, 1.802817, 0}}}},
        {"L wght 400", glyphs::Glyph{8.169014, {{0, 1.295775, 0, 1, 1.295775, 10, 1, 2.507042, 10, 1, 2.507042, 0.56338, 1, 1.901408, 1.183099, 1, 7.507042, 1.183099, 1, 7.507042, 0}}}},
    };
    for (const Case& c : cases) {
        INFO(c.name);
        sketch::Sketch s;
        addText(s, "t1", c.glyph);
        const auto r = model::findRegions(s);
        const Flat flat = flatten(c.glyph);
        const GlyphRegions g = sortGlyph(r, flat);
        // One letter region, as large as the nonzero rule says (the loops inside the strokes counted once), and no other region:
        // a loop inside a stroke is no counter.
        REQUIRE(g.letter.size() == 1);
        CHECK(g.counters.empty());
        CHECK(r.regions.size() == 1);
        CHECK(g.letter[0]->holes.empty());
        // The scanline measure misses up to half a scanline along every level edge: about 2e-5 of the area on the thin foot of
        // the L (0.42 mm high), so the exact check follows by hand below.
        CHECK(g.letter[0]->area == doctest::Approx(nonzeroArea(flat)).epsilon(3e-5));
        for (const auto& region : r.regions) {
            checkFace(region, 1e-7);
            checkLoops(region);
            extrude(region);
        }
    }
    // The thin L by hand: stem 32 x 710 and foot 382 x 30 font units, nothing of the small loop counted twice (the whole
    // outline counted with its winding would be 7 x 9 / 2 units larger).
    sketch::Sketch s;
    addText(s, "t1", cases[0].glyph);
    const auto r = model::findRegions(s);
    REQUIRE(r.regions.size() == 1);
    CHECK(r.regions[0].area == doctest::Approx((32.0 * 710.0 + 382.0 * 30.0) * (10.0 / 710.0) * (10.0 / 710.0)).epsilon(1e-5));
}

TEST_CASE("profiles curves: selfIntersectPieces finds the crossing of a thin L at the foot and no joint, and refuses other curves") {
    // The outline of the L of Geist at weight 100 in font units: six corners, the foot runs from (121, 30) into the stem.
    const std::vector<model::PlanePoint> corners{{96, 0}, {96, 710}, {128, 710}, {128, 21}, {121, 30}, {510, 30}, {510, 0}};
    model::LoopBSpline b;
    b.degree = 3;
    b.periodic = true;
    for (std::size_t k = 0; k < corners.size(); ++k) {
        const model::PlanePoint p = corners[k], q = corners[(k + 1) % corners.size()];
        b.poles.push_back(p);
        b.poles.push_back({p.x + (q.x - p.x) / 3.0, p.y + (q.y - p.y) / 3.0});
        b.poles.push_back({p.x + 2.0 * (q.x - p.x) / 3.0, p.y + 2.0 * (q.y - p.y) / 3.0});
        b.knots.push_back(static_cast<double>(k));
        b.mults.push_back(3);
    }
    b.knots.push_back(static_cast<double>(corners.size()));
    b.mults.push_back(3);
    b.weights.assign(b.poles.size(), 1.0);
    const auto hits = model::curves::selfIntersectPieces(b, 1e-6, 1e-5);
    REQUIRE(hits.size() == 1);
    // On the stem edge (piece 2, from (128, 710) down to (128, 21)) at y = 30 and on the foot (piece 4) at x = 128.
    CHECK(hits[0].p.x == doctest::Approx(128.0).epsilon(1e-9));
    CHECK(hits[0].p.y == doctest::Approx(30.0).epsilon(1e-9));
    CHECK(hits[0].ta == doctest::Approx(2.0 + 680.0 / 689.0).epsilon(1e-9));
    CHECK(hits[0].tb == doctest::Approx(4.0 + 7.0 / 389.0).epsilon(1e-9));
    // Not a chain of Bezier pieces: refused, the caller then searches the whole curve.
    model::LoopBSpline other = b;
    other.mults[1] = 2;
    CHECK_THROWS_AS((void)model::curves::selfIntersectPieces(other, 1e-6, 1e-5), std::invalid_argument);
}

TEST_CASE("profiles curves: a text turned and moved gives the same keys and areas") {
    sketch::Sketch a, b;
    addText(a, "t1", glyphs::kGlyph8);
    addText(b, "t1", glyphs::kGlyph8);
    b.points[0] = {"t1a", 40.0, -3.0, false};
    b.points[1] = {"t1d", 40.0 + glyphs::kGlyph8.advance * std::cos(0.7), -3.0 + glyphs::kGlyph8.advance * std::sin(0.7), false};
    const auto ra = model::findRegions(a), rb = model::findRegions(b);
    REQUIRE(keys(ra) == keys(rb));
    for (std::size_t i = 0; i < ra.regions.size(); ++i) CHECK(ra.regions[i].area == doctest::Approx(rb.regions[i].area).epsilon(1e-9));
}

TEST_CASE("profiles curves: a rectangle across the H cuts the letter and the letter cuts the rectangle") {
    sketch::Sketch s;
    addText(s, "t1", glyphs::kGlyphH);
    addPoint(s, "p1", -1, 3);
    addPoint(s, "p2", 11, 3);
    addPoint(s, "p3", 11, 7);
    addPoint(s, "p4", -1, 7);
    addLine(s, "l1", "p1", "p2");
    addLine(s, "l2", "p2", "p3");
    addLine(s, "l3", "p3", "p4");
    addLine(s, "l4", "p4", "p1");
    const auto r = model::findRegions(s);
    const Flat flat = flatten(glyphs::kGlyphH);
    // Inside the band: the letter's middle (stems and bar) and four parts of the rectangle around it; outside the band two
    // stem ends above and two below.
    CHECK(r.regions.size() == 9);
    CHECK(totalArea(r) == doctest::Approx(48.0 + nonzeroArea(flat, -1e300, 3.0) + nonzeroArea(flat, 7.0, 1e300)).epsilon(1e-5));
    for (const auto& region : r.regions) {
        checkFace(region, 1e-7);
        extrude(region);
    }
}

TEST_CASE("profiles curves: side faces of an extruded letter are named per smooth section with /k") {
    sketch::Sketch s;
    addText(s, "t1", glyphs::kGlyphO);
    const auto r = model::findRegions(s);
    const Flat flat = flatten(glyphs::kGlyphO);
    const GlyphRegions g = sortGlyph(r, flat);
    REQUIRE(g.letter.size() == 1);
    // The o is smooth all round: each outline is one closed edge with a seam, no sections.
    const model::ProfileFace po = model::buildProfileFace(*g.letter[0], kFlat);
    std::set<std::string> edges, seams;
    for (const auto& [name, e] : po.edges) edges.insert(name);
    for (const auto& [name, v] : po.seams) seams.insert(name);
    CHECK(edges == std::set<std::string>{"t1.0", "t1.1"});
    CHECK(seams == edges);
    if (const auto body = extrude(*g.letter[0])) {
        std::set<std::string> faces;
        for (const auto& f : body->faces) faces.insert(f.name);
        CHECK(faces == std::set<std::string>{"f9:start", "f9:end", "f9:side:t1.0", "f9:side:t1.1"});
    }

    // The H: straight pieces meeting at corners, so every piece of the outline is a section of its own.
    sketch::Sketch h;
    addText(h, "t1", glyphs::kGlyphH);
    const auto rh = model::findRegions(h);
    REQUIRE(rh.regions.size() == 1);
    // One kernel edge per section, every name once, sections of a piece named <piece>/k.
    const model::ProfileFace ph = model::buildProfileFace(rh.regions[0], kFlat);
    std::set<std::string> names;
    for (const auto& [name, e] : ph.edges) names.insert(name);
    CHECK(ph.edges.size() == rh.regions[0].curveCount());
    CHECK(names.size() == ph.edges.size());
    CHECK(ph.edges.size() == 12);  // the outline of the H after the overlapping strokes are merged
    const auto hb = extrude(rh.regions[0]);
    REQUIRE(hb);
    std::size_t sections = 0;
    for (const auto& f : hb->faces)
        if (f.name.rfind("f9:side:", 0) == 0) ++sections;
    CHECK(sections == rh.regions[0].curveCount());
}

// ---------------------------------------------------------------------------------------------------- sketch.solve

namespace {

class CaptureOutput : public Output {
public:
    void send(const std::string& header, const std::vector<std::uint8_t>*) override { replies.push_back(Json::parse(header)); }
    std::vector<Json> replies;
};

// The answer of sketch.solve with profiles for a sketch given as JSON.
Json solveWithProfiles(const Json& sketch) {
    CaptureOutput out;
    Engine engine(out, EngineOptions{});
    const auto call = [&](Json msg, int id) {
        msg["id"] = id;
        engine.receive(msg.dump(), {});
        while (engine.runNext(false)) {
        }
        REQUIRE_FALSE(out.replies.empty());
        return out.replies.back();
    };
    (void)call(Json{{"type", "hello"}, {"protocol", protocol::kVersion}, {"protocolId", protocol::kProtocolId}, {"client", "unit test"}}, 1);
    return call(Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"profiles", true}}, 2);
}

} // namespace

TEST_CASE("profiles curves: a region of a text is determined when its text is (state of t1 for the outline t1.0)") {
    const glyphs::Glyph& g = glyphs::kGlyphH;
    Json contours = Json::array();
    for (const auto& path : g.contours) contours.push_back(Json{{"path", path}});
    const auto sketchWith = [&](bool level) {
        Json s{{"points", Json::array({Json{{"id", "ta"}, {"x", 0.0}, {"y", 0.0}}, Json{{"id", "td"}, {"x", g.advance}, {"y", 0.0}}})},
               {"lines", Json::array({Json{{"id", "l1"}, {"p1", "ta"}, {"p2", "td"}, {"construction", true}}})},
               {"circles", Json::array()},
               {"texts", Json::array({Json{{"id", "t1"},
                                           {"text", "H"},
                                           {"font", "Geist"},
                                           {"weight", 400},
                                           {"height", Json{{"value", 10.0}, {"unit", "mm"}}},
                                           {"anchor", "ta"},
                                           {"direction", "td"},
                                           {"advance", g.advance},
                                           {"contours", contours},
                                           {"construction", false}}})},
               {"constraints", Json::array({Json{{"id", "k1"}, {"kind", "fix"}, {"refs", {"ta"}}}})}};
        // The text can still turn about its anchor until its baseline is level.
        if (level) s["constraints"].push_back(Json{{"id", "k2"}, {"kind", "horizontal"}, {"refs", {"l1"}}});
        return s;
    };
    for (const bool level : {false, true}) {
        INFO("level " << level);
        const Json r = solveWithProfiles(sketchWith(level));
        REQUIRE(r["type"] == "sketchSolveResult");
        REQUIRE(r["status"] == "solved");
        REQUIRE(r["profiles"].size() == 1);
        CHECK(r["profiles"][0]["key"].get<std::string>().rfind("t1.0", 0) == 0);
        CHECK(r["profiles"][0]["determined"] == level);
    }
}

// ---------------------------------------------------------------------------------------------------- tessellation

TEST_CASE("profiles curves: outlines of general curves are cut like circles (measurement)") {
    // The chord deviation the fill and outlines of a circle get today (BRepMesh: its edges are cut by
    // GCPnts_TangentialDeflection with half the deflection and half the angle, BRepMesh_CurveTessellator::init), against
    // GCPnts_TangentialDeflection and GCPnts_QuasiUniformDeflection with the full and the halved values, and the ellipse.
    const double r0 = 10.0;
    sketch::Sketch s;
    addPoint(s, "pc", 0, 0);
    s.circles.push_back({"c1", "pc", r0, false, false});
    const auto rc = model::findRegions(s);
    REQUIRE(rc.regions.size() == 1);
    const model::RegionTriangles tri = model::triangulateRegion(rc.regions[0]);
    const auto maxChordDeviation = [&](const std::vector<float>& pts) {
        double worst = 0.0;
        for (std::size_t i = 0; i < pts.size() / 2; ++i) {
            const std::size_t j = (i + 1) % (pts.size() / 2);
            const double mx = 0.5 * (static_cast<double>(pts[2 * i]) + pts[2 * j]), my = 0.5 * (static_cast<double>(pts[2 * i + 1]) + pts[2 * j + 1]);
            worst = std::max(worst, r0 - std::hypot(mx, my));
        }
        return worst;
    };
    const double mesher = maxChordDeviation(tri.loops[0]);
    const model::MeshQuality q = model::meshQuality(model::DisplayAccuracy::Normal);
    const Geom2dAdaptor_Curve circle(new Geom2d_Circle(gp_Circ2d(gp_Ax22d(gp_Pnt2d(0, 0), gp_Dir2d(1, 0), gp_Dir2d(0, 1)), r0)));
    const GCPnts_TangentialDeflection tangentialFull(circle, q.angleDeg * kPi / 180.0, q.deflection);
    const GCPnts_TangentialDeflection tangential(circle, 0.5 * q.angleDeg * kPi / 180.0, 0.5 * q.deflection);
    const GCPnts_QuasiUniformDeflection quasiFull(circle, q.deflection);
    const GCPnts_QuasiUniformDeflection quasi(circle, 0.5 * q.deflection);
    const auto deviation = [&](int count, const auto& param) {
        double worst = 0.0;
        for (int i = 1; i < count; ++i) worst = std::max(worst, r0 * (1.0 - std::cos((param(i + 1) - param(i)) / 2.0)));
        return worst;
    };
    const double dTangential = deviation(tangential.NbPoints(), [&](int i) { return tangential.Parameter(i); });
    const double dQuasi = deviation(quasi.NbPoints(), [&](int i) { return quasi.Parameter(i); });
    const double dTangentialFull = deviation(tangentialFull.NbPoints(), [&](int i) { return tangentialFull.Parameter(i); });
    const double dQuasiFull = deviation(quasiFull.NbPoints(), [&](int i) { return quasiFull.Parameter(i); });
    MESSAGE("circle r 10 mm, deflection " << q.deflection << " mm, angle " << q.angleDeg << " deg: mesher " << tri.loops[0].size() / 2 << " segments, "
                                          << mesher << " mm; TangentialDeflection full " << tangentialFull.NbPoints() - 1 << " segments, " << dTangentialFull
                                          << " mm, halved " << tangential.NbPoints() - 1 << " segments, " << dTangential << " mm; QuasiUniformDeflection full "
                                          << quasiFull.NbPoints() - 1 << " segments, " << dQuasiFull << " mm, halved " << quasi.NbPoints() - 1 << " segments, " << dQuasi
                                          << " mm");
    CHECK(mesher <= q.deflection * 1.0001);
    CHECK(tri.loops[0].size() / 2 == static_cast<std::size_t>(tangential.NbPoints() - 1));

    // The ellipse: the outline from the mesher, and the polyline used when it has none, both within the deflection.
    sketch::Sketch e;
    addEllipse(e, "e1", 0, 0, 10, 5);
    const auto re = model::findRegions(e);
    const model::RegionTriangles et = model::triangulateRegion(re.regions[0]);
    double worst = 0.0;
    for (std::size_t i = 0; i < et.loops[0].size() / 2; ++i) {
        const std::size_t j = (i + 1) % (et.loops[0].size() / 2);
        const double mx = 0.5 * (static_cast<double>(et.loops[0][2 * i]) + et.loops[0][2 * j]);
        const double my = 0.5 * (static_cast<double>(et.loops[0][2 * i + 1]) + et.loops[0][2 * j + 1]);
        worst = std::max(worst, 1.0 - std::hypot(mx / 10.0, my / 5.0));
    }
    const auto line = model::curves::polyline(model::curves::PlaneCurve::ellipse({{0, 0}, {1, 0}, 10, 5}), 0.0, 2.0 * kPi, 0.5 * q.deflection, 0.5 * q.angleDeg * kPi / 180.0);
    MESSAGE("ellipse 10 x 5 mm: mesher " << et.loops[0].size() / 2 << " points (relative radial gap " << worst << "), polyline " << line.size() - 1 << " segments");
    CHECK(et.loops[0].size() / 2 + 1 == line.size());
}
