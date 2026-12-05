// The kernel side of the emboss step, without a document: closed sketch regions, faces of a body, and the part
// that is raised from the faces (emboss) or sunk into them (engrave) as a tool body ready to be joined to or cut from the body.
// features/emboss.cpp reads the step, finds the regions and the faces and combines the tool with the body.
//
// How the tool is built: exact B-rep operations only, never a mesh or a voxel form of anything:
//   1. slab   = the chosen faces as one shell, thickened by the depth (BRepOffset_MakeOffset in thickening mode): outwards for an
//               emboss, inwards for an engraving. The slab follows the faces exactly (cylinder, sphere, B-spline).
//   2. prism  = every region pulled along the projection direction through the whole box of body and sketch, to both sides of the
//               sketch plane.
//   3. tool   = slab ∩ prism, one boolean per region. Where a region reaches beyond the border of the faces, the slab cuts it off
//               there (the region is trimmed to the faces).
//
// The projection direction: the given direction (an axis of the step) or the sketch normal, turned so that the regions come towards
// the faces from the side the faces look to. Which way that is:
//   - the faces as a whole look along the direction or against it (the area-weighted sum of their outward normals, computed exactly
//     from their boundary as half the integral of r x dr): the projection comes against the way they look. A sketch on a face embosses
//     that face; a sketch on the bottom plane of a block embosses its top face.
//   - faces that look both ways alike (a whole cylinder, a whole sphere): from the side of the sketch plane the faces lie on, towards
//     their centre. When that is undecided too (a sketch plane through the middle of a whole cylinder), against the given direction:
//     the regions come from the side the sketch normal points to and land on the half that faces whoever looks at the sketch.
// A piece of the tool is kept only where the faces look towards the coming projection (the near side): the far side of a cylinder or a
// sphere, which the projection would reach through the material, gets nothing. A piece whose faces look both towards and away from it
// (a region wider than the cylinder, reaching round its outline) is refused with reference_unsuitable instead of being guessed.
//
// Names (<step> is the step id, <curve> a curve or piece id of the region's outline, as for extrusions; with several regions every
// region-bound name ends in :<n>, n the region's place in the step's list, 1-based):
//   <step>:cap[:<n>]           the face at the depth (the top of the raised part, the floor of the engraving)
//   <step>:wall:<curve>[:<n>]  the side face a curve of the outline makes (":<n>" only when two chosen regions share the curve)
//   <step>:base[:<n>]          the face on the chosen face itself (inside the body after an emboss, removed by an engraving)
//   <step>:rim[:<n>]           where the region was trimmed at the border of the faces, the face along that border
// A role that falls into several faces gets #1, #2 ... by position (a region over two faces has two caps). Edges and vertices are named
// after their faces (naming/carry.hpp nameTheRest: <step>:edge:<face>|<face>, <step>:vertex:<edge>|...).
#pragma once

#include "core/errors.hpp"
#include "features/sketch_input.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Dir.hxx>
#include <gp_Vec.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features::emboss {

// One face to emboss on, as it lies in its solid (its orientation says which side is outside).
struct TargetFace {
    std::string name;  // the persistent name, for messages
    TopoDS_Face face;
};

struct EmbossParams {
    std::string step;    // id of the step: the names of the tool start with "<step>:"
    std::string what;    // "Emboss f5", at the start of every message
    std::string bodyId;  // the body of the faces, for messages
    double depth = 0.0;  // mm, > 0
    bool engrave = false;
    // The direction the regions are projected in; absent: the sketch normal. Its sign does not matter (see the head of this file).
    std::optional<gp_Dir> direction;
    CancelCheck cancelled;
};

struct EmbossOutcome {
    std::optional<model::BodyShape> tool;  // missing when the step failed
    // emboss_outside_face (refs: the region key) when a region yields nothing on the near side of the faces; reference_unsuitable for a
    // direction in the sketch plane or a region reaching round the outline of the faces; kernel_failed, result_invalid,
    // result_implausible otherwise.
    std::optional<protocol::Problem> problem;
    std::optional<protocol::StepCheck> check;  // the tool's own check (checkTool)
    gp_Dir direction;   // the projection direction as used: towards the faces
    bool trimmed = false;  // a region reaches beyond the border of the faces and was cut off there
    int solids = 0;        // solids of the tool
    double toolVolume = 0.0;
};

// Builds the tool (see the head of this file) and checks it with checkTool: every face, edge and vertex named once, valid, the
// expected number of solids, a positive volume. All profiles lie on one frame (one sketch); faces belong to `body` and are not empty.
// Throws EngineError(cancelled) when the cancel check answers true; kernel exceptions become kernel_failed.
EmbossOutcome buildEmbossTool(const model::BodyShape& body, const std::vector<TargetFace>& faces, const std::vector<SketchProfile>& profiles,
                              const EmbossParams& p);

// The vector area of faces as they lie in their solid: the integral of the outward normal over the area (for a planar face its area
// times its outward normal, for a closed surface zero), from the boundary as half the integral of r x dr. Exposed for tests.
gp_Vec vectorArea(const std::vector<TargetFace>& faces);

} // namespace hc::features::emboss
