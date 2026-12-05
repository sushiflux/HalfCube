#include "kernel/interrupt.hpp"

#include "generated/protocol.hpp"

#include <Message_ProgressIndicator.hxx>
#include <Message_ProgressScope.hxx>

#include <atomic>
#include <utility>

namespace hc::kernel {

class Interrupt::Indicator final : public Message_ProgressIndicator {
public:
    explicit Indicator(CancelCheck cancelled) : cancelled_(std::move(cancelled)) {}

    // Asked by OCCT (Message_ProgressScope::UserBreak, Message_ProgressRange::UserBreak) at its own break points, often:
    // per face of the mesher, per triangle batch of the Delaunay step, per interference of a boolean. Relaxed atomics
    // suffice: the latch only has to become visible to this same thread, and the engine's cancel check is atomic itself.
    bool UserBreak() override {
        polls_.fetch_add(1, std::memory_order_relaxed);
        return poll();
    }

    bool poll() {
        if (hit_.load(std::memory_order_relaxed)) return true;
        if (cancelled_ && cancelled_()) {
            hit_.store(true, std::memory_order_relaxed);
            return true;
        }
        return false;
    }

    std::uint64_t polls() const { return polls_.load(std::memory_order_relaxed); }

protected:
    // Progress is not shown anywhere; the indicator only carries the break.
    void Show(const Message_ProgressScope&, const bool) override {}

private:
    CancelCheck cancelled_;
    std::atomic<bool> hit_{false};
    std::atomic<std::uint64_t> polls_{0};
};

Interrupt::Interrupt(CancelCheck cancelled) : indicator_(new Indicator(std::move(cancelled))) {}

Interrupt::~Interrupt() = default;

Message_ProgressRange Interrupt::range() {
    // Start() resets the indicator's position and hands out its whole root range again; the break latch is ours and stays.
    return indicator_->Start();
}

bool Interrupt::stopped() const {
    return indicator_->poll();
}

void Interrupt::throwIfStopped(const std::string& what) const {
    if (stopped()) throw EngineError(protocol::err::kCancelled, what + " was cancelled.");
}

std::uint64_t Interrupt::polls() const {
    return indicator_->polls();
}

} // namespace hc::kernel
