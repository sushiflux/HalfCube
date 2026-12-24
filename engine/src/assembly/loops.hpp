// Which joints of a group of parts are in a loop. Fixed parts count as one ground, so a chain between two fixed parts is a loop too.
#pragma once

#include <cstddef>
#include <utility>
#include <vector>

namespace hc::assembly {

struct Loops {
    static constexpr std::size_t kNone = static_cast<std::size_t>(-1);

    std::vector<std::size_t> order;       // the parts in the order they are reached from the ground (or from the first part), without the fixed ones
    std::vector<std::size_t> parentLink;  // per part: the joint it was reached by; kNone for the fixed ones and the first part of a group without ground
    std::vector<char> inLoop;             // per joint
    // Loops that share a joint belong to one block. Blocks meet in single parts or in the ground, so none of them restricts another one.
    std::vector<std::size_t> jointBlock;  // per joint; kNone outside every loop
    std::vector<std::size_t> partBlock;   // per part: the block of the joint it was reached by; kNone when that is in no loop
    std::vector<std::size_t> entry;       // per block: the part through which it hangs on the rest; kNone when that is the ground
    bool grounded = false;
};

// parts: how many. fixed: per part. links: the two parts of each joint. All parts that are not fixed are connected through joints.
Loops findLoops(const std::vector<char>& fixed, const std::vector<std::pair<std::size_t, std::size_t>>& links);

// The joints outside loops on the way from the ground to a part.
std::vector<std::size_t> wayTo(const Loops& loops, const std::vector<char>& fixed, const std::vector<std::pair<std::size_t, std::size_t>>& links, std::size_t part);

} // namespace hc::assembly
