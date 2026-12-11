// inspect.sectionProperties: area and centre of the faces a plane cuts out of bodies, each against its formula, for exact bodies and for
// bodies made of triangles.
#include "inspect/commands.hpp"
#include "inspect/inspect_fixture.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <gp_Ax2.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <cstddef>
#include <cstdint>
#include <limits>
#include <map>
#include <memory>
#include <numbers>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

constexpr double kPi = std::numbers::pi;

Json vec(double x, double y, double z) { return Json{{"x", x}, {"y", y}, {"z", z}}; }
Json sectionCommand(const Json& bodies, const Json& point, const Json& normal) {
    return Json{{"type", "inspect.sectionProperties"}, {"bodies", bodies}, {"plane", {{"point", point}, {"normal", normal}}}};
}

// The command on bodies made here, without a document.
class Bodies {
public:
    void solid(const std::string& id, const TopoDS_Shape& shape) {
        auto made = std::make_unique<Made>();
        made->shape.shape = shape;
        keep(id, std::move(made));
    }
    void mesh(const std::string& id, mesh::TriangleMesh triangles) {
        auto made = std::make_unique<Made>();
        made->shape.mesh = std::make_shared<const mesh::TriangleMesh>(std::move(triangles));
        keep(id, std::move(made));
    }
    protocol::SectionPropertiesResult cut(const std::vector<std::string>& ids, protocol::Vec3 point, protocol::Vec3 normal, const CancelCheck& cancelled = {}) const {
        std::map<std::string, inspect::BuiltBody> built;
        for (const auto& [id, made] : made_) built[id] = inspect::BuiltBody{id, &made->shape, &made->display};
        const inspect::InspectContext context("inspect.sectionProperties", std::move(built), 7, model::DisplayAccuracy{}, cancelled);
        protocol::InspectSectionPropertiesCommand command;
        command.bodies = ids;
        command.plane.point = point;
        command.plane.normal = normal;
        return inspect::sectionProperties(command, context).message;
    }
    protocol::SectionBody one(protocol::Vec3 point, protocol::Vec3 normal) const { return cut({made_.begin()->first}, point, normal).bodies.at(0); }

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

// Adds a closed box to a mesh; turned inside out it is a cavity.
void addBox(mesh::TriangleMesh& m, const mesh::Point& lo, const mesh::Point& hi, bool inside = false) {
    const auto base = static_cast<std::uint32_t>(m.points.size());
    for (std::uint32_t i = 0; i < 8; ++i) m.points.push_back({(i & 1U) != 0 ? hi[0] : lo[0], (i & 2U) != 0 ? hi[1] : lo[1], (i & 4U) != 0 ? hi[2] : lo[2]});
    const std::uint32_t sides[6][4] = {{0, 2, 3, 1}, {4, 5, 7, 6}, {0, 1, 5, 4}, {2, 6, 7, 3}, {0, 4, 6, 2}, {1, 3, 7, 5}};
    for (const auto& s : sides)
        for (const auto& t : {mesh::Triangle{s[0], s[1], s[2]}, mesh::Triangle{s[0], s[2], s[3]}})
            m.triangles.push_back(inside ? mesh::Triangle{base + t[0], base + t[2], base + t[1]} : mesh::Triangle{base + t[0], base + t[1], base + t[2]});
    m.closed = true;
}

void checkCenter(const protocol::SectionBody& s, double x, double y, double z, double eps = 1e-7) {
    REQUIRE(s.center.has_value());
    CHECK(std::abs(s.center->x - x) < eps);
    CHECK(std::abs(s.center->y - y) < eps);
    CHECK(std::abs(s.center->z - z) < eps);
}

} // namespace

TEST_CASE("section: a box of the document, through the middle, on its top face, just above it and past it") {
    InspectClient c;
    const Reply synced = c.sync(boxDocument());
    REQUIRE(synced.header["outcome"] == "ok");
    const auto at = [&c](double z, double normal = 1.0) {
        const Reply r = c.call(sectionCommand({"b1"}, vec(500, -90, z), vec(0, 0, normal)));
        INFO(r.header.dump());
        REQUIRE(r.header["type"] == "sectionPropertiesResult");
        REQUIRE(r.header["bodies"].size() == 1);
        return r.header["bodies"][0];
    };
    const Json middle = at(5.0);
    CHECK(middle["area"].get<double>() == doctest::Approx(2400.0).epsilon(1e-12));
    CHECK(middle["pieces"] == 1);
    CHECK(middle["center"]["x"].get<double>() == doctest::Approx(30.0));
    CHECK(middle["center"]["y"].get<double>() == doctest::Approx(20.0));
    CHECK(middle["center"]["z"].get<double>() == doctest::Approx(5.0));
    CHECK(middle["meshKey"] == bodyResult(synced, "b1")["meshKey"]);
    // The length and the sign of the normal do not matter.
    CHECK(at(5.0, -2.5e-160)["area"].get<double>() == doctest::Approx(2400.0).epsilon(1e-12));
    CHECK(at(10.0)["area"].get<double>() == doctest::Approx(2400.0).epsilon(1e-12));
    for (const double z : {10.0 + 1e-6, 50.0, -1.0}) {
        const Json missed = at(z);
        CHECK(missed["area"] == 0.0);
        CHECK(missed["pieces"] == 0);
        CHECK_FALSE(missed.contains("center"));
        CHECK_FALSE(missed.contains("problem"));
    }
    // Looking changes nothing: the next sync of the same document delivers the same mesh.
    CHECK(bodyResult(c.sync(boxDocument()), "b1")["meshKey"] == middle["meshKey"]);
}

TEST_CASE("section: round bodies, at a slant and through the axis") {
    Bodies cylinder;
    cylinder.solid("c", BRepPrimAPI_MakeCylinder(10.0, 80.0).Shape());
    const double slant = 30.0 * kPi / 180.0;
    const protocol::SectionBody ellipse = cylinder.one({0, 0, 40}, {std::sin(slant), 0, std::cos(slant)});
    CHECK(ellipse.area == doctest::Approx(kPi * 100.0 / std::cos(slant)).epsilon(1e-9));
    CHECK(ellipse.pieces == 1);
    checkCenter(ellipse, 0, 0, 40, 1e-6);

    Bodies torus;
    torus.solid("t", BRepPrimAPI_MakeTorus(30.0, 8.0).Shape());
    const protocol::SectionBody two = torus.one({0, 0, 0}, {0, 1, 0});
    CHECK(two.area == doctest::Approx(2.0 * kPi * 64.0).epsilon(1e-9));
    CHECK(two.pieces == 2);
    checkCenter(two, 0, 0, 0, 1e-6);
    const protocol::SectionBody ring = torus.one({0, 0, 0}, {0, 0, 1});
    CHECK(ring.area == doctest::Approx(kPi * (38.0 * 38.0 - 22.0 * 22.0)).epsilon(1e-9));
    CHECK(ring.pieces == 1);
}

TEST_CASE("section: a hole is left out, and two faces side by side on the plane are one piece") {
    Bodies plate;
    plate.solid("p", BRepAlgoAPI_Cut(BRepPrimAPI_MakeBox(40.0, 30.0, 10.0).Shape(), BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(10, 15, -1), gp_Dir(0, 0, 1)), 5.0, 12.0).Shape()).Shape());
    const double hole = kPi * 25.0, area = 1200.0 - hole;
    const protocol::SectionBody flat = plate.one({0, 0, 4}, {0, 0, 1});
    CHECK(flat.area == doctest::Approx(area).epsilon(1e-9));
    CHECK(flat.pieces == 1);
    checkCenter(flat, (1200.0 * 20.0 - hole * 10.0) / area, 15.0, 4.0, 1e-6);
    // Through the hole the plate falls into two areas.
    const protocol::SectionBody across = plate.one({10, 0, 0}, {1, 0, 0});
    CHECK(across.area == doctest::Approx(200.0).epsilon(1e-9));
    CHECK(across.pieces == 2);
}

TEST_CASE("section: several bodies come in the order of the request, one the plane misses with 0") {
    Bodies some;
    some.solid("a", BRepPrimAPI_MakeBox(10.0, 10.0, 10.0).Shape());
    some.solid("b", BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 50), 10.0, 10.0, 10.0).Shape());
    mesh::TriangleMesh m;
    addBox(m, {20, 0, 0}, {24, 5, 10});
    some.mesh("m", std::move(m));
    const protocol::SectionPropertiesResult r = some.cut({"m", "b", "a"}, {0, 0, 5}, {0, 0, 1});
    CHECK(r.revision == 7);
    REQUIRE(r.bodies.size() == 3);
    CHECK(r.bodies[0].body == "m");
    CHECK(r.bodies[0].meshKey == "key-m");
    CHECK(r.bodies[0].area == doctest::Approx(20.0).epsilon(1e-12));
    CHECK(r.bodies[1].body == "b");
    CHECK(r.bodies[1].area == 0.0);
    CHECK(r.bodies[1].pieces == 0);
    CHECK(r.bodies[2].body == "a");
    CHECK(r.bodies[2].area == doctest::Approx(100.0).epsilon(1e-12));
}

TEST_CASE("section: a body made of triangles") {
    mesh::TriangleMesh m;
    // A box with a closed cavity, and a second box next to it.
    addBox(m, {0, 0, 0}, {20, 10, 10});
    addBox(m, {2, 2, 2}, {6, 8, 8}, true);
    addBox(m, {30, 0, 0}, {40, 10, 5});
    Bodies b;
    b.mesh("m", std::move(m));
    SUBCASE("through all three") {
        const protocol::SectionBody s = b.one({0, 0, 3}, {0, 0, 1});
        CHECK(s.area == doctest::Approx(200.0 - 24.0 + 100.0).epsilon(1e-12));
        CHECK(s.pieces == 2);
        checkCenter(s, (200.0 * 10.0 - 24.0 * 4.0 + 100.0 * 35.0) / 276.0, 5.0, 3.0);
        CHECK(b.one({0, 0, 3}, {0, 0, -4}).area == doctest::Approx(276.0).epsilon(1e-12));
        CHECK(b.one({0, 0, 3}, {0, 0, -4}).pieces == 2);
    }
    SUBCASE("at a slant") {
        // 45 degrees about the y axis through x = 10: the box is 10 high, so the cut is 10 * sqrt(2) long.
        const protocol::SectionBody s = b.one({10, 0, 0}, {1, 0, -1});
        CHECK(s.area == doctest::Approx(100.0 * std::sqrt(2.0)).epsilon(1e-12));
        checkCenter(s, 15, 5, 5);
    }
    SUBCASE("on faces: the solid touches the plane, whichever way it looks") {
        for (const double sign : {1.0, -1.0}) {
            CAPTURE(sign);
            CHECK(b.one({0, 0, 10}, {0, 0, sign}).area == doctest::Approx(200.0).epsilon(1e-12));
            CHECK(b.one({0, 0, 5}, {0, 0, sign}).area == doctest::Approx(276.0).epsilon(1e-12));
            CHECK(b.one({0, 0, 0}, {0, 0, sign}).area == doctest::Approx(300.0).epsilon(1e-12));
            // On the floor of the cavity the solid reaches up to the plane from below.
            CHECK(b.one({0, 0, 2}, {0, 0, sign}).area == doctest::Approx(300.0).epsilon(1e-12));
            CHECK(b.one({0, 0, 10 + 1e-6}, {0, 0, sign}).area == 0.0);
        }
    }
    SUBCASE("through edges and corners of the triangles") {
        // The plane x + 2 y = 20 stands on the diagonal from (20, 0) to (0, 10) of the first box, along an edge of two triangles or across it
        // through two corners. The cavity (x 2 to 6, y 2 to 8, z 2 to 8) is cut from (4, 8) to (6, 7). The second box is out of reach.
        const double diagonal = std::sqrt(500.0) * 10.0, cavity = std::sqrt(5.0) * 6.0;
        for (const double sign : {1.0, -1.0}) {
            CAPTURE(sign);
            const protocol::SectionBody s = b.one({0, 10, 5}, {sign, 2 * sign, 0});
            CHECK(s.pieces == 1);
            CHECK(s.area == doctest::Approx(diagonal - cavity).epsilon(1e-12));
            checkCenter(s, (diagonal * 10.0 - cavity * 5.0) / s.area, (diagonal * 5.0 - cavity * 7.5) / s.area, 5.0);
        }
        // The other diagonal, x = 2 y, from (0, 0) to (20, 10): it meets the cavity from (4, 2) to (6, 3).
        const protocol::SectionBody other = b.one({0, 0, 0}, {1, -2, 0});
        CHECK(other.pieces == 1);
        CHECK(other.area == doctest::Approx(diagonal - cavity).epsilon(1e-12));
    }
}

TEST_CASE("section: a closed mesh that faces inwards has the section of the same mesh facing outwards") {
    mesh::TriangleMesh m;
    // Every triangle turned round: the box looks like a cavity, the cavity in it like a box.
    addBox(m, {0, 0, 0}, {10, 10, 10}, true);
    addBox(m, {2, 2, 2}, {4, 8, 8}, false);
    Bodies b;
    b.mesh("m", std::move(m));
    for (const double sign : {1.0, -1.0}) {
        CAPTURE(sign);
        const protocol::SectionBody s = b.one({0, 0, 5}, {0, 0, sign});
        CHECK_FALSE(s.problem.has_value());
        CHECK(s.area == doctest::Approx(88.0).epsilon(1e-12));
        CHECK(s.pieces == 1);
        checkCenter(s, (500.0 - 36.0) / 88.0, 5.0, 5.0);
        // On its faces the solid touches the plane, whichever way it looks.
        CHECK(b.one({0, 0, 10}, {0, 0, sign}).area == doctest::Approx(100.0).epsilon(1e-12));
        CHECK(b.one({0, 0, 0}, {0, 0, sign}).area == doctest::Approx(100.0).epsilon(1e-12));
        CHECK(b.one({0, 0, 11}, {0, 0, sign}).area == 0.0);
    }
}

TEST_CASE("section: the centre of a mesh is as exact far from the point that names the plane as next to it") {
    mesh::TriangleMesh m;
    addBox(m, {400000.3, 300000.7, 0}, {400003.4, 300003.8, 10});
    Bodies b;
    b.mesh("m", std::move(m));
    const protocol::SectionBody s = b.one({0, 0, 5}, {0, 0, 1});
    CHECK(s.area == doctest::Approx(9.61).epsilon(1e-9));
    CHECK(s.pieces == 1);
    checkCenter(s, 400001.85, 300002.25, 5.0, 1e-6);
}

TEST_CASE("section: two areas of a mesh that touch in one point are two pieces") {
    mesh::TriangleMesh m;
    addBox(m, {0, 0, 0}, {10, 10, 10});
    addBox(m, {10, 10, 0}, {20, 20, 10});
    // The edge both boxes have in common is one edge of the mesh, as a reader that joins equal points leaves it.
    for (mesh::Triangle& t : m.triangles)
        for (std::uint32_t& corner : t)
            if (corner >= 8)
                for (std::uint32_t k = 0; k < 8; ++k)
                    if (m.points[corner] == m.points[k]) corner = k;
    Bodies b;
    b.mesh("m", std::move(m));
    const protocol::SectionBody s = b.one({0, 0, 5}, {0, 0, 1});
    CHECK(s.area == doctest::Approx(200.0).epsilon(1e-12));
    CHECK(s.pieces == 2);
    checkCenter(s, 10, 10, 5);
}

TEST_CASE("section: an open mesh says that there is no area, the other bodies have theirs") {
    mesh::TriangleMesh m;
    addBox(m, {0, 0, 0}, {10, 10, 10});
    m.triangles.erase(m.triangles.begin() + 5);
    m.closed = false;
    Bodies b;
    b.mesh("m", std::move(m));
    b.solid("s", BRepPrimAPI_MakeBox(10.0, 10.0, 10.0).Shape());
    const protocol::SectionPropertiesResult r = b.cut({"m", "s"}, {0, 0, 5}, {0, 0, 1});
    REQUIRE(r.bodies[0].problem.has_value());
    CHECK(r.bodies[0].problem->code == protocol::problem::kKernelFailed);
    CHECK(r.bodies[0].area == 0.0);
    CHECK(r.bodies[0].pieces == 0);
    CHECK_FALSE(r.bodies[0].center.has_value());
    CHECK_FALSE(r.bodies[1].problem.has_value());
    CHECK(r.bodies[1].area == doctest::Approx(100.0).epsilon(1e-12));
}

TEST_CASE("section: a command that makes no sense is refused, and the engine keeps running") {
    InspectClient c;
    REQUIRE(c.sync(boxDocument()).header["outcome"] == "ok");
    const auto code = [&c](const Json& bodies, const Json& point, const Json& normal) {
        const Reply r = c.call(sectionCommand(bodies, point, normal));
        INFO(r.header.dump());
        CHECK(r.header["type"] == "error");
        return r.header["code"].get<std::string>();
    };
    CHECK(code(Json::array(), vec(0, 0, 5), vec(0, 0, 1)) == "bad_message");
    CHECK(code({"b1", "b1"}, vec(0, 0, 5), vec(0, 0, 1)) == "bad_message");
    CHECK(code({"b1"}, vec(0, 0, 5), vec(0, 0, 0)) == "bad_message");
    CHECK(code({"b1", "b9"}, vec(0, 0, 5), vec(0, 0, 1)) == "unknown_body");
    CHECK(c.call(Json{{"type", "ping"}}).header["type"] == "pong");

    Bodies b;
    b.solid("s", BRepPrimAPI_MakeBox(10.0, 10.0, 10.0).Shape());
    CHECK_THROWS_AS(b.one({std::numeric_limits<double>::infinity(), 0, 0}, {0, 0, 1}), EngineError);
    CHECK_THROWS_AS(b.one({0, 0, 0}, {0, 0, std::numeric_limits<double>::quiet_NaN()}), EngineError);
}

TEST_CASE("section: it stops when it is cancelled") {
    Bodies b;
    b.solid("s", BRepPrimAPI_MakeBox(10.0, 10.0, 10.0).Shape());
    try {
        (void)b.cut({"s"}, {0, 0, 5}, {0, 0, 1}, [] { return true; });
        FAIL("not cancelled");
    } catch (const EngineError& e) {
        CHECK(std::string(e.what()).find("inspect.sectionProperties") != std::string::npos);
    }
}
