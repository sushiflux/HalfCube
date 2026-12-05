// The offset face step of the timeline (the press-pull command writes it too): faces of one body moved along
// their normals by a distance, the neighbouring faces growing or shrinking with them. The body keeps its id and is changed in place;
// every face keeps its name (a moved face is the same face). The kernel side, its checks before the kernel and their reasons are in
// features/face_offset_ops.hpp; the seam every step that changes a body shares is features/modify_body.hpp.
//
// The faces are found by their persistent names as a set: a face the steps before cut into pieces moves with all its pieces, a face
// that is gone is reference_lost. The distance is a length that is not 0 (0 moves nothing: offset_face_failed at the rebuild, the
// numbers are the step's answer and not a refusal of the document). The field tool (offsetFace or pressPull) only names the step and
// chooses its icon in the app; it is not part of the result and not part of the key.
#include "features/face_offset_ops.hpp"
#include "features/feature.hpp"
#include "features/kind_stub.hpp"
#include "features/modify_body.hpp"

#include <string>
#include <vector>

namespace hc::features {

namespace {

class OffsetFaceKind final : public FeatureKind {
public:
    const char* type() const override { return "offsetFace"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::OffsetFaceFeature>(feature);
        checkPartsOfOneBody(partRefs(f.faces), scan, where + ".faces", f.id, 1);
        checkLength(f.distance, scan, where + ".distance", f.id);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::OffsetFaceFeature>(feature);
        std::vector<std::string> out;
        addPartsNeeds(partRefs(f.faces), ctx, out);
        return out;
    }

    // The key holds what the result is built from: the body as it is now, the faces as named and the distance exactly. The id is in it
    // because the history of the body names the step.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::OffsetFaceFeature>(feature);
        StepKey k;
        k.text = "offsetFace\n" + f.id + "\ndistance " + exactNumber(f.distance.value) + "\nbody " + f.faces.front().body + " " + ctx.stateKey(f.faces.front().body);
        for (const auto& face : f.faces) k.text += "\nface " + face.face;
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved*) const override {
        const auto& f = as<protocol::OffsetFaceFeature>(feature);
        face_offset::Params params;
        params.step = f.id;
        params.what = "Offset face " + f.id;
        params.bodyId = f.faces.front().body;
        params.distance = f.distance.value;
        params.cancelled = ctx.cancelled();
        std::vector<std::string> names;
        for (const auto& face : f.faces) names.push_back(face.face);
        return face_offset::buildOffsetStep(params, names, ctx);
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(offsetFace, hc::features::OffsetFaceKind)
