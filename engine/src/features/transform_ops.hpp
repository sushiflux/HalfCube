// Moving, turning and scaling whole bodies: the kernel side shared by the steps move and align (features/move.cpp), by
// scale (features/scale.cpp) and by what copy and paste makes of a body (a move step with copy). The step kinds read their documents and
// resolve their references; what is here knows no document, only shapes, bodies and a StepContext to find them in.
//
// Names. A body moved in place keeps every name it had: a transformation replaces each face, edge and vertex by exactly one image and removes
// none, and the image is taken from BRepBuilderAPI_ModifyShape::ModifiedShape through naming::ModifiedShapeHistory, never from Modified() alone
// (that answers nothing for a part the operation changed). A moved COPY keeps the names of its source with "@<copy word>"
// appended (naming/copy.hpp), the copy word being the id of the step that made it: f3:side:l2 of the source is f3:side:l2@f7 of the copy made
// by the step f7, a copy of that copy is f3:side:l2@f7@f9. The source stays as it is.
//
// Every result is checked like any tool body (kernel::checkPlausible after BRepCheck_Analyzer, E36): valid, the faces and solids of the source,
// the volume of the source times the cube of the scale factor (a move or a turn keeps it), and the model extent. A body that fails fails the
// whole step: nothing of it is published (a failed step leaves every body as it was).
//
// The matrix of a free move is 3 x 4 numbers in rows, r11 r12 r13 tx r21 r22 r23 ty r31 r32 r33 tz (mm for the translation): a rotation, then
// the translation, both in the model's own axes.
#pragma once

#include "core/errors.hpp"
#include "features/feature.hpp"
#include "features/modify_body.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <gp_Ax1.hxx>
#include <gp_GTrsf.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>

#include <cstddef>
#include <string>
#include <vector>

namespace hc::features {

// ------------------------------------------------------------------------------------------------ the motions

// Moves by (dx, dy, dz) mm.
gp_Trsf translationOf(double dx, double dy, double dz);

// Turns by angleDeg degrees about the axis through its location along its direction (right-hand rule around the direction).
gp_Trsf rotationAbout(const gp_Ax1& axis, double angleDeg);

// Scales by factor about centre (the centre stays where it is). factor must be above 0; the caller checks it (scale: 5f).
gp_Trsf scalingAbout(const gp_Pnt& centre, double factor);

// Moves by the vector from one point to the other.
gp_Trsf pointToPoint(const gp_Pnt& from, const gp_Pnt& to);

// The smallest motion that brings `from` to lie on `to`: a plane on a plane with the normals opposed (flip: the same way), an axis on an axis
// with the directions the same way (flip: opposed). First the smallest rotation that turns the normal (direction) as asked, about the
// location of `from`; then a translation that puts `from` onto `to` perpendicular to `to` (along its normal, or from the line's nearest point),
// so a plane keeps its place within the plane and an axis its place along the axis. Normals (directions) that are already as asked need no
// rotation; exactly opposite ones turn by 180 degrees about a fixed direction in the plane (a perpendicular of the normal).
gp_Trsf planeOntoPlane(const gp_Pln& from, const gp_Pln& to, bool flip);
gp_Trsf axisOntoAxis(const gp_Ax1& from, const gp_Ax1& to, bool flip);

// ------------------------------------------------------------------------------------------------ the matrix of a free move

// How many numbers a free move's matrix has (3 rows of 4).
inline constexpr std::size_t kMoveMatrixSize = 12;

// How far a rotation may be from exactly orthonormal with determinant +1 (each entry of R * R^T - I and the determinant minus 1).
inline constexpr double kRigidTolerance = 1e-9;

// Why a matrix is no rigid motion, as one sentence ("the 3 x 3 rotation part is not orthonormal ..."), or an empty text when it is: exactly
// kMoveMatrixSize finite numbers, a rotation part with orthonormal rows and columns within kRigidTolerance and determinant +1 within it (no
// mirror image, no scale). The document check of the move step uses it.
std::string rigidMatrixFault(const std::vector<double>& matrix);

// The motion of a matrix rigidMatrixFault accepts (the rotation part is made exactly orthonormal by the kernel). Throws EngineError(internal)
// for a matrix it does not accept: the document check rules that out.
gp_Trsf trsfOfMatrix(const std::vector<double>& matrix);

// The matrix of a rigid motion (a scale factor other than 1 is folded into the numbers, so only use it for rigid ones).
std::vector<double> matrixOfTrsf(const gp_Trsf& trsf);

// ------------------------------------------------------------------------------------------------ bodies

// The kernel step of one body transformed in place, for modifyBodyShape or modifyBody (features/modify_body.hpp; no part lists, newParts false:
// every part has an image): the transformed shape (its geometry is transformed, not only placed, so a later step never meets a chain of
// locations), the history through naming::ModifiedShapeHistory, and the expectation: the faces and solids of the body, its volume times
// |scale|^3 of the transformation (a move or a turn: unchanged). Throws a Standard_Failure the kernel raises; modifyBodyShape turns it into
// kernel_failed naming the step.
KernelStep transformedBody(const model::BodyShape& body, const gp_Trsf& trsf);

// The same for a general affine transformation (a scale by a different factor per axis, BRepBuilderAPI_GTransform): volumeFactor is what the
// volume is multiplied by (sx * sy * sz). The kernel turns planes and cylinders it stretches into B-spline surfaces; the faces and solids stay.
KernelStep transformedBody(const model::BodyShape& body, const gp_GTrsf& trsf, double volumeFactor);

// Several bodies of the document moved, turned or scaled in place by one transformation, all or none: each is found as the steps before left it
// (upstream_failed naming its step when it does not exist), changed with modifyBodyShape and checked. The outcome holds each body under its own id,
// in the order of bodyIds, with the check of the last one; state error with the problem (and the check of the body that failed) and no body when
// any fails. what names the step in messages ("Move f7"); with several bodies a message names the body too. Throws EngineError(cancelled) on a cancel.
StepOutcome transformBodies(const std::vector<std::string>& bodyIds, const gp_Trsf& trsf, const StepContext& ctx, const std::string& step, const std::string& what);

// Moved copies of bodies: each body of sourceIds stays as it is and its image under trsf becomes the body of the same position in copyIds (new
// bodies the components list as created by the step; the same count, or EngineError(internal)). The copy of a body has the names of the body with
// "@<step>" appended. The outcome holds only the copies, with the check of the last one, or state error with the problem and no body. Throws
// EngineError(cancelled) on a cancel.
StepOutcome copyBodies(const std::vector<std::string>& sourceIds, const std::vector<std::string>& copyIds, const gp_Trsf& trsf, const StepContext& ctx,
                       const std::string& step, const std::string& what);

} // namespace hc::features
