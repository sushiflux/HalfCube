#include "diagnostics/test_commands.hpp"

#if defined(HALFCUBE_TEST_COMMANDS)

#include "exchange/fault_guard.hpp"

#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <thread>

namespace hc::testing {

namespace {

// volatile keeps the compiler from folding the deliberate faults away.
volatile int gZero = 0;
int (*volatile gNullFunction)(int) = nullptr;

using Clock = std::chrono::steady_clock;

double msSince(Clock::time_point t0) { return std::chrono::duration<double, std::milli>(Clock::now() - t0).count(); }

// The value of an environment variable, empty when it is not set.
std::string environment(const char* name) {
#ifdef _WIN32
    char* value = nullptr;
    std::size_t size = 0;
    if (_dupenv_s(&value, &size, name) != 0 || !value) return {};
    std::string out(value);
    std::free(value);
    return out;
#else
    const char* value = std::getenv(name);
    return value ? std::string(value) : std::string();
#endif
}

} // namespace

void crash(const std::string& mode, std::int64_t requestId) {
    std::fprintf(stderr, "halfcube-engine: diagnostics.crash \"%s\" requested by command %lld\n", mode.c_str(),
                 static_cast<long long>(requestId));
    std::fflush(stderr);
    if (mode == "abort") std::abort();
    if (mode == "nullcall") {
        const int r = gNullFunction(1);
        std::fprintf(stderr, "halfcube-engine: the null call returned %d\n", r);
    }
    if (mode == "intdiv") {
        const int q = 7 / gZero;
        std::fprintf(stderr, "halfcube-engine: the division by zero returned %d\n", q);
    }
    throw EngineError(protocol::err::kCrashNotTriggered,
                      "diagnostics.crash \"" + mode + "\" did not end the engine on this platform; the engine keeps running.");
}

void crashInStepIfAsked(const std::string& step) {
    if (environment("HALFCUBE_TEST_CRASH_STEP") != step) return;
    const int r = gNullFunction(2);
    std::fprintf(stderr, "halfcube-engine: the null call returned %d\n", r);
}

void endInStepIfAsked(const std::string& step) {
    const std::string asked = environment("HALFCUBE_TEST_END_STEP");
    if (asked == step + "=exit") std::exit(0);
    if (asked == step + "=fault") exchange::runGuarded([] {
        const int r = gNullFunction(3);
        std::fprintf(stderr, "halfcube-engine: the null call returned %d\n", r);
    });
}

void delayStepIfAsked(const std::string& step) {
    const std::string asked = environment("HALFCUBE_TEST_SLOW_STEPS");
    if (asked.empty()) return;
    const std::size_t equals = asked.find('=');
    if (equals != std::string::npos && asked.substr(0, equals) != step) return;
    const long ms = std::strtol(asked.c_str() + (equals == std::string::npos ? 0 : equals + 1), nullptr, 10);
    if (ms > 0) std::this_thread::sleep_for(std::chrono::milliseconds(ms));
}

protocol::HangResult hang(const protocol::DiagnosticsHangCommand& c, const CancelCheck& cancelled, std::mutex& engineLock) {
    const auto t0 = Clock::now();
    if (c.mode == "frozen") {
        std::fprintf(stderr, "halfcube-engine: diagnostics.hang \"frozen\": the engine stops answering until it is ended\n");
        std::fflush(stderr);
        std::lock_guard<std::mutex> hold(engineLock);
        for (;;) std::this_thread::sleep_for(std::chrono::milliseconds(50));
    }
    protocol::HangResult r;
    r.mode = c.mode;
    const bool honoursCancel = c.mode != "ignoreCancel";
    for (;;) {
        const double elapsed = msSince(t0);
        if (c.ms && elapsed >= static_cast<double>(*c.ms)) break;
        if (honoursCancel && cancelled && cancelled())
            throw EngineError(protocol::err::kCancelled,
                              "diagnostics.hang \"busy\" was cancelled after " + std::to_string(static_cast<long long>(elapsed)) + " ms.");
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
    r.ms = msSince(t0);
    return r;
}

} // namespace hc::testing

#endif
