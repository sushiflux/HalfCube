// Test commands diagnostics.crash and diagnostics.hang. They exist only in engines built with the CMake option
// HALFCUBE_TEST_COMMANDS=ON and serve the tests of the desktop supervisor.
#pragma once

#if defined(HALFCUBE_TEST_COMMANDS)

#include "core/errors.hpp"
#include "generated/protocol.hpp"

#include <cstdint>
#include <mutex>
#include <string>

namespace hc::testing {

// Ends the engine on purpose: "abort" (std::abort), "nullcall" (call through a null function pointer) or "intdiv"
// (integer division by zero). The process dies. Returns only by throwing EngineError "crash_not_triggered" when the
// platform survives the fault.
void crash(const std::string& mode, std::int64_t requestId);

// busy: computes for c.ms milliseconds (or until cancelled when ms is missing) and returns how long it ran;
// throws EngineError "cancelled" when cancelled. ignoreCancel: the same without ever looking at the cancel request (as
// one long phase of the sketch solver); without ms it runs until the process is ended, while ping is still answered. frozen: locks engineLock (the engine's queue lock, which the
// native reader needs for ping, cancel and every new command) and never returns, so the engine answers nothing.
// Ends the engine with a call through a null function pointer when the environment variable HALFCUBE_TEST_CRASH_STEP names
// this step (model.sync calls it right before it builds a step), so the tests can make a step that crashes at every rebuild
// (the crash note and model.sync crashedSteps). Does nothing otherwise.
void crashInStepIfAsked(const std::string& step);

// Ends the engine in one of the two ways that leave no crash: HALFCUBE_TEST_END_STEP "f2=exit" calls exit(0) before step f2 is built, as a
// library could, "f2=fault" lets a guarded file reader fault there (exchange/fault_guard.hpp). Does nothing otherwise.
void endInStepIfAsked(const std::string& step);

// Makes steps slow, when the environment variable HALFCUBE_TEST_SLOW_STEPS is set: "300" waits 300 ms before every step model.sync
// builds, "f7=300" only before step f7. Like one long kernel operation the wait never looks at a cancel, so a long one is a step
// that hangs. For the tests of the hang watchdog and the progress messages. Does nothing otherwise.
void delayStepIfAsked(const std::string& step);

protocol::HangResult hang(const protocol::DiagnosticsHangCommand& c, const CancelCheck& cancelled, std::mutex& engineLock);

} // namespace hc::testing

#endif
