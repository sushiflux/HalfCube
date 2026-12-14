// A small, strict XML reader for the parts of a 3MF package: elements, attributes and namespaces, nothing else. It never expands entities
// besides the five predefined ones and character references, refuses a document type declaration (so no entity of a file can grow into
// gigabytes), and stops at maxXmlDepth levels of elements. Text between elements is skipped (3MF keeps everything it says in attributes),
// comments, processing instructions and CDATA sections are passed over.
//
// The reader calls back for every start and end of an element with the element's namespace URI resolved from the xmlns declarations in
// scope and its local name; attributes are handed over with their own resolved namespace (an attribute without a prefix has none, as the
// XML namespaces recommendation says). A document that breaks these rules is EngineError(mesh_unreadable, syntax) naming the part and
// the line.
#pragma once

#include "core/errors.hpp"

#include <cstddef>
#include <functional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace hc::mesh::xml {

struct Attribute {
    std::string ns;     // resolved namespace URI, empty for an attribute without a prefix
    std::string local;  // name without the prefix
    std::string value;  // with references replaced
};

struct Element {
    std::string ns;
    std::string local;
    std::vector<Attribute> attributes;   // without the namespace declarations
    std::vector<std::pair<std::string, std::string>> declarations;  // xmlns declarations made on this element: prefix ("" = default), URI

    // The value of the attribute without a namespace of that local name, or null.
    const std::string* attribute(std::string_view local) const;
    // The value of the attribute of that namespace and local name, or null.
    const std::string* attribute(std::string_view ns, std::string_view local) const;
};

struct Handler {
    // depth: 1 for the root element.
    std::function<void(const Element&, std::size_t depth)> start;
    std::function<void(const Element&, std::size_t depth)> end;
};

// Reads the whole document. part: its name inside the package for messages ("3D/3dmodel.model"). maxDepth: the deepest nesting allowed.
// The handler may throw; that ends the reading. The cancel check is asked every few thousand elements.
void scan(std::string_view text, const std::string& part, std::size_t maxDepth, const Handler& handler, const CancelCheck& cancelled);

} // namespace hc::mesh::xml
