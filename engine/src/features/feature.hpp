// The step kinds of the timeline as modules of their own. Each kind (sketch, extrude, and every later one: revolve,
// hole, fillet ...) lives in one file src/features/<kind>.cpp and registers itself with HC_REGISTER_FEATURE; the build
// collects those files and generates the list the registry is made from (cmake/FeatureList.cmake), so a new kind
// changes no shared file of the engine. model.sync (model/model.cpp) rebuilds the timeline by asking each step's kind,
// in this order:
//
//   check   once per document, before anything is built: structural checks of the step (ids, references to earlier
//           steps and bodies, model limits). Throws EngineError(bad_document or limit_exceeded); the whole sync fails.
//   needs   the earlier steps the step cannot exist without. When one of them is suppressed (Feature.suppressed, or
//           itself suppressed because of what it needs), the step is suppressed too and nothing else is asked.
//   key     the cache key from everything the step resolves at this point of the rebuild. Equal key = equal result:
//           the rebuild then takes the step from the cache of the previous sync instead of building it. What key
//           resolves (a plane, a face) can be handed to build in a Resolved object, so it is not resolved twice.
//   build   computes the step: its status, the bodies it creates or changes, the bodies it ends, and data for later
//           steps (a sketch's regions).
//
// What the rebuild does around that, the same for every kind: rollback (steps from HalfCubeDocument.rollbackBefore on
// are not built, state rolledBack), suppression (state suppressed, problem upstream_suppressed for dependants), the
// cache (a few results per step, model/model.hpp CacheLimits; model.sync noCache ignores it), the display accuracy in the key of kinds that build bodies,
// the body states (a step reads every body as the steps before it left it), the mesh of each body that is left at the
// end, and the outcome.
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <map>
#include <memory>
#include <optional>
#include <set>
#include <string>
#include <string_view>
#include <utility>
#include <variant>
#include <vector>

namespace hc::exchange {
struct ShapeFile;
}

namespace hc::features {

// ------------------------------------------------------------------------------------------------ what a step leaves

// A thread a step made or copied, for the steps that copy its face (features/thread_copies.hpp).
struct FaceThread {
    std::string face;  // the name of the face, without the numbers of its pieces when the thread covers all of them
    double radius = 0.0;  // of the face, mm
    double majorDiameter = 0.0, minorDiameter = 0.0, pitch = 0.0;
    bool internal = false;
    double from = 0.0;  // where it starts, along the axis of the surface of the face from the location of the surface
    bool back = false;  // it runs against that axis
    std::optional<double> length;  // absent: over the whole face
    bool modelled = false;         // its groove is in the body: nothing to report, but no other thread lies there
};

// Data a step kind publishes for later steps besides bodies, e.g. a sketch's solved geometry, plane and regions. Each
// kind derives its own type; later kinds read it with StepContext::data<T>().
struct StepData {
    virtual ~StepData() = default;
    // Whether the faces the step names <step>:<role> exist only as a set (naming rule 6): they come in pieces <role>#1, #2 ...
    // whose number changes with the step's values (the flanks of a modelled thread, one or more per turn), so a single
    // reference to one of them, or to the role as one face, would point at another face after a change. Single references to
    // such a role are refused with reference_unsuitable (features/geom_ref.hpp setOnlyReference), never guessed.
    virtual bool setOnlyRole(const std::string& /*role*/) const { return false; }
    std::vector<FaceThread> threads;
};

// What key() resolved and build() can reuse (a sketch's plane). Each kind derives its own type.
struct Resolved {
    virtual ~Resolved() = default;
};

struct StepKey {
    // The cache key: every resolved input of the step, as exact text. Kinds that read earlier steps put in their keys
    // (StepRecord::keyHash, BodyState::stepKeyHash), so a change anywhere before reaches every step after it. Keys of existing
    // kinds must never change for existing documents: the mesh key of a body is a hash of the key, and the app keeps an
    // unchanged mesh, with the names and values of the body, by its key. So whatever a name of the step's bodies is made from (its id, the
    // ids of sketch elements, the bodies it creates) belongs in here even when the geometry does not depend on it.
    std::string text;
    // Inputs that change only what the step reports (its StepStatus), never its bodies or what later steps read: compared for the
    // cache like text, but left out of the mesh key, so the app keeps the meshes (a hole's cosmetic thread: StepStatus.threads).
    std::string reportOnly;
    std::unique_ptr<Resolved> resolved;  // optional, handed to build()
};

// The result of building one step.
struct StepOutcome {
    // state (ok, warning, error), problem, check, and the kind's own fields (frame, projected, inputPlane). featureId,
    // cached and ms are set by the rebuild.
    protocol::StepStatus status;
    // Bodies this step creates or changes, as they are after it: (body id, shape with names). A body that does not exist
    // before the step is created by it and must be listed in a component of the document; one that exists is replaced
    // by the new state. Several bodies are allowed (a split, a pattern, a combine with kept tools).
    std::vector<std::pair<std::string, model::BodyShape>> bodies;
    // Bodies this step consumes or removes (they exist before it and not after it); reported in ModelResult.endedBodies.
    std::vector<std::string> ended;
    // Data for later steps; kept with the cache entry.
    std::shared_ptr<const StepData> data;
    // Some tools were combined together instead of one after the other (features/combine_many.hpp): every part has the name it would have had, but
    // the lists of a body can have another order. See StepContext::inTurn.
    bool together = false;
};
// With state error, bodies and ended must be empty: a failed step leaves every body as it was, so later steps compute on
// the last good state. The rebuild treats anything else as a bug of the kind (EngineError internal).

// ------------------------------------------------------------------------------------------------ what a step can read

// An earlier step of the running rebuild, built or taken from the cache (never one that is suppressed or rolled back).
struct StepRecord {
    const std::string& key;
    const std::string& keyHash;  // hashOfKey(key), what other keys hold of it
    const protocol::StepStatus& status;
    const StepData* data;  // may be null
};

// A body as the steps before the current one left it.
struct BodyState {
    const model::BodyShape& shape;
    const std::string& step;         // the step whose result the body is now (the last one that created or changed it)
    const std::string& stepKeyHash;  // hashOfKey of that step's cache key
};

// Read-only view of the running rebuild at the step being asked. Implemented by the rebuild (model/model.cpp).
class StepContext {
public:
    virtual ~StepContext() = default;

    virtual const protocol::HalfCubeDocument& document() const = 0;
    // The step's place for messages, e.g. "document.timeline[3]".
    virtual const std::string& path() const = 0;
    virtual model::DisplayAccuracy accuracy() const = 0;
    virtual const CancelCheck& cancelled() const = 0;
    // The step combines its tools strictly one after the other. The rebuild asks for it when the order of a body's lists decided a name later
    // (naming::decidedByOrder), so that the names are those this way gives.
    virtual bool inTurn() const { return false; }
    // A step that works through several pieces (tool bodies, copies, holes) says here that it starts the next one, so a step with many of
    // them is not taken for one that hangs. Never called inside a single kernel operation: it would prove nothing there.
    virtual void nextPiece() const {}

    // An earlier step of this rebuild; nothing for a step that is not before this one, suppressed or rolled back.
    virtual std::optional<StepRecord> step(const std::string& id) const = 0;
    // An earlier step that failed (state error) in this rebuild.
    virtual bool failed(const std::string& id) const = 0;

    // A body as the steps before this one left it; nothing when it does not exist at this point (its creating step is
    // later, failed or suppressed, or a step ended it), and nothing for a mesh body (isMeshBody): it has no faces, edges or
    // solid a step could work on. Every kind reads bodies here and answers "nothing" with missingBodyProblem, which names
    // the cause, so no kind has to think of mesh bodies.
    virtual std::optional<BodyState> body(const std::string& id) const = 0;
    // Whether the body exists at this point and is made of triangles (model::BodyShape::mesh).
    virtual bool isMeshBody(const std::string& /*id*/) const { return false; }
    // A mesh file the engine was given with mesh.load; null when it does not have it.
    virtual std::shared_ptr<const mesh::TriangleMesh> loadedMesh(const std::string& /*checksum*/, const std::string& /*format*/) const { return nullptr; }
    // A shape file the engine was given with cad.read or shape.load; null when it does not have it.
    virtual std::shared_ptr<const exchange::ShapeFile> loadedShape(const std::string& /*checksum*/) const { return nullptr; }
    // The step that creates a body, as the document's component lists say (Body.createdBy); checkDocument made sure that
    // every listed body has one. Throws EngineError(internal) for a body no component lists.
    virtual const std::string& creatorOf(const std::string& body) const = 0;
    // The step that ended a body before this one, or nothing.
    virtual std::optional<std::string> endedBy(const std::string& body) const = 0;

    // The published data of an earlier step, when it is of type T.
    template <class T>
    const T* data(const std::string& id) const {
        const auto s = step(id);
        return s ? dynamic_cast<const T*>(s->data) : nullptr;
    }
    // The hash of a body's state, for keys: changes whenever the body changes; "-" when the body does not exist, followed by
    // " ended <step>" when an earlier step ended it; "- mesh" for a mesh body.
    std::string stateKey(const std::string& body) const;
};

// ------------------------------------------------------------------------------------------------ document checks

// The running structural check of a document in timeline order (checkDocument). Messages it throws are complete and name
// the path of the offending part.
class DocumentScan {
public:
    explicit DocumentScan(const protocol::HalfCubeDocument& doc);

    const protocol::HalfCubeDocument& document() const { return doc_; }

    // Throws EngineError(bad_document) with the message.
    [[noreturn]] void bad(const std::string& message) const;
    // An id must be unique in the whole document (steps, bodies, components, sketch elements).
    void claim(const std::string& id, const std::string& where);

    // An earlier step of the timeline of that type ("sketch", "extrude" ...).
    bool earlierStep(const std::string& id, std::string_view type) const;
    // Body.createdBy of a body the component lists name, or nothing.
    const std::string* listedCreator(const std::string& body) const;
    // A body an earlier step created.
    bool created(const std::string& body) const;
    // Records that the current step creates the body; false when an earlier step created it already.
    bool create(const std::string& body);

    // Used by checkDocument: the step that was just checked, the bodies the components list.
    void stepDone(const std::string& id, std::string_view type);
    void listBody(const std::string& body, const std::string& createdBy);
    const std::map<std::string, std::string>& listedBodies() const { return listed_; }

private:
    const protocol::HalfCubeDocument& doc_;
    std::set<std::string> ids_;
    std::map<std::string, std::string> steps_;  // id -> type of the steps checked so far
    std::map<std::string, std::string> listed_; // body id -> createdBy
    std::set<std::string> created_;
};

// ------------------------------------------------------------------------------------------------ the kind interface

class FeatureKind {
public:
    virtual ~FeatureKind() = default;

    // The protocol tag of the step type (the field "type": "sketch", "extrude" ...): steps are dispatched by it.
    virtual const char* type() const = 0;

    // Whether the step's results are bodies with display meshes. The rebuild then adds the display accuracy to its key
    // ("\naccuracy fine" for a level other than normal), so a cached mesh of another accuracy is never returned.
    virtual bool buildsBodies() const { return true; }

    // Structural checks of the step within the document (the rebuild has already claimed its id and checked its
    // component). Bodies the step creates are recorded with scan.create. Throws EngineError(bad_document) through
    // scan.bad, or EngineError(limit_exceeded).
    virtual void check(const protocol::Feature& f, DocumentScan& scan, const std::string& path) const = 0;

    // The earlier steps this step cannot exist without: suppressing one of them suppresses this step. Only what makes
    // the input exist counts: the sketch of a profile, the step that names a face (stepOfName), the step that creates a
    // body the step reads or changes (ctx.creatorOf). Steps that only changed a body earlier do not count; the step then
    // builds on the body without them. Ids that are no earlier step are ignored.
    virtual std::vector<std::string> needs(const protocol::Feature& f, const StepContext& ctx) const = 0;

    virtual StepKey key(const protocol::Feature& f, const StepContext& ctx) const = 0;

    // resolved: what key() handed over (may be null).
    virtual StepOutcome build(const protocol::Feature& f, const StepContext& ctx, const Resolved* resolved) const = 0;
};

// The typed step of a kind: std::get with a clear error instead of std::bad_variant_access.
template <class F>
const F& as(const protocol::Feature& f) {
    if (const F* typed = std::get_if<F>(&f)) return *typed;
    throw EngineError(protocol::err::kInternal, "A step kind was handed a step of another type.");
}

// Fields every step type has.
const std::string& idOf(const protocol::Feature& f);
const std::string& typeOf(const protocol::Feature& f);
const std::string& componentOf(const protocol::Feature& f);
bool suppressedOf(const protocol::Feature& f);

// The step a persistent name belongs to: the text before the first ':' (f12 of f12:side:l7, also of f12:end#2).
std::string stepOfName(const std::string& name);

// ------------------------------------------------------------------------------------------------ registry

class Registry {
public:
    // Throws std::logic_error when the type is registered already.
    void add(const FeatureKind& kind);
    const FeatureKind* find(std::string_view type) const;
    // The kind of a step; EngineError(internal) when no kind is registered for its type.
    const FeatureKind& of(const protocol::Feature& f) const;
    const std::vector<const FeatureKind*>& kinds() const { return kinds_; }

private:
    std::vector<const FeatureKind*> kinds_;
};

// Every kind of src/features/*.cpp, from the generated list.
const Registry& builtinRegistry();

// ------------------------------------------------------------------------------------------------ shared helpers

protocol::Problem makeProblem(const char* code, const std::string& message, std::vector<std::string> refs = {});
// The problem of a step that reads or changes a body that does not exist at this point of the rebuild (ctx.body gives nothing),
// the same for every kind. An earlier step took the body out of the result (a remove step, or a combine that used it up as a
// tool): body_ended, refs the body and the step that ended it; no other body takes its place. Otherwise the step that creates
// the body failed or was not built: upstream_failed naming that step. A mesh body is there, but no step can work on it:
// reference_unsuitable, refs the body. what: the step for messages ("Fillet f7"); uses: how the
// step takes the body, the words before its id ("needs body", "copies body", "stands on a face of body").
protocol::Problem missingBodyProblem(const StepContext& ctx, const std::string& body, const std::string& what, const std::string& uses = "needs body");
// The problem of geometry that reaches beyond the model extent although every value of the document is within it.
protocol::Problem extentProblem(const std::string& what, const std::string& ref, double reach);
// A number for keys and messages, exactly (17 significant digits).
std::string exactNumber(double v);
// A number for a message: as short as it reads, up to 6 significant digits.
std::string shortNumber(double v);
// Ids joined by ", ".
std::string joined(const std::vector<std::string>& ids);
// SHA-256 as 64 hex digits: the hash that stands for a key wherever keys are compared or put into other keys (StepRecord::keyHash, mesh
// keys, the saved steps). Two keys with the same hash would silently give one step the result of another, also after the next program
// start, so a short hash is not enough here. Changing it makes a new key generation: raise kLayout in cache/step_memory.cpp with it.
std::string hashOfKey(const std::string& key);

// A remark on a step that built (protocol StepStatus: state "warning", problem = the remark; the step's bodies, check and data
// stay as they are and later steps use them as usual). The remark is a problem code like any other (a "problems" entry of
// the protocol, its doc says the step still built), e.g. emboss_trimmed. Only a step that built is changed: a failed step
// keeps its error, and a step that already warns keeps its first remark (a step reports one problem). Returns whether the
// remark was taken.
bool addWarning(StepOutcome& out, protocol::Problem warning);

} // namespace hc::features

// Registers a kind (a class derived from FeatureKind with a default constructor) in its own .cpp file, outside every
// namespace and at the start of a line (the build finds it there): HC_REGISTER_FEATURE(extrude, hc::features::ExtrudeKind).
// The generated list calls the function it defines, so the linker keeps the kind although nothing else refers to it.
#define HC_REGISTER_FEATURE(name, Kind)                                       \
    const ::hc::features::FeatureKind& hcRegisteredFeature_##name() {         \
        static const Kind kind;                                               \
        return kind;                                                          \
    }
