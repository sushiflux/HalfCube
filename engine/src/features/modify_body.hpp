// Changing a body in place: the shared seam of every step kind that takes one body as the steps before left it and
// leaves it changed under the same id - fillet, chamfer, shell, draft, offset face and press-pull, replace face, split face and
// split along the silhouette (and scale, one body at a time). Combine, split body and move have their own ways (they end,
// create or copy bodies) but use the document checks below.
//
// The five steps, always in this order (modifyBody):
//   1. the parts the step names (edges or faces of the body) are found by their persistent names as sets
//      (findBodyParts, RefUse::Set): a part the steps before cut into pieces is taken with all its pieces, a part that is gone is
//      reference_lost and never replaced by another one; a body an earlier step ended is body_ended and a body whose step
//      failed is upstream_failed (missingBodyProblem, the same for every kind);
//   2. the kernel call, as a callback of the kind (ModifyKernel). It works on the body's shape and hands back the result, the
//      operation's history and the parts it made with their role names. A Standard_Failure it throws becomes kernel_failed;
//      the cancel check is asked after it (and after every later kernel call), so a stopped call is never a result;
//   3. the names are carried onto the result through that history (naming::carryBody with roles): every part the operation
//      left keeps its name, pieces get #1, #2 by position, made parts get their role names (<step>:fillet:<edge name>), the
//      rest is named after its neighbours;
//   4. the check every result gets: every part named exactly once, BRepCheck_Analyzer, and the kind's plausibility
//      expectation (kernel::checkPlausible: volume, faces, solids), then the model extent;
//   5. the body is published with its own id as the step's result (StepOutcome::bodies). Nothing else changes; a failed step
//      leaves the body as it was, its tolerances included: some builders widen those of the shape they are given while they work.
//
// What OCCT does that holds for every kind on this seam: it reports success for invalid or wrong results, so the check of
// step 4 is never skipped; the history of each operation is carried by us, never with BRepTools_History::Merge; a
// BRepBuilderAPI_ModifyShape needs naming::ModifiedShapeHistory, not its Modified(); a fillet or chamfer builder needs
// naming::filletBuilderHistory, not its IsDeleted(); BRepFilletAPI_MakeFillet::Add is never called with a Law_Function
// (variable radii use support points).
#pragma once

#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "generated/protocol.hpp"
#include "kernel/shape_check.hpp"
#include "model/geometry.hpp"
#include "naming/carry.hpp"
#include "naming/resolve.hpp"

#include <TopoDS_Shape.hxx>

#include <functional>
#include <memory>
#include <optional>
#include <string>
#include <vector>

namespace hc::features {

// ------------------------------------------------------------------------------------------------ changing a body

// One list of stored names of the body's parts, as a field of the step holds it.
struct PartList {
    std::string field;               // the field in the step for problems: "sets[1].edges", "faces", "openFaces"
    std::vector<std::string> names;  // the stored names (may be empty: an empty list finds nothing and is no problem)
    naming::RefKind kind = naming::RefKind::Face;
};

// What the kernel callback gets: the body as the steps before left it and the parts of each PartList, found as sets (every
// part once per list, in the order of the names; a cut part with all its pieces).
struct ModifyInput {
    const model::BodyShape& body;
    std::vector<std::vector<const model::Named*>> parts;  // one entry per PartList, in order
};

// What the kernel callback hands back: either the changed body's shape with its history, or a problem.
struct KernelStep {
    std::optional<TopoDS_Shape> shape;  // the changed body (a solid, or a compound of solids where the kind allows several)
    // What the operation did to the parts of the body (naming::historyOf, naming::ModifiedShapeHistory::history). It may refer
    // to objects of the callback; keep holds them alive until the names are carried.
    naming::ShapeHistory history;
    std::vector<naming::RolePart> roles;  // parts the operation made, with their role names (naming::carryBody)
    // What the result must be (kernel::checkPlausible). Every kind sets solidCount to the count of the body it was given; the default of 1 is
    // right only for a body of one solid.
    kernel::Expectation expect;
    std::optional<protocol::Problem> problem;  // why the kernel made nothing; then shape stays empty
    std::shared_ptr<const void> keep;          // the builder and the ModifiedShapeHistory the history refers to
};

// The kernel call of a kind. It may throw Standard_Failure (kernel_failed naming the step), EngineError (passed on, e.g.
// cancelled), and must not throw anything else.
using ModifyKernel = std::function<KernelStep(const ModifyInput&)>;

struct ModifyParams {
    std::string step;    // the id of the step
    std::string what;    // the step for messages: "Fillet f7"
    std::string bodyId;  // the body that is changed
    std::vector<PartList> lists;
    // Whether parts no name reaches are named after their neighbours (nameTheRest). Off only for an operation that must not
    // make parts the history does not account for (then such a part fails the step with kernel_failed).
    bool newParts = true;
    // Problem codes of the kind after which the step is tried once more on the body without its tiny edges (features/tiny_edges.hpp), when it has
    // some. kernel_failed, result_invalid and result_implausible count as well once the list is not empty. The first try always works on the body as it is, so a
    // step that builds there gives what it always gave; the result of the second try passes the same checks, and when it fails too the problem of the first
    // one is reported. Empty: no second try.
    std::vector<std::string> retryWithoutTinyEdges;
};

// The changed body with its check, or the problem (with the check values when the result was checked and refused).
struct ModifiedBody {
    std::optional<model::BodyShape> body;
    std::optional<protocol::StepCheck> check;  // the check values whenever the result was checked (also when it was refused)
    std::optional<protocol::Problem> problem;
    bool ok() const { return body.has_value(); }
};

// Steps 1 to 4 for one body (several bodies: one call each, e.g. scale). The returned body's history has step = p.step.
// Throws EngineError(cancelled) when the cancel check answers true after a kernel call.
ModifiedBody modifyBodyShape(const ModifyParams& p, const StepContext& ctx, const ModifyKernel& kernel);

// All five steps: the step's outcome with the changed body under its own id (state ok and the check), or state error with
// the problem and no body.
StepOutcome modifyBody(const ModifyParams& p, const StepContext& ctx, const ModifyKernel& kernel);

// A failed outcome (state error) with the problem and, when given, the check values.
StepOutcome failedOutcome(protocol::Problem problem, std::optional<protocol::StepCheck> check = std::nullopt);

// ------------------------------------------------------------------------------------------------ document checks of the kinds that change bodies

// A single body the step changes or reads: checkChangedBody of features/kind_stub.hpp.

// A list of bodies (scale, combine tools, move, remove): at least atLeast, each one an earlier step creates, each once.
void checkBodyList(const std::vector<std::string>& bodies, DocumentScan& scan, const std::string& where, const std::string& step, std::size_t atLeast = 1);

// A list of parts of one body (the faces of a draft, the edges of all sets of a fillet), each (body, name): every body an earlier
// step creates and the same for all (sameAs: the body the step names elsewhere, "" for the first entry), every name not empty
// and each pair once. atLeast: the fewest the list may have.
struct PartRef {
    const std::string& body;
    const std::string& name;
};
void checkPartsOfOneBody(const std::vector<PartRef>& parts, DocumentScan& scan, const std::string& where, const std::string& step, std::size_t atLeast,
                         const std::string& sameAs = {});
std::vector<PartRef> partRefs(const std::vector<protocol::BodyFaceRef>& faces);
std::vector<PartRef> partRefs(const std::vector<protocol::BodyEdgeRef>& edges);

// A direction (draft pull, silhouette direction): a plane (its normal) or an axis or straight edge (its direction). Planes are
// origin planes, constructionPlane steps and body faces; every other reference is checked as an axis.
void checkDirectionRef(const protocol::GeomRef& ref, DocumentScan& scan, const std::string& where, const std::string& step);

// Every body the components list as created by this step is created now (the further pieces of a split body, the copies of a
// move): bad_document when an earlier step created one of them already.
void createListedBodies(DocumentScan& scan, const std::string& where, const std::string& step);

// The numbers of a step as the document check sees them: a length in mm within the model extent (returns it), an angle in
// deg, a plain number that is finite. Whether a value is usable for the step (a radius above 0, a factor above 0) is the
// step's own answer at the rebuild unless its kind says otherwise; where: the path of the field.
double checkLength(const protocol::Quantity& q, DocumentScan& scan, const std::string& where, const std::string& step);
double checkAngle(const protocol::Quantity& q, DocumentScan& scan, const std::string& where, const std::string& step);
double checkNumber(double value, DocumentScan& scan, const std::string& where, const std::string& step);

// The tool of a split (split body, split face): a plane (GeomRef as a plane), a face of a body, a body other than the one that is
// split (notBody), or curves of an earlier sketch (each a line, circle, arc, ellipse, ellipse arc, spline or conic of it; along: with
// a direction as an axis). allowBody: whether a body tool is allowed (split face takes none); allowCurves the same for curves.
void checkSplitTool(const protocol::SplitTool& tool, DocumentScan& scan, const std::string& where, const std::string& step, const std::string& notBody,
                    bool allowBody, bool allowCurves);
void addSplitToolNeeds(const protocol::SplitTool& tool, const StepContext& ctx, std::vector<std::string>& out);

// The needs of a list of bodies and of parts (the steps that create the bodies and name the parts).
void addBodyNeeds(const std::vector<std::string>& bodies, const StepContext& ctx, std::vector<std::string>& out);
void addPartsNeeds(const std::vector<PartRef>& parts, const StepContext& ctx, std::vector<std::string>& out);

} // namespace hc::features
