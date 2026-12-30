// drawing.parts: what counts as the same part, above all what does not (a hole a tenth of a millimetre aside, a slightly larger rounding, a mirrored body, a face that
// differs only between its borders), and the true size of a part however it lies.
#include "drawing/commands.hpp"
#include "drawing/parts_equal.hpp"
#include "drawing/parts_size.hpp"
#include "mesh/mesh_data.hpp"
#include "model/shape_tools.hpp"
#include "timeline_support.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepBuilderAPI_MakeSolid.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepBuilderAPI_Sewing.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepLib.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <GeomAPI_PointsToBSpline.hxx>
#include <Geom_BSplineSurface.hxx>
#include <NCollection_Array1.hxx>
#include <NCollection_Array2.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Elips.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <map>
#include <memory>
#include <numbers>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

// ------------------------------------------------------------------------------------------------ bodies

gp_Trsf anyPlace() {
    gp_Trsf turn, move;
    turn.SetRotation(gp_Ax1(gp_Pnt(12, -7, 30), gp_Dir(1, 2, -0.7)), 1.234);
    move.SetTranslation(gp_Vec(812.3, -455.7, 1290.1));
    return move * turn;
}

// A copy with a geometry of its own, as a step of the timeline makes it, so nothing is equal because it is the very same shape.
TopoDS_Shape placed(const TopoDS_Shape& s, const gp_Trsf& t = anyPlace()) { return BRepBuilderAPI_Transform(s, t, true).Shape(); }

TopoDS_Shape mirrored(const TopoDS_Shape& s) {
    gp_Trsf t;
    t.SetMirror(gp_Ax2(gp_Pnt(3, 4, 5), gp_Dir(1, 0, 0)));
    return BRepBuilderAPI_Transform(s, t, true).Shape();
}

TopoDS_Shape box(double x, double y, double z) { return BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), x, y, z).Shape(); }

TopoDS_Shape pin(double x, double y, double z, double radius, double length, const gp_Dir& way = gp_Dir(0, 0, 1)) {
    return BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(x, y, z), way), radius, length).Shape();
}

TopoDS_Shape cut(const TopoDS_Shape& a, const TopoDS_Shape& b) { return BRepAlgoAPI_Cut(a, b).Shape(); }
TopoDS_Shape fused(const TopoDS_Shape& a, const TopoDS_Shape& b) { return BRepAlgoAPI_Fuse(a, b).Shape(); }

// Rounds the edge between two corners of a shape.
TopoDS_Shape rounded(const TopoDS_Shape& s, const gp_Pnt& a, const gp_Pnt& b, double radius) {
    BRepFilletAPI_MakeFillet fillet(s);
    model::detail::ShapeMap edges;
    TopExp::MapShapes(s, TopAbs_EDGE, edges);
    for (const TopoDS_Shape& e : edges) {
        TopoDS_Vertex p, q;
        TopExp::Vertices(TopoDS::Edge(e), p, q);
        const gp_Pnt c = BRep_Tool::Pnt(p), d = BRep_Tool::Pnt(q);
        if ((c.Distance(a) < 1e-6 && d.Distance(b) < 1e-6) || (c.Distance(b) < 1e-6 && d.Distance(a) < 1e-6)) fillet.Add(radius, TopoDS::Edge(e));
    }
    return fillet.Shape();
}

struct Plate {
    double holeX = 60, holeY = 45, hole = 4, rounding = 12;
    bool fromBelow = false;
};
// A side of a cupboard: a hole, a blind hole and one rounded corner, so no turn and no mirror brings it onto itself.
TopoDS_Shape plate(const Plate& p = {}) {
    TopoDS_Shape s = rounded(box(600, 300, 19), gp_Pnt(600, 300, 0), gp_Pnt(600, 300, 19), p.rounding);
    s = cut(s, p.fromBelow ? pin(p.holeX, p.holeY, 20, p.hole, 21, gp_Dir(0, 0, -1)) : pin(p.holeX, p.holeY, -1, p.hole, 21));
    return cut(s, pin(500, 80, 7, 7.5, 20));
}

bool same(const TopoDS_Shape& a, const TopoDS_Shape& b, const drawing::EqualLimits& limits = {}) {
    const drawing::PartForm fa = drawing::partFormOf(a, {}, limits), fb = drawing::partFormOf(b, {}, limits);
    const auto there = drawing::ontoEqual(fa, fb, {}, limits);
    CHECK(drawing::ontoEqual(fb, fa, {}, limits).has_value() == there.has_value());
    if (there) {
        CHECK_FALSE(there->IsNegative());
        if (fa.comparable) CHECK(fa.middle.Transformed(*there).Distance(fb.middle) < 2e-4);
    }
    return there.has_value();
}

// A closed body between a flat bottom and a surface through 7 x 7 control points over it, some of which are lifted.
TopoDS_Shape cushion(const std::map<std::pair<int, int>, double>& lifted = {}) {
    NCollection_Array2<gp_Pnt> poles(1, 7, 1, 7);
    for (int i = 1; i <= 7; ++i)
        for (int k = 1; k <= 7; ++k) {
            const auto more = lifted.find({i, k});
            poles(i, k) = gp_Pnt(20.0 * (i - 1), 15.0 * (k - 1), 40.0 + 3.0 * std::sin(1.7 * i) * std::cos(2.3 * k + 0.4 * i) + (more == lifted.end() ? 0.0 : more->second));
        }
    NCollection_Array1<double> knots(1, 5);
    NCollection_Array1<int> many(1, 5);
    for (int i = 1; i <= 5; ++i) knots(i) = i - 1, many(i) = i == 1 || i == 5 ? 4 : 1;
    const occ::handle<Geom_BSplineSurface> top = new Geom_BSplineSurface(poles, knots, knots, many, many, 3, 3);
    BRepPrimAPI_MakePrism prism(BRepBuilderAPI_MakeFace(top, 1e-7).Face(), gp_Vec(0, 0, -30));
    return prism.Shape();
}

// The three points on every edge a comparison without the faces would look at.
std::vector<gp_Pnt> edgePoints(const TopoDS_Shape& s) {
    std::vector<gp_Pnt> out;
    for (const auto& e : drawing::partFormOf(s).edges)
        for (const double t : {0.0, 0.5, 1.0}) out.push_back(e.curve.Value(e.curve.FirstParameter() + t * (e.curve.LastParameter() - e.curve.FirstParameter())));
    return out;
}

// ------------------------------------------------------------------------------------------------ sizes

std::string sizeText(const TopoDS_Shape& s) {
    const auto size = drawing::sizeOf(drawing::partFormOf(s));
    if (!size) return "none";
    const auto number = [](double v) {
        const double r = std::round(v * 1000.0) / 1000.0;
        std::string t = std::to_string(r);
        t.erase(t.find_last_not_of('0') + 1);
        if (t.back() == '.') t.pop_back();
        return t;
    };
    if (const auto* b = std::get_if<protocol::DrawingBoardSize>(&*size)) return number(b->length) + " x " + number(b->width) + " x " + number(b->thickness);
    const auto& r = std::get<protocol::DrawingRoundSize>(*size);
    return "round " + number(r.diameter) + " x " + number(r.length);
}

TopoDS_Shape prism(const std::vector<std::array<double, 2>>& outline, double height) {
    BRepBuilderAPI_MakePolygon wire;
    for (const auto& [x, y] : outline) wire.Add(gp_Pnt(x, y, 0));
    wire.Close();
    return BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(wire.Wire()).Face(), gp_Vec(0, 0, height)).Shape();
}

// ------------------------------------------------------------------------------------------------ the command

// Kernel shapes as the bodies of a model, "a", "b", ... in the order given; a null shape is a mesh body.
class Bodies {
public:
    explicit Bodies(const std::vector<TopoDS_Shape>& shapes) {
        for (const TopoDS_Shape& s : shapes) {
            auto& [id, shape, display] = *bodies_.emplace_back(std::make_unique<Body>());
            id = std::string(1, static_cast<char>('a' + bodies_.size() - 1));
            if (s.IsNull()) shape.mesh = std::make_shared<mesh::TriangleMesh>();
            shape.shape = s;
            if (!s.IsNull()) {
                model::detail::ShapeMap faces, edges;
                TopExp::MapShapes(s, TopAbs_FACE, faces);
                TopExp::MapShapes(s, TopAbs_EDGE, edges);
                for (int i = 1; i <= faces.Extent(); ++i) shape.faces.push_back({"face" + std::to_string(i), faces(i)});
                for (int i = 1; i <= edges.Extent(); ++i) shape.edges.push_back({"edge" + std::to_string(i), edges(i)});
            }
            display.info.meshKey = "key of " + id;
        }
    }

    protocol::DrawingPartsResult parts(const std::vector<std::string>& ids, CancelCheck cancelled = {}, ProgressSink progress = {}) const {
        std::map<std::string, inspect::BuiltBody> built;
        for (const auto& b : bodies_) built[b->id] = {b->id, &b->shape, &b->display};
        const inspect::InspectContext context("drawing.parts", built, 7, {}, std::move(cancelled), std::move(progress));
        protocol::DrawingPartsCommand command;
        command.bodies = ids;
        return drawing::parts(command, context).message;
    }

private:
    struct Body {
        std::string id;
        model::BodyShape shape;
        model::MeshedBody display;
    };
    std::vector<std::unique_ptr<Body>> bodies_;
};

} // namespace

TEST_CASE("a part is the same wherever it lies, and nothing that differs a little is") {
    const TopoDS_Shape one = plate();
    CHECK(same(one, one));
    CHECK(same(one, one.Moved(TopLoc_Location(anyPlace()))));
    CHECK(same(one, placed(one)));

    CHECK_FALSE(same(one, placed(plate({.holeX = 60.1}))));
    CHECK_FALSE(same(one, placed(plate({.holeY = 45.1}))));
    CHECK_FALSE(same(one, placed(plate({.holeX = 60.001}))));
    CHECK_FALSE(same(one, placed(plate({.hole = 4.05}))));
    CHECK_FALSE(same(one, placed(plate({.rounding = 12.1}))));
    CHECK_FALSE(same(one, placed(plate({.rounding = 12.001}))));
    CHECK_FALSE(same(one, placed(box(600, 300, 19))));
    // Far below what a drawing or a saw can tell, it is the same.
    CHECK(same(one, placed(plate({.holeX = 60.00001}))));
}

TEST_CASE("a mirrored part is another one, unless a turn does the same") {
    const TopoDS_Shape one = plate();
    CHECK_FALSE(same(one, mirrored(one)));
    CHECK(same(one, mirrored(mirrored(placed(one)))));
    // A plate with a hole through it, but not in the middle: turned over it is its own mirror image.
    const TopoDS_Shape turns = cut(box(200, 100, 10), pin(30, 20, -1, 5, 12));
    CHECK(same(turns, mirrored(turns)));
    // With a blind hole it is not.
    const TopoDS_Shape blind = cut(box(200, 100, 10), pin(30, 20, 4, 5, 12));
    CHECK_FALSE(same(blind, mirrored(blind)));
}

TEST_CASE("the same numbers do not make the same part") {
    // Two holes of one size at other places: volume, area and the number of faces and edges are equal.
    const auto two = [](double x, double y) { return cut(cut(box(200, 100, 10), pin(30, 20, -1, 5, 12)), pin(x, y, -1, 5, 12)); };
    const drawing::PartForm a = drawing::partFormOf(two(150, 60)), b = drawing::partFormOf(two(140, 70));
    CHECK(a.volume == doctest::Approx(b.volume).epsilon(1e-12));
    CHECK(a.area == doctest::Approx(b.area).epsilon(1e-12));
    CHECK_FALSE(drawing::ontoEqual(a, b).has_value());
    CHECK(same(two(150, 60), placed(two(150, 60))));
}

TEST_CASE("where the kernel lets a circle begin makes no difference") {
    // Drilled from the other side: the circles run the other way and begin elsewhere.
    CHECK(same(plate(), placed(plate({.fromBelow = true}))));
    const TopoDS_Shape one = cut(box(80, 50, 10), pin(25, 20, -1, 6, 12));
    for (const double angle : {0.3, 2.0, 4.4}) {
        const TopoDS_Shape drill = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(25, 20, -1), gp_Dir(0, 0, 1), gp_Dir(std::cos(angle), std::sin(angle), 0)), 6, 12).Shape();
        CHECK(same(one, placed(cut(box(80, 50, 10), drill))));
    }
}

TEST_CASE("an edge between two pieces of one round wall is an edge, however the kernel keeps it") {
    // A groove leaves the wall in two pieces that meet where the surface closes. Mirrored twice, the same body comes back with surfaces of its own for each piece.
    const TopoDS_Shape grooved = cut(pin(0, 0, 0, 20, 60), box(10, 6, 80).Moved(TopLoc_Location([] {
        gp_Trsf t;
        t.SetTranslation(gp_Vec(-25, -3, -10));
        return t;
    }())));
    gp_Trsf mirror;
    mirror.SetMirror(gp_Ax2(gp_Pnt(7, 0, 0), gp_Dir(1, 2, 3)));
    const TopoDS_Shape again = BRepBuilderAPI_Transform(BRepBuilderAPI_Transform(grooved, mirror, true).Shape(), mirror, true).Shape();
    CHECK(drawing::partFormOf(grooved).edges.size() == drawing::partFormOf(again).edges.size());
    CHECK(same(grooved, placed(again)));
}

TEST_CASE("round parts, where every turn about the axis is as good as another") {
    const TopoDS_Shape dowel = pin(0, 0, 0, 4, 35);
    CHECK(same(dowel, placed(dowel)));
    CHECK(same(dowel, placed(pin(0, 0, 35, 4, 35, gp_Dir(0, 0, -1)))));
    CHECK_FALSE(same(dowel, pin(0, 0, 0, 4, 35.1)));
    CHECK_FALSE(same(dowel, pin(0, 0, 0, 4.01, 35)));
    const TopoDS_Shape foot = BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 12, 20, 60).Shape();
    CHECK(same(foot, placed(foot)));
    CHECK_FALSE(same(foot, BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 12, 20.05, 60).Shape()));
    const TopoDS_Shape ball = BRepPrimAPI_MakeSphere(gp_Pnt(1, 2, 3), 15).Shape();
    CHECK(same(ball, placed(ball)));
    CHECK_FALSE(same(ball, BRepPrimAPI_MakeSphere(gp_Pnt(1, 2, 3), 15.01).Shape()));
    const TopoDS_Shape ring = BRepPrimAPI_MakeTorus(40, 5).Shape();
    CHECK(same(ring, placed(ring)));
    CHECK_FALSE(same(ring, BRepPrimAPI_MakeTorus(40.01, 5).Shape()));
    // A cross hole, and one that lies turned against the seam of the pin.
    const auto drilled = [&](double angle) { return cut(dowel, pin(-10 * std::cos(angle), -10 * std::sin(angle), 10, 1.5, 20, gp_Dir(std::cos(angle), std::sin(angle), 0))); };
    CHECK(same(drilled(0.7), placed(drilled(0.7))));
    CHECK_FALSE(same(drilled(0.7), dowel));
}

TEST_CASE("a freeform face is compared over its whole area, not at its borders") {
    const TopoDS_Shape one = cushion();
    CHECK(same(one, placed(one)));
    // A dent and a bump of 0.01 mm inside the face. Its borders stay as they are to the last digit, and the volume, too.
    const TopoDS_Shape dented = cushion({{{3, 3}, 0.01}, {{5, 5}, -0.01}});
    const std::vector<gp_Pnt> p = edgePoints(one), q = edgePoints(dented);
    REQUIRE(p.size() == q.size());
    for (std::size_t i = 0; i < p.size(); ++i) CHECK(p[i].Distance(q[i]) < 1e-12);
    const drawing::PartForm a = drawing::partFormOf(one), b = drawing::partFormOf(dented);
    CHECK(a.volume == doctest::Approx(b.volume).epsilon(1e-9));
    CHECK_FALSE(same(one, dented));
    CHECK_FALSE(same(one, placed(dented)));
    // As small as the smallest thing that is still told apart.
    CHECK_FALSE(same(one, cushion({{{4, 4}, 0.0005}})));
    CHECK(same(one, cushion({{{4, 4}, 0.00005}})));
    CHECK_FALSE(same(one, mirrored(one)));
    CHECK(same(one, mirrored(mirrored(placed(one)))));
}

TEST_CASE("many equal holes cost no time, and beyond a limit a part is a different one") {
    TopoDS_Compound drills;
    BRep_Builder().MakeCompound(drills);
    for (int i = 0; i < 25; ++i)
        for (int k = 0; k < 25; ++k) BRep_Builder().Add(drills, pin(20 + 20 * i, 20 + 20 * k, -1, 5, 12));
    const TopoDS_Shape sieve = cut(box(520, 520, 10), drills);
    const drawing::PartForm a = drawing::partFormOf(sieve), b = drawing::partFormOf(placed(sieve));
    REQUIRE(a.faces.size() == 631);
    const auto start = std::chrono::steady_clock::now();
    CHECK(drawing::ontoEqual(a, b).has_value());
    CHECK(std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count() < 1.0);

    // A ring of equal holes and nothing else to tell them by: turned by one hole it fits again, and each of the turns may have to be tried.
    TopoDS_Shape wheel = pin(0, 0, 0, 100, 10);
    for (int i = 0; i < 24; ++i) wheel = cut(wheel, pin(80 * std::cos(i * std::numbers::pi / 12), 80 * std::sin(i * std::numbers::pi / 12), -1, 3, 12));
    CHECK(same(wheel, placed(wheel)));
    drawing::EqualLimits none;
    none.tries = 0;
    CHECK_FALSE(same(wheel, placed(wheel), none));
    none = {};
    none.pairs = 100;
    CHECK_FALSE(same(wheel, placed(wheel), none));
    none = {};
    none.points = 30;
    CHECK_FALSE(same(cushion(), placed(cushion()), none));
    CHECK(same(wheel, placed(wheel), none));  // nothing of a free form
    none = {};
    none.faces = 5;
    CHECK_FALSE(same(wheel, placed(wheel), none));
    CHECK(same(wheel, wheel.Moved(TopLoc_Location(anyPlace())), none));  // the very same shape needs no proof
    CHECK(sizeText(wheel) == "round 200 x 10");
}

TEST_CASE("the size of a board is the one it is cut to, however it lies") {
    CHECK(sizeText(box(600, 300, 19)) == "600 x 300 x 19");
    CHECK(sizeText(box(19, 300, 600)) == "600 x 300 x 19");
    CHECK(sizeText(placed(box(600, 300, 19))) == "600 x 300 x 19");
    CHECK(sizeText(placed(plate())) == "600 x 300 x 19");
    CHECK(sizeText(box(50, 50, 698)) == "698 x 50 x 50");
    const auto shifted = [](const TopoDS_Shape& s, double x, double y, double z) {
        gp_Trsf t;
        t.SetTranslation(gp_Vec(x, y, z));
        return s.Moved(TopLoc_Location(t));
    };
    // A frame, and a board with a groove on either side that leaves no whole face.
    CHECK(sizeText(placed(cut(box(600, 400, 19), shifted(box(480, 280, 40), 60, 60, -10)))) == "600 x 400 x 19");
    CHECK(sizeText(placed(cut(cut(box(600, 400, 19), shifted(box(700, 8, 5), -50, 100, 14)), shifted(box(700, 8, 5), -50, 250, 0)))) == "600 x 400 x 19");
    // Slanted ends and edges do not turn it: a leg panel, a mitred strip, a corner piece with a right angle, a tapered leg.
    CHECK(sizeText(placed(prism({{0, 0}, {500, 0}, {400, 700}, {100, 700}}, 19))) == "700 x 500 x 19");
    CHECK(sizeText(placed(prism({{0, 0}, {600, 0}, {540, 60}, {60, 60}}, 19))) == "600 x 60 x 19");
    CHECK(sizeText(placed(prism({{0, 0}, {400, 0}, {0, 300}}, 19))) == "400 x 300 x 19");
    // A post with rounded edges, more round than flat.
    TopoDS_Shape post = box(50, 50, 698);
    for (const auto& [x, y] : {std::array{0.0, 0.0}, std::array{50.0, 0.0}, std::array{0.0, 50.0}, std::array{50.0, 50.0}}) post = rounded(post, gp_Pnt(x, y, 0), gp_Pnt(x, y, 698), 15);
    CHECK(sizeText(placed(post)) == "698 x 50 x 50");
    // One long edge of a top rounded.
    CHECK(sizeText(placed(rounded(box(300, 200, 25), gp_Pnt(0, 0, 25), gp_Pnt(300, 0, 25), 6))) == "300 x 200 x 25");
}

TEST_CASE("the size of a round part, and what has none") {
    CHECK(sizeText(placed(pin(0, 0, 0, 4, 35))) == "round 8 x 35");
    CHECK(sizeText(placed(pin(0, 0, 0, 300, 19))) == "round 600 x 19");
    CHECK(sizeText(placed(cut(pin(0, 0, 0, 20, 500), pin(0, 0, -1, 18, 502)))) == "round 40 x 500");
    CHECK(sizeText(placed(BRepPrimAPI_MakeCone(20, 12.5, 400).Shape())) == "round 40 x 400");
    CHECK(sizeText(placed(fused(pin(0, 0, 0, 4, 50), pin(0, 0, 50, 8, 5)))) == "round 16 x 55");
    CHECK(sizeText(placed(BRepPrimAPI_MakeSphere(20).Shape())) == "round 40 x 40");
    CHECK(sizeText(placed(cut(pin(0, 0, 0, 4, 35), pin(-10, 0, 10, 1.5, 20, gp_Dir(1, 0, 0))))) == "round 8 x 35");
    // An oval top has no straight edge, but its long and its short way.
    const TopoDS_Shape oval = BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(gp_Elips(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1), gp_Dir(3, 1, 0)), 400, 250)).Edge()).Wire()).Face(), gp_Vec(0, 0, 22)).Shape();
    CHECK(sizeText(placed(oval)) == "800 x 500 x 22");

    // Mostly air in its box: an angle, a tray, a square tube. No box is given for them.
    CHECK(sizeText(placed(prism({{0, 0}, {50, 0}, {50, 5}, {5, 5}, {5, 50}, {0, 50}}, 300))) == "none");
    const auto inner = [](const TopoDS_Shape& s, double x, double y, double z) {
        gp_Trsf t;
        t.SetTranslation(gp_Vec(x, y, z));
        return s.Moved(TopLoc_Location(t));
    };
    CHECK(sizeText(placed(cut(box(300, 200, 40), inner(box(294, 194, 40), 3, 3, 3)))) == "none");
    CHECK(sizeText(placed(cut(box(500, 40, 40), inner(box(520, 36, 36), -10, 2, 2)))) == "none");
    CHECK(sizeText(placed(cut(box(300, 200, 100), inner(box(294, 194, 94), 3, 3, 3)))) == "none");
    // Several pieces in one body.
    TopoDS_Compound two;
    BRep_Builder().MakeCompound(two);
    BRep_Builder().Add(two, box(100, 50, 10));
    BRep_Builder().Add(two, inner(box(100, 50, 10), 0, 80, 0));
    CHECK(sizeText(two) == "none");
}

TEST_CASE("drawing.parts names the first equal body of the request, leaves out what is no solid and gives equal parts one size") {
    const Bodies model({plate(), box(400, 100, 19), TopoDS_Shape(), placed(plate()), mirrored(plate()), placed(box(100, 19, 400)), placed(plate({.holeX = 60.1}))});
    const auto r = model.parts({"c", "z", "d", "a", "b", "e", "f", "g"});
    CHECK(r.revision == 7);
    std::string text;
    for (const auto& b : r.bodies) text += b.body + std::to_string(b.same) + " ";
    // The places are those of the request; c is a mesh and z was not built.
    CHECK(text == "d2 a2 b4 e5 f4 g7 ");
    REQUIRE(r.bodies.size() == 6);
    CHECK(r.bodies[0].meshKey == "key of d");
    for (const auto& b : r.bodies) REQUIRE(b.size.has_value());
    const auto& first = std::get<protocol::DrawingBoardSize>(*r.bodies[0].size);
    const auto& second = std::get<protocol::DrawingBoardSize>(*r.bodies[1].size);
    CHECK(first.length == second.length);  // to the last digit
    CHECK(first.width == second.width);
    CHECK(first.thickness == second.thickness);
}

TEST_CASE("drawing.parts says how far it is and stops when it is cancelled") {
    const Bodies model({plate(), placed(plate()), mirrored(plate())});
    std::vector<std::pair<std::int64_t, std::int64_t>> told;
    model.parts({"a", "b", "c"}, {}, [&](const char* phase, std::int64_t done, std::int64_t total) {
        CHECK(std::string(phase) == "bodies");
        told.emplace_back(done, total);
    });
    for (const auto& [done, total] : told) CHECK((done >= 0 && done < total && total == 3));
    std::string code;
    try {
        model.parts({"a", "b", "c"}, [] { return true; });
    } catch (const EngineError& e) {
        code = e.code();
    }
    CHECK(code == "cancelled");
}

TEST_CASE("drawing.parts through the engine") {
    Client client;
    REQUIRE(client.sync(boxDocument()).header["type"] == "modelResult");
    const Reply r = client.call(Json{{"type", "drawing.parts"}, {"bodies", Json::array({"b9", "b1"})}});
    REQUIRE(r.header["type"] == "drawingPartsResult");
    REQUIRE(r.header["bodies"].size() == 1);
    const Json& b = r.header["bodies"][0];
    CHECK(b["body"] == "b1");
    CHECK(b["same"] == 1);
    CHECK(b["size"]["kind"] == "board");
    CHECK(b["size"]["length"].get<double>() == doctest::Approx(60));
    CHECK(b["size"]["width"].get<double>() == doctest::Approx(40));
    CHECK(b["size"]["thickness"].get<double>() == doctest::Approx(10));
}
