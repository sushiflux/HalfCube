#include "features/body_operation.hpp"

#include "features/combine_many.hpp"
#include "model/shape_tools.hpp"

#include <set>
#include <utility>

namespace hc::features {

namespace {

// Every target of a join, cut or intersect: body first, then moreTargets in order.
std::vector<std::string> targetsOf(const BodyOperationFields& op) {
    std::vector<std::string> out{op.body};
    if (op.moreTargets) out.insert(out.end(), op.moreTargets->begin(), op.moreTargets->end());
    return out;
}

// How a message names what is done to a target: "join to body b1", "cut from body b2", "intersect with body b3".
std::string actionOn(CombineOp op, const std::string& target) {
    switch (op) {
    case CombineOp::Join: return "join to body " + target;
    case CombineOp::Cut: return "cut from body " + target;
    case CombineOp::Intersect: return "intersect with body " + target;
    }
    return "combine with body " + target;
}

StepOutcome failed(protocol::Problem problem, std::optional<protocol::StepCheck> check = std::nullopt) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    out.status.check = std::move(check);
    return out;
}

// A tool that becomes a new body, its solids that touch or overlap each other fused (uniteMeetingSolids): replaced by the united body, its
// check in `check`. Unchanged when its solids lie clear of each other. The problem when the fuse fails its checks.
std::optional<protocol::Problem> uniteNewBody(model::BodyShape& tool, std::optional<protocol::StepCheck>& check, const std::string& body, const std::string& toolWhat,
                                              const StepContext& ctx, const BodyOperationParams& p) {
    CombineParams cp;
    cp.step = p.step;
    cp.targetId = body;
    cp.label = p.what + " (new body " + body + ")";
    cp.toolWhat = toolWhat;
    cp.cancelled = ctx.cancelled();
    UniteOutcome united = uniteMeetingSolids(tool, cp);
    if (united.problem) {
        check = std::move(united.check);
        return std::move(united.problem);
    }
    if (!united.body) return std::nullopt;
    if (const auto reach = model::extentBeyondLimit(united.body->shape)) return extentProblem(p.what, body, *reach);
    tool = std::move(*united.body);
    check = std::move(united.check);
    return std::nullopt;
}

} // namespace

std::optional<CombineOp> combineOpOf(const std::string& operation) {
    if (operation == "join") return CombineOp::Join;
    if (operation == "cut") return CombineOp::Cut;
    if (operation == "intersect") return CombineOp::Intersect;
    return std::nullopt;
}

void checkBodyOperation(const BodyOperationFields& op, DocumentScan& scan, const std::string& where, const std::string& step, bool alsoListed) {
    const std::string at = where + ".body (" + step + ")";
    const std::string* creator = scan.listedCreator(op.body);
    if (!creator) scan.bad(at + " names the body \"" + op.body + "\", which no component lists.");
    if (op.operation == "newBody") {
        if (op.moreTargets) scan.bad(where + ".moreTargets (" + step + ") is only allowed with cut and intersect, not with newBody.");
        if (*creator != step) scan.bad(at + ": the body \"" + op.body + "\" is listed as created by \"" + *creator + "\".");
        if (!scan.create(op.body)) scan.bad(at + ": the body \"" + op.body + "\" is created twice.");
        if (alsoListed)
            for (const auto& [listed, by] : scan.listedBodies())
                if (by == step && listed != op.body && !scan.create(listed))
                    scan.bad(where + " (" + step + "): the body \"" + listed + "\" is created twice.");
        return;
    }
    if (op.operation == "join" && op.moreTargets)
        scan.bad(where + ".moreTargets (" + step + ") is only allowed with cut and intersect; a join changes exactly one body.");
    std::set<std::string> seen;
    for (const std::string& target : targetsOf(op)) {
        if (!scan.created(target))
            scan.bad(where + " (" + step + ") names the body \"" + target + "\" to " + op.operation + ", which no earlier step of the timeline creates.");
        if (!seen.insert(target).second) scan.bad(where + " (" + step + ") names the body \"" + target + "\" twice as a target.");
    }
}

std::vector<std::string> bodyOperationNeeds(const BodyOperationFields& op, const StepContext& ctx) {
    if (op.operation == "newBody") return {};
    std::vector<std::string> out;
    for (const std::string& target : targetsOf(op)) out.push_back(ctx.creatorOf(target));
    return out;
}

std::string bodyOperationKey(const BodyOperationFields& op, const StepContext& ctx) {
    std::string k = "operation " + op.operation + "\nbody " + op.body;
    if (op.operation == "newBody") return k;
    for (const std::string& target : targetsOf(op)) k += "\ntarget " + target + " " + ctx.stateKey(target);
    return k;
}

StepOutcome applyBodyOperation(model::BodyShape tool, const BodyOperationFields& op, const StepContext& ctx, const BodyOperationParams& p) {
    if (ctx.cancelled() && ctx.cancelled()()) throw EngineError(protocol::err::kCancelled, p.what + " was cancelled.");
    // Every point of a body stays within the model extent; a tool beyond it is never combined.
    if (const auto reach = model::extentBeyondLimit(tool.shape)) return failed(extentProblem(p.what, p.step, *reach));

    StepOutcome out;
    const std::optional<CombineOp> combineOp = combineOpOf(op.operation);
    if (!combineOp) {
        std::optional<protocol::StepCheck> united;
        if (auto problem = uniteNewBody(tool, united, op.body, p.toolWhat, ctx, p)) return failed(std::move(*problem), std::move(united));
        out.status.state = "ok";
        // Set only for a united body; the overload with the tool's check fills it otherwise.
        out.status.check = std::move(united);
        auto data = std::make_shared<ToolBodyData>();
        data->tool = tool;
        data->operation = op.operation;
        out.data = std::move(data);
        out.bodies.emplace_back(op.body, std::move(tool));
        return out;
    }

    std::optional<protocol::StepCheck> lastCheck, missedCheck;
    std::vector<std::pair<std::string, model::BodyShape>> changed;
    std::vector<std::string> missed;
    for (const std::string& target : targetsOf(op)) {
        const auto state = ctx.body(target);
        if (!state) return failed(missingBodyProblem(ctx, target, p.what));
        CombineParams cp;
        cp.step = p.step;
        cp.targetId = target;
        cp.label = p.what + " (" + actionOn(*combineOp, target) + ")";
        cp.toolWhat = p.toolWhat;
        cp.cancelled = ctx.cancelled();
        CombineOutcome combined = combine(state->shape, tool, *combineOp, cp);
        if (combined.problem) return failed(std::move(*combined.problem), std::move(combined.check));
        if (!combined.body) throw EngineError(protocol::err::kInternal, cp.label + ": the combine gave neither a body nor a problem.");
        if (*combineOp == CombineOp::Cut && combined.unchanged) {
            // The tool does not reach this target: it stays exactly as it is (same state, same mesh key).
            missed.push_back(target);
            missedCheck = std::move(combined.check);
            continue;
        }
        if (const auto reach = model::extentBeyondLimit(combined.body->shape)) return failed(extentProblem(p.what, target, *reach));
        lastCheck = std::move(combined.check);
        changed.emplace_back(target, std::move(*combined.body));
    }
    if (changed.empty()) {
        // Only a cut can get here (every other target is changed or fails): the tool reaches none of its targets.
        auto problem = makeProblem(protocol::problem::kCutMisses,
                                   p.what + ": " + p.toolWhat + " reaches into none of the bodies " + joined(missed) + ", so the cut would remove nothing.", missed);
        return failed(std::move(problem), std::move(missedCheck));
    }
    out.status.state = "ok";
    // The check of a single changed target is the step's check; with several it is the last one's.
    out.status.check = std::move(lastCheck);
    auto data = std::make_shared<ToolBodyData>();
    data->tool = std::move(tool);
    data->operation = op.operation;
    out.data = std::move(data);
    out.bodies = std::move(changed);
    return out;
}

// ------------------------------------------------------------------------------------------------ the check of a tool body

ToolCheck checkTool(const model::BodyShape& tool, const kernel::Expectation& expect, const std::string& what, const CancelCheck& cancelled) {
    model::detail::verifyNames(tool, what);
    const kernel::ShapeFacts facts = kernel::inspectShape(tool.shape);
    // BRepCheck_Analyzer and BRepGProp take no progress range; a cancel that came meanwhile is honoured here.
    if (cancelled && cancelled()) throw EngineError(protocol::err::kCancelled, what + " was cancelled.");
    ToolCheck out;
    out.problem = model::detail::checkResult(facts, expect, what, out.check);
    return out;
}

StepOutcome applyBodyOperation(model::BodyShape tool, const BodyOperationFields& op, const StepContext& ctx, const BodyOperationParams& p,
                               const protocol::StepCheck& toolCheck) {
    const bool created = op.operation == "newBody";
    StepOutcome out = applyBodyOperation(std::move(tool), op, ctx, p);
    if (created && out.status.state == "ok" && !out.status.check) out.status.check = toolCheck;
    return out;
}

std::vector<std::string> createdBodies(const BodyOperationFields& op, const StepContext& ctx, const std::string& step) {
    std::vector<std::string> out{op.body};
    for (const protocol::Component& c : ctx.document().components)
        for (const protocol::Body& b : c.bodies)
            if (b.createdBy == step && b.id != op.body) out.push_back(b.id);
    return out;
}

namespace {

// What happened to one target with all tools.
struct TargetResult {
    std::optional<model::BodyShape> body;  // the new state; missing when no tool changed it (cut) or it stays as it is
    std::optional<protocol::Problem> problem;
    std::optional<protocol::StepCheck> check;
    bool missed = false;  // cut and intersect: no tool reaches the target
    bool together = false;  // InTurn::together
};

CombineParams paramsFor(const BodyOperationParams& p, CombineOp op, const std::string& target, const std::string& toolWhat, const StepContext& ctx) {
    CombineParams cp;
    cp.step = p.step;
    cp.targetId = target;
    cp.label = p.what + " (" + actionOn(op, target) + ")";
    cp.toolWhat = toolWhat;
    cp.cancelled = ctx.cancelled();
    return cp;
}

// "the copied part 2": how a message names tool i of several.
std::string toolWhatOf(const BodyOperationParams& p, std::size_t i, std::size_t count) {
    return count == 1 ? p.toolWhat : p.toolWhat + " " + std::to_string(i + 1);
}

// Join and cut: the tools one after the other on the running state of the target.
TargetResult joinOrCut(const model::BodyShape& start, const std::vector<model::BodyShape>& tools, CombineOp op, const std::string& target, const StepContext& ctx,
                       const BodyOperationParams& p) {
    // The parameters are asked for before every boolean, which is where one piece of the work ends and the next one starts.
    InTurn made = combineInTurn(start, tools, op, Misses::Skip, [&](std::size_t i) {
        ctx.nextPiece();
        return paramsFor(p, op, target, toolWhatOf(p, i, tools.size()), ctx);
    }, ctx.inTurn());
    TargetResult r;
    r.together = made.together;
    r.missed = !made.body && !made.problem;
    r.body = std::move(made.body);
    r.problem = std::move(made.problem);
    r.check = std::move(made.check);
    return r;
}

// Intersect with several tools: what lies inside at least one tool. The part outside every tool is found by cutting each tool
// from the target in turn (rest), then the rest is cut from the target; the new walls carry the tools' names (the rest's walls
// are the tools' faces, and a cut gives its new walls the tool's names).
TargetResult intersectWithAny(const model::BodyShape& start, const std::vector<model::BodyShape>& tools, const std::string& target, const StepContext& ctx,
                              const BodyOperationParams& p) {
    TargetResult r;
    std::optional<model::BodyShape> rest;
    bool reached = false;
    for (std::size_t i = 0; i < tools.size(); ++i) {
        // Labelled as the intersection it is part of.
        const CombineParams cp = paramsFor(p, CombineOp::Intersect, target, toolWhatOf(p, i, tools.size()), ctx);
        CombineOutcome cut = combine(rest ? *rest : start, tools[i], CombineOp::Cut, cp);
        if (cut.problem && cut.problem->code == protocol::problem::kResultImplausible && cut.check && cut.solids == 0) {
            // Nothing is left outside the tools: the whole target lies inside them and stays as it is.
            return r;
        }
        if (cut.problem) {
            r.problem = std::move(cut.problem);
            r.check = std::move(cut.check);
            return r;
        }
        if (!cut.body) throw EngineError(protocol::err::kInternal, cp.label + ": the combine gave neither a body nor a problem.");
        if (cut.unchanged) continue;
        reached = true;
        rest = std::move(*cut.body);
    }
    if (!reached) {
        r.missed = true;
        r.problem = makeProblem(protocol::problem::kIntersectEmpty,
                                p.what + " (" + actionOn(CombineOp::Intersect, target) + "): none of its " + std::to_string(tools.size()) + " tool bodies (" + p.toolWhat +
                                    ") has volume in common with the body, so nothing of the body would be left.",
                                {target});
        return r;
    }
    CombineParams cp = paramsFor(p, CombineOp::Intersect, target, p.toolWhat, ctx);
    CombineOutcome kept = combine(start, *rest, CombineOp::Cut, cp);
    if (kept.problem) {
        r.problem = std::move(kept.problem);
        r.check = std::move(kept.check);
        return r;
    }
    if (!kept.body) throw EngineError(protocol::err::kInternal, cp.label + ": the combine gave neither a body nor a problem.");
    r.check = std::move(kept.check);
    r.body = std::move(*kept.body);
    return r;
}

} // namespace

StepOutcome applyBodyOperations(std::vector<model::BodyShape> tools, const BodyOperationFields& op, const StepContext& ctx, const BodyOperationParams& p,
                                const std::vector<protocol::StepCheck>& toolChecks) {
    if (tools.empty()) throw EngineError(protocol::err::kInternal, p.what + ": no tool body to apply.");
    if (!toolChecks.empty() && toolChecks.size() != tools.size())
        throw EngineError(protocol::err::kInternal, p.what + ": " + std::to_string(toolChecks.size()) + " checks for " + std::to_string(tools.size()) + " tools.");
    if (tools.size() == 1) {
        if (toolChecks.empty()) return applyBodyOperation(std::move(tools.front()), op, ctx, p);
        return applyBodyOperation(std::move(tools.front()), op, ctx, p, toolChecks.front());
    }
    if (ctx.cancelled() && ctx.cancelled()()) throw EngineError(protocol::err::kCancelled, p.what + " was cancelled.");
    for (std::size_t i = 0; i < tools.size(); ++i)
        if (const auto reach = model::extentBeyondLimit(tools[i].shape)) return failed(extentProblem(p.what + " (" + toolWhatOf(p, i, tools.size()) + ")", p.step, *reach));

    const auto publish = [&](StepOutcome& out) {
        auto data = std::make_shared<ToolBodyData>();
        data->operation = op.operation;
        data->tool = std::move(tools.front());
        for (std::size_t i = 1; i < tools.size(); ++i) data->moreTools.push_back(std::move(tools[i]));
        out.data = std::move(data);
    };

    StepOutcome out;
    const std::optional<CombineOp> combineOp = combineOpOf(op.operation);
    if (!combineOp) {
        const std::vector<std::string> bodies = createdBodies(op, ctx, p.step);
        if (bodies.size() != tools.size())
            throw EngineError(protocol::err::kBadDocument, ctx.path() + " (" + p.step + "): " + p.what + " makes " + std::to_string(tools.size()) +
                                                               " new bodies, but the components list " + std::to_string(bodies.size()) +
                                                               " bodies created by it (" + joined(bodies) + ").");
        std::optional<protocol::StepCheck> lastCheck;
        if (!toolChecks.empty()) lastCheck = toolChecks.back();
        for (std::size_t i = 0; i < tools.size(); ++i) {
            std::optional<protocol::StepCheck> united;
            if (auto problem = uniteNewBody(tools[i], united, bodies[i], toolWhatOf(p, i, tools.size()), ctx, p)) return failed(std::move(*problem), std::move(united));
            if (united && i + 1 == tools.size()) lastCheck = std::move(united);
        }
        out.status.state = "ok";
        out.status.check = std::move(lastCheck);
        for (std::size_t i = 0; i < tools.size(); ++i) out.bodies.emplace_back(bodies[i], tools[i]);
        publish(out);
        return out;
    }

    std::vector<std::pair<std::string, model::BodyShape>> changed;
    std::vector<std::string> missed;
    std::optional<protocol::StepCheck> lastCheck, missedCheck;
    for (const std::string& target : targetsOf(op)) {
        const auto state = ctx.body(target);
        if (!state) return failed(missingBodyProblem(ctx, target, p.what));
        TargetResult r = *combineOp == CombineOp::Intersect ? intersectWithAny(state->shape, tools, target, ctx, p)
                                                             : joinOrCut(state->shape, tools, *combineOp, target, ctx, p);
        if (r.problem) return failed(std::move(*r.problem), std::move(r.check));
        if (r.missed) {
            missed.push_back(target);
            missedCheck = std::move(r.check);
            continue;
        }
        if (!r.body) continue;  // intersect: the target lies wholly inside the tools
        if (const auto reach = model::extentBeyondLimit(r.body->shape)) return failed(extentProblem(p.what, target, *reach));
        lastCheck = std::move(r.check);
        out.together = out.together || r.together;
        changed.emplace_back(target, std::move(*r.body));
    }
    if (changed.empty() && !missed.empty()) {
        auto problem = makeProblem(protocol::problem::kCutMisses,
                                   p.what + ": none of its " + std::to_string(tools.size()) + " tool bodies (" + p.toolWhat + ") reaches into the bodies " + joined(missed) +
                                       ", so the cut would remove nothing.",
                                   missed);
        return failed(std::move(problem), std::move(missedCheck));
    }
    out.status.state = "ok";
    out.status.check = std::move(lastCheck);
    out.bodies = std::move(changed);
    publish(out);
    return out;
}

// ------------------------------------------------------------------------------------------------ tools a step combines itself

void publishTools(StepOutcome& out, const std::string& operation, std::vector<model::BodyShape> tools) {
    if (tools.empty()) throw EngineError(protocol::err::kInternal, "A step without tool bodies cannot publish them (" + operation + ").");
    if (out.status.state != "ok" && out.status.state != "warning") return;
    auto data = std::make_shared<ToolBodyData>();
    data->operation = operation;
    data->tool = std::move(tools.front());
    for (std::size_t i = 1; i < tools.size(); ++i) data->moreTools.push_back(std::move(tools[i]));
    out.data = std::move(data);
}

} // namespace hc::features
