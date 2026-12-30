// drawing.views: which lines come out and which are hidden, against the stored answers, against the kernel's own way and against rays; the limits, stopping, and what a
// view says about itself.
#include "drawing/commands.hpp"
#include "drawing/views_curves.hpp"
#include "drawing/views_hidden.hpp"
#include "inspect/inspect_context.hpp"
#include "model/geometry.hpp"
#include "timeline_support.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepOffsetAPI_MakePipe.hxx>
#include <BRepOffsetAPI_ThruSections.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepTools.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Geom_BSplineCurve.hxx>
#include <HLRAlgo_EdgeIterator.hxx>
#include <HLRBRep_EdgeData.hxx>
#include <HLRBRep_InternalAlgo.hxx>
#include <HLRBRep_ShapeBounds.hxx>
#include <IntCurvesFace_ShapeIntersector.hxx>
#include <NCollection_Array1.hxx>
#include <NCollection_IndexedMap.hxx>
#include <TopExp.hxx>
#include <TopLoc_Location.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Lin.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>
#include <gp_Vec2d.hxx>

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstring>
#include <fstream>
#include <functional>
#include <iterator>
#include <map>
#include <memory>
#include <numbers>
#include <sstream>
#include <tuple>
#include <utility>

using namespace hc;
using namespace hc::testing;

namespace {

using drawing::LineClass;
using Kind = features::PlaneCurve::Kind;

// ------------------------------------------------------------------------------------------------ bodies

// A body of the engine around a kernel shape: every face, edge and vertex gets a name.
model::BodyShape named(const TopoDS_Shape& shape) {
    model::BodyShape body;
    body.shape = shape;
    const auto all = [&](TopAbs_ShapeEnum kind, const char* prefix, std::vector<model::Named>& out) {
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> parts;
        TopExp::MapShapes(shape, kind, parts);
        for (int i = 1; i <= parts.Extent(); ++i) out.push_back({prefix + std::to_string(i), parts(i)});
    };
    all(TopAbs_FACE, "face", body.faces);
    all(TopAbs_EDGE, "edge", body.edges);
    all(TopAbs_VERTEX, "vertex", body.vertices);
    return body;
}

TopoDS_Shape moved(const TopoDS_Shape& shape, double x, double y, double z) {
    gp_Trsf t;
    t.SetTranslation(gp_Vec(x, y, z));
    return shape.Moved(TopLoc_Location(t));
}

// A tube along x of the given radii with a hole of radius 3 through both walls along z.
TopoDS_Shape crossedTube() {
    const gp_Ax2 along(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0));
    const TopoDS_Shape tube = BRepAlgoAPI_Cut(BRepPrimAPI_MakeCylinder(along, 10, 60).Shape(), BRepPrimAPI_MakeCylinder(along, 8, 60).Shape()).Shape();
    return BRepAlgoAPI_Cut(tube, BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(30, 0, -20), gp_Dir(0, 0, 1)), 3, 40).Shape()).Shape();
}

TopoDS_Shape loft(const std::vector<std::array<double, 4>>& rings, double wall) {
    BRepOffsetAPI_ThruSections through(true, false);
    for (const auto& [z, radius, x, y] : rings)
        through.AddWire(BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(x, y, z), gp_Dir(0, 0, 1)), radius - wall)).Edge()).Wire());
    through.Build();
    return through.Shape();
}

// A bellied vase with a wall, a freeform shell.
TopoDS_Shape vase() {
    const std::vector<std::array<double, 4>> rings{{0, 20, 0, 0}, {25, 34, 6, 0}, {50, 16, -4, 0}, {80, 27, 3, 0}};
    return BRepAlgoAPI_Cut(loft(rings, 0), loft(rings, 2)).Shape();
}

// The same with crooked rings: here the kernel alone shows more than 100 mm of outlines that lie behind the shell.
TopoDS_Shape crookedVase() {
    const std::vector<std::array<double, 4>> rings{{0, 15.3243, 4.63859, -1.90768}, {25, 37.5067, -5.74251, -1.44569}, {50, 22.4993, -0.187068, 6.87149}, {75, 33.3988, 2.09242, 4.47262}, {100, 19.821, 3.70122, -5.44739}};
    return BRepAlgoAPI_Cut(loft(rings, 0), loft(rings, 2.5)).Shape();
}

// A cable of radius 2 that winds over itself, seen from above.
TopoDS_Shape cable() {
    NCollection_Array1<gp_Pnt> poles(1, 9);
    const double at[9][3] = {{0, 0, 0}, {30, 0, 0}, {60, 20, 8}, {40, 45, 14}, {10, 30, 18}, {20, 0, 24}, {60, -10, 28}, {90, 20, 20}, {110, 20, 10}};
    for (int i = 1; i <= 9; ++i) poles(i) = gp_Pnt(at[i - 1][0], at[i - 1][1], at[i - 1][2]);
    NCollection_Array1<double> knots(1, 7);
    NCollection_Array1<int> mults(1, 7);
    for (int i = 1; i <= 7; ++i) {
        knots(i) = i;
        mults(i) = i == 1 || i == 7 ? 4 : 1;
    }
    const TopoDS_Edge spine = BRepBuilderAPI_MakeEdge(new Geom_BSplineCurve(poles, knots, mults, 3)).Edge();
    const TopoDS_Face profile = BRepBuilderAPI_MakeFace(BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0)), 2)).Edge()).Wire()).Face();
    return BRepOffsetAPI_MakePipe(BRepBuilderAPI_MakeWire(spine).Wire(), profile).Shape();
}

// ------------------------------------------------------------------------------------------------ the command

// Bodies as the last model.sync would have left them, by id.
class Stage {
public:
    void add(const std::string& id, const TopoDS_Shape& shape) { put(id, named(shape)); }
    void addMesh(const std::string& id) {
        model::BodyShape body;
        body.mesh = std::make_shared<mesh::TriangleMesh>();
        put(id, std::move(body));
    }
    inspect::InspectContext context(CancelCheck cancelled = {}, ProgressSink progress = {}) const {
        std::map<std::string, inspect::BuiltBody> built;
        for (const auto& [id, b] : bodies_) built[id] = {id, &b.first, &b.second};
        return inspect::InspectContext("drawing.views", built, 7, {}, std::move(cancelled), std::move(progress));
    }
    const model::BodyShape& shape(const std::string& id) const { return bodies_.at(id).first; }

private:
    void put(const std::string& id, model::BodyShape body) {
        model::MeshedBody display;
        display.info.meshKey = "key of " + id;
        bodies_[id] = {std::move(body), std::move(display)};
    }
    std::map<std::string, std::pair<model::BodyShape, model::MeshedBody>> bodies_;
};

protocol::DrawingViewRequest view(gp_Dir towards, gp_Dir up, bool hidden = true, bool smooth = true) {
    protocol::DrawingViewRequest v;
    v.towards = {towards.X(), towards.Y(), towards.Z()};
    v.up = {up.X(), up.Y(), up.Z()};
    v.hidden = hidden;
    v.smooth = smooth;
    return v;
}
protocol::DrawingViewRequest top(bool hidden = true, bool smooth = true) { return view({0, 0, 1}, {0, 1, 0}, hidden, smooth); }
protocol::DrawingViewRequest front(bool hidden = true, bool smooth = true) { return view({0, -1, 0}, {0, 0, 1}, hidden, smooth); }
protocol::DrawingViewRequest left(bool hidden = true, bool smooth = true) { return view({-1, 0, 0}, {0, 0, 1}, hidden, smooth); }
protocol::DrawingViewRequest pictorial(bool hidden = true, bool smooth = true) { return view({1, -1, 1}, {0, 0, 1}, hidden, smooth); }

struct Line {
    std::uint32_t kind = 0, lineClass = 0, visible = 0, entry = 0;
    std::string name;
    std::vector<double> numbers;
};

// The curves of a view, read as a client reads them.
std::vector<Line> linesOf(const std::vector<std::uint8_t>& payload, const std::vector<std::string>& names, const protocol::DrawingViewResult& v) {
    std::vector<std::uint32_t> table(v.table.byteLength / 4);
    std::vector<double> numbers(v.numbers.byteLength / 8);
    if (!table.empty()) std::memcpy(table.data(), payload.data() + v.table.offset, v.table.byteLength);
    if (!numbers.empty()) std::memcpy(numbers.data(), payload.data() + v.numbers.offset, v.numbers.byteLength);
    REQUIRE(table.size() == 7 * static_cast<std::size_t>(v.count));
    std::vector<Line> out;
    for (std::size_t i = 0; i < table.size(); i += 7) {
        REQUIRE(table[i + 5] + table[i + 6] <= numbers.size());
        out.push_back({table[i], table[i + 1], table[i + 2], table[i + 3], names.at(table[i + 4]), {numbers.begin() + table[i + 5], numbers.begin() + table[i + 5] + table[i + 6]}});
    }
    return out;
}

struct Asked {
    model::Answer<protocol::DrawingViewsResult> answer;
    const protocol::DrawingViewResult& view(std::size_t i = 0) const { return answer.message.views.at(i); }
    std::vector<Line> lines(std::size_t i = 0) const { return linesOf(answer.payload, answer.message.names, view(i)); }
};

Asked ask(const Stage& stage, std::vector<std::string> bodies, std::vector<protocol::DrawingViewRequest> views, std::optional<std::int64_t> limit = {}) {
    protocol::DrawingViewsCommand c;
    c.bodies = std::move(bodies);
    c.views = std::move(views);
    c.timeLimitMs = limit;
    return {drawing::views(c, stage.context())};
}

std::size_t count(const std::vector<Line>& lines, const std::function<bool(const Line&)>& which) { return static_cast<std::size_t>(std::count_if(lines.begin(), lines.end(), which)); }

// A line as text, the same whichever end it starts at; rounded to 0.001 mm.
std::string text(std::uint32_t kind, std::uint32_t lineClass, bool visible, std::size_t entry, const std::string& name, std::vector<double> n) {
    const auto swapEnds = [&](std::size_t at) {
        if (std::tuple(std::llround(n[at] * 1e3), std::llround(n[at + 1] * 1e3)) <= std::tuple(std::llround(n[at + 2] * 1e3), std::llround(n[at + 3] * 1e3))) return;
        std::swap(n[at], n[at + 2]);
        std::swap(n[at + 1], n[at + 3]);
    };
    if (kind == 1) swapEnds(0);
    if (kind == 4 || kind == 5)
        // Without the direction of the axis: it may point either way.
        n = kind == 4 ? std::vector<double>{n[0], n[1], n[4], n[5]} : std::vector<double>{n[0], n[1], n[4], n[5], n[6], n[7], n[8], n[9]};
    if (kind == 6) {
        // A curve by a few of its poles, from the smaller end.
        const auto poles = static_cast<std::size_t>(n[2]);
        std::vector<double> ends{n[4], n[5], n[2 + 2 * poles], n[3 + 2 * poles], n[0], n[2]};
        n = std::move(ends);
        swapEnds(0);
    }
    std::ostringstream out;
    out << kind << '/' << lineClass << (visible ? " seen " : " hidden ") << entry << ' ' << name;
    for (const double d : n) out << ' ' << std::llround(d * 1e3);
    return out.str();
}

std::vector<std::string> sorted(std::vector<std::string> list) {
    std::sort(list.begin(), list.end());
    return list;
}

std::vector<std::string> missing(const std::vector<std::string>& all, const std::vector<std::string>& in) {
    std::vector<std::string> out;
    std::set_difference(all.begin(), all.end(), in.begin(), in.end(), std::back_inserter(out));
    return out;
}

std::string joined(const std::vector<std::string>& list) {
    std::string out;
    for (const std::string& s : list) out += "\n  " + s;
    return out;
}

std::vector<std::uint8_t> fromBase64(const std::string& in) {
    std::vector<std::uint8_t> out;
    std::uint32_t bits = 0;
    int have = 0;
    for (const char c : in) {
        const char* const digits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        const char* const at = std::strchr(digits, c);
        if (!at || c == '\0') continue;
        bits = bits << 6 | static_cast<std::uint32_t>(at - digits);
        if ((have += 6) >= 8) out.push_back(static_cast<std::uint8_t>(bits >> (have -= 8)));
    }
    return out;
}

Json fixture(const std::string& name) {
    std::ifstream in(std::string(HC_ENGINE_FIXTURES_DIR) + "/../drawing/" + name + ".json", std::ios::binary);
    REQUIRE(in.good());
    return Json::parse(in);
}

// The kernel's own way over the same bodies, read by the same reader.
std::vector<drawing::Piece> byTheKernel(const std::vector<drawing::PlacedBody>& bodies, const drawing::Eye& eye) {
    occ::handle<HLRBRep_InternalAlgo> algo = new HLRBRep_InternalAlgo();
    std::vector<drawing::Scene::Rows> rows;
    for (std::size_t i = 0; i < bodies.size(); ++i) {
        drawing::Scene::Rows r;
        r.body = i;
        r.outliner = new HLRTopoBRep_OutLiner(bodies[i].shape);
        algo->Load(r.outliner);
        rows.push_back(std::move(r));
    }
    algo->Projector(HLRAlgo_Projector(gp_Ax2(gp_Pnt(0, 0, 0), eye.towards, eye.right)));
    algo->Update();
    algo->Hide();
    for (std::size_t i = 0; i < rows.size(); ++i) {
        int v1 = 0, v2 = 0;
        algo->ShapeBounds(static_cast<int>(i) + 1).Bounds(v1, v2, rows[i].edgeFirst, rows[i].edgeLast, rows[i].faceFirst, rows[i].faceLast);
    }
    drawing::Scene scene(bodies, eye);
    scene.adopt(algo->DataStructure(), std::move(rows));
    drawing::Pieces out;
    REQUIRE(scene.read(true, true, 100000, out, [] { return false; }));
    drawing::dropCovered(out.list);
    return out.list;
}

// The length of what is shown although an exact ray from it towards the eye meets the body on both sides of the line.
double wronglyVisible(const TopoDS_Shape& shape, const drawing::Eye& eye) {
    const model::BodyShape body = named(shape);
    const drawing::BodyNames names(body);
    drawing::Scene scene({{0, shape, {}, &names}}, eye);
    const drawing::StopCheck never = [] { return false; };
    REQUIRE(scene.load(never));
    REQUIRE(scene.hide(never));
    IntCurvesFace_ShapeIntersector rays;
    rays.Load(shape, 1e-7);
    const gp_Vec right(eye.right), up(eye.towards.Crossed(eye.right));
    double wrong = 0.0;
    for (int e = 1; e <= scene.data()->NbEdges(); ++e) {
        HLRBRep_EdgeData& edge = scene.data()->EDataArray().ChangeValue(e);
        if (edge.Vertical() || edge.Rg1Line()) continue;
        const HLRBRep_Curve& curve = edge.ChangeGeometry();
        HLRAlgo_EdgeIterator parts;
        for (parts.InitVisible(edge.Status()); parts.MoreVisible(); parts.NextVisible()) {
            double first = 0.0, last = 0.0;
            float firstTolerance = 0.0F, lastTolerance = 0.0F;
            parts.Visible(first, firstTolerance, last, lastTolerance);
            constexpr int count = 20;
            for (int i = 0; i < count; ++i) {
                gp_Pnt at;
                gp_Vec speed;
                curve.GetCurve().D1(first + (last - first) * (i + 0.5) / count, at, speed);
                const gp_Vec2d along(speed.Dot(right), speed.Dot(up));
                if (along.Magnitude() < 1e-9) continue;
                const gp_Vec aside = (right * -along.Y() + up * along.X()) * (0.1 / along.Magnitude());
                const auto covered = [&](const gp_Vec& by) {
                    rays.Perform(gp_Lin(at.Translated(by), eye.towards), 0.6, 1e6);
                    return rays.IsDone() && rays.NbPnt() > 0;
                };
                if (covered(aside) && covered(aside.Reversed())) wrong += along.Magnitude() * (last - first) / count;
            }
        }
    }
    return wrong;
}

std::vector<std::string> texts(const std::vector<drawing::Piece>& pieces) {
    std::vector<std::string> out;
    for (const drawing::Piece& p : pieces) {
        std::vector<double> n;
        drawing::writeNumbers(p.curve, n);
        out.push_back(text(static_cast<std::uint32_t>(p.curve.kind), static_cast<std::uint32_t>(p.kind), p.visible, p.entry, p.name ? *p.name : "", std::move(n)));
    }
    return sorted(std::move(out));
}

std::vector<std::string> texts(const std::vector<Line>& lines) {
    std::vector<std::string> out;
    for (const Line& l : lines) out.push_back(text(l.kind, l.lineClass, l.visible != 0, l.entry, l.name, l.numbers));
    return sorted(std::move(out));
}

const std::vector<protocol::DrawingViewRequest> kAll{top(), front(), left(), pictorial()};

} // namespace

// ------------------------------------------------------------------------------------------------ what comes out

TEST_CASE("the stored answers of the application's tests come out of the engine") {
    for (const char* name : {"worktop", "bracket", "small-table"}) {
        CAPTURE(name);
        const Json file = fixture(name);
        model::Model m;
        REQUIRE(syncModel(m, file["document"], 1).header["outcome"] == "ok");
        protocol::DrawingViewsCommand command;
        protocol::parse(file["requests"]["views"], command);
        const Asked now{drawing::views(command, m.inspectContext("drawing.views", {}))};
        const Json& stored = file["answers"]["views"]["message"];
        const std::vector<std::uint8_t> payload = fromBase64(file["answers"]["views"]["payload"].get<std::string>());
        REQUIRE(stored["views"].size() == now.answer.message.views.size());
        for (std::size_t i = 0; i < stored["views"].size(); ++i) {
            CAPTURE(i);
            CHECK(now.view(i).trust == "exact");
            const Json& from = stored["views"][i];
            protocol::DrawingViewResult old;
            old.count = from["count"];
            old.table = {from["table"]["offset"], from["table"]["byteLength"]};
            old.numbers = {from["numbers"]["offset"], from["numbers"]["byteLength"]};
            // Without the names; those are checked against the body below.
            const auto unnamed = [](std::vector<Line> lines) {
                for (Line& l : lines) l.name.clear();
                return texts(lines);
            };
            const std::vector<std::string> before = unnamed(linesOf(payload, stored["names"].get<std::vector<std::string>>(), old)), after = unnamed(now.lines(i));
            CHECK_MESSAGE(missing(after, before).empty(), joined(missing(after, before)));
            // The stored views still hold hidden lines that several visible ones cover together.
            for (const std::string& s : missing(before, after)) CHECK_MESSAGE(s.find(" hidden ") != std::string::npos, s);
            REQUIRE(now.view(i).box.has_value());
            CHECK(now.view(i).box->minU == doctest::Approx(from["box"]["minU"].get<double>()).epsilon(1e-6));
            CHECK(now.view(i).box->maxU == doctest::Approx(from["box"]["maxU"].get<double>()).epsilon(1e-6));
            CHECK(now.view(i).box->minV == doctest::Approx(from["box"]["minV"].get<double>()).epsilon(1e-6));
            CHECK(now.view(i).box->maxV == doctest::Approx(from["box"]["maxV"].get<double>()).epsilon(1e-6));
        }
    }
}

TEST_CASE("the own loop gives what the kernel's own way gives") {
    std::vector<model::BodyShape> shapes;
    shapes.push_back(named(BRepAlgoAPI_Cut(BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), 80, 50, 20).Shape(), BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(25, 25, -1), gp_Dir(0, 0, 1)), 9, 30).Shape()).Shape()));
    shapes.push_back(named(BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(60, 20, 20), gp_Dir(0, 0.3, 1)), 8, 35).Shape()));
    shapes.push_back(named(BRepPrimAPI_MakeSphere(gp_Pnt(20, -20, 12), 11).Shape()));
    shapes.push_back(named(BRepAlgoAPI_Cut(BRepPrimAPI_MakeBox(gp_Pnt(-30, 5, 2), 24, 24, 40).Shape(), BRepPrimAPI_MakeBox(gp_Pnt(-28, 7, 4), 20, 20, 40).Shape()).Shape()));
    std::vector<std::unique_ptr<drawing::BodyNames>> names;
    std::vector<drawing::PlacedBody> bodies;
    for (std::size_t i = 0; i < shapes.size(); ++i) {
        names.push_back(std::make_unique<drawing::BodyNames>(shapes[i]));
        bodies.push_back({i, shapes[i].shape, {}, names.back().get()});
    }
    // No freeform body here: there the own loop repairs what the kernel misses.
    for (const auto& [towards, right] : {std::pair(gp_Dir(0, 0, 1), gp_Dir(1, 0, 0)), {gp_Dir(0, -1, 0), gp_Dir(1, 0, 0)}, {gp_Dir(-1, 0, 0), gp_Dir(0, -1, 0)}, {gp_Dir(1, -1, 1), gp_Dir(1, 1, 0)}}) {
        const drawing::Eye eye{towards, right};
        drawing::Scene scene(bodies, eye);
        const drawing::StopCheck never = [] { return false; };
        REQUIRE(scene.load(never));
        REQUIRE(scene.hide(never));
        drawing::Pieces own;
        REQUIRE(scene.read(true, true, 100000, own, never));
        drawing::dropCovered(own.list);
        const auto a = texts(own.list), b = texts(byTheKernel(bodies, eye));
        CHECK(a.size() > 20);
        CHECK_MESSAGE(missing(a, b).empty(), "only here:" << joined(missing(a, b)));
        CHECK_MESSAGE(missing(b, a).empty(), "only there:" << joined(missing(b, a)));
    }
}

TEST_CASE("every line has the name of its edge or face") {
    Stage stage;
    stage.add("b1", vase());
    stage.add("b2", crossedTube());
    const Asked r = ask(stage, {"b1", "b2"}, kAll);
    for (std::size_t i = 0; i < kAll.size(); ++i) {
        const auto lines = r.lines(i);
        CHECK(lines.size() > 5);
        CHECK(count(lines, [](const Line& l) { return l.name.empty(); }) == 0);
        CHECK(count(lines, [](const Line& l) { return (l.lineClass == 2) != l.name.starts_with("face"); }) == 0);
    }
}

TEST_CASE("a straight line lies where the edge it is named after lies") {
    for (const char* name : {"worktop", "bracket"}) {
        CAPTURE(name);
        const Json file = fixture(name);
        model::Model m;
        REQUIRE(syncModel(m, file["document"], 1).header["outcome"] == "ok");
        const inspect::InspectContext context = m.inspectContext("drawing.views", {});
        protocol::DrawingViewsCommand command;
        command.bodies = file["requests"]["views"]["bodies"].get<std::vector<std::string>>();
        command.views = kAll;
        const Asked r{drawing::views(command, context)};
        std::map<std::string, TopoDS_Edge> edges;
        for (const model::Named& e : context.body(command.bodies.at(0)).shape->edges) edges[e.name] = TopoDS::Edge(e.shape);
        std::size_t checked = 0;
        for (std::size_t i = 0; i < kAll.size(); ++i) {
            const gp_Vec towards(kAll[i].towards.x, kAll[i].towards.y, kAll[i].towards.z), upward(kAll[i].up.x, kAll[i].up.y, kAll[i].up.z);
            const gp_Vec right = upward.Crossed(towards).Normalized(), up = towards.Crossed(right).Normalized();
            for (const Line& l : r.lines(i)) {
                if (l.kind != 1 || l.lineClass == 2) continue;
                CAPTURE(l.name);
                REQUIRE(edges.contains(l.name));
                const TopoDS_Edge& edge = edges.at(l.name);
                const gp_Vec a(gp_Pnt(0, 0, 0), BRep_Tool::Pnt(TopExp::FirstVertex(edge))), b(gp_Pnt(0, 0, 0), BRep_Tool::Pnt(TopExp::LastVertex(edge)));
                const gp_Pnt2d from(a.Dot(right), a.Dot(up)), to(b.Dot(right), b.Dot(up));
                // Between two points of the edge the way over a point of it is no longer than the straight one; an arc seen from its edge reaches beyond.
                if (BRepAdaptor_Curve(edge).GetType() != GeomAbs_Line) continue;
                for (const std::size_t k : {0U, 2U}) {
                    const gp_Pnt2d p(l.numbers[k], l.numbers[k + 1]);
                    CHECK(p.Distance(from) + p.Distance(to) == doctest::Approx(from.Distance(to)).epsilon(1e-6));
                }
                ++checked;
            }
        }
        CHECK(checked > 60);
    }
}

TEST_CASE("a cylinder seen from the side has two outlines and no seam") {
    Stage stage;
    stage.add("b1", BRepPrimAPI_MakeCylinder(5, 20).Shape());
    const Asked r = ask(stage, {"b1"}, {front(), top()});
    CHECK(r.view(0).trust == "exact");
    const auto side = r.lines(0);
    // Two circles seen from the edge, each once: the far half lies under the near one; the seam lies in the middle of the picture or is an outline.
    CHECK(count(side, [](const Line& l) { return l.lineClass == 2; }) == 2);
    CHECK(count(side, [](const Line& l) { return l.visible == 0; }) == 0);
    CHECK(count(side, [](const Line& l) { return l.kind == 1 && std::abs(l.numbers[0]) < 1.0 && std::abs(l.numbers[2]) < 1.0; }) == 0);
    REQUIRE(r.view(0).box.has_value());
    CHECK(r.view(0).box->minU == doctest::Approx(-5));
    CHECK(r.view(0).box->maxU == doctest::Approx(5));
    CHECK(r.view(0).box->maxV == doctest::Approx(20));
    // From above: the circle, and the lower one is under it.
    const auto above = r.lines(1);
    CHECK(count(above, [](const Line& l) { return l.kind == 2 || l.kind == 3; }) == above.size());
    CHECK(count(above, [](const Line& l) { return l.visible == 0; }) == 0);
}

TEST_CASE("a leaning tube seen square to its axis: every rim is a straight line, also where something cuts it") {
    // Seen from the front with the axis at a slant on the paper, and in auxiliary views that look square at it from other sides.
    std::size_t rims = 0, round = 0, outside = 0;
    const TopoDS_Shape notched = BRepAlgoAPI_Cut(crossedTube(), BRepPrimAPI_MakeBox(gp_Pnt(-1, 2, -20), 6, 30, 40).Shape()).Shape();
    for (const double lean : {8.0, 19.0, 27.0, 38.0, 52.0, 66.0, 81.0})
        for (const double about : {0.0, 23.0, 57.0, 90.0, 134.0}) {
            gp_Trsf large, tilt, spin;
            large.SetScaleFactor(8);
            tilt.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0)), lean * std::numbers::pi / 180.0);
            Stage stage;
            stage.add("b1", BRepBuilderAPI_Transform(notched, tilt * large, true).Shape());
            const gp_Dir axis = gp_Dir(1, 0, 0).Transformed(tilt);
            spin.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), axis), about * std::numbers::pi / 180.0);
            const gp_Dir towards = gp_Dir(0, -1, 0).Transformed(spin);
            const gp_Vec up = gp_Vec(0, 0, 1) - gp_Vec(towards) * towards.Z(), right = up.Crossed(gp_Vec(towards));
            const gp_Vec2d along = gp_Vec2d(gp_Vec(axis).Dot(right), gp_Vec(axis).Dot(up)).Normalized();
            const Asked seen = ask(stage, {"b1"}, {view(towards, {0, 0, 1})});
            for (const Line& l : seen.lines()) {
                if (l.kind == static_cast<std::uint32_t>(Kind::Line)) {
                    const gp_Vec2d a(l.numbers[0], l.numbers[1]), b(l.numbers[2], l.numbers[3]), d = b - a;
                    if (d.Magnitude() < 1e-3 || std::abs(d.Normalized().Dot(along)) > 1e-6) continue;
                    // Across the axis: a rim. It stays inside the tube.
                    ++rims;
                    if (std::max(std::abs(a.Crossed(along)), std::abs(b.Crossed(along))) > 80.0 + 1e-6) ++outside;
                } else if ((l.kind == static_cast<std::uint32_t>(Kind::Ellipse) || l.kind == static_cast<std::uint32_t>(Kind::EllipseArc)) && l.numbers.at(5) < 1e-3) {
                    ++round;
                }
            }
        }
    CHECK(rims > 100);
    CHECK(round == 0);
    CHECK(outside == 0);
}

TEST_CASE("hidden lines and smooth edges come only when they are asked for") {
    Stage stage;
    stage.add("b1", BRepAlgoAPI_Cut(BRepPrimAPI_MakeBox(40, 30, 10).Shape(), BRepPrimAPI_MakeBox(gp_Pnt(10, 10, -1), 20, 10, 5).Shape()).Shape());
    const Asked r = ask(stage, {"b1"}, {top(true), top(false)});
    CHECK(r.view(0).count == 12);
    CHECK(r.view(1).count == 4);
    const Json file = fixture("worktop");
    model::Model m;
    REQUIRE(syncModel(m, file["document"], 1).header["outcome"] == "ok");
    protocol::DrawingViewsCommand command;
    command.bodies = file["requests"]["views"]["bodies"].get<std::vector<std::string>>();
    command.views = {pictorial(true, true), pictorial(true, false)};
    const Asked plate{drawing::views(command, m.inspectContext("drawing.views", {}))};
    const auto isSmooth = [](const Line& l) { return l.lineClass == 1; };
    CHECK(count(plate.lines(0), isSmooth) > 0);
    CHECK(count(plate.lines(1), isSmooth) == 0);
    CHECK(static_cast<std::size_t>(plate.view(0).count - plate.view(1).count) == count(plate.lines(0), isSmooth));
}

TEST_CASE("a hidden line under several visible ones together is left out") {
    drawing::Piece low, first, second;
    const auto line = [](drawing::Piece& p, double from, double to, bool visible) {
        p.curve.kind = Kind::Line;
        p.curve.start = gp_Pnt2d(from, 3);
        p.curve.end = gp_Pnt2d(to, 3);
        p.visible = visible;
    };
    line(low, 0, 10, false);
    line(first, 6, -1, true);
    line(second, 6, 12, true);
    std::vector<drawing::Piece> all{low, first, second};
    // Stopped: nothing is taken out.
    CHECK_FALSE(drawing::dropCovered(all, [] { return true; }));
    CHECK(all.size() == 3);
    CHECK(drawing::dropCovered(all));
    CHECK(all.size() == 2);
    line(second, 6.01, 12, true);
    all = {low, first, second};
    drawing::dropCovered(all);
    CHECK(all.size() == 3);

    const auto arc = [](drawing::Piece& p, double from, double to, bool visible) {
        p.curve.kind = Kind::Arc;
        p.curve.center = gp_Pnt2d(1, 1);
        p.curve.radius = 5;
        p.curve.start = gp_Pnt2d(1 + 5 * std::cos(from), 1 + 5 * std::sin(from));
        p.curve.end = gp_Pnt2d(1 + 5 * std::cos(to), 1 + 5 * std::sin(to));
        p.visible = visible;
    };
    // Across the place where the angle starts again.
    arc(low, -0.5, 0.5, false);
    arc(first, 6.0, 0.1, true);
    arc(second, 0.1, 2.0, true);
    first.curve.start = gp_Pnt2d(1 + 5 * std::cos(-0.6), 1 + 5 * std::sin(-0.6));
    all = {low, first, second};
    drawing::dropCovered(all);
    CHECK(all.size() == 2);
    arc(second, 0.1, 0.4, true);
    all = {low, first, second};
    drawing::dropCovered(all);
    CHECK(all.size() == 3);
}

TEST_CASE("the same body at several places is drawn at each of them") {
    Stage stage;
    stage.add("b1", BRepPrimAPI_MakeBox(10, 10, 10).Shape());
    protocol::DrawingViewsCommand c;
    c.bodies = {"b1", "b1", "b1"};
    c.views = {top()};
    c.at.emplace();
    for (const double x : {0.0, 30.0, 60.0}) {
        protocol::OccurrencePlace p;
        p.move = {x, 0, 0};
        p.turn = {0, 0, 0, 1};
        c.at->push_back(p);
    }
    const Asked r{drawing::views(c, stage.context())};
    const auto lines = r.lines();
    CHECK(lines.size() == 12);
    for (std::uint32_t entry = 0; entry < 3; ++entry) CHECK(count(lines, [&](const Line& l) { return l.entry == entry; }) == 4);
    CHECK(r.answer.message.names.size() == 4);
    REQUIRE(r.view().box.has_value());
    CHECK(r.view().box->maxU == doctest::Approx(70));
}

// ------------------------------------------------------------------------------------------------ where the kernel needs help

TEST_CASE("two equal curves over each other are one line") {
    // The hole leaves the same two curves in the upper and in the lower wall of the tube. Compared as they are, they fall into hundreds of short pieces.
    Stage stage;
    stage.add("b1", crossedTube());
    const Asked r = ask(stage, {"b1"}, {top()});
    CHECK(r.view().trust == "exact");
    CHECK(r.view().count < 60);
    // Through the hole one sees through: its curve is visible once, as a circle seen from above.
    double around = 0.0;
    for (const Line& l : r.lines())
        if (l.visible && l.kind == 6) around += 1.0;
    CHECK(around >= 1.0);
}

TEST_CASE("what a freeform body leaves visible is not behind it") {
    for (const auto& [name, shape] : {std::pair<const char*, TopoDS_Shape>{"vase", vase()}, {"crooked vase", crookedVase()}, {"cable", cable()}}) {
        CAPTURE(name);
        Stage stage;
        stage.add("b1", shape);
        const Asked r = ask(stage, {"b1"}, kAll);
        for (std::size_t i = 0; i < kAll.size(); ++i) {
            CAPTURE(i);
            CHECK(r.view(i).trust != "none");
            CHECK(r.view(i).count > 3);
        }
        for (const auto& [towards, right] : {std::pair(gp_Dir(0, 0, 1), gp_Dir(1, 0, 0)), {gp_Dir(0, -1, 0), gp_Dir(1, 0, 0)}, {gp_Dir(-1, 0, 0), gp_Dir(0, -1, 0)}, {gp_Dir(1, -1, 1), gp_Dir(1, 1, 0)}})
            CHECK(wronglyVisible(shape, {towards, right}) < 2.0);
        // Outlines of freeform faces are always pointed out, also when the hidden ones were not asked for.
        const Asked seen = ask(stage, {"b1"}, {top(false)});
        CHECK(seen.view().trust == "doubtful");
        REQUIRE(seen.view().doubts.size() == 1);
        CHECK(seen.view().doubts[0].reason == "freeformOutline");
        CHECK(seen.view().doubts[0].count > 0);
        CHECK(seen.view().doubts[0].entries == std::vector<std::int64_t>{0});
    }
}

// ------------------------------------------------------------------------------------------------ what a view says about itself

TEST_CASE("bodies that cannot be drawn are named and the others still come") {
    Stage stage;
    stage.add("b1", BRepPrimAPI_MakeBox(10, 10, 10).Shape());
    stage.addMesh("b2");
    TopoDS_Compound empty;
    BRep_Builder().MakeCompound(empty);
    stage.add("b4", empty);
    const Asked r = ask(stage, {"b2", "b1", "gone", "b4"}, {top()});
    CHECK(r.view().trust == "doubtful");
    CHECK(r.view().count == 4);
    REQUIRE(r.view().leftOut.size() == 3);
    CHECK(r.view().leftOut[0].entry == 0);
    CHECK(r.view().leftOut[0].reason == "mesh");
    CHECK(r.view().leftOut[1].entry == 2);
    CHECK(r.view().leftOut[1].reason == "notBuilt");
    CHECK(r.view().leftOut[2].entry == 3);
    CHECK(r.view().leftOut[2].reason == "failed");
    REQUIRE(r.view().doubts.size() == 1);
    CHECK(r.view().doubts[0].reason == "bodyLeftOut");
    CHECK(r.view().doubts[0].count == 3);
    CHECK(r.view().doubts[0].entries == std::vector<std::int64_t>{0, 2, 3});

    const Asked nothing = ask(stage, {"b2"}, {top(), front()});
    for (std::size_t i = 0; i < 2; ++i) {
        CHECK(nothing.view(i).trust == "none");
        CHECK(nothing.view(i).count == 0);
        CHECK_FALSE(nothing.view(i).box.has_value());
    }
}

TEST_CASE("a view that takes too long has no lines and says so, the call still succeeds") {
    Stage stage;
    std::vector<std::string> bodies;
    for (int i = 0; i < 12; ++i) {
        bodies.push_back("b" + std::to_string(i));
        stage.add(bodies.back(), moved(vase(), 5.0 * i, 3.0 * i, 0));
    }
    const Asked r = ask(stage, bodies, {pictorial()}, 1);
    CHECK(r.view().trust == "none");
    CHECK(r.view().count == 0);
    CHECK_FALSE(r.view().box.has_value());
    REQUIRE_FALSE(r.view().doubts.empty());
    CHECK(r.view().doubts.back().reason == "timeLimit");
    CHECK(r.view().doubts.back().count >= 1);
}

TEST_CASE("too many faces are not even begun") {
    // One body of 1000 small boxes, 9 times: 54 000 faces.
    TopoDS_Compound many;
    BRep_Builder builder;
    builder.MakeCompound(many);
    for (int i = 0; i < 1000; ++i) builder.Add(many, BRepPrimAPI_MakeBox(gp_Pnt(2.0 * i, 0, 0), 1, 1, 1).Shape());
    Stage stage;
    stage.add("b1", many);
    protocol::DrawingViewsCommand c;
    c.bodies.assign(9, "b1");
    c.views = {top()};
    c.at.emplace();
    for (int i = 0; i < 9; ++i) {
        protocol::OccurrencePlace p;
        p.move = {0, 5.0 * i, 0};
        p.turn = {0, 0, 0, 1};
        c.at->push_back(p);
    }
    const Asked r{drawing::views(c, stage.context())};
    CHECK(r.view().trust == "none");
    REQUIRE(r.view().doubts.size() == 1);
    CHECK(r.view().doubts[0].reason == "faceLimit");
    CHECK(r.view().doubts[0].count == 54000);
}

TEST_CASE("reading stops at the most curves a view may have") {
    const model::BodyShape box = named(BRepPrimAPI_MakeBox(10, 10, 10).Shape());
    const drawing::BodyNames names(box);
    drawing::Scene scene({{0, box.shape, {}, &names}}, {gp_Dir(1, -1, 1), gp_Dir(1, 1, 0)});
    const drawing::StopCheck never = [] { return false; };
    REQUIRE(scene.load(never));
    REQUIRE(scene.hide(never));
    drawing::Pieces few, all;
    CHECK_FALSE(scene.read(true, true, 11, few, never));
    CHECK(scene.read(true, true, 12, all, never));
    CHECK(all.list.size() == 12);
}

// ------------------------------------------------------------------------------------------------ stopping, repeating

TEST_CASE("stopping works between bodies, between faces and in the whole command") {
    std::vector<model::BodyShape> shapes;
    for (int i = 0; i < 6; ++i) shapes.push_back(named(moved(crossedTube(), 0, 4.0 * i, 25.0 * i)));
    std::vector<std::unique_ptr<drawing::BodyNames>> names;
    std::vector<drawing::PlacedBody> bodies;
    for (std::size_t i = 0; i < shapes.size(); ++i) {
        names.push_back(std::make_unique<drawing::BodyNames>(shapes[i]));
        bodies.push_back({i, shapes[i].shape, {}, names.back().get()});
    }
    const drawing::Eye eye{gp_Dir(1, -1, 1), gp_Dir(1, 1, 0)};
    const drawing::StopCheck never = [] { return false; };
    int loaded = 0;
    drawing::Scene half(bodies, eye);
    CHECK_FALSE(half.load([&] { return loaded >= 2; }, [&] { ++loaded; }));
    CHECK(loaded == 2);

    drawing::Scene scene(bodies, eye);
    REQUIRE(scene.load(never));
    int questions = 0;
    CHECK_FALSE(scene.hide([&] { return ++questions > 5; }));
    CHECK(questions == 6);

    Stage stage;
    std::vector<std::string> ids;
    for (int i = 0; i < 20; ++i) {
        ids.push_back("b" + std::to_string(i));
        stage.add(ids.back(), moved(vase(), 7.0 * i, 3.0 * i, 0));
    }
    protocol::DrawingViewsCommand c;
    c.bodies = ids;
    c.views = kAll;
    const auto start = std::chrono::steady_clock::now();
    const auto ms = [&] { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count(); };
    std::string code;
    try {
        drawing::views(c, stage.context([&] { return ms() > 60.0; }));
    } catch (const EngineError& e) {
        code = e.code();
    }
    CHECK(code == "cancelled");
    CHECK(ms() < 3000.0);
}

TEST_CASE("stopping works while curves between the same ends are compared") {
    // Every copy is turned a little about the place where its curve begins, so every pair looks alike for a long way and none is the same.
    NCollection_Array1<gp_Pnt> poles(1, 7);
    const double at[7][2] = {{0, 0}, {20, -4}, {60, -8}, {70, 40}, {30, 50}, {-8, 20}, {0, 0}};
    for (int i = 1; i <= 7; ++i) poles(i) = gp_Pnt(at[i - 1][0], at[i - 1][1], 0);
    NCollection_Array1<double> knots(1, 5);
    NCollection_Array1<int> mults(1, 5);
    for (int i = 1; i <= 5; ++i) {
        knots(i) = i;
        mults(i) = i == 1 || i == 5 ? 4 : 1;
    }
    const TopoDS_Edge loop = BRepBuilderAPI_MakeEdge(new Geom_BSplineCurve(poles, knots, mults, 3)).Edge();
    const TopoDS_Shape block = BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(BRepBuilderAPI_MakeWire(loop).Wire(), true).Face(), gp_Vec(0, 0, 0.02)).Shape();
    const model::BodyShape body = named(block);
    const drawing::BodyNames names(body);
    std::vector<drawing::PlacedBody> bodies;
    for (int i = 0; i < 1500; ++i) {
        gp_Trsf turn, up;
        turn.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 4e-6 * i);
        up.SetTranslation(gp_Vec(0, 0, 0.05 * i));
        bodies.push_back({static_cast<std::size_t>(i), block.Moved(TopLoc_Location(up * turn)), {}, &names});
    }
    drawing::Scene scene(bodies, {gp_Dir(0, 0, 1), gp_Dir(1, 0, 0)});
    REQUIRE(scene.load([] { return false; }));
    const auto start = std::chrono::steady_clock::now();
    int questions = 0;
    CHECK_FALSE(scene.hide([&] { return ++questions > 100; }));
    CHECK(questions == 101);
    CHECK(std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count() < 1.0);
}

TEST_CASE("several views at once give the same bytes as one after the other, and the bodies stay as they were") {
    // Freeform faces on purpose: the kernel's search for their outlines uses variables of the whole program.
    Stage stage;
    stage.add("b1", vase());
    stage.add("b2", moved(cable(), 20, 10, 60));
    stage.add("b3", moved(crossedTube(), 0, 0, -30));
    const std::vector<std::string> bodies{"b1", "b2", "b3"};
    const auto written = [&] {
        std::ostringstream out;
        for (const std::string& id : bodies) BRepTools::Write(stage.shape(id).shape, out);
        return out.str();
    };
    const std::string before = written();
    std::vector<std::vector<Line>> alone;
    for (const auto& v : kAll) alone.push_back(ask(stage, bodies, {v}).lines());
    for (int round = 0; round < 3; ++round) {
        const Asked together = ask(stage, bodies, kAll);
        for (std::size_t i = 0; i < kAll.size(); ++i) {
            const auto lines = together.lines(i);
            REQUIRE(lines.size() == alone[i].size());
            std::size_t different = 0;
            for (std::size_t k = 0; k < lines.size(); ++k) different += lines[k].numbers != alone[i][k].numbers || lines[k].name != alone[i][k].name || lines[k].visible != alone[i][k].visible;
            CHECK(different == 0);
        }
    }
    CHECK(written() == before);
}

TEST_CASE("the progress of drawing.views counts up and stays below its total") {
    Stage stage;
    std::vector<std::string> ids;
    for (int i = 0; i < 20; ++i) {
        ids.push_back("b" + std::to_string(i));
        stage.add(ids.back(), moved(crossedTube(), 7.0 * i, 0, 0));
    }
    protocol::DrawingViewsCommand c;
    c.bodies = ids;
    c.views = {top(), front()};
    std::vector<std::size_t> steps;
    bool sound = true;
    const auto context = stage.context({}, [&](const std::string& phase, std::int64_t done, std::int64_t total) {
        sound = sound && phase == "bodies" && static_cast<std::size_t>(total) == 80 && done < total && (steps.empty() || static_cast<std::size_t>(done) > steps.back());
        steps.push_back(static_cast<std::size_t>(done));
    });
    const Asked r{drawing::views(c, context)};
    CHECK(sound);
    CHECK(steps.size() > 1);
    CHECK(r.answer.message.revision == 7);
    CHECK(r.answer.message.bodies.size() == 20);
}
