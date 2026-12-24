// References of a STEP or IGES file to other files: the kernel would open them by itself, the engine must not. Every way a STEP file can
// name another file is tried with a bait that exists and that the kernel's own reader does open (so a test that stops biting is noticed);
// the engine's import opens none of them, keeps the bodies of the file itself and tells how many references it left out.
#include "exchange/cad_import.hpp"
#include "export/export.hpp"
#include "kernel/kernel_files.hpp"

#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <GProp_GProps.hxx>
#include <IGESBasic_ExternalRefFile.hxx>
#include <IGESBasic_ExternalRefFileName.hxx>
#include <IGESControl_Writer.hxx>
#include <Message_MsgFile.hxx>
#include <NCollection_Sequence.hxx>
#include <STEPCAFControl_Reader.hxx>
#include <TCollection_AsciiString.hxx>
#include <TCollection_ExtendedString.hxx>
#include <TCollection_HAsciiString.hxx>
#include <TDF_Label.hxx>
#include <TDocStd_Document.hxx>
#include <TopExp_Explorer.hxx>
#include <XCAFApp_Application.hxx>
#include <XCAFDoc_DocumentTool.hxx>
#include <XCAFDoc_ShapeTool.hxx>

#include <doctest/doctest.h>

#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <regex>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <winioctl.h>
#endif

using namespace hc;
using Bytes = std::vector<std::uint8_t>;
namespace fs = std::filesystem;

namespace {

const CancelCheck kNever = [] { return false; };

constexpr double kOwnVolume = 60.0 * 40.0 * 10.0;
constexpr double kBaitVolume = 7.0 * 5.0 * 3.0;

Bytes bytesOf(const std::string& s) { return Bytes(s.begin(), s.end()); }

std::string stepOf(const std::string& name, double x, double y, double z) {
    const TopoDS_Shape box = BRepPrimAPI_MakeBox(x, y, z).Shape();
    exporting::CadBody body;
    body.name = name;
    body.color = std::array<std::uint8_t, 3>{200, 200, 200};
    body.shape = &box;
    const Bytes bytes = exporting::writeStep({body}, std::nullopt, kNever);
    return std::string(bytes.begin(), bytes.end());
}

std::string ownStep() { return stepOf("Eigener", 60, 40, 10); }

// The ways a STEP file can name another file.
enum class Way {
    Document,        // a part with a document (AP203)
    DocumentFile,    // a part with a document file
    Applied,         // a document file applied to a part (AP214)
    ExternalSource,  // the same, the path in the identification and its source, not in the document file
    DocumentProduct  // a document that is a product of its own, and a part of that product with the document file
};
constexpr Way kWays[] = {Way::Document, Way::DocumentFile, Way::Applied, Way::ExternalSource, Way::DocumentProduct};

std::string quoted(const std::string& path) {
    std::string out = "'";
    for (const char c : path) out += c == '\\' ? std::string("\\\\") : std::string(1, c);
    return out + "'";
}

std::string referring(std::string text, Way way, const std::string& path) {
    std::smatch product;
    REQUIRE(std::regex_search(text, product, std::regex(R"re(#(\d+) = PRODUCT_DEFINITION\('design','',(#\d+),(#\d+)\);)re")));
    const std::string id = product[1], formation = product[2], context = product[3];
    // The kernel takes the path from the name of a part's own document, and from the id of an applied document file.
    const std::string file = "#9001 = DOCUMENT_FILE(" + quoted(way == Way::ExternalSource ? "gibt-es-nicht.stp" : path) + "," +
                             quoted(way == Way::DocumentFile ? path : "") + ",'',#9002,'',$);\n";
    std::string added = "#9002 = DOCUMENT_TYPE('');\n";
    if (way == Way::Document || way == Way::DocumentFile) {
        const std::string replaced = "#" + id + " = PRODUCT_DEFINITION_WITH_ASSOCIATED_DOCUMENTS('design','',$2,$3,(#9001));";
        text = std::regex_replace(text, std::regex("#(" + id + R"re() = PRODUCT_DEFINITION\('design','',(#\d+),(#\d+)\);)re"), replaced);
        added += way == Way::Document ? "#9001 = DOCUMENT('d'," + quoted(path) + ",'',#9002);\n" : file;
    } else if (way == Way::DocumentProduct) {
        std::smatch productContext;
        REQUIRE(std::regex_search(text, productContext, std::regex(R"re((#\d+) = PRODUCT_CONTEXT\()re")));
        added += file + "#9003 = APPLIED_DOCUMENT_REFERENCE(#9010,'',(#" + id + "));\n#9010 = DOCUMENT('Z-1','Zeichnung','',#9002);\n" +
                 "#9011 = DOCUMENT_PRODUCT_EQUIVALENCE('equivalence',$,#9010,#9012);\n#9012 = PRODUCT_DEFINITION_FORMATION('','',#9013);\n" +
                 "#9013 = PRODUCT('Z-1','Zeichnung','',(" + productContext[1].str() + "));\n" +
                 "#9014 = PRODUCT_DEFINITION_WITH_ASSOCIATED_DOCUMENTS('','',#9012," + context + ",(#9001));\n";
    } else {
        added += file + "#9003 = APPLIED_DOCUMENT_REFERENCE(#9001,'',(#" + id + "));\n";
        if (way == Way::ExternalSource)
            added += "#9004 = APPLIED_EXTERNAL_IDENTIFICATION_ASSIGNMENT(" + quoted(path) + ",#9005,#9006,(#9001));\n" +
                     "#9005 = IDENTIFICATION_ROLE('external document id and location',$);\n#9006 = EXTERNAL_SOURCE(IDENTIFIER(" + quoted(path) + "));\n";
    }
    const std::size_t end = text.rfind("ENDSEC;");
    REQUIRE(end != std::string::npos);
    return text.insert(end, added);
}

double volumeOf(const TopoDS_Shape& s) {
    GProp_GProps props;
    BRepGProp::VolumeProperties(s, props);
    return std::abs(props.Mass());
}

// The volume of everything the kernel's reader makes of a file when nothing is taken away from it.
double volumeOfPlainReader(const std::string& text) {
    const occ::handle<XCAFApp_Application> app = XCAFApp_Application::GetApplication();
    occ::handle<TDocStd_Document> doc;
    app->NewDocument("MDTV-XCAF", doc);
    double volume = 0;
    {
        STEPCAFControl_Reader reader;
        std::istringstream stream(text);
        REQUIRE(reader.ReadStream("import.step", stream) == IFSelect_RetDone);
        CHECK(reader.Transfer(doc));
        NCollection_Sequence<TDF_Label> free;
        XCAFDoc_DocumentTool::ShapeTool(doc->Main())->GetFreeShapes(free);
        for (int i = 1; i <= free.Length(); ++i)
            for (TopExp_Explorer s(XCAFDoc_ShapeTool::GetShape(free.Value(i)), TopAbs_SOLID); s.More(); s.Next()) volume += volumeOf(s.Current());
    }
    app->Close(doc);
    return volume;
}

// A folder of its own that is the current one while it lives, with the bait in it.
class BaitFolder {
public:
    BaitFolder() : before_(fs::current_path()) {
        static std::atomic<unsigned> number{0};
#ifdef _WIN32
        const std::string process = std::to_string(GetCurrentProcessId());
#else
        const std::string process = std::to_string(std::hash<std::thread::id>()(std::this_thread::get_id()));
#endif
        folder_ = fs::canonical(fs::temp_directory_path()) / ("hc-bait-" + process + "-" + std::to_string(number++));
        fs::create_directories(folder_ / "teile");
        std::ofstream(folder_ / "teile" / "fremd.stp", std::ios::binary) << stepOf("Fremder", 7, 5, 3);
        fs::current_path(folder_);
    }
    ~BaitFolder() {
        std::error_code ignored;
        fs::current_path(before_, ignored);
        fs::remove_all(folder_, ignored);
    }
    BaitFolder(const BaitFolder&) = delete;
    BaitFolder& operator=(const BaitFolder&) = delete;
    fs::path file() const { return folder_ / "teile" / "fremd.stp"; }

private:
    fs::path before_, folder_;
};

#ifdef _WIN32

// Says whether anybody opened a file: an exclusive oplock on it is broken by every further open, which waits until this lets go of it.
class OpenWatch {
public:
    explicit OpenWatch(const fs::path& path) {
        file_ = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_FLAG_OVERLAPPED, nullptr);
        REQUIRE(file_ != INVALID_HANDLE_VALUE);
        broken_.hEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
        stop_ = CreateEventW(nullptr, TRUE, FALSE, nullptr);
        DWORD bytes = 0;
        const BOOL done = DeviceIoControl(file_, FSCTL_REQUEST_OPLOCK_LEVEL_1, nullptr, 0, nullptr, 0, &bytes, &broken_);
        const DWORD error = GetLastError();
        REQUIRE((!done && error == ERROR_IO_PENDING));
        watcher_ = std::thread([this] {
            const HANDLE events[] = {broken_.hEvent, stop_};
            opened_ = WaitForMultipleObjects(2, events, FALSE, INFINITE) == WAIT_OBJECT_0;
            DWORD n = 0;
            if (!opened_) {
                CancelIoEx(file_, &broken_);
                GetOverlappedResult(file_, &broken_, &n, TRUE);
            }
            CloseHandle(file_);  // lets the waiting open go on
        });
    }
    bool opened() {
        finish();
        return opened_;
    }
    ~OpenWatch() {
        finish();
        CloseHandle(broken_.hEvent);
        CloseHandle(stop_);
    }
    OpenWatch(const OpenWatch&) = delete;
    OpenWatch& operator=(const OpenWatch&) = delete;

private:
    void finish() {
        if (!watcher_.joinable()) return;
        SetEvent(stop_);
        watcher_.join();
    }
    HANDLE file_ = nullptr, stop_ = nullptr;
    OVERLAPPED broken_{};
    std::thread watcher_;
    bool opened_ = false;
};

// Whether `read` opens the file. A virus scanner may open a fresh file as well, so an open only counts when it happens every time.
template <class Read>
bool opensFile(const fs::path& path, const Read& read) {
    for (int attempt = 0; attempt < 4; ++attempt) {
        OpenWatch watch(path);
        read();
        if (!watch.opened()) return false;
    }
    return true;
}

// A pipe of this process under a device path of the form \\<server>\<share>\<name>; counts who connects.
class PipeBait {
public:
    PipeBait() {
        static std::atomic<unsigned> number{0};
        name_ = "\\\\.\\pipe\\hc-bait-" + std::to_string(GetCurrentProcessId()) + "-" + std::to_string(number++);
        pipe_ = CreateNamedPipeA(name_.c_str(), PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED, PIPE_TYPE_BYTE | PIPE_REJECT_REMOTE_CLIENTS, 1, 4096, 4096, 0, nullptr);
        REQUIRE(pipe_ != INVALID_HANDLE_VALUE);
        connected_.hEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
        stop_ = CreateEventW(nullptr, TRUE, FALSE, nullptr);
        server_ = std::thread([this] {
            const HANDLE events[] = {connected_.hEvent, stop_};
            for (;;) {
                ResetEvent(connected_.hEvent);
                const BOOL now = ConnectNamedPipe(pipe_, &connected_);
                const DWORD error = now ? ERROR_PIPE_CONNECTED : GetLastError();
                if (error == ERROR_IO_PENDING) {
                    if (WaitForMultipleObjects(2, events, FALSE, INFINITE) != WAIT_OBJECT_0) {
                        DWORD n = 0;
                        CancelIoEx(pipe_, &connected_);
                        GetOverlappedResult(pipe_, &connected_, &n, TRUE);
                        return;
                    }
                } else if (error != ERROR_PIPE_CONNECTED && error != ERROR_NO_DATA) {
                    return;
                }
                ++connections_;
                DisconnectNamedPipe(pipe_);
            }
        });
    }
    ~PipeBait() {
        SetEvent(stop_);
        server_.join();
        CloseHandle(pipe_);
        CloseHandle(connected_.hEvent);
        CloseHandle(stop_);
    }
    PipeBait(const PipeBait&) = delete;
    PipeBait& operator=(const PipeBait&) = delete;
    const std::string& name() const { return name_; }
    // The server thread counts a connection only after the reader has got its handle, so the number is taken once it has stood still for a while.
    int connections() const {
        int seen = connections_;
        for (int quiet = 0; quiet < 10; ++quiet) {
            std::this_thread::sleep_for(std::chrono::milliseconds(20));
            const int now = connections_;
            if (now != seen) quiet = -1;
            seen = now;
        }
        return seen;
    }

private:
    std::string name_;
    HANDLE pipe_ = nullptr, stop_ = nullptr;
    OVERLAPPED connected_{};
    std::atomic<int> connections_{0};
    std::thread server_;
};

#endif

void checkOwnBodyOnly(const exchange::ImportedCad& read, std::int64_t references) {
    REQUIRE(read.facts.bodies.size() == 1);
    CHECK(read.facts.bodies[0].name == "Eigener");
    CHECK(read.facts.bodies[0].color == std::optional<std::string>("#c8c8c8"));
    CHECK(read.facts.bodies[0].valid);
    CHECK(read.facts.bodies[0].volume == doctest::Approx(kOwnVolume).epsilon(1e-6));
    CHECK(read.facts.otherFiles == std::optional<std::int64_t>(references));
}

} // namespace

TEST_CASE("external references: a file a STEP file names by a relative or an absolute path is never opened, its own body is kept") {
    const BaitFolder folder;
    const std::string absolute = folder.file().string();
    std::string forward = absolute;
    for (char& c : forward)
        if (c == '\\') c = '/';
    for (const Way way : kWays) {
        CAPTURE(static_cast<int>(way));
        for (const std::string& path : {std::string("teile/fremd.stp"), absolute, forward}) {
            CAPTURE(path);
            const std::string text = referring(ownStep(), way, path);
            double plain = 0;
            exchange::ImportedCad read;
            const auto plainly = [&] { plain = volumeOfPlainReader(text); };
            const auto guarded = [&] { read = exchange::readCad(bytesOf(text), kNever); };
#ifdef _WIN32
            CHECK_MESSAGE(opensFile(folder.file(), plainly), "the bait does not bite any more: the kernel's own reader no longer opens it");
            CHECK_FALSE(opensFile(folder.file(), guarded));
#else
            plainly();
            guarded();
#endif
            CHECK(plain == doctest::Approx(kOwnVolume + kBaitVolume).epsilon(1e-6));
            checkOwnBodyOnly(read, 1);
        }
    }
}

#ifdef _WIN32
TEST_CASE("external references (Windows): nothing connects to a path of the form \\\\server\\share\\name") {
    for (const Way way : kWays) {
        CAPTURE(static_cast<int>(way));
        PipeBait bait;
        const std::string text = referring(ownStep(), way, bait.name());
        volumeOfPlainReader(text);
        const int before = bait.connections();
        CHECK_MESSAGE(before > 0, "the bait does not bite any more: the kernel's own reader no longer opens it");
        checkOwnBodyOnly(exchange::readCad(bytesOf(text), kNever), 1);
        CHECK(bait.connections() == before);
    }
}
#endif

TEST_CASE("external references: every other file is counted once, a document nobody named is none, and a file without any says nothing") {
    CHECK_FALSE(exchange::readCad(bytesOf(ownStep()), kNever).facts.otherFiles.has_value());
    // The placeholder some programs write for every part.
    CHECK_FALSE(exchange::readCad(bytesOf(referring(ownStep(), Way::DocumentFile, "")), kNever).facts.otherFiles.has_value());
    std::string several = referring(ownStep(), Way::Applied, "a.stp");
    const std::string more = "#9101 = DOCUMENT_FILE('a.stp','','',#9002,'',$);\n#9102 = DOCUMENT_FILE('b.stp','','',#9002,'',$);\n"
                             "#9103 = DOCUMENT_FILE('','c.pdf','',#9002,'',$);\n";
    several.insert(several.rfind("ENDSEC;"), more);
    checkOwnBodyOnly(exchange::readCad(bytesOf(several), kNever), 3);
}

TEST_CASE("external references: a STEP file whose parts are all in other files is refused as that, without naming them") {
    // The part keeps its placement and loses its solid, as in an assembly whose parts are files of their own.
    const std::string text = std::regex_replace(referring(ownStep(), Way::Document, "geheim/teil.stp"),
                                                std::regex(R"re(ADVANCED_BREP_SHAPE_REPRESENTATION\('',\((#\d+),#\d+\))re"), "SHAPE_REPRESENTATION('',($1)");
    REQUIRE(text.find("ADVANCED_BREP") == std::string::npos);
    try {
        exchange::readCad(bytesOf(text), kNever);
        FAIL("the file was read");
    } catch (const EngineError& e) {
        CHECK(e.code() == std::string(protocol::err::kCadUnreadable));
        CHECK(e.reason() == std::optional<std::string>("otherFiles"));
        CHECK(std::string(e.what()).find("1 other file") != std::string::npos);
        CHECK(std::string(e.what()).find("geheim") == std::string::npos);
    }
}

TEST_CASE("external references: the files an IGES file names are counted, its own body is kept") {
    const auto text = [](const std::string& s) { return occ::handle<TCollection_HAsciiString>(new TCollection_HAsciiString(s.c_str())); };
    const BaitFolder folder;
    IGESControl_Writer writer("MM", 1);
    REQUIRE(writer.AddShape(BRepPrimAPI_MakeBox(60.0, 40.0, 10.0).Shape()));
    const std::string path = folder.file().string();
    const occ::handle<IGESBasic_ExternalRefFile> whole = new IGESBasic_ExternalRefFile;
    whole->Init(text(path));
    REQUIRE(writer.AddEntity(whole));
    const occ::handle<IGESBasic_ExternalRefFileName> part = new IGESBasic_ExternalRefFileName;
    part->Init(text("norm.igs"), text("SCHRAUBE"));
    REQUIRE(writer.AddEntity(part));
    std::ostringstream out;
    REQUIRE(writer.Write(out));
    exchange::ImportedCad read;
    const auto guarded = [&] { read = exchange::readCad(bytesOf(out.str()), kNever); };
#ifdef _WIN32
    CHECK_FALSE(opensFile(folder.file(), guarded));
#else
    guarded();
#endif
    CHECK(read.facts.otherFiles == std::optional<std::int64_t>(2));
    REQUIRE(read.facts.bodies.size() == 1);
    CHECK(read.facts.bodies[0].volume == doctest::Approx(kOwnVolume).epsilon(1e-4));
}

TEST_CASE("kernel files: the variables that lead the kernel to files are gone, every other one stays, and it misses no message file") {
    const auto put = [](const char* name, const char* value) {
#ifdef _WIN32
        _putenv_s(name, value);
#else
        setenv(name, value, 1);
#endif
    };
    const auto has = [](const char* name) {
#ifdef _WIN32
        return std::getenv(name) != nullptr || GetEnvironmentVariableA(name, nullptr, 0) != 0;
#else
        return std::getenv(name) != nullptr;
#endif
    };
    put("CSF_XSMessage", "nirgends");
    put("CSF_DEBUG_BOP", "nirgends");
    put("CASROOT", "nirgends");
    put("HC_TEST_CSF_STAYS", "1");
#ifdef _WIN32
    // Set past the C runtime, and in another case.
    SetEnvironmentVariableA("csf_PluginDefaults", "nirgends");
#endif
    REQUIRE(has("CSF_DEBUG_BOP"));
    kernel::keepKernelFromFiles();
    for (const char* name : {"CSF_XSMessage", "CSF_DEBUG_BOP", "CASROOT", "CSF_PluginDefaults"}) {
        CAPTURE(name);
        CHECK_FALSE(has(name));
    }
    CHECK(has("HC_TEST_CSF_STAYS"));
    put("HC_TEST_CSF_STAYS", "");
    CHECK(Message_MsgFile::HasMsg("XSTEP_1"));
    CHECK(Message_MsgFile::HasMsg("ShapeFix.FixSmallSolid.MSG0"));
}
