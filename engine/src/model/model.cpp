#include "model/model.hpp"

#include "model/payload.hpp"
#include "sketch/sketch_freedom.hpp"

#include <BRep_Tool.hxx>
#include <TopoDS.hxx>

#include <algorithm>
#include <cmath>
#include <chrono>
#include <cstdio>
#include <map>
#include <numbers>
#include <set>
#include <variant>

namespace hc::model {

namespace {

using Clock = std::chrono::steady_clock;
double msSince(Clock::time_point t0) { return std::chrono::duration<double, std::milli>(Clock::now() - t0).count(); }

std::string joined(const std::vector<std::string>& ids) {
    std::string s;
    for (const auto& id : ids) s += (s.empty() ? "" : ", ") + id;
    return s;
}

std::string exact(double v) {
    char buf[40];
    std::snprintf(buf, sizeof buf, "%.17g", v);
    return buf;
}

// Start value of the mesh key hash. The mesh key must stay stable: the UI keeps an unchanged mesh when the key is equal,
// and keys that are stored with a geometry cache (planned in the project file) are only valid for the value they were
// computed with. Changing it changes every mesh key; do it only together with a new key generation.
constexpr std::uint64_t kMeshKeyBasis = 1469598103934665603ull;
constexpr std::uint64_t kMeshKeyPrime = 1099511628211ull;

// FNV-1a, 64 bit, as 16 hex digits: a short, stable mesh key.
std::string shortHash(const std::string& s) {
    std::uint64_t h = kMeshKeyBasis;
    for (const char ch : s) {
        h ^= static_cast<unsigned char>(ch);
        h *= kMeshKeyPrime;
    }
    char buf[17];
    std::snprintf(buf, sizeof buf, "%016llx", static_cast<unsigned long long>(h));
    return buf;
}

protocol::Problem makeProblem(const char* code, const std::string& message, std::vector<std::string> refs = {}) {
    protocol::Problem p;
    p.code = code;
    p.message = message;
    if (!refs.empty()) p.refs = std::move(refs);
    return p;
}

constexpr double kMaxExtent = static_cast<double>(protocol::kMaxModelExtentMm);

// The problem of geometry that reaches beyond the model extent although every value of the document is within it.
protocol::Problem extentProblem(const std::string& what, const std::string& ref, double reach) {
    auto p = makeProblem(protocol::problem::kExtentExceeded,
                         what + " reaches " + exact(reach) + " mm from the origin in one axis; every point of the model must lie within " + exact(kMaxExtent) +
                             " mm (" + exact(kMaxExtent / 1000.0) + " m) of the origin in each axis.",
                         {ref});
    p.values = std::map<std::string, double>{{"extent", reach}, {"allowed", kMaxExtent}};
    return p;
}

// Why a sketch was not solved, or nothing when it was.
std::optional<protocol::Problem> solveProblem(const sketch::SolveResult& r) {
    if (r.extent) return extentProblem("The solved sketch (at " + r.extent->element + ")", r.extent->element, r.extent->reach);
    switch (r.status) {
    case sketch::SolveStatus::Solved: return std::nullopt;
    case sketch::SolveStatus::Conflicting:
        return makeProblem(protocol::problem::kSketchConflicting,
                           "Constraints of the sketch contradict each other, among them: " + joined(r.conflicting) + ". The sketch was not solved.",
                           r.conflicting);
    case sketch::SolveStatus::Redundant:
        return makeProblem(protocol::problem::kSketchRedundant,
                           "Constraints of the sketch repeat what others already fix, among them: " + joined(r.redundant) + ". The sketch was not solved.",
                           r.redundant);
    case sketch::SolveStatus::Failed:
        return makeProblem(protocol::problem::kSketchUnsolvable,
                           "The sketch cannot be solved with these constraints and dimensions; the solver found no solution and named no constraint.");
    }
    return std::nullopt;
}

std::optional<protocol::Problem> intersectProblem(const ProfileResult& p) {
    if (p.intersecting.empty()) return std::nullopt;
    std::string pairs;
    for (const auto& [a, b] : p.crossings) pairs += (pairs.empty() ? "" : ", ") + a + " / " + b;
    return makeProblem(protocol::problem::kProfileIntersecting,
                       "Curves of the sketch cross or touch without sharing a point (" + pairs +
                           "); closed regions are only found among the other curves.",
                       p.intersecting);
}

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
        throw EngineError(protocol::err::kLimitExceeded, path + ": " + e.what()).withLimit(LimitInfo{e.which(), e.actual(), e.allowed()});
    } catch (const sketch::SketchError& e) {
        throw EngineError(protocol::err::kBadDocument, path + ": " + e.what());
    }
}

Answer<protocol::SketchSolveResult> solveSketch(const protocol::SketchSolveCommand& command, const CancelCheck& cancelled) {
    const auto t0 = Clock::now();
    throwIfCancelled(cancelled, "Command \"sketch.solve\"");
    const sketch::Sketch input = toSketch(command.sketch, "sketch");
    sketch::SolveOptions options;
    options.diagnose = command.diagnose;
    if (command.drag) {
        const auto& points = command.drag->points;
        if (points.empty()) throw EngineError(protocol::err::kBadMessage, "The field \"drag.points\" must name at least one point to drag.");
        for (std::size_t i = 0; i < points.size(); ++i) {
            const std::string where = "drag.points[" + std::to_string(i) + "]";
            if (!input.point(points[i].id))
                throw EngineError(protocol::err::kBadMessage, "The field \"" + where + ".id\" names \"" + points[i].id + "\", which is no point of the sketch.");
            for (std::size_t j = 0; j < i; ++j)
                if (points[j].id == points[i].id)
                    throw EngineError(protocol::err::kBadMessage, "The field \"" + where + ".id\" names \"" + points[i].id + "\" again; a point is dragged to one target only.");
            options.drag.push_back({points[i].id, points[i].x, points[i].y});
        }
    }
    const sketch::SolveResult r = solveAt(input, "sketch", options);

    Answer<protocol::SketchSolveResult> out;
    protocol::SketchSolveResult& m = out.message;
    m.status = sketch::nameOf(r.status);
    m.dof = r.dof;
    for (const auto& p : r.geometry.points) {
        protocol::SolvedPoint sp;
        sp.id = p.id;
        sp.x = p.x;
        sp.y = p.y;
        m.points.push_back(sp);
    }
    for (const auto& c : r.geometry.circles) {
        protocol::SolvedCircle sc;
        sc.id = c.id;
        sc.radius = c.radius;
        m.circles.push_back(sc);
    }
    if (command.diagnose && r.diagnosed) {
        for (const auto& [id, state] : sketch::entityStates(r.geometry, r)) m.entities[id] = sketch::nameOf(state);
        for (const auto& c : r.geometry.constraints) m.constraints[c.id] = "ok";
        for (const auto& id : r.partiallyRedundant) m.constraints[id] = "partiallyRedundant";
        for (const auto& id : r.redundant) m.constraints[id] = "redundant";
        for (const auto& id : r.conflicting) m.constraints[id] = "conflicting";
    }
    // What is still free, in facts (the palette lists them); not while dragging, where only the geometry is wanted.
    if (command.diagnose && !command.drag && r.status == sketch::SolveStatus::Solved) {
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
    for (const auto& [id, value] : r.reference) m.reference[id] = reportedValue(r.geometry, id, value);
    m.frame = toProtocol(frameOf(command.plane));
    m.problem = solveProblem(r);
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
        const ProfileResult profiles = findRegions(r.geometry);
        if (!m.problem) m.problem = intersectProblem(profiles);
        // A region is determined when every curve of its loops is. Without the element states nothing is known.
        std::map<std::string, std::string> states;
        const bool known = command.diagnose && r.diagnosed;
        if (known)
            for (const auto& [id, state] : sketch::entityStates(r.geometry, r)) states[id] = sketch::nameOf(state);
        const auto full = [&](const Loop& loop) {
            return std::all_of(loop.curves.begin(), loop.curves.end(), [&](const LoopCurve& c) {
                const auto it = states.find(c.id);
                return it != states.end() && it->second == "full";
            });
        };
        PayloadWriter w;
        for (const RegionInfo& region : profiles.regions) {
            const RegionTriangles tri = triangulateRegion(region, r.geometry);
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

Answer<protocol::ModelResult> Model::sync(const protocol::ModelSyncCommand& command, const CancelCheck& cancelled) {
    const auto t0 = Clock::now();
    const protocol::HalfCubeDocument& doc = command.document;
    checkDocument(doc);
    const std::set<std::string> previewed = command.previewFeatures ? std::set<std::string>(command.previewFeatures->begin(), command.previewFeatures->end())
                                                                    : std::set<std::string>{};
    const DisplayAccuracy accuracy = displayAccuracyOf(command.displayAccuracy);
    revision_ = command.revision;
    bodyStep_.clear();

    Answer<protocol::ModelResult> out;
    protocol::ModelResult& m = out.message;
    m.revision = command.revision;
    m.purpose = command.purpose;
    double meshMs = 0.0, encodeMs = 0.0;
    std::set<std::string> present;

    // The bodies as the rebuild has made them so far: a step that changes a body reads the state the steps before it
    // left. A failed step leaves the body as it was, so later steps compute on its last good state.
    struct BodyState {
        ExtrudeStep* step = nullptr;  // the step whose result the body is now
        std::vector<std::string> chain;  // every step that built or changed it, in order
    };
    std::map<std::string, BodyState> state;
    std::map<std::string, std::string> creator;  // body id -> creating step (checkDocument made sure it is one newBody step)
    for (const auto& c : doc.components)
        for (const auto& b : c.bodies) creator[b.id] = b.createdBy;
    std::set<std::string> failed;  // steps that failed in this rebuild

    for (std::size_t i = 0; i < doc.timeline.size(); ++i) {
        throwIfCancelled(cancelled, "The rebuild of revision " + std::to_string(command.revision));
        const std::string path = "document.timeline[" + std::to_string(i) + "]";
        const auto ts = Clock::now();
        if (const auto* sf = std::get_if<protocol::SketchFeature>(&doc.timeline[i])) {
            present.insert(sf->id);
            const std::string key = "sketch\n" + protocol::toJsonValue(sf->plane).dump() + "\n" + protocol::toJsonValue(sf->sketch).dump();
            auto it = sketches_.find(sf->id);
            if (it != sketches_.end() && it->second.key == key) {
                it->second.status.cached = true;
                it->second.status.ms = msSince(ts);
                m.steps.push_back(it->second.status);
                if (it->second.status.state == "error") failed.insert(sf->id);
                continue;
            }
            SketchStep step;
            step.key = key;
            step.frame = frameOf(sf->plane);
            const sketch::Sketch input = toSketch(sf->sketch, path + ".sketch");
            sketch::SolveOptions options;
            options.diagnose = false;  // the rebuild needs the geometry, not the element states
            const sketch::SolveResult r = solveAt(input, path + ".sketch", options);
            step.status.featureId = sf->id;
            step.status.problem = solveProblem(r);
            if (r.status == sketch::SolveStatus::Solved) {
                step.usable = true;
                step.solved = r.geometry;
                step.profiles = findRegions(r.geometry);
                step.status.problem = intersectProblem(step.profiles);
                step.status.state = step.status.problem ? "warning" : "ok";
            } else {
                step.status.state = "error";
                failed.insert(sf->id);
            }
            step.status.ms = msSince(ts);
            m.steps.push_back(step.status);
            sketches_[sf->id] = std::move(step);
            continue;
        }

        const auto& ef = std::get<protocol::ExtrudeFeature>(doc.timeline[i]);
        present.insert(ef.id);
        const bool join = ef.operation == "join";
        const SketchStep* source = ef.profile ? &sketches_.at(ef.profile->sketch) : nullptr;
        const auto stateOf = [&](const std::string& body) -> const BodyState* {
            const auto s = state.find(body);
            return s == state.end() ? nullptr : &s->second;
        };
        const BodyState* faceBody = ef.face ? stateOf(ef.face->body) : nullptr;
        const BodyState* target = join ? stateOf(ef.body) : nullptr;

        // The cache key holds every resolved input. A new body from a sketch region keeps the key it always had, so its mesh
        // key (the hash of this key) stays the same for existing documents. Every other form names its inputs by the keys of
        // the body states it reads (hashed, so a long chain of joins does not grow the key). The display accuracy is part of
        // the key: a cached mesh of another quality must never be returned. Normal adds nothing.
        std::string key;
        if (source && !join) {
            key = "extrude\n" + source->key + "\n" + ef.profile->region + "\n" + ef.extent + "\n" + exact(ef.distance.value) + "\n" + ef.id + "\n" + ef.body;
        } else {
            const auto stateKey = [](const BodyState* s) { return s ? shortHash(s->step->key) : std::string("-"); };
            key = "extrude " + ef.operation + "\n" +
                  (source ? "profile\n" + shortHash(source->key) + "\n" + ef.profile->region
                          : "face\n" + ef.face->body + "\n" + ef.face->face + "\n" + stateKey(faceBody)) +
                  "\n" + ef.extent + "\n" + exact(ef.distance.value) + "\n" + ef.id + "\n" + ef.body + "\n" + stateKey(target);
        }
        if (accuracy != DisplayAccuracy::Normal) key += std::string("\naccuracy ") + nameOf(accuracy);

        const auto settle = [&](ExtrudeStep& step) {
            if (step.body) {
                BodyState& s = state[ef.body];
                s.step = &step;
                s.chain.push_back(ef.id);
            } else {
                failed.insert(ef.id);
            }
        };
        auto it = extrudes_.find(ef.id);
        if (it != extrudes_.end() && it->second.key == key) {
            it->second.status.cached = true;
            it->second.status.ms = msSince(ts);
            m.steps.push_back(it->second.status);
            settle(it->second);
            continue;
        }

        ExtrudeStep step;
        step.key = key;
        step.status.featureId = ef.id;
        step.status.state = "error";
        const auto upstreamBody = [&](const std::string& body) {
            const std::string& by = creator.at(body);
            return makeProblem(protocol::problem::kUpstreamFailed,
                               "Extrusion " + ef.id + " needs body " + body + ", which its step " + by + " did not build.", {by});
        };
        ExtrudeParams params;
        params.featureId = ef.id;
        params.extent = ef.extent;
        params.distance = ef.distance.value;
        std::optional<ExtrudeOutcome> tool;
        if (source) {
            if (!source->usable) {
                step.status.problem = makeProblem(protocol::problem::kUpstreamFailed,
                                                  "Extrusion " + ef.id + " needs sketch " + ef.profile->sketch + ", which failed.", {ef.profile->sketch});
            } else {
                const RegionInfo* region = nullptr;
                for (const auto& r : source->profiles.regions)
                    if (r.key == ef.profile->region) region = &r;
                if (!region && source->profiles.regions.empty()) {
                    step.status.problem = makeProblem(protocol::problem::kProfileOpen,
                                                      "Extrusion " + ef.id + ": sketch " + ef.profile->sketch + " has no closed region.", {ef.profile->sketch});
                } else if (!region) {
                    step.status.problem = makeProblem(protocol::problem::kProfileNotFound,
                                                      "Extrusion " + ef.id + ": sketch " + ef.profile->sketch + " has no region " + ef.profile->region +
                                                          " any more (its shape changed). Choose the profile again.",
                                                      {ef.profile->region});
                } else {
                    tool = extrudeRegion(*region, source->solved, source->frame, params);
                }
            }
        } else if (!faceBody) {
            step.status.problem = upstreamBody(ef.face->body);
        } else {
            const Named* face = findNamed(faceBody->step->body->faces, ef.face->face);
            const std::string madeBy = ef.face->face.substr(0, ef.face->face.find(':'));
            if (face) {
                // The input face's plane before this step, for the dialog's distance handle (a join usually consumes the face).
                if (auto plane = facePlaneOf(*faceBody->step->body, *face)) step.status.inputPlane = std::move(*plane);
                tool = extrudeFace(*faceBody->step->body, *face, ef.face->body, params);
            } else if (failed.count(madeBy)) {
                // The face belongs to a step that failed in this rebuild: that step is the cause, not the name.
                step.status.problem = makeProblem(protocol::problem::kUpstreamFailed,
                                                  "Extrusion " + ef.id + " starts from the face " + ef.face->face + ", which step " + madeBy + " makes; that step failed.",
                                                  {madeBy});
            } else {
                step.status.problem = makeProblem(protocol::problem::kFaceNotFound,
                                                  "Extrusion " + ef.id + ": body " + ef.face->body + " has no face " + ef.face->face +
                                                      " at this point of the timeline (an earlier step removed it or cut it into pieces). Choose the face again.",
                                                  {ef.face->body, ef.face->face});
            }
        }
        // Every point of a body stays within the model extent. A profile extrusion cannot leave it (its sketch and distance are
        // within it), but a face extrusion starts where an earlier step ended and can.
        if (tool && tool->body) {
            if (const auto reach = extentBeyondLimit(tool->body->shape)) {
                tool->problem = extentProblem("Extrusion " + ef.id, ef.id, *reach);
                tool->check.reset();
                tool->body.reset();
            }
        }
        if (tool && tool->body && join) {
            if (!target) {
                tool->problem = upstreamBody(ef.body);
                tool->check.reset();
                tool->body.reset();
            } else {
                tool = joinInto(*target->step->body, *tool->body, ef.id, ef.body);
            }
        }
        if (tool) {
            step.status.check = tool->check;
            step.status.problem = tool->problem;
            if (tool->body) {
                step.status.state = "ok";
                step.body = std::move(tool->body);
            }
        }
        step.status.ms = msSince(ts);
        m.steps.push_back(step.status);
        ExtrudeStep& stored = extrudes_[ef.id] = std::move(step);
        settle(stored);
    }

    // One cache entry per step: steps that left the document (a cancelled preview, an undone step) are dropped.
    std::erase_if(sketches_, [&](const auto& e) { return !present.count(e.first); });
    std::erase_if(extrudes_, [&](const auto& e) { return !present.count(e.first); });

    // Each body once, in the order of the steps that create it, as its last good state. Only that state is meshed; the
    // mesh is kept with the step, so an unchanged body comes back without meshing again.
    PayloadWriter w;
    double placeMs = 0.0;
    for (const auto& feature : doc.timeline) {
        const auto* ef = std::get_if<protocol::ExtrudeFeature>(&feature);
        if (!ef || ef->operation != "newBody") continue;
        const auto s = state.find(ef->body);
        if (s == state.end()) continue;
        ExtrudeStep& step = *s->second.step;
        const std::string& last = s->second.chain.back();
        if (!step.mesh) {
            MeshedBody meshed = meshBody(*step.body, ef->body, last, shortHash(step.key), accuracy);
            meshMs += meshed.meshMs;
            encodeMs += meshed.encodeMs;
            step.mesh = std::move(meshed);
        }
        const auto tp = Clock::now();
        bodyStep_[ef->body] = last;
        protocol::BodyResult body = step.mesh->info;
        body.preview = std::any_of(s->second.chain.begin(), s->second.chain.end(), [&](const std::string& id) { return previewed.count(id) > 0; });
        const std::int64_t shift = w.addBlock(step.mesh->block);
        for (protocol::BufferRef* ref : {&body.mesh.positions, &body.mesh.normals, &body.mesh.indices, &body.mesh.triangleFace, &body.mesh.edgePoints})
            ref->offset += shift;
        m.bodies.push_back(std::move(body));
        placeMs += msSince(tp);
    }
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

const Model::ExtrudeStep* Model::builtBody(const std::string& bodyId) const {
    const auto owner = bodyStep_.find(bodyId);
    if (owner == bodyStep_.end()) return nullptr;
    const auto step = extrudes_.find(owner->second);
    if (step == extrudes_.end() || !step->second.body || !step->second.mesh) return nullptr;
    return &step->second;
}

Answer<protocol::SurfaceCurvatureResult> Model::surfaceCurvature(const protocol::AnalysisSurfaceCurvatureCommand& command, const CancelCheck& cancelled) const {
    const auto t0 = Clock::now();
    const ExtrudeStep* step = builtBody(command.body);
    if (!step)
        throw EngineError(protocol::err::kUnknownBody,
                          "analysis.surfaceCurvature: body " + command.body + " was not built by the last model.sync (revision " + std::to_string(revision_) +
                              "): its step failed, the body does not exist, or no model.sync came first. Only built bodies can be analysed.");
    // fine and veryFine only (the protocol enum); normal is no analysis level.
    const DisplayAccuracy accuracy = displayAccuracyOf(command.accuracy);
    SurfaceAnalysis a = analyseSurface(*step->body, command.faces ? &*command.faces : nullptr, accuracy, cancelled);

    Answer<protocol::SurfaceCurvatureResult> out;
    protocol::SurfaceCurvatureResult& m = out.message;
    m.body = command.body;
    m.meshKey = step->mesh->info.meshKey;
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
    for (const protocol::BodyEdgeRef& ref : command.edges) {
        const ExtrudeStep* step = builtBody(ref.body);
        const Named* named = step ? findNamed(step->body->edges, ref.edge) : nullptr;
        if (!named || BRep_Tool::Degenerated(TopoDS::Edge(named->shape))) {
            m.missing.push_back(ref);
            continue;
        }
        edges.push_back({ref.body, step->mesh->info.meshKey, ref.edge, TopoDS::Edge(named->shape)});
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
