// The numbers, texts and blocks of a saved step memory (cache/step_memory.hpp), little-endian, one after the other. The reader trusts
// nothing: every read checks what is left, and the first one that does not fit throws Damaged.
#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>
#include <span>
#include <stdexcept>
#include <string>
#include <string_view>
#include <type_traits>
#include <vector>

namespace hc::cache {

// The saved bytes are no memory this engine wrote, or not all of it.
struct Damaged : std::runtime_error {
    using std::runtime_error::runtime_error;
};

class Writer {
public:
    template <class T>
    void number(T v) {
        static_assert(std::is_arithmetic_v<T>);
        block({reinterpret_cast<const std::uint8_t*>(&v), sizeof v});
    }
    void count(std::size_t n) { number(static_cast<std::uint32_t>(n)); }
    void text(std::string_view s) {
        count(s.size());
        block({reinterpret_cast<const std::uint8_t*>(s.data()), s.size()});
    }
    void block(std::span<const std::uint8_t> b) { bytes_.insert(bytes_.end(), b.begin(), b.end()); }
    // A block with its length before it.
    void sized(std::span<const std::uint8_t> b) {
        number(static_cast<std::uint64_t>(b.size()));
        block(b);
    }
    std::vector<std::uint8_t>& bytes() { return bytes_; }

private:
    std::vector<std::uint8_t> bytes_;
};

class Reader {
public:
    explicit Reader(std::span<const std::uint8_t> bytes) : bytes_(bytes) {}

    template <class T>
    T number() {
        static_assert(std::is_arithmetic_v<T> && !std::is_same_v<T, bool>);
        T v;
        std::memcpy(&v, take(sizeof v).data(), sizeof v);
        return v;
    }
    bool flag() {
        const auto v = number<std::uint8_t>();
        if (v > 1) throw Damaged("a yes or no is neither");
        return v == 1;
    }
    // How many things follow, each of at least `least` bytes: a count the rest cannot hold never reserves memory.
    std::size_t count(std::size_t least = 1) {
        const std::size_t n = number<std::uint32_t>();
        if (n > left() / least) throw Damaged("a count is larger than what is left");
        return n;
    }
    std::string text() {
        const auto b = take(count());
        return std::string(reinterpret_cast<const char*>(b.data()), b.size());
    }
    std::span<const std::uint8_t> sized() {
        const auto n = number<std::uint64_t>();
        if (n > left()) throw Damaged("a block is longer than what is left");
        return take(static_cast<std::size_t>(n));
    }
    std::span<const std::uint8_t> take(std::size_t n) {
        if (n > left()) throw Damaged("the bytes end too early");
        const auto out = bytes_.subspan(at_, n);
        at_ += n;
        return out;
    }
    std::size_t left() const { return bytes_.size() - at_; }

private:
    std::span<const std::uint8_t> bytes_;
    std::size_t at_ = 0;
};

} // namespace hc::cache
