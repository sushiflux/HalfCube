// The two computing commands of protocol 2.
//   sketch.solve  stateless: sketch in, solved sketch (states, conflicts, reference dimensions, regions) out.
//   model.sync    the whole document in; the timeline is rebuilt in order, every step by its kind (features/feature.hpp),
//                 and every step whose resolved inputs equal those of a result the cache still holds comes from the cache
//                 (a few results per step, see CacheLimits). The engine keeps no editing state: after a restart the client
//                 simply sends the document again.
#pragma once

#include "core/errors.hpp"
#include "core/progress.hpp"
#include "features/feature.hpp"
#include "generated/protocol.hpp"
#include "inspect/inspect_context.hpp"
#include "exchange/cad_import.hpp"
#include "mesh/mesh_data.hpp"
#include "model/analysis.hpp"
#include "model/answer.hpp"
#include "model/document.hpp"
#include "model/geometry.hpp"
#include "model/profiles.hpp"
#include "sketch/sketch_solver.hpp"

#include <cstddef>
#include <cstdint>
#include <functional>
#include <list>
#include <map>
#include <memory>
#include <optional>
#include <set>
#include <span>
#include <string>
#include <vector>

namespace hc::features {
struct SketchStepData;
}

namespace hc::model {

// Solves a sketch read from `path` (for messages). Maps sketch errors to EngineError(bad_document).
sketch::SolveResult solveAt(const sketch::Sketch& s, const std::string& path, const sketch::SolveOptions& options);

Answer<protocol::SketchSolveResult> solveSketch(const protocol::SketchSolveCommand& command, const CancelCheck& cancelled);

// A body as one step left it, with its display mesh once it was shown. Part of a step's cache entry.
struct CachedBody {
    std::string id;
    BodyShape shape;
    std::optional<MeshedBody> mesh;
    std::uint64_t made = 0;  // which mesh this is (a counter of the model): a mesh key can come with another one when the body is meshed again
};

// The cache entry of one step: what its kind built for this key.
struct CachedStep {
    std::string key;
    std::string keyHash;    // features::hashOfKey(key), worked out once when the entry is made; empty for a crashed step, which has no key
    std::string reportKey;  // features::StepKey::reportOnly: part of the cache check, not of the mesh key
    protocol::StepStatus status;
    std::shared_ptr<const features::StepData> data;
    std::vector<CachedBody> bodies;
    std::vector<std::string> ended;
    // The steps whose way to combine tools (features::StepOutcome::together) reaches this result through what the step read, itself included.
    std::set<std::string> together;

    // Bookkeeping of the cache (Model), never part of a result:
    // Which entry this is (a counter of the model; 0 for the error entry of a crashed step, which holds nothing), and the entries the
    // step read for its key when it was built or last taken. An entry never outlives them: when one of them is evicted or replaced,
    // this one goes too. Otherwise an input built again under the same key (other shapes) would meet this result, which shares
    // sub-shapes with the input it was built from, not with the new one.
    std::uint64_t serial = 0;
    std::vector<std::uint64_t> inputs;
    std::uint64_t lastUse = 0;  // when the entry was last built or taken (a counter of the model), for evicting the least recently used
    std::uint64_t walk = 0;     // the walk of the timeline that last settled it; the running walk holds pointers into it, so it is never evicted
    std::size_t bytes = 0;      // estimated memory of the entry (estimatedBytes), 0 while not estimated
};

// The estimated memory of a cache entry: the display meshes exactly (their buffers), the shapes from what they hold (faces, edges,
// vertices, the poles of spline geometry, the triangulations stored on faces), the names, keys and the status. Sub-shapes that an
// entry shares with other entries (unchanged faces of an input) count for every entry, so the sum is high rather than low; the data
// a step publishes for later steps (a sketch's regions) counts with a fixed amount. Only for the memory budget of the cache.
std::size_t estimatedBytes(const CachedStep& step);

// How much the step cache keeps. Every step keeps its latest result (the one the single-entry cache of earlier versions kept)
// outside of these limits; the limits only cut the earlier results kept besides it, which make going back to an earlier value
// (undo, a slider moved back) free.
struct CacheLimits {
    std::size_t entriesPerStep = 4;  // results per step, the latest one included (at least 1)
    // The estimated memory of all earlier results together (estimatedBytes); beyond it the least recently used ones go first.
    std::size_t spareBytes = std::size_t{256} << 20;
};

// For tests and timings: what the cache holds now.
struct CacheStats {
    std::size_t steps = 0;        // steps with at least one result
    std::size_t entries = 0;      // results of all steps
    std::size_t spareEntries = 0; // results besides the latest one of each step
    std::size_t spareBytes = 0;   // their estimated memory
};

class Model {
public:
    // The step kinds the rebuild dispatches to; the built-in ones unless a test hands its own (it must outlive the model).
    explicit Model(const features::Registry& registry = features::builtinRegistry()) : registry_(registry) {}

    // The rebuild, in timeline order:
    // - steps from HalfCubeDocument.rollbackBefore on are not built (state rolledBack); the bodies are those at the marker;
    // - a step with suppressed: true is not built (state suppressed), and neither is a step that needs one that is not
    //   built for that reason (FeatureKind::needs; state suppressed, problem upstream_suppressed naming the switched-off step);
    // - every other step is taken from the cache when it holds a result of the step under the same key (never with noCache), otherwise
    //   built; the key holds everything the step resolved, the keys of the steps it read included, so a change anywhere before the
    //   step leads to another key and never to a stale result;
    // - every body that exists after the last built step is meshed (or its cached mesh reused) and listed, in the order
    //   in which the rebuild created the bodies; bodies a step ended are listed in endedBodies;
    // - when the order of a body's lists decided a name (naming::decidedByOrder) and steps before combined their tools together, which can change
    //   that order, those steps are built once more one tool after the other, and what follows from them. The names of a document are so always
    //   the ones that way gives, whatever was built fast.
    // `progress` is told before each step that has to be built and each body that has to be meshed (never for what comes from the cache).
    Answer<protocol::ModelResult> sync(const protocol::ModelSyncCommand& command, const CancelCheck& cancelled, const ProgressSink& progress = {});

    // Analysis data of bodies built by the last sync (zebra and curvature map; curvature comb). They read the cached
    // bodies and never change them or their display meshes.
    Answer<protocol::SurfaceCurvatureResult> surfaceCurvature(const protocol::AnalysisSurfaceCurvatureCommand& command, const CancelCheck& cancelled) const;
    Answer<protocol::EdgeCombResult> edgeComb(const protocol::AnalysisEdgeCombCommand& command, const CancelCheck& cancelled) const;

    // The bodies of the last sync, for the commands that only look at them (inspect/commands.hpp). Valid until the next sync.
    // command: the name of the running command, for messages.
    inspect::InspectContext inspectContext(std::string command, const CancelCheck& cancelled, ProgressSink progress = {}) const;

    // The solved sketch the last sync built for the step `stepId` (for export.sketch), or null: no such step, another kind of step, a sketch
    // that was not solved, or one the last sync did not build (switched off, behind the rollback marker). Valid until the next sync.
    const features::SketchStepData* builtSketch(const std::string& stepId) const;
    // The revision of the last sync (0 before the first).
    std::int64_t revision() const { return revision_; }

    // For model.maxValue (model/max_value.hpp), which tries one step with other values: walks the timeline of `doc` up to the step `stepId`
    // and takes every step before it from the cache only, under the key the last sync gave it (nothing is built, stored, evicted or meshed,
    // so the cache and the bodies of the last sync stay exactly as they are). Then `at` is called once with the step and the rebuild placed
    // at it, which the caller may build as often as it likes (it never settles). `cancelled` is what the step kinds see as
    // StepContext::cancelled. Returns false when a step before it is not in the cache (the sync of this document has not run, or the step
    // crashed the engine and was never built). Throws EngineError(bad_message) when `stepId` is no step of the timeline or is not built
    // (behind the rollback marker, suppressed, or in need of a suppressed step).
    using ProbeAt = std::function<void(const protocol::Feature& step, std::size_t index, const features::FeatureKind& kind, const features::StepContext& ctx)>;
    bool probe(const protocol::HalfCubeDocument& doc, DisplayAccuracy accuracy, const std::string& stepId, const CancelCheck& cancelled, const ProbeAt& at);

    // The mesh files the engine was given (mesh.load), for the meshImport steps of every later sync.
    mesh::MeshStore& meshes() { return meshes_; }
    // The shape files the engine was given (cad.read, shape.load), for the cadImport steps of every later sync.
    exchange::ShapeStore& shapes() { return shapes_; }

    // The results of the last sync as bytes, for loadSteps of another run of this engine build (cache/step_memory.hpp). saved: how many steps.
    // Only what the bodies of the last sync were made from, no earlier results.
    std::vector<std::uint8_t> saveSteps(const CancelCheck& cancelled, std::size_t& saved) const;
    // Takes saved results in: the next sync that gets to its end takes a step from them when it has nothing of its own under that key, and
    // forgets the others. Returns how many steps there are. Throws EngineError(bad_message) when the bytes are no saved steps of this
    // build; nothing changes then.
    std::size_t loadSteps(std::span<const std::uint8_t> bytes, const CancelCheck& cancelled);

    // For tests: number of steps with a cached result.
    std::size_t cachedSteps() const { return steps_.size(); }
    // What the cache holds (estimates the entries that are not estimated yet).
    CacheStats cacheStats();
    // The limits of the cache; results beyond new limits are evicted at once.
    void cacheLimits(CacheLimits limits);
    const CacheLimits& cacheLimits() const { return limits_; }
    // For tests: whether no step ever combines tools together (Always), or also where it would be needed (Never).
    enum class InTurn { WhereNeeded, Always, Never };
    void combineInTurn(InTurn when) { inTurn_ = when; }

private:
    // A body the last sync built: its entry in the cache.
    const CachedBody* builtBody(const std::string& bodyId) const;

    // The cached result of a step under exactly this key and report key, or null. A result found is taken with these inputs
    // (CachedStep::inputs).
    CachedStep* cached(const std::string& id, const std::string& key, const std::string& reportKey, std::vector<std::uint64_t> inputs);
    // The result loadSteps brought for this key and report key, stored as the latest of its step, or null. Never one that shares parts with a
    // saved result the running walk did not take: that step was built again, with parts of its own.
    CachedStep* takeSaved(const std::string& id, const std::string& key, const std::string& reportKey, const std::vector<std::uint64_t>& inputs);
    // Whether a result of the step is cached or was loaded under this key (any report key).
    bool hasKey(const std::string& id, const std::string& key) const;
    // Makes an entry the latest of its step, settled by the running walk.
    void use(std::list<CachedStep>& entries, std::list<CachedStep>::iterator it);
    // Stores a result the running walk built as the latest of its step, replacing a result under the same key, and keeps the limits.
    CachedStep& store(const std::string& id, CachedStep step);
    // Evicts results until the limits hold, and every result whose inputs are gone (looked for when an entry went here or, with
    // `gone`, before). Never the latest result of a step for the limits, never one the running walk settled.
    void evict(bool gone);

    const features::Registry& registry_;
    // step id -> its cached results, the latest first. A list, so an entry keeps its address while others come and go: the running
    // walk and bodyStep_ point into entries.
    std::map<std::string, std::list<CachedStep>> steps_;
    // body id -> the entry whose result it is, for the bodies the last sync built (entries of the last walk, never evicted before
    // the next sync clears this)
    std::map<std::string, const CachedStep*> bodyStep_;
    // What the last answers gave under a mesh key: which mesh with its description (CachedBody::made), and the first revision since which it was
    // always this one. Two results of a step can have the same mesh key (features::StepKey::reportOnly), so the key and the time a mesh was
    // made do not tell which of them the application was given last.
    struct Answered {
        std::uint64_t made = 0;
        std::int64_t since = 0;
    };
    std::map<std::string, Answered> answered_;  // for the bodies of the last answer and what the application named for it
    struct SavedSteps;
    std::shared_ptr<SavedSteps> saved_;  // what loadSteps brought, until a sync is done with it
    CacheLimits limits_;
    std::uint64_t serials_ = 0;  // counter for CachedStep::serial
    std::uint64_t uses_ = 0;   // counter for CachedStep::lastUse
    std::uint64_t made_ = 0;   // counter for CachedBody::made
    std::uint64_t walks_ = 0;  // counter for CachedStep::walk; 0 is no walk
    std::int64_t revision_ = 0;
    DisplayAccuracy accuracy_ = DisplayAccuracy::Normal;  // of the last sync
    mesh::MeshStore meshes_;
    exchange::ShapeStore shapes_;
    InTurn inTurn_ = InTurn::WhereNeeded;
};

} // namespace hc::model
