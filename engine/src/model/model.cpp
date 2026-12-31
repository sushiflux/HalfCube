#include "model/model.hpp"

#include "cache/step_memory.hpp"
#include "core/crash_note.hpp"
#if defined(HALFCUBE_TEST_COMMANDS)
#include "diagnostics/test_commands.hpp"
#endif

#include "features/imported_bodies.hpp"
#include "features/sketch.hpp"
#include "features/sketch_project.hpp"
#include "features/thread_copies.hpp"
#include "mesh/mesh_body.hpp"
#include "model/mesh_bodies.hpp"
#include "model/payload.hpp"
#include "model/sketch_plane.hpp"
#include "naming/carry.hpp"
#include "naming/resolve.hpp"
#include "sketch/sketch_freedom.hpp"

#include <BRep_Tool.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_BSplineSurface.hxx>
#include <Poly_Triangulation.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopLoc_Location.hxx>
#include <NCollection_IndexedMap.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>

#include <algorithm>
#include <chrono>
#include <cstddef>
#include <cmath>
#include <cstring>
#include <iterator>
#include <map>
#include <numbers>
#include <set>
#include <string_view>
#include <variant>

namespace hc::model {

namespace {

using Clock = std::chrono::steady_clock;
double msSince(Clock::time_point t0) { return std::chrono::duration<double, std::milli>(Clock::now() - t0).count(); }

using features::lostProblem;
using features::solveProblem;

// Reference dimensions as the user reads them: angles in degrees.
double reportedValue(const sketch::Sketch& s, const std::string& id, double value) {
    for (const auto& c : s.constraints) {
        if (c.id != id) continue;
        // Between two rays the angle is shown without a sign, 0 to 180 degrees, whichever way the lines have turned.
        if (c.type == sketch::ConstraintType::LineLineAngle && c.rays) return std::abs(value) * 180.0 / std::numbers::pi;
        if (c.type == sketch::ConstraintType::LineLineAngle || c.type == sketch::ConstraintType::LineAngle) return value * 180.0 / std::numbers::pi;
    }
    return value;
}

} // namespace

sketch::SolveResult solveAt(const sketch::Sketch& s, const std::string& path, const sketch::SolveOptions& options) {
    try {
        return sketch::solve(s, options);
    } catch (const sketch::SketchLimitError& e) {
        throw EngineError(protocol::err::kLimitExceeded, path + ": " + e.what()).withLimit(e.limit());
    } catch (const sketch::SketchError& e) {
        throw EngineError(protocol::err::kBadDocument, path + ": " + e.what());
    }
}

Answer<protocol::SketchSolveResult> solveSketch(const protocol::SketchSolveCommand& command, const CancelCheck& cancelled) {
    const auto t0 = Clock::now();
    throwIfCancelled(cancelled, "Command \"sketch.solve\"");
    // The plane: an origin plane has its fixed frame; for a body face or a construction plane the client sends the frame the
    // last model.sync resolved (the engine keeps nothing between commands). The projected geometry of that model.sync comes
    // with it on every plane: the face's edges and what the sketch's projections give (features/sketch_project.hpp).
    Frame frame;
    const auto* face = std::get_if<protocol::BodyFacePlaneRef>(&command.plane);
    const auto* construction = std::get_if<protocol::ConstructionPlaneRef>(&command.plane);
    const auto* coordinateSystem = std::get_if<protocol::CoordinateSystemPlaneRef>(&command.plane);
    if (face || construction || coordinateSystem) {
        const char* kind = face           ? "a body face (plane.kind bodyFace)"
                           : construction ? "a construction plane (plane.kind construction)"
                                          : "a plane of a coordinate system (plane.kind coordinateSystem)";
        if (!command.frame)
            throw EngineError(protocol::err::kBadMessage, std::string("The field \"frame\" is missing; a sketch on ") + kind +
                                                              " is solved in the frame model.sync resolved for it (StepStatus.frame).");
        // A plane of a coordinate system stores no up direction: the coordinate system fixes its axes.
        if (face || construction) {
            const protocol::Vec3& stored = face ? face->up : construction->up;
            const Vec3d up{stored.x, stored.y, stored.z};
            if (!std::isfinite(up.x) || !std::isfinite(up.y) || !std::isfinite(up.z) || (up.x == 0.0 && up.y == 0.0 && up.z == 0.0))
                throw EngineError(protocol::err::kBadMessage, "The field \"plane.up\" must be a finite direction, not the zero vector.");
        }
        frame = checkedFrame(*command.frame, "frame");
    } else {
        if (command.frame)
            throw EngineError(protocol::err::kBadMessage, "The field \"frame\" belongs to a sketch on a body face; an origin plane has its fixed frame.");
        frame = frameOf(command.plane);
    }
    if (command.projected) checkProjected(*command.projected, "projected");
    const SketchInput read = readSketch(command.sketch, "sketch", command.projected ? &*command.projected : nullptr);
    const sketch::Sketch& input = read.sketch;
    sketch::SolveOptions options;
    options.diagnose = command.diagnose;
    options.cancelled = cancelled;
    if (command.drag) {
        const auto& points = command.drag->points;
        if (points.empty()) throw EngineError(protocol::err::kBadMessage, "The field \"drag.points\" must name at least one point to drag.");
        for (std::size_t i = 0; i < points.size(); ++i) {
            const std::string where = "drag.points[" + std::to_string(i) + "]";
            const sketch::Point* dragged = input.point(points[i].id);
            if (!dragged || dragged->fixed)
                throw EngineError(protocol::err::kBadMessage, "The field \"" + where + ".id\" names \"" + points[i].id + "\", which is no point of the sketch" +
                                                                  (dragged ? " (projected geometry is fixed)." : "."));
            for (std::size_t j = 0; j < i; ++j)
                if (points[j].id == points[i].id)
                    throw EngineError(protocol::err::kBadMessage, "The field \"" + where + ".id\" names \"" + points[i].id + "\" again; a point is dragged to one target only.");
            options.drag.push_back({points[i].id, points[i].x, points[i].y});
        }
    }
    // Explain and proposals name constraints of the sketch as sent. One left out because its projected geometry is
    // missing (lost) is not solved, so there is nothing to explain or check for it.
    const auto sentKind = [&](const std::string& id) -> const protocol::SketchConstraint* {
        for (const auto& k : command.sketch.constraints)
            if (std::visit([](const auto& x) -> const std::string& { return x.id; }, k) == id) return &k;
        return nullptr;
    };
    const auto isLost = [&](const std::string& id) {
        return std::find(read.lostConstraints.begin(), read.lostConstraints.end(), id) != read.lostConstraints.end();
    };
    if (command.explain) {
        if (!sentKind(*command.explain))
            throw EngineError(protocol::err::kBadMessage, "The field \"explain\" names \"" + *command.explain + "\", which is no constraint or dimension of the sketch.");
        if (!isLost(*command.explain)) options.explain = *command.explain;
    }
    if (command.proposals) {
        if (command.drag)
            throw EngineError(protocol::err::kBadMessage, "The fields \"proposals\" and \"drag\" exclude each other; proposals are checked on a sketch that is not dragged.");
        const auto& ids = *command.proposals;
        for (std::size_t i = 0; i < ids.size(); ++i) {
            const std::string where = "proposals[" + std::to_string(i) + "]";
            const protocol::SketchConstraint* k = sentKind(ids[i]);
            if (!k) throw EngineError(protocol::err::kBadMessage, "The field \"" + where + "\" names \"" + ids[i] + "\", which is no constraint of the sketch.");
            if (!std::holds_alternative<protocol::GeometricConstraint>(*k))
                throw EngineError(protocol::err::kBadMessage, "The field \"" + where + "\" names the dimension \"" + ids[i] + "\"; only constraints without a value are proposals.");
            if (std::find(ids.begin(), ids.begin() + static_cast<std::ptrdiff_t>(i), ids[i]) != ids.begin() + static_cast<std::ptrdiff_t>(i))
                throw EngineError(protocol::err::kBadMessage, "The field \"" + where + "\" names \"" + ids[i] + "\" a second time; each proposal is named once.");
            if (!isLost(ids[i])) options.proposals.push_back(ids[i]);
        }
    }
    const sketch::SolveResult r = solveAt(input, "sketch", options);

    Answer<protocol::SketchSolveResult> out;
    protocol::SketchSolveResult& m = out.message;
    m.status = sketch::nameOf(r.status);
    m.dof = r.dof;
    // Projected geometry is fixed: it comes back from model.sync, not from here.
    for (const auto& p : r.geometry.points) {
        if (p.fixed) continue;
        protocol::SolvedPoint sp;
        sp.id = p.id;
        sp.x = p.x;
        sp.y = p.y;
        m.points.push_back(sp);
    }
    for (const auto& c : r.geometry.circles) {
        if (c.fixed) continue;
        protocol::SolvedCircle sc;
        sc.id = c.id;
        sc.radius = c.radius;
        m.circles.push_back(sc);
    }
    if (command.diagnose && r.diagnosed) {
        for (const auto& [id, state] : sketch::entityStates(r.geometry, r))
            if (!sketch::isReserved(id)) m.entities[id] = sketch::nameOf(state);
        for (const auto& c : r.geometry.constraints) m.constraints[c.id] = "ok";
        for (const auto& id : read.lostConstraints) m.constraints[id] = "lost";
        for (const auto& id : r.partiallyRedundant) m.constraints[id] = "partiallyRedundant";
        for (const auto& id : r.redundant) m.constraints[id] = "redundant";
        for (const auto& id : r.conflicting) m.constraints[id] = "conflicting";
    }
    // What is still free, in facts (the palette lists them); not while dragging, where only the geometry is wanted.
    if (command.diagnose && !command.drag && r.status == sketch::SolveStatus::Solved) {
        // The freedom analysis decomposes the whole sketch once more; a cancel that came during the solve stops before it.
        throwIfCancelled(cancelled, "Command \"sketch.solve\"");
        for (const sketch::FreedomFact& f : sketch::analyseFreedom(r.geometry).facts) {
            protocol::FreedomFact pf;
            pf.kind = f.kind;
            pf.shape = f.shape;
            if (f.kind == "position") pf.moves = f.moves;
            pf.elements = f.elements;
            m.freedom.push_back(std::move(pf));
        }
    }
    m.conflicting = r.conflicting;
    m.redundant = r.redundant;
    m.partiallyRedundant = r.partiallyRedundant;
    if (r.explained) m.explained = *r.explained;
    // Present whenever the request had proposals (empty: every one was kept); a lost proposal is neither kept nor dropped.
    if (command.proposals) m.dropped = r.dropped;
    if (r.proposalsCut) m.proposalsCut = true;
    for (const auto& [id, value] : r.reference) m.reference[id] = reportedValue(r.geometry, id, value);
    m.frame = toProtocol(frame);
    m.problem = solveProblem(r);
    if (!m.problem) m.problem = lostProblem(read, "The sketch");
    if (r.drag) {
        protocol::SketchDragResult dr;
        for (const auto& p : r.drag->points) {
            protocol::DragPointResult pr;
            pr.id = p.point;
            pr.error = p.error;
            pr.moved = p.moved;
            dr.points.push_back(std::move(pr));
        }
        dr.steps = r.drag->steps;
        dr.complete = r.drag->complete;
        m.drag = std::move(dr);
    }

    if (command.profiles && r.status == sketch::SolveStatus::Solved) {
        throwIfCancelled(cancelled, "Command \"sketch.solve\"");
        const auto tp = Clock::now();
        // Projected ellipses and splines bound regions like projected arcs (none: the regions are exactly as before).
        const std::optional<sketch::Sketch> withCurves = features::withProjectedCurves(r.geometry, command.projected ? &*command.projected : nullptr);
        const ProfileResult profiles = findRegions(withCurves ? *withCurves : r.geometry, read.arcs, cancelled);
        // A region is determined when every curve of its loops is. Without the element states nothing is known.
        std::map<std::string, std::string> states;
        const bool known = command.diagnose && r.diagnosed;
        if (known)
            for (const auto& [id, state] : sketch::entityStates(r.geometry, r)) states[id] = sketch::nameOf(state);
        const auto full = [&](const Loop& loop) {
            return std::all_of(loop.curves.begin(), loop.curves.end(), [&](const LoopCurve& c) {
                // Projected geometry is fixed: it has no state and counts as determined.
                if (isProjectedId(c.curve)) return true;
                // An outline of a text ("t3.0") has the state of its text ("t3").
                const auto it = states.find(elementOf(c.curve));
                return it != states.end() && it->second == "full";
            });
        };
        PayloadWriter w;
        for (const RegionInfo& region : profiles.regions) {
            const RegionTriangles tri = triangulateRegion(region, cancelled);
            protocol::Region pr;
            pr.key = region.key;
            pr.outer = region.outerIds();
            pr.holes = region.holeIds();
            pr.area = region.area;
            pr.determined = known && full(region.outer) && std::all_of(region.holes.begin(), region.holes.end(), full);
            pr.fill.positions = w.add(tri.uv);
            pr.fill.indices = w.add(tri.indices);
            pr.fill.triangleCount = static_cast<std::int64_t>(tri.indices.size() / 3);
            for (const auto& loop : tri.loops) pr.loops.push_back(w.add(loop));
            m.profiles.push_back(std::move(pr));
        }
        out.payload = std::move(w.bytes());
        m.profilesMs = msSince(tp);
    }
    m.timeMs = msSince(t0);
    return out;
}

namespace {

// A body during the rebuild: the cache entry that holds its current state, and every step that made it.
struct LiveBody {
    CachedBody* entry = nullptr;
    const CachedStep* step = nullptr;
    std::string stepId;              // the step whose result the body is now
    std::vector<std::string> chain;  // every step that created or changed it, in order
};

// The running rebuild, as the step kinds see it (features::StepContext), and the body states it keeps.
class Rebuild final : public features::StepContext {
public:
    Rebuild(const protocol::HalfCubeDocument& doc, DisplayAccuracy accuracy, const mesh::MeshStore& meshes, const exchange::ShapeStore& shapes,
            const CancelCheck& cancelled, const ProgressSink& progress = {}, std::size_t stepCount = 0)
        : doc_(doc), accuracy_(accuracy), meshes_(meshes), shapes_(shapes), cancelled_(cancelled), progress_(progress), stepCount_(stepCount) {
        // body id -> creating step (checkDocument made sure every listed body has one)
        for (const auto& c : doc.components)
            for (const auto& b : c.bodies) creator_[b.id] = b.createdBy;
    }

    const protocol::HalfCubeDocument& document() const override { return doc_; }
    const std::string& path() const override { return path_; }
    DisplayAccuracy accuracy() const override { return accuracy_; }
    const CancelCheck& cancelled() const override { return cancelled_; }
    bool inTurn() const override { return inTurn_; }
    void nextPiece() const override { reportProgress(progress_, "steps", index_, stepCount_); }

    std::optional<features::StepRecord> step(const std::string& id) const override {
        const auto it = done_.find(id);
        if (it == done_.end()) return std::nullopt;
        readFrom(*it->second);
        return features::StepRecord{it->second->key, it->second->keyHash, it->second->status, it->second->data.get()};
    }
    bool failed(const std::string& id) const override { return failed_.count(id) > 0; }
    std::optional<features::BodyState> body(const std::string& id) const override {
        const auto it = bodies_.find(id);
        if (it == bodies_.end() || it->second.entry->shape.mesh) return std::nullopt;
        if (const auto c = creator_.find(id); c != creator_.end() && features::importedBodyLocked(doc_, c->second)) return std::nullopt;
        readFrom(*it->second.step);
        return features::BodyState{it->second.entry->shape, it->second.stepId, it->second.step->keyHash};
    }
    bool isMeshBody(const std::string& id) const override {
        const auto it = bodies_.find(id);
        return it != bodies_.end() && it->second.entry->shape.mesh;
    }
    std::shared_ptr<const mesh::TriangleMesh> loadedMesh(const std::string& checksum, const std::string& format) const override {
        return meshes_.find(checksum, format);
    }
    std::shared_ptr<const exchange::ShapeFile> loadedShape(const std::string& checksum) const override { return shapes_.find(checksum); }
    const std::string& creatorOf(const std::string& body) const override {
        const auto it = creator_.find(body);
        if (it == creator_.end()) throw EngineError(protocol::err::kInternal, "No component lists the body " + body + ".");
        return it->second;
    }
    std::optional<std::string> endedBy(const std::string& body) const override {
        const auto it = endedBy_.find(body);
        if (it == endedBy_.end()) return std::nullopt;
        return it->second;
    }

    void at(std::size_t index) {
        path_ = "document.timeline[" + std::to_string(index) + "]";
        index_ = index;
        together_.clear();
        inputs_.clear();
        inTurn_ = false;
    }
    void buildInTurn(bool inTurn) { inTurn_ = inTurn; }
    // CachedStep::together of everything the step at() read so far.
    const std::set<std::string>& togetherBefore() const { return together_; }
    // CachedStep::serial of every cache entry the step at() read so far, sorted.
    std::vector<std::uint64_t> inputs() const { return {inputs_.begin(), inputs_.end()}; }

    // Takes over what a step (built now or taken from the cache) left: its record for later steps, and unless it failed,
    // the bodies it created or changed and the ones it ended.
    void settle(const std::string& id, CachedStep& step) {
        done_[id] = &step;
        if (step.status.state == "error") {
            failed_.insert(id);
            return;
        }
        for (CachedBody& b : step.bodies) {
            auto [it, isNew] = bodies_.try_emplace(b.id);
            if (isNew) order_.push_back(b.id);
            it->second.entry = &b;
            it->second.step = &step;
            it->second.stepId = id;
            it->second.chain.push_back(id);
        }
        for (const std::string& body : step.ended) {
            bodies_.erase(body);
            endedBy_[body] = id;
            protocol::EndedBody e;
            e.body = body;
            e.step = id;
            ended_.push_back(std::move(e));
        }
    }

    // An outcome must keep the rules of features::StepOutcome: nothing changes when the step failed, a body it creates
    // is listed as created by it, a body it ends exists. Anything else is a bug of the kind.
    void checkOutcome(const std::string& id, const features::StepOutcome& o) const {
        const auto broken = [&](const std::string& what) { throw EngineError(protocol::err::kInternal, "Step " + id + ": " + what); };
        if (o.status.state == "error" && (!o.bodies.empty() || !o.ended.empty())) broken("it failed but reports bodies it created, changed or ended.");
        for (const auto& [body, shape] : o.bodies) {
            if (bodies_.count(body)) continue;
            if (endedBy_.count(body)) broken("it reports the body " + body + ", which step " + endedBy_.at(body) + " ended before.");
            if (creatorOf(body) != id) broken("it creates the body " + body + ", which the document lists as created by " + creatorOf(body) + ".");
        }
        for (const std::string& body : o.ended)
            if (!bodies_.count(body)) broken("it ends the body " + body + ", which does not exist at this point of the timeline.");
    }

    const std::vector<std::string>& order() const { return order_; }
    LiveBody* live(const std::string& body) {
        const auto it = bodies_.find(body);
        return it == bodies_.end() ? nullptr : &it->second;
    }
    const std::vector<protocol::EndedBody>& ended() const { return ended_; }

private:
    void readFrom(const CachedStep& step) const {
        together_.insert(step.together.begin(), step.together.end());
        if (step.serial != 0) inputs_.insert(step.serial);
    }

    const protocol::HalfCubeDocument& doc_;
    DisplayAccuracy accuracy_;
    const mesh::MeshStore& meshes_;
    const exchange::ShapeStore& shapes_;
    const CancelCheck& cancelled_;
    const ProgressSink progress_;
    const std::size_t stepCount_;  // how many steps the progress counts up to
    std::size_t index_ = 0;        // the step at()
    std::string path_;
    std::map<std::string, std::string> creator_;
    std::map<std::string, const CachedStep*> done_;  // steps built or taken from the cache in this rebuild
    std::set<std::string> failed_;
    std::map<std::string, LiveBody> bodies_;
    std::vector<std::string> order_;  // bodies in the order the rebuild created them
    std::map<std::string, std::string> endedBy_;
    std::vector<protocol::EndedBody> ended_;
    mutable std::set<std::string> together_;
    mutable std::set<std::uint64_t> inputs_;
    bool inTurn_ = false;
};

// Added to the key of a step that combines its tools one after the other because the names of a later step need it.
constexpr const char* kInTurnKey = "\none tool after the other";

// The mesh key of a body: the hash of the key of the step whose result it is. A step that leaves several bodies adds the
// body id, so every body has its own key; a step with one body has the hash of its key alone.
std::string meshKeyOf(const CachedStep& step, const std::string& body) {
    return step.bodies.size() == 1 ? step.keyHash : features::hashOfKey(step.keyHash + "\nbody\n" + body);
}

// The meshes the application says it holds: mesh key -> revision of the answer they came with. A key that comes twice is left out: which
// of the two the application would show is not known.
std::map<std::string, std::int64_t> heldMeshes(const protocol::ModelSyncCommand& command) {
    std::map<std::string, std::int64_t> out;
    if (!command.heldMeshes) return out;
    std::set<std::string> twice;
    for (const protocol::HeldMesh& h : *command.heldMeshes)
        if (!out.emplace(h.meshKey, h.revision).second) twice.insert(h.meshKey);
    for (const std::string& key : twice) out.erase(key);
    return out;
}

// Whether the application holds the very mesh and description this sync would send under the key. The key stands for the geometry, the names
// and the accuracy, not for the triangles: meshing the same shape again can cut it differently, because faces it shares with other states of
// the body keep the triangles they have. So every answer from the one the application names up to now must have given this very mesh (`since`).
// Revisions only grow, also across a restart of the engine, so what a new engine gives is younger than everything the application holds.
bool holds(const protocol::ModelSyncCommand& command, const std::map<std::string, std::int64_t>& held, const std::string& meshKey, std::int64_t since) {
    const auto it = held.find(meshKey);
    return it != held.end() && it->second >= since && it->second < command.revision;
}

// A body the application holds with everything the answers said about it (model.sync.omitHeldBodies): what tells which one it is, and the
// counts of its mesh.
protocol::BodyResult heldBody(const protocol::BodyResult& whole) {
    protocol::BodyResult out;
    out.bodyId = whole.bodyId;
    out.featureId = whole.featureId;
    out.meshKey = whole.meshKey;
    out.mesh = whole.mesh;
    out.held = true;
    return out;
}

} // namespace

Answer<protocol::ModelResult> Model::sync(const protocol::ModelSyncCommand& command, const CancelCheck& cancelled, const ProgressSink& progress) {
    const auto t0 = Clock::now();
    const protocol::HalfCubeDocument& doc = command.document;
    checkDocument(doc, registry_);
    const std::set<std::string> previewed = command.previewFeatures ? std::set<std::string>(command.previewFeatures->begin(), command.previewFeatures->end())
                                                                    : std::set<std::string>{};
    const DisplayAccuracy accuracy = displayAccuracyOf(command.displayAccuracy);
    const bool useCache = !command.noCache.value_or(false);
    revision_ = command.revision;
    accuracy_ = accuracy;
    bodyStep_.clear();

    Answer<protocol::ModelResult> out;
    protocol::ModelResult& m = out.message;
    m.revision = command.revision;
    m.purpose = command.purpose;
    double meshMs = 0.0, encodeMs = 0.0;
    std::set<std::string> present;

    // Steps that ended the engine in this program run: not built, each fails with step_crashed. Their statuses
    // live here, not in the cache, so the step is built again as soon as the application leaves it out.
    const std::set<std::string> crashed = command.crashedSteps ? std::set<std::string>(command.crashedSteps->begin(), command.crashedSteps->end())
                                                               : std::set<std::string>{};
    std::map<std::string, CachedStep> crashedSteps;
    std::set<std::string> inTurn;     // steps found in this sync that have to combine their tools one after the other
    // Set when the timeline is walked again. Then no step comes from the cache, also none the first walk built: results of the first walk,
    // handed on a second time, can give a display mesh that differs from the one a single walk gives (an edge without its line).
    bool again = false;
    // The steps the walk goes through: those from the rollback marker on are only listed.
    std::size_t stepCount = doc.timeline.size();
    if (doc.rollbackBefore)
        for (std::size_t i = 0; i < doc.timeline.size(); ++i)
            if (features::idOf(doc.timeline[i]) == *doc.rollbackBefore) stepCount = i;

    // The whole timeline, or false as soon as `inTurn` has grown: then it starts again from the beginning.
    const auto walk = [&](Rebuild& rebuild) {
        // Entries this walk settles are held (CachedStep::walk) until the next walk starts: the rebuild and the bodies point into them.
        ++walks_;
        m.steps.clear();
        present.clear();
        crashedSteps.clear();
        // Steps that are not built because they are switched off: step id -> the switched-off step (suppressed: true) it
        // comes from, which is itself for that one.
        std::map<std::string, std::string> suppressedBy;
        bool behindMarker = false;
        for (std::size_t i = 0; i < doc.timeline.size(); ++i) {
            throwIfCancelled(cancelled, "The rebuild of revision " + std::to_string(command.revision));
            const protocol::Feature& feature = doc.timeline[i];
            const features::FeatureKind& kind = registry_.of(feature);
            const std::string& id = features::idOf(feature);
            present.insert(id);
            rebuild.at(i);
            const std::size_t byOrder = naming::decidedByOrder();
            const auto ts = Clock::now();

            // Not built: behind the rollback marker, switched off, or in need of a step that is switched off. Such a step
            // keeps its cache entry, so it comes back from the cache when it counts again with the same key.
            protocol::StepStatus skipped;
            skipped.featureId = id;
            skipped.cached = false;
            if (doc.rollbackBefore && *doc.rollbackBefore == id) behindMarker = true;
            if (behindMarker) {
                skipped.state = "rolledBack";
            } else if (features::suppressedOf(feature)) {
                skipped.state = "suppressed";
                suppressedBy[id] = id;
            } else {
                for (const std::string& need : kind.needs(feature, rebuild)) {
                    const auto by = suppressedBy.find(need);
                    if (by == suppressedBy.end()) continue;
                    const std::string root = by->second;
                    skipped.state = "suppressed";
                    skipped.problem = features::makeProblem(
                        protocol::problem::kUpstreamSuppressed,
                        "Step " + id + " is not built: it needs step " + need +
                            (root == need ? ", which is suppressed." : ", which is not built because it needs the suppressed step " + root + "."),
                        {root});
                    suppressedBy[id] = root;
                    break;
                }
            }
            if (!skipped.state.empty()) {
                skipped.ms = msSince(ts);
                m.steps.push_back(std::move(skipped));
                continue;
            }

            if (crashed.count(id)) {
                CachedStep& step = crashedSteps[id];
                step.status.featureId = id;
                step.status.cached = false;
                step.status.state = "error";
                step.status.problem = features::makeProblem(
                    protocol::problem::kStepCrashed,
                    "Step " + id + " is not built: building it ended the engine before. Change or suppress it to build it again.", {id});
                step.status.ms = msSince(ts);
                m.steps.push_back(step.status);
                rebuild.settle(id, step);
                continue;
            }

            features::StepKey key = kind.key(feature, rebuild);
            // The display accuracy is part of the key of a step with bodies: a cached mesh of another quality must never be
            // returned. Normal adds nothing, so the keys of existing documents stay as they were.
            if (kind.buildsBodies() && accuracy != DisplayAccuracy::Normal) key.text += std::string("\naccuracy ") + nameOf(accuracy);
            // A step that had to combine its tools one after the other does so again while nothing it is made from changes: a cached
            // result of it under the same inputs was built that way.
            const std::string inTurnKey = key.text + kInTurnKey;
            if (inTurn_ == InTurn::WhereNeeded && (inTurn.count(id) > 0 || hasKey(id, inTurnKey))) {
                key.text = inTurnKey;
                rebuild.buildInTurn(true);
            } else if (inTurn_ == InTurn::Always) {
                rebuild.buildInTurn(true);
            }
            // Any result the cache still holds under this key is the result of these inputs: the key holds the keys of everything the
            // step read, so an input that changed since leads to another key. The entries the step read for it are remembered with the
            // result (CachedStep::inputs), so the result goes when one of them goes.
            std::vector<std::uint64_t> inputs = rebuild.inputs();
            if (CachedStep* hit = useCache && !again ? cached(id, key.text, key.reportOnly, inputs) : nullptr) {
                hit->status.cached = true;
                hit->status.ms = msSince(ts);
                m.steps.push_back(hit->status);
                rebuild.settle(id, *hit);
                continue;
            }
            if (CachedStep* hit = useCache && !again ? takeSaved(id, key.text, key.reportOnly, inputs) : nullptr) {
                hit->status.ms = msSince(ts);
                m.steps.push_back(hit->status);
                rebuild.settle(id, *hit);
                continue;
            }

            rebuild.nextPiece();
            features::StepOutcome built = [&] {
                // The note the crash handler writes when building this step ends the engine (core/crash_note.hpp).
                const crash_note::Scope note(id, "building it");
#if defined(HALFCUBE_TEST_COMMANDS)
                testing::crashInStepIfAsked(id);
                testing::endInStepIfAsked(id);
                testing::delayStepIfAsked(id);
#endif
                return kind.build(feature, rebuild, key.resolved.get());
            }();
            // A cancel that came while the step was built ends the rebuild here, whatever the kind made of it: a kernel call
            // stopped by it may look like an ordinary failure (a boolean with errors), and such an outcome must never become the
            // cache entry of the step. The cancel request stays set until the command ends, so this check sees every cancel
            // that came during build. Steps before this one keep their entries: they were finished before the cancel.
            throwIfCancelled(cancelled, "The rebuild of revision " + std::to_string(command.revision));
            rebuild.checkOutcome(id, built);
            std::set<std::string> together = rebuild.togetherBefore();
            if (built.together) together.insert(id);
            if (inTurn_ == InTurn::WhereNeeded && naming::decidedByOrder() != byOrder) {
                // Names were decided by an order the steps in `together` can have changed. Those are built again, each of them once.
                const std::size_t known = inTurn.size();
                inTurn.insert(together.begin(), together.end());
                if (inTurn.size() > known) return false;
            }
            CachedStep step;
            step.key = std::move(key.text);
            step.keyHash = features::hashOfKey(step.key);
            step.reportKey = std::move(key.reportOnly);
            step.status = std::move(built.status);
            step.status.featureId = id;
            step.status.cached = false;
            step.data = std::move(built.data);
            for (auto& [body, shape] : built.bodies) step.bodies.push_back(CachedBody{body, std::move(shape), std::nullopt, 0});
            step.ended = std::move(built.ended);
            step.together = std::move(together);
            step.inputs = std::move(inputs);
            step.status.ms = msSince(ts);
            m.steps.push_back(step.status);
            CachedStep& stored = store(id, std::move(step));
            rebuild.settle(id, stored);
        }
        return true;
    };
    std::optional<Rebuild> walked;
    for (;;) {
        walked.emplace(doc, accuracy, meshes_, shapes_, cancelled, progress, stepCount);
        if (walk(*walked)) break;
        again = true;
    }
    Rebuild& rebuild = *walked;
    saved_.reset();

    // Steps that left the document (a cancelled preview, an undone step) are dropped with all their results.
    const bool left = std::erase_if(steps_, [&](const auto& e) { return e.second.empty() || !present.count(e.first); }) > 0;
    evict(left);

    // Only in the answer, never in the cache: it depends on what comes after the step.
    std::vector<std::string> alive;
    for (const std::string& bodyId : rebuild.order())
        if (rebuild.live(bodyId)) alive.push_back(bodyId);
    try {
        if (auto moved = features::thread::threadsMoved(alive, rebuild); !moved.empty())
            for (protocol::StepStatus& s : m.steps)
                if (const auto it = moved.find(s.featureId); it != moved.end()) s.threadsNow = std::move(it->second);
    } catch (const Standard_Failure&) {
        // The kernel could not read a face: the steps have said where they made their threads.
    }

    // Each body once, in the order the rebuild created it, as its last good state. Only that state is meshed; the mesh is
    // kept with the step, so an unchanged body comes back without meshing again.
    PayloadWriter w;
    double placeMs = 0.0;
    const std::map<std::string, std::int64_t> held = heldMeshes(command);
    const bool omitHeld = command.omitHeldBodies.value_or(false);
    std::set<std::string> named;  // the mesh keys of this answer and those the application holds: only they can be asked about again
    for (const auto& [meshKey, revision] : held) named.insert(meshKey);
    std::size_t bodyCount = 0;
    std::vector<BodyToMesh> toMesh;
    std::vector<CachedBody*> meshedFor;
    for (const std::string& bodyId : rebuild.order()) {
        LiveBody* live = rebuild.live(bodyId);
        if (!live) continue;  // a later step ended it
        ++bodyCount;
        if (live->entry->mesh) continue;
        toMesh.push_back(BodyToMesh{&live->entry->shape, bodyId, live->stepId, meshKeyOf(*live->step, bodyId)});
        meshedFor.push_back(live->entry);
    }
    // Stoppable inside the mesher; a stopped mesh leaves the shape as it was and the body without a mesh, so the next sync meshes this body
    // from scratch exactly as an uncancelled one would. The bodies that were done keep theirs.
    const MeshTimes meshed = meshBodies(
        toMesh, accuracy, cancelled,
        [&](std::size_t i, MeshedBody mesh) {
            meshedFor[i]->mesh = std::move(mesh);
            meshedFor[i]->made = ++made_;
        },
        [&](std::size_t done) { reportProgress(progress, "bodies", bodyCount - toMesh.size() + done, bodyCount); });
    meshMs += meshed.meshMs;
    encodeMs += meshed.encodeMs;
    for (const std::string& bodyId : rebuild.order()) {
        LiveBody* live = rebuild.live(bodyId);
        if (!live) continue;
        CachedBody& b = *live->entry;
        const auto tp = Clock::now();
        bodyStep_[bodyId] = live->step;
        const std::string& meshKey = b.mesh->info.meshKey;
        Answered& given = answered_[meshKey];
        if (given.made != b.made) given = Answered{b.made, command.revision};
        named.insert(meshKey);
        const bool isHeld = holds(command, held, meshKey, given.since);
        protocol::BodyResult body = isHeld && omitHeld ? heldBody(b.mesh->info) : b.mesh->info;
        body.preview = std::any_of(live->chain.begin(), live->chain.end(), [&](const std::string& id) { return previewed.count(id) > 0; });
        const auto buffers = {&body.mesh.positions, &body.mesh.normals, &body.mesh.indices, &body.mesh.triangleFace, &body.mesh.edgePoints};
        if (isHeld) {
            body.mesh.held = true;
            for (protocol::BufferRef* ref : buffers) *ref = protocol::BufferRef{};
        } else {
            const std::int64_t shift = w.addBlock(b.mesh->block);
            for (protocol::BufferRef* ref : buffers) ref->offset += shift;
        }
        m.bodies.push_back(std::move(body));
        placeMs += msSince(tp);
    }
    std::erase_if(answered_, [&](const auto& entry) { return named.count(entry.first) == 0; });
    if (!rebuild.ended().empty()) m.endedBodies = rebuild.ended();
    out.payload = std::move(w.bytes());
    encodeMs += placeMs;

    bool warning = false, error = false;
    for (const auto& s : m.steps) {
        warning = warning || s.state == "warning";
        error = error || s.state == "error";
    }
    m.outcome = error ? "error" : warning ? "warning" : "ok";
    m.timings.totalMs = msSince(t0);
    m.timings.meshMs = meshMs;
    m.timings.encodeMs = encodeMs;
    m.timings.rebuildMs = std::max(0.0, m.timings.totalMs - meshMs - encodeMs);
    return out;
}

const CachedBody* Model::builtBody(const std::string& bodyId) const {
    const auto owner = bodyStep_.find(bodyId);
    if (owner == bodyStep_.end()) return nullptr;
    for (const CachedBody& b : owner->second->bodies)
        if (b.id == bodyId && b.mesh) return &b;
    return nullptr;
}

bool Model::probe(const protocol::HalfCubeDocument& doc, DisplayAccuracy accuracy, const std::string& stepId, const CancelCheck& cancelled, const ProbeAt& at) {
    checkDocument(doc, registry_);
    Rebuild rebuild(doc, accuracy, meshes_, shapes_, cancelled);
    // The same rules of what is not built as in sync: behind the marker, switched off, or in need of a step that is switched off.
    std::set<std::string> off;
    bool behindMarker = false;
    for (std::size_t i = 0; i < doc.timeline.size(); ++i) {
        throwIfCancelled(cancelled, "The search for the largest value");
        const protocol::Feature& feature = doc.timeline[i];
        const features::FeatureKind& kind = registry_.of(feature);
        const std::string& id = features::idOf(feature);
        rebuild.at(i);
        if (doc.rollbackBefore && *doc.rollbackBefore == id) behindMarker = true;
        bool skipped = behindMarker || features::suppressedOf(feature);
        if (!skipped)
            for (const std::string& need : kind.needs(feature, rebuild))
                if (off.count(need)) skipped = true;
        if (id == stepId) {
            if (skipped)
                throw EngineError(protocol::err::kBadMessage, "Step " + id + " is not built (it is behind the rollback marker, suppressed or needs a suppressed step), so it has no largest value.");
            at(feature, i, kind, rebuild);
            return true;
        }
        if (skipped) {
            off.insert(id);
            continue;
        }
        features::StepKey key = kind.key(feature, rebuild);
        if (kind.buildsBodies() && accuracy != DisplayAccuracy::Normal) key.text += std::string("\naccuracy ") + nameOf(accuracy);
        // Looked up without use(): the order and the bookkeeping of the cache stay those of the last sync.
        CachedStep* entry = nullptr;
        if (const auto found = steps_.find(id); found != steps_.end())
            for (CachedStep& e : found->second)
                if ((e.key == key.text || e.key == key.text + kInTurnKey) && e.reportKey == key.reportOnly) {
                    entry = &e;
                    break;
                }
        if (!entry) return false;
        rebuild.settle(id, *entry);
    }
    throw EngineError(protocol::err::kBadMessage, "The document has no step \"" + stepId + "\" in its timeline.");
}

// ------------------------------------------------------------------------------------------------ the step cache

std::size_t estimatedBytes(const CachedStep& step) {
    // Rough sizes of what OCCT and our lists hold per part (read from the class layouts, rounded up): a face with its surface and
    // wire, an edge with its curve and the curves on its faces, a vertex, a pole of spline geometry, a node of a triangulation (point,
    // surface point, normal), a triangle, a name with its list entry.
    constexpr std::size_t kEntry = 1024, kData = 16 * 1024, kFace = 640, kEdge = 384, kVertex = 128, kPole = 32, kNode = 52, kTriangle = 12, kName = 96;
    std::size_t n = kEntry + step.key.size() + step.keyHash.size() + step.reportKey.size();
    if (step.data) n += kData;
    for (const CachedBody& b : step.bodies) {
        const BodyShape& s = b.shape;
        std::size_t names = 0;
        for (const auto* list : {&s.faces, &s.edges, &s.vertices})
            for (const Named& p : *list) {
                names += kName + p.name.size();
                for (const std::string& a : p.absorbed) names += 32 + a.size();
            }
        for (const OpHistory::Entry& e : s.history.entries) {
            names += 64 + e.input.size();
            for (const std::string& o : e.outputs) names += 32 + o.size();
        }
        n += names;
        // The display mesh: its buffers exactly, its lists of faces and edges about as big as the names.
        if (b.mesh) n += b.mesh->block.size() + names;
        if (s.shape.IsNull()) continue;  // a mesh body: its triangles belong to the mesh store, not to the entry
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> faces, edges, vertices;
        TopExp::MapShapes(s.shape, TopAbs_FACE, faces);
        TopExp::MapShapes(s.shape, TopAbs_EDGE, edges);
        TopExp::MapShapes(s.shape, TopAbs_VERTEX, vertices);
        for (int i = 1; i <= faces.Extent(); ++i) {
            const TopoDS_Face& face = TopoDS::Face(faces(i));
            n += kFace;
            TopLoc_Location loc;
            if (const Handle(Poly_Triangulation) t = BRep_Tool::Triangulation(face, loc); !t.IsNull())
                n += static_cast<std::size_t>(t->NbNodes()) * kNode + static_cast<std::size_t>(t->NbTriangles()) * kTriangle;
            if (const Handle(Geom_BSplineSurface) bs = Handle(Geom_BSplineSurface)::DownCast(BRep_Tool::Surface(face)); !bs.IsNull())
                n += static_cast<std::size_t>(bs->NbUPoles()) * static_cast<std::size_t>(bs->NbVPoles()) * kPole;
        }
        for (int i = 1; i <= edges.Extent(); ++i) {
            n += kEdge;
            double first = 0.0, last = 0.0;
            if (const Handle(Geom_BSplineCurve) bc = Handle(Geom_BSplineCurve)::DownCast(BRep_Tool::Curve(TopoDS::Edge(edges(i)), first, last)); !bc.IsNull())
                n += static_cast<std::size_t>(bc->NbPoles()) * kPole;
        }
        n += static_cast<std::size_t>(vertices.Extent()) * kVertex;
    }
    return n;
}

namespace {
// An entry the running (or last) walk settled: the rebuild, the bodies of the answer and bodyStep_ point into it.
bool held(const CachedStep& e, std::uint64_t walk) { return walk != 0 && e.walk == walk; }
} // namespace

CachedStep* Model::cached(const std::string& id, const std::string& key, const std::string& reportKey, std::vector<std::uint64_t> inputs) {
    const auto found = steps_.find(id);
    if (found == steps_.end()) return nullptr;
    std::list<CachedStep>& entries = found->second;
    for (auto it = entries.begin(); it != entries.end(); ++it)
        if (it->key == key && it->reportKey == reportKey) {
            // A key that leaves an input out on purpose (a sketch on a face reads the body, but only the face's frame and edges count)
            // is taken with another entry of that input than it was built from; it now lives as long as the entries it was taken with.
            it->inputs = std::move(inputs);
            use(entries, it);
            return &*it;
        }
    return nullptr;
}

// What loadSteps brought: the results, found by their step.
struct Model::SavedSteps {
    std::vector<cache::SavedStep> steps;
    std::map<std::string, std::size_t> at;

    cache::SavedStep* find(const std::string& id) {
        const auto it = at.find(id);
        return it == at.end() ? nullptr : &steps[it->second];
    }
};

bool Model::hasKey(const std::string& id, const std::string& key) const {
    const auto found = steps_.find(id);
    if (found != steps_.end() && std::any_of(found->second.begin(), found->second.end(), [&](const CachedStep& e) { return e.key == key; })) return true;
    const cache::SavedStep* saved = saved_ ? saved_->find(id) : nullptr;
    return saved && saved->keyHash == features::hashOfKey(key);
}

std::vector<std::uint8_t> Model::saveSteps(const CancelCheck& cancelled, std::size_t& saved) const {
    std::vector<const CachedStep*> last;
    if (walks_ > 0)
        for (const auto& [id, entries] : steps_)
            for (const CachedStep& e : entries)
                if (e.walk == walks_) last.push_back(&e);
    return cache::saveSteps(last, cancelled, saved);
}

std::size_t Model::loadSteps(std::span<const std::uint8_t> bytes, const CancelCheck& cancelled) {
    auto loaded = std::make_shared<SavedSteps>();
    loaded->steps = cache::loadSteps(bytes, cancelled);
    for (std::size_t i = 0; i < loaded->steps.size(); ++i) loaded->at.emplace(loaded->steps[i].id, i);
    saved_ = std::move(loaded);
    return saved_->steps.size();
}

CachedStep* Model::takeSaved(const std::string& id, const std::string& key, const std::string& reportKey, const std::vector<std::uint64_t>& inputs) {
    cache::SavedStep* saved = saved_ ? saved_->find(id) : nullptr;
    if (!saved || saved->serial != 0 || saved->keyHash != features::hashOfKey(key) || saved->reportKeyHash != features::hashOfKey(reportKey)) return nullptr;
    for (const std::size_t i : saved->builtFrom) {
        const std::uint64_t serial = saved_->steps[i].serial;
        if (serial == 0 || !std::binary_search(inputs.begin(), inputs.end(), serial)) return nullptr;
    }
    CachedStep step = std::move(saved->step);
    step.key = key;
    step.keyHash = saved->keyHash;
    step.reportKey = reportKey;
    step.status.cached = true;
    step.inputs = inputs;
    for (CachedBody& body : step.bodies) {
        if (!body.mesh) continue;
        // The application holds meshes by their key; one under another key would stand for another body.
        if (body.mesh->info.meshKey != meshKeyOf(step, body.id) || body.mesh->info.featureId != id) body.mesh.reset();
        // It comes to the application for the first time, like a mesh made now.
        body.made = ++made_;
    }
    CachedStep& stored = store(id, std::move(step));
    saved->serial = stored.serial;
    return &stored;
}

void Model::use(std::list<CachedStep>& entries, std::list<CachedStep>::iterator it) {
    entries.splice(entries.begin(), entries, it);  // the node moves, its address stays
    it->lastUse = ++uses_;
    it->walk = walks_;
    it->bytes = 0;  // the latest result does not count against the budget; estimated again once a newer one displaces it
}

CachedStep& Model::store(const std::string& id, CachedStep step) {
    std::list<CachedStep>& entries = steps_[id];
    // A result under the same key is replaced (built again: noCache, a second walk). A result built one tool after the other
    // replaces the one built together under the same inputs: that one would give other names later on. None of them is held:
    // the running walk settles a step only once.
    const std::size_t suffix = std::strlen(kInTurnKey);
    const bool inTurnKey = step.key.size() >= suffix && step.key.compare(step.key.size() - suffix, suffix, kInTurnKey) == 0;
    const std::string_view base = inTurnKey ? std::string_view(step.key).substr(0, step.key.size() - suffix) : std::string_view{};
    const bool replaced =
        std::erase_if(entries, [&](const CachedStep& e) { return (e.key == step.key && e.reportKey == step.reportKey) || (inTurnKey && e.key == base); }) > 0;
    step.serial = ++serials_;
    entries.push_front(std::move(step));
    use(entries, entries.begin());
    CachedStep& stored = entries.front();
    evict(replaced);
    return stored;
}

void Model::evict(bool gone) {
    const std::size_t perStep = std::max<std::size_t>(1, limits_.entriesPerStep);
    for (auto& [id, entries] : steps_) {
        if (entries.empty()) continue;
        // Results per step: the oldest go first; the latest (front) always stays.
        for (auto it = std::prev(entries.end()); entries.size() > perStep && it != entries.begin();) {
            const auto older = it;
            --it;
            if (!held(*older, walks_)) {
                entries.erase(older);
                gone = true;
            }
        }
    }
    for (;;) {
        // A result whose input is gone goes too, and with it what was built from it: the input may be built again under the same key,
        // with other shapes. A held entry read only held entries, so it never goes here.
        for (bool dropped = gone; dropped;) {
            dropped = false;
            std::set<std::uint64_t> live;
            for (const auto& [id, entries] : steps_)
                for (const CachedStep& e : entries) live.insert(e.serial);
            for (auto& [id, entries] : steps_)
                dropped |= std::erase_if(entries, [&](const CachedStep& e) {
                               return !held(e, walks_) && std::any_of(e.inputs.begin(), e.inputs.end(), [&](std::uint64_t s) { return !live.count(s); });
                           }) > 0;
        }
        gone = false;
        // The memory budget of the earlier results: the least recently used one goes first, whichever step it belongs to.
        std::size_t spare = 0;
        std::list<CachedStep>* owner = nullptr;
        std::list<CachedStep>::iterator victim;
        for (auto& [id, entries] : steps_) {
            if (entries.empty()) continue;
            for (auto it = std::next(entries.begin()); it != entries.end(); ++it) {
                if (it->bytes == 0) it->bytes = estimatedBytes(*it);
                spare += it->bytes;
                if (!held(*it, walks_) && (!owner || it->lastUse < victim->lastUse)) {
                    owner = &entries;
                    victim = it;
                }
            }
        }
        if (spare <= limits_.spareBytes || !owner) break;
        owner->erase(victim);
        gone = true;
    }
    // No list of a held entry is empty, so no list the running walk uses goes here.
    std::erase_if(steps_, [](const auto& e) { return e.second.empty(); });
}

CacheStats Model::cacheStats() {
    CacheStats s;
    for (auto& [id, entries] : steps_) {
        if (entries.empty()) continue;
        ++s.steps;
        s.entries += entries.size();
        for (auto it = std::next(entries.begin()); it != entries.end(); ++it) {
            if (it->bytes == 0) it->bytes = estimatedBytes(*it);
            ++s.spareEntries;
            s.spareBytes += it->bytes;
        }
    }
    return s;
}

void Model::cacheLimits(CacheLimits limits) {
    limits_ = limits;
    evict(false);
}

inspect::InspectContext Model::inspectContext(std::string command, const CancelCheck& cancelled, ProgressSink progress) const {
    std::map<std::string, inspect::BuiltBody> bodies;
    for (const auto& [id, step] : bodyStep_)
        if (const CachedBody* b = builtBody(id)) bodies.emplace(id, inspect::BuiltBody{id, &b->shape, &*b->mesh});
    return inspect::InspectContext(std::move(command), std::move(bodies), revision_, accuracy_, cancelled, std::move(progress));
}

const features::SketchStepData* Model::builtSketch(const std::string& stepId) const {
    const auto found = steps_.find(stepId);
    if (found == steps_.end() || walks_ == 0) return nullptr;
    // Only an entry the last walk settled is what the last sync built; an older result of the step may still be in the cache.
    for (const CachedStep& entry : found->second) {
        if (entry.walk != walks_) continue;
        const auto* sketch = dynamic_cast<const features::SketchStepData*>(entry.data.get());
        return sketch && sketch->usable ? sketch : nullptr;
    }
    return nullptr;
}

Answer<protocol::SurfaceCurvatureResult> Model::surfaceCurvature(const protocol::AnalysisSurfaceCurvatureCommand& command, const CancelCheck& cancelled) const {
    const auto t0 = Clock::now();
    const inspect::InspectContext context = inspectContext("analysis.surfaceCurvature", cancelled);
    const inspect::BuiltBody& built = context.solid(command.body);
    // fine and veryFine only (the protocol enum); normal is no analysis level.
    const DisplayAccuracy accuracy = displayAccuracyOf(command.accuracy);
    SurfaceAnalysis a = analyseSurface(*built.shape, command.faces ? &*command.faces : nullptr, accuracy, cancelled, context.what());

    Answer<protocol::SurfaceCurvatureResult> out;
    protocol::SurfaceCurvatureResult& m = out.message;
    m.body = command.body;
    m.meshKey = built.meshKey();
    m.revision = revision_;
    m.accuracy = command.accuracy;
    m.faces = std::move(a.faces);
    m.missingFaces = std::move(a.missingFaces);
    m.mesh = a.mesh;
    PayloadWriter w;
    const std::int64_t shift = w.addBlock(a.block);
    for (protocol::BufferRef* ref : {&m.mesh.positions, &m.mesh.normals, &m.mesh.indices, &m.mesh.triangleFace, &m.mesh.k1, &m.mesh.k2}) ref->offset += shift;
    out.payload = std::move(w.bytes());
    m.meshMs = a.meshMs;
    m.timeMs = msSince(t0);
    return out;
}

Answer<protocol::EdgeCombResult> Model::edgeComb(const protocol::AnalysisEdgeCombCommand& command, const CancelCheck& cancelled) const {
    const auto t0 = Clock::now();
    Answer<protocol::EdgeCombResult> out;
    protocol::EdgeCombResult& m = out.message;
    std::vector<CombEdge> edges;
    // The name of an edge is a single reference to it, resolved like the edge of a step (naming/resolve.hpp): the edge of exactly
    // that name, or the one piece of it that is left. An edge that is gone, or was cut into several pieces, is missing; no other
    // edge is taken instead. One name index per body, made when the first edge of that body is asked for.
    std::map<std::string, naming::NameIndex> indexOf;
    for (const protocol::BodyEdgeRef& ref : command.edges) {
        const CachedBody* built = builtBody(ref.body);
        const Named* named = nullptr;
        if (built) {
            const auto index = indexOf.try_emplace(ref.body, built->shape.edges).first;
            named = index->second.resolve(ref.edge, naming::RefUse::Single).part();
        }
        if (!named || BRep_Tool::Degenerated(TopoDS::Edge(named->shape))) {
            m.missing.push_back(ref);
            continue;
        }
        // Two names of one edge (its own and its shorter one) are one edge.
        const auto same = [&](const CombEdge& e) { return e.body == ref.body && e.name == named->name; };
        if (std::any_of(edges.begin(), edges.end(), same)) continue;
        edges.push_back({ref.body, built->mesh->info.meshKey, named->name, TopoDS::Edge(named->shape)});
    }
    EdgeCombAnalysis a = sampleEdgeComb(edges, command.teeth, cancelled);
    m.revision = revision_;
    m.spacing = a.spacing;
    m.totalLength = a.totalLength;
    m.curves = std::move(a.curves);
    m.samples = a.samples;
    PayloadWriter w;
    const std::int64_t shift = w.addBlock(a.block);
    for (protocol::BufferRef* ref : {&m.samples.points, &m.samples.directions, &m.samples.curvature}) ref->offset += shift;
    out.payload = std::move(w.bytes());
    m.timeMs = msSince(t0);
    return out;
}

} // namespace hc::model
