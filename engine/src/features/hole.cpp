// The hole step: simple, counterbored and countersunk holes at points of a sketch or at two distances
// from the edges of a planar face, blind or through all, cut into one body. Each hole is a tool body turned from a profile
// (features/hole_ops.hpp) and cut from the body, one after the other (features/combine_many.hpp); the step changes the body it names and ends
// nothing. The standard a size was taken from and the cosmetic thread are stored with the step and change no geometry.
#include "features/body_operation.hpp"
#include "features/combine_many.hpp"
#include "features/combine_ops.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/hole_ops.hpp"
#include "features/kind_stub.hpp"
#include "features/sketch.hpp"
#include "features/thread_copies.hpp"
#include "features/thread_ops.hpp"
#include "model/document.hpp"
#include "model/geometry.hpp"
#include "model/shape_tools.hpp"
#include "naming/resolve.hpp"

#include <TopoDS.hxx>

#include <algorithm>
#include <cmath>
#include <memory>
#include <set>
#include <string>
#include <variant>
#include <vector>

namespace hc::features {

namespace {

using model::detail::dir;

// Where every hole of the step goes, as the steps before left the body and the sketches, or why it cannot be found.
struct Sites {
    std::vector<hole::Site> sites;
    std::optional<protocol::Problem> problem;
    std::string key;
};

// What key() resolved and build() reuses.
struct HoleResolved final : Resolved {
    Sites sites;
};

StepOutcome failed(protocol::Problem problem, std::optional<protocol::StepCheck> check = std::nullopt) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    out.status.check = std::move(check);
    return out;
}

std::string point3(const gp_Pnt& p) { return exactNumber(p.X()) + " " + exactNumber(p.Y()) + " " + exactNumber(p.Z()); }
std::string dir3(const gp_Dir& d) { return exactNumber(d.X()) + " " + exactNumber(d.Y()) + " " + exactNumber(d.Z()); }

// The numbers of the step. The values were checked by check(); an absent field is 0 (and its type does not use it).
hole::Spec specOf(const protocol::HoleFeature& f) {
    hole::Spec s;
    s.holeType = f.holeType;
    s.diameter = f.diameter.value;
    if (f.depth) s.depth = f.depth->value;
    s.throughAll = f.throughAll.has_value();
    if (f.tipAngle) s.tipAngle = f.tipAngle->value;
    if (f.counterboreDiameter) s.counterboreDiameter = f.counterboreDiameter->value;
    if (f.counterboreDepth) s.counterboreDepth = f.counterboreDepth->value;
    if (f.countersinkDiameter) s.countersinkDiameter = f.countersinkDiameter->value;
    if (f.countersinkAngle) s.countersinkAngle = f.countersinkAngle->value;
    return s;
}

// The sketch and the element of a reference that can place a hole: a sketch point, or the centre of a circle or arc of a sketch.
struct SketchPlace {
    const std::string* sketch = nullptr;
    const std::string* element = nullptr;
};

SketchPlace sketchPlaceOf(const protocol::GeomRef& ref) {
    if (const auto* p = std::get_if<protocol::SketchPointGeomRef>(&ref)) return {&p->sketch, &p->point};
    if (const auto* c = std::get_if<protocol::SketchCurveGeomRef>(&ref)) return {&c->sketch, &c->curve};
    return {};
}

Sites resolveSites(const protocol::HoleFeature& f, const StepContext& ctx, const std::string& what) {
    Sites out;
    const auto fail = [&](protocol::Problem p) {
        out.sites.clear();
        out.key = "unresolved " + protocol::toJsonValue(p).dump();
        out.problem = std::move(p);
        return std::move(out);
    };
    const auto target = ctx.body(f.body);
    if (!target) return fail(missingBodyProblem(ctx, f.body, what));

    if (const auto* at = std::get_if<protocol::HoleAtPoints>(&f.placement)) {
        for (std::size_t i = 0; i < at->points.size(); ++i) {
            const protocol::GeomRef& ref = at->points[i];
            const std::string field = "placement.points[" + std::to_string(i) + "]";
            const SketchPlace place = sketchPlaceOf(ref);
            if (!place.sketch)
                return fail(makeProblem(protocol::problem::kReferenceUnsuitable,
                                        what + ": " + field + " is not a point of a sketch. A hole is drilled along the normal of the plane its point lies on, so take a point or the centre of a circle of a sketch.",
                                        {f.id}));
            const ResolvedGeom found = resolveGeom(ref, GeomWant::Point, ctx, {what, f.id, field});
            if (found.problem) return fail(*found.problem);
            const SketchStepData* sketch = ctx.data<SketchStepData>(*place.sketch);
            if (!sketch) throw EngineError(protocol::err::kInternal, what + ": the sketch " + *place.sketch + " of " + field + " has no data although its point was found.");
            hole::Site site;
            site.name = *place.element;
            site.origin = *found.point;
            // The classifier runs here, in key(), outside the build's own catch: a kernel failure is the step's problem, never an internal
            // error of the whole rebuild.
            const hole::DrillWay way = hole::drillWay(target->shape.shape, site.origin, dir(sketch->frame.normal));
            if (!way.direction)
                return fail(makeProblem(protocol::problem::kKernelFailed,
                                        what + ": the kernel could not tell on which side of the sketch plane the body lies at " + field + " (" + way.failure +
                                            "), so the way to drill is unknown.",
                                        {f.id}));
            site.direction = *way.direction;
            site.reference = dir(sketch->frame.u);
            out.sites.push_back(std::move(site));
        }
    } else {
        const auto& on = std::get<protocol::HoleOnFace>(f.placement);
        const GeomSite faceSite{what, f.id, "placement.face"};
        protocol::BodyFaceGeomRef faceRef;
        faceRef.face = on.face;
        const ResolvedGeom plane = resolveGeom(faceRef, GeomWant::Plane, ctx, faceSite);
        if (plane.problem) return fail(*plane.problem);
        const FoundParts face = findBodyParts(f.body, {on.face.face}, naming::RefKind::Face, naming::RefUse::Single, ctx, faceSite);
        if (face.problem) return fail(*face.problem);
        const FoundParts first = findBodyParts(f.body, {on.edge1.edge}, naming::RefKind::Edge, naming::RefUse::Single, ctx, {what, f.id, "placement.edge1"});
        if (first.problem) return fail(*first.problem);
        const FoundParts second = findBodyParts(f.body, {on.edge2.edge}, naming::RefKind::Edge, naming::RefUse::Single, ctx, {what, f.id, "placement.edge2"});
        if (second.problem) return fail(*second.problem);
        const TopoDS_Face solidFace = model::detail::faceInSolid(*face.body, *face.parts.front());
        hole::FacePlace placed = hole::placeOnFace(solidFace, *plane.plane, TopoDS::Edge(first.parts.front()->shape), on.distance1.value, TopoDS::Edge(second.parts.front()->shape),
                                                   on.distance2.value, f.body, on.edge1.edge, on.edge2.edge, what);
        if (placed.problem) return fail(std::move(*placed.problem));
        out.sites.push_back(std::move(*placed.site));
    }
    for (const hole::Site& s : out.sites) out.key += "site " + s.name + " " + point3(s.origin) + " " + dir3(s.direction) + " " + dir3(s.reference) + "\n";
    return out;
}

// The thread is only shown, but one that cannot exist is refused like that of a thread step. Without a stored nominal diameter the hole is the
// minor diameter of the thread.
std::optional<protocol::Problem> threadProblem(const protocol::HoleFeature& f, const std::string& what) {
    if (!f.thread) return std::nullopt;
    const double pitch = f.thread->pitch.value;
    const double major = f.thread->diameter ? f.thread->diameter->value : f.diameter.value + 2.0 * thread::profileDepth(pitch);
    return thread::pitchProblem(what, f.id, major, pitch);
}

class HoleKind final : public FeatureKind {
public:
    const char* type() const override { return "hole"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::HoleFeature>(feature);
        const std::string at = where + " (" + f.id + ")";
        if (const auto* points = std::get_if<protocol::HoleAtPoints>(&f.placement)) {
            checkGeomRefs(points->points, GeomWant::Point, scan, where + ".placement.points", f.id);
            // Two references to one place are two holes in one place: the second would remove nothing.
            std::set<std::string> seen;
            for (std::size_t i = 0; i < points->points.size(); ++i)
                if (!seen.insert(protocol::toJsonValue(points->points[i]).dump()).second)
                    scan.bad(where + ".placement.points[" + std::to_string(i) + "] (" + f.id + ") is listed twice; every hole is placed once.");
        } else {
            const auto& on = std::get<protocol::HoleOnFace>(f.placement);
            checkBodyPart(on.face.body, on.face.face, scan, where + ".placement.face", f.id);
            checkBodyPart(on.edge1.body, on.edge1.edge, scan, where + ".placement.edge1", f.id);
            checkBodyPart(on.edge2.body, on.edge2.edge, scan, where + ".placement.edge2", f.id);
            for (const auto& [path, body] : {std::pair{".placement.face.body", &on.face.body}, std::pair{".placement.edge1.body", &on.edge1.body}, std::pair{".placement.edge2.body", &on.edge2.body}})
                if (*body != f.body) scan.bad(where + path + " (" + f.id + ") is \"" + *body + "\", but the hole is cut into body \"" + f.body + "\"; the face and its edges belong to that body.");
            if (on.edge1.edge == on.edge2.edge) scan.bad(where + ".placement.edge2 (" + f.id + ") is the same edge as edge1; two different edges fix the place of a hole.");
            for (const auto& [name, q] : {std::pair{"distance1", &on.distance1}, std::pair{"distance2", &on.distance2}}) {
                const double v = model::lengthValue(*q, where + ".placement." + name + " (" + f.id + ")");
                model::checkModelExtent(v, where + ".placement." + name + ".value (" + f.id + ")");
                if (v < 0.0) scan.bad(where + ".placement." + name + ".value (" + f.id + ") is " + exactNumber(v) + " mm; a distance from an edge is at least 0.");
            }
        }
        checkChangedBody(f.body, scan, where + ".body", f.id);

        // The numbers: each a length of the model within its extent, the angles in degrees; then the rules between them.
        const auto length = [&](const protocol::Quantity& q, const char* field) {
            const double v = model::lengthValue(q, at + "." + field);
            model::checkModelExtent(v, where + "." + field + ".value (" + f.id + ")");
            return v;
        };
        const auto angle = [&](const protocol::Quantity& q, const char* field) {
            if (q.unit != "deg") scan.bad(where + "." + field + " (" + f.id + ") is an angle and needs the unit deg, got " + q.unit + ".");
            if (!std::isfinite(q.value)) scan.bad(where + "." + field + ".value (" + f.id + ") is not a finite number.");
            return q.value;
        };
        length(f.diameter, "diameter");
        if (f.depth) length(*f.depth, "depth");
        if (f.throughAll && !*f.throughAll) scan.bad(where + ".throughAll (" + f.id + ") is false; leave it out for a blind hole.");
        if (f.tipAngle) angle(*f.tipAngle, "tipAngle");
        if (f.counterboreDiameter) length(*f.counterboreDiameter, "counterboreDiameter");
        if (f.counterboreDepth) length(*f.counterboreDepth, "counterboreDepth");
        if (f.countersinkDiameter) length(*f.countersinkDiameter, "countersinkDiameter");
        if (f.countersinkAngle) angle(*f.countersinkAngle, "countersinkAngle");

        // The fields of a type belong to that type: a counterbore without its depth, or a countersink value on a simple hole, is a
        // document the application wrote wrong.
        const bool bore = f.holeType == "counterbore", sink = f.holeType == "countersink";
        const auto need = [&](bool present, bool wanted, const char* field, const char* owner) {
            if (wanted && !present) scan.bad(where + "." + field + " (" + f.id + ") is missing; a " + f.holeType + " hole needs it.");
            if (!wanted && present) scan.bad(where + "." + field + " (" + f.id + ") is only allowed with the hole type " + owner + ", not with " + f.holeType + ".");
        };
        need(f.counterboreDiameter.has_value(), bore, "counterboreDiameter", "counterbore");
        need(f.counterboreDepth.has_value(), bore, "counterboreDepth", "counterbore");
        need(f.countersinkDiameter.has_value(), sink, "countersinkDiameter", "countersink");
        need(f.countersinkAngle.has_value(), sink, "countersinkAngle", "countersink");
        if (const auto why = hole::specProblem(specOf(f))) scan.bad(at + ": " + *why + ".");

        if (f.thread) {
            const double pitch = length(f.thread->pitch, "thread.pitch");
            if (!(pitch > 0.0)) scan.bad(where + ".thread.pitch.value (" + f.id + ") is " + exactNumber(pitch) + " mm; a pitch is greater than 0.");
            if (f.thread->diameter) {
                const double d = length(*f.thread->diameter, "thread.diameter");
                if (!(d > 0.0)) scan.bad(where + ".thread.diameter.value (" + f.id + ") is " + exactNumber(d) + " mm; a thread diameter is greater than 0.");
            }
            if (f.thread->length) {
                const double l = length(*f.thread->length, "thread.length");
                if (!(l > 0.0)) scan.bad(where + ".thread.length.value (" + f.id + ") is " + exactNumber(l) + " mm; a thread length is greater than 0.");
                if (f.depth && l > f.depth->value) scan.bad(where + ".thread.length.value (" + f.id + ") is " + exactNumber(l) + " mm, more than the depth " + exactNumber(f.depth->value) + " mm of the hole.");
            }
        }
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::HoleFeature>(feature);
        std::vector<std::string> out;
        if (const auto* points = std::get_if<protocol::HoleAtPoints>(&f.placement)) {
            addGeomNeeds(points->points, ctx, out);
        } else {
            const auto& on = std::get<protocol::HoleOnFace>(f.placement);
            addPartNeeds(on.face.body, on.face.face, ctx, out);
            addPartNeeds(on.edge1.body, on.edge1.edge, ctx, out);
            addPartNeeds(on.edge2.body, on.edge2.edge, ctx, out);
        }
        out.push_back(ctx.creatorOf(f.body));
        return out;
    }

    // The key holds the numbers of the holes, where each one goes (the resolved places and directions, or why not) and the state of the
    // body they are cut into. The standard and a cosmetic thread that fits are no part of it: they change no geometry.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::HoleFeature>(feature);
        const std::string what = "Hole " + f.id;
        auto resolved = std::make_unique<HoleResolved>();
        resolved->sites = resolveSites(f, ctx, what);
        const auto number = [](const std::optional<protocol::Quantity>& q) { return q ? exactNumber(q->value) : std::string("-"); };
        StepKey k;
        k.text = "hole\n" + f.id + "\n" + f.body + "\n" + ctx.stateKey(f.body) + "\n" + f.holeType + "\n" + exactNumber(f.diameter.value) + "\n" + number(f.depth) + "\n" +
                 (f.throughAll ? "through" : "blind") + "\n" + number(f.tipAngle) + "\n" + number(f.counterboreDiameter) + "\n" + number(f.counterboreDepth) + "\n" +
                 number(f.countersinkDiameter) + "\n" + number(f.countersinkAngle) + "\n" + resolved->sites.key;
        // The cosmetic thread changes no geometry and stays out of the mesh key; it changes what the step reports (StepStatus.threads). One that
        // is refused leaves no holes, and the steps that copy them must see that, so it makes another key.
        if (threadProblem(f, what)) k.text += "\nthread refused";
        if (f.thread) k.reportOnly = std::string("thread ") + protocol::toJsonValue(*f.thread).dump();
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& f = as<protocol::HoleFeature>(feature);
        const std::string what = "Hole " + f.id;
        const auto* known = dynamic_cast<const HoleResolved*>(resolvedIn);
        const Sites sites = known ? known->sites : resolveSites(f, ctx, what);
        if (sites.problem) return failed(*sites.problem);
        if (auto problem = threadProblem(f, what)) return failed(std::move(*problem));
        const auto target = ctx.body(f.body);
        if (!target) throw EngineError(protocol::err::kInternal, what + ": body " + f.body + " vanished between resolving and building.");

        const hole::Spec spec = specOf(f);
        const auto labelOf = [&](std::size_t i) {
            const hole::Site& site = sites.sites[i];
            return what + (sites.sites.size() > 1 || site.name != "face" ? " (hole at " + site.name + ")" : std::string());
        };
        // The tools up to the first that cannot be made. What is wrong with it is said only when every hole before it could be cut: a problem
        // belongs to the first hole that has one.
        std::vector<model::BodyShape> tools;
        std::optional<StepOutcome> noTool;
        for (std::size_t i = 0; i < sites.sites.size() && !noTool; ++i) {
            const hole::Site& site = sites.sites[i];
            const std::string label = labelOf(i);
            // A hole through all reaches past the far side of the body as it was before the step, so every hole is as long as the others.
            const double through = spec.throughAll ? hole::throughLength(target->shape.shape, site, spec) : 0.0;
            hole::ToolBuild built = hole::buildTool(spec, site, through, f.id, label, ctx.cancelled());
            if (!built.body) {
                noTool = failed(built.problem ? *built.problem : makeProblem(protocol::problem::kKernelFailed, label + ": the tool of the hole could not be built."));
                break;
            }
            const ToolCheck toolCheck = checkTool(*built.body, built.expect, label, ctx.cancelled());
            if (toolCheck.problem) noTool = failed(*toolCheck.problem, toolCheck.check);
            else if (const auto reach = model::extentBeyondLimit(built.body->shape)) noTool = failed(extentProblem(label, f.id, *reach));
            else tools.push_back(std::move(*built.body));
        }
        InTurn cut = combineInTurn(target->shape, tools, CombineOp::Cut, Misses::Stop, [&](std::size_t i) {
            ctx.nextPiece();
            CombineParams p;
            p.step = f.id;
            p.targetId = f.body;
            p.label = labelOf(i) + " (cut from body " + f.body + ")";
            p.toolWhat = "the hole";
            p.cancelled = ctx.cancelled();
            return p;
        }, ctx.inTurn());
        if (cut.problem) return failed(std::move(*cut.problem), std::move(cut.check));
        if (cut.stoppedAt)
            return failed(makeProblem(protocol::problem::kCutMisses,
                                      labelOf(*cut.stoppedAt) + ": the hole does not reach into body " + f.body +
                                          ", so it would remove nothing; move the hole onto the body or check which way it is drilled.",
                                      {f.body}),
                          std::move(cut.check));
        if (noTool) return std::move(*noTool);
        if (!cut.body) throw EngineError(protocol::err::kInternal, what + ": no hole was cut and none failed.");
        model::BodyShape current = std::move(*cut.body);
        if (const auto reach = model::extentBeyondLimit(current.shape)) return failed(extentProblem(what, f.body, *reach));

        StepOutcome out;
        out.status.state = "ok";
        out.status.check = std::move(cut.check);
        out.together = cut.together;
        out.bodies.emplace_back(f.body, std::move(current));
        // The tools of the holes, for patterns and mirrors of this step.
        auto data = std::make_shared<ToolBodyData>();
        data->operation = "cut";
        data->tool = std::move(tools.front());
        for (std::size_t i = 1; i < tools.size(); ++i) data->moreTools.push_back(std::move(tools[i]));
        if (f.thread) out.status.threads = threadsOf(f, sites, out.bodies.front().second, ctx.cancelled(), data->threads);
        out.data = std::move(data);
        return out;
    }

private:
    // Where the cosmetic thread of each hole lies (StepStatus.threads, in the order of the holes), for the view that draws it: on the wall
    // <step>:hole:<point>:wall of the finished body, an inner thread from the mouth of the hole into it, over thread.length or the whole
    // wall. A wall in pieces, because the hole goes through something open, has one thread from the first piece to the last, by the name the pieces
    // have in common: a tap goes through all of them. onFaces: the same for the steps that copy the holes.
    static std::vector<protocol::ThreadGeometry> threadsOf(const protocol::HoleFeature& f, const Sites& sites, const model::BodyShape& body, const CancelCheck& cancelled,
                                                           std::vector<FaceThread>& onFaces) {
        std::vector<protocol::ThreadGeometry> out;
        const naming::NameIndex faces(body.faces);
        for (const hole::Site& site : sites.sites) {
            const std::string wall = f.id + ":hole:" + site.name + ":wall";
            const naming::Resolution found = faces.resolve(wall, naming::RefUse::Set);
            if (!found.found() || found.parts.empty()) continue;
            const bool pieces = found.parts.size() > 1;
            // Faces that took the wall up (another one went on in it) are no pieces of it: which part of them is the hole is not known.
            if (pieces && !std::all_of(found.parts.begin(), found.parts.end(), [&](const model::Named* n) { return naming::isPieceOf(n->name, wall); })) continue;
            const TopoDS_Face face = model::detail::faceInSolid(body, *found.parts.front());
            std::vector<thread::CylinderFace> cylinders;
            for (const model::Named* n : found.parts)
                if (const auto c = thread::cylinderFace(model::detail::faceInSolid(body, *n))) cylinders.push_back(*c);
            if (cylinders.size() != found.parts.size()) continue;
            const thread::CylinderFace cylinder = thread::spanOf(cylinders);
            thread::ThreadInput in;
            in.what = "Hole " + f.id;
            in.step = f.id;
            in.body = f.body;
            in.face = wall;
            in.found = pieces ? wall : found.parts.front()->name;
            in.pitch = f.thread->pitch.value;
            if (f.thread->diameter) in.diameter = f.thread->diameter->value;
            in.internal = true;
            in.cancelled = cancelled;
            if (f.thread->length) {
                // The thread starts at the mouth: the end of the wall nearer the entry of the hole.
                const double startDepth = gp_Vec(site.origin, cylinder.start).Dot(gp_Vec(site.direction));
                const gp_Pnt otherEnd = cylinder.start.Translated(gp_Vec(cylinder.direction) * cylinder.length);
                in.full = false;
                in.length = f.thread->length->value;
                in.reversed = gp_Vec(site.origin, otherEnd).Dot(gp_Vec(site.direction)) < startDepth;
            }
            thread::ThreadOutcome placed = thread::placeOn(cylinder, in);
            if (!placed.geometry) continue;
            const std::optional<double> length = f.thread->length ? std::optional<double>(f.thread->length->value) : std::nullopt;
            onFaces.push_back(thread::faceThreadOf(wall, face, *placed.geometry, length));
            out.push_back(std::move(*placed.geometry));
        }
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(hole, hc::features::HoleKind)
