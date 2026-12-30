// Shapes in the kernel's binary format, followed before the kernel reads them (exchange/shape_bytes.hpp): everything the engine writes goes through, and
// a list that says it is longer than the bytes, or a place that grows with every power, is refused before any room is made for it.
#include "exchange/shape_bytes.hpp"

#include "cache/exact_shapes.hpp"
#include "core/errors.hpp"
#include "exchange/cad_import.hpp"
#include "exchange/fault_guard.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_NurbsConvert.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRep_Builder.hxx>
#include <BinTools.hxx>
#include <Geom_BezierSurface.hxx>
#include <Geom_OffsetSurface.hxx>
#include <NCollection_Array2.hxx>
#include <TopLoc_Location.hxx>
#include <TopoDS_Compound.hxx>
#include <gp_Ax2.hxx>
#include <gp_Trsf.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <cstdint>
#include <initializer_list>
#include <sstream>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

using namespace hc;

namespace {

using Bytes = std::vector<std::uint8_t>;

TopLoc_Location moved(double x) {
    gp_Trsf t;
    t.SetTranslation(gp_Vec(x, 2, 3));
    return TopLoc_Location(t);
}

occ::handle<Geom_BezierSurface> bulge() {
    NCollection_Array2<gp_Pnt> poles(1, 3, 1, 4);
    for (int u = 1; u <= 3; ++u)
        for (int v = 1; v <= 4; ++v) poles(u, v) = gp_Pnt(10 * u, 10 * v, u == 2 ? 5 : 0);
    return new Geom_BezierSurface(poles);
}

// Every simple surface, nets of poles, a surface held by another one, places made of one, two and three others, with and without triangles.
TopoDS_Shape assortment() {
    const TopoDS_Shape cut = BRepAlgoAPI_Cut(BRepPrimAPI_MakeBox(60.0, 40.0, 10.0).Shape(), BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(30, 20, -1), gp::DZ()), 5.0, 12.0).Shape()).Shape();
    const TopLoc_Location a = moved(1), b = moved(100), c = moved(1000);
    BRep_Builder builder;
    TopoDS_Compound all;
    builder.MakeCompound(all);
    for (const TopoDS_Shape& s : {cut, cut.Moved(a), cut.Moved(a * b), cut.Moved(a * b * c.Powered(-2)), BRepPrimAPI_MakeCone(8.0, 3.0, 10.0).Shape(), BRepPrimAPI_MakeSphere(7.0).Shape(),
                                  BRepPrimAPI_MakeTorus(20.0, 4.0).Shape(), BRepBuilderAPI_NurbsConvert(BRepPrimAPI_MakeTorus(20.0, 4.0).Shape(), true).Shape(),
                                  BRepBuilderAPI_MakeFace(bulge(), 1e-6).Shape(), BRepBuilderAPI_MakeFace(new Geom_OffsetSurface(bulge(), 1.0), 1e-6).Shape()})
        builder.Add(all, s);
    return all;
}

Bytes written(const TopoDS_Shape& shape, bool triangles) {
    std::ostringstream out(std::ios::binary);
    BinTools::Write(shape, out, triangles, triangles, BinTools_FormatVersion_CURRENT);
    const std::string s = out.str();
    return Bytes(s.begin(), s.end());
}

std::string number(std::uint32_t v) { return std::string(reinterpret_cast<const char*>(&v), 4); }

const std::string kHead = "\nOpen CASCADE Topology V4, (c) Open Cascade\n";
const std::string kRest = "Curve2ds 0\nCurves 0\nPolygon3D 0\nPolygonOnTriangulations 0\nSurfaces 0\nTriangulations 0\n\nTShapes 0\n";

bool fits(const std::string& s) { return exchange::shapeListsFit({reinterpret_cast<const std::uint8_t*>(s.data()), s.size()}); }

// As the shape file of a project from anywhere brings them.
std::string refusal(const std::string& shapes) {
    const std::string s = "HCSHAPE1" + number(1) + number(1) + shapes;
    try {
        (void)exchange::readShapeFile({reinterpret_cast<const std::uint8_t*>(s.data()), s.size()});
    } catch (const EngineError& e) {
        return e.code();
    }
    return {};
}

} // namespace

TEST_CASE("shape bytes: everything the kernel writes fits, and nothing that ends before its shapes") {
    TopoDS_Shape shape = assortment();
    CHECK(exchange::shapeListsFit(written(shape, false)));
    BRepMesh_IncrementalMesh(shape, 0.5);
    const Bytes bytes = written(shape, true);
    REQUIRE(exchange::shapeListsFit(bytes));
    const std::size_t shapes = std::string_view(reinterpret_cast<const char*>(bytes.data()), bytes.size()).rfind("\nTShapes ");
    REQUIRE(shapes < bytes.size());
    for (std::size_t n = 0; n < shapes; n += std::max<std::size_t>(1, shapes / 2000)) CHECK_FALSE(exchange::shapeListsFit(std::span(bytes).first(n)));

    // Every number of the shapes set to one that nothing has, one after the other: what the kernel would follow is refused, the rest it reads.
    const Bytes few = written(BRepPrimAPI_MakeCylinder(5.0, 12.0).Shape(), false);
    const std::size_t from = std::string_view(reinterpret_cast<const char*>(few.data()), few.size()).rfind("\nTShapes ") + 9;
    std::size_t refused = 0;
    for (std::size_t at = from; at + 4 <= few.size(); ++at) {
        std::string s(few.begin(), few.end());
        s.replace(at, 4, number(0x00FFFFFF));
        if (fits(s)) (void)refusal(s);
        else ++refused;
    }
    CHECK(refused > (few.size() - from) / 3);
    CHECK_FALSE(exchange::kernelFaulted());

    cache::Writer out;
    cache::writeShapes({shape, assortment()}, out);
    cache::Reader in(out.bytes());
    CHECK(cache::readShapes(in).size() == 2);
}

TEST_CASE("shape bytes: a list longer than the bytes is refused before room is made for it") {
    const std::string two(2, '\0'), eight(8, '\0'), one("\1", 1), zero("\0", 1);
    REQUIRE(fits(kHead + "Locations 0\n" + kRest));
    const auto with = [](const std::string& section, const std::string& entry) {
        std::string s = kHead + "Locations 0\n" + kRest;
        const std::size_t at = s.find(section + " 0\n");
        return s.replace(at, section.size() + 3, section + " 1\n" + entry);
    };
    for (const std::uint32_t n : {0x7FFFFFFFu, 0xFFFFFFFFu, 0x80000000u, 0x00FFFFFFu, 1000u}) {
        CAPTURE(n);
        for (const std::string& bytes : {
                 with("Curve2ds", "\7" + zero + zero + two + number(n) + number(2)),
                 with("Curves", "\7" + one + zero + two + number(n) + number(2)),
                 with("Curves", "\7" + zero + zero + two + number(1) + number(n) + eight + eight + eight),
                 with("Polygon3D", number(n) + one + eight),
                 with("PolygonOnTriangulations", number(n) + eight + zero),
                 with("Surfaces", "\11" + zero + zero + zero + zero + two + two + number(n) + number(1) + number(2) + number(2)),
                 with("Surfaces", "\11" + zero + zero + zero + zero + two + two + number(1) + number(n) + number(2) + number(2)),
                 // Each of the two alone fits, their product does not.
                 with("Surfaces", "\11" + zero + zero + zero + zero + two + two + number(30) + number(30) + number(2) + number(2) + std::string(800, '\0')),
                 with("Surfaces", "\10" + zero + zero + "\xFF\xFF" + "\xFF\xFF"),
                 with("Triangulations", number(n) + number(0) + zero + zero + eight),
                 with("Triangulations", number(0) + number(n) + zero + zero + eight),
             }) {
            CHECK_FALSE(fits(bytes));
            CHECK(refusal(bytes) == std::string(protocol::err::kCadUnreadable));
        }
    }
    CHECK_FALSE(fits(kHead + "Locations 0\n" + "Curve2ds 999999999\n"));
    // The kernel was never asked: it would have failed on some of them in a way that ends the engine.
    CHECK_FALSE(exchange::kernelFaulted());
}

TEST_CASE("shape bytes: a place that would grow with every power is refused") {
    const std::string simple = "\1" + std::string(96, '\0');
    const auto made = [](std::initializer_list<std::pair<std::uint32_t, std::uint32_t>> parts) {
        std::string s = "\2";
        for (const auto& [index, power] : parts) s += number(index) + number(power);
        return s + number(0);
    };
    const auto places = [](const std::vector<std::string>& list) {
        std::string s = kHead + "Locations " + std::to_string(list.size()) + "\n";
        for (const std::string& p : list) s += p;
        return s + kRest;
    };
    CHECK(fits(places({simple, simple, made({{1, 1}, {2, 1}}), made({{1, 0xFFFFFFFFu}, {2, 5}, {1, 3}})})));
    // A place that cancels itself is none and takes no number: the third is the one after it.
    CHECK(fits(places({simple, simple, made({{1, 1}, {1, 0xFFFFFFFFu}}), simple, made({{3, 64}, {1, 1}})})));
    for (const std::string& bytes : {
             places({simple, simple, made({{1, 1}, {2, 1}}), made({{3, 64}}), made({{4, 64}}), made({{5, 64}}), made({{6, 64}})}),
             places({simple, simple, made({{1, 1}, {1, 0xFFFFFFFFu}}), made({{1, 1}, {2, 1}}), simple, made({{3, 64}})}),
             places({simple, made({{2, 1}})}), places({simple, made({{0xFFFFFFFFu, 1}})}), places({"\3"}),
         }) {
        CHECK_FALSE(fits(bytes));
        CHECK(refusal(bytes) == std::string(protocol::err::kCadUnreadable));
    }
    std::string chain = "\2";
    for (int i = 0; i < 100'000; ++i) chain += number(1u + static_cast<std::uint32_t>(i % 2)) + number(1);
    CHECK_FALSE(fits(places({simple, simple, chain + number(0)})));
    CHECK_FALSE(exchange::kernelFaulted());
}
