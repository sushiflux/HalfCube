// Cancelling inside long OCCT calls. OCCT's own algorithms (booleans, the mesher) poll a progress indicator that is handed in
// as a Message_ProgressRange and stop early when its UserBreak() answers true. Interrupt is that indicator for one piece of
// work: UserBreak() asks the engine's cancel check of the running command (two atomic loads, no lock), and the first true
// is latched, so OCCT and the caller see the same answer for the rest of the work.
//
// A call stopped that way leaves an unfinished result (a boolean with errors instead of a shape, a mesh with some faces
// done), and OCCT reports that like an ordinary failure. So after every OCCT call that got a range the caller asks
// throwIfStopped() before it looks at the result: a stopped call never becomes a kernel_failed problem, a step result or a
// cache entry, it ends the command with the error "cancelled". Calls that take no range (prism, BRepCheck_Analyzer,
// BRepGProp, ShapeUpgrade_UnifySameDomain) cannot be stopped from inside; the caller asks throwIfStopped() after them too. Some
// calls take a range and ignore it (OCCT 8.0.2: BRepOffsetAPI_MakePipeShell::Build and BRepOffsetAPI_ThruSections::Build), so a
// cancel during them, too, is seen only when they return.
#pragma once

#include "core/errors.hpp"

#include <Message_ProgressRange.hxx>
#include <Standard_Handle.hxx>

#include <cstdint>
#include <string>

namespace hc::kernel {

class Interrupt {
public:
    // An empty cancel check means the work cannot be cancelled; the ranges are still valid ones.
    explicit Interrupt(CancelCheck cancelled);
    ~Interrupt();
    Interrupt(const Interrupt&) = delete;
    Interrupt& operator=(const Interrupt&) = delete;

    // The range for the next OCCT call: one range per call, used before the next one is taken. The Interrupt must outlive
    // the call.
    Message_ProgressRange range();
    // Whether the work is to stop: the cancel check answered true during a call or answers true now. Stays true once true.
    bool stopped() const;
    // Throws EngineError(cancelled) "<what> was cancelled." when stopped().
    void throwIfStopped(const std::string& what) const;
    // How often OCCT asked UserBreak() so far (measurements and tests).
    std::uint64_t polls() const;

private:
    class Indicator;
    occ::handle<Indicator> indicator_;
};

} // namespace hc::kernel
