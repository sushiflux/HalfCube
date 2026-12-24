// Components and bodies at several places in export.bodies: in STEP one part with a location for every place, read back with the same locations; in 3MF one
// object with a transform for every place, read back by the engine's own reader; moved copies in STL, OBJ and IGES. Nested places, names of places, and what
// is refused.
#include "exchange/cad_import.hpp"
#include "inspect/inspect_fixture.hpp"
#include "mesh/mesh_builder.hpp"

#include "file/zip_reader.hpp"

#include <BRepBndLib.hxx>
#include <BRepGProp.hxx>
#include <Bnd_Box.hxx>
#include <GProp_GProps.hxx>

#include <doctest/doctest.h>

#include <array>
#include <cmath>
#include <cstdio>
#include <numbers>
#include <regex>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

using Bytes = std::vector<std::uint8_t>;
const CancelCheck kNever = [] { return false; };

Json place(double x, double y, double z, double degreesAboutZ = 0.0) {
    const double half = degreesAboutZ * std::numbers::pi / 360.0;
    return Json{{"move", {{"x", x}, {"y", y}, {"z", z}}}, {"turn", {{"x", 0.0}, {"y", 0.0}, {"z", std::sin(half)}, {"w", std::cos(half)}}}};
}

struct File {
    Json header;
    Bytes bytes;
    std::string text() const { return {bytes.begin(), bytes.end()}; }
};

struct Maker {
    InspectClient c;
    Maker() {
        const Json doc = boxDocument(Json::array({sketchStep("f3", disc("1", 100, 0, 10)), profileExtrude("f4", "f3", "c1", 20, "newBody", "b2")}), Json::array({body("b2", "f4")}));
        REQUIRE(c.sync(doc).header["outcome"] == "ok");
    }
    File write(const std::string& format, const Json& bodies, const Json& components = nullptr) {
        Json msg{{"type", "export.bodies"}, {"format", format}, {"bodies", bodies}, {"title", "Teile"}};
        if (!components.is_null()) msg["components"] = components;
        const Reply r = c.call(msg);
        REQUIRE_MESSAGE(r.header["type"] == "exportResult", r.header.dump());
        const auto at = r.payload.begin() + r.header["file"]["offset"].get<std::ptrdiff_t>();
        return {r.header, Bytes(at, at + r.header["file"]["byteLength"].get<std::ptrdiff_t>())};
    }
    std::string code(const Json& bodies, const Json& components = nullptr) {
        Json msg{{"type", "export.bodies"}, {"format", "step"}, {"bodies", bodies}};
        if (!components.is_null()) msg["components"] = components;
        const Reply r = c.call(msg);
        return r.header["type"] == "error" ? r.header["code"].get<std::string>() : std::string("ok");
    }
};

Json member(const std::string& id, const std::string& name, const std::string& component) { return Json{{"body", id}, {"name", name}, {"componentId", component}, {"color", "#3366cc"}}; }

int count(const std::string& text, const std::string& what) {
    int n = 0;
    for (std::size_t at = text.find(what); at != std::string::npos; at = text.find(what, at + what.size())) ++n;
    return n;
}

// The 20 places of a bracket in a row and turned, the bracket with both bodies.
constexpr int kPlaces = 20;
Json placeOfBracket(int i) { return place(150.0 * i, 7.0 * i, -3.0 * i, 18.0 * i); }
Json bracketBodies() {
    Json out = Json::array();
    for (int i = 0; i < kPlaces; ++i) {
        out.push_back(member("b1", "Platte", "h@" + std::to_string(i)));
        out.push_back(member("b2", "Stift", "h@" + std::to_string(i)));
    }
    return out;
}
Json bracketTree() {
    Json out = Json::array({{{"id", "root"}, {"name", "Gestell"}}});
    for (int i = 0; i < kPlaces; ++i)
        out.push_back({{"id", "h@" + std::to_string(i)}, {"name", "Halter"}, {"parent", "root"}, {"of", "h"}, {"at", placeOfBracket(i)}, {"placeName", "Halter:" + std::to_string(i + 1)}});
    return out;
}

std::array<double, 3> centreOf(const TopoDS_Shape& s) {
    GProp_GProps props;
    BRepGProp::VolumeProperties(s, props);
    const gp_Pnt c = props.CentreOfMass();
    return {c.X(), c.Y(), c.Z()};
}

std::array<double, 3> placed(const Json& at, const std::array<double, 3>& p) {
    const double half = std::atan2(at["turn"]["z"].get<double>(), at["turn"]["w"].get<double>()), angle = 2.0 * half;
    return {std::cos(angle) * p[0] - std::sin(angle) * p[1] + at["move"]["x"].get<double>(), std::sin(angle) * p[0] + std::cos(angle) * p[1] + at["move"]["y"].get<double>(),
            p[2] + at["move"]["z"].get<double>()};
}

void near(const std::array<double, 3>& got, const std::array<double, 3>& want, double tolerance) {
    for (std::size_t k = 0; k < 3; ++k) CHECK(std::abs(got[k] - want[k]) < tolerance);
}

std::string modelOf(const File& f) {
    const file::ZipReader zip(f.bytes);
    for (const auto& e : zip.entries())
        if (e.name == "3D/3dmodel.model") {
            const Bytes b = zip.extract(e);
            return {b.begin(), b.end()};
        }
    FAIL("no model in the package");
    return {};
}

} // namespace

TEST_CASE("placed export: STEP holds a component at twenty places once, with twenty named locations that come back") {
    Maker m;
    const File f = m.write("step", bracketBodies(), bracketTree());
    CHECK(f.header["bodies"].size() == 2);
    const std::string text = f.text();
    // Four products: the top, the bracket and its two bodies. Twenty places of the bracket and one of each body.
    CHECK(count(text, "= PRODUCT(") == 4);
    CHECK(count(text, "NEXT_ASSEMBLY_USAGE_OCCURRENCE(") == kPlaces + 2);
    CHECK(count(text, "MANIFOLD_SOLID_BREP(") == 2);
    for (int i = 1; i <= kPlaces; ++i) CHECK(count(text, "'Halter:" + std::to_string(i) + "'") >= 1);

    const exchange::ImportedCad back = exchange::readCad(f.bytes, kNever);
    REQUIRE(back.bodies.size() == 2 * kPlaces);
    const exchange::ImportedCad one = exchange::readCad(m.write("step", Json::array({member("b1", "Platte", "r")}), Json::array({{{"id", "r"}, {"name", "r"}}})).bytes, kNever);
    const std::array<double, 3> centre = centreOf(one.bodies[0]);
    int plate = 0;
    for (std::size_t i = 0; i < back.bodies.size(); ++i)
        if (back.facts.bodies[i].name == "Platte") near(centreOf(back.bodies[i]), placed(placeOfBracket(plate++), centre), 1e-6);
    CHECK(plate == kPlaces);
}

TEST_CASE("placed export: places in places: the inner one is a part of the outer one, and both are written once") {
    Maker m;
    // Two tables with two legs each: the legs are the same part, the tables as well.
    Json tree = Json::array({{{"id", "root"}, {"name", "Raum"}}});
    Json bodies = Json::array();
    for (const std::string t : {"1", "2"}) {
        tree.push_back({{"id", "t" + t}, {"name", "Tisch"}, {"parent", "root"}, {"of", "t"}, {"at", place(t == "1" ? 0 : 1000, 0, 0, t == "1" ? 0 : 90)}});
        for (const std::string l : {"1", "2"}) {
            tree.push_back({{"id", "t" + t + "l" + l}, {"name", "Bein"}, {"parent", "t" + t}, {"of", "l"}, {"at", place(l == "1" ? 10 : 400, 0, 0)}});
            bodies.push_back(member("b1", "Holz", "t" + t + "l" + l));
        }
    }
    const File step = m.write("step", bodies, tree);
    CHECK(count(step.text(), "= PRODUCT(") == 4);
    CHECK(count(step.text(), "NEXT_ASSEMBLY_USAGE_OCCURRENCE(") == 2 + 2 + 1);
    const exchange::ImportedCad back = exchange::readCad(step.bytes, kNever);
    REQUIRE(back.bodies.size() == 4);
    near(centreOf(back.bodies[0]), {40, 20, 5}, 1e-6);
    near(centreOf(back.bodies[1]), {430, 20, 5}, 1e-6);
    near(centreOf(back.bodies[2]), {980, 40, 5}, 1e-6);
    near(centreOf(back.bodies[3]), {980, 430, 5}, 1e-6);

    const std::string model = modelOf(m.write("3mf", bodies, tree));
    CHECK(count(model, "<mesh>") == 1);
    CHECK(count(model, "<object ") == 4);
    CHECK(count(model, "<component ") == 2 + 2 + 1);

    // A table whose leg stands elsewhere is another part; its leg is still the same one.
    tree[5]["at"] = place(11, 0, 0);
    CHECK(count(m.write("step", bodies, tree).text(), "= PRODUCT(") == 5);
    // Without saying that they are places of one part, every component is written for itself.
    for (Json& n : tree) n.erase("of");
    CHECK(count(m.write("step", bodies, tree).text(), "= PRODUCT(") == 1 + 2 + 4 + 1);
}

TEST_CASE("placed export: 3MF holds the object once and a transform per place, as the specification orders them") {
    Maker m;
    const File f = m.write("3mf", bracketBodies(), bracketTree());
    const std::string model = modelOf(f);
    CHECK(count(model, "<mesh>") == 2);
    CHECK(count(model, "<object ") == 4);
    CHECK(count(model, "<base ") == 2);
    CHECK(count(model, "<item ") == 1);
    // An object comes before the ones that name it, every transform is twelve numbers without exponent.
    std::set<std::string> known;
    const std::regex parts("<object id=\"(\\d+)\"|objectid=\"(\\d+)\"( transform=\"([^\"]*)\")?");
    int transforms = 0;
    for (std::sregex_iterator it(model.begin(), model.end(), parts), end; it != end; ++it) {
        if ((*it)[1].matched) {
            CHECK(known.insert((*it)[1]).second);
            continue;
        }
        CHECK(known.count((*it)[2]) == 1);
        if (!(*it)[3].matched) continue;
        ++transforms;
        CHECK(std::regex_match((*it)[4].str(), std::regex("-?\\d+(\\.\\d+)?( -?\\d+(\\.\\d+)?){11}")));
    }
    CHECK(transforms == kPlaces - 1);  // the first place is not moved at all

    // Turned by 90 degrees about z and moved: the image of the x axis, of the y axis, of the z axis, the movement.
    const std::string quarter = modelOf(m.write("3mf", Json::array({{{"body", "b1"}, {"name", "Platte"}, {"at", place(1.5, 2, 3, 90)}}})));
    CHECK(quarter.find("<item objectid=\"1\" transform=\"0 1 0 -1 0 0 0 0 1 1.5 2 3\"/>") != std::string::npos);

    const mesh::TriangleMesh all = mesh::read3mf(f.bytes, mesh::ReadLimits::standard(), kNever);
    std::size_t triangles = 0;
    std::vector<mesh::Point> points;
    for (const mesh::MeshPart& part : all.parts) {
        triangles += part.mesh->triangles.size();
        points.insert(points.end(), part.mesh->points.begin(), part.mesh->points.end());
    }
    const Reply read = m.c.call(Json{{"type", "mesh.load"}, {"format", "3mf"}, {"file", {{"offset", 0}, {"byteLength", f.bytes.size()}}}}, f.bytes);
    REQUIRE_MESSAGE(read.header["type"] == "meshLoadResult", read.header.dump());
    CHECK(triangles == static_cast<std::size_t>(kPlaces) * f.header["triangleCount"].get<std::size_t>());
    // The points of the plate at every place are among those the reader gives.
    for (int i = 0; i < kPlaces; ++i) {
        const std::array<double, 3> corner = placed(placeOfBracket(i), {60, 40, 10});
        CHECK(std::any_of(points.begin(), points.end(), [&](const auto& p) { return std::hypot(p[0] - corner[0], p[1] - corner[1], p[2] - corner[2]) < 2e-6; }));
    }
}

TEST_CASE("placed export: bodies at several places without components: one 3MF object with items, moved copies in the others") {
    Maker m;
    const Json bodies = Json::array({{{"body", "b1"}, {"name", "Platte"}, {"at", place(0, 0, 0)}}, {{"body", "b1"}, {"name", "Platte"}, {"at", place(100, 200, 300, 90)}}});
    const File package = m.write("3mf", bodies);
    const std::string model = modelOf(package);
    CHECK(count(model, "<object ") == 1);
    CHECK(count(model, "<item ") == 2);
    CHECK(package.header["triangleCount"] == 12);

    const File stl = m.write("stl", bodies);
    CHECK(stl.header["triangleCount"] == 24);
    const File obj = m.write("obj", bodies);
    CHECK(count(obj.text(), "\nv ") == 16);
    CHECK(obj.text().find("\nv 60 260 310\n") != std::string::npos);  // the corner (60, 40, 10)
    for (const char* format : {"step", "iges"}) {
        INFO(format);
        const exchange::ImportedCad back = exchange::readCad(m.write(format, bodies).bytes, kNever);
        REQUIRE(back.bodies.size() == 2);
        near(centreOf(back.bodies[0]), {30, 20, 5}, 1e-5);
        near(centreOf(back.bodies[1]), {80, 230, 305}, 1e-5);
    }
    // The same through a tree, where the place is that of the component: IGES, STL and OBJ get the body where it lies in the file.
    const Json tree = Json::array({{{"id", "a"}, {"name", "A"}, {"at", place(100, 0, 0)}}, {{"id", "b"}, {"name", "B"}, {"parent", "a"}, {"at", place(0, 200, 300, 90)}, {"placeName", "B:2"}}});
    const Json inner = Json::array({{{"body", "b1"}, {"name", "Platte"}, {"componentId", "b"}}});
    near(centreOf(exchange::readCad(m.write("iges", inner, tree).bytes, kNever).bodies[0]), {80, 230, 305}, 1e-5);
    const std::string text = m.write("obj", inner, tree).text();
    CHECK(text.find("g A B:2\n") != std::string::npos);
    CHECK(text.find("\nv 60 260 310\n") != std::string::npos);
}

TEST_CASE("placed export: what STEP holds once with its places comes back as one component with the same places") {
    Maker m;
    const File f = m.write("step", bracketBodies(), bracketTree());
    const auto read = [&](const Bytes& bytes, bool places) {
        Json msg{{"type", "cad.read"}, {"file", {{"offset", 0}, {"byteLength", bytes.size()}}}};
        if (places) msg["places"] = true;
        const Reply r = m.c.call(msg, bytes);
        REQUIRE_MESSAGE(r.header["type"] == "cadReadResult", r.header.dump());
        return r;
    };
    const Json got = read(f.bytes, true).header;
    REQUIRE(got["components"].size() == 2);
    CHECK(got["components"][0]["name"] == "Gestell");
    CHECK(got["components"][1]["name"] == "Halter");
    CHECK_FALSE(got["components"][1].contains("parent"));
    CHECK(got["bodies"].size() == 2);
    REQUIRE(got["occurrences"].size() == kPlaces);
    for (int i = 0; i < kPlaces; ++i) {
        const Json& o = got["occurrences"][static_cast<std::size_t>(i)];
        CHECK(o["component"] == 1);
        CHECK(o["in"] == 0);
        CHECK(o["name"] == "Halter:" + std::to_string(i + 1));
        const Json want = placeOfBracket(i);
        if (i == 0) {
            CHECK_FALSE(o.contains("at"));
            continue;
        }
        for (const char* k : {"x", "y", "z"}) CHECK(std::abs(o["at"]["move"][k].get<double>() - want["move"][k].get<double>()) < 1e-9);
        // A turn and its negative are the same turn.
        double dot = 0.0;
        for (const char* k : {"x", "y", "z", "w"}) dot += o["at"]["turn"][k].get<double>() * want["turn"][k].get<double>();
        CHECK(std::abs(std::abs(dot) - 1.0) < 1e-12);
    }
    // The bodies lie in the bracket's own coordinates and in a shape file of their own; nothing lies in the space of the file.
    REQUIRE(got["spaces"].size() == 1);
    CHECK(got["spaces"][0]["component"] == 1);
    CHECK(got["spaces"][0]["bodies"] == 2);
    CHECK(got["spaces"][0]["checksum"] == got["checksum"]);
    CHECK(got["bbox"]["max"]["x"].get<double>() == doctest::Approx(110.0).epsilon(1e-6));

    // Not asked for, every place is a component of its own with bodies of its own, as ever.
    const Json plain = read(f.bytes, false).header;
    CHECK(plain["bodies"].size() == 2 * kPlaces);
    CHECK(plain["components"].size() == kPlaces + 1);
    CHECK_FALSE(plain.contains("occurrences"));
    CHECK_FALSE(plain.contains("spaces"));

    // Asked for, but nothing is there twice: the answer is the one without the question.
    const Bytes once = m.write("step", Json::array({member("b1", "Platte", "r")}), Json::array({{{"id", "r"}, {"name", "r"}}})).bytes;
    const Reply with = read(once, true), without = read(once, false);
    Json a = with.header, b = without.header;
    for (Json* h : {&a, &b})
        for (const char* k : {"replyTo", "timeMs"}) h->erase(k);
    CHECK(a == b);
    CHECK(with.payload == without.payload);
}

TEST_CASE("placed export: what a place may not be is refused") {
    Maker m;
    const Json tree = Json::array({{{"id", "a"}, {"name", "A"}}, {{"id", "b"}, {"name", "B"}}});
    CHECK(m.code(Json::array({member("b1", "x", "a"), member("b1", "x", "b")}), tree) == "ok");
    CHECK(m.code(Json::array({member("b1", "x", "a"), member("b1", "x", "a")}), tree) == "bad_message");
    Json once = Json::array({{{"body", "b1"}, {"name", "x"}, {"at", place(1, 0, 0)}}, {{"body", "b1"}, {"name", "x"}}});
    CHECK(m.code(once) == "bad_message");
    once[1]["at"] = place(2, 0, 0);
    CHECK(m.code(once) == "ok");
    once[1]["at"]["turn"]["w"] = 0.5;
    CHECK(m.code(once) == "bad_message");
    once[1]["at"] = place(1e9, 0, 0);
    CHECK(m.code(once) == "limit_exceeded");
    Json named = tree;
    named[0]["placeName"] = "a\nb";
    CHECK(m.code(Json::array({member("b1", "x", "a")}), named) == "bad_message");
    Json many = Json::array();
    for (std::size_t i = 0; i <= protocol::kMaxOccurrencePlaces; ++i) many.push_back({{"body", "b1"}, {"name", "x"}, {"at", place(1, 0, 0)}});
    CHECK(m.code(many) == "limit_exceeded");
}
