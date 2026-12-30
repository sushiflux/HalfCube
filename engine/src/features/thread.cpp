// The thread step: a thread on a cylindrical face of a body. A cosmetic thread changes no geometry:
// the step finds its face, checks that it still is a cylinder of the stored side (outer or inner), and works out where the
// thread lies (features/thread_ops.hpp), which it publishes for the display and for later steps. A modelled thread
// builds the groove of the thread along a helix (features/thread_model.hpp) and cuts it from the body of the face, for an
// outer thread as for an inner one (the groove is always the space between the teeth), through applyBodyOperation.
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/body_operation.hpp"
#include "features/kind_stub.hpp"
#include "features/thread_copies.hpp"
#include "features/thread_model.hpp"
#include "features/thread_ops.hpp"
#include "model/document.hpp"
#include "model/shape_tools.hpp"

#include <Standard_Failure.hxx>
#include <TopoDS_Face.hxx>

#include <memory>
#include <optional>
#include <string>
#include <vector>

namespace hc::features {

namespace {

// StepStatus.threads of a thread step that built (state ok or warning): where its thread lies, from what the step published
// (thread::threadGeometryOf), for the view that draws a cosmetic thread and for the dialogs. A failed step publishes none.
void publishThreadGeometry(StepOutcome& out) {
    if (out.status.state != "ok" && out.status.state != "warning") return;
    if (const protocol::ThreadGeometry* g = thread::threadGeometryOf(out.data.get())) out.status.threads = std::vector<protocol::ThreadGeometry>{*g};
}

class ThreadKind final : public FeatureKind {
public:
    const char* type() const override { return "thread"; }

    // A cosmetic thread makes no body, a modelled one changes the body of its face; the kind says yes for both, so the key of a
    // step does not change its form when the user switches between them.
    bool buildsBodies() const override { return true; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::ThreadFeature>(feature);
        const std::string at = " (" + f.id + ")";
        checkBodyPart(f.face.body, f.face.face, scan, where + ".face", f.id);
        if (f.standard.empty()) scan.bad(where + ".standard" + at + " is empty; a thread names the standard its size comes from.");
        if (f.size.empty()) scan.bad(where + ".size" + at + " is empty; a thread names its size.");
        const auto length = [&](const protocol::Quantity& q, const std::string& field) {
            const double v = model::lengthValue(q, where + "." + field + at);
            model::checkModelExtent(v, where + "." + field + ".value" + at);
            return v;
        };
        if (!(length(f.pitch, "pitch") > 0.0)) scan.bad(where + ".pitch.value" + at + " is " + std::to_string(f.pitch.value) + " mm; a pitch must be greater than 0.");
        if (f.diameter && !(length(*f.diameter, "diameter") > 0.0))
            scan.bad(where + ".diameter.value" + at + " is " + std::to_string(f.diameter->value) + " mm; a diameter must be greater than 0.");
        if (f.full) {
            // Over the whole face: nothing says where the thread starts or how long it is.
            if (f.length) scan.bad(where + ".length" + at + " is given, but the thread runs over the whole face (full); leave it out.");
            if (f.offset) scan.bad(where + ".offset" + at + " is given, but the thread runs over the whole face (full); leave it out.");
            if (f.reversed) scan.bad(where + ".reversed" + at + " is given, but the thread runs over the whole face (full); leave it out.");
        } else {
            if (!f.length) scan.bad(where + ".length" + at + " is missing; a thread that is not full needs its length.");
            else if (!(length(*f.length, "length") > 0.0)) scan.bad(where + ".length.value" + at + " is " + std::to_string(f.length->value) + " mm; a length must be greater than 0.");
            if (f.offset && !(length(*f.offset, "offset") >= 0.0))
                scan.bad(where + ".offset.value" + at + " is " + std::to_string(f.offset->value) + " mm; an offset must be 0 or more.");
        }
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ThreadFeature>(feature);
        std::vector<std::string> out;
        addPartNeeds(f.face.body, f.face.face, ctx, out);
        return out;
    }

    // The key: every field of the step but its name, and the state of the body of its face (the face is looked up in it). The
    // display accuracy is added by the rebuild.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        protocol::ThreadFeature f = as<protocol::ThreadFeature>(feature);
        f.name.clear();
        StepKey k;
        k.text = std::string("thread\n") + protocol::toJsonValue(protocol::Feature(f)).dump() + "\n" + ctx.stateKey(f.face.body);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved*) const override {
        const auto& f = as<protocol::ThreadFeature>(feature);
        StepOutcome out;
        out.status.state = "error";
        const std::string what = "Thread " + f.id;
        const GeomSite site{what, f.id, "face"};
        const FoundParts found = findBodyParts(f.face.body, {f.face.face}, naming::RefKind::Face, naming::RefUse::Single, ctx, site);
        if (!found.found()) {
            out.status.problem = *found.problem;
            // findBodyParts names list fields ("face[0]"); the thread holds one face, and the dialog marks the field "face".
            if (out.status.problem->reference) out.status.problem->reference->field = "face";
            return out;
        }
        const model::Named& part = *found.parts.front();

        thread::ThreadInput in;
        in.what = what;
        in.step = f.id;
        in.body = f.face.body;
        in.face = f.face.face;
        in.found = part.name;
        in.pitch = f.pitch.value;
        if (f.diameter) in.diameter = f.diameter->value;
        in.internal = f.internal;
        in.full = f.full;
        if (f.length) in.length = f.length->value;
        if (f.offset) in.offset = f.offset->value;
        in.reversed = f.reversed.value_or(false);
        in.against = part.against;
        in.cancelled = ctx.cancelled();
        const TopoDS_Face face = model::detail::faceInSolid(*found.body, part);
        thread::ThreadOutcome placed = thread::placeThread(face, in);
        if (!placed.geometry) {
            out.status.problem = std::move(*placed.problem);
            return out;
        }
        if (f.modelled) return buildModelled(f, ctx, *found.body, face, std::move(placed));

        // The body is not changed: a cosmetic thread is only recorded (no bodies in the outcome, no result check to make).
        auto data = std::make_shared<thread::ThreadStepData>();
        const std::optional<double> length = f.full ? std::nullopt : std::optional<double>(in.length);
        data->threads.push_back(thread::faceThreadOf(part.name, face, *placed.geometry, length));
        data->geometry = std::move(*placed.geometry);
        out.data = std::move(data);
        out.status.state = "ok";
        publishThreadGeometry(out);
        return out;
    }

private:
    // The modelled thread: the groove, checked as a tool, cut from the body of the face. The step's data carries the tool and where
    // the thread lies.
    static StepOutcome buildModelled(const protocol::ThreadFeature& f, const StepContext& ctx, const model::BodyShape& body, const TopoDS_Face& face,
                                     thread::ThreadOutcome placed) {
        StepOutcome out;
        out.status.state = "error";
        const std::string what = "Thread " + f.id;
        thread::ModelInput in;
        in.what = what;
        in.step = f.id;
        in.face = f.face.face;
        in.geometry = *placed.geometry;
        in.faceRadius = placed.cylinder.radius;
        in.cancelled = ctx.cancelled();
        // Only an end of the thread at an end of the face can be free; whether it is depends on what the body has past it.
        try {
            if (placed.startsAtFaceEnd) in.startKind = thread::endKindOf(body.shape, face, in.geometry, true);
            if (placed.endsAtFaceEnd) in.endKind = thread::endKindOf(body.shape, face, in.geometry, false);
        } catch (const Standard_Failure&) {
            out.status.problem = makeProblem(protocol::problem::kKernelFailed,
                                             what + ": the kernel could not read the faces next to the ends of the thread (" + model::detail::describeFailure() + ").", {f.id});
            return out;
        }
        throwIfCancelled(in.cancelled, what);

        thread::ModelOutcome groove = thread::buildGroove(in);
        if (!groove.tool) {
            out.status.problem = std::move(*groove.problem);
            out.status.check = std::move(groove.check);
            return out;
        }
        // Always a cut: the groove is the space between the teeth, outside a shaft as inside a hole.
        const std::string operation = "cut";
        const std::optional<std::vector<std::string>> noMore;
        out = applyBodyOperation(std::move(*groove.tool), BodyOperationFields{operation, f.face.body, noMore}, ctx,
                                 BodyOperationParams{f.id, what, "the thread groove"}, groove.check);
        if (out.status.state == "error") return out;
        if (const auto* tool = dynamic_cast<const ToolBodyData*>(out.data.get())) {
            auto data = std::make_shared<thread::ThreadToolData>();
            data->tool = tool->tool;
            data->operation = tool->operation;
            data->moreTools = tool->moreTools;
            FaceThread made = thread::faceThreadOf(f.face.face, face, in.geometry, in.geometry.length);
            made.modelled = true;
            data->threads.push_back(std::move(made));
            data->geometry = std::move(*placed.geometry);
            out.data = std::move(data);
        }
        publishThreadGeometry(out);
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(thread, hc::features::ThreadKind)
