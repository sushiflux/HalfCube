// The shell step of the timeline: a body hollowed out to walls of one thickness, open at the chosen faces. The body
// keeps its id and is changed in place (features/modify_body.hpp, the seam every kind that changes a body shares): the open faces are found
// by their persistent names as a set, the kernel call of features/shell_ops.hpp builds the shell, the names are carried onto the result (the
// outside of the walls keeps the body's names, the cavity and the rims of the openings get role names), the result is checked, and the body
// is published again.
#include "features/feature.hpp"
#include "features/kind_stub.hpp"
#include "features/modify_body.hpp"
#include "features/shell_ops.hpp"
#include "model/document.hpp"

#include <string>
#include <vector>

namespace hc::features {

namespace {

class ShellKind final : public FeatureKind {
public:
    const char* type() const override { return "shell"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::ShellFeature>(feature);
        checkChangedBody(f.body, scan, where + ".body", f.id);
        // No open face is allowed: a closed hollow body.
        checkPartsOfOneBody(partRefs(f.openFaces), scan, where + ".openFaces", f.id, 0, f.body);
        const double thickness = checkLength(f.thickness, scan, where + ".thickness", f.id);
        if (!(thickness >= shell::kMinThicknessMm))
            scan.bad(where + ".thickness.value (" + f.id + ") is " + exactNumber(thickness) + " mm; a shell needs a wall of at least " +
                     exactNumber(shell::kMinThicknessMm) + " mm.");
        if (f.side != "inside" && f.side != "outside" && f.side != "both")
            scan.bad(where + ".side (" + f.id + ") is \"" + f.side + "\"; it is inside, outside or both.");
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ShellFeature>(feature);
        std::vector<std::string> out{ctx.creatorOf(f.body)};
        addPartsNeeds(partRefs(f.openFaces), ctx, out);
        return out;
    }

    // The key holds what the shell is made from: the body with its state, the open faces as named, the thickness and the side. The id is
    // in it because every name of the cavity starts with it; the step's own name is not.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ShellFeature>(feature);
        StepKey k;
        k.text = "shell\n" + f.id + "\n" + f.side + "\n" + exactNumber(f.thickness.value) + "\n" + f.body + " " + ctx.stateKey(f.body);
        for (const auto& face : f.openFaces) k.text += "\nopen " + face.face;
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved*) const override {
        const auto& f = as<protocol::ShellFeature>(feature);
        ModifyParams p;
        p.step = f.id;
        p.what = "Shell " + f.id;
        p.bodyId = f.body;
        PartList open{"openFaces", {}, naming::RefKind::Face};
        for (const auto& face : f.openFaces) open.names.push_back(face.face);
        p.lists.push_back(std::move(open));
        shell::Params params;
        params.step = f.id;
        params.bodyId = f.body;
        params.thickness = f.thickness.value;
        params.side = f.side;
        params.cancelled = ctx.cancelled();
        return modifyBody(p, ctx, [&](const ModifyInput& in) { return shell::shellBody(in.body, in.parts.front(), params, p.what); });
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(shell, hc::features::ShellKind)
