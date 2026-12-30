// The kernel's binary shape format (BinTools) followed ahead of the kernel: every count, list, place and index in the bytes is checked before the kernel reads
// them. Nothing is kept here.
#pragma once

#include <cstdint>
#include <span>

namespace hc::exchange {

// How many simple ones a place is made of at most. The kernel goes through all of them again for every one that is added, each time one call deeper.
inline constexpr int kMostInPlace = 1000;

// Whether every list in the bytes of a shape set and of the shapes behind it is as long as they say, every number names something that is there, and every place is
// made of simple ones. Exactly what the kernel's writer writes in its current version is followed; everything else is false. Whether the shapes make sense is not looked at.
bool shapeListsFit(std::span<const std::uint8_t> bytes);

} // namespace hc::exchange
