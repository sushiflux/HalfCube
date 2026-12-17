#include "features/several_parts.hpp"

#include "features/combine_ops.hpp"
#include "features/feature.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepExtrema_DistShapeShape.hxx>
#include <BRep_Builder.hxx>
#include <Precision.hxx>
#include <TopoDS_Compound.hxx>

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <set>
#include <unordered_map>
#include <unordered_set>
#include <utility>

namespace hc::features {

using model::BodyShape;
using model::Named;

namespace {

// The mark of a region in the names of its parts: FNV-1a, 64 bit, as 16 hex digits. These names are in saved projects, so it must never
// change. It is no hash for keys (hashOfKey): two regions with the same mark end in a name given twice, which the naming check refuses.
std::string markOfRegion(const std::string& region) {
    std::uint64_t h = 1469598103934665603ull;
    for (const char ch : region) {
        h ^= static_cast<unsigned char>(ch);
        h *= 1099511628211ull;
    }
    char buf[18];
    std::snprintf(buf, sizeof buf, "+%016llx", static_cast<unsigned long long>(h));
    return buf;
}

// While the parts are put together, a name told apart ends with the place of its part between these two, which no name contains. They never
// leave this file.
constexpr char kOpen = '\x01';
constexpr char kClose = '\x02';

// Where the numbers of pieces at the end of a name start ("f2:end#1#2": 6), or its length.
std::size_t pieceNumbersAt(const std::string& name) {
    std::size_t end = name.size();
    for (;;) {
        std::size_t at = end;
        while (at > 0 && name[at - 1] >= '0' && name[at - 1] <= '9') --at;
        if (at == end || at == 0 || name[at - 1] != '#') return end;
        end = at - 1;
    }
}

bool toldApart(const std::string& name) { return name.find(kOpen) != std::string::npos; }

// The text with every place replaced by what `mark` gives for it.
template <class Mark>
std::string withMarks(const std::string& text, Mark&& mark) {
    std::string out;
    for (std::size_t at = 0; at < text.size();) {
        const std::size_t open = text.find(kOpen, at);
        out.append(text, at, open == std::string::npos ? std::string::npos : open - at);
        if (open == std::string::npos) break;
        const std::size_t close = text.find(kClose, open);
        out += mark(static_cast<std::size_t>(std::stoul(text.substr(open + 1, close - open - 1))));
        at = close + 1;
    }
    return out;
}

// Calls `visit` for every name in the body that counts: the parts' names, then the names they absorbed, then the history.
template <class Visit>
void eachName(BodyShape& body, Visit&& visit) {
    for (std::vector<Named>* list : {&body.faces, &body.edges, &body.vertices})
        for (Named& n : *list) visit(n.name, 0);
    for (std::vector<Named>* list : {&body.faces, &body.edges, &body.vertices})
        for (Named& n : *list)
            for (std::string& name : n.absorbed) visit(name, 1);
    for (model::OpHistory::Entry& entry : body.history.entries) {
        visit(entry.input, 2);
        for (std::string& output : entry.outputs) visit(output, 2);
    }
}

// Tells every name apart that an earlier part has as well. Returns whether there was one.
bool tellApart(std::vector<BodyShape>& parts) {
    std::unordered_set<std::string> taken;  // the names of the earlier parts, without the numbers of pieces
    bool changed = false;
    for (std::size_t i = 0; i < parts.size(); ++i) {
        const std::string place = kOpen + std::to_string(i) + kClose;
        std::unordered_set<std::string> own;
        eachName(parts[i], [&](std::string& name, int kind) {
            const std::size_t at = pieceNumbersAt(name);
            const std::string base = name.substr(0, at);
            if (kind == 0) own.insert(base);
            if (!taken.count(base) || (kind != 0 && !own.count(base))) return;
            name.insert(at, place);
            changed = true;
        });
        taken.merge(own);
    }
    return changed;
}

// Takes the places out of the names again: a name becomes the plain one when nothing else has that, earlier parts first, and gets the marks
// of its regions otherwise. All pieces of one name go the same way.
template <class Mark>
void settleNames(BodyShape& body, Mark&& mark) {
    std::unordered_set<std::string> taken;
    std::vector<std::string> open[3];
    eachName(body, [&](std::string& name, int kind) {
        std::string base = name.substr(0, pieceNumbersAt(name));
        if (toldApart(base)) open[kind].push_back(std::move(base));
        else if (!toldApart(name)) taken.insert(std::move(base));
    });
    const auto places = [](const std::string& name) {
        std::vector<std::size_t> found;
        withMarks(name, [&](std::size_t i) {
            found.push_back(i);
            return std::string();
        });
        std::sort(found.rbegin(), found.rend());
        return found;
    };
    std::unordered_map<std::string, std::string> settled;
    for (std::vector<std::string>& names : open) {
        std::sort(names.begin(), names.end(), [&](const std::string& a, const std::string& b) {
            const auto pa = places(a), pb = places(b);
            return pa != pb ? pa < pb : a < b;
        });
        for (const std::string& name : names) {
            if (settled.count(name)) continue;
            std::string plain = withMarks(name, [](std::size_t) { return std::string(); });
            if (!taken.insert(plain).second) {
                plain = withMarks(name, mark);
                taken.insert(plain);
            }
            settled.emplace(name, std::move(plain));
        }
    }
    eachName(body, [&](std::string& name, int) {
        const std::size_t at = pieceNumbersAt(name);
        if (const auto it = settled.find(name.substr(0, at)); it != settled.end()) name = it->second + name.substr(at);
    });
}

} // namespace

model::ExtrudeOutcome assembleParts(std::vector<BodyShape> parts, const std::vector<SketchProfile>& regions, const std::string& what,
                                    const std::function<model::ExtrudeOutcome(std::vector<BodyShape>)>& assemble) {
    std::vector<BodyShape> told = parts;
    if (!tellApart(told)) return assemble(std::move(parts));
    std::optional<model::ExtrudeOutcome> plain;
    const std::size_t byOrder = naming::decidedByOrder();
    try {
        plain = assemble(std::move(parts));
        if (plain->body) return std::move(*plain);
    } catch (const model::detail::NameGivenTwice&) {
    } catch (const naming::NamingLost&) {
    }
    // What the thrown away run decided by order says nothing about this one.
    naming::forgetDecidedByOrder(byOrder);
    const auto mark = [&](std::size_t part) { return markOfRegion(regions[part].region.key); };
    model::ExtrudeOutcome apart;
    try {
        apart = assemble(std::move(told));
    } catch (const model::detail::NameGivenTwice& e) {
        throw model::detail::NameGivenTwice(e.code(), withMarks(e.what(), mark));
    } catch (const naming::NamingLost& e) {
        throw naming::NamingLost(withMarks(e.what(), mark));
    }
    if (apart.body) {
        settleNames(*apart.body, mark);
        model::detail::verifyNames(*apart.body, what);
        return apart;
    }
    if (plain) return std::move(*plain);
    if (apart.problem) {
        apart.problem->message = withMarks(apart.problem->message, mark);
        if (apart.problem->refs)
            for (std::string& ref : *apart.problem->refs) ref = withMarks(ref, mark);
    }
    return apart;
}

JoinedParts joinTouchingParts(std::vector<BodyShape> parts, const std::vector<SketchProfile>& regions, const std::string& step, const std::string& what,
                              const CancelCheck& cancelled) {
    JoinedParts out;
    const auto touching = [](const BodyShape& a, const BodyShape& b) {
        BRepExtrema_DistShapeShape distance(a.shape, b.shape);
        return distance.IsDone() && distance.Value() < 10.0 * Precision::Confusion();
    };
    const auto assemble = [&](std::vector<BodyShape> solids) {
        model::ExtrudeOutcome outcome;
        // A number per solid, new after every join, and the pairs known to stay apart: cells that meet only along an edge touch, but their
        // join is no one solid. They can still become one through a part that touches both.
        std::vector<int> ids;
        for (std::size_t i = 0; i < solids.size(); ++i) ids.push_back(static_cast<int>(i));
        int nextId = static_cast<int>(solids.size());
        std::set<std::pair<int, int>> apart;
        for (bool again = true; again && solids.size() > 1;) {
            again = false;
            for (std::size_t i = 0; i < solids.size() && !again; ++i)
                for (std::size_t j = i + 1; j < solids.size() && !again; ++j) {
                    if (apart.count({ids[i], ids[j]})) continue;
                    if (!touching(solids[i], solids[j])) {
                        apart.insert({ids[i], ids[j]});
                        continue;
                    }
                    CombineParams cp;
                    cp.step = step;
                    cp.targetId = step;
                    cp.label = what + " (joining the profiles that touch)";
                    cp.toolWhat = "a profile";
                    cp.cancelled = cancelled;
                    CombineOutcome fused = combine(solids[i], solids[j], CombineOp::Join, cp);
                    if (fused.problem && fused.problem->code == protocol::problem::kJoinDisjoint) {
                        apart.insert({ids[i], ids[j]});
                        continue;
                    }
                    if (fused.problem || !fused.body) {
                        outcome.problem = std::move(fused.problem);
                        outcome.check = std::move(fused.check);
                        return outcome;
                    }
                    solids[i] = std::move(*fused.body);
                    ids[i] = nextId++;
                    solids.erase(solids.begin() + static_cast<std::ptrdiff_t>(j));
                    ids.erase(ids.begin() + static_cast<std::ptrdiff_t>(j));
                    again = true;
                }
        }
        BodyShape body;
        if (solids.size() == 1) {
            body = std::move(solids.front());
        } else {
            BRep_Builder builder;
            TopoDS_Compound compound;
            builder.MakeCompound(compound);
            for (BodyShape& s : solids) {
                builder.Add(compound, s.shape);
                body.faces.insert(body.faces.end(), s.faces.begin(), s.faces.end());
                body.edges.insert(body.edges.end(), s.edges.begin(), s.edges.end());
                body.vertices.insert(body.vertices.end(), s.vertices.begin(), s.vertices.end());
                body.history.entries.insert(body.history.entries.end(), s.history.entries.begin(), s.history.entries.end());
            }
            body.shape = compound;
        }
        body.history.step = step;
        model::detail::verifyNames(body, what);
        out.solids = static_cast<int>(solids.size());
        outcome.body = std::move(body);
        return outcome;
    };
    model::ExtrudeOutcome joined = assembleParts(std::move(parts), regions, what, assemble);
    out.body = std::move(joined.body);
    out.problem = std::move(joined.problem);
    out.check = std::move(joined.check);
    return out;
}

} // namespace hc::features
