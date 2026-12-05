// The pipe step of the timeline: a round, square or triangular cross-section moved along a path chain (sketch
// curves and body edges, in order), solid or hollow, into a tool body, which becomes a new body or is joined to, cut from or intersected
// with existing ones (features/body_operation.hpp). The whole chain is one wire and is swept in one kernel call per section; the kernel
// work and the names are in features/pipe_ops.hpp. No sketch regions are used, so the step hides no sketch.
//
// Patent rule (Einschätzung, keine Rechtsberatung): the pipe is a sweep of a section along its
// path in one kernel call, never assembled from per-segment partial bodies, and never derived from point clouds or routed round obstacles.
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/pipe_ops.hpp"

#include <cmath>
#include <memory>
#include <string>
#include <vector>

namespace hc::features {

namespace {

// What key() resolved and build() reuses: the chain as the steps before left it.
struct PipeResolved final : Resolved {
    ResolvedChain chain;
};

StepOutcome failed(protocol::Problem problem, std::optional<protocol::StepCheck> check = std::nullopt) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    out.status.check = std::move(check);
    return out;
}

class PipeKind final : public FeatureKind {
public:
    const char* type() const override { return "pipe"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::PipeFeature>(feature);
        checkGeomRefs(f.path, GeomWant::Curve, scan, where + ".path", f.id);
        const auto section = pipe::sectionOf(f.section);
        if (!section) scan.bad(where + ".section (" + f.id + ") is \"" + f.section + "\"; it must be circular, square or triangular.");
        const std::string at = where + ".sectionSize (" + f.id + ")";
        const double size = model::lengthValue(f.sectionSize, at);
        model::checkModelExtent(size, at);
        if (!(size >= pipe::kMinSizeMm))
            scan.bad(at + " is " + exactNumber(size) + " mm; the section of a pipe must be greater than 0 (at least " + exactNumber(pipe::kMinSizeMm) + " mm).");
        if (f.hollow != f.wall.has_value()) scan.bad(where + ".wall (" + f.id + ") belongs to a hollow pipe and only to it.");
        if (f.wall && section) {
            const std::string wallAt = where + ".wall (" + f.id + ")";
            const double wall = model::lengthValue(*f.wall, wallAt);
            if (!(wall >= pipe::kMinSizeMm))
                scan.bad(wallAt + " is " + exactNumber(wall) + " mm; the wall of a pipe must be greater than 0 (at least " + exactNumber(pipe::kMinSizeMm) + " mm).");
            const double limit = pipe::wallLimit(*section, size);
            if (!(wall < limit) || !(pipe::innerSize(*section, size, wall) >= pipe::kMinSizeMm))
                scan.bad(wallAt + " is " + exactNumber(wall) + " mm; the wall of a " + f.section + " section of " + exactNumber(size) + " mm must be less than " + exactNumber(limit) +
                         " mm so that the hollow space stays open.");
        }
        checkBodyOperation(bodyOperationOf(f), scan, where, f.id);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::PipeFeature>(feature);
        std::vector<std::string> out;
        addGeomNeeds(f.path, ctx, out);
        for (std::string& s : bodyOperationNeeds(bodyOperationOf(f), ctx)) out.push_back(std::move(s));
        return out;
    }

    // The key holds every resolved input: the path as the curves it resolved to (or why it did not), the section with its size, the
    // hollow wall, the id (every name starts with it) and the operation with the states of its targets.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::PipeFeature>(feature);
        auto resolved = std::make_unique<PipeResolved>();
        resolved->chain = resolveChain(f.path, ctx, {"Pipe " + f.id, f.id, "path"});
        StepKey k;
        k.text = "pipe\n" + f.section + " " + exactNumber(f.sectionSize.value) + "\n" + (f.hollow ? "hollow " + exactNumber(f.wall->value) : std::string("solid")) + "\n" +
                 resolved->chain.key + "\n" + f.id + "\n" + bodyOperationKey(bodyOperationOf(f), ctx);
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& f = as<protocol::PipeFeature>(feature);
        const std::string what = "Pipe " + f.id;
        const auto* known = dynamic_cast<const PipeResolved*>(resolvedIn);
        const ResolvedChain chain = known ? known->chain : resolveChain(f.path, ctx, {what, f.id, "path"});
        if (chain.problem) return failed(*chain.problem);
        if (!chain.wire) throw EngineError(protocol::err::kInternal, what + ": the chain was resolved without a wire.");

        pipe::Params params;
        params.step = f.id;
        params.section = *pipe::sectionOf(f.section);
        params.size = f.sectionSize.value;
        params.hollow = f.hollow;
        params.wall = f.wall ? f.wall->value : 0.0;
        params.path = *chain.wire;
        params.closed = chain.closed;
        for (const ChainCurve& c : chain.curves) params.elements.push_back({c.name, c.edge});
        params.cancelled = ctx.cancelled();
        pipe::Outcome made = pipe::buildPipe(params, what);
        if (!made.body) {
            if (!made.problem) throw EngineError(protocol::err::kInternal, what + ": the pipe gave neither a body nor a problem.");
            return failed(std::move(*made.problem), std::move(made.check));
        }
        return applyBodyOperation(std::move(*made.body), bodyOperationOf(f), ctx, {f.id, what, "the pipe"}, *made.check);
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(pipe, hc::features::PipeKind)
