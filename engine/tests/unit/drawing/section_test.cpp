// drawing.section: what a cut leaves of bodies, against sizes worked out by hand and against the kernel's own section of the uncut body; where it steps, what stays whole
// and hides the hatching, bodies opened at pockets, what a section says about itself, stopping, and that the bodies stay as they were.
#include "drawing/commands.hpp"
#include "drawing/outline.hpp"
#include "drawing/section_cut.hpp"
#include "inspect/inspect_context.hpp"
#include "inspect/inspect_geometry.hpp"
#include "model/shape_tools.hpp"
#include "timeline_support.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAlgoAPI_Common.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_Copy.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepOffsetAPI_ThruSections.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepTools.hxx>
#include <Geom2d_BSplineCurve.hxx>
#include <IntCurvesFace_ShapeIntersector.hxx>
#include <NCollection_Array1.hxx>
#include <NCollection_IndexedMap.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Lin.hxx>
#include <gp_Pln.hxx>
#include <gp_Trsf.hxx>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <fstream>
#include <functional>
#include <map>
#include <numbers>
#include <sstream>
#include <utility>

using namespace hc;
using namespace hc::testing;

namespace {

constexpr double kPi = std::numbers::pi;

// ------------------------------------------------------------------------------------------------ bodies

model::BodyShape named(const TopoDS_Shape& shape) {
    model::BodyShape body;
    body.shape = shape;
    const auto all = [&](TopAbs_ShapeEnum kind, const char* prefix, std::vector<model::Named>& out) {
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> parts;
        TopExp::MapShapes(shape, kind, parts);
        for (int i = 1; i <= parts.Extent(); ++i) out.push_back({prefix + std::to_string(i), parts(i)});
    };
    all(TopAbs_FACE, "f", body.faces);
    all(TopAbs_EDGE, "e", body.edges);
    all(TopAbs_VERTEX, "v", body.vertices);
    return body;
}

TopoDS_Shape block(double x, double y, double z, double dx, double dy, double dz) { return BRepPrimAPI_MakeBox(gp_Pnt(x, y, z), dx, dy, dz).Shape(); }
TopoDS_Shape rod(double x, double y, double z, double radius, double length) { return BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(x, y, z), gp_Dir(1, 0, 0)), radius, length).Shape(); }
TopoDS_Shape minus(const TopoDS_Shape& a, const TopoDS_Shape& b) { return BRepAlgoAPI_Cut(a, b).Shape(); }

TopoDS_Shape loft(double less) {
    const double rings[4][4] = {{0, 20, 0, 0}, {25, 34, 6, 0}, {50, 16, -4, 0}, {80, 27, 3, 0}};
    BRepOffsetAPI_ThruSections through(true, false);
    for (const auto& r : rings) through.AddWire(BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(r[2], r[3], r[0]), gp_Dir(0, 0, 1)), r[1] - less)).Edge()).Wire());
    through.Build();
    return through.Shape();
}
// A bellied vase with a wall and no floor: freeform faces inside and outside. Each one is a body of its own that shares nothing with the others.
TopoDS_Shape vase() {
    static const TopoDS_Shape one = minus(loft(0), loft(2));
    return BRepBuilderAPI_Copy(one).Shape();
}

class Stage {
public:
    void add(const std::string& id, const TopoDS_Shape& shape) { put(id, named(shape)); }
    void addMesh(const std::string& id) {
        model::BodyShape body;
        body.mesh = std::make_shared<mesh::TriangleMesh>();
        put(id, std::move(body));
    }
    model::BodyShape& shape(const std::string& id) { return bodies_.at(id).first; }
    protocol::BodyResult& info(const std::string& id) { return bodies_.at(id).second.info; }
    inspect::InspectContext context(CancelCheck cancelled = {}, ProgressSink progress = {}) const {
        std::map<std::string, inspect::BuiltBody> built;
        for (const auto& [id, b] : bodies_) built[id] = {id, &b.first, &b.second};
        return inspect::InspectContext("drawing.section", built, 7, {}, std::move(cancelled), std::move(progress));
    }

private:
    void put(const std::string& id, model::BodyShape body) {
        model::MeshedBody display;
        display.info.meshKey = "key of " + id;
        bodies_[id] = {std::move(body), std::move(display)};
    }
    std::map<std::string, std::pair<model::BodyShape, model::MeshedBody>> bodies_;
};

// ------------------------------------------------------------------------------------------------ the command

using Legs = std::vector<protocol::DrawingSectionLeg>;

// Seen from the front, so u is x and v is z; a leg at y = 40 has the distance -40 to the eye.
protocol::DrawingSectionCommand front(std::vector<std::string> bodies, Legs legs, std::vector<std::int64_t> whole = {}) {
    protocol::DrawingSectionCommand c;
    c.bodies = std::move(bodies);
    c.view.towards = {0, -1, 0};
    c.view.up = {0, 0, 1};
    c.view.hidden = false;
    c.view.smooth = true;
    c.along = {1, 0, 0};
    c.legs = std::move(legs);
    if (!whole.empty()) c.whole = std::move(whole);
    return c;
}

struct Line {
    std::uint32_t kind = 0, lineClass = 0, visible = 0, entry = 0;
    std::string name;
    std::vector<double> n;
};

struct Asked {
    model::Answer<protocol::DrawingSectionResult> answer;
    const protocol::DrawingSectionResult& message() const { return answer.message; }

    std::vector<Line> read(const protocol::BufferRef& ref) const {
        std::vector<std::uint32_t> table(static_cast<std::size_t>(ref.byteLength) / 4);
        std::vector<double> numbers(static_cast<std::size_t>(message().view.numbers.byteLength) / 8);
        if (!table.empty()) std::memcpy(table.data(), answer.payload.data() + ref.offset, table.size() * 4);
        if (!numbers.empty()) std::memcpy(numbers.data(), answer.payload.data() + message().view.numbers.offset, numbers.size() * 8);
        REQUIRE(table.size() % 7 == 0);
        std::vector<Line> out;
        for (std::size_t i = 0; i < table.size(); i += 7) {
            REQUIRE(table[i + 5] + table[i + 6] <= numbers.size());
            out.push_back({table[i], table[i + 1], table[i + 2], table[i + 3], message().names.at(table[i + 4]), {numbers.begin() + table[i + 5], numbers.begin() + table[i + 5] + table[i + 6]}});
        }
        return out;
    }
    std::vector<Line> lines() const {
        std::vector<Line> out = read(message().view.table);
        REQUIRE(out.size() == static_cast<std::size_t>(message().view.count));
        return out;
    }
    std::vector<Line> border(const protocol::DrawingArea& area) const {
        const std::vector<Line> all = read(message().borders);
        REQUIRE(static_cast<std::size_t>(area.from + area.count) <= all.size());
        return {all.begin() + area.from, all.begin() + area.from + area.count};
    }
};

Asked ask(const Stage& stage, const protocol::DrawingSectionCommand& command) { return {drawing::section(command, stage.context())}; }

// ------------------------------------------------------------------------------------------------ measuring

using Points = std::vector<std::pair<double, double>>;

// Points along a curve, close enough for areas to a thousandth.
Points points(const Line& l) {
    const std::vector<double>& n = l.n;
    Points out;
    const auto arc = [&](double u, double v, double a, double b, double cosine, double sine, double from, double sweep) {
        for (int i = 0; i <= 720; ++i) {
            const double t = from + sweep * i / 720;
            out.emplace_back(u + a * std::cos(t) * cosine - b * std::sin(t) * sine, v + a * std::cos(t) * sine + b * std::sin(t) * cosine);
        }
    };
    const auto swept = [&](double from, double to) {
        const double s = std::fmod(to - from + 4 * kPi, 2 * kPi);
        return s <= 0 ? s + 2 * kPi : s;
    };
    if (l.kind == 1) out = {{n[0], n[1]}, {n[2], n[3]}};
    if (l.kind == 2) arc(n[0], n[1], n[2], n[2], 1, 0, 0, 2 * kPi);
    if (l.kind == 3) {
        const double from = std::atan2(n[4] - n[1], n[3] - n[0]), to = std::atan2(n[6] - n[1], n[5] - n[0]);
        arc(n[0], n[1], n[2], n[2], 1, 0, from, swept(from, to));
    }
    if (l.kind == 4) arc(n[0], n[1], n[4], n[5], n[2], n[3], 0, 2 * kPi);
    if (l.kind == 5) {
        const auto angle = [&](double u, double v) { return std::atan2((-(u - n[0]) * n[3] + (v - n[1]) * n[2]) / n[5], ((u - n[0]) * n[2] + (v - n[1]) * n[3]) / n[4]); };
        const double from = angle(n[6], n[7]), to = angle(n[8], n[9]);
        arc(n[0], n[1], n[4], n[5], n[2], n[3], from, swept(from, to));
    }
    if (l.kind == 6) {
        const auto poles = static_cast<int>(n[2]), knots = static_cast<int>(n[3]);
        const bool rational = n.size() == static_cast<std::size_t>(4 + 3 * poles + 2 * knots);
        NCollection_Array1<gp_Pnt2d> p(1, poles);
        NCollection_Array1<double> w(1, poles), k(1, knots);
        NCollection_Array1<int> m(1, knots);
        std::size_t at = 4;
        for (int i = 1; i <= poles; ++i, at += 2) p(i) = gp_Pnt2d(n[at], n[at + 1]);
        for (int i = 1; i <= poles; ++i) w(i) = rational ? n[at++] : 1.0;
        for (int i = 1; i <= knots; ++i) k(i) = n[at++];
        for (int i = 1; i <= knots; ++i) m(i) = static_cast<int>(n[at++]);
        const Geom2d_BSplineCurve curve(p, w, k, m, static_cast<int>(n[0]), n[1] != 0.0);
        for (int i = 0; i <= 720; ++i) {
            const gp_Pnt2d q = curve.Value(curve.FirstParameter() + (curve.LastParameter() - curve.FirstParameter()) * i / 720);
            out.emplace_back(q.X(), q.Y());
        }
    }
    REQUIRE(out.size() > 1);
    return out;
}

// What curves enclose, by the even-odd rule along level rows; -1 when a row leaves the area once more than it enters it.
double enclosed(const std::vector<Line>& border) {
    std::vector<Points> curves;
    double low = 1e30, high = -1e30;
    for (const Line& l : border) {
        curves.push_back(points(l));
        for (const auto& [u, v] : curves.back()) low = std::min(low, v), high = std::max(high, v);
    }
    constexpr int kRows = 2000;
    const double step = (high - low) / kRows;
    const auto level = [&](int row) { return low + (row + 0.5003) * step; };
    std::vector<std::vector<double>> hits(kRows);
    for (const Points& p : curves)
        for (std::size_t i = 0; i + 1 < p.size(); ++i) {
            const auto [below, above] = std::minmax(p[i].second, p[i + 1].second);
            for (int r = std::max(0, static_cast<int>((below - low) / step) - 1); r < kRows && level(r) < above; ++r)
                if (level(r) >= below) hits[static_cast<std::size_t>(r)].push_back(p[i].first + (level(r) - p[i].second) / (p[i + 1].second - p[i].second) * (p[i + 1].first - p[i].first));
        }
    double sum = 0.0;
    for (std::vector<double>& row : hits) {
        if (row.size() % 2) return -1.0;
        std::sort(row.begin(), row.end());
        for (std::size_t i = 0; i + 1 < row.size(); i += 2) sum += (row[i + 1] - row[i]) * step;
    }
    return sum;
}

// The areas of one body, one after the other from left to right.
std::vector<double> areas(const Asked& r, const std::vector<protocol::DrawingArea>& list, std::int64_t entry) {
    std::vector<std::pair<double, double>> found;
    for (const protocol::DrawingArea& a : list) {
        if (a.entry != entry) continue;
        const std::vector<Line> border = r.border(a);
        double left = 1e30;
        for (const Line& l : border) {
            CHECK(l.lineClass == 3);
            CHECK(l.visible == 1);
            CHECK(static_cast<std::int64_t>(l.entry) == entry);
            for (const auto& [u, v] : points(l)) left = std::min(left, u);
        }
        found.emplace_back(left, enclosed(border));
    }
    std::sort(found.begin(), found.end());
    std::vector<double> out;
    for (const auto& f : found) out.push_back(f.second);
    return out;
}

void checkAreas(const std::vector<double>& found, const std::vector<double>& expected) {
    REQUIRE(found.size() == expected.size());
    for (std::size_t i = 0; i < found.size(); ++i) CHECK(found[i] == doctest::Approx(expected[i]).epsilon(2e-3));
}

std::size_t count(const std::vector<Line>& lines, const std::function<bool(const Line&)>& which) { return static_cast<std::size_t>(std::count_if(lines.begin(), lines.end(), which)); }

// Whether a straight line runs upright at this place.
bool uprightAt(const Line& l, double u) { return l.kind == 1 && std::abs(l.n[0] - u) < 1e-6 && std::abs(l.n[2] - u) < 1e-6; }

double lengthOf(const Line& l) {
    const Points p = points(l);
    double sum = 0.0;
    for (std::size_t i = 0; i + 1 < p.size(); ++i) sum += std::hypot(p[i + 1].first - p[i].first, p[i + 1].second - p[i].second);
    return sum;
}

std::string joined(const std::vector<Line>& lines) {
    std::ostringstream out;
    for (const Line& l : lines) {
        out << "\n  " << l.kind << '/' << l.lineClass << (l.visible ? " seen " : " hidden ") << l.entry << ' ' << l.name;
        for (const double d : l.n) out << ' ' << d;
    }
    return out.str();
}

// ------------------------------------------------------------------------------------------------ the corner of a cabinet

// A side of 19 x 200 x 160, a bottom of 200 x 200 x 19 against it, and two dowels of 8 x 30 with rounded ends at y = 40 and y = 160, 12 deep in the side; their holes in the
// bottom are 1 deeper than they reach.
Stage corner() {
    TopoDS_Shape side = block(0, 0, 0, 19, 200, 160), bottom = block(19, 0, 0, 200, 200, 19);
    std::vector<TopoDS_Shape> dowels;
    for (const double y : {40.0, 160.0}) {
        side = minus(side, rod(7, y, 9.5, 4, 12));
        bottom = minus(bottom, rod(19, y, 9.5, 4, 19));
        const TopoDS_Shape dowel = rod(7, y, 9.5, 4, 30);
        BRepFilletAPI_MakeFillet round(dowel);
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> edges;
        TopExp::MapShapes(dowel, TopAbs_EDGE, edges);
        for (int i = 1; i <= edges.Extent(); ++i)
            if (BRepAdaptor_Curve(TopoDS::Edge(edges(i))).GetType() == GeomAbs_Circle) round.Add(1, TopoDS::Edge(edges(i)));
        dowels.push_back(round.Shape());
    }
    Stage stage;
    stage.add("side", side);
    stage.add("bottom", bottom);
    stage.add("dowel1", dowels[0]);
    stage.add("dowel2", dowels[1]);
    return stage;
}
const std::vector<std::string> kCorner{"side", "bottom", "dowel1", "dowel2"};
const std::vector<std::int64_t> kDowels{2, 3};
// What a dowel covers when it is seen from the side: 30 x 8 without the four corners.
const double kDowel = 30.0 * 8.0 - (4.0 - kPi);

} // namespace

// ------------------------------------------------------------------------------------------------ the corner

TEST_CASE("a cabinet corner cut along a dowel: the dowel stays whole and hides the hatching, the air at the end of its hole is seen") {
    const Stage stage = corner();
    const Asked r = ask(stage, front(kCorner, {{-40.0, {}}}, kDowels));
    CHECK(r.message().view.trust == "exact");
    CHECK(r.message().revision == 7);
    CHECK(r.message().bodies.size() == 4);
    checkAreas(areas(r, r.message().areas, 0), {19.0 * 160.0 - 12.0 * 8.0});
    checkAreas(areas(r, r.message().areas, 1), {200.0 * 19.0 - 19.0 * 8.0});
    checkAreas(areas(r, r.message().covers, 2), {kDowel});
    CHECK(r.message().covers.size() == 1);  // the other dowel lies behind the cut
    CHECK(r.message().areas.size() == 2);
    const std::vector<Line> lines = r.lines();
    INFO(joined(lines));
    // The dowel is drawn, with its ends; the hole ends 1 further, upright and cut.
    CHECK(count(lines, [](const Line& l) { return l.entry == 2 && l.lineClass != 3; }) > 0);
    CHECK(count(lines, [](const Line& l) { return l.entry == 2 && l.lineClass == 3; }) == 0);
    CHECK(count(lines, [](const Line& l) { return l.entry == 1 && l.lineClass == 3 && uprightAt(l, 38); }) == 1);
    CHECK(count(lines, [](const Line& l) { return l.entry == 3; }) == 0);
}

TEST_CASE("a cabinet corner cut beside the axis of a dowel, before it and behind it") {
    const Stage stage = corner();
    const double half = std::sqrt(16.0 - 4.0);
    for (const double y : {38.0, 42.0}) {
        CAPTURE(y);
        const Asked r = ask(stage, front(kCorner, {{-y, {}}}, kDowels));
        CHECK(r.message().view.trust == "exact");
        checkAreas(areas(r, r.message().areas, 0), {19.0 * 160.0 - 12.0 * 2.0 * half});
        checkAreas(areas(r, r.message().areas, 1), {200.0 * 19.0 - 19.0 * 2.0 * half});
        const std::vector<double> cover = areas(r, r.message().covers, 2);
        REQUIRE(cover.size() == 1);
        // Behind the axis the widest place of the dowel is in front of the cut, before it only the part above the cut hides something.
        if (y > 40.0) CHECK(cover[0] == doctest::Approx(kDowel).epsilon(2e-3));
        else CHECK((cover[0] > 28.0 * 2.0 * half - 4.0 && cover[0] < 30.0 * 2.0 * half));
    }
}

TEST_CASE("a cut that only touches a dowel leaves it whole and hides nothing") {
    const Stage stage = corner();
    const Asked r = ask(stage, front(kCorner, {{-36.0, {}}}, kDowels));
    CHECK(r.message().view.trust == "exact");
    checkAreas(areas(r, r.message().areas, 0), {19.0 * 160.0});
    checkAreas(areas(r, r.message().areas, 1), {200.0 * 19.0});
    CHECK(r.message().covers.empty());
}

TEST_CASE("a stepped cut shows each piece and no line where it steps") {
    const Stage stage = corner();
    // Along the first dowel, between the two, along the second.
    const Asked r = ask(stage, front(kCorner, {{-40.0, 60.0}, {-100.0, 130.0}, {-160.0, {}}}, kDowels));
    CHECK(r.message().view.trust == "exact");
    checkAreas(areas(r, r.message().areas, 0), {19.0 * 160.0 - 12.0 * 8.0});
    checkAreas(areas(r, r.message().areas, 1), {41.0 * 19.0 - 19.0 * 8.0, 70.0 * 19.0, 89.0 * 19.0});
    checkAreas(areas(r, r.message().covers, 2), {kDowel});
    const std::vector<Line> lines = r.lines();
    INFO(joined(lines));
    CHECK(count(lines, [](const Line& l) { return uprightAt(l, 60) || uprightAt(l, 130); }) == 0);
    // In the border of the hatching the steps are there, without a name.
    std::size_t steps = 0;
    for (const auto& a : r.message().areas) steps += count(r.border(a), [](const Line& l) { return (uprightAt(l, 60) || uprightAt(l, 130)) && l.name.empty(); });
    CHECK(steps == 4);
}

TEST_CASE("a cut that steps inside a dowel") {
    const Stage stage = corner();
    const Asked r = ask(stage, front(kCorner, {{-40.0, 25.0}, {-160.0, {}}}, kDowels));
    CHECK(r.message().view.trust == "exact");
    // Before the step the hole leaves a strip above and one below.
    checkAreas(areas(r, r.message().areas, 1), {6.0 * 5.5, 6.0 * 5.5, 194.0 * 19.0 - 13.0 * 8.0});
    // Of the first dowel the front half up to the step and all of it beyond, together its whole outline; of the second what lies beyond the step.
    checkAreas(areas(r, r.message().covers, 2), {kDowel});
    checkAreas(areas(r, r.message().covers, 3), {12.0 * 8.0 - (4.0 - kPi) / 2.0});
    CHECK(count(r.lines(), [](const Line& l) { return l.lineClass == 3 && uprightAt(l, 25); }) == 0);
}

TEST_CASE("a rounded dowel seen along its axis covers a circle, and nothing of its border leads nowhere") {
    const Stage stage = corner();
    protocol::DrawingSectionCommand c = front(kCorner, {{-13.0, {}}}, kDowels);
    c.view.towards = {-1, 0, 0};
    c.along = {0, -1, 0};
    const Asked r = ask(stage, c);
    CHECK(r.message().view.trust == "exact");
    REQUIRE(r.message().covers.size() == 2);
    for (const protocol::DrawingArea& cover : r.message().covers) {
        const std::vector<Line> border = r.border(cover);
        INFO(joined(border));
        REQUIRE(border.size() == 1);
        CHECK(border[0].kind == 2);
        CHECK(border[0].n[2] == doctest::Approx(4.0));
    }
    checkAreas(areas(r, r.message().areas, 0), {200.0 * 160.0 - 2.0 * 16.0 * kPi});
}

TEST_CASE("a cut on the front of everything cuts nothing, one on the back leaves nothing") {
    const Stage stage = corner();
    const Asked before = ask(stage, front(kCorner, {{0.0, {}}}, kDowels));
    CHECK(before.message().areas.empty());
    CHECK(before.message().view.trust == "exact");
    protocol::DrawingViewsCommand plain;
    plain.bodies = kCorner;
    plain.views = {front(kCorner, {}).view};
    CHECK(before.message().view.count == drawing::views(plain, stage.context()).message.views[0].count);

    const Asked behind = ask(stage, front(kCorner, {{-200.0, {}}}, kDowels));
    CHECK(behind.message().view.count == 0);
    CHECK(behind.message().view.trust == "exact");
    CHECK_FALSE(behind.message().view.box.has_value());
    CHECK(behind.message().areas.empty());
    CHECK(behind.message().view.leftOut.empty());
    CHECK(behind.message().bodies.size() == 4);
}

TEST_CASE("without a wish every body is cut, and touching cut faces keep their own areas") {
    const Stage stage = corner();
    const Asked r = ask(stage, front(kCorner, {{-40.0, {}}}));
    checkAreas(areas(r, r.message().areas, 2), {kDowel});
    CHECK(r.message().covers.empty());
    CHECK(r.message().areas.size() == 3);
}

// ------------------------------------------------------------------------------------------------ against the kernel's own section

TEST_CASE("the cut faces are those of the kernel's own section of the uncut body") {
    std::map<std::string, TopoDS_Shape> bodies{
        {"tube", minus(minus(BRepPrimAPI_MakeCylinder(10, 60).Shape(), BRepPrimAPI_MakeCylinder(8, 60).Shape()), rod(-20, 0, 30, 3, 40))},
        {"vase", vase()},
        {"ball", minus(BRepPrimAPI_MakeSphere(20).Shape(), block(-5, -5, -30, 10, 10, 60))},
        {"steps", BRepAlgoAPI_Fuse(block(0, 0, 0, 30, 30, 10), block(10, 10, 10, 10, 10, 20)).Shape()},
    };
    const std::vector<std::pair<gp_Dir, gp_Dir>> eyes{{{0, -1, 0}, {0, 0, 1}}, {{0, 0, 1}, {0, 1, 0}}, {{-1, 0, 0}, {0, 0, 1}}, {{1, -2, 0.7}, {0, 0, 1}}};
    int cut = 0;
    for (const auto& [name, shape] : bodies) {
        Stage stage;
        stage.add("b1", shape);
        for (const auto& [towards, up] : eyes)
            for (int i = 0; i <= 12; ++i) {
                if (name == "vase" && i % 4 != 0) continue;  // the lines of a freeform body take the kernel a second, close beside its outline many
                const double at = -31.0 + 5.23 * i;
                CAPTURE(name);
                CAPTURE(towards.X());
                CAPTURE(at);
                protocol::DrawingSectionCommand c = front({"b1"}, {{at, {}}});
                c.view.towards = {towards.X(), towards.Y(), towards.Z()};
                c.view.up = {up.X(), up.Y(), up.Z()};
                const gp_Dir along = up.Crossed(towards);
                c.along = {along.X(), along.Y(), along.Z()};
                const Asked r = ask(stage, c);
                for (const auto& l : r.message().view.leftOut) FAIL_CHECK(l.reason);
                CHECK(count(r.lines(), [](const Line& l) { return l.name.empty(); }) == 0);
                const auto caps = inspect::capOf(shape, gp_Pln(gp_Pnt(towards.XYZ() * at), towards));
                REQUIRE(caps.has_value());
                double kernel = 0.0, mine = 0.0;
                for (const TopoDS_Face& f : *caps) kernel += inspect::areaOf(f).area;
                for (const double a : areas(r, r.message().areas, 0)) {
                    CHECK(a >= 0.0);
                    mine += a;
                }
                CHECK(mine == doctest::Approx(kernel).epsilon(5e-3).scale(1.0));
                if (mine > 0.0) ++cut;
            }
    }
    CHECK(cut > 80);
}

TEST_CASE("a face of the body that lies in the plane of the cut is seen and not hatched, and a line borders the hatching there") {
    Stage stage;
    // A pocket from the front whose bottom lies exactly at the cut.
    stage.add("b1", minus(block(0, 0, 0, 40, 30, 20), block(10, 0, 5, 20, 12, 10)));
    protocol::DrawingSectionCommand c = front({"b1"}, {{-12.0, {}}});
    c.view.smooth = false;
    const Asked r = ask(stage, c);
    checkAreas(areas(r, r.message().areas, 0), {40.0 * 20.0 - 20.0 * 10.0});
    const std::vector<Line> lines = r.lines();
    INFO(joined(lines));
    CHECK(count(lines, [](const Line& l) { return l.lineClass == 3 && l.visible && uprightAt(l, 10); }) == 1);
    CHECK(count(lines, [](const Line& l) { return l.lineClass == 3 && l.visible && uprightAt(l, 30); }) == 1);
}

// ------------------------------------------------------------------------------------------------ lines

TEST_CASE("a line where the section cuts a face has the class of the cut and the name of that face, every other line keeps its own") {
    Stage stage;
    stage.add("b1", block(0, 0, 0, 40, 30, 20));
    const Asked r = ask(stage, front({"b1"}, {{-10.0, {}}}));
    const std::vector<Line> lines = r.lines();
    INFO(joined(lines));
    REQUIRE(lines.size() == 4);
    for (const Line& l : lines) {
        CHECK(l.lineClass == 3);
        CHECK(l.name.front() == 'f');
        // That face is the one the line lies in.
        for (const model::Named& f : stage.shape("b1").faces) {
            if (f.name != l.name) continue;
            const gp_Pnt centre = model::detail::centreOf(f.shape);
            if (l.n[0] == doctest::Approx(l.n[2])) CHECK(centre.X() == doctest::Approx(l.n[0]));
            else CHECK(centre.Z() == doctest::Approx(l.n[1]));
        }
    }
}

TEST_CASE("a hidden line behind the place where the cut steps stays in the picture") {
    Stage stage;
    stage.add("b1", block(0, 0, 0, 40, 30, 20));
    // Its left side lies exactly behind the step.
    stage.add("b2", block(20, 40, 5, 10, 10, 10));
    protocol::DrawingSectionCommand c = front({"b1", "b2"}, {{-10.0, 20.0}, {-20.0, {}}});
    c.view.hidden = true;
    const std::vector<Line> lines = ask(stage, c).lines();
    INFO(joined(lines));
    // Its front edge and its back edge.
    CHECK(count(lines, [](const Line& l) { return l.entry == 1 && !l.visible && uprightAt(l, 20); }) == 2);
    CHECK(count(lines, [](const Line& l) { return l.entry == 0 && uprightAt(l, 20); }) == 0);
}

TEST_CASE("the same body at several places, turned and moved, is cut at each of them") {
    Stage stage;
    stage.add("b1", block(0, 0, 0, 40, 10, 20));
    protocol::DrawingSectionCommand c = front({"b1", "b1", "b1"}, {{-5.0, {}}});
    c.at.emplace();
    const double r = std::sqrt(0.5);
    // As it was built; turned by a quarter about z and pushed through the cut; wholly behind it.
    c.at->push_back({{0, 0, 0}, {0, 0, 0, 1}});
    c.at->push_back({{100, -10, 0}, {0, 0, r, r}});
    c.at->push_back({{0, 50, 100}, {0, 0, 0, 1}});
    const Asked asked = ask(stage, c);
    checkAreas(areas(asked, asked.message().areas, 0), {800});
    checkAreas(areas(asked, asked.message().areas, 1), {200});
    checkAreas(areas(asked, asked.message().areas, 2), {});
    CHECK(count(asked.lines(), [](const Line& l) { return l.entry == 2 && l.lineClass != 3; }) == 4);
}

TEST_CASE("a leg that takes nothing away between two that do, and one far in front of everything") {
    Stage stage;
    stage.add("b1", block(0, 0, 0, 90, 30, 20));
    const Asked r = ask(stage, front({"b1"}, {{-10.0, 30.0}, {5.0, 60.0}, {-20.0, {}}}));
    CHECK(r.message().view.trust == "exact");
    checkAreas(areas(r, r.message().areas, 0), {600, 600});
    const Asked gap = ask(stage, front({"b1"}, {{-10.0, 30.0}, {-1e6, 60.0}, {-20.0, {}}}));
    CHECK(gap.message().view.trust == "exact");
    checkAreas(areas(gap, gap.message().areas, 0), {600, 600});
    CHECK(gap.message().view.box->maxU == doctest::Approx(90));
}

// ------------------------------------------------------------------------------------------------ a cut that only touches

// A disc of 80 x 12 with four holes of 8 on a circle of 60, and a hub of 40 x 28 on it with a bore of 20. All of them upright.
TopoDS_Shape flange() {
    const auto upright = [](double x, double y, double z, double radius, double height) { return BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(x, y, z), gp_Dir(0, 0, 1)), radius, height).Shape(); };
    TopoDS_Shape out = BRepAlgoAPI_Fuse(upright(0, 0, 0, 40, 12), upright(0, 0, 12, 20, 28)).Shape();
    out = minus(out, upright(0, 0, -1, 10, 50));
    for (const auto& [x, y] : Points{{30, 0}, {0, 30}, {-30, 0}, {0, -30}}) out = minus(out, upright(x, y, -1, 4, 20));
    return out;
}

TEST_CASE("a cut that only touches a cylinder draws no line where it does") {
    Stage stage;
    stage.add("b1", flange());
    // The hub begins 20 before the middle; a hundredth before that the cut does not reach it.
    const std::vector<Line> clear = ask(stage, front({"b1"}, {{20.01, {}}})).lines();
    const Asked r = ask(stage, front({"b1"}, {{20.0, {}}}));
    const std::vector<Line> lines = r.lines();
    INFO(joined(lines));
    CHECK(r.message().view.trust == "exact");
    CHECK(count(lines, [](const Line& l) { return l.name.empty(); }) == 0);
    CHECK(count(lines, [](const Line& l) { return uprightAt(l, 0.0); }) == 0);
    // As much is drawn as before; the kernel only parts the two rims where it touches them.
    const auto drawn = [](const std::vector<Line>& all) {
        double sum = 0.0;
        for (const Line& l : all) sum += lengthOf(l);
        return sum;
    };
    CHECK(drawn(lines) == doctest::Approx(drawn(clear)).epsilon(1e-3));
    for (const double u : {-20.0, 20.0}) CHECK(count(lines, [&](const Line& l) { return l.visible && uprightAt(l, u); }) == 1);
}

// ------------------------------------------------------------------------------------------------ pockets

protocol::DrawingPocket pocket(double at, const Points& corners) {
    protocol::DrawingPocket out;
    out.at = at;
    for (const auto& [u, v] : corners) out.outline.push_back({u, v});
    return out;
}

protocol::DrawingSectionCommand opened(std::vector<std::string> bodies, std::vector<protocol::DrawingPocket> pockets, std::vector<std::int64_t> whole = {}) {
    protocol::DrawingSectionCommand c = front(std::move(bodies), {}, std::move(whole));
    c.pockets = std::move(pockets);
    return c;
}

bool isBreak(const Line& l) { return l.lineClass == 4; }

// The farthest a line lies from the outlines of the pockets.
double besideOutline(const Line& l, const std::vector<protocol::DrawingPocket>& pockets) {
    double worst = 0.0;
    for (const auto& [u, v] : points(l)) {
        double nearest = 1e30;
        for (const auto& p : pockets)
            for (std::size_t i = 0; i < p.outline.size(); ++i) {
                const auto &a = p.outline[i], &b = p.outline[(i + 1) % p.outline.size()];
                const double du = b.u - a.u, dv = b.v - a.v, t = std::clamp(((u - a.u) * du + (v - a.v) * dv) / (du * du + dv * dv), 0.0, 1.0);
                nearest = std::min(nearest, std::hypot(u - a.u - t * du, v - a.v - t * dv));
            }
        worst = std::max(worst, nearest);
    }
    return worst;
}

// What every picture of opened bodies keeps to.
void checkOpened(const Asked& r, const std::vector<protocol::DrawingPocket>& pockets) {
    const std::vector<Line> lines = r.lines();
    INFO(joined(lines));
    CHECK(r.message().view.trust == "exact");
    CHECK(count(lines, [](const Line& l) { return l.name.empty(); }) == 0);
    CHECK(count(lines, [](const Line& l) { return isBreak(l) && l.name.front() != 'f'; }) == 0);
    CHECK(count(lines, [&](const Line& l) { return isBreak(l) && besideOutline(l, pockets) > 1e-5; }) == 0);
}

TEST_CASE("a pocket opens a body: its bottom is hatched, the outline is a line where the face breaks off, everything else stays") {
    Stage stage;
    // A block with a blind hole from above, 20 wide and 25 deep, in the middle of its top.
    stage.add("b1", minus(block(0, 0, 0, 100, 60, 40), BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(50, 30, 15), gp_Dir(0, 0, 1)), 10, 30).Shape()));
    Points corners{{30, 5}, {70, 5}, {72, 30}, {70, 45}, {30, 45}, {28, 30}};
    // Up to v = 30 the outline widens from 40 to 44, from there to the top at 40 it narrows to 44 - 4 * 10 / 15.
    const double bottom = 25.0 * 42.0 + 10.0 * (44.0 + 44.0 - 4.0 * 10.0 / 15.0) / 2.0 - 20.0 * 25.0;
    // It ends by itself at the top of the block.
    const double edge = 40.0 + 2.0 * std::hypot(2.0, 25.0) + 2.0 * std::hypot(2.0, 15.0) * 10.0 / 15.0;
    for (const bool turned : {false, true}) {
        CAPTURE(turned);
        if (turned) std::reverse(corners.begin(), corners.end());
        for (const bool smooth : {true, false}) {
            protocol::DrawingSectionCommand c = opened({"b1"}, {pocket(-30.0, corners)});
            c.view.smooth = smooth;
            const Asked r = ask(stage, c);
            checkOpened(r, *c.pockets);
            checkAreas(areas(r, r.message().areas, 0), {bottom});
            const std::vector<Line> lines = r.lines();
            INFO(joined(lines));
            double broken = 0.0;
            for (const Line& l : lines)
                if (isBreak(l)) {
                    CHECK(l.visible == 1);
                    broken += lengthOf(l);
                }
            CHECK(broken == doctest::Approx(edge));
            // The sides and the bottom of the hole in the plane of the cut.
            for (const double u : {40.0, 60.0}) CHECK(count(lines, [&](const Line& l) { return l.lineClass == 3 && uprightAt(l, u); }) == 1);
            // The block beside the pocket.
            for (const double u : {0.0, 100.0}) CHECK(count(lines, [&](const Line& l) { return l.lineClass == 0 && l.visible && uprightAt(l, u); }) == 1);
        }
    }
}

TEST_CASE("an outline is measured in the view, whatever along says and however up leans") {
    Stage stage;
    stage.add("b1", block(0, 0, 0, 100, 60, 40));
    protocol::DrawingSectionCommand c = opened({"b1"}, {pocket(20.0, {{10, 10}, {40, 10}, {10, 50}})});
    c.view.towards = {0, 0, 1};
    c.view.up = {0, 1, 0};
    const auto box = [&] {
        const Asked r = ask(stage, c);
        checkOpened(r, *c.pockets);
        checkAreas(areas(r, r.message().areas, 0), {600.0});
        double u[2] = {1e30, -1e30}, v[2] = {1e30, -1e30};
        for (const Line& l : r.border(r.message().areas.at(0)))
            for (const auto& [x, y] : points(l)) u[0] = std::min(u[0], x), u[1] = std::max(u[1], x), v[0] = std::min(v[0], y), v[1] = std::max(v[1], y);
        return std::vector<double>{u[0], u[1], v[0], v[1]};
    };
    for (const protocol::Vec3 along : {protocol::Vec3{1, 0, 0}, protocol::Vec3{0, 1, 0}, protocol::Vec3{-3, 2, 0}}) {
        c.along = along;
        const std::vector<double> found = box(), expected{10, 40, 10, 50};
        for (std::size_t i = 0; i < 4; ++i) CHECK(found[i] == doctest::Approx(expected[i]));
    }
    c.view.up = {0, 2, 5};
    const std::vector<double> found = box(), expected{10, 40, 10, 50};
    for (std::size_t i = 0; i < 4; ++i) CHECK(found[i] == doctest::Approx(expected[i]));
}

TEST_CASE("a pocket at the corner of a cabinet: the dowel stays whole and hides the hatching") {
    const Stage stage = corner();
    // Its lines run exactly along edges of the side and of the bottom.
    const std::vector<protocol::DrawingPocket> onEdges{pocket(-40.0, {{0, 0}, {40, 0}, {40, 19}, {0, 19}})};
    const Asked r = ask(stage, opened(kCorner, onEdges, kDowels));
    checkOpened(r, onEdges);
    checkAreas(areas(r, r.message().areas, 0), {19.0 * 19.0 - 12.0 * 8.0});
    checkAreas(areas(r, r.message().areas, 1), {21.0 * 19.0 - 19.0 * 8.0});
    checkAreas(areas(r, r.message().covers, 2), {kDowel});
    CHECK(r.message().covers.size() == 1);
    CHECK(r.message().areas.size() == 2);

    // Larger than the corner on two sides, slanted on the others.
    const std::vector<protocol::DrawingPocket> slanted{pocket(-40.0, {{-5, -5}, {45, -5}, {48, 15}, {30, 30}, {-5, 28}})};
    const Asked wide = ask(stage, opened(kCorner, slanted, kDowels));
    checkOpened(wide, slanted);
    CHECK(wide.message().areas.size() == 2);
    checkAreas(areas(wide, wide.message().covers, 2), {kDowel});

    // Without a wish the dowel is opened like the others.
    const Asked all = ask(stage, opened(kCorner, onEdges));
    checkOpened(all, onEdges);
    checkAreas(areas(all, all.message().areas, 2), {kDowel});
    CHECK(all.message().covers.empty());
}

TEST_CASE("a pocket deeper than the bodies goes right through and hatches nothing") {
    const Stage stage = corner();
    const std::vector<protocol::DrawingPocket> pockets{pocket(-500.0, {{30, 5}, {60, 5}, {60, 15}, {30, 15}})};
    const Asked r = ask(stage, opened(kCorner, pockets, kDowels));
    checkOpened(r, pockets);
    CHECK(r.message().areas.empty());
    CHECK(r.message().covers.empty());
    CHECK(count(r.lines(), isBreak) > 0);
}

TEST_CASE("pockets of different depth, one that opens into a bore, and one that only touches") {
    Stage stage;
    stage.add("b1", flange());
    const protocol::DrawingPocket foot = pocket(0.0, {{-45, -5}, {-15, -5}, {-14, 20}, {-45, 18}});
    // The foot left of its hole, and right of it up to the outline together with the hub.
    const double right = 137.28 + 46.72 - 6.0 * 12.0 / 31.0 / 2.0;
    const std::vector<protocol::DrawingPocket> two{foot, pocket(12.0, {{-9, 20}, {9, 21}, {8, 36}, {-8, 35}})};
    const Asked r = ask(stage, opened({"b1"}, two));
    checkOpened(r, two);
    checkAreas(areas(r, r.message().areas, 0), {72.0, right, 255.0});

    // Five before the middle the bore is twice the root of 75 wide.
    const std::vector<protocol::DrawingPocket> bore{pocket(5.0, {{-14, 25}, {14, 24}, {13, 38}, {-13, 36}})};
    const Asked into = ask(stage, opened({"b1"}, bore));
    checkOpened(into, bore);
    const std::vector<double> found = areas(into, into.message().areas, 0);
    REQUIRE(found.size() == 2);
    CHECK(found[0] + found[1] == doctest::Approx(337.5 - 12.5 * 2.0 * std::sqrt(75.0)).epsilon(2e-3));

    // As deep as the hub begins: nothing is taken away, and nothing is drawn.
    const std::vector<protocol::DrawingPocket> touching{pocket(20.0, {{-9, 20}, {9, 21}, {8, 36}, {-8, 35}})};
    const Asked none = ask(stage, opened({"b1"}, touching));
    checkOpened(none, touching);
    CHECK(none.message().areas.empty());
    CHECK(count(none.lines(), isBreak) == 0);
    protocol::DrawingViewsCommand plain;
    plain.bodies = {"b1"};
    plain.views = {front({"b1"}, {}).view};
    CHECK(none.message().view.count == drawing::views(plain, stage.context()).message.views[0].count);
}

TEST_CASE("a body no pocket reaches stays as it is, one in front is opened and not taken away, one that fits into a pocket goes") {
    Stage stage;
    stage.add("behind", block(0, 50, 0, 40, 10, 40));
    stage.add("beside", block(60, 0, 0, 40, 10, 40));
    stage.add("before", block(0, -20, 0, 40, 10, 40));
    stage.add("inside", block(18, 5, 18, 4, 4, 4));
    const std::vector<std::string> bodies{"behind", "beside", "before", "inside"};
    const std::vector<protocol::DrawingPocket> pockets{pocket(-30.0, {{10, 10}, {30, 10}, {30, 30}, {10, 30}})};
    const Asked r = ask(stage, opened(bodies, pockets));
    checkOpened(r, pockets);
    CHECK(r.message().view.leftOut.empty());
    CHECK(r.message().areas.empty());
    const std::vector<Line> lines = r.lines();
    INFO(joined(lines));
    CHECK(count(lines, [](const Line& l) { return l.entry == 2 && l.lineClass == 0; }) == 4);
    CHECK(count(lines, [](const Line& l) { return l.entry == 2 && isBreak(l); }) == 4);
    CHECK(count(lines, [](const Line& l) { return l.entry == 1 && l.lineClass == 0; }) == 4);
    CHECK(count(lines, [](const Line& l) { return l.entry == 3; }) == 0);
    CHECK(count(lines, isBreak) == 4);

    // One that stays whole is there also when it lies in front of the bottom with all of it, and hides nothing where nothing is hatched.
    const Asked kept = ask(stage, opened(bodies, pockets, {3}));
    CHECK(count(kept.lines(), [](const Line& l) { return l.entry == 3; }) == 4);
    CHECK(kept.message().covers.empty());

    // Nothing but air.
    const std::vector<protocol::DrawingPocket> air{pocket(-30.0, {{45, 10}, {55, 10}, {55, 30}})};
    const Asked nothing = ask(stage, opened(bodies, air));
    checkOpened(nothing, air);
    CHECK(nothing.message().areas.empty());
    CHECK(count(nothing.lines(), isBreak) == 0);
}

TEST_CASE("two bodies one behind the other: where both break off at the same place each says so, and hidden lines stay") {
    Stage stage;
    stage.add("b1", block(0, 0, 0, 40, 10, 40));
    stage.add("b2", block(0, 10, 0, 40, 10, 40));
    const std::vector<protocol::DrawingPocket> pockets{pocket(-15.0, {{10, 10}, {30, 10}, {30, 30}, {10, 30}})};
    protocol::DrawingSectionCommand c = opened({"b1", "b2"}, pockets);
    c.view.hidden = true;
    const Asked r = ask(stage, c);
    checkOpened(r, pockets);
    checkAreas(areas(r, r.message().areas, 0), {});
    checkAreas(areas(r, r.message().areas, 1), {400.0});
    CHECK(count(r.lines(), [](const Line& l) { return isBreak(l) && l.visible && l.entry == 0; }) == 4);
}

TEST_CASE("the same body at several places is opened only where the pocket is") {
    Stage stage;
    stage.add("b1", block(0, 0, 0, 40, 10, 20));
    const std::vector<protocol::DrawingPocket> pockets{pocket(-5.0, {{95, 5}, {110, 5}, {110, 15}, {95, 15}})};
    protocol::DrawingSectionCommand c = opened({"b1", "b1"}, pockets);
    c.at.emplace();
    c.at->push_back({{0, 0, 0}, {0, 0, 0, 1}});
    c.at->push_back({{100, 0, 0}, {0, 0, 0, 1}});
    const Asked r = ask(stage, c);
    checkOpened(r, pockets);
    checkAreas(areas(r, r.message().areas, 0), {});
    checkAreas(areas(r, r.message().areas, 1), {100.0});
}

// The outline is drawn exactly where the body has something in front of the bottom of the pocket; asked with rays, apart from the lines. Where a view says that outlines of
// freeform faces are in it, a short piece beside such an outline may be missing.
void checkBreaks(const Asked& r, const TopoDS_Shape& shape, const protocol::DrawingPocket& at) {
    IntCurvesFace_ShapeIntersector rays;
    rays.Load(shape, 1e-7);
    const auto solidAt = [&](double u, double v) {
        rays.Perform(gp_Lin(gp_Pnt(u, -at.at, v), gp_Dir(0, -1, 0)), 1e-6, 1e4);
        return rays.NbPnt() > 0;
    };
    std::vector<Points> drawn;
    for (const Line& l : r.lines())
        if (isBreak(l) && l.visible) drawn.push_back(points(l));
    const auto drawnAt = [&](double u, double v) {
        return std::any_of(drawn.begin(), drawn.end(), [&](const Points& p) {
            for (std::size_t i = 0; i + 1 < p.size(); ++i) {
                const double du = p[i + 1].first - p[i].first, dv = p[i + 1].second - p[i].second, length = du * du + dv * dv;
                const double t = length > 0.0 ? std::clamp(((u - p[i].first) * du + (v - p[i].second) * dv) / length, 0.0, 1.0) : 0.0;
                if (std::hypot(u - p[i].first - t * du, v - p[i].second - t * dv) < 1e-4) return true;
            }
            return false;
        });
    };
    std::ostringstream wrong;
    int missing = 0;
    for (std::size_t i = 0; i < at.outline.size(); ++i)
        for (const double t : {0.21, 0.48, 0.77}) {
            const auto &a = at.outline[i], &b = at.outline[(i + 1) % at.outline.size()];
            const auto on = [&](double s) { return std::pair{a.u + s * (b.u - a.u), a.v + s * (b.v - a.v)}; };
            const auto [u, v] = on(t);
            const auto [u0, v0] = on(t - 0.02);
            const auto [u1, v1] = on(t + 0.02);
            const bool solid = solidAt(u, v);
            if (solidAt(u0, v0) != solid || solidAt(u1, v1) != solid) continue;  // it ends here
            const bool drawnThere = drawnAt(u, v);
            if (solid && !drawnThere) ++missing;
            if (drawnThere != solid) wrong << "\n  " << (solid ? "missing at " : "too much at ") << u << ' ' << v;
            CHECK((solid || !drawnThere));
        }
    INFO(wrong.str());
    CHECK(missing <= (r.message().view.trust == "exact" ? 0 : 3));
}

TEST_CASE("the bottoms of pockets are what the kernel finds of their outlines inside the uncut body, also at freeform faces") {
    const std::map<std::string, TopoDS_Shape> bodies{
        {"tube", minus(minus(BRepPrimAPI_MakeCylinder(10, 60).Shape(), BRepPrimAPI_MakeCylinder(8, 60).Shape()), rod(-20, 0, 30, 3, 40))},
        {"ball", minus(BRepPrimAPI_MakeSphere(20).Shape(), block(-5, -5, -30, 10, 10, 60))},
        {"flange", flange()},
        {"vase", vase()},
    };
    int hatched = 0;
    for (const auto& [name, shape] : bodies) {
        Stage stage;
        stage.add("b1", shape);
        for (int i = 0; i < (name == "vase" ? 2 : 12); ++i) {
            CAPTURE(name);
            CAPTURE(i);
            // A round outline with waves, of as many corners as there can be at most, elsewhere and at another depth each time.
            Points corners;
            const int most = name == "vase" ? 24 : static_cast<int>(protocol::kMaxDrawingOutlinePoints);
            for (int k = 0; k < most; ++k) {
                const double t = 2.0 * kPi * k / most, r = 1.0 + 0.1 * std::sin(5.0 * t);
                corners.emplace_back(-14.0 + 2.7 * i + 9.0 * r * std::cos(t), 8.0 + 2.3 * i + 11.0 * r * std::sin(t));
            }
            const std::vector<protocol::DrawingPocket> pockets{pocket(-11.3 + 2.07 * i, corners)};
            const Asked r = ask(stage, opened({"b1"}, pockets));
            for (const auto& l : r.message().view.leftOut) FAIL_CHECK(l.reason);
            CHECK(count(r.lines(), [](const Line& l) { return l.name.empty(); }) == 0);
            CHECK(count(r.lines(), [&](const Line& l) { return isBreak(l) && besideOutline(l, pockets) > 1e-4; }) == 0);
            checkBreaks(r, shape, pockets[0]);
            BRepBuilderAPI_MakePolygon polygon;
            for (const auto& [u, v] : corners) polygon.Add(gp_Pnt(u, -pockets[0].at, v));
            polygon.Close();
            const TopoDS_Shape inside = BRepAlgoAPI_Common(BRepBuilderAPI_MakeFace(polygon.Wire(), true).Face(), shape).Shape();
            double kernel = 0.0, mine = 0.0;
            for (TopExp_Explorer it(inside, TopAbs_FACE); it.More(); it.Next()) kernel += inspect::areaOf(TopoDS::Face(it.Current())).area;
            for (const double a : areas(r, r.message().areas, 0)) {
                CHECK(a >= 0.0);
                mine += a;
            }
            CHECK(mine == doctest::Approx(kernel).epsilon(5e-3).scale(1.0));
            if (mine > 0.0) ++hatched;
        }
    }
    CHECK(hatched > 20);
}

// Three safeguards against a body that silently vanishes: the application and the request refuse an outline that crosses itself, and what is left is measured.

const Points kCrossed{{10, 5}, {60, 15}, {60, 5}, {10, 15}};

TEST_CASE("an outline that crosses itself is refused before anything is opened") {
    const Stage stage = corner();
    CHECK(drawing::outlineIssue(pocket(0.0, kCrossed).outline) == drawing::OutlineIssue::Crosses);
    std::string code;
    try {
        ask(stage, opened(kCorner, {pocket(-40.0, kCrossed)}, kDowels));
    } catch (const EngineError& e) {
        code = e.code();
    }
    CHECK(code == "bad_message");
}

// Opens one body without the checks of the request.
drawing::CutBody openOne(const TopoDS_Shape& shape, double volume, const protocol::DrawingPocket& at) {
    const model::BodyShape body = named(shape);
    const drawing::Cut cut{gp_Dir(0, -1, 0), gp_Dir(1, 0, 0), {}, {at}};
    const model::Frame frame{{0, 0, 0}, {1, 0, 0}, {0, 0, 1}, {0, -1, 0}};
    const drawing::CutReach reach = drawing::reachOf(shape, cut);
    REQUIRE(drawing::sideOf(reach, cut) == drawing::CutSide::Across);
    return drawing::cutBody(body, volume, {}, reach, cut, frame, [] { return false; });
}

TEST_CASE("a body that vanishes although the pocket has no room for it is a failure") {
    Stage stage = corner();
    const std::string gone = "More of the body is gone than the pockets have room for.";
    // The kernel answers with nothing at all.
    for (const char* id : {"side", "bottom"}) {
        CAPTURE(id);
        for (const bool known : {true, false}) {
            const TopoDS_Shape& shape = stage.shape(id).shape;
            const drawing::CutBody r = openOne(shape, known ? model::detail::volumeOf(shape) : 0.0, pocket(-40.0, kCrossed));
            CHECK(r.failure == gone);
            CHECK(r.shape.shape.IsNull());
            CHECK(r.areas.empty());
        }
    }
}

TEST_CASE("a body that lost more than the pocket can hold is a failure, one that fits into the pocket is none") {
    const TopoDS_Shape shape = block(0, 0, 0, 40, 30, 20);
    // The pocket reaches far beyond the body: only what lies over its corner of 5 x 5 counts, 10 deep.
    const protocol::DrawingPocket at = pocket(-10.0, {{35, 15}, {500, 15}, {500, 500}, {35, 500}});
    CHECK(openOne(shape, 0.0, at).failure.empty());
    CHECK(openOne(shape, 24000.0, at).failure.empty());
    // As if the body had been larger before: 300 are gone, 250 can be.
    CHECK(openOne(shape, 24050.0, at).failure == "More of the body is gone than the pockets have room for.");
    CHECK(openOne(shape, 23000.0, at).failure == "The copy is larger than the body.");
    const drawing::CutBody all = openOne(shape, 24000.0, pocket(-31.0, {{-1, -1}, {41, -1}, {41, 21}, {-1, 21}}));
    CHECK(all.failure.empty());
    CHECK(all.shape.shape.IsNull());
}

TEST_CASE("opening bodies stops when it is told to and when it takes too long") {
    Stage stage;
    std::vector<std::string> ids;
    Points corners;
    for (int k = 0; k < 60; ++k) corners.emplace_back(100.0 + 120.0 * std::cos(2.0 * kPi * k / 60), 38.0 + 25.0 * std::sin(2.0 * kPi * k / 60));
    for (int i = 0; i < 24; ++i) {
        gp_Trsf by;
        by.SetTranslation(gp_Vec(9.0 * i, 3.0 * i, 0));
        ids.push_back("b" + std::to_string(i));
        stage.add(ids.back(), vase().Moved(TopLoc_Location(by)));
    }
    protocol::DrawingSectionCommand c = opened(ids, {pocket(-30.0, corners)});
    using Clock = std::chrono::steady_clock;
    for (const double after : {0.0, 100.0, 700.0}) {
        CAPTURE(after);
        const auto start = Clock::now();
        const auto ms = [&] { return std::chrono::duration<double, std::milli>(Clock::now() - start).count(); };
        std::string code;
        try {
            drawing::section(c, stage.context([&] { return ms() >= after; }));
        } catch (const EngineError& e) {
            code = e.code();
        }
        CHECK(code == "cancelled");
        CHECK(ms() < after + 1000.0);
    }
    c.timeLimitMs = 1;
    const Asked late = ask(stage, c);
    CHECK(late.message().view.trust == "none");
    CHECK(late.message().view.doubts.at(0).reason == "timeLimit");
    CHECK(late.message().areas.empty());
}

TEST_CASE("asked again opened bodies give the same bytes") {
    Stage stage = corner();
    protocol::DrawingSectionCommand c = opened(kCorner, {pocket(-40.0, {{-5, -5}, {45, -5}, {48, 15}, {30, 30}, {-5, 28}}), pocket(-10.0, {{100, 2}, {120, 2}, {110, 15}})}, kDowels);
    c.view.hidden = true;
    const Asked first = ask(stage, c);
    CHECK(first.message().areas.size() == 3);
    for (int round = 0; round < 5; ++round) {
        const Asked again = ask(stage, c);
        CHECK(again.answer.payload == first.answer.payload);
        CHECK(again.message().names == first.message().names);
    }
}

// ------------------------------------------------------------------------------------------------ what it says about itself

TEST_CASE("a copy larger than its body is not shown") {
    Stage stage;
    stage.add("b1", block(0, 0, 0, 40, 30, 20));
    const auto reason = [&](double volume) {
        stage.info("b1").volume = volume;
        const Asked r = ask(stage, front({"b1"}, {{-10.0, {}}}));
        return r.message().view.leftOut.empty() ? std::string() : r.message().view.leftOut[0].reason;
    };
    CHECK(reason(0.0).empty());  // not known: it is measured
    CHECK(reason(24000.0).empty());
    CHECK(reason(15000.0) == "cutFailed");  // 16000 are left behind the cut
}

TEST_CASE("a section names the bodies that are missing and shows the others") {
    Stage stage;
    stage.add("b1", block(0, 0, 0, 40, 30, 20));
    stage.addMesh("b2");
    // The kernel cuts it, but one of its faces has no name: a copy nobody can vouch for is not shown.
    stage.add("b3", block(50, 0, 0, 40, 30, 20));
    stage.shape("b3").faces.pop_back();
    stage.add("b4", block(100, 50, 0, 40, 30, 20));
    const Asked r = ask(stage, front({"b1", "b2", "b3", "b4", "b9"}, {{-10.0, {}}}));
    std::vector<std::pair<std::int64_t, std::string>> out;
    for (const auto& l : r.message().view.leftOut) out.emplace_back(l.entry, l.reason);
    CHECK(out == std::vector<std::pair<std::int64_t, std::string>>{{1, "mesh"}, {2, "cutFailed"}, {4, "notBuilt"}});
    CHECK(r.message().view.trust == "doubtful");
    REQUIRE(r.message().view.doubts.size() == 1);
    CHECK(r.message().view.doubts[0].reason == "bodyLeftOut");
    CHECK(r.message().view.doubts[0].entries == std::vector<std::int64_t>{1, 2, 4});
    CHECK(r.message().areas.size() == 1);
    CHECK(count(r.lines(), [](const Line& l) { return l.entry == 3; }) == 4);
}

TEST_CASE("a cut body whose lines the kernel cannot read is left out with its hatching, and that is said") {
    Stage stage;
    stage.add("b1", vase());
    stage.add("b2", block(-10, 40, 0, 20, 20, 20));
    // A hundredth beside the outline of a freeform face the kernel's search for outlines gives up; exactly through the middle it does not.
    protocol::DrawingSectionCommand c = front({"b1", "b2"}, {{0.02, {}}});
    c.view.towards = {-1, 0, 0};
    c.along = {0, -1, 0};
    const Asked r = ask(stage, c);
    if (r.message().view.leftOut.empty()) {  // should a later kernel read it, all of it is there
        CHECK(areas(r, r.message().areas, 0).size() > 0);
        return;
    }
    CHECK(r.message().view.leftOut[0].entry == 0);
    CHECK(r.message().view.leftOut[0].reason == "failed");
    CHECK(r.message().view.trust == "doubtful");
    CHECK(areas(r, r.message().areas, 0).empty());
    CHECK(areas(r, r.message().areas, 1).size() == 1);
    c.legs[0].at = 0.0;
    CHECK(ask(stage, c).message().view.leftOut.empty());
}

TEST_CASE("a body whose box alone reaches over the cut is behind it or gone, and no failure") {
    Stage stage;
    // The box around a ball that lost its cap still reaches to where the cap was, for the kernel.
    stage.add("b1", minus(BRepPrimAPI_MakeSphere(20).Shape(), block(-30, -30, -30, 60, 20, 60)));
    for (const double y : {-15.0, -10.0, 19.999, 20.0}) {
        CAPTURE(y);
        const Asked r = ask(stage, front({"b1"}, {{-y, {}}}));
        CHECK(r.message().view.leftOut.empty());
        CHECK(r.message().view.trust == "exact");
    }
}

TEST_CASE("a section that takes too long has neither lines nor areas and says so") {
    Stage stage;
    std::vector<std::string> ids;
    for (int i = 0; i < 12; ++i) {
        gp_Trsf by;
        by.SetTranslation(gp_Vec(70.0 * i, 0, 0));
        ids.push_back("b" + std::to_string(i));
        stage.add(ids.back(), vase().Moved(TopLoc_Location(by)));
    }
    protocol::DrawingSectionCommand c = front(ids, {{0.0, {}}});
    c.timeLimitMs = 1;
    const Asked r = ask(stage, c);
    CHECK(r.message().view.trust == "none");
    REQUIRE(r.message().view.doubts.size() == 1);
    CHECK(r.message().view.doubts[0].reason == "timeLimit");
    CHECK(r.message().view.count == 0);
    CHECK(r.message().areas.empty());
    CHECK(r.message().covers.empty());
    CHECK(r.message().borders.byteLength == 0);
}

TEST_CASE("a section can be stopped at any time within a second") {
    Stage stage;
    std::vector<std::string> ids;
    for (int i = 0; i < 40; ++i) {
        gp_Trsf by;
        by.SetTranslation(gp_Vec(15.0 * i, 3.0 * i, 0));
        ids.push_back("b" + std::to_string(i));
        stage.add(ids.back(), vase().Moved(TopLoc_Location(by)));
    }
    using Clock = std::chrono::steady_clock;
    for (const double after : {0.0, 30.0, 150.0, 400.0}) {
        CAPTURE(after);
        const auto start = Clock::now();
        const auto ms = [&] { return std::chrono::duration<double, std::milli>(Clock::now() - start).count(); };
        std::string code;
        try {
            drawing::section(front(ids, {{-20.0, {}}}), stage.context([&] { return ms() >= after; }));
        } catch (const EngineError& e) {
            code = e.code();
        }
        CHECK(code == "cancelled");
        CHECK(ms() < after + 1000.0);
    }
}

TEST_CASE("the progress of drawing.section counts up and stays below its total") {
    Stage stage;
    std::vector<std::string> ids;
    for (int i = 0; i < 10; ++i) {
        ids.push_back("b" + std::to_string(i));
        stage.add(ids.back(), minus(block(20.0 * i, 0, 0, 15, 30, 20), rod(20.0 * i - 1, 10, 10, 4, 30)));
    }
    std::vector<std::int64_t> steps;
    bool sound = true;
    drawing::section(front(ids, {{-12.0, {}}}), stage.context({}, [&](const std::string& phase, std::int64_t done, std::int64_t total) {
        // Every body is cut, loaded and hidden.
        sound = sound && phase == "bodies" && total == 30 && done < total && (steps.empty() || done > steps.back());
        steps.push_back(done);
    }));
    CHECK(sound);
    CHECK(steps.size() > 1);
}

TEST_CASE("asked again a section gives the same bytes, and the bodies stay as they were") {
    Stage stage = corner();
    stage.add("vase", vase());
    std::vector<std::string> bodies = kCorner;
    bodies.push_back("vase");
    // Without the row of flags of each part: that a part is in use is bookkeeping of the kernel, no geometry.
    const auto written = [&] {
        std::string out;
        for (const std::string& id : bodies) {
            std::ostringstream text;
            BRepTools::Write(stage.shape(id).shape, text);
            std::istringstream in(text.str());
            for (std::string row; std::getline(in, row);)
                if (!(row.size() == 7 && row.find_first_not_of("01") == std::string::npos)) out += row + "\n";
        }
        return out;
    };
    const std::string before = written();
    protocol::DrawingSectionCommand c = front(bodies, {{-40.0, 25.0}, {-160.0, {}}}, kDowels);
    c.view.hidden = true;
    const Asked first = ask(stage, c);
    CHECK(first.message().areas.size() > 2);
    for (int round = 0; round < 5; ++round) {
        const Asked again = ask(stage, c);
        CHECK(again.answer.payload == first.answer.payload);
        CHECK(again.message().names == first.message().names);
    }
    CHECK(written() == before);
}

// ------------------------------------------------------------------------------------------------ the stored answers

TEST_CASE("the stored sections of the application's tests come out of the engine") {
    const auto file = [](const std::string& name) {
        std::ifstream in(std::string(HC_ENGINE_FIXTURES_DIR) + "/../drawing/" + name + ".json", std::ios::binary);
        REQUIRE(in.good());
        return Json::parse(in);
    };
    for (const char* model : {"cabinet-corner", "small-table"}) {
        CAPTURE(model);
        const Json document = file(model)["document"];
        model::Model m;
        REQUIRE(syncModel(m, document, 1).header["outcome"] == "ok");
        for (const Json& stored : file(std::string(model) + "-sections")["sections"]) {
            CAPTURE(stored["name"].get<std::string>());
            protocol::DrawingSectionCommand command;
            protocol::parse(stored["request"], command);
            const Asked now{drawing::section(command, m.inspectContext("drawing.section", {}))};
            const Json& message = stored["answer"]["message"];
            CHECK(now.message().view.trust == message["view"]["trust"].get<std::string>());
            CHECK(now.message().view.count == message["view"]["count"].get<std::int64_t>());
            CHECK(now.message().names == message["names"].get<std::vector<std::string>>());
            REQUIRE(now.message().areas.size() == message["areas"].size());
            REQUIRE(now.message().covers.size() == message["covers"].size());
            for (const char* list : {"areas", "covers"}) {
                const auto& mine = std::string(list) == "areas" ? now.message().areas : now.message().covers;
                for (std::size_t i = 0; i < mine.size(); ++i) {
                    CHECK(mine[i].entry == message[list][i]["entry"].get<std::int64_t>());
                    CHECK(mine[i].count == message[list][i]["count"].get<std::int64_t>());
                }
            }
        }
    }
}
