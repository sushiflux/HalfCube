// analysis.isocurves: lines of constant parameter on the faces of a body, cut at the boundary of each face. Counts of the pieces through a plate
// with 400 holes (the exact pieces between the holes, the ends on the walls of the holes), a cylinder with a seam (whole turns and a line that
// a hole interrupts next to the seam), a sphere with its poles, a torus and a free-form surface, each length against its formula or against a
// dense sampling of the surface, the display accuracy, the answer's frame (revision, mesh key, payload) and what the command refuses.
#include "faulty_surface.hpp"
#include "inspect/commands.hpp"
#include "inspect/inspect_fixture.hpp"
#include "mesh/mesh_data.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepTools.hxx>
#include <GeomAPI_PointsToBSplineSurface.hxx>
#include <Geom_BSplineSurface.hxx>
#include <NCollection_Array2.hxx>
#include <NCollection_IndexedMap.hxx>
#include <NCollection_List.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <functional>
#include <limits>
#include <map>
#include <memory>
#include <numbers>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

constexpr double kPi = std::numbers::pi;
using Polyline = std::vector<gp_Pnt>;
using Clock = std::chrono::steady_clock;
double msSince(Clock::time_point t0) { return std::chrono::duration<double, std::milli>(Clock::now() - t0).count(); }

// ------------------------------------------------------------------------------------------------ bodies

// A body as the engine keeps it after a model.sync: its shape with every face named f0, f1 ..., and the mesh key of its display mesh.
class Body {
public:
    explicit Body(const TopoDS_Shape& shape) {
        shape_.shape = shape;
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> faces;
        TopExp::MapShapes(shape, TopAbs_FACE, faces);
        for (int i = 1; i <= faces.Extent(); ++i) shape_.faces.push_back({"f" + std::to_string(i - 1), faces(i)});
        display_.info.meshKey = "mesh-key-1";
    }
    inspect::InspectContext context(model::DisplayAccuracy accuracy = model::DisplayAccuracy::Normal, CancelCheck cancelled = [] { return false; }) const {
        std::map<std::string, inspect::BuiltBody> bodies;
        bodies.emplace("b1", inspect::BuiltBody{"b1", &shape_, &display_});
        return inspect::InspectContext("analysis.isocurves", std::move(bodies), 7, accuracy, std::move(cancelled));
    }
    const model::BodyShape& shape() const { return shape_; }
    // The name of the first face for which `pick` says yes.
    std::string faceWhere(const std::function<bool(const TopoDS_Face&)>& pick) const {
        for (const model::Named& n : shape_.faces)
            if (pick(TopoDS::Face(n.shape))) return n.name;
        FAIL("no such face");
        return {};
    }

private:
    model::BodyShape shape_;
    model::MeshedBody display_;
};

TopoDS_Shape holedPlate(int n, double pitch, double r, double t) {
    NCollection_List<TopoDS_Shape> arguments, tools;
    arguments.Append(BRepPrimAPI_MakeBox(n * pitch, n * pitch, t).Shape());
    for (int i = 0; i < n; ++i)
        for (int j = 0; j < n; ++j) tools.Append(BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt((i + 0.5) * pitch, (j + 0.5) * pitch, -1.0), gp_Dir(0, 0, 1)), r, t + 2.0).Shape());
    BRepAlgoAPI_Cut cut;
    cut.SetArguments(arguments);
    cut.SetTools(tools);
    cut.Build();
    REQUIRE(cut.IsDone());
    return cut.Shape();
}

// A prism 80 x 60 x 30 whose top and bottom are the same B-spline surface (a wave).
TopoDS_Shape waveSolid() {
    NCollection_Array2<gp_Pnt> points(1, 17, 1, 13);
    for (int i = 1; i <= 17; ++i)
        for (int j = 1; j <= 13; ++j) {
            const double x = (i - 1) * 5.0, y = (j - 1) * 5.0;
            points.SetValue(i, j, gp_Pnt(x, y, 6.0 * std::sin(x / 14.0) * std::cos(y / 11.0) + 0.002 * x * y));
        }
    const GeomAPI_PointsToBSplineSurface approx(points, 3, 8, GeomAbs_C2, 1e-6);
    const TopoDS_Face top = BRepBuilderAPI_MakeFace(occ::handle<Geom_Surface>(approx.Surface()), 1e-7).Face();
    return BRepPrimAPI_MakePrism(top, gp_Vec(0, 0, -30)).Shape();
}

// ------------------------------------------------------------------------------------------------ answers

struct Lines {
    protocol::IsocurvesResult message;
    std::vector<Polyline> lines;
    const protocol::IsocurveFace& face(const std::string& name) const {
        for (const protocol::IsocurveFace& f : message.faces)
            if (f.name == name) return f;
        FAIL("no face " << name << " in the answer");
        return message.faces.front();
    }
    // The pieces of one face along u (first) or along v.
    std::vector<Polyline> of(const std::string& name, bool alongU) const {
        const protocol::IsocurveFace& f = face(name);
        std::vector<Polyline> out;
        const auto from = f.lineStart + (alongU ? 0 : f.uLineCount), to = f.lineStart + (alongU ? f.uLineCount : f.lineCount);
        for (auto i = from; i < to; ++i) out.push_back(lines[static_cast<std::size_t>(i)]);
        return out;
    }
};

// The polylines of the two buffers of an answer, with the checks every answer must pass: starts rise from 0 to the number of points.
Lines decode(const protocol::IsocurvesResult& m, const std::vector<std::uint8_t>& payload) {
    Lines out;
    out.message = m;
    REQUIRE(m.lines.points.offset % protocol::kPayloadAlignment == 0);
    REQUIRE(m.lines.starts.offset % protocol::kPayloadAlignment == 0);
    REQUIRE(static_cast<std::size_t>(m.lines.points.offset + m.lines.points.byteLength) <= payload.size());
    REQUIRE(static_cast<std::size_t>(m.lines.starts.offset + m.lines.starts.byteLength) <= payload.size());
    REQUIRE(m.lines.points.byteLength == m.lines.pointCount * 12);
    REQUIRE(m.lines.starts.byteLength == (m.lines.lineCount + 1) * 4);
    std::vector<float> points(static_cast<std::size_t>(m.lines.pointCount * 3));
    std::vector<std::uint32_t> starts(static_cast<std::size_t>(m.lines.lineCount + 1));
    if (!points.empty()) std::memcpy(points.data(), payload.data() + m.lines.points.offset, static_cast<std::size_t>(m.lines.points.byteLength));
    std::memcpy(starts.data(), payload.data() + m.lines.starts.offset, static_cast<std::size_t>(m.lines.starts.byteLength));
    CHECK(starts.front() == 0);
    CHECK(starts.back() == m.lines.pointCount);
    for (std::size_t i = 0; i < starts.size(); ++i) {
        if (i + 1 < starts.size()) CHECK(starts[i + 1] >= starts[i] + 2);  // every line has two points at least
        if (i + 1 == starts.size()) break;
        Polyline line;
        for (auto k = starts[i]; k < starts[i + 1]; ++k) line.emplace_back(points[3 * k], points[3 * k + 1], points[3 * k + 2]);
        out.lines.push_back(std::move(line));
    }
    // The faces tile the lines: each starts where the one before ended, and together they are all.
    std::int64_t next = 0;
    for (const protocol::IsocurveFace& f : m.faces) {
        CHECK(f.lineStart == next);
        CHECK(f.uLineCount <= f.lineCount);
        next += f.lineCount;
    }
    CHECK(next == m.lines.lineCount);
    return out;
}

Lines run(const Body& body, std::int64_t count, std::optional<std::vector<std::string>> faces = std::nullopt, model::DisplayAccuracy accuracy = model::DisplayAccuracy::Normal) {
    protocol::AnalysisIsocurvesCommand c;
    c.body = "b1";
    c.count = count;
    c.faces = std::move(faces);
    const auto answer = inspect::isocurves(c, body.context(accuracy));
    return decode(answer.message, answer.payload);
}

double lengthOf(const Polyline& p) {
    double sum = 0.0;
    for (std::size_t i = 0; i + 1 < p.size(); ++i) sum += p[i].Distance(p[i + 1]);
    return sum;
}

bool isClosed(const Polyline& p) { return p.size() > 2 && p.front().Distance(p.back()) == 0.0; }

// The length of a line of the surface by a dense sampling of its parameters (the reference for a surface without a formula).
double denseLength(const BRepAdaptor_Surface& s, bool alongU, double fixed, double a, double b) {
    const int n = 20000;
    double sum = 0.0;
    gp_Pnt last = alongU ? s.Value(a, fixed) : s.Value(fixed, a);
    for (int i = 1; i <= n; ++i) {
        const double t = a + (b - a) * i / n;
        const gp_Pnt p = alongU ? s.Value(t, fixed) : s.Value(fixed, t);
        sum += last.Distance(p);
        last = p;
    }
    return sum;
}

double xyRadius(const gp_Pnt& p, double cx = 0.0, double cy = 0.0) { return std::hypot(p.X() - cx, p.Y() - cy); }

} // namespace

// ------------------------------------------------------------------------------------------------ the plate with 400 holes

TEST_CASE("isocurves: the top of a plate with 400 holes is cut at every hole, exactly, in 840 pieces for 20 lines in each direction") {
    const Body plate(holedPlate(20, 20.0, 4.0, 10.0));
    REQUIRE(plate.shape().faces.size() == 406);
    const std::string top = plate.faceWhere([](const TopoDS_Face& f) {
        const BRepAdaptor_Surface s(f, false);
        double u0, u1, v0, v1;
        BRepTools::UVBounds(f, u0, u1, v0, v1);
        return s.GetType() == GeomAbs_Plane && s.Value((u0 + u1) / 2, (v0 + v1) / 2).Z() > 9.9;
    });
    const auto t0 = Clock::now();
    const Lines result = run(plate, 20, std::vector<std::string>{top});
    const double ms = msSince(t0);
    MESSAGE("top face of the plate, 20 + 20 lines: " << ms << " ms, " << result.lines.size() << " pieces");

    // 20 lines run through a row of 20 holes each: 21 pieces, the two outer ones 6 mm long, the 19 between the holes 12 mm.
    const protocol::IsocurveFace& face = result.face(top);
    CHECK(face.lineCount == 840);
    CHECK(face.uLineCount == 420);
    for (const bool alongU : {true, false}) {
        const std::vector<Polyline> pieces = result.of(top, alongU);
        REQUIRE(pieces.size() == 420);
        std::map<long, std::vector<const Polyline*>> byLine;  // the constant coordinate in micrometres
        for (const Polyline& p : pieces) {
            CHECK(p.size() == 2);  // a straight line on a plane needs no more points
            const double fixed = alongU ? p.front().Y() : p.front().X();
            byLine[std::lround(fixed * 1000.0)].push_back(&p);
        }
        REQUIRE(byLine.size() == 20);
        int line = 0;
        for (const auto& [key, group] : byLine) {
            CHECK(static_cast<double>(key) / 1000.0 == doctest::Approx((line + 0.5) * 20.0).epsilon(1e-6));
            REQUIRE(group.size() == 21);
            int shortPieces = 0, longPieces = 0;
            for (const Polyline* p : group) {
                const double length = lengthOf(*p);
                if (std::abs(length - 6.0) < 1e-3) ++shortPieces;
                else if (std::abs(length - 12.0) < 1e-3) ++longPieces;
                // Every end lies on the wall of a hole or on the edge of the plate: the distance from the centre of the nearest hole is the radius.
                for (const gp_Pnt* end : {&p->front(), &p->back()}) {
                    const double x = std::remainder(end->X() - 10.0, 20.0), y = std::remainder(end->Y() - 10.0, 20.0);
                    const bool onHole = std::abs(std::hypot(x, y) - 4.0) < 1e-4;
                    const bool onEdge = std::min({end->X(), 400.0 - end->X(), end->Y(), 400.0 - end->Y()}) < 1e-4;
                    CHECK((onHole || onEdge));
                }
            }
            CHECK(shortPieces == 2);
            CHECK(longPieces == 19);
            ++line;
        }
    }
}

TEST_CASE("isocurves: lines that run between the holes are not cut; every hole wall is 20 whole turns and 20 straight lines") {
    const Body plate(holedPlate(20, 20.0, 4.0, 10.0));
    const auto t0 = Clock::now();
    const Lines result = run(plate, 10);
    const double ms = msSince(t0);
    MESSAGE("plate with 400 holes, 406 faces, 10 + 10 lines each: " << ms << " ms, " << result.lines.size() << " pieces, " << result.message.lines.pointCount << " points");
    REQUIRE(result.message.faces.size() == 406);
    int plates = 0, walls = 0;
    for (const protocol::IsocurveFace& f : result.message.faces) {
        if (f.lineCount == 20) {
            // The ten lines of each direction lie 20 mm from a hole row and 10 mm from its hole: nothing cuts them.
            CHECK(f.uLineCount == 10);
            ++plates;
        } else {
            CHECK(f.lineCount == 20);
        }
        ++walls;
    }
    CHECK(plates == 406);
    CHECK(walls == 406);
    // A hole wall: the ten circles are whole turns in one piece each, closed.
    const std::string wall = plate.faceWhere([](const TopoDS_Face& f) { return BRepAdaptor_Surface(f, false).GetType() == GeomAbs_Cylinder; });
    const Lines wallOnly = run(plate, 20, std::vector<std::string>{wall});
    CHECK(wallOnly.face(wall).lineCount == 40);
    CHECK(wallOnly.face(wall).uLineCount == 20);
    for (const Polyline& turn : wallOnly.of(wall, true)) {
        CHECK(isClosed(turn));
        CHECK(lengthOf(turn) == doctest::Approx(2.0 * kPi * 4.0).epsilon(3e-3));
        for (const gp_Pnt& p : turn) CHECK(xyRadius(p, 10.0, 10.0) == doctest::Approx(4.0).epsilon(1e-4).scale(1.0));
    }
    for (const Polyline& axial : wallOnly.of(wall, false)) {
        CHECK(axial.size() == 2);
        CHECK(lengthOf(axial) == doctest::Approx(10.0).epsilon(1e-6));
    }
}

TEST_CASE("isocurves: a plain box has the lines of its faces whole, straight, with two points each") {
    const Body box(BRepPrimAPI_MakeBox(60, 40, 20).Shape());
    const Lines result = run(box, 5);
    REQUIRE(result.message.faces.size() == 6);
    for (const protocol::IsocurveFace& f : result.message.faces) {
        CHECK(f.lineCount == 10);
        CHECK(f.uLineCount == 5);
    }
    for (const Polyline& p : result.lines) {
        CHECK(p.size() == 2);
        const double length = lengthOf(p);
        const bool known = std::abs(length - 60.0) < 1e-4 || std::abs(length - 40.0) < 1e-4 || std::abs(length - 20.0) < 1e-4;
        CHECK(known);
    }
    // One line per direction goes through the middle of the face: the middle line of 5 is at the half of the range.
    const std::string top = box.faceWhere([](const TopoDS_Face& f) {
        double u0, u1, v0, v1;
        BRepTools::UVBounds(f, u0, u1, v0, v1);
        return BRepAdaptor_Surface(f, false).Value((u0 + u1) / 2, (v0 + v1) / 2).Z() > 19.9;
    });
    const std::vector<Polyline> along = result.of(top, true);
    REQUIRE(along.size() == 5);
    CHECK(along[2].front().Y() == doctest::Approx(20.0).epsilon(1e-6));  // or X, whichever way the face stands: the middle is the middle
}

// ------------------------------------------------------------------------------------------------ cylinder with a seam

TEST_CASE("isocurves: a cylinder: whole turns closed in one piece, straight lines as long as the cylinder, the discs cut at the circle") {
    const double r = 10.0, h = 30.0;
    const Body cylinder(BRepPrimAPI_MakeCylinder(r, h).Shape());
    const Lines result = run(cylinder, 12);
    REQUIRE(result.message.faces.size() == 3);
    const std::string side = cylinder.faceWhere([](const TopoDS_Face& f) { return BRepAdaptor_Surface(f, false).GetType() == GeomAbs_Cylinder; });
    CHECK(result.face(side).lineCount == 24);
    CHECK(result.face(side).uLineCount == 12);
    int index = 0;
    for (const Polyline& turn : result.of(side, true)) {
        CHECK(isClosed(turn));
        // The 32 chords of 11.25 degrees fall short of the circle by 0.16 percent.
        CHECK(lengthOf(turn) <= 2.0 * kPi * r);
        CHECK(lengthOf(turn) == doctest::Approx(2.0 * kPi * r).epsilon(2e-3));
        for (const gp_Pnt& p : turn) CHECK(xyRadius(p) == doctest::Approx(r).epsilon(1e-6));
        CHECK(turn.front().Z() == doctest::Approx((index + 0.5) * h / 12.0).epsilon(1e-6));
        ++index;
    }
    index = 0;
    for (const Polyline& axial : result.of(side, false)) {
        REQUIRE(axial.size() == 2);
        CHECK(lengthOf(axial) == doctest::Approx(h).epsilon(1e-6));
        const double angle = (index + 0.5) * 2.0 * kPi / 12.0;
        CHECK(axial.front().X() == doctest::Approx(r * std::cos(angle)).epsilon(1e-6).scale(1.0));
        CHECK(axial.front().Y() == doctest::Approx(r * std::sin(angle)).epsilon(1e-6).scale(1.0));
        ++index;
    }
    // The discs: every line is one chord, its two ends on the circle, its length 2 sqrt(r^2 - d^2) for a distance d from the middle.
    for (const protocol::IsocurveFace& f : result.message.faces) {
        if (f.name == side) continue;
        CHECK(f.lineCount == 24);
        for (const bool alongU : {true, false})
            for (const Polyline& chord : result.of(f.name, alongU)) {
                REQUIRE(chord.size() == 2);
                const double d = alongU ? chord.front().Y() : chord.front().X();
                CHECK(lengthOf(chord) == doctest::Approx(2.0 * std::sqrt(r * r - d * d)).epsilon(1e-5));
                CHECK(xyRadius(chord.front()) == doctest::Approx(r).epsilon(1e-5));
                CHECK(xyRadius(chord.back()) == doctest::Approx(r).epsilon(1e-5));
            }
    }
}

TEST_CASE("isocurves: a line that a hole cuts is one piece through the seam, not two") {
    const double r = 10.0, h = 30.0, holeRadius = 3.0, holeHeight = 15.0;
    // The seam of the cylinder is at +X; the hole is in the wall at -X, so the circles through it cross the seam on their way round.
    BRepAlgoAPI_Cut cut(BRepPrimAPI_MakeCylinder(r, h).Shape(), BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(-20.0, 0.0, holeHeight), gp_Dir(1, 0, 0)), holeRadius, 15.0).Shape());
    REQUIRE(cut.IsDone());
    const Body body(cut.Shape());
    const std::string side = body.faceWhere([](const TopoDS_Face& f) { return BRepAdaptor_Surface(f, false).GetType() == GeomAbs_Cylinder && f.Orientation() != TopAbs_REVERSED; });
    const Lines result = run(body, 12, std::vector<std::string>{side});
    // 12 circles at 1.25, 3.75 ... 28.75: the ones at 13.75 and 16.25 run into the hole (z between 12 and 18).
    CHECK(result.face(side).uLineCount == 12);
    int interrupted = 0;
    for (const Polyline& circle : result.of(side, true)) {
        const double z = circle.front().Z();
        if (std::abs(z - holeHeight) > holeRadius) {
            CHECK(isClosed(circle));
            continue;
        }
        ++interrupted;
        CHECK_FALSE(isClosed(circle));
        // The two ends are on the wall of the hole: its distance from the hole's axis is the radius.
        for (const gp_Pnt* end : {&circle.front(), &circle.back()}) {
            CHECK(std::hypot(end->Y(), end->Z() - holeHeight) == doctest::Approx(holeRadius).epsilon(1e-3));
            CHECK(end->X() < 0.0);
        }
        // The arc runs the long way round: the whole circle less the part in front of the hole, 2 asin(half chord / r) of it.
        const double half = std::sqrt(holeRadius * holeRadius - (z - holeHeight) * (z - holeHeight));
        const double expected = r * (2.0 * kPi - 2.0 * std::asin(half / r));
        CHECK(lengthOf(circle) == doctest::Approx(expected).epsilon(4e-3));
        // It passes the seam in a point of its own: the point at +X on this height.
        const bool throughSeam = std::any_of(circle.begin(), circle.end(), [&](const gp_Pnt& p) { return p.Distance(gp_Pnt(r, 0.0, z)) < 1e-5; });
        CHECK(throughSeam);
    }
    CHECK(interrupted == 2);
}

// ------------------------------------------------------------------------------------------------ sphere and torus

TEST_CASE("isocurves: a sphere: latitude circles closed, meridians from pole to pole") {
    const double r = 15.0;
    const Body sphere(BRepPrimAPI_MakeSphere(r).Shape());
    const Lines result = run(sphere, 8);
    REQUIRE(result.message.faces.size() == 1);
    const std::string face = result.message.faces.front().name;
    CHECK(result.face(face).lineCount == 16);
    CHECK(result.face(face).uLineCount == 8);
    int i = 0;
    for (const Polyline& circle : result.of(face, true)) {
        const double latitude = -kPi / 2.0 + (i + 0.5) * kPi / 8.0;
        CHECK(isClosed(circle));
        CHECK(circle.front().Z() == doctest::Approx(r * std::sin(latitude)).epsilon(1e-6).scale(1.0));
        CHECK(lengthOf(circle) == doctest::Approx(2.0 * kPi * r * std::cos(latitude)).epsilon(5e-3));
        ++i;
    }
    for (const Polyline& meridian : result.of(face, false)) {
        // From pole to pole: both ends on the axis at the two poles.
        CHECK(xyRadius(meridian.front()) < 1e-4);
        CHECK(xyRadius(meridian.back()) < 1e-4);
        CHECK(std::abs(meridian.front().Z()) == doctest::Approx(r).epsilon(1e-6));
        CHECK(meridian.front().Z() * meridian.back().Z() < 0.0);
        CHECK(lengthOf(meridian) == doctest::Approx(kPi * r).epsilon(3e-3));
    }
}

TEST_CASE("isocurves: a torus has no ends: every line is a closed circle, round the axis or round the tube") {
    const double big = 30.0, small = 6.0;
    const Body torus(BRepPrimAPI_MakeTorus(big, small).Shape());
    const Lines result = run(torus, 6);
    REQUIRE(result.message.faces.size() == 1);
    const std::string face = result.message.faces.front().name;
    CHECK(result.face(face).lineCount == 12);
    CHECK(result.face(face).uLineCount == 6);
    double alongTotal = 0.0;
    for (const Polyline& p : result.of(face, true)) {
        CHECK(isClosed(p));
        alongTotal += lengthOf(p);
    }
    // The six circles round the axis have the radii R + r cos(v) with v in the middle of six equal steps: the cosines cancel.
    CHECK(alongTotal == doctest::Approx(6.0 * 2.0 * kPi * big).epsilon(3e-3));
    for (const Polyline& p : result.of(face, false)) {
        CHECK(isClosed(p));
        CHECK(lengthOf(p) == doctest::Approx(2.0 * kPi * small).epsilon(3e-3));
    }
}

// ------------------------------------------------------------------------------------------------ free-form

TEST_CASE("isocurves: a free-form surface has one piece for every line, as long as a dense sampling of the surface says") {
    const Body wave(waveSolid());
    const Lines result = run(wave, 10);
    int bsplines = 0;
    for (const model::Named& n : wave.shape().faces) {
        const TopoDS_Face face = TopoDS::Face(n.shape);
        const BRepAdaptor_Surface surface(face, true);
        if (surface.GetType() != GeomAbs_BSplineSurface) continue;
        ++bsplines;
        CHECK(result.face(n.name).lineCount == 20);
        double u0, u1, v0, v1;
        BRepTools::UVBounds(face, u0, u1, v0, v1);
        for (const bool alongU : {true, false}) {
            const std::vector<Polyline> lines = result.of(n.name, alongU);
            REQUIRE(lines.size() == 10);
            for (std::size_t i = 0; i < lines.size(); ++i) {
                const double fixed = alongU ? v0 + (v1 - v0) * (static_cast<double>(i) + 0.5) / 10.0 : u0 + (u1 - u0) * (static_cast<double>(i) + 0.5) / 10.0;
                const double reference = alongU ? denseLength(surface, true, fixed, u0, u1) : denseLength(surface, false, fixed, v0, v1);
                CHECK(lines[i].size() > 2);
                CHECK(lengthOf(lines[i]) <= reference);
                // A chain of chords is shorter than its curve by a share that the chord deviation of the display accuracy (0.05 mm) bounds.
                CHECK(lengthOf(lines[i]) == doctest::Approx(reference).epsilon(1e-3));
            }
        }
    }
    CHECK(bsplines == 2);
}

// ------------------------------------------------------------------------------------------------ accuracy

TEST_CASE("isocurves: the display accuracy decides how many points a curve has, and the chords keep to it") {
    const double r = 10.0;
    const Body cylinder(BRepPrimAPI_MakeCylinder(r, 30.0).Shape());
    const std::string side = cylinder.faceWhere([](const TopoDS_Face& f) { return BRepAdaptor_Surface(f, false).GetType() == GeomAbs_Cylinder; });
    std::vector<std::size_t> points;
    for (const auto accuracy : {model::DisplayAccuracy::Normal, model::DisplayAccuracy::Fine, model::DisplayAccuracy::VeryFine}) {
        const model::MeshQuality quality = model::meshQuality(accuracy);
        const Lines result = run(cylinder, 3, std::vector<std::string>{side}, accuracy);
        const Polyline turn = result.of(side, true).front();
        points.push_back(turn.size());
        double worstSag = 0.0, worstTurn = 0.0;
        for (std::size_t i = 0; i + 1 < turn.size(); ++i) {
            const gp_Pnt middle((turn[i].XYZ() + turn[i + 1].XYZ()) / 2.0);
            worstSag = std::max(worstSag, r - xyRadius(middle));
            if (i + 2 < turn.size()) worstTurn = std::max(worstTurn, gp_Vec(turn[i], turn[i + 1]).Angle(gp_Vec(turn[i + 1], turn[i + 2])));
        }
        INFO(model::nameOf(accuracy) << ": " << turn.size() << " points, sag " << worstSag << ", turn " << worstTurn * 180.0 / kPi);
        CHECK(worstSag <= quality.deflection + 1e-9);
        CHECK(worstTurn * 180.0 / kPi <= quality.angleDeg + 1e-6);
    }
    CHECK(points[0] < points[1]);
    CHECK(points[1] < points[2]);
}

// ------------------------------------------------------------------------------------------------ the answer and what is refused

TEST_CASE("isocurves: the answer names the body, its mesh key, the revision and the count; faces come in the order asked, missing ones are listed") {
    const Body box(BRepPrimAPI_MakeBox(10, 10, 10).Shape());
    const Lines result = run(box, 4, std::vector<std::string>{"f3", "nothing", "f1", "f3"});
    CHECK(result.message.body == "b1");
    CHECK(result.message.meshKey == "mesh-key-1");
    CHECK(result.message.revision == 7);
    CHECK(result.message.count == 4);
    REQUIRE(result.message.faces.size() == 2);
    CHECK(result.message.faces[0].name == "f3");
    CHECK(result.message.faces[1].name == "f1");
    CHECK(result.message.missingFaces == std::vector<std::string>{"nothing"});
    CHECK(result.message.lines.lineCount == 16);
    CHECK(result.message.timeMs >= 0.0);
}

TEST_CASE("isocurves: one line per direction and a hundred are both allowed; nothing else") {
    const Body box(BRepPrimAPI_MakeBox(10, 20, 30).Shape());
    CHECK(run(box, 1).message.lines.lineCount == 12);
    CHECK(run(box, 100).message.lines.lineCount == 1200);
    for (const std::int64_t count : {std::int64_t{0}, std::int64_t{101}, std::int64_t{-3}}) {
        protocol::AnalysisIsocurvesCommand c;
        c.body = "b1";
        c.count = count;
        try {
            (void)inspect::isocurves(c, box.context());
            FAIL("count " << count << " was taken");
        } catch (const EngineError& e) {
            CHECK(e.code() == protocol::err::kBadMessage);
        }
    }
}

TEST_CASE("isocurves: an unknown body, a mesh body and a stopped command are refused with their own codes") {
    const Body box(BRepPrimAPI_MakeBox(10, 10, 10).Shape());
    protocol::AnalysisIsocurvesCommand c;
    c.count = 3;
    c.body = "b9";
    try {
        (void)inspect::isocurves(c, box.context());
        FAIL("an unknown body was taken");
    } catch (const EngineError& e) {
        CHECK(e.code() == protocol::err::kUnknownBody);
    }
    c.body = "b1";
    try {
        (void)inspect::isocurves(c, box.context(model::DisplayAccuracy::Normal, [] { return true; }));
        FAIL("a stopped command went on");
    } catch (const EngineError& e) {
        CHECK(e.code() == protocol::err::kCancelled);
    }
    model::BodyShape meshBody;
    meshBody.mesh = std::make_shared<mesh::TriangleMesh>();
    model::MeshedBody display;
    std::map<std::string, inspect::BuiltBody> bodies;
    bodies.emplace("b1", inspect::BuiltBody{"b1", &meshBody, &display});
    const inspect::InspectContext context("analysis.isocurves", std::move(bodies), 1, model::DisplayAccuracy::Normal, [] { return false; });
    try {
        (void)inspect::isocurves(c, context);
        FAIL("a mesh body was taken");
    } catch (const EngineError& e) {
        CHECK(e.code() == protocol::err::kUnsuitableBody);
    }
}

// ------------------------------------------------------------------------------------------------ through the engine core

namespace {

Json cylinderDocument(double radius, double height) {
    return document(Json::array({sketchStep("f1", disc("1", 0.0, 0.0, radius)), profileExtrude("f2", "f1", "c1", height, "newBody", "b1")}), Json::array({body("b1", "f2")}));
}

Lines fromReply(const Reply& r) {
    REQUIRE(r.header["type"] == "isocurvesResult");
    // Results are written but never read by the engine, so the header is read here field by field.
    const Json& h = r.header;
    protocol::IsocurvesResult m;
    m.body = h["body"].get<std::string>();
    m.meshKey = h["meshKey"].get<std::string>();
    m.count = h["count"].get<std::int64_t>();
    m.revision = h["revision"].get<std::int64_t>();
    for (const Json& f : h["faces"]) {
        protocol::IsocurveFace face;
        face.name = f["name"].get<std::string>();
        face.lineStart = f["lineStart"].get<std::int64_t>();
        face.lineCount = f["lineCount"].get<std::int64_t>();
        face.uLineCount = f["uLineCount"].get<std::int64_t>();
        m.faces.push_back(face);
    }
    const Json& l = h["lines"];
    m.lines.lineCount = l["lineCount"].get<std::int64_t>();
    m.lines.pointCount = l["pointCount"].get<std::int64_t>();
    m.lines.points.offset = l["points"]["offset"].get<std::int64_t>();
    m.lines.points.byteLength = l["points"]["byteLength"].get<std::int64_t>();
    m.lines.starts.offset = l["starts"]["offset"].get<std::int64_t>();
    m.lines.starts.byteLength = l["starts"]["byteLength"].get<std::int64_t>();
    return decode(m, r.payload);
}

} // namespace

TEST_CASE("isocurves: lines the kernel cannot compute are counted, the others still come") {
    // A square of 10 mm with four lines in each direction, at 1.25, 3.75, 6.25 and 8.75.
    const auto flat = [](double u, double v) { return gp_Pnt(u, v, 0); };
    SUBCASE("none") {
        const Lines r = run(Body(faultyFace(10.0, flat)), 4);
        REQUIRE(r.message.faces.size() == 1);
        CHECK(r.message.faces[0].lineCount == 8);
        CHECK_FALSE(r.message.faces[0].failedLines.has_value());
    }
    SUBCASE("the kernel throws for u above 8") {
        const Lines r = run(Body(faultyFace(10.0, [&](double u, double v) { return u > 8.0 ? throw Standard_Failure("no point here") : flat(u, v); })), 4);
        // The four lines along u run into it, and so does the last one along v.
        CHECK(r.message.faces[0].failedLines == 5);
        CHECK(r.message.faces[0].uLineCount == 0);
        CHECK(r.message.faces[0].lineCount == 3);
    }
    SUBCASE("the points are no numbers for v above 8") {
        const double nan = std::numeric_limits<double>::quiet_NaN();
        const Lines r = run(Body(faultyFace(10.0, [&](double u, double v) { return v > 8.0 ? gp_Pnt(nan, nan, nan) : flat(u, v); })), 4);
        CHECK(r.message.faces[0].failedLines == 5);
        CHECK(r.message.faces[0].uLineCount == 3);
        CHECK(r.message.faces[0].lineCount == 3);
    }
    SUBCASE("nothing of the face can be computed") {
        const Body none(faultyFace(10.0, [](double, double) -> gp_Pnt { throw Standard_Failure("no point here"); }));
        const Lines r = run(none, 4);
        CHECK(r.message.faces[0].failedLines == 8);
        CHECK(r.message.faces[0].lineCount == 0);
    }
    SUBCASE("a face without an end") {
        const Lines r = run(Body(BRepBuilderAPI_MakeFace(gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1))).Face()), 3);
        CHECK(r.message.faces[0].failedLines == 6);
        CHECK(r.message.faces[0].lineCount == 0);
    }
}

TEST_CASE("isocurves: a cancel while one face is trimmed ends the command, with one \"was cancelled.\" in the message") {
    const Body plate(holedPlate(10, 10.0, 3.0, 5.0));
    const std::string top = plate.faceWhere([](const TopoDS_Face& f) {
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> edges;
        TopExp::MapShapes(f, TopAbs_EDGE, edges);
        return edges.Extent() > 50;
    });
    protocol::AnalysisIsocurvesCommand c;
    c.body = "b1";
    c.count = 20;
    c.faces = std::vector<std::string>{top};
    int asked = 0;
    try {
        // The face is asked for once before it is worked on; the rest are its lines.
        (void)inspect::isocurves(c, plate.context(model::DisplayAccuracy::Normal, [&] { return ++asked >= 5; }));
        FAIL("not cancelled");
    } catch (const EngineError& e) {
        CHECK(e.code() == "cancelled");
        CHECK(std::string(e.what()) == "Command \"analysis.isocurves\" was cancelled.");
        CHECK(asked == 5);
    }
}

TEST_CASE("isocurves: through the engine, with the payload, the faces of a real extruded cylinder, and the display mesh is left as it was") {
    InspectClient c;
    const Json doc = cylinderDocument(5.0, 10.0);
    const Reply built = c.sync(doc);
    REQUIRE(built.header["outcome"] == "ok");
    const std::string meshKey = built.header["bodies"][0]["meshKey"].get<std::string>();

    const Reply r = c.call(Json{{"type", "analysis.isocurves"}, {"body", "b1"}, {"count", 6}});
    INFO(r.header.dump().substr(0, 600));
    const Lines result = fromReply(r);
    CHECK(result.message.meshKey == meshKey);
    CHECK(result.message.revision == r.header["revision"].get<std::int64_t>());
    REQUIRE(result.message.faces.size() == 3);
    const protocol::IsocurveFace side = result.face("f2:side:c1");
    CHECK(side.lineCount == 12);
    CHECK(side.uLineCount == 6);
    for (const Polyline& turn : result.of("f2:side:c1", true)) {
        CHECK(isClosed(turn));
        CHECK(lengthOf(turn) == doctest::Approx(2.0 * kPi * 5.0).epsilon(3e-3));
    }
    for (const Polyline& axial : result.of("f2:side:c1", false)) CHECK(lengthOf(axial) == doctest::Approx(10.0).epsilon(1e-6));

    // A finer accuracy of the next model.sync gives more points; the same request twice gives the same bytes; the mesh key of the body is its own.
    const Reply again = c.call(Json{{"type", "analysis.isocurves"}, {"body", "b1"}, {"count", 6}});
    CHECK(again.payload == r.payload);
    const Reply fine = c.sync(doc, Json{{"displayAccuracy", "veryFine"}});
    REQUIRE(fine.header["outcome"] == "ok");
    const Reply finer = c.call(Json{{"type", "analysis.isocurves"}, {"body", "b1"}, {"count", 6}});
    CHECK(fromReply(finer).message.lines.pointCount > result.message.lines.pointCount);
    CHECK(fromReply(finer).message.meshKey == fine.header["bodies"][0]["meshKey"].get<std::string>());
    CHECK(fromReply(finer).message.revision > result.message.revision);

    // The body is another one after a change: the answer of the old one says so by its mesh key.
    const Reply changed = c.sync(cylinderDocument(5.0, 12.0));
    REQUIRE(changed.header["outcome"] == "ok");
    CHECK(changed.header["bodies"][0]["meshKey"].get<std::string>() != meshKey);
    CHECK(fromReply(c.call(Json{{"type", "analysis.isocurves"}, {"body", "b1"}, {"count", 6}})).message.meshKey == changed.header["bodies"][0]["meshKey"].get<std::string>());
}

TEST_CASE("isocurves: through the engine, bad requests get an error and the engine keeps running") {
    InspectClient c;
    // Before any model.sync no body is built.
    CHECK(c.call(Json{{"type", "analysis.isocurves"}, {"body", "b1"}, {"count", 3}}).header["code"] == "unknown_body");
    REQUIRE(c.sync(cylinderDocument(5.0, 10.0)).header["outcome"] == "ok");
    CHECK(c.call(Json{{"type", "analysis.isocurves"}, {"body", "b9"}, {"count", 3}}).header["code"] == "unknown_body");
    CHECK(c.call(Json{{"type", "analysis.isocurves"}, {"body", "b1"}, {"count", 0}}).header["code"] == "bad_message");
    CHECK(c.call(Json{{"type", "analysis.isocurves"}, {"body", "b1"}, {"count", 101}}).header["code"] == "bad_message");
    CHECK(c.call(Json{{"type", "analysis.isocurves"}, {"body", "b1"}}).header["code"] == "bad_message");
    const Reply some = c.call(Json{{"type", "analysis.isocurves"}, {"body", "b1"}, {"count", 2}, {"faces", Json::array({"f2:side:c1", "gone"})}});
    REQUIRE(some.header["type"] == "isocurvesResult");
    CHECK(some.header["faces"].size() == 1);
    CHECK(some.header["missingFaces"] == Json::array({"gone"}));
    CHECK(c.call(Json{{"type", "ping"}}).header["type"] == "pong");
}
