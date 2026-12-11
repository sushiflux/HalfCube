// The two computing commands of protocol 2.
//   sketch.solve  stateless: sketch in, solved sketch (states, conflicts, reference dimensions, regions) out.
//   model.sync    the whole document in; the timeline is rebuilt in order, every step by its kind (features/feature.hpp),
//                 and every step whose resolved inputs are unchanged since the previous rebuild comes from the cache (one
//                 entry per step). The engine keeps no editing state: after a restart the client simply sends the document
//                 again.
#pragma once

#include "core/errors.hpp"
#include "features/feature.hpp"
#include "generated/protocol.hpp"
#include "inspect/inspect_context.hpp"
#include "mesh/mesh_data.hpp"
#include "model/analysis.hpp"
#include "model/answer.hpp"
#include "model/document.hpp"
#include "model/geometry.hpp"
#include "model/profiles.hpp"
#include "sketch/sketch_solver.hpp"

#include <cstdint>
#include <map>
#include <memory>
#include <optional>
#include <set>
#include <string>
#include <vector>

namespace hc::model {

// Solves a sketch read from `path` (for messages). Maps sketch errors to EngineError(bad_document).
sketch::SolveResult solveAt(const sketch::Sketch& s, const std::string& path, const sketch::SolveOptions& options);

Answer<protocol::SketchSolveResult> solveSketch(const protocol::SketchSolveCommand& command, const CancelCheck& cancelled);

// A body as one step left it, with its display mesh once it was shown. Part of a step's cache entry.
struct CachedBody {
    std::string id;
    BodyShape shape;
    std::optional<MeshedBody> mesh;
    std::int64_t meshedAt = 0;  // the revision of the sync that made the mesh
};

// The cache entry of one step: what its kind built for this key.
struct CachedStep {
    std::string key;
    std::string reportKey;  // features::StepKey::reportOnly: part of the cache check, not of the mesh key
    protocol::StepStatus status;
    std::shared_ptr<const features::StepData> data;
    std::vector<CachedBody> bodies;
    std::vector<std::string> ended;
    // The steps whose way to combine tools (features::StepOutcome::together) reaches this result through what the step read, itself included.
    std::set<std::string> together;
};

class Model {
public:
    // The step kinds the rebuild dispatches to; the built-in ones unless a test hands its own (it must outlive the model).
    explicit Model(const features::Registry& registry = features::builtinRegistry()) : registry_(registry) {}

    // The rebuild, in timeline order:
    // - steps from HalfCubeDocument.rollbackBefore on are not built (state rolledBack); the bodies are those at the marker;
    // - a step with suppressed: true is not built (state suppressed), and neither is a step that needs one that is not
    //   built for that reason (FeatureKind::needs; state suppressed, problem upstream_suppressed naming the switched-off step);
    // - every other step is taken from the cache when its key is unchanged (never with noCache), otherwise built;
    // - every body that exists after the last built step is meshed (or its cached mesh reused) and listed, in the order
    //   in which the rebuild created the bodies; bodies a step ended are listed in endedBodies;
    // - when the order of a body's lists decided a name (naming::decidedByOrder) and steps before combined their tools together, which can change
    //   that order, those steps are built once more one tool after the other, and what follows from them. The names of a document are so always
    //   the ones that way gives, whatever was built fast.
    Answer<protocol::ModelResult> sync(const protocol::ModelSyncCommand& command, const CancelCheck& cancelled);

    // Analysis data of bodies built by the last sync (zebra and curvature map; curvature comb). They read the cached
    // bodies and never change them or their display meshes.
    Answer<protocol::SurfaceCurvatureResult> surfaceCurvature(const protocol::AnalysisSurfaceCurvatureCommand& command, const CancelCheck& cancelled) const;
    Answer<protocol::EdgeCombResult> edgeComb(const protocol::AnalysisEdgeCombCommand& command, const CancelCheck& cancelled) const;

    // The bodies of the last sync, for the commands that only look at them (inspect/commands.hpp). Valid until the next sync.
    // command: the name of the running command, for messages.
    inspect::InspectContext inspectContext(std::string command, const CancelCheck& cancelled) const;

    // The mesh files the engine was given (mesh.load), for the meshImport steps of every later sync.
    mesh::MeshStore& meshes() { return meshes_; }

    // For tests: number of cached steps.
    std::size_t cachedSteps() const { return steps_.size(); }
    // For tests: whether no step ever combines tools together (Always), or also where it would be needed (Never).
    enum class InTurn { WhereNeeded, Always, Never };
    void combineInTurn(InTurn when) { inTurn_ = when; }

private:
    // A body the last sync built: its entry in the cache.
    const CachedBody* builtBody(const std::string& bodyId) const;

    const features::Registry& registry_;
    std::map<std::string, CachedStep> steps_;    // step id -> cache entry
    std::map<std::string, std::string> bodyStep_;  // body id -> step whose result it is, for the bodies the last sync built
    std::int64_t revision_ = 0;
    DisplayAccuracy accuracy_ = DisplayAccuracy::Normal;  // of the last sync
    mesh::MeshStore meshes_;
    InTurn inTurn_ = InTurn::WhereNeeded;
};

} // namespace hc::model
