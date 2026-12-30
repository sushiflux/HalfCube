#include "model/links.hpp"

#include "core/errors.hpp"
#include "features/feature.hpp"

#include <algorithm>
#include <array>
#include <map>
#include <optional>
#include <set>
#include <string>
#include <string_view>
#include <vector>

namespace hc::model {

namespace {

namespace err = protocol::err;

[[noreturn]] void bad(const std::string& message) { throw EngineError(err::kBadDocument, message); }

const std::string kRoot = "root";

std::string at(const std::string& list, std::size_t i) { return list + "[" + std::to_string(i) + "]"; }

bool isMarkLetter(char ch) { return ch >= 'a' && ch <= 'z'; }

// The mark of a number: letters a to y, the number written with 25 digits, ended by z (app/src/document/id-number.ts markOf).
std::string markOf(std::uint64_t n) {
    std::string letters;
    do {
        letters.insert(letters.begin(), static_cast<char>('a' + n % 25));
        n /= 25;
    } while (n > 0);
    return letters + "z";
}

// The mark everything of the part carries after its kind letter: the marks of the component's own id and the one its number makes. Nothing for an id that is no
// letter, marks and a number written the usual way (with a zero in front two ids would make one mark).
std::optional<std::string> partMark(const std::string& component) {
    if (component.size() < 2 || !isMarkLetter(component.front())) return std::nullopt;
    std::size_t digits = 1;
    bool letters = false;  // letters since the last z
    while (digits < component.size() && isMarkLetter(component[digits])) {
        if (component[digits] == 'z' && !letters) return std::nullopt;
        letters = component[digits] != 'z';
        ++digits;
    }
    if (letters) return std::nullopt;
    const std::string_view number = std::string_view(component).substr(digits);
    if (number.empty() || number.size() > 15 || (number.size() > 1 && number.front() == '0')) return std::nullopt;
    std::uint64_t n = 0;
    for (const char ch : number) {
        if (ch < '0' || ch > '9') return std::nullopt;
        n = n * 10 + static_cast<std::uint64_t>(ch - '0');
    }
    return component.substr(1, digits - 1) + markOf(n);
}

// The code points of a UTF-8 text (the reader of the messages has checked that it is one).
std::vector<char32_t> codePoints(const std::string& text) {
    std::vector<char32_t> out;
    out.reserve(text.size());
    for (const char ch : text) {
        const auto byte = static_cast<unsigned char>(ch);
        if ((byte & 0xC0u) == 0x80u) {
            if (!out.empty()) out.back() = (out.back() << 6u) | (byte & 0x3Fu);
        } else {
            out.push_back(byte < 0x80u ? byte : byte < 0xE0u ? byte & 0x1Fu : byte < 0xF0u ? byte & 0x0Fu : byte & 0x07u);
        }
    }
    return out;
}

// Control characters, line separators, and the characters that turn the direction of writing: a name with one of them shows as another name than it is.
bool isHiddenCharacter(char32_t c) {
    return c < 0x20u || (c >= 0x7Fu && c <= 0x9Fu) || c == 0x061Cu || c == 0x200Eu || c == 0x200Fu || (c >= 0x2028u && c <= 0x202Eu) || (c >= 0x2066u && c <= 0x2069u);
}

bool hasHiddenCharacter(const std::vector<char32_t>& text) { return std::any_of(text.begin(), text.end(), isHiddenCharacter); }

// CON, PRN, AUX, NUL, COM0 to COM9 and LPT0 to LPT9 (also with the raised digits 1 to 3), with any extension: Windows opens the device, whatever the folder.
bool isDeviceName(const std::vector<char32_t>& name) {
    std::u32string stem;
    for (const char32_t c : name) {
        if (c == U'.') break;
        stem.push_back(c >= U'a' && c <= U'z' ? c - 32 : c);
    }
    while (!stem.empty() && stem.back() == U' ') stem.pop_back();
    if (stem == U"CON" || stem == U"PRN" || stem == U"AUX" || stem == U"NUL") return true;
    if (stem.size() != 4 || (stem.rfind(U"COM", 0) != 0 && stem.rfind(U"LPT", 0) != 0)) return false;
    const char32_t last = stem.back();
    return (last >= U'0' && last <= U'9') || last == 0x00B9u || last == 0x00B2u || last == 0x00B3u;
}

// Why the text is no name of one file or folder, or nothing.
std::optional<std::string> nameFault(const std::string& name) {
    if (name.empty()) return "it is empty";
    const auto text = codePoints(name);
    if (text.size() > protocol::kMaxLinkFileNameChars) return "it has " + std::to_string(text.size()) + " characters, at most " + std::to_string(protocol::kMaxLinkFileNameChars) + " are allowed";
    if (name.find_first_of("/\\:*?\"<>|") != std::string::npos) return std::string("it holds one of / \\ : * ? \" < > |");
    if (hasHiddenCharacter(text)) return "it holds a control or direction character";
    if (name.back() == '.' || name.back() == ' ') return "it ends with a dot or a space";
    if (isDeviceName(text)) return "it is a device name of Windows";
    return std::nullopt;
}

// Why the text is no folder near the project, or nothing: at most two steps up, then only down.
std::optional<std::string> folderFault(const std::string& folder) {
    if (folder.empty()) return "it is empty";
    const std::size_t chars = codePoints(folder).size();
    if (chars > protocol::kMaxLinkFolderChars) return "it has " + std::to_string(chars) + " characters, at most " + std::to_string(protocol::kMaxLinkFolderChars) + " are allowed";
    std::size_t up = 0;
    bool down = false;
    for (std::size_t begin = 0; begin <= folder.size();) {
        const std::size_t end = std::min(folder.find('/', begin), folder.size());
        const std::string name = folder.substr(begin, end - begin);
        begin = end + 1;
        if (name == "..") {
            if (down || ++up > 2) return "it leads up more than twice, or up again after a folder";
            continue;
        }
        if (const auto fault = nameFault(name)) return "one of its names cannot be used: " + *fault;
        down = true;
    }
    return std::nullopt;
}

bool isDigest(const std::string& text) {
    return text.size() == 64 && std::all_of(text.begin(), text.end(), [](char ch) { return (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f'); });
}

// Which linked part an id or a component belongs to; empty for none.
class Parts {
public:
    explicit Parts(const std::vector<protocol::FileLink>& links) {
        for (const auto& link : links)
            if (const auto mark = partMark(link.component)) {
                byMark_.emplace(*mark, link.component);
                lengths_.insert(mark->size());
            }
    }

    // By the marks in the id, the innermost part when one lies in another.
    // A mark stands right behind the kind letter and ends with a z. Only the lengths marks really have are tried, the longest first: an id from a file can be millions of
    // letters long, and trying every z in it would take hours.
    std::string owner(const std::string& id) const {
        for (auto length = lengths_.rbegin(); length != lengths_.rend(); ++length) {
            if (id.size() <= *length || id[*length] != 'z') continue;
            const auto it = byMark_.find(id.substr(1, *length));
            if (it != byMark_.end()) return it->second;
        }
        return {};
    }

    // The part whose content lies in this component: the component itself when it is linked, else the part it belongs to.
    std::string home(const std::string& component) const {
        for (const auto& [mark, linked] : byMark_)
            if (linked == component) return linked;
        return owner(component);
    }

private:
    std::map<std::string, std::string> byMark_;
    std::set<std::size_t> lengths_;
};

std::string named(const std::string& part) { return part.empty() ? "no linked part" : "the linked part \"" + part + "\""; }

} // namespace

void checkLinks(const protocol::HalfCubeDocument& doc) {
    if (!doc.links) return;
    if (doc.format < static_cast<std::int64_t>(protocol::kDocumentFormatLinks))
        bad("document.links belongs to the format version " + std::to_string(protocol::kDocumentFormatLinks) + ", but the document has the version " + std::to_string(doc.format) + ".");
    const auto& links = *doc.links;
    if (links.size() > protocol::kMaxDocumentLinks)
        bad("document.links has " + std::to_string(links.size()) + " entries; a document has at most " + std::to_string(protocol::kMaxDocumentLinks) + " links.");

    std::set<std::string> components;
    for (const auto& c : doc.components) components.insert(c.id);
    std::set<std::string> placed;
    if (doc.occurrences)
        for (const auto& o : *doc.occurrences) placed.insert(o.component);

    const Parts parts(links);
    std::set<std::string> linked;
    for (std::size_t i = 0; i < links.size(); ++i) {
        const auto& link = links[i];
        const std::string where = at("document.links", i) + " (" + link.component + ")";
        if (!components.count(link.component)) bad(where + " names a component the document does not have.");
        if (link.component == kRoot) bad(where + " names the top component, which is no part of a file.");
        if (!partMark(link.component)) bad(where + " names a component whose id has no number, so its part cannot be told from the rest.");
        if (!linked.insert(link.component).second) bad(where + " is the second link of this component.");
        const auto project = codePoints(link.document);
        if (project.empty()) bad(where + ".document is empty.");
        if (project.size() > protocol::kMaxLinkDocumentIdChars)
            bad(where + ".document has " + std::to_string(project.size()) + " characters, at most " + std::to_string(protocol::kMaxLinkDocumentIdChars) + " are allowed.");
        if (hasHiddenCharacter(project)) bad(where + ".document holds a control or direction character.");
        if (!isDigest(link.digest)) bad(where + ".digest is not 64 lowercase hex characters.");
        if (const auto fault = nameFault(link.file)) bad(where + ".file is no file name: " + *fault + ".");
        if (link.folder) {
            if (!parts.owner(link.component).empty()) bad(where + ".folder stands on a link that came in with another part.");
            if (const auto fault = folderFault(*link.folder)) bad(where + ".folder is no folder near the project: " + *fault + ".");
        }
        if (!placed.count(link.component)) bad(where + " has no occurrence; a linked part has a space of its own.");
    }

    // Everything lies where its id says it belongs.
    std::map<std::string, std::string> homes;
    for (const auto& c : doc.components) homes.emplace(c.id, parts.home(c.id));
    const auto expect = [&](const std::string& path, const std::string& id, const std::string& container) {
        const std::string belongs = parts.owner(id);
        const auto home = homes.find(container);
        const std::string lies = home == homes.end() ? std::string() : home->second;
        if (belongs != lies) bad(path + " (" + id + ") belongs to " + named(belongs) + " by its id but lies in " + named(lies) + ".");
    };
    // A material or an appearance belongs to a part like the bodies that use it: shared with the rest of the document, changing it there would change the part.
    const auto uses = [&](const std::string& path, const std::string& id, const std::optional<std::string>& look) {
        if (!look) return;
        const std::string belongs = parts.owner(id), of = parts.owner(*look);
        if (belongs != of) bad(path + " (" + id + ") belongs to " + named(belongs) + " by its id but uses \"" + *look + "\", which belongs to " + named(of) + ".");
    };
    for (std::size_t i = 0; i < doc.components.size(); ++i) {
        const auto& c = doc.components[i];
        const std::string path = at("document.components", i);
        if (c.id != kRoot && !placed.count(c.id)) expect(path, c.id, c.parent.value_or(kRoot));
        for (std::size_t k = 0; k < c.bodies.size(); ++k) {
            const auto& b = c.bodies[k];
            const std::string body = at(path + ".bodies", k);
            expect(body, b.id, c.id);
            uses(body, b.id, b.material);
            uses(body, b.id, b.appearance);
            if (b.faceAppearances)
                for (const auto& f : *b.faceAppearances) uses(body, b.id, f.appearance);
        }
    }
    if (doc.materials)
        for (std::size_t i = 0; i < doc.materials->size(); ++i) uses(at("document.materials", i), (*doc.materials)[i].id, (*doc.materials)[i].appearance);
    for (std::size_t i = 0; i < doc.timeline.size(); ++i) expect(at("document.timeline", i), features::idOf(doc.timeline[i]), features::componentOf(doc.timeline[i]));
    if (doc.occurrences)
        for (std::size_t i = 0; i < doc.occurrences->size(); ++i) {
            const auto& o = (*doc.occurrences)[i];
            const std::string path = at("document.occurrences", i);
            expect(path, o.id, o.in);
            // A part inside a linked one is shown only there: placed outside as well, it would be something of the part outside of it.
            const std::string of = parts.owner(o.component), belongs = parts.owner(o.id);
            if (of != belongs) bad(path + " (" + o.id + ") belongs to " + named(belongs) + " by its id but places a component of " + named(of) + ".");
        }
    if (doc.joints)
        for (std::size_t i = 0; i < doc.joints->size(); ++i) expect(at("document.joints", i), (*doc.joints)[i].id, (*doc.joints)[i].in);
}

bool hasHiddenCharacter(const std::string& text) { return hasHiddenCharacter(codePoints(text)); }

} // namespace hc::model
