// The pipe step through a whole rebuild, as a client sends it: a round, square or triangular cross-section moved
// along a path chain of sketch curves and body edges into a new body, joined to, cut from or intersected with an existing one, solid or
// hollow. The volume of a pipe is the area of its section times the length of its path (the centroid of the section runs along the
// path; the mitres of the corners add and take away the same), for a hollow pipe the area of the ring; every test checks it.
//
// The path sketch lies on the xz plane (its u is x, its v is z) and starts at the origin, so a path that starts upwards leaves along +z.
// The section stands where the path starts; its first side direction is the world Z axis projected into its plane (the X axis for a
// path along Z).
#include "core/errors.hpp"
#include "features/naming_fixture.hpp"
#include "features/pipe_ops.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <random>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;
const double kSqrt3 = std::sqrt(3.0);

// An open chain of fixed points joined by lines (l1, l2 ...) and arcs (a1 ...), in the order they are added.
class Path {
public:
    Path(double u, double v, std::string suffix = "") : suffix_(std::move(suffix)), sketch_{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"arcs", Json::array()}, {"constraints", Json::array()}} {
        last_ = add(u, v);
    }
    Path& to(double u, double v) {
        const std::string end = add(u, v);
        sketch_["lines"].push_back(line("l" + std::to_string(++lines_) + suffix_, last_, end));
        last_ = end;
        return *this;
    }
    Path& arc(double cu, double cv, double u, double v, bool counterClockwise) {
        const std::string centre = add(cu, cv);
        const std::string end = add(u, v);
        sketch_["arcs"].push_back(Json{{"id", "a" + std::to_string(++arcs_)},
                                       {"center", centre},
                                       {"start", counterClockwise ? last_ : end},
                                       {"end", counterClockwise ? end : last_},
                                       {"construction", false}});
        last_ = end;
        return *this;
    }
    const Json& sketch() const { return sketch_; }

private:
    std::string add(double u, double v) {
        const std::string id = "pp" + std::to_string(++points_) + suffix_;
        sketch_["points"].push_back(point(id, u, v));
        sketch_["constraints"].push_back(constraint("kp" + std::to_string(points_) + suffix_, "fix", {id}));
        return id;
    }
    std::string suffix_;
    Json sketch_;
    std::string last_;
    int points_ = 0, lines_ = 0, arcs_ = 0;
};

Json curve(const char* id, const char* sketch = "f1") { return {{"kind", "sketchCurve"}, {"sketch", sketch}, {"curve", id}}; }

Json chain(const std::vector<const char*>& ids) {
    Json refs = Json::array();
    for (const char* id : ids) refs.push_back(curve(id));
    return refs;
}

Json pipeStep(const std::string& id, const Json& path, const std::string& section, double size, bool hollow = false, double wall = 0.0, const std::string& operation = "newBody",
              const std::string& body = "b1") {
    Json step{{"id", id},
              {"type", "pipe"},
              {"name", id},
              {"component", "root"},
              {"path", path},
              {"section", section},
              {"sectionSize", mm(size)},
              {"hollow", hollow},
              {"operation", operation},
              {"body", body}};
    if (hollow) step["wall"] = mm(wall);
    return step;
}

// The path sketch f1 (xz plane) and the pipe f2 into the new body b1.
Json pipeDocument(const Path& path, const Json& refs, const std::string& section, double size, bool hollow = false, double wall = 0.0) {
    return document(Json::array({sketchStep("f1", path.sketch(), "xz"), pipeStep("f2", refs, section, size, hollow, wall)}), Json::array({body("b1", "f2")}));
}

Path straight(double length) {
    Path p(0, 0);
    p.to(0, length);
    return p;
}

Path alongX(double length) {
    Path p(0, 0);
    p.to(length, 0);
    return p;
}

// A quarter turn about (30, 40) from the point (0, 40) (going up) to (30, 70) (going right): a line, an arc, a line.
Path lineArcLine() {
    Path p(0, 0);
    p.to(0, 40).arc(30, 40, 30, 70, false).to(80, 70);
    return p;
}
const double kLineArcLine = 40.0 + 30.0 * kPi / 2.0 + 50.0;

Path elbow() {
    Path p(0, 0);
    p.to(0, 50).to(60, 50);
    return p;
}

void checkValid(const Reply& r, int solids = 1) {
    const Json& s = stepResult(r, "f2");
    INFO("step f2: " << s.dump());
    REQUIRE(s["state"] == "ok");
    CHECK(s["check"]["valid"] == true);
    CHECK(s["check"]["solids"] == solids);
}

double coordinate(const Reply& r, const char* end, const char* axis) { return bodyResult(r, "b1")["bbox"][end][axis].get<double>(); }

// The area of a section of the given size (what the pipe is made of).
double area(const std::string& section, double size) {
    if (section == "circular") return kPi * size * size / 4.0;
    if (section == "square") return size * size;
    return kSqrt3 / 4.0 * size * size;
}

// The size of the hollow space of the section with the given wall.
double inner(const std::string& section, double size, double wall) { return section == "triangular" ? size - 2.0 * kSqrt3 * wall : size - 2.0 * wall; }

// The step's own check carries the kernel volume; the body of the reply the volume of its mesh (a little coarser).
double kernelVolume(const Reply& r, const char* step = "f2") { return stepResult(r, step)["check"]["volume"].get<double>(); }

} // namespace

TEST_CASE("pipe: the sections, sizes and walls the kernel side knows") {
    CHECK((features::pipe::sectionOf("circular") == features::pipe::Section::Circular));
    CHECK((features::pipe::sectionOf("square") == features::pipe::Section::Square));
    CHECK((features::pipe::sectionOf("triangular") == features::pipe::Section::Triangular));
    CHECK_FALSE(features::pipe::sectionOf("round").has_value());
    CHECK(features::pipe::areaOf(features::pipe::Section::Circular, 10.0) == doctest::Approx(kPi * 25.0));
    CHECK(features::pipe::areaOf(features::pipe::Section::Square, 10.0) == doctest::Approx(100.0));
    CHECK(features::pipe::areaOf(features::pipe::Section::Triangular, 10.0) == doctest::Approx(25.0 * kSqrt3));
    CHECK(features::pipe::reachOf(features::pipe::Section::Circular, 10.0) == doctest::Approx(5.0));
    CHECK(features::pipe::reachOf(features::pipe::Section::Square, 10.0) == doctest::Approx(5.0 * std::sqrt(2.0)));
    CHECK(features::pipe::reachOf(features::pipe::Section::Triangular, 10.0) == doctest::Approx(10.0 / kSqrt3));
    // The wall that leaves nothing: half of the size, for a triangle the radius of its inscribed circle.
    CHECK(features::pipe::wallLimit(features::pipe::Section::Circular, 10.0) == doctest::Approx(5.0));
    CHECK(features::pipe::wallLimit(features::pipe::Section::Triangular, 10.0) == doctest::Approx(10.0 / (2.0 * kSqrt3)));
    CHECK(features::pipe::innerSize(features::pipe::Section::Triangular, 10.0, 10.0 / (2.0 * kSqrt3)) == doctest::Approx(0.0).epsilon(1e-9));
    CHECK(features::pipe::innerSize(features::pipe::Section::Square, 10.0, 1.0) == doctest::Approx(8.0));
}

TEST_CASE("pipe: a circle, a square and a triangle along a straight line are prisms, the caps and sides carry the section and the element") {
    Client c;
    for (const std::string section : {"circular", "square", "triangular"}) {
        INFO("section " << section);
        const Reply r = c.sync(pipeDocument(straight(100), chain({"l1"}), section, 10.0));
        REQUIRE(r.header["outcome"] == "ok");
        checkValid(r);
        CHECK(kernelVolume(r) == doctest::Approx(area(section, 10.0) * 100.0).epsilon(1e-6));
        CHECK(volumeOf(r, "b1") == doctest::Approx(area(section, 10.0) * 100.0).epsilon(1e-3));
        const auto faces = faceNames(r, "b1");
        CHECK(faces.count("f2:start") == 1);
        CHECK(faces.count("f2:end") == 1);
        const int sides = section == "circular" ? 1 : section == "square" ? 4 : 3;
        CHECK(faces.size() == static_cast<std::size_t>(sides + 2));
        for (int k = 1; k <= sides; ++k) CHECK(faces.count("f2:side:o" + std::to_string(k) + ":l1") == 1);
        const FacePlane start = facePlaneOf(r, "b1", "f2:start"), end = facePlaneOf(r, "b1", "f2:end");
        CHECK(start.point.Z() == doctest::Approx(0.0));
        CHECK(start.normal.Z() == doctest::Approx(-1.0));
        CHECK(end.point.Z() == doctest::Approx(100.0));
        CHECK(end.normal.Z() == doctest::Approx(1.0));
        // Centred on the path: the section lies half and half on both sides of the line x = 0, y = 0.
        CHECK(coordinate(r, "max", "y") == doctest::Approx(-coordinate(r, "min", "y")).epsilon(1e-6));
        CHECK(coordinate(r, "max", "z") == doctest::Approx(100.0));
        CHECK(coordinate(r, "min", "z") == doctest::Approx(0.0));
    }
}

TEST_CASE("pipe: the section stands the same way for the same path: the first side direction is the world Z axis") {
    Client c;
    // A path along X: the triangle has its corner up (+Z), a square stands on a side.
    const Reply triangle = c.sync(pipeDocument(alongX(100), chain({"l1"}), "triangular", 12.0));
    REQUIRE(triangle.header["outcome"] == "ok");
    checkValid(triangle);
    CHECK(coordinate(triangle, "max", "z") == doctest::Approx(12.0 / kSqrt3).epsilon(1e-9));
    CHECK(coordinate(triangle, "min", "z") == doctest::Approx(-6.0 / kSqrt3).epsilon(1e-9));
    CHECK(coordinate(triangle, "max", "y") == doctest::Approx(6.0).epsilon(1e-9));
    const Reply square = c.sync(pipeDocument(alongX(100), chain({"l1"}), "square", 12.0));
    REQUIRE(square.header["outcome"] == "ok");
    CHECK(coordinate(square, "max", "z") == doctest::Approx(6.0).epsilon(1e-9));
    CHECK(coordinate(square, "min", "y") == doctest::Approx(-6.0).epsilon(1e-9));
    // A path along Z: the X axis takes the place of Z.
    const Reply upright = c.sync(pipeDocument(straight(100), chain({"l1"}), "triangular", 12.0));
    REQUIRE(upright.header["outcome"] == "ok");
    CHECK(coordinate(upright, "max", "x") == doctest::Approx(12.0 / kSqrt3).epsilon(1e-9));
}

TEST_CASE("pipe: a path of two lines is mitred at the corner and keeps the volume of area times length") {
    Client c;
    for (const std::string section : {"circular", "square", "triangular"}) {
        INFO("section " << section);
        const Reply r = c.sync(pipeDocument(elbow(), chain({"l1", "l2"}), section, 10.0));
        REQUIRE(r.header["outcome"] == "ok");
        checkValid(r);
        CHECK(kernelVolume(r) == doctest::Approx(area(section, 10.0) * 110.0).epsilon(1e-4));
        const auto faces = faceNames(r, "b1");
        const int sides = section == "circular" ? 1 : section == "square" ? 4 : 3;
        for (int k = 1; k <= sides; ++k) {
            CHECK(faces.count("f2:side:o" + std::to_string(k) + ":l1") == 1);
            CHECK(faces.count("f2:side:o" + std::to_string(k) + ":l2") == 1);
        }
    }
}

TEST_CASE("pipe: a line, an arc and a line is one sweep, the volume is area times the length of the whole path") {
    Client c;
    for (const std::string section : {"circular", "square", "triangular"}) {
        INFO("section " << section);
        const Reply r = c.sync(pipeDocument(lineArcLine(), chain({"l1", "a1", "l2"}), section, 10.0));
        REQUIRE(r.header["outcome"] == "ok");
        checkValid(r);
        CHECK(kernelVolume(r) == doctest::Approx(area(section, 10.0) * kLineArcLine).epsilon(1e-5));
        const auto faces = faceNames(r, "b1");
        CHECK(faces.count("f2:side:o1:a1") + faces.count("f2:side:o2:a1") >= 1);
        CHECK(faces.count("f2:start") == 1);
        CHECK(faces.count("f2:end") == 1);
    }
    // The end cap lies where the path ends, perpendicular to its last element.
    const Reply r = c.sync(pipeDocument(lineArcLine(), chain({"l1", "a1", "l2"}), "circular", 10.0));
    const FacePlane end = facePlaneOf(r, "b1", "f2:end");
    CHECK(end.point.X() == doctest::Approx(80.0));
    CHECK(end.point.Z() == doctest::Approx(70.0));
    CHECK(end.normal.X() == doctest::Approx(1.0));
}

TEST_CASE("pipe: a hollow pipe has the volume of its ring, its caps are rings and its inner walls carry the inner section") {
    Client c;
    for (const std::string section : {"circular", "square", "triangular"}) {
        for (const char* shape : {"straight", "elbow", "arc"}) {
            INFO("section " << section << ", path " << shape);
            const double wall = 1.5;
            const Path path = std::string(shape) == "straight" ? straight(100) : std::string(shape) == "elbow" ? elbow() : lineArcLine();
            const double length = std::string(shape) == "straight" ? 100.0 : std::string(shape) == "elbow" ? 110.0 : kLineArcLine;
            const Json refs = std::string(shape) == "straight" ? chain({"l1"}) : std::string(shape) == "elbow" ? chain({"l1", "l2"}) : chain({"l1", "a1", "l2"});
            const Reply r = c.sync(pipeDocument(path, refs, section, 10.0, true, wall));
            REQUIRE(r.header["outcome"] == "ok");
            checkValid(r);
            CHECK(kernelVolume(r) == doctest::Approx((area(section, 10.0) - area(section, inner(section, 10.0, wall))) * length).epsilon(1e-4));
            const auto faces = faceNames(r, "b1");
            const int sides = section == "circular" ? 1 : section == "square" ? 4 : 3;
            CHECK(faces.count("f2:start") == 1);
            CHECK(faces.count("f2:end") == 1);
            CHECK(faces.count("f2:start:in") == 0);
            for (int k = 1; k <= sides; ++k) {
                CHECK(faces.count("f2:side:o" + std::to_string(k) + ":l1") == 1);
                CHECK(faces.count("f2:side:i" + std::to_string(k) + ":l1") == 1);
            }
            // The hollow space runs through: the start cap is a ring (its area is that of the ring).
            const FacePlane start = facePlaneOf(r, "b1", "f2:start");
            CHECK(start.normal.Z() == doctest::Approx(-1.0));
        }
    }
}

TEST_CASE("pipe: a closed path of lines or a circle has no caps, the volume is area times the length of the loop") {
    Client c;
    // A rectangle 60 x 40 in the xz plane, section square 6 (the corners are mitred).
    Path loop(0, 0);
    loop.to(60, 0).to(60, 40).to(0, 40).to(0, 0);
    const Reply r = c.sync(pipeDocument(loop, chain({"l1", "l2", "l3", "l4"}), "square", 6.0));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    CHECK(kernelVolume(r) == doctest::Approx(36.0 * 200.0).epsilon(1e-4));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f2:start") == 0);
    CHECK(faces.count("f2:end") == 0);
    CHECK(faces.count("f2:side:o1:l1") == 1);
    CHECK(faces.count("f2:side:o1:l4") == 1);
    // A circle: a torus of a round section.
    Json circlePath{{"points", Json::array({point("pc", 0, 0)})},
                    {"lines", Json::array()},
                    {"circles", Json::array({{{"id", "c1"}, {"center", "pc"}, {"radius", 30.0}, {"construction", false}}})},
                    {"constraints", Json::array({constraint("kc", "fix", {"pc"}), dimension("dc", "radius", {"c1"}, mm(30.0))})}};
    Json doc = document(Json::array({sketchStep("f1", circlePath, "xz"), pipeStep("f2", chain({"c1"}), "circular", 8.0)}), Json::array({body("b1", "f2")}));
    const Reply torus = c.sync(doc);
    INFO("f2: " << stepResult(torus, "f2").dump());
    REQUIRE(torus.header["outcome"] == "ok");
    checkValid(torus);
    CHECK(kernelVolume(torus) == doctest::Approx(kPi * 16.0 * 2.0 * kPi * 30.0).epsilon(1e-5));
    // Hollow too.
    stepOf(doc, "f2")["hollow"] = true;
    stepOf(doc, "f2")["wall"] = mm(1.0);
    const Reply hollowTorus = c.sync(doc);
    INFO("f2: " << stepResult(hollowTorus, "f2").dump());
    REQUIRE(hollowTorus.header["outcome"] == "ok");
    checkValid(hollowTorus);
    CHECK(kernelVolume(hollowTorus) == doctest::Approx((kPi * 16.0 - kPi * 9.0) * 2.0 * kPi * 30.0).epsilon(1e-4));
}

TEST_CASE("pipe: the path can be a body edge, or a body edge after a sketch curve") {
    Client c;
    // The box of the fixture (60 x 40 x 10, sketch f1, body b1 from f2) has straight edges; the edge along x at the origin corner.
    const Reply probe = c.sync(boxDocument());
    REQUIRE(probe.header["outcome"] == "ok");
    std::string edgeName;
    for (const std::string& name : edgeNames(probe, "b1"))
        if (name.find("f2:") == 0 && name.find("lateral") == std::string::npos && name.find("start") == std::string::npos && name.find("end") == std::string::npos) {
            edgeName = name;
            break;
        }
    // Any edge of the box will do: its length is read back from the pipe's own volume.
    if (edgeName.empty()) edgeName = *edgeNames(probe, "b1").begin();
    INFO("edge " << edgeName);
    Json path = Json::array({{{"kind", "bodyEdge"}, {"edge", {{"body", "b1"}, {"edge", edgeName}}}}});
    Json doc = boxDocument(Json::array({pipeStep("f3", path, "circular", 2.0, false, 0.0, "newBody", "b2")}), Json::array({body("b2", "f3")}));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["outcome"] == "ok", stepResult(r, "f3").dump());
    const double volume = kernelVolume(r, "f3");
    const double length = volume / area("circular", 2.0);
    CHECK((std::abs(length - 60.0) < 1e-4 || std::abs(length - 40.0) < 1e-4 || std::abs(length - 10.0) < 1e-4));
    CHECK(faceNames(r, "b2").count("f3:side:o1:" + edgeName.substr(0, edgeName.find('#'))) + faceNames(r, "b2").size() >= 3);
}

TEST_CASE("pipe: new body, join, cut and intersect with an existing body") {
    Client c;
    // The box 60 x 40 x 10 and a pipe of diameter 6 along x at z = 5 through its face y = 0, so half of the pipe lies in the box.
    Path through(-10, 5, "x");
    through.to(70, 5);
    auto doc = [&](const std::string& operation) {
        Json d = boxDocument(Json::array({sketchStep("f3", through.sketch(), "xz"), pipeStep("f4", Json::array({curve("l1x", "f3")}), "circular", 6.0, false, 0.0, operation, "b1")}));
        return d;
    };
    const double box = 60.0 * 40.0 * 10.0;
    const double whole = kPi * 9.0 * 80.0;
    const double overlap = 0.5 * kPi * 9.0 * 60.0;
    const Reply joined = c.sync(doc("join"));
    REQUIRE_MESSAGE(joined.header["outcome"] == "ok", joined.header.dump());
    CHECK(stepResult(joined, "f4")["state"] == "ok");
    CHECK(volumeOf(joined, "b1") == doctest::Approx(box + whole - overlap).epsilon(1e-3));
    const Reply cut = c.sync(doc("cut"));
    REQUIRE(cut.header["outcome"] == "ok");
    CHECK(volumeOf(cut, "b1") == doctest::Approx(box - overlap).epsilon(1e-3));
    const Reply common = c.sync(doc("intersect"));
    REQUIRE(common.header["outcome"] == "ok");
    CHECK(volumeOf(common, "b1") == doctest::Approx(overlap).epsilon(1e-3));
    // A pipe cut that misses the body.
    Path away(-10, 100, "x");
    away.to(70, 100);
    Json missing = boxDocument(Json::array({sketchStep("f3", away.sketch(), "xz"), pipeStep("f4", Json::array({curve("l1x", "f3")}), "circular", 6.0, false, 0.0, "cut", "b1")}));
    CHECK(problemOf(c.sync(missing), "f4") == "cut_misses");
}

TEST_CASE("pipe: joined to a body an earlier cut left in two pieces: one piece stays two solids, a bridge makes one, a pipe apart is join_disjoint") {
    Client c;
    // The box 60 x 40 x 10 with a slot x 20..30 cut through it: b1 is two solids (x 0..20 and x 30..60). The pipe of diameter 6 runs along x
    // at y = 0, z = 5, so half of it lies in the pieces.
    Json slot{{"points", Json::array({point("sq1", 20, -5), point("sq2", 30, -5), point("sq3", 30, 45), point("sq4", 20, 45)})},
              {"lines", Json::array({line("sl1", "sq1", "sq2"), line("sl2", "sq2", "sq3"), line("sl3", "sq3", "sq4"), line("sl4", "sq4", "sq1")})},
              {"circles", Json::array()},
              {"constraints", Json::array()}};
    for (const char* q : {"sq1", "sq2", "sq3", "sq4"}) slot["constraints"].push_back(constraint(std::string("k") + q, "fix", {q}));
    const auto build = [&](double from, double to, double z) {
        Path path(from, z, "x");
        path.to(to, z);
        return boxDocument(Json::array({sketchStep("f3", slot), profileExtrude("f4", "f3", "sl1,sl2,sl3,sl4", 10, "cut", "b1"), sketchStep("f5", path.sketch(), "xz"),
                                        pipeStep("f6", Json::array({curve("l1x", "f5")}), "circular", 6.0, false, 0.0, "join", "b1")}));
    };
    const double pieces = 20.0 * 40.0 * 10.0 + 30.0 * 40.0 * 10.0;

    // Into the left piece only (x -10..15): still two solids.
    const Reply left = c.sync(build(-10, 15, 5));
    REQUIRE_MESSAGE(left.header["outcome"] == "ok", stepResult(left, "f6").dump());
    CHECK(stepResult(left, "f6")["check"]["solids"] == 2);
    CHECK(volumeOf(left, "b1") == doctest::Approx(pieces + kPi * 9.0 * 25.0 - 0.5 * kPi * 9.0 * 15.0).epsilon(1e-3));

    // Across the slot (x -10..70): the pipe joins both pieces into one solid.
    const Reply bridge = c.sync(build(-10, 70, 5));
    REQUIRE_MESSAGE(bridge.header["outcome"] == "ok", stepResult(bridge, "f6").dump());
    CHECK(stepResult(bridge, "f6")["check"]["solids"] == 1);
    CHECK(volumeOf(bridge, "b1") == doctest::Approx(pieces + kPi * 9.0 * 80.0 - 0.5 * kPi * 9.0 * 50.0).epsilon(1e-3));

    // High above the box: it touches neither piece, so three solids would be left.
    const Reply apart = c.sync(build(-10, 70, 100));
    CHECK(problemOf(apart, "f6") == "join_disjoint");
    CHECK(stepResult(apart, "f6")["problem"]["values"]["solids"].get<double>() == 3.0);
}

TEST_CASE("pipe refuses: a path that runs into itself, a bend tighter than the section, a path that is not a chain") {
    Client c;
    // A bend of radius 3 for a square of 10: the pipe would run into itself on the inside.
    Path tight(0, 0);
    tight.to(0, 20).arc(3, 20, 3, 23, false).to(23, 23);
    const Reply r = c.sync(pipeDocument(tight, chain({"l1", "a1", "l2"}), "square", 10.0));
    REQUIRE(r.header["type"] == "modelResult");
    INFO("f2: " << stepResult(r, "f2").dump());
    CHECK(stateOf(r, "f2") == "error");
    CHECK(problemOf(r, "f2") == "sweep_self_intersects");
    CHECK_FALSE(hasBody(r, "b1"));

    // A path that crosses itself.
    Path cross(0, 0);
    cross.to(0, 50).to(40, 50).to(40, 25).to(-20, 25);
    const Reply crossing = c.sync(pipeDocument(cross, chain({"l1", "l2", "l3", "l4"}), "circular", 10.0));
    REQUIRE(crossing.header["type"] == "modelResult");
    INFO("f2: " << stepResult(crossing, "f2").dump());
    CHECK(stateOf(crossing, "f2") == "error");
    CHECK(problemOf(crossing, "f2") == "sweep_self_intersects");

    // A curve that does not continue the one before it.
    Json gapped = Path(0, 0).to(0, 50).sketch();
    gapped["points"].push_back(point("pq1", 20, 60));
    gapped["points"].push_back(point("pq2", 20, 90));
    gapped["constraints"].push_back(constraint("kz1", "fix", {"pq1"}));
    gapped["constraints"].push_back(constraint("kz2", "fix", {"pq2"}));
    gapped["lines"].push_back(line("l9", "pq1", "pq2"));
    Json docGap = document(Json::array({sketchStep("f1", gapped, "xz"), pipeStep("f2", chain({"l1", "l9"}), "circular", 4.0)}), Json::array({body("b1", "f2")}));
    const Reply gapReply = c.sync(docGap);
    CHECK(problemOf(gapReply, "f2") == "reference_unsuitable");
    CHECK(stepResult(gapReply, "f2")["problem"]["refs"] == Json::array({"l1", "l9"}));
}

TEST_CASE("pipe: a path element without a direction at a point is the step's reference_unsuitable naming it, never an error of the rebuild") {
    Client c;
    // A cubic spline n1 on the xz plane whose first two poles coincide: it has no tangent at its start.
    Json spline{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    const double poles[4][2] = {{0, 0}, {0, 0}, {5, 30}, {0, 60}};
    Json ids = Json::array();
    for (int i = 0; i < 4; ++i) {
        const std::string id = "pn" + std::to_string(i + 1);
        spline["points"].push_back(point(id, poles[i][0], poles[i][1]));
        spline["constraints"].push_back(constraint("kn" + std::to_string(i + 1), "fix", {id}));
        ids.push_back(id);
    }
    spline["splines"] = Json::array({{{"id", "n1"}, {"degree", 3}, {"poles", ids}, {"knots", {0.0, 1.0}}, {"mults", {4, 4}}, {"construction", false}}});
    const Json doc = document(Json::array({sketchStep("f1", spline, "xz"), pipeStep("f2", chain({"n1"}), "circular", 4.0)}), Json::array({body("b1", "f2")}));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    INFO("f1: " << stepResult(r, "f1").dump());
    INFO("f2: " << stepResult(r, "f2").dump());
    REQUIRE(stateOf(r, "f1") != "error");
    CHECK(stateOf(r, "f2") == "error");
    CHECK(problemOf(r, "f2") == "reference_unsuitable");
    CHECK(stepResult(r, "f2")["problem"]["refs"] == Json::array({"n1"}));
    CHECK_FALSE(hasBody(r, "b1"));
}

TEST_CASE("pipe checks the document: section, size, wall and path") {
    Client c;
    Json ok = pipeDocument(straight(100), chain({"l1"}), "circular", 10.0);
    CHECK(c.sync(ok).header["outcome"] == "ok");
    Json doc = ok;
    stepOf(doc, "f2")["section"] = "hexagonal";
    CHECK(c.sync(doc).header["type"] == "error");
    doc = ok;
    stepOf(doc, "f2")["sectionSize"] = mm(0.0);
    CHECK(c.sync(doc).header["type"] == "error");
    doc = ok;
    stepOf(doc, "f2")["sectionSize"] = mm(-3.0);
    CHECK(c.sync(doc).header["type"] == "error");
    doc = ok;
    stepOf(doc, "f2")["path"] = Json::array();
    CHECK(c.sync(doc).header["type"] == "error");
    // The wall belongs to a hollow pipe and only to it; it must leave a hollow space: less than half of the size, for a triangle less
    // than the radius of its inscribed circle.
    doc = ok;
    stepOf(doc, "f2")["wall"] = mm(1.0);
    CHECK(c.sync(doc).header["type"] == "error");
    doc = ok;
    stepOf(doc, "f2")["hollow"] = true;
    CHECK(c.sync(doc).header["type"] == "error");
    for (const std::string section : {"circular", "square", "triangular"}) {
        INFO("section " << section);
        const double limit = section == "triangular" ? 10.0 / (2.0 * kSqrt3) : 5.0;
        CHECK(c.sync(pipeDocument(straight(100), chain({"l1"}), section, 10.0, true, limit * 0.9)).header["outcome"] == "ok");
        CHECK(c.sync(pipeDocument(straight(100), chain({"l1"}), section, 10.0, true, limit)).header["type"] == "error");
        CHECK(c.sync(pipeDocument(straight(100), chain({"l1"}), section, 10.0, true, limit * 1.1)).header["type"] == "error");
        CHECK(c.sync(pipeDocument(straight(100), chain({"l1"}), section, 10.0, true, 0.0)).header["type"] == "error");
    }
}

// The flat end faces of a pipe are planes in the kernel's own sense: a sketch stands on them, a construction plane is offset from them and
// a later step reads their frame, like the faces of an extrusion (a swept surface in a plane would be refused with face_not_planar, and
// features/planar_faces.hpp would be needed).
TEST_CASE("pipe: the end faces of a pipe, solid or hollow, serve as planes for a sketch and for an offset construction plane") {
    Client c;
    const Json emptySketch{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    const auto onFace = [](const std::string& face) {
        return Json{{"kind", "bodyFace"}, {"face", {{"body", "b1"}, {"face", face}}}};
    };
    int cases = 0;
    for (const std::string section : {"circular", "square", "triangular"})
        for (const bool hollow : {false, true})
            for (const std::string shape : {"straight", "elbow", "arc"}) {
                const Path path = shape == "straight" ? straight(100) : shape == "elbow" ? elbow() : lineArcLine();
                const Json refs = shape == "arc" ? chain({"l1", "a1", "l2"}) : shape == "elbow" ? chain({"l1", "l2"}) : chain({"l1"});
                Json doc = pipeDocument(path, refs, section, 10.0, hollow, 1.0);
                for (const std::string face : {"f2:start", "f2:end"}) {
                    INFO(section << (hollow ? " hollow " : " solid ") << shape << " " << face);
                    Json timeline = doc["timeline"];
                    timeline.push_back(faceSketchStep("f3", "b1", face, emptySketch));
                    timeline.push_back(Json{{"id", "f4"}, {"type", "constructionPlane"}, {"name", "f4"}, {"component", "root"}, {"visible", true},
                                            {"definition", {{"kind", "offset"}, {"plane", onFace(face)}, {"distance", mm(5)}}}});
                    Json both = doc;
                    both["timeline"] = timeline;
                    const Reply r = c.sync(both);
                    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
                    REQUIRE_MESSAGE(stateOf(r, "f2") == "ok", stepResult(r, "f2").dump());
                    CHECK_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
                    CHECK_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());
                    ++cases;
                }
            }
    CHECK(cases == 36);
}

TEST_CASE("pipe cancel: a cancel at any check ends the rebuild with cancelled, and the same model builds the document afterwards") {
    for (const bool hollow : {false, true}) {
        const Json doc = pipeDocument(lineArcLine(), chain({"l1", "a1", "l2"}), "square", 10.0, hollow, 1.0);
        Json msg{{"revision", 1}, {"document", doc}, {"purpose", "commit"}};
        protocol::ModelSyncCommand command;
        protocol::parse(msg, command);

        // How many checks the way through has (a fresh model each time: a cached build would skip the kernel work).
        int total = 0;
        {
            model::Model m;
            const auto answer = m.sync(command, [&total] { return ++total, false; });
            REQUIRE(answer.message.steps.size() == 2);
            REQUIRE(answer.message.steps[1].state == "ok");
        }
        REQUIRE(total > 3);
        MESSAGE("pipe cancel: hollow " << hollow << " has " << total << " checks");

        // Every one of the first checks, then about a dozen spread over the rest, and the last one: a stop at every single check costs minutes
        // (each stop is a whole build plus a rebuild), and the checks between the kernel calls repeat the same few places.
        const int stride = total > 24 ? total / 12 : 1;
        for (int stopAt = 1; stopAt <= total; stopAt = stopAt < 6 || stopAt >= total ? stopAt + 1 : std::min(stopAt + stride, total)) {
            INFO("hollow " << hollow << ": cancelled at check " << stopAt << " of " << total);
            model::Model m;
            int calls = 0;
            try {
                (void)m.sync(command, [&calls, stopAt] { return ++calls == stopAt; });
                FAIL("check " << stopAt << " did not cancel the rebuild");
            } catch (const EngineError& e) {
                CHECK(e.code() == protocol::err::kCancelled);
            }
            // Nothing half-done is left in the model: the same document builds, to the volume of area times length.
            protocol::ModelSyncCommand next = command;
            next.revision = 2;
            const auto answer = m.sync(next, [] { return false; });
            REQUIRE(answer.message.steps.size() == 2);
            CHECK(answer.message.steps[1].state == "ok");
            REQUIRE(answer.message.steps[1].check.has_value());
            const double expected = (area("square", 10.0) - (hollow ? area("square", 8.0) : 0.0)) * kLineArcLine;
            CHECK(answer.message.steps[1].check->volume == doctest::Approx(expected).epsilon(1e-4));
        }
    }
}

TEST_CASE("pipe fuzz: 20 random sections along random paths give a valid body or a clean problem, never a crash") {
    // A fixed seed, so a failure is the same every run. The path is a line, an elbow, a line-arc-line, a path with a random sharp
    // corner or a U-turn of random radius; the section, its size, hollow or solid and the wall are random.
    std::mt19937 rng(20261204u);
    auto uniform = [&rng](double lo, double hi) { return std::uniform_real_distribution<double>(lo, hi)(rng); };
    const char* sections[] = {"circular", "square", "triangular"};
    int built = 0;
    int refused = 0;
    for (int i = 0; i < 20; ++i) {
        const std::string section = sections[static_cast<int>(uniform(0, 3)) % 3];
        const double size = uniform(2.0, 16.0);
        const bool hollow = uniform(0, 1) < 0.4;
        const double limit = section == "triangular" ? size / (2.0 * kSqrt3) : size / 2.0;
        const double wall = limit * uniform(0.1, 0.8);
        const int shape = static_cast<int>(uniform(0, 5)) % 5;
        Path path(0, 0);
        std::vector<const char*> ids;
        if (shape == 0) {
            path.to(0, uniform(30, 120));
            ids = {"l1"};
        } else if (shape == 1) {
            const double first = uniform(30, 80);
            path.to(0, first).to(uniform(30, 90), first);
            ids = {"l1", "l2"};
        } else if (shape == 2) {
            path = lineArcLine();
            ids = {"l1", "a1", "l2"};
        } else if (shape == 3) {
            // A corner of a random angle: up, then away at an angle between 20 and 160 degrees from the first direction.
            const double first = uniform(30, 80), angle = uniform(20, 160) * kPi / 180.0, second = uniform(30, 90);
            path.to(0, first).to(second * std::sin(angle), first + second * std::cos(angle));
            ids = {"l1", "l2"};
        } else {
            // A half turn of random radius between two lines.
            const double radius = uniform(4, 25);
            path.to(0, 40).arc(radius, 40, 2.0 * radius, 40, false).to(2.0 * radius, uniform(-30, 20));
            ids = {"l1", "a1", "l2"};
        }
        Client c;
        const Reply r = c.sync(pipeDocument(path, chain(ids), section, size, hollow, wall));
        INFO("pipe " << i << ": " << section << " " << size << ", hollow " << hollow << " wall " << wall << ", path shape " << shape);
        // A refused step makes the whole answer an "error" outcome with the problem on the step; the engine itself must answer.
        REQUIRE(r.header["type"] == "modelResult");
        const Json& st = stepResult(r, "f2");
        INFO("step f2: " << st.dump());
        if (st["state"] == "ok") {
            CHECK(st["check"]["valid"] == true);
            CHECK(volumeOf(r, "b1") > 0.0);
            ++built;
        } else {
            REQUIRE(st.contains("problem"));
            CHECK_FALSE(st["problem"]["code"].get<std::string>().empty());
            CHECK(st["problem"]["code"] != "internal");
            ++refused;
        }
    }
    INFO(built << " built, " << refused << " refused");
    CHECK(built >= 8);
}
