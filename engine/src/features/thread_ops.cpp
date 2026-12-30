#include "features/thread_ops.hpp"

#include "model/shape_tools.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepTools.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <Precision.hxx>
#include <TopAbs_Orientation.hxx>
#include <gp_Cylinder.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <map>
#include <utility>

namespace hc::features::thread {

namespace {

// A length for messages, to a micrometre or so (the exact value is in Problem.values where the app needs it).
std::string mmText(double v) {
    char buf[40];
    std::snprintf(buf, sizeof buf, "%.6g", v);
    return std::string(buf) + " mm";
}

protocol::Problem faceProblem(const ThreadInput& in, const std::string& message) {
    protocol::Problem p = makeProblem(protocol::problem::kThreadNotCylinder, message, {in.body, in.face});
    protocol::ReferenceIssue issue;
    issue.step = in.step;
    issue.field = "face";
    issue.kind = "face";
    issue.body = in.body;
    issue.name = in.face;
    p.reference = std::move(issue);
    return p;
}

} // namespace

double profileDepth(double pitch) { return 5.0 * std::sqrt(3.0) / 16.0 * pitch; }

double largestPitch(double major) { return (1.0 - kMinCoreShare) * major / (2.0 * profileDepth(1.0)); }

std::optional<protocol::Problem> pitchProblem(const std::string& what, const std::string& step, double major, double pitch) {
    const double allowed = largestPitch(major);
    // The application offers exactly this limit; the last digits of its calculation do not decide.
    if (pitch <= allowed * (1.0 + 1e-9)) return std::nullopt;
    protocol::Problem p = makeProblem(protocol::problem::kThreadSizeMismatch,
                                      what + " has a pitch of " + mmText(pitch) + ", which is too large for the nominal diameter " + mmText(major) +
                                          ": less than a tenth of it would be left as the core. The largest pitch is " + mmText(allowed) + ".",
                                      {step});
    p.values = std::map<std::string, double>{{"pitch", pitch}, {"majorDiameter", major}, {"allowed", allowed}};
    return p;
}

std::optional<CylinderFace> cylinderFace(const TopoDS_Face& face, bool against) {
    // With the face's own restriction and location: Cylinder() and D1() answer in model coordinates.
    const BRepAdaptor_Surface surface(face, true);
    if (surface.GetType() != GeomAbs_Cylinder) return std::nullopt;
    const gp_Cylinder cylinder = surface.Cylinder();
    double u1 = 0, u2 = 0, v1 = 0, v2 = 0;
    BRepTools::UVBounds(face, u1, u2, v1, v2);
    const gp_Ax1 axis = cylinder.Axis();
    CylinderFace out;
    // The v parameter of a cylinder is the distance along its axis from its location (gp_Cylinder, ElSLib::CylinderValue).
    out.direction = against ? axis.Direction().Reversed() : axis.Direction();
    out.start = axis.Location().Translated(gp_Vec(axis.Direction()) * (against ? v2 : v1));
    out.length = v2 - v1;
    out.radius = cylinder.Radius();
    // Which side the material is on: the surface normal (D1U x D1V) in the middle of the face, reversed with the face, points out
    // of the material. Pointing to the axis means the material lies around the face: the wall of a hole.
    gp_Pnt p;
    gp_Vec du, dv;
    surface.D1((u1 + u2) / 2.0, (v1 + v2) / 2.0, p, du, dv);
    gp_Vec normal = du.Crossed(dv);
    if (face.Orientation() == TopAbs_REVERSED) normal.Reverse();
    const gp_Vec fromAxis(axis.Location(), p);
    const gp_Vec radial = fromAxis - gp_Vec(axis.Direction()) * fromAxis.Dot(gp_Vec(axis.Direction()));
    out.internal = normal.Dot(radial) < 0.0;
    return out;
}

CylinderFace spanOf(const std::vector<CylinderFace>& pieces) {
    CylinderFace out = pieces.front();
    const gp_Vec axis(out.direction);
    double from = 0.0, to = out.length;
    for (const CylinderFace& p : pieces) {
        const double at = gp_Vec(out.start, p.start).Dot(axis);
        from = std::min(from, at);
        to = std::max(to, at + p.length);
    }
    out.start.Translate(axis * from);
    out.length = to - from;
    return out;
}

ThreadOutcome placeThread(const TopoDS_Face& face, const ThreadInput& in) {
    ThreadOutcome out;
    const std::string where = "the face " + in.face + " of body " + in.body;
    std::optional<CylinderFace> cylinder;
    try {
        cylinder = cylinderFace(face, in.against);
    } catch (...) {
        out.problem = makeProblem(protocol::problem::kKernelFailed,
                                  in.what + ": the kernel could not read " + where + " (" + model::detail::describeFailure() + ").", {in.step});
        return out;
    }
    throwIfCancelled(in.cancelled, in.what);
    if (!cylinder) {
        out.problem = faceProblem(in, in.what + ": " + where + " is not cylindrical (its surface is " + model::detail::surfaceKind(face) +
                                          "); a thread needs a cylindrical face. Choose the face again.");
        return out;
    }
    return placeOn(*cylinder, in);
}

ThreadOutcome placeOn(const CylinderFace& cylinder, const ThreadInput& in) {
    ThreadOutcome out;
    const std::string where = "the face " + in.face + " of body " + in.body;
    if (cylinder.internal != in.internal) {
        out.problem = faceProblem(in, in.what + " is stored as " + (in.internal ? "an inner" : "an outer") + " thread, but " + where + " is " +
                                          (cylinder.internal ? "the wall of a hole (its normal points to its axis)" : "the outside of a shaft (its normal points away from its axis)") +
                                          " now. Choose the face again.");
        out.problem->values = std::map<std::string, double>{{"internal", cylinder.internal ? 1.0 : 0.0}};
        return out;
    }

    // The start: the end of the face where its axis begins, or the other one; then the offset along the axis into the face.
    gp_Pnt start = cylinder.start;
    gp_Dir direction = cylinder.direction;
    if (!in.full && in.reversed) {
        start = cylinder.start.Translated(gp_Vec(cylinder.direction) * cylinder.length);
        direction.Reverse();
    }
    const double offset = in.full ? 0.0 : in.offset;
    const double room = cylinder.length - offset;
    if (!(room > Precision::Confusion())) {
        out.problem = faceProblem(in, in.what + " starts " + mmText(offset) + " along " + where + ", which is only " + mmText(cylinder.length) +
                                          " long; nothing of the thread lies on the face. Make the offset smaller.");
        out.problem->values = std::map<std::string, double>{{"faceLength", cylinder.length}, {"offset", offset}};
        return out;
    }
    const gp_Pnt origin = start.Translated(gp_Vec(direction) * offset);
    const bool clipped = !in.full && in.length > room + Precision::Confusion();
    const double length = in.full ? cylinder.length : (clipped ? room : in.length);

    const double faceDiameter = 2.0 * cylinder.radius;
    const double depth = profileDepth(in.pitch);
    // Without a stored size the face is the crest of an outer thread and the minor diameter of an inner one.
    const double major = in.diameter ? *in.diameter : (cylinder.internal ? faceDiameter + 2.0 * depth : faceDiameter);
    if (auto tooLarge = pitchProblem(in.what, in.step, major, in.pitch)) {
        out.problem = std::move(*tooLarge);
        return out;
    }

    protocol::ThreadGeometry g;
    g.face.body = in.body;
    g.face.face = in.found;
    g.origin = model::detail::vec3(origin.X(), origin.Y(), origin.Z());
    g.direction = model::detail::vec3(direction.X(), direction.Y(), direction.Z());
    g.length = length;
    g.faceDiameter = faceDiameter;
    g.majorDiameter = major;
    g.minorDiameter = major - 2.0 * depth;
    g.pitch = in.pitch;
    g.internal = cylinder.internal;
    if (clipped) g.clipped = true;
    out.geometry = std::move(g);
    out.cylinder = cylinder;
    out.startsAtFaceEnd = offset <= Precision::Confusion();
    out.endsAtFaceEnd = in.full || clipped || std::abs(offset + length - cylinder.length) <= Precision::Confusion();
    return out;
}

} // namespace hc::features::thread
