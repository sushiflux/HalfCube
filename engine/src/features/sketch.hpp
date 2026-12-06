// The sketch step: what it publishes for later steps (its solved geometry, plane and regions), and the problems of a
// solve that sketch.solve reports the same way.
#pragma once

#include "features/feature.hpp"
#include "model/document.hpp"
#include "model/profiles.hpp"
#include "sketch/sketch.hpp"
#include "sketch/sketch_solver.hpp"

#include <optional>
#include <string>

namespace hc::features {

// Published by a sketch step (StepContext::data<SketchStepData>).
struct SketchStepData : StepData {
    bool usable = false;  // solved: its regions can be extruded
    // On an origin plane: an extrusion may name a region by the rule before curves were split where they cross (see
    // findRegionsWithoutCrossings). Documents of that time had no sketches on body faces, so those never need it.
    bool earlierRegions = false;
    sketch::Sketch solved;
    model::Frame frame;
    model::ProfileResult profiles;
};

// Which kind of plane a sketch lies on (protocol PlaneRef), asked in one place: every question the sketch step asks about
// its plane goes through it, so a new kind of plane is added here and where the step resolves it.
struct SketchPlaneKind {
    const protocol::OriginPlaneRef* origin = nullptr;              // an origin plane: a fixed frame
    const protocol::BodyFacePlaneRef* face = nullptr;              // a planar face of a body
    const protocol::ConstructionPlaneRef* construction = nullptr;  // an earlier constructionPlane step
    // A plane of an earlier coordinate system: its frame comes from the coordinate system, with no up direction of its own.
    const protocol::CoordinateSystemPlaneRef* coordinateSystem = nullptr;
    // The stored up direction of a plane without a fixed frame (body face, construction plane).
    std::optional<model::Vec3d> up;
};

SketchPlaneKind planeOf(const protocol::PlaneRef& plane);

// Why a sketch was not solved, or nothing when it was.
std::optional<protocol::Problem> solveProblem(const sketch::SolveResult& r);

// Constraints left out because the projected geometry they name is missing or of another kind, or nothing. sketch names
// the sketch at the start of the message ("The sketch", "Sketch f3").
std::optional<protocol::Problem> lostProblem(const model::SketchInput& input, const std::string& sketch);

} // namespace hc::features
