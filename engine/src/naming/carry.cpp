#include "naming/carry.hpp"

#include "model/shape_tools.hpp"
#include "naming/edge_direction.hpp"
#include "naming/face_direction.hpp"

#include <BRepTools_History.hxx>
#include <ShapeUpgrade_UnifySameDomain.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>

#include <algorithm>
#include <map>
#include <memory>
#include <set>
#include <tuple>

namespace hc::naming {

using namespace hc::model;
using namespace hc::model::detail;

namespace {

thread_local std::size_t byOrder = 0;

} // namespace

std::size_t decidedByOrder() { return byOrder; }
void noteDecidedByOrder() { ++byOrder; }
void forgetDecidedByOrder(std::size_t before) { byOrder = std::min(byOrder, before); }

std::string baseName(const std::string& name) { return name.substr(0, name.find('#')); }

// Carries the names of the inputs onto the parts of one kind of an operation's result, through that operation's own
// history: op.removed(s) says the part was removed, op.modified(s) lists what became of it (empty: unchanged). The lists are taken
// in order, so where parts become one the name of the first list wins. Parts no input name reaches stay empty in the
// returned list (index order of TopExp::MapShapes on the result).
// combined (optional): set for the parts that received two or more pieces of one split name (same baseName).
// sources (optional): the input part each name comes from, null where none reaches.
std::vector<std::string> carryNames(const ShapeHistory& op, const ShapeMap& all, const std::vector<const std::vector<Named>*>& inputs,
                                    OpHistory& history, std::vector<bool>* combined, std::vector<const Named*>* sources, std::vector<int>* open,
                                    std::vector<std::vector<const Named*>>* lost) {
    std::vector<std::string> nameAt(static_cast<std::size_t>(all.Extent()));
    // The input each name comes from, and the list it was in.
    std::vector<std::pair<const Named*, const std::vector<Named>*>> from(nameAt.size());
    if (open) open->assign(nameAt.size(), 0);
    if (lost) lost->assign(nameAt.size(), {});
    if (combined) combined->assign(nameAt.size(), false);
    if (sources) sources->assign(nameAt.size(), nullptr);
    for (const std::vector<Named>* list : inputs) {
        for (const Named& n : *list) {
            std::vector<TopoDS_Shape> images;
            if (!op.removed(n.shape)) {
                const NCollection_List<TopoDS_Shape>& modified = op.modified(n.shape);
                if (modified.IsEmpty()) {
                    if (all.Contains(n.shape)) images.push_back(n.shape);
                } else {
                    for (const TopoDS_Shape& s : modified)
                        if (all.Contains(s) && std::none_of(images.begin(), images.end(), [&](const TopoDS_Shape& x) { return x.IsSame(s); }))
                            images.push_back(s);
                }
            }
            if (images.empty()) {
                history.entries.push_back({n.name, "deleted", {}});
                continue;
            }
            sortByPlace(images, [](const TopoDS_Shape& s) { return centreOf(s); });
            std::vector<std::string> outputs;
            for (std::size_t k = 0; k < images.size(); ++k) {
                const auto at = static_cast<std::size_t>(all.FindIndex(images[k]) - 1);
                std::string& slot = nameAt[at];
                if (slot.empty()) {
                    slot = images.size() == 1 ? n.name : n.name + "#" + std::to_string(k + 1);
                    if (sources) (*sources)[at] = &n;
                    from[at] = {&n, list};
                } else {
                    const bool pieces = baseName(slot) == baseName(n.name);
                    if (combined && pieces) (*combined)[at] = true;
                    if (from[at].second == list && from[at].first->rank == n.rank) {
                        if (open) (*open)[at] = std::max((*open)[at], pieces ? 1 : 2);
                        if (lost) (*lost)[at].push_back(&n);
                    }
                }
                outputs.push_back(slot);
            }
            if (outputs.size() != 1 || outputs[0] != n.name) history.entries.push_back({n.name, "modified", std::move(outputs)});
        }
    }
    return nameAt;
}

// Names for result parts that no input name reached: <prefix>:<sorted names of the neighbours joined by |>, with #1,
// #2 ... by position when several parts get the same text. Neighbours: the faces at an edge, the edges at a vertex;
// faces have none (neighbourKind TopAbs_SHAPE).
void nameTheRest(const TopoDS_Shape& result, TopAbs_ShapeEnum kind, TopAbs_ShapeEnum neighbourKind, const ShapeMap& all, std::vector<std::string>& nameAt,
                 const ShapeMap& neighbours, const std::vector<std::string>& neighbourNames, const std::string& prefix, OpHistory& history) {
    AncestorMap ancestors;
    if (neighbourKind != TopAbs_SHAPE) TopExp::MapShapesAndAncestors(result, kind, neighbourKind, ancestors);
    std::map<std::string, std::vector<int>> byText;
    for (int i = 1; i <= all.Extent(); ++i) {
        if (!nameAt[static_cast<std::size_t>(i - 1)].empty()) continue;
        std::set<std::string> around;
        const int k = neighbourKind == TopAbs_SHAPE ? 0 : ancestors.FindIndex(all(i));
        if (k > 0)
            for (const TopoDS_Shape& a : ancestors(k)) {
                const int j = neighbours.FindIndex(a);
                if (j > 0 && !neighbourNames[static_cast<std::size_t>(j - 1)].empty()) around.insert(neighbourNames[static_cast<std::size_t>(j - 1)]);
            }
        std::string text = prefix;
        for (const std::string& a : around) text += (text.size() == prefix.size() ? ":" : "|") + a;
        byText[text].push_back(i);
    }
    for (auto& [text, indices] : byText) {
        sortByPlace(indices, [&](int i) { return centreOf(all(i)); });
        for (std::size_t k = 0; k < indices.size(); ++k) {
            const std::string name = indices.size() == 1 ? text : text + "#" + std::to_string(k + 1);
            nameAt[static_cast<std::size_t>(indices[k] - 1)] = name;
            history.entries.push_back({"", "generated", {name}});
        }
    }
}

// The names of `in` carried onto `shape`, the result of one operation whose inputs are all listed in `in`, through that
// operation's history (see carryNames). Names of this step (they start with "<step>:") are taken last, so where a part
// of the body and a part of the extruded part become one, the body's name wins. newParts: parts no input name reaches
// get names after their neighbours (nameTheRest); without it such a part throws NamingLost.
BodyShape carryBody(const TopoDS_Shape& shape, const BodyShape& in, const ShapeHistory& op, const std::string& step, bool newParts,
                    OpHistory& history) {
    return carryBody(shape, in, op, {}, step, newParts, history);
}

namespace {

// The role names of carryBody (see carry.hpp): the parts of each role that no name reached yet, by kind (0 faces, 1 edges,
// 2 vertices), named role.name or role.name#k by position. faceRoles: the role each face got its name from, null for the others.
void nameRoles(const std::vector<RolePart>& roles, const ShapeMap* const (&maps)[3], std::vector<std::string>* const (&names)[3],
               std::vector<const RolePart*>& faceRoles, OpHistory& history) {
    std::set<int> byRole[3];  // the parts that have their name from a role
    for (const RolePart& role : roles) {
        std::vector<TopoDS_Shape> parts[3];
        const auto take = [&](const TopoDS_Shape& s, int kind) {
            const int at = maps[kind]->FindIndex(s);
            if (at > 0 && byRole[kind].count(at) > 0) ++byOrder;  // two roles reach it: the first in the list has it
            if (at <= 0 || !(*names[kind])[static_cast<std::size_t>(at - 1)].empty()) return;
            std::vector<TopoDS_Shape>& list = parts[kind];
            if (std::none_of(list.begin(), list.end(), [&](const TopoDS_Shape& x) { return x.IsSame(s); })) list.push_back(s);
        };
        for (const TopoDS_Shape& s : role.shapes) {
            if (s.IsNull()) continue;
            switch (s.ShapeType()) {
            case TopAbs_FACE: take(s, 0); break;
            case TopAbs_EDGE: take(s, 1); break;
            case TopAbs_VERTEX: take(s, 2); break;
            case TopAbs_WIRE:
                for (TopExp_Explorer e(s, TopAbs_EDGE); e.More(); e.Next()) take(e.Current(), 1);
                break;
            default:  // a compound, solid or shell: its faces
                for (TopExp_Explorer e(s, TopAbs_FACE); e.More(); e.Next()) take(e.Current(), 0);
                break;
            }
        }
        std::vector<std::string> outputs;
        for (int kind = 0; kind < 3; ++kind) {
            std::vector<TopoDS_Shape>& list = parts[kind];
            sortByPlace(list, [](const TopoDS_Shape& s) { return centreOf(s); });
            for (std::size_t k = 0; k < list.size(); ++k) {
                const std::string name = list.size() == 1 ? role.name : role.name + "#" + std::to_string(k + 1);
                const auto at = static_cast<std::size_t>(maps[kind]->FindIndex(list[k]) - 1);
                (*names[kind])[at] = name;
                byRole[kind].insert(static_cast<int>(at) + 1);
                if (kind == 0) faceRoles[at] = &role;
                outputs.push_back(name);
            }
        }
        if (!outputs.empty()) history.entries.push_back({role.source, "generated", std::move(outputs)});
    }
}

// The direction of the axis of a face a role made, from what it is made from: a face on the round face of a tool runs the way that one does, the
// round of an edge the way the edge does, the inner side of a wall the way the wall does. False (the way the kernel built it) for a role without
// such a part.
bool roleAgainst(const RolePart& role, const BodyShape& in, const TopoDS_Face& made) {
    if (!surfaceAxis(made)) return false;
    for (const auto& [shape, face] : role.on)
        if (shape.IsSame(made))
            if (const auto against = againstAxisLike(face, made)) return *against;
    if (role.source.empty()) return false;
    const auto named = [&](const std::vector<Named>& list) -> const Named* {
        const auto it = std::find_if(list.begin(), list.end(), [&](const Named& n) { return n.name == role.source; });
        return it == list.end() ? nullptr : &*it;
    };
    if (const Named* face = named(in.faces))
        if (const auto against = againstAxisLike(*face, made)) return *against;
    if (const Named* edge = named(in.edges))
        if (const auto against = againstAxisBy(directed(*edge), made)) return *against;
    return false;
}

} // namespace

BodyShape carryBody(const TopoDS_Shape& shape, const BodyShape& in, const ShapeHistory& op, const std::vector<RolePart>& roles, const std::string& step,
                    bool newParts, OpHistory& history) {
    const std::string own = step + ":";
    const auto split = [&](const std::vector<Named>& list) {
        std::pair<std::vector<Named>, std::vector<Named>> out;
        for (const Named& n : list) (n.name.rfind(own, 0) == 0 ? out.second : out.first).push_back(n);
        return out;
    };
    const auto faceLists = split(in.faces);
    const auto edgeLists = split(in.edges);
    const auto vertexLists = split(in.vertices);
    ShapeMap faces, edges, vertices;
    TopExp::MapShapes(shape, TopAbs_FACE, faces);
    TopExp::MapShapes(shape, TopAbs_EDGE, edges);
    TopExp::MapShapes(shape, TopAbs_VERTEX, vertices);
    std::vector<bool> faceWhole, edgeWhole, vertexWhole;
    std::vector<int> faceOpen, edgeOpen, vertexOpen;
    std::vector<const Named*> faceSources, edgeSources, vertexSources;
    std::vector<std::vector<const Named*>> faceLost, edgeLost, vertexLost;
    std::vector<const RolePart*> faceRoles(static_cast<std::size_t>(faces.Extent()), nullptr);
    std::vector<std::string> faceNames = carryNames(op, faces, {&faceLists.first, &faceLists.second}, history, &faceWhole, &faceSources, &faceOpen, &faceLost);
    std::vector<std::string> edgeNames = carryNames(op, edges, {&edgeLists.first, &edgeLists.second}, history, &edgeWhole, &edgeSources, &edgeOpen, &edgeLost);
    std::vector<std::string> vertexNames = carryNames(op, vertices, {&vertexLists.first, &vertexLists.second}, history, &vertexWhole, &vertexSources, &vertexOpen, &vertexLost);
    // A part made whole again from all the pieces of one split name gets that name back (f2:end#1 and f2:end#2 merged into
    // one face is f2:end again), so a reference to the whole part keeps working. Only when no other piece of it is left.
    // Whose name won does not matter then, when all of them were such pieces.
    for (const auto& [names, whole, open] :
         {std::tuple{&faceNames, &faceWhole, &faceOpen}, std::tuple{&edgeNames, &edgeWhole, &edgeOpen}, std::tuple{&vertexNames, &vertexWhole, &vertexOpen}}) {
        for (std::size_t i = 0; i < names->size(); ++i) {
            if (!(*whole)[i]) continue;
            const std::string base = baseName((*names)[i]);
            if (base == (*names)[i]) continue;
            bool alone = true;
            for (std::size_t j = 0; j < names->size() && alone; ++j)
                if (j != i && baseName((*names)[j]) == base) alone = false;
            if (!alone) continue;
            history.entries.push_back({(*names)[i], "modified", {base}});
            (*names)[i] = base;
            if ((*open)[i] == 1) (*open)[i] = 0;
        }
        byOrder += static_cast<std::size_t>(std::count_if(open->begin(), open->end(), [](int o) { return o > 0; }));
    }
    if (!roles.empty()) nameRoles(roles, {&faces, &edges, &vertices}, {&faceNames, &edgeNames, &vertexNames}, faceRoles, history);
    if (newParts) {
        const ShapeMap none;
        nameTheRest(shape, TopAbs_FACE, TopAbs_SHAPE, faces, faceNames, none, {}, step + ":face", history);
        nameTheRest(shape, TopAbs_EDGE, TopAbs_FACE, edges, edgeNames, faces, faceNames, step + ":edge", history);
        nameTheRest(shape, TopAbs_VERTEX, TopAbs_EDGE, vertices, vertexNames, edges, edgeNames, step + ":vertex", history);
    }
    BodyShape out;
    out.shape = shape;
    for (const auto& [all, names, list, what] : {std::tuple{&faces, &faceNames, &out.faces, "face"}, std::tuple{&edges, &edgeNames, &out.edges, "edge"},
                                                 std::tuple{&vertices, &vertexNames, &out.vertices, "vertex"}}) {
        for (int i = 1; i <= all->Extent(); ++i) {
            const std::string& name = (*names)[static_cast<std::size_t>(i - 1)];
            if (name.empty()) throw NamingLost(std::string("the merge left a ") + what + " that no name of the body reaches");
            list->push_back({name, (*all)(i)});
        }
    }
    // The direction of the edges: kept where the name was kept, from the faces where the operation made the edge.
    std::vector<bool> made(out.edges.size(), false);
    bool any = false;
    for (std::size_t i = 0; i < out.edges.size(); ++i) {
        const Named* from = edgeSources[i];
        if (!from) made[i] = any = true;
        else out.edges[i].against = op.transformed ? from->against : carriedAgainstCurve(*from, TopoDS::Edge(out.edges[i].shape));
    }
    if (any) directByFaces(out, made);
    // The direction of the axes of the round faces.
    for (std::size_t i = 0; i < out.faces.size(); ++i) {
        const TopoDS_Face& face = TopoDS::Face(out.faces[i].shape);
        if (const Named* from = faceSources[i]) out.faces[i].against = op.transformed ? from->against : carriedAgainstAxis(*from, face);
        else if (faceRoles[i]) out.faces[i].against = roleAgainst(*faceRoles[i], in, face);
    }
    // The names that went into other parts.
    const auto keepAbsorbed = [&](std::vector<Named>& list, const std::vector<const Named*>& sources, const std::vector<std::vector<const Named*>>& lost, const auto& againstOn) {
        for (std::size_t i = 0; i < list.size(); ++i) {
            if (!sources[i]) continue;
            Named& part = list[i];
            std::set<std::string> known{part.name};
            const auto add = [&](const std::string& name) {
                if (known.insert(name).second) part.absorbed.push_back(name);
            };
            // The piece a part made whole again has its name from.
            if (!lost[i].empty() && baseName(sources[i]->name) == part.name) add(sources[i]->name);
            for (const std::string& name : sources[i]->absorbed) add(name);
            for (const Named* n : lost[i]) {
                if ((op.transformed ? n->against : againstOn(*n, part)) != part.against) continue;
                add(n->name);
                for (const std::string& name : n->absorbed) add(name);
            }
        }
    };
    keepAbsorbed(out.faces, faceSources, faceLost, [](const Named& n, const Named& part) { return carriedAgainstAxis(n, TopoDS::Face(part.shape)); });
    keepAbsorbed(out.edges, edgeSources, edgeLost, [](const Named& n, const Named& part) { return carriedAgainstCurve(n, TopoDS::Edge(part.shape)); });
    keepAbsorbed(out.vertices, vertexSources, vertexLost, [](const Named&, const Named&) { return false; });
    return out;
}

// One merge pass with ShapeUpgrade_UnifySameDomain, names carried through its own history.
BodyShape unifyPass(const BodyShape& in, bool edges, bool faces, const std::vector<TopoDS_Shape>& keep, const std::string& step, OpHistory& history) {
    ShapeUpgrade_UnifySameDomain unify(in.shape, edges, faces, false);
    for (const TopoDS_Shape& k : keep) unify.KeepShape(k);
    unify.Build();
    const occ::handle<BRepTools_History>& h = unify.History();
    static const NCollection_List<TopoDS_Shape> unchanged;
    const auto gone = [&](const TopoDS_Shape& s) { return !h.IsNull() && h->IsRemoved(s); };
    const auto modifiedOf = [&](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& { return h.IsNull() ? unchanged : h->Modified(s); };
    return carryBody(singleSolid(unify.Shape()), in, ShapeHistory{gone, modifiedOf}, step, false, history);
}

// Merges faces that lie on the same surface and edges that lie on the same curve after a join, so a face extruded again
// and joined gives one side face per side instead of two. It only merges across edges where a face of the body meets a
// face of the extruded part (the faces of this step carry names starting with "<step>:"), or two pieces of one face the
// fuse cut apart; faces of the body that were separate before the join (two collinear sketch lines give two side faces)
// stay separate, and so do their names.
// Pure post-processing of the finished result: the geometry stays the same, only faces and edges are joined. Two
// passes, each with its own history: faces first (every other edge is kept), then edges; in a closed solid only the
// vertices the face merge left with two edges can merge edges.
BodyShape mergeSameDomain(const BodyShape& in, const std::string& step, OpHistory& history) {
    const std::string own = step + ":";
    ShapeMap faces, edges;
    const std::vector<std::string> faceNames = namesByIndex(in.shape, in.faces, TopAbs_FACE, faces);
    TopExp::MapShapes(in.shape, TopAbs_EDGE, edges);
    AncestorMap edgeFaces;
    TopExp::MapShapesAndAncestors(in.shape, TopAbs_EDGE, TopAbs_FACE, edgeFaces);
    std::vector<TopoDS_Shape> keep;
    for (int i = 1; i <= edges.Extent(); ++i) {
        std::set<int> around;
        const int k = edgeFaces.FindIndex(edges(i));
        if (k > 0)
            for (const TopoDS_Shape& f : edgeFaces(k)) around.insert(faces.FindIndex(f));
        // Across this edge two faces may merge when one is the body's and one the extruded part's, or when both are pieces
        // of one face that the fuse cut apart (same baseName).
        std::vector<std::string> pair;
        for (const int j : around)
            if (j > 0) pair.push_back(faceNames[static_cast<std::size_t>(j - 1)]);
        const auto mine = [&](const std::string& n) { return n.rfind(own, 0) == 0; };
        const bool mayMerge = pair.size() == 2 && (mine(pair[0]) != mine(pair[1]) || baseName(pair[0]) == baseName(pair[1]));
        if (!mayMerge) keep.push_back(edges(i));
    }
    const BodyShape facesMerged = unifyPass(in, false, true, keep, step, history);
    return unifyPass(facesMerged, true, false, {}, step, history);
}

ShapeHistory historyOf(BRepBuilderAPI_MakeShape& op) {
    return ShapeHistory{[&op](const TopoDS_Shape& s) { return op.IsDeleted(s); },
                        [&op](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& { return op.Modified(s); }};
}

ShapeHistory filletBuilderHistory(BRepBuilderAPI_MakeShape& op, const TopoDS_Shape& result) {
    // The edges and vertices of the result, shared by the copies of the history (ShapeHistory is copied into the kernel step).
    auto inResult = std::make_shared<ShapeMap>();
    TopExp::MapShapes(result, TopAbs_EDGE, *inResult);
    TopExp::MapShapes(result, TopAbs_VERTEX, *inResult);
    return ShapeHistory{[&op, inResult](const TopoDS_Shape& s) {
                            const TopAbs_ShapeEnum kind = s.ShapeType();
                            if (kind == TopAbs_EDGE || kind == TopAbs_VERTEX) return !inResult->Contains(s) && op.Modified(s).IsEmpty();
                            return op.IsDeleted(s);
                        },
                        [&op](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& { return op.Modified(s); }};
}

ShapeHistory ModifiedShapeHistory::history() const {
    // A modify operation removes nothing: a part without an image in the result is reported as deleted by carryNames.
    return ShapeHistory{[](const TopoDS_Shape&) { return false; },
                        [this](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& { return imageOf(s); }};
}

const NCollection_List<TopoDS_Shape>& ModifiedShapeHistory::imageOf(const TopoDS_Shape& s) const {
    if (const auto it = images_.find(s); it != images_.end()) return it->second;
    NCollection_List<TopoDS_Shape> image;
    try {
        const TopoDS_Shape m = op_.ModifiedShape(s);
        if (!m.IsNull()) image.Append(m);
    } catch (const Standard_Failure&) {
        // Standard_NoSuchObject: the part is no part of the input of the operation, so it has no image.
    }
    // A node-based map: the reference stays valid when later answers are added.
    return images_.emplace(s, std::move(image)).first->second;
}

} // namespace hc::naming
