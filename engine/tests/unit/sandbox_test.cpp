// The engine sandbox (src/sandbox): the launcher's rules on every platform, and on Windows real launches: the probe program
// (tests/sandbox_probe_main.cpp) inside the sandbox must not read or write a folder of the user, start a program or open a
// loopback connection; the job's limits hold; the folder rule is added once; the real launcher starts the real engine next
// to it and passes its exit code on; and with a substitute engine (tests/sandbox_fake_engine_main.cpp) the level comes from
// the probe start alone, never from the exit code of the real engine.
#include "sandbox/sandbox_policy.hpp"

#include <doctest/doctest.h>

#include <string>
#include <vector>

using namespace hc::sandbox;

namespace {
constexpr std::uint64_t MiB = 1024ull * 1024ull;
constexpr std::uint64_t GiB = 1024ull * MiB;
} // namespace

TEST_CASE("sandbox launcher arguments: defaults are the strongest setting, only known arguments weaken it") {
    const ParseResult none = parseArguments({});
    REQUIRE(none.options);
    CHECK(none.options->appContainer);
    CHECK(none.options->memoryLimitBytes == 0);

    const ParseResult both = parseArguments({"--memory-mb=4096", "--no-appcontainer"});
    REQUIRE(both.options);
    CHECK_FALSE(both.options->appContainer);
    CHECK(both.options->memoryLimitBytes == 4096 * MiB);

    const ParseResult lowest = parseArguments({"--memory-mb=256"});
    REQUIRE(lowest.options);
    CHECK(lowest.options->memoryLimitBytes == 256 * MiB);

    for (const char* bad : {"--memory-mb=", "--memory-mb=abc", "--memory-mb=255", "--memory-mb=1048577", "--memory-mb=12x", "--memory-mb=-5"}) {
        CAPTURE(bad);
        const ParseResult r = parseArguments({bad});
        CHECK_FALSE(r.options);
        CHECK(r.problem.find("--memory-mb") != std::string::npos);
    }
    const ParseResult remove = parseArguments({"--delete-profile"});
    REQUIRE(remove.options);
    CHECK(remove.options->deleteProfile);
    CHECK_FALSE(remove.options->installed);
    CHECK_FALSE(parseArguments({"--delete-profile", "--no-appcontainer"}).options);
    CHECK_FALSE(parseArguments({"--delete-profile", "--memory-mb=1024"}).options);

    // Development and test runs use their own profile; only the installed program says --installed (also for the uninstall).
    CHECK_FALSE(none.options->installed);
    const ParseResult installed = parseArguments({"--installed"});
    REQUIRE(installed.options);
    CHECK(installed.options->installed);
    CHECK_FALSE(installed.options->deleteProfile);
    const ParseResult uninstall = parseArguments({"--delete-profile", "--installed"});
    REQUIRE(uninstall.options);
    CHECK(uninstall.options->deleteProfile);
    CHECK(uninstall.options->installed);

    // The engine path is never an argument: anything else is refused.
    CHECK(parseArguments({}).options->program == Program::Engine);
    CHECK(parseArguments({"--program=engine"}).options->program == Program::Engine);
    CHECK(parseArguments({"--program=render", "--memory-mb=4096"}).options->program == Program::Render);
    for (const char* bad : {"--program", "--program=", "--program=Render", "--program=cmd.exe", "--program=render.exe", "--program=..\\render", "--program=C:\\x.exe"})
        CHECK_FALSE(parseArguments({bad}).options);
    CHECK_FALSE(parseArguments({"--delete-profile", "--program=render"}).options);
    const ParseResult path = parseArguments({"C:\\Windows\\System32\\cmd.exe"});
    CHECK_FALSE(path.options);
    CHECK(path.problem.find("unknown argument") != std::string::npos);
}

TEST_CASE("sandbox memory limit: three quarters of the memory, at least 2 GiB or all of a smaller computer") {
    CHECK(defaultMemoryLimit(16 * GiB) == 12 * GiB);
    CHECK(defaultMemoryLimit(64 * GiB) == 48 * GiB);
    CHECK(defaultMemoryLimit(2 * GiB) == 2 * GiB);
    CHECK(defaultMemoryLimit(3 * GiB) == 9 * GiB / 4);
    CHECK(defaultMemoryLimit(1 * GiB) == 1 * GiB);
    CHECK(defaultMemoryLimit(0) == 2 * GiB);
    CHECK(defaultMemoryLimit(100 * MiB) == kMinMemoryMb * MiB);
}

TEST_CASE("sandbox names: container names from the product name, one for the installed program and one for development") {
    CHECK(containerName(true) == "HalfCube.Engine");
    CHECK(containerName(false) == "HalfCube.Engine.Dev");
    CHECK(containerName(true, Program::Render) == "HalfCube.Render");
    CHECK(containerName(false, Program::Render) == "HalfCube.Render.Dev");
    CHECK(validContainerName(containerName(false, Program::Render)));
    CHECK(validContainerName(containerName(true)));
    CHECK(validContainerName(containerName(false)));
    CHECK(validContainerName("a"));
    CHECK_FALSE(validContainerName(""));
    CHECK_FALSE(validContainerName(std::string(65, 'a')));
    CHECK_FALSE(validContainerName("Half\\Cube"));
    CHECK_FALSE(validContainerName("Half/Cube"));
    CHECK(levelName(Level::Lpac) == "lpac");
    CHECK(levelName(Level::AppContainer) == "appcontainer");
    CHECK(levelName(Level::LowIntegrity) == "low-integrity");
    CHECK(levelName(Level::JobOnly) == "job-only");
}

#ifdef _WIN32

#include "core/frame.hpp"
#include "export/export.hpp"
#include "generated/protocol.hpp"
#include "sandbox/sandbox_win.hpp"

#include <BRepPrimAPI_MakeBox.hxx>

#include <aclapi.h>
#include <sddl.h>
#include <winsock2.h>
#include <ws2tcpip.h>

#include <algorithm>
#include <atomic>
#include <cstdio>
#include <filesystem>
#include <random>
#include <thread>

namespace {

std::wstring testFolder() {
    std::wstring path(MAX_PATH, L'\0');
    const DWORD n = GetModuleFileNameW(nullptr, path.data(), static_cast<DWORD>(path.size()));
    path.resize(n);
    return path.substr(0, path.find_last_of(L"\\/"));
}

/** A fresh folder inside the user's temp folder (part of the user's profile, readable and writable for the user only). */
std::filesystem::path userFolder() {
    std::random_device rd;
    const auto dir = std::filesystem::temp_directory_path() / ("halfcube-sandbox-test-" + std::to_string(rd()) + std::to_string(rd()));
    std::filesystem::create_directories(dir);
    return dir;
}

struct Pipe {
    HANDLE read = nullptr;
    HANDLE write = nullptr;
    Pipe() { REQUIRE(CreatePipe(&read, &write, nullptr, 0)); }  // not inheritable; launch() marks the child's ends
    ~Pipe() {
        if (read) CloseHandle(read);
        if (write) CloseHandle(write);
    }
    void closeRead() {
        CloseHandle(read);
        read = nullptr;
    }
    void closeWrite() {
        CloseHandle(write);
        write = nullptr;
    }
};

std::string readLine(HANDLE h) {
    std::string line;
    char c = 0;
    DWORD got = 0;
    while (ReadFile(h, &c, 1, &got, nullptr) && got == 1 && c != '\n') line += c;
    if (!line.empty() && line.back() == '\r') line.pop_back();
    return line;
}

std::string readAll(HANDLE h) {
    std::string text;
    char buffer[4096];
    DWORD got = 0;
    while (ReadFile(h, buffer, sizeof buffer, &got, nullptr) && got > 0) text.append(buffer, got);
    return text;
}

/** A loopback listener on a free port; the probe's connect would succeed if the sandbox let it through. */
struct Listener {
    SOCKET s = INVALID_SOCKET;
    int port = 0;
    Listener() {
        WSADATA data{};
        REQUIRE(WSAStartup(MAKEWORD(2, 2), &data) == 0);
        s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
        REQUIRE(s != INVALID_SOCKET);
        sockaddr_in a{};
        a.sin_family = AF_INET;
        a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
        REQUIRE(bind(s, reinterpret_cast<const sockaddr*>(&a), sizeof a) == 0);
        REQUIRE(listen(s, 4) == 0);
        int len = sizeof a;
        REQUIRE(getsockname(s, reinterpret_cast<sockaddr*>(&a), &len) == 0);
        port = ntohs(a.sin_port);
    }
    ~Listener() {
        closesocket(s);
        WSACleanup();
    }
};

struct ProbeRun {
    Launched launched;
    std::string line;
    DWORD exitCode = 0;
};

/** Starts the probe program in the sandbox with the probe folder and port in the environment it inherits. */
ProbeRun runProbeSandboxed(const LaunchOptions& options, const std::filesystem::path& dir, int port, Level strongest = Level::Lpac) {
    SetEnvironmentVariableW(L"HALFCUBE_TEST_SANDBOX_PROBE", dir.wstring().c_str());
    SetEnvironmentVariableW(L"HALFCUBE_TEST_SANDBOX_PROBE_PORT", std::to_wstring(port).c_str());
    Pipe in, out, err;
    ProbeRun run;
    run.launched = launch(testFolder() + L"\\halfcube-sandbox-probe-tests.exe", options, {in.read, out.write, err.write}, strongest);
    SetEnvironmentVariableW(L"HALFCUBE_TEST_SANDBOX_PROBE", nullptr);
    SetEnvironmentVariableW(L"HALFCUBE_TEST_SANDBOX_PROBE_PORT", nullptr);
    for (const std::string& note : run.launched.notes) MESSAGE(note);
    REQUIRE_MESSAGE(run.launched.ok, run.launched.error);
    in.closeRead();
    out.closeWrite();
    err.closeWrite();
    run.line = readLine(out.read);
    in.closeWrite();  // the probe reads its input to the end, then exits
    REQUIRE(WaitForSingleObject(run.launched.process, 10000) == WAIT_OBJECT_0);
    GetExitCodeProcess(run.launched.process, &run.exitCode);
    const std::string stderrText = readAll(err.read);
    if (!stderrText.empty()) MESSAGE("probe stderr: " << stderrText);
    return run;
}

void closeLaunched(Launched& l) {
    if (l.process) CloseHandle(l.process);
    if (l.job) CloseHandle(l.job);
    l.process = l.job = nullptr;
}

bool has(const std::string& line, const std::string& part) { return line.find(part) != std::string::npos; }

/**
 * probe-packages.txt: readable by the user and by ALL APPLICATION PACKAGES only (as Windows' own folders are). A normal
 * AppContainer may read it, a less privileged one (LPAC) may not: the probe's "packages=" tells the two apart.
 */
void writePackagesFile(const std::filesystem::path& dir) {
    const std::wstring file = (dir / L"probe-packages.txt").wstring();
    { std::FILE* f = _wfopen(file.c_str(), L"wb"); REQUIRE(f); std::fputs("x", f); std::fclose(f); }
    PSECURITY_DESCRIPTOR sd = nullptr;
    REQUIRE(ConvertStringSecurityDescriptorToSecurityDescriptorW(L"D:P(A;;FA;;;OW)(A;;FR;;;S-1-15-2-1)", SDDL_REVISION_1, &sd, nullptr));
    REQUIRE(SetFileSecurityW(file.c_str(), DACL_SECURITY_INFORMATION, sd));
    LocalFree(sd);
}

/** Reads exactly `n` bytes; false when the stream ended first. */
bool readExactly(HANDLE h, void* to, std::size_t n) {
    auto* at = static_cast<char*>(to);
    while (n > 0) {
        DWORD got = 0;
        if (!ReadFile(h, at, static_cast<DWORD>(std::min<std::size_t>(n, 1u << 20)), &got, nullptr) || got == 0) return false;
        at += got;
        n -= got;
    }
    return true;
}

/** The JSON header of the next frame the engine writes (its payload is read and dropped); empty when the stream ended or broke. */
std::string readFrameHeader(HANDLE h) {
    std::uint8_t prefixBytes[hc::frame::kPrefixBytes];
    if (!readExactly(h, prefixBytes, sizeof prefixBytes)) return {};
    const hc::frame::Prefix prefix = hc::frame::decodePrefix(prefixBytes);
    if (!hc::frame::checkPrefix(prefix).empty()) return {};
    std::string header(prefix.headerBytes, '\0');
    std::vector<char> payload(prefix.payloadBytes);
    if (!readExactly(h, header.data(), header.size()) || !readExactly(h, payload.data(), payload.size())) return {};
    return header;
}

} // namespace

TEST_CASE("sandbox (Windows): levels step down in order, and only loader failures count as such") {
    CHECK(weakerLevel(Level::Lpac) == Level::AppContainer);
    CHECK(weakerLevel(Level::AppContainer) == Level::LowIntegrity);
    CHECK(weakerLevel(Level::LowIntegrity) == Level::JobOnly);
    CHECK_FALSE(weakerLevel(Level::JobOnly));
    CHECK(isLoaderFailure(0xC0000135));
    CHECK(isLoaderFailure(0xC0000142));
    CHECK(isLoaderFailure(0xC0000022));
    CHECK_FALSE(isLoaderFailure(0));
    CHECK_FALSE(isLoaderFailure(3));
    CHECK_FALSE(isLoaderFailure(0xC0000005));
}

TEST_CASE("sandbox (Windows): in the LPAC the engine can neither read nor write the user's files, start a program nor connect") {
    const auto dir = userFolder();
    { std::FILE* f = _wfopen((dir / L"probe-secret.txt").c_str(), L"wb"); REQUIRE(f); std::fputs("secret", f); std::fclose(f); }
    writePackagesFile(dir);
    Listener listener;
    ProbeRun run = runProbeSandboxed({}, dir, listener.port);
    CAPTURE(run.line);
    CHECK(run.launched.level == Level::Lpac);
    CHECK(has(run.line, "appcontainer=yes"));
    CHECK(has(run.line, "packages=denied"));
    CHECK(has(run.line, "integrity=low"));
    CHECK(has(run.line, "job=yes"));
    CHECK(has(run.line, "read=denied"));
    CHECK(has(run.line, "write=denied"));
    CHECK(has(run.line, "spawn=denied"));
    CHECK(has(run.line, "connect=denied"));
    CHECK_FALSE(std::filesystem::exists(dir / L"probe-written.txt"));
    CHECK(run.exitCode == 0);
    closeLaunched(run.launched);
    std::filesystem::remove_all(dir);
}

TEST_CASE("sandbox (Windows): the normal AppContainer level keeps the user's files, programs and the network away too") {
    const auto dir = userFolder();
    { std::FILE* f = _wfopen((dir / L"probe-secret.txt").c_str(), L"wb"); REQUIRE(f); std::fputs("secret", f); std::fclose(f); }
    writePackagesFile(dir);
    Listener listener;
    ProbeRun run = runProbeSandboxed({}, dir, listener.port, Level::AppContainer);
    CAPTURE(run.line);
    CHECK(run.launched.level == Level::AppContainer);
    CHECK(has(run.line, "appcontainer=yes"));
    CHECK(has(run.line, "integrity=low"));
    CHECK(has(run.line, "read=denied"));
    CHECK(has(run.line, "write=denied"));
    CHECK(has(run.line, "spawn=denied"));
    CHECK(has(run.line, "connect=denied"));
    // What it can and the LPAC cannot: read what Windows grants ALL APPLICATION PACKAGES.
    CHECK(has(run.line, "packages=allowed"));
    closeLaunched(run.launched);
    std::filesystem::remove_all(dir);
}

TEST_CASE("sandbox (Windows): the low-integrity fallback cannot write the user's files or start a program") {
    const auto dir = userFolder();
    { std::FILE* f = _wfopen((dir / L"probe-secret.txt").c_str(), L"wb"); REQUIRE(f); std::fputs("secret", f); std::fclose(f); }
    LaunchOptions options;
    options.appContainer = false;
    ProbeRun run = runProbeSandboxed(options, dir, 0);
    CAPTURE(run.line);
    CHECK(run.launched.level == Level::LowIntegrity);
    CHECK(has(run.line, "appcontainer=no"));
    CHECK(has(run.line, "integrity=low"));
    CHECK(has(run.line, "job=yes"));
    CHECK(has(run.line, "write=denied"));
    CHECK(has(run.line, "spawn=denied"));
    // What this level does not stop (and why the AppContainer comes first): reading what the user can read.
    CHECK(has(run.line, "read=allowed"));
    CHECK_FALSE(std::filesystem::exists(dir / L"probe-written.txt"));
    closeLaunched(run.launched);
    std::filesystem::remove_all(dir);
}

TEST_CASE("sandbox (Windows): the job holds the limits and ends the process when its last handle closes") {
    LaunchOptions options;
    options.memoryLimitBytes = 512 * MiB;
    Pipe in, out, err;
    Launched l = launch(testFolder() + L"\\halfcube-sandbox-probe-tests.exe", options, {in.read, out.write, err.write});
    REQUIRE_MESSAGE(l.ok, l.error);
    CHECK(l.memoryLimitBytes == 512 * MiB);

    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
    REQUIRE(QueryInformationJobObject(l.job, JobObjectExtendedLimitInformation, &limits, sizeof limits, nullptr));
    const DWORD flags = limits.BasicLimitInformation.LimitFlags;
    CHECK((flags & JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE) != 0);
    CHECK((flags & JOB_OBJECT_LIMIT_ACTIVE_PROCESS) != 0);
    CHECK((flags & JOB_OBJECT_LIMIT_PROCESS_MEMORY) != 0);
    CHECK((flags & JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION) != 0);
    CHECK(limits.BasicLimitInformation.ActiveProcessLimit == 1);
    CHECK(limits.ProcessMemoryLimit == 512 * MiB);
    JOBOBJECT_BASIC_UI_RESTRICTIONS ui{};
    REQUIRE(QueryInformationJobObject(l.job, JobObjectBasicUIRestrictions, &ui, sizeof ui, nullptr));
    CHECK((ui.UIRestrictionsClass & JOB_OBJECT_UILIMIT_HANDLES) != 0);
    CHECK((ui.UIRestrictionsClass & JOB_OBJECT_UILIMIT_READCLIPBOARD) != 0);
    CHECK((ui.UIRestrictionsClass & JOB_OBJECT_UILIMIT_WRITECLIPBOARD) != 0);
    CHECK((ui.UIRestrictionsClass & JOB_OBJECT_UILIMIT_DESKTOP) != 0);

    // The probe waits for the end of its input, which never comes: only closing the job ends it.
    in.closeRead();
    out.closeWrite();
    err.closeWrite();
    CHECK(WaitForSingleObject(l.process, 300) == WAIT_TIMEOUT);
    CloseHandle(l.job);
    l.job = nullptr;
    CHECK(WaitForSingleObject(l.process, 5000) == WAIT_OBJECT_0);
    closeLaunched(l);
}

TEST_CASE("sandbox (Windows): the picture program has no window system, so it can neither copy the screen nor listen to the keyboard") {
    for (const Program program : kPrograms) {
        LaunchOptions options;
        options.program = program;
        Pipe in, out, err;
        Launched l = launch(testFolder() + L"\\halfcube-sandbox-probe-tests.exe", options, {in.read, out.write, err.write});
        REQUIRE_MESSAGE(l.ok, l.error);
        CHECK(l.level == Level::Lpac);
        PROCESS_MITIGATION_SYSTEM_CALL_DISABLE_POLICY policy{};
        REQUIRE(GetProcessMitigationPolicy(l.process, ProcessSystemCallDisablePolicy, &policy, sizeof policy));
        CHECK((policy.DisallowWin32kSystemCalls != 0) == (program == Program::Render));
        // It starts and works all the same.
        in.closeRead();
        out.closeWrite();
        err.closeWrite();
        CHECK(has(readLine(out.read), "appcontainer=yes"));
        in.closeWrite();
        CHECK(WaitForSingleObject(l.process, 10000) == WAIT_OBJECT_0);
        closeLaunched(l);
    }
}

TEST_CASE("sandbox (Windows): the engine folder gets the package read rule once, and files that lack it get it too") {
    const auto dir = userFolder();
    { std::FILE* f = _wfopen((dir / L"a.dll").c_str(), L"wb"); REQUIRE(f); std::fclose(f); }
    CHECK_FALSE(folderAccessGranted(dir.wstring()));
    CHECK(grantFolderAccess(dir.wstring()).empty());
    CHECK(folderAccessGranted(dir.wstring()));
    // A second call finds the rule and changes nothing.
    auto aceCount = [&](const std::filesystem::path& p) {
        PACL acl = nullptr;
        PSECURITY_DESCRIPTOR sd = nullptr;
        REQUIRE(GetNamedSecurityInfoW(p.wstring().c_str(), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, nullptr, nullptr, &acl, nullptr, &sd) == ERROR_SUCCESS);
        const WORD n = acl->AceCount;
        LocalFree(sd);
        return n;
    };
    const WORD before = aceCount(dir);
    CHECK(grantFolderAccess(dir.wstring()).empty());
    CHECK(aceCount(dir) == before);
    // A file that came with its own explicit rules (as a tool that rewrites a file in place leaves it) lacks the inherited
    // rule; the next grant pushes the folder's rules down again.
    const std::wstring file = (dir / L"a.dll").wstring();
    PSECURITY_DESCRIPTOR plain = nullptr;
    REQUIRE(ConvertStringSecurityDescriptorToSecurityDescriptorW(L"D:(A;;FA;;;OW)", SDDL_REVISION_1, &plain, nullptr));
    // SetFileSecurity writes the DACL as it is: no inherited ACEs are added (SetNamedSecurityInfo would add them).
    REQUIRE(SetFileSecurityW(file.c_str(), DACL_SECURITY_INFORMATION, plain));
    LocalFree(plain);
    CHECK_FALSE(folderAccessGranted(dir.wstring()));
    CHECK(grantFolderAccess(dir.wstring()).empty());
    CHECK(folderAccessGranted(dir.wstring()));
    std::filesystem::remove_all(dir);
}

TEST_CASE("sandbox (Windows): the AppContainer profile is created once and removed for the uninstall") {
    const std::string name = "HalfCube.Engine.UnitTest";
    REQUIRE(deleteProfile(name).empty());
    CHECK_FALSE(profileExists(name));
    CHECK(ensureProfile(name).empty());
    CHECK(profileExists(name));
    CHECK(ensureProfile(name).empty());  // already there: no error
    CHECK(deleteProfile(name).empty());
    CHECK_FALSE(profileExists(name));
    CHECK(deleteProfile(name).empty());  // gone already: no error
    CHECK_FALSE(ensureProfile("bad/name").empty());
}

namespace {

struct LauncherRun {
    DWORD code = 0;
    std::string out;
    std::string err;
    /** After the launcher ended, a write to its stdin still found a reader (something kept reading the input). */
    bool inputStillRead = false;
};

/**
 * Starts a launcher the way the desktop does (stdin, stdout and stderr are pipes), writes `input`, and closes stdin when
 * `closeInput` is set; otherwise the input stays open, as the desktop keeps it while the engine lives. `fakeMode` goes to
 * HALFCUBE_TEST_FAKE_ENGINE for a substitute engine.
 */
LauncherRun runLauncher(const std::wstring& exe, const std::wstring& arguments, const std::string& input = {}, bool closeInput = true,
                        const char* fakeMode = nullptr) {
    Pipe in, out, err;
    SetHandleInformation(in.read, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT);
    SetHandleInformation(out.write, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT);
    SetHandleInformation(err.write, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT);
    std::wstring commandLine = L"\"" + exe + L"\"" + (arguments.empty() ? L"" : L" " + arguments);
    STARTUPINFOW si{};
    si.cb = sizeof si;
    si.dwFlags = STARTF_USESTDHANDLES;
    si.hStdInput = in.read;
    si.hStdOutput = out.write;
    si.hStdError = err.write;
    PROCESS_INFORMATION pi{};
    SetEnvironmentVariableA("HALFCUBE_TEST_FAKE_ENGINE", fakeMode);
    const BOOL started = CreateProcessW(exe.c_str(), commandLine.data(), nullptr, nullptr, TRUE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi);
    SetEnvironmentVariableA("HALFCUBE_TEST_FAKE_ENGINE", nullptr);
    REQUIRE(started);
    in.closeRead();
    out.closeWrite();
    err.closeWrite();
    if (!input.empty()) {
        DWORD written = 0;
        CHECK(WriteFile(in.write, input.data(), static_cast<DWORD>(input.size()), &written, nullptr));
    }
    if (closeInput) in.closeWrite();
    LauncherRun run;
    REQUIRE(WaitForSingleObject(pi.hProcess, 30000) == WAIT_OBJECT_0);
    GetExitCodeProcess(pi.hProcess, &run.code);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    if (!closeInput) {
        DWORD written = 0;
        run.inputStillRead = WriteFile(in.write, "rest", 4, &written, nullptr) != FALSE;
        in.closeWrite();
    }
    run.out = readAll(out.read);
    run.err = readAll(err.read);
    return run;
}

std::size_t count(const std::string& text, const std::string& part) {
    std::size_t n = 0;
    for (std::size_t at = text.find(part); at != std::string::npos; at = text.find(part, at + part.size())) ++n;
    return n;
}

/** A copy of the real launcher with the substitute engine as halfcube-engine.exe next to it, in a folder of the user. */
struct FakeInstall {
    std::filesystem::path dir = userFolder();
    std::wstring launcher = (dir / L"halfcube-engine-sandbox.exe").wstring();
    FakeInstall() {
        const std::filesystem::path bin(testFolder());
        std::filesystem::copy_file(bin / L"halfcube-engine-sandbox.exe", dir / L"halfcube-engine-sandbox.exe");
        std::filesystem::copy_file(bin / L"halfcube-sandbox-fake-engine-tests.exe", dir / L"halfcube-engine.exe");
    }
    ~FakeInstall() {
        std::error_code ignored;
        std::filesystem::remove_all(dir, ignored);
    }
};

} // namespace

TEST_CASE("sandbox (Windows): the launcher starts the real engine next to it and passes its exit code on") {
    // Started like the desktop starts it: stdin, stdout and stderr are pipes. Closing stdin at once lets the engine end
    // with code 0 (end of input), after it loaded every DLL inside the AppContainer.
    const std::wstring exe = testFolder() + L"\\halfcube-engine-sandbox.exe";
    LauncherRun run = runLauncher(exe, L"");
    CAPTURE(run.err);
    CHECK(run.code == 0);
    CHECK(has(run.err, "halfcube-engine-sandbox: level lpac pid "));
    CHECK(has(run.err, " probe-ms "));
    CHECK(count(run.err, "halfcube-engine-sandbox: level ") == 1);

    run = runLauncher(exe, L"--no-appcontainer --memory-mb=1024");
    CHECK(run.code == 0);
    CHECK(has(run.err, "halfcube-engine-sandbox: level low-integrity pid "));
    CHECK(has(run.err, "memory-mb 1024"));

    run = runLauncher(exe, L"--bogus");
    CHECK(run.code == static_cast<DWORD>(kExitBadArguments));
    CHECK(has(run.err, "unknown argument \"--bogus\""));
}

TEST_CASE("sandbox (Windows): the probe start sees NUL, not the caller's handles, and finds the strongest level that loads") {
    const std::wstring probeExe = testFolder() + L"\\halfcube-sandbox-probe-tests.exe";
    const Probed strongest = probe(probeExe, {});
    for (const std::string& note : strongest.notes) MESSAGE(note);
    REQUIRE_MESSAGE(strongest.ok, strongest.error);
    CHECK(strongest.level == Level::Lpac);
    CHECK(strongest.notes.empty());
    CHECK(strongest.milliseconds > 0);
    MESSAGE("probe start at lpac: " << strongest.milliseconds << " ms");

    LaunchOptions low;
    low.appContainer = false;
    const Probed lowered = probe(probeExe, low);
    REQUIRE_MESSAGE(lowered.ok, lowered.error);
    CHECK(lowered.level == Level::LowIntegrity);
}

TEST_CASE("sandbox (Windows): an engine that reads its input and then fakes a loader failure is not started again weaker (H1)") {
    // The relaunch attack: the probe (input NUL) ends normally, so the level is lpac; the real engine reads the first byte of
    // the desktop's data and ends with STATUS_DLL_NOT_FOUND. The launcher must pass that on as the engine's exit code (a crash
    // for the desktop) and must not start a second engine on the same pipes.
    FakeInstall fake;
    const LauncherRun run = runLauncher(fake.launcher, L"", "frame-1\nframe-2\nframe-3\n", false, "read-then-loader");
    CAPTURE(run.err);
    CHECK(run.code == 0xC0000135);
    CHECK(count(run.err, "halfcube-engine-sandbox: level ") == 1);
    CHECK(has(run.err, "halfcube-engine-sandbox: level lpac pid "));
    CHECK_FALSE(has(run.err, "probing level"));
    CHECK_FALSE(has(run.err, "again"));
    // Nobody reads the rest of the input once that engine is gone: the launcher closed its copy and started no other engine.
    CHECK_FALSE(run.inputStillRead);

    // The same with the fallback switch: still exactly one start at the probed level, no job-only at the end.
    const LauncherRun low = runLauncher(fake.launcher, L"--no-appcontainer", "frame-1\n", false, "read-then-loader");
    CAPTURE(low.err);
    CHECK(low.code == 0xC0000135);
    CHECK(count(low.err, "halfcube-engine-sandbox: level ") == 1);
    CHECK(has(low.err, "halfcube-engine-sandbox: level low-integrity pid "));
    CHECK_FALSE(has(low.err, "job-only"));
    CHECK_FALSE(low.inputStillRead);
}

TEST_CASE("sandbox (Windows): a level whose probe start dies while loading is skipped at probe time, the real engine gets the next one") {
    FakeInstall fake;
    // Windows refuses the engine in a less privileged AppContainer only: the probe moves on to the normal AppContainer.
    LauncherRun run = runLauncher(fake.launcher, L"", "hello", true, "loader-in-lpac");
    CAPTURE(run.err);
    CHECK(run.code == 0);
    CHECK(has(run.err, "the probe start ended while Windows loaded the engine at level lpac (0xC0000135); probing level appcontainer"));
    CHECK(count(run.err, "halfcube-engine-sandbox: level ") == 1);
    CHECK(has(run.err, "halfcube-engine-sandbox: level appcontainer pid "));
    // The real engine got the whole input, once.
    CHECK(has(run.out, "fake-engine appcontainer=yes lpac=no bytes=5"));

    // Refused in every AppContainer: low integrity, and the probe said why for both.
    run = runLauncher(fake.launcher, L"", "hello", true, "loader-in-appcontainer");
    CAPTURE(run.err);
    CHECK(run.code == 0);
    CHECK(has(run.err, "at level lpac (0xC0000135); probing level appcontainer"));
    CHECK(has(run.err, "at level appcontainer (0xC0000135); probing level low-integrity"));
    CHECK(count(run.err, "halfcube-engine-sandbox: level ") == 1);
    CHECK(has(run.err, "halfcube-engine-sandbox: level low-integrity pid "));
    CHECK(has(run.out, "fake-engine appcontainer=no lpac=no bytes=5"));
}

namespace {

/** One start of the probe program with every handle on NUL, waited for: the level it ran at, or why it did not start. */
std::string startOnNul(const LaunchOptions& options, bool afterProbe, std::string* notes = nullptr) {
    const HANDLE nul = CreateFileW(L"NUL", GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, 0, nullptr);
    Launched l = launch(testFolder() + L"\\halfcube-sandbox-probe-tests.exe", options, {nul, nul, nul}, Level::Lpac, afterProbe);
    CloseHandle(nul);
    if (notes)
        for (const std::string& note : l.notes) *notes += note + "\n";
    if (!l.ok) return l.error;
    const bool ended = WaitForSingleObject(l.process, 10000) == WAIT_OBJECT_0;
    DWORD code = 1;
    GetExitCodeProcess(l.process, &code);
    CloseHandle(l.process);
    CloseHandle(l.job);
    return ended && code == 0 ? std::string(levelName(l.level)) : "ended with " + std::to_string(code);
}

/** Another program that has a file open without sharing it (a virus scanner, a copy still being written), until close(). */
struct HeldFile {
    HANDLE h;
    explicit HeldFile(const std::filesystem::path& file)
        : h(CreateFileW(file.wstring().c_str(), GENERIC_READ, 0, nullptr, OPEN_EXISTING, 0, nullptr)) {
        REQUIRE(h != INVALID_HANDLE_VALUE);
    }
    ~HeldFile() { close(); }
    void close() {
        if (h != INVALID_HANDLE_VALUE) CloseHandle(h);
        h = INVALID_HANDLE_VALUE;
    }
};

} // namespace

// The tests below use a profile of their own, so they never take away the one other test runs on this computer are using.

TEST_CASE("sandbox (Windows): a profile that is deleted between the probe and the real start is created again, the level stays") {
    LaunchOptions options;
    options.container = "HalfCube.Engine.UnitTest.Gone";
    for (const bool afterProbe : {true, false}) {
        CAPTURE(afterProbe);
        REQUIRE(ensureProfile(options.container).empty());
        CHECK(startOnNul(options, afterProbe) == "lpac");
        REQUIRE(deleteProfile(options.container).empty());
        std::string notes;
        CHECK(startOnNul(options, afterProbe, &notes) == "lpac");
        // The real start says what it met: the call, the error and that it worked in the end.
        if (afterProbe) CHECK(has(notes, "lpac started after 1 more try, before that CreateProcess failed: 2 ERROR_FILE_NOT_FOUND"));
    }
    CHECK(deleteProfile(options.container).empty());
}

TEST_CASE("sandbox (Windows): many starts at once while the profile comes and goes all run at the strongest level") {
    LaunchOptions options;
    options.container = "HalfCube.Engine.UnitTest.Busy";
    std::vector<std::string> results[4];
    std::atomic<bool> done{false};
    std::thread deleter([&] {
        while (!done) {
            deleteProfile(options.container);
            Sleep(40);
        }
    });
    std::vector<std::thread> starters;
    for (std::vector<std::string>& mine : results)
        starters.emplace_back([&mine, &options] {
            for (int i = 0; i < 25; ++i) mine.push_back(startOnNul(options, i % 2 == 0));
        });
    for (std::thread& t : starters) t.join();
    done = true;
    deleter.join();
    for (const std::vector<std::string>& mine : results) {
        CHECK(mine.size() == 25);
        for (const std::string& result : mine) CHECK(result == "lpac");
    }
    CHECK(deleteProfile(options.container).empty());
}

TEST_CASE("sandbox (Windows): a program file that another process holds is waited for, and never answered with a weaker level") {
    FakeInstall fake;
    const std::filesystem::path engine = fake.dir / L"halfcube-engine.exe";
    CHECK(runLauncher(fake.launcher, L"").code == 0);
    {
        HeldFile held(engine);
        std::thread release([&] {
            Sleep(250);
            held.close();
        });
        const LauncherRun run = runLauncher(fake.launcher, L"");
        release.join();
        CAPTURE(run.err);
        CHECK(run.code == 0);
        CHECK(has(run.err, "halfcube-engine-sandbox: level lpac pid "));
        CHECK(has(run.err, "before that CreateProcess failed: 32 ERROR_SHARING_VIOLATION"));
    }
    std::string failed;
    {
        HeldFile held(engine);
        const LauncherRun run = runLauncher(fake.launcher, L"");
        CHECK(run.code == static_cast<DWORD>(kExitStartFailed));
        CHECK(has(run.err, "the program could not be started (halfcube-engine.exe) at level lpac: CreateProcess failed: 32 ERROR_SHARING_VIOLATION"));
        failed = run.err;
    }
    std::filesystem::remove(engine);
    const LauncherRun missing = runLauncher(fake.launcher, L"");
    CHECK(missing.code == static_cast<DWORD>(kExitStartFailed));
    CHECK(has(missing.err, "the program could not be started (halfcube-engine.exe) at level lpac: the program file is missing"));
    failed += missing.err;
    CAPTURE(failed);
    // No other level was tried, and the lines, which go into problem reports, name no folder.
    for (const char* never : {"appcontainer", "low-integrity", "job-only", "halfcube-sandbox-test-", ":\\"}) {
        CAPTURE(never);
        CHECK_FALSE(has(failed, never));
    }
}

TEST_CASE("sandbox (Windows): the real engine reads an IGES file at every level (the reader opens the engine's own pipe)") {
    // OCCT reads IGES only from a named file, so the engine hands the bytes over through a named pipe it creates itself, with an access
    // rule that names only its own user and, inside an AppContainer, its container (src/exchange/iges_source.cpp). Each level must still
    // let the reader open that pipe.
    const TopoDS_Shape box = BRepPrimAPI_MakeBox(20.0, 30.0, 40.0).Shape();
    hc::exporting::CadBody body;
    body.name = "Box";
    body.shape = &box;
    const std::vector<std::uint8_t> iges = hc::exporting::writeIges({body}, [] { return false; });
    for (const Level level : {Level::Lpac, Level::AppContainer, Level::LowIntegrity, Level::JobOnly}) {
        CAPTURE(levelName(level));
        Pipe in, out, err;
        Launched launched = launch(testFolder() + L"\\halfcube-engine.exe", {}, {in.read, out.write, err.write}, level);
        for (const std::string& note : launched.notes) MESSAGE(note);
        REQUIRE_MESSAGE(launched.ok, launched.error);
        CHECK(launched.level == level);
        in.closeRead();
        out.closeWrite();
        err.closeWrite();
        std::string stderrText;
        std::thread drain([&] { stderrText = readAll(err.read); });
        // An engine that never answers would block the reads below: the job ends it after a minute, which closes its pipes.
        HANDLE done = CreateEventW(nullptr, TRUE, FALSE, nullptr);
        REQUIRE(done);
        std::thread watchdog([&] {
            if (WaitForSingleObject(done, 60000) == WAIT_TIMEOUT) TerminateJobObject(launched.job, 1);
        });
        const auto send = [&](const hc::protocol::Json& header, const std::vector<std::uint8_t>* payload) {
            const std::vector<std::uint8_t> frame = hc::frame::encode(header.dump(), payload);
            DWORD written = 0;
            CHECK(WriteFile(in.write, frame.data(), static_cast<DWORD>(frame.size()), &written, nullptr));
        };
        send({{"type", "hello"}, {"id", 1}, {"protocol", hc::protocol::kVersion}, {"protocolId", std::string(hc::protocol::kProtocolId)}, {"client", "sandbox_test"}},
             nullptr);
        send({{"type", "cad.read"}, {"id", 2}, {"file", {{"offset", 0}, {"byteLength", iges.size()}}}}, &iges);
        hc::protocol::Json answer;
        for (std::string header = readFrameHeader(out.read); !header.empty(); header = readFrameHeader(out.read)) {
            hc::protocol::Json message = hc::protocol::Json::parse(header);
            if (message.value("replyTo", std::int64_t{-1}) == 2) {
                answer = std::move(message);
                break;
            }
        }
        in.closeWrite();  // end of input: the engine ends
        CHECK(WaitForSingleObject(launched.process, 30000) == WAIT_OBJECT_0);
        SetEvent(done);
        watchdog.join();
        CloseHandle(done);
        closeLaunched(launched);
        drain.join();
        CAPTURE(stderrText);
        CAPTURE(answer.dump());
        REQUIRE(answer.is_object());
        CHECK(answer.value("type", std::string()) == "cadReadResult");
        CHECK(answer.value("format", std::string()) == "iges");
        CHECK(answer["bodies"].size() == 1);
    }
}

#endif
