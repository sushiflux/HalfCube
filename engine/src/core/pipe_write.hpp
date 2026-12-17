// Writes whole frames to the pipe of the parent process, also when the pipe takes only a part or, for a while, nothing.
//
// On Windows a write to a pipe in non-blocking mode (PIPE_NOWAIT) succeeds and reports 0 bytes while the buffer of the pipe has less room than
// the piece has bytes. The C runtime turns that into "error 28, no space on device" although nothing is lost: the parent has not read yet. Two
// things follow. A pipe that took nothing is full, not gone. And writing the same piece again is not enough: one larger than the whole buffer
// never fits, so the pieces get smaller until one does.
#pragma once

#include <cstddef>
#include <cstdint>
#include <functional>
#include <string>

namespace hc {

// What became of one write.
struct WriteStep {
    enum class Kind {
        Took,  // `bytes` (at least one) are in the pipe
        Full,  // the pipe stands and took nothing: the other side has to read first
        Busy,  // the system had no memory or other resources for this write
        Lost   // nobody reads the pipe any more, or it cannot be written to
    };
    Kind kind = Kind::Lost;
    std::size_t bytes = 0;
    std::string reason;  // Busy and Lost: what the system said
};

using WriteOnce = std::function<WriteStep(const std::uint8_t* data, std::size_t bytes)>;
// Waits before the next try; `tries` counts those in a row that took nothing (1, 2, ...). Returns how many milliseconds it waited.
using WriteWait = std::function<int(int tries)>;

inline constexpr std::size_t kLargestPiece = std::size_t{1} << 20;
// A pipe that is only full is waited for without an end, as a blocking write does: whoever stops reading for good closes the pipe, and that is
// Lost. A system without resources is waited for this long without a single byte taken.
inline constexpr int kBusyLimitMs = 30000;

// Writes all bytes. Returns nothing when they are in the pipe, else why they are lost.
std::string writeWhole(const std::uint8_t* data, std::size_t bytes, const WriteOnce& once, const WriteWait& wait);

// Yields at first, then sleeps a millisecond, later ten.
int waitForReader(int tries);

// The pipe or file behind a file descriptor of the C runtime, written to past the runtime (which hides why a write took nothing).
class DescriptorWriter {
public:
    explicit DescriptorWriter(int fd);
    // As writeWhole, with this descriptor and waitForReader.
    std::string write(const std::uint8_t* data, std::size_t bytes);
    // Whether the pipe was ever found in non-blocking mode (it is set back to blocking then).
    bool foundNonBlocking() const { return nonBlocking_; }

private:
    WriteStep once(const std::uint8_t* data, std::size_t bytes);
    void makeBlocking();

    int fd_;
    bool nonBlocking_ = false;
};

} // namespace hc
