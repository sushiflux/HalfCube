// The extrusion step of the timeline: one sketch region (or several of one sketch) or one planar body face, extruded along its normal
// into a tool body, which becomes a new body or is joined to, cut from or intersected with existing ones (features/body_operation.hpp).
// The optional fields add taper, two sides, start offset, up to a plane and several regions (features/extrude_taper.hpp); a step
// without any of those fields is built and keyed exactly as before.
#include "features/body_operation.hpp"
#include "features/extrude_taper.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/sketch.hpp"
#include "features/sketch_input.hpp"
#include "model/analysis.hpp"
#include "model/document.hpp"
#include "model/geometry.hpp"
#include "naming/resolve.hpp"

#include <cmath>
#include <memory>
#include <optional>
#include <set>
#include <string>
#include <vector>

namespace hc::features {

namespace {

// How many regions one extrusion may take: each is built and combined on its own.
constexpr std::size_t kMaxRegions = 256;

// What key() resolved and build() reuses: the plane an extrusion runs up to, as the steps before left it.
struct ExtrudeResolved final : Resolved {
    ResolvedGeom plane;
};

StepOutcome failed(protocol::Problem problem, std::optional<protocol::StepCheck> check = std::nullopt) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    out.status.check = std::move(check);
    return out;
}

// True when the step uses one of the optional shape fields (or an extent of them); such a step is built by extrudeShaped.
bool extended(const protocol::ExtrudeFeature& f) {
    return f.taper || f.distance2 || f.taper2 || f.startOffset || f.regions || f.toObject || f.extent == "twoSides" || f.extent == "toObject";
}

class ExtrudeKind final : public FeatureKind {
public:
    const char* type() const override { return "extrude"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::ExtrudeFeature>(feature);
        // Exactly one input: the format has both fields optional because face inputs came later.
        if (f.profile.has_value() == f.face.has_value())
            scan.bad(where + " (" + f.id + ") " +
                     (f.profile ? "has both profile and face; an extrusion starts from exactly one of them."
                                : "has neither profile nor face; an extrusion needs a sketch region or a body face to start from."));
        if (f.profile && !scan.earlierStep(f.profile->sketch, "sketch"))
            scan.bad(where + ".profile.sketch (" + f.id + ") refers to \"" + f.profile->sketch + "\", which is no sketch earlier in the timeline.");
        if (f.face && !scan.created(f.face->body))
            scan.bad(where + ".face.body (" + f.id + ") names the body \"" + f.face->body + "\", which no earlier step of the timeline creates.");
        // The total thickness of a symmetric extrusion is limited like any other length.
        model::checkModelExtent(model::lengthValue(f.distance, where + ".distance (" + f.id + ")"), where + ".distance.value (" + f.id + ")");

        checkExtended(f, scan, where);

        if (f.operation == "cut" || f.operation == "intersect") {
            checkBodyOperation(bodyOperationOf(f), scan, where, f.id);
            return;
        }
        if (f.moreTargets) scan.bad(where + ".moreTargets (" + f.id + ") is only allowed with cut and intersect, not with " + f.operation + ".");
        const std::string* creator = scan.listedCreator(f.body);
        if (!creator) scan.bad(where + ".body (" + f.id + ") names the body \"" + f.body + "\", which no component lists.");
        if (f.operation == "join") {
            // The target must exist before this step: a join changes a body, it never creates one.
            if (!scan.created(f.body))
                scan.bad(where + ".body (" + f.id + ") names the body \"" + f.body + "\" to join to, which no earlier step of the timeline creates.");
        } else {
            if (*creator != f.id) scan.bad(where + ".body (" + f.id + "): the body \"" + f.body + "\" is listed as created by \"" + *creator + "\".");
            if (!scan.create(f.body)) scan.bad(where + ".body (" + f.id + "): the body \"" + f.body + "\" is created twice.");
        }
    }

    // A profile needs its sketch; a face needs its body (the creating step) and the step that names the face; a join, cut or intersect
    // needs its target bodies; an extrusion up to a plane needs what the plane is. Steps that only changed a body before do not
    // count: without them the extrusion builds on the body as it is.
    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ExtrudeFeature>(feature);
        std::vector<std::string> out;
        if (f.profile) out.push_back(f.profile->sketch);
        if (f.face) {
            out.push_back(ctx.creatorOf(f.face->body));
            out.push_back(stepOfName(f.face->face));
        }
        if (f.toObject) addGeomNeeds(*f.toObject, ctx, out);
        for (std::string& s : bodyOperationNeeds(bodyOperationOf(f), ctx)) out.push_back(std::move(s));
        return out;
    }

    // The key holds every resolved input. A new body from a sketch region keeps the key it always had, so its mesh key (the hash of
    // this key) stays the same for existing documents. Every other form names its inputs by the keys of the body states it reads
    // (hashed, so a long chain of joins does not grow the key). The display accuracy is added by the rebuild. The optional shape fields
    // are appended only when the step has them, so a step without them has exactly the key it had before.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& ef = as<protocol::ExtrudeFeature>(feature);
        const bool join = ef.operation == "join";
        const std::optional<StepRecord> source = ef.profile ? ctx.step(ef.profile->sketch) : std::nullopt;
        if (ef.profile && !source)
            throw EngineError(protocol::err::kInternal, "Extrusion " + ef.id + ": its sketch " + ef.profile->sketch + " was not built before it.");
        const std::string* sketchKey = source ? &source->key : nullptr;
        StepKey k;
        if (sketchKey && ef.operation == "newBody") {
            k.text = "extrude\n" + *sketchKey + "\n" + ef.profile->region + "\n" + ef.extent + "\n" + exactNumber(ef.distance.value) + "\n" + ef.id + "\n" + ef.body;
        } else {
            k.text = "extrude " + ef.operation + "\n" +
                     (sketchKey ? "profile\n" + shortHash(*sketchKey) + "\n" + ef.profile->region
                                : "face\n" + ef.face->body + "\n" + ef.face->face + "\n" + ctx.stateKey(ef.face->body)) +
                     "\n" + ef.extent + "\n" + exactNumber(ef.distance.value) + "\n" + ef.id + "\n" + ef.body + "\n";
            if (join) k.text += ctx.stateKey(ef.body);
            else if (ef.operation == "newBody") k.text += "-";
            else k.text += bodyOperationKey(bodyOperationOf(ef), ctx);
        }
        if (ef.taper) k.text += "\ntaper " + exactNumber(ef.taper->value);
        if (ef.distance2) k.text += "\ndistance2 " + exactNumber(ef.distance2->value);
        if (ef.taper2) k.text += "\ntaper2 " + exactNumber(ef.taper2->value);
        if (ef.startOffset) k.text += "\nstartOffset " + exactNumber(ef.startOffset->value);
        if (ef.regions) {
            k.text += "\nregions";
            for (const std::string& r : *ef.regions) k.text += " " + r;
        }
        if (ef.toObject) {
            auto resolved = std::make_unique<ExtrudeResolved>();
            resolved->plane = resolveGeom(*ef.toObject, GeomWant::Plane, ctx, {"Extrusion " + ef.id, ef.id, "toObject"});
            k.text += "\ntoObject " + resolved->plane.key;
            k.resolved = std::move(resolved);
        }
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& ef = as<protocol::ExtrudeFeature>(feature);
        const std::string what = "Extrusion " + ef.id;
        std::optional<protocol::FacePlane> inputPlane;
        std::optional<model::ExtrudeOutcome> tool;
        const auto stepFailed = [&](protocol::Problem problem, std::optional<protocol::StepCheck> check = std::nullopt) {
            StepOutcome out = failed(std::move(problem), std::move(check));
            out.status.inputPlane = inputPlane;
            return out;
        };

        if (ef.profile) {
            const ProfileLookup found = findProfile(*ef.profile, ctx, what);
            if (found.problem) return failed(*found.problem);
            if (!extended(ef)) {
                model::ExtrudeParams params;
                params.featureId = ef.id;
                params.extent = ef.extent;
                params.distance = ef.distance.value;
                params.cancelled = ctx.cancelled();
                tool = model::extrudeRegion(found.profile->region, found.profile->frame, params);
            } else {
                ShapedExtrude shaped;
                shaped.featureId = ef.id;
                shaped.extent = ef.extent;
                shaped.distance = ef.distance.value;
                shaped.taper = ef.taper ? ef.taper->value : 0.0;
                shaped.distance2 = ef.distance2 ? ef.distance2->value : 0.0;
                shaped.taper2 = ef.taper2 ? ef.taper2->value : 0.0;
                shaped.startOffset = ef.startOffset ? ef.startOffset->value : 0.0;
                shaped.cancelled = ctx.cancelled();
                if (ef.toObject) {
                    const auto* known = dynamic_cast<const ExtrudeResolved*>(resolvedIn);
                    const ResolvedGeom plane = known ? known->plane : resolveGeom(*ef.toObject, GeomWant::Plane, ctx, {what, ef.id, "toObject"});
                    if (plane.problem) return failed(*plane.problem);
                    shaped.toPlane = *plane.plane;
                }
                std::vector<SketchProfile> profiles{*found.profile};
                if (ef.regions)
                    for (const std::string& key : *ef.regions) {
                        protocol::ProfileRef ref = *ef.profile;
                        ref.region = key;
                        ProfileLookup more = findProfile(ref, ctx, what);
                        if (more.problem) return failed(std::move(*more.problem));
                        profiles.push_back(std::move(*more.profile));
                    }
                tool = profiles.size() == 1 ? extrudeShaped(profiles.front().region, profiles.front().frame, shaped) : extrudeShapedRegions(profiles, shaped);
            }
        } else {
            const auto faceBody = ctx.body(ef.face->body);
            if (!faceBody) return failed(missingBodyProblem(ctx, ef.face->body, what));
            // A single reference: the exact name, or the only piece left of it; never another face (naming/resolve.hpp).
            const naming::Resolution found = naming::NameIndex(faceBody->shape.faces).resolve(ef.face->face, naming::RefUse::Single);
            if (auto unsuitable = setOnlyReference(found, {what, ef.id, "face", naming::RefKind::Face, ef.face->body, ef.face->face, "Choose the face again."}, ctx))
                return failed(std::move(*unsuitable));
            const std::string madeBy = stepOfName(ef.face->face);
            if (const model::Named* face = found.part()) {
                // The input face's plane before this step, for the dialog's distance handle (a join usually consumes the face).
                inputPlane = model::facePlaneOf(faceBody->shape, *face, ctx.cancelled(), what);
                model::ExtrudeParams params;
                params.featureId = ef.id;
                params.extent = ef.extent;
                params.distance = ef.distance.value;
                params.cancelled = ctx.cancelled();
                tool = model::extrudeFace(faceBody->shape, *face, ef.face->body, params);
            } else if (found.status == naming::Resolution::Status::Lost && ctx.failed(madeBy)) {
                // The face belongs to a step that failed in this rebuild: that step is the cause, not the name.
                return failed(makeProblem(protocol::problem::kUpstreamFailed,
                                          what + " starts from the face " + ef.face->face + ", which step " + madeBy + " makes; that step failed.", {madeBy}));
            } else {
                return failed(*naming::referenceProblem(
                    found, {what, ef.id, "face", naming::RefKind::Face, ef.face->body, ef.face->face, "Choose the face again."}));
            }
        }

        if (!tool->body) {
            if (!tool->problem) throw EngineError(protocol::err::kInternal, what + ": the extrusion gave neither a body nor a problem.");
            return stepFailed(std::move(*tool->problem), std::move(tool->check));
        }
        // The model extent of the tool and the combination with the targets are applyBodyOperation's: new body, join, cut, intersect.
        const BodyOperationParams params{ef.id, what, "the extruded part"};
        StepOutcome out = tool->check ? applyBodyOperation(std::move(*tool->body), bodyOperationOf(ef), ctx, params, *tool->check)
                                      : applyBodyOperation(std::move(*tool->body), bodyOperationOf(ef), ctx, params);
        out.status.inputPlane = std::move(inputPlane);
        return out;
    }

private:
    // The rules of the optional shape fields, and of the extents they allow.
    static void checkExtended(const protocol::ExtrudeFeature& f, DocumentScan& scan, const std::string& where) {
        const std::string at = where + " (" + f.id + ")";
        if (f.extent != "oneSide" && f.extent != "symmetric" && f.extent != "twoSides" && f.extent != "toObject")
            scan.bad(at + ".extent is \"" + f.extent + "\"; it is oneSide, symmetric, twoSides or toObject.");
        const auto angleOf = [&](const protocol::Quantity& q, const char* field) {
            if (q.unit != "deg") scan.bad(where + "." + field + " (" + f.id + ") is an angle and needs the unit deg, got " + q.unit + ".");
            if (!std::isfinite(q.value)) scan.bad(where + "." + field + ".value (" + f.id + ") is not a finite number.");
            if (!(std::abs(q.value) < 90.0))
                scan.bad(where + "." + field + ".value (" + f.id + ") is " + exactNumber(q.value) + " degrees; a taper is between -90 and 90 degrees, both excluded.");
        };
        const auto lengthOf = [&](const protocol::Quantity& q, const char* field) {
            model::checkModelExtent(model::lengthValue(q, where + "." + field + " (" + f.id + ")"), where + "." + field + ".value (" + f.id + ")");
        };
        if (f.taper) angleOf(*f.taper, "taper");
        if (f.taper2) angleOf(*f.taper2, "taper2");
        if (f.startOffset) lengthOf(*f.startOffset, "startOffset");
        if (f.distance2) lengthOf(*f.distance2, "distance2");

        if (f.face) {
            // A face input has the plain extrusion only: its prism is made from the face the body has, with the names of that body.
            const auto only = [&](bool present, const char* field) {
                if (present) scan.bad(where + "." + field + " (" + f.id + ") is for an extrusion of a sketch region; a face input has none of taper, taper2, distance2, startOffset, regions and toObject.");
            };
            only(f.taper.has_value(), "taper");
            only(f.taper2.has_value(), "taper2");
            only(f.distance2.has_value(), "distance2");
            only(f.startOffset.has_value(), "startOffset");
            only(f.regions.has_value(), "regions");
            only(f.toObject.has_value(), "toObject");
            if (f.extent == "twoSides" || f.extent == "toObject")
                scan.bad(at + ".extent is " + f.extent + ", which an extrusion of a sketch region has; a face input is oneSide or symmetric.");
        }
        if (f.extent == "twoSides") {
            if (!f.distance2) scan.bad(at + ".distance2 is missing; an extrusion to two sides needs the length of the second side.");
        } else {
            if (f.distance2) scan.bad(where + ".distance2 (" + f.id + ") is only allowed with the extent twoSides, not with " + f.extent + ".");
            if (f.taper2) scan.bad(where + ".taper2 (" + f.id + ") is only allowed with the extent twoSides, not with " + f.extent + ".");
        }
        if (f.extent == "toObject") {
            if (!f.toObject) scan.bad(at + ".toObject is missing; an extrusion up to an object needs the plane or face it runs up to.");
            checkGeomRef(*f.toObject, GeomWant::Plane, scan, where + ".toObject", f.id);
        } else if (f.toObject) {
            scan.bad(where + ".toObject (" + f.id + ") is only allowed with the extent toObject, not with " + f.extent + ".");
        }
        if (f.regions) {
            if (f.regions->size() + 1 > kMaxRegions)
                scan.bad(where + ".regions (" + f.id + ") has " + std::to_string(f.regions->size()) + " entries; an extrusion takes at most " + std::to_string(kMaxRegions) + " regions.");
            std::set<std::string> seen;
            if (f.profile) seen.insert(f.profile->region);
            for (std::size_t i = 0; i < f.regions->size(); ++i) {
                const std::string& r = (*f.regions)[i];
                if (r.empty()) scan.bad(where + ".regions[" + std::to_string(i) + "] (" + f.id + ") is empty; a region is named by its key.");
                if (!seen.insert(r).second)
                    scan.bad(where + ".regions[" + std::to_string(i) + "] (" + f.id + ") names the region \"" + r + "\" twice (or the region of profile); each region is extruded once.");
            }
        }
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(extrude, hc::features::ExtrudeKind)
