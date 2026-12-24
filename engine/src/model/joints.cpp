#include "model/joints.hpp"

#include "core/errors.hpp"
#include "model/document.hpp"

#include <cmath>
#include <functional>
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

struct KindValues {
    std::size_t count;
    std::vector<std::size_t> lengths;  // the values that are distances in mm
};

// The values of each kind, in the order of Joint.values (app/src/assembly/joint-types.ts VALUE_KINDS).
const KindValues& valuesOf(const std::string& kind) {
    static const std::map<std::string, KindValues> kinds = {
        {"rigid", {0, {}}},       {"revolute", {1, {}}},    {"slider", {1, {0}}},  {"cylindrical", {2, {0}}},
        {"pinSlot", {2, {0}}},    {"planar", {3, {0, 1}}},  {"ball", {3, {}}},
    };
    return kinds.at(kind);  // the reader only lets the kinds of the enum through
}

// Where a component lies: itself when it has occurrences or is root, otherwise the space of its parent. checkOccurrences has made sure there is no circle.
class Spaces {
public:
    explicit Spaces(const protocol::HalfCubeDocument& doc) {
        for (const auto& c : doc.components) parent_.emplace(c.id, c.parent.value_or(kRoot));
        if (doc.occurrences)
            for (const auto& o : *doc.occurrences) placed_.insert(o.component);
    }
    // Empty for a component the document does not have.
    std::string of(const std::string& component) const {
        if (!parent_.count(component)) return {};
        std::string at = component;
        while (at != kRoot && !placed_.count(at)) at = parent_.at(at);
        return at;
    }

private:
    std::map<std::string, std::string> parent_;
    std::set<std::string> placed_;
};

void checkTurn(const protocol::Quaternion& q, const std::string& where) {
    const double length = std::sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
    if (!(std::abs(length - 1.0) <= kTurnTolerance)) bad(where + " has not the length 1; a turn is a unit quaternion.");
}

void checkEntry(const protocol::Joint& j, const std::string& path, const std::string& where) {
    if (j.id.empty()) bad(where + " has an empty id.");
    const KindValues& kind = valuesOf(j.kind);
    if (j.values.size() != kind.count)
        bad(where + " has " + std::to_string(j.values.size()) + " values; a joint of the kind " + j.kind + " has " + std::to_string(kind.count) + ".");
    bool finite = std::isfinite(j.offset.value_or(0.0)) && std::isfinite(j.angle.value_or(0.0));
    for (const double v : j.values) finite = finite && std::isfinite(v);
    if (!finite) bad(where + " has a value that is no finite number.");
    if (j.asBuilt && (j.offset || j.angle)) bad(where + " is made as built and has an offset or an angle as well; as built, its place is in asBuilt alone.");
    if (j.asBuilt) checkTurn(j.asBuilt->turn, where + ".asBuilt.turn");
    for (const auto& [name, side] : {std::pair<const char*, const protocol::JointSide*>{"a", &j.a}, {"b", &j.b}})
        if (side->x) {
            const auto& x = *side->x;
            if (!(std::isfinite(x.x) && std::isfinite(x.y) && std::isfinite(x.z) && std::hypot(x.x, x.y, x.z) > 1e-12)) bad(where + "." + name + ".x has no direction.");
        }
    if (j.limits) {
        if (j.kind == "ball") bad(where + " is a ball joint and has limits; a ball joint has none.");
        if (j.limits->size() != kind.count)
            bad(where + ".limits has " + std::to_string(j.limits->size()) + " entries; a joint of the kind " + j.kind + " has " + std::to_string(kind.count) + " values.");
        for (std::size_t k = 0; k < j.limits->size(); ++k) {
            const auto& l = (*j.limits)[k];
            const std::string at = where + ".limits[" + std::to_string(k) + "]";
            if (!(std::isfinite(l.min.value_or(0.0)) && std::isfinite(l.max.value_or(0.0)) && std::isfinite(l.rest.value_or(0.0)))) bad(at + " has a value that is no finite number.");
            if (l.min && l.max && *l.min > *l.max) bad(at + ".min is above its max.");
        }
    }
    if (j.link) {
        if (!(std::isfinite(j.link->ratio) && j.link->ratio != 0.0)) bad(where + ".link.ratio is no finite number other than 0.");
        if (kind.count != 1)
            bad(where + " follows another joint and has " + std::to_string(kind.count) + " values; only a joint with one value can follow one.");
    }
    // The lengths, against the model extent (limit_exceeded), named like the application names them.
    if (j.offset) checkModelExtent(*j.offset, path + ".offset");
    if (j.asBuilt) {
        checkModelExtent(j.asBuilt->move.x, path + ".asBuilt.move.x");
        checkModelExtent(j.asBuilt->move.y, path + ".asBuilt.move.y");
        checkModelExtent(j.asBuilt->move.z, path + ".asBuilt.move.z");
    }
    for (const std::size_t k : kind.lengths) checkModelExtent(j.values[k], path + ".values[" + std::to_string(k) + "]");
    if (j.limits)
        for (const std::size_t k : kind.lengths) {
            const auto& l = (*j.limits)[k];
            const std::string at = path + ".limits[" + std::to_string(k) + "]";
            if (l.min) checkModelExtent(*l.min, at + ".min");
            if (l.max) checkModelExtent(*l.max, at + ".max");
            if (l.rest) checkModelExtent(*l.rest, at + ".rest");
        }
}

// Each link names another joint of the document that has one value and follows none itself.
void checkLinks(const std::vector<protocol::Joint>& list, const std::function<std::string(std::size_t)>& whereOf) {
    std::map<std::string, const protocol::Joint*> byId;
    for (const auto& j : list) byId.emplace(j.id, &j);
    for (std::size_t i = 0; i < list.size(); ++i) {
        const protocol::Joint& j = list[i];
        if (!j.link) continue;
        const std::string where = whereOf(i);
        const std::string& target = j.link->joint;
        if (target == j.id) bad(where + " follows itself.");
        const auto it = byId.find(target);
        if (it == byId.end()) bad(where + ".link names the joint \"" + target + "\", which the document does not have.");
        const std::size_t count = valuesOf(it->second->kind).count;
        if (count != 1)
            bad(where + ".link names the joint \"" + target + "\", which has " + std::to_string(count) + " values; only a joint with one value can be followed.");
        if (it->second->link) bad(where + ".link names the joint \"" + target + "\", which follows another joint itself.");
    }
}

// The part the side lies on: its first occurrence, or empty for the geometry of the space itself.
void checkSide(const protocol::JointSide& side, const std::string& space, const std::string& at, const std::map<std::string, const protocol::Occurrence*>& occurrences,
               const Spaces& spaces) {
    if (side.path.size() > protocol::kMaxComponentDepth)
        bad(at + ".path has " + std::to_string(side.path.size()) + " occurrences; a way to a part has at most " + std::to_string(protocol::kMaxComponentDepth) + ".");
    std::string here = space;
    for (std::size_t k = 0; k < side.path.size(); ++k) {
        const std::string& id = side.path[k];
        const auto it = occurrences.find(id);
        const std::string index = "[" + std::to_string(k) + "]";
        if (it == occurrences.end()) bad(at + ".path" + index + " names the occurrence \"" + id + "\", which the document does not have.");
        if (spaces.of(it->second->in) != here)
            bad(at + ".path" + index + " (" + id + ") does not lie in the space of \"" + here + "\", " +
                (k == 0 ? "the space of the joint." : "the component of the occurrence before it."));
        here = it->second->component;
    }
}

} // namespace

void checkJoints(const protocol::HalfCubeDocument& doc) {
    if (!doc.joints) return;
    const auto& list = *doc.joints;
    if (doc.format < static_cast<std::int64_t>(protocol::kDocumentFormatJoints))
        bad("document.joints belongs to the format version " + std::to_string(protocol::kDocumentFormatJoints) + ", but the document has the version " + std::to_string(doc.format) + ".");
    if (list.size() > protocol::kMaxDocumentJoints)
        bad("document.joints has " + std::to_string(list.size()) + " entries; a document has at most " + std::to_string(protocol::kMaxDocumentJoints) + " joints.");
    const auto whereOf = [&](std::size_t i) { return "document.joints[" + std::to_string(i) + "] (" + list[i].id + ")"; };
    for (std::size_t i = 0; i < list.size(); ++i) checkEntry(list[i], "document.joints[" + std::to_string(i) + "]", whereOf(i));
    checkLinks(list, whereOf);

    const Spaces spaces(doc);
    std::map<std::string, const protocol::Occurrence*> occurrences;
    if (doc.occurrences)
        for (const auto& o : *doc.occurrences) occurrences.emplace(o.id, &o);
    for (std::size_t i = 0; i < list.size(); ++i) {
        const protocol::Joint& j = list[i];
        const std::string where = whereOf(i);
        const std::string space = spaces.of(j.in);
        if (space.empty()) bad(where + " lies in the component \"" + j.in + "\", which the document does not have.");
        checkSide(j.a, space, where + ".a", occurrences, spaces);
        checkSide(j.b, space, where + ".b", occurrences, spaces);
        const std::string a = j.a.path.empty() ? std::string() : j.a.path.front();
        const std::string b = j.b.path.empty() ? std::string() : j.b.path.front();
        if (a == b)
            bad(a.empty() ? where + " has both sides on the geometry of its space; a joint joins two different parts."
                          : where + " has both sides on the part \"" + a + "\"; a joint joins two different parts.");
    }
}

} // namespace hc::model
