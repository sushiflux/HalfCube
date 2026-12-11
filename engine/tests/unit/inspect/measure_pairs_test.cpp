// inspect.measure on pairs that are easy to get wrong, with bodies made here by hand: things that cross only with the insides of their
// faces, things inside a body of several solids, directions that are almost parallel, and measuring that must leave the bodies alone.
#include "inspect/commands.hpp"
#include "inspect/inspect_fixture.hpp"
#include "model/geometry.hpp"
#include "shape_state.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRep_Builder.hxx>
#include <GeomAPI_PointsToBSplineSurface.hxx>
#include <Geom_BSplineSurface.hxx>
#include <NCollection_Array2.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Trsf.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <map>
#include <memory>
#include <numbers>
#include <optional>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

constexpr double kPi = std::numbers::pi;

class Bodies {
public:
    void solid(const std::string& id, const TopoDS_Shape& shape) {
        auto made = std::make_unique<Made>();
        made->shape.shape = shape;
        int n = 0;
        for (TopExp_Explorer f(shape, TopAbs_FACE); f.More(); f.Next()) made->shape.faces.push_back({"face" + std::to_string(n++), f.Current()});
        n = 0;
        for (TopExp_Explorer e(shape, TopAbs_EDGE); e.More(); e.Next()) made->shape.edges.push_back({"edge" + std::to_string(n++), e.Current()});
        keep(id, std::move(made));
    }
    void meshBody(const std::string& id, const std::string& step, double area) {
        auto made = std::make_unique<Made>();
        made->shape.mesh = std::make_shared<const mesh::TriangleMesh>();
        protocol::BodyFace face;
        face.name = step + ":mesh";
        face.surface = "other";
        made->display.info.faces.push_back(face);
        made->display.info.area = area;
        keep(id, std::move(made));
    }
    const TopoDS_Shape& shape(const std::string& id) const { return made_.at(id)->shape.shape; }
    protocol::MeasureResult measure(const protocol::MeasureRef& a, const std::optional<protocol::MeasureRef>& b = std::nullopt, const CancelCheck& cancelled = {}) const {
        std::map<std::string, inspect::BuiltBody> built;
        for (const auto& [id, made] : made_) built[id] = inspect::BuiltBody{id, &made->shape, &made->display};
        const inspect::InspectContext context("inspect.measure", std::move(built), 3, model::DisplayAccuracy::Normal, cancelled);
        protocol::InspectMeasureCommand command;
        command.a = a;
        command.b = b;
        return inspect::measure(command, context).message;
    }
    protocol::MeasuredPair pair(const protocol::MeasureRef& a, const protocol::MeasureRef& b) const {
        const protocol::MeasureResult r = measure(a, b);
        REQUIRE(r.pair.has_value());
        return *r.pair;
    }
    double distance(const protocol::MeasureRef& a, const protocol::MeasureRef& b) const {
        const protocol::MeasuredPair p = pair(a, b);
        REQUIRE_FALSE(p.problem.has_value());
        REQUIRE(p.distance.has_value());
        return *p.distance;
    }

private:
    struct Made {
        model::BodyShape shape;
        model::MeshedBody display;
    };
    void keep(const std::string& id, std::unique_ptr<Made> made) {
        made->display.info.meshKey = "key-" + id;
        made_[id] = std::move(made);
    }
    std::map<std::string, std::unique_ptr<Made>> made_;
};

protocol::MeasureRef bodyOf(const std::string& id) {
    protocol::MeasureBodyRef r;
    r.body = id;
    return r;
}
protocol::MeasureRef faceOf(const std::string& id, const std::string& name) {
    protocol::BodyFaceGeomRef r;
    r.face.body = id;
    r.face.face = name;
    return r;
}
protocol::MeasureRef pointAt(double x, double y, double z) {
    protocol::MeasurePointRef r;
    r.point = {x, y, z};
    return r;
}
protocol::MeasureRef planeAt(const protocol::Vec3& point, const protocol::Vec3& normal) {
    protocol::MeasurePlaneRef r;
    r.plane.point = point;
    r.plane.normal = normal;
    return r;
}
protocol::MeasureRef lineAt(const protocol::Vec3& point, const protocol::Vec3& direction) {
    protocol::MeasureLineRef r;
    r.point = point;
    r.direction = direction;
    return r;
}
protocol::MeasureRef segmentOf(const protocol::Vec3& start, const protocol::Vec3& end) {
    protocol::MeasureSegmentRef r;
    r.start = start;
    r.end = end;
    return r;
}

// The name Bodies gives the face of the solid whose surface is of the type and, for a plane, whose outer side looks along `normal`.
std::string faceNamed(const TopoDS_Shape& shape, GeomAbs_SurfaceType type, const gp_Dir& normal = gp_Dir(0, 0, 1)) {
    int n = 0;
    for (TopExp_Explorer f(shape, TopAbs_FACE); f.More(); f.Next(), ++n) {
        const BRepAdaptor_Surface s(TopoDS::Face(f.Current()));
        if (s.GetType() != type) continue;
        if (type == GeomAbs_Plane) {
            gp_Dir out = s.Plane().Axis().Direction();
            if (!s.Plane().Direct()) out.Reverse();
            if (f.Current().Orientation() == TopAbs_REVERSED) out.Reverse();
            if (!out.IsEqual(normal, 1e-6)) continue;
        }
        return "face" + std::to_string(n);
    }
    FAIL("no such face");
    return {};
}

double lengthOf(const protocol::Vec3& v) { return std::sqrt(v.x * v.x + v.y * v.y + v.z * v.z); }
bool finite(const protocol::Vec3& v) { return std::isfinite(v.x) && std::isfinite(v.y) && std::isfinite(v.z); }

// A prism 80 x 60 x 30 below a B-spline surface.
double waveHeight(double x, double y) { return 6.0 * std::sin(x / 14.0) * std::cos(y / 11.0) + 0.002 * x * y; }
TopoDS_Shape waveSolid() {
    NCollection_Array2<gp_Pnt> points(1, 17, 1, 13);
    for (int i = 1; i <= 17; ++i)
        for (int j = 1; j <= 13; ++j) points.SetValue(i, j, gp_Pnt((i - 1) * 5.0, (j - 1) * 5.0, waveHeight((i - 1) * 5.0, (j - 1) * 5.0)));
    const GeomAPI_PointsToBSplineSurface approx(points, 3, 8, GeomAbs_C2, 1e-6);
    return BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(occ::handle<Geom_Surface>(approx.Surface()), 1e-7).Face(), gp_Vec(0, 0, -30)).Shape();
}

// A box 20 x 20 x 10 cut in two by a slot at x 8 to 12: one shape of two solids.
TopoDS_Shape slottedBox() {
    const TopoDS_Shape cut = BRepAlgoAPI_Cut(BRepPrimAPI_MakeBox(20.0, 20.0, 10.0).Shape(), BRepPrimAPI_MakeBox(gp_Pnt(8, -1, -1), 4.0, 22.0, 12.0).Shape()).Shape();
    int solids = 0;
    for (TopExp_Explorer s(cut, TopAbs_SOLID); s.More(); s.Next()) ++solids;
    REQUIRE(solids == 2);
    REQUIRE(cut.ShapeType() == TopAbs_COMPOUND);
    return cut;
}

} // namespace

TEST_CASE("measure pairs: inside one solid of a body of several the distance is 0, in the gap between them it is not") {
    Bodies b;
    b.solid("two", slottedBox());
    b.solid("small", BRepPrimAPI_MakeBox(gp_Pnt(14, 8, 4), 2.0, 2.0, 2.0).Shape());
    b.solid("gap", BRepPrimAPI_MakeBox(gp_Pnt(9, 8, 4), 2.0, 2.0, 2.0).Shape());
    CHECK(b.distance(pointAt(4, 10, 5), bodyOf("two")) == 0.0);
    CHECK(b.distance(bodyOf("two"), pointAt(16, 10, 5)) == 0.0);
    CHECK(b.distance(pointAt(10, 10, 5), bodyOf("two")) == doctest::Approx(2.0).epsilon(1e-9));
    CHECK(b.distance(bodyOf("small"), bodyOf("two")) == 0.0);
    CHECK(b.distance(bodyOf("two"), bodyOf("small")) == 0.0);
    CHECK(b.distance(bodyOf("gap"), bodyOf("two")) == doctest::Approx(1.0).epsilon(1e-9));
    CHECK(b.distance(segmentOf({3, 10, 5}, {5, 10, 5}), bodyOf("two")) == 0.0);
    // The places the distance is drawn between are one point, inside the body.
    const protocol::MeasuredPair p = b.pair(pointAt(4, 10, 5), bodyOf("two"));
    CHECK(p.from->x == doctest::Approx(4.0));
    CHECK(p.to->x == doctest::Approx(4.0));
}

TEST_CASE("measure pairs: things that cross only with the insides of their faces are 0 apart") {
    // The box ends at x = 0 and the ball of radius 5 around (3, 0, 0) is sunk 2 mm into that side: its poles and its seam (at x = 8) lie
    // outside, so no corner and no edge of either meets the other.
    Bodies b;
    b.solid("box", BRepPrimAPI_MakeBox(gp_Pnt(-40, -20, -20), 40.0, 40.0, 40.0).Shape());
    b.solid("ball", BRepPrimAPI_MakeSphere(gp_Pnt(3, 0, 0), 5.0).Shape());
    b.solid("apart", BRepPrimAPI_MakeSphere(gp_Pnt(7, 0, 0), 5.0).Shape());
    const std::string side = faceNamed(b.shape("box"), GeomAbs_Plane, gp_Dir(1, 0, 0));
    const std::string ball = faceNamed(b.shape("ball"), GeomAbs_Sphere);
    const auto onBoth = [](const protocol::MeasuredPair& p) {
        REQUIRE(p.distance.has_value());
        CHECK(*p.distance < 1e-9);
        // The place lies on the side of the box and on the ball.
        CHECK(std::abs(p.from->x) < 1e-6);
        CHECK(lengthOf({p.from->x - 3.0, p.from->y, p.from->z}) == doctest::Approx(5.0).epsilon(1e-6));
        CHECK(lengthOf({p.to->x - p.from->x, p.to->y - p.from->y, p.to->z - p.from->z}) < 1e-9);
    };
    onBoth(b.pair(bodyOf("box"), bodyOf("ball")));
    onBoth(b.pair(bodyOf("ball"), bodyOf("box")));
    onBoth(b.pair(faceOf("box", side), faceOf("ball", ball)));
    onBoth(b.pair(faceOf("ball", ball), bodyOf("box")));
    CHECK(b.distance(bodyOf("box"), bodyOf("apart")) == doctest::Approx(2.0).epsilon(1e-9));
    CHECK(b.distance(faceOf("box", side), bodyOf("apart")) == doctest::Approx(2.0).epsilon(1e-9));
}

TEST_CASE("measure pairs: a cylinder through the middle of a plate, a ball through a ball, and boxes that meet although the bodies do not") {
    Bodies b;
    b.solid("plate", BRepPrimAPI_MakeBox(gp_Pnt(-50, -50, 0), 100.0, 100.0, 5.0).Shape());
    b.solid("rod", BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, -20), gp_Dir(0, 0, 1)), 4.0, 50.0).Shape());
    b.solid("ballA", BRepPrimAPI_MakeSphere(gp_Pnt(200, 0, 0), 10.0).Shape());
    b.solid("ballB", BRepPrimAPI_MakeSphere(gp_Pnt(212, 3, 0), 10.0).Shape());
    b.solid("ballC", BRepPrimAPI_MakeSphere(gp_Pnt(215, 15, 0), 10.0).Shape());
    CHECK(b.distance(bodyOf("plate"), bodyOf("rod")) < 1e-9);
    CHECK(b.distance(faceOf("plate", faceNamed(b.shape("plate"), GeomAbs_Plane, gp_Dir(0, 0, 1))), faceOf("rod", faceNamed(b.shape("rod"), GeomAbs_Cylinder))) < 1e-9);
    CHECK(b.distance(bodyOf("ballA"), bodyOf("ballB")) < 1e-9);
    CHECK(b.distance(bodyOf("ballA"), bodyOf("ballC")) == doctest::Approx(std::hypot(15.0, 15.0) - 20.0).epsilon(1e-6));
}

TEST_CASE("measure pairs: faces of every kind that cross away from their edges are 0 apart") {
    // A ball whose poles and seam lie outside the other body, sunk into a cylinder, a cone, a torus, another ball and a free-form face.
    struct Other {
        const char* name;
        TopoDS_Shape shape;
        gp_Pnt on;    // a point of its surface, away from its edges
        gp_Dir out;   // out of it there
    };
    const double slope = 10.0 / std::hypot(10.0, 60.0);
    const std::vector<Other> others = {
        {"cylinder", BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, -30), gp_Dir(0, 0, 1), gp_Dir(-1, 0, 0)), 20.0, 60.0).Shape(), gp_Pnt(20, 0, 0), gp_Dir(1, 0, 0)},
        {"cone", BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(0, 0, -30), gp_Dir(0, 0, 1), gp_Dir(-1, 0, 0)), 25.0, 15.0, 60.0).Shape(), gp_Pnt(20, 0, 0),
         gp_Dir(std::sqrt(1.0 - slope * slope), 0, slope)},
        {"torus", BRepPrimAPI_MakeTorus(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1), gp_Dir(-1, 0, 0)), 30.0, 10.0).Shape(), gp_Pnt(30, 0, 10), gp_Dir(0, 0, 1)},
        {"ball", BRepPrimAPI_MakeSphere(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1), gp_Dir(-1, 0, 0)), 20.0).Shape(), gp_Pnt(20, 0, 0), gp_Dir(1, 0, 0)},
        {"wave", waveSolid(), gp_Pnt(40, 30, waveHeight(40, 30)), gp_Dir(0, 0, 1)},
    };
    for (const Other& other : others) {
        for (const double depth : {0.01, 0.5, 2.0}) {
            CAPTURE(other.name);
            CAPTURE(depth);
            const double r = 5.0;
            // The seam of the ball runs on the side that looks away, its poles across.
            const gp_Pnt centre = other.on.Translated(gp_Vec(other.out).Multiplied(r - depth));
            const gp_Dir across = std::abs(other.out.Z()) > 0.5 ? gp_Dir(0, 1, 0) : gp_Dir(0, 0, 1);
            Bodies b;
            b.solid("other", other.shape);
            b.solid("ball", BRepPrimAPI_MakeSphere(gp_Ax2(centre, across, other.out), r).Shape());
            CHECK(b.distance(bodyOf("other"), bodyOf("ball")) < 1e-7);
            CHECK(b.distance(bodyOf("ball"), bodyOf("other")) < 1e-7);
            CHECK(b.distance(faceOf("ball", "face0"), bodyOf("other")) < 1e-7);
        }
    }
}

TEST_CASE("measure pairs: planes that are almost parallel") {
    const Bodies none;
    const auto tilted = [&](double tilt) { return none.pair(planeAt({0, 0, 0}, {0, 0, 1}), planeAt({0, 0, 10}, {std::sin(tilt), 0, std::cos(tilt)})); };
    // Below the limit of 1e-6 degrees they are parallel, for the distance and for the angle alike.
    for (const double tilt : {0.0, 1e-12, 5e-9, 1.7e-8}) {
        CAPTURE(tilt);
        const protocol::MeasuredPair p = tilted(tilt);
        CHECK(*p.distance == doctest::Approx(10.0).epsilon(1e-9));
        CHECK(finite(*p.from));
        CHECK(finite(*p.to));
        CHECK(*p.angleDeg == 0.0);
        CHECK_FALSE(p.angleAt.has_value());
    }
    // Above it they cross, far away, at a place that lies on both.
    for (const double tilt : {1.8e-8, 1e-7, 1e-4}) {
        CAPTURE(tilt);
        const protocol::MeasuredPair p = tilted(tilt);
        CHECK(*p.distance == 0.0);
        REQUIRE(finite(*p.from));
        CHECK(p.from->x == doctest::Approx(10.0 / std::tan(tilt)).epsilon(1e-6));
        CHECK(std::abs(p.from->z) < 1e-6);
        CHECK(*p.angleDeg == doctest::Approx(tilt * 180.0 / kPi).epsilon(1e-6));
        REQUIRE(p.angleAt.has_value());
        CHECK(finite(p.angleAt->apex));
    }
}

TEST_CASE("measure pairs: lines that are almost parallel, to each other and to a plane") {
    const Bodies none;
    // Two lines 10 mm above each other, turned against each other: the shortest way is the 10 mm between them, at x = 0.
    for (const double turn : {0.0, 5e-9, 1.8e-8, 1e-7, 1e-3}) {
        CAPTURE(turn);
        const protocol::MeasuredPair p = none.pair(lineAt({500, 0, 0}, {1, 0, 0}), lineAt({0, 0, 10}, {std::cos(turn), std::sin(turn), 0}));
        CHECK(*p.distance == doctest::Approx(10.0).epsilon(1e-9));
        CHECK(finite(*p.from));
        CHECK(finite(*p.to));
    }
    const protocol::MeasuredPair along = none.pair(lineAt({0, 0, 10}, {1, 0, 5e-9}), planeAt({0, 0, 0}, {0, 0, 1}));
    CHECK(*along.distance == doctest::Approx(10.0).epsilon(1e-9));
    CHECK(*along.angleDeg == 0.0);
    const protocol::MeasuredPair through = none.pair(lineAt({0, 0, 10}, {1, 0, 1e-7}), planeAt({0, 0, 0}, {0, 0, 1}));
    CHECK(*through.distance == 0.0);
    CHECK(through.from->x == doctest::Approx(-1e8).epsilon(1e-6));
}

TEST_CASE("measure pairs: measuring a slanted plane beside a body leaves the body as it was") {
    // A box turned by 45 degrees about z: a corner points along +x, and the plane passes that corner a hair outside, within the
    // tolerances the kernel adds up. The box around the body reaches over the plane all the same.
    gp_Trsf turn;
    turn.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), kPi / 4.0);
    const double corner = 10.0 * std::sqrt(2.0);
    for (const double gap : {1.5e-7, 1.9e-7}) {
        for (const double lean : {0.0, 0.2}) {
            CAPTURE(gap);
            CAPTURE(lean);
            Bodies b;
            b.solid("box", BRepBuilderAPI_Transform(BRepPrimAPI_MakeBox(gp_Pnt(-10, -10, 0), 20.0, 20.0, 10.0).Shape(), turn, true).Shape());
            const ShapeState before(b.shape("box"));
            const double n = std::sqrt(1.0 + 0.09 + lean * lean);
            const protocol::Vec3 normal{1.0 / n, 0.3 / n, lean / n};
            const protocol::MeasuredPair p = b.pair(bodyOf("box"), planeAt({corner + gap * normal.x, gap * normal.y, 10.0 + gap * normal.z}, normal));
            CHECK(*p.distance < 1e-6);
            const bool same = ShapeState(b.shape("box")) == before;
            CHECK(same);
        }
    }
}

TEST_CASE("measure pairs: a search for a crossing can be cancelled") {
    Bodies b;
    b.solid("box", BRepPrimAPI_MakeBox(gp_Pnt(-40, -20, -20), 40.0, 40.0, 40.0).Shape());
    b.solid("ball", BRepPrimAPI_MakeSphere(gp_Pnt(3, 0, 0), 5.0).Shape());
    int asked = 0;
    (void)b.measure(bodyOf("box"), bodyOf("ball"), [&] { ++asked; return false; });
    REQUIRE(asked > 10);
    // Wherever the cancel comes, the command ends with it and never with a distance.
    for (const int at : {1, asked / 4, asked / 2, asked - 2}) {
        CAPTURE(at);
        int polls = 0;
        try {
            (void)b.measure(bodyOf("box"), bodyOf("ball"), [&] { return ++polls >= at; });
            FAIL("not cancelled");
        } catch (const EngineError& e) {
            CHECK(std::string(e.code()) == "cancelled");
        }
    }
}

TEST_CASE("measure pairs: a segment shorter than the kernel's tolerance is measured all the same") {
    Bodies b;
    b.solid("box", BRepPrimAPI_MakeBox(10.0, 10.0, 10.0).Shape());
    for (const double length : {1e-7, 1e-9, 1e-12, 2e-14}) {
        CAPTURE(length);
        const protocol::MeasureRef tiny = segmentOf({20, 5, 5}, {20 + length, 5, 5});
        const protocol::MeasureResult one = b.measure(tiny);
        CHECK(std::abs(*one.a.length - length) < 4e-15);
        CHECK(b.distance(tiny, bodyOf("box")) == doctest::Approx(10.0).epsilon(1e-9));
    }
}

TEST_CASE("measure pairs: the one face of a mesh body has the body's area; it has no distance, and another name is lost") {
    Bodies b;
    b.meshBody("m", "f9", 123.0);
    const protocol::MeasureResult r = b.measure(faceOf("m", "f9:mesh"), pointAt(0, 0, 0));
    CHECK_FALSE(r.a.problem.has_value());
    CHECK(*r.a.area == 123.0);
    CHECK(*r.a.surface == "other");
    CHECK_FALSE(r.a.length.has_value());
    REQUIRE(r.pair.has_value());
    REQUIRE(r.pair->problem.has_value());
    CHECK(r.pair->problem->code == "reference_unsuitable");
    CHECK_FALSE(r.pair->distance.has_value());
    CHECK(b.measure(faceOf("m", "f9:side")).a.problem->code == "reference_lost");
}

TEST_CASE("measure pairs: an edge the kernel cannot read is the problem of that item, not the end of the command") {
    // An edge without a curve: the kernel throws as soon as its geometry is asked for.
    Bodies b;
    BRep_Builder builder;
    TopoDS_Edge edge;
    builder.MakeEdge(edge);
    b.solid("broken", edge);
    protocol::BodyEdgeGeomRef ref;
    ref.edge.body = "broken";
    ref.edge.edge = "edge0";
    const protocol::MeasureResult r = b.measure(ref, pointAt(0, 0, 0));
    REQUIRE(r.a.problem.has_value());
    CHECK(r.a.problem->code == "kernel_failed");
    CHECK(r.a.kind == "edge");
    CHECK_FALSE(r.a.length.has_value());
    CHECK_FALSE(r.pair.has_value());
    CHECK(r.b->point.has_value());
}
