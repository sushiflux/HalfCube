// Pipes, sweeps and lofts along free-form paths the corrected Frenet frame breaks on (features/path_frame.hpp): a U whose end runs
// exactly against its start, and a long space curve whose curvature nearly vanishes in places. The results are held against what they
// must be, not against what the kernel says: the volume is the area times the length of the path, and every point of the skin has
// the distance of the section's radius from the path.
#include "core/errors.hpp"
#include "features/loft_ops.hpp"
#include "features/naming_fixture.hpp"
#include "features/pipe_ops.hpp"
#include "kernel/curve_length.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepTools.hxx>
#include <BRepTools_WireExplorer.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <GeomAPI_ProjectPointOnCurve.hxx>
#include <Geom_BSplineCurve.hxx>
#include <NCollection_Array1.hxx>
#include <NCollection_HArray1.hxx>
#include <TopoDS.hxx>
#include <gp_Pnt.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <set>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;

// A U with legs that lean inwards by `lean` at the top: with 0 the curve ends exactly against its start. endHeight: where the second leg ends.
occ::handle<Geom_BSplineCurve> uCurve(double lean, double endHeight = 0.0) {
    NCollection_Array1<gp_Pnt> poles(1, 4);
    poles.SetValue(1, gp_Pnt(0, 0, 0));
    poles.SetValue(2, gp_Pnt(lean, 0, 30));
    poles.SetValue(3, gp_Pnt(90 - lean, 0, 30 + endHeight));
    poles.SetValue(4, gp_Pnt(90, 0, endHeight));
    NCollection_Array1<double> knots(1, 2);
    knots.SetValue(1, 0.0);
    knots.SetValue(2, 1.0);
    NCollection_Array1<int> mults(1, 2);
    mults.SetValue(1, 4);
    mults.SetValue(2, 4);
    return new Geom_BSplineCurve(poles, knots, mults, 3);
}

occ::handle<Geom_BSplineCurve> through(const std::vector<gp_Pnt>& points) {
    occ::handle<NCollection_HArray1<gp_Pnt>> list = new NCollection_HArray1<gp_Pnt>(1, static_cast<int>(points.size()));
    for (std::size_t i = 0; i < points.size(); ++i) list->SetValue(static_cast<int>(i) + 1, points[i]);
    GeomAPI_Interpolate interpolation(list, false, 1e-7);
    interpolation.Perform();
    return interpolation.Curve();
}

// Down a long straight stretch and around a bend: nowhere tighter than a radius of 15, nearly straight in between.
const std::vector<gp_Pnt> kLongCurve{{101.5, -145.2, 286.3}, {101.2, -145.6, 280.5}, {98.6, -151.4, 267.5}, {96, -157.6, 239.5}, {96, -157.6, 167.5}, {96, -157.6, 82.5},
                                     {93, -149.4, 55.5},     {93, -149.4, 41.5},     {65, -115.4, 11.5},    {15, -65.4, 3.5},     {0, -25.4, 0.5},      {0, 0, 0}};

features::pipe::Params along(const occ::handle<Geom_BSplineCurve>& curve, features::pipe::Section section, double size, double wall = 0.0) {
    features::pipe::Params p;
    p.step = "f2";
    p.section = section;
    p.size = size;
    p.hollow = wall > 0.0;
    p.wall = wall;
    const TopoDS_Edge edge = BRepBuilderAPI_MakeEdge(curve).Edge();
    p.path = BRepBuilderAPI_MakeWire(edge).Wire();
    p.elements = {{"n1", edge}};
    return p;
}

void checkPipe(const features::pipe::Outcome& out, double volume) {
    INFO((out.problem ? out.problem->code + ": " + out.problem->message : std::string("built")));
    REQUIRE(out.body.has_value());
    REQUIRE(out.check.has_value());
    CHECK(out.check->valid);
    CHECK(out.check->solids == 1);
    CHECK(out.check->volume == doctest::Approx(volume).epsilon(1e-5));
}

// The farthest any point of the face lies from where a round skin of the radius around the curve has it.
double worstRadius(const TopoDS_Shape& face, const occ::handle<Geom_BSplineCurve>& curve, double radius) {
    const BRepAdaptor_Surface s(TopoDS::Face(face));
    double worst = 0.0;
    for (int i = 0; i <= 200; ++i)
        for (int k = 0; k < 4; ++k) {
            const double u = s.FirstUParameter() + (s.LastUParameter() - s.FirstUParameter()) * k / 4.0;
            const double v = s.FirstVParameter() + (s.LastVParameter() - s.FirstVParameter()) * i / 200.0;
            const gp_Pnt p = s.Value(u, v);
            // The ends of the curve are no foot points of a projection.
            double distance = std::min(p.Distance(curve->StartPoint()), p.Distance(curve->EndPoint()));
            const GeomAPI_ProjectPointOnCurve foot(p, curve);
            if (foot.NbPoints() > 0) distance = std::min(distance, foot.LowerDistance());
            worst = std::max(worst, std::abs(distance - radius));
        }
    return worst;
}

const TopoDS_Shape& faceOf(const model::BodyShape& body, const std::string& name) {
    const auto it = std::find_if(body.faces.begin(), body.faces.end(), [&](const model::Named& n) { return n.name == name; });
    REQUIRE(it != body.faces.end());
    return it->shape;
}

std::set<std::string> namesOf(const std::vector<model::Named>& list) {
    std::set<std::string> out;
    for (const auto& n : list) out.insert(n.name);
    return out;
}

} // namespace

TEST_CASE("pipe along a U whose end runs exactly against its start: every section, solid and hollow, with the names of a U that leans") {
    using features::pipe::Section;
    const auto straight = uCurve(0.0), leaning = uCurve(0.5);
    const double length = kernel::curveLength(BRepAdaptor_Curve(BRepBuilderAPI_MakeEdge(straight).Edge()));
    for (const Section section : {Section::Circular, Section::Square, Section::Triangular})
        for (const double wall : {0.0, 0.3}) {
            INFO("section " << static_cast<int>(section) << " wall " << wall);
            const features::pipe::Outcome out = features::pipe::buildPipe(along(straight, section, 2.0, wall), "Pipe f2");
            double area = features::pipe::areaOf(section, 2.0);
            if (wall > 0.0) area -= features::pipe::areaOf(section, features::pipe::innerSize(section, 2.0, wall));
            checkPipe(out, area * length);
            const features::pipe::Outcome other = features::pipe::buildPipe(along(leaning, section, 2.0, wall), "Pipe f2");
            REQUIRE(other.body.has_value());
            CHECK(namesOf(out.body->faces) == namesOf(other.body->faces));
            CHECK(namesOf(out.body->edges) == namesOf(other.body->edges));
            CHECK(namesOf(out.body->vertices) == namesOf(other.body->vertices));
        }
    const features::pipe::Outcome round = features::pipe::buildPipe(along(straight, Section::Circular, 2.0), "Pipe f2");
    REQUIRE(round.body.has_value());
    CHECK(worstRadius(faceOf(*round.body, "f2:side:o1:n1"), straight, 1.0) < 1e-4);
}

TEST_CASE("pipe along a long space curve that is nearly straight in places: the whole curve and the curve without its first point keep the section") {
    using features::pipe::Section;
    for (const std::size_t from : {0u, 1u, 5u}) {
        INFO("from point " << from);
        const auto curve = through(std::vector<gp_Pnt>(kLongCurve.begin() + static_cast<std::ptrdiff_t>(from), kLongCurve.end()));
        const double length = kernel::curveLength(BRepAdaptor_Curve(BRepBuilderAPI_MakeEdge(curve).Edge()));
        const features::pipe::Outcome out = features::pipe::buildPipe(along(curve, Section::Circular, 1.8), "Pipe f2");
        checkPipe(out, kPi * 0.81 * length);
        CHECK(worstRadius(faceOf(*out.body, "f2:side:o1:n1"), curve, 0.9) < 1e-4);
        checkPipe(features::pipe::buildPipe(along(curve, Section::Square, 1.8, 0.2), "Pipe f2"), (1.8 * 1.8 - 1.4 * 1.4) * length);
    }
}

TEST_CASE("pipe along a U too tight for its section is still refused, the second frame changes nothing about that") {
    const features::pipe::Outcome out = features::pipe::buildPipe(along(uCurve(0.0), features::pipe::Section::Circular, 60.0), "Pipe f2");
    CHECK_FALSE(out.body.has_value());
    REQUIRE(out.problem.has_value());
}

TEST_CASE("sweep along a U whose end runs exactly against its start") {
    Client c;
    const auto build = [&](double lean) {
        Json profile{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
        const double at[4][2] = {{-2, -1}, {2, -1}, {2, 1}, {-2, 1}};
        for (int i = 0; i < 4; ++i) {
            const std::string p = "q" + std::to_string(i + 1);
            profile["points"].push_back(point(p, at[i][0], at[i][1]));
            profile["constraints"].push_back(constraint("k" + p, "fix", {p}));
        }
        for (int i = 0; i < 4; ++i) profile["lines"].push_back(line("l" + std::to_string(i + 1), "q" + std::to_string(i + 1), "q" + std::to_string((i + 1) % 4 + 1)));
        Json path{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
        const double poles[4][2] = {{0, 0}, {lean, 30}, {90 - lean, 30}, {90, 0}};
        Json ids = Json::array();
        for (int i = 0; i < 4; ++i) {
            const std::string p = "pp" + std::to_string(i + 1);
            path["points"].push_back(point(p, poles[i][0], poles[i][1]));
            path["constraints"].push_back(constraint("k" + p, "fix", {p}));
            ids.push_back(p);
        }
        path["splines"] = Json::array({{{"id", "n1"}, {"degree", 3}, {"poles", ids}, {"knots", {0.0, 1.0}}, {"mults", {4, 4}}, {"construction", false}}});
        const Json sweep{{"id", "f3"},
                         {"type", "sweep"},
                         {"name", "f3"},
                         {"component", "root"},
                         {"profiles", Json::array({{{"sketch", "f1"}, {"region", "l1,l2,l3,l4"}}})},
                         {"path", Json::array({{{"kind", "sketchCurve"}, {"sketch", "f2"}, {"curve", "n1"}}})},
                         {"orientation", "frenet"},
                         {"operation", "newBody"},
                         {"body", "b1"}};
        return c.sync(document(Json::array({sketchStep("f1", profile), sketchStep("f2", path, "xz"), sweep}), Json::array({body("b1", "f3")})));
    };
    const Reply upright = build(0.0);
    const Json& step = stepResult(upright, "f3");
    INFO("step f3: " << step.dump());
    REQUIRE(step["state"] == "ok");
    const double length = kernel::curveLength(BRepAdaptor_Curve(BRepBuilderAPI_MakeEdge(uCurve(0.0)).Edge()));
    CHECK(step["check"]["volume"].get<double>() == doctest::Approx(8.0 * length).epsilon(1e-5));
    const Reply leaning = build(0.5);
    REQUIRE(stepResult(leaning, "f3")["state"] == "ok");
    CHECK(faceNames(upright, "b1") == faceNames(leaning, "b1"));
}

TEST_CASE("loft along a centre line whose end runs exactly against its start") {
    const auto square = [](double w, double x, double z, const std::string& prefix) {
        BRepBuilderAPI_MakePolygon polygon;
        const double h = w / 2;
        for (const auto& [dx, dy] : {std::pair{h, h}, std::pair{-h, h}, std::pair{-h, -h}, std::pair{h, -h}}) polygon.Add(gp_Pnt(x + dx, dy, z));
        polygon.Close();
        features::LoftSectionInput s;
        model::ProfileFace pf;
        pf.face = BRepBuilderAPI_MakeFace(polygon.Wire(), true).Face();
        int n = 0;
        for (BRepTools_WireExplorer ex(BRepTools::OuterWire(pf.face)); ex.More(); ex.Next()) pf.edges.push_back({prefix + std::to_string(++n), ex.Current()});
        s.face = std::move(pf);
        s.ref = prefix;
        return s;
    };
    features::LoftParams p;
    p.featureId = "f9";
    p.guide = "centreLine";
    const TopoDS_Edge edge = BRepBuilderAPI_MakeEdge(uCurve(0.0, 10.0)).Edge();
    p.centreLine = BRepBuilderAPI_MakeWire(edge).Wire();
    p.centreElements = {{"n1", edge}};
    const features::LoftOutcome out = features::loftSections({square(4, 0, 0, "m"), square(4, 90, 10, "n")}, p, "Loft f9");
    INFO((out.problem ? out.problem->code + ": " + out.problem->message : std::string("built")));
    REQUIRE(out.body.has_value());
    CHECK(out.check->valid);
    CHECK(out.check->volume == doctest::Approx(16.0 * kernel::curveLength(BRepAdaptor_Curve(edge))).epsilon(1e-3));
}
