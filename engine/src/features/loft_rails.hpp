// The guide rails of a loft through intermediate sections of our own, not through MakePipeShell's auxiliary
// spine: the kernel's own rail mode runs about 20 mm beside a rail or fails, our own sections meet it.
//
// How the sections are made. Between two neighbouring sections A and B of the loft (matched outlines with the same number of
// pieces, or a point), at the fractions s = j / (n + 1), j = 1 .. n:
//   1. the blend of A and B: every pair of matched pieces mixed point by point at equal fractions of their arc length,
//      (1 - s) A + s B (a point stays a point), so the blend runs from A at s = 0 to B at s = 1;
//   2. its plane: through the mix of the two sections' centres with the mixed normal; each rail meets that plane in one point
//      q (bisection on the rail between the places where it touches A and B);
//   3. the track point t of each rail: the point of the blend nearest to q;
//   4. the blend mapped by a similarity (turn about the plane normal, uniform scale, shift) that takes t onto q: one rail turns
//      and scales about the centre, two rails take the segment t1 t2 onto q1 q2. At s = 0 and s = 1 the map is the identity,
//      so the loft passes through the user's sections unchanged.
// A smooth ThruSections through the sections of the step and these intermediate ones then follows the rails; the number n per
// gap grows (9, 19, 39) until every sampled rail point lies within kRailTolerance of the loft's faces.
//
// The matching of the pieces is the caller's (loft_ops.cpp: by order or by arc length from the start points, never by meaning).
// At most two rails: three and more would need a map that is not a similarity (not built yet, unsupported_feature).
#pragma once

#include "generated/protocol.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Shape.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features {

// How far a rail may run from the loft's faces (mm), and how close a rail must come to a section to touch it (mm).
inline constexpr double kRailTolerance = 0.01;
inline constexpr double kRailTouch = 1e-3;
// The most rails a loft takes.
inline constexpr std::size_t kMaxRails = 2;

// One section of a loft as the kernel takes it: a matched outline or a point, and the plane it lies in.
struct LoftStation {
    std::vector<TopoDS_Edge> edges;  // the outline's pieces in loft order, each oriented the way the loop runs; empty for a point
    std::optional<gp_Pnt> point;     // a point section
    gp_Pnt centre;                   // the centre of the area inside the outline, or the point
    gp_Dir normal;                   // the normal of its plane, pointing along the loft
};

// The outline of a station as one closed wire of exactly its edges, in order and orientation (no copies: the kernel's history
// answers for these edges).
TopoDS_Wire stationWire(const LoftStation& station);

// A rail as the step resolved it: the chain as one wire, named by its first curve (the reference problems carry).
struct LoftRail {
    std::string name;
    TopoDS_Wire wire;
};

// Where the rails touch the sections.
struct RailPlan {
    struct Rail {
        std::string name;
        TopoDS_Wire wire;
        std::vector<double> at;  // the parameter on the rail's composite curve where it touches each section, in section order
    };
    std::vector<Rail> rails;
    std::optional<protocol::Problem> problem;
};

// The rails against the sections: each rail must touch every section within kRailTouch (rail_off_section naming the rail and
// sectionRefs[k] otherwise), must run through the sections in their order (reference_unsuitable otherwise) and must not be
// closed. More than kMaxRails rails: unsupported_feature. what names the step in messages.
RailPlan planRails(const std::vector<LoftStation>& sections, const std::vector<LoftRail>& rails, const std::vector<std::string>& sectionRefs,
                   const std::string& what);

struct RailStations {
    std::vector<LoftStation> stations;  // the sections of the step with perGap intermediate sections between each pair
    std::optional<protocol::Problem> problem;
};

// The sections with perGap intermediate sections made as described at the top. reference_unsuitable when a rail does not cross
// the plane of an intermediate section between the two sections it touches (it runs back). Throws Standard_Failure from the kernel.
RailStations railStations(const std::vector<LoftStation>& sections, const RailPlan& plan, int perGap, const std::string& what);

// The largest distance (mm) from points of the rails (samplesPerGap between each pair of sections, and where they touch) to
// the faces given (the loft's side faces).
double railDeviation(const TopoDS_Shape& faces, const RailPlan& plan, int samplesPerGap);

} // namespace hc::features
