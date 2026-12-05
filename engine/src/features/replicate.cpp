#include "features/replicate.hpp"

#include "features/pattern_ops.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/copy.hpp"

#include <BRep_Builder.hxx>
#include <Standard_Failure.hxx>
#include <TopoDS_Compound.hxx>

#include <algorithm>
#include <cmath>
#include <map>
#include <utility>

namespace hc::features {

namespace {

void stopIfCancelled(const CancelCheck& cancelled, const std::string& what) {
    if (cancelled && cancelled()) throw EngineError(protocol::err::kCancelled, what + " was cancelled.");
}

ReplicaSources sourcesFailed(protocol::Problem p) {
    ReplicaSources out;
    out.problem = std::move(p);
    return out;
}

// Several bodies as one: a compound of their shapes with all their names (they are unique: the tools of one step never share a name).
model::BodyShape together(const model::BodyShape& first, const std::vector<model::BodyShape>& more) {
    if (more.empty()) return first;
    model::BodyShape out;
    BRep_Builder builder;
    TopoDS_Compound compound;
    builder.MakeCompound(compound);
    builder.Add(compound, first.shape);
    for (const model::BodyShape& b : more) builder.Add(compound, b.shape);
    out.shape = compound;
    const auto append = [](std::vector<model::Named>& to, const std::vector<model::Named>& from) { to.insert(to.end(), from.begin(), from.end()); };
    append(out.faces, first.faces);
    append(out.edges, first.edges);
    append(out.vertices, first.vertices);
    for (const model::BodyShape& b : more) {
        append(out.faces, b.faces);
        append(out.edges, b.edges);
        append(out.vertices, b.vertices);
    }
    out.history.step = first.history.step;
    return out;
}

ReplicaSource measured(std::string object, model::BodyShape shape) {
    ReplicaSource s;
    s.object = std::move(object);
    s.shape = std::move(shape);
    const kernel::ShapeFacts facts = kernel::inspectShape(s.shape.shape);
    s.volume = facts.volume;
    s.faces = facts.faceCount;
    s.solids = facts.solidCount;
    s.freeForm = kernel::hasFreeForm(s.shape.shape);
    return s;
}

} // namespace

ReplicaSources gatherReplicaSources(const std::string& source, const std::vector<std::string>& objects, const StepContext& ctx, const std::string& what) {
    ReplicaSources out;
    for (const std::string& o : objects) {
        if (source == "bodies") {
            const auto state = ctx.body(o);
            if (!state) return sourcesFailed(missingBodyProblem(ctx, o, what, "copies body"));
            out.sources.push_back(measured(o, state->shape));
        } else {
            if (ctx.failed(o)) return sourcesFailed(makeProblem(protocol::problem::kUpstreamFailed, what + " copies what step " + o + " made, but that step failed.", {o}));
            const auto* tool = ctx.data<ToolBodyData>(o);
            if (!tool)
                return sourcesFailed(makeProblem(protocol::problem::kReferenceUnsuitable,
                                                 what + ": step " + o + " makes no body of its own that could be copied (a sketch, construction geometry or a step that only changes a body); copy the body instead.",
                                                 {o}));
            out.sources.push_back(measured(o, together(tool->tool, tool->moreTools)));
        }
        stopIfCancelled(ctx.cancelled(), what);
    }
    return out;
}

namespace {

double solidsOf(const std::vector<ReplicaSource>& sources) {
    double solids = 0.0;
    for (const ReplicaSource& s : sources) solids += static_cast<double>(std::max(1, s.solids));
    return solids;
}

} // namespace

double replicaSolids(const std::vector<ReplicaSource>& sources, std::size_t places) { return solidsOf(sources) * static_cast<double>(places); }

std::optional<protocol::Problem> replicaCountProblem(const std::vector<ReplicaSource>& sources, std::size_t places, const std::string& what, const std::string& step,
                                                     const std::string& made) {
    const double copies = replicaSolids(sources, places);
    if (copies <= static_cast<double>(kMaxPatternCopies)) return std::nullopt;
    auto p = makeProblem(protocol::problem::kPatternTooMany,
                         what + " would make " + exactNumber(copies) + " solids as " + made + " (" + std::to_string(places) + (places == 1 ? " place" : " places") + " times " +
                             exactNumber(solidsOf(sources)) + " solids of what it copies); a step that copies makes at most " + std::to_string(kMaxPatternCopies) + ".",
                         {step});
    p.values = std::map<std::string, double>{{"copies", copies}, {"allowed", static_cast<double>(kMaxPatternCopies)}};
    return p;
}

std::string replicaSourcesKey(const std::string& source, const std::vector<std::string>& objects, const StepContext& ctx) {
    std::string k = "source " + source;
    for (const std::string& o : objects) {
        if (source == "bodies") {
            k += "\nobject " + o + " " + ctx.stateKey(o);
        } else {
            const std::optional<StepRecord> s = ctx.step(o);
            k += "\nobject " + o + " " + (s ? shortHash(s->key) : std::string("-"));
        }
    }
    return k;
}

std::string copyWord(const std::string& step, const std::string& place) {
    if (place.empty() || place.find_first_of("@#:") != std::string::npos)
        throw EngineError(protocol::err::kInternal, "The place \"" + place + "\" of step " + step + " is empty or holds '@', '#' or ':'.");
    return step + "." + place;
}

Replicas makeReplicas(const std::vector<ReplicaSource>& sources, const std::vector<ReplicaPlace>& places, const std::string& step, const std::string& what,
                      const CancelCheck& cancelled) {
    if (sources.empty() || places.empty()) throw EngineError(protocol::err::kInternal, what + ": nothing to copy or no place to copy it to.");
    Replicas out;
    out.tools.reserve(sources.size() * places.size());
    out.checks.reserve(sources.size() * places.size());
    for (const ReplicaPlace& place : places) {
        // A move, a turn and a mirror keep the volume; a scale factor s changes it by |s|^3.
        const double scale = std::abs(place.trsf.ScaleFactor());
        for (const ReplicaSource& src : sources) {
            model::BodyShape copy = naming::transformedCopy(src.shape, place.trsf, place.word, step);
            kernel::Expectation expect;
            expect.volume = src.volume * scale * scale * scale;
            // A free-form volume is measured adaptively; the copy's measure may differ from the source's in the last digits.
            expect.relativeTolerance = src.freeForm ? 1e-5 : 1e-6;
            expect.faceCount = src.faces;
            expect.solidCount = src.solids;
            ToolCheck c = checkTool(copy, expect, what + " (copy of " + src.object + " at " + place.label + ")", cancelled);
            if (!c.ok()) {
                out.problem = std::move(c.problem);
                out.check = std::move(c.check);
                out.tools.clear();
                out.checks.clear();
                return out;
            }
            out.tools.push_back(std::move(copy));
            out.checks.push_back(std::move(c.check));
        }
        stopIfCancelled(cancelled, what);
    }
    return out;
}

std::optional<std::size_t> firstDetachedCopy(const model::BodyShape& target, const std::vector<model::BodyShape>& tools, const CancelCheck& cancelled) {
    try {
        BRep_Builder builder;
        TopoDS_Compound before;
        builder.MakeCompound(before);
        builder.Add(before, target.shape);
        double beforeTolerance = model::detail::vertexTolerance(target.shape);
        for (std::size_t i = 0; i < tools.size(); ++i) {
            const double toolTolerance = model::detail::vertexTolerance(tools[i].shape);
            const bool apart = model::detail::isApart(tools[i].shape, before, toolTolerance, beforeTolerance);
            if (cancelled && cancelled()) throw EngineError(protocol::err::kCancelled, "The search for a copy that touches nothing was cancelled.");
            if (apart) return i;
            builder.Add(before, tools[i].shape);
            beforeTolerance = std::max(beforeTolerance, toolTolerance);
        }
    } catch (const Standard_Failure&) {
        // The diagnosis is only a better message: without it the join's own problem stands.
        return std::nullopt;
    }
    return std::nullopt;
}

StepOutcome applyReplicas(Replicas replicas, std::size_t sourceCount, const std::vector<ReplicaPlace>& places, const BodyOperationFields& op, const StepContext& ctx,
                          const BodyOperationParams& p, const DetachedProblem& detached) {
    DetachedSourceProblem withSource;
    if (detached) withSource = [&detached](const ReplicaPlace& place, std::size_t, const protocol::Problem& join) { return detached(place, join); };
    return applyReplicas(std::move(replicas), sourceCount, places, op, ctx, p, withSource);
}

StepOutcome applyReplicas(Replicas replicas, std::size_t sourceCount, const std::vector<ReplicaPlace>& places, const BodyOperationFields& op, const StepContext& ctx,
                          const BodyOperationParams& p, const DetachedSourceProblem& detached) {
    if (!replicas.ok() || replicas.tools.empty() || sourceCount == 0 || replicas.tools.size() != sourceCount * places.size())
        throw EngineError(protocol::err::kInternal, p.what + ": the copies do not match their places.");
    // Kept for the diagnosis: applyBodyOperations takes the tools.
    const std::vector<model::BodyShape> kept = op.operation == "join" && detached ? replicas.tools : std::vector<model::BodyShape>{};
    StepOutcome out = applyBodyOperations(std::move(replicas.tools), op, ctx, p, replicas.checks);
    if (out.status.state != "error" || !out.status.problem || out.status.problem->code != protocol::problem::kJoinDisjoint || kept.empty()) return out;
    const auto target = ctx.body(op.body);
    if (!target) return out;
    const std::optional<std::size_t> loose = firstDetachedCopy(target->shape, kept, ctx.cancelled());
    if (!loose) return out;
    out.status.problem = detached(places[*loose / sourceCount], *loose % sourceCount, *out.status.problem);
    return out;
}

} // namespace hc::features
