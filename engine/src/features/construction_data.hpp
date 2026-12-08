// What a construction step (constructionPlane, constructionAxis, constructionPoint) publishes for later steps: its plane,
// axis or point in model coordinates; and what a coordinate system step publishes: its origin and axes, from which each of its
// seven parts (three planes, three axes, the origin) is read. Read by features/geom_ref.hpp (ConstructionGeomRef,
// CoordinateSystemGeomRef) and by the steps that stand on a plane (ConstructionPlaneRef, CoordinateSystemPlaneRef), so both work
// as soon as a kind publishes it; while a kind is not built its steps fail (unsupported_feature) and every step on them fails
// with upstream_failed.
#pragma once

#include "features/feature.hpp"
#include "generated/protocol.hpp"
#include "model/document.hpp"

#include <gp_Ax3.hxx>

#include <cstdint>
#include <optional>
#include <string>

namespace hc::features {

enum class DatumKind { Plane, Axis, Point };

// Published by a construction step that worked (StepContext::data<ConstructionStepData>).
struct ConstructionStepData : StepData {
    DatumKind kind = DatumKind::Point;
    // plane: a point of the plane; axis: a point of the axis; point: the point.
    model::Vec3d origin;
    // plane: the unit normal; axis: the unit direction; point: not used.
    model::Vec3d direction;
    // point made by crossing two curves or a curve and a plane: how many crossings there are (at least 1), published as
    // Datum.crossings so the dialog can show the chosen crossing against them. Absent for every other datum.
    std::optional<std::int64_t> crossings;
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
    out.crossings = d.crossings;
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

// ------------------------------------------------------------------------------------------------ coordinate systems

// Published by a coordinate system step that worked (StepContext::data<CoordinateSystemStepData>).
struct CoordinateSystemStepData : StepData {
    // Location: the origin; XDirection, YDirection, Direction: its X, Y and Z axes, unit and right-handed.
    gp_Ax3 axes;
};

// What a part of a coordinate system is (protocol CoordinateSystemGeomRef.part): xy, xz, yz a plane, x, y, z an axis, origin a
// point. Throws EngineError(internal) for a word that is none (the document reader refuses it before).
DatumKind coordinateSystemPartKind(const std::string& part);

// The frame of a plane of a coordinate system (xy, xz, yz), as a sketch on it gets it: the frame of the origin plane of the same
// name (model::frameOf: xy u X, v Y, n Z; xz u X, v Z, n -Y; yz u Y, v Z, n X) with the model's axes replaced by the coordinate
// system's, its origin the coordinate system's origin.
model::Frame coordinateSystemFrame(const gp_Ax3& axes, const std::string& plane);

// One part of a coordinate system as a datum: a plane (the frame's origin and normal), an axis (the origin and that axis) or
// the origin as a point.
ConstructionStepData coordinateSystemPart(const gp_Ax3& axes, const std::string& part);

// The step type of a coordinate system ("coordinateSystem").
inline constexpr const char* kCoordinateSystemStepType = "coordinateSystem";

} // namespace hc::features
