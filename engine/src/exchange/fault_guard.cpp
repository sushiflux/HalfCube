#include "exchange/fault_guard.hpp"

#include <atomic>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <malloc.h>
#include <windows.h>
#endif

namespace hc::exchange {

namespace {

std::atomic<bool> faulted{false};

#ifdef _WIN32

int filterOf(unsigned long code) {
    switch (code) {
    case EXCEPTION_ACCESS_VIOLATION:
    case EXCEPTION_ARRAY_BOUNDS_EXCEEDED:
    case EXCEPTION_IN_PAGE_ERROR:
    case EXCEPTION_INT_DIVIDE_BY_ZERO:
    case EXCEPTION_DATATYPE_MISALIGNMENT:
    case EXCEPTION_ILLEGAL_INSTRUCTION:
    case EXCEPTION_STACK_OVERFLOW:
        return EXCEPTION_EXECUTE_HANDLER;
    default:
        // C++ exceptions, breakpoints: not ours.
        return EXCEPTION_CONTINUE_SEARCH;
    }
}

void callRead(void* read) { (*static_cast<const std::function<void()>*>(read))(); }

// No C++ object with a destructor may live in a function with __try, so the call goes through a plain function pointer.
bool guarded(void (*call)(void*), void* read) {
    __try {
        call(read);
        return true;
    } __except (filterOf(GetExceptionCode())) {
        // After a stack overflow the guard page of the stack is gone until it is set again.
        if (GetExceptionCode() == EXCEPTION_STACK_OVERFLOW) _resetstkoflw();
        return false;
    }
}

#endif

} // namespace

bool runGuarded(const std::function<void()>& read) {
#ifdef _WIN32
    if (guarded(&callRead, const_cast<void*>(static_cast<const void*>(&read)))) return true;
    faulted = true;
    return false;
#else
    read();
    return true;
#endif
}

bool kernelFaulted() { return faulted.load(); }

} // namespace hc::exchange
