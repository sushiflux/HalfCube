// The pattern step of the timeline: copies of bodies (source "bodies") or of the tool bodies of earlier steps
// (source "steps": what an extrusion, a revolution ... made before it was joined or cut), laid out in rows (rectangular), around an
// axis (circular) or along a path, and combined by the step's operation (features/body_operation.hpp): newBody makes one body per
// copy, join fuses the copies into a body, cut and intersect use them all. Where the copies go is features/pattern_ops.hpp; the
// copies themselves, their names (<source name>@<step>.<place>) and checks, and the operation are the shared copy helper
// features/replicate.hpp. Rows and the circular layout take a progression (sizes, distances and the radius changing evenly from place
// to place, pattern_ops.hpp); its copies are scaled about the centre of the sources.
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/pattern_ops.hpp"
#include "features/replicate.hpp"
#include "features/thread_copies.hpp"

#include <Standard_Failure.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Pnt.hxx>

#include <algorithm>
#include <cmath>
#include <map>
#include <memory>
#include <optional>
#include <set>
#include <string>
#include <vector>

namespace hc::features {

namespace {

// What key() resolved and build() reuses: the references as the steps before left them.
struct PatternResolved final : Resolved {
    std::optional<ResolvedGeom> direction1, direction2, axis;
    std::optional<ResolvedChain> path;
    thread::ThreadsBefore threads;
};

// The smallest size of a copy in percent of the source (decided 2026-12-03: below 1 % is an error of the field, never clamped).
constexpr double kMinPatternSize = 1.0;

StepOutcome failed(protocol::Problem problem, std::optional<protocol::StepCheck> check = std::nullopt) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    out.status.check = std::move(check);
    return out;
}

// A count as a whole number; the document check refused counts that are not whole, and anything this large never comes to a loop.
std::int64_t whole(const protocol::Scalar& s) { return s.value >= 1e15 ? std::int64_t{1000000000000000} : static_cast<std::int64_t>(s.value); }

// The count of the second direction: count2 with a second direction, else one row.
std::int64_t rowsOf(const protocol::PatternFeature& f) { return f.direction2 && f.count2 ? whole(*f.count2) : 1; }

SkippedPlaces skippedOf(const protocol::PatternFeature& f) {
    SkippedPlaces out;
    if (f.skipped)
        for (const protocol::PatternPlace& p : *f.skipped) out.insert({p.index1, p.index2.value_or(0)});
    return out;
}

// Every copy the step makes, of every object together (as a double: the counts of a document are not yet known to be small).
double copiesOf(const protocol::PatternFeature& f) {
    const double places = f.count1.value * (f.direction2 && f.count2 ? f.count2->value : 1.0);
    const double skipped = f.skipped ? static_cast<double>(f.skipped->size()) : 0.0;
    return (places - 1.0 - skipped) * static_cast<double>(f.objects.size());
}

// The bodies the components list as created by the step, in the order of the component lists.
std::vector<std::string> listedFor(const protocol::HalfCubeDocument& doc, const std::string& step) {
    std::vector<std::string> out;
    for (const protocol::Component& c : doc.components)
        for (const protocol::Body& b : c.bodies)
            if (b.createdBy == step) out.push_back(b.id);
    return out;
}

// The words of a reference field that only some layouts take.
std::string onlyWith(const std::string& field) {
    if (field == "axis") return "a circular";
    if (field == "path") return "a path";
    return "a rectangular";
}

class PatternKind final : public FeatureKind {
public:
    const char* type() const override { return "pattern"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::PatternFeature>(feature);
        const auto at = [&](const std::string& field) { return where + "." + field + " (" + f.id + ")"; };
        checkObjects(f.source, f.objects, scan, where + ".objects", f.id);
        if (f.layout != "rectangular" && f.layout != "circular" && f.layout != "path")
            scan.bad(at("layout") + " is \"" + f.layout + "\"; a pattern is rectangular, circular or path.");
        const bool rows = f.layout == "rectangular";
        const bool circular = f.layout == "circular";
        const bool path = f.layout == "path";

        // Which references each layout takes.
        const auto need = [&](bool present, bool wanted, const std::string& field) {
            if (wanted && !present) scan.bad(at(field) + " is missing; a " + f.layout + " pattern needs it.");
            if (!wanted && present) scan.bad(at(field) + " is only allowed with " + onlyWith(field) + " pattern, not with a " + f.layout + " one.");
        };
        need(f.direction1.has_value(), rows, "direction1");
        if (f.direction2 && f.layout != "rectangular") scan.bad(at("direction2") + " is only allowed with a rectangular pattern, not with a " + f.layout + " one.");
        need(f.axis.has_value(), circular, "axis");
        need(f.path.has_value(), path, "path");
        if (f.direction1) checkGeomRef(*f.direction1, GeomWant::Axis, scan, where + ".direction1", f.id);
        if (f.direction2) checkGeomRef(*f.direction2, GeomWant::Axis, scan, where + ".direction2", f.id);
        if (f.axis) checkGeomRef(*f.axis, GeomWant::Axis, scan, where + ".axis", f.id);
        if (f.path) checkGeomRefs(*f.path, GeomWant::Curve, scan, where + ".path", f.id);
        if (f.orientation && !path) scan.bad(at("orientation") + " is only allowed with a path pattern, not with a " + f.layout + " one.");
        // The progression: sizes in rows and around an axis, the end distance in rows, the radii around an axis.
        for (const auto& [size, field] : {std::pair{&f.sizeStart, "sizeStart"}, std::pair{&f.sizeEnd, "sizeEnd"}}) {
            if (!*size) continue;
            if (path) scan.bad(at(field) + " is only allowed with a rectangular or circular pattern, not with a path one.");
            if (!std::isfinite((*size)->value) || (*size)->value < kMinPatternSize)
                scan.bad(at(field) + " is " + exactNumber((*size)->value) + "; a size is at least " + exactNumber(kMinPatternSize) + " percent of the source.");
        }
        if (f.spacingEnd) {
            if (!rows) scan.bad(at("spacingEnd") + " is only allowed with a rectangular pattern, not with a " + f.layout + " one.");
            if (f.distribution != "spacing") scan.bad(at("spacingEnd") + " is only allowed with the distribution spacing; an extent spreads the places evenly.");
            if (f.spacingEnd->unit != "mm") scan.bad(at("spacingEnd") + " needs the unit mm, got " + f.spacingEnd->unit + ".");
            if (!std::isfinite(f.spacingEnd->value) || f.spacingEnd->value == 0.0 || (f.spacingEnd->value > 0.0) != (f.spacing1.value > 0.0))
                scan.bad(at("spacingEnd") + ".value is " + exactNumber(f.spacingEnd->value) +
                         "; the last distance is a finite number other than 0 with the sign of spacing1 (the places never turn back).");
        }
        for (const auto& [radius, field] : {std::pair{&f.radiusStart, "radiusStart"}, std::pair{&f.radiusEnd, "radiusEnd"}}) {
            if (!*radius) continue;
            if (!circular) scan.bad(at(field) + " is only allowed with a circular pattern, not with a " + f.layout + " one.");
            if ((*radius)->unit != "mm") scan.bad(at(field) + " needs the unit mm, got " + (*radius)->unit + ".");
            if (!std::isfinite((*radius)->value) || (*radius)->value < 0.0) scan.bad(at(field) + ".value is " + exactNumber((*radius)->value) + "; a distance from the axis is at least 0.");
        }

        // The counts: whole numbers of at least 2 (the source's place included).
        const auto count = [&](const protocol::Scalar& s, const char* field) {
            if (!std::isfinite(s.value) || s.value != std::floor(s.value) || s.value < 2.0)
                scan.bad(at(field) + " is " + exactNumber(s.value) + "; a pattern has a whole number of at least 2 places in each direction (the source's place included).");
        };
        count(f.count1, "count1");
        if (f.direction2 && !f.count2) scan.bad(at("count2") + " is missing; a second direction needs its number of places.");
        if (!f.direction2 && f.count2) scan.bad(at("count2") + " is only allowed with a second direction (direction2).");
        if (f.count2) count(*f.count2, "count2");

        // The distances: lengths, or angles around an axis; never 0 (the copies would lie on the source).
        if (f.distribution != "spacing" && f.distribution != "extent") scan.bad(at("distribution") + " is \"" + f.distribution + "\"; it is spacing or extent.");
        const std::string unit = circular ? "deg" : "mm";
        const auto distance = [&](const protocol::Quantity& q, const char* field) {
            if (q.unit != unit) scan.bad(at(field) + " needs the unit " + unit + " in a " + f.layout + " pattern, got " + q.unit + ".");
            if (!std::isfinite(q.value) || q.value == 0.0) scan.bad(at(field) + ".value is " + exactNumber(q.value) + "; the distance between places is a finite number other than 0.");
        };
        distance(f.spacing1, "spacing1");
        if (f.direction2 && !f.spacing2) scan.bad(at("spacing2") + " is missing; a second direction needs its distance.");
        if (!f.direction2 && f.spacing2) scan.bad(at("spacing2") + " is only allowed with a second direction (direction2).");
        if (f.spacing2) distance(*f.spacing2, "spacing2");
        if (circular) {
            // At most one turn: the last place may not reach the source's place again.
            const bool spacing = f.distribution == "spacing";
            const double turn = spacing ? std::abs(f.spacing1.value) * (f.count1.value - 1.0) : std::abs(f.spacing1.value);
            if (spacing ? turn >= 360.0 : turn > 360.0)
                scan.bad(at("spacing1") + ": the places reach " + exactNumber(turn) +
                         " degrees around the axis; a circular pattern covers less than a full turn from the first place to the last (an extent of exactly 360 degrees puts them evenly around).");
        }

        // The places left out: inside the layout, never the source's place, each once.
        const std::int64_t count1 = whole(f.count1), count2 = rowsOf(f);
        if (f.skipped) {
            std::set<std::pair<std::int64_t, std::int64_t>> seen;
            for (std::size_t i = 0; i < f.skipped->size(); ++i) {
                const protocol::PatternPlace& p = (*f.skipped)[i];
                const std::string place = at("skipped[" + std::to_string(i) + "]");
                const std::int64_t i2 = p.index2.value_or(0);
                if (p.index1 >= count1 || i2 >= count2)
                    scan.bad(place + " is the place (" + std::to_string(p.index1) + ", " + std::to_string(i2) + "), which the pattern does not have (" + std::to_string(count1) +
                             " x " + std::to_string(count2) + " places).");
                if (p.index1 == 0 && i2 == 0) scan.bad(place + " is the place of the source (0, 0), which is never left out.");
                if (!seen.insert({p.index1, i2}).second) scan.bad(place + " leaves out the place (" + std::to_string(p.index1) + ", " + std::to_string(i2) + ") twice.");
            }
        }
        const double copies = copiesOf(f);
        if (copies < 1.0) scan.bad(at("skipped") + " leaves out every place but the source's; the pattern would copy nothing.");

        checkBodyOperation(bodyOperationOf(f), scan, where, f.id, true);
        // A new body per copy: the components list exactly that many as created by the step. Beyond the limit the step fails by name
        // (pattern_too_many) and makes nothing, so the count is not asked then.
        if (f.operation == "newBody" && copies >= 1.0 && copies <= static_cast<double>(kMaxPatternCopies)) {
            const std::vector<std::string> listed = listedFor(scan.document(), f.id);
            const auto made = static_cast<std::size_t>(copies);
            if (listed.size() != made)
                scan.bad(where + " (" + f.id + "): Pattern " + f.id + " makes " + std::to_string(made) + " new bodies, but the components list " + std::to_string(listed.size()) +
                         " bodies created by it (" + joined(listed) + ").");
        }
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::PatternFeature>(feature);
        std::vector<std::string> out;
        addObjectNeeds(f.source, f.objects, ctx, out);
        for (const auto* ref : {&f.direction1, &f.direction2, &f.axis})
            if (*ref) addGeomNeeds(**ref, ctx, out);
        if (f.path) addGeomNeeds(*f.path, ctx, out);
        for (std::string& s : bodyOperationNeeds(bodyOperationOf(f), ctx)) out.push_back(std::move(s));
        return out;
    }

    // The key holds every resolved input: the objects as they are now (body states or the keys of their steps), the references as the
    // geometry they resolved to (or why not), the counts, distances, skipped places and orientation, the step id (it is in every name
    // of a copy), and the operation with its targets or, for new bodies, the bodies the copies become.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::PatternFeature>(feature);
        auto resolved = std::make_unique<PatternResolved>();
        *resolved = resolveAll(f, ctx);
        StepKey k;
        k.text = "pattern\n" + f.layout + "\n" + replicaSourcesKey(f.source, f.objects, ctx) + "\n";
        for (const auto& [ref, name] : {std::pair{&resolved->direction1, "direction1"}, std::pair{&resolved->direction2, "direction2"}, std::pair{&resolved->axis, "axis"}})
            if (*ref) k.text += std::string(name) + " " + (*ref)->key + "\n";
        if (resolved->path) k.text += "path " + resolved->path->key + "\n";
        k.text += "count " + exactNumber(f.count1.value) + " " + (f.count2 ? exactNumber(f.count2->value) : std::string("-")) + "\n" + f.distribution + " " +
                  exactNumber(f.spacing1.value) + " " + (f.spacing2 ? exactNumber(f.spacing2->value) : std::string("-")) + "\norientation " +
                  f.orientation.value_or("identical") + "\nskipped";
        for (const auto& [i, j] : skippedOf(f)) k.text += " " + std::to_string(i) + "." + std::to_string(j);
        const auto orDash = [](const auto& v) { return v ? exactNumber(v->value) : std::string("-"); };
        k.text += "\nprogression " + orDash(f.sizeStart) + " " + orDash(f.sizeEnd) + " " + orDash(f.spacingEnd) + " " + orDash(f.radiusStart) + " " + orDash(f.radiusEnd);
        k.text += "\n" + f.id + "\n" + bodyOperationKey(bodyOperationOf(f), ctx);
        if (f.operation == "newBody") k.text += "\nbodies " + joined(createdBodies(bodyOperationOf(f), ctx, f.id));
        k.reportOnly = resolved->threads.key();
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& f = as<protocol::PatternFeature>(feature);
        const std::string what = "Pattern " + f.id;
        const PatternLayout layout = patternLayoutOf(f.layout);
        const double copies = copiesOf(f);
        if (copies > static_cast<double>(kMaxPatternCopies)) {
            auto p = makeProblem(protocol::problem::kPatternTooMany,
                                 what + " would make " + exactNumber(copies) + " copies; a pattern makes at most " + std::to_string(kMaxPatternCopies) + ".", {f.id});
            p.values = std::map<std::string, double>{{"copies", copies}, {"allowed", static_cast<double>(kMaxPatternCopies)}};
            return failed(std::move(p));
        }

        const auto* given = dynamic_cast<const PatternResolved*>(resolvedIn);
        const PatternResolved refs = given ? *given : resolveAll(f, ctx);
        for (const auto* ref : {&refs.direction1, &refs.direction2, &refs.axis})
            if (*ref && (*ref)->problem) return failed(*(*ref)->problem);
        if (refs.path && refs.path->problem) return failed(*refs.path->problem);

        // The sources, early when the places need their centre (a progression of the size or the radius), else after the places.
        std::optional<ReplicaSources> sources;
        PatternGrowth growth;
        growth.sizeStart = f.sizeStart ? f.sizeStart->value : 100.0;
        growth.sizeEnd = f.sizeEnd ? f.sizeEnd->value : 100.0;
        const bool radial = layout == PatternLayout::Circular && (f.radiusStart || f.radiusEnd);
        std::optional<gp_Pnt> centre;
        // A circular pattern always reports the distance of the centre from its axis (StepStatus.sourceRadius), so the centre is needed.
        const bool circular = layout == PatternLayout::Circular;
        if (circular && !growth.scales() && !radial) {
            sources = gatherReplicaSources(f.source, f.objects, ctx, what);
            if (sources->problem) return failed(std::move(*sources->problem));
            std::vector<TopoDS_Shape> shapes;
            for (const ReplicaSource& src : sources->sources) shapes.push_back(src.shape.shape);
            // Only for the report: a centre the kernel cannot find leaves the field out, the pattern itself does not need it.
            try {
                centre = centreOfShapes(shapes);
            } catch (const Standard_Failure&) {
            }
        }
        if (growth.scales() || radial) {
            sources = gatherReplicaSources(f.source, f.objects, ctx, what);
            if (sources->problem) return failed(std::move(*sources->problem));
            std::vector<TopoDS_Shape> shapes;
            for (const ReplicaSource& src : sources->sources) shapes.push_back(src.shape.shape);
            try {
                centre = centreOfShapes(shapes);
            } catch (const Standard_Failure&) {
                return failed(makeProblem(protocol::problem::kKernelFailed, what + ": the kernel could not find the centre of what it copies.", {f.id}));
            }
            growth.centre = *centre;
        }

        // Where the copies go.
        const SkippedPlaces skipped = skippedOf(f);
        const std::int64_t count1 = whole(f.count1);
        std::vector<PatternSlot> slots;
        switch (layout) {
        case PatternLayout::Rectangular: {
            const gp_Dir d1 = refs.direction1->axis->Direction();
            std::optional<gp_Dir> d2;
            if (refs.direction2) {
                d2 = refs.direction2->axis->Direction();
                if (d1.IsParallel(*d2, 1e-9))
                    return failed(makeProblem(protocol::problem::kPatternDirectionsParallel,
                                              what + ": its two directions are parallel, so the places of the second row would lie on the line of the first.", {f.id}));
            }
            const double step1 = patternStep(f.distribution, f.spacing1.value, count1, false);
            const double step2 = f.spacing2 ? patternStep(f.distribution, f.spacing2->value, rowsOf(f), false) : 0.0;
            const std::optional<double> stepEnd = f.spacingEnd ? std::optional<double>(f.spacingEnd->value) : std::nullopt;
            slots = rectangularSlots(d1, count1, step1, d2, rowsOf(f), step2, skipped, growth, stepEnd);
            break;
        }
        case PatternLayout::Circular: {
            const bool full = f.distribution == "extent" && std::abs(std::abs(f.spacing1.value) - 360.0) < 1e-9;
            std::optional<PatternSpiral> spiral;
            if (radial) {
                spiral.emplace();
                spiral->source = radialPlaceOf(*refs.axis->axis, *centre);
                spiral->radiusStart = f.radiusStart ? f.radiusStart->value : spiral->source.distance;
                spiral->radiusEnd = f.radiusEnd ? f.radiusEnd->value : spiral->radiusStart;
                if (spiral->moves(count1) && !spiral->source.outward)
                    return failed(makeProblem(protocol::problem::kPatternCentreOnAxis,
                                              what + ": the centre of what it copies lies on the axis, so there is no direction to move the copies away from it.", {f.id}));
            }
            slots = circularSlots(*refs.axis->axis, count1, patternStep(f.distribution, f.spacing1.value, count1, full), skipped, growth, spiral);
            break;
        }
        case PatternLayout::Path: {
            const ResolvedChain& chain = *refs.path;
            double step = f.spacing1.value;
            if (f.distribution == "extent") {
                double length = 0.0;
                try {
                    length = chainLength(chain.curves);
                } catch (const Standard_Failure&) {
                    return failed(makeProblem(protocol::problem::kKernelFailed, what + ": the kernel could not measure the length of the path.", {f.id}));
                }
                // The whole length of a closed path puts the places evenly around it.
                const bool full = chain.closed && std::abs(std::abs(f.spacing1.value) - length) <= 1e-6 * std::max(1.0, length);
                step = patternStep(f.distribution, f.spacing1.value, count1, full);
            }
            PathSlots placed = pathSlots(chain.curves, chain.closed, count1, step, f.orientation.value_or("identical") == "path", skipped, what, f.id, ctx.cancelled());
            if (placed.problem) return failed(std::move(*placed.problem));
            slots = std::move(placed.slots);
            break;
        }
        }
        if (slots.empty()) throw EngineError(protocol::err::kInternal, what + ": no place to copy to although the document check counted copies.");

        const bool twoIndices = f.direction2.has_value();
        std::vector<ReplicaPlace> places;
        places.reserve(slots.size());
        for (const PatternSlot& s : slots) {
            ReplicaPlace p;
            p.trsf = s.trsf;
            p.word = copyWord(f.id, slotWord(s.index1, s.index2));
            p.label = slotLabel(s.index1, s.index2, twoIndices);
            p.refs = twoIndices ? std::vector<std::string>{std::to_string(s.index1), std::to_string(s.index2)} : std::vector<std::string>{std::to_string(s.index1)};
            places.push_back(std::move(p));
        }

        if (!sources) {
            sources = gatherReplicaSources(f.source, f.objects, ctx, what);
            if (sources->problem) return failed(std::move(*sources->problem));
        }
        // The check of the document counted places times objects; an object that is a step can hold many solids (all the copies of an
        // earlier pattern), so the limit is asked again with what the sources really hold, before any copy is made.
        if (auto tooMany = replicaCountProblem(sources->sources, places.size(), what, f.id, "copies")) return failed(std::move(*tooMany));
        Replicas replicas = makeReplicas(sources->sources, places, f.id, what, ctx.cancelled());
        if (!replicas.ok()) return failed(std::move(*replicas.problem), std::move(replicas.check));

        const BodyOperationFields op = bodyOperationOf(f);
        const std::vector<ReplicaSource>& copied = sources->sources;
        const DetachedSourceProblem detached = [&](const ReplicaPlace& place, std::size_t source, const protocol::Problem& join) {
            const std::string of = source < copied.size() ? " of " + copied[source].object : std::string();
            auto p = makeProblem(protocol::problem::kPatternOverlapNone,
                                 what + ": the copy" + of + " at " + place.label + " touches neither body " + op.body + " nor a copy before it, so the join would leave separate solids.",
                                 place.refs);
            p.values = join.values;
            return p;
        };
        StepOutcome out = applyReplicas(std::move(replicas), sources->sources.size(), places, op, ctx, {f.id, what, "the copies"}, detached);
        if (circular && centre && (out.status.state == "ok" || out.status.state == "warning"))
            out.status.sourceRadius = radialPlaceOf(*refs.axis->axis, *centre).distance;
        std::vector<std::string> words;
        for (const ReplicaPlace& p : places) words.push_back(p.word);
        thread::reportCopies(out, refs.threads, words, ctx);
        return out;
    }

private:
    static PatternResolved resolveAll(const protocol::PatternFeature& f, const StepContext& ctx) {
        const std::string what = "Pattern " + f.id;
        PatternResolved r;
        if (f.direction1) r.direction1 = resolveGeom(*f.direction1, GeomWant::Axis, ctx, {what, f.id, "direction1"});
        if (f.direction2) r.direction2 = resolveGeom(*f.direction2, GeomWant::Axis, ctx, {what, f.id, "direction2"});
        if (f.axis) r.axis = resolveGeom(*f.axis, GeomWant::Axis, ctx, {what, f.id, "axis"});
        if (f.path) r.path = resolveChain(*f.path, ctx, {what, f.id, "path"});
        r.threads = thread::threadsBefore(f.source, f.objects, thread::targetsOf(f), ctx);
        return r;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(pattern, hc::features::PatternKind)
