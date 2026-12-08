// How far the thicken step goes: the thickness at which the offset of the chosen faces folds over, meets itself or meets the offset of other
// chosen faces. Up to there the volume is the one worked out by hand, from there on the step is refused by name. The kernel's own offset
// ended the process there, or gave a solid turned inside out that passed for a valid one.
#include "features/thicken_ops.hpp"

#include "features/naming_fixture.hpp"
#include "features/thicken_fixture.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepClass3d_SolidClassifier.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRep_Tool.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <doctest/doctest.h>

#include <algorithm>
#include <array>
#include <cmath>
#include <memory>
#include <numbers>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::thickening;

namespace {

TopoDS_Shape box(double x0, double y0, double z0, double x1, double y1, double z1) { return BRepPrimAPI_MakeBox(gp_Pnt(x0, y0, z0), gp_Pnt(x1, y1, z1)).Shape(); }

// 30 x 20 x 10 with everything at x > 10, y > 5, z < 5 cut away (4500 mm^3).
model::BodyShape stepped() { return namedAll(BRepAlgoAPI_Cut(box(0, 0, 0, 30, 20, 10), box(10, 5, -1, 40, 30, 5)).Shape()); }

// The flat face with an outward normal along an axis (0 x, 1 y, 2 z; negative: against it) at a coordinate.
const model::Named* flatAt(const model::BodyShape& body, int axis, double sign, double at) {
    for (const model::Named& n : body.faces) {
        const BRepAdaptor_Surface s(TopoDS::Face(n.shape));
        if (s.GetType() != GeomAbs_Plane) continue;
        gp_Dir d = s.Plane().Axis().Direction();
        if (!s.Plane().Position().Direct()) d.Reverse();
        if (model::detail::faceInSolid(body, n).Orientation() == TopAbs_REVERSED) d.Reverse();
        if (d.Coord(axis + 1) * sign > 0.999 && std::abs(model::detail::centreOf(n.shape).Coord(axis + 1) - at) < 1e-6) return &n;
    }
    return nullptr;
}

// The volume of a body whose faces all lie across the axes, counted: the coordinates of its corners cut space into blocks, and a point
// in each is asked for. A place the solid covers twice counts once, a place covered inside out not at all.
double countedVolume(const TopoDS_Shape& shape) {
    std::array<std::vector<double>, 3> at;
    ShapeMap vertices;
    TopExp::MapShapes(shape, TopAbs_VERTEX, vertices);
    for (int i = 1; i <= vertices.Extent(); ++i) {
        const gp_Pnt p = BRep_Tool::Pnt(TopoDS::Vertex(vertices(i)));
        for (std::size_t k = 0; k < 3; ++k) at[k].push_back(p.Coord(static_cast<int>(k) + 1));
    }
    for (std::vector<double>& a : at) {
        std::sort(a.begin(), a.end());
        a.erase(std::unique(a.begin(), a.end(), [](double p, double q) { return std::abs(p - q) < 1e-6; }), a.end());
    }
    // Each solid on its own: the rays do not tell solids apart that touch.
    std::vector<std::unique_ptr<BRepClass3d_SolidClassifier>> solids;
    for (TopExp_Explorer ex(shape, TopAbs_SOLID); ex.More(); ex.Next()) solids.push_back(std::make_unique<BRepClass3d_SolidClassifier>(ex.Current()));
    double volume = 0.0;
    for (std::size_t i = 0; i + 1 < at[0].size(); ++i)
        for (std::size_t j = 0; j + 1 < at[1].size(); ++j)
            for (std::size_t k = 0; k + 1 < at[2].size(); ++k) {
                // Not the middle: its rays run through the edges of a corner with equal layers.
                const gp_Pnt p(at[0][i] * 0.59 + at[0][i + 1] * 0.41, at[1][j] * 0.47 + at[1][j + 1] * 0.53, at[2][k] * 0.36 + at[2][k + 1] * 0.64);
                const bool covered = std::any_of(solids.begin(), solids.end(), [&](const auto& solid) {
                    solid->Perform(p, 1e-7);
                    return solid->State() == TopAbs_IN;
                });
                if (covered) volume += (at[0][i + 1] - at[0][i]) * (at[1][j + 1] - at[1][j]) * (at[2][k + 1] - at[2][k]);
            }
    return volume;
}

std::string reasonOf(const Made& m) { return m.outcome.problem ? m.outcome.problem->message : std::string("no problem"); }

} // namespace

TEST_CASE("thicken limits: three faces of a stepped body, inward up to the height of the step") {
    const model::BodyShape body = stepped();
    // The top, the back (an L of 200 mm^2) and the upright side of the step next to the back.
    const std::vector<const model::Named*> faces{flatAt(body, 2, 1, 10), flatAt(body, 1, 1, 20), flatAt(body, 0, 1, 10)};
    for (const double t : {0.5, 3.0, 4.5, 4.9, 5.0}) {
        CAPTURE(t);
        const Made m = thicken(body, faces, "inside", t);
        INFO(reasonOf(m));
        REQUIRE(m.ok);
        CHECK(m.volume == doctest::Approx((600 + 200 + 75) * t - (30 + 5) * t * t).epsilon(1e-8));
        CHECK(countedVolume(m.outcome.tool->shape) == doctest::Approx(m.volume).epsilon(1e-8));
    }
    // The layer of the top would come out under the back, which is only 5 high there.
    for (const double t : {5.1, 5.5, 6.0, 7.0, 9.9, 10.0, 12.0}) {
        CAPTURE(t);
        checkRefused(thicken(body, faces, "inside", t));
    }
    for (const double t : {6.0, 9.9, 10.0}) {
        CAPTURE(t);
        const Made m = thicken(body, faces, "both", t);
        REQUIRE(m.ok);
        CHECK(m.volume == doctest::Approx(875 * t).epsilon(1e-8));
    }
    for (const double t : {10.1, 10.5, 12.0, 16.0}) {
        CAPTURE(t);
        checkRefused(thicken(body, faces, "both", t));
    }
}

TEST_CASE("thicken limits: four faces around the foot of a stepped body, inward up to half its width") {
    const model::BodyShape body = stepped();
    // The front, the right side, and the two faces of the step: the foot between front and step is 5 wide.
    const std::vector<const model::Named*> faces{flatAt(body, 1, -1, 0), flatAt(body, 0, 1, 30), flatAt(body, 1, 1, 5), flatAt(body, 2, -1, 5)};
    const Made fits = thicken(body, faces, "inside", 2);
    INFO(reasonOf(fits));
    REQUIRE(fits.ok);
    CHECK(countedVolume(fits.outcome.tool->shape) == doctest::Approx(fits.volume).epsilon(1e-8));
    for (const double t : {2.5, 3.0, 4.5, 7.0}) {
        CAPTURE(t);
        checkRefused(thicken(body, faces, "inside", t));
    }
}

TEST_CASE("thicken limits: both sides of a set whose inner half would turn inside out") {
    const model::BodyShape body = stepped();
    const std::vector<const model::Named*> faces{flatAt(body, 0, 1, 30), flatAt(body, 2, -1, 0), flatAt(body, 2, 1, 10), flatAt(body, 1, 1, 20)};
    const Made fits = thicken(body, faces, "both", 9);
    INFO(reasonOf(fits));
    REQUIRE(fits.ok);
    CHECK(countedVolume(fits.outcome.tool->shape) == doctest::Approx(fits.volume).epsilon(1e-8));
    for (const double t : {10.0, 10.1, 11.0, 12.0, 16.0}) {
        CAPTURE(t);
        checkRefused(thicken(body, faces, "both", t));
    }
}

TEST_CASE("thicken limits: the sides of a sharp corner with the top, or with top and bottom") {
    // A parallelogram 40 x 35 with the angle at the origin, 12 high.
    for (const double degrees : {10.0, 25.0, 40.0, 60.0, 90.0, 130.0}) {
        const double w = degrees * std::numbers::pi / 180.0;
        const gp_Pnt a(40, 0, 0), d(35 * std::cos(w), 35 * std::sin(w), 0), c(a.X() + d.X(), d.Y(), 0);
        const TopoDS_Shape face = BRepBuilderAPI_MakeFace(BRepBuilderAPI_MakePolygon(gp_Pnt(0, 0, 0), a, c, d, true).Wire()).Face();
        const model::BodyShape body = namedAll(BRepPrimAPI_MakePrism(face, gp_Vec(0, 0, 12)).Shape());
        const auto at = [&](double x, double y, double z) {
            for (const model::Named& n : body.faces)
                if (model::detail::centreOf(n.shape).Distance(gp_Pnt(x, y, z)) < 1e-6) return &n;
            return static_cast<const model::Named*>(nullptr);
        };
        const double area = 40 * d.Y();
        for (const int caps : {1, 2})
            for (const double t : {0.5, 2.0, 4.0, 7.0}) {
                CAPTURE(degrees);
                CAPTURE(caps);
                CAPTURE(t);
                std::vector<const model::Named*> faces{at(20, 0, 6), at(d.X() / 2, d.Y() / 2, 6), at(c.X() / 2, c.Y() / 2, 12)};
                if (caps == 2) faces.push_back(at(c.X() / 2, c.Y() / 2, 0));
                const Made m = thicken(body, faces, "outside", t);
                INFO(reasonOf(m));
                REQUIRE(m.ok);
                // Both sides with the mitre between them, as high as the body and the layers on it, and those layers.
                const double ring = 75 * t + t * t / std::tan(w / 2);
                CHECK(m.volume == doctest::Approx(ring * (12 + caps * t) + caps * area * t).epsilon(1e-8));
            }
    }
}

TEST_CASE("thicken limits: a flat and a round side that meet at a right angle") {
    // A quarter of a disc of radius 12, 10 high: the side along x and the round one meet at (12, 0).
    const model::BodyShape body = namedAll(BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 12, 10, std::numbers::pi / 2).Shape());
    const model::Named* round = nullptr;
    for (const model::Named& n : body.faces)
        if (BRepAdaptor_Surface(TopoDS::Face(n.shape)).GetType() == GeomAbs_Cylinder) round = &n;
    for (const double t : {0.5, 3.0, 7.0}) {
        CAPTURE(t);
        const Made m = thicken(body, {flatAt(body, 1, -1, 0), round}, "outside", t);
        INFO(reasonOf(m));
        REQUIRE(m.ok);
        // The layer of the flat side, the ring, and between them what lies right of x = 12 inside the larger circle, down to y = -t.
        const double r = 12 + t;
        const double corner = (t * std::sqrt(r * r - t * t) + r * r * std::asin(t / r)) / 2 - 12 * t;
        CHECK(m.volume == doctest::Approx(10 * (12 * t + std::numbers::pi / 4 * (r * r - 144) + corner)).epsilon(1e-8));
        // The step knows that volume beforehand.
        REQUIRE(m.outcome.expect.volume);
        CHECK(*m.outcome.expect.volume == doctest::Approx(m.volume).epsilon(1e-8));
    }
}

TEST_CASE("thicken limits: layers of one set that meet away from the edges between its faces") {
    // A trough 40 x 20 x 20, walls 12 thick at one end, floor 4 thick: outer bottom, outer end, rim, inner end and inner floor are one set.
    const model::BodyShape body = namedAll(BRepAlgoAPI_Cut(box(0, 0, 0, 40, 20, 20), box(12, -1, 4, 50, 30, 30)).Shape());
    const std::vector<const model::Named*> faces{flatAt(body, 2, -1, 0), flatAt(body, 0, -1, 0), flatAt(body, 2, 1, 20), flatAt(body, 0, 1, 12), flatAt(body, 2, 1, 4)};
    const Made fits = thicken(body, faces, "inside", 1.5);
    INFO(reasonOf(fits));
    REQUIRE(fits.ok);
    CHECK(countedVolume(fits.outcome.tool->shape) == doctest::Approx(fits.volume).epsilon(1e-8));
    // Bottom and floor share the 4 mm between them; no edge of the faces shrinks to nothing before 6.
    for (const double t : {2.5, 3.5, 5.0}) {
        CAPTURE(t);
        checkRefused(thicken(body, faces, "inside", t));
    }
}

TEST_CASE("thicken limits: every set of up to three faces of a stepped body is right or refused") {
    const model::BodyShape body = stepped();
    const std::size_t n = body.faces.size();
    REQUIRE(n == 9);
    int built = 0, refused = 0;
    for (unsigned chosen = 1; chosen < (1u << n); ++chosen) {
        std::vector<const model::Named*> faces;
        for (std::size_t i = 0; i < n; ++i)
            if (chosen >> i & 1u) faces.push_back(&body.faces[i]);
        if (faces.size() > 3) continue;
        for (const char* side : {"outside", "inside", "both"})
            for (const double t : {2.0, 5.5, 12.0}) {
                CAPTURE(chosen);
                CAPTURE(t);
                const std::string name = side;
                CAPTURE(name);
                const Made m = thicken(body, faces, side, t);
                if (!m.ok) {
                    ++refused;
                    // The thinnest part of the body is 5, so 2 always fits.
                    CHECK_MESSAGE(t > 2.0, reasonOf(m));
                    checkRefused(m);
                    continue;
                }
                ++built;
                CHECK(countedVolume(m.outcome.tool->shape) == doctest::Approx(m.volume).epsilon(1e-8));
            }
    }
    MESSAGE("built " << built << ", refused " << refused);
}

TEST_CASE("thicken limits: faces that do not touch, and their layers do") {
    Client c;
    const auto run = [&](const std::vector<std::string>& faces, double t, const std::string& side, const std::string& operation) {
        Json refs = Json::array();
        for (const std::string& f : faces) refs.push_back({{"body", "b1"}, {"face", f}});
        const bool made = operation == "newBody";
        const Json step{{"id", "f3"}, {"type", "thicken"}, {"name", "f3"}, {"component", "root"}, {"faces", refs}, {"thickness", mm(t)}, {"side", side},
                        {"operation", operation}, {"body", made ? "b2" : "b1"}};
        return c.sync(boxDocument(Json::array({step}), made ? Json::array({body("b2", "f3")}) : Json::array()));
    };
    const std::vector<std::string> caps{"f2:end", "f2:start"}, sides{"f2:side:l1", "f2:side:l3"};
    // The box is 60 x 40 x 10.
    const Reply apart = run(caps, 4, "inside", "newBody");
    REQUIRE(stateOf(apart, "f3") == "ok");
    CHECK(volumeOf(apart, "b2") == doctest::Approx(2 * 2400 * 4));
    const Reply cut = run(caps, 4, "inside", "cut");
    REQUIRE(stateOf(cut, "f3") == "ok");
    CHECK(volumeOf(cut, "b1") == doctest::Approx(2400 * 2));
    for (const char* operation : {"newBody", "join", "cut", "intersect"}) {
        CAPTURE(std::string_view(operation));
        for (const Reply& r : {run(caps, 7, "inside", operation), run(caps, 12, "both", operation), run(sides, 25, "inside", operation)}) {
            INFO(stepResult(r, "f3").dump());
            CHECK(stateOf(r, "f3") == "error");
            CHECK(problemOf(r, "f3") == "thicken_failed");
            CHECK(stepResult(r, "f3")["problem"]["message"].get<std::string>().find("grow into each other") != std::string::npos);
        }
    }
}
