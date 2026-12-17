#include "features/extrude_taper.hpp"

#include "features/combine_ops.hpp"
#include "features/several_parts.hpp"
#include "features/taper_outline.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/extrude_prism.hpp"
#include "model/profiles.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"
#include "naming/edge_direction.hpp"
#include "naming/face_direction.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <Geom2d_Curve.hxx>
#include <GeomConvert_ApproxCurve.hxx>
#include <GeomLib_IsPlanarSurface.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_Curve.hxx>
#include <Geom_OffsetCurve.hxx>
#include <Geom_Plane.hxx>
#include <Geom_TrimmedCurve.hxx>
#include <TopLoc_Location.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Splitter.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepGProp.hxx>
#include <BRepLib.hxx>
#include <BRepOffsetAPI_DraftAngle.hxx>
#include <BRepOffsetAPI_MakeOffset.hxx>
#include <BRepOffsetAPI_ThruSections.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepTools.hxx>
#include <BRep_Builder.hxx>
#include <ElSLib.hxx>
#include <GProp_GProps.hxx>
#include <NCollection_List.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <gp_Ax3.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <map>
#include <numeric>
#include <unordered_map>

namespace hc::features {

using namespace hc::model;
using namespace hc::model::detail;

namespace {

constexpr double kPi = 3.14159265358979323846;

// How far a volume may be off its expected value, by how the piece was made: a straight prism is checked like the plain
// extrusion, a tilted one against the exact areas of its cross sections, a lofted one only as far as the loft is accurate.
constexpr double kStraightTolerance = 1e-6;
constexpr double kDraftTolerance = 1e-9;
constexpr double kLoftTolerance = 1e-3;

double radians(double degrees) { return degrees * kPi / 180.0; }

// One piece of the result: a prism, tilted or not, with what it must be.
struct Piece {
    std::optional<BodyShape> body;
    std::optional<protocol::Problem> problem;
    double volume = 0.0;           // expected volume
    std::optional<int> faces;      // expected face count, when it is exact
    double tolerance = kStraightTolerance;
    // Set when the piece is a loft: faces and edges of a profile with free-form curves are named after their neighbours.
    bool lofted = false;
    // Set when the piece has been judged against its expectation already (a single piece is not judged twice).
    std::optional<protocol::StepCheck> check;
};

protocol::StepCheck stepCheckOf(const kernel::ShapeFacts& facts, const kernel::Expectation& expect) {
    protocol::StepCheck check;
    check.valid = facts.valid;
    check.volume = facts.volume;
    if (expect.volume) check.expectedVolume = *expect.volume;
    check.faces = facts.faceCount;
    if (expect.faceCount) check.expectedFaces = *expect.faceCount;
    check.solids = facts.solidCount;
    return check;
}

// The problem for a result that fails its expectation, with the numbers the translated text needs.
protocol::Problem implausibleProblem(const kernel::ShapeFacts& facts, const kernel::Expectation& expect, const std::string& text) {
    auto pr = problem(facts.valid ? protocol::problem::kResultImplausible : protocol::problem::kResultInvalid, text);
    std::map<std::string, double> values{{"volume", facts.volume}, {"faces", static_cast<double>(facts.faceCount)}, {"solids", static_cast<double>(facts.solidCount)}};
    if (expect.volume) values["expectedVolume"] = *expect.volume;
    if (expect.faceCount) values["expectedFaces"] = static_cast<double>(*expect.faceCount);
    pr.values = std::move(values);
    return pr;
}

Piece failedPiece(protocol::Problem problem) {
    Piece p;
    p.problem = std::move(problem);
    return p;
}

std::string degreesText(double degrees) { return exactText(degrees); }

// ------------------------------------------------------------------------------------------------ the cross sections of a taper

// The area of the profile after its material is offset inwards by d (outwards for a negative d), sharp corners, as long as no
// wall of it vanishes: a quadratic polynomial of d, area0 - perimeter d + curvature d^2. For lines, arcs and circles it comes
// from the loops themselves: the perimeter shrinks by d times the turning of the smooth parts and by 2 d tan(e / 2) at a corner
// with the turning angle e (left turns positive; the material is on the left of every loop). Independent of the kernel, so it
// can judge what the kernel made.
struct AreaLaw {
    double area0 = 0.0, perimeter = 0.0, curvature = 0.0;
    double at(double d) const { return area0 - perimeter * d + curvature * d * d; }
    // Simpson's rule over three cross sections of a wall tilted by a ratio of d to length (exact for a quadratic).
    double volume(double length, double ratio) const {
        const double end = length * ratio;
        return length / 6.0 * (at(0.0) + 4.0 * at(end / 2.0) + at(end));
    }
};

struct Tangent {
    double x = 0.0, y = 0.0;
};

// Nothing when the profile has a curve other than a line, an arc and a circle, or a corner too sharp to take a tangent of.
std::optional<AreaLaw> areaLaw(const RegionInfo& region) {
    double perimeter = 0.0, smooth = 0.0, tangents = 0.0;
    const auto addLoop = [&](const Loop& loop, bool hole) -> bool {
        if (loop.curves.empty()) return false;
        double turning = 0.0, corners = 0.0;
        std::vector<std::pair<Tangent, Tangent>> ends;  // the tangent where each curve starts and where it ends
        for (const LoopCurve& c : loop.curves) {
            if (c.general != GeneralCurve::None) return false;
            if (c.circle) {
                if (loop.curves.size() != 1) return false;
                perimeter += 2.0 * kPi * c.radius;
                smooth += hole ? -2.0 * kPi : 2.0 * kPi;
                return true;
            }
            Tangent t0, t1;
            if (c.arc) {
                const double sign = c.clockwise ? -1.0 : 1.0;
                const double sx = c.start.x - c.center.x, sy = c.start.y - c.center.y;
                const double ex = c.end.x - c.center.x, ey = c.end.y - c.center.y;
                if (!(c.radius > 0.0)) return false;
                t0 = {-sign * sy / c.radius, sign * sx / c.radius};
                t1 = {-sign * ey / c.radius, sign * ex / c.radius};
                perimeter += c.radius * c.sweep;
                turning += sign * c.sweep;
            } else {
                const double dx = c.end.x - c.start.x, dy = c.end.y - c.start.y;
                const double length = std::hypot(dx, dy);
                if (!(length > 0.0)) return false;
                t0 = t1 = {dx / length, dy / length};
                perimeter += length;
            }
            ends.emplace_back(t0, t1);
        }
        double tanSum = 0.0;
        for (std::size_t i = 0; i < ends.size(); ++i) {
            const Tangent& a = ends[i].second;
            const Tangent& b = ends[(i + 1) % ends.size()].first;
            const double e = std::atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);
            if (std::abs(e) > kPi - 1e-3) return false;
            corners += e;
            tanSum += std::tan(e / 2.0);
        }
        // A closed loop turns once around: +2 pi for an outer loop, -2 pi for a hole. Anything else means the tangents were not read right.
        if (std::abs(turning + corners - (hole ? -2.0 * kPi : 2.0 * kPi)) > 1e-5) return false;
        smooth += turning;
        tangents += tanSum;
        return true;
    };
    if (!addLoop(region.outer, false)) return std::nullopt;
    for (const Loop& hole : region.holes)
        if (!addLoop(hole, true)) return std::nullopt;
    return AreaLaw{region.area, perimeter, (smooth + 2.0 * tangents) / 2.0};
}

// Whether every arc and circle of the profile keeps a radius above 0 when its material is offset inwards by d (outwards when
// negative). A wall of a cone cannot be told from the cone that passes its apex by the volume (the area law of a cone is the same on
// both sides of the apex), so this has to be asked on its own: a circle of radius 10 tilted by 60 degrees over 10 mm is no cone with
// a flat top but two cones tip to tip.
bool arcsSurvive(const RegionInfo& region, double d) {
    const auto loopSurvives = [&](const Loop& loop) {
        for (const LoopCurve& c : loop.curves) {
            if (c.general != GeneralCurve::None || !(c.circle || c.arc)) continue;
            // The material lies on the centre's side of a counter-clockwise arc or circle, on the far side of a clockwise one.
            const bool materialInside = c.circle ? &loop == &region.outer : !c.clockwise;
            if (c.radius - (materialInside ? d : -d) < 1e-9) return false;
        }
        return true;
    };
    if (!loopSurvives(region.outer)) return false;
    for (const Loop& hole : region.holes)
        if (!loopSurvives(hole)) return false;
    return true;
}

// ------------------------------------------------------------------------------------------------ offsets of the loops

double faceArea(const TopoDS_Face& face) {
    if (face.IsNull()) return 0.0;  // a failed face builder: nothing to measure (a release build of the kernel does not raise on null)
    GProp_GProps props;
    if (kernel::hasFreeForm(face)) BRepGProp::SurfaceProperties(face, props, 1e-9);
    else BRepGProp::SurfaceProperties(face, props);
    return std::abs(props.Mass());
}

gp_Pln planeOf(const Frame& frame) {
    return gp_Pln(gp_Ax3(pnt(frame.origin), dir(frame.normal), dir(frame.u)));
}

std::vector<TopoDS_Wire> wiresOf(const TopoDS_Shape& shape) {
    std::vector<TopoDS_Wire> out;
    for (TopExp_Explorer e(shape, TopAbs_WIRE); e.More(); e.Next()) out.push_back(TopoDS::Wire(e.Current()));
    return out;
}

// The profile face with its material offset inwards by d (outwards when negative) in one call, sharp corners; true when it comes
// back with as many loops as it had. A taper that makes a loop vanish, split, merge with another or run through the outside
// fails this.
bool keepsShape(const TopoDS_Face& face, double d, std::size_t loops) {
    if (std::abs(d) < 1e-12) return true;
    try {
        BRepOffsetAPI_MakeOffset offset(face, GeomAbs_Intersection);
        offset.Perform(-d);
        return offset.IsDone() && !offset.Shape().IsNull() && wiresOf(offset.Shape()).size() == loops;
    } catch (const Standard_Failure&) {
        return false;
    }
}

// How far the profile can be tilted before it closes: the largest offset d, up to dMax, for which keepsShape holds.
double closingOffset(const TopoDS_Face& face, double dMax, std::size_t loops) {
    double ok = 0.0, bad = dMax;
    for (int i = 0; i < 16; ++i) {
        const double mid = (ok + bad) / 2.0;
        (keepsShape(face, mid, loops) ? ok : bad) = mid;
    }
    return ok;
}

// ------------------------------------------------------------------------------------------------ a tilted prism

protocol::Problem unsupportedProblem(const std::string& f, double taperDeg, const std::string& why, std::vector<std::string> curves) {
    return problem(protocol::problem::kTaperUnsupported,
                   "Extrusion " + f + ": the kernel cannot tilt the walls of this profile by " + degreesText(taperDeg) + " degrees (" + why +
                       "). Try another angle, or change the profile.",
                   std::move(curves));
}

// The profile closes when its outline has moved by `reach` (mm).
protocol::Problem closesAfter(const std::string& f, double taperDeg, double length, double reach) {
    const double ratio = std::tan(radians(std::abs(taperDeg)));
    const double closesAt = ratio > 0.0 ? reach / ratio : length;
    auto p = problem(protocol::problem::kTaperCloses,
                     "Extrusion " + f + ": with a taper of " + degreesText(taperDeg) + " degrees the profile closes after about " + exactText(closesAt) +
                         " mm, before the distance of " + exactText(length) + " mm is reached. Use a smaller taper angle or a shorter distance.");
    p.values = std::map<std::string, double>{{"distance", closesAt}};
    return p;
}

// The profile cannot be moved as far as the taper moves it: it closes on the way, after the distance the kernel still moves it by. When the
// kernel cannot move it at all, that says nothing about closing, and the problem says so: taper_unsupported.
protocol::Problem closesProblem(const std::string& f, double taperDeg, double length, const TopoDS_Face& profile, std::size_t loops, const std::vector<std::string>& curves) {
    const double dEnd = length * std::tan(radians(std::abs(taperDeg)));
    // The offset is positive where the material shrinks: a positive taper shrinks it, a negative one grows it.
    const double reach = std::abs(closingOffset(profile, (taperDeg > 0.0 ? 1.0 : -1.0) * dEnd, loops));
    if (!(reach > 0.0)) return unsupportedProblem(f, taperDeg, "it gives no outline for the far end of the tilted walls", curves);
    return closesAfter(f, taperDeg, length, reach);
}

// The straight prism's walls tilted by DraftAngle: every wall, the profile plane as the neutral plane, pulled along `pull`.
// Nothing when the kernel refuses a wall or builds nothing usable; the refused curves are named in `refused`.
std::optional<BodyShape> draftPrism(const BodyShape& straight, const std::vector<std::pair<std::string, TopoDS_Face>>& walls, const Frame& base, const Vec3d& pull,
                                    double taperDeg, const std::string& f, kernel::Interrupt& interrupt, std::vector<std::string>& refused) {
    const auto stopHere = [&] { interrupt.throwIfStopped("Extrusion " + f); };
    try {
        BRepOffsetAPI_DraftAngle draft(straight.shape);
        const gp_Dir pullDir = dir(pull);
        const gp_Pln neutral(pnt(base.origin), pullDir);
        for (const auto& [id, wall] : walls) {
            draft.Add(wall, pullDir, radians(taperDeg), neutral);
            if (!draft.AddDone()) {
                refused.push_back(id);
                return std::nullopt;
            }
        }
        draft.Build();
        stopHere();
        if (!draft.IsDone() || draft.Shape().IsNull()) return std::nullopt;
        BodyShape out;
        out.shape = draft.Shape();
        out.history = straight.history;
        // The names follow the parts through ModifiedShape: the wall's own Modified() lists nothing, ModifiedShape reaches every part.
        const auto carry = [&](const std::vector<Named>& in, std::vector<Named>& to) {
            for (const Named& n : in) {
                TopoDS_Shape moved = draft.ModifiedShape(n.shape);
                if (moved.IsNull()) moved = n.shape;
                const bool against = moved.ShapeType() == TopAbs_EDGE   ? naming::carriedAgainstCurve(n, TopoDS::Edge(moved))
                                     : moved.ShapeType() == TopAbs_FACE ? naming::carriedAgainstAxis(n, TopoDS::Face(moved))
                                                                        : false;
                to.push_back({n.name, moved, against});
            }
        };
        carry(straight.faces, out.faces);
        carry(straight.edges, out.edges);
        carry(straight.vertices, out.vertices);
        verifyNames(out, "Extrusion " + f);
        return out;
    } catch (const EngineError& e) {
        // A name that does not fit the tilted shape is not a user error: the loft takes over. A stop passes.
        if (e.code() != protocol::err::kInternal) throw;
        return std::nullopt;
    } catch (const Standard_Failure&) {
        stopHere();
        return std::nullopt;
    }
}

// ------------------------------------------------------------------------------------------------ the loft way

struct Loop2 {
    TopoDS_Wire wire;
    bool hole = false;
};

std::vector<Loop2> loopsOf(const TopoDS_Face& face) {
    const TopoDS_Wire outer = BRepTools::OuterWire(face);
    std::vector<Loop2> loops;
    for (const TopoDS_Wire& w : wiresOf(face)) loops.push_back({w, !w.IsSame(outer)});
    std::stable_sort(loops.begin(), loops.end(), [](const Loop2& a, const Loop2& b) { return !a.hole && b.hole; });
    return loops;
}

// A loop's own region as a face on the plane (the inside of the wire, whichever way the wire runs).
// A failed builder gives a null face: checked, never asked blindly (OCCT of a release build does not raise on a failed builder).
TopoDS_Face loopFace(const gp_Pln& plane, const TopoDS_Wire& wire) {
    BRepBuilderAPI_MakeFace made(plane, wire, true);
    return made.IsDone() ? made.Face() : TopoDS_Face();
}

// The wire of a loop's face moved outwards by `grow` (inwards when negative), sharp corners; null when the offset is not one wire.
TopoDS_Wire offsetWire(const TopoDS_Face& face, double grow) {
    BRepOffsetAPI_MakeOffset offset(face, GeomAbs_Intersection);
    offset.Perform(grow);
    if (!offset.IsDone() || offset.Shape().IsNull()) return {};
    const std::vector<TopoDS_Wire> wires = wiresOf(offset.Shape());
    return wires.size() == 1 ? wires[0] : TopoDS_Wire();
}

// A closed loop of ONE edge (a closed spline, an ellipse), moved `left` mm to the left of its walking direction as one edge again:
// the exact offset curve (Geom_OffsetCurve) approximated by one B-spline to a micrometre, with the parameter of the original, so
// the ruling lines of the loft run along the normals and the wall stays one face. BRepOffsetAPI_MakeOffset cuts such a curve into
// many edges, and the loft then gets a face for each. Null when the kernel does not manage it.
TopoDS_Wire offsetClosedEdge(const TopoDS_Wire& wire, const gp_Dir& normal, double left) {
    try {
        TopExp_Explorer ex(wire, TopAbs_EDGE);
        if (!ex.More()) return {};
        const TopoDS_Edge edge = TopoDS::Edge(ex.Current());
        double first = 0.0, last = 0.0;
        TopLoc_Location location;
        occ::handle<Geom_Curve> basis = BRep_Tool::Curve(edge, location, first, last);
        if (basis.IsNull()) return {};
        basis = occ::down_cast<Geom_Curve>(basis->Transformed(location.Transformation()));
        // A reversed edge is walked against its curve: its left is the curve's right.
        const double side = edge.Orientation() == TopAbs_REVERSED ? -1.0 : 1.0;
        occ::handle<Geom_TrimmedCurve> trimmed = new Geom_TrimmedCurve(basis, first, last);
        occ::handle<Geom_OffsetCurve> offset = new Geom_OffsetCurve(trimmed, side * left, normal);
        GeomConvert_ApproxCurve approx(offset, 1e-4, GeomAbs_C2, 200, 8);
        if (!approx.IsDone() && !approx.HasResult()) return {};
        const occ::handle<Geom_BSplineCurve> curve = approx.Curve();
        if (curve.IsNull()) return {};
        BRepBuilderAPI_MakeVertex vertex(curve->StartPoint());
        BRep_Builder builder;
        builder.UpdateVertex(vertex.Vertex(), 1e-5);
        BRepBuilderAPI_MakeEdge made(curve, vertex.Vertex(), vertex.Vertex(), curve->FirstParameter(), curve->LastParameter());
        if (!made.IsDone()) return {};
        BRepBuilderAPI_MakeWire wireMaker(made.Edge());
        return wireMaker.IsDone() ? wireMaker.Wire() : TopoDS_Wire();
    } catch (const Standard_Failure&) {
        return {};
    }
}

int edgeCountOf(const TopoDS_Shape& shape) {
    ShapeMap edges;
    TopExp::MapShapes(shape, TopAbs_EDGE, edges);
    return edges.Extent();
}

bool hasFreeCurve(const TopoDS_Wire& wire) {
    for (TopExp_Explorer e(wire, TopAbs_EDGE); e.More(); e.Next()) {
        const GeomAbs_CurveType type = BRepAdaptor_Curve(TopoDS::Edge(e.Current())).GetType();
        if (type != GeomAbs_Line && type != GeomAbs_Circle) return true;
    }
    return false;
}

// The solid of a loft between two sections, turned right side out.
TopoDS_Shape outsideIn(const TopoDS_Shape& solid) {
    GProp_GProps props;
    BRepGProp::VolumeProperties(solid, props);
    return props.Mass() < 0.0 ? solid.Reversed() : solid;
}

// Gives the walls of a loft that are flat the plane they lie on. The kernel leaves the wall of a straight line as a free-form surface where the line has
// another length at the far end; as such no sketch can stand on it, and measuring it is slow. The faces stay the same ones, only their surface changes.
void makeFlatWallsPlanes(const TopoDS_Shape& solid) {
    const BRep_Builder builder;
    for (TopExp_Explorer it(solid, TopAbs_FACE); it.More(); it.Next()) {
        const TopoDS_Face face = TopoDS::Face(it.Current());
        TopLoc_Location location;
        const occ::handle<Geom_Surface> surface = BRep_Tool::Surface(face, location);
        if (surface.IsNull() || BRepAdaptor_Surface(face, false).GetType() != GeomAbs_BSplineSurface) continue;
        const GeomLib_IsPlanarSurface flat(surface, Precision::Confusion());
        if (!flat.IsPlanar()) continue;
        // The plane with the normal the surface has, so that the face keeps its outside.
        double u0 = 0.0, u1 = 0.0, v0 = 0.0, v1 = 0.0;
        surface->Bounds(u0, u1, v0, v1);
        gp_Pnt at;
        gp_Vec du, dv;
        surface->D1(0.5 * (u0 + u1), 0.5 * (v0 + v1), at, du, dv);
        const gp_Vec normal = du.Crossed(dv);
        if (normal.Magnitude() < Precision::Confusion()) continue;
        gp_Dir up = flat.Plan().Axis().Direction();
        if (normal.Dot(gp_Vec(up)) < 0.0) up.Reverse();
        const occ::handle<Geom_Plane> plane = new Geom_Plane(gp_Ax3(flat.Plan().Location(), up, flat.Plan().XAxis().Direction()));
        // A plane needs no curves in its parameters; the ones on the old surface go with it.
        for (TopExp_Explorer e(face, TopAbs_EDGE); e.More(); e.Next()) {
            const TopoDS_Edge edge = TopoDS::Edge(e.Current());
            builder.UpdateEdge(edge, occ::handle<Geom2d_Curve>(), surface, location, BRep_Tool::Tolerance(edge));
        }
        builder.UpdateFace(face, plane, location, BRep_Tool::Tolerance(face));
    }
}

// The loft of one loop: the loop at the profile plane and its offset curve at the far end, ruled. Faces named: the caps by `caps`
// (near, far), the walls of the loop's curves, everything else after the neighbours (naming::carryBody with no history).
// flatWalls: the walls of straight lines become planes (makeFlatWallsPlanes).
std::optional<BodyShape> loftLoop(const Loop2& loop, const TopoDS_Wire& top, const Vec3d& along, const ProfileFace& pf, const PrismNames& names,
                                  const std::string& capSuffix, const std::string& f, bool flatWalls, kernel::Interrupt& interrupt) {
    const auto stopHere = [&] { interrupt.throwIfStopped("Extrusion " + f); };
    gp_Trsf move;
    move.SetTranslation(gp_Vec(along.x, along.y, along.z));
    const TopoDS_Shape moved = BRepBuilderAPI_Transform(top, move, true).Shape();
    stopHere();
    if (moved.IsNull() || moved.ShapeType() != TopAbs_WIRE || loop.wire.IsNull()) return std::nullopt;
    BRepOffsetAPI_ThruSections loft(true, true);
    loft.AddWire(loop.wire);
    loft.AddWire(TopoDS::Wire(moved));
    loft.Build();
    stopHere();
    if (!loft.IsDone() || loft.Shape().IsNull()) return std::nullopt;
    if (flatWalls) makeFlatWallsPlanes(loft.Shape());
    const TopoDS_Shape solid = outsideIn(loft.Shape());

    BodyShape in;
    in.shape = solid;
    in.history.step = f;
    const std::string& tag = names.tag;
    in.faces.push_back({f + ":" + names.capNear + capSuffix + tag, loft.FirstShape()});
    in.faces.push_back({f + ":" + names.capFar + capSuffix + tag, loft.LastShape()});
    ShapeMap own;
    TopExp::MapShapes(loop.wire, TopAbs_EDGE, own);
    for (const auto& [id, edge] : pf.edges) {
        if (!own.Contains(edge)) continue;
        std::vector<TopoDS_Shape> made;
        for (const TopoDS_Shape& s : loft.Generated(edge)) made.push_back(s);
        std::stable_sort(made.begin(), made.end(), [](const TopoDS_Shape& a, const TopoDS_Shape& b) { return placedBefore(centreOf(a), centreOf(b)); });
        // A round wall runs the way its curve goes round it, like that of a straight extrusion (naming/face_direction.hpp).
        const TopoDS_Edge curve = TopoDS::Edge(edge.Oriented(TopAbs_FORWARD));
        for (std::size_t k = 0; k < made.size(); ++k)
            in.faces.push_back({f + ":" + names.side + ":" + id + (made.size() > 1 ? "#" + std::to_string(k + 1) : std::string()) + tag, made[k],
                                naming::againstAxisBy(curve, TopoDS::Face(made[k])).value_or(false)});
    }
    static const NCollection_List<TopoDS_Shape> nothing;
    const naming::ShapeHistory identity{[](const TopoDS_Shape&) { return false; }, [](const TopoDS_Shape&) -> const NCollection_List<TopoDS_Shape>& { return nothing; }};
    OpHistory history;
    history.step = f;
    try {
        BodyShape out = naming::carryBody(solid, in, identity, f, true, history);
        out.history = std::move(history);
        verifyNames(out, "Extrusion " + f);
        return out;
    } catch (const naming::NamingLost&) {
        return std::nullopt;
    }
}

// A profile with free-form curves, or one DraftAngle cannot tilt, tilted as a ruled loft per loop: the outer loop from its curve
// to its offset, every hole as a loft of its own (growing where the material shrinks) cut out of it. The expected volume comes
// from the areas of the offsets at three heights. ownOutlines: the offset of a loop with free curves and corners is not asked of the kernel
// (features/taper_outline.hpp); without it only where the kernel gives none.
Piece loftPiece(const ProfileFace& pf, const Frame& base, const Vec3d& pull, double length, double taperDeg, const PrismNames& names, const std::string& f,
                const ShapedExtrude& p, bool ownOutlines, kernel::Interrupt& interrupt) {
    const auto stopHere = [&] { interrupt.throwIfStopped("Extrusion " + f); };
    const gp_Pln plane = planeOf(base);
    const double sign = taperDeg > 0.0 ? 1.0 : -1.0;
    const double inset = sign * length * std::tan(radians(std::abs(taperDeg)));  // positive where the material shrinks
    const std::vector<Loop2> loops = loopsOf(pf.face);
    double areaStart = 0.0, areaMid = 0.0, areaEnd = 0.0;
    bool oneFacePerCurve = true;  // every offset curve has as many edges as the loop it comes from
    std::vector<TopoDS_Wire> tops;
    std::vector<bool> ours;  // which of them are outlines of ours; the walls from an outline of the kernel stay the surfaces they always were
    std::vector<std::string> curves;
    for (const auto& [id, edge] : pf.edges) curves.push_back(id);
    for (const Loop2& loop : loops) {
        const TopoDS_Face region = loopFace(plane, loop.wire);
        stopHere();
        if (region.IsNull()) return failedPiece(unsupportedProblem(f, taperDeg, "the kernel could not make a face of a loop of the profile", curves));
        // The material shrinks by `inset`: an outer loop moves inwards, a hole outwards.
        TopoDS_Wire top, mid;
        bool isOurs = false;
        const double area0 = faceArea(region);
        if (edgeCountOf(loop.wire) == 1) {
            // The wire of a face has its material on the left; the area says whether that holds here, and the side is turned
            // round when it does not.
            for (const double side : {1.0, -1.0}) {
                mid = offsetClosedEdge(loop.wire, plane.Axis().Direction(), side * inset / 2.0);
                if (mid.IsNull()) continue;
                const double moved = faceArea(loopFace(plane, mid));
                if (((loop.hole ? moved > area0 : moved < area0) == (inset > 0.0))) {
                    top = offsetClosedEdge(loop.wire, plane.Axis().Direction(), side * inset);
                    break;
                }
                mid = TopoDS_Wire();
            }
        } else {
            const double grow = loop.hole ? inset : -inset;
            const bool own = ownOutlines && hasFreeCurve(loop.wire);
            if (!own) {
                top = offsetWire(region, grow);
                mid = offsetWire(region, grow / 2.0);
            }
            // Nothing from the kernel need not mean that the outline closes: it cannot open a corner beside a free curve.
            if (own || ((top.IsNull() || mid.IsNull()) && hasFreeCurve(loop.wire))) {
                MovedOutline moved = movedOutline(region, plane.Axis().Direction(), grow);
                stopHere();
                if (moved.closesAt) return failedPiece(closesAfter(f, taperDeg, length, *moved.closesAt));
                if (!moved.ok()) return failedPiece(unsupportedProblem(f, taperDeg, moved.why, curves));
                isOurs = true;
                top = moved.end;
                mid = moved.half;
            }
        }
        stopHere();
        if (!top.IsNull() && edgeCountOf(top) != edgeCountOf(loop.wire)) oneFacePerCurve = false;
        if (top.IsNull() || mid.IsNull()) return failedPiece(closesProblem(f, taperDeg, length, pf.face, loops.size(), curves));
        const double sgn = loop.hole ? -1.0 : 1.0;
        areaStart += sgn * faceArea(region);
        areaMid += sgn * faceArea(loopFace(plane, mid));
        areaEnd += sgn * faceArea(loopFace(plane, top));
        tops.push_back(top);
        ours.push_back(isOurs);
    }
    stopHere();
    const double volume = length / 6.0 * (areaStart + 4.0 * areaMid + areaEnd);
    if (!(areaEnd > 0.0) || !(volume > 0.0)) return failedPiece(closesProblem(f, taperDeg, length, pf.face, loops.size(), curves));

    const Vec3d along = pull * length;
    std::optional<BodyShape> body;
    for (std::size_t i = 0; i < loops.size(); ++i) {
        const std::string suffix = loops[i].hole ? "@hole" + std::to_string(i) : std::string();
        std::optional<BodyShape> loft = loftLoop(loops[i], tops[i], along, pf, names, suffix, f, ours[i], interrupt);
        if (!loft) return failedPiece(unsupportedProblem(f, taperDeg, "the kernel could not loft the profile to its offset curve", curves));
        if (!body) {
            body = std::move(loft);
            continue;
        }
        CombineParams cp;
        cp.step = f;
        cp.label = "Extrusion " + f + " (hole of the tapered profile)";
        cp.toolWhat = "the hole";
        cp.cancelled = p.cancelled;
        CombineOutcome cut = combine(*body, *loft, CombineOp::Cut, cp);
        if (cut.problem || !cut.body) return failedPiece(unsupportedProblem(f, taperDeg, "the kernel could not cut a hole out of the tilted profile", curves));
        body = std::move(cut.body);
    }
    Piece piece;
    piece.body = std::move(body);
    piece.volume = volume;
    if (oneFacePerCurve) piece.faces = static_cast<int>(pf.edges.size()) + 2;
    piece.tolerance = kLoftTolerance;
    piece.lofted = true;
    return piece;
}

// ------------------------------------------------------------------------------------------------ one piece

// One prism from the plane `base` along `along` (signed, mm) with its walls tilted by taperDeg, named by `names`.
Piece buildPiece(const RegionInfo& region, const Frame& base, double along, double taperDeg, const PrismNames& names, const ShapedExtrude& p,
                 kernel::Interrupt& interrupt) {
    const std::string& f = p.featureId;
    const auto stopHere = [&] { interrupt.throwIfStopped("Extrusion " + f); };
    const double length = std::abs(along);
    const Vec3d pull = base.normal * (along < 0.0 ? -1.0 : 1.0);
    const int wallCount = static_cast<int>(region.curveCount());

    if (std::abs(taperDeg) < 1e-12) {
        ExtrudeParams ep;
        ep.featureId = f;
        ep.extent = "oneSide";
        ep.distance = along;
        ep.cancelled = p.cancelled;
        ExtrudeOutcome straight = extrudeRegionNamed(region, base, ep, names);
        Piece piece;
        piece.body = std::move(straight.body);
        piece.problem = std::move(straight.problem);
        piece.volume = region.area * length;
        piece.faces = wallCount + 2;
        piece.check = std::move(straight.check);
        return piece;
    }

    CheckedProfileFace checked = checkedProfileFace(region, base, "Extrusion " + f, p.cancelled);
    if (!checked.face) return failedPiece(std::move(*checked.problem));
    const ProfileFace& pf = *checked.face;
    BRepPrimAPI_MakePrism prism(pf.face, gp_Vec(pull.x * length, pull.y * length, pull.z * length), false, true);
    stopHere();
    if (!prism.IsDone()) return failedPiece(problem(protocol::problem::kKernelFailed, "Extrusion " + f + ": the kernel did not build the prism."));
    const BodyShape straight = namedPrism(prism, pf, f, names);
    std::vector<std::string> curves;
    for (const auto& [id, edge] : pf.edges) curves.push_back(id);
    const std::size_t loops = region.holes.size() + 1;

    // A wall that runs through its own apex before the distance is reached is a profile that closes.
    if (!arcsSurvive(region, (taperDeg > 0.0 ? 1.0 : -1.0) * length * std::tan(radians(std::abs(taperDeg)))))
        return failedPiece(closesProblem(f, taperDeg, length, pf.face, loops, curves));

    // 1. DraftAngle, for the profiles it can tilt (planes, cylinders and cones as walls), judged by the exact areas.
    const std::optional<AreaLaw> law = areaLaw(region);
    std::vector<std::pair<std::string, TopoDS_Face>> walls;
    bool tiltable = law.has_value();
    std::vector<std::string> refused;
    if (tiltable)
        for (const auto& [id, edge] : pf.edges) {
            // A release build of the kernel does not raise on an empty list: ask first; the loft takes a profile the prism gives no wall for.
            const NCollection_List<TopoDS_Shape>& generated = prism.Generated(edge);
            if (generated.Extent() != 1 || generated.First().ShapeType() != TopAbs_FACE) {
                tiltable = false;
                refused.push_back(id);
                continue;
            }
            const TopoDS_Face wall = TopoDS::Face(generated.First());
            const GeomAbs_SurfaceType type = BRepAdaptor_Surface(wall, false).GetType();
            if (type != GeomAbs_Plane && type != GeomAbs_Cylinder && type != GeomAbs_Cone) {
                tiltable = false;
                refused.push_back(id);
            } else {
                walls.emplace_back(id, wall);
            }
        }
    if (tiltable) {
        std::optional<BodyShape> tilted = draftPrism(straight, walls, base, pull, taperDeg, f, interrupt, refused);
        if (tilted) {
            const kernel::ShapeFacts facts = kernel::inspectShape(tilted->shape);
            stopHere();
            kernel::Expectation expect;
            expect.volume = law->volume(length, std::tan(radians(taperDeg)));
            expect.relativeTolerance = kDraftTolerance;
            expect.faceCount = wallCount + 2;
            if (kernel::checkPlausible(facts, expect, "Extrusion " + f).empty()) {
                Piece piece;
                piece.body = std::move(tilted);
                piece.volume = *expect.volume;
                piece.faces = wallCount + 2;
                piece.tolerance = kDraftTolerance;
                piece.check = stepCheckOf(facts, expect);
                return piece;
            }
        }
    }

    // 2. The loft, for what DraftAngle cannot tilt (or built wrong): free-form curves, ellipses.
    // The kernel's own outline of a loop with free curves can be wrong where a corner opens far; the check finds that, and the loft is made once more
    // with outlines of ours.
    const auto loftChecked = [&](bool ownOutlines) {
        Piece piece = loftPiece(pf, base, pull, length, taperDeg, names, f, p, ownOutlines, interrupt);
        if (!piece.body) return piece;
        const kernel::ShapeFacts facts = kernel::inspectShape(piece.body->shape);
        stopHere();
        kernel::Expectation expect;
        expect.volume = piece.volume;
        expect.relativeTolerance = piece.tolerance;
        expect.faceCount = piece.faces;
        const std::string implausible = kernel::checkPlausible(facts, expect, "Extrusion " + f);
        if (!implausible.empty()) return failedPiece(unsupportedProblem(f, taperDeg, "the tilted result failed its check: " + implausible, curves));
        piece.check = stepCheckOf(facts, expect);
        return piece;
    };
    Piece lofted = loftChecked(false);
    if (lofted.body) return lofted;
    const std::vector<Loop2> wires = loopsOf(pf.face);
    if (std::any_of(wires.begin(), wires.end(), [](const Loop2& loop) { return edgeCountOf(loop.wire) > 1 && hasFreeCurve(loop.wire); })) {
        Piece own = loftChecked(true);
        // What our outline says about closing is followed corner by corner, so its word is the one to pass on.
        if (own.body || own.problem) return own;
    }
    // Both ways failed: a profile that closes before the distance explains it; otherwise the kernel could not tilt it.
    if (lofted.problem && lofted.problem->code == protocol::problem::kTaperCloses) return lofted;
    if (!keepsShape(pf.face, (taperDeg > 0.0 ? 1.0 : -1.0) * length * std::tan(radians(std::abs(taperDeg))), loops))
        if (Piece closes = failedPiece(closesProblem(f, taperDeg, length, pf.face, loops, curves)); !lofted.problem || closes.problem->code == protocol::problem::kTaperCloses) return closes;
    return lofted.problem ? lofted : failedPiece(unsupportedProblem(f, taperDeg, "the kernel did not tilt the walls", refused.empty() ? curves : refused));
}

// ------------------------------------------------------------------------------------------------ the pieces joined

// Two pieces on the two sides of the profile plane, joined into one solid; the caps on the plane vanish, the walls meet at an edge.
Piece joinPieces(Piece a, Piece b, const std::string& f, const CancelCheck& cancelled) {
    if (a.problem) return a;
    if (b.problem) return b;
    CombineParams cp;
    cp.step = f;
    cp.label = "Extrusion " + f + " (both sides)";
    cp.toolWhat = "the second side";
    cp.cancelled = cancelled;
    CombineOutcome joined = combine(*a.body, *b.body, CombineOp::Join, cp);
    if (joined.problem || !joined.body) return failedPiece(joined.problem ? std::move(*joined.problem) : problem(protocol::problem::kKernelFailed, "Extrusion " + f + ": both sides could not be joined."));
    Piece out;
    out.body = std::move(joined.body);
    out.volume = a.volume + b.volume;
    // Every wall of one side stays a face of its own besides the walls of the other (the names of both are the step's own, so
    // nothing is merged across the edge on the profile plane).
    if (a.faces && b.faces) out.faces = *a.faces + *b.faces - 2;
    out.tolerance = std::max(a.tolerance, b.tolerance);
    out.lofted = a.lofted || b.lofted;
    return out;
}

// ------------------------------------------------------------------------------------------------ up to a plane

std::vector<gp_Pnt> profilePoints(const TopoDS_Face& face) {
    std::vector<gp_Pnt> points;
    for (TopExp_Explorer e(face, TopAbs_EDGE); e.More(); e.Next()) {
        const BRepAdaptor_Curve curve(TopoDS::Edge(e.Current()));
        const double u0 = curve.FirstParameter(), u1 = curve.LastParameter();
        for (int i = 0; i <= 32; ++i) points.push_back(curve.Value(u0 + (u1 - u0) * i / 32.0));
    }
    return points;
}

// The piece of a long prism between its start cap and the plane. Nothing when the plane does not cut it. The cap on the plane is
// named <step>:end (one piece) or <step>:end#1, #2 ... (by position).
std::optional<BodyShape> cutAtPlane(const BodyShape& prism, const gp_Pln& plane, const gp_Pnt& around, double reach, const std::string& f, const ShapedExtrude& p,
                                    kernel::Interrupt& interrupt) {
    const auto stopHere = [&] { interrupt.throwIfStopped("Extrusion " + f); };
    double u = 0.0, v = 0.0;
    ElSLib::PlaneParameters(plane.Position(), around, u, v);
    const double half = 4.0 * (reach + 1.0);
    const TopoDS_Face cutter = BRepBuilderAPI_MakeFace(plane, u - half, u + half, v - half, v + half).Face();
    NCollection_List<TopoDS_Shape> arguments, tools;
    arguments.Append(prism.shape);
    tools.Append(cutter);
    BRepAlgoAPI_Splitter split;
    split.SetArguments(arguments);
    split.SetTools(tools);
    split.SetNonDestructive(true);
    split.Build(interrupt.range());
    stopHere();
    if (!split.IsDone() || split.HasErrors()) return std::nullopt;
    // The kept piece holds the start cap (the first face of the prism, or what the split made of it).
    const TopoDS_Shape& cap = prism.faces.front().shape;
    std::vector<TopoDS_Shape> images;
    for (const TopoDS_Shape& s : split.Modified(cap)) images.push_back(s);
    if (images.empty()) images.push_back(cap);
    TopoDS_Shape kept;
    int solids = 0;
    for (TopExp_Explorer e(split.Shape(), TopAbs_SOLID); e.More(); e.Next()) {
        ++solids;
        ShapeMap faces;
        TopExp::MapShapes(e.Current(), TopAbs_FACE, faces);
        for (const TopoDS_Shape& image : images)
            if (faces.Contains(image)) kept = e.Current();
    }
    if (solids < 2 || kept.IsNull()) return std::nullopt;

    OpHistory history;
    history.step = f;
    history.entries = prism.history.entries;
    const naming::ShapeHistory op{[&](const TopoDS_Shape& s) { return split.IsDeleted(s); },
                                  [&](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& { return split.Modified(s); }};
    BodyShape out = naming::carryBody(kept, prism, op, f, true, history);
    // The cap on the plane is the one face of the piece that comes from the plane: named like the far cap of an extrusion.
    // (also where an edge or vertex is named after it: "<step>:edge:<step>:face|...").
    const std::string madeName = f + ":face";
    const std::string endName = f + ":end" + p.tag;
    const auto rename = [&](std::string& name) {
        for (std::size_t at = name.find(madeName); at != std::string::npos; at = name.find(madeName, at + endName.size())) {
            const std::size_t after = at + madeName.size();
            if (after < name.size() && name[after] != '#' && name[after] != '|' && name[after] != ':') continue;
            name.replace(at, madeName.size(), endName);
        }
    };
    for (auto* list : {&out.faces, &out.edges, &out.vertices})
        for (Named& n : *list) rename(n.name);
    for (OpHistory::Entry& entry : history.entries) {
        rename(entry.input);
        for (std::string& o : entry.outputs) rename(o);
    }
    out.history = std::move(history);
    verifyNames(out, "Extrusion " + f);
    return out;
}

} // namespace

// ------------------------------------------------------------------------------------------------ the extrusion

ExtrudeOutcome extrudeShaped(const RegionInfo& region, const Frame& frame, const ShapedExtrude& p) {
    ExtrudeOutcome out;
    const std::string& f = p.featureId;
    const auto zero = [&](double length) -> std::optional<protocol::Problem> {
        if (std::abs(length) >= Precision::Confusion()) return std::nullopt;
        return problem(protocol::problem::kExtrudeZeroDistance,
                       "Extrusion " + f + ": the distance " + exactText(length) + " mm is below the kernel's precision of " + exactText(Precision::Confusion()) +
                           " mm, so it counts as 0 mm; an extrusion needs a length.");
    };
    kernel::Interrupt interrupt(p.cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped("Extrusion " + f); };
    try {
        // The extrusion starts on the profile plane moved along its normal.
        const Frame start = std::abs(p.startOffset) > 0.0 ? frame.offset(p.startOffset) : frame;
        PrismNames plain;
        plain.tag = p.tag;
        const bool tapered = std::abs(p.taper) > 1e-12;
        const bool tapered2 = p.extent == "twoSides" && std::abs(p.taper2) > 1e-12;
        const int wallCount = static_cast<int>(region.curveCount());
        Piece result;

        if (p.extent == "oneSide") {
            if (auto z = zero(p.distance)) {
                out.problem = std::move(z);
                return out;
            }
            // Without a taper this is the plain extrusion, judged by it and nothing else.
            if (!tapered) {
                ExtrudeParams ep;
                ep.featureId = f;
                ep.extent = "oneSide";
                ep.distance = p.distance;
                ep.cancelled = p.cancelled;
                return extrudeRegionNamed(region, start, ep, plain);
            }
            result = buildPiece(region, start, p.distance, p.taper, plain, p, interrupt);
        } else if (p.extent == "symmetric") {
            const double thickness = std::abs(p.distance);
            if (auto z = zero(thickness)) {
                out.problem = std::move(z);
                return out;
            }
            if (!tapered) {
                // One prism over the whole thickness, half on each side of the profile plane, names as a plain extrusion.
                ExtrudeParams ep;
                ep.featureId = f;
                ep.extent = "symmetric";
                ep.distance = thickness;
                ep.cancelled = p.cancelled;
                return extrudeRegionNamed(region, start, ep, plain);
            } else {
                PrismNames a = plain, b = plain;
                a.capNear = "mid";
                b.capNear = "mid2";
                b.capFar = "start";
                b.side = "side2";
                b.lateral = "lateral2";
                b.seam = "seam2";
                Piece first = buildPiece(region, start, thickness / 2.0, p.taper, a, p, interrupt);
                Piece second = first.problem ? Piece() : buildPiece(region, start, -thickness / 2.0, p.taper, b, p, interrupt);
                result = joinPieces(std::move(first), std::move(second), f, p.cancelled);
            }
        } else if (p.extent == "twoSides") {
            if (auto z = zero(p.distance)) {
                out.problem = std::move(z);
                return out;
            }
            if (auto z = zero(p.distance2)) {
                out.problem = std::move(z);
                return out;
            }
            if (p.distance < 0.0 || p.distance2 < 0.0) {
                out.problem = problem(protocol::problem::kExtrudeZeroDistance,
                                      "Extrusion " + f + ": both lengths of an extrusion to two sides must be above 0 mm (the first goes along the profile normal, the second against it).");
                return out;
            }
            if (!tapered && !tapered2) {
                // One prism from the far end of the second side to the far end of the first.
                ExtrudeParams ep;
                ep.featureId = f;
                ep.extent = "oneSide";
                ep.distance = p.distance + p.distance2;
                ep.cancelled = p.cancelled;
                return extrudeRegionNamed(region, start.offset(-p.distance2), ep, plain);
            } else {
                PrismNames a = plain, b = plain;
                a.capNear = "mid";
                b.capNear = "mid2";
                b.capFar = "start";
                b.side = "side2";
                b.lateral = "lateral2";
                b.seam = "seam2";
                Piece first = buildPiece(region, start, p.distance, p.taper, a, p, interrupt);
                Piece second = first.problem ? Piece() : buildPiece(region, start, -p.distance2, p.taper2, b, p, interrupt);
                result = joinPieces(std::move(first), std::move(second), f, p.cancelled);
            }
        } else if (p.extent == "toObject") {
            if (!p.toPlane) throw EngineError(protocol::err::kInternal, "Extrusion " + f + ": the extent toObject came without a plane.");
            const double sign = p.distance < 0.0 ? -1.0 : 1.0;
            const Vec3d pull = start.normal * sign;
            const gp_Dir pullDir = dir(pull);
            const gp_Dir planeNormal = p.toPlane->Axis().Direction();
            const double across = pullDir.Dot(planeNormal);
            const auto misses = [&](const std::string& why) {
                out.problem = problem(protocol::problem::kToObjectMisses, "Extrusion " + f + ": the extrusion of the profile never reaches the plane it should run up to (" + why + ").");
                return out;
            };
            if (std::abs(across) < 1e-9) return misses("it runs parallel to it");
            CheckedProfileFace checked = checkedProfileFace(region, start, "Extrusion " + f, p.cancelled);
            if (!checked.face) {
                out.problem = std::move(checked.problem);
                return out;
            }
            // Where each point of the profile meets the plane, along the extrusion direction.
            const auto reachOf = [&](const gp_Pnt& point) { return gp_Vec(point, p.toPlane->Location()).Dot(gp_Vec(planeNormal)) / across; };
            double tMin = 1e300, tMax = -1e300;
            for (const gp_Pnt& point : profilePoints(checked.face->face)) {
                const double t = reachOf(point);
                tMin = std::min(tMin, t);
                tMax = std::max(tMax, t);
            }
            if (!(tMin > 1e-9)) return misses(tMax > 1e-9 ? "the plane cuts through the profile" : "the plane lies behind the profile");
            const gp_Pnt around = kernel::measurePlanarFace(checked.face->face).centre;
            const double tCentre = reachOf(around);
            stopHere();
            // A little more than needed, so the plane cuts the prism everywhere; the rest is cut away.
            const double length = tMax + 0.01 * tMax + 0.01;
            Piece prism = buildPiece(region, start, sign * length, p.taper, plain, p, interrupt);
            if (prism.problem) {
                out.problem = std::move(prism.problem);
                return out;
            }
            std::optional<BodyShape> cut = cutAtPlane(*prism.body, *p.toPlane, around, tMax + length, f, p, interrupt);
            if (!cut) return misses("the prism does not cross it");
            result.body = std::move(cut);
            result.faces = wallCount + 2;
            // Without a taper the volume is the area times the reach at the centre of the profile (the reach is linear over the
            // plane); with one it is known only for a plane across the direction.
            if (!tapered) {
                result.volume = region.area * tCentre;
            } else if (const std::optional<AreaLaw> law = areaLaw(region); law && std::abs(std::abs(across) - 1.0) < 1e-9) {
                result.volume = law->volume(tCentre, std::tan(radians(p.taper)));
                result.tolerance = kDraftTolerance;
            } else {
                result.volume = -1.0;  // not known
                result.faces.reset();
            }
            if (prism.lofted) {
                result.faces.reset();
                result.tolerance = kLoftTolerance;
            }
        } else {
            throw EngineError(protocol::err::kInternal, "Extrusion " + f + ": the extent " + p.extent + " is not known.");
        }

        if (result.problem) {
            out.problem = std::move(result.problem);
            return out;
        }
        if (!result.body) throw EngineError(protocol::err::kInternal, "Extrusion " + f + ": a piece gave neither a body nor a problem.");
        verifyNames(*result.body, "Extrusion " + f);
        if (result.check) {
            out.check = std::move(result.check);
            out.body = std::move(result.body);
            return out;
        }
        const kernel::ShapeFacts facts = kernel::inspectShape(result.body->shape);
        stopHere();
        kernel::Expectation expect;
        if (result.volume > 0.0) expect.volume = result.volume;
        expect.relativeTolerance = result.tolerance;
        expect.faceCount = result.faces;
        out.check = stepCheckOf(facts, expect);
        const std::string implausible = kernel::checkPlausible(facts, expect, "Extrusion " + f);
        if (!implausible.empty()) {
            out.problem = implausibleProblem(facts, expect, implausible);
            return out;
        }
        out.body = std::move(result.body);
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        stopHere();
        out.problem = problem(protocol::problem::kKernelFailed, "Extrusion " + f + ": the kernel failed (" + describeFailure() + ").");
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ several regions

namespace {

// The first curve of the outer loop: names the region where several are extruded together. Two regions can share it (the cells of a grid of
// crossing lines have the same lines around them); where their names then meet, several_parts.hpp tells them apart.
std::string regionTag(const RegionInfo& region) {
    const std::vector<std::string> ids = region.outerIds();
    return "@" + (ids.empty() ? region.key : ids.front());
}

// How many regions the largest group has whose members hang together: two regions touch along a curve when the same piece of it
// (LoopCurve::id) bounds both.
std::size_t largestTouchingGroup(const std::vector<SketchProfile>& profiles) {
    std::vector<std::size_t> parent(profiles.size());
    std::iota(parent.begin(), parent.end(), std::size_t{0});
    const auto root = [&parent](std::size_t i) {
        while (parent[i] != i) i = parent[i] = parent[parent[i]];
        return i;
    };
    std::unordered_map<std::string, std::size_t> firstAt;
    for (std::size_t i = 0; i < profiles.size(); ++i) {
        const auto visit = [&](const Loop& loop) {
            for (const LoopCurve& c : loop.curves)
                if (const auto [at, added] = firstAt.emplace(c.id, i); !added) parent[root(i)] = root(at->second);
        };
        visit(profiles[i].region.outer);
        for (const Loop& hole : profiles[i].region.holes) visit(hole);
    }
    std::vector<std::size_t> members(profiles.size(), 0);
    std::size_t largest = 0;
    for (std::size_t i = 0; i < profiles.size(); ++i) largest = std::max(largest, ++members[root(i)]);
    return largest;
}

// The bodies of the regions as one body: the ones that touch joined into one solid. volume: what the regions hold together.
ExtrudeOutcome joinRegions(std::vector<BodyShape> parts, double volume, const ShapedExtrude& p, kernel::Interrupt& interrupt) {
    ExtrudeOutcome out;
    const std::string& f = p.featureId;
    const auto stopHere = [&] { interrupt.throwIfStopped("Extrusion " + f); };
    // The pieces that touch become one solid; the others stay solids of the same body.
    std::vector<BodyShape> clusters;
    // The space each cluster takes, its tolerances included. Two pieces whose boxes stay clear of each other cannot meet: their join
    // would only come back as disjoint, after two booleans. Many small regions (a grille, a field of contacts) are nothing but such
    // pairs, and their number grows with the square of the regions. Boxes that meet say nothing, so those pairs are still joined.
    std::vector<Bnd_Box> spaces;
    const auto spaceOf = [](const BodyShape& piece) {
        Bnd_Box box;
        BRepBndLib::Add(piece.shape, box, false);  // from the geometry: the box of a mesh can stay inside a curved face
        box.Enlarge(std::max(Precision::Confusion(), vertexTolerance(piece.shape)));
        return box;
    };
    for (BodyShape& part : parts) {
        BodyShape current = std::move(part);
        Bnd_Box space = spaceOf(current);
        stopHere();
        for (std::size_t i = 0; i < clusters.size();) {
            if (spaces[i].IsOut(space)) {
                ++i;
                continue;
            }
            CombineParams cp;
            cp.step = f;
            cp.label = "Extrusion " + f + " (regions)";
            cp.toolWhat = "a further region";
            cp.cancelled = p.cancelled;
            CombineOutcome joined = combine(clusters[i], current, CombineOp::Join, cp);
            if (joined.problem && joined.problem->code == protocol::problem::kJoinDisjoint) {
                ++i;
                continue;
            }
            if (joined.problem || !joined.body) {
                out.problem = std::move(joined.problem);
                return out;
            }
            current = std::move(*joined.body);
            space = spaceOf(current);
            clusters.erase(clusters.begin() + static_cast<std::ptrdiff_t>(i));
            spaces.erase(spaces.begin() + static_cast<std::ptrdiff_t>(i));
        }
        clusters.push_back(std::move(current));
        spaces.push_back(space);
    }
    BodyShape body;
    if (clusters.size() == 1) {
        body = std::move(clusters.front());
    } else {
        BRep_Builder builder;
        TopoDS_Compound compound;
        builder.MakeCompound(compound);
        body.history.step = f;
        for (BodyShape& c : clusters) {
            builder.Add(compound, c.shape);
            for (Named& n : c.faces) body.faces.push_back(std::move(n));
            for (Named& n : c.edges) body.edges.push_back(std::move(n));
            for (Named& n : c.vertices) body.vertices.push_back(std::move(n));
            for (OpHistory::Entry& e : c.history.entries) body.history.entries.push_back(std::move(e));
        }
        body.shape = compound;
    }
    verifyNames(body, "Extrusion " + f);
    const kernel::ShapeFacts facts = kernel::inspectShape(body.shape);
    stopHere();
    kernel::Expectation expect;
    expect.volume = volume;
    expect.relativeTolerance = 1e-3;
    expect.solidCount = static_cast<int>(clusters.size());
    protocol::StepCheck check;
    const std::optional<protocol::Problem> bad = checkResult(facts, expect, "Extrusion " + f, check);
    out.check = check;
    if (bad) {
        out.problem = bad;
        return out;
    }
    out.body = std::move(body);
    return out;
}

} // namespace

ExtrudeOutcome extrudeShapedRegions(const std::vector<SketchProfile>& profiles, const ShapedExtrude& p) {
    ExtrudeOutcome out;
    if (profiles.empty()) throw EngineError(protocol::err::kInternal, "Extrusion " + p.featureId + ": no region to extrude.");
    const std::string& f = p.featureId;
    // Before anything is built: every region that touches costs a join checked on the whole solid so far.
    if (const std::size_t touching = largestTouchingGroup(profiles); touching > protocol::kMaxTouchingExtrudeRegions) {
        out.problem = problem(protocol::problem::kExtrudeTooManyTouching,
                              "Extrusion " + f + ": " + std::to_string(touching) + " of its regions hang together, each touching the next; one extrusion joins at most " +
                                  std::to_string(protocol::kMaxTouchingExtrudeRegions) + " such regions. Spread them over several extrusions, or remove the lines between them.");
        out.problem->values = std::map<std::string, double>{{"regions", static_cast<double>(touching)}, {"allowed", static_cast<double>(protocol::kMaxTouchingExtrudeRegions)}};
        return out;
    }
    kernel::Interrupt interrupt(p.cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped("Extrusion " + f); };
    try {
        // One extrusion per region. The first keeps the plain names.
        std::vector<BodyShape> parts;
        double volume = 0.0;
        for (std::size_t i = 0; i < profiles.size(); ++i) {
            ShapedExtrude one = p;
            one.tag = i == 0 ? std::string() : regionTag(profiles[i].region);
            ExtrudeOutcome part = extrudeShaped(profiles[i].region, profiles[i].frame, one);
            if (part.problem || !part.body) {
                out.problem = std::move(part.problem);
                out.check = std::move(part.check);
                return out;
            }
            volume += part.check ? part.check->expectedVolume.value_or(part.check->volume) : 0.0;
            parts.push_back(std::move(*part.body));
        }
        return assembleParts(std::move(parts), profiles, "Extrusion " + f, [&](std::vector<BodyShape> pieces) { return joinRegions(std::move(pieces), volume, p, interrupt); });
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        stopHere();
        out.problem = problem(protocol::problem::kKernelFailed, "Extrusion " + f + ": the kernel failed (" + describeFailure() + ").");
    }
    return out;
}

} // namespace hc::features
