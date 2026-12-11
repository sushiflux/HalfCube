// What a computing command gives back: the message and the binary payload its BufferRefs point into.
#pragma once

#include <cstdint>
#include <vector>

namespace hc::model {

template <class Message>
struct Answer {
    Message message;
    std::vector<std::uint8_t> payload;
};

} // namespace hc::model
