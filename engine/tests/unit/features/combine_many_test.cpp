// Many tools in few booleans: the body is the one the tools give one after the other, with the same names on the same places and the same
// directions, and so are the problem and the tool it belongs to. Checked on the layouts patterns and hole steps make, on those that cannot be
// made together, and on random ones. How few booleans it takes is counted, not timed.
#include "features/combine_many.hpp"
#include "features/hole_ops.hpp"
#include "inspect/inspect_fixture.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/edge_direction.hpp"
#include "naming/face_direction.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepTools.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Geom_Surface.hxx>
#include <NCollection_IndexedMap.hxx>
#include <TopExp.hxx>
#include <TopLoc_Location.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Iterator.hxx>
#include <TopoDS_Shell.hxx>
#include <TopoDS_Solid.hxx>
#include <TopoDS_TShape.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <limits>
#include <map>
#include <numbers>
#include <optional>
#include <random>
#include <sstream>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using features::CombineOp;

namespace {

model::BodyShape named(const TopoDS_Shape& shape, const std::string& prefix) {
    model::BodyShape body;
    body.shape = shape;
    const auto all = [&](TopAbs_ShapeEnum kind, const char* word, std::vector<model::Named>& out) {
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> map;
        TopExp::MapShapes(shape, kind, map);
        for (int i = 1; i <= map.Extent(); ++i) out.push_back({prefix + ":" + word + std::to_string(i), map(i)});
    };
    all(TopAbs_FACE, "face", body.faces);
    all(TopAbs_EDGE, "edge", body.edges);
    all(TopAbs_VERTEX, "vertex", body.vertices);
    return body;
}

struct Case {
    model::BodyShape target;
    std::vector<model::BodyShape> tools;
    void tool(const TopoDS_Shape& shape) { tools.push_back(named(shape, "f3:copy" + std::to_string(tools.size()))); }
};

features::CombineParams paramsOf(std::size_t tool) {
    features::CombineParams p;
    p.step = "f3";
    p.targetId = "b1";
    p.label = "Test";
    p.toolWhat = "tool " + std::to_string(tool + 1);
    return p;
}

// What combine() with one tool after the other gives, every body on the way put in order.
features::InTurn oneByOne(const Case& c, CombineOp op, features::Misses misses) {
    features::InTurn out;
    std::optional<protocol::StepCheck> missed;
    for (std::size_t i = 0; i < c.tools.size(); ++i) {
        features::CombineOutcome made = features::combine(out.body ? *out.body : c.target, c.tools[i], op, paramsOf(i));
        ++out.combines;
        const bool miss = !made.problem && op == CombineOp::Cut && made.unchanged;
        if (made.problem || (miss && misses == features::Misses::Stop)) {
            out.body.reset();
            out.problem = made.problem;
            out.check = made.check;
            out.stoppedAt = i;
            return out;
        }
        if (miss) {
            missed = made.check;
            continue;
        }
        out.body = std::move(made.body);
        // Every body on the way in the order both ways agree on (combineInTurn does the same from three tools on).
        if (c.tools.size() >= 3) features::putInOrder(*out.body, c.target, c.tools);
        out.check = made.check;
    }
    if (!out.body) out.check = missed;
    return out;
}

// The shape as the kernel writes it: the same text is the same shape, down to the order of its wires, edges and faces.
std::string brepOf(const TopoDS_Shape& shape) {
    std::ostringstream out;
    BRepTools::Write(shape, out);
    return out.str();
}

// Every part by its name: where it is and which way it runs.
std::map<std::string, std::vector<double>> partsOf(const model::BodyShape& body) {
    std::map<std::string, std::vector<double>> out;
    const auto add = [&](const std::string& name, const gp_Pnt& at, const gp_XYZ& way) {
        CHECK_MESSAGE(out.emplace(name, std::vector<double>{at.X(), at.Y(), at.Z(), way.X(), way.Y(), way.Z()}).second, "the name " << name << " is there twice");
    };
    for (const model::Named& f : body.faces) {
        const std::optional<gp_Ax1> axis = hc::naming::directedAxis(f);
        add(f.name, model::detail::centreOf(f.shape), axis ? axis->Direction().XYZ() : gp_XYZ(0, 0, 0));
    }
    for (const model::Named& e : body.edges) {
        const TopoDS_Edge edge = hc::naming::directed(e);
        gp_XYZ way(0, 0, 0);
        if (!BRep_Tool::Degenerated(edge)) {
            const TopoDS_Vertex a = TopExp::FirstVertex(edge, true), b = TopExp::LastVertex(edge, true);
            if (!a.IsNull() && !b.IsNull()) way = BRep_Tool::Pnt(b).XYZ() - BRep_Tool::Pnt(a).XYZ();
        }
        add(e.name, model::detail::centreOf(e.shape), way);
    }
    for (const model::Named& v : body.vertices) add(v.name, BRep_Tool::Pnt(TopoDS::Vertex(v.shape)), gp_XYZ(0, 0, 0));
    return out;
}

void checkSame(const model::BodyShape& got, const model::BodyShape& want) {
    const auto a = partsOf(got), b = partsOf(want);
    CHECK(a.size() == b.size());
    for (const auto& [name, place] : b) {
        const auto it = a.find(name);
        if (it == a.end()) {
            FAIL_CHECK("the name " << name << " is missing");
            continue;
        }
        double off = 0.0;
        for (std::size_t i = 0; i < place.size(); ++i) off = std::max(off, std::abs(place[i] - it->second[i]));
        CHECK_MESSAGE(off < 1e-5, name << " is " << off << " off");
    }
    const kernel::ShapeFacts x = kernel::inspectShape(got.shape), y = kernel::inspectShape(want.shape);
    CHECK(x.valid);
    CHECK(x.solidCount == y.solidCount);
    CHECK(x.volume == doctest::Approx(y.volume).epsilon(1e-9));
    const bool sameShape = brepOf(got.shape) == brepOf(want.shape);
    CHECK_MESSAGE(sameShape, "the same parts in another order");
}

// Takes the tools and compares everything with one after the other. How many times combine() ran.
int same(const Case& c, CombineOp op, features::Misses misses = features::Misses::Skip) {
    const features::InTurn got = features::combineInTurn(c.target, c.tools, op, misses, paramsOf), want = oneByOne(c, op, misses);
    CHECK(got.stoppedAt == want.stoppedAt);
    CHECK(got.problem.has_value() == want.problem.has_value());
    if (got.problem && want.problem) CHECK(protocol::toJsonValue(*got.problem).dump() == protocol::toJsonValue(*want.problem).dump());
    CHECK(got.check.has_value() == want.check.has_value());
    if (got.check && want.check) {
        CHECK(got.check->valid == want.check->valid);
        CHECK(got.check->faces == want.check->faces);
        CHECK(got.check->solids == want.check->solids);
        CHECK(got.check->volume == doctest::Approx(want.check->volume).epsilon(1e-9));
    }
    CHECK(got.body.has_value() == want.body.has_value());
    if (got.body && want.body) checkSame(*got.body, *want.body);
    return got.combines;
}

TopoDS_Shape box(double x, double y, double z, double dx, double dy, double dz) { return BRepPrimAPI_MakeBox(gp_Pnt(x, y, z), dx, dy, dz).Shape(); }
TopoDS_Shape rod(double x, double y, double z, double r, double h) { return BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(x, y, z), gp_Dir(0, 0, 1)), r, h).Shape(); }

Case plate(int nx, int ny) {
    Case c;
    c.target = named(box(0, 0, 0, nx * 10.0, ny * 10.0, 5), "f1");
    return c;
}

template <class F>
void grid(int nx, int ny, F&& at) {
    for (int i = 0; i < nx; ++i)
        for (int j = 0; j < ny; ++j) at(i * 10.0 + 5, j * 10.0 + 5);
}

} // namespace

TEST_CASE("combine many: holes, pockets and bosses that lie clear of each other take one boolean") {
    SUBCASE("through holes, flush with both sides and longer") {
        for (const double over : {0.0, 1.0}) {
            Case c = plate(4, 3);
            grid(4, 3, [&](double x, double y) { c.tool(rod(x, y, -over, 2.5, 5 + 2 * over)); });
            CHECK(same(c, CombineOp::Cut) == 1);
        }
    }
    SUBCASE("square pockets") {
        Case c = plate(4, 3);
        grid(4, 3, [&](double x, double y) { c.tool(box(x - 2, y - 3, 3, 4, 6, 2)); });
        CHECK(same(c, CombineOp::Cut) == 1);
    }
    SUBCASE("a hole and its countersink as two tools") {
        Case c = plate(4, 3);
        grid(4, 3, [&](double x, double y) {
            c.tool(rod(x, y, -1, 1.5, 7));
            c.tool(BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(x, y, 3), gp_Dir(0, 0, 1)), 1.0, 3.0, 2.0).Shape());
        });
        CHECK(same(c, CombineOp::Cut) == 2);
    }
    SUBCASE("bosses") {
        Case c = plate(4, 3);
        grid(4, 3, [&](double x, double y) { c.tool(rod(x, y, 4, 2.5, 8)); });
        CHECK(same(c, CombineOp::Join) == 1);
    }
    SUBCASE("a body of two solids") {
        Case c;
        c.target = named(BRepAlgoAPI_Cut(box(0, 0, 0, 60, 20, 5), box(28, -1, -1, 4, 22, 7)).Shape(), "f1");
        for (const double x : {5.0, 15.0, 45.0, 55.0})
            for (const double y : {5.0, 15.0}) c.tool(rod(x, y, 2, 2, 6));
        CHECK(same(c, CombineOp::Cut) == 1);
        CHECK(same(c, CombineOp::Join) == 1);
    }
    SUBCASE("holes through both sides of a hollow box: each wall is in two pieces") {
        Case c;
        c.target = named(BRepAlgoAPI_Cut(box(0, 0, 0, 40, 30, 12), box(-1, 2, 3, 42, 26, 6)).Shape(), "f1");
        grid(4, 3, [&](double x, double y) { c.tool(rod(x, y, -1, 2, 14)); });
        CHECK(same(c, CombineOp::Cut) == 1);
        const features::InTurn made = features::combineInTurn(c.target, c.tools, CombineOp::Cut, features::Misses::Skip, paramsOf);
        REQUIRE(made.body);
        CHECK(std::count_if(made.body->faces.begin(), made.body->faces.end(), [](const model::Named& n) { return n.name.find('#') != std::string::npos; }) == 24);
    }
    SUBCASE("tools whose parts are pieces of one name are told apart from pieces made here") {
        Case c;
        c.target = named(BRepAlgoAPI_Cut(box(0, 0, 0, 40, 30, 12), box(-1, 2, 3, 42, 26, 6)).Shape(), "f1");
        grid(4, 3, [&](double x, double y) { c.tool(rod(x, y, -1, 2, 14)); });
        for (std::size_t i = 0; i < c.tools.size(); ++i)
            for (auto* list : {&c.tools[i].faces, &c.tools[i].edges, &c.tools[i].vertices})
                for (std::size_t k = 0; k < list->size(); ++k) (*list)[k].name = std::string("f2:") + (list == &c.tools[i].faces ? "f" : list == &c.tools[i].edges ? "e" : "v") + std::to_string(k) + "#" + std::to_string(i + 1);
        CHECK(same(c, CombineOp::Cut) >= 12);
    }
    SUBCASE("two tools are taken in turn") {
        Case c = plate(2, 1);
        grid(2, 1, [&](double x, double y) { c.tool(rod(x, y, -1, 2, 7)); });
        CHECK(same(c, CombineOp::Cut) == 2);
    }
}

TEST_CASE("combine many: tools that miss the body are left out, also those that only touch it, or the first of them ends it") {
    Case c;
    c.target = named(BRepAlgoAPI_Cut(box(0, 0, 0, 50, 40, 5), box(30, 20, -1, 30, 30, 7)).Shape(), "f1");
    int missing = 0;
    grid(5, 4, [&](double x, double y) {
        missing += x > 30 && y > 20;
        // Those of the first row stand on the top and cut nothing away.
        c.tool(rod(x, y, y < 10 ? 5.0 : 2.0, 2, 10));
    });
    REQUIRE(missing == 4);
    CHECK(same(c, CombineOp::Cut) == 2);
    // Ended by the first tool; by one in the middle: once together, the tools before it, then it alone.
    same(c, CombineOp::Cut, features::Misses::Stop);
    Case late = plate(5, 4);
    grid(5, 4, [&](double x, double y) { late.tool(rod(x, y, x > 30 && y > 30 ? 5.0 : 2.0, 2, 10)); });
    CHECK(same(late, CombineOp::Cut, features::Misses::Stop) == 3);
}

TEST_CASE("combine many: a tool that divides an edge is taken alone, without a boolean in vain") {
    SUBCASE("slots that cut the faces into strips") {
        Case c = plate(10, 2);
        for (int i = 0; i < 9; ++i) c.tool(box(i * 10.0 + 9, -1, 3, 2, 22, 3));
        CHECK(same(c, CombineOp::Cut) == 9);
    }
    SUBCASE("notches in an edge") {
        for (const double over : {0.0, 1.0}) {
            Case c = plate(10, 2);
            for (int i = 0; i < 9; ++i) c.tool(rod(i * 10.0 + 10, 0, -over, 2, 5 + 2 * over));
            CHECK(same(c, CombineOp::Cut) == 9);
        }
    }
    SUBCASE("ribs across the edge of a round plate") {
        Case c;
        c.target = named(BRepAlgoAPI_Cut(rod(0, 0, 0, 30, 5), box(0, -40, -1, 40, 80, 7)).Shape(), "f1");
        for (int i = 0; i < 7; ++i) {
            const double a = (100.0 + 25.0 * i) * std::numbers::pi / 180.0;
            c.tool(rod(30 * std::cos(a), 30 * std::sin(a), -1, 2, 7));
        }
        CHECK(same(c, CombineOp::Cut) == 7);
    }
    SUBCASE("one notch among many holes: the holes before, the notch, the holes after") {
        Case c = plate(6, 4);
        grid(6, 4, [&](double x, double y) { c.tool(rod(x, x > 30 && x < 40 && y < 10 ? 0 : y, -1, 2, 7)); });
        CHECK(same(c, CombineOp::Cut) == 3);
    }
}

TEST_CASE("combine many: what divides a face but no edge, overlaps or fails costs little more than one after the other") {
    SUBCASE("rings that cut a disc out of the top") {
        Case c = plate(6, 3);
        grid(6, 3, [&](double x, double y) { c.tool(BRepAlgoAPI_Cut(rod(x, y, 3, 4, 4), rod(x, y, 2, 2, 6)).Shape()); });
        CHECK(same(c, CombineOp::Cut) == 18 + 1);
    }
    SUBCASE("a row of tools that all touch the next") {
        Case c = plate(10, 2);
        for (int i = 0; i < 9; ++i) c.tool(rod(i * 3.0 + 10, 10, -1, 2, 7));
        CHECK(same(c, CombineOp::Cut) == 9);
    }
    SUBCASE("a boss beside the body, and one inside it") {
        Case c = plate(4, 3);
        grid(4, 3, [&](double x, double y) { c.tool(rod(x, y, 4, 2.5, 8)); });
        Case beside = c, inside = c;
        beside.tool(rod(200, 0, 0, 2, 5));
        CHECK(same(beside, CombineOp::Join) <= 13);
        inside.tools[5] = named(rod(15, 25, 1, 2, 2), "f3:copy5");
        CHECK(same(inside, CombineOp::Join) <= 6);
    }
    SUBCASE("nothing is reached, and nothing is left") {
        Case c = plate(2, 2);
        for (int i = 0; i < 8; ++i) c.tool(rod(i * 10.0, 100, 0, 2, 5));
        CHECK(same(c, CombineOp::Cut) == 2);
        c.tools.clear();
        for (int i = 0; i < 8; ++i) c.tool(box(-1 + i * 100.0, -1, -1, 22, 22, 7));
        same(c, CombineOp::Cut);
    }
    SUBCASE("no tool at all") {
        const features::InTurn none = features::combineInTurn(plate(1, 1).target, {}, CombineOp::Cut, features::Misses::Skip, paramsOf);
        CHECK_FALSE(none.body);
        CHECK_FALSE(none.stoppedAt);
    }
}

TEST_CASE("combine many: names given twice among the tools do not hide the tool that ends it") {
    // The second tool stands on the top and cuts nothing; the third has the names of the first, which nobody sees when the second ends it.
    Case c = plate(4, 3);
    grid(4, 3, [&](double x, double y) { c.tool(rod(x, y, x < 10 && y > 10 && y < 20 ? 5.0 : 2.0, 2, 10)); });
    c.tools[2] = named(c.tools[2].shape, "f3:copy0");
    same(c, CombineOp::Cut, features::Misses::Stop);
}

TEST_CASE("combine many: random tools on bodies of several kinds") {
    int combines = 0, tools = 0;
    for (unsigned seed = 1; seed <= 40; ++seed) {
        CAPTURE(seed);
        std::mt19937 random(seed);
        const auto pick = [&](double lo, double hi) { return lo + (hi - lo) * (static_cast<double>(random()) / 4294967296.0); };
        Case c;
        switch (seed % 4) {
        case 0: c.target = named(box(0, 0, 0, 60, 60, 12), "f1"); break;
        case 1: c.target = named(rod(30, 30, 0, 32, 12), "f1"); break;
        case 2: c.target = named(BRepAlgoAPI_Cut(box(0, 0, 0, 60, 60, 12), rod(30, 30, -1, 9, 14)).Shape(), "f1"); break;
        default: c.target = named(BRepAlgoAPI_Fuse(box(0, 0, 0, 60, 60, 6), box(10, 10, 6, 40, 40, 6)).Shape(), "f1"); break;
        }
        const int kind = static_cast<int>(random() % 5), side = seed % 3 == 0 ? 5 : 3;
        const double pitch = 60.0 / side;
        for (int i = 0; i < side; ++i)
            for (int j = 0; j < side; ++j) {
                const double shift = seed % 5 == 0 ? 3.0 : 0.6, x = (i + 0.5) * pitch + pick(-shift, shift), y = (j + 0.5) * pitch + pick(-shift, shift), z = pick(2, 10), r = pick(1, 3.5);
                switch (kind == 4 ? static_cast<int>(random() % 4) : kind) {
                case 0: c.tool(rod(x, y, z, r, 15)); break;
                case 1: c.tool(box(x - r, y - r, z, 2 * r, 2 * r, 15)); break;
                case 2: c.tool(BRepPrimAPI_MakeSphere(gp_Pnt(x, y, 12), r).Shape()); break;
                default: c.tool(BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(x, y, z), gp_Dir(0, 0, 1)), r, 0.5 * r, 15).Shape()); break;
                }
            }
        for (const CombineOp op : {CombineOp::Cut, CombineOp::Join}) {
            combines += same(c, op, seed % 2 == 0 ? features::Misses::Stop : features::Misses::Skip);
            tools += side * side;
        }
    }
    MESSAGE(combines << " booleans for " << tools << " tools");
    CHECK(combines < tools * 3 / 4);
}

TEST_CASE("combine many: random holes of the hole step in flat and curved faces") {
    int combines = 0, tools = 0;
    for (unsigned seed = 1; seed <= 16; ++seed) {
        CAPTURE(seed);
        std::mt19937 random(seed);
        const auto pick = [&](double lo, double hi) { return lo + (hi - lo) * (static_cast<double>(random()) / 4294967296.0); };
        features::hole::Spec spec;
        spec.holeType = seed % 3 == 0 ? "simple" : seed % 3 == 1 ? "counterbore" : "countersink";
        spec.diameter = pick(2, 4);
        spec.counterboreDiameter = spec.countersinkDiameter = spec.diameter + 2;
        spec.counterboreDepth = 4;
        spec.countersinkAngle = 90;
        if (random() % 2 == 0) spec.throughAll = true;
        else spec.depth = pick(6, 9);
        if (spec.depth && random() % 2 == 0) spec.tipAngle = 118;
        Case c;
        const bool curved = seed % 4 >= 2;
        // Curved: a rod that lies along x with its top at z 12; its seam runs along the side (y) or the top (z), where the holes divide it.
        if (!curved) c.target = named(box(0, 0, 0, 50, 40, 12), "f1");
        else c.target = named(BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 20, -18), gp_Dir(1, 0, 0), seed % 4 == 2 ? gp_Dir(0, 1, 0) : gp_Dir(0, 0, 1)), 30, 50).Shape(), "f1");
        const double shift = seed % 5 == 0 ? 4.0 : 1.0;
        int k = 0;
        for (int i = 0; i < 5; ++i)
            for (int j = 0; j < (curved ? 2 : 4); ++j) {
                features::hole::Site site{"p" + std::to_string(++k), gp_Pnt(i * 10.0 + 5 + pick(-shift, shift), (curved ? j * 12.0 + 14 : j * 10.0 + 5) + pick(-shift, shift), 12), gp_Dir(0, 0, -1), gp_Dir(1, 0, 0)};
                const double through = spec.throughAll ? features::hole::throughLength(c.target.shape, site, spec) : 0.0;
                features::hole::ToolBuild made = features::hole::buildTool(spec, site, through, "f3", "Test");
                REQUIRE(made.body);
                c.tools.push_back(std::move(*made.body));
            }
        combines += same(c, CombineOp::Cut, features::Misses::Stop);
        tools += static_cast<int>(c.tools.size());
    }
    MESSAGE(combines << " booleans for " << tools << " holes");
    CHECK(combines < tools / 2);
}

TEST_CASE("combine many: a cancel ends it with the code of a cancel") {
    Case c = plate(4, 3);
    grid(4, 3, [&](double x, double y) { c.tool(rod(x, y, -1, 2.5, 7)); });
    int polls = 0, at = std::numeric_limits<int>::max();
    const auto polled = [&](std::size_t i) {
        features::CombineParams p = paramsOf(i);
        p.cancelled = [&] { return ++polls >= at; };
        return p;
    };
    REQUIRE(features::combineInTurn(c.target, c.tools, CombineOp::Cut, features::Misses::Skip, polled).body);
    const int all = polls;
    for (const int when : {1, all / 4, all / 2, all - 1}) {
        CAPTURE(when);
        polls = 0;
        at = when;
        try {
            (void)features::combineInTurn(c.target, c.tools, CombineOp::Cut, features::Misses::Skip, polled);
            FAIL("not cancelled");
        } catch (const EngineError& e) {
            CHECK(e.code() == "cancelled");
        }
    }
}

TEST_CASE("combine many: a pattern of 400 holes through the engine") {
    const Json plateStep{{"id", "f3"}, {"type", "box"}, {"name", "f3"}, {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"center", {{"x", 100.0}, {"y", 200.0}}},
                         {"width", mm(200)}, {"depth", mm(200)}, {"height", mm(5)}, {"operation", "newBody"}, {"body", "b2"}};
    const Json hole{{"id", "f4"}, {"type", "cylinder"}, {"name", "f4"}, {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"center", {{"x", 5.0}, {"y", 105.0}}},
                    {"diameter", mm(5)}, {"height", mm(5)}, {"operation", "cut"}, {"body", "b2"}};
    const Json pattern{{"id", "f5"}, {"type", "pattern"}, {"name", "f5"}, {"component", "root"}, {"source", "steps"}, {"objects", {"f4"}}, {"layout", "rectangular"},
                       {"direction1", {{"kind", "originAxis"}, {"axis", "x"}}}, {"direction2", {{"kind", "originAxis"}, {"axis", "y"}}}, {"count1", {{"value", 20}}}, {"count2", {{"value", 20}}},
                       {"distribution", "spacing"}, {"spacing1", mm(10)}, {"spacing2", mm(10)}, {"operation", "cut"}, {"body", "b2"}};
    InspectClient c;
    const auto t0 = std::chrono::steady_clock::now();
    const Reply r = c.sync(boxDocument(Json::array({plateStep, hole, pattern}), Json::array({body("b2", "f3")})));
    MESSAGE("400 holes: " << std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count() << " ms, the pattern " << stepResult(r, "f5")["ms"].get<double>() << " ms");
    REQUIRE_MESSAGE(r.header["outcome"] == "ok", stepResult(r, "f5").dump());
    CHECK(bodyResult(r, "b2")["faces"].size() == 406);
    CHECK(bodyResult(r, "b2")["volume"].get<double>() == doctest::Approx(200.0 * 200.0 * 5.0 - 400.0 * std::numbers::pi * 6.25 * 5.0).epsilon(1e-9));
}

namespace {

// The same body with its parts in another order, as another way of making it could give them: the faces of the shell backwards, and in every
// face that did not come in unchanged with the target or a tool the wires backwards and each wire starting at its second edge. The names move onto the new faces.
model::BodyShape shuffled(const model::BodyShape& body, const Case& given) {
    NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> keep;
    TopExp::MapShapes(given.target.shape, TopAbs_FACE, keep);
    for (const model::BodyShape& tool : given.tools) TopExp::MapShapes(tool.shape, TopAbs_FACE, keep);
    const auto childrenOf = [](const TopoDS_Shape& s) {
        std::vector<TopoDS_Shape> out;
        for (TopoDS_Iterator it(s, false, false); it.More(); it.Next()) out.push_back(it.Value());
        return out;
    };
    BRep_Builder b;
    std::map<const TopoDS_TShape*, TopoDS_Shape> faces;
    const auto faceOf = [&](const TopoDS_Shape& used) {
        const TopoDS_Shape face = used.Located(TopLoc_Location()).Oriented(TopAbs_FORWARD);
        if (keep.Contains(face)) return used;
        TopLoc_Location at;
        const occ::handle<Geom_Surface>& surface = BRep_Tool::Surface(TopoDS::Face(face), at);
        TopoDS_Face out;
        b.MakeFace(out, surface, at, BRep_Tool::Tolerance(TopoDS::Face(face)));
        std::vector<TopoDS_Shape> wires = childrenOf(face);
        std::reverse(wires.begin(), wires.end());
        for (const TopoDS_Shape& w : wires) {
            std::vector<TopoDS_Shape> edges = childrenOf(w.Located(TopLoc_Location()).Oriented(TopAbs_FORWARD));
            if (edges.size() > 1) std::rotate(edges.begin(), edges.begin() + 1, edges.end());
            TopoDS_Wire wire;
            b.MakeWire(wire);
            for (const TopoDS_Shape& e : edges) b.Add(wire, e);
            wire.Closed(w.Closed());
            b.Add(out, wire.Located(w.Location()).Oriented(w.Orientation()));
        }
        faces[face.TShape().get()] = out;
        return TopoDS_Shape(out).Located(used.Location()).Oriented(used.Orientation());
    };
    REQUIRE(body.shape.ShapeType() == TopAbs_SOLID);
    TopoDS_Solid solid;
    b.MakeSolid(solid);
    for (const TopoDS_Shape& shell : childrenOf(body.shape.Located(TopLoc_Location()).Oriented(TopAbs_FORWARD))) {
        std::vector<TopoDS_Shape> list = childrenOf(shell.Located(TopLoc_Location()).Oriented(TopAbs_FORWARD));
        std::reverse(list.begin(), list.end());
        TopoDS_Shell s;
        b.MakeShell(s);
        for (const TopoDS_Shape& f : list) b.Add(s, faceOf(f));
        s.Closed(shell.Closed());
        b.Add(solid, s.Located(shell.Location()).Oriented(shell.Orientation()));
    }
    model::BodyShape out = body;
    out.shape = TopoDS_Shape(solid).Located(body.shape.Location()).Oriented(body.shape.Orientation());
    for (model::Named& n : out.faces)
        if (const auto it = faces.find(n.shape.TShape().get()); it != faces.end()) n.shape = it->second.Located(n.shape.Location()).Oriented(n.shape.Orientation());
    return out;
}

Json primitive(const std::string& id, const std::string& type, const std::string& plane, double x, double y, Json sizes, const std::string& operation) {
    Json j{{"id", id}, {"type", type}, {"name", id}, {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", plane}}}, {"center", {{"x", x}, {"y", y}}},
           {"operation", operation}, {"body", "b1"}};
    for (auto it = sizes.begin(); it != sizes.end(); ++it) j[it.key()] = it.value();
    return j;
}

} // namespace

TEST_CASE("combine many: the same parts in another order come out as one shape, in the order of the faces they come from") {
    for (const bool pockets : {false, true}) {
        CAPTURE(pockets);
        Case c = plate(4, 3);
        grid(4, 3, [&](double x, double y) { c.tool(pockets ? box(x - 2, y - 3, 3, 4, 6, 3) : rod(x, y, -1, 2.5, 7)); });
        const features::InTurn made = features::combineInTurn(c.target, c.tools, CombineOp::Cut, features::Misses::Skip, paramsOf);
        REQUIRE(made.body);
        model::BodyShape other = shuffled(*made.body, c);
        const bool shuffledDiffers = brepOf(other.shape) != brepOf(made.body->shape);
        CHECK(shuffledDiffers);
        features::putInOrder(other, c.target, c.tools);
        const bool ordered = brepOf(other.shape) == brepOf(made.body->shape);
        CHECK(ordered);
        CHECK(kernel::inspectShape(other.shape).valid);
        checkSame(other, *made.body);
        // The top of the plate keeps the order of its outer wire as it came in; the holes or pockets follow by name.
        const auto wiresOf = [](const model::BodyShape& b, const std::string& face) {
            std::vector<std::vector<TopoDS_Shape>> out;
            for (const model::Named& n : b.faces)
                if (n.name == face)
                    for (TopoDS_Iterator w(n.shape.Located(TopLoc_Location()).Oriented(TopAbs_FORWARD), false, false); w.More(); w.Next()) {
                        out.emplace_back();
                        for (TopoDS_Iterator e(w.Value().Located(TopLoc_Location()).Oriented(TopAbs_FORWARD), false, false); e.More(); e.Next()) out.back().push_back(e.Value());
                    }
            return out;
        };
        for (const model::Named& f : c.target.faces) {
            const auto before = wiresOf(c.target, f.name), after = wiresOf(*made.body, f.name);
            if (after.size() < 2) continue;
            CAPTURE(f.name);
            REQUIRE(before.size() == 1);
            REQUIRE(after.front().size() == before.front().size());
            for (std::size_t i = 0; i < before.front().size(); ++i) CHECK(after.front()[i].IsEqual(before.front()[i]));
        }
    }
}

TEST_CASE("combine many: a body made both ways is the same shape, also after the steps that follow it") {
    // A rod with blind holes across its wall in two rows (a place left out), then a slab joined along it whose face holds the rod's seam. The
    // holes change the side of the rod in one boolean together and in six one after the other. Before the parts were put in order the outer
    // wire of the side started at another edge, and a fillet of 0.3 mm where the slab meets the side (the edge ends on the seam) failed
    // cleanly on the one shape and crashed the kernel on the other. The fillet is not built here: a crash would end the whole test program.
    Json pattern{{"id", "f7"}, {"type", "pattern"}, {"name", "f7"}, {"component", "root"}, {"source", "steps"}, {"objects", {"f6"}}, {"layout", "rectangular"},
                 {"direction1", {{"kind", "originAxis"}, {"axis", "z"}}}, {"count1", {{"value", 4}}}, {"distribution", "spacing"}, {"spacing1", mm(20)},
                 {"direction2", {{"kind", "originAxis"}, {"axis", "y"}}}, {"count2", {{"value", 2}}}, {"spacing2", mm(7)}, {"skipped", Json::array({{{"index1", 1}}})},
                 {"operation", "cut"}, {"body", "b1"}};
    const Json steps = Json::array({primitive("f1", "cylinder", "xy", -2, 0, {{"diameter", mm(24)}, {"height", mm(80)}}, "newBody"),
                                    primitive("f6", "cylinder", "yz", 6, 10, {{"diameter", mm(4)}, {"height", mm(12)}}, "cut"), pattern,
                                    primitive("f20", "box", "xz", 0, 0, {{"width", mm(28)}, {"depth", mm(80)}, {"height", mm(4)}}, "join")});
    using Ways = model::Model::InTurn;
    for (const std::size_t upTo : {std::size_t{3}, std::size_t{4}}) {
        CAPTURE(upTo);
        Json timeline = Json::array();
        for (std::size_t i = 0; i < upTo; ++i) timeline.push_back(steps[i]);
        const Json doc = document(timeline, Json::array({body("b1", "f1")}));
        std::vector<std::string> shapes;
        for (const Ways way : {Ways::Always, Ways::Never, Ways::WhereNeeded}) {
            model::Model m;
            m.combineInTurn(way);
            const Reply r = syncModel(m, doc, 1);
            REQUIRE(r.header["outcome"] == "ok");
            const inspect::InspectContext context = m.inspectContext("test", [] { return false; });
            const model::BodyShape& shape = *context.solid("b1").shape;
            CHECK(kernel::inspectShape(shape.shape).valid);
            shapes.push_back(brepOf(shape.shape));
        }
        const bool fastSame = shapes[1] == shapes[0], asNeededSame = shapes[2] == shapes[0];
        CHECK(fastSame);
        CHECK(asNeededSame);
    }
}
