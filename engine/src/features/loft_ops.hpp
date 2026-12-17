// The kernel side of the loft step: a body through sections in order (closed sketch regions, or a point
// as the first or the last section), with persistent names and the checks every modelling operation passes. No document is
// needed, so the tests drive it with plain faces; features/loft.cpp reads the step, resolves its references and hands the
// result to applyBodyOperation.
//
// Matching the sections (the curves of one section to those of the next). Never by the meaning of a curve, only by geometry
// the user controls (patent US8872831B2; assessment, not legal advice):
//   - every outline runs the same way round the loft (counter-clockwise looking along it) and starts at its start point: the
//     point the user set (LoftSectionInput::start), or the first point of the outline as the sketch gives it;
//   - sections with the same number of curves are matched curve by curve from their start points;
//   - otherwise each outline is divided by arc length from its start point: every section is cut at the fractions of the
//     arc length where any section has a corner, so all have the same number of pieces, matched in order. Sections with
//     corners (two or more curves) of different numbers need a start point the user set on each of them (loft_incompatible
//     otherwise, naming the sections without one); a section of one closed curve (a circle) has no corner to match.
// The kernel is told the matching (ThruSections without its own compatibility pass), so it does not choose one itself.
//
// The guides:
//   none        BRepOffsetAPI_ThruSections, ruled (straight faces from section to section) or smooth; closed: from the last
//               section back to the first.
//   rails       intermediate sections of our own that meet one or two rails (features/loft_rails.hpp), then a smooth
//               ThruSections through all of them; every rail point lies within kRailTolerance of the side faces.
//   centreLine  BRepOffsetAPI_MakePipeShell along the centre line chain with every section (the kernel places each section
//               where it lies along the chain; it may move the start of a section's outline to the nearest matched corner to
//               keep the loft from twisting). Where the kernel's frame breaks on a free-form centre line, the loft is built once more
//               with a steadier one (features/path_frame.hpp) and has to pass the same checks.
// A section with a hole lofts the holes on their own and cuts them out (every section must have the same number of holes,
// at most one, and no section may be a point; rails do not take holes).
//
// Names (<step> is the step id, <curve> a curve or piece id of the first section that is not a point, with #k when the
// matching cut it into pieces, k counted along the curve from its start):
//   <step>:side:<curve>            the face that grows from the curve (ruled through more than two sections: <step>:side:<curve>:<g>,
//                                  g the gap from section g to g+1; along a centre line: <step>:side:<curve>:<elem>, elem the chain element)
//   <step>:start / :end            the caps at the first and the last section (none at a point, none on a closed loft)
//   <step>:start:<curve> / :end:<curve>   the edges where the caps meet the side faces
//   holes: the same with :hole1 after the cap names
// Every other edge and corner is named after its neighbours (naming/carry.hpp nameTheRest).
#pragma once

#include "core/errors.hpp"
#include "features/loft_rails.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features {

// One section as the kind resolved it: exactly one of face and point.
struct LoftSectionInput {
    std::optional<model::ProfileFace> face;  // a closed region: its planar face with edges named by curve id
    std::optional<gp_Pnt> point;             // or a point (first or last section only)
    std::optional<gp_Pnt> start;             // the start point the user set on the outline
    std::string ref;                         // what problems name for the section: its sketch, or the step for a point
    std::string startRef;                    // what problems name for its start point (the step id)
};

// One element of the centre line chain: the id or name the names carry and its edge.
struct LoftChainElement {
    std::string name;
    TopoDS_Edge edge;
};

struct LoftParams {
    std::string featureId;
    bool ruled = false;
    bool closed = false;
    std::string guide = "none";       // none, rails or centreLine
    std::vector<LoftRail> rails;      // guide rails
    TopoDS_Wire centreLine;           // guide centreLine: the chain as one wire
    std::vector<LoftChainElement> centreElements;
    CancelCheck cancelled;  // asked after every kernel call; EngineError(cancelled) when it answers true
};

struct LoftOutcome {
    std::optional<model::BodyShape> body;  // missing when the step failed
    std::optional<protocol::Problem> problem;
    std::optional<protocol::StepCheck> check;
    // Rails: the largest distance of a rail point from the side faces (mm) and the intermediate sections per gap it took.
    double railDeviation = 0.0;
    int sectionsPerGap = 0;
};

// The loft through the sections in order, checked (checkTool): valid, one solid, the faces, and the volume. The volume is known
// exactly (relative 1e-5) for a loft whose neighbouring sections lie on parallel planes (or end in a point) and are joined by
// straight faces (ruled, or only two sections): the theorem of the prismoid, h / 6 (A0 + 4 Am + A1) per gap, with Am the
// area of the matched mid-section. Otherwise it must lie within the bounding box of everything the loft is made from, grown
// by a quarter on every side. what names the step in messages ("Loft f5").
LoftOutcome loftSections(const std::vector<LoftSectionInput>& sections, const LoftParams& p, const std::string& what);

} // namespace hc::features
