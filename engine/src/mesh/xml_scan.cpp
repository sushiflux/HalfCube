#include "mesh/xml_scan.hpp"

#include "mesh/mesh_builder.hpp"

#include <cstdint>
#include <utility>

namespace hc::mesh::xml {

namespace {

constexpr std::string_view kXmlNamespace = "http://www.w3.org/XML/1998/namespace";
// Elements between two looks at the cancel check.
constexpr std::size_t kCancelEvery = 4096;
// Most attributes (namespace declarations included) of one element, and most namespace declarations in scope at once. 3MF elements have a
// handful; the limits keep the duplicate check and the prefix lookups, which compare each with each, from growing with the square of a
// crafted element between two looks at the cancel check.
constexpr std::size_t kMostAttributes = 256;
constexpr std::size_t kMostDeclarations = 256;

bool isNameStart(unsigned char c) { return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c == '_' || c == ':' || c >= 0x80; }
bool isNameChar(unsigned char c) { return isNameStart(c) || (c >= '0' && c <= '9') || c == '-' || c == '.'; }
bool isSpace(char c) { return c == ' ' || c == '\t' || c == '\r' || c == '\n'; }

void appendUtf8(std::string& out, std::uint32_t cp) {
    if (cp < 0x80) {
        out.push_back(static_cast<char>(cp));
    } else if (cp < 0x800) {
        out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    } else if (cp < 0x10000) {
        out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    } else {
        out.push_back(static_cast<char>(0xF0 | (cp >> 18)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    }
}

struct RawAttribute {
    std::string_view name;
    std::string value;
};

// One open element: its raw name and the namespace declarations it made (prefix, URI), so they leave scope with it.
struct Open {
    std::string_view name;
    std::size_t declarations = 0;
};

class Scanner {
public:
    Scanner(std::string_view text, const std::string& part, std::size_t maxDepth, const Handler& handler, const CancelCheck& cancelled)
        : text_(text), part_(part), maxDepth_(maxDepth), handler_(handler), cancelled_(cancelled) {}

    void run() {
        bool root = false;
        bool rootDone = false;
        while (at_ < text_.size()) {
            const std::size_t lt = text_.find('<', at_);
            if (lt == std::string_view::npos) {
                if (!onlySpace(text_.substr(at_)) && open_.empty()) fail("text after the end of the document");
                at_ = text_.size();
                break;
            }
            if (open_.empty() && !onlySpace(text_.substr(at_, lt - at_))) fail("text outside the root element");
            checkText(lt);
            at_ = lt;
            if (startsWith("<?")) {
                skipPast("?>", "a processing instruction that does not end");
            } else if (startsWith("<!--")) {
                skipPast("-->", "a comment that does not end");
            } else if (startsWith("<![CDATA[")) {
                if (open_.empty()) fail("a CDATA section outside the root element");
                skipPast("]]>", "a CDATA section that does not end");
            } else if (startsWith("<!")) {
                // A document type declaration could define entities; 3MF parts never have one.
                fail("a document type declaration, which 3MF parts must not have");
            } else if (startsWith("</")) {
                endTag();
                if (open_.empty()) rootDone = true;
            } else {
                if (rootDone) fail("a second root element");
                root = true;
                startTag();
                if (open_.empty()) rootDone = true;
            }
        }
        if (!root) fail("no element at all");
        if (!open_.empty()) fail("the element <" + shown(open_.back().name) + "> is not closed at the end of the part");
    }

private:
    [[noreturn]] void fail(const std::string& what) const {
        std::size_t line = 1;
        const std::size_t upTo = at_ < text_.size() ? at_ : text_.size();
        for (std::size_t i = 0; i < upTo; ++i)
            if (text_[i] == '\n') ++line;
        unreadable("syntax", "The 3MF part " + shown(part_) + " is no valid XML at line " + std::to_string(line) + ": " + what + ".");
    }

    bool startsWith(std::string_view s) const { return text_.substr(at_, s.size()) == s; }
    static bool onlySpace(std::string_view s) {
        for (const char c : s)
            if (!isSpace(c)) return false;
        return true;
    }
    void skipPast(std::string_view end, const char* what) {
        const std::size_t found = text_.find(end, at_);
        if (found == std::string_view::npos) fail(what);
        at_ = found + end.size();
    }
    void skipSpace() {
        while (at_ < text_.size() && isSpace(text_[at_])) ++at_;
    }
    std::string_view name() {
        const std::size_t from = at_;
        if (at_ >= text_.size() || !isNameStart(static_cast<unsigned char>(text_[at_]))) fail("a name is missing");
        while (at_ < text_.size() && isNameChar(static_cast<unsigned char>(text_[at_]))) ++at_;
        return text_.substr(from, at_ - from);
    }

    // The value between quotes with references replaced; '<' is not allowed there.
    std::string value() {
        if (at_ >= text_.size() || (text_[at_] != '"' && text_[at_] != '\'')) fail("an attribute value without quotes");
        const char quote = text_[at_++];
        std::string out;
        while (true) {
            if (at_ >= text_.size()) fail("an attribute value that does not end");
            const char c = text_[at_];
            if (c == quote) {
                ++at_;
                return out;
            }
            if (c == '<') fail("'<' inside an attribute value");
            if (c == '&') {
                reference(out);
                continue;
            }
            // Attribute value normalisation: white space characters become a space.
            out.push_back(c == '\t' || c == '\n' || c == '\r' ? ' ' : c);
            ++at_;
        }
    }

    // Character data up to `end`: its content is not used, but its references must be ones the scanner reads.
    void checkText(std::size_t end) {
        std::string ignored;
        while (at_ < end) {
            const std::size_t amp = text_.find('&', at_);
            if (amp == std::string_view::npos || amp >= end) break;
            at_ = amp;
            reference(ignored);
            ignored.clear();
        }
        at_ = end;
    }

    void reference(std::string& out) {
        const std::size_t semi = text_.find(';', at_);
        if (semi == std::string_view::npos || semi - at_ > 12) fail("an '&' that starts no reference");
        const std::string_view ref = text_.substr(at_ + 1, semi - at_ - 1);
        at_ = semi + 1;
        if (ref == "lt") out.push_back('<');
        else if (ref == "gt") out.push_back('>');
        else if (ref == "amp") out.push_back('&');
        else if (ref == "quot") out.push_back('"');
        else if (ref == "apos") out.push_back('\'');
        else if (ref.size() >= 2 && ref[0] == '#') {
            std::uint32_t cp = 0;
            const bool hex = ref[1] == 'x';
            const std::string_view digits = ref.substr(hex ? 2 : 1);
            if (digits.empty()) fail("an empty character reference");
            for (const char d : digits) {
                std::uint32_t v;
                if (d >= '0' && d <= '9') v = static_cast<std::uint32_t>(d - '0');
                else if (hex && d >= 'a' && d <= 'f') v = static_cast<std::uint32_t>(d - 'a' + 10);
                else if (hex && d >= 'A' && d <= 'F') v = static_cast<std::uint32_t>(d - 'A' + 10);
                else fail("a character reference with the digit '" + shown(std::string_view(&d, 1)) + "'");
                cp = cp * (hex ? 16 : 10) + v;
                if (cp > 0x10FFFF) fail("a character reference beyond Unicode");
            }
            if (cp == 0 || (cp >= 0xD800 && cp <= 0xDFFF)) fail("a character reference to a code point XML does not allow");
            appendUtf8(out, cp);
        } else {
            fail("the reference &" + shown(ref) + "; (only the five predefined entities and character references are read)");
        }
    }

    // The namespace of a prefix in scope; "" for no prefix without a default declaration.
    std::string resolve(std::string_view prefix, bool isAttribute) const {
        if (prefix.empty() && isAttribute) return {};
        if (prefix == "xml") return std::string(kXmlNamespace);
        for (auto it = scope_.rbegin(); it != scope_.rend(); ++it)
            if (it->first == prefix) return it->second;
        if (prefix.empty()) return {};
        fail("the prefix " + shown(prefix) + " has no namespace declaration");
    }

    static std::pair<std::string_view, std::string_view> split(std::string_view qname) {
        const std::size_t colon = qname.find(':');
        if (colon == std::string_view::npos) return {{}, qname};
        return {qname.substr(0, colon), qname.substr(colon + 1)};
    }

    void startTag() {
        ++at_;  // '<'
        const std::string_view qname = name();
        std::vector<RawAttribute> raw;
        bool selfClosing = false;
        while (true) {
            const std::size_t before = at_;
            skipSpace();
            if (at_ >= text_.size()) fail("a start tag that does not end");
            if (text_[at_] == '>') {
                ++at_;
                break;
            }
            if (startsWith("/>")) {
                at_ += 2;
                selfClosing = true;
                break;
            }
            if (before == at_) fail("attributes without space between them");
            const std::string_view an = name();
            skipSpace();
            if (at_ >= text_.size() || text_[at_] != '=') fail("the attribute " + shown(an) + " has no value");
            ++at_;
            skipSpace();
            std::string v = value();
            if (raw.size() >= kMostAttributes) fail("more than " + std::to_string(kMostAttributes) + " attributes in one element");
            for (const RawAttribute& r : raw)
                if (r.name == an) fail("the attribute " + shown(an) + " twice in one element");
            raw.push_back({an, std::move(v)});
        }
        if (open_.size() + 1 > maxDepth_) fail("elements nested deeper than " + std::to_string(maxDepth_) + " levels");

        // Declarations first: they count for the element's own name and attributes.
        std::size_t declared = 0;
        for (const RawAttribute& r : raw) {
            if (r.name == "xmlns") {
                scope_.emplace_back(std::string_view{}, r.value);
                ++declared;
            } else if (r.name.starts_with("xmlns:")) {
                const std::string_view prefix = r.name.substr(6);
                if (prefix.empty() || r.value.empty()) fail("an empty namespace declaration");
                scope_.emplace_back(prefix, r.value);
                ++declared;
            }
        }
        if (scope_.size() > kMostDeclarations) fail("more than " + std::to_string(kMostDeclarations) + " namespace declarations in scope");
        Element element;
        const auto [prefix, local] = split(qname);
        element.ns = resolve(prefix, false);
        element.local = std::string(local);
        for (std::size_t i = scope_.size() - declared; i < scope_.size(); ++i) element.declarations.emplace_back(std::string(scope_[i].first), scope_[i].second);
        for (RawAttribute& r : raw) {
            if (r.name == "xmlns" || r.name.starts_with("xmlns:")) continue;
            const auto [ap, al] = split(r.name);
            element.attributes.push_back({resolve(ap, true), std::string(al), std::move(r.value)});
        }
        open_.push_back({qname, declared});
        if (++elements_ % kCancelEvery == 0) throwIfCancelled(cancelled_, kReading);
        if (handler_.start) handler_.start(element, open_.size());
        if (selfClosing) close(element);
        else current_.push_back(std::move(element));
    }

    void endTag() {
        at_ += 2;  // "</"
        const std::string_view qname = name();
        skipSpace();
        if (at_ >= text_.size() || text_[at_] != '>') fail("an end tag that does not end");
        ++at_;
        if (open_.empty()) fail("the end tag </" + shown(qname) + "> without a start tag");
        if (open_.back().name != qname) fail("the end tag </" + shown(qname) + "> where </" + shown(open_.back().name) + "> belongs");
        Element element = std::move(current_.back());
        current_.pop_back();
        close(element);
    }

    void close(const Element& element) {
        const std::size_t depth = open_.size();
        if (handler_.end) handler_.end(element, depth);
        for (std::size_t i = 0; i < open_.back().declarations; ++i) scope_.pop_back();
        open_.pop_back();
    }

    std::string_view text_;
    const std::string& part_;
    std::size_t maxDepth_;
    const Handler& handler_;
    const CancelCheck& cancelled_;
    std::size_t at_ = 0;
    std::size_t elements_ = 0;
    std::vector<Open> open_;
    std::vector<Element> current_;
    std::vector<std::pair<std::string_view, std::string>> scope_;
};

} // namespace

const std::string* Element::attribute(std::string_view name) const {
    for (const Attribute& a : attributes)
        if (a.ns.empty() && a.local == name) return &a.value;
    return nullptr;
}

const std::string* Element::attribute(std::string_view space, std::string_view name) const {
    for (const Attribute& a : attributes)
        if (a.ns == space && a.local == name) return &a.value;
    return nullptr;
}

void scan(std::string_view text, const std::string& part, std::size_t maxDepth, const Handler& handler, const CancelCheck& cancelled) {
    if (text.starts_with("\xEF\xBB\xBF")) text.remove_prefix(3);
    Scanner(text, part, maxDepth, handler, cancelled).run();
}

} // namespace hc::mesh::xml
