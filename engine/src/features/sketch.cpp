// The sketch step of the timeline: solves the sketch on its plane (an origin plane, or a planar body face found by its
// persistent name on the body as the steps before left it) and publishes the solved geometry, the frame and the closed
// regions for later steps.
#include "features/sketch.hpp"
#include "features/geom_ref.hpp"

#include "features/construction_data.hpp"
#include "features/sketch_project.hpp"

#include "model/analysis.hpp"
#include "model/geometry.hpp"
#include "model/sketch_plane.hpp"
#include "naming/resolve.hpp"

#include <cmath>
#include <map>
#include <memory>
#include <type_traits>
#include <variant>

namespace hc::features {

SketchPlaneKind planeOf(const protocol::PlaneRef& plane) {
    SketchPlaneKind out;
    std::visit(
        [&](const auto& p) {
            using P = std::decay_t<decltype(p)>;
            if constexpr (std::is_same_v<P, protocol::OriginPlaneRef>) {
                out.origin = &p;
            } else if constexpr (std::is_same_v<P, protocol::CoordinateSystemPlaneRef>) {
                out.coordinateSystem = &p;
            } else {
                if constexpr (std::is_same_v<P, protocol::BodyFacePlaneRef>) out.face = &p;
                else out.construction = &p;
                out.up = model::Vec3d{p.up.x, p.up.y, p.up.z};
            }
        },
        plane);
    return out;
}

std::optional<protocol::Problem> solveProblem(const sketch::SolveResult& r) {
    // Something the solver cannot map as the sketch stands (a tangency without an equation, a mirror or pattern that pairs one
    // copy twice): a problem of this sketch, never a broken document.
    if (r.unsupported) return makeProblem(protocol::problem::kSketchUnsupported, r.unsupported->message + " The sketch was not solved.", r.unsupported->refs);
    // The solve was given up because it would have taken too long. The value tells it from a sketch without a solution.
    if (r.tooMuchWork) {
        protocol::Problem p = makeProblem(protocol::problem::kSketchUnsolvable,
                                          "Solving the sketch would take too long, so it was stopped: too many of its constraints and dimensions depend on "
                                          "each other. The sketch was not solved.");
        p.values = std::map<std::string, double>{{"stopped", 1.0}};
        return p;
    }
    // A point on a spline or conic that the other constraints would move beyond an end of its curve: that constraint cannot hold
    // together with them, as in any other conflict.
    if (r.beyondEnd)
        return makeProblem(protocol::problem::kSketchConflicting,
                           "Constraint " + r.beyondEnd->constraint + " holds the point " + r.beyondEnd->point + " on " + r.beyondEnd->curve +
                               ", but the other constraints and dimensions would move it beyond an end of that curve. The sketch was not solved.",
                           {r.beyondEnd->constraint});
    // An offset whose value does not fit the room its copy has: the dimension cannot hold together with the rest, as in any conflict.
    if (r.offsetTurned) {
        const sketch::OffsetTurned& t = *r.offsetTurned;
        const char* how = t.turn == sketch::OffsetTurn::Radius ? "would get a radius of 0 mm or less (the offset inside is at least the radius of its source)"
                          : t.turn == sketch::OffsetTurn::Side ? "would cross over to the other side of its source"
                                                               : "would run backwards (the offset inside is wider than the shape)";
        return makeProblem(protocol::problem::kSketchConflicting,
                           "Dimension " + t.constraint + " (offset) is larger than the room its copy " + t.copy + " has: the copy " + how +
                               ". The sketch was not solved.",
                           {t.constraint});
    }
    // A solution the solver reported as found that does not meet some constraints when measured again: they cannot hold together with
    // the rest (as a perpendicular against an angle dimension of 89.7 degrees), as in any other conflict.
    if (r.unsatisfied && !r.unsatisfied->constraints.empty())
        return makeProblem(protocol::problem::kSketchConflicting,
                           "The solver's result does not meet " + joined(r.unsatisfied->constraints) +
                               ": they contradict the other constraints and dimensions of the sketch. The sketch was not solved.",
                           r.unsatisfied->constraints);
    if (r.unsatisfied)
        return makeProblem(protocol::problem::kSketchUnsolvable,
                           "The solver's result does not meet the shape of " + r.unsatisfied->worst + "; the sketch was not solved.");
    if (r.nonPositiveRadius)
        return makeProblem(protocol::problem::kSketchUnsolvable,
                           "The solved sketch gives the circle or arc " + *r.nonPositiveRadius + " a radius of 0 mm or less; it was not solved.", {*r.nonPositiveRadius});
    if (r.extent) return extentProblem("The solved sketch (at " + r.extent->element + ")", r.extent->element, r.extent->reach);
    // An ellipse whose radii met while solving has no direction of its major axis any more; the solver reports it as
    // Failed, and the ellipse is the one element the user has to change.
    if (r.degenerate)
        return makeProblem(protocol::problem::kSketchUnsolvable,
                           "The solved sketch turns the ellipse " + *r.degenerate + " into a circle (major radius = minor radius); it was not solved.",
                           {*r.degenerate});
    // A curve the solution shrank to nothing: the constraints hold only that way. Two or more that do it together (horizontal and vertical
    // on one line) are found by the solver's search and answered as conflicting instead; left here are a single constraint against the
    // shape of the curve (a coincidence of both ends of one line) and a search that ran out of its time.
    if (r.collapsed)
        return makeProblem(protocol::problem::kSketchUnsolvable,
                           "The solved sketch shrinks " + r.collapsed->how +
                               ": its constraints and dimensions hold only that way, so some of them contradict each other. It was not solved.",
                           {r.collapsed->curve});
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

std::optional<protocol::Problem> lostProblem(const model::SketchInput& input, const std::string& sketch) {
    if (input.lostConstraints.empty()) return std::nullopt;
    std::vector<std::string> refs = input.lostConstraints;
    refs.insert(refs.end(), input.lostRefs.begin(), input.lostRefs.end());
    return makeProblem(protocol::problem::kProjectedLost,
                       sketch + " has no projected geometry " + joined(input.lostRefs) +
                           " of the kind its constraints need at this point of the timeline (the face lost or renamed that edge, or it is now of "
                           "another kind, such as an arc instead of a line); the constraints " +
                           joined(input.lostConstraints) + " that refer to it are left out.",
                       std::move(refs));
}

namespace {

// Where a sketch lies, resolved for one rebuild. problem: the plane was not found, the sketch fails without a frame.
struct PlaneResolution : Resolved {
    model::Frame frame;
    bool turned = false;
    std::optional<protocol::ProjectedGeometry> projected;
    std::optional<protocol::Problem> problem;
    // What SketchFeature.projections give (sketch_project.hpp), with the face's edges in it; only for a sketch that has them.
    std::optional<ProjectionResult> projection;
};

// The projections of a sketch, worked out once its plane is resolved.
void resolveProjections(const protocol::SketchFeature& sf, const StepContext& ctx, PlaneResolution& plane) {
    if (!sf.projections || sf.projections->empty() || plane.problem) return;
    const SketchPlaneKind kind = planeOf(sf.plane);
    plane.projection = projectIntoSketch(sf, ctx, plane.frame, plane.projected ? &*plane.projected : nullptr, kind.face ? kind.face->face.body : std::string());
}

// The plane of a sketch: an origin plane, or a face found by its persistent name on its body as the steps before the
// sketch left it (never guessed), with the frame from the stored up direction and the face's edges as projected geometry.
std::unique_ptr<PlaneResolution> resolvePlane(const protocol::SketchFeature& sf, const StepContext& ctx) {
    auto res = std::make_unique<PlaneResolution>();
    const SketchPlaneKind kind = planeOf(sf.plane);
    if (kind.origin) {
        res->frame = model::frameOf(*kind.origin);
        return res;
    }
    if (kind.construction) {
        // A construction plane: its plane as the step published it in this rebuild, with the frame from the stored up
        // direction as on a body face. It has no edges, so there is no projected geometry.
        const std::string& step = kind.construction->step;
        const auto* datum = ctx.data<ConstructionStepData>(step);
        if (!datum || ctx.failed(step)) {
            res->problem = makeProblem(protocol::problem::kUpstreamFailed, "Sketch " + sf.id + " lies on the construction plane " + step + ", which failed.", {step});
            return res;
        }
        if (datum->kind != DatumKind::Plane) throw EngineError(protocol::err::kInternal, "Sketch " + sf.id + ": step " + step + " published no plane.");
        res->frame = model::faceSketchFrame(datum->origin, datum->direction, *kind.up, res->turned);
        return res;
    }
    if (kind.coordinateSystem) {
        // A plane of a coordinate system: the frame of the origin plane of that name in the coordinate system's axes, with its
        // origin as the sketch origin (no up direction, no projected geometry).
        const std::string& step = kind.coordinateSystem->step;
        const auto* data = ctx.data<CoordinateSystemStepData>(step);
        if (!data || ctx.failed(step)) {
            res->problem =
                makeProblem(protocol::problem::kUpstreamFailed, "Sketch " + sf.id + " lies on a plane of the coordinate system " + step + ", which failed.", {step});
            return res;
        }
        res->frame = coordinateSystemFrame(data->axes, kind.coordinateSystem->part);
        return res;
    }
    const auto* face = kind.face;
    const std::string& bodyId = face->face.body;
    const std::string& faceName = face->face.face;
    const auto body = ctx.body(bodyId);
    if (!body) {
        res->problem = missingBodyProblem(ctx, bodyId, "Sketch " + sf.id, "lies on a face of body");
        return res;
    }
    const model::BodyShape& shape = body->shape;
    // A single reference: the exact name, or the only piece left of it; never another face (naming/resolve.hpp).
    const naming::Resolution found = naming::NameIndex(shape.faces).resolve(faceName, naming::RefUse::Single);
    if (auto unsuitable = setOnlyReference(found, {"Sketch " + sf.id, sf.id, "plane.face", naming::RefKind::Face, bodyId, faceName, "Choose the sketch plane again."}, ctx)) {
        res->problem = std::move(unsuitable);
        return res;
    }
    const model::Named* named = found.part();
    if (!named) {
        const std::string madeBy = stepOfName(faceName);
        if (found.status == naming::Resolution::Status::Lost && ctx.failed(madeBy))
            res->problem = makeProblem(protocol::problem::kUpstreamFailed,
                                       "Sketch " + sf.id + " lies on the face " + faceName + ", which step " + madeBy + " makes; that step failed.", {madeBy});
        else
            res->problem = naming::referenceProblem(
                found, {"Sketch " + sf.id, sf.id, "plane.face", naming::RefKind::Face, bodyId, faceName, "Choose the sketch plane again."});
        return res;
    }
    const auto placement = model::planeAndNormalOf(shape, *named);
    if (!placement) {
        res->problem = makeProblem(protocol::problem::kFaceNotPlanar,
                                   "Sketch " + sf.id + ": the face " + faceName + " of body " + bodyId + " is not planar; sketches lie on planar faces only.",
                                   {bodyId, faceName});
        return res;
    }
    res->frame = model::faceSketchFrame(placement->point, placement->normal, {face->up.x, face->up.y, face->up.z}, res->turned);
    res->projected = model::projectFaceEdges(shape, *named, res->frame);
    // A face with more edges than a sketch takes fails this sketch step only, never the whole rebuild (the face comes from the
    // body, not from anything the document stores, so the document stays valid).
    if (auto limit = model::projectedLimitProblem(*res->projected, sf.id, bodyId, faceName)) {
        res->problem = std::move(limit);
        res->projected.reset();
    }
    return res;
}

class SketchKind final : public FeatureKind {
public:
    const char* type() const override { return "sketch"; }
    // A sketch has no body and no mesh: its key does not depend on the display accuracy.
    bool buildsBodies() const override { return false; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::SketchFeature>(feature);
        const SketchPlaneKind kind = planeOf(f.plane);
        if (const auto* face = kind.face) {
            // The face is looked up on the body as it is before this step, so the body must exist by then.
            if (!scan.created(face->face.body))
                scan.bad(where + ".plane.face.body (" + f.id + ") names the body \"" + face->face.body + "\", which no earlier step of the timeline creates.");
            if (face->face.face.empty()) scan.bad(where + ".plane.face.face (" + f.id + ") is empty; a sketch on a body face names the face.");
        }
        if (const auto* construction = kind.construction; construction && !scan.earlierStep(construction->step, "constructionPlane"))
            scan.bad(where + ".plane.step (" + f.id + ") refers to \"" + construction->step + "\", which is no constructionPlane step earlier in the timeline.");
        if (const auto* cs = kind.coordinateSystem; cs && !scan.earlierStep(cs->step, kCoordinateSystemStepType))
            scan.bad(where + ".plane.step (" + f.id + ") refers to \"" + cs->step + "\", which is no coordinateSystem step earlier in the timeline.");
        if (const auto& up = kind.up) {
            if (!std::isfinite(up->x) || !std::isfinite(up->y) || !std::isfinite(up->z)) scan.bad(where + ".plane.up (" + f.id + ") is not a finite direction.");
            if (up->x == 0.0 && up->y == 0.0 && up->z == 0.0) scan.bad(where + ".plane.up (" + f.id + ") is the zero vector; it must be a direction.");
        }
        // Projected and intersected body geometry (SketchFeature.projections): the bodies it names come earlier.
        checkProjections(f, scan, where);
        model::checkSketchLimits(f.sketch, where + ".sketch");
        for (const auto& p : f.sketch.points) scan.claim(p.id, where + ".sketch.points");
        for (const auto& l : f.sketch.lines) scan.claim(l.id, where + ".sketch.lines");
        for (const auto& c : f.sketch.circles) scan.claim(c.id, where + ".sketch.circles");
        // The curve lists of protocol 9, each optional; their ids are unique in the whole document like every other id.
        const auto claimAll = [&](const auto& list, const char* name) {
            if (list)
                for (const auto& e : *list) scan.claim(e.id, where + ".sketch." + name);
        };
        claimAll(f.sketch.arcs, "arcs");
        claimAll(f.sketch.ellipses, "ellipses");
        claimAll(f.sketch.ellipseArcs, "ellipseArcs");
        claimAll(f.sketch.splines, "splines");
        claimAll(f.sketch.conics, "conics");
        claimAll(f.sketch.texts, "texts");
        claimAll(f.sketch.patterns, "patterns");
        for (const auto& k : f.sketch.constraints) std::visit([&](const auto& x) { scan.claim(x.id, where + ".sketch.constraints"); }, k);
    }

    // A sketch on a body face needs the body (its creating step) and the face (the step that names it).
    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::SketchFeature>(feature);
        const SketchPlaneKind kind = planeOf(f.plane);
        std::vector<std::string> out;
        if (kind.construction) out = {kind.construction->step};
        else if (kind.coordinateSystem) out = {kind.coordinateSystem->step};
        else if (kind.face) out = {ctx.creatorOf(kind.face->face.body), stepOfName(kind.face->face.face)};
        // The bodies and parts its projections take (none without projections).
        for (auto& step : projectionNeeds(f, ctx)) out.push_back(std::move(step));
        return out;
    }

    // The key of a sketch on an origin plane is exactly what it always was, so the mesh keys of existing documents stay the
    // same. A sketch on a body face adds what it resolved from the body before it: the frame and the projected geometry as
    // exact numbers, or why the plane was not found.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::SketchFeature>(feature);
        StepKey k;
        k.text = "sketch\n" + protocol::toJsonValue(f.plane).dump() + "\n" + protocol::toJsonValue(f.sketch).dump();
        // Projections are in the key only when there are any, so the keys of every earlier sketch stay as they were.
        if (f.projections) k.text += "\nprojections\n" + protocol::toJsonValue(*f.projections).dump();
        auto plane = resolvePlane(f, ctx);
        if (!planeOf(f.plane).origin) {
            if (plane->problem) k.text += "\nunresolved\n" + protocol::toJsonValue(*plane->problem).dump();
            else
                k.text += "\nframe\n" + protocol::toJsonValue(model::toProtocol(plane->frame)).dump() + (plane->turned ? "\nturned" : "") +
                          (plane->projected ? "\nprojected\n" + protocol::toJsonValue(*plane->projected).dump() : std::string());
        }
        // What the projections give from the bodies before the sketch, as exact numbers (only for a sketch that has them).
        resolveProjections(f, ctx, *plane);
        if (plane->projection) k.text += "\nprojected sources\n" + plane->projection->key;
        k.resolved = std::move(plane);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolved) const override {
        const auto& f = as<protocol::SketchFeature>(feature);
        std::unique_ptr<PlaneResolution> own;
        const auto* plane = dynamic_cast<const PlaneResolution*>(resolved);
        if (!plane) {
            own = resolvePlane(f, ctx);
            resolveProjections(f, ctx, *own);
            plane = own.get();
        }
        StepOutcome out;
        auto data = std::make_shared<SketchStepData>();
        const SketchPlaneKind kind = planeOf(f.plane);
        data->earlierRegions = kind.origin != nullptr;
        // Read (and so checked) also when the plane was not found: a broken sketch is a broken document either way.
        // The fixed geometry: the face's edges, and with projections everything they give (the face's edges included).
        const protocol::ProjectedGeometry* projected =
            plane->projection ? &plane->projection->geometry : (plane->projected ? &*plane->projected : nullptr);
        const model::SketchInput read = model::readSketch(f.sketch, ctx.path() + ".sketch", projected);
        if (plane->problem) {
            out.status.problem = plane->problem;
            out.status.state = "error";
        } else if (plane->projection && plane->projection->fails) {
            out.status.problem = plane->projection->problem;
            out.status.state = "error";
        } else {
            data->frame = plane->frame;
            out.status.frame = model::toProtocol(plane->frame);
            if (projected) out.status.projected = *projected;
            sketch::SolveOptions options;
            options.diagnose = false;  // the rebuild needs the geometry, not the element states
            options.cancelled = ctx.cancelled();
            // The own geometry passed checkSketchLimits with the document; a limit the solver still finds can only come from the
            // projected geometry (resolvePlane holds it to its limits, so this is a safety net): it fails this step, never the rebuild.
            std::optional<sketch::SolveResult> solved;
            try {
                solved = sketch::solve(read.sketch, options);
            } catch (const sketch::SketchLimitError& e) {
                // Every other limit of the own geometry fails the document check before the rebuild.
                if (e.which() != "projectedGeometry" && e.which() != "modelExtent")
                    throw EngineError(protocol::err::kLimitExceeded, ctx.path() + ".sketch: " + e.what()).withLimit(e.limit());
                const bool count = e.which() == "projectedGeometry";
                out.status.problem = makeProblem(count ? protocol::problem::kProjectedTooMany : protocol::problem::kExtentExceeded,
                                                 "Sketch " + f.id + ": " + e.what(), {f.id});
                out.status.problem->values = std::map<std::string, double>{{count ? "count" : "extent", e.actual()}, {"allowed", e.allowed()}};
            } catch (const sketch::SketchError& e) {
                throw EngineError(protocol::err::kBadDocument, ctx.path() + ".sketch: " + e.what());
            }
            if (solved) out.status.problem = solveProblem(*solved);
            if (solved && solved->status == sketch::SolveStatus::Solved) {
                const sketch::SolveResult& r = *solved;
                data->usable = true;
                data->solved = r.geometry;
                // Projected ellipses and splines bound regions like projected arcs (none: the regions are exactly as before).
                const std::optional<sketch::Sketch> withCurves = withProjectedCurves(r.geometry, projected);
                data->profiles = model::findRegions(withCurves ? *withCurves : r.geometry, read.arcs, ctx.cancelled());
                if (plane->turned && kind.construction) {
                    out.status.problem = makeProblem(protocol::problem::kSketchPlaneTurned,
                                                     "Sketch " + f.id + ": the construction plane " + kind.construction->step +
                                                         " has turned so far that the stored up direction lies along its normal; the sketch axes were chosen "
                                                         "again as for a new sketch. Choose the sketch plane again to keep them.",
                                                     {kind.construction->step});
                } else if (plane->turned && kind.face) {
                    const auto& face = kind.face->face;
                    out.status.problem = makeProblem(protocol::problem::kSketchPlaneTurned,
                                                     "Sketch " + f.id + ": the face " + face.face + " of body " + face.body +
                                                         " has turned so far that the stored up direction lies along its normal; the sketch axes were chosen "
                                                         "again as for a new sketch. Choose the sketch plane again to keep them.",
                                                     {face.body, face.face});
                } else if (plane->projection && plane->projection->problem) {
                    // A projection that gave nothing or only part of it: the sketch is solved without what is missing.
                    out.status.problem = plane->projection->problem;
                } else if (auto lost = lostProblem(read, "Sketch " + f.id)) {
                    out.status.problem = std::move(lost);
                }
                out.status.state = out.status.problem ? "warning" : "ok";
            } else {
                out.status.state = "error";
            }
        }
        out.data = std::move(data);
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(sketch, hc::features::SketchKind)
