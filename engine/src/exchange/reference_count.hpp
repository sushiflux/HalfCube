// How many times the things of a file are placed in all, found from who holds whom and without placing anything. A few assemblies that each hold the next
// one twice are a few kilobytes of file and 2^n places: the kernel's readers walk such a file place by place, which no limit on its size and no cancel
// check stops in time, so it is counted here first, each thing once however often it is held.
#pragma once

#include "core/errors.hpp"

#include <cstddef>
#include <cstdint>
#include <unordered_map>
#include <vector>

namespace hc::exchange {

class ReferenceCount {
public:
    // `holder` holds `held` once more. Any two addresses; they are only compared.
    void add(const void* holder, const void* held) {
        const std::size_t from = numberOf(holder), to = numberOf(held);
        nodes_[from].holds.push_back(to);
        nodes_[to].top = false;
        ++references_;
    }

    struct Total {
        std::uint64_t places = 0;  // of everything, starting from what nothing holds; UINT64_MAX stands for that many or more
        std::size_t depth = 0;     // the longest way down, in references
        bool circle = false;       // something holds itself, directly or through others; the other two say nothing then
    };
    Total total(const CancelCheck& cancelled) const;

    std::uint64_t references() const { return references_; }

private:
    struct Node {
        std::vector<std::size_t> holds;
        bool top = true;
    };
    std::size_t numberOf(const void* thing) {
        const auto [at, fresh] = numbers_.try_emplace(thing, nodes_.size());
        if (fresh) nodes_.emplace_back();
        return at->second;
    }
    std::vector<Node> nodes_;
    std::unordered_map<const void*, std::size_t> numbers_;
    std::uint64_t references_ = 0;
};

// Refuses a file whose assemblies place each other more often than kMaxImportComponents or lie in each other deeper than kMaxImportAssemblyDepth allows
// (limit_exceeded: importComponents, assemblyDepth; a circle is endlessly deep). A file that simply holds many single things, none of them multiplied,
// is not refused: for `flat` (things that need not be parts, such as the symbols of a drawing) as many places as there are references are always allowed.
void checkReferences(const ReferenceCount& count, bool flat, const CancelCheck& cancelled);

} // namespace hc::exchange
