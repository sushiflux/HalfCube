// The components a reader finds in a file, while it finds them, and the list the answer names (ImportedComponent): only those with a body in them or below
// them, each after the one it lies in. Shared by the STEP and IGES reader and the 3MF reader.
#pragma once

#include "generated/protocol.hpp"

#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <utility>
#include <vector>

namespace hc::exchange {

class ComponentTree {
public:
    // parent: a component added before, or none. The number of the new one.
    std::size_t add(std::string name, std::optional<std::size_t> parent, bool repeated) {
        nodes_.push_back({std::move(name), parent, repeated, false});
        return nodes_.size() - 1;
    }
    // A body lies in it.
    void use(std::size_t component) { nodes_[component].used = true; }
    bool used(std::size_t component) const { return nodes_[component].used; }
    std::size_t size() const { return nodes_.size(); }

    struct Result {
        std::vector<protocol::ImportedComponent> components;
        std::vector<std::optional<std::int64_t>> places;  // by the number add() gave: the place in components, or none when it was left out
    };
    // A parent always has a smaller number, so one pass from the end carries "used" all the way up.
    void useParents() {
        for (std::size_t i = nodes_.size(); i-- > 0;)
            if (nodes_[i].used && nodes_[i].parent) nodes_[*nodes_[i].parent].used = true;
    }
    Result finish() {
        useParents();
        Result out;
        out.places.resize(nodes_.size());
        for (std::size_t i = 0; i < nodes_.size(); ++i) {
            if (!nodes_[i].used) continue;
            protocol::ImportedComponent c;
            c.name = std::move(nodes_[i].name);
            if (nodes_[i].parent) c.parent = out.places[*nodes_[i].parent];
            if (nodes_[i].repeated) c.repeated = true;
            out.places[i] = static_cast<std::int64_t>(out.components.size());
            out.components.push_back(std::move(c));
        }
        return out;
    }

private:
    struct Node {
        std::string name;
        std::optional<std::size_t> parent;
        bool repeated = false;
        bool used = false;
    };
    std::vector<Node> nodes_;
};

} // namespace hc::exchange
