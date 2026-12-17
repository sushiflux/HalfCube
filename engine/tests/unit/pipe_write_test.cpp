#include "core/pipe_write.hpp"

#include <doctest/doctest.h>

#include <cerrno>
#include <chrono>
#include <numeric>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#endif

using namespace hc;
using Kind = WriteStep::Kind;

namespace {

std::vector<std::uint8_t> pattern(std::size_t bytes) {
    std::vector<std::uint8_t> out(bytes);
    for (std::size_t i = 0; i < bytes; ++i) out[i] = static_cast<std::uint8_t>(i * 31 + i / 251);
    return out;
}

} // namespace

TEST_CASE("pipe write: parts and pauses lose no byte and change no order") {
    const std::vector<std::uint8_t> data = pattern(3'000'001);
    std::vector<std::uint8_t> got;
    int call = 0;
    // A pipe with room for 4096 bytes that takes a piece whole or, every third time, only a part, and is full every other time.
    const auto once = [&](const std::uint8_t* p, std::size_t n) -> WriteStep {
        ++call;
        if (n > 4096 || call % 2 == 0) return {Kind::Full, 0, {}};
        const std::size_t took = call % 3 == 0 ? (n + 1) / 2 : n;
        got.insert(got.end(), p, p + took);
        return {Kind::Took, took, {}};
    };
    CHECK(writeWhole(data.data(), data.size(), once, [](int) { return 1; }).empty());
    CHECK(got == data);
}

TEST_CASE("pipe write: a full pipe is waited for far longer than a system without resources") {
    const std::vector<std::uint8_t> data = pattern(10);
    int full = 0;
    const auto slow = [&](const std::uint8_t*, std::size_t n) -> WriteStep {
        if (++full < 100'000) return {Kind::Full, 0, {}};
        return {Kind::Took, n, {}};
    };
    CHECK(writeWhole(data.data(), data.size(), slow, [](int) { return 10; }).empty());

    int waited = 0;
    const auto busy = [](const std::uint8_t*, std::size_t) -> WriteStep { return {Kind::Busy, 0, "Windows error 1450"}; };
    const std::string lost = writeWhole(data.data(), data.size(), busy, [&](int) { waited += 10; return 10; });
    CHECK(lost.find("Windows error 1450") != std::string::npos);
    CHECK(waited == kBusyLimitMs);

    // Resources that come back in time lose nothing.
    int tries = 0;
    const auto recovers = [&](const std::uint8_t*, std::size_t n) -> WriteStep {
        if (++tries < 5) return {Kind::Busy, 0, "Windows error 1450"};
        return {Kind::Took, n, {}};
    };
    CHECK(writeWhole(data.data(), data.size(), recovers, [](int) { return 1; }).empty());
}

TEST_CASE("pipe write: a closed pipe ends at once with its reason") {
    const std::vector<std::uint8_t> data = pattern(10);
    int calls = 0;
    const auto closed = [&](const std::uint8_t*, std::size_t) -> WriteStep {
        ++calls;
        return {Kind::Lost, 0, "gone"};
    };
    CHECK(writeWhole(data.data(), data.size(), closed, [](int) { return 1; }) == "gone");
    CHECK(calls == 1);
}

#ifdef _WIN32

namespace {

struct Pipe {
    HANDLE read = nullptr;
    int writeFd = -1;
    explicit Pipe(DWORD bufferBytes) {
        HANDLE write = nullptr;
        REQUIRE(CreatePipe(&read, &write, nullptr, bufferBytes));
        writeFd = _open_osfhandle(reinterpret_cast<intptr_t>(write), _O_BINARY);
        REQUIRE(writeFd >= 0);
    }
    ~Pipe() {
        if (read) CloseHandle(read);
        if (writeFd >= 0) _close(writeFd);
    }
    bool nonBlocking() const {
        DWORD mode = PIPE_NOWAIT;
        return SetNamedPipeHandleState(reinterpret_cast<HANDLE>(_get_osfhandle(writeFd)), &mode, nullptr, nullptr) != 0;
    }
};

} // namespace

TEST_CASE("pipe write: a non-blocking Windows pipe with a slow reader gets every byte of a large frame") {
    const std::vector<std::uint8_t> data = pattern(20u << 20);
    Pipe pipe(65536);
    DescriptorWriter writer(pipe.writeFd);
    CHECK_FALSE(writer.foundNonBlocking());
    REQUIRE(pipe.nonBlocking());  // after the writer looked at it, as another holder of the pipe would do it

    // What the C runtime makes of it: the failure this writer is there for.
    errno = 0;
    CHECK(_write(pipe.writeFd, data.data(), 1u << 20) == -1);
    CHECK(errno == ENOSPC);

    std::vector<std::uint8_t> got;
    std::thread reader([&] {
        std::this_thread::sleep_for(std::chrono::milliseconds(300));
        std::vector<std::uint8_t> part(50'000);
        while (got.size() < data.size()) {
            DWORD n = 0;
            if (!ReadFile(pipe.read, part.data(), static_cast<DWORD>(part.size()), &n, nullptr)) break;
            got.insert(got.end(), part.begin(), part.begin() + n);
            if (got.size() % 7 == 0) std::this_thread::sleep_for(std::chrono::milliseconds(2));
        }
    });
    const std::string lost = writer.write(data.data(), data.size());
    if (!lost.empty()) {
        _close(pipe.writeFd);  // ends the reader
        pipe.writeFd = -1;
    }
    reader.join();
    CHECK(lost == "");
    CHECK(writer.foundNonBlocking());
    CHECK(got == data);
}

TEST_CASE("pipe write: a Windows pipe whose reader goes away is lost, in both modes") {
    const std::vector<std::uint8_t> data = pattern(1u << 20);
    for (const bool nonBlocking : {false, true}) {
        CAPTURE(nonBlocking);
        Pipe pipe(4096);
        DescriptorWriter writer(pipe.writeFd);
        if (nonBlocking) REQUIRE(pipe.nonBlocking());
        std::thread closer([&] {
            std::this_thread::sleep_for(std::chrono::milliseconds(100));
            CloseHandle(pipe.read);
            pipe.read = nullptr;
        });
        const std::string lost = writer.write(data.data(), data.size());
        closer.join();
        CHECK(lost.find("the other end of the pipe is closed") != std::string::npos);
    }
}

#endif
