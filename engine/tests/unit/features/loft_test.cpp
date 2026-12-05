// The loft step: the kernel side on plain faces and the
// step through a whole rebuild, as a client sends it: sections on parallel construction planes lofted into a new body, to a point,
// along a centre line and along rails, joined to and cut from a body. Volumes are checked against formulas worked out by hand (the
// pyramid, the prism, the prismoid), the rails against their distance from the loft, the refusals against their problem codes.
#include "core/errors.hpp"
#include "features/loft_ops.hpp"
#include "features/naming_fixture.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"

#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepTools.hxx>
#include <BRepTools_WireExplorer.hxx>
#include <GC_MakeArcOfCircle.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <Geom_BSplineCurve.hxx>
#include <NCollection_HArray1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <functional>
#include <numbers>
#include <random>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;

// ---------------------------------------------------------------------------------------------- plain faces for the kernel side

// A planar face through the corners in order, edges named <prefix>1, <prefix>2 ... in the order of the corners.
model::ProfileFace polygonFace(const std::vector<gp_Pnt>& corners, const std::string& prefix) {
    BRepBuilderAPI_MakePolygon polygon;
    for (const gp_Pnt& p : corners) polygon.Add(p);
    polygon.Close();
    model::ProfileFace pf;
    pf.face = BRepBuilderAPI_MakeFace(polygon.Wire(), true).Face();
    int n = 0;
    for (BRepTools_WireExplorer ex(BRepTools::OuterWire(pf.face)); ex.More(); ex.Next()) pf.edges.push_back({prefix + std::to_string(++n), ex.Current()});
    return pf;
}

// A square of side w around (0, 0, z), the first corner at (w/2, w/2).
model::ProfileFace squareFace(double w, double z, const std::string& prefix) {
    const double h = w / 2;
    return polygonFace({gp_Pnt(h, h, z), gp_Pnt(-h, h, z), gp_Pnt(-h, -h, z), gp_Pnt(h, -h, z)}, prefix);
}

// A circle of radius r around (0, 0, z), its seam at (r, 0, z), the edge named id.
model::ProfileFace circleFace(double r, double z, const std::string& id) {
    const TopoDS_Edge edge = BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, z), gp_Dir(0, 0, 1)), r)).Edge();
    model::ProfileFace pf;
    pf.face = BRepBuilderAPI_MakeFace(BRepBuilderAPI_MakeWire(edge).Wire(), true).Face();
    for (BRepTools_WireExplorer ex(BRepTools::OuterWire(pf.face)); ex.More(); ex.Next()) pf.edges.push_back({id, ex.Current()});
    return pf;
}

features::LoftSectionInput faceSection(model::ProfileFace face, const std::string& ref, std::optional<gp_Pnt> start = std::nullopt) {
    features::LoftSectionInput s;
    s.face = std::move(face);
    s.ref = ref;
    s.start = start;
    s.startRef = "f9";
    return s;
}

features::LoftSectionInput pointSection(const gp_Pnt& p) {
    features::LoftSectionInput s;
    s.point = p;
    s.ref = "f9";
    return s;
}

features::LoftParams params(bool ruled = false) {
    features::LoftParams p;
    p.featureId = "f9";
    p.ruled = ruled;
    return p;
}

void checkBuilt(const features::LoftOutcome& out) {
    INFO((out.problem ? out.problem->code + ": " + out.problem->message : std::string("built")));
    REQUIRE(out.body.has_value());
    REQUIRE(out.check.has_value());
    CHECK(out.check->valid);
    CHECK(out.check->solids == 1);
}

std::set<std::string> namesOf(const std::vector<model::Named>& list) {
    std::set<std::string> out;
    for (const auto& n : list) out.insert(n.name);
    return out;
}

// The rail: an interpolated curve from the corner (20, 20, 0) out to (30, 30, 30) and in to (10, 10, 60).
TopoDS_Wire splineRail(const std::vector<gp_Pnt>& through) {
    occ::handle<NCollection_HArray1<gp_Pnt>> points = new NCollection_HArray1<gp_Pnt>(1, static_cast<int>(through.size()));
    for (std::size_t i = 0; i < through.size(); ++i) points->SetValue(static_cast<int>(i) + 1, through[i]);
    GeomAPI_Interpolate interpolation(points, false, 1e-7);
    interpolation.Perform();
    return BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(interpolation.Curve()).Edge()).Wire();
}

double millisecondsSince(std::chrono::steady_clock::time_point start) {
    return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
}

// ---------------------------------------------------------------------------------------------- documents

Json mmv(double v) { return Json{{"value", v}, {"unit", "mm"}}; }

// A closed polygon of fixed corners: points <p>q1.., lines <p>1.. (region "<p>1,<p>2,...").
Json polygon(const std::string& p, const std::vector<std::pair<double, double>>& corners) {
    Json s{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    const std::size_t n = corners.size();
    for (std::size_t i = 0; i < n; ++i) {
        const std::string q = p + "q" + std::to_string(i + 1);
        s["points"].push_back(point(q, corners[i].first, corners[i].second));
        s["constraints"].push_back(constraint("k" + q, "fix", {q}));
    }
    for (std::size_t i = 0; i < n; ++i)
        s["lines"].push_back(line(p + std::to_string(i + 1), p + "q" + std::to_string(i + 1), p + "q" + std::to_string((i + 1) % n + 1)));
    return s;
}
std::string region(const std::string& p, std::size_t n) {
    std::string out;
    for (std::size_t i = 1; i <= n; ++i) out += (out.empty() ? "" : ",") + p + std::to_string(i);
    return out;
}
Json square(const std::string& p, double w, double cx = 0, double cy = 0) {
    const double h = w / 2;
    return polygon(p, {{cx - h, cy - h}, {cx + h, cy - h}, {cx + h, cy + h}, {cx - h, cy + h}});
}
Json regular(const std::string& p, int corners, double r, double phase = 0) {
    std::vector<std::pair<double, double>> c;
    for (int i = 0; i < corners; ++i) c.push_back({r * std::cos(phase + 2 * kPi * i / corners), r * std::sin(phase + 2 * kPi * i / corners)});
    return polygon(p, c);
}

Json offsetPlane(const std::string& id, double distance) {
    return {{"id", id},
            {"type", "constructionPlane"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"definition", {{"kind", "offset"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"distance", mmv(distance)}}}};
}
Json sketchOn(const std::string& id, const std::string& plane, const Json& sketch) {
    return {{"id", id},
            {"type", "sketch"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"plane", {{"kind", "construction"}, {"step", plane}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}}},
            {"sketch", sketch}};
}
Json section(const std::string& sketch, const std::string& reg) { return {{"profile", {{"sketch", sketch}, {"region", reg}}}}; }
Json sketchPoint(const std::string& sketch, const std::string& p) { return {{"kind", "sketchPoint"}, {"sketch", sketch}, {"point", p}}; }
Json curveRef(const std::string& sketch, const std::string& c) { return {{"kind", "sketchCurve"}, {"sketch", sketch}, {"curve", c}}; }

Json loftStep(const std::string& id, const Json& sections, bool ruled = false, const std::string& operation = "newBody", const std::string& body = "b1") {
    return {{"id", id},     {"type", "loft"}, {"name", id},   {"component", "root"},     {"sections", sections},
            {"ruled", ruled}, {"closed", false}, {"guide", "none"}, {"operation", operation}, {"body", body}};
}

// The square sa (side a) on the xy plane (f1) and the second section on a plane at height h (f2 the plane, f3 its sketch), the
// loft f4 into b1.
Json twoSections(const Json& second, const std::string& secondRegion, double h, double a = 40, bool ruled = false) {
    Json timeline = Json::array({sketchStep("f1", square("sa", a)), offsetPlane("f2", h), sketchOn("f3", "f2", second),
                                 loftStep("f4", Json::array({section("f1", region("sa", 4)), section("f3", secondRegion)}), ruled)});
    return document(timeline, Json::array({body("b1", "f4")}));
}

void checkOk(const Reply& r, const char* step = "f4") {
    const Json& s = stepResult(r, step);
    INFO("step " << step << ": " << s.dump());
    REQUIRE(s["state"] == "ok");
    CHECK(s["check"]["valid"] == true);
    CHECK(s["check"]["solids"] == 1);
}

} // namespace

// ================================================================================================ the kernel side

TEST_CASE("loft kernel: square 40 to circle r20, smooth and ruled, valid with one side face per curve and the caps") {
    for (const bool ruled : {false, true}) {
        INFO((ruled ? "ruled" : "smooth"));
        // The circle starts where the square's first corner points (45 degrees), so the loft does not twist.
        const gp_Pnt start(20 * std::cos(kPi / 4), 20 * std::sin(kPi / 4), 40);
        const auto t0 = std::chrono::steady_clock::now();
        const features::LoftOutcome out = features::loftSections({faceSection(squareFace(40, 0, "m"), "f1"), faceSection(circleFace(20, 40, "c"), "f3", start)}, params(ruled), "Loft f9");
        const double ms = millisecondsSince(t0);
        MESSAGE("square 40 -> circle r20 " << (ruled ? "ruled" : "smooth") << ": " << ms << " ms, volume " << (out.check ? out.check->volume : 0.0));
        checkBuilt(out);
        // Two sections are joined by straight faces either way: the prismoid formula is checked inside (relative 1e-5); it lies between the
        // cylinder in the circle and the box around the square.
        CHECK(out.check->expectedVolume.has_value());
        CHECK(out.check->volume > kPi * 400 * 40);
        CHECK(out.check->volume < 40 * 40 * 40);
        CHECK(out.check->faces == 6);
        // The circle was cut into four pieces at the square's corners; the faces carry the square's curves (the first section).
        CHECK(namesOf(out.body->faces) == std::set<std::string>{"f9:start", "f9:end", "f9:side:m1", "f9:side:m2", "f9:side:m3", "f9:side:m4"});
        const auto edges = namesOf(out.body->edges);
        for (const char* m : {"m1", "m2", "m3", "m4"}) {
            CHECK(edges.count(std::string("f9:start:") + m) == 1);
            CHECK(edges.count(std::string("f9:end:") + m) == 1);
        }
    }
}

TEST_CASE("loft kernel: the circle first is cut into pieces, its side faces are numbered along the circle") {
    const features::LoftOutcome out = features::loftSections({faceSection(circleFace(20, 0, "c"), "f1"), faceSection(squareFace(40, 40, "m"), "f3")}, params(), "Loft f9");
    checkBuilt(out);
    CHECK(namesOf(out.body->faces) == std::set<std::string>{"f9:start", "f9:end", "f9:side:c#1", "f9:side:c#2", "f9:side:c#3", "f9:side:c#4"});
}

TEST_CASE("loft kernel: three sections, square to circle to square, smooth and ruled") {
    const gp_Pnt start(15 * std::cos(kPi / 4), 15 * std::sin(kPi / 4), 30);
    const auto t0 = std::chrono::steady_clock::now();
    const features::LoftOutcome smooth =
        features::loftSections({faceSection(squareFace(40, 0, "m"), "f1"), faceSection(circleFace(15, 30, "c"), "f3", start), faceSection(squareFace(30, 60, "n"), "f5")}, params(), "Loft f9");
    MESSAGE("square -> circle -> square smooth: " << millisecondsSince(t0) << " ms, volume " << (smooth.check ? smooth.check->volume : 0.0));
    checkBuilt(smooth);
    CHECK(smooth.check->faces == 6);
    CHECK_FALSE(smooth.check->expectedVolume.has_value());  // a smooth loft through three sections has no closed form, only the bound
    const features::LoftOutcome ruled =
        features::loftSections({faceSection(squareFace(40, 0, "m"), "f1"), faceSection(circleFace(15, 30, "c"), "f3", start), faceSection(squareFace(30, 60, "n"), "f5")}, params(true), "Loft f9");
    checkBuilt(ruled);
    // Ruled: one face per curve and gap, the prismoid per gap.
    CHECK(ruled.check->faces == 10);
    CHECK(ruled.check->expectedVolume.has_value());
    CHECK(namesOf(ruled.body->faces).count("f9:side:m1:1") == 1);
    CHECK(namesOf(ruled.body->faces).count("f9:side:m1:2") == 1);
}

TEST_CASE("loft kernel: a square to a point is the pyramid, exactly 16000") {
    const auto t0 = std::chrono::steady_clock::now();
    const features::LoftOutcome out = features::loftSections({faceSection(squareFace(40, 0, "m"), "f1"), pointSection(gp_Pnt(0, 0, 30))}, params(), "Loft f9");
    MESSAGE("pyramid: " << millisecondsSince(t0) << " ms");
    checkBuilt(out);
    CHECK(out.check->volume == doctest::Approx(16000.0).epsilon(1e-9));
    CHECK(out.check->faces == 5);
    CHECK(namesOf(out.body->faces) == std::set<std::string>{"f9:start", "f9:side:m1", "f9:side:m2", "f9:side:m3", "f9:side:m4"});
    // The point first: the same pyramid upside down, no start cap.
    const features::LoftOutcome down = features::loftSections({pointSection(gp_Pnt(0, 0, 30)), faceSection(squareFace(40, 0, "m"), "f1")}, params(), "Loft f9");
    checkBuilt(down);
    CHECK(down.check->volume == doctest::Approx(16000.0).epsilon(1e-9));
    CHECK(namesOf(down.body->faces).count("f9:end") == 1);
    CHECK(namesOf(down.body->faces).count("f9:start") == 0);
}

TEST_CASE("loft kernel: hexagon to square only with start points; then by arc length from them") {
    std::vector<gp_Pnt> hex;
    for (int i = 0; i < 6; ++i) hex.emplace_back(20 * std::cos(i * kPi / 3), 20 * std::sin(i * kPi / 3), 0);
    // Without start points the corners cannot be matched: the sections that have corners are named.
    const features::LoftOutcome refused = features::loftSections({faceSection(polygonFace(hex, "h"), "f1"), faceSection(squareFace(20, 30, "m"), "f3")}, params(), "Loft f9");
    REQUIRE(refused.problem.has_value());
    CHECK(refused.problem->code == "loft_incompatible");
    CHECK(refused.problem->refs == std::vector<std::string>{"f1", "f3"});
    // A start point on one section only is still not enough.
    const features::LoftOutcome half =
        features::loftSections({faceSection(polygonFace(hex, "h"), "f1", gp_Pnt(20, 0, 0)), faceSection(squareFace(20, 30, "m"), "f3")}, params(), "Loft f9");
    REQUIRE(half.problem.has_value());
    CHECK(half.problem->code == "loft_incompatible");
    CHECK(half.problem->refs == std::vector<std::string>{"f3"});
    // With a start point on each: cut at the union of the corner fractions {0, 1/6, 1/4, 1/3, 1/2, 2/3, 3/4, 5/6}, eight pieces each.
    const auto t0 = std::chrono::steady_clock::now();
    const features::LoftOutcome out = features::loftSections(
        {faceSection(polygonFace(hex, "h"), "f1", gp_Pnt(20, 0, 0)), faceSection(squareFace(20, 30, "m"), "f3", gp_Pnt(10, -10, 30))}, params(), "Loft f9");
    MESSAGE("hexagon -> square: " << millisecondsSince(t0) << " ms");
    checkBuilt(out);
    CHECK(out.check->faces == 10);
    CHECK(out.check->expectedVolume.has_value());
    // The hexagon's curves cut at the square's corners are numbered along each curve.
    const auto faces = namesOf(out.body->faces);
    int pieces = 0;
    for (const auto& n : faces) pieces += n.find('#') != std::string::npos ? 1 : 0;
    CHECK(pieces == 4);
}

TEST_CASE("loft kernel: a start point in the middle of a curve splits it and turns the loft") {
    // Square to square, the second started half way along a side: the loft twists by 45 degrees and has eight side faces.
    const features::LoftOutcome out =
        features::loftSections({faceSection(squareFace(40, 0, "m"), "f1", gp_Pnt(20, 20, 0)), faceSection(squareFace(40, 40, "n"), "f3", gp_Pnt(0, 20, 40))}, params(true), "Loft f9");
    checkBuilt(out);
    CHECK(out.check->faces == 10);
    // A start point beside the outline is refused, naming the start point's step.
    const features::LoftOutcome off =
        features::loftSections({faceSection(squareFace(40, 0, "m"), "f1", gp_Pnt(25, 20, 0)), faceSection(squareFace(40, 40, "n"), "f3")}, params(), "Loft f9");
    REQUIRE(off.problem.has_value());
    CHECK(off.problem->code == "reference_unsuitable");
}

TEST_CASE("loft kernel: along a centre line, quarter arc r60, square 20 to circle r8") {
    const TopoDS_Edge arc = BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(gp_Pnt(0, 0, 0), gp_Pnt(60 - 60 * std::cos(kPi / 4), 0, 60 * std::sin(kPi / 4)), gp_Pnt(60, 0, 60)).Value()).Edge();
    // The circle stands at the end of the arc, perpendicular to it (its plane is x = 60).
    const TopoDS_Edge circle = BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(60, 0, 60), gp_Dir(1, 0, 0), gp_Dir(0, 1, 0)), 8)).Edge();
    model::ProfileFace end;
    end.face = BRepBuilderAPI_MakeFace(BRepBuilderAPI_MakeWire(circle).Wire(), true).Face();
    for (BRepTools_WireExplorer ex(BRepTools::OuterWire(end.face)); ex.More(); ex.Next()) end.edges.push_back({"c", ex.Current()});
    features::LoftParams p = params();
    p.guide = "centreLine";
    p.centreLine = BRepBuilderAPI_MakeWire(arc).Wire();
    p.centreElements = {{"a1", arc}};
    const auto t0 = std::chrono::steady_clock::now();
    const features::LoftOutcome out = features::loftSections({faceSection(squareFace(20, 0, "m"), "f1"), faceSection(std::move(end), "f3")}, p, "Loft f9");
    MESSAGE("centre line: " << millisecondsSince(t0) << " ms, volume " << (out.check ? out.check->volume : 0.0));
    checkBuilt(out);
    // Between the circle swept along the arc and the square swept along it (Pappus: area times the path of the centre, 30 pi).
    CHECK(out.check->volume > 64 * kPi * 30 * kPi * 0.9);
    CHECK(out.check->volume < 400 * 30 * kPi);
    CHECK(namesOf(out.body->faces).count("f9:side:m1:a1") == 1);
    CHECK(namesOf(out.body->faces).count("f9:start") == 1);
    CHECK(namesOf(out.body->faces).count("f9:end") == 1);
}

TEST_CASE("loft kernel: one rail, a square 40 to a square 20, within 0.01 mm of the rail") {
    features::LoftParams p = params();
    p.guide = "rails";
    p.rails = {{"r1", splineRail({gp_Pnt(20, 20, 0), gp_Pnt(30, 30, 30), gp_Pnt(10, 10, 60)})}};
    const auto t0 = std::chrono::steady_clock::now();
    const features::LoftOutcome out = features::loftSections({faceSection(squareFace(40, 0, "m"), "f1"), faceSection(squareFace(20, 60, "n"), "f3")}, p, "Loft f9");
    const double ms = millisecondsSince(t0);
    MESSAGE("one rail: " << ms << " ms, deviation " << out.railDeviation << " mm with " << out.sectionsPerGap << " sections per gap, volume "
                         << (out.check ? out.check->volume : 0.0));
    checkBuilt(out);
    CHECK(out.railDeviation <= features::kRailTolerance);
    // Eleven sections of their own reach 157281 mm^3; ours are the same squares, scaled about the centre onto the rail.
    CHECK(out.check->volume == doctest::Approx(157280.0).epsilon(1e-3));
    CHECK(namesOf(out.body->faces) == std::set<std::string>{"f9:start", "f9:end", "f9:side:m1", "f9:side:m2", "f9:side:m3", "f9:side:m4"});
}

TEST_CASE("loft kernel: two rails, at opposite corners and at neighbouring corners") {
    SUBCASE("opposite corners, bulging differently") {
        features::LoftParams p = params();
        p.guide = "rails";
        p.rails = {{"r1", splineRail({gp_Pnt(20, 20, 0), gp_Pnt(30, 30, 30), gp_Pnt(10, 10, 60)})},
                   {"r2", splineRail({gp_Pnt(-20, -20, 0), gp_Pnt(-24, -24, 30), gp_Pnt(-10, -10, 60)})}};
        const auto t0 = std::chrono::steady_clock::now();
        const features::LoftOutcome out = features::loftSections({faceSection(squareFace(40, 0, "m"), "f1"), faceSection(squareFace(20, 60, "n"), "f3")}, p, "Loft f9");
        MESSAGE("two rails, opposite: " << millisecondsSince(t0) << " ms, deviation " << out.railDeviation << " mm with " << out.sectionsPerGap << " per gap");
        checkBuilt(out);
        CHECK(out.railDeviation <= features::kRailTolerance);
    }
    SUBCASE("neighbouring corners") {
        features::LoftParams p = params();
        p.guide = "rails";
        p.rails = {{"r1", splineRail({gp_Pnt(20, 20, 0), gp_Pnt(28, 28, 30), gp_Pnt(10, 10, 60)})},
                   {"r2", splineRail({gp_Pnt(20, -20, 0), gp_Pnt(22, -22, 30), gp_Pnt(10, -10, 60)})}};
        const auto t0 = std::chrono::steady_clock::now();
        const features::LoftOutcome out = features::loftSections({faceSection(squareFace(40, 0, "m"), "f1"), faceSection(squareFace(20, 60, "n"), "f3")}, p, "Loft f9");
        MESSAGE("two rails, neighbouring: " << millisecondsSince(t0) << " ms, deviation " << out.railDeviation << " mm with " << out.sectionsPerGap << " per gap");
        checkBuilt(out);
        CHECK(out.railDeviation <= features::kRailTolerance);
    }
    SUBCASE("square to circle, rails at two corners of the square") {
        features::LoftParams p = params();
        p.guide = "rails";
        const double c = 15 * std::cos(kPi / 4);
        p.rails = {{"r1", splineRail({gp_Pnt(20, 20, 0), gp_Pnt(22, 22, 25), gp_Pnt(c, c, 50)})},
                   {"r2", splineRail({gp_Pnt(-20, -20, 0), gp_Pnt(-19, -19, 25), gp_Pnt(-c, -c, 50)})}};
        const features::LoftOutcome out =
            features::loftSections({faceSection(squareFace(40, 0, "m"), "f1"), faceSection(circleFace(15, 50, "c"), "f3", gp_Pnt(c, c, 50))}, p, "Loft f9");
        MESSAGE("two rails, square -> circle: deviation " << out.railDeviation << " mm with " << out.sectionsPerGap << " per gap");
        checkBuilt(out);
        CHECK(out.railDeviation <= features::kRailTolerance);
    }
}

TEST_CASE("loft kernel: rails that miss a section, run back, or are too many") {
    features::LoftParams p = params();
    p.guide = "rails";
    p.rails = {{"r1", splineRail({gp_Pnt(21, 21, 0), gp_Pnt(30, 30, 30), gp_Pnt(10, 10, 60)})}};
    const auto sections = [] { return std::vector<features::LoftSectionInput>{faceSection(squareFace(40, 0, "m"), "f1"), faceSection(squareFace(20, 60, "n"), "f3")}; };
    const features::LoftOutcome off = features::loftSections(sections(), p, "Loft f9");
    REQUIRE(off.problem.has_value());
    CHECK(off.problem->code == "rail_off_section");
    CHECK(off.problem->refs == std::vector<std::string>{"r1", "f1"});

    p.rails = {{"r1", splineRail({gp_Pnt(20, 20, 0), gp_Pnt(30, 30, 30), gp_Pnt(10, 10, 60)})},
               {"r2", splineRail({gp_Pnt(-20, -20, 0), gp_Pnt(-30, -30, 30), gp_Pnt(-10, -10, 60)})},
               {"r3", splineRail({gp_Pnt(20, -20, 0), gp_Pnt(30, -30, 30), gp_Pnt(10, -10, 60)})}};
    const features::LoftOutcome many = features::loftSections(sections(), p, "Loft f9");
    REQUIRE(many.problem.has_value());
    CHECK(many.problem->code == "unsupported_feature");

    p.rails = {{"r1", splineRail({gp_Pnt(20, 20, 0), gp_Pnt(30, 30, 30), gp_Pnt(10, 10, 60)})}};
    p.ruled = true;
    const features::LoftOutcome ruled = features::loftSections(sections(), p, "Loft f9");
    REQUIRE(ruled.problem.has_value());
    CHECK(ruled.problem->code == "unsupported_feature");
}

TEST_CASE("loft kernel: neighbouring sections in one plane are refused, never built or crashed on") {
    // A point on the plane of the square next to it (the sample document of the kind does that with the origin).
    const features::LoftOutcome flat = features::loftSections({faceSection(squareFace(40, 0, "m"), "f1"), pointSection(gp_Pnt(5, 7, 0))}, params(), "Loft f9");
    REQUIRE(flat.problem.has_value());
    CHECK(flat.problem->code == "reference_unsuitable");
    REQUIRE(flat.problem->refs.has_value());
    CHECK(*flat.problem->refs == std::vector<std::string>{"f1", "f9"});
    // Two areas in one plane.
    const features::LoftOutcome same = features::loftSections({faceSection(squareFace(40, 0, "m"), "f1"), faceSection(squareFace(20, 0, "n"), "f3")}, params(), "Loft f9");
    REQUIRE(same.problem.has_value());
    CHECK(same.problem->code == "reference_unsuitable");
    // Just off the plane: a very flat pyramid, built or refused cleanly, never a crash.
    for (const double z : {0.002, 0.01, 0.1}) {
        INFO("point at z = " << z);
        const features::LoftOutcome thin = features::loftSections({faceSection(squareFace(40, 0, "m"), "f1"), pointSection(gp_Pnt(5, 7, z))}, params(), "Loft f9");
        CHECK((thin.body.has_value() || thin.problem.has_value()));
        if (thin.body) CHECK(thin.check->volume == doctest::Approx(1600.0 * z / 3).epsilon(1e-6));
    }
}

// ================================================================================================ the step in a document

TEST_CASE("loft: square on xy to a circle on a construction plane, faces after the square's curves") {
    Client c;
    const Reply r = c.sync(twoSections(disc("u", 0, 0, 20), "cu", 40));
    REQUIRE_MESSAGE(r.header["outcome"] == "ok", stepResult(r, "f4").dump());
    checkOk(r);
    CHECK(volumeOf(r, "b1") > kPi * 400 * 40);
    CHECK(volumeOf(r, "b1") < 64000.0);
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f4:start") == 1);
    CHECK(faces.count("f4:end") == 1);
    for (const char* m : {"sa1", "sa2", "sa3", "sa4"}) CHECK(faces.count(std::string("f4:side:") + m) == 1);
    CHECK(bodyResult(r, "b1")["bbox"]["max"]["z"].get<double>() == doctest::Approx(40.0));
}

TEST_CASE("loft: two squares, ruled, is a frustum of a pyramid by the prismoid formula") {
    Client c;
    const Reply r = c.sync(twoSections(square("sb", 20), region("sb", 4), 30, 40, true));
    REQUIRE_MESSAGE(r.header["outcome"] == "ok", stepResult(r, "f4").dump());
    checkOk(r);
    // h / 3 (A0 + A1 + sqrt(A0 A1)) = 10 (1600 + 400 + 800)
    CHECK(volumeOf(r, "b1") == doctest::Approx(28000.0).epsilon(1e-9));
    CHECK(stepResult(r, "f4")["check"]["expectedVolume"].get<double>() == doctest::Approx(28000.0).epsilon(1e-9));
}

TEST_CASE("loft: to a point of a sketch, the pyramid") {
    Json apex{{"points", Json::array({point("ap", 0, 0)})}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array({constraint("kap", "fix", {"ap"})})}};
    Json timeline = Json::array({sketchStep("f1", square("sa", 40)), offsetPlane("f2", 30), sketchOn("f3", "f2", apex),
                                 loftStep("f4", Json::array({section("f1", region("sa", 4)), Json{{"point", sketchPoint("f3", "ap")}}}))});
    Client c;
    const Reply r = c.sync(document(timeline, Json::array({body("b1", "f4")})));
    REQUIRE_MESSAGE(r.header["outcome"] == "ok", stepResult(r, "f4").dump());
    checkOk(r);
    CHECK(volumeOf(r, "b1") == doctest::Approx(16000.0).epsilon(1e-9));
}

TEST_CASE("loft: hexagon to square needs start points, given as points of the sketches") {
    Json timeline = Json::array({sketchStep("f1", regular("h", 6, 20)), offsetPlane("f2", 30), sketchOn("f3", "f2", square("sb", 20)),
                                 loftStep("f4", Json::array({section("f1", region("h", 6)), section("f3", region("sb", 4))}))});
    Client c;
    const Reply refused = c.sync(document(timeline, Json::array({body("b1", "f4")})));
    CHECK(problemOf(refused, "f4") == "loft_incompatible");
    timeline[3]["sections"][0]["start"] = sketchPoint("f1", "hq1");
    timeline[3]["sections"][1]["start"] = sketchPoint("f3", "sbq2");
    const Reply r = c.sync(document(timeline, Json::array({body("b1", "f4")})));
    REQUIRE_MESSAGE(r.header["outcome"] == "ok", stepResult(r, "f4").dump());
    checkOk(r);
    CHECK(stepResult(r, "f4")["check"]["faces"] == 10);
}

TEST_CASE("loft: along rails of a sketch, the loft follows an arc rail within 0.01 mm") {
    // Square 40 on xy to square 20 at height 60; the rail in the xz plane from the middle of the +x side of the first (20, 0) to that of
    // the second (10, 60), an arc about (-45, 20) of radius 68 that bulges out to x = 23.
    Json rail{{"points", Json::array({point("r1", 20, 0), point("r2", 10, 60), point("rc", -45, 20)})},
              {"lines", Json::array()},
              {"circles", Json::array()},
              {"arcs", Json::array({{{"id", "ra"}, {"center", "rc"}, {"start", "r1"}, {"end", "r2"}, {"construction", false}}})},
              // The centre is not fixed: with both ends fixed the arc already places it (a fix would repeat that).
              {"constraints", Json::array({constraint("kr1", "fix", {"r1"}), constraint("kr2", "fix", {"r2"})})}};
    Json loft = loftStep("f5", Json::array({section("f1", region("sa", 4)), section("f3", region("sb", 4))}));
    loft["guide"] = "rails";
    loft["rails"] = Json::array({{{"curves", Json::array({curveRef("f4", "ra")})}}});
    Json timeline = Json::array({sketchStep("f1", square("sa", 40)), offsetPlane("f2", 60), sketchOn("f3", "f2", square("sb", 20)), sketchStep("f4", rail, "xz"), loft});
    Client c;
    const auto t0 = std::chrono::steady_clock::now();
    const Reply r = c.sync(document(timeline, Json::array({body("b1", "f5")})));
    MESSAGE("arc rail through the document: " << millisecondsSince(t0) << " ms");
    REQUIRE_MESSAGE(r.header["outcome"] == "ok", stepResult(r, "f4").dump() << " " << stepResult(r, "f5").dump());
    checkOk(r, "f5");
    // The rail bulges out to x = 23 at z = 20: the body reaches it there.
    CHECK(bodyResult(r, "b1")["bbox"]["max"]["x"].get<double>() == doctest::Approx(23.0).epsilon(1e-3));
}

TEST_CASE("loft: joined to a body, cut from it") {
    // A box 60 x 40 x 10 (b1); the loft of a square 20 (centred in the box) up to a square 10 at height 30.
    Json join = loftStep("f6", Json::array({section("f3", region("sa", 4)), section("f5", region("sb", 4))}), true, "join", "b1");
    Json timeline = Json::array({sketchStep("f1", rectangle()), profileExtrude("f2", "f1", "l1,l2,l3,l4", 10, "newBody", "b1"), sketchStep("f3", square("sa", 20, 30, 20)),
                                 offsetPlane("f4", 30), sketchOn("f5", "f4", square("sb", 10, 30, 20)), join});
    Client c;
    const Reply joined = c.sync(document(timeline, Json::array({body("b1", "f2")})));
    REQUIRE_MESSAGE(joined.header["outcome"] == "ok", stepResult(joined, "f6").dump());
    // Box 24000 plus the frustum above it: the part inside the box (z 0..10) is already material.
    const double frustum = 30.0 / 3 * (400 + 100 + 200);
    const double side = 20.0 - 10.0 * 10.0 / 30.0;                // the side of the loft where it leaves the box (z 10)
    const double below = 10.0 / 3 * (400 + side * side + 20 * side);  // the frustum from side 20 at z 0 to that side at z 10
    CHECK(volumeOf(joined, "b1") == doctest::Approx(24000.0 + frustum - below).epsilon(1e-9));
    timeline[5]["operation"] = "cut";
    const Reply cut = c.sync(document(timeline, Json::array({body("b1", "f2")})));
    REQUIRE_MESSAGE(cut.header["outcome"] == "ok", stepResult(cut, "f6").dump());
    CHECK(volumeOf(cut, "b1") == doctest::Approx(24000.0 - below).epsilon(1e-9));
}

TEST_CASE("loft: joined to a body an earlier cut left in two pieces: one piece stays two solids, a bridge makes one, a loft apart is join_disjoint") {
    Client c;
    // The box 60 x 40 x 10 with a slot x 20..30 cut through it: b1 is two solids (x 0..20 and x 30..60).
    const auto build = [&](double side, double cx, double top) {
        Json timeline = Json::array({sketchStep("f1", rectangle()), profileExtrude("f2", "f1", "l1,l2,l3,l4", 10, "newBody", "b1"),
                                     sketchStep("f3", polygon("sl", {{20, -5}, {30, -5}, {30, 45}, {20, 45}})), profileExtrude("f4", "f3", region("sl", 4), 10, "cut", "b1"),
                                     sketchStep("f5", square("sa", side, cx, 20)), offsetPlane("f6", 30), sketchOn("f7", "f6", square("sb", top, cx, 20)),
                                     loftStep("f8", Json::array({section("f5", region("sa", 4)), section("f7", region("sb", 4))}), true, "join", "b1")});
        return hc::testing::document(timeline, Json::array({body("b1", "f2")}));
    };
    const double pieces = 20.0 * 40.0 * 10.0 + 30.0 * 40.0 * 10.0;
    // A ruled loft from side a at z = 0 to side b at z = 30 has the volume of the frustum between z0 and z1 of side s(z).
    const auto frustum = [](double a, double b, double z0, double z1) {
        const auto side = [&](double z) { return a + (b - a) * z / 30.0; };
        const double a0 = side(z0) * side(z0), a1 = side(z1) * side(z1);
        return (z1 - z0) / 3.0 * (a0 + a1 + std::sqrt(a0 * a1));
    };

    // On the left piece only: still two solids, and the part above the box is added.
    const Reply left = c.sync(build(10, 10, 6));
    REQUIRE_MESSAGE(left.header["outcome"] == "ok", stepResult(left, "f8").dump());
    CHECK(stepResult(left, "f8")["check"]["solids"] == 2);
    CHECK(volumeOf(left, "b1") == doctest::Approx(pieces + frustum(10, 6, 10, 30)).epsilon(1e-9));

    // Wide enough to fill the slot: it joins both pieces into one solid.
    const Reply bridge = c.sync(build(40, 25, 36));
    REQUIRE_MESSAGE(bridge.header["outcome"] == "ok", stepResult(bridge, "f8").dump());
    CHECK(stepResult(bridge, "f8")["check"]["solids"] == 1);

    // Beyond the box: it touches neither piece, so three solids would be left.
    const Reply apart = c.sync(build(10, 100, 6));
    CHECK(problemOf(apart, "f8") == "join_disjoint");
    CHECK(stepResult(apart, "f8")["problem"]["values"]["solids"].get<double>() == 3.0);
    CHECK(volumeOf(apart, "b1") == doctest::Approx(pieces).epsilon(1e-9));
}

TEST_CASE("loft checks the document: sections, points, closed, guides") {
    Client c;
    const auto refusedWith = [&](const std::function<void(Json&)>& change) {
        Json doc = twoSections(square("sb", 20), region("sb", 4), 30);
        change(stepOf(doc, "f4"));
        const Reply r = c.sync(doc);
        return r.header["type"] == "error" ? r.header["code"].get<std::string>() : std::string("no error");
    };
    CHECK(refusedWith([](Json& s) { s["sections"].erase(1); }) == "bad_document");
    CHECK(refusedWith([](Json& s) { s["closed"] = true; }) == "bad_document");
    CHECK(refusedWith([](Json& s) { s["guide"] = "rails"; }) == "bad_document");
    CHECK(refusedWith([](Json& s) { s["guide"] = "spiral"; }) == "bad_document");
    CHECK(refusedWith([](Json& s) { s["sections"][0]["point"] = {{"kind", "originPoint"}}; }) == "bad_document");
    CHECK(refusedWith([](Json& s) {
              s["sections"].push_back(s["sections"][1]);
              s["sections"][1] = Json{{"point", {{"kind", "originPoint"}}}};
          }) == "bad_document");
}

TEST_CASE("loft cancel: a cancel at any check ends the rebuild with cancelled, and the same model builds the document afterwards") {
    // Ruled square to square: every check of a whole rebuild (loft, mesh, names) is tried, so the document is kept small.
    const Json doc = twoSections(square("sb", 20), region("sb", 4), 30, 40, true);
    Json msg{{"revision", 1}, {"document", doc}, {"purpose", "commit"}};
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);

    int total = 0;
    double volume = 0.0;
    {
        model::Model m;
        const auto answer = m.sync(command, [&total] { return ++total, false; });
        REQUIRE(answer.message.steps.size() == 4);
        REQUIRE(answer.message.steps[3].state == "ok");
        volume = answer.message.bodies[0].volume;
    }
    REQUIRE(total > 4);

    for (int stopAt = 1; stopAt <= total; ++stopAt) {
        INFO("cancelled at check " << stopAt << " of " << total);
        model::Model m;
        int calls = 0;
        try {
            (void)m.sync(command, [&calls, stopAt] { return ++calls == stopAt; });
            FAIL("check " << stopAt << " did not cancel the rebuild");
        } catch (const EngineError& e) {
            CHECK(e.code() == protocol::err::kCancelled);
        }
        protocol::ModelSyncCommand next = command;
        next.revision = 2;
        const auto answer = m.sync(next, [] { return false; });
        REQUIRE(answer.message.steps.size() == 4);
        CHECK(answer.message.steps[3].state == "ok");
        REQUIRE(answer.message.bodies.size() == 1);
        CHECK(answer.message.bodies[0].volume == doctest::Approx(volume).epsilon(1e-12));
    }
}

TEST_CASE("loft fuzz: 20 random profiles on parallel planes give a valid body or a clean problem, never a crash") {
    // A fixed seed, so a failure is the same every run. Each loft has two or three sections; each section is a star-shaped polygon
    // (corners sorted by angle, so it never crosses itself) or a circle, at a random offset, on planes 10 to 60 mm apart. Ruled at random;
    // start points on every polygon at random (without them sections with different corner counts are refused).
    std::mt19937 rng(20261203u);
    auto uniform = [&rng](double lo, double hi) { return std::uniform_real_distribution<double>(lo, hi)(rng); };
    int built = 0, refused = 0;
    for (int i = 0; i < 20; ++i) {
        const int count = uniform(0, 1) < 0.6 ? 2 : 3;
        const bool ruled = uniform(0, 1) < 0.5;
        const bool starts = uniform(0, 1) < 0.6;
        Json timeline = Json::array();
        Json sections = Json::array();
        double height = 0.0;
        std::string described;
        for (int k = 0; k < count; ++k) {
            const std::string s = "s" + std::to_string(k);
            const double cx = uniform(-6, 6), cy = uniform(-6, 6);
            Json sketch;
            std::string reg;
            Json start;
            if (uniform(0, 1) < 0.25) {
                sketch = disc(s, cx, cy, uniform(4, 12));
                reg = "c" + s;
                described += " circle";
            } else {
                const int corners = 3 + static_cast<int>(uniform(0, 5));
                std::vector<double> angles;
                for (int j = 0; j < corners; ++j) angles.push_back(uniform(0, 2 * kPi));
                std::sort(angles.begin(), angles.end());
                std::vector<std::pair<double, double>> pts;
                for (int j = 0; j < corners; ++j) {
                    const double radius = uniform(3, 12);
                    pts.push_back({cx + radius * std::cos(angles[static_cast<std::size_t>(j)]), cy + radius * std::sin(angles[static_cast<std::size_t>(j)])});
                }
                sketch = polygon(s, pts);
                reg = region(s, static_cast<std::size_t>(corners));
                if (starts) start = sketchPoint("", s + "q1");
                described += " " + std::to_string(corners) + "-gon";
            }
            std::string sketchId;
            if (k == 0) {
                sketchId = "g0";
                timeline.push_back(sketchStep(sketchId, sketch));
            } else {
                height += uniform(10, 60);
                const std::string plane = "p" + std::to_string(k);
                sketchId = "g" + std::to_string(k);
                timeline.push_back(offsetPlane(plane, height));
                timeline.push_back(sketchOn(sketchId, plane, sketch));
            }
            Json sec = section(sketchId, reg);
            if (!start.is_null()) {
                start["sketch"] = sketchId;
                sec["start"] = start;
            }
            sections.push_back(sec);
        }
        timeline.push_back(loftStep("f4", sections, ruled));
        Client c;
        const Reply r = c.sync(document(timeline, Json::array({body("b1", "f4")})));
        INFO("loft " << i << ":" << described << (ruled ? ", ruled" : ", smooth") << (starts ? ", start points" : ""));
        REQUIRE(r.header["type"] == "modelResult");
        const Json& st = stepResult(r, "f4");
        INFO("step f4: " << st.dump());
        if (st["state"] == "ok") {
            CHECK(st["check"]["valid"] == true);
            CHECK(volumeOf(r, "b1") > 0.0);
            ++built;
        } else {
            REQUIRE(st.contains("problem"));
            CHECK_FALSE(st["problem"]["code"].get<std::string>().empty());
            CHECK(st["problem"]["code"] != "internal");
            ++refused;
        }
    }
    MESSAGE(built << " built, " << refused << " refused");
    CHECK(built >= 8);
}
