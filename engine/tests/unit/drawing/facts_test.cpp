// drawing.facts: a worktop is recognised completely, also when it comes from a STEP file; which borders of a flat face are openings, their forms and depths; round
// holes, pins and corners; what no rule explains is named and every face is accounted for; limits and cancelling.
#include "anchors_fixture.hpp"

#include "exchange/cad_import.hpp"
#include "export/export.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepAlgoAPI_Splitter.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <GC_MakeArcOfCircle.hxx>
#include <Geom_TrimmedCurve.hxx>
#include <NCollection_List.hxx>
#include <TopExp_Explorer.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Lin.hxx>
#include <gp_Pln.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <chrono>
#include <optional>
#include <set>

using namespace hc;
using namespace hc::testing;

namespace {

TopoDS_Shape box(double x0, double y0, double z0, double x1, double y1, double z1) { return BRepPrimAPI_MakeBox(gp_Pnt(x0, y0, z0), gp_Pnt(x1, y1, z1)).Shape(); }
// A cylinder along z.
TopoDS_Shape rod(double x, double y, double z0, double z1, double r) { return BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(x, y, z0), gp_Dir(0, 0, 1)), r, z1 - z0).Shape(); }
TopoDS_Shape cut(const TopoDS_Shape& a, const TopoDS_Shape& b) { return BRepAlgoAPI_Cut(a, b).Shape(); }
TopoDS_Shape fuse(const TopoDS_Shape& a, const TopoDS_Shape& b) { return BRepAlgoAPI_Fuse(a, b).Shape(); }
// A plate of 100 x 80 x 20 with its corner at the origin.
TopoDS_Shape plate() { return box(0, 0, 0, 100, 80, 20); }

// A tool that cuts the closed border of lines and arcs out of the plate: each entry is an end point, with a third point when an arc leads there.
struct Step {
    double x, y;
    std::optional<std::pair<double, double>> over{};
};
TopoDS_Shape tool(double x, double y, const std::vector<Step>& steps, double z0, double z1) {
    BRepBuilderAPI_MakeWire wire;
    gp_Pnt at(x, y, z0);
    for (const Step& s : steps) {
        const gp_Pnt to(s.x, s.y, z0);
        if (s.over) wire.Add(BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(at, gp_Pnt(s.over->first, s.over->second, z0), to).Value()).Edge());
        else wire.Add(BRepBuilderAPI_MakeEdge(at, to).Edge());
        at = to;
    }
    return BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(wire.Wire()).Face(), gp_Vec(0, 0, z1 - z0)).Shape();
}

// The openings of the faces that look up.
std::vector<protocol::DrawingOpening> fromAbove(const protocol::DrawingFactsResult& f) {
    std::vector<protocol::DrawingOpening> out;
    for (const auto& o : f.openings)
        if (o.axis == "z" && o.looks == "high") out.push_back(o);
    return out;
}

protocol::DrawingOpening onlyOpening(const TopoDS_Shape& shape) {
    const auto found = fromAbove(Loose(shape).facts());
    REQUIRE(found.size() == 1);
    return found.front();
}

std::vector<double> levelsAlong(const protocol::DrawingFactsResult& f, const std::string& axis) {
    std::vector<double> out;
    for (const auto& l : f.levels)
        if (l.axis == axis) out.push_back(l.at);
    return out;
}

bool near(const std::vector<double>& a, const std::vector<double>& b) {
    return a.size() == b.size() && std::equal(a.begin(), a.end(), b.begin(), [](double x, double y) { return std::abs(x - y) < 1e-7; });
}

std::int64_t unexplained(const protocol::DrawingFactsResult& f, const std::string& surface) {
    for (const auto& u : f.unexplained)
        if (u.surface == surface) return u.count;
    return 0;
}

// Every face is in one list and in no second one; the corners of openings, which only the openings name, are the ones left over.
void checkEveryFace(const protocol::DrawingFactsResult& f, std::int64_t cornersOfOpenings) {
    std::set<std::string> seen;
    std::size_t named = 0;
    const auto add = [&](const std::string& name) { seen.insert(name), ++named; };
    for (const auto& l : f.levels) std::for_each(l.faces.begin(), l.faces.end(), add);
    for (const auto& r : f.rounds) std::for_each(r.faces.begin(), r.faces.end(), add);
    for (const auto& c : f.corners) add(c.face);
    for (const auto& u : f.unexplained) std::for_each(u.faces.begin(), u.faces.end(), add);
    CHECK(seen.size() == named);
    CHECK(f.faceCount - static_cast<std::int64_t>(named) == cornersOfOpenings);
}

} // namespace

TEST_CASE("drawing.facts answers for the stored drawings what is stored") {
    for (const char* model : {"worktop", "bracket"}) {
        CAPTURE(model);
        const Json stored = storedAnswers(model);
        Client client;
        REQUIRE(client.sync(stored["document"]).header["type"] == "modelResult");
        Json answer = client.call(stored["requests"]["facts"]).header;
        answer.erase("replyTo");
        std::string where;
        const bool same = sameAnswer(answer, stored["answers"]["facts"], where);
        INFO(where);
        CHECK(same);
    }
}

TEST_CASE("drawing.facts recognises a worktop completely, drawn here and read from a STEP file") {
    const Part drawn(storedAnswers("worktop")["document"]);
    exporting::CadBody cad;
    cad.name = "Platte";
    const inspect::InspectContext context = drawn.context();
    cad.shape = &context.solid("b900").shape->shape;
    const auto never = [] { return false; };
    const auto read = exchange::readCad(exporting::writeStep({cad}, std::string("T"), never), never);
    REQUIRE(read.bodies.size() == 1);
    const Loose imported(read.bodies.front());
    for (const auto& f : {drawn.facts("b900"), imported.facts()}) {
        CHECK(f.complete);
        CHECK(f.faceCount == 22);
        CHECK(f.unexplained.empty());
        CHECK(near(levelsAlong(f, "x"), {0, 200, 1040, 1400, 1960, 2460}));
        CHECK(near(levelsAlong(f, "y"), {0, 55, 60, 540, 545, 600}));
        CHECK(near(levelsAlong(f, "z"), {0, 38}));
        const auto openings = fromAbove(f);
        REQUIRE(openings.size() == 2);
        CHECK(f.openings.size() == 4);  // each from both sides
        for (std::size_t i = 0; i < 2; ++i) {
            const auto& o = openings[i];
            CHECK(o.form == "rectangle");
            CHECK_FALSE(o.depth.has_value());  // goes through
            CHECK(o.edges.size() == 8);
            REQUIRE(o.radius.has_value());
            CHECK(*o.radius == doctest::Approx(i == 0 ? 10 : 5));
            CHECK(near({o.min.x, o.min.y, o.max.x, o.max.y}, i == 0 ? std::vector<double>{200, 60, 1040, 540} : std::vector<double>{1400, 55, 1960, 545}));
        }
        CHECK(f.corners.empty());
        CHECK(f.rounds.empty());
        checkEveryFace(f, 8);
    }
}

TEST_CASE("only a border that leads into the body is an opening") {
    // A pin that stands on the plate has a border on it as well.
    const auto pin = Loose(fuse(plate(), rod(50, 40, 20, 35, 8))).facts();
    CHECK(pin.openings.empty());
    REQUIRE(pin.rounds.size() == 1);
    CHECK_FALSE(pin.rounds[0].inside);
    CHECK(near({pin.rounds[0].length, pin.rounds[0].radius}, {15, 8}));
    checkEveryFace(pin, 0);

    // The foot of a pin and the rim of a hole, rounded: both borders lead away from the plate without a corner.
    const auto rounded = [](const TopoDS_Shape& shape, double z) {
        BRepFilletAPI_MakeFillet fillet(shape);
        for (TopExp_Explorer e(shape, TopAbs_EDGE); e.More(); e.Next()) {
            const BRepAdaptor_Curve c(TopoDS::Edge(e.Current()));
            if (c.GetType() == GeomAbs_Circle && std::abs(c.Circle().Location().Z() - z) < 1e-9) {
                fillet.Add(3.0, TopoDS::Edge(e.Current()));
                break;
            }
        }
        return fillet.Shape();
    };
    CHECK(Loose(rounded(fuse(plate(), rod(50, 40, 20, 35, 8)), 20)).facts().openings.empty());
    const protocol::DrawingOpening rim = onlyOpening(rounded(cut(plate(), rod(50, 40, -1, 21, 8)), 20));
    CHECK(rim.form == "circle");
    CHECK(rim.radius.value_or(0) == doctest::Approx(11));

    // A circle drawn on the face divides it and is no hole.
    BRepAlgoAPI_Splitter line;
    NCollection_List<TopoDS_Shape> whole, circle;
    whole.Append(plate());
    circle.Append(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(50, 40, 20), gp_Dir(0, 0, 1)), 8)).Edge());
    line.SetArguments(whole);
    line.SetTools(circle);
    line.Build();
    REQUIRE(line.IsDone());
    const auto divided = Loose(line.Shape()).facts();
    CHECK(divided.faceCount == 7);
    CHECK(divided.openings.empty());
    checkEveryFace(divided, 0);

    // A pocket with a rib along one side that stands higher than the plate: a hole, but of no simple form.
    const TopoDS_Shape beside = fuse(cut(plate(), box(30, 20, 10, 60, 60, 21)), box(60, 20, 15, 65, 60, 30));
    const auto mixed = fromAbove(Loose(beside).facts());
    const auto lowest = std::find_if(mixed.begin(), mixed.end(), [](const auto& o) { return std::abs(o.min.z - 20) < 1e-9; });
    REQUIRE(lowest != mixed.end());
    CHECK(lowest->form == "other");
}

TEST_CASE("the form of an opening is what its edges make, not how many there are") {
    const auto formOf = [](const TopoDS_Shape& t) { return onlyOpening(cut(plate(), t)); };
    const auto rectangle = formOf(box(20, 20, -1, 60, 50, 21));
    CHECK(rectangle.form == "rectangle");
    CHECK_FALSE(rectangle.radius.has_value());
    const auto slot = formOf(tool(30, 30, {{60, 30}, {60, 50, {{70, 40}}}, {30, 50}, {30, 30, {{20, 40}}}}, -1, 21));
    CHECK(slot.form == "slot");
    CHECK(slot.radius.value_or(0) == doctest::Approx(10));
    CHECK(near({slot.min.x, slot.max.x, slot.min.y, slot.max.y}, {20, 70, 30, 50}));
    // One of its ends turned inward: two lines and two half circles, but no slot.
    CHECK(formOf(tool(30, 30, {{60, 30}, {60, 50, {{50, 40}}}, {30, 50}, {30, 30, {{20, 40}}}}, -1, 21)).form == "other");
    // A round hole with two flats.
    const double h = std::sqrt(100.0 - 36.0);
    const auto flats = formOf(tool(50 - h, 34, {{50 + h, 34}, {50 + h, 46, {{60, 40}}}, {50 - h, 46}, {50 - h, 34, {{40, 40}}}}, -1, 21));
    CHECK(flats.form == "other");
    CHECK_FALSE(flats.radius.has_value());
    // Two arcs of one radius about two middles are no circle, two about one middle are.
    CHECK(formOf(tool(50, 30, {{50, 50, {{50 + 10 * (std::sqrt(2.0) - 1.0), 40}}}, {50, 30, {{50 - 10 * (std::sqrt(2.0) - 1.0), 40}}}}, -1, 21)).form == "other");
    const auto halves = formOf(tool(50, 30, {{50, 50, {{60, 40}}}, {50, 30, {{40, 40}}}}, -1, 21));
    CHECK(halves.form == "circle");
    CHECK(halves.radius.value_or(0) == doctest::Approx(10));
    // Four lines that stand askew, and a rectangle with only two corners rounded.
    CHECK(formOf(tool(30, 20, {{60, 30}, {50, 60}, {20, 50}, {30, 20}}, -1, 21)).form == "other");
    CHECK(formOf(tool(20, 20, {{60, 20}, {60, 45}, {55, 50, {{55 + 5 * std::sqrt(0.5), 45 + 5 * std::sqrt(0.5)}}}, {25, 50}, {20, 45, {{25 - 5 * std::sqrt(0.5), 45 + 5 * std::sqrt(0.5)}}}, {20, 20}}, -1, 21)).form == "other");
    // Corners cut in instead of rounded.
    const double in = 5 * std::sqrt(0.5);
    CHECK(formOf(tool(25, 20, {{55, 20}, {60, 25, {{60 - in, 20 + in}}}, {60, 45}, {55, 50, {{60 - in, 50 - in}}}, {25, 50}, {20, 45, {{20 + in, 50 - in}}}, {20, 25}, {25, 20, {{20 + in, 20 + in}}}}, -1, 21)).form == "other");
}

TEST_CASE("an opening is as deep as the way to the first material behind its middle") {
    const auto depthOf = [](const TopoDS_Shape& s) { return onlyOpening(s).depth; };
    CHECK(depthOf(cut(plate(), box(20, 20, 13, 60, 50, 21))).value_or(-1) == doctest::Approx(7));
    CHECK_FALSE(depthOf(cut(plate(), rod(50, 40, -1, 21, 6))).has_value());
    // The middle runs exactly into the tip of a drilled hole, into the lowest point of a ball, and onto an edge at the bottom.
    const TopoDS_Shape tip = BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(50, 40, 10), gp_Dir(0, 0, -1)), 6, 0, 3.5).Shape();
    CHECK(depthOf(cut(plate(), fuse(rod(50, 40, 10, 21, 6), tip))).value_or(-1) == doctest::Approx(13.5));
    CHECK(depthOf(cut(plate(), fuse(rod(50, 40, 10, 21, 6), BRepPrimAPI_MakeSphere(gp_Pnt(50, 40, 10), 6).Shape()))).value_or(-1) == doctest::Approx(16));
    CHECK(depthOf(cut(cut(plate(), box(30, 20, 13, 50, 60, 21)), box(50, 20, 13, 70, 60, 21))).value_or(-1) == doctest::Approx(7));
    const TopoDS_Shape vee = BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(BRepBuilderAPI_MakePolygon(gp_Pnt(30, 20, 21), gp_Pnt(50, 20, 8), gp_Pnt(70, 20, 21), true).Wire()).Face(), gp_Vec(0, 40, 0)).Shape();
    CHECK(depthOf(cut(plate(), vee)).value_or(-1) == doctest::Approx(12));
    // Around a pin: as high as the plate and higher there is no way in at the middle, lower it is the way to the pin.
    const TopoDS_Shape groove = cut(plate(), rod(50, 40, 10, 21, 20));
    CHECK(depthOf(fuse(groove, rod(50, 40, 5, 20, 5))).value_or(-1) == 0.0);
    CHECK(depthOf(fuse(groove, rod(50, 40, 5, 30, 5))).value_or(-1) == 0.0);
    CHECK(depthOf(fuse(groove, rod(50, 40, 5, 17, 5))).value_or(-1) == doctest::Approx(3));
    // Through the upper of two shelves, down to the lower one.
    const TopoDS_Shape shelves = cut(plate(), box(-1, 10, 5, 90, 70, 15));
    CHECK(depthOf(cut(shelves, rod(50, 40, 10, 21, 6))).value_or(-1) == doctest::Approx(15));
}

TEST_CASE("round holes, pins and corners") {
    // Two halves of one hole that end at a slope, so that one is longer than the other.
    const TopoDS_Shape slope = BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(BRepBuilderAPI_MakePolygon(gp_Pnt(-1, -1, 12), gp_Pnt(101, -1, 25), gp_Pnt(-1, -1, 25), true).Wire()).Face(), gp_Vec(0, 90, 0)).Shape();
    const TopoDS_Shape halves = tool(50, 30, {{50, 50, {{60, 40}}}, {50, 30, {{40, 40}}}}, -1, 21);
    const auto sloped = Loose(cut(cut(plate(), slope), halves)).facts();
    REQUIRE(sloped.rounds.size() == 1);
    CHECK(sloped.rounds[0].inside);
    CHECK(sloped.rounds[0].faces.size() == 2);
    CHECK(sloped.corners.empty());
    CHECK(sloped.rounds[0].length == doctest::Approx(12 + 13.0 * 61.0 / 102.0));  // to the highest point of the slope, at x = 60
    CHECK(unexplained(sloped, "plane") == 1);

    // Two holes behind each other on one axis are two, each with its circles.
    const TopoDS_Shape shelves = cut(plate(), box(-1, 10, 5, 90, 70, 15));
    const auto both = Loose(cut(shelves, rod(50, 40, -1, 21, 6))).facts();
    REQUIRE(both.rounds.size() == 2);
    CHECK(near({both.rounds[0].center.z, both.rounds[0].length, both.rounds[1].center.z, both.rounds[1].length}, {0, 5, 15, 5}));
    CHECK(both.rounds[0].edges.size() == 2);

    // Half round and on top of each other on the same side: never more than half of the way around.
    const auto half = [](double z0, double z1) { return tool(50, 30, {{50, 50, {{60, 40}}}, {50, 30}}, z0, z1); };
    const auto stacked = Loose(fuse(fuse(box(0, 0, 0, 50, 80, 20), half(0, 8)), half(12, 20))).facts();
    CHECK(stacked.rounds.empty());
    CHECK(stacked.corners.size() == 2);
    CHECK_FALSE(stacked.corners.at(0).inside);
}

TEST_CASE("a rounded corner is named with its radius and side") {
    const TopoDS_Shape angle = cut(plate(), box(60, 50, -1, 101, 81, 21));
    BRepFilletAPI_MakeFillet fillet(angle);
    model::detail::ShapeMap edges;
    TopExp::MapShapes(angle, TopAbs_EDGE, edges);
    for (const TopoDS_Shape& e : edges) {
        const BRepAdaptor_Curve c(TopoDS::Edge(e));
        if (c.GetType() == GeomAbs_Line && std::abs(c.Line().Direction().Z()) > 0.5) fillet.Add(4.0, TopoDS::Edge(e));
    }
    const auto f = Loose(fillet.Shape()).facts();
    CHECK(f.corners.size() == 6);
    CHECK(std::count_if(f.corners.begin(), f.corners.end(), [](const auto& c) { return c.inside; }) == 1);
    for (const auto& c : f.corners) {
        CHECK(c.axis == "z");
        CHECK(near({c.radius, c.center.z}, {4, 0}));
        CHECK(c.edges.size() == 2);
    }
    checkEveryFace(f, 0);
}

TEST_CASE("drawing.facts names what no rule explains") {
    gp_Trsf t;
    t.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0)), 0.2);
    const auto askew = Loose(BRepBuilderAPI_Transform(cut(plate(), rod(50, 40, -1, 21, 6)), t, true).Shape()).facts();
    CHECK(unexplained(askew, "plane") == 4);  // all but the two across y
    CHECK(unexplained(askew, "cylinder") == 1);
    checkEveryFace(askew, 0);
    // The ends of the body are there all the same, without a face.
    REQUIRE(levelsAlong(askew, "x").size() == 2);
    for (const auto& l : askew.levels)
        if (l.axis != "y") CHECK((l.faces.empty() && l.edges.empty()));

    const auto round = Loose(fuse(BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 20, 10, 30).Shape(), BRepPrimAPI_MakeSphere(gp_Pnt(0, 0, 30), 10).Shape())).facts();
    CHECK(unexplained(round, "cone") == 1);
    CHECK(unexplained(round, "sphere") == 1);
    CHECK(near(levelsAlong(round, "z"), {0, 40}));
    checkEveryFace(round, 0);

    // So little askew that no drawing could show it is straight; what could be seen is not.
    const auto tilted = [](double angle) {
        gp_Trsf r;
        r.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0)), angle);
        return Loose(BRepBuilderAPI_Transform(plate(), r, true).Shape()).facts();
    };
    CHECK(tilted(1e-9).unexplained.empty());
    CHECK(levelsAlong(tilted(1e-9), "z").size() == 2);
    CHECK(unexplained(tilted(1e-4), "plane") == 4);
}

TEST_CASE("drawing.facts keeps within its limits and says when it left something out") {
    // A sheet with 2100 square holes: more openings and more edges of one level than an answer names.
    BRepBuilderAPI_MakeFace face(gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), -5, 605, -5, 355);
    for (int i = 0; i < 60; ++i)
        for (int j = 0; j < 35; ++j) {
            const double x = 10.0 * i, y = 10.0 * j;
            face.Add(BRepBuilderAPI_MakePolygon(gp_Pnt(x, y, 0), gp_Pnt(x, y + 5, 0), gp_Pnt(x + 5, y + 5, 0), gp_Pnt(x + 5, y, 0), true).Wire());
        }
    const Loose sheet(BRepPrimAPI_MakePrism(face.Face(), gp_Vec(0, 0, 2)).Shape());
    const auto start = std::chrono::steady_clock::now();
    const auto f = sheet.facts();
    MESSAGE("2100 holes, " << f.faceCount << " faces: " << std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count() << " ms");
    CHECK(f.faceCount == 8406);
    CHECK_FALSE(f.complete);
    CHECK(f.openings.size() == protocol::kMaxDrawingFacts);
    CHECK(f.unexplained.empty());
    for (const auto& o : f.openings) CHECK((o.form == "rectangle" && !o.depth));
    for (const auto& l : f.levels) {
        CHECK(l.edges.size() <= protocol::kMaxDrawingFacts);
        if (l.axis != "z") continue;
        // The four edges around the whole sheet are what an overall size needs; they stay.
        const auto whole = std::count_if(l.edges.begin(), l.edges.end(), [](const auto& e) {
            const auto& s = std::get<protocol::DrawingLineShape>(e.shape);
            return std::hypot(s.start.x - s.end.x, s.start.y - s.end.y) > 300.0;
        });
        CHECK(whole == 4);
    }
    CHECK(Loose(plate()).facts().complete);
}

TEST_CASE("drawing.facts gives the same answer every time, refuses a mesh and stops when it is cancelled") {
    const Json stored = storedAnswers("bracket");
    const Part part(stored["document"]);
    Json one = jsonOf(part.facts("b27")), two = jsonOf(part.facts("b27"));
    one.erase("timeMs"), two.erase("timeMs");
    CHECK(one.dump() == two.dump());

    auto mesh = std::make_shared<mesh::TriangleMesh>();
    mesh->points = {{0, 0, 0}, {10, 0, 0}, {0, 20, 0}, {0, 0, 30}};
    const Loose triangles{std::shared_ptr<const mesh::TriangleMesh>(mesh)};
    CHECK(codeOfError([&] { triangles.facts(); }) == "unsuitable_body");

    int asked = 0;
    part.facts("b27", [&] { return ++asked, false; });
    CHECK(asked > 21);  // at least once for every face
    for (int stop = 1; stop <= asked; ++stop) {
        int now = 0;
        CHECK(codeOfError([&] { part.facts("b27", [&] { return ++now >= stop; }); }) == "cancelled");
        CHECK(now == stop);
    }
}
