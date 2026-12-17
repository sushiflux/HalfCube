#include "exchange/reference_count.hpp"

#include "generated/protocol.hpp"

#include <algorithm>
#include <limits>
#include <string>

namespace hc::exchange {

ReferenceCount::Total ReferenceCount::total(const CancelCheck& cancelled) const {
    enum class State : std::uint8_t { New, Open, Done };
    struct Known {
        State state = State::New;
        std::uint64_t places = 1;
        std::size_t depth = 0;
    };
    const auto plus = [](std::uint64_t a, std::uint64_t b) { return a > std::numeric_limits<std::uint64_t>::max() - b ? std::numeric_limits<std::uint64_t>::max() : a + b; };
    std::vector<Known> known(nodes_.size());
    struct Step {
        std::size_t node;
        std::size_t next;  // the reference to follow next
    };
    Total out;
    std::uint64_t steps = 0;
    // Its own list of open steps, not the call stack: the file decides how long the ways are.
    std::vector<Step> open;
    const auto walk = [&](std::size_t start) {
        known[start].state = State::Open;
        open.push_back({start, 0});
        while (!open.empty()) {
            if (++steps % 4096 == 0) throwIfCancelled(cancelled, "Reading the file");
            Step& at = open.back();
            Known& own = known[at.node];
            if (at.next == nodes_[at.node].holds.size()) {
                own.state = State::Done;
                open.pop_back();
                continue;
            }
            const std::size_t held = nodes_[at.node].holds[at.next];
            const Known& child = known[held];
            if (child.state == State::Open) {
                out.circle = true;
                return;
            }
            if (child.state == State::New) {
                known[held].state = State::Open;
                open.push_back({held, 0});
                continue;
            }
            own.places = plus(own.places, child.places);
            own.depth = std::max(own.depth, child.depth + 1);
            ++at.next;
        }
    };
    for (std::size_t i = 0; i < nodes_.size() && !out.circle; ++i) {
        if (known[i].state == State::New) walk(i);
        if (!nodes_[i].top) continue;
        out.places = plus(out.places, known[i].places);
        out.depth = std::max(out.depth, known[i].depth);
    }
    return out;
}

void checkReferences(const ReferenceCount& count, bool flat, const CancelCheck& cancelled) {
    const ReferenceCount::Total total = count.total(cancelled);
    // The last thing on the way down is a part, not an assembly, so the way may be one reference longer than the assemblies are deep.
    if (total.circle || total.depth > protocol::kMaxImportAssemblyDepth + 1)
        throw EngineError(protocol::err::kLimitExceeded, "The assemblies of the file are nested deeper than " + std::to_string(protocol::kMaxImportAssemblyDepth) +
                                                             " levels (or one contains itself).")
            .withLimit(LimitInfo("assemblyDepth", total.circle ? protocol::kMaxImportAssemblyDepth + 1.0 : static_cast<double>(total.depth - 1), protocol::kMaxImportAssemblyDepth));
    // Twice the references: each of them, and what stands at the top.
    const std::uint64_t allowed = flat ? std::max<std::uint64_t>(protocol::kMaxImportComponents, 2 * count.references()) : protocol::kMaxImportComponents;
    if (total.places > allowed)
        throw EngineError(protocol::err::kLimitExceeded, "The file places assemblies and parts " + std::to_string(total.places) + " times or more; at most " + std::to_string(allowed) + " are read.")
            .withLimit(LimitInfo("importComponents", static_cast<double>(total.places), static_cast<double>(allowed)));
}

} // namespace hc::exchange
