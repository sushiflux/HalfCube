// The base step of the timeline: solid bodies read from a STEP or IGES file once (cad.read), kept as a shape file the step names by its
// checksum. The step has no history and recognises nothing: each body is the solid as read, with its faces, edges and vertices named by
// their number in the kernel's order of the body (<step>:face:<n>, <step>:edge:<n>, <step>:vertex:<n>), which the shape file keeps.
// Nothing is repaired: a body with faults is built as it is and the step says so (import_invalid).
#include "exchange/cad_import.hpp"
#include "features/feature.hpp"
#include "features/modify_body.hpp"
#include "file/checksum.hpp"
#include "kernel/shape_check.hpp"
#include "model/geometry.hpp"

#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>

#include <NCollection_IndexedMap.hxx>

#include <memory>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace hc::features {

namespace {

// Keeps the shape file as it was loaded, so the engine's store keeps it while the step is built.
struct CadStepData final : StepData {
    std::shared_ptr<const exchange::ShapeFile> file;
};

struct CadResolved final : Resolved {
    std::shared_ptr<const exchange::ShapeFile> file;
};

StepOutcome failedWith(protocol::Problem problem) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    return out;
}

// The parts of one kind with their numbers as names.
std::vector<model::Named> numbered(const TopoDS_Shape& shape, TopAbs_ShapeEnum kind, const std::string& prefix) {
    NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> all;
    TopExp::MapShapes(shape, kind, all);
    std::vector<model::Named> out;
    out.reserve(static_cast<std::size_t>(all.Extent()));
    for (int i = 1; i <= all.Extent(); ++i) out.push_back({prefix + std::to_string(i), all(i)});
    return out;
}

class CadImportKind final : public FeatureKind {
public:
    const char* type() const override { return "cadImport"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::CadImportFeature>(feature);
        if (!file::isSha256Hex(f.checksum))
            scan.bad(where + ".checksum (" + f.id + ") is no checksum of a shape file (64 lowercase hex characters).");
        if (f.bodies.empty()) scan.bad(where + ".bodies (" + f.id + ") is empty; a base step creates at least one body.");
        if (f.bodies.size() > protocol::kMaxImportBodies)
            throw EngineError(protocol::err::kLimitExceeded, where + ".bodies (" + f.id + ") has " + std::to_string(f.bodies.size()) + " bodies; at most " +
                                                                 std::to_string(protocol::kMaxImportBodies) + " are allowed.")
                .withLimit(LimitInfo("importBodies", static_cast<double>(f.bodies.size()), protocol::kMaxImportBodies));
        const std::set<std::string> named(f.bodies.begin(), f.bodies.end());
        for (std::size_t i = 0; i < f.bodies.size(); ++i) {
            const std::string& body = f.bodies[i];
            const std::string at = where + ".bodies[" + std::to_string(i) + "] (" + f.id + ")";
            const std::string* creator = scan.listedCreator(body);
            if (!creator) scan.bad(at + " names the body \"" + body + "\", which no component lists.");
            if (*creator != f.id) scan.bad(at + ": the body \"" + body + "\" is listed as created by \"" + *creator + "\".");
            if (!scan.create(body)) scan.bad(at + ": the body \"" + body + "\" is created twice.");
        }
        // Every body the components list as made by the step is one of its parts.
        for (const auto& [listed, by] : scan.listedBodies())
            if (by == f.id && !named.count(listed))
                scan.bad(where + ".bodies (" + f.id + ") does not name the body \"" + listed + "\", which the components list as created by it.");
    }

    // The shapes come from a file: no earlier step is needed.
    std::vector<std::string> needs(const protocol::Feature&, const StepContext&) const override { return {}; }

    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::CadImportFeature>(feature);
        auto resolved = std::make_unique<CadResolved>();
        resolved->file = ctx.loadedShape(f.checksum);
        StepKey key;
        key.text = "cadImport\n" + f.id + "\n" + f.checksum + "\nbodies";
        for (const std::string& b : f.bodies) key.text += " " + b;
        // Whether the engine has the file belongs to the key: a step that failed for want of it is built as soon as it can be.
        if (!resolved->file) key.text += "\nmissing";
        key.resolved = std::move(resolved);
        return key;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolved) const override {
        const auto& f = as<protocol::CadImportFeature>(feature);
        const auto* found = dynamic_cast<const CadResolved*>(resolved);
        if (!found) throw EngineError(protocol::err::kInternal, "The base step " + f.id + " was built without its key.");
        const std::string what = "Base step " + f.id;
        if (!found->file)
            return failedWith(makeProblem(protocol::problem::kShapeMissing,
                                          what + " names the shape file " + f.checksum + ", which the engine was not given. Send it with shape.load.", {f.id, f.checksum}));
        const exchange::ShapeFile& file = *found->file;
        if (file.bodies.size() != f.bodies.size())
            return failedWith(makeProblem(protocol::problem::kKernelFailed,
                                          what + " lists " + std::to_string(f.bodies.size()) + " bodies, but its shape file holds " + std::to_string(file.bodies.size()) + ".",
                                          {f.id}));

        StepOutcome out;
        out.status.state = "ok";
        std::vector<std::string> faulty;
        for (std::size_t i = 0; i < file.bodies.size(); ++i) {
            throwIfCancelled(ctx.cancelled(), "Building the base step " + f.id);
            const TopoDS_Shape& shape = file.bodies[i];
            if (const auto reach = model::extentBeyondLimit(shape)) return failedWith(extentProblem(what, f.id, *reach));
            // Checked as read, never repaired: a body with faults is kept and named in the remark.
            if (!kernel::inspectShape(shape).valid) faulty.push_back(f.bodies[i]);
            model::BodyShape body;
            body.shape = shape;
            body.faces = numbered(shape, TopAbs_FACE, f.id + ":face:");
            body.edges = numbered(shape, TopAbs_EDGE, f.id + ":edge:");
            body.vertices = numbered(shape, TopAbs_VERTEX, f.id + ":vertex:");
            body.history.step = f.id;
            out.bodies.emplace_back(f.bodies[i], std::move(body));
        }
        auto data = std::make_shared<CadStepData>();
        data->file = found->file;
        out.data = std::move(data);
        if (!faulty.empty()) {
            std::vector<std::string> refs{f.id};
            refs.insert(refs.end(), faulty.begin(), faulty.end());
            addWarning(out, makeProblem(protocol::problem::kImportInvalid,
                                        what + ": the kernel's check finds faults in " + std::to_string(faulty.size()) + " of its bodies as read from the file (" + joined(faulty) +
                                            "). Nothing was repaired; steps that work on them may fail.",
                                        refs));
        }
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(cadImport, hc::features::CadImportKind)
