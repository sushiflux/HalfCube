// Substitute engine of the launcher tests (halfcube-sandbox-fake-engine-tests, never shipped: the installer leaves out every
// "-tests" file). sandbox_test.cpp copies it as halfcube-engine.exe next to a copy of the real launcher, so the launcher
// starts it exactly as it starts the engine: once as the probe (stdin, stdout and stderr on NUL) and once for real. What it
// does comes from HALFCUBE_TEST_FAKE_ENGINE in the environment it inherits:
//
//   read-then-loader        the attack of the pentest of 2026-12-12 (finding H1): reads one byte of its input and then ends
//                           with STATUS_DLL_NOT_FOUND, as an engine that a foreign file took over can do to look like a
//                           loader failure. At the end of its input at once (the probe) it ends with 0.
//   loader-in-appcontainer  ends with STATUS_DLL_NOT_FOUND inside any AppContainer (a level where Windows really refuses a
//                           DLL), anywhere else like "echo".
//   loader-in-lpac          the same at the launcher's lpac level only (an AppContainer token with capabilities: the
//                           launcher gives the one capability registryRead to the lpac level alone).
//   echo (or nothing)       reads its input to the end, writes "fake-engine appcontainer=<yes|no> lpac=<yes|no> bytes=<n>"
//                           to stdout and ends with 0.
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <string>

namespace {

constexpr DWORD kStatusDllNotFound = 0xC0000135;

bool tokenFlag(TOKEN_INFORMATION_CLASS what) {
    HANDLE token = nullptr;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return false;
    DWORD value = 0;
    DWORD size = 0;
    const BOOL ok = GetTokenInformation(token, what, &value, sizeof value, &size);
    CloseHandle(token);
    return ok && value != 0;
}

/** True when the token carries capabilities. TokenIsLessPrivilegedAppContainer reported 0 inside an LPAC on Windows 11 build
 * 26300 (observed), so the lpac level is told apart by what only it gets from the launcher: a capability. */
bool hasCapabilities() {
    HANDLE token = nullptr;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return false;
    alignas(TOKEN_GROUPS) unsigned char buffer[1024];
    DWORD size = 0;
    const BOOL ok = GetTokenInformation(token, TokenCapabilities, buffer, sizeof buffer, &size);
    CloseHandle(token);
    return ok && reinterpret_cast<const TOKEN_GROUPS*>(buffer)->GroupCount > 0;
}

std::string mode() {
    char buffer[64] = {};
    const DWORD n = GetEnvironmentVariableA("HALFCUBE_TEST_FAKE_ENGINE", buffer, sizeof buffer);
    return n > 0 && n < sizeof buffer ? std::string(buffer, n) : std::string();
}

} // namespace

int main() {
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
    const std::string m = mode();
    const bool appContainer = tokenFlag(TokenIsAppContainer);
    const bool lpac = appContainer && hasCapabilities();
    const HANDLE in = GetStdHandle(STD_INPUT_HANDLE);

    if (m == "read-then-loader") {
        char c = 0;
        DWORD got = 0;
        if (!ReadFile(in, &c, 1, &got, nullptr) || got == 0) return 0;  // end of input: the probe
        ExitProcess(kStatusDllNotFound);
    }
    if ((m == "loader-in-appcontainer" && appContainer) || (m == "loader-in-lpac" && lpac)) ExitProcess(kStatusDllNotFound);

    unsigned long long bytes = 0;
    char buffer[4096];
    DWORD got = 0;
    while (ReadFile(in, buffer, sizeof buffer, &got, nullptr) && got > 0) bytes += got;
    const std::string line = std::string("fake-engine appcontainer=") + (appContainer ? "yes" : "no") + " lpac=" + (lpac ? "yes" : "no") +
                             " bytes=" + std::to_string(bytes) + "\n";
    DWORD written = 0;
    WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), line.data(), static_cast<DWORD>(line.size()), &written, nullptr);
    return 0;
}
