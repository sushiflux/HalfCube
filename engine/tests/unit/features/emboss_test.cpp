// The emboss step. The kernel side (features/emboss_ops.hpp) with these cases:
// a rectangle on a cylinder against the tool volume worked out by hand (raised and engraved), a circle, an L, a ring with a
// hole, a rectangle over the top edge (trimmed), a sphere, a B-spline face, two faces at once, a text of 20 letters (measured), and the
// refusals. Then the step through a whole rebuild as a client sends it: volumes, the direction rules, the document checks, the cache.
#include "features/combine_ops.hpp"
#include "features/emboss_ops.hpp"
#include "features/naming_fixture.hpp"
#include "model/profiles.hpp"
#include "model/shape_tools.hpp"
#include "profiles_curves_glyphs.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepGProp.hxx>
#include <BRepOffsetAPI_ThruSections.hxx>
#include <BRepOffset_MakeOffset.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <GProp_GProps.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <NCollection_HArray1.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>

#include <doctest/doctest.h>

#include <chrono>
#include <cmath>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using features::SketchProfile;
using features::emboss::buildEmbossTool;
using features::emboss::EmbossOutcome;
using features::emboss::EmbossParams;
using features::emboss::TargetFace;

namespace {

// ---------------------------------------------------------------------------------------------- the kernel side

double volume(const TopoDS_Shape& s) { return kernel::inspectShape(s).volume; }
[[maybe_unused]] double plainVolume(const TopoDS_Shape& s) {
    GProp_GProps p;
    BRepGProp::VolumeProperties(s, p);
    return p.Mass();
}

// The area between the circles of radius r and r + d for |x| <= w / 2 on one side of the axis: the cross section of the tool a rectangle of
// width w makes on a cylinder of radius r with the depth d (exact).
double ringStrip(double r, double d, double w) {
    const auto F = [](double x, double R) { return (x * std::sqrt(R * R - x * x) + R * R * std::asin(x / R)) / 2.0; };
    const double a = w / 2.0;
    return 2.0 * (F(a, r + d) - F(a, r));
}

// The sketch plane y = y0 seen from +Y: u along +X, v along +Z, normal -Y (right-handed: u x v = normal).
model::Frame frontPlane(double y0) { return model::Frame{{0.0, y0, 0.0}, {1.0, 0.0, 0.0}, {0.0, 0.0, 1.0}, {0.0, -1.0, 0.0}}; }

struct Sk {
    sketch::Sketch s;
    void pt(const std::string& id, double x, double y) { s.points.push_back({id, x, y, false}); }
    // A closed polygon: points <p>1.., lines <p>1.. (line k from corner k to k + 1).
    void polygon(const std::string& p, const std::vector<std::pair<double, double>>& corners) {
        for (std::size_t i = 0; i < corners.size(); ++i) pt("q" + p + std::to_string(i + 1), corners[i].first, corners[i].second);
        for (std::size_t i = 0; i < corners.size(); ++i)
            s.lines.push_back({p + std::to_string(i + 1), "q" + p + std::to_string(i + 1), "q" + p + std::to_string((i + 1) % corners.size() + 1), false, false, false});
    }
    void rect(const std::string& p, double x0, double y0, double x1, double y1) { polygon(p, {{x0, y0}, {x1, y0}, {x1, y1}, {x0, y1}}); }
    void circle(const std::string& id, double cx, double cy, double r) {
        pt(id + "c", cx, cy);
        s.circles.push_back({id, id + "c", r, false, false});
    }
    // A text of one glyph with its baseline from (x, y) along +u.
    void text(const std::string& id, const glyphs::Glyph& g, double x, double y) {
        pt(id + "a", x, y);
        pt(id + "d", x + g.advance, y);
        sketch::Text t;
        t.id = id;
        t.anchor = id + "a";
        t.direction = id + "d";
        t.advance = g.advance;
        for (const auto& path : g.contours) {
            // The outlines lie in the text frame (anchor at the origin, baseline along +x): the anchor and direction points place them.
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
};

// The regions of a sketch with these keys, on the frame.
std::vector<SketchProfile> regions(const Sk& sk, const model::Frame& frame, const std::vector<std::string>& keys) {
    const model::ProfileResult found = model::findRegions(sk.s);
    std::vector<SketchProfile> out;
    for (const std::string& key : keys) {
        bool hit = false;
        for (const model::RegionInfo& r : found.regions)
            if (r.key == key) {
                out.push_back({r, frame});
                hit = true;
            }
        INFO("regions: " << [&] {
            std::string all;
            for (const auto& r : found.regions) all += r.key + "  ";
            return all;
        }());
        REQUIRE_MESSAGE(hit, "no region " << key);
    }
    return out;
}

// The faces of a solid on a surface of the given type, as they lie in it.
std::vector<TargetFace> facesOfType(const TopoDS_Shape& s, GeomAbs_SurfaceType type) {
    std::vector<TargetFace> out;
    int k = 0;
    for (TopExp_Explorer e(s, TopAbs_FACE); e.More(); e.Next())
        if (BRepAdaptor_Surface(TopoDS::Face(e.Current())).GetType() == type) out.push_back({"face" + std::to_string(++k), TopoDS::Face(e.Current())});
    return out;
}

model::BodyShape bodyOf(const TopoDS_Shape& s) {
    model::BodyShape b;
    b.shape = s;
    return b;
}

EmbossParams params(double depth, bool engrave) {
    EmbossParams p;
    p.step = "f9";
    p.what = "Emboss f9";
    p.bodyId = "b1";
    p.depth = depth;
    p.engrave = engrave;
    return p;
}

std::set<std::string> faceNamesOf(const model::BodyShape& b) {
    std::set<std::string> out;
    for (const auto& n : b.faces) out.insert(n.name);
    return out;
}

// The change of volume when the tool is joined to (emboss) or cut from (engrave) the body, signed (an engraving removes). Measured on the
// material itself, what the join added (result minus body) or the cut removed (body minus result), not as the difference of the two whole
// volumes: a body of 2.3e6 mm^3 measured to 1e-9 is uncertain by more than 1e-6 of a tool of 300 mm^3, so that difference only just met
// the 1e-6 these checks ask for (emboss_test, measured 4.4e-7 for curved letters on a cylinder r110).
double change(const TopoDS_Shape& body, const model::BodyShape& tool, bool engrave) {
    const TopoDS_Shape result = engrave ? BRepAlgoAPI_Cut(body, tool.shape).Shape() : BRepAlgoAPI_Fuse(body, tool.shape).Shape();
    const TopoDS_Shape material = engrave ? BRepAlgoAPI_Cut(body, result).Shape() : BRepAlgoAPI_Cut(result, body).Shape();
    return engrave ? -volume(material) : volume(material);
}

const TopoDS_Shape& cylinder() {
    static const TopoDS_Shape c = BRepPrimAPI_MakeCylinder(20, 60).Shape();
    return c;
}

// A rectangle 10 x 6 on the plane y = 30, centred at x = 0, z = 30.
Sk rect10x6() {
    Sk sk;
    sk.rect("a", -5, 27, 5, 33);
    return sk;
}

// A body with a B-spline face: a loft through three wavy curves at z = 0, 30, 60, thickened 10 mm towards -Y.
TopoDS_Shape bsplineBody() {
    const auto wave = [](double z, double amp) {
        occ::handle<NCollection_HArray1<gp_Pnt>> p = new NCollection_HArray1<gp_Pnt>(1, 5);
        for (int i = 0; i < 5; ++i) p->SetValue(i + 1, gp_Pnt(-30 + 15 * i, 20 + amp * std::sin(i * 1.3), z));
        GeomAPI_Interpolate ip(p, false, 1e-7);
        ip.Perform();
        return ip.Curve();
    };
    BRepOffsetAPI_ThruSections l(false, false);
    for (int k = 0; k < 3; ++k) l.AddWire(BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(wave(30.0 * k, 3 + k))).Wire());
    l.Build();
    TopoDS_Face bs;
    for (TopExp_Explorer e(l.Shape(), TopAbs_FACE); e.More(); e.Next()) bs = TopoDS::Face(e.Current());
    BRepOffset_MakeOffset off;
    off.Initialize(bs, -10, 1e-7, BRepOffset_Skin, false, false, GeomAbs_Intersection, true);
    off.MakeOffsetShape();
    return off.Shape();
}

void requireTool(const EmbossOutcome& o) {
    INFO((o.problem ? o.problem->message : std::string("no problem")));
    REQUIRE(o.tool.has_value());
    REQUIRE(o.check.has_value());
    CHECK(o.check->valid);
}

} // namespace

TEST_CASE("emboss tool: a rectangle on a cylinder is the exact strip of the ring, raised and engraved, on the near half only") {
    const std::vector<TargetFace> side = facesOfType(cylinder(), GeomAbs_Cylinder);
    REQUIRE(side.size() == 1);
    const Sk sk = rect10x6();
    const auto profiles = regions(sk, frontPlane(30), {"a1,a2,a3,a4"});
    for (const bool engrave : {false, true}) {
        INFO("engrave " << engrave);
        const EmbossOutcome o = buildEmbossTool(bodyOf(cylinder()), side, profiles, params(1.0, engrave));
        requireTool(o);
        // The near half: the strip lies on y > 0, the side the plane y = 30 is on; the far half gets nothing.
        const double expected = (engrave ? ringStrip(19, 1, 10) : ringStrip(20, 1, 10)) * 6.0;
        CHECK(o.toolVolume == doctest::Approx(expected).epsilon(1e-9));
        CHECK(o.solids == 1);
        CHECK_FALSE(o.trimmed);
        CHECK(o.direction.IsEqual(gp_Dir(0, -1, 0), 1e-12));
        CHECK(change(cylinder(), *o.tool, engrave) == doctest::Approx(engrave ? -expected : expected).epsilon(1e-9));
        const auto names = faceNamesOf(*o.tool);
        CHECK(names == std::set<std::string>{"f9:cap", "f9:base", "f9:wall:a1", "f9:wall:a2", "f9:wall:a3", "f9:wall:a4"});
    }
}

TEST_CASE("emboss tool: circle, L and a ring with a hole on a cylinder are valid and change the body by the tool's volume") {
    const std::vector<TargetFace> side = facesOfType(cylinder(), GeomAbs_Cylinder);
    struct Case {
        const char* what;
        Sk sketch;
        std::string key;
        double depth;
    };
    Sk circle;
    circle.circle("c1", 0, 30, 4);
    Sk ell;
    ell.polygon("e", {{-6, 22}, {-2, 22}, {-2, 34}, {6, 34}, {6, 38}, {-6, 38}});
    Sk ring;
    ring.circle("c1", 0, 30, 6);
    ring.circle("c2", 0, 30, 3);
    for (const Case& c : {Case{"circle r4", circle, "c1", 1.0}, Case{"L", ell, "e1,e2,e3,e4,e5,e6", 0.5}, Case{"ring r6 with hole r3", ring, "c1|c2", 1.0}}) {
        for (const bool engrave : {false, true}) {
            INFO(c.what << " engrave " << engrave);
            const EmbossOutcome o = buildEmbossTool(bodyOf(cylinder()), side, regions(c.sketch, frontPlane(30), {c.key}), params(c.depth, engrave));
            requireTool(o);
            CHECK(o.solids == 1);
            CHECK(change(cylinder(), *o.tool, engrave) == doctest::Approx(engrave ? -o.toolVolume : o.toolVolume).epsilon(1e-6));
        }
    }
    // The hole of the ring makes a wall of its own.
    const EmbossOutcome o = buildEmbossTool(bodyOf(cylinder()), side, regions(ring, frontPlane(30), {"c1|c2"}), params(1.0, false));
    requireTool(o);
    const auto names = faceNamesOf(*o.tool);
    CHECK(names.count("f9:wall:c1") == 1);
    CHECK(names.count("f9:wall:c2") == 1);
}

TEST_CASE("emboss tool: a rectangle over the top edge is trimmed to the face and says so") {
    const std::vector<TargetFace> side = facesOfType(cylinder(), GeomAbs_Cylinder);
    Sk over;
    over.rect("a", -5, 55, 5, 65);  // z 55..65 crosses the top at z = 60
    for (const bool engrave : {false, true}) {
        INFO("engrave " << engrave);
        const EmbossOutcome o = buildEmbossTool(bodyOf(cylinder()), side, regions(over, frontPlane(30), {"a1,a2,a3,a4"}), params(1.0, engrave));
        requireTool(o);
        CHECK(o.trimmed);
        // Only the 5 mm below the top are left of the 10 mm: half the strip.
        const double expected = (engrave ? ringStrip(19, 1, 10) : ringStrip(20, 1, 10)) * 5.0;
        CHECK(o.toolVolume == doctest::Approx(expected).epsilon(1e-9));
        const auto names = faceNamesOf(*o.tool);
        CHECK(names.count("f9:rim") == 1);
        // The top line lies beyond the face: it makes no wall.
        CHECK(names.count("f9:wall:a3") == 0);
        CHECK(change(cylinder(), *o.tool, engrave) == doctest::Approx(engrave ? -expected : expected).epsilon(1e-9));
    }
}

TEST_CASE("emboss tool: a sphere and a B-spline face") {
    const TopoDS_Shape sphere = BRepPrimAPI_MakeSphere(20).Shape();
    Sk centred;
    centred.rect("a", -5, -3, 5, 3);
    for (const bool engrave : {false, true}) {
        INFO("sphere, engrave " << engrave);
        const EmbossOutcome o = buildEmbossTool(bodyOf(sphere), facesOfType(sphere, GeomAbs_Sphere), regions(centred, frontPlane(30), {"a1,a2,a3,a4"}), params(1.0, engrave));
        requireTool(o);
        CHECK(o.solids == 1);
        CHECK(change(sphere, *o.tool, engrave) == doctest::Approx(engrave ? -o.toolVolume : o.toolVolume).epsilon(1e-6));
        // Between the area times the depth and the area times the depth over the cosine at the corner of the rectangle.
        CHECK(o.toolVolume > 60.0 * 0.9);
        CHECK(o.toolVolume < 60.0 * 1.2);
    }

    const TopoDS_Shape wavy = bsplineBody();
    std::vector<TargetFace> front;
    double bestY = -1e9;
    for (const TargetFace& f : facesOfType(wavy, GeomAbs_BSplineSurface)) {
        GProp_GProps p;
        BRepGProp::SurfaceProperties(f.face, p);
        if (p.Mass() < 2000) continue;  // the two large faces only, not the strips along the sides
        if (p.CentreOfMass().Y() > bestY) {
            bestY = p.CentreOfMass().Y();
            front = {f};
        }
    }
    REQUIRE(front.size() == 1);
    for (const bool engrave : {false, true}) {
        INFO("B-spline, engrave " << engrave);
        const auto t0 = std::chrono::steady_clock::now();
        const EmbossOutcome o = buildEmbossTool(bodyOf(wavy), front, regions(rect10x6(), frontPlane(40), {"a1,a2,a3,a4"}), params(1.0, engrave));
        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
        MESSAGE("B-spline face, " << (engrave ? "engrave" : "emboss") << ": tool " << ms << " ms");
        requireTool(o);
        CHECK(o.solids == 1);
        CHECK(change(wavy, *o.tool, engrave) == doctest::Approx(engrave ? -o.toolVolume : o.toolVolume).epsilon(1e-6));
    }
}

TEST_CASE("emboss tool: two faces at once, over the edge where they meet") {
    // A block 40 x 40 x 20; its top (z = 20) and its front (y = 0). The rectangle is projected along (0, 1, -1) from a plane in front of the
    // edge, so it lands on both faces: on the top behind the edge and on the front below it.
    const TopoDS_Shape block = BRepPrimAPI_MakeBox(gp_Pnt(-20, 0, 0), gp_Pnt(20, 40, 20)).Shape();
    std::vector<TargetFace> faces;
    for (TopExp_Explorer e(block, TopAbs_FACE); e.More(); e.Next()) {
        GProp_GProps p;
        BRepGProp::SurfaceProperties(e.Current(), p);
        const gp_Pnt c = p.CentreOfMass();
        if (std::abs(c.Z() - 20) < 1e-9) faces.push_back({"top", TopoDS::Face(e.Current())});
        if (std::abs(c.Y()) < 1e-9) faces.push_back({"front", TopoDS::Face(e.Current())});
    }
    REQUIRE(faces.size() == 2);
    // The plane through (0, -10, 30) with the normal (0, -1, 1) / sqrt 2: u along +X, v along (0, 1, 1) / sqrt 2.
    const double h = std::sqrt(0.5);
    const model::Frame tilted{{0.0, -10.0, 30.0}, {1.0, 0.0, 0.0}, {0.0, h, h}, {0.0, -h, h}};
    Sk sk;
    sk.rect("a", -5, -4, 5, 4);
    for (const bool engrave : {false, true}) {
        INFO("engrave " << engrave);
        const EmbossOutcome o = buildEmbossTool(bodyOf(block), faces, regions(sk, tilted, {"a1,a2,a3,a4"}), params(1.0, engrave));
        requireTool(o);
        CHECK(o.solids == 1);
        const auto names = faceNamesOf(*o.tool);
        // One cap on each face.
        CHECK(names.count("f9:cap#1") == 1);
        CHECK(names.count("f9:cap#2") == 1);
        CHECK(change(block, *o.tool, engrave) == doctest::Approx(engrave ? -o.toolVolume : o.toolVolume).epsilon(1e-9));
    }
}

TEST_CASE("emboss tool: two regions that share a line give each its own wall along it") {
    const std::vector<TargetFace> side = facesOfType(cylinder(), GeomAbs_Cylinder);
    Sk sk;
    // Two squares side by side, sharing the line from (0, 27) to (0, 33).
    sk.pt("p1", -5, 27);
    sk.pt("p2", 0, 27);
    sk.pt("p3", 5, 27);
    sk.pt("p4", 5, 33);
    sk.pt("p5", 0, 33);
    sk.pt("p6", -5, 33);
    for (const auto& [id, a, b] : std::vector<std::tuple<std::string, std::string, std::string>>{
             {"l1", "p1", "p2"}, {"l2", "p2", "p3"}, {"l3", "p3", "p4"}, {"l4", "p4", "p5"}, {"l5", "p5", "p6"}, {"l6", "p6", "p1"}, {"l7", "p2", "p5"}})
        sk.s.lines.push_back({id, a, b, false, false, false});
    const auto found = model::findRegions(sk.s);
    std::vector<std::string> keys;
    for (const auto& r : found.regions) keys.push_back(r.key);
    REQUIRE(keys.size() == 2);
    const EmbossOutcome o = buildEmbossTool(bodyOf(cylinder()), side, regions(sk, frontPlane(30), keys), params(1.0, false));
    requireTool(o);
    const auto names = faceNamesOf(*o.tool);
    CHECK(names.count("f9:wall:l7:1") == 1);
    CHECK(names.count("f9:wall:l7:2") == 1);
    CHECK(o.solids == 2);
    CHECK(names.count("f9:cap:1") == 1);
    CHECK(names.count("f9:cap:2") == 1);
    CHECK(o.toolVolume == doctest::Approx(ringStrip(20, 1, 10) * 6.0).epsilon(1e-9));
}

namespace {

// The letters of a text sketch: every region that is not a counter (the inside of an o or an 8, which is the hole of its letter).
std::vector<std::string> letterKeys(const Sk& sk) {
    const model::ProfileResult found = model::findRegions(sk.s);
    std::set<std::vector<std::string>> holes;
    for (const auto& r : found.regions)
        for (auto h : r.holeIds()) {
            std::sort(h.begin(), h.end());
            holes.insert(h);
        }
    std::vector<std::string> keys;
    for (const auto& r : found.regions) {
        auto outer = r.outerIds();
        std::sort(outer.begin(), outer.end());
        if (!holes.count(outer)) keys.push_back(r.key);
    }
    return keys;
}

// A text of 20 glyphs along x from x0 at height y, cycling through `letters`.
Sk textOf(const std::vector<const glyphs::Glyph*>& letters, double x0, double y) {
    Sk sk;
    double x = x0;
    for (int i = 0; i < 20; ++i) {
        const glyphs::Glyph& g = *letters[static_cast<std::size_t>(i) % letters.size()];
        sk.text("t" + std::to_string(i + 1), g, x, y);
        x += g.advance;
    }
    return sk;
}

// A body whose parts are named by their place in the shape, as combine needs them.
model::BodyShape namedShape(const TopoDS_Shape& s) {
    model::BodyShape b;
    b.shape = s;
    b.history.step = "f1";
    const auto name = [&](TopAbs_ShapeEnum kind, const char* what, std::vector<model::Named>& list) {
        model::detail::ShapeMap all;
        TopExp::MapShapes(s, kind, all);
        for (int i = 1; i <= all.Extent(); ++i) list.push_back({std::string("f1:") + what + std::to_string(i), all(i)});
    };
    name(TopAbs_FACE, "face", b.faces);
    name(TopAbs_EDGE, "edge", b.edges);
    name(TopAbs_VERTEX, "vertex", b.vertices);
    return b;
}

// How far the change of the body's volume lies from the tool's volume, relative to the tool's volume (the measured cases print it).
double relativeGap(double change, const EmbossOutcome& o, bool engrave) { return std::abs(change - (engrave ? -o.toolVolume : o.toolVolume)) / o.toolVolume; }

double msSince(std::chrono::steady_clock::time_point t0) { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(); }

} // namespace

TEST_CASE("emboss tool: a text of 20 letters on a flat face (measured)") {
    // A block 200 x 40 x 10, the letters H t o 8 five times along x at y = 15 (cap height 10), from a sketch on the bottom plane.
    const TopoDS_Shape block = BRepPrimAPI_MakeBox(gp_Pnt(-100, 0, 0), gp_Pnt(100, 40, 10)).Shape();
    std::vector<TargetFace> top;
    for (const TargetFace& f : facesOfType(block, GeomAbs_Plane)) {
        GProp_GProps p;
        BRepGProp::SurfaceProperties(f.face, p);
        if (std::abs(p.CentreOfMass().Z() - 10.0) < 1e-9) top.push_back(f);
    }
    REQUIRE(top.size() == 1);
    const Sk sk = textOf({&glyphs::kGlyphH, &glyphs::kGlyphT, &glyphs::kGlyphO, &glyphs::kGlyph8}, -80.0, 15.0);
    const std::vector<std::string> keys = letterKeys(sk);
    REQUIRE(keys.size() == 20);
    const model::Frame bottom{{0.0, 0.0, 0.0}, {1.0, 0.0, 0.0}, {0.0, 1.0, 0.0}, {0.0, 0.0, 1.0}};
    for (const bool engrave : {false, true}) {
        INFO("engrave " << engrave);
        const auto t0 = std::chrono::steady_clock::now();
        const EmbossOutcome o = buildEmbossTool(bodyOf(block), top, regions(sk, bottom, keys), params(0.5, engrave));
        MESSAGE("text of 20 letters on a flat face, " << (engrave ? "engrave" : "emboss") << ": tool " << msSince(t0) << " ms, " << o.solids << " solids, volume " << o.toolVolume);
        requireTool(o);
        CHECK(o.solids == 20);
        // On a flat face the tool is the letters' area times the depth.
        double area = 0.0;
        for (const auto& p : regions(sk, bottom, keys)) area += p.region.area;
        CHECK(o.toolVolume == doctest::Approx(area * 0.5).epsilon(1e-6));
        const auto t1 = std::chrono::steady_clock::now();
        const double flatChange = change(block, *o.tool, engrave);
        MESSAGE("  boolean with the body and its volume " << msSince(t1) << " ms; change against the tool volume: relative " << relativeGap(flatChange, o, engrave));
        CHECK(flatChange == doctest::Approx(engrave ? -o.toolVolume : o.toolVolume).epsilon(1e-6));
    }
}

TEST_CASE("emboss tool: a text of 20 letters on a cylinder (measured)") {
    // The cylinder r110 h60, the letters H t o 8 five times along x at z = 25 (cap height 10), on the plane y = 130. The curved letters
    // give B-spline faces on the cylinder; the shared volume rule (kernel::measureVolume) measures them in about a second.
    const TopoDS_Shape big = BRepPrimAPI_MakeCylinder(110, 60).Shape();
    const Sk sk = textOf({&glyphs::kGlyphH, &glyphs::kGlyphT, &glyphs::kGlyphO, &glyphs::kGlyph8}, -80.0, 25.0);
    const std::vector<std::string> keys = letterKeys(sk);
    REQUIRE(keys.size() == 20);
    for (const bool engrave : {false, true}) {
        INFO("engrave " << engrave);
        const auto t0 = std::chrono::steady_clock::now();
        const EmbossOutcome o = buildEmbossTool(bodyOf(big), facesOfType(big, GeomAbs_Cylinder), regions(sk, frontPlane(130), keys), params(0.5, engrave));
        MESSAGE("text of 20 letters on a cylinder, " << (engrave ? "engrave" : "emboss") << ": tool " << msSince(t0) << " ms, " << o.solids << " solids, volume " << o.toolVolume);
        requireTool(o);
        CHECK(o.solids == 20);
        const auto t1 = std::chrono::steady_clock::now();
        const double bigChange = change(big, *o.tool, engrave);
        MESSAGE("  boolean with the body and its volume " << msSince(t1) << " ms; change against the tool volume: relative " << relativeGap(bigChange, o, engrave));
        CHECK(bigChange == doctest::Approx(engrave ? -o.toolVolume : o.toolVolume).epsilon(1e-6));
    }
}

TEST_CASE("emboss tool: a row of letters on a B-spline face stays six solids and changes the body by exactly its volume (measured)") {
    // Six curved letters, so the tool has six solids with a piece of the same B-spline face as base and as cap. The boxes of such pieces
    // take in the control points of the face round them and meet each other, and the kernel's distance between two such solids is slow:
    // measuring every pair took half of the 12 s the boolean with the body needed. Closer boxes tell them apart (solidsThatMeet).
    const TopoDS_Shape wavy = bsplineBody();
    std::vector<TargetFace> front;
    for (const TargetFace& f : facesOfType(wavy, GeomAbs_BSplineSurface)) {
        GProp_GProps p;
        BRepGProp::SurfaceProperties(f.face, p);
        if (p.Mass() > 2000 && (front.empty() || p.CentreOfMass().Y() > 15)) front = {f};
    }
    REQUIRE(front.size() == 1);
    Sk sk;
    double x = -24.0;
    for (int i = 0; i < 6; ++i) {
        const glyphs::Glyph& g = i % 2 ? glyphs::kGlyph8 : glyphs::kGlyphO;
        sk.text("t" + std::to_string(i + 1), g, x, 25);
        x += g.advance;
    }
    const std::vector<std::string> keys = letterKeys(sk);
    REQUIRE(keys.size() == 6);
    for (const bool engrave : {false, true}) {
        INFO("engrave " << engrave);
        const auto t0 = std::chrono::steady_clock::now();
        const EmbossOutcome o = buildEmbossTool(bodyOf(wavy), front, regions(sk, frontPlane(40), keys), params(0.8, engrave));
        const double toolMs = msSince(t0);
        requireTool(o);
        CHECK(o.solids == 6);
        features::CombineParams cp;
        cp.step = "f9";
        cp.targetId = "b1";
        cp.label = "Emboss f9";
        cp.toolWhat = "the letters";
        model::BodyShape target = namedShape(wavy);
        const auto t1 = std::chrono::steady_clock::now();
        const features::CombineOutcome made = features::combine(target, *o.tool, engrave ? features::CombineOp::Cut : features::CombineOp::Join, cp);
        const double combineMs = msSince(t1);
        INFO((made.problem ? made.problem->message : std::string("no problem")));
        REQUIRE(made.body.has_value());
        CHECK(made.solids == 1);
        CHECK(volume(made.body->shape) - volume(wavy) == doctest::Approx(engrave ? -o.toolVolume : o.toolVolume).epsilon(1e-5));
        MESSAGE("six letters on a B-spline face, " << (engrave ? "engrave" : "emboss") << ": tool " << toolMs << " ms, with the body " << combineMs << " ms");
    }
}

TEST_CASE("emboss tool: refusals") {
    const std::vector<TargetFace> side = facesOfType(cylinder(), GeomAbs_Cylinder);
    SUBCASE("a region beside the cylinder lands nowhere: emboss_outside_face naming it") {
        Sk sk;
        sk.rect("a", -5, 27, 5, 33);
        sk.rect("b", 40, 27, 50, 33);
        const EmbossOutcome o = buildEmbossTool(bodyOf(cylinder()), side, regions(sk, frontPlane(30), {"a1,a2,a3,a4", "b1,b2,b3,b4"}), params(1.0, false));
        REQUIRE(o.problem.has_value());
        CHECK(o.problem->code == "emboss_outside_face");
        CHECK(o.problem->refs == std::vector<std::string>{"b1,b2,b3,b4"});
        CHECK_FALSE(o.tool.has_value());
    }
    SUBCASE("a region wider than the cylinder would reach round it: reference_unsuitable, nothing guessed") {
        Sk sk;
        sk.rect("a", -25, 27, 25, 33);
        const EmbossOutcome o = buildEmbossTool(bodyOf(cylinder()), side, regions(sk, frontPlane(30), {"a1,a2,a3,a4"}), params(1.0, false));
        REQUIRE(o.problem.has_value());
        CHECK(o.problem->code == "reference_unsuitable");
        CHECK(o.problem->refs == std::vector<std::string>{"a1,a2,a3,a4"});
    }
    SUBCASE("a direction in the sketch plane cannot project") {
        EmbossParams p = params(1.0, false);
        p.direction = gp_Dir(0, 0, 1);
        const EmbossOutcome o = buildEmbossTool(bodyOf(cylinder()), side, regions(rect10x6(), frontPlane(30), {"a1,a2,a3,a4"}), p);
        REQUIRE(o.problem.has_value());
        CHECK(o.problem->code == "reference_unsuitable");
    }
    SUBCASE("a cancel ends the work with cancelled") {
        EmbossParams p = params(1.0, false);
        p.cancelled = [] { return true; };
        try {
            (void)buildEmbossTool(bodyOf(cylinder()), side, regions(rect10x6(), frontPlane(30), {"a1,a2,a3,a4"}), p);
            FAIL("no cancel");
        } catch (const EngineError& e) {
            CHECK(e.code() == "cancelled");
        }
    }
}

TEST_CASE("emboss tool: the vector area of faces is the area along the outward normal, zero for a whole cylinder side") {
    const TopoDS_Shape box = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), gp_Pnt(60, 40, 10)).Shape();
    for (TopExp_Explorer e(box, TopAbs_FACE); e.More(); e.Next()) {
        GProp_GProps p;
        BRepGProp::SurfaceProperties(e.Current(), p);
        if (std::abs(p.CentreOfMass().Z() - 10) > 1e-9) continue;
        const gp_Vec a = features::emboss::vectorArea({{"top", TopoDS::Face(e.Current())}});
        CHECK(a.X() == doctest::Approx(0.0));
        CHECK(a.Y() == doctest::Approx(0.0));
        CHECK(a.Z() == doctest::Approx(2400.0).epsilon(1e-12));
    }
    const gp_Vec side = features::emboss::vectorArea(facesOfType(cylinder(), GeomAbs_Cylinder));
    CHECK(side.Magnitude() < 1e-6);
}

// ---------------------------------------------------------------------------------------------- through the rebuild

namespace {

Json polygonSketch(const std::string& s, const std::vector<std::pair<double, double>>& corners) {
    Json sketch{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    const std::size_t n = corners.size();
    for (std::size_t i = 0; i < n; ++i) {
        const std::string id = "p" + s + std::to_string(i + 1);
        sketch["points"].push_back(point(id, corners[i].first, corners[i].second));
        sketch["constraints"].push_back(constraint("k" + s + std::to_string(i + 1), "fix", {id}));
    }
    for (std::size_t i = 0; i < n; ++i)
        sketch["lines"].push_back(line("l" + s + std::to_string(i + 1), "p" + s + std::to_string(i + 1), "p" + s + std::to_string((i + 1) % n + 1)));
    return sketch;
}
Json quadSketch(double x0, double y0, double x1, double y1, const std::string& s) { return polygonSketch(s, {{x0, y0}, {x1, y0}, {x1, y1}, {x0, y1}}); }
std::string quadKey(const std::string& s) { return "l" + s + "1,l" + s + "2,l" + s + "3,l" + s + "4"; }

Json embossStep(const std::string& id, const std::string& sketch, const std::vector<std::string>& regionKeys, const std::vector<std::string>& faces, double depth,
                const std::string& mode = "emboss", const std::string& body = "b1") {
    Json profiles = Json::array();
    for (const std::string& r : regionKeys) profiles.push_back(Json{{"sketch", sketch}, {"region", r}});
    Json fs = Json::array();
    for (const std::string& f : faces) fs.push_back(Json{{"body", body}, {"face", f}});
    return Json{{"id", id}, {"type", "emboss"}, {"name", id}, {"component", "root"}, {"profiles", profiles}, {"faces", fs}, {"depth", mm(depth)}, {"mode", mode}};
}

// A cylinder r20 h60 about +Z (sketch f1 on xy, the disc c1 extruded by f2 into b1: side f2:side:c1, top f2:end), then the steps.
Json cylinderDocument(const Json& steps) {
    Json timeline = Json::array({sketchStep("f1", disc("1", 0, 0, 20)), profileExtrude("f2", "f1", "c1", 60, "newBody", "b1")});
    for (const auto& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

constexpr double kCylinder = 3.14159265358979323846 * 400.0 * 60.0;
constexpr double kBox = 60.0 * 40.0 * 10.0;

} // namespace

TEST_CASE("emboss: a rectangle on the side of a cylinder from a sketch through its axis, raised and engraved") {
    Client c;
    // The xz plane runs through the axis, its normal is -Y: the rectangle lands on the half that faces the sketch normal (y < 0).
    for (const std::string mode : {"emboss", "engrave"}) {
        INFO(mode);
        const bool engrave = mode == "engrave";
        const Json doc = cylinderDocument(Json::array({sketchStep("f3", quadSketch(-5, 27, 5, 33, "e"), "xz"), embossStep("f4", "f3", {quadKey("e")}, {"f2:side:c1"}, 1.0, mode)}));
        const Reply r = c.sync(doc);
        INFO(r.header.dump().substr(0, 2000));
        REQUIRE(r.header["outcome"] == "ok");
        const double tool = (engrave ? ringStrip(19, 1, 10) : ringStrip(20, 1, 10)) * 6.0;
        CHECK(volumeOf(r, "b1") - kCylinder == doctest::Approx(engrave ? -tool : tool).epsilon(1e-9));
        const auto faces = faceNames(r, "b1");
        CHECK(faces.count("f4:cap") == 1);
        CHECK(faces.count("f4:wall:le1") == 1);
        // Raised on the y < 0 half: the box reaches 1 mm beyond the radius there and not on the other side.
        if (!engrave) {
            CHECK(bodyResult(r, "b1")["bbox"]["min"]["y"].get<double>() == doctest::Approx(-21.0).epsilon(1e-6));
            CHECK(bodyResult(r, "b1")["bbox"]["max"]["y"].get<double>() == doctest::Approx(20.0).epsilon(1e-6));
        }
    }
}

TEST_CASE("emboss: on the top of a block from a sketch on that face, and from a sketch on the bottom plane") {
    Client c;
    // A sketch on the top face itself (its frame starts at the corner (0, 0, 10)): a rectangle 10 x 6 inside the face.
    const Json onFace = boxDocument(Json::array({faceSketchStep("f3", "b1", "f2:end", quadSketch(10, 10, 20, 16, "e")), embossStep("f4", "f3", {quadKey("e")}, {"f2:end"}, 2.0)}));
    const Reply r1 = c.sync(onFace);
    INFO(r1.header.dump().substr(0, 2000));
    REQUIRE(r1.header["outcome"] == "ok");
    CHECK(volumeOf(r1, "b1") == doctest::Approx(kBox + 60.0 * 2.0).epsilon(1e-12));
    const FacePlane cap = facePlaneOf(r1, "b1", "f4:cap");
    CHECK(cap.point.Z() == doctest::Approx(12.0));
    CHECK(cap.normal.IsEqual(gp_Dir(0, 0, 1), 1e-12));

    // A sketch on the xy plane (the bottom of the block), the top face embossed: the faces look along +Z, the projection comes against them.
    const Json fromBelow = boxDocument(Json::array({sketchStep("f3", quadSketch(10, 10, 20, 16, "e")), embossStep("f4", "f3", {quadKey("e")}, {"f2:end"}, 2.0, "engrave")}));
    const Reply r2 = c.sync(fromBelow);
    INFO(r2.header.dump().substr(0, 2000));
    REQUIRE(r2.header["outcome"] == "ok");
    CHECK(volumeOf(r2, "b1") == doctest::Approx(kBox - 60.0 * 2.0).epsilon(1e-12));
    CHECK(facePlaneOf(r2, "b1", "f4:cap").point.Z() == doctest::Approx(8.0));

    // An explicit direction (the z axis, either way round) gives the same.
    Json withAxis = fromBelow;
    stepOf(withAxis, "f4")["direction"] = Json{{"kind", "originAxis"}, {"axis", "z"}};
    const Reply r3 = c.sync(withAxis);
    REQUIRE(r3.header["outcome"] == "ok");
    CHECK(volumeOf(r3, "b1") == doctest::Approx(kBox - 60.0 * 2.0).epsilon(1e-12));
    // The x axis lies in the sketch plane: it cannot project the region.
    stepOf(withAxis, "f4")["direction"] = Json{{"kind", "originAxis"}, {"axis", "x"}};
    const Reply r4 = c.sync(withAxis);
    CHECK(stateOf(r4, "f4") == "error");
    CHECK(problemOf(r4, "f4") == "reference_unsuitable");
}

TEST_CASE("emboss: problems of the step name what failed") {
    Client c;
    // A region beside the block.
    const Json outside = boxDocument(Json::array({sketchStep("f3", quadSketch(100, 10, 110, 16, "e")), embossStep("f4", "f3", {quadKey("e")}, {"f2:end"}, 1.0)}));
    const Reply r1 = c.sync(outside);
    CHECK(stateOf(r1, "f4") == "error");
    CHECK(problemOf(r1, "f4") == "emboss_outside_face");
    CHECK(stepResult(r1, "f4")["problem"]["refs"] == Json::array({quadKey("e")}));
    CHECK(volumeOf(r1, "b1") == doctest::Approx(kBox));
    // A face that does not exist: reference_lost at faces[0].
    const Json lost = boxDocument(Json::array({sketchStep("f3", quadSketch(10, 10, 20, 16, "e")), embossStep("f4", "f3", {quadKey("e")}, {"f2:side:l9"}, 1.0)}));
    checkLost(c.sync(lost), "f4", "faces[0]");
    // A region that is not in the sketch.
    const Json noRegion = boxDocument(Json::array({sketchStep("f3", quadSketch(10, 10, 20, 16, "e")), embossStep("f4", "f3", {"lx1,lx2"}, {"f2:end"}, 1.0)}));
    CHECK(problemOf(c.sync(noRegion), "f4") == "profile_not_found");
}

TEST_CASE("emboss: the document checks refuse what can never be built") {
    Client c;
    const Json base = boxDocument(Json::array({sketchStep("f3", quadSketch(10, 10, 20, 16, "e")), embossStep("f4", "f3", {quadKey("e")}, {"f2:end"}, 1.0)}));
    Json zero = base;
    stepOf(zero, "f4")["depth"] = mm(0);
    CHECK(c.sync(zero).header["code"] == "bad_document");
    Json noFaces = base;
    stepOf(noFaces, "f4")["faces"] = Json::array();
    CHECK(c.sync(noFaces).header["code"] == "bad_document");
    Json twice = base;
    stepOf(twice, "f4")["faces"].push_back(Json{{"body", "b1"}, {"face", "f2:end"}});
    CHECK(c.sync(twice).header["code"] == "bad_document");
    Json noProfiles = base;
    stepOf(noProfiles, "f4")["profiles"] = Json::array();
    CHECK(c.sync(noProfiles).header["code"] == "bad_document");
    Json missingBody = base;
    stepOf(missingBody, "f4")["faces"][0]["body"] = "b9";
    CHECK(c.sync(missingBody).header["code"] == "bad_document");
    // Faces of two bodies.
    Json two = boxDocument(Json::array({sketchStep("f5", disc("9", 200, 0, 5)), profileExtrude("f6", "f5", "c9", 5, "newBody", "b2"),
                                        sketchStep("f3", quadSketch(10, 10, 20, 16, "e")), embossStep("f4", "f3", {quadKey("e")}, {"f2:end"}, 1.0)}),
                           Json::array({body("b2", "f6")}));
    stepOf(two, "f4")["faces"].push_back(Json{{"body", "b2"}, {"face", "f6:end"}});
    CHECK(c.sync(two).header["code"] == "bad_document");
    // Regions of two sketches.
    Json sketches = boxDocument(Json::array({sketchStep("f3", quadSketch(10, 10, 20, 16, "e")), sketchStep("f5", quadSketch(30, 10, 40, 16, "g")),
                                             embossStep("f4", "f3", {quadKey("e")}, {"f2:end"}, 1.0)}));
    stepOf(sketches, "f4")["profiles"].push_back(Json{{"sketch", "f5"}, {"region", quadKey("g")}});
    CHECK(c.sync(sketches).header["code"] == "bad_document");
}

TEST_CASE("emboss: an unchanged step comes from the cache; the key follows depth, mode and the body") {
    Client c;
    Json doc = boxDocument(Json::array({sketchStep("f3", quadSketch(10, 10, 20, 16, "e")), embossStep("f4", "f3", {quadKey("e")}, {"f2:end"}, 1.0)}));
    (void)c.sync(doc);
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f4")["cached"] == true);
    stepOf(doc, "f4")["depth"] = mm(1.5);
    const Reply deeper = c.sync(doc);
    CHECK(stepResult(deeper, "f4")["cached"] == false);
    CHECK(volumeOf(deeper, "b1") == doctest::Approx(kBox + 60.0 * 1.5).epsilon(1e-12));
    stepOf(doc, "f4")["mode"] = "engrave";
    const Reply engraved = c.sync(doc);
    CHECK(stepResult(engraved, "f4")["cached"] == false);
    CHECK(volumeOf(engraved, "b1") == doctest::Approx(kBox - 60.0 * 1.5).epsilon(1e-12));
    // The block taller: the body before the step changed, the step is built again.
    stepOf(doc, "f2")["distance"] = mm(12);
    const Reply taller = c.sync(doc);
    CHECK(stepResult(taller, "f4")["cached"] == false);
    CHECK(volumeOf(taller, "b1") == doctest::Approx(60.0 * 40.0 * 12.0 - 60.0 * 1.5).epsilon(1e-12));
}

// A region that reaches beyond the border of the chosen faces is trimmed there, the step builds and warns
// with emboss_trimmed naming the body and the faces; a region inside the faces gives no warning. The raised or engraved part is published as
// the step's tool (publishTools), so a mirror of the step (source "steps") copies exactly it.
TEST_CASE("emboss: a trimmed region builds with the warning emboss_trimmed; the tool is published for patterns and mirrors") {
    Client c;
    // The rectangle x 3..9, z 55..65 on the xz plane reaches 5 mm beyond the top of the side (z = 60).
    for (const std::string mode : {"emboss", "engrave"}) {
        INFO(mode);
        const bool engrave = mode == "engrave";
        const Reply r = c.sync(cylinderDocument(Json::array({sketchStep("f3", quadSketch(3, 55, 9, 65, "e"), "xz"), embossStep("f4", "f3", {quadKey("e")}, {"f2:side:c1"}, 1.0, mode)})));
        const Json& s = stepResult(r, "f4");
        INFO(s.dump());
        CHECK(s["state"] == "warning");
        CHECK(r.header["outcome"] == "warning");
        REQUIRE(s.contains("problem"));
        CHECK(s["problem"]["code"] == "emboss_trimmed");
        CHECK(s["problem"]["refs"] == Json::array({"b1", "f2:side:c1"}));
        CHECK(s["problem"]["message"].get<std::string>().starts_with("Emboss f4: a region reaches beyond the border of the chosen faces (f2:side:c1 of body b1)"));
        // It built: the body changed by the trimmed part.
        CHECK((engrave ? volumeOf(r, "b1") < kCylinder - 1.0 : volumeOf(r, "b1") > kCylinder + 1.0));
    }
    // Inside the face: no warning.
    const Reply inside = c.sync(cylinderDocument(Json::array({sketchStep("f3", quadSketch(3, 27, 9, 33, "e"), "xz"), embossStep("f4", "f3", {quadKey("e")}, {"f2:side:c1"}, 1.0)})));
    CHECK(stateOf(inside, "f4") == "ok");
    CHECK_FALSE(stepResult(inside, "f4").contains("problem"));

    // The mirror of the step at the yz plane joins the mirrored raised part on the other side (x -9..-3): the body grows by the tool again.
    const double once = volumeOf(inside, "b1") - kCylinder;
    REQUIRE(once > 0.0);
    const Json mirror{{"id", "f5"},          {"type", "mirror"},       {"name", "f5"},       {"component", "root"},
                      {"source", "steps"},   {"objects", Json::array({"f4"})}, {"plane", {{"kind", "originPlane"}, {"plane", "yz"}}},
                      {"operation", "join"}, {"body", "b1"}};
    const Reply mirrored = c.sync(cylinderDocument(
        Json::array({sketchStep("f3", quadSketch(3, 27, 9, 33, "e"), "xz"), embossStep("f4", "f3", {quadKey("e")}, {"f2:side:c1"}, 1.0), mirror})));
    INFO(stepResult(mirrored, "f5").dump());
    REQUIRE(stateOf(mirrored, "f5") == "ok");
    CHECK(volumeOf(mirrored, "b1") - kCylinder == doctest::Approx(2.0 * once).epsilon(1e-9));
}

namespace {

// A ring and the disc inside it around a fixed centre (cx, cy): circles c<s>o (radius ro) and c<s>i (radius ri). Regions: the ring
// "c<s>o|c<s>i" and the disc "c<s>i", which share the inner circle.
Json ringAndDisc(const std::string& s, double cx, double cy, double ro, double ri) {
    const std::string centre = "pc" + s, outer = "c" + s + "o", inner = "c" + s + "i";
    return Json{{"points", Json::array({point(centre, cx, cy)})},
                {"lines", Json::array()},
                {"circles", Json::array({{{"id", outer}, {"center", centre}, {"radius", ro}, {"construction", false}},
                                         {{"id", inner}, {"center", centre}, {"radius", ri}, {"construction", false}}})},
                {"constraints", Json::array({constraint("k" + s, "fix", {centre}), dimension("d" + s + "o", "radius", {outer}, mm(ro)),
                                             dimension("d" + s + "i", "radius", {inner}, mm(ri))})}};
}

} // namespace

// Two regions that share a curve make a tool of two solids that touch along it. The kernel does not intersect the parts of one tool with
// each other, so the step failed with result_invalid (BRepCheck_IntersectingWires) while each region alone built; now the two solids are
// cut or joined as their union: the whole disc of radius 8, its wall from the outer circle, the shared wall gone.
TEST_CASE("emboss: a ring and the disc inside it, sharing the inner circle, emboss and engrave as one disc") {
    Client c;
    // The disc of radius 8, 0.6 deep.
    const double discVolume = 3.14159265358979323846 * 64.0 * 0.6;
    for (const std::string mode : {"engrave", "emboss"}) {
        INFO(mode);
        const bool engrave = mode == "engrave";
        const Json doc = boxDocument(Json::array({sketchStep("f3", ringAndDisc("r", 30, 20, 8, 4)), embossStep("f4", "f3", {"cro|cri", "cri"}, {"f2:end"}, 0.6, mode)}));
        const Reply r = c.sync(doc);
        INFO(r.header.dump().substr(0, 2000));
        REQUIRE(stateOf(r, "f4") == "ok");
        CHECK(volumeOf(r, "b1") == doctest::Approx(engrave ? kBox - discVolume : kBox + discVolume).epsilon(1e-9));
        const auto faces = faceNames(r, "b1");
        CHECK(faces.count("f4:wall:cro") == 1);
        CHECK(faces.count("f4:wall:cri:1") == 0);
        CHECK(faces.count("f4:wall:cri:2") == 0);
        CHECK(facePlaneOf(r, "b1", "f4:cap:1").point.Z() == doctest::Approx(engrave ? 9.4 : 10.6));

        // A pattern of the step copies the tool of two touching solids and cuts or joins each copy the same way.
        Json patterned = doc;
        patterned["timeline"].push_back(Json{{"id", "f5"},
                                             {"type", "pattern"},
                                             {"name", "f5"},
                                             {"component", "root"},
                                             {"source", "steps"},
                                             {"objects", Json::array({"f4"})},
                                             {"layout", "rectangular"},
                                             {"direction1", {{"kind", "originAxis"}, {"axis", "x"}}},
                                             {"count1", {{"value", 2}}},
                                             {"distribution", "spacing"},
                                             {"spacing1", mm(20)},
                                             {"operation", engrave ? "cut" : "join"},
                                             {"body", "b1"}});
        const Reply rp = c.sync(patterned);
        INFO(rp.header.dump().substr(0, 2000));
        REQUIRE(stateOf(rp, "f5") == "ok");
        CHECK(volumeOf(rp, "b1") == doctest::Approx(engrave ? kBox - 2.0 * discVolume : kBox + 2.0 * discVolume).epsilon(1e-9));

        // The same copy as a new body: the ring and the disc touch along the inner circle and are fused into one solid, the disc of
        // radius 8, instead of one body of two solids that share a wall.
        Json asBody = patterned;
        asBody["timeline"].back()["operation"] = "newBody";
        asBody["timeline"].back()["body"] = "b2";
        asBody["components"][0]["bodies"].push_back(body("b2", "f5"));
        const Reply rb = c.sync(asBody);
        INFO(rb.header.dump().substr(0, 2000));
        REQUIRE(stateOf(rb, "f5") == "ok");
        CHECK(volumeOf(rb, "b2") == doctest::Approx(discVolume).epsilon(1e-9));
        CHECK(stepResult(rb, "f5")["check"]["solids"] == 1);
        CHECK(faceNames(rb, "b2").count("f4:wall:cro@f5.1") == 1);
    }
}
