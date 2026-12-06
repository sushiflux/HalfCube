// The coordinate system step (coordinateSystem): an origin with three perpendicular axes (right-handed) and the three planes
// between them, from an origin point and two axes or from three points. It makes no body; later steps use its parts one by one
// (CoordinateSystemGeomRef, resolved in features/geom_ref.cpp) and sketches lie on its planes (CoordinateSystemPlaneRef,
// features/sketch.cpp), both through CoordinateSystemStepData (features/construction_data.hpp).
//
// Checked (its references, so a document with it loads or is refused like any other) but not built yet: the step fails with
// unsupported_feature, and every step that uses it fails with upstream_failed. Block 6 package 6d replaces the stub here with the
// built kind (it publishes CoordinateSystemStepData and StepStatus.frame) and keeps these checks.
#include "features/construction_data.hpp"
#include "features/kind_stub.hpp"

#include <type_traits>
#include <variant>

namespace hc::features {

namespace {

class CoordinateSystemKind final : public StubKind {
public:
    const char* type() const override { return kCoordinateSystemStepType; }
    bool buildsBodies() const override { return false; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::CoordinateSystemFeature>(feature);
        const std::string at = where + ".definition";
        std::visit(
            [&](const auto& d) {
                using D = std::decay_t<decltype(d)>;
                if constexpr (std::is_same_v<D, protocol::CoordinateSystemAxesDefinition>) {
                    checkGeomRef(d.origin, GeomWant::Point, scan, at + ".origin", f.id);
                    checkGeomRef(d.xAxis, GeomWant::Axis, scan, at + ".xAxis", f.id);
                    checkGeomRef(d.secondAxis, GeomWant::Axis, scan, at + ".secondAxis", f.id);
                } else {
                    checkGeomRef(d.origin, GeomWant::Point, scan, at + ".origin", f.id);
                    checkGeomRef(d.xPoint, GeomWant::Point, scan, at + ".xPoint", f.id);
                    checkGeomRef(d.planePoint, GeomWant::Point, scan, at + ".planePoint", f.id);
                }
            },
            f.definition);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::CoordinateSystemFeature>(feature);
        std::vector<std::string> out;
        std::visit(
            [&](const auto& d) {
                using D = std::decay_t<decltype(d)>;
                if constexpr (std::is_same_v<D, protocol::CoordinateSystemAxesDefinition>) {
                    addGeomNeeds(d.origin, ctx, out);
                    addGeomNeeds(d.xAxis, ctx, out);
                    addGeomNeeds(d.secondAxis, ctx, out);
                } else {
                    addGeomNeeds(d.origin, ctx, out);
                    addGeomNeeds(d.xPoint, ctx, out);
                    addGeomNeeds(d.planePoint, ctx, out);
                }
            },
            f.definition);
        return out;
    }

protected:
    const char* label() const override { return "Coordinate system"; }
    const char* plural() const override { return "coordinate systems"; }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(coordinateSystem, hc::features::CoordinateSystemKind)
