// The coordinate system step (coordinateSystem): an origin with three perpendicular axes (right-handed) and the three planes
// between them, from an origin point and two axes or from three points. It makes no body; later steps use its parts one by one
// (CoordinateSystemGeomRef, resolved in features/geom_ref.cpp) and sketches lie on its planes (CoordinateSystemPlaneRef,
// features/sketch.cpp), both through CoordinateSystemStepData (features/construction_data.hpp). It is a construction step like a
// plane or an axis: it places nothing but itself.
//
// X is always exact (the direction of the X axis, or from the origin to the X point); the second direction is made perpendicular to
// it and the third follows by the right-hand rule. Faces, edges and corners are found by their persistent names at every rebuild
// (features/geom_ref.hpp, never guessed).
#include "features/construction_data.hpp"
#include "features/construction_defs.hpp"
#include "features/construction_ops.hpp"

#include <gp_Ax1.hxx>
#include <gp_Ax3.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <cmath>
#include <memory>
#include <optional>
#include <string>
#include <type_traits>
#include <utility>
#include <variant>
#include <vector>

namespace hc::features {

namespace {

using construction::DefinitionSite;
using construction::Degenerate;
using construction::GeomsResolved;

constexpr double kPi = 3.14159265358979323846;
// Two axes closer than this to parallel give no coordinate system. Far coarser than the tolerance of the other construction steps
// (construction::kAngularTolRad): the kernel could still work out a perpendicular direction, but it would come from the last digits
// of the references and turn by any angle when one of them moves a little.
constexpr double kMinAxisAngleDeg = 1.0;

using Axes = std::variant<gp_Ax3, Degenerate>;

// The references of a definition in the order of its fields: the field inside the definition, the reference and what it serves as.
template <class Visit>
void eachRef(const protocol::CoordinateSystemDefinition& definition, Visit&& visit) {
    std::visit(
        [&](const auto& d) {
            using D = std::decay_t<decltype(d)>;
            visit("origin", d.origin, GeomWant::Point);
            if constexpr (std::is_same_v<D, protocol::CoordinateSystemAxesDefinition>) {
                visit("xAxis", d.xAxis, GeomWant::Axis);
                visit("secondAxis", d.secondAxis, GeomWant::Axis);
            } else {
                visit("xPoint", d.xPoint, GeomWant::Point);
                visit("planePoint", d.planePoint, GeomWant::Point);
            }
        },
        definition);
}

// X along the first axis, the second axis (Y or Z) made perpendicular to it. Only the directions of the axes count.
Axes fromAxes(const protocol::CoordinateSystemAxesDefinition& d, const gp_Pnt& origin, const gp_Dir& xAxis, const gp_Dir& secondAxis) {
    const gp_Dir x = d.flipX.value_or(false) ? xAxis.Reversed() : xAxis;
    const gp_Dir toward = d.flipSecond.value_or(false) ? secondAxis.Reversed() : secondAxis;
    const double dot = gp_Vec(toward).Dot(gp_Vec(x));
    // The angle between the two lines, 0 to 90 degrees whichever way round they point.
    const double angle = std::atan2(gp_Vec(x).Crossed(gp_Vec(toward)).Magnitude(), std::abs(dot)) * 180.0 / kPi;
    if (angle < kMinAxisAngleDeg)
        return Degenerate{"its two axes are parallel or nearly parallel (" + exactNumber(angle) + " deg between them; at least " + exactNumber(kMinAxisAngleDeg) +
                              " deg is needed)",
                          {{"angle", angle}, {"minimum", kMinAxisAngleDeg}}, construction::DegenerateReason::AxesNearlyParallel};
    const gp_Dir second(gp_Vec(toward) - gp_Vec(x) * dot);
    return d.second == "z" ? gp_Ax3(origin, second, x) : gp_Ax3(origin, x.Crossed(second), x);
}

// X from the origin to the X point; Z is the normal of the plane through the three points in their order, so Y points to the side
// of the plane point.
Axes fromPoints(const gp_Pnt& origin, const gp_Pnt& xPoint, const gp_Pnt& planePoint) {
    const construction::Outcome plane = construction::threePointPlane(origin, xPoint, planePoint);
    if (const auto* bad = std::get_if<Degenerate>(&plane)) return *bad;
    const model::Vec3d z = std::get<ConstructionStepData>(plane).direction;
    return gp_Ax3(origin, gp_Dir(z.x, z.y, z.z), gp_Dir(gp_Vec(origin, xPoint)));
}

class CoordinateSystemKind final : public FeatureKind {
public:
    const char* type() const override { return kCoordinateSystemStepType; }
    // No body: its key does not depend on the display accuracy.
    bool buildsBodies() const override { return false; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::CoordinateSystemFeature>(feature);
        eachRef(f.definition, [&](const char* field, const protocol::GeomRef& ref, GeomWant want) {
            checkGeomRef(ref, want, scan, where + ".definition." + field, f.id);
        });
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::CoordinateSystemFeature>(feature);
        std::vector<std::string> out;
        eachRef(f.definition, [&](const char*, const protocol::GeomRef& ref, GeomWant) { addGeomNeeds(ref, ctx, out); });
        return out;
    }

    // The definition as stored and what it read at this point of the rebuild, like the other construction steps: name, eye and
    // component are not in it.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::CoordinateSystemFeature>(feature);
        auto resolved = resolve(f, ctx);
        StepKey k;
        k.text = std::string(type()) + "\n" + protocol::toJsonValue(f.definition).dump() + resolved->geoms.key;
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolved) const override {
        const auto& f = as<protocol::CoordinateSystemFeature>(feature);
        std::unique_ptr<StepResolved> own;
        const auto* found = dynamic_cast<const StepResolved*>(resolved);
        if (!found) {
            own = resolve(f, ctx);
            found = own.get();
        }
        const GeomsResolved& g = found->geoms;
        if (g.problem) return construction::failedStep(*g.problem);

        const DefinitionSite site = siteOf(f);
        const gp_Pnt origin = *g.refs[0].point;
        // The origin is all that can lie outside the model: a sketch on one of the planes has it as its own origin.
        if (const auto reach = construction::beyondExtent(construction::pointDatum(origin))) {
            if (!std::isfinite(*reach)) throw EngineError(protocol::err::kInternal, site.what + ": its origin is not finite.");
            return construction::failedStep(extentProblem(site.what, site.step, *reach));
        }
        const auto* axes = std::get_if<protocol::CoordinateSystemAxesDefinition>(&f.definition);
        const Axes made = axes ? fromAxes(*axes, origin, g.refs[1].axis->Direction(), g.refs[2].axis->Direction())
                               : fromPoints(origin, *g.refs[1].point, *g.refs[2].point);
        if (const auto* bad = std::get_if<Degenerate>(&made)) return construction::stepOutcome(*bad, site.what, site.step);

        auto data = std::make_shared<CoordinateSystemStepData>();
        data->axes = std::get<gp_Ax3>(made);
        StepOutcome out;
        out.status.state = "ok";
        // Origin, X, Y and Z: the frame of its xy plane.
        out.status.frame = model::toProtocol(coordinateSystemFrame(data->axes, "xy"));
        out.data = std::move(data);
        return out;
    }

private:
    // What key() resolved, handed to build(): the references in the order of eachRef.
    struct StepResolved final : Resolved {
        GeomsResolved geoms;
    };

    static DefinitionSite siteOf(const protocol::CoordinateSystemFeature& f) { return {"Coordinate system " + f.id, f.id}; }

    static std::unique_ptr<StepResolved> resolve(const protocol::CoordinateSystemFeature& f, const StepContext& ctx) {
        auto out = std::make_unique<StepResolved>();
        const DefinitionSite site = siteOf(f);
        eachRef(f.definition, [&](const char* field, const protocol::GeomRef& ref, GeomWant want) {
            construction::addGeom(out->geoms, ref, want, ctx, site, std::string("definition.") + field);
        });
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(coordinateSystem, hc::features::CoordinateSystemKind)
