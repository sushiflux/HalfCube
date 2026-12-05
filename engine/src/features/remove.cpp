// The remove step of the timeline: bodies taken out of the result from this point of the timeline on.
//
// A remove step makes no geometry. Each body it names must exist when the step is built (an earlier step made it, no step ended it
// yet); the step then ends it (StepOutcome::ended, reported as ModelResult.endedBodies), and later steps no longer see it. The steps
// that made the body stay in the timeline, so undoing the remove, suppressing it or rolling the timeline back before it gives the body
// back exactly as it was: nothing of the body is touched here, its shape, its names and its cached mesh are those of the steps before.
//
// What is refused, never guessed (missingBodyProblem, as for every step that needs a body):
//   - a body an earlier step already ended (this remove, another remove or a combine that used it as a tool): body_ended, naming the
//     body and the step that ended it. No other body takes its place.
//   - a body whose own step failed in this rebuild: upstream_failed naming that step.
// A body whose step is switched off is not a case of its own: the step is suppressed with it (needs below), like any step that needs it.
#include "features/feature.hpp"
#include "features/modify_body.hpp"

#include <string>
#include <vector>

namespace hc::features {

namespace {

class RemoveKind final : public FeatureKind {
public:
    const char* type() const override { return "remove"; }

    // The step makes no body and no mesh, so the display accuracy is no part of its key: a change of accuracy leaves its cached
    // result valid.
    bool buildsBodies() const override { return false; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::RemoveFeature>(feature);
        checkBodyList(f.bodies, scan, where + ".bodies", f.id);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::RemoveFeature>(feature);
        std::vector<std::string> out;
        addBodyNeeds(f.bodies, ctx, out);
        return out;
    }

    // The key holds each body with the state it has now (stateKey: the key of the step that left it, or for a body that is not there
    // "-" and the step that ended it), so a change of cause (the creating step works again, but an earlier remove took the body) is
    // never answered from the cache.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::RemoveFeature>(feature);
        StepKey k;
        k.text = "remove\n" + f.id;
        for (const std::string& body : f.bodies) k.text += "\nbody " + body + " " + ctx.stateKey(body);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved*) const override {
        const auto& f = as<protocol::RemoveFeature>(feature);
        const std::string what = "Remove " + f.id;
        // The first body (in list order) that is not there decides, like the first reference of any step.
        for (const std::string& body : f.bodies)
            if (!ctx.body(body)) return failedOutcome(missingBodyProblem(ctx, body, what));
        StepOutcome out;
        out.status.state = "ok";
        out.ended = f.bodies;
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(remove, hc::features::RemoveKind)
