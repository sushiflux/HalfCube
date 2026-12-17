// Small kernel helpers shared by the modelling operations of the engine (profile faces, extrusions, combining bodies,
// display meshes): problems and numbers for messages, the name and result checks of an operation, and lookups of named
// parts and their places. Internal to the engine; nothing here is part of the protocol.
#pragma once

#include "generated/protocol.hpp"
#include "kernel/shape_check.hpp"
#include "model/document.hpp"
#include "model/geometry.hpp"

#include <BRepAlgoAPI_BooleanOperation.hxx>
#include <NCollection_IndexedDataMap.hxx>
#include <NCollection_IndexedMap.hxx>
#include <NCollection_List.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>

#include <functional>
#include <optional>
#include <string>
#include <vector>

namespace hc::model::detail {

using ShapeMap = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;
using AncestorMap = NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher>;

gp_Pnt pnt(Vec3d v);
gp_Dir dir(Vec3d v);

protocol::Problem problem(const char* code, const std::string& message, std::vector<std::string> refs = {});

// A number for a message, with up to 10 significant digits.
std::string exactText(double v);

// The text of the exception being handled (OCCT's Standard_Failure or a std::exception); call it inside a catch block only.
std::string describeFailure();

// The kind of surface a face lies on, as BodyFace.surface names it.
const char* surfaceKind(const TopoDS_Face& f);

// The kind of curve an edge runs along, as BodyEdge.curve names it: line, circle (whole or an arc), ellipse (whole or an arc),
// bspline (Bezier curves too), other.
const char* curveKind(const TopoDS_Edge& e);

// The outward normal of a planar face as it sits in its solid: the surface normal (D1U x D1V, the axis of a direct
// placement, its opposite for an indirect one), reversed for a reversed face; in a valid solid it points out of the material.
gp_Dir outwardNormal(const TopoDS_Face& face, const gp_Pln& plane);

protocol::Vec3 vec3(double x, double y, double z);

// Every face, edge and vertex of the body must carry exactly one name, every name must hit exactly one part, and no name
// may be used twice. A violation is a bug of our naming, never a user error: throws EngineError(internal), for a name used twice
// NameGivenTwice, so a step made of several parts can tell them apart and try again (features/several_parts.hpp).
class NameGivenTwice final : public EngineError {
public:
    using EngineError::EngineError;
};
void verifyNames(const BodyShape& body, const std::string& label);

// The check values of a step and, when the result fails them, the problem (result_invalid or result_implausible).
std::optional<protocol::Problem> checkResult(const kernel::ShapeFacts& facts, const kernel::Expectation& expect, const std::string& label,
                                             protocol::StepCheck& check);

// The face of `body` that `named` points at, oriented as it lies in the solid (that orientation says which side is
// outside); the named shape may carry the orientation of the builder that made it.
TopoDS_Face faceInSolid(const BodyShape& body, const Named& named);

// The plane of a face as it sits in its solid, or nothing for a face that is not planar (see FacePlane for the point).
// The point is the centre of the face's area when that lies on the face; otherwise the cell centre of a 32 x 32 grid over the
// parameter range that lies on the face and nearest to that centre, found with the face prepared once and the cells tried from
// the nearest on (a plate with 625 holes takes milliseconds, not seconds). A sliver that no cell centre falls into gets a
// point one step in from the middle of an edge of its outer wire. Only when both find nothing, the point stays the centre, off
// the face. `checkpoint`, when given, is called before every row of 32 grid cells that is tested (at most 32 times) and before
// every edge of the fallback (at most 32 times); it may throw to stop (a cancel).
std::optional<protocol::FacePlane> planeOfFace(const TopoDS_Face& face, const std::function<void()>& checkpoint = {});

// Persistent names of the parts of one kind of a body, by their index in TopExp::MapShapes order (filled into `all`).
std::vector<std::string> namesByIndex(const TopoDS_Shape& shape, const std::vector<Named>& list, TopAbs_ShapeEnum kind, ShapeMap& all);

// The centre of a vertex, edge (along its length) or face (over its area).
gp_Pnt centreOf(const TopoDS_Shape& s);

// Order of pieces that share one name: by position, x first, then y, then z.
bool placedBefore(const gp_Pnt& a, const gp_Pnt& b);

double volumeOf(const TopoDS_Shape& s);

// The error text of a boolean operation on one line.
std::string kernelErrors(const BRepAlgoAPI_BooleanOperation& op);

// The single solid of a result, or the result itself when it holds no solid or several.
TopoDS_Shape singleSolid(const TopoDS_Shape& shape);

// The number of solids in a shape (a body an earlier cut left in pieces is a compound of several).
int solidCount(const TopoDS_Shape& shape);

// True when the kernel's distance between two shapes is larger than the larger of its confusion and the two vertex tolerances given (the
// largest vertex tolerance of each shape, BRep_Tool::MaxTolerance); so false for shapes that touch, overlap or lie one inside the other
// (the distance to a solid that holds the other is 0). False as well when the kernel computes no distance. Kernel exceptions are not caught.
bool isApart(const TopoDS_Shape& a, const TopoDS_Shape& b, double toleranceOfA, double toleranceOfB);

// The largest vertex tolerance of a shape.
double vertexTolerance(const TopoDS_Shape& shape);

// True when a solid of `tool` stays apart from `target` even counting the solids of the tool that touch it: a solid is reached when it
// touches the target or a solid already reached (one of the tool's solids may touch the target only through another). `checkpoint`, when
// given, is called after every distance and may throw to stop (a cancel).
bool hasDetachedSolid(const TopoDS_Shape& target, const TopoDS_Shape& tool, const std::function<void()>& checkpoint = {});

} // namespace hc::model::detail
