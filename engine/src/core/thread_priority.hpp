// Background work at a lower priority: while a LowerPriority object lives, the thread that made it runs below the normal priority, so the
// operating system gives the processor to the window (drawing, orbiting) first when both want it. The engine uses it for work nobody waits
// for (model.maxValue). Windows only: on Linux a thread can lower its nice value but not raise it again without a privilege, so there it
// does nothing (Linux is compiled, not shipped yet).
#pragma once

namespace hc {

class LowerPriority {
public:
    LowerPriority() noexcept;
    ~LowerPriority();
    LowerPriority(const LowerPriority&) = delete;
    LowerPriority& operator=(const LowerPriority&) = delete;

private:
    // Only read and written on Windows; the other platforms do nothing (Clang's -Wunused-private-field would reject the fields there).
    [[maybe_unused]] int previous_ = 0;
    [[maybe_unused]] bool changed_ = false;
};

} // namespace hc
