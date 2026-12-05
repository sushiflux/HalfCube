// The scale step of the timeline: bodies scaled about a point, evenly (one factor) or by one factor per axis. Each body
// keeps its id and is changed in place; its faces, edges and vertices keep their names (a scaling gives every part exactly one image and
// removes none, so no part is made that a name must be found for).
//
// The kernel side is features/transform_ops.hpp: an even scaling is a similarity (BRepBuilderAPI_Transform), which keeps every
// plane, cylinder, sphere and straight edge as it is. A scaling by a different factor per axis is an affine map the kernel can only do on
// B-spline geometry (BRepBuilderAPI_GTransform): the faces and edges of the result are B-splines, and the volume stays exact (scale_test.cpp holds
// it to a relative 1e-9 on the step's own volume check), but a plane is no plane any more, so a later step could not sketch on it or extrude it. flattenPlanarFaces (features/planar_faces.hpp)
// gives the faces that are flat their plane again, in place (the same faces and edges, so the names stay). Curved faces and every edge stay
// B-splines; the manual names that limit.
//
// The result must lie within the model extent (maxModelExtentMm). It is known before the kernel runs: scaling is axis-aligned, so the box of the
// body scales to the box of the result, and a step that would leave the extent fails with extent_exceeded without a kernel call (modifyBody
// checks the finished shape too).
//
// The factors are above 0 (a negative one would mirror the body, which is no scaling) and at least kMinScaleFactor: below that a body of a
// normal size is smaller than the kernel can tell from a point. The app's rules (document/kinds/scale.ts) say the same.
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/modify_body.hpp"
#include "features/planar_faces.hpp"
#include "features/transform_ops.hpp"
#include "model/geometry.hpp"

#include <BRepBndLib.hxx>
#include <Bnd_Box.hxx>
#include <gp_GTrsf.hxx>
#include <gp_Mat.hxx>
#include <gp_XYZ.hxx>

#include <algorithm>
#include <cmath>
#include <memory>
#include <string>
#include <vector>

namespace hc::features {

namespace {

// The smallest factor a document may hold: the twin of MIN_SCALE_FACTOR in app/src/document/kinds/scale.ts.
constexpr double kMinScaleFactor = 1e-6;

struct Factors {
    double x = 1.0, y = 1.0, z = 1.0;
    bool even() const { return x == y && y == z; }
    double volumeFactor() const { return x * y * z; }
};

// The factors as the step states them: one for all axes or one per axis.
Factors factorsOf(const protocol::ScaleFeature& f) {
    if (f.factors) return {f.factors->x.value, f.factors->y.value, f.factors->z.value};
    const double v = f.factor ? f.factor->value : 1.0;
    return {v, v, v};
}

// What key() resolved and build() reuses: the fixed point as the steps before left it.
struct ScaleResolved final : Resolved {
    ResolvedGeom point;
};

// How far the scaled body reaches from the model origin: the largest absolute coordinate of its box after the scaling. A scaling along the
// axes maps the box of the body to the box of the result, so this is exact (AddOptimal: the tight box, no tolerance gap).
std::optional<double> reachAfter(const TopoDS_Shape& shape, const gp_Pnt& about, const Factors& s) {
    Bnd_Box box;
    BRepBndLib::AddOptimal(shape, box, false, false);
    if (box.IsVoid()) return std::nullopt;
    double lo[3] = {0, 0, 0}, hi[3] = {0, 0, 0};
    box.Get(lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]);
    const double centre[3] = {about.X(), about.Y(), about.Z()};
    const double factor[3] = {s.x, s.y, s.z};
    double reach = 0.0;
    for (int axis = 0; axis < 3; ++axis)
        for (const double v : {lo[axis], hi[axis]}) reach = std::max(reach, std::abs(centre[axis] + factor[axis] * (v - centre[axis])));
    return reach;
}

// The map x -> about + diag(s) (x - about).
gp_GTrsf scalingByAxis(const gp_Pnt& about, const Factors& s) {
    gp_GTrsf g;
    g.SetVectorialPart(gp_Mat(s.x, 0, 0, 0, s.y, 0, 0, 0, s.z));
    g.SetTranslationPart(gp_XYZ(about.X() * (1.0 - s.x), about.Y() * (1.0 - s.y), about.Z() * (1.0 - s.z)));
    return g;
}

class ScaleKind final : public FeatureKind {
public:
    const char* type() const override { return "scale"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::ScaleFeature>(feature);
        checkBodyList(f.bodies, scan, where + ".bodies", f.id);
        checkGeomRef(f.point, GeomWant::Point, scan, where + ".point", f.id);
        if (f.factor.has_value() == f.factors.has_value())
            scan.bad(where + " (" + f.id + ") has " + (f.factor ? "both factor and factors" : "neither factor nor factors") + "; a scale step has exactly one of them.");
        const auto factorOk = [&](double value, const std::string& at) {
            checkNumber(value, scan, at, f.id);
            if (!(value >= kMinScaleFactor))
                scan.bad(at + " (" + f.id + ") is " + exactNumber(value) + "; a scale factor is greater than 0 (at least " + exactNumber(kMinScaleFactor) + ").");
        };
        if (f.factor) factorOk(f.factor->value, where + ".factor.value");
        if (f.factors) {
            factorOk(f.factors->x.value, where + ".factors.x.value");
            factorOk(f.factors->y.value, where + ".factors.y.value");
            factorOk(f.factors->z.value, where + ".factors.z.value");
        }
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ScaleFeature>(feature);
        std::vector<std::string> out;
        addBodyNeeds(f.bodies, ctx, out);
        addGeomNeeds(f.point, ctx, out);
        return out;
    }

    // The key holds every resolved input: the bodies as they are now, the fixed point as the geometry it resolved to (or why not), the factors
    // exactly, and the step id (every name of a body stays as it was, but the id is part of what the step is).
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ScaleFeature>(feature);
        auto resolved = std::make_unique<ScaleResolved>();
        resolved->point = fixedPoint(f, ctx);
        const Factors s = factorsOf(f);
        StepKey k;
        k.text = "scale\n" + f.id + "\nfactors " + exactNumber(s.x) + " " + exactNumber(s.y) + " " + exactNumber(s.z) + "\npoint " + resolved->point.key;
        for (const std::string& body : f.bodies) k.text += "\nbody " + body + " " + ctx.stateKey(body);
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& f = as<protocol::ScaleFeature>(feature);
        const std::string what = "Scale " + f.id;

        const auto* given = dynamic_cast<const ScaleResolved*>(resolvedIn);
        const ResolvedGeom point = given ? given->point : fixedPoint(f, ctx);
        if (point.problem) return failedOutcome(*point.problem);
        const gp_Pnt about = *point.point;
        const Factors s = factorsOf(f);
        if (!(s.x >= kMinScaleFactor && s.y >= kMinScaleFactor && s.z >= kMinScaleFactor))
            throw EngineError(protocol::err::kInternal, what + ": a factor is below " + exactNumber(kMinScaleFactor) + " (checkDocument rules this out).");

        // All bodies or none: a body that fails fails the step, and a failed step leaves every body as it was.
        StepOutcome out;
        out.status.state = "ok";
        protocol::StepCheck total;
        total.valid = true;
        total.volume = 0.0;
        total.expectedVolume = 0.0;
        total.faces = 0;
        total.expectedFaces = 0;
        total.solids = 0;
        for (const std::string& bodyId : f.bodies) {
            ModifyParams p;
            p.step = f.id;
            p.what = f.bodies.size() > 1 ? what + " (body " + bodyId + ")" : what;
            p.bodyId = bodyId;
            // Every part has an image; a part the operation does not account for would be a bug, not a new part to name.
            p.newParts = false;
            ModifiedBody changed = modifyBodyShape(p, ctx, [&](const ModifyInput& in) { return scaled(in.body, about, s, p.what, bodyId); });
            if (!changed.ok()) return failedOutcome(std::move(*changed.problem), std::move(changed.check));
            if (changed.check) {
                total.valid = total.valid && changed.check->valid;
                total.volume += changed.check->volume;
                *total.expectedVolume += changed.check->expectedVolume.value_or(changed.check->volume);
                total.faces += changed.check->faces;
                *total.expectedFaces += changed.check->expectedFaces.value_or(changed.check->faces);
                total.solids += changed.check->solids;
            }
            out.bodies.emplace_back(bodyId, std::move(*changed.body));
        }
        out.status.check = std::move(total);
        return out;
    }

private:
    static ResolvedGeom fixedPoint(const protocol::ScaleFeature& f, const StepContext& ctx) {
        return resolveGeom(f.point, GeomWant::Point, ctx, {"Scale " + f.id, f.id, "point"});
    }

    // The kernel step of one body: refused before the kernel when the result would leave the model extent.
    static KernelStep scaled(const model::BodyShape& body, const gp_Pnt& about, const Factors& s, const std::string& what, const std::string& bodyId) {
        if (const auto reach = reachAfter(body.shape, about, s)) {
            // The same limit and slack as the check of the built body in modifyBody: a body that check accepted is not refused here.
            if (!model::reachWithinLimit(*reach)) {
                KernelStep refused;
                refused.problem = extentProblem(what, bodyId, *reach);
                return refused;
            }
        }
        if (s.even()) return transformedBody(body, scalingAbout(about, s.x));
        KernelStep step = transformedBody(body, scalingByAxis(about, s), s.volumeFactor());
        // The kernel made every face a B-spline; the flat ones get their plane back (the same faces, so the names stay).
        if (step.shape) flattenPlanarFaces(*step.shape);
        return step;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(scale, hc::features::ScaleKind)
