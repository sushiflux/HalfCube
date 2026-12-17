// export.bodies and export.sketch: every format is written from a small model and read back with a reader that shares nothing with the
// writer: OCCT's STEP and IGES readers (volumes, names, colours, assembly), OCCT's STL and OBJ readers and the engine's own mesh reader
// (triangle counts, bounding box, a closed mesh), the engine's ZIP reader for 3MF, and a plain group-code walk for DXF. Plus the checks of
// the request, the errors, and that the export never touches the display triangulation of a body.
#include "export/export.hpp"
#include "file/zip_reader.hpp"
#include "inspect/inspect_fixture.hpp"
#include "mesh/mesh_files.hpp"
#include "mesh/mesh_reader.hpp"

#include <BRepBuilderAPI_MakeSolid.hxx>
#include <BRepBuilderAPI_Sewing.hxx>
#include <BRepGProp.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRep_Tool.hxx>
#include <GProp_GProps.hxx>
#include <IGESCAFControl_Reader.hxx>
#include <NCollection_Sequence.hxx>
#include <Poly_Triangulation.hxx>
#include <Quantity_Color.hxx>
#include <RWObj.hxx>
#include <RWStl.hxx>
#include <STEPCAFControl_Reader.hxx>
#include <ShapeFix_Solid.hxx>
#include <TCollection_AsciiString.hxx>
#include <TCollection_ExtendedString.hxx>
#include <TDF_Label.hxx>
#include <TDataStd_Name.hxx>
#include <TDocStd_Document.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shell.hxx>
#include <XCAFApp_Application.hxx>
#include <XCAFDoc_ColorTool.hxx>
#include <XCAFDoc_DocumentTool.hxx>
#include <XCAFDoc_ShapeTool.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <map>
#include <numbers>
#include <set>
#include <sstream>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

constexpr double kBoxVolume = 60.0 * 40.0 * 10.0;
const double kRodVolume = std::numbers::pi * 10.0 * 10.0 * 20.0;

// A box 60 x 40 x 10 (b1) and a cylinder of radius 10 and height 20 around (100, 0) (b2), plus a sketch f5 that no step uses: a rectangle 30 x 20, a
// circle and an arc around (50, 10), an ellipse around (0, -30), a cubic spline, a construction line and a point no curve uses. Its own ids (the number
// of an id is unique in the whole document).
Json sketchForDxf() {
    Json s{{"points", Json::array({point("xp1", 0, 0), point("xp2", 30, 0), point("xp3", 30, 20), point("xp4", 0, 20), point("xpc", 50, 10), point("xpa1", 60, 10),
                                   point("xpa2", 50, 20), point("xpe", 0, -30), point("xpem", 20, -30), point("xpen", 0, -20), point("xps1", 40, -40),
                                   point("xps2", 50, -30), point("xps3", 60, -50), point("xps4", 70, -40), point("xpk1", -10, 0), point("xpk2", -10, 30),
                                   point("xpfree", 80, 80)})},
           {"lines", Json::array({line("xl1", "xp1", "xp2"), line("xl2", "xp2", "xp3"), line("xl3", "xp3", "xp4"), line("xl4", "xp4", "xp1")})},
           {"circles", Json::array({{{"id", "xc9"}, {"center", "xpc"}, {"radius", 4.0}, {"construction", false}}})},
           {"constraints", Json::array()}};
    Json construction = line("xlk", "xpk1", "xpk2");
    construction["construction"] = true;
    s["lines"].push_back(construction);
    s["arcs"] = Json::array({{{"id", "xr1"}, {"center", "xpc"}, {"start", "xpa1"}, {"end", "xpa2"}, {"construction", false}}});
    s["ellipses"] = Json::array({{{"id", "xe1"}, {"center", "xpe"}, {"majorEnd", "xpem"}, {"minorEnd", "xpen"}, {"construction", false}}});
    s["splines"] = Json::array({{{"id", "xn1"},
                                 {"degree", 3},
                                 {"poles", Json::array({"xps1", "xps2", "xps3", "xps4"})},
                                 {"knots", Json::array({0.0, 40.0})},
                                 {"mults", Json::array({4, 4})},
                                 {"construction", false}}});
    return s;
}

Json model() {
    return boxDocument(Json::array({sketchStep("f3", disc("1", 100, 0, 10)), profileExtrude("f4", "f3", "c1", 20, "newBody", "b2"), sketchStep("f5", sketchForDxf())}),
                       Json::array({body("b2", "f4")}));
}

Json exportBody(const std::string& id, const std::string& name, const char* color = nullptr, const char* component = nullptr) {
    Json b{{"body", id}, {"name", name}};
    if (color) b["color"] = color;
    if (component) b["component"] = component;
    return b;
}

Json both() { return Json::array({exportBody("b1", "Gehäuse", "#ff0000", "Teil"), exportBody("b2", "Welle", "#00ff00", "Teil")}); }

struct Exported {
    Reply reply;
    std::vector<std::uint8_t> file;
    std::string text() const { return std::string(file.begin(), file.end()); }
};

Exported run(InspectClient& c, Json msg) {
    Exported e{c.call(std::move(msg)), {}};
    REQUIRE_MESSAGE(e.reply.header["type"] == "exportResult", e.reply.header.dump());
    const auto offset = e.reply.header["file"]["offset"].get<std::size_t>();
    const auto length = e.reply.header["file"]["byteLength"].get<std::size_t>();
    REQUIRE(offset + length <= e.reply.payload.size());
    e.file.assign(e.reply.payload.begin() + static_cast<std::ptrdiff_t>(offset), e.reply.payload.begin() + static_cast<std::ptrdiff_t>(offset + length));
    REQUIRE_FALSE(e.file.empty());
    return e;
}

Exported exportAs(InspectClient& c, const std::string& format, const Json& bodies = both(), const char* quality = nullptr) {
    Json msg{{"type", "export.bodies"}, {"format", format}, {"bodies", bodies}, {"title", "Testteil"}};
    if (quality) msg["quality"] = quality;
    return run(c, msg);
}

InspectClient& synced(InspectClient& c) {
    const Reply r = c.sync(model());
    REQUIRE_MESSAGE(r.header["outcome"] == "ok", r.header.dump());
    return c;
}

std::filesystem::path tempFile(const std::string& name, const std::vector<std::uint8_t>& bytes) {
    const auto path = std::filesystem::temp_directory_path() / ("halfcube-export-test-" + std::to_string(std::rand()) + "-" + name);
    std::ofstream out(path, std::ios::binary);
    out.write(reinterpret_cast<const char*>(bytes.data()), static_cast<std::streamsize>(bytes.size()));
    return path;
}

// No login name of this computer in an exported file (OCCT's IGES writer would put it into the author field).
void checkNoUserName(const std::string& text) {
    for (const char* var : {"USERNAME", "USER"}) {
        const char* user = std::getenv(var);
        if (user && std::string(user).size() >= 3) CHECK_MESSAGE(text.find(user) == std::string::npos, "the file names the login name " << user);
    }
}

double volumeOf(const TopoDS_Shape& s) {
    GProp_GProps props;
    BRepGProp::VolumeProperties(s, props);
    return std::abs(props.Mass());
}

struct Box3 {
    double lo[3]{1e300, 1e300, 1e300}, hi[3]{-1e300, -1e300, -1e300};
    void add(double x, double y, double z) {
        const double p[3]{x, y, z};
        for (int k = 0; k < 3; ++k) {
            lo[k] = std::min(lo[k], p[k]);
            hi[k] = std::max(hi[k], p[k]);
        }
    }
};

// The model's two bodies together: x 0..110, y -10..40, z 0..20 (within the chord deviation of the cylinder).
void checkModelBox(const Box3& b) {
    CHECK(b.lo[0] == doctest::Approx(0.0).epsilon(1e-6));
    CHECK(b.hi[0] == doctest::Approx(110.0).epsilon(1e-6));
    CHECK(b.lo[1] == doctest::Approx(-10.0).epsilon(1e-6));
    CHECK(b.hi[1] == doctest::Approx(40.0).epsilon(1e-6));
    CHECK(b.lo[2] == doctest::Approx(0.0).epsilon(1e-6));
    CHECK(b.hi[2] == doctest::Approx(20.0).epsilon(1e-6));
}

Box3 boxOf(const occ::handle<Poly_Triangulation>& tri) {
    Box3 b;
    for (int i = 1; i <= tri->NbNodes(); ++i) {
        const gp_Pnt p = tri->Node(i);
        b.add(p.X(), p.Y(), p.Z());
    }
    return b;
}

// Every edge of the triangles is used by exactly two of them, once in each direction.
bool closedMesh(const std::vector<std::array<std::uint32_t, 3>>& triangles) {
    std::map<std::pair<std::uint32_t, std::uint32_t>, int> edges;
    for (const auto& t : triangles)
        for (int k = 0; k < 3; ++k) ++edges[{t[static_cast<std::size_t>(k)], t[static_cast<std::size_t>((k + 1) % 3)]}];
    for (const auto& [e, n] : edges)
        if (n != 1 || edges.count({e.second, e.first}) == 0 || edges.at({e.second, e.first}) != 1) return false;
    return true;
}

std::string nameOf(const TDF_Label& label) {
    occ::handle<TDataStd_Name> name;
    if (!label.FindAttribute(TDataStd_Name::GetID(), name)) return {};
    return TCollection_AsciiString(name->Get(), '?').ToCString();
}

std::string utf8NameOf(const TDF_Label& label) {
    occ::handle<TDataStd_Name> name;
    if (!label.FindAttribute(TDataStd_Name::GetID(), name)) return {};
    const TCollection_ExtendedString& s = name->Get();
    std::string out(static_cast<std::size_t>(s.LengthOfCString()) + 1, '\0');
    char* p = out.data();
    s.ToUTF8CString(p);
    out.resize(std::strlen(out.c_str()));
    return out;
}

} // namespace

TEST_CASE("export STEP: AP242 with the volumes, names and colours of the bodies and the component as an assembly") {
    InspectClient c;
    const Exported e = exportAs(synced(c), "step");
    CHECK(e.reply.header["format"] == "step");
    CHECK(e.reply.header["bodies"].size() == 2);
    CHECK(e.reply.header["skipped"].empty());
    const std::string text = e.text();
    CHECK(text.rfind("ISO-10303-21;", 0) == 0);
    CHECK(text.find("AP242") != std::string::npos);
    CHECK(text.find("'HalfCube'") != std::string::npos);
    CHECK(text.find("'Testteil'") != std::string::npos);
    checkNoUserName(text);

    occ::handle<TDocStd_Document> doc;
    XCAFApp_Application::GetApplication()->NewDocument("MDTV-XCAF", doc);
    STEPCAFControl_Reader reader;
    reader.SetColorMode(true);
    reader.SetNameMode(true);
    std::istringstream in(text);
    REQUIRE(reader.ReadStream("export.step", in) == IFSelect_RetDone);
    REQUIRE(reader.Transfer(doc));
    const occ::handle<XCAFDoc_ShapeTool> shapes = XCAFDoc_DocumentTool::ShapeTool(doc->Main());
    const occ::handle<XCAFDoc_ColorTool> colors = XCAFDoc_DocumentTool::ColorTool(doc->Main());
    NCollection_Sequence<TDF_Label> free;
    shapes->GetFreeShapes(free);
    REQUIRE(free.Length() == 1);
    CHECK(shapes->IsAssembly(free.Value(1)));
    CHECK(nameOf(free.Value(1)) == "Teil");
    NCollection_Sequence<TDF_Label> parts;
    shapes->GetComponents(free.Value(1), parts);
    REQUIRE(parts.Length() == 2);
    std::map<std::string, std::pair<double, Quantity_Color>> found;
    for (int i = 1; i <= parts.Length(); ++i) {
        TDF_Label part;
        REQUIRE(XCAFDoc_ShapeTool::GetReferredShape(parts.Value(i), part));
        Quantity_Color color;
        const bool colored = colors->GetColor(part, XCAFDoc_ColorSurf, color) || colors->GetColor(part, XCAFDoc_ColorGen, color) ||
                             colors->GetColor(XCAFDoc_ShapeTool::GetShape(part), XCAFDoc_ColorSurf, color);
        CHECK(colored);
        found[utf8NameOf(part)] = {volumeOf(XCAFDoc_ShapeTool::GetShape(part)), color};
    }
    REQUIRE(found.count("Gehäuse") == 1);
    REQUIRE(found.count("Welle") == 1);
    CHECK(found["Gehäuse"].first == doctest::Approx(kBoxVolume).epsilon(1e-6));
    CHECK(found["Welle"].first == doctest::Approx(kRodVolume).epsilon(1e-6));
    double r = 0, g = 0, b = 0;
    found["Gehäuse"].second.Values(r, g, b, Quantity_TOC_sRGB);
    CHECK(r == doctest::Approx(1.0).epsilon(0.01));
    CHECK(g == doctest::Approx(0.0).epsilon(0.01));
    found["Welle"].second.Values(r, g, b, Quantity_TOC_sRGB);
    CHECK(g == doctest::Approx(1.0).epsilon(0.01));
    CHECK(b == doctest::Approx(0.0).epsilon(0.01));
    XCAFApp_Application::GetApplication()->Close(doc);
}

TEST_CASE("export STEP: bodies without a component are parts at the top, a body without colour has none") {
    InspectClient c;
    const Exported e = exportAs(synced(c), "step", Json::array({exportBody("b1", ""), exportBody("b2", "Welle", "#0000ff")}));
    occ::handle<TDocStd_Document> doc;
    XCAFApp_Application::GetApplication()->NewDocument("MDTV-XCAF", doc);
    STEPCAFControl_Reader reader;
    std::istringstream in(e.text());
    REQUIRE(reader.ReadStream("export.step", in) == IFSelect_RetDone);
    REQUIRE(reader.Transfer(doc));
    const occ::handle<XCAFDoc_ShapeTool> shapes = XCAFDoc_DocumentTool::ShapeTool(doc->Main());
    const occ::handle<XCAFDoc_ColorTool> colors = XCAFDoc_DocumentTool::ColorTool(doc->Main());
    NCollection_Sequence<TDF_Label> free;
    shapes->GetFreeShapes(free);
    REQUIRE(free.Length() == 2);
    std::set<std::string> names;
    for (int i = 1; i <= free.Length(); ++i) {
        CHECK_FALSE(shapes->IsAssembly(free.Value(i)));
        names.insert(nameOf(free.Value(i)));
        Quantity_Color color;
        const bool colored = colors->GetColor(free.Value(i), XCAFDoc_ColorSurf, color);
        CHECK(colored == (nameOf(free.Value(i)) == "Welle"));
    }
    // An empty name is written as the body id.
    CHECK(names == std::set<std::string>{"b1", "Welle"});
    XCAFApp_Application::GetApplication()->Close(doc);
}

TEST_CASE("export IGES: the faces close to the volumes of both bodies, colours and no login name in the global section") {
    InspectClient c;
    const Exported e = exportAs(synced(c), "iges");
    const std::string text = e.text();
    checkNoUserName(text);
    CHECK(text.find("HalfCube") != std::string::npos);
    const auto path = tempFile("export.igs", e.file);
    occ::handle<TDocStd_Document> doc;
    XCAFApp_Application::GetApplication()->NewDocument("MDTV-XCAF", doc);
    IGESCAFControl_Reader reader;
    reader.SetColorMode(true);
    reader.SetNameMode(true);
    REQUIRE(reader.ReadFile(path.string().c_str()) == IFSelect_RetDone);
    REQUIRE(reader.Transfer(doc));
    std::filesystem::remove(path);
    const occ::handle<XCAFDoc_ShapeTool> shapes = XCAFDoc_DocumentTool::ShapeTool(doc->Main());
    const occ::handle<XCAFDoc_ColorTool> colors = XCAFDoc_DocumentTool::ColorTool(doc->Main());
    NCollection_Sequence<TDF_Label> free;
    shapes->GetFreeShapes(free);
    REQUIRE(free.Length() >= 1);
    // IGES 5.3 trimmed faces: sewn into shells, each shell made a solid, the volumes add up to those of the two bodies.
    BRepBuilderAPI_Sewing sewing(1e-4);
    for (int i = 1; i <= free.Length(); ++i) sewing.Add(XCAFDoc_ShapeTool::GetShape(free.Value(i)));
    sewing.Perform();
    std::vector<double> volumes;
    for (TopExp_Explorer ex(sewing.SewedShape(), TopAbs_SHELL); ex.More(); ex.Next()) {
        BRepBuilderAPI_MakeSolid solid(TopoDS::Shell(ex.Current()));
        ShapeFix_Solid fix(solid.Solid());
        fix.Perform();
        volumes.push_back(volumeOf(fix.Solid()));
    }
    std::sort(volumes.begin(), volumes.end());
    REQUIRE(volumes.size() == 2);
    CHECK(volumes[0] == doctest::Approx(kRodVolume).epsilon(1e-5));
    CHECK(volumes[1] == doctest::Approx(kBoxVolume).epsilon(1e-5));
    NCollection_Sequence<TDF_Label> colorLabels;
    colors->GetColors(colorLabels);
    std::set<std::string> rgb;
    for (int i = 1; i <= colorLabels.Length(); ++i) {
        Quantity_Color q;
        colors->GetColor(colorLabels.Value(i), q);
        double r = 0, g = 0, b = 0;
        q.Values(r, g, b, Quantity_TOC_sRGB);
        rgb.insert(std::to_string(std::lround(r * 255)) + "," + std::to_string(std::lround(g * 255)) + "," + std::to_string(std::lround(b * 255)));
    }
    CHECK(rgb.count("255,0,0") == 1);
    CHECK(rgb.count("0,255,0") == 1);
    XCAFApp_Application::GetApplication()->Close(doc);
}

TEST_CASE("export IGES: every file of a run has the full global section in millimetres, not only the first one") {
    InspectClient c;
    synced(c);
    for (int run = 0; run < 3; ++run) {
        const std::string text = exportAs(c, "iges", Json::array({exportBody("b1", "Block")})).text();
        CAPTURE(run);
        // The global section: millimetres (unit flag 2, unit name MM), the program as sender, the date of today, IGES 5.3 (11).
        const std::size_t g = text.find("G0000001");
        REQUIRE(g != std::string::npos);
        const std::string global = text.substr(g - 72, 80 * 3);
        CHECK(global.find(",2,2HMM,") != std::string::npos);
        CHECK(global.find("8HHalfCube") != std::string::npos);
        CHECK(text.find("INF") == std::string::npos);
        CHECK(text.find("NAN") == std::string::npos);
        checkNoUserName(text);
    }
}

TEST_CASE("export STL: binary, the triangle count of the answer, the bounding box, closed, finer with the quality") {
    InspectClient c;
    synced(c);
    const Exported e = exportAs(c, "stl");
    const auto triangles = e.reply.header["triangleCount"].get<std::int64_t>();
    CHECK(e.file.size() == static_cast<std::size_t>(84 + 50 * triangles));
    CHECK(e.text().rfind("solid", 0) != 0);
    std::istringstream in(e.text());
    const occ::handle<Poly_Triangulation> tri = RWStl::ReadBinaryStream(in);
    REQUIRE_FALSE(tri.IsNull());
    CHECK(tri->NbTriangles() == triangles);
    checkModelBox(boxOf(tri));
    const mesh::TriangleMesh read = mesh::readMesh("stl", e.file, mesh::ReadLimits::standard(), {});
    CHECK(read.triangles.size() == static_cast<std::size_t>(triangles));
    CHECK(read.closed);

    const Json rod = Json::array({exportBody("b2", "Welle")});
    const auto coarse = exportAs(c, "stl", rod, "coarse").reply.header["triangleCount"].get<std::int64_t>();
    const auto normal = exportAs(c, "stl", rod, "normal").reply.header["triangleCount"].get<std::int64_t>();
    const auto fine = exportAs(c, "stl", rod, "fine").reply.header["triangleCount"].get<std::int64_t>();
    CHECK(coarse < normal);
    CHECK(normal < fine);
}

TEST_CASE("export 3MF: one object per body with its name and colour, millimetres, closed meshes, the triangle count") {
    InspectClient c;
    const Exported e = exportAs(synced(c), "3mf");
    const file::ZipReader zip(e.file);
    REQUIRE(zip.find("[Content_Types].xml") != nullptr);
    REQUIRE(zip.find("_rels/.rels") != nullptr);
    const file::ZipEntry* entry = zip.find("3D/3dmodel.model");
    REQUIRE(entry != nullptr);
    const std::vector<std::uint8_t> bytes = zip.extract(*entry);
    const std::string model(bytes.begin(), bytes.end());
    CHECK(model.find("unit=\"millimeter\"") != std::string::npos);
    CHECK(model.find("<metadata name=\"Title\">Testteil</metadata>") != std::string::npos);
    CHECK(model.find("name=\"Gehäuse\"") != std::string::npos);
    CHECK(model.find("name=\"Welle\"") != std::string::npos);
    CHECK(model.find("displaycolor=\"#FF0000\"") != std::string::npos);
    CHECK(model.find("displaycolor=\"#00FF00\"") != std::string::npos);
    CHECK(model.find("<item objectid=\"2\"/>") != std::string::npos);
    CHECK(model.find("<item objectid=\"3\"/>") != std::string::npos);

    // A plain walk over the markup: the vertices and triangles of each object.
    std::vector<std::vector<std::array<double, 3>>> points;
    std::vector<std::vector<std::array<std::uint32_t, 3>>> triangles;
    const auto attr = [&](std::size_t at, const char* name) {
        const std::string key = std::string(" ") + name + "=\"";
        const std::size_t p = model.find(key, at) + key.size();
        return std::stod(model.substr(p, model.find('"', p) - p));
    };
    std::size_t at = 0;
    while ((at = model.find('<', at)) != std::string::npos) {
        if (model.compare(at, 8, "<object ") == 0) {
            points.emplace_back();
            triangles.emplace_back();
        } else if (model.compare(at, 8, "<vertex ") == 0) {
            points.back().push_back({attr(at, "x"), attr(at, "y"), attr(at, "z")});
        } else if (model.compare(at, 10, "<triangle ") == 0) {
            triangles.back().push_back({static_cast<std::uint32_t>(attr(at, "v1")), static_cast<std::uint32_t>(attr(at, "v2")), static_cast<std::uint32_t>(attr(at, "v3"))});
        }
        ++at;
    }
    REQUIRE(points.size() == 2);
    std::size_t total = 0;
    Box3 box;
    for (std::size_t i = 0; i < points.size(); ++i) {
        total += triangles[i].size();
        CHECK(closedMesh(triangles[i]));
        for (const auto& t : triangles[i])
            for (const std::uint32_t v : t) REQUIRE(v < points[i].size());
        for (const auto& p : points[i]) box.add(p[0], p[1], p[2]);
    }
    CHECK(total == e.reply.header["triangleCount"].get<std::size_t>());
    checkModelBox(box);
}

TEST_CASE("export OBJ: one object per body, the triangle count and the bounding box read back") {
    InspectClient c;
    const Exported e = exportAs(synced(c), "obj");
    const std::string text = e.text();
    CHECK(text.find("o Gehäuse\n") != std::string::npos);
    CHECK(text.find("o Welle\n") != std::string::npos);
    CHECK(text.find("# Units: millimetres") != std::string::npos);
    const auto path = tempFile("export.obj", e.file);
    const occ::handle<Poly_Triangulation> tri = RWObj::ReadFile(path.string().c_str());
    std::filesystem::remove(path);
    REQUIRE_FALSE(tri.IsNull());
    CHECK(tri->NbTriangles() == e.reply.header["triangleCount"].get<int>());
    checkModelBox(boxOf(tri));
    const mesh::TriangleMesh read = mesh::readMesh("obj", e.file, mesh::ReadLimits::standard(), {});
    CHECK(read.triangles.size() == e.reply.header["triangleCount"].get<std::size_t>());
    CHECK(read.closed);
}

TEST_CASE("export DXF: R12 with the entities of the sketch, construction on its own layer, exact arcs, curves within 0.01 mm") {
    InspectClient c;
    synced(c);
    const Exported e = run(c, Json{{"type", "export.sketch"}, {"format", "dxf"}, {"sketch", "f5"}});
    const std::string text = e.text();
    std::vector<std::pair<int, std::string>> groups;
    {
        std::istringstream in(text);
        std::string code, value;
        while (std::getline(in, code) && std::getline(in, value)) {
            if (!code.empty() && code.back() == '\r') code.pop_back();
            if (!value.empty() && value.back() == '\r') value.pop_back();
            groups.emplace_back(std::stoi(code), value);
        }
    }
    REQUIRE(groups.size() > 10);
    CHECK(groups.front() == std::pair<int, std::string>{0, "SECTION"});
    CHECK(groups.back() == std::pair<int, std::string>{0, "EOF"});
    CHECK(text.find("AC1009") != std::string::npos);
    // The entities after "2 ENTITIES": rectangle 4 lines, the construction line, the circle, the arc, ellipse and spline as polylines, the
    // free point; the points of the curves are no POINT entities.
    std::map<std::string, int> kinds;
    std::map<std::string, int> layers;
    bool inEntities = false;
    std::string current;
    std::vector<std::pair<double, double>> ellipse;
    std::vector<double> arcValues;
    int polyline = 0;
    for (std::size_t i = 0; i < groups.size(); ++i) {
        const auto& [code, value] = groups[i];
        if (code == 2 && value == "ENTITIES") inEntities = true;
        if (!inEntities) continue;
        if (code == 0) {
            current = value;
            if (value == "LINE" || value == "CIRCLE" || value == "ARC" || value == "POINT" || value == "POLYLINE") ++kinds[value];
            if (value == "POLYLINE") ++polyline;
        }
        if (code == 8 && (current == "LINE" || current == "CIRCLE" || current == "ARC" || current == "POINT" || current == "POLYLINE")) ++layers[value];
        if (current == "ARC" && (code == 10 || code == 20 || code == 40 || code == 50 || code == 51)) arcValues.push_back(std::stod(value));
        // The first polyline is the ellipse (curves are written kind by kind: lines, circles, arcs, ellipses, splines).
        if (current == "VERTEX" && polyline == 1 && code == 10) ellipse.emplace_back(std::stod(value), 0.0);
        if (current == "VERTEX" && polyline == 1 && code == 20) ellipse.back().second = std::stod(value);
    }
    CHECK(kinds["LINE"] == 5);
    CHECK(kinds["CIRCLE"] == 1);
    CHECK(kinds["ARC"] == 1);
    CHECK(kinds["POLYLINE"] == 2);
    CHECK(kinds["POINT"] == 1);
    CHECK(e.reply.header["entityCount"] == 10);
    CHECK(layers["CONSTRUCTION"] == 1);
    CHECK(layers["0"] == 9);
    // The arc: centre (50, 10), radius 10, from 0 to 90 degrees.
    REQUIRE(arcValues.size() == 5);
    CHECK(arcValues[0] == doctest::Approx(50.0));
    CHECK(arcValues[1] == doctest::Approx(10.0));
    CHECK(arcValues[2] == doctest::Approx(10.0));
    CHECK(arcValues[3] == doctest::Approx(0.0));
    CHECK(arcValues[4] == doctest::Approx(90.0));
    // The ellipse around (0, -30) with the half axes 20 and 10: every vertex on it, and no chord further from it than 0.01 mm.
    REQUIRE(ellipse.size() > 16);
    double worst = 0.0;
    for (std::size_t i = 0; i < ellipse.size(); ++i) {
        const auto [x0, y0] = ellipse[i];
        const auto [x1, y1] = ellipse[(i + 1) % ellipse.size()];
        CHECK(std::hypot(x0 / 20.0, (y0 + 30.0) / 10.0) == doctest::Approx(1.0).epsilon(1e-6));
        // The middle of the chord against the ellipse along the ray from the centre.
        const double mx = (x0 + x1) / 2.0, my = (y0 + y1) / 2.0 + 30.0;
        const double scale = 1.0 / std::hypot(mx / 20.0, my / 10.0);
        worst = std::max(worst, std::hypot(mx * scale - mx, my * scale - my));
    }
    CHECK(worst <= 0.0105);
}

TEST_CASE("export: the tree of components: an assembly in an assembly in STEP, objects in 3MF, groups in OBJ, nothing in STL and IGES") {
    InspectClient c;
    synced(c);
    const Json components = Json::array({{{"id", "root"}, {"name", "Träger"}}, {{"id", "h1"}, {"name", "Fuß links"}, {"parent", "root"}}, {{"id", "h2"}, {"name", "Leer"}, {"parent", "h1"}}});
    Json bodies = both();
    bodies[0]["componentId"] = "root";
    bodies[1]["componentId"] = "h1";
    const auto with = [&](const std::string& format, const Json& tree) { return Json{{"type", "export.bodies"}, {"format", format}, {"bodies", bodies}, {"components", tree}}; };

    const Exported step = run(c, with("step", components));
    const Reply read = c.call(Json{{"type", "cad.read"}, {"file", {{"offset", 0}, {"byteLength", step.file.size()}}}}, step.file);
    REQUIRE_MESSAGE(read.header["type"] == "cadReadResult", read.header.dump());
    REQUIRE(read.header["components"].size() == 2);
    CHECK(read.header["components"][0]["name"] == "Träger");
    CHECK(read.header["components"][1]["name"] == "Fuß links");
    CHECK(read.header["components"][1]["parent"] == 0);
    CHECK(read.header["bodies"][0]["component"] == 0);
    CHECK(read.header["bodies"][1]["component"] == 1);

    const std::string obj = run(c, with("obj", components)).text();
    CHECK(obj.find("o Gehäuse\ng Träger\n") != std::string::npos);
    CHECK(obj.find("o Welle\ng Träger Fuß_links\n") != std::string::npos);
    for (const char* plain : {"stl", "iges"}) CHECK_NOTHROW(run(c, with(plain, components)));

    // A parent that does not stand before its child (so no circle either), an id twice, a body in a component that is not in the list.
    const auto refused = [&](const Json& tree) { return c.call(with("step", tree)).header["code"]; };
    CHECK(refused(Json::array({{{"id", "h1"}, {"name", "A"}, {"parent", "root"}}, {{"id", "root"}, {"name", "B"}}})) == "bad_message");
    CHECK(refused(Json::array({{{"id", "root"}, {"name", "A"}}, {{"id", "root"}, {"name", "B"}}, {{"id", "h1"}, {"name", "C"}}})) == "bad_message");
    CHECK(refused(Json::array({{{"id", "root"}, {"name", "A"}}})) == "bad_message");
    CHECK(refused(Json::array({{{"id", "root"}, {"name", "A\nB"}}, {{"id", "h1"}, {"name", "C"}}})) == "bad_message");
}

TEST_CASE("export: the checks of the request and the errors") {
    InspectClient c;
    synced(c);
    const auto code = [&](Json msg) {
        const Reply r = c.call(std::move(msg));
        return r.header["type"] == "error" ? r.header["code"].get<std::string>() : std::string("ok");
    };
    const auto bodies = [](Json list) { return Json{{"type", "export.bodies"}, {"format", "stl"}, {"bodies", std::move(list)}}; };
    CHECK(code(bodies(Json::array())) == "bad_message");
    CHECK(code(bodies(Json::array({exportBody("b1", "a"), exportBody("b1", "b")}))) == "bad_message");
    CHECK(code(bodies(Json::array({exportBody("b1", "a", "red")}))) == "bad_message");
    CHECK(code(bodies(Json::array({exportBody("b1", "a", "#12345")}))) == "bad_message");
    CHECK(code(bodies(Json::array({exportBody("b1", "line\nbreak")}))) == "bad_message");
    CHECK(code(bodies(Json::array({exportBody("b1", std::string(201, 'x'))}))) == "bad_message");
    CHECK(code(bodies(Json::array({exportBody("b1", "a", "#A0b0C0")}))) == "ok");
    CHECK(code(bodies(Json::array({exportBody("b9", "a")}))) == "unknown_body");
    CHECK(code(Json{{"type", "export.bodies"}, {"format", "stl"}, {"quality", "rough"}, {"bodies", Json::array({exportBody("b1", "a")})}}) == "bad_message");
    CHECK(code(Json{{"type", "export.bodies"}, {"format", "dwg"}, {"bodies", Json::array({exportBody("b1", "a")})}}) == "bad_message");
    CHECK(code(Json{{"type", "export.sketch"}, {"format", "dxf"}, {"sketch", "f2"}}) == "unknown_sketch");
    CHECK(code(Json{{"type", "export.sketch"}, {"format", "dxf"}, {"sketch", "f99"}}) == "unknown_sketch");
    CHECK(code(Json{{"type", "export.sketch"}, {"format", "dxf"}, {"sketch", "f1"}}) == "ok");

    try {
        exporting::checkExportSize(std::uint64_t{protocol::kMaxExportBytes} + 1, "STL");
        FAIL("no limit");
    } catch (const EngineError& error) {
        CHECK(error.code() == protocol::err::kLimitExceeded);
        REQUIRE(error.limit().has_value());
        CHECK(error.limit()->what == "exportBytes");
    }
    CHECK_NOTHROW(exporting::checkExportSize(protocol::kMaxExportBytes, "STL"));
}

TEST_CASE("export: mesh bodies go into the mesh formats with their own triangles and are left out of STEP and IGES") {
    using namespace hc::testing::meshfiles;
    InspectClient c;
    const Bytes stl = binaryStl(boxTriangles(20, 10, 5));
    const Reply loaded = c.call(Json{{"type", "mesh.load"}, {"format", "stl"}, {"file", {{"offset", 0}, {"byteLength", stl.size()}}}}, stl);
    REQUIRE_MESSAGE(loaded.header["type"] == "meshLoadResult", loaded.header.dump());
    const Json step{{"id", "f3"}, {"type", "meshImport"}, {"name", "f3"}, {"component", "root"}, {"checksum", loaded.header["checksum"]}, {"format", "stl"},
                    {"unit", "mm"}, {"placement", {{"x", mm(200)}, {"y", mm(0)}, {"z", mm(0)}}}, {"body", "b3"}};
    const Reply r = c.sync(boxDocument(Json::array({step}), Json::array({body("b3", "f3")})));
    REQUIRE_MESSAGE(r.header["outcome"] == "ok", r.header.dump());

    const Exported stlFile = exportAs(c, "stl", Json::array({exportBody("b3", "Netz")}));
    CHECK(stlFile.reply.header["triangleCount"] == 12);
    const Exported step2 = exportAs(c, "step", Json::array({exportBody("b1", "Block"), exportBody("b3", "Netz")}));
    CHECK(step2.reply.header["skipped"] == Json::array({"b3"}));
    CHECK(step2.reply.header["bodies"].size() == 1);
    const Reply onlyMesh = c.call(Json{{"type", "export.bodies"}, {"format", "iges"}, {"bodies", Json::array({exportBody("b3", "Netz")})}});
    CHECK(onlyMesh.header["code"] == "unsuitable_body");
}

TEST_CASE("export: the mesh of the export is cut on a copy, the display triangulation of the body stays") {
    model::BodyShape body;
    body.shape = BRepPrimAPI_MakeBox(10.0, 20.0, 30.0).Shape();
    BRepMesh_IncrementalMesh display(body.shape, 1.0, false, 0.5);
    std::vector<const Poly_Triangulation*> before;
    for (TopExp_Explorer ex(body.shape, TopAbs_FACE); ex.More(); ex.Next()) {
        TopLoc_Location loc;
        before.push_back(BRep_Tool::Triangulation(TopoDS::Face(ex.Current()), loc).get());
    }
    const exporting::ExportMesh m = exporting::meshOfSolid(body, exporting::exportQuality("fine"), {}, "test");
    CHECK(m.triangles.size() == 12);
    CHECK(m.points.size() == 8);
    CHECK(closedMesh(m.triangles));
    std::size_t i = 0;
    for (TopExp_Explorer ex(body.shape, TopAbs_FACE); ex.More(); ex.Next(), ++i) {
        TopLoc_Location loc;
        CHECK(BRep_Tool::Triangulation(TopoDS::Face(ex.Current()), loc).get() == before[i]);
    }
}

TEST_CASE("export: the mesh writers on plain data (names in markup, empty title, numbers without exponent)") {
    exporting::ExportMesh m;
    m.name = "A<&>\"'";
    m.points = {{0, 0, 0}, {1e-9, 0, 0}, {123456.5, 0.25, -0.0}};
    m.triangles = {{0, 1, 2}};
    const auto model = [&] {
        const std::vector<std::uint8_t> zip = exporting::write3mf({m}, std::nullopt, {});
        const file::ZipReader reader(zip);
        const auto bytes = reader.extract(*reader.find("3D/3dmodel.model"));
        return std::string(bytes.begin(), bytes.end());
    }();
    CHECK(model.find("name=\"A&lt;&amp;&gt;&quot;&apos;\"") != std::string::npos);
    CHECK(model.find("Title") == std::string::npos);
    CHECK(model.find("basematerials") == std::string::npos);
    CHECK(model.find("<vertex x=\"0\" y=\"0\" z=\"0\"/>") != std::string::npos);
    CHECK(model.find("<vertex x=\"123456.5\" y=\"0.25\" z=\"0\"/>") != std::string::npos);
    const std::vector<std::uint8_t> obj = exporting::writeObj({m}, std::nullopt, {});
    const std::string text(obj.begin(), obj.end());
    CHECK(text.find("v 123456.5 0.25 0\n") != std::string::npos);
    CHECK(text.find("f 1 2 3\n") != std::string::npos);
    CHECK(exporting::parseColor("#0aF0c3") == std::array<std::uint8_t, 3>{0x0a, 0xf0, 0xc3});
    CHECK_FALSE(exporting::parseColor("0aF0c3").has_value());
    CHECK_FALSE(exporting::parseColor("#0aF0cg").has_value());
}


// ------------------------------------------------------------------------------------------------ names, components, units, memory

TEST_CASE("export STEP: apostrophes and backslashes in names are written escaped and read back as typed") {
    InspectClient c;
    const std::string part = "Teil 'A' \\ B";
    const std::string shaft = "Welle\\";
    const std::string group = "Gruppe's \\Test";
    const Exported e = exportAs(synced(c), "step", Json::array({exportBody("b1", part, nullptr, group.c_str()), exportBody("b2", shaft, nullptr, group.c_str())}));
    const std::string text = e.text();
    // The quote is doubled and the backslash is doubled; no single quote or backslash is left to end the text early.
    CHECK(text.find("'Teil ''A'' \\\\ B'") != std::string::npos);
    CHECK(text.find("'Welle\\\\'") != std::string::npos);
    CHECK(text.find("'Gruppe''s \\\\Test'") != std::string::npos);

    occ::handle<TDocStd_Document> doc;
    XCAFApp_Application::GetApplication()->NewDocument("MDTV-XCAF", doc);
    STEPCAFControl_Reader reader;
    reader.SetNameMode(true);
    std::istringstream in(text);
    REQUIRE(reader.ReadStream("export.step", in) == IFSelect_RetDone);
    REQUIRE(reader.Transfer(doc));
    const occ::handle<XCAFDoc_ShapeTool> shapes = XCAFDoc_DocumentTool::ShapeTool(doc->Main());
    NCollection_Sequence<TDF_Label> free;
    shapes->GetFreeShapes(free);
    REQUIRE(free.Length() == 1);
    CHECK(utf8NameOf(free.Value(1)) == group);
    NCollection_Sequence<TDF_Label> parts;
    shapes->GetComponents(free.Value(1), parts);
    REQUIRE(parts.Length() == 2);
    std::set<std::string> names;
    for (int i = 1; i <= parts.Length(); ++i) {
        TDF_Label label;
        REQUIRE(XCAFDoc_ShapeTool::GetReferredShape(parts.Value(i), label));
        names.insert(utf8NameOf(label));
    }
    CHECK(names == std::set<std::string>{part, shaft});
    XCAFApp_Application::GetApplication()->Close(doc);
}

TEST_CASE("export STEP: two components of one name stay two assemblies when their ids differ, and one assembly when no id is sent") {
    InspectClient c;
    synced(c);
    const auto assemblies = [&](Json bodies) {
        const Exported e = exportAs(c, "step", std::move(bodies));
        occ::handle<TDocStd_Document> doc;
        XCAFApp_Application::GetApplication()->NewDocument("MDTV-XCAF", doc);
        STEPCAFControl_Reader reader;
        reader.SetNameMode(true);
        std::istringstream in(e.text());
        REQUIRE(reader.ReadStream("export.step", in) == IFSelect_RetDone);
        REQUIRE(reader.Transfer(doc));
        const occ::handle<XCAFDoc_ShapeTool> shapes = XCAFDoc_DocumentTool::ShapeTool(doc->Main());
        NCollection_Sequence<TDF_Label> free;
        shapes->GetFreeShapes(free);
        std::vector<std::pair<std::string, int>> out;  // name and number of parts of each free assembly
        for (int i = 1; i <= free.Length(); ++i) {
            NCollection_Sequence<TDF_Label> parts;
            if (shapes->IsAssembly(free.Value(i))) shapes->GetComponents(free.Value(i), parts);
            out.emplace_back(utf8NameOf(free.Value(i)), parts.Length());
        }
        XCAFApp_Application::GetApplication()->Close(doc);
        std::sort(out.begin(), out.end());
        return out;
    };
    const auto withId = [](const char* body, const char* id) {
        Json b = exportBody(body, body, nullptr, "Gruppe");
        b["componentId"] = id;
        return b;
    };
    // Two components both called "Gruppe": one body each, ids c1 and c2.
    CHECK(assemblies(Json::array({withId("b1", "c1"), withId("b2", "c2")})) == std::vector<std::pair<std::string, int>>{{"Gruppe", 1}, {"Gruppe", 1}});
    // The same id: one assembly with both.
    CHECK(assemblies(Json::array({withId("b1", "c1"), withId("b2", "c1")})) == std::vector<std::pair<std::string, int>>{{"Gruppe", 2}});
    // A client that sends no id gets the grouping by name, as before.
    CHECK(assemblies(Json::array({exportBody("b1", "b1", nullptr, "Gruppe"), exportBody("b2", "b2", nullptr, "Gruppe")})) == std::vector<std::pair<std::string, int>>{{"Gruppe", 2}});
    // An id that reads like a name does not join the group of that name.
    Json odd = exportBody("b2", "b2", nullptr, "Gruppe");
    CHECK(assemblies(Json::array({exportBody("b1", "b1", nullptr, "Gruppe"), [&] {
                                      odd["componentId"] = "Gruppe";
                                      return odd;
                                  }()})) == std::vector<std::pair<std::string, int>>{{"Gruppe", 1}, {"Gruppe", 1}});
}

TEST_CASE("export IGES: a name outside ASCII is not UTF-8: a letter up to U+00FF is one Latin-1 byte, any other character a question mark or underscore") {
    InspectClient c;
    // "Gehäuse" has U+00E4 (one byte 0xE4 in the file, which is no valid UTF-8 and shows as a replacement character in a UTF-8 reader); "Ω-Welle" has
    // U+03A9, which does not fit a byte at all.
    const Exported e = exportAs(synced(c), "iges", Json::array({exportBody("b1", "Geh\xC3\xA4use"), exportBody("b2", "\xCE\xA9-Welle")}));
    const std::string text = e.text();
    CHECK(text.find("Geh\xE4use") != std::string::npos);
    CHECK(text.find("Geh\xC3\xA4use") == std::string::npos);
    CHECK(text.find("\xCE\xA9") == std::string::npos);
    CHECK((text.find("?-Welle") != std::string::npos || text.find("_-Welle") != std::string::npos));
}

TEST_CASE("export DXF: R12 has no unit variable, so the header holds none; the drawing is in millimetres") {
    InspectClient c;
    synced(c);
    const Exported e = run(c, Json{{"type", "export.sketch"}, {"format", "dxf"}, {"sketch", "f5"}});
    const std::string text = e.text();
    CHECK(text.find("$INSUNITS") == std::string::npos);
    // What the header does hold: the version and the extent.
    std::vector<std::string> variables;
    for (std::size_t at = text.find("9\r\n$"); at != std::string::npos; at = text.find("9\r\n$", at + 1)) variables.push_back(text.substr(at + 3, text.find("\r\n", at + 3) - (at + 3)));
    CHECK(variables == std::vector<std::string>{"$ACADVER", "$EXTMIN", "$EXTMAX"});
}

TEST_CASE("export: the size of a mesh file is bounded from the counts after every body, for every mesh format") {
    using exporting::checkMeshBudget;
    using exporting::leastMeshFileBytes;
    // STL follows from the count exactly: the header, the count and 50 bytes a triangle.
    CHECK(leastMeshFileBytes("stl", 0, 12) == 80 + 4 + 50 * 12);
    // The text formats at least the shortest line each point and triangle can have; 3MF is deflated, so a quarter of its text.
    CHECK(leastMeshFileBytes("obj", 8, 12) == 8 * 8 + 12 * 8);
    CHECK(leastMeshFileBytes("3mf", 8, 12) == (33 * 8 + 38 * 12) / 4);
    const std::uint64_t limit = protocol::kMaxExportBytes;
    // A count at the very limit is allowed; one triangle more (STL) or enough points and triangles more (OBJ, 3MF) is limit_exceeded exportBytes.
    CHECK_NOTHROW(checkMeshBudget("stl", 0, (limit - 84) / 50));
    CHECK_NOTHROW(checkMeshBudget("obj", limit / 16, limit / 16));
    CHECK_NOTHROW(checkMeshBudget("3mf", 0, limit * 4 / 38));
    for (const char* format : {"stl", "obj", "3mf"}) {
        try {
            checkMeshBudget(format, limit, limit);
            FAIL(format << ": no limit");
        } catch (const EngineError& error) {
            CHECK(error.code() == protocol::err::kLimitExceeded);
            REQUIRE(error.limit().has_value());
            CHECK(error.limit()->what == "exportBytes");
        }
    }
    CHECK_THROWS_AS(checkMeshBudget("stl", 0, (limit - 84) / 50 + 1), EngineError);
    CHECK_THROWS_AS(checkMeshBudget("obj", limit / 8 + 1, 0), EngineError);
    CHECK_THROWS_AS(checkMeshBudget("3mf", 0, limit * 4 / 38 + 1), EngineError);
}
