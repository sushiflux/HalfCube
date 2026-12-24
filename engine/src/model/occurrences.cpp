#include "model/occurrences.hpp"

#include "features/feature.hpp"
#include "model/document.hpp"

#include <algorithm>
#include <cmath>
#include <map>
#include <set>
#include <string>
#include <vector>

namespace hc::model {

namespace {

namespace err = protocol::err;

[[noreturn]] void bad(const std::string& message) { throw EngineError(err::kBadDocument, message); }

// How far the length of a stored turn may be from 1 (the application takes the same).
constexpr double kTurnTolerance = 1e-6;

const std::string kRoot = "root";

// What the kinds are asked for their needs with: no rebuild runs, so there are no results, only the document.
class CheckContext final : public features::StepContext {
public:
    explicit CheckContext(const protocol::HalfCubeDocument& doc) : doc_(doc) {
        for (const auto& c : doc.components)
            for (const auto& b : c.bodies) creators_.emplace(b.id, b.createdBy);
    }
    const protocol::HalfCubeDocument& document() const override { return doc_; }
    const std::string& path() const override { return none_; }
    DisplayAccuracy accuracy() const override { return DisplayAccuracy::Normal; }
    const CancelCheck& cancelled() const override { return never_; }
    std::optional<features::StepRecord> step(const std::string&) const override { return std::nullopt; }
    bool failed(const std::string&) const override { return false; }
    std::optional<features::BodyState> body(const std::string&) const override { return std::nullopt; }
    const std::string& creatorOf(const std::string& body) const override {
        const auto it = creators_.find(body);
        return it == creators_.end() ? none_ : it->second;
    }
    std::optional<std::string> endedBy(const std::string&) const override { return std::nullopt; }

private:
    const protocol::HalfCubeDocument& doc_;
    std::map<std::string, std::string> creators_;
    std::string none_;
    CancelCheck never_;
};

struct Node {
    const protocol::Component* component = nullptr;
    std::string where;
    std::vector<std::size_t> containers;  // what it lies in, each once, the first occurrence first
    std::vector<std::size_t> holds;       // what lies in it
    std::vector<std::size_t> placed;      // one entry per occurrence: the component it lies in
    std::size_t open = 0;                 // containers not reached yet
    std::uint32_t depth = 0;
    std::uint32_t times = 0;              // places, counted up to one more than the limit
    std::size_t space = 0;
};

void checkEntry(const protocol::Occurrence& o, const std::string& path, const std::map<std::string, std::size_t>& byId, const protocol::HalfCubeDocument& doc) {
    const std::string where = path + " (" + o.id + ")";
    if (o.id.empty()) bad(where + " has an empty id.");
    if (const auto pos = o.id.find_first_of("/@"); pos != std::string::npos)
        bad(where + " has the id \"" + o.id + "\" with the character '" + o.id.substr(pos, 1) +
            "'; the id of an occurrence holds none of / @ (a place is written as the ids on the way to it).");
    if (o.component == kRoot) bad(where + " places the top component, which lies in no other one.");
    const auto component = byId.find(o.component);
    if (component == byId.end()) bad(where + " places the component \"" + o.component + "\", which the document does not have.");
    if (const auto& parent = doc.components[component->second].parent)
        bad(where + " places the component \"" + o.component + "\", which names the parent \"" + *parent + "\"; a component with occurrences has none, they say what it lies in.");
    if (!byId.count(o.in)) bad(where + " lies in the component \"" + o.in + "\", which the document does not have.");
    if (!o.place) return;
    const auto& q = o.place->turn;
    const double length = std::sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
    if (!(std::abs(length - 1.0) <= kTurnTolerance)) bad(where + ".place.turn has not the length 1; a turn is a unit quaternion.");
    checkModelExtent(o.place->move.x, path + ".place.move.x");
    checkModelExtent(o.place->move.y, path + ".place.move.y");
    checkModelExtent(o.place->move.z, path + ".place.move.z");
}

// The steps that cross from one space into another: a body a step makes lies in the space of the step, and so does every step it needs. That covers every
// body a step reads, changes or uses up as well, because it needs the step that made it.
void checkSpaces(const protocol::HalfCubeDocument& doc, const features::Registry& registry, const std::vector<Node>& nodes, const std::map<std::string, std::size_t>& byId) {
    std::map<std::string, std::size_t> spaceOfStep;
    for (const protocol::Feature& f : doc.timeline) spaceOfStep.emplace(features::idOf(f), nodes[byId.at(features::componentOf(f))].space);
    std::map<std::string, std::vector<std::pair<std::string, std::size_t>>> made;
    for (std::size_t i = 0; i < doc.components.size(); ++i)
        for (const auto& b : doc.components[i].bodies) made[b.createdBy].emplace_back(b.id, nodes[i].space);
    const auto name = [&](std::size_t space) { return "\"" + doc.components[space].id + "\""; };
    const CheckContext ctx(doc);
    for (std::size_t i = 0; i < doc.timeline.size(); ++i) {
        const protocol::Feature& f = doc.timeline[i];
        const std::string& id = features::idOf(f);
        const std::size_t own = spaceOfStep.at(id);
        const std::string where = "document.timeline[" + std::to_string(i) + "] (" + id + ") works in the space of " + name(own);
        if (const auto bodies = made.find(id); bodies != made.end())
            for (const auto& [body, space] : bodies->second)
                if (space != own) bad(where + " but makes the body \"" + body + "\" in the space of " + name(space) + "; a step stays in one space.");
        for (const std::string& need : registry.of(f).needs(f, ctx))
            if (const auto it = spaceOfStep.find(need); it != spaceOfStep.end() && it->second != own)
                bad(where + " but uses the step \"" + need + "\" in the space of " + name(it->second) + "; a step stays in one space.");
    }
}

} // namespace

void checkOccurrences(const protocol::HalfCubeDocument& doc, const features::Registry& registry) {
    if (!doc.occurrences) return;
    const auto& list = *doc.occurrences;
    constexpr std::uint32_t kMost = protocol::kMaxOccurrencePlaces;
    const std::string most = std::to_string(kMost);
    if (doc.format < static_cast<std::int64_t>(protocol::kDocumentFormatOccurrences))
        bad("document.occurrences belongs to the format version " + std::to_string(protocol::kDocumentFormatOccurrences) + ", but the document has the version " + std::to_string(doc.format) + ".");
    // The length first: every entry is one place at least, and nothing below walks a list of any length.
    if (list.size() > kMost) bad("document.occurrences has " + std::to_string(list.size()) + " entries; a document has at most " + most + " places.");

    std::map<std::string, std::size_t> byId;
    for (std::size_t i = 0; i < doc.components.size(); ++i) byId.emplace(doc.components[i].id, i);
    for (std::size_t i = 0; i < list.size(); ++i) checkEntry(list[i], "document.occurrences[" + std::to_string(i) + "]", byId, doc);

    // What lies in what. Walked with lists and not with calls, so a document with any nesting is answered.
    std::vector<Node> nodes(doc.components.size());
    for (const auto& o : list) {
        Node& n = nodes[byId.at(o.component)];
        const std::size_t in = byId.at(o.in);
        n.placed.push_back(in);
        if (std::find(n.containers.begin(), n.containers.end(), in) == n.containers.end()) n.containers.push_back(in);
    }
    for (std::size_t i = 0; i < nodes.size(); ++i) {
        nodes[i].component = &doc.components[i];
        nodes[i].where = "document.components[" + std::to_string(i) + "] (" + doc.components[i].id + ")";
        if (doc.components[i].id != kRoot && nodes[i].placed.empty()) nodes[i].containers.push_back(byId.at(doc.components[i].parent.value_or(kRoot)));
        nodes[i].open = nodes[i].containers.size();
        for (const std::size_t in : nodes[i].containers) nodes[in].holds.push_back(i);
    }
    std::vector<std::size_t> order;
    order.reserve(nodes.size());
    for (std::size_t i = 0; i < nodes.size(); ++i)
        if (nodes[i].open == 0) order.push_back(i);
    for (std::size_t k = 0; k < order.size(); ++k)
        for (const std::size_t i : nodes[order[k]].holds) {
            nodes[i].depth = std::max(nodes[i].depth, nodes[order[k]].depth + 1);
            if (--nodes[i].open == 0) order.push_back(i);
        }
    if (order.size() < nodes.size()) {
        // What is left lies in a circle or below one: going up in it comes back to a component of the circle.
        std::size_t at = 0;
        while (nodes[at].open == 0) ++at;
        std::set<std::size_t> seen;
        while (seen.insert(at).second)
            at = *std::find_if(nodes[at].containers.begin(), nodes[at].containers.end(), [&](std::size_t in) { return nodes[in].open > 0; });
        bad(nodes[at].where + " lies in itself: what the components and their occurrences lie in forms a circle.");
    }
    for (const std::size_t i : order)
        if (nodes[i].depth > protocol::kMaxComponentDepth)
            bad(nodes[i].where + " lies " + std::to_string(nodes[i].depth) + " levels below root; at most " + std::to_string(protocol::kMaxComponentDepth) + " are allowed.");

    // The places, counted without laying them out and never further than one more than the limit.
    const auto capped = [](std::uint64_t n) { return static_cast<std::uint32_t>(std::min<std::uint64_t>(n, kMost + 1u)); };
    std::uint32_t places = 0;
    std::uint32_t bodies = 0;
    for (const std::size_t i : order) {
        Node& n = nodes[i];
        if (n.placed.empty()) {
            n.times = n.containers.empty() ? 1 : nodes[n.containers.front()].times;
            n.space = n.containers.empty() ? i : nodes[n.containers.front()].space;
        } else {
            for (const std::size_t in : n.placed) n.times = capped(static_cast<std::uint64_t>(n.times) + nodes[in].times);
            n.space = i;
            places = capped(static_cast<std::uint64_t>(places) + n.times);
        }
        bodies = capped(bodies + static_cast<std::uint64_t>(n.times) * n.component->bodies.size());
    }
    if (places > kMost) bad("document.occurrences puts components at more than " + most + " places, counted through everything they lie in.");
    if (bodies > kMost) bad("document.occurrences shows more than " + most + " bodies, each counted once for every place of its component.");
    checkSpaces(doc, registry, nodes, byId);
}

} // namespace hc::model
