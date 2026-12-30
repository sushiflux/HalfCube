// Deterministic fuzzing of every reader of outside files: STEP, IGES, 3MF, STL (binary and text), OBJ, the project file, the shape
// file and the saved steps; and of the commands that name a body at several places (measuring, overlaps, sections, export). Valid files of each kind are made here (the engine's own writers), then changed on their raw bytes with a fixed seed: bit flips,
// bytes set to edge values, cuts, deleted and repeated ranges, and runs of digits replaced by huge numbers (counts, indices, lengths).
// Every changed file must give a result or a clean EngineError; anything else (another exception, a crash, a hang) fails the run. Memory
// faults inside the kernel's readers that the fault guard turns into a clean error are counted and reported apart (the engine itself
// ends after such an answer, see exchange/fault_guard.hpp).
//
// Time: each input has a cap. The readers are asked to stop through their cancel check when it is reached (that is a clean "cancelled"
// error); an input that is still running at three times the cap is a hang, and the program ends at once with the seed and the input number,
// so the case can be repeated. On Windows it prints where the reading thread stands first: module and nearest exported function of every frame, so for a hang inside
// the kernel (whose libraries carry no debug information) a name can be the one before the real function.
//
// Memory (Windows): no process of the run gets more than kMostMemory, whatever a reader asks for, and an input that took more than kMostGrowth fails the run:
// the files are a few kilobytes, so a reader that needs that much believed a count.
//
// Each kind runs in a child process of this program. A memory fault that the fault guard caught ends the child (like the engine, which starts
// anew after such an answer), and the parent goes on with the next input in a new child; a child that ends without its report crashed or hung
// at the input it was reading, which fails the run.
//
// Usage: halfcube-engine-fuzz-tests [iterations per kind = 200] [seed = 20261214] [kind]
#include "cache/step_memory.hpp"
#include "core/engine.hpp"
#include "exchange/cad_import.hpp"
#include "export/export.hpp"
#include "file/checksum.hpp"
#include "file/project_file.hpp"
#include "mesh/mesh_reader.hpp"
#include "model/model.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <Message.hxx>
#include <Message_Messenger.hxx>
#include <gp_Ax2.hxx>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
// After windows.h.
#include <dbghelp.h>
#include <psapi.h>
#endif

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <functional>
#include <map>
#include <optional>
#include <random>
#include <stdexcept>
#include <string>
#include <thread>
#include <typeinfo>
#include <vector>

using namespace hc;
using Bytes = std::vector<std::uint8_t>;
using Clock = std::chrono::steady_clock;

namespace {

constexpr auto kCap = std::chrono::seconds(10);
constexpr std::size_t kMostMemory = std::size_t{8} << 30;
constexpr std::size_t kMostGrowth = std::size_t{256} << 20;

const CancelCheck kNever = [] { return false; };

Bytes bytesOf(const std::string& s) { return Bytes(s.begin(), s.end()); }

struct Seeds {
    TopoDS_Shape box = BRepPrimAPI_MakeBox(60.0, 40.0, 10.0).Shape();
    TopoDS_Shape holed = BRepAlgoAPI_Cut(BRepPrimAPI_MakeBox(gp_Pnt(100, 0, 0), 30.0, 30.0, 30.0).Shape(),
                                         BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(115, 15, -1), gp::DZ()), 5.0, 32.0).Shape())
                             .Shape();

    std::vector<exporting::CadBody> cad() const {
        exporting::CadBody a;
        a.name = "Gehäuse";
        a.color = std::array<std::uint8_t, 3>{200, 30, 30};
        a.component = std::string("Baugruppe");
        a.shape = &box;
        exporting::CadBody b;
        b.name = "Block";
        b.shape = &holed;
        return {a, b};
    }

    std::vector<exporting::ExportMesh> meshes() const {
        exporting::ExportMesh m;
        m.name = "Spitze";
        m.color = std::array<std::uint8_t, 3>{0, 128, 255};
        m.points = {{0, 0, 0}, {10, 0, 0}, {0, 10, 0}, {0, 0, 10}};
        m.triangles = {{0, 2, 1}, {0, 1, 3}, {1, 2, 3}, {0, 3, 2}};
        exporting::ExportMesh n = m;
        n.name = "Zweite";
        n.color.reset();
        for (auto& p : n.points) p[0] += 50;
        return {m, n};
    }
};

std::string textStl() {
    return "solid t\n facet normal 0 0 -1\n  outer loop\n   vertex 0 0 0\n   vertex 0 10 0\n   vertex 10 0 0\n  endloop\n endfacet\n"
           " facet normal 0 -1 0\n  outer loop\n   vertex 0 0 0\n   vertex 10 0 0\n   vertex 0 0 10\n  endloop\n endfacet\n"
           " facet normal 1 1 1\n  outer loop\n   vertex 10 0 0\n   vertex 0 10 0\n   vertex 0 0 10\n  endloop\n endfacet\n"
           " facet normal -1 0 0\n  outer loop\n   vertex 0 0 0\n   vertex 0 0 10\n   vertex 0 10 0\n  endloop\n endfacet\nendsolid t\n";
}

std::string objText() {
    return "# tetra\no Spitze\nv 0 0 0\nv 10 0 0\nv 0 10 0\nv 0 0 10\nvn 0 0 1\nvt 0 0\nf 1 3 2\nf 1/1 2/1 4/1\nf 2//1 3//1 4//1\nf -4 -1 -2\n";
}

// A file of the STEP or IGES writer without the time it was written: the same seed then gives the same inputs on every run.
Bytes withoutTime(Bytes b) {
    const auto fits = [&b](std::size_t at, const char* pattern) {
        for (std::size_t i = 0; pattern[i]; ++i) {
            if (at + i >= b.size()) return false;
            const bool digit = b[at + i] >= '0' && b[at + i] <= '9';
            if (pattern[i] == '0' ? !digit : b[at + i] != static_cast<std::uint8_t>(pattern[i])) return false;
        }
        return true;
    };
    for (const char* pattern : {"'0000-00-00T00:00:00'", "H00000000.000000", "H000000.000000"})
        for (std::size_t at = 0; at < b.size(); ++at)
            if (fits(at, pattern))
                for (std::size_t i = 0; pattern[i]; ++i)
                    if (pattern[i] == '0') b[at + i] = '1';
    return b;
}

std::string projectHistory(const std::string& meshChecksum, const std::string& shapeChecksum) {
    return std::string("{\"format\":") + std::to_string(protocol::kDocumentFormatPlain) +
           ",\"documentId\":\"fuzz\",\"settings\":{\"lengthUnit\":\"mm\"},\"nextId\":10,\"parameters\":[],"
           "\"components\":[{\"id\":\"root\",\"name\":\"Teil\",\"bodies\":[{\"id\":\"b1\",\"name\":\"b1\",\"createdBy\":\"f1\",\"visible\":true},"
           "{\"id\":\"b2\",\"name\":\"b2\",\"createdBy\":\"f2\",\"visible\":true},{\"id\":\"b3\",\"name\":\"b3\",\"createdBy\":\"f2\",\"visible\":true}]}],"
           "\"timeline\":[{\"id\":\"f1\",\"type\":\"meshImport\",\"name\":\"m\",\"component\":\"root\",\"checksum\":\"" +
           meshChecksum +
           "\",\"format\":\"stl\",\"unit\":\"mm\",\"placement\":{\"x\":{\"value\":0,\"unit\":\"mm\"},\"y\":{\"value\":0,\"unit\":\"mm\"},\"z\":{\"value\":0,\"unit\":\"mm\"}},"
           "\"body\":\"b1\"},{\"id\":\"f2\",\"type\":\"cadImport\",\"name\":\"c\",\"component\":\"root\",\"checksum\":\"" +
           shapeChecksum + "\",\"source\":\"step\",\"bodies\":[\"b2\",\"b3\"]}]}";
}

// The steps of a small document as the engine saves them: a block with a round post on its top face.
Bytes savedSteps() {
    static const char* text = R"({"format":2,"documentId":"fuzz","settings":{"lengthUnit":"mm"},"nextId":10,"parameters":[],
"components":[{"id":"root","name":"Teil","bodies":[{"id":"b1","name":"b1","createdBy":"f2","visible":true}]}],"timeline":[
{"id":"f1","type":"sketch","name":"s","component":"root","visible":true,"plane":{"kind":"originPlane","plane":"xy"},"sketch":{"points":[
{"id":"pc","x":0,"y":0}],"lines":[],"circles":[{"id":"c","center":"pc","radius":9,"construction":false}],"constraints":[{"id":"k","kind":"fix","refs":["pc"]}]}},
{"id":"f2","type":"extrude","name":"e","component":"root","profile":{"sketch":"f1","region":"c"},"extent":"oneSide","distance":{"value":10,"unit":"mm"},
"operation":"newBody","body":"b1"},{"id":"f3","type":"extrude","name":"g","component":"root","face":{"body":"b1","face":"f2:end"},"extent":"oneSide",
"distance":{"value":5,"unit":"mm"},"operation":"join","body":"b1"}]})";
    protocol::ModelSyncCommand command;
    protocol::parse(protocol::Json{{"revision", 1}, {"document", protocol::Json::parse(text)}, {"purpose", "commit"}}, command);
    model::Model m;
    (void)m.sync(command, kNever);
    std::size_t steps = 0;
    Bytes bytes = m.saveSteps(kNever, steps);
    if (steps < 2) std::fprintf(stderr, "FUZZ SEED BROKEN: %zu steps saved\n", steps);
    return bytes;
}

// Commands about bodies at places (the fields at, aAt and bAt), one per line, for the model of two boxes that readCommands makes.
std::string placeCommands() {
    const std::string here = R"({"move":{"x":0,"y":0,"z":0},"turn":{"x":0,"y":0,"z":0,"w":1}})";
    const std::string there = R"({"move":{"x":6.5,"y":-3,"z":2},"turn":{"x":0,"y":0,"z":0.6,"w":0.8}})";
    const std::string a = R"({"body":"b1","name":"Platte","componentId":"h@1"})", b = R"({"body":"b1","name":"Platte","componentId":"h@2"})";
    const std::string tree = R"("components":[{"id":"root","name":"Teil"},{"id":"h@1","name":"Halter","parent":"root","of":"h","at":)" + here +
                             R"(},{"id":"h@2","name":"Halter","parent":"root","of":"h","placeName":"Halter:2","at":)" + there + "}]";
    std::string out;
    out += R"({"type":"inspect.measure","id":10,"a":{"kind":"body","body":"b1"},"b":{"kind":"bodyFace","face":{"body":"b2","face":"f2:end"}},"aAt":)" + there + ",\"bAt\":" + here + "}\n";
    out += R"({"type":"inspect.interference","id":11,"bodies":["b1","b1","b2"],"touching":true,"at":[)" + here + "," + there + "," + there + "]}\n";
    out += R"({"type":"inspect.sectionProperties","id":12,"bodies":["b1","b1"],"plane":{"point":{"x":0,"y":0,"z":4},"normal":{"x":0,"y":0.6,"z":0.8}},"at":[)" + here + "," + there + "]}\n";
    for (const char* format : {"step", "3mf"})
        out += R"({"type":"export.bodies","id":13,"format":")" + std::string(format) + R"(","bodies":[)" + a + "," + b + "]," + tree + "}\n";
    out += R"({"type":"export.bodies","id":14,"format":"stl","bodies":[{"body":"b1","name":"P","at":)" + here + R"(},{"body":"b1","name":"P","at":)" + there + "}]}\n";
    return out;
}

// Sends every line to an engine of its own; the first one it refuses is the outcome. An answer "internal" is a hole in the checks, so it fails the run.
void readCommands(const Bytes& lines) {
    struct Last : Output {
        std::string header;
        void send(const std::string& h, const std::vector<std::uint8_t>*) override { header = h; }
    } last;
    Engine engine(last, EngineOptions{});
    const auto call = [&](const std::string& message) {
        last.header.clear();
        engine.receive(message, {});
        while (engine.runNext(false)) {
        }
        if (last.header.empty()) throw std::runtime_error("a command got no answer");
        return Json::parse(last.header);
    };
    call(Json{{"type", "hello"}, {"id", 1}, {"protocol", protocol::kVersion}, {"protocolId", protocol::kProtocolId}, {"client", "fuzz"}}.dump());
    static const char* box = R"("component":"root","plane":{"kind":"originPlane","plane":"xy"},"depth":{"value":20,"unit":"mm"},"height":{"value":5,"unit":"mm"},"operation":"newBody")";
    const std::string document = std::string(R"({"format":3,"documentId":"fuzz","settings":{"lengthUnit":"mm"},"nextId":10,"parameters":[],"components":[{"id":"root","name":"Teil","bodies":[)") +
                                 R"({"id":"b1","name":"b1","createdBy":"f1","visible":true},{"id":"b2","name":"b2","createdBy":"f2","visible":true}]}],"timeline":[)" +
                                 R"({"id":"f1","type":"box","name":"f1","center":{"x":0,"y":0},"width":{"value":10,"unit":"mm"},"body":"b1",)" + box + "}," +
                                 R"({"id":"f2","type":"box","name":"f2","center":{"x":30,"y":0},"width":{"value":12,"unit":"mm"},"body":"b2",)" + box + "}]}";
    if (call(R"({"type":"model.sync","id":2,"revision":1,"purpose":"commit","document":)" + document + "}").value("outcome", "") != "ok")
        throw std::runtime_error("the model of the commands is not built: " + last.header);
    std::optional<EngineError> refused;
    for (auto at = lines.begin(); at != lines.end();) {
        const auto end = std::find(at, lines.end(), static_cast<std::uint8_t>('\n'));
        if (at != end) {
            const Json answer = call(std::string(at, end));
            if (answer.value("type", "") == "error") {
                const std::string code = answer.value("code", "");
                if (code == protocol::err::kInternal) throw std::runtime_error("internal error: " + answer.value("message", ""));
                if (!refused) refused.emplace(code, answer.value("message", ""));
            }
        }
        at = end == lines.end() ? end : end + 1;
    }
    if (refused) throw *refused;
}

// One kind of input: its valid file and how it is read.
struct Target {
    std::string name;
    Bytes seed;
    std::function<void(const Bytes&, const CancelCheck&)> read;
};

// ------------------------------------------------------------------------------------------------ the changes

class Mutator {
public:
    // inPlace: only changes that keep the length and the line structure (bit flips, edge bytes, digits replaced by digits), so a format with fixed
    // columns (IGES) gets past its structure check and its parser sees the changes.
    Mutator(std::uint64_t seed, bool inPlace) : rng_(seed), inPlace_(inPlace) {}

    Bytes change(const Bytes& in) {
        Bytes out = in;
        const int steps = 1 + static_cast<int>(below(4));
        if (inPlace_) {
            for (int i = 0; i < steps && !out.empty(); ++i) {
                if (below(2) == 0) sameLengthNumber(out);
                else inPlaceByte(out);
            }
            return out;
        }
        for (int i = 0; i < steps && !out.empty(); ++i) {
            switch (below(7)) {
            case 0: flipBits(out); break;
            case 1: edgeBytes(out); break;
            case 2: cut(out); break;
            case 3: erase(out); break;
            case 4: repeat(out); break;
            case 5: hugeNumber(out); break;
            default: hugeBinaryCount(out); break;
            }
        }
        return out;
    }

private:
    std::size_t below(std::size_t n) { return n == 0 ? 0 : static_cast<std::size_t>(rng_() % n); }

    void flipBits(Bytes& b) {
        const std::size_t n = 1 + below(8);
        for (std::size_t i = 0; i < n; ++i) b[below(b.size())] ^= static_cast<std::uint8_t>(1u << below(8));
    }
    void edgeBytes(Bytes& b) {
        static const std::uint8_t values[] = {0x00, 0xFF, 0x7F, 0x80, '0', '9', '-', '.', 'e', '"', '<', '>', '&', ';', ',', '\n', '\''};
        const std::size_t n = 1 + below(4);
        for (std::size_t i = 0; i < n; ++i) b[below(b.size())] = values[below(sizeof values)];
    }
    void cut(Bytes& b) { b.resize(below(b.size())); }
    void erase(Bytes& b) {
        const std::size_t at = below(b.size());
        const std::size_t n = std::min(b.size() - at, 1 + below(256));
        b.erase(b.begin() + static_cast<std::ptrdiff_t>(at), b.begin() + static_cast<std::ptrdiff_t>(at + n));
    }
    void repeat(Bytes& b) {
        const std::size_t at = below(b.size());
        const std::size_t n = std::min(b.size() - at, 1 + below(512));
        const Bytes part(b.begin() + static_cast<std::ptrdiff_t>(at), b.begin() + static_cast<std::ptrdiff_t>(at + n));
        const std::size_t times = 1 + below(8);
        for (std::size_t i = 0; i < times; ++i) b.insert(b.begin() + static_cast<std::ptrdiff_t>(at), part.begin(), part.end());
    }
    // A run of digits somewhere after a random place becomes a huge or negative number.
    void hugeNumber(Bytes& b) {
        static const char* values[] = {"4294967295", "4294967296", "18446744073709551615", "99999999999999999999999", "-1", "-2147483648", "1e308", "1e-308",
                                       "nan", "inf", "0"};
        std::size_t at = below(b.size());
        while (at < b.size() && !(b[at] >= '0' && b[at] <= '9')) ++at;
        if (at >= b.size()) return;
        std::size_t end = at;
        while (end < b.size() && b[end] >= '0' && b[end] <= '9') ++end;
        const std::string v = values[below(sizeof values / sizeof *values)];
        b.erase(b.begin() + static_cast<std::ptrdiff_t>(at), b.begin() + static_cast<std::ptrdiff_t>(end));
        b.insert(b.begin() + static_cast<std::ptrdiff_t>(at), v.begin(), v.end());
    }
    // Four bytes somewhere become a huge little-endian count (binary STL counts, ZIP sizes and offsets, the shape file's header).
    void hugeBinaryCount(Bytes& b) {
        if (b.size() < 4) return;
        static const std::uint32_t values[] = {0xFFFFFFFFu, 0x7FFFFFFFu, 0x80000000u, 0x00FFFFFFu, 0x10000u, 0u};
        const std::size_t at = below(b.size() - 3);
        const std::uint32_t v = values[below(sizeof values / sizeof *values)];
        for (int k = 0; k < 4; ++k) b[at + static_cast<std::size_t>(k)] = static_cast<std::uint8_t>((v >> (8 * k)) & 0xFF);
    }

    // A byte that is no line end becomes a printable character or a high byte; line ends stay where they are.
    void inPlaceByte(Bytes& b) {
        static const std::uint8_t values[] = {'0', '9', '-', '+', '.', 'E', 'D', 'H', ',', ';', ' ', '\'', 0xE4, 0xFF};
        const std::size_t at = below(b.size());
        if (b[at] == '\n' || b[at] == '\r') return;
        b[at] = values[below(sizeof values)];
    }
    // A run of digits becomes the same number of nines or zeros (huge counts and indices, zero counts), or one digit becomes another.
    void sameLengthNumber(Bytes& b) {
        std::size_t at = below(b.size());
        while (at < b.size() && !(b[at] >= '0' && b[at] <= '9')) ++at;
        if (at >= b.size()) return;
        std::size_t end = at;
        while (end < b.size() && b[end] >= '0' && b[end] <= '9') ++end;
        const std::size_t kind = below(3);
        for (std::size_t i = at; i < end; ++i) b[i] = static_cast<std::uint8_t>(kind == 0 ? '9' : kind == 1 ? '0' : '0' + below(10));
    }

    std::mt19937_64 rng_;
    bool inPlace_;
};

// ------------------------------------------------------------------------------------------------ the watchdog

std::atomic<long long> inputStartedAt{0};  // ms since the start, 0 = none running
std::atomic<bool> running{true};
std::atomic<long> currentInput{0};

long long nowMs(Clock::time_point start) { return std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - start).count(); }

#ifdef _WIN32
// Where another thread of this process stands, one line per frame, to stderr. The process ends right after, so the thread stays stopped.
void printStackOf(HANDLE thread) {
    const HANDLE process = GetCurrentProcess();
    SymSetOptions(SYMOPT_UNDNAME | SYMOPT_DEFERRED_LOADS);
    if (!SymInitialize(process, nullptr, TRUE) || SuspendThread(thread) == static_cast<DWORD>(-1)) return;
    CONTEXT context{};
    context.ContextFlags = CONTEXT_FULL;
    if (!GetThreadContext(thread, &context)) return;
    STACKFRAME64 frame{};
    frame.AddrPC.Offset = context.Rip;
    frame.AddrFrame.Offset = context.Rbp;
    frame.AddrStack.Offset = context.Rsp;
    frame.AddrPC.Mode = frame.AddrFrame.Mode = frame.AddrStack.Mode = AddrModeFlat;
    for (int i = 0; i < 40; ++i) {
        if (!StackWalk64(IMAGE_FILE_MACHINE_AMD64, process, thread, &frame, &context, nullptr, SymFunctionTableAccess64, SymGetModuleBase64, nullptr)) break;
        alignas(SYMBOL_INFO) char buffer[sizeof(SYMBOL_INFO) + 512] = {};
        auto* symbol = reinterpret_cast<SYMBOL_INFO*>(buffer);
        symbol->SizeOfStruct = sizeof(SYMBOL_INFO);
        symbol->MaxNameLen = 511;
        DWORD64 past = 0;
        const bool named = SymFromAddr(process, frame.AddrPC.Offset, &past, symbol) != FALSE;
        IMAGEHLP_MODULE64 module{};
        module.SizeOfStruct = sizeof module;
        const bool known = SymGetModuleInfo64(process, frame.AddrPC.Offset, &module) != FALSE;
        std::fprintf(stderr, "  %s!%s+0x%llx\n", known ? module.ModuleName : "?", named ? symbol->Name : "?", static_cast<unsigned long long>(past));
    }
}
#endif

// This process and all it starts end at the limit instead of taking the memory of the computer. False when the system refuses.
bool limitMemory() {
#ifdef _WIN32
    const HANDLE job = CreateJobObjectW(nullptr, nullptr);  // stays open until the process ends
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_PROCESS_MEMORY | JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    limits.ProcessMemoryLimit = kMostMemory;
    return job && SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits, sizeof limits) && AssignProcessToJobObject(job, GetCurrentProcess());
#else
    return true;
#endif
}

// The most memory this process has had so far, 0 where that is not known.
std::size_t peakMemory() {
#ifdef _WIN32
    PROCESS_MEMORY_COUNTERS counters{};
    if (GetProcessMemoryInfo(GetCurrentProcess(), &counters, sizeof counters)) return counters.PeakPagefileUsage;
#endif
    return 0;
}

std::vector<Target> makeTargets() {
    static const Seeds s;
    const Bytes stl = exporting::writeStl(s.meshes(), kNever);
    const Bytes shapeFile = exchange::writeShapeFile({s.box, BRepPrimAPI_MakeBox(1, 2, 3).Solid()});
    const Bytes history = bytesOf(projectHistory(file::sha256Hex(stl), file::sha256Hex(shapeFile)));
    const Bytes project = file::packProject(history, std::nullopt, {file::MeshFile{file::sha256Hex(stl), stl}, file::MeshFile{file::sha256Hex(shapeFile), shapeFile}}).file;
    const Bytes step = withoutTime(exporting::writeStep(s.cad(), std::string("Fuzz"), kNever));
    const Bytes iges = withoutTime(exporting::writeIges(s.cad(), kNever));
    const auto meshReader = [](const char* format) {
        return [format](const Bytes& b, const CancelCheck& c) { (void)mesh::readMesh(format, b, mesh::ReadLimits::standard(), c); };
    };
    return {
        {"step", step, [](const Bytes& b, const CancelCheck& c) { (void)exchange::readCad(b, c); }},
        {"iges", iges, [](const Bytes& b, const CancelCheck& c) { (void)exchange::readCad(b, c); }},
        {"iges-inplace", iges, [](const Bytes& b, const CancelCheck& c) { (void)exchange::readCad(b, c); }},
        {"3mf", exporting::write3mf(s.meshes(), std::string("Fuzz"), kNever), meshReader("3mf")},
        {"stl-binary", stl, meshReader("stl")},
        {"stl-text", bytesOf(textStl()), meshReader("stl")},
        {"obj", bytesOf(objText()), meshReader("obj")},
        {"project", project, [](const Bytes& b, const CancelCheck&) { (void)file::unpackProject(b); }},
        {"shape", shapeFile, [](const Bytes& b, const CancelCheck&) { (void)exchange::readShapeFile(b); }},
        {"steps", savedSteps(), [](const Bytes& b, const CancelCheck& c) { (void)cache::loadSteps(b, c); }},
        {"detect", step, [](const Bytes& b, const CancelCheck&) { (void)exchange::detectKind(b); }},
        {"places", bytesOf(placeCommands()), [](const Bytes& b, const CancelCheck&) { readCommands(b); }},
        {"places-inplace", bytesOf(placeCommands()), [](const Bytes& b, const CancelCheck&) { readCommands(b); }},
    };
}

// What a child run tells its parent, one line each in the state file: "at <i>" before input i is read, "count <outcome> <n>", "slowest <ms>",
// "failures <n>", and at the end "next <i>" (it stopped after a memory fault at i - 1) or "done".
struct ChildReport {
    long at = -1;
    long next = -1;
    bool done = false;
    long failures = 0;
    long long slowest = 0;
    std::map<std::string, long> outcomes;
};

ChildReport readReport(const std::string& path) {
    ChildReport r;
    std::FILE* in = std::fopen(path.c_str(), "r");
    if (!in) return r;
    char line[512];
    while (std::fgets(line, sizeof line, in)) {
        char word[64] = {0}, name[128] = {0};
        long long n = 0;
        if (std::sscanf(line, "count %127s %lld", name, &n) == 2) r.outcomes[name] += static_cast<long>(n);
        else if (std::sscanf(line, "%63s %lld", word, &n) == 2) {
            const std::string w = word;
            if (w == "at") r.at = static_cast<long>(n);
            else if (w == "next") r.next = static_cast<long>(n);
            else if (w == "failures") r.failures += static_cast<long>(n);
            else if (w == "slowest") r.slowest = std::max(r.slowest, n);
        } else if (std::strncmp(line, "done", 4) == 0) {
            r.done = true;
        }
    }
    std::fclose(in);
    return r;
}

// Writes the child's report and ends the process.
[[noreturn]] void finishChild(std::FILE* state, const std::map<std::string, long>& outcomes, long failures, long long slowest, const std::string& last, int code) {
    for (const auto& [what, n] : outcomes) std::fprintf(state, "count %s %ld\n", what.c_str(), n);
    std::fprintf(state, "failures %ld\nslowest %lld\n%s\n", failures, slowest, last.c_str());
    std::fclose(state);
    std::fflush(stderr);
    std::_Exit(code);
}

// One kind from input `from` up to `to`, in this process. Ends the process at the first memory fault (the memory is no longer trusted), at a hang
// (the watchdog), or at the end.
[[noreturn]] void runChild(const std::string& kind, long from, long to, std::uint64_t seed, const std::string& statePath) {
    Message::DefaultMessenger()->RemovePrinters(STANDARD_TYPE(Message_Printer));
    const std::vector<Target> targets = makeTargets();
    std::size_t t = 0;
    while (t < targets.size() && targets[t].name != kind) ++t;
    if (t == targets.size()) {
        std::fprintf(stderr, "fuzz: no kind %s\n", kind.c_str());
        std::_Exit(2);
    }
    const Target& target = targets[t];
    const bool trace = std::getenv("HC_FUZZ_TRACE") != nullptr;
    const char* dump = std::getenv("HC_FUZZ_DUMP");
    std::FILE* state = std::fopen(statePath.c_str(), "w");
    if (!state) std::_Exit(2);
    const Clock::time_point start = Clock::now();
#ifdef _WIN32
    HANDLE reading = nullptr;
    DuplicateHandle(GetCurrentProcess(), GetCurrentThread(), GetCurrentProcess(), &reading, 0, FALSE, DUPLICATE_SAME_ACCESS);
#endif
    std::thread watchdog([&] {
        while (running) {
            std::this_thread::sleep_for(std::chrono::milliseconds(200));
            const long long at = inputStartedAt.load();
            if (at != 0 && nowMs(start) - at > 3 * std::chrono::duration_cast<std::chrono::milliseconds>(kCap).count()) {
                std::fprintf(stderr, "FUZZ HANG: %s #%ld (seed %llu) ran for more than %lld s\n", kind.c_str(), currentInput.load(), static_cast<unsigned long long>(seed),
                             static_cast<long long>(3 * kCap.count()));
#ifdef _WIN32
                printStackOf(reading);
#endif
                std::fflush(stderr);
                std::_Exit(3);
            }
        }
    });
    watchdog.detach();
    long failures = 0;
    std::map<std::string, long> outcomes;
    long long slowest = 0;
    const auto finish = [&](const std::string& last, int code) { finishChild(state, outcomes, failures, slowest, last, code); };
    if (from == 0) {
        // The unchanged seed must read.
        try {
            target.read(target.seed, kNever);
        } catch (const std::exception& e) {
            std::fprintf(stderr, "FUZZ SEED BROKEN: %s does not read unchanged: %s\n", kind.c_str(), e.what());
            ++failures;
            finish("done", 1);
        }
    }
    Mutator mutator(seed * 1000003ull + t, kind.ends_with("-inplace"));
    for (long i = 0; i < to; ++i) {
        const Bytes input = mutator.change(target.seed);
        if (i < from) continue;  // the same changes as a run from the start
        currentInput = i;
        std::fprintf(state, "at %ld\n", i);
        std::fflush(state);
        const std::string current = kind + " #" + std::to_string(i);
        if (trace) {
            std::fprintf(stderr, "%s (%zu bytes)\n", current.c_str(), input.size());
            std::fflush(stderr);
        }
        if (dump) {
            // HC_FUZZ_DUMP=<folder>: the input that is read now, so a hang or a crash can be looked at afterwards.
            std::FILE* out = std::fopen((std::string(dump) + "/" + kind + "-current.bin").c_str(), "wb");
            if (out) {
                std::fwrite(input.data(), 1, input.size(), out);
                std::fclose(out);
            }
        }
        const std::size_t peakBefore = peakMemory();
        const long long begin = nowMs(start);
        inputStartedAt = begin == 0 ? 1 : begin;
        const Clock::time_point deadline = Clock::now() + kCap;
        const CancelCheck cancelled = [deadline] { return Clock::now() > deadline; };
        bool faulted = false;
        try {
            target.read(input, cancelled);
            ++outcomes["read"];
        } catch (const EngineError& e) {
            if (std::strlen(e.what()) == 0) {
                std::fprintf(stderr, "FUZZ FAIL: %s gave an error without a message (code %s)\n", current.c_str(), e.code().c_str());
                ++failures;
            }
            // A memory fault the guard caught (exchange/fault_guard.hpp) is a clean answer and a finding about the kernel's reader; the
            // next input runs in a fresh process, as the engine starts anew after such an answer.
            faulted = e.detail().find("memory fault") != std::string::npos;
            ++outcomes[faulted ? "memory-fault" : e.code()];
        } catch (const std::exception& e) {
            std::fprintf(stderr, "FUZZ FAIL: %s threw %s: %s\n", current.c_str(), typeid(e).name(), e.what());
            ++failures;
        } catch (...) {
            std::fprintf(stderr, "FUZZ FAIL: %s threw something that is no std::exception\n", current.c_str());
            ++failures;
        }
        inputStartedAt = 0;
        slowest = std::max(slowest, nowMs(start) - begin);
        const std::size_t grown = peakMemory() - peakBefore;
        if (grown > kMostGrowth) {
            std::fprintf(stderr, "FUZZ FAIL: %s (seed %llu) took %zu MB more memory\n", current.c_str(), static_cast<unsigned long long>(seed), grown >> 20);
            ++failures;
        }
        // After a high peak the next one would not be seen.
        if ((faulted || grown > kMostGrowth) && i + 1 < to) finish("next " + std::to_string(i + 1), 4);
    }
    finishChild(state, outcomes, failures, slowest, "done", failures == 0 ? 0 : 1);
}

} // namespace

int main(int argc, char** argv) {
    if (argc == 7 && std::string(argv[1]) == "--child")
        runChild(argv[2], std::strtol(argv[3], nullptr, 10), std::strtol(argv[4], nullptr, 10), std::strtoull(argv[5], nullptr, 10), argv[6]);

    if (!limitMemory()) {
        std::fprintf(stderr, "fuzz: the memory could not be limited\n");
        return 2;
    }
    const long iterations = argc > 1 ? std::strtol(argv[1], nullptr, 10) : 200;
    const std::uint64_t seed = argc > 2 ? std::strtoull(argv[2], nullptr, 10) : 20261214ull;
    const std::string only = argc > 3 ? argv[3] : "";
    const std::string self = argv[0];
    const std::string statePath = (std::filesystem::temp_directory_path() / ("hc-fuzz-state-" + std::to_string(seed) + ".txt")).string();
    const Clock::time_point start = Clock::now();
    const char* kinds[] = {"step", "iges", "iges-inplace", "3mf", "stl-binary", "stl-text", "obj", "project", "shape", "steps", "detect", "places", "places-inplace"};

    long failures = 0;
    long memoryFaults = 0;
    for (const char* kind : kinds) {
        if (!only.empty() && only != kind) continue;
        ChildReport total;
        long from = 0;
        int processes = 0;
        while (from < iterations) {
            std::remove(statePath.c_str());
            std::string command = "\"" + self + "\" --child " + kind + " " + std::to_string(from) + " " + std::to_string(iterations) + " " + std::to_string(seed) + " \"" +
                                  statePath + "\"";
#ifdef _WIN32
            // cmd.exe takes the outer quotes off a command line that starts with a quote.
            command = "\"" + command + "\"";
#endif
            const int code = std::system(command.c_str());
            ++processes;
            const ChildReport r = readReport(statePath);
            for (const auto& [what, n] : r.outcomes) total.outcomes[what] += n;
            total.failures += r.failures;
            total.slowest = std::max(total.slowest, r.slowest);
            if (r.next >= 0) {
                from = r.next;
                continue;
            }
            if (!r.done) {
                // Ended without its report: a crash (or a hang the watchdog ended) at the input it was reading.
                std::fprintf(stderr, "FUZZ FAIL: %s #%ld ended the process (exit code %d)\n", kind, r.at, code);
                // The next child writes its inputs over the one that did it.
                if (const char* dump = std::getenv("HC_FUZZ_DUMP")) {
                    std::error_code ignored;
                    std::filesystem::copy_file(std::string(dump) + "/" + kind + "-current.bin",
                                               std::string(dump) + "/" + kind + "-" + std::to_string(seed) + "-" + std::to_string(r.at) + ".bin",
                                               std::filesystem::copy_options::overwrite_existing, ignored);
                }
                ++total.failures;
                if (r.at < 0) break;
                from = r.at + 1;
                continue;
            }
            break;
        }
        memoryFaults += total.outcomes["memory-fault"];
        failures += total.failures;
        std::printf("%-12s %ld inputs in %d processes, slowest %lld ms:", kind, iterations, processes, total.slowest);
        for (const auto& [what, n] : total.outcomes)
            if (n > 0) std::printf(" %s %ld", what.c_str(), n);
        std::printf("\n");
        std::fflush(stdout);
    }
    std::remove(statePath.c_str());
    std::printf("fuzz: seed %llu, %ld failures, %ld memory faults of the kernel's readers caught, %.1f s\n", static_cast<unsigned long long>(seed), failures,
                memoryFaults, std::chrono::duration<double>(Clock::now() - start).count());
    return failures == 0 ? 0 : 1;
}
