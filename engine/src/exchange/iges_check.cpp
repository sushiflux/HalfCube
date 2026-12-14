// The fixed-column structure of an IGES file, checked before the kernel's reader sees it. That reader trusts the columns: a record of the
// wrong length, a section letter out of place or a directory field that is no number makes it read and write outside its buffers, which no
// guard can catch afterwards (the heap is damaged). So only files whose records all have the form of the format are handed to it:
//
//   - every record has exactly 80 characters (line ends CR, LF or CR LF; empty lines between records are ignored), none a control character
//   - column 73 is the section letter S, G, D, P or T, in that order (S and G at least once, T exactly once at the end)
//   - columns 74 to 80 are the record's number in its section, counting from 1
//   - the directory entry section has two records per entity; their fields are numbers or blank, but the reserved fields and the entity label
//   - every parameter data record points back to an odd directory record in columns 66 to 72
//
// Nothing is repaired: a file that fails is cad_unreadable with the record and the column that is wrong.
#include "exchange/cad_import.hpp"

#include <string>
#include <string_view>

namespace hc::exchange {

namespace {

[[noreturn]] void malformed(std::size_t record, const std::string& what) {
    cadUnreadable("syntax", "The IGES file is malformed at record " + std::to_string(record) + ": " + what + ".");
}

// A directory field: blank, or an integer with an optional sign, right-aligned with blanks before it.
bool isIntegerField(std::string_view s) {
    std::size_t i = 0;
    while (i < s.size() && s[i] == ' ') ++i;
    if (i == s.size()) return true;
    if (s[i] == '-' || s[i] == '+') ++i;
    if (i == s.size()) return false;
    for (; i < s.size(); ++i)
        if (s[i] < '0' || s[i] > '9') return false;
    return true;
}

bool isNumber(std::string_view s) {
    if (s.empty()) return false;
    for (const char c : s)
        if (c < '0' || c > '9') return false;
    return true;
}

long numberOf(std::string_view s) {
    long n = 0;
    for (const char c : s) {
        if (n > 9999999) return n;
        n = n * 10 + (c - '0');
    }
    return n;
}

} // namespace

void checkIgesStructure(std::span<const std::uint8_t> bytes) {
    const std::string_view text(reinterpret_cast<const char*>(bytes.data()), bytes.size());
    const std::string order = "SGDPT";
    std::size_t at = 0, record = 0;
    int section = 0;      // index into order of the current section
    long expected = 1;    // the next sequence number in the section
    long directory = 0;   // records of the directory section
    bool terminated = false;
    while (at < text.size()) {
        std::size_t end = at;
        while (end < text.size() && text[end] != '\n' && text[end] != '\r') ++end;
        const std::string_view line = text.substr(at, end - at);
        at = end;
        if (at < text.size() && text[at] == '\r') ++at;
        if (at < text.size() && text[at] == '\n') ++at;
        if (line.empty()) continue;
        ++record;
        if (terminated) malformed(record, "there is a record after the terminate section");
        if (line.size() != 80) malformed(record, "it has " + std::to_string(line.size()) + " characters instead of 80");
        for (std::size_t i = 0; i < line.size(); ++i) {
            const auto c = static_cast<unsigned char>(line[i]);
            if (c < 32 || c == 127) malformed(record, "column " + std::to_string(i + 1) + " holds a control character");
        }
        const char letter = line[72];
        const auto found = order.find(letter);
        if (found == std::string::npos) malformed(record, std::string("column 73 holds '") + letter + "', which is no section letter");
        const int now = static_cast<int>(found);
        if (now < section) malformed(record, std::string("the section ") + letter + " comes after the section " + order[static_cast<std::size_t>(section)]);
        if (now > section) {
            if (section == 0 && now != 1) malformed(record, "the global section is missing");
            section = now;
            expected = 1;
        }
        const std::string_view number = line.substr(73, 7);
        std::size_t digits = 0;
        while (digits < number.size() && number[digits] == ' ') ++digits;
        if (!isNumber(number.substr(digits)) || numberOf(number.substr(digits)) != expected)
            malformed(record, "columns 74 to 80 are not its number " + std::to_string(expected) + " in the section");
        ++expected;
        if (letter == 'D') {
            ++directory;
            const bool first = directory % 2 == 1;
            for (std::size_t field = 0; field < 9; ++field) {
                // The second record's fields 6 and 7 (columns 41 to 56) are reserved and field 8 (columns 57 to 64) is the entity label: text.
                if (!first && (field == 5 || field == 6 || field == 7)) continue;
                if (!isIntegerField(line.substr(field * 8, 8)))
                    malformed(record, "the directory field in columns " + std::to_string(field * 8 + 1) + " to " + std::to_string(field * 8 + 8) + " is no number");
            }
        } else if (letter == 'P') {
            const std::string_view back = line.substr(65, 7);
            std::size_t lead = 0;
            while (lead < back.size() && back[lead] == ' ') ++lead;
            if (!isNumber(back.substr(lead))) malformed(record, "columns 66 to 72 do not point to a directory entry");
            const long entry = numberOf(back.substr(lead));
            if (entry % 2 == 0 || entry > directory) malformed(record, "columns 66 to 72 point to " + std::to_string(entry) + ", which starts no directory entry");
        } else if (letter == 'T') {
            terminated = true;
        }
    }
    if (record == 0) malformed(0, "it has no record");
    if (directory % 2 != 0) malformed(record, "the directory section has an odd number of records");
    if (!terminated) malformed(record, "the terminate section is missing");
}

} // namespace hc::exchange
