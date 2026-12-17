// Native engine process: protocol frames on stdin/stdout (layout in core/frame.hpp), diagnostics on stderr.
//
//   halfcube-engine
//
// Only the parent process holds the pipe ends, so no other process or user can reach the engine; there is no
// network port. A reader thread answers hello, ping and cancel at once while the main thread computes.
// Exit codes: core/exit_code.hpp, and 64 for unknown command-line arguments. Every end from the inside writes its code and its reason
// as the last line on stderr; only an end from outside leaves neither. Hardware faults (access violation, integer division by zero) are not
// turned into exceptions: the process ends and the desktop supervisor restarts it. Before it ends, a crash handler writes the
// crash note (core/crash_note.hpp: the step model.sync was building or meshing) to stderr; the exit itself is unchanged.

#include "core/crash_note.hpp"
#include "core/engine.hpp"
#include "core/errors.hpp"
#include "core/exit_code.hpp"
#include "core/frame.hpp"
#include "core/pipe_write.hpp"
#include "exchange/fault_guard.hpp"
#include "kernel/kernel_files.hpp"
#if defined(HALFCUBE_TEST_COMMANDS)
#include "sandbox/probe.hpp"
#endif

#include <algorithm>
#include <atomic>
#include <cerrno>
#include <chrono>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <exception>
#include <mutex>
#include <string>
#include <system_error>
#include <thread>
#include <vector>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <unistd.h>
#endif

namespace {

// ------------------------------------------------------------------------------------------------ crash note

// Writes the crash note, if any, to stderr with a plain system call (no allocation, no locks: the process is failing).
void writeCrashNote() noexcept {
    const std::string_view line = hc::crash_note::line();
    if (line.empty()) return;
#ifdef _WIN32
    DWORD written = 0;
    WriteFile(GetStdHandle(STD_ERROR_HANDLE), line.data(), static_cast<DWORD>(line.size()), &written, nullptr);
#else
    const ssize_t written = ::write(2, line.data(), line.size());
    (void)written;
#endif
    hc::crash_note::clear();  // once, even if a second fault follows
}

#ifdef _WIN32
// Hardware faults reach this filter because /EHsc never turns them into C++ exceptions. It only writes the note and lets the
// fault go on, so the process ends exactly as before (no error dialog, see SetErrorMode in main).
LONG WINAPI onUnhandledException(EXCEPTION_POINTERS*) {
    writeCrashNote();
    return EXCEPTION_CONTINUE_SEARCH;
}
void onAbort(int) { writeCrashNote(); }  // std::abort raises SIGABRT; the default action ends the process afterwards
#else
// The handler runs once (SA_RESETHAND), writes the note and raises the signal again, which now ends the process as before.
void onFatalSignal(int sig) {
    writeCrashNote();
    std::raise(sig);
}
#endif

// ------------------------------------------------------------------------------------------------ the last line

std::atomic<bool> gEnding{false};

// Ends the process with the code and says why on stderr. Two threads can get here at once (the input and the output break together when
// the parent goes): the first one speaks, the other one waits for the end. Static destructors do not run; the reader thread may be in
// the middle of a read.
[[noreturn]] void endEngine(int code, const std::string& reason) {
    if (gEnding.exchange(true))
        for (;;) std::this_thread::sleep_for(std::chrono::seconds(1));
    std::fprintf(stderr, "%s%d: %s\n", std::string(hc::exit_code::kLinePrefix).c_str(), code, reason.c_str());
    std::fflush(stderr);
    std::_Exit(code);
}

// A library called exit(), with whatever code: the engine itself never does.
void onLibraryExit() { endEngine(hc::exit_code::kUnexpectedExit, "something inside the engine called exit()"); }

// A C++ exception nobody caught. The process goes on to end by std::abort (code 3), as it would have without this line.
void onTerminate() {
    std::fprintf(stderr, "halfcube-engine: ended by an error nobody handled: %s\n", std::current_exception() ? hc::describeCurrentException().c_str() : "std::terminate was called");
    std::fflush(stderr);
    std::abort();
}

void installCrashNote() {
#ifdef _WIN32
    SetUnhandledExceptionFilter(onUnhandledException);
    std::signal(SIGABRT, onAbort);
#else
    struct sigaction action {};
    action.sa_handler = onFatalSignal;
    action.sa_flags = static_cast<int>(SA_RESETHAND);
    sigemptyset(&action.sa_mask);
    for (const int sig : {SIGSEGV, SIGBUS, SIGFPE, SIGILL, SIGABRT}) sigaction(sig, &action, nullptr);
#endif
}

#ifdef _WIN32
int sysRead(int fd, void* buf, unsigned n) { return _read(fd, buf, n); }
#else
int sysRead(int fd, void* buf, unsigned n) { return static_cast<int>(::read(fd, buf, n)); }
#endif

// Reads exactly n bytes. Anything but Complete: they did not arrive.
enum class Read { Complete, EndOfInput, EndInside, Failed };
Read readAll(int fd, std::uint8_t* p, std::size_t n) {
    const std::size_t asked = n;
    while (n > 0) {
        const unsigned chunk = static_cast<unsigned>(std::min<std::size_t>(n, 1u << 20));
        const int r = sysRead(fd, p, chunk);
        if (r < 0) return Read::Failed;
        if (r == 0) return n == asked ? Read::EndOfInput : Read::EndInside;
        p += r;
        n -= static_cast<std::size_t>(r);
    }
    return Read::Complete;
}

std::string errorText(int error) { return "error " + std::to_string(error) + ", " + std::generic_category().message(error); }

class FrameOutput : public hc::Output {
public:
    explicit FrameOutput(int fd) : pipe_(fd) {}

    void send(const std::string& header, const std::vector<std::uint8_t>* payload) override {
        const std::size_t payloadBytes = payload ? payload->size() : 0;
        const auto prefix = hc::frame::encodePrefix(static_cast<std::uint32_t>(header.size()), static_cast<std::uint32_t>(payloadBytes));
        std::lock_guard<std::mutex> lk(m_);
        std::string lost = pipe_.write(prefix.data(), prefix.size());
        if (lost.empty()) lost = pipe_.write(reinterpret_cast<const std::uint8_t*>(header.data()), header.size());
        if (lost.empty() && payloadBytes > 0) lost = pipe_.write(payload->data(), payloadBytes);
        // As a rule the parent closed the pipe and nobody is listening any more.
        if (!lost.empty()) endEngine(hc::exit_code::kOutputLost, "writing to the parent process failed (" + lost + ")");
        if (pipe_.foundNonBlocking() && !noted_) {
            noted_ = true;
            std::fprintf(stderr, "halfcube-engine: the output pipe was in non-blocking mode; set back to blocking, nothing was lost\n");
            std::fflush(stderr);
        }
    }

private:
    hc::DescriptorWriter pipe_;
    bool noted_ = false;
    std::mutex m_;
};

} // namespace

int main(int argc, char** argv) {
    if (argc > 1) {
        std::fprintf(stderr, "halfcube-engine: unknown argument \"%s\"\nusage: halfcube-engine (frames on stdin/stdout)\n", argv[1]);
        return 64;
    }

#ifdef _WIN32
    // No Windows error dialogs when the engine crashes: the parent sees the exit and restarts it.
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
    _set_abort_behavior(0, _WRITE_ABORT_MSG | _CALL_REPORTFAULT);
    _setmode(0, _O_BINARY);
    installCrashNote();
    // Frames go to a private copy of stdout; fd 1 is pointed at stderr so stray library output cannot corrupt the
    // frame stream.
    const int frameFd = _dup(1);
    _setmode(frameFd, _O_BINARY);
    _dup2(2, 1);
#else
    installCrashNote();
    const int frameFd = ::dup(1);
    ::dup2(2, 1);
#endif
    std::set_terminate(onTerminate);
    std::atexit(onLibraryExit);
    hc::kernel::keepKernelFromFiles();

#if defined(HALFCUBE_TEST_COMMANDS)
    // Test builds only: report what the sandbox lets this process do (sandbox/probe.hpp), for the end-to-end test.
    if (const auto targets = hc::sandbox::probeTargetsFromEnvironment()) {
        const std::string line = hc::sandbox::runProbe(*targets) + "\n";
        std::fputs(line.c_str(), stderr);
        std::fflush(stderr);
    }
#endif

    FrameOutput out(frameFd);
    hc::EngineOptions options;
    options.pingWhileBusy = true;
    options.cancelWhileBusy = true;
    hc::Engine engine(out, options);

    // Why the input ended, when it did not end between two commands with nothing left to do. Set before the engine is asked to stop.
    std::string inputLost;
    std::atomic<bool> inputEnded{false};
    std::thread reader([&engine, &inputLost, &inputEnded] {
        std::set_terminate(onTerminate);  // kept per thread on Windows
        std::vector<std::uint8_t> header, payload;
        Read got = Read::Complete;
        int error = 0;
        const auto readPart = [&](std::uint8_t* to, std::size_t bytes) {
            got = readAll(0, to, bytes);
            error = errno;
            return got == Read::Complete;
        };
        for (;;) {
            std::uint8_t prefixBytes[hc::frame::kPrefixBytes];
            if (!readPart(prefixBytes, sizeof prefixBytes)) break;  // as a rule the parent closed stdin or is gone
            const hc::frame::Prefix prefix = hc::frame::decodePrefix(prefixBytes);
            const std::string problem = hc::frame::checkPrefix(prefix);
            if (!problem.empty()) {
                endEngine(hc::exit_code::kBrokenFrames, "the input is not a valid frame stream (" + problem + ")");
            }
            header.resize(prefix.headerBytes);
            payload.resize(prefix.payloadBytes);
            if (!readPart(header.data(), header.size()) || !readPart(payload.data(), payload.size())) {
                if (got == Read::EndOfInput) got = Read::EndInside;  // after the prefix, so inside the message
                break;
            }
            engine.receive(std::string_view(reinterpret_cast<const char*>(header.data()), header.size()), payload);
        }
        if (engine.stopped()) return;  // after "shutdown" the parent may close the input at any time
        const std::string work = engine.unfinishedWork();
        if (got == Read::Failed) inputLost = "reading from the parent process failed (" + errorText(error) + ")";
        else if (got == Read::EndInside) inputLost = "the input ended inside a message";
        else if (!work.empty()) inputLost = "the input ended with work left to do";
        if (!inputLost.empty() && !work.empty()) inputLost += ": " + work;
        inputEnded = true;
        engine.requestStop();
    });
    reader.detach();

    while (!engine.stopped()) engine.runNext(true);
    if (hc::exchange::kernelFaulted()) endEngine(hc::exit_code::kReaderFaulted, "a file reader of the kernel faulted, its memory is no longer trusted");
    if (!inputEnded) endEngine(hc::exit_code::kAsked, "asked to by \"shutdown\"");
    if (!inputLost.empty()) endEngine(hc::exit_code::kInputLost, inputLost);
    endEngine(hc::exit_code::kAsked, "the parent process closed the input, nothing was left to do");
}
