// assembly.solve: finds places of the parts of an assembly at which every joint holds, also when the joints form loops, drives values and
// drags a part by a point. What it promises is written at its protocol entry (protocol/parts/assembly/solve.json).
//
// Parts that hang together through joints (fixed parts in between separate them) are solved as a group of their own:
//   1. the start: the last places; what hangs on a joint outside every loop is put where the values of that joint say
//   2. the fit: all joints of the group at once, the ones outside loops and the rigid ones included
//   3. driven values go to their targets in small steps
//   4. dragging
//   5. the count of the degrees of freedom
// The same request always gives the same numbers: parts and joints are sorted by their ids first, and nothing runs in parallel.
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"

#include <cstdint>

namespace hc::assembly {

// More steps than any sensible assembly needs; a full turn of a driven joint takes about 200.
inline constexpr std::int64_t kMostSteps = 20000;

// Throws EngineError (bad_message, limit_exceeded, cancelled).
protocol::AssemblyResult solve(const protocol::AssemblySolveCommand& command, const CancelCheck& cancelled, std::int64_t mostSteps = kMostSteps);

} // namespace hc::assembly
