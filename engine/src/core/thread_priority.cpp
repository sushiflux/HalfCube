#include "core/thread_priority.hpp"

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#endif

namespace hc {

LowerPriority::LowerPriority() noexcept {
#ifdef _WIN32
    const HANDLE self = GetCurrentThread();
    const int now = GetThreadPriority(self);
    if (now == THREAD_PRIORITY_ERROR_RETURN || now <= THREAD_PRIORITY_BELOW_NORMAL) return;
    if (SetThreadPriority(self, THREAD_PRIORITY_BELOW_NORMAL)) {
        previous_ = now;
        changed_ = true;
    }
#endif
}

LowerPriority::~LowerPriority() {
#ifdef _WIN32
    if (changed_) SetThreadPriority(GetCurrentThread(), previous_);
#endif
}

} // namespace hc
