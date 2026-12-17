#include "features/modify_body.hpp"

#include "features/body_operation.hpp"
#include "features/kind_stub.hpp"
#include "features/tiny_edges.hpp"
#include "features/tolerance_keeper.hpp"
#include "model/document.hpp"
#include "model/shape_tools.hpp"

#include <Standard_Failure.hxx>
#include <TopTools_ShapeMapHasher.hxx>

#include <algorithm>
#include <cmath>
#include <set>
#include <type_traits>
#include <unordered_map>
#include <utility>
#include <variant>

namespace hc::features {

namespace {

void stopIfCancelled(const StepContext& ctx, const std::string& what) {
    if (ctx.cancelled() && ctx.cancelled()()) throw EngineError(protocol::err::kCancelled, what + " was cancelled.");
}

ModifiedBody refused(protocol::Problem problem, std::optional<protocol::StepCheck> check = std::nullopt) {
    ModifiedBody out;
    out.problem = std::move(problem);
    out.check = std::move(check);
    return out;
}

// The history of two operations one after the other as one: what became of the parts of the first one's input in the result of the second.
naming::ShapeHistory oneAfterTheOther(naming::ShapeHistory first, naming::ShapeHistory second) {
    struct Fate {
        bool removed = false;
        NCollection_List<TopoDS_Shape> images;  // empty: the part is there as it was
    };
    // A node-based map: the lists handed out stay where they are.
    const auto known = std::make_shared<std::unordered_map<TopoDS_Shape, Fate, TopTools_ShapeMapHasher, TopTools_ShapeMapHasher>>();
    const auto fateOf = [first = std::move(first), second = std::move(second), known](const TopoDS_Shape& s) -> const Fate& {
        if (const auto it = known->find(s); it != known->end()) return it->second;
        Fate fate;
        bool changed = false, left = false;
        const auto through = [&](const TopoDS_Shape& part) {
            if (second.removed(part)) return;
            const NCollection_List<TopoDS_Shape>& images = second.modified(part);
            left = true;
            if (images.IsEmpty()) fate.images.Append(part);
            else {
                changed = true;
                for (const TopoDS_Shape& image : images) fate.images.Append(image);
            }
        };
        if (!first.removed(s)) {
            const NCollection_List<TopoDS_Shape>& images = first.modified(s);
            if (images.IsEmpty()) through(s);
            else {
                changed = true;
                for (const TopoDS_Shape& image : images) through(image);
            }
        }
        fate.removed = !left;
        if (!changed) fate.images.Clear();
        return known->emplace(s, std::move(fate)).first->second;
    };
    return naming::ShapeHistory{[fateOf](const TopoDS_Shape& s) { return fateOf(s).removed; },
                                [fateOf](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& { return fateOf(s).images; }};
}

// The named parts of `body` as they are in `to`, the same body without its tiny edges. Nothing when a list loses every part.
std::optional<std::vector<std::vector<const model::Named*>>> partsIn(const WithoutTinyEdges& to, const std::vector<std::vector<const model::Named*>>& parts) {
    std::unordered_map<TopoDS_Shape, const model::Named*, TopTools_ShapeMapHasher, TopTools_ShapeMapHasher> names;
    for (const auto* list : {&to.body.faces, &to.body.edges, &to.body.vertices})
        for (const model::Named& n : *list) names.emplace(n.shape, &n);
    std::vector<std::vector<const model::Named*>> out;
    for (const auto& list : parts) {
        std::vector<const model::Named*> found;
        const auto take = [&](const TopoDS_Shape& s) {
            const auto it = names.find(s);
            if (it != names.end() && std::find(found.begin(), found.end(), it->second) == found.end()) found.push_back(it->second);
        };
        for (const model::Named* n : list) {
            if (to.history.removed(n->shape)) continue;
            const NCollection_List<TopoDS_Shape>& images = to.history.modified(n->shape);
            if (images.IsEmpty()) take(n->shape);
            else
                for (const TopoDS_Shape& s : images) take(s);
        }
        if (found.empty() && !list.empty()) return std::nullopt;
        out.push_back(std::move(found));
    }
    return out;
}

// Steps 2 to 4 on one state of the body. `from`: the body whose names go onto the result; input.body is that body, or what `before` made of it.
ModifiedBody changeBody(const ModifyParams& p, const StepContext& ctx, const ModifyKernel& kernel, const ModifyInput& input, const model::BodyShape& from,
                        const naming::ShapeHistory* before) {
    // 2. The kernel call of the kind. A cancel that came during it wins over whatever it made of the stopped call.
    KernelStep k;
    try {
        k = kernel(input);
    } catch (const Standard_Failure&) {
        const std::string text = model::detail::describeFailure();
        stopIfCancelled(ctx, p.what);
        return refused(makeProblem(protocol::problem::kKernelFailed, p.what + ": the kernel failed (" + text + ").", {p.step}));
    }
    stopIfCancelled(ctx, p.what);
    if (!k.shape) {
        if (!k.problem) throw EngineError(protocol::err::kInternal, p.what + ": the kernel call gave neither a shape nor a problem.");
        return refused(std::move(*k.problem));
    }

    // 3. The names, through the operation's own history and the role names of what it made.
    model::OpHistory history;
    history.step = p.step;
    model::BodyShape body;
    try {
        body = naming::carryBody(*k.shape, from, before ? oneAfterTheOther(*before, k.history) : k.history, k.roles, p.step, p.newParts, history);
    } catch (const naming::NamingLost& e) {
        return refused(makeProblem(protocol::problem::kKernelFailed, p.what + ": the names of the body could not be carried onto the result (" + e.what() + ").",
                                   {p.step}));
    } catch (const Standard_Failure&) {
        return refused(makeProblem(protocol::problem::kKernelFailed,
                                   p.what + ": the kernel failed while the names were carried (" + model::detail::describeFailure() + ").", {p.step}));
    }
    body.history = std::move(history);
    stopIfCancelled(ctx, p.what);

    // 4. Every name once, BRepCheck_Analyzer, the kind's plausibility, the model extent.
    const ToolCheck checked = checkTool(body, k.expect, p.what, ctx.cancelled());
    if (checked.problem) return refused(*checked.problem, checked.check);
    if (const auto reach = model::extentBeyondLimit(body.shape)) return refused(extentProblem(p.what, p.bodyId, *reach), checked.check);

    ModifiedBody out;
    out.body = std::move(body);
    out.check = checked.check;
    return out;
}

} // namespace

ModifiedBody modifyBodyShape(const ModifyParams& p, const StepContext& ctx, const ModifyKernel& kernel) {
    stopIfCancelled(ctx, p.what);
    const auto state = ctx.body(p.bodyId);
    if (!state) return refused(missingBodyProblem(ctx, p.bodyId, p.what));

    // 1. The named parts, each list as a set.
    ModifyInput input{state->shape, {}};
    for (const PartList& list : p.lists) {
        if (list.names.empty()) {
            input.parts.emplace_back();
            continue;
        }
        FoundParts found = findBodyParts(p.bodyId, list.names, list.kind, naming::RefUse::Set, ctx, {p.what, p.step, list.field});
        if (found.problem) return refused(std::move(*found.problem));
        input.parts.push_back(std::move(found.parts));
    }

    // 2. to 4. on the body as it is; where that fails and the kind asks for it, once more without the edges too short for the kernel.
    ToleranceKeeper tolerances(state->shape.shape);
    ModifiedBody out = changeBody(p, ctx, kernel, input, state->shape, nullptr);
    if (out.ok()) {
        tolerances.accept();
        return out;
    }
    tolerances.restore();
    const auto worthASecondTry = [&](const std::string& code) {
        if (code == protocol::problem::kKernelFailed || code == protocol::problem::kResultInvalid || code == protocol::problem::kResultImplausible) return true;
        return std::find(p.retryWithoutTinyEdges.begin(), p.retryWithoutTinyEdges.end(), code) != p.retryWithoutTinyEdges.end();
    };
    if (p.retryWithoutTinyEdges.empty() || !worthASecondTry(out.problem->code)) return out;
    const std::optional<WithoutTinyEdges> without = withoutTinyEdges(state->shape, p.step);
    stopIfCancelled(ctx, p.what);
    if (!without) return out;
    auto parts = partsIn(*without, input.parts);
    if (!parts) return out;
    ModifiedBody second = changeBody(p, ctx, kernel, ModifyInput{without->body, std::move(*parts)}, state->shape, &without->history);
    if (!second.ok()) return out;
    tolerances.accept();
    return second;
}

StepOutcome modifyBody(const ModifyParams& p, const StepContext& ctx, const ModifyKernel& kernel) {
    ModifiedBody changed = modifyBodyShape(p, ctx, kernel);
    if (!changed.ok()) return failedOutcome(std::move(*changed.problem), std::move(changed.check));
    // 5. The body under its own id.
    StepOutcome out;
    out.status.state = "ok";
    out.status.check = std::move(changed.check);
    out.bodies.emplace_back(p.bodyId, std::move(*changed.body));
    return out;
}

StepOutcome failedOutcome(protocol::Problem problem, std::optional<protocol::StepCheck> check) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    out.status.check = std::move(check);
    return out;
}

// ------------------------------------------------------------------------------------------------ document checks

void checkBodyList(const std::vector<std::string>& bodies, DocumentScan& scan, const std::string& where, const std::string& step, std::size_t atLeast) {
    if (bodies.size() < atLeast)
        scan.bad(where + " (" + step + ") has " + std::to_string(bodies.size()) + " bodies; it needs at least " + std::to_string(atLeast) + ".");
    std::set<std::string> seen;
    for (std::size_t i = 0; i < bodies.size(); ++i) {
        const std::string at = where + "[" + std::to_string(i) + "]";
        checkChangedBody(bodies[i], scan, at, step);
        if (!seen.insert(bodies[i]).second) scan.bad(at + " (" + step + ") names the body \"" + bodies[i] + "\" a second time; each body is named once.");
    }
}

void checkPartsOfOneBody(const std::vector<PartRef>& parts, DocumentScan& scan, const std::string& where, const std::string& step, std::size_t atLeast,
                         const std::string& sameAs) {
    if (parts.size() < atLeast)
        scan.bad(where + " (" + step + ") has " + std::to_string(parts.size()) + " entries; it needs at least " + std::to_string(atLeast) + ".");
    std::set<std::pair<std::string, std::string>> seen;
    const std::string& body = !sameAs.empty() ? sameAs : parts.empty() ? sameAs : parts.front().body;
    for (std::size_t i = 0; i < parts.size(); ++i) {
        const std::string at = where + "[" + std::to_string(i) + "]";
        checkBodyPart(parts[i].body, parts[i].name, scan, at, step);
        if (parts[i].body != body)
            scan.bad(at + ".body (" + step + ") is \"" + parts[i].body + "\", but the step changes body \"" + body + "\"; all its parts are of that body.");
        if (!seen.insert({parts[i].body, parts[i].name}).second)
            scan.bad(at + " (" + step + ") names \"" + parts[i].name + "\" of body " + parts[i].body + " a second time; each part is named once.");
    }
}

std::vector<PartRef> partRefs(const std::vector<protocol::BodyFaceRef>& faces) {
    std::vector<PartRef> out;
    for (const auto& f : faces) out.push_back({f.body, f.face});
    return out;
}

std::vector<PartRef> partRefs(const std::vector<protocol::BodyEdgeRef>& edges) {
    std::vector<PartRef> out;
    for (const auto& e : edges) out.push_back({e.body, e.edge});
    return out;
}

void checkDirectionRef(const protocol::GeomRef& ref, DocumentScan& scan, const std::string& where, const std::string& step) {
    const GeomWant want = std::visit(
        [&](const auto& r) {
            using R = std::decay_t<decltype(r)>;
            if constexpr (std::is_same_v<R, protocol::OriginPlaneRef> || std::is_same_v<R, protocol::BodyFaceGeomRef>) return GeomWant::Plane;
            else if constexpr (std::is_same_v<R, protocol::ConstructionGeomRef>) return scan.earlierStep(r.step, "constructionPlane") ? GeomWant::Plane : GeomWant::Axis;
            else if constexpr (std::is_same_v<R, protocol::CoordinateSystemGeomRef>) return coordinateSystemPartWant(r.part) == GeomWant::Plane ? GeomWant::Plane : GeomWant::Axis;
            else return GeomWant::Axis;
        },
        ref);
    checkGeomRef(ref, want, scan, where, step);
}

void createListedBodies(DocumentScan& scan, const std::string& where, const std::string& step) {
    std::vector<std::string> mine;
    for (const auto& [body, by] : scan.listedBodies())
        if (by == step) mine.push_back(body);
    for (const std::string& body : mine)
        if (!scan.create(body)) scan.bad(where + " (" + step + "): the body \"" + body + "\" is created twice.");
}

double checkLength(const protocol::Quantity& q, DocumentScan&, const std::string& where, const std::string& step) {
    const std::string at = where + " (" + step + ")";
    const double v = model::lengthValue(q, at);
    model::checkModelExtent(v, where + ".value (" + step + ")");
    return v;
}

double checkAngle(const protocol::Quantity& q, DocumentScan& scan, const std::string& where, const std::string& step) {
    if (q.unit != "deg") scan.bad(where + " (" + step + ") is an angle and needs the unit deg, got " + q.unit + ".");
    return checkNumber(q.value, scan, where + ".value", step);
}

double checkNumber(double value, DocumentScan& scan, const std::string& where, const std::string& step) {
    if (!std::isfinite(value)) scan.bad(where + " (" + step + ") is not a finite number.");
    return value;
}

void addBodyNeeds(const std::vector<std::string>& bodies, const StepContext& ctx, std::vector<std::string>& out) {
    for (const std::string& b : bodies) out.push_back(ctx.creatorOf(b));
}

void addPartsNeeds(const std::vector<PartRef>& parts, const StepContext& ctx, std::vector<std::string>& out) {
    for (const PartRef& p : parts) addPartNeeds(p.body, p.name, ctx, out);
}

void checkSplitTool(const protocol::SplitTool& tool, DocumentScan& scan, const std::string& where, const std::string& step, const std::string& notBody,
                    bool allowBody, bool allowCurves) {
    const std::string at = where + " (" + step + ")";
    std::visit(
        [&](const auto& t) {
            using T = std::decay_t<decltype(t)>;
            if constexpr (std::is_same_v<T, protocol::SplitPlaneTool>) {
                checkGeomRef(t.plane, GeomWant::Plane, scan, where + ".plane", step);
            } else if constexpr (std::is_same_v<T, protocol::SplitFaceTool>) {
                checkBodyPart(t.face.body, t.face.face, scan, where + ".face", step);
            } else if constexpr (std::is_same_v<T, protocol::SplitBodyTool>) {
                if (!allowBody) scan.bad(at + " is a body; this step splits with a plane, a face or curves only.");
                checkChangedBody(t.body, scan, where + ".body", step);
                if (t.body == notBody) scan.bad(at + " is the body \"" + notBody + "\" that is split; a body cannot split itself.");
            } else {
                if (!allowCurves) scan.bad(at + " are curves; this step splits with a plane, a face or a body only.");
                if (t.curves.empty()) scan.bad(where + ".curves (" + step + ") is empty; a split with curves needs at least one.");
                for (std::size_t i = 0; i < t.curves.size(); ++i)
                    checkGeomRef(protocol::SketchCurveGeomRef{"sketchCurve", t.sketch, t.curves[i]}, GeomWant::Curve, scan,
                                 where + ".curves[" + std::to_string(i) + "]", step);
                const bool along = t.project == "along";
                if (along != t.direction.has_value())
                    scan.bad(where + ".direction (" + step + ") " + (along ? "is missing; curves projected along a direction need it." : "is only allowed with project along."));
                if (t.direction) checkGeomRef(*t.direction, GeomWant::Axis, scan, where + ".direction", step);
            }
        },
        tool);
}

void addSplitToolNeeds(const protocol::SplitTool& tool, const StepContext& ctx, std::vector<std::string>& out) {
    std::visit(
        [&](const auto& t) {
            using T = std::decay_t<decltype(t)>;
            if constexpr (std::is_same_v<T, protocol::SplitPlaneTool>) addGeomNeeds(t.plane, ctx, out);
            else if constexpr (std::is_same_v<T, protocol::SplitFaceTool>) addPartNeeds(t.face.body, t.face.face, ctx, out);
            else if constexpr (std::is_same_v<T, protocol::SplitBodyTool>) out.push_back(ctx.creatorOf(t.body));
            else {
                out.push_back(t.sketch);
                if (t.direction) addGeomNeeds(*t.direction, ctx, out);
            }
        },
        tool);
}

} // namespace hc::features
