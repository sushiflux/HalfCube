// Engine sandbox launcher (Windows): starts the engine next to it inside the sandbox (sandbox/sandbox_win.hpp) with this
// process's stdin, stdout and stderr, waits for it and ends with the engine's exit code, so the desktop supervisor sees
// the engine's own code (crash codes included) as if it had started the engine itself.
//
//   halfcube-engine-sandbox [--program=engine|render] [--memory-mb=<MiB>] [--no-appcontainer] [--installed]
//   halfcube-engine-sandbox --delete-profile [--installed]   (uninstall: removes the AppContainer profile, starts nothing)
//
// A path is never an argument: the launcher starts only the engine or, with --program=render, the picture program (halfcube-render), each by its
// fixed name in its own folder. What is said about the engine here holds for both.
//
// Two starts per run. First a probe start (hc::sandbox::probe) finds the strongest level at which Windows loads the engine:
// stdin, stdout and stderr are NUL, so the probe sees none of the desktop's data and ends at once at the end of its input.
// Then the real engine runs at exactly that level with the real pipes. Whatever the real engine's exit code is, it is passed
// on and never answered with a weaker start: an engine that a foreign file took over could otherwise end with a loader code
// and be started again, with the rest of the same input, one level weaker each time. A
// loader failure of the real start is therefore a crash, which the desktop handles like any other (report, restart, limit).
//
// stderr gets one line per level the probe could not use, then "halfcube-engine-sandbox: level <name> pid <engine pid>
// memory-mb <limit> probe-ms <ms>" before the real engine runs (the desktop logs the level and shows a weaker one). Exit codes
// of its own: 64 for wrong arguments, 70 when the engine could not be started (the cause is on stderr). When the launcher is
// ended (killed by the desktop, or the desktop dies), the job closes and Windows ends the engine.

#include "sandbox/sandbox_policy.hpp"
#include "sandbox/sandbox_win.hpp"

#include <cstdio>
#include <string>
#include <vector>

#ifndef HC_ENGINE_FILE_NAME
#error "HC_ENGINE_FILE_NAME (file name of the engine executable) must be set by CMake"
#endif
#ifndef HC_RENDER_FILE_NAME
#error "HC_RENDER_FILE_NAME (file name of the picture program) must be set by CMake"
#endif

namespace {

void writeLine(const std::string& text) {
    const std::string line = std::string(hc::sandbox::kLinePrefix) + text + "\n";
    DWORD written = 0;
    WriteFile(GetStdHandle(STD_ERROR_HANDLE), line.data(), static_cast<DWORD>(line.size()), &written, nullptr);
}

std::wstring ownFolder() {
    std::wstring path(MAX_PATH, L'\0');
    for (;;) {
        const DWORD n = GetModuleFileNameW(nullptr, path.data(), static_cast<DWORD>(path.size()));
        if (n == 0) return {};
        if (n < path.size()) {
            path.resize(n);
            break;
        }
        path.resize(path.size() * 2);
    }
    const std::size_t slash = path.find_last_of(L"\\/");
    return slash == std::wstring::npos ? std::wstring() : path.substr(0, slash);
}

} // namespace

int wmain(int argc, wchar_t** argv) {
    // No Windows error dialogs: the desktop sees the exit code.
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);

    std::vector<std::string> args;
    for (int i = 1; i < argc; ++i) args.push_back(hc::sandbox::narrow(argv[i]));
    const hc::sandbox::ParseResult parsed = hc::sandbox::parseArguments(args);
    if (!parsed.options) {
        writeLine(parsed.problem);
        return hc::sandbox::kExitBadArguments;
    }
    const hc::sandbox::LaunchOptions& options = *parsed.options;
    if (options.deleteProfile) {
        int code = 0;
        for (const hc::sandbox::Program program : hc::sandbox::kPrograms) {
            const std::string name = hc::sandbox::containerName(options.installed, program);
            const std::string error = hc::sandbox::deleteProfile(name);
            if (!error.empty()) code = hc::sandbox::kExitStartFailed;
            writeLine(error.empty() ? "profile " + name + " deleted" : error);
        }
        return code;
    }

    const std::wstring folder = ownFolder();
    if (folder.empty()) {
        writeLine("the launcher could not find its own folder: " + hc::sandbox::describeError(GetLastError()));
        return hc::sandbox::kExitStartFailed;
    }
    const std::wstring engine = folder + L"\\" + (options.program == hc::sandbox::Program::Render ? HC_RENDER_FILE_NAME : HC_ENGINE_FILE_NAME);

    // 1. The probe start decides the level; nothing the real engine does later changes it.
    const hc::sandbox::Probed probed = hc::sandbox::probe(engine, options);
    for (const std::string& note : probed.notes) writeLine(note);
    if (!probed.ok) {
        writeLine(probed.error);
        return hc::sandbox::kExitStartFailed;
    }

    // 2. The real start, at exactly the probed level.
    hc::sandbox::StdHandles handles;
    handles.input = GetStdHandle(STD_INPUT_HANDLE);
    handles.output = GetStdHandle(STD_OUTPUT_HANDLE);
    handles.error = GetStdHandle(STD_ERROR_HANDLE);
    hc::sandbox::Launched launched = hc::sandbox::launch(engine, options, handles, probed.level, true);
    for (const std::string& note : launched.notes) writeLine(note);
    if (!launched.ok) {
        writeLine(launched.error);
        return hc::sandbox::kExitStartFailed;
    }
    writeLine("level " + std::string(hc::sandbox::levelName(launched.level)) + " pid " + std::to_string(launched.pid) + " memory-mb " +
              std::to_string(launched.memoryLimitBytes / (1024u * 1024u)) + " probe-ms " +
              std::to_string(static_cast<long long>(probed.milliseconds + 0.5)));

    // The engine has its own copies of the pipes now. Dropping the launcher's copies of stdin and stdout means the desktop
    // sees the end of the engine's output exactly when the engine ends, as without the launcher, and that nothing but this
    // one engine ever reads the input. stderr stays for the line below.
    CloseHandle(handles.input);
    if (handles.output != handles.error) CloseHandle(handles.output);

    WaitForSingleObject(launched.process, INFINITE);
    DWORD code = 0;
    if (!GetExitCodeProcess(launched.process, &code)) {
        writeLine("the engine's exit code could not be read: " + hc::sandbox::describeError(GetLastError()));
        code = hc::sandbox::kExitStartFailed;
    }
    CloseHandle(launched.process);
    CloseHandle(launched.job);
    return static_cast<int>(code);
}
