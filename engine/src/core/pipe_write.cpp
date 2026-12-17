#include "core/pipe_write.hpp"

#include <algorithm>
#include <chrono>
#include <thread>

#ifdef _WIN32
#include <io.h>
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <cerrno>
#include <fcntl.h>
#include <system_error>
#include <unistd.h>
#endif

namespace hc {

std::string writeWhole(const std::uint8_t* data, std::size_t bytes, const WriteOnce& once, const WriteWait& wait) {
    std::size_t piece = kLargestPiece;
    int tries = 0;   // in a row that took nothing
    int busyMs = 0;  // waited for a system without resources since the last byte taken
    while (bytes > 0) {
        const std::size_t asked = std::min(piece, bytes);
        const WriteStep step = once(data, asked);
        if (step.kind == WriteStep::Kind::Lost) return step.reason.empty() ? "the pipe is closed" : step.reason;
        if (step.kind == WriteStep::Kind::Took && step.bytes > 0) {
            const std::size_t took = std::min(step.bytes, asked);
            data += took;
            bytes -= took;
            tries = 0;
            busyMs = 0;
            piece = std::min(kLargestPiece, piece * 2);
            continue;
        }
        piece = std::max<std::size_t>(1, asked / 2);
        const int waited = wait(++tries);
        if (step.kind != WriteStep::Kind::Busy) continue;
        busyMs += std::max(1, waited);
        if (busyMs >= kBusyLimitMs) return step.reason + ", for " + std::to_string(kBusyLimitMs / 1000) + " s";
    }
    return {};
}

int waitForReader(int tries) {
    // The first tries only make the piece smaller (1 MiB to 1 KiB).
    if (tries <= 10) {
        std::this_thread::yield();
        return 0;
    }
    const int ms = tries <= 200 ? 1 : 10;
    std::this_thread::sleep_for(std::chrono::milliseconds(ms));
    return ms;
}

DescriptorWriter::DescriptorWriter(int fd) : fd_(fd) { makeBlocking(); }

std::string DescriptorWriter::write(const std::uint8_t* data, std::size_t bytes) {
    return writeWhole(data, bytes, [this](const std::uint8_t* p, std::size_t n) { return once(p, n); }, waitForReader);
}

#ifdef _WIN32

void DescriptorWriter::makeBlocking() {
    const HANDLE pipe = reinterpret_cast<HANDLE>(_get_osfhandle(fd_));
    DWORD state = 0;
    if (!GetNamedPipeHandleStateW(pipe, &state, nullptr, nullptr, nullptr, nullptr, 0) || (state & PIPE_NOWAIT) == 0) return;
    nonBlocking_ = true;
    DWORD mode = (state & PIPE_READMODE_MESSAGE) | PIPE_WAIT;
    // May be refused (the handle of an anonymous pipe can lack the right): the smaller pieces get through all the same.
    SetNamedPipeHandleState(pipe, &mode, nullptr, nullptr);
}

WriteStep DescriptorWriter::once(const std::uint8_t* data, std::size_t bytes) {
    const HANDLE pipe = reinterpret_cast<HANDLE>(_get_osfhandle(fd_));
    DWORD written = 0;
    if (WriteFile(pipe, data, static_cast<DWORD>(bytes), &written, nullptr)) {
        if (written > 0) return {WriteStep::Kind::Took, written, {}};
        // Something other than a pipe that takes nothing without an error has no reader to wait for.
        if (GetFileType(pipe) != FILE_TYPE_PIPE) return {WriteStep::Kind::Lost, 0, "the output took nothing"};
        makeBlocking();
        return {WriteStep::Kind::Full, 0, {}};
    }
    const DWORD error = GetLastError();
    const std::string reason = "Windows error " + std::to_string(error);
    switch (error) {
    case ERROR_NOT_ENOUGH_MEMORY:
    case ERROR_OUTOFMEMORY:
    case ERROR_NO_SYSTEM_RESOURCES:
    case ERROR_WORKING_SET_QUOTA:
    case ERROR_COMMITMENT_LIMIT:
    case ERROR_NOT_ENOUGH_QUOTA: return {WriteStep::Kind::Busy, 0, reason};
    case ERROR_BROKEN_PIPE:
    case ERROR_NO_DATA: return {WriteStep::Kind::Lost, 0, reason + ", the other end of the pipe is closed"};
    default: return {WriteStep::Kind::Lost, 0, reason};
    }
}

#else

void DescriptorWriter::makeBlocking() {
    const int flags = ::fcntl(fd_, F_GETFL);
    if (flags < 0 || (flags & O_NONBLOCK) == 0) return;
    nonBlocking_ = true;
    ::fcntl(fd_, F_SETFL, flags & ~O_NONBLOCK);
}

WriteStep DescriptorWriter::once(const std::uint8_t* data, std::size_t bytes) {
    for (;;) {
        const ssize_t written = ::write(fd_, data, bytes);
        if (written > 0) return {WriteStep::Kind::Took, static_cast<std::size_t>(written), {}};
        if (written == 0) return {WriteStep::Kind::Full, 0, {}};
        const int error = errno;
        if (error == EINTR) continue;
        if (error == EAGAIN || error == EWOULDBLOCK) {
            makeBlocking();
            return {WriteStep::Kind::Full, 0, {}};
        }
        const std::string reason = "error " + std::to_string(error) + ", " + std::generic_category().message(error);
        return {error == ENOMEM || error == ENOBUFS ? WriteStep::Kind::Busy : WriteStep::Kind::Lost, 0, reason};
    }
}

#endif

} // namespace hc
