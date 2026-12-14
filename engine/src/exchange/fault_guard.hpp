// The kernel's readers trust the structure of the bytes they read: a damaged or crafted STEP, IGES or shape file can make them read or
// write outside their memory. runGuarded runs such a reader so that a memory fault in it ends only the reading: the caller gets false and
// answers a clean error. The memory of the process can no longer be trusted after that (the reader stopped half way, without cleaning up),
// so the fault is recorded and the engine ends itself once the answer is sent (Engine::runNext asks kernelFaulted); the application starts
// a new engine and sends its state again.
//
// Windows only so far: structured exception handling around the call. Elsewhere the reader runs unguarded and a fault ends the process
// as before.
#pragma once

#include <functional>

namespace hc::exchange {

// Runs `read`; false when a memory fault (access violation, bounds, in-page error, integer division by zero, stack overflow) ended it. C++ exceptions pass
// through unchanged.
bool runGuarded(const std::function<void()>& read);

// Whether a fault was caught since the engine started.
bool kernelFaulted();

} // namespace hc::exchange
