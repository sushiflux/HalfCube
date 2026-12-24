#include "assembly/loops.hpp"

#include <numeric>

namespace hc::assembly {

namespace {

constexpr std::size_t kNone = Loops::kNone;

// The part a part was reached from, and the part itself replaced by the ground (kNone) when it is fixed.
std::size_t parentOf(const Loops& loops, const std::vector<char>& fixed, const std::vector<std::pair<std::size_t, std::size_t>>& links, std::size_t part) {
    const auto [a, b] = links[loops.parentLink[part]];
    const std::size_t other = a == part ? b : a;
    return fixed[other] ? kNone : other;
}

} // namespace

Loops findLoops(const std::vector<char>& fixed, const std::vector<std::pair<std::size_t, std::size_t>>& links) {
    const std::size_t parts = fixed.size();
    Loops out;
    out.parentLink.assign(parts, kNone);
    out.inLoop.assign(links.size(), 0);
    out.jointBlock.assign(links.size(), kNone);
    out.partBlock.assign(parts, kNone);
    std::vector<std::vector<std::size_t>> touching(parts);
    for (std::size_t l = 0; l < links.size(); ++l) {
        touching[links[l].first].push_back(l);
        if (links[l].second != links[l].first) touching[links[l].second].push_back(l);
    }

    // Breadth first, always along the lowest joint.
    std::vector<char> reached(parts, 0);
    std::vector<char> inTree(links.size(), 0);
    std::vector<std::size_t> depth(parts, 0);
    std::vector<std::size_t> queue;
    for (std::size_t p = 0; p < parts; ++p)
        if (fixed[p]) {
            reached[p] = 1;
            queue.push_back(p);
            out.grounded = true;
        }
    if (!out.grounded && parts > 0) {
        reached[0] = 1;
        queue.push_back(0);
    }
    for (std::size_t head = 0; head < queue.size(); ++head) {
        const std::size_t from = queue[head];
        if (!fixed[from]) out.order.push_back(from);
        for (const std::size_t l : touching[from]) {
            const std::size_t to = links[l].first == from ? links[l].second : links[l].first;
            if (reached[to]) continue;
            reached[to] = 1;
            inTree[l] = 1;
            out.parentLink[to] = l;
            depth[to] = depth[from] + 1;
            queue.push_back(to);
        }
    }

    // Every joint that is not in the tree closes a loop: it and the ways from its two ends to where they meet. All of them are in one block.
    std::vector<std::size_t> root(links.size());
    std::iota(root.begin(), root.end(), std::size_t{0});
    const auto find = [&](std::size_t l) {
        while (root[l] != l) l = root[l] = root[root[l]];
        return l;
    };
    for (std::size_t l = 0; l < links.size(); ++l) {
        if (inTree[l]) continue;
        out.inLoop[l] = 1;
        std::size_t a = fixed[links[l].first] ? kNone : links[l].first;
        std::size_t b = fixed[links[l].second] ? kNone : links[l].second;
        while (a != b) {
            std::size_t& deeper = a == kNone ? b : b == kNone ? a : depth[a] >= depth[b] ? a : b;
            const std::size_t up = out.parentLink[deeper];
            out.inLoop[up] = 1;
            root[find(up)] = find(l);
            deeper = parentOf(out, fixed, links, deeper);
        }
    }

    // The first part of a block that is reached hangs on the part it is entered through.
    std::vector<std::size_t> number(links.size(), kNone);
    const auto blockOf = [&](std::size_t l, std::size_t entry) {
        std::size_t& n = number[find(l)];
        if (n == kNone) {
            n = out.entry.size();
            out.entry.push_back(entry);
        }
        return n;
    };
    for (const std::size_t p : out.order) {
        const std::size_t l = out.parentLink[p];
        if (l != kNone && out.inLoop[l]) out.partBlock[p] = blockOf(l, parentOf(out, fixed, links, p));
    }
    for (std::size_t l = 0; l < links.size(); ++l)
        if (out.inLoop[l]) out.jointBlock[l] = blockOf(l, kNone);
    return out;
}

std::vector<std::size_t> wayTo(const Loops& loops, const std::vector<char>& fixed, const std::vector<std::pair<std::size_t, std::size_t>>& links, std::size_t part) {
    std::vector<std::size_t> out;
    if (!loops.grounded || fixed[part]) return out;
    for (std::size_t p = part; p != kNone; p = parentOf(loops, fixed, links, p))
        if (!loops.inLoop[loops.parentLink[p]]) out.push_back(loops.parentLink[p]);
    return out;
}

} // namespace hc::assembly
