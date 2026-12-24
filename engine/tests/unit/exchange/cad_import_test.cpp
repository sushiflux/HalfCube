// The import of STEP and IGES: files written by the engine's own exporter are read back (volumes, names, colours, the nesting of the components),
// the unit of a file is converted to mm, the shape file keeps the bodies exactly, the commands cad.read and shape.load, the base step
// cadImport in model.sync (face names, shape_missing until the file is given), and the shape files inside a project file.
#include "exchange/cad_import.hpp"
#include "exchange/reference_count.hpp"
#include "export/export.hpp"
#include "file/checksum.hpp"
#include "file/project_file.hpp"
#include "file/zip_reader.hpp"
#include "inspect/inspect_fixture.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <GProp_GProps.hxx>
#include <STEPCAFControl_Writer.hxx>
#include <TCollection_ExtendedString.hxx>
#include <TDataStd_Name.hxx>
#include <TDocStd_Document.hxx>
#include <TopLoc_Location.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <NCollection_IndexedMap.hxx>
#include <XCAFApp_Application.hxx>
#include <XCAFDoc_DocumentTool.hxx>
#include <XCAFDoc_ShapeTool.hxx>
#include <gp_Ax2.hxx>
#include <gp_Trsf.hxx>

#include <doctest/doctest.h>

#include <chrono>
#include <cmath>
#include <fstream>
#include <iterator>
#include <numbers>
#include <set>
#include <sstream>
#include <string>
#include <vector>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <aclapi.h>
#include <sddl.h>
#endif

using namespace hc;
using namespace hc::testing;
using Bytes = std::vector<std::uint8_t>;

namespace {

const CancelCheck kNever = [] { return false; };

constexpr double kBoxVolume = 60.0 * 40.0 * 10.0;
const double kRodVolume = std::numbers::pi * 10.0 * 10.0 * 20.0;

double volumeOf(const TopoDS_Shape& s) {
    GProp_GProps props;
    BRepGProp::VolumeProperties(s, props);
    return std::abs(props.Mass());
}

int countOf(const TopoDS_Shape& s, TopAbs_ShapeEnum kind) {
    NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> all;
    TopExp::MapShapes(s, kind, all);
    return all.Extent();
}

struct Model {
    TopoDS_Shape box = BRepPrimAPI_MakeBox(60.0, 40.0, 10.0).Shape();
    TopoDS_Shape rod = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(100, 0, 0), gp::DZ()), 10.0, 20.0).Shape();

    std::vector<exporting::CadBody> bodies(bool withComponent) const {
        exporting::CadBody a;
        a.name = "Gehäuse";
        a.color = std::array<std::uint8_t, 3>{255, 0, 0};
        a.shape = &box;
        exporting::CadBody b;
        b.name = "Welle";
        b.color = std::array<std::uint8_t, 3>{0, 128, 255};
        b.shape = &rod;
        if (withComponent) {
            a.component = b.component = std::string("Baugruppe");
            a.componentId = b.componentId = std::string("c1");
        }
        return {a, b};
    }
};

Bytes bytesOf(const std::string& s) { return Bytes(s.begin(), s.end()); }
std::string textOf(const Bytes& b) { return std::string(b.begin(), b.end()); }

EngineError failure(const std::function<void()>& f) {
    try {
        f();
    } catch (const EngineError& e) {
        return e;
    }
    FAIL_CHECK("expected an EngineError");
    return EngineError("none", "none");
}

const protocol::ImportedBody* bodyNamed(const protocol::CadReadResult& r, const std::string& name) {
    for (const auto& b : r.bodies)
        if (b.name == name) return &b;
    return nullptr;
}

Json cadStep(const std::string& id, const std::string& checksum, const std::vector<std::string>& bodies) {
    return Json{{"id", id}, {"type", "cadImport"}, {"name", "Import"}, {"component", "root"}, {"checksum", checksum}, {"source", "step"}, {"bodies", bodies}};
}

Json cadDocument(const std::string& checksum) {
    return document(Json::array({cadStep("f1", checksum, {"b1", "b2"})}), Json::array({body("b1", "f1"), body("b2", "f1")}));
}

Json fileRef(std::size_t bytes) { return Json{{"offset", 0}, {"byteLength", bytes}}; }

// A STEP file as another program writes it: the assemblies and parts `fill` puts into an XCAF document, written without this program's header.
struct ForeignStep {
    occ::handle<XCAFApp_Application> app = XCAFApp_Application::GetApplication();
    occ::handle<TDocStd_Document> doc;
    occ::handle<XCAFDoc_ShapeTool> shapes;

    ForeignStep() {
        app->NewDocument("BinXCAF", doc);
        shapes = XCAFDoc_DocumentTool::ShapeTool(doc->Main());
    }
    ~ForeignStep() { app->Close(doc); }
    ForeignStep(const ForeignStep&) = delete;
    ForeignStep& operator=(const ForeignStep&) = delete;

    static void name(const TDF_Label& label, const std::string& text) { TDataStd_Name::Set(label, TCollection_ExtendedString(text.c_str(), true)); }
    TDF_Label part(const std::string& text, double size) {
        const TDF_Label l = shapes->AddShape(BRepPrimAPI_MakeBox(size, size, size).Shape(), false);
        name(l, text);
        return l;
    }
    TDF_Label assembly(const std::string& text) {
        const TDF_Label l = shapes->NewShape();
        name(l, text);
        return l;
    }
    void place(const TDF_Label& into, const TDF_Label& what, double x) {
        gp_Trsf t;
        t.SetTranslation(gp_Vec(x, 0, 0));
        shapes->AddComponent(into, what, TopLoc_Location(t));
    }
    Bytes write() {
        shapes->UpdateAssemblies();
        STEPCAFControl_Writer writer;
        REQUIRE(writer.Transfer(doc, STEPControl_AsIs));
        std::ostringstream out;
        REQUIRE(writer.WriteStream(out) == IFSelect_RetDone);
        return bytesOf(out.str());
    }
};

// "Name" or "Name+" (a further place), with the parts of the tree above it: "Maschine/Rahmen/Schraube+".
std::vector<std::string> pathsOf(const protocol::CadReadResult& r) {
    std::vector<std::string> out;
    if (!r.components) return out;
    for (const auto& c : *r.components) {
        REQUIRE((!c.parent || *c.parent < static_cast<std::int64_t>(out.size())));
        out.push_back((c.parent ? out[static_cast<std::size_t>(*c.parent)] + "/" : "") + c.name + (c.repeated ? "+" : ""));
    }
    return out;
}

// By body: the path of its component and its name.
std::vector<std::string> placesOf(const protocol::CadReadResult& r) {
    const std::vector<std::string> paths = pathsOf(r);
    std::vector<std::string> out;
    for (const auto& b : r.bodies) out.push_back((b.component ? paths.at(static_cast<std::size_t>(*b.component)) : std::string()) + " | " + b.name);
    return out;
}

} // namespace

TEST_CASE("cad import: the kind of a file is found by its content, never by a name") {
    const Model m;
    const Bytes step = exporting::writeStep(m.bodies(false), std::string("T"), kNever);
    const Bytes iges = exporting::writeIges(m.bodies(false), kNever);
    CHECK(exchange::detectKind(step) == exchange::FileKind::Step);
    CHECK(exchange::detectKind(iges) == exchange::FileKind::Iges);
    CHECK(exchange::detectKind(bytesOf("solid x\n facet normal 0 0 1\n")) == exchange::FileKind::Stl);
    CHECK(exchange::detectKind(bytesOf("# comment\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n")) == exchange::FileKind::Obj);
    CHECK(exchange::detectKind(bytesOf("hello world")) == exchange::FileKind::Unknown);
    CHECK(exchange::detectKind(Bytes{}) == exchange::FileKind::Unknown);
    // A comment before the first record of a STEP file.
    CHECK(exchange::detectKind(bytesOf("/* written by hand */\nISO-10303-21;\nHEADER;\n")) == exchange::FileKind::Step);
    // A binary STL: 80 bytes header, a count of 1, one triangle of 50 bytes.
    Bytes stl(84 + 50, 0);
    stl[80] = 1;
    CHECK(exchange::detectKind(stl) == exchange::FileKind::Stl);
    exporting::ExportMesh mesh;
    mesh.name = "Teil";
    mesh.points = {{0, 0, 0}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
    mesh.triangles = {{0, 2, 1}, {0, 1, 3}, {1, 2, 3}, {0, 3, 2}};
    CHECK(exchange::detectKind(exporting::write3mf({mesh}, std::nullopt, kNever)) == exchange::FileKind::ThreeMf);
}

TEST_CASE("cad import: STEP of the own exporter comes back with volumes, names and colours") {
    const Model m;
    const Bytes step = exporting::writeStep(m.bodies(false), std::string("Testteil"), kNever);
    const exchange::ImportedCad read = exchange::readCad(step, kNever);
    CHECK(read.facts.format == "step");
    REQUIRE(read.bodies.size() == 2);
    REQUIRE(read.facts.bodies.size() == 2);
    const auto* box = bodyNamed(read.facts, "Gehäuse");
    const auto* rod = bodyNamed(read.facts, "Welle");
    REQUIRE(box);
    REQUIRE(rod);
    CHECK(box->volume == doctest::Approx(kBoxVolume).epsilon(1e-6));
    CHECK(rod->volume == doctest::Approx(kRodVolume).epsilon(1e-6));
    CHECK(box->color == std::optional<std::string>("#ff0000"));
    CHECK(rod->color == std::optional<std::string>("#0080ff"));
    CHECK(box->faces == 6);
    CHECK(box->valid);
    CHECK(rod->valid);
    CHECK_FALSE(box->fromShell.has_value());
    CHECK_FALSE(box->sewn.has_value());
    CHECK(read.facts.skipped == 0);
    CHECK(read.facts.unitFromFile.has_value());
    CHECK(read.facts.schema.has_value());
    CHECK(read.facts.bbox.min.x == doctest::Approx(0.0).epsilon(1e-6));
    CHECK(read.facts.bbox.max.x == doctest::Approx(110.0).epsilon(1e-6));
    CHECK(read.facts.bbox.max.z == doctest::Approx(20.0).epsilon(1e-6));
}

TEST_CASE("cad import: an exported component comes back as a component with its bodies, placed where the file puts them") {
    const Model m;
    const Bytes step = exporting::writeStep(m.bodies(true), std::string("Testteil"), kNever);
    const exchange::ImportedCad read = exchange::readCad(step, kNever);
    CHECK(read.facts.assemblies >= 1);
    REQUIRE(read.facts.bodies.size() == 2);
    REQUIRE(bodyNamed(read.facts, "Welle"));
    CHECK(bodyNamed(read.facts, "Welle")->volume == doctest::Approx(kRodVolume).epsilon(1e-6));
    CHECK(read.facts.bbox.max.x == doctest::Approx(110.0).epsilon(1e-6));
    CHECK(placesOf(read.facts) == std::vector<std::string>{"Baugruppe | Gehäuse", "Baugruppe | Welle"});
}

TEST_CASE("cad import: three levels of components with umlauts come back as they were exported, also with more than sixty bodies") {
    exporting::ExportTree tree;
    tree.nodes = {{"Träger", std::nullopt}, {"Größe Ø", 0}, {"Füße", 1}, {"Leer", 0}, {"Füße", 0}};
    std::vector<TopoDS_Shape> shapes;
    for (int i = 0; i < 66; ++i) shapes.push_back(BRepPrimAPI_MakeBox(gp_Pnt(20.0 * i, 0, 0), 10.0, 10.0, 1.0 + i).Shape());
    const std::size_t nodes[] = {0, 1, 2, 4};
    std::vector<exporting::CadBody> bodies;
    std::map<std::string, std::string> expected;  // by body name: the path of its component
    const char* paths[] = {"Träger", "Träger/Größe Ø", "Träger/Größe Ø/Füße", "Träger/Füße"};
    for (std::size_t i = 0; i < shapes.size(); ++i) {
        exporting::CadBody b;
        b.name = "Körper ß" + std::to_string(i);
        b.shape = &shapes[i];
        b.node = nodes[i % 4];
        bodies.push_back(b);
        expected[b.name] = paths[i % 4];
    }
    const exchange::ImportedCad read = exchange::readCad(exporting::writeStep(bodies, std::string("T"), kNever, tree), kNever);
    REQUIRE(read.facts.components.has_value());
    // The component without a body is not in the file.
    CHECK(read.facts.components->size() == 4);
    REQUIRE(read.facts.bodies.size() == 66);
    const std::vector<std::string> all = pathsOf(read.facts);
    for (const auto& b : read.facts.bodies) {
        REQUIRE(b.component.has_value());
        CHECK(all.at(static_cast<std::size_t>(*b.component)) == expected[b.name]);
        // The height of a body is its number plus one, so a swapped body would show.
        CHECK(b.volume == doctest::Approx(100.0 * (1.0 + std::stoi(b.name.substr(b.name.find("ß") + 2)))).epsilon(1e-6));
    }
    for (const auto& c : *read.facts.components) CHECK_FALSE(c.repeated.has_value());
}

TEST_CASE("cad import: in a file of another program every part of an assembly is a component, and every further place of one is its own") {
    ForeignStep f;
    const TDF_Label screw = f.part("Schraube", 2), plate = f.part("Platte", 30);
    const TDF_Label frame = f.assembly("Rahmen"), machine = f.assembly("Maschine");
    f.place(frame, plate, 0);
    f.place(frame, screw, 40);
    f.place(frame, screw, 50);
    f.place(machine, frame, 0);
    f.place(machine, frame, 200);
    const exchange::ImportedCad read = exchange::readCad(f.write(), kNever);
    CHECK(pathsOf(read.facts) == std::vector<std::string>{"Maschine", "Maschine/Rahmen", "Maschine/Rahmen/Platte", "Maschine/Rahmen/Schraube", "Maschine/Rahmen/Schraube+", "Maschine/Rahmen+",
                                                          "Maschine/Rahmen+/Platte+", "Maschine/Rahmen+/Schraube+", "Maschine/Rahmen+/Schraube+"});
    REQUIRE(read.facts.bodies.size() == 6);
    for (const auto& b : read.facts.bodies) CHECK(b.component.has_value());
    CHECK(read.facts.bbox.max.x == doctest::Approx(252.0).epsilon(1e-6));
}

TEST_CASE("cad import: with places, a part of another program's file that is there more than once is one component with its places") {
    ForeignStep file;
    const TDF_Label top = file.assembly("Maschine"), frame = file.assembly("Rahmen"), screw = file.part("Schraube", 3.0), plate = file.part("Platte", 20.0);
    file.place(frame, plate, 0);
    file.place(frame, screw, 5);
    file.place(frame, screw, 15);
    file.place(top, frame, 0);
    file.place(top, frame, 100);
    file.place(top, screw, 50);
    const Bytes bytes = file.write();
    const exchange::ImportedCad got = exchange::readCad(bytes, kNever, true);
    CHECK(pathsOf(got.facts) == std::vector<std::string>{"Maschine", "Rahmen", "Schraube", "Rahmen/Platte"});
    CHECK(placesOf(got.facts) == std::vector<std::string>{"Rahmen/Platte | Platte", "Schraube | Schraube"});
    REQUIRE(got.facts.occurrences);
    std::vector<std::string> places;
    for (const auto& o : *got.facts.occurrences) {
        const auto& names = *got.facts.components;
        places.push_back(names.at(static_cast<std::size_t>(o.component)).name + " in " + names.at(static_cast<std::size_t>(o.in.value())).name + " " +
                         std::to_string(std::lround(o.at ? o.at->move.x : 0.0)));
    }
    CHECK(places == std::vector<std::string>{"Rahmen in Maschine 0", "Rahmen in Maschine 100", "Schraube in Maschine 50", "Schraube in Rahmen 5", "Schraube in Rahmen 15"});
    REQUIRE(got.spaces.size() == 2);
    CHECK(got.spaces[0].component == 1);
    CHECK(got.spaces[1].component == 2);
    // Told where they were built, not where the file puts them.
    CHECK(got.facts.bbox.max.x == doctest::Approx(20.0).epsilon(1e-6));
    // The same file without places: five screws, two frames and two plates.
    CHECK(exchange::readCad(bytes, kNever).bodies.size() == 7);
}

TEST_CASE("cad import: parts at the top of a file are bodies without a component") {
    ForeignStep f;
    f.part("A", 5);
    f.part("B", 7);
    const exchange::ImportedCad read = exchange::readCad(f.write(), kNever);
    CHECK_FALSE(read.facts.components.has_value());
    CHECK(placesOf(read.facts) == std::vector<std::string>{" | A", " | B"});
}

TEST_CASE("cad import: assemblies that hold each other twice are refused before they are walked without end") {
    // 2^levels places of one small part out of a few kilobytes.
    for (const int levels : {14, 16, 18}) {
        INFO(levels);
        ForeignStep f;
        TDF_Label inner = f.part("Teil", 1);
        for (int i = 0; i < levels; ++i) {
            const TDF_Label outer = f.assembly("Ebene " + std::to_string(i));
            f.place(outer, inner, 0);
            f.place(outer, inner, 2.0 * (i + 1));
            inner = outer;
        }
        const auto wrote = std::chrono::steady_clock::now();
        const Bytes file = f.write();
        MESSAGE("written in " << std::chrono::duration<double>(std::chrono::steady_clock::now() - wrote).count() << " s, " << file.size() << " bytes");
        const auto start = std::chrono::steady_clock::now();
        const EngineError e = failure([&] { exchange::readCad(file, kNever); });
        CHECK(e.code() == std::string(protocol::err::kLimitExceeded));
        const double seconds = std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
        MESSAGE("refused after " << seconds << " s");
        CHECK(seconds < 5.0);
    }
}

TEST_CASE("cad import: the places of a file are counted without placing anything, however many they are and whatever circles it holds") {
    std::vector<int> things(200);
    // Every level holds the next one twice: 2^1 + 2^2 + ... places below the one at the top.
    const auto doubled = [&](std::size_t levels) {
        exchange::ReferenceCount c;
        for (std::size_t i = 0; i < levels; ++i)
            for (int k = 0; k < 2; ++k) c.add(&things[i], &things[i + 1]);
        return c;
    };
    CHECK(doubled(3).total(kNever).places == 15);
    CHECK(doubled(3).total(kNever).depth == 3);
    CHECK(doubled(100).total(kNever).places == UINT64_MAX);
    const auto limitOf = [&](const exchange::ReferenceCount& c, bool flat) { return failure([&] { exchange::checkReferences(c, flat, kNever); }).limit()->what; };
    CHECK(limitOf(doubled(32), false) == "importComponents");
    CHECK(limitOf(doubled(32), true) == "importComponents");
    CHECK(limitOf(doubled(100), false) == "assemblyDepth");

    exchange::ReferenceCount circle;
    circle.add(&things[0], &things[1]);
    circle.add(&things[1], &things[2]);
    circle.add(&things[2], &things[1]);
    CHECK(limitOf(circle, false) == "assemblyDepth");
    // A circle nothing outside holds.
    exchange::ReferenceCount self;
    self.add(&things[0], &things[0]);
    CHECK(limitOf(self, true) == "assemblyDepth");

    // Many single things beside each other are no multiplication: refused as parts, taken as symbols. The deepest nesting allowed passes.
    exchange::ReferenceCount many;
    std::vector<int> held(protocol::kMaxImportComponents + 5);
    for (const int& h : held) many.add(&things[0], &h);
    CHECK_NOTHROW(exchange::checkReferences(many, true, kNever));
    CHECK(limitOf(many, false) == "importComponents");
    exchange::ReferenceCount chain;
    for (std::size_t i = 0; i <= protocol::kMaxImportAssemblyDepth; ++i) chain.add(&things[i], &things[i + 1]);
    CHECK_NOTHROW(exchange::checkReferences(chain, false, kNever));
}

TEST_CASE("cad import: the length unit of a STEP file is converted to mm") {
    const Model m;
    std::string text = textOf(exporting::writeStep(m.bodies(false), std::string("T"), kNever));
    // The exporter writes millimetres; the same numbers in metres are a thousand times as long.
    const std::string milli = "SI_UNIT(.MILLI.,.METRE.)";
    REQUIRE_MESSAGE(text.find(milli) != std::string::npos, "the STEP file names no millimetre unit");
    for (auto at = text.find(milli); at != std::string::npos; at = text.find(milli, at)) text.replace(at, milli.size(), "SI_UNIT($,.METRE.)");
    const exchange::ImportedCad read = exchange::readCad(bytesOf(text), kNever);
    REQUIRE(bodyNamed(read.facts, "Gehäuse"));
    CHECK(bodyNamed(read.facts, "Gehäuse")->volume == doctest::Approx(kBoxVolume * 1e9).epsilon(1e-6));
    CHECK(read.facts.bbox.max.x == doctest::Approx(110000.0).epsilon(1e-6));
}

TEST_CASE("cad import: IGES of the own exporter comes back as solids, its faces joined and reported") {
    const Model m;
    const Bytes iges = exporting::writeIges(m.bodies(false), kNever);
    const exchange::ImportedCad read = exchange::readCad(iges, kNever);
    CHECK(read.facts.format == "iges");
    REQUIRE(read.facts.bodies.size() == 2);
    double total = 0;
    for (const auto& b : read.facts.bodies) {
        total += b.volume;
        CHECK(b.valid);
        CHECK((b.sewn.has_value() || !b.fromShell.has_value()));
    }
    CHECK(total == doctest::Approx(kBoxVolume + kRodVolume).epsilon(1e-4));
    std::set<std::string> colors;
    for (const auto& b : read.facts.bodies)
        if (b.color) colors.insert(*b.color);
    CHECK(colors == std::set<std::string>{"#ff0000", "#0080ff"});
}

TEST_CASE("cad import: an IGES file whose records do not have the fixed columns is refused before the kernel reads it") {
    const Model m;
    const std::string good = textOf(exporting::writeIges(m.bodies(false), kNever));
    CHECK_NOTHROW(exchange::checkIgesStructure(bytesOf(good)));
    // Lines ending in CR LF are the same records.
    std::string crlf;
    for (const char c : good) {
        if (c == '\n') crlf += '\r';
        crlf += c;
    }
    CHECK_NOTHROW(exchange::checkIgesStructure(bytesOf(crlf)));
    const auto refused = [&](std::string text, const char* what) {
        INFO(what);
        const EngineError e = failure([&] { exchange::checkIgesStructure(bytesOf(text)); });
        CHECK(e.code() == std::string(protocol::err::kCadUnreadable));
        CHECK(std::string(e.what()).find("record") != std::string::npos);
        CHECK_THROWS_AS(exchange::readCad(bytesOf(text), kNever), EngineError);
    };
    const auto lineStart = [&](int n) {
        std::size_t at = 0;
        for (int i = 0; i < n; ++i) at = good.find('\n', at) + 1;
        return at;
    };
    std::string shorter = good;
    shorter.erase(lineStart(6) + 10, 3);
    refused(shorter, "a record of 77 characters");
    std::string longer = good;
    longer.insert(lineStart(6) + 10, "   ");
    refused(longer, "a record of 83 characters");
    std::string letter = good;
    letter[lineStart(6) + 72] = 'X';
    refused(letter, "no section letter");
    std::string control = good;
    control[lineStart(6) + 30] = '\x01';
    refused(control, "a control character");
    std::string field = good;
    int firstDirectory = 0;
    while (good[lineStart(firstDirectory) + 72] != 'D') ++firstDirectory;
    field[lineStart(firstDirectory) + 3] = 'x';
    refused(field, "a directory field that is no number");
    std::string sequence = good;
    sequence[lineStart(6) + 79] = sequence[lineStart(6) + 79] == '9' ? '1' : static_cast<char>(sequence[lineStart(6) + 79] + 1);
    refused(sequence, "a wrong sequence number");
    refused(good.substr(0, good.rfind('T') - 72), "no terminate section");
}

TEST_CASE("cad import: a STEP file with two entities of one number is refused before the kernel reads it") {
    const Model m;
    const std::string good = textOf(exporting::writeStep(m.bodies(false), std::nullopt, kNever));
    CHECK_NOTHROW(exchange::checkStepNumbers(bytesOf(good)));
    const auto refused = [](const std::string& text) {
        try {
            exchange::checkStepNumbers(bytesOf(text));
        } catch (const EngineError& e) {
            CHECK(e.code() == std::string(protocol::err::kCadUnreadable));
            return true;
        }
        return false;
    };
    const auto data = [](const std::string& entities) { return "ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\n" + entities + "ENDSEC;\nEND-ISO-10303-21;\n"; };
    CHECK_FALSE(refused(data("#2=A(#1);\n#1=B();\n#30 = C('',#2);\n")));
    CHECK(refused(data("#2=A(#1);\n#1=B();\n#2 = C('');\n")));
    CHECK(refused(data("#7=A();#007\t =B();")));
    // Not an entity: in a text, in a comment, a reference, after the end of the file.
    CHECK_FALSE(refused(data("#1=A('it''s #1=B();');\n/* #1=C(); */\n#2=D(#1,#1);\n") + "#1=E();"));
    CHECK_FALSE(refused(data("#1=A('a''', 'b #1=','#1=');\n")));
    // A text or a comment that never ends, and an empty file.
    for (const char* open : {"#1=A('", "#1=A(); /* #1=", "#", ""}) CHECK_FALSE(refused(open));

    // The file the kernel's reader did not come back from, depending on what its memory held before.
    std::ifstream in(std::string(HC_ENGINE_FIXTURES_DIR) + "/step-number-twice.stp", std::ios::binary);
    const std::string stored((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    REQUIRE(stored.size() > 1000);
    const EngineError e = failure([&] { exchange::readCad(bytesOf(stored), kNever); });
    CHECK(e.code() == std::string(protocol::err::kCadUnreadable));
    CHECK(std::string(e.what()).find("#337") != std::string::npos);
}

TEST_CASE("cad import: the IGES source survives a reader that stops early and many reads after each other") {
    const Bytes text = bytesOf(std::string(200000, 'x'));
    for (int i = 0; i < 20; ++i) {
        // Reads nothing and returns: the writer must not wait for ever.
        exchange::withIgesSource(text, [](const std::string& name) { CHECK_FALSE(name.empty()); });
    }
    // A throwing reader cleans up as well.
    CHECK_THROWS(exchange::withIgesSource(text, [](const std::string&) { throw std::runtime_error("reader gave up"); }));
}

#ifdef _WIN32
TEST_CASE("cad import (Windows): the IGES pipe lets only the engine's own user in, nobody else, and hands over every byte") {
    // The default rule of a named pipe also lets Everyone (WD) and Anonymous (AN) read: another local user could read the file. The pipe
    // has its own protected rule instead, naming only the user of the process (outside an AppContainer there is no container SID).
    std::string pattern(300000, '\0');
    for (std::size_t i = 0; i < pattern.size(); ++i) pattern[i] = static_cast<char>('A' + i % 26);
    const Bytes text = bytesOf(pattern);
    std::string rule;
    Bytes got;
    DWORD openError = 0;
    exchange::withIgesSource(text, [&](const std::string& name) {
        const std::wstring wide(name.begin(), name.end());
        HANDLE client = CreateFileW(wide.c_str(), GENERIC_READ, 0, nullptr, OPEN_EXISTING, 0, nullptr);
        if (client == INVALID_HANDLE_VALUE) {
            openError = GetLastError();
            return;
        }
        PSECURITY_DESCRIPTOR descriptor = nullptr;
        if (GetSecurityInfo(client, SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, nullptr, nullptr, nullptr, nullptr, &descriptor) == ERROR_SUCCESS) {
            LPWSTR sddl = nullptr;
            if (ConvertSecurityDescriptorToStringSecurityDescriptorW(descriptor, SDDL_REVISION_1, DACL_SECURITY_INFORMATION, &sddl, nullptr)) {
                for (const wchar_t* c = sddl; *c; ++c) rule += static_cast<char>(*c);  // SDDL is ASCII
                LocalFree(sddl);
            }
            LocalFree(descriptor);
        }
        char buffer[65536];
        DWORD n = 0;
        while (ReadFile(client, buffer, sizeof buffer, &n, nullptr) && n > 0) got.insert(got.end(), buffer, buffer + n);
        CloseHandle(client);
    });
    REQUIRE(openError == 0);
    CHECK(got == text);

    HANDLE token = nullptr;
    REQUIRE(OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token));
    DWORD size = 0;
    GetTokenInformation(token, TokenUser, nullptr, 0, &size);
    std::vector<std::uint64_t> user((size + 7) / 8);
    REQUIRE(GetTokenInformation(token, TokenUser, user.data(), static_cast<DWORD>(user.size() * 8), &size));
    CloseHandle(token);
    LPWSTR sid = nullptr;
    REQUIRE(ConvertSidToStringSidW(reinterpret_cast<const TOKEN_USER*>(user.data())->User.Sid, &sid));
    std::string userSid;
    for (const wchar_t* c = sid; *c; ++c) userSid += static_cast<char>(*c);
    LocalFree(sid);

    // Windows writes well-known accounts as a short name (the built-in administrator as "LA"), so the expected rule takes the same way
    // through Windows before the two texts are compared.
    const std::string plain = "D:P(A;;FA;;;" + userSid + ")";
    PSECURITY_DESCRIPTOR expected = nullptr;
    REQUIRE(ConvertStringSecurityDescriptorToSecurityDescriptorW(std::wstring(plain.begin(), plain.end()).c_str(), SDDL_REVISION_1, &expected, nullptr));
    LPWSTR expectedSddl = nullptr;
    const BOOL written = ConvertSecurityDescriptorToStringSecurityDescriptorW(expected, SDDL_REVISION_1, DACL_SECURITY_INFORMATION, &expectedSddl, nullptr);
    LocalFree(expected);
    REQUIRE(written);
    std::string expectedRule;
    for (const wchar_t* c = expectedSddl; *c; ++c) expectedRule += static_cast<char>(*c);
    LocalFree(expectedSddl);

    CAPTURE(rule);
    CAPTURE(userSid);
    CHECK(rule == expectedRule);
    CHECK(rule.find(";WD)") == std::string::npos);
    CHECK(rule.find(";AN)") == std::string::npos);
}
#endif

TEST_CASE("cad import: files that are no STEP or IGES, damaged and empty ones are refused with a reason") {
    CHECK(failure([] { exchange::readCad(bytesOf("hello"), kNever); }).code() == std::string(protocol::err::kCadUnreadable));
    const EngineError empty = failure([] { exchange::readCad(bytesOf("ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n"), kNever); });
    CHECK(empty.code() == std::string(protocol::err::kCadUnreadable));
    const Model m;
    Bytes step = exporting::writeStep(m.bodies(false), std::string("T"), kNever);
    step.resize(step.size() / 3);
    const EngineError cut = failure([&] { exchange::readCad(step, kNever); });
    CHECK(cut.code() == std::string(protocol::err::kCadUnreadable));
    // Cancelled before the shapes are made.
    const EngineError stopped = failure([&] { exchange::readCad(exporting::writeStep(m.bodies(false), std::nullopt, kNever), [] { return true; }); });
    CHECK(stopped.code() == std::string(protocol::err::kCancelled));
}

TEST_CASE("cad import: a solid with a hole keeps its faces and volume through the shape file") {
    const TopoDS_Shape cut = BRepAlgoAPI_Cut(BRepPrimAPI_MakeBox(60.0, 40.0, 10.0).Shape(),
                                             BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(30, 20, -1), gp::DZ()), 5.0, 12.0).Shape())
                                 .Shape();
    TopoDS_Shape solid;
    for (TopExp_Explorer e(cut, TopAbs_SOLID); e.More(); e.Next()) solid = e.Current();
    REQUIRE_FALSE(solid.IsNull());
    const Bytes file = exchange::writeShapeFile({solid, BRepPrimAPI_MakeBox(1.0, 1.0, 1.0).Solid()});
    CHECK(exchange::writeShapeFile({solid, BRepPrimAPI_MakeBox(1.0, 1.0, 1.0).Solid()}).size() == file.size());
    const std::vector<TopoDS_Shape> back = exchange::readShapeFile(file);
    REQUIRE(back.size() == 2);
    CHECK(volumeOf(back[0]) == doctest::Approx(volumeOf(solid)).epsilon(1e-9));
    CHECK(countOf(back[0], TopAbs_FACE) == countOf(solid, TopAbs_FACE));
    CHECK(countOf(back[0], TopAbs_EDGE) == countOf(solid, TopAbs_EDGE));
    CHECK(volumeOf(back[1]) == doctest::Approx(1.0));

    // Damaged: no header, another layout, a count that does not match, cut bytes.
    CHECK(failure([] { exchange::readShapeFile(bytesOf("not a shape file at all")); }).code() == std::string(protocol::err::kCadUnreadable));
    Bytes layout = file;
    layout[8] = 2;
    CHECK(failure([&] { exchange::readShapeFile(layout); }).code() == std::string(protocol::err::kCadUnreadable));
    Bytes count = file;
    count[12] = 3;
    CHECK(failure([&] { exchange::readShapeFile(count); }).code() == std::string(protocol::err::kCadUnreadable));
    Bytes many = file;
    many[13] = 0x7f;
    CHECK(failure([&] { exchange::readShapeFile(many); }).code() == std::string(protocol::err::kLimitExceeded));
    Bytes cutBytes = file;
    cutBytes.resize(file.size() / 2);
    CHECK(failure([&] { exchange::readShapeFile(cutBytes); }).code() == std::string(protocol::err::kCadUnreadable));
}

TEST_CASE("cad import: cad.read answers the bodies and the shape file, the base step builds them with numbered names") {
    const Model m;
    const Bytes step = exporting::writeStep(m.bodies(false), std::string("Testteil"), kNever);
    InspectClient client;
    const Reply r = client.call(Json{{"type", "cad.read"}, {"file", fileRef(step.size())}}, step);
    REQUIRE_MESSAGE(r.header["type"] == "cadReadResult", r.header.dump());
    CHECK(r.header["format"] == "step");
    REQUIRE(r.header["bodies"].size() == 2);
    const std::string checksum = r.header["checksum"];
    const auto offset = r.header["file"]["offset"].get<std::size_t>();
    const auto length = r.header["file"]["byteLength"].get<std::size_t>();
    REQUIRE(offset + length <= r.payload.size());
    const Bytes shapeFile(r.payload.begin() + static_cast<std::ptrdiff_t>(offset), r.payload.begin() + static_cast<std::ptrdiff_t>(offset + length));
    CHECK(file::sha256Hex(shapeFile) == checksum);

    // The engine keeps the shapes: the step builds at once.
    const Reply synced = client.sync(cadDocument(checksum));
    REQUIRE_MESSAGE(synced.header["outcome"] == "ok", synced.header.dump());
    CHECK(stepResult(synced, "f1")["state"] == "ok");
    const Json& b1 = bodyResult(synced, "b1");
    CHECK(b1["volume"].get<double>() == doctest::Approx(kBoxVolume).epsilon(1e-6));
    const std::set<std::string> faces = names(b1["faces"]);
    CHECK(faces.size() == 6);
    CHECK(faces.count("f1:face:1") == 1);
    CHECK(faces.count("f1:face:6") == 1);

    // A new engine does not have the file: shape_missing until shape.load gives it.
    InspectClient fresh;
    const Reply missing = fresh.sync(cadDocument(checksum));
    CHECK(stepResult(missing, "f1")["state"] == "error");
    CHECK(stepResult(missing, "f1")["problem"]["code"] == "shape_missing");
    const Reply loaded = fresh.call(Json{{"type", "shape.load"}, {"checksum", checksum}, {"file", fileRef(shapeFile.size())}}, shapeFile);
    REQUIRE_MESSAGE(loaded.header["type"] == "shapeLoadResult", loaded.header.dump());
    CHECK(loaded.header["bodyCount"] == 2);
    const Reply again = fresh.sync(cadDocument(checksum));
    CHECK(stepResult(again, "f1")["state"] == "ok");
    CHECK(names(bodyResult(again, "b1")["faces"]) == faces);

    // A later step works on an imported body like on any other.
    Json doc = cadDocument(checksum);
    doc["timeline"].push_back(faceExtrude("f2", "b1", "f1:face:6", 5));
    const Reply extruded = client.sync(doc);
    CHECK(stepResult(extruded, "f2")["state"] != "error");

    // Wrong bytes for the checksum, a step that lists another number of bodies, a document that misses a body.
    const Reply wrong = fresh.call(Json{{"type", "shape.load"}, {"checksum", std::string(64, 'a')}, {"file", fileRef(shapeFile.size())}}, shapeFile);
    CHECK(wrong.header["type"] == "error");
    CHECK(wrong.header["code"] == "cad_unreadable");
    Json three = document(Json::array({cadStep("f1", checksum, {"b1", "b2", "b3"})}), Json::array({body("b1", "f1"), body("b2", "f1"), body("b3", "f1")}));
    CHECK(stepResult(client.sync(three), "f1")["problem"]["code"] == "kernel_failed");
    Json unlisted = document(Json::array({cadStep("f1", checksum, {"b1", "b2"})}), Json::array({body("b1", "f1")}));
    CHECK(client.sync(unlisted).header["type"] == "error");
}

TEST_CASE("cad import: cad.read refuses too large and unreadable files") {
    InspectClient client;
    const Reply big = client.call(Json{{"type", "cad.read"}, {"file", fileRef(protocol::kMaxCadFileBytes + 1)}}, Bytes(16, 0));
    CHECK(big.header["type"] == "error");
    CHECK(big.header["code"] == "limit_exceeded");
    const Bytes junk = bytesOf("this is no CAD file");
    const Reply bad = client.call(Json{{"type", "cad.read"}, {"file", fileRef(junk.size())}}, junk);
    CHECK(bad.header["code"] == "cad_unreadable");
}

TEST_CASE("cad import: the shape files of a history are packed into the project file and come back checked") {
    const Model m;
    const Bytes shapeFile = exchange::writeShapeFile({m.box, m.rod});
    const std::string checksum = file::sha256Hex(shapeFile);
    Json doc = cadDocument(checksum);
    doc["format"] = static_cast<int>(protocol::kDocumentFormatPlain);
    const std::string historyText = doc.dump();
    const Bytes history(historyText.begin(), historyText.end());
    const file::PackedProject packed = file::packProject(history, std::nullopt, {file::MeshFile{checksum, shapeFile}});
    const file::ZipReader zip(packed.file);
    REQUIRE(zip.find(file::shapeEntry(checksum)));
    CHECK_FALSE(zip.find(file::meshEntry(checksum)));
    const file::UnpackedProject back = file::unpackProject(packed.file);
    REQUIRE(back.meshes.size() == 1);
    CHECK(back.meshes[0].first == checksum);
    CHECK(back.meshes[0].second == shapeFile);
    // Without the shape file the document would lose it.
    CHECK(failure([&] { file::packProject(history, std::nullopt, {}); }).code() == std::string(protocol::err::kBadDocument));
}
