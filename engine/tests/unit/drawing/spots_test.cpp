// drawing.spots: every place that is answered is one where the body is really the first thing the eye meets, checked with the kernel's own intersection of a line with a
// whole body; where it lies on what is seen of a body; and what is hidden or not there.
#include "drawing/commands.hpp"
#include "mesh/mesh_data.hpp"
#include "model/shape_tools.hpp"
#include "timeline_support.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepOffsetAPI_ThruSections.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <Geom_BSplineCurve.hxx>
#include <IntCurvesFace_ShapeIntersector.hxx>
#include <NCollection_HArray1.hxx>
#include <TopExp.hxx>
#include <TopLoc_Location.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Dir.hxx>
#include <gp_Lin.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <cstdint>
#include <map>
#include <memory>
#include <numbers>
#include <optional>
#include <random>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

TopoDS_Shape box(double x, double y, double z, double wide, double deep, double high) { return BRepPrimAPI_MakeBox(gp_Pnt(x, y, z), wide, deep, high).Shape(); }
TopoDS_Shape pin(const gp_Pnt& at, const gp_Dir& way, double radius, double length) { return BRepPrimAPI_MakeCylinder(gp_Ax2(at, way), radius, length).Shape(); }

struct Look {
    gp_Dir towards, up;
    gp_Dir right() const { return up.Crossed(towards); }
    gp_Dir above() const { return towards.Crossed(right()); }
};
const Look kTop{gp_Dir(0, 0, 1), gp_Dir(0, 1, 0)}, kFront{gp_Dir(0, -1, 0), gp_Dir(0, 0, 1)}, kPictorial{gp_Dir(1, -1, 1), gp_Dir(0, 0, 1)};

// Bodies "b0", "b1", ... of kernel shapes; a null shape is a mesh body.
class Scene {
public:
    explicit Scene(std::vector<TopoDS_Shape> shapes) : shapes_(std::move(shapes)) {
        for (const TopoDS_Shape& s : shapes_) {
            auto& [shape, display] = *bodies_.emplace_back(std::make_unique<std::pair<model::BodyShape, model::MeshedBody>>());
            if (s.IsNull()) shape.mesh = std::make_shared<mesh::TriangleMesh>();
            shape.shape = s;
            ids_.push_back("b" + std::to_string(bodies_.size() - 1));
        }
    }

    protocol::DrawingSpotsCommand request(const Look& look) const {
        protocol::DrawingSpotsCommand c;
        c.bodies = ids_;
        c.towards = {look.towards.X(), look.towards.Y(), look.towards.Z()};
        c.up = {look.up.X(), look.up.Y(), look.up.Z()};
        for (std::size_t i = 0; i < ids_.size(); ++i) c.of.push_back(static_cast<std::int64_t>(i));
        return c;
    }

    std::vector<protocol::DrawingSpot> spots(const protocol::DrawingSpotsCommand& command, CancelCheck cancelled = {}) const {
        std::map<std::string, inspect::BuiltBody> built;
        for (std::size_t i = 0; i < ids_.size(); ++i) built[ids_[i]] = {ids_[i], &bodies_[i]->first, &bodies_[i]->second};
        const inspect::InspectContext context("drawing.spots", built, 7, {}, std::move(cancelled));
        const auto r = drawing::spots(command, context).message;
        CHECK(r.revision == 7);
        CHECK(r.spots.size() == command.of.size());
        return r.spots;
    }
    std::vector<protocol::DrawingSpot> spots(const Look& look) const { return spots(request(look)); }

    // The body the eye meets first at a place of the view, found apart from the engine; nothing where two are met at the same place.
    std::optional<std::size_t> firstAt(const Look& look, double u, double v) const {
        const gp_Pnt from(look.right().XYZ() * u + look.above().XYZ() * v + look.towards.XYZ() * 5000.0);
        std::optional<std::size_t> body;
        double nearest = 1e9;
        bool shared = false;
        for (std::size_t i = 0; i < shapes_.size(); ++i) {
            if (shapes_[i].IsNull()) continue;
            IntCurvesFace_ShapeIntersector meet;
            meet.Load(shapes_[i], 1e-7);
            meet.PerformNearest(gp_Lin(from, look.towards.Reversed()), 0.0, 1e5);
            if (!meet.IsDone() || meet.NbPnt() == 0) continue;
            const double w = meet.WParameter(1);
            if (std::abs(w - nearest) < 1e-6) shared = true;
            else if (w < nearest) nearest = w, body = i, shared = false;
        }
        return shared ? std::nullopt : body;
    }

private:
    std::vector<TopoDS_Shape> shapes_;
    std::vector<std::string> ids_;
    std::vector<std::unique_ptr<std::pair<model::BodyShape, model::MeshedBody>>> bodies_;
};

const protocol::DrawingSeenSpot& seen(const protocol::DrawingSpot& s) {
    REQUIRE(std::holds_alternative<protocol::DrawingSeenSpot>(s));
    return std::get<protocol::DrawingSeenSpot>(s);
}
bool hidden(const protocol::DrawingSpot& s) { return std::holds_alternative<protocol::DrawingHiddenSpot>(s); }
bool notBuilt(const protocol::DrawingSpot& s) { return std::holds_alternative<protocol::DrawingMissingSpot>(s); }

} // namespace

TEST_CASE("a spot lies in the middle of what is seen of a body") {
    // A board, half of it under another one, and a third wholly beneath both.
    const Scene scene({box(0, 0, 0, 400, 200, 19), box(200, -50, 30, 400, 300, 19), box(250, 50, 10, 60, 60, 5)});
    const auto s = scene.spots(kTop);
    CHECK(seen(s[0]).u == doctest::Approx(100).epsilon(0.02));
    CHECK(seen(s[0]).v == doctest::Approx(100).epsilon(0.02));
    CHECK(seen(s[1]).u == doctest::Approx(400).epsilon(0.02));
    CHECK(seen(s[1]).v == doctest::Approx(100).epsilon(0.02));
    CHECK(hidden(s[2]));

    // From the front only the narrow side of a board is there, and the coordinates are those of the view.
    const auto f = Scene({box(-300, 10, 700, 600, 400, 19)}).spots(kFront);
    CHECK(std::abs(seen(f[0]).u) < 6);
    CHECK(seen(f[0]).v == doctest::Approx(709.5).epsilon(0.0005));
}

TEST_CASE("a spot keeps away from holes, and a body behind a hole is seen through it") {
    const TopoDS_Shape cover = BRepAlgoAPI_Cut(box(0, 0, 50, 300, 300, 10), pin(gp_Pnt(220, 90, 0), gp_Dir(0, 0, 1), 12, 100)).Shape();
    const Scene scene({cover, box(100, 50, 0, 180, 180, 20)});
    const auto s = scene.spots(kTop);
    CHECK(std::hypot(seen(s[0]).u - 220, seen(s[0]).v - 90) > 60);
    CHECK(std::hypot(seen(s[1]).u - 220, seen(s[1]).v - 90) < 2);  // in the middle of the hole
}

TEST_CASE("round bodies have their spot on them, not where a ring has its middle") {
    const Scene scene({pin(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0), 5, 200), BRepPrimAPI_MakeSphere(gp_Pnt(0, 100, 0), 30).Shape(), BRepPrimAPI_MakeTorus(gp_Ax2(gp_Pnt(300, 0, 0), gp_Dir(0, 0, 1)), 60, 6).Shape()});
    const auto s = scene.spots(kTop);
    CHECK(seen(s[0]).u == doctest::Approx(100).epsilon(0.02));
    CHECK(std::abs(seen(s[0]).v) < 0.5);
    CHECK(std::hypot(seen(s[1]).u, seen(s[1]).v - 100) < 3);
    CHECK(std::abs(std::hypot(seen(s[2]).u - 300, seen(s[2]).v) - 60) < 3);
}

TEST_CASE("of equal bodies in line only the first is seen, not the others at their common outline") {
    std::vector<TopoDS_Shape> pins;
    for (int i = 0; i < 7; ++i) pins.push_back(pin(gp_Pnt(-107.66, 4.6, 80.0 + 20.32 * i), gp_Dir(1, 0, 0), 1.7, 7));
    const auto s = Scene(pins).spots(kTop);
    for (std::size_t i = 0; i < 6; ++i) CHECK(hidden(s[i]));
    CHECK_FALSE(hidden(s[6]));
}

TEST_CASE("a body of which only a narrow face looks out is seen there") {
    // A long tray under a board as wide as itself, with a strip along one end that reaches out by half a millimetre.
    const TopoDS_Shape strip = BRepAlgoAPI_Fuse(box(0, 0, 0, 500, 300, 10), box(500, 120, 0, 0.5, 20, 5)).Shape();
    const auto s = Scene({box(0, 0, 20, 500, 300, 10), strip}).spots(kTop);
    CHECK(seen(s[1]).u == doctest::Approx(500.25).epsilon(0.001));
}

TEST_CASE("one body at several places, one that was not built, a mesh and one asked for twice") {
    const Scene scene({box(0, 0, 0, 100, 60, 10), TopoDS_Shape()});
    auto c = scene.request(kTop);
    c.bodies = {"b0", "b0", "b0", "b1", "b9"};
    const auto place = [](double x, double z) {
        protocol::OccurrencePlace p;
        p.move = {x, 0, z};
        p.turn.w = 1;
        return p;
    };
    c.at = {place(0, 0), place(500, 0), place(500, -40), place(0, 0), place(0, 0)};
    c.of = {1, 2, 3, 4, 0, 1};
    const auto s = scene.spots(c);
    CHECK(seen(s[0]).u == doctest::Approx(550).epsilon(0.01));
    CHECK(hidden(s[1]));
    CHECK(notBuilt(s[2]));
    CHECK(notBuilt(s[3]));
    CHECK(seen(s[4]).u == doctest::Approx(50).epsilon(0.05));
    CHECK(seen(s[5]).u == seen(s[0]).u);
    CHECK(seen(s[5]).v == seen(s[0]).v);
    c.of.clear();
    CHECK(scene.spots(c).empty());
}

TEST_CASE("where two bodies end at the very same height neither is said to be seen there") {
    // The left half of the lower one reaches into the upper one with its top in the same plane.
    const Scene scene({box(0, 0, 0, 100, 100, 20), box(50, 0, 0, 100, 100, 20)});
    const auto s = scene.spots(kTop);
    CHECK(seen(s[0]).u < 50);
    CHECK(seen(s[1]).u > 100);
}

TEST_CASE("every spot is where the kernel meets the body first, and hidden means that hardly anything is seen") {
    std::mt19937 random(20261227);
    const auto roll = [&](double low, double high) { return low + (high - low) * static_cast<double>(random()) / 4294967296.0; };
    std::size_t checked = 0, covered = 0;
    for (int round = 0; round < 12; ++round) {
        std::vector<TopoDS_Shape> shapes;
        for (int i = 0; i < 14; ++i) {
            const gp_Pnt at(roll(0, 160), roll(0, 160), roll(0, 160));
            const gp_Dir way(roll(-1, 1), roll(-1, 1), roll(0.1, 1));
            TopoDS_Shape s = i % 3 == 0   ? pin(at, way, roll(4, 25), roll(30, 120))
                             : i % 3 == 1 ? BRepPrimAPI_MakeBox(gp_Ax2(at, way), roll(20, 120), roll(20, 90), roll(3, 15)).Shape()
                                          : box(at.X(), at.Y(), at.Z(), roll(20, 120), roll(20, 90), roll(3, 15));
            shapes.push_back(s);
        }
        const Scene scene(shapes);
        for (const Look& look : {kTop, kFront, kPictorial}) {
            const auto s = scene.spots(look);
            for (std::size_t i = 0; i < s.size(); ++i) {
                CAPTURE(round);
                CAPTURE(i);
                if (!hidden(s[i])) {
                    CHECK(scene.firstAt(look, seen(s[i]).u, seen(s[i]).v) == i);
                    ++checked;
                    continue;
                }
                ++covered;
                // Places all over the picture, tried apart from the engine.
                int found = 0;
                for (int k = 0; k < 1500; ++k)
                    if (scene.firstAt(look, roll(-150, 400), roll(-250, 400)) == i) ++found;
                CHECK(found == 0);
            }
        }
    }
    MESSAGE(checked << " seen, " << covered << " hidden");
    CHECK(checked > 300);
}

TEST_CASE("freeform bodies are seen where the kernel meets them first") {
    // A pillow through five rounded sections, its faces with many spans, and a wavy board: a free curve pulled straight, looked at from the side too.
    BRepOffsetAPI_ThruSections pillow(true);
    for (int i = 0; i < 5; ++i) {
        NCollection_HArray1<gp_Pnt> ring(1, 8);
        for (int k = 0; k < 8; ++k) {
            const double a = k * 0.25 * std::numbers::pi, r = (60 + 25 * std::sin(i * 0.8)) * (k % 2 ? 1.15 : 1.0);
            ring.SetValue(k + 1, gp_Pnt(r * std::cos(a), 0.7 * r * std::sin(a), 22.0 * i));
        }
        GeomAPI_Interpolate through(new NCollection_HArray1<gp_Pnt>(ring), true, 1e-6);
        through.Perform();
        REQUIRE(through.IsDone());
        pillow.AddWire(BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(through.Curve()).Edge()).Wire());
    }
    pillow.Build();
    REQUIRE(pillow.IsDone());
    const occ::handle<NCollection_HArray1<gp_Pnt>> wave = new NCollection_HArray1<gp_Pnt>(1, 9);
    for (int k = 0; k < 9; ++k) wave->SetValue(k + 1, gp_Pnt(25.0 * k, k % 2 ? 30.0 : 0.0, 0));
    GeomAPI_Interpolate along(wave, false, 1e-6);
    along.Perform();
    REQUIRE(along.IsDone());
    BRepBuilderAPI_MakeWire border(BRepBuilderAPI_MakeEdge(along.Curve()).Edge());
    border.Add(BRepBuilderAPI_MakeEdge(gp_Pnt(200, 0, 0), gp_Pnt(200, -20, 0)).Edge());
    border.Add(BRepBuilderAPI_MakeEdge(gp_Pnt(200, -20, 0), gp_Pnt(0, -20, 0)).Edge());
    border.Add(BRepBuilderAPI_MakeEdge(gp_Pnt(0, -20, 0), gp_Pnt(0, 0, 0)).Edge());
    const TopoDS_Shape board = BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(border.Wire()).Face(), gp_Vec(0, 0, 70)).Shape();

    std::mt19937 random(5);
    const auto roll = [&](double low, double high) { return low + (high - low) * static_cast<double>(random()) / 4294967296.0; };
    std::size_t checked = 0;
    for (int round = 0; round < 6; ++round) {
        std::vector<TopoDS_Shape> shapes;
        for (int i = 0; i < 8; ++i) {
            gp_Trsf turn, move;
            turn.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(roll(-1, 1), roll(-1, 1), roll(0.1, 1))), round == 0 ? 0.0 : roll(0, 6));
            move.SetTranslation(gp_Vec(roll(0, 200), roll(0, 200), roll(0, 200)));
            shapes.push_back((i % 2 ? board : pillow.Shape()).Moved(TopLoc_Location(move * turn)));
        }
        const Scene scene(shapes);
        for (const Look& look : {kTop, kFront, kPictorial}) {
            const auto s = scene.spots(look);
            for (std::size_t i = 0; i < s.size(); ++i) {
                CAPTURE(round);
                CAPTURE(i);
                if (!hidden(s[i])) {
                    CHECK(scene.firstAt(look, seen(s[i]).u, seen(s[i]).v) == i);
                    ++checked;
                    continue;
                }
                int found = 0;
                for (int k = 0; k < 300; ++k)
                    if (scene.firstAt(look, roll(-200, 500), roll(-300, 500)) == i) ++found;
                CHECK(found == 0);
            }
        }
    }
    CHECK(checked > 80);
}

TEST_CASE("drawing.spots gives the same answer every time and stops when it is cancelled") {
    std::vector<TopoDS_Shape> many;
    for (int i = 0; i < 40; ++i) many.push_back(pin(gp_Pnt(7.0 * i, 3.0 * i, 2.0 * i), gp_Dir(1, 0.1 * i, 0.3), 6, 90));
    const Scene scene(many);
    const auto a = scene.spots(kPictorial), b = scene.spots(kPictorial);
    for (std::size_t i = 0; i < a.size(); ++i) {
        REQUIRE(a[i].index() == b[i].index());
        if (hidden(a[i])) continue;
        CHECK(seen(a[i]).u == seen(b[i]).u);
        CHECK(seen(a[i]).v == seen(b[i]).v);
    }
    for (const int after : {0, 20, 41}) {
        int asked = 0;
        std::string code;
        try {
            scene.spots(scene.request(kPictorial), [&] { return asked++ >= after; });
        } catch (const EngineError& e) {
            code = e.code();
        }
        CHECK(code == "cancelled");
    }
}

TEST_CASE("drawing.spots through the engine") {
    Client client;
    REQUIRE(client.sync(boxDocument()).header["type"] == "modelResult");
    const Reply r = client.call(Json{{"type", "drawing.spots"},
                                     {"bodies", Json::array({"b1", "b9"})},
                                     {"towards", {{"x", 0}, {"y", 0}, {"z", 2}}},
                                     {"up", {{"x", 0}, {"y", 3}, {"z", 1}}},
                                     {"of", Json::array({1, 0})}});
    REQUIRE(r.header["type"] == "drawingSpotsResult");
    CHECK(r.header["spots"][0]["state"] == "notBuilt");
    CHECK(r.header["spots"][1]["state"] == "seen");
    CHECK(r.header["spots"][1]["u"].get<double>() == doctest::Approx(30).epsilon(0.05));
    CHECK(r.header["spots"][1]["v"].get<double>() == doctest::Approx(20).epsilon(0.05));
}
