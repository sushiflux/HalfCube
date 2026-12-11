// Carrying persistent names through one kernel operation. Every operation hands its own history (what it removed and
// what became of each input part) to these functions; the names of the inputs are carried onto the result by us, step
// by step, never with BRepTools_History::Merge.
//
// The rules, shared by every operation that changes a body:
// - a face, edge or vertex the operation leaves in place keeps its name;
// - one it cuts into pieces gives each piece its name with #1, #2 ... appended, ordered by position (x, then y, then z);
// - where parts of several inputs become one, the name of the input listed first wins (the body before the step's own
//   parts, see carryBody);
// - where several parts of the body become one, the part keeps the names that did not win (Named::absorbed), so a reference to one of them still
//   finds it; not those of the step's own parts or of a tool, which no reference can have known, and not one that ran the other way;
// - a part the operation removes loses its name (history entry "deleted");
// - parts the operation makes from scratch are named after their neighbours (nameTheRest);
// - a part made whole again from all pieces of one split name gets that name back;
// - an edge that keeps a name keeps the direction it runs in, a new one gets its direction from its faces (naming/edge_direction.hpp);
// - a round face that keeps a name keeps the direction of its axis, one made in a role takes it from the edge or face it is made from
//   (naming/face_direction.hpp).
#pragma once

#include "model/geometry.hpp"
#include "model/shape_tools.hpp"

#include <BRepBuilderAPI_MakeShape.hxx>
#include <BRepBuilderAPI_ModifyShape.hxx>
#include <NCollection_List.hxx>
#include <TopAbs_ShapeEnum.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS_Shape.hxx>

#include <algorithm>
#include <cstddef>
#include <functional>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

namespace hc::naming {

using model::BodyShape;
using model::Named;
using model::OpHistory;
using model::detail::ShapeMap;

// How often the names of this thread were decided by the order of a list: several parts of one body became one and no rule says whose name
// wins, or pieces that share a name lie in one place. That order is the kernel's (where a part stands in the shape), so it is the same from run to
// run, but not when the same body was made in another way. A step that makes a body in another way than before reads this count to see whether
// the difference shows (features/combine_many.hpp, the rebuild in model/model.cpp).
std::size_t decidedByOrder();

void noteDecidedByOrder();

// Takes back what was counted since `before` (a decidedByOrder() of earlier), for results that are thrown away.
void forgetDecidedByOrder(std::size_t before);

// Sorts pieces that share a name by where they lie (model::detail::placedBefore). centre(piece) gives the place of one. Two in one place stay in the
// order they came in, which is counted.
template <class List, class CentreOfPart>
void sortByPlace(List& pieces, CentreOfPart&& centre) {
    if (pieces.size() < 2) return;
    using model::detail::placedBefore;
    std::stable_sort(pieces.begin(), pieces.end(), [&](const auto& a, const auto& b) { return placedBefore(centre(a), centre(b)); });
    for (std::size_t i = 0; i + 1 < pieces.size(); ++i)
        if (!placedBefore(centre(pieces[i]), centre(pieces[i + 1]))) noteDecidedByOrder();
}

// The name a piece was cut from: a name without its #1, #2 ... suffixes.
std::string baseName(const std::string& name);

// What one kernel operation did to the parts of its inputs: removed(s) says the part is gone, modified(s) lists what
// became of it (empty: unchanged). Usually the operation's own IsDeleted and Modified.
struct ShapeHistory {
    std::function<bool(const TopoDS_Shape&)> removed;
    std::function<const NCollection_List<TopoDS_Shape>&(const TopoDS_Shape&)> modified;
    // Every part was moved, turned, mirrored or scaled as a whole, its curves and surfaces with it: each edge still runs along its curve and each
    // axis along that of its surface as before, and its place cannot be compared with the place before. Off for every operation that leaves the body where it is.
    bool transformed = false;
};

// Carries the names of the inputs onto the parts of one kind of an operation's result (index order of TopExp::MapShapes
// on the result in `all`). The lists are taken in order, so where parts become one the name of the first list wins.
// Parts no input name reaches stay empty in the returned list. combined (optional): set for the parts that received two
// or more pieces of one split name (same baseName). sources (optional): the input part each name comes from, null where none reaches.
// open (optional): set for the parts where only the order of one list decided between names of one rank (Named::rank); 1: between pieces of
// one split name, 2: between other names. lost (optional): for every part the inputs of the same list and rank that reach it besides its source.
std::vector<std::string> carryNames(const ShapeHistory& op, const ShapeMap& all, const std::vector<const std::vector<Named>*>& inputs,
                                    OpHistory& history, std::vector<bool>* combined = nullptr, std::vector<const Named*>* sources = nullptr,
                                    std::vector<int>* open = nullptr, std::vector<std::vector<const Named*>>* lost = nullptr);

// Names for result parts that no input name reached: <prefix>:<sorted names of the neighbours joined by |>, with #1,
// #2 ... by position when several parts get the same text. Neighbours: the faces at an edge, the edges at a vertex;
// faces have none (neighbourKind TopAbs_SHAPE).
void nameTheRest(const TopoDS_Shape& result, TopAbs_ShapeEnum kind, TopAbs_ShapeEnum neighbourKind, const ShapeMap& all, std::vector<std::string>& nameAt,
                 const ShapeMap& neighbours, const std::vector<std::string>& neighbourNames, const std::string& prefix, OpHistory& history);

// A merge pass lost track of a part: no input name reaches it. Never expected; reported as a kernel failure of the
// step rather than given an invented name.
struct NamingLost : std::runtime_error {
    using std::runtime_error::runtime_error;
};

// The names of `in` carried onto `shape`, the result of one operation whose inputs are all listed in `in`, through that
// operation's history (see carryNames). Names of this step (they start with "<step>:") are taken last, so where a part
// of the body and a part of the step's own tool become one, the body's name wins. newParts: parts no input name reaches
// get names after their neighbours (nameTheRest); without it such a part throws NamingLost.
BodyShape carryBody(const TopoDS_Shape& shape, const BodyShape& in, const ShapeHistory& op, const std::string& step, bool newParts,
                    OpHistory& history);

// ------------------------------------------------------------------------------------------------ role names and builder histories

// Parts an operation makes from a named input, under a name that says their role and where they come from (a fillet face
// <step>:fillet:<edge name>, a corner face <step>:corner:<vertex name>). Usually the operation's Generated(input).
struct RolePart {
    std::string name;    // the role name: <step>:<role>:<input name>
    std::string source;  // the input name the parts are made from, for the history ("" when there is none)
    // The parts. Faces, edges and vertices are named as they are; a shell, solid or compound gives its faces.
    NCollection_List<TopoDS_Shape> shapes;
    // Faces of `shapes` that lie on a face of another body, the tool or target of the step, each with that face: a round one takes the direction
    // of its axis from there (naming/face_direction.hpp).
    std::vector<std::pair<TopoDS_Shape, model::Named>> on{};
};

// carryBody with the parts an operation makes named by their role. After the names of the inputs are carried (and a part
// made whole again got its name back), every part of a role that no input name reached is named role.name, or role.name#1,
// #2 ... by position when the role reaches several parts of one kind (faces, edges and vertices counted apart). A part an
// input name reached keeps that name; a part two roles reach takes the first in list order. Only then do the remaining parts
// get names after their neighbours (newParts, nameTheRest), so the edges and vertices of a role face are named after it.
// Without role names a fillet face would be named <step>:face#k by its place among the new faces, which changes when another
// edge is rounded too; with them it keeps its name while its edge exists. With no roles this
// is exactly the overload above.
BodyShape carryBody(const TopoDS_Shape& shape, const BodyShape& in, const ShapeHistory& op, const std::vector<RolePart>& roles, const std::string& step,
                    bool newParts, OpHistory& history);

// The history of a kernel operation that records its own (booleans, offsets, splitters): IsDeleted and Modified. The operation
// must outlive the returned history. Fillets and chamfers take filletBuilderHistory instead.
ShapeHistory historyOf(BRepBuilderAPI_MakeShape& op);

// The history of a fillet or chamfer builder (BRepFilletAPI_MakeFillet, BRepFilletAPI_MakeChamfer; result: its Shape()), with one
// correction. Their IsDeleted knows only the faces of the result (Build fills its map with them and nothing else), so it answers
// "deleted" for every edge and vertex the builder did not split, although the result holds it as it was; such a part would lose
// its name and be named after its neighbours. Here an edge or vertex is removed only when the result does not contain it and
// Modified() lists nothing for it. Faces are answered by the builder as it is (for them its map is right). The builder must outlive
// the returned history; the parts of the result are kept by the history itself.
ShapeHistory filletBuilderHistory(BRepBuilderAPI_MakeShape& op, const TopoDS_Shape& result);

// The history of a BRepBuilderAPI_ModifyShape (BRepOffsetAPI_DraftAngle, BRepBuilderAPI_Transform, BRepBuilderAPI_GTransform).
// Such an operation replaces every part it changes by exactly one new part, removes none, and keeps that record only in
// ModifiedShape(). Its Modified() is no such record: BRepOffsetAPI_DraftAngle answers it with nothing for a tilted face, so the
// four drafted sides of a box got the names <step>:face#1..4 of new parts instead of keeping theirs.
// Each answer is asked once and kept here, because ShapeHistory hands out references. The operation and this object must
// outlive the returned history.
class ModifiedShapeHistory {
public:
    explicit ModifiedShapeHistory(const BRepBuilderAPI_ModifyShape& op) : op_(op) {}
    ModifiedShapeHistory(const ModifiedShapeHistory&) = delete;
    ModifiedShapeHistory& operator=(const ModifiedShapeHistory&) = delete;

    ShapeHistory history() const;

private:
    // The image of a part: the one part that replaces it, or nothing when the operation does not know the part or gives no shape.
    const NCollection_List<TopoDS_Shape>& imageOf(const TopoDS_Shape& s) const;

    const BRepBuilderAPI_ModifyShape& op_;
    mutable std::unordered_map<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher, TopTools_ShapeMapHasher> images_;
};

// One merge pass with ShapeUpgrade_UnifySameDomain, names carried through its own history.
BodyShape unifyPass(const BodyShape& in, bool edges, bool faces, const std::vector<TopoDS_Shape>& keep, const std::string& step, OpHistory& history);

// Merges faces that lie on the same surface and edges that lie on the same curve after a boolean, so a face extruded
// again and joined gives one side face per side instead of two. It only merges across edges where a face of the body
// meets a face of the step's own tool (those carry names starting with "<step>:"), or two pieces of one face the boolean
// cut apart; faces of the body that were separate before stay separate, and so do their names. Pure post-processing:
// the geometry stays the same, only faces and edges are joined.
BodyShape mergeSameDomain(const BodyShape& in, const std::string& step, OpHistory& history);

} // namespace hc::naming
