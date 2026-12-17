// The exit codes of the native engine and the last line it writes, so that no end of the engine stays unexplained: whatever ends it from
// the inside leaves a code of its own and the reason on stderr. A process that is ended from outside (another process terminates it, or
// the job it runs in is closed) can write nothing, and Windows then reports whatever code was asked for, often 0. An exit code 0
// without this line therefore means "ended from outside".
#pragma once

#include <string_view>

namespace hc::exit_code {

inline constexpr int kAsked = 0;            // after "shutdown", or when the input ended between two commands with nothing left to do
inline constexpr int kBrokenFrames = 2;     // the input is not a valid frame stream
// 3 is std::abort, 64 an unknown command-line argument, 70 the sandbox launcher could not start the engine (sandbox_policy.hpp).
inline constexpr int kInputLost = 10;       // the input ended inside a message or while commands were left to do, or could not be read
inline constexpr int kOutputLost = 11;      // an answer could not be written to the parent process
inline constexpr int kReaderFaulted = 12;   // a file reader of the kernel faulted; its answer is sent (exchange/fault_guard.hpp)
inline constexpr int kUnexpectedExit = 13;  // a library called exit()

// The last line of every end from the inside: prefix, code, ": ", reason. The desktop looks for the prefix (desktop/src/native-transport.ts).
inline constexpr std::string_view kLinePrefix = "halfcube-engine: exits with code ";

} // namespace hc::exit_code
