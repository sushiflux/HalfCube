// drawing.thickness: pockets, holes, undercuts and steps from the other side, each length checked apart from the engine by cutting the line with the whole body; and
// that a place at a border, a line along a wall and a view at an angle are answered as such and never with a face beside the line.
#include "drawing/commands.hpp"
#include "mesh/mesh_data.hpp"
#include "model/shape_tools.hpp"
#include "timeline_support.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Common.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRep_Tool.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Vertex.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>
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

using Result = protocol::DrawingThickness;

TopoDS_Shape box(double x, double y, double z, double dx, double dy, double dz) { return BRepPrimAPI_MakeBox(gp_Pnt(x, y, z), dx, dy, dz).Shape(); }
TopoDS_Shape pin(const gp_Pnt& at, const gp_Dir& way, double radius, double length) { return BRepPrimAPI_MakeCylinder(gp_Ax2(at, way), radius, length).Shape(); }
TopoDS_Shape cut(const TopoDS_Shape& a, const TopoDS_Shape& b) { return BRepAlgoAPI_Cut(a, b).Shape(); }

const gp_Dir kUp(0, 0, 1);

// A body whose faces are called F1, F2, ... in the order the kernel lists them.
class Part {
public:
    explicit Part(TopoDS_Shape s) {
        body_.shape = std::move(s);
        model::detail::ShapeMap faces;
        TopExp::MapShapes(body_.shape, TopAbs_FACE, faces);
        for (int i = 1; i <= faces.Extent(); ++i) {
            model::Named n;
            n.name = "F" + std::to_string(i);
            n.shape = faces(i);
            body_.faces.push_back(n);
        }
    }

    const TopoDS_Shape& shape() const { return body_.shape; }
    std::vector<model::Named>& names() { return body_.faces; }

    // The flat face that looks along `normal` and is the farthest that way.
    std::string farthest(const gp_Dir& normal) const {
        std::string best;
        double most = -std::numeric_limits<double>::infinity();
        for (const model::Named& n : body_.faces) {
            const BRepAdaptor_Surface s(TopoDS::Face(n.shape), false);
            if (s.GetType() != GeomAbs_Plane || model::detail::outwardNormal(TopoDS::Face(n.shape), s.Plane()).Dot(normal) < 0.999999) continue;
            if (const double at = s.Plane().Location().XYZ().Dot(normal.XYZ()); at > most) most = at, best = n.name;
        }
        return best;
    }

    // Asked in the view from above, or in that of another direction.
    Result at(const std::string& face, double u, double v, const gp_Dir& towards = kUp, const gp_Dir& up = gp_Dir(0, 1, 0), const std::optional<protocol::OccurrencePlace>& place = {}, CancelCheck cancelled = {}) const {
        const model::MeshedBody display;
        std::map<std::string, inspect::BuiltBody> built;
        built["b1"] = {"b1", &body_, &display};
        const inspect::InspectContext context("drawing.thickness", built, 7, {}, std::move(cancelled));
        protocol::DrawingThicknessCommand c;
        c.bodies = {"b9", "b1"};
        if (place) c.at = std::vector<protocol::OccurrencePlace>{*place, *place};
        c.entry = 1;
        c.face = face;
        c.towards = {towards.X(), towards.Y(), towards.Z()};
        c.up = {up.X(), up.Y(), up.Z()};
        c.u = u;
        c.v = v;
        const auto r = drawing::thickness(c, context).message;
        CHECK(r.revision == 7);
        return r.thickness;
    }
    Result top(double u, double v) const { return at(farthest(kUp), u, v); }

    // The length of the first piece of a line that lies in the body, by the kernel's own cut of an edge with a solid.
    double inside(const gp_Pnt& from, const gp_Dir& way) const {
        const TopoDS_Edge line = BRepBuilderAPI_MakeEdge(from, from.Translated(5000.0 * gp_Vec(way))).Edge();
        const TopoDS_Shape in = BRepAlgoAPI_Common(line, body_.shape).Shape();
        double first = 1e9, length = -1.0;
        for (TopExp_Explorer e(in, TopAbs_EDGE); e.More(); e.Next()) {
            TopoDS_Vertex a, b;
            TopExp::Vertices(TopoDS::Edge(e.Current()), a, b);
            const double p = from.Distance(BRep_Tool::Pnt(a)), q = from.Distance(BRep_Tool::Pnt(b));
            if (std::min(p, q) < first) first = std::min(p, q), length = std::abs(q - p);
        }
        CHECK(first < 1e-6);
        return length;
    }

private:
    model::BodyShape body_;
};

const protocol::DrawingThicknessFound& ok(const Result& r) {
    if (const auto* why = std::get_if<protocol::DrawingThicknessUnclear>(&r)) INFO(why->reason);
    REQUIRE(std::holds_alternative<protocol::DrawingThicknessFound>(r));
    return std::get<protocol::DrawingThicknessFound>(r);
}
std::string why(const Result& r) {
    if (const auto* u = std::get_if<protocol::DrawingThicknessUnclear>(&r)) return u->reason;
    if (const auto* g = std::get_if<protocol::DrawingAnchorGone>(&r)) return g->state;
    return std::holds_alternative<protocol::DrawingAnchorSplit>(r) ? "split" : "ok";
}

// The thickness is this, and the other side is flat and parallel.
bool is(const Result& r, double distance) { return ok(r).parallel && ok(r).flat && std::abs(ok(r).distance - distance) < 1e-9; }

} // namespace

TEST_CASE("the thickness over a pocket, a step and beside them") {
    // 19 thick, a pocket 7 deep and a rebate 5 deep from below.
    const Part board(cut(cut(box(0, 0, 0, 400, 300, 19), box(100, 100, 0, 80, 60, 7)), box(350, 0, 0, 50, 300, 5)));
    CHECK(is(board.top(20, 20), 19));
    CHECK(is(board.top(140, 130), 12));
    CHECK(is(board.top(370, 200), 14));
    CHECK(ok(board.top(140, 130)).face != ok(board.top(370, 200)).face);
    // The floor itself, asked from below, goes to the top.
    CHECK(ok(board.at(ok(board.top(140, 130)).face, -140, 130, gp_Dir(0, 0, -1))).face == board.farthest(kUp));
    CHECK(is(board.at(ok(board.top(140, 130)).face, -140, 130, gp_Dir(0, 0, -1)), 12));
    // The same face, seen from the back through the body.
    CHECK(is(board.at(ok(board.top(140, 130)).face, 140, 130), 12));
}

TEST_CASE("floors at the same depth are told apart by the place") {
    const Part board(cut(cut(cut(box(0, 0, 0, 400, 300, 19), box(50, 50, 0, 60, 60, 7)), box(200, 50, 0, 60, 60, 7)), pin(gp_Pnt(320, 200, 0), kUp, 17.5, 7)));
    const auto a = ok(board.top(80, 80)), b = ok(board.top(230, 80)), c = ok(board.top(325, 205));
    for (const auto& r : {a, b, c}) CHECK(r.distance == doctest::Approx(12).epsilon(1e-12));
    CHECK(a.face != b.face);
    CHECK(b.face != c.face);
    CHECK(is(board.top(150, 80), 19));
}

TEST_CASE("blind holes, straight, stepped and slanted") {
    const TopoDS_Shape plate = box(0, 0, 0, 400, 300, 19);
    const Part hinge(cut(plate, pin(gp_Pnt(100, 100, 0), kUp, 17.5, 13)));
    CHECK(is(hinge.top(100, 100), 6));
    CHECK(is(hinge.top(117.4, 100), 6));
    CHECK(is(hinge.top(117.6, 100), 19));

    const Part stepped(cut(cut(plate, pin(gp_Pnt(200, 150, 0), kUp, 10, 6)), pin(gp_Pnt(200, 150, 0), kUp, 4, 12)));
    CHECK(is(stepped.top(200, 150), 7));
    CHECK(is(stepped.top(207, 150), 13));
    CHECK(is(stepped.top(212, 150), 19));

    // From below at 30 degrees: over the mouth, and beside it where only the hole itself lies below the place.
    const gp_Dir lean(std::sin(std::numbers::pi / 6), 0, std::cos(std::numbers::pi / 6));
    const Part slanted(cut(plate, pin(gp_Pnt(200, 150, 0).Translated(-10.0 * gp_Vec(lean)), lean, 4, 25)));
    CHECK(is(slanted.top(180, 150), 19));
    // Beside the mouth the wall of the hole, and farther on its flat end, which is not parallel to the top.
    const auto wall = ok(slanted.top(205, 153.5)), end = ok(slanted.top(207, 150));
    CHECK_FALSE(wall.flat);
    CHECK(end.flat);
    for (const auto& [r, at] : {std::pair{wall, gp_Pnt(205, 153.5, 19)}, std::pair{end, gp_Pnt(207, 150, 19)}}) {
        CHECK_FALSE(r.parallel);
        CHECK(r.distance < 10);
        CHECK(r.distance == doctest::Approx(slanted.inside(at, kUp.Reversed())).epsilon(1e-9));
    }
}

TEST_CASE("over the tip of a pointed hole there is a border, right beside it the wall") {
    const Part board(cut(box(0, 0, 0, 100, 100, 19), BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(50, 40, 0), kUp), 8, 0, 10).Shape()));
    CHECK(why(board.top(50, 40)) == "border");
    CHECK(why(board.top(50.00005, 40)) == "border");
    const auto beside = ok(board.top(50.8, 40));
    CHECK(beside.distance == doctest::Approx(10).epsilon(1e-9));
    CHECK_FALSE(beside.flat);
}

TEST_CASE("an undercut slot in a round part") {
    // A slot from below, 8 wide and 5 deep, that is 18 wide between 5 and 10: beside its mouth the material ends at the undercut, not at the back.
    const TopoDS_Shape slot = BRepAlgoAPI_Fuse(box(-200, -4, 0, 400, 8, 6), box(-200, -9, 5, 400, 18, 5)).Shape();
    const Part disc(cut(pin(gp_Pnt(0, 0, 0), kUp, 100, 19), slot));
    CHECK(is(disc.top(20, 0), 9));
    CHECK(is(disc.top(20, 7), 9));
    CHECK(is(disc.top(20, -7), 9));
    CHECK(is(disc.top(20, 30), 19));
    // From below beside the mouth it is the lip.
    CHECK(is(disc.at(ok(disc.top(20, 30)).face, -20, 7, gp_Dir(0, 0, -1)), 5));
}

TEST_CASE("a place at a border is said to be one, however near and on whichever side") {
    const Part board(cut(cut(box(0, 0, 0, 400, 300, 19), box(100, 100, 0, 80, 60, 7)), pin(gp_Pnt(300, 150, 0), kUp, 20, 7)));
    CHECK(why(board.top(0, 150)) == "border");         // of the face itself
    CHECK(why(board.top(-0.00005, 150)) == "border");
    CHECK(why(board.top(-0.01, 150)) == "beside");
    CHECK(why(board.top(100, 130)) == "border");       // along the wall of the pocket
    CHECK(why(board.top(100.00005, 130)) == "border");
    CHECK(why(board.top(180, 160)) == "border");       // along its corner
    CHECK(why(board.top(320, 150)) == "border");       // along the wall of the hole, at its seam and elsewhere
    CHECK(why(board.top(300 + 20 * std::cos(1.0), 150 + 20 * std::sin(1.0))) == "border");
    CHECK(is(board.top(100.001, 130), 12));
    CHECK(is(board.top(99.999, 130), 19));
    // In a hole of the face there is no face.
    const Part through(cut(box(0, 0, 0, 100, 100, 10), pin(gp_Pnt(50, 50, -1), kUp, 8, 20)));
    CHECK(why(through.top(50, 50)) == "beside");
}

TEST_CASE("a line that only touches a round wall inside the material") {
    // A hole across the board, under the place asked about.
    const Part board(cut(box(0, 0, 0, 200, 100, 30), pin(gp_Pnt(100, -1, 15), gp_Dir(0, 1, 0), 6, 102)));
    CHECK(why(board.top(106, 50)) == "grazes");
    CHECK(why(board.top(106.00005, 50)) == "grazes");
    CHECK(why(board.top(105.99995, 50)) == "grazes");
    CHECK(is(board.top(106.001, 50), 30));
    const auto over = ok(board.top(100, 50));
    CHECK(over.distance == doctest::Approx(9).epsilon(1e-12));
    CHECK_FALSE(over.flat);
    CHECK_FALSE(over.parallel);
    CHECK_FALSE(ok(board.top(105, 50)).parallel);
}

TEST_CASE("flat but not parallel, round, and seen at an angle") {
    gp_Trsf tilt;
    tilt.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0)), -0.1);
    const Part wedge(cut(box(0, 0, 0, 200, 100, 40), BRepBuilderAPI_Transform(box(-100, -10, -100, 500, 200, 100), tilt, true).Shape()));
    const auto r = ok(wedge.top(100, 50));
    CHECK(r.flat);
    CHECK_FALSE(r.parallel);
    CHECK(r.distance == doctest::Approx(40 - 100 * std::tan(0.1)).epsilon(1e-9));
    CHECK(why(wedge.at(wedge.farthest(kUp), 0, 0, gp_Dir(1, -1, 1))) == "notFlat");
    CHECK(why(wedge.at(wedge.farthest(kUp), 100, 20, gp_Dir(0, -1, 0), kUp)) == "notFlat");
    const Part rod(pin(gp_Pnt(0, 0, 0), kUp, 10, 50));
    for (const model::Named& n : Part(rod).names())
        if (BRepAdaptor_Surface(TopoDS::Face(n.shape)).GetType() == GeomAbs_Cylinder) CHECK(why(rod.at(n.name, 0, 0)) == "notFlat");
}

TEST_CASE("names: gone, in pieces, and another side that no name means alone") {
    Part board(cut(box(0, 0, 0, 400, 300, 19), box(100, 100, 0, 80, 60, 7)));
    const std::string top = board.farthest(kUp), back = ok(board.top(20, 20)).face, floor = ok(board.top(140, 130)).face;
    CHECK(why(board.at("nothing", 20, 20)) == "lost");
    for (model::Named& n : board.names())
        if (n.name == back) n.name = "S#1";
        else if (n.name == floor) n.name = "S#2";
    CHECK(why(board.at("S", 20, 20)) == "split");
    CHECK(ok(board.at(top, 20, 20)).face == "S#1");
    for (model::Named& n : board.names())
        if (n.name == "S#2") n.name = "S#1";
    CHECK((why(board.at(top, 20, 20)) == "notUnique") != (why(board.at(top, 140, 130)) == "notUnique"));

    Part mesh{TopoDS_Shape()};
    CHECK(why(mesh.at("F1", 0, 0)) == "lost");
}

TEST_CASE("every length is that of the line in the body, also mirrored, turned and at a place") {
    std::mt19937 random(11);
    const auto roll = [&](double low, double high) { return low + (high - low) * static_cast<double>(random()) / 4294967296.0; };
    int answered = 0, unsure = 0, level = 0;
    for (int round = 0; round < 40; ++round) {
        // A board with an outline that is square, slanted or round, and cuts of every kind from below.
        TopoDS_Shape s = round % 3 == 0 ? pin(gp_Pnt(0, 0, 0), kUp, 110, 22) : box(-120, -90, 0, 240, 180, 22);
        if (round % 3 == 1) {
            gp_Trsf turn;
            turn.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), kUp), 0.4);
            s = BRepAlgoAPI_Common(s, BRepBuilderAPI_Transform(box(-100, -100, -5, 200, 200, 50), turn, true).Shape()).Shape();
        }
        std::vector<gp_Pnt> slanted;
        for (int i = 0; i < 6; ++i) {
            const gp_Pnt at(roll(-80, 80), roll(-70, 70), 0);
            const double depth = i % 2 ? 8.0 : roll(3, 17);
            const gp_Dir lean(roll(-0.6, 0.6), roll(-0.6, 0.6), 1);
            switch (i % 4) {
            case 0: s = cut(s, box(at.X(), at.Y(), -1, roll(10, 60), roll(10, 60), depth + 1)); break;
            case 1: s = cut(s, pin(gp_Pnt(at.X(), at.Y(), -1), kUp, roll(3, 18), depth + 1)); break;
            case 2: slanted.push_back(at.Translated(8.0 * gp_Vec(lean))); s = cut(s, pin(at.Translated(-8.0 * gp_Vec(lean)), lean, roll(2, 6), 8 + depth)); break;
            default: s = cut(cut(s, box(-200, at.Y(), -1, 400, 8, 7)), box(-200, at.Y() - 5, 5, 400, 18, 4)); break;
            }
        }
        gp_Trsf mirror, turn;
        mirror.SetMirror(gp_Ax2(gp_Pnt(3, 0, 0), gp_Dir(1, 0, 0)));
        turn.SetRotation(gp_Ax1(gp_Pnt(5, 1, 2), gp_Dir(roll(-1, 1), roll(-1, 1), roll(0.1, 1))), roll(0, 6));
        const gp_Trsf all = round % 2 ? turn * mirror : turn;
        const Part part(BRepBuilderAPI_Transform(s, all, true).Shape());
        const gp_Dir eye = kUp.Transformed(all), up = gp_Dir(0, 1, 0).Transformed(all), right = up.Crossed(eye);
        const std::string top = part.farthest(eye);
        // At a place the view moves with the body, and the answer stays.
        protocol::OccurrencePlace place;
        gp_Trsf quarter;
        quarter.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0)), 0.5 * std::numbers::pi);
        quarter.SetTranslationPart(gp_Vec(40, -30, 500));
const double half = std::sqrt(0.5);
        protocol::read(Json{{"move", {{"x", 40}, {"y", -30}, {"z", 500}}}, {"turn", {{"x", half}, {"y", 0}, {"z", 0}, {"w", half}}}}, place, "test", "at");
        for (int k = 0; k < 25; ++k) {
            // Every third place beside the mouth of a slanted hole.
            const gp_Pnt near = slanted[static_cast<std::size_t>(k) % slanted.size()];
            const gp_Pnt p = (k % 3 ? gp_Pnt(roll(-100, 100), roll(-80, 80), 22) : gp_Pnt(near.X() + roll(-6, 6), near.Y() + roll(-6, 6), 22)).Transformed(all);
            const Result r = part.at(top, p.XYZ() * right.XYZ(), p.XYZ() * up.XYZ(), eye, up);
            const gp_Pnt moved = p.Transformed(quarter);
            const gp_Dir eye2 = eye.Transformed(quarter), up2 = up.Transformed(quarter);
            const Result again = part.at(top, moved.XYZ() * up2.Crossed(eye2).XYZ(), moved.XYZ() * up2.XYZ(), eye2, up2, place);
            CHECK(why(again) == why(r));
            if (why(r) == "beside") continue;
            if (why(r) != "ok") {
                ++unsure;
                continue;
            }
            ++answered;
            CAPTURE(round);
            CAPTURE(k);
            CHECK(ok(r).distance == doctest::Approx(part.inside(p, eye.Reversed())).epsilon(1e-7));
            CHECK(ok(again).face == ok(r).face);
            CHECK(ok(again).distance == doctest::Approx(ok(r).distance).epsilon(1e-9));
            if (ok(r).parallel) ++level;
        }
    }
    MESSAGE(answered << " answered, " << level << " of them parallel, " << unsure << " unsure");
    CHECK(answered > 700);
    CHECK(unsure < 5);
}

TEST_CASE("drawing.thickness stops when it is cancelled") {
    const Part board(cut(box(0, 0, 0, 400, 300, 19), box(100, 100, 0, 80, 60, 7)));
    for (const int after : {0, 3, 9}) {
        int asked = 0;
        std::string code;
        try {
            board.at(board.farthest(kUp), 140, 130, kUp, gp_Dir(0, 1, 0), {}, [&] { return asked++ >= after; });
        } catch (const EngineError& e) {
            code = e.code();
        }
        CHECK(code == "cancelled");
    }
}

TEST_CASE("drawing.thickness through the engine, and what it refuses") {
    Client client;
    const Json document = boxDocument();
    REQUIRE(client.sync(document).header["type"] == "modelResult");
    const auto ask = [&](const Json& bodies, int entry, const Json& up) {
        return client.call(Json{{"type", "drawing.thickness"}, {"bodies", bodies}, {"entry", entry}, {"face", "nothing"}, {"towards", {{"x", 0}, {"y", 0}, {"z", 1}}}, {"up", up}, {"u", 0}, {"v", 0}}).header;
    };
    const Json up{{"x", 0}, {"y", 1}, {"z", 0}}, along{{"x", 0}, {"y", 0}, {"z", 1}}, bodies = Json::array({"b1", "b9"});
    const Json r = ask(bodies, 0, up);
    REQUIRE(r["type"] == "drawingThicknessResult");
    CHECK(r["thickness"]["state"] == "lost");
    CHECK(ask(bodies, 1, up)["thickness"]["state"] == "notBuilt");
    CHECK(ask(bodies, 2, up)["code"] == "bad_message");
    CHECK(ask(Json::array(), 0, up)["code"] == "bad_message");
    CHECK(ask(Json::array({"b1", "b1"}), 0, up)["code"] == "bad_message");
    CHECK(ask(bodies, 0, along)["code"] == "bad_message");
}
