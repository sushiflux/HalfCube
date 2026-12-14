// The 3D curve step of the timeline: a fixed curve in space that later steps take whole as a path or a rail
// (Curve3dGeomRef: sweep, pipe, loft). It makes no body and has no constraints of its own; it stays linked to what it is made of and is
// worked out again at every rebuild:
//
//   intersection   where two surfaces meet: a plane (origin, construction, coordinate system), a face or a whole body on each side
//   projection     sketch curves laid onto faces, along their sketch's normal or perpendicular to the faces
//   edges          a chain of body edges and sketch curves in the order the user chose them (the rules of a sweep path)
//   points         a smooth curve through points in order, open or closed
//
// Faces and edges are found by their persistent names at every rebuild (features/geom_ref.hpp, never guessed); a source that is gone fails the
// step by name (reference_lost, reference_ambiguous, upstream_failed), and every step on the curve fails with upstream_failed. The pieces carry
// names that follow what they are made of (features/curve3d_ops.hpp), so the faces a sweep along the curve names after them keep their names
// when something before changes. What the step publishes: Curve3dStepData (later steps) and StepStatus.curve (the view).
#include "features/curve3d_data.hpp"
#include "features/curve3d_ops.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/sketch.hpp"
#include "model/shape_tools.hpp"

#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>

#include <memory>
#include <string>
#include <variant>
#include <vector>

namespace hc::features {

namespace {

using protocol::Curve3dFeature;

// A surface reference of an intersection as the GeomRef of the same kind (the variants are the same types), so the shared checks and
// resolvers of geom_ref.hpp serve it; nothing for a whole body.
std::optional<protocol::GeomRef> asGeomRef(const protocol::Curve3dSurfaceRef& s) {
    return std::visit(
        [](const auto& r) -> std::optional<protocol::GeomRef> {
            using R = std::decay_t<decltype(r)>;
            if constexpr (std::is_same_v<R, protocol::WholeBodyRef>) return std::nullopt;
            else return protocol::GeomRef(r);
        },
        s);
}

const protocol::BodyFaceGeomRef* faceOf(const protocol::Curve3dSurfaceRef& s) { return std::get_if<protocol::BodyFaceGeomRef>(&s); }
const protocol::WholeBodyRef* bodyOf(const protocol::Curve3dSurfaceRef& s) { return std::get_if<protocol::WholeBodyRef>(&s); }

// A surface that is a plane (not a face, not a body): its references give a plane, which the document can tell without building.
bool isPlane(const protocol::Curve3dSurfaceRef& s) { return !faceOf(s) && !bodyOf(s); }

// What key() resolved and build() takes: the inputs of the curve, or the first problem.
struct Curve3dResolved final : Resolved {
    std::optional<protocol::Problem> problem;
    std::string key;
    // intersection
    curve3d::Surface first, second;
    // projection
    std::vector<curve3d::Source> sources;
    std::vector<curve3d::NamedFace> faces;
    // edges
    ResolvedChain chain;
    // points
    std::vector<gp_Pnt> points;
};

StepOutcome failedStep(protocol::Problem problem) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    return out;
}

class Curve3dKind final : public FeatureKind {
public:
    const char* type() const override { return kCurve3dStepType; }
    // A curve, no body: its key does not depend on the display accuracy.
    bool buildsBodies() const override { return false; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<Curve3dFeature>(feature);
        const std::string at = where + ".definition";
        std::visit(
            [&](const auto& d) {
                using D = std::decay_t<decltype(d)>;
                if constexpr (std::is_same_v<D, protocol::Curve3dIntersectionDefinition>) {
                    checkSurface(d.first, scan, at + ".first", f.id);
                    checkSurface(d.second, scan, at + ".second", f.id);
                    if (isPlane(d.first) && isPlane(d.second))
                        scan.bad(at + " (" + f.id + ") cuts a plane with a plane; an intersection curve needs a face or a body on at least one side.");
                } else if constexpr (std::is_same_v<D, protocol::Curve3dProjectionDefinition>) {
                    if (d.curves.empty()) scan.bad(at + ".curves (" + f.id + ") is empty; a projection needs at least one sketch curve.");
                    for (std::size_t i = 0; i < d.curves.size(); ++i) {
                        const std::string w = at + ".curves[" + std::to_string(i) + "]";
                        if (!std::holds_alternative<protocol::SketchCurveGeomRef>(d.curves[i])) scan.bad(w + " (" + f.id + ") is no sketch curve; a projection lays curves of sketches onto faces.");
                        checkGeomRef(d.curves[i], GeomWant::Curve, scan, w, f.id);
                    }
                    if (d.faces.empty()) scan.bad(at + ".faces (" + f.id + ") is empty; a projection needs at least one face.");
                    for (std::size_t i = 0; i < d.faces.size(); ++i) {
                        const std::string w = at + ".faces[" + std::to_string(i) + "]";
                        const auto* face = std::get_if<protocol::BodyFaceGeomRef>(&d.faces[i]);
                        if (!face) scan.bad(w + " (" + f.id + ") is no face of a body; a projection lays curves onto faces.");
                        checkBodyPart(face->face.body, face->face.face, scan, w + ".face", f.id);
                    }
                    if (d.direction != "sketch" && d.direction != "normal")
                        scan.bad(at + ".direction (" + f.id + ") is \"" + d.direction + "\", expected sketch or normal.");
                } else if constexpr (std::is_same_v<D, protocol::Curve3dEdgesDefinition>) {
                    checkGeomRefs(d.edges, GeomWant::Curve, scan, at + ".edges", f.id);
                } else {
                    static_assert(std::is_same_v<D, protocol::Curve3dPointsDefinition>, "a curve3d definition without a check");
                    const bool closed = d.closed.value_or(false);
                    checkGeomRefs(d.points, GeomWant::Point, scan, at + ".points", f.id, closed ? 3 : 2);
                }
            },
            f.definition);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<Curve3dFeature>(feature);
        std::vector<std::string> out;
        std::visit(
            [&](const auto& d) {
                using D = std::decay_t<decltype(d)>;
                if constexpr (std::is_same_v<D, protocol::Curve3dIntersectionDefinition>) {
                    for (const protocol::Curve3dSurfaceRef* s : {&d.first, &d.second}) {
                        if (const auto* b = bodyOf(*s)) out.push_back(ctx.creatorOf(b->body));
                        else addGeomNeeds(*asGeomRef(*s), ctx, out);
                    }
                } else if constexpr (std::is_same_v<D, protocol::Curve3dProjectionDefinition>) {
                    addGeomNeeds(d.curves, ctx, out);
                    addGeomNeeds(d.faces, ctx, out);
                } else if constexpr (std::is_same_v<D, protocol::Curve3dEdgesDefinition>) {
                    addGeomNeeds(d.edges, ctx, out);
                } else {
                    addGeomNeeds(d.points, ctx, out);
                }
            },
            f.definition);
        return out;
    }

    // The definition as stored and what it resolved at this point of the rebuild (planes, faces by the state of their body, curves,
    // points), so a change before the step that moves what it uses rebuilds it, and nothing else does. Name, eye and component are not in it.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<Curve3dFeature>(feature);
        auto resolved = resolve(f, ctx);
        StepKey k;
        k.text = std::string(kCurve3dStepType) + "\n" + protocol::toJsonValue(f.definition).dump() + "\n" + resolved->key;
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& f = as<Curve3dFeature>(feature);
        const std::string what = whatOf(f);
        std::unique_ptr<Curve3dResolved> own;
        const auto* r = dynamic_cast<const Curve3dResolved*>(resolvedIn);
        if (!r) {
            own = resolve(f, ctx);
            r = own.get();
        }
        if (r->problem) return failedStep(*r->problem);

        curve3d::Outcome made = std::visit(
            [&](const auto& d) -> curve3d::Outcome {
                using D = std::decay_t<decltype(d)>;
                if constexpr (std::is_same_v<D, protocol::Curve3dIntersectionDefinition>) {
                    return curve3d::intersect(r->first, r->second, f.id, what, ctx.cancelled());
                } else if constexpr (std::is_same_v<D, protocol::Curve3dProjectionDefinition>) {
                    return curve3d::project(r->sources, r->faces, d.direction == "sketch", f.id, what, ctx.cancelled());
                } else if constexpr (std::is_same_v<D, protocol::Curve3dEdgesDefinition>) {
                    // The chain as the user chose it, link by link: each link one piece named after what it is.
                    curve3d::Outcome out;
                    curve3d::Made chain;
                    chain.chains = 1;
                    chain.starts = {0};
                    chain.closed = r->chain.closed;
                    std::vector<curve3d::LinkSource> links;
                    for (const ChainCurve& c : r->chain.curves) links.push_back({c.name, c.body, c.sketch, c.curve3d});
                    const std::vector<std::string> names = curve3d::linkPieceNames(f.id, links);
                    for (std::size_t i = 0; i < names.size(); ++i) chain.pieces.push_back({names[i], r->chain.curves[i].edge});
                    out.curve = std::move(chain);
                    return out;
                } else {
                    return curve3d::throughPoints(r->points, d.closed.value_or(false), f.id, what);
                }
            },
            f.definition);
        if (!made.curve) return failedStep(std::move(*made.problem));

        StepOutcome out;
        out.status.state = "ok";
        out.status.curve = curve3d::shapeOf(*made.curve);
        auto data = std::make_shared<Curve3dStepData>();
        data->pieces = std::move(made.curve->pieces);
        data->chains = made.curve->chains;
        data->closed = made.curve->closed;
        out.data = std::move(data);
        return out;
    }

private:
    static std::string whatOf(const Curve3dFeature& f) { return "3D curve " + f.id; }

    static void checkSurface(const protocol::Curve3dSurfaceRef& s, DocumentScan& scan, const std::string& where, const std::string& step) {
        if (const auto* b = bodyOf(s)) {
            if (!scan.created(b->body)) scan.bad(where + " (" + step + ") names the body \"" + b->body + "\", which no earlier step of the timeline creates.");
            return;
        }
        if (const auto* face = faceOf(s)) {
            checkBodyPart(face->face.body, face->face.face, scan, where + ".face", step);
            return;
        }
        checkGeomRef(*asGeomRef(s), GeomWant::Plane, scan, where, step);
    }

    // One side of an intersection at this point of the rebuild: the plane, the named face, or every face of the body with its name.
    static curve3d::Surface resolveSurface(const protocol::Curve3dSurfaceRef& s, const StepContext& ctx, const GeomSite& site, std::optional<protocol::Problem>& problem,
                                           std::string& key) {
        curve3d::Surface out;
        if (const auto* b = bodyOf(s)) {
            const auto state = ctx.body(b->body);
            if (!state) {
                problem = missingBodyProblem(ctx, b->body, site.what);
                return out;
            }
            for (const model::Named& face : state->shape.faces) out.faces.push_back({face.name, model::detail::faceInSolid(state->shape, face)});
            key += "body " + b->body + " " + ctx.stateKey(b->body) + "\n";
            return out;
        }
        if (const auto* face = faceOf(s)) {
            GeomSite at = site;
            at.field += ".face";
            FoundParts found = findBodyPart(face->face.body, face->face.face, naming::RefKind::Face, naming::RefUse::Single, ctx, at);
            if (found.problem) {
                problem = std::move(found.problem);
                return out;
            }
            out.faces.push_back({face->face.face, model::detail::faceInSolid(*found.body, *found.parts.front())});
            key += "face " + face->face.body + " " + face->face.face + " " + ctx.stateKey(face->face.body) + "\n";
            return out;
        }
        const ResolvedGeom g = resolveGeom(*asGeomRef(s), GeomWant::Plane, ctx, site);
        key += g.key + "\n";
        if (g.problem) {
            problem = g.problem;
            return out;
        }
        out.plane = *g.plane;
        return out;
    }

    static std::unique_ptr<Curve3dResolved> resolve(const Curve3dFeature& f, const StepContext& ctx) {
        auto out = std::make_unique<Curve3dResolved>();
        const std::string what = whatOf(f);
        const auto site = [&](const std::string& field) { return GeomSite{what, f.id, "definition." + field}; };
        std::visit(
            [&](const auto& d) {
                using D = std::decay_t<decltype(d)>;
                if constexpr (std::is_same_v<D, protocol::Curve3dIntersectionDefinition>) {
                    out->first = resolveSurface(d.first, ctx, site("first"), out->problem, out->key);
                    if (!out->problem) out->second = resolveSurface(d.second, ctx, site("second"), out->problem, out->key);
                } else if constexpr (std::is_same_v<D, protocol::Curve3dProjectionDefinition>) {
                    const ResolvedCurves curves = resolveCurves(d.curves, ctx, site("curves"));
                    out->key += curves.key + "\n";
                    if (curves.problem) {
                        out->problem = curves.problem;
                        return;
                    }
                    for (std::size_t i = 0; i < curves.curves.size(); ++i) {
                        const ResolvedCurve& c = curves.curves[i];
                        const auto* sketch = ctx.data<SketchStepData>(c.sketch);
                        if (!sketch) throw EngineError(protocol::err::kInternal, what + ": the sketch " + c.sketch + " of a projected curve was not built before it.");
                        const model::Vec3d n = sketch->frame.normal;
                        out->sources.push_back({c.sketch + "/" + c.name, *c.edge, gp_Dir(n.x, n.y, n.z)});
                        out->key += "normal " + exactNumber(n.x) + " " + exactNumber(n.y) + " " + exactNumber(n.z) + "\n";
                    }
                    for (std::size_t i = 0; i < d.faces.size(); ++i) {
                        const auto& face = std::get<protocol::BodyFaceGeomRef>(d.faces[i]);
                        GeomSite at = site("faces[" + std::to_string(i) + "].face");
                        FoundParts found = findBodyPart(face.face.body, face.face.face, naming::RefKind::Face, naming::RefUse::Single, ctx, at);
                        if (found.problem) {
                            out->problem = std::move(found.problem);
                            out->key += "unresolved " + protocol::toJsonValue(*out->problem).dump();
                            return;
                        }
                        out->faces.push_back({face.face.face, model::detail::faceInSolid(*found.body, *found.parts.front())});
                        out->key += "face " + face.face.body + " " + face.face.face + " " + ctx.stateKey(face.face.body) + "\n";
                    }
                } else if constexpr (std::is_same_v<D, protocol::Curve3dEdgesDefinition>) {
                    out->chain = resolveChain(d.edges, ctx, site("edges"));
                    out->key += out->chain.key;
                    if (out->chain.problem) out->problem = out->chain.problem;
                } else {
                    for (std::size_t i = 0; i < d.points.size(); ++i) {
                        const ResolvedGeom g = resolveGeom(d.points[i], GeomWant::Point, ctx, site("points[" + std::to_string(i) + "]"));
                        out->key += g.key + "\n";
                        if (g.problem) {
                            out->problem = g.problem;
                            return;
                        }
                        out->points.push_back(*g.point);
                    }
                }
            },
            f.definition);
        if (out->problem && out->key.find("unresolved") == std::string::npos) out->key += "unresolved " + protocol::toJsonValue(*out->problem).dump();
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(curve3d, hc::features::Curve3dKind)
