// The numbers of the entities of a STEP file, checked before the kernel's reader sees it. That reader takes the number of an entity for unique; when two entities
// have the same one, it falls back to a search through tables it does not fill completely, and depending on what was in that memory before, the search
// reads outside them or never ends. Neither can be stopped from outside: the reader asks nobody while it parses. A reference to a number that stands for two
// entities has no one meaning either, so such a file is refused, with the number.
//
// The text is split the way the reader splits it, so a number in a comment or in a text is none: a text ends at an apostrophe that a comma or a closing
// parenthesis follows (after spaces, quotation marks and line ends), an entity is # and digits with = after them (after spaces and tabs), and nothing counts after
// the end of the file's last section.
#include "exchange/cad_import.hpp"

#include <algorithm>
#include <cstdint>
#include <limits>
#include <string>
#include <string_view>
#include <vector>

namespace hc::exchange {

namespace {

bool isDigit(char c) { return c >= '0' && c <= '9'; }
char upper(char c) { return c >= 'a' && c <= 'z' ? static_cast<char>(c - 'a' + 'A') : c; }
bool isWord(char c) { return isDigit(c) || (upper(c) >= 'A' && upper(c) <= 'Z') || c == '_'; }

bool startsWith(std::string_view text, std::size_t at, std::string_view word) {
    if (text.size() - at < word.size()) return false;
    for (std::size_t i = 0; i < word.size(); ++i)
        if (upper(text[at + i]) != word[i]) return false;
    return true;
}

// The place after the text that starts with the apostrophe at `at`.
std::size_t afterText(std::string_view text, std::size_t at) {
    for (std::size_t i = text.find('\'', at + 1); i != std::string_view::npos; i = text.find('\'', i + 1)) {
        std::size_t next = i + 1;
        while (next < text.size() && (text[next] == ' ' || text[next] == '"' || text[next] == '\n' || text[next] == '\r')) ++next;
        if (next < text.size() && (text[next] == ')' || text[next] == ',')) return i + 1;
    }
    return text.size();
}

} // namespace

void checkStepNumbers(std::span<const std::uint8_t> bytes) {
    const std::string_view text(reinterpret_cast<const char*>(bytes.data()), bytes.size());
    // Nearly every program writes the numbers in ascending order; only the others are sorted in the end.
    std::vector<std::int32_t> numbers;
    bool ascending = true;
    for (std::size_t at = 0; at < text.size();) {
        const char c = text[at];
        if (c == '/' && at + 1 < text.size() && text[at + 1] == '*') {
            const std::size_t end = text.find("*/", at + 2);
            at = end == std::string_view::npos ? text.size() : end + 2;
        } else if (c == '\'') {
            at = afterText(text, at);
        } else if (c == '#') {
            std::size_t end = at + 1;
            std::int64_t number = 0;
            // A number too large for the reader becomes the largest it knows.
            for (; end < text.size() && isDigit(text[end]); ++end) number = std::min<std::int64_t>(number * 10 + (text[end] - '0'), std::numeric_limits<std::int32_t>::max());
            const bool digits = end > at + 1;
            at = end;
            while (end < text.size() && (text[end] == ' ' || text[end] == '\t')) ++end;
            // 0 is no number to the reader.
            if (!digits || number == 0 || end >= text.size() || text[end] != '=') continue;
            ascending = ascending && (numbers.empty() || numbers.back() < number);
            numbers.push_back(static_cast<std::int32_t>(number));
        } else if (isWord(c)) {
            if (startsWith(text, at, "END-ISO") || startsWith(text, at, "ENDSTEP;")) break;
            while (at < text.size() && isWord(text[at])) ++at;
        } else {
            ++at;
        }
    }
    if (ascending) return;
    std::sort(numbers.begin(), numbers.end());
    const auto twice = std::adjacent_find(numbers.begin(), numbers.end());
    if (twice != numbers.end())
        cadUnreadable("syntax", "The STEP file is damaged: it has more than one entity with the number #" + std::to_string(*twice) + ", so a reference to it has no one meaning.");
}

} // namespace hc::exchange
