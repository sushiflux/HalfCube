// What a construction step (constructionPlane, constructionAxis, constructionPoint) publishes for later steps: its plane,
// axis or point in model coordinates. Read by features/geom_ref.hpp (ConstructionGeomRef) and by the sketch step
// (ConstructionPlaneRef), so both work as soon as the construction kinds publish it; until then the construction steps
// fail (unsupported_feature) and every step on them fails with upstream_failed.
#pragma once

#include "features/feature.hpp"
#include "generated/protocol.hpp"
#include "model/document.hpp"

#include <optional>

namespace hc::features {

enum class DatumKind { Plane, Axis, Point };

// Published by a construction step that worked (StepContext::data<ConstructionStepData>).
struct ConstructionStepData : StepData {
    DatumKind kind = DatumKind::Point;
    // plane: a point of the plane; axis: a point of the axis; point: the point.
    model::Vec3d origin;
    // plane: the unit normal; axis: the unit direction; point: not used.
    model::Vec3d direction;
};

// The protocol form (StepStatus.datum) of the data.
inline protocol::Datum toProtocol(const ConstructionStepData& d) {
    protocol::Datum out;
    out.kind = d.kind == DatumKind::Plane ? "plane" : d.kind == DatumKind::Axis ? "axis" : "point";
    out.origin.x = d.origin.x;
    out.origin.y = d.origin.y;
    out.origin.z = d.origin.z;
    if (d.kind != DatumKind::Point) {
        protocol::Vec3 v;
        v.x = d.direction.x;
        v.y = d.direction.y;
        v.z = d.direction.z;
        out.direction = v;
    }
    return out;
}

// The step type that makes each kind of datum ("constructionPlane", "constructionAxis", "constructionPoint").
inline const char* constructionStepType(DatumKind kind) {
    switch (kind) {
    case DatumKind::Plane: return "constructionPlane";
    case DatumKind::Axis: return "constructionAxis";
    case DatumKind::Point: return "constructionPoint";
    }
    return "constructionPoint";
}

} // namespace hc::features
