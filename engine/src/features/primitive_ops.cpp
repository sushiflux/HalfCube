#include "features/primitive_ops.hpp"

#include "kernel/interrupt.hpp"
#include "model/shape_tools.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRep_Tool.hxx>
#include <GeomAbs_CurveType.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <Standard_Failure.hxx>
#include <TopAbs_ShapeEnum.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <functional>
#include <memory>
#include <numbers>
#include <vector>

namespace hc::features {

using model::BodyShape;
using model::Named;
using model::detail::AncestorMap;
using model::detail::ShapeMap;

namespace {

// How a part of the result is named: its role without the step id, which the caller puts in front.
using RoleOf = std::function<std::string(const TopoDS_Shape&)>;

// The frame's axes at the point of the solid that the placement is measured from.
struct Axes {
    gp_Pnt origin;
    gp_Dir n, u, v;
};

Axes axesAt(const model::Frame& f, model::Vec3d at) { return {model::detail::pnt(at), model::detail::dir(f.normal), model::detail::dir(f.u), model::detail::dir(f.v)}; }

// How far a point lies from `from` along `along` (signed, mm).
double along(const gp_Pnt& from, const gp_Dir& axis, const gp_Pnt& p) { return gp_Vec(from, p).Dot(gp_Vec(axis)); }

// Gives every part of one kind of the shape the name its role function says; a part without a role is a bug of our naming.
void nameParts(const TopoDS_Shape& shape, TopAbs_ShapeEnum kind, const std::string& step, const std::string& what, const RoleOf& roleOf,
               std::vector<Named>& out) {
    ShapeMap all;
    TopExp::MapShapes(shape, kind, all);
    for (int i = 1; i <= all.Extent(); ++i) {
        const std::string role = roleOf(all(i));
        if (role.empty()) throw EngineError(protocol::err::kInternal, what + ": a part of the result (no. " + std::to_string(i) + ") has no role to be named by.");
        out.push_back({step + ":" + role, all(i)});
    }
}

// What the four builders share: build the shape, name it, check it. make returns the kernel's shape, or a null shape when the
// kernel did not finish; name fills the faces, edges and vertices of the body (the shape is set already).
PrimitiveResult finish(const std::string& step, const std::string& what, const std::string& noun, const CancelCheck& cancelled, double expectedVolume,
                       int expectedFaces, const std::function<TopoDS_Shape()>& make, const std::function<void(BodyShape&)>& name) {
    PrimitiveResult out;
    // Asked after every kernel call: the builders, BRepCheck_Analyzer and BRepGProp take no range, so a cancel cannot stop them from
    // inside, but no result of a cancelled step is ever judged or returned.
    kernel::Interrupt interrupt(cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped(what); };
    try {
        stopHere();
        const TopoDS_Shape made = make();
        stopHere();
        if (made.IsNull()) {
            out.problem = model::detail::problem(protocol::problem::kKernelFailed, what + ": the kernel did not build the " + noun + ".");
            return out;
        }
        BodyShape body;
        body.shape = made;
        body.history.step = step;
        name(body);
        model::detail::verifyNames(body, what);
        // One history entry for the whole solid: it comes from nothing, so every name is generated.
        model::OpHistory::Entry entry{"primitive", "generated", {}};
        for (const auto* list : {&body.faces, &body.edges, &body.vertices})
            for (const Named& n : *list) entry.outputs.push_back(n.name);
        body.history.entries.push_back(std::move(entry));

        const kernel::ShapeFacts facts = kernel::inspectShape(body.shape);
        stopHere();
        kernel::Expectation expect;
        expect.volume = expectedVolume;
        expect.faceCount = expectedFaces;
        protocol::StepCheck check;
        out.problem = model::detail::checkResult(facts, expect, what, check);
        out.check = check;
        if (!out.problem) out.body = std::move(body);
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        stopHere();
        out.problem = model::detail::problem(protocol::problem::kKernelFailed, what + ": the kernel failed (" + model::detail::describeFailure() + ").");
    }
    return out;
}

// The place of a circle's centre or of a vertex relative to the middle of the solid along the normal: the end it lies at.
const char* endOf(double offset) { return offset > 0.0 ? "+" : "-"; }

} // namespace

double boxVolume(double width, double depth, double height) { return width * depth * std::abs(height); }
double cylinderVolume(double diameter, double height) { return std::numbers::pi * (diameter / 2.0) * (diameter / 2.0) * std::abs(height); }
double sphereVolume(double diameter) { return 4.0 / 3.0 * std::numbers::pi * (diameter / 2.0) * (diameter / 2.0) * (diameter / 2.0); }
double torusVolume(double majorDiameter, double minorDiameter) {
    const double bigR = majorDiameter / 2.0, smallR = minorDiameter / 2.0;
    return 2.0 * std::numbers::pi * std::numbers::pi * bigR * smallR * smallR;
}

// ------------------------------------------------------------------------------------------------ box

PrimitiveResult buildBox(const model::Frame& frame, double centerU, double centerV, double width, double depth, double height, bool symmetric, const std::string& step,
                         const std::string& what, const CancelCheck& cancelled) {
    // The base lies on the plane, centred on the centre; a negative height moves the whole box to the other side of the plane. A
    // symmetric box has its middle on the plane: its height is the total thickness, half of it on each side, whatever its sign.
    model::Vec3d corner = frame.at(centerU - width / 2.0, centerV - depth / 2.0);
    if (symmetric) corner = corner + frame.normal * (-std::abs(height) / 2.0);
    else if (height < 0.0) corner = corner + frame.normal * height;
    const Axes ax = axesAt(frame, corner);
    const auto make = [&]() -> TopoDS_Shape {
        BRepPrimAPI_MakeBox box(gp_Ax2(ax.origin, ax.n, ax.u), width, depth, std::abs(height));
        // The constructor only sets the parameters; the solid is made by Build (IsDone is false before it).
        box.Build();
        return box.IsDone() ? box.Shape() : TopoDS_Shape();
    };
    const auto name = [&](BodyShape& body) {
        static constexpr std::array<const char*, 6> kSides{"top", "bottom", "back", "front", "right", "left"};
        // The side each face looks at: the axis its outward normal is closest to.
        ShapeMap faces;
        TopExp::MapShapes(body.shape, TopAbs_FACE, faces);
        std::vector<int> sideOfFace(static_cast<std::size_t>(faces.Extent()), -1);
        for (int i = 1; i <= faces.Extent(); ++i) {
            const TopoDS_Face face = TopoDS::Face(faces(i));
            const BRepAdaptor_Surface surface(face, true);
            if (surface.GetType() != GeomAbs_Plane) throw EngineError(protocol::err::kInternal, what + ": a face of the box is not planar.");
            const gp_Dir normal = model::detail::outwardNormal(face, surface.Plane());
            const std::array<double, 3> dots{normal.Dot(ax.n), normal.Dot(ax.v), normal.Dot(ax.u)};
            std::size_t axis = 0;
            for (std::size_t a = 1; a < 3; ++a)
                if (std::abs(dots[a]) > std::abs(dots[axis])) axis = a;
            if (std::abs(dots[axis]) < 1.0 - 1e-6) throw EngineError(protocol::err::kInternal, what + ": a face of the box is not square to the frame.");
            // axis 0: normal (top, bottom), 1: v (back, front), 2: u (right, left); the positive side comes first in kSides.
            sideOfFace[static_cast<std::size_t>(i - 1)] = static_cast<int>(axis * 2 + (dots[axis] > 0.0 ? 0 : 1));
        }
        const auto faceRole = [&](const TopoDS_Shape& s) { return std::string(kSides[static_cast<std::size_t>(sideOfFace[static_cast<std::size_t>(faces.FindIndex(s) - 1)])]); };
        nameParts(body.shape, TopAbs_FACE, step, what, faceRole, body.faces);
        // An edge or vertex is named after the faces that meet at it, one per axis, in the order top/bottom, back/front, right/left.
        const auto touching = [&](TopAbs_ShapeEnum kind, const char* prefix) {
            // Shared with the returned role function, which outlives this scope.
            const auto ancestors = std::make_shared<AncestorMap>();
            TopExp::MapShapesAndAncestors(body.shape, kind, TopAbs_FACE, *ancestors);
            return [&, ancestors, prefix](const TopoDS_Shape& s) {
                std::vector<int> sides;
                for (const TopoDS_Shape& f : ancestors->FindFromKey(s)) sides.push_back(sideOfFace[static_cast<std::size_t>(faces.FindIndex(f) - 1)]);
                std::sort(sides.begin(), sides.end());
                sides.erase(std::unique(sides.begin(), sides.end()), sides.end());
                std::string role = prefix;
                for (std::size_t i = 0; i < sides.size(); ++i) role += (i ? "-" : "") + std::string(kSides[static_cast<std::size_t>(sides[i])]);
                return role;
            };
        };
        nameParts(body.shape, TopAbs_EDGE, step, what, touching(TopAbs_EDGE, "edge:"), body.edges);
        nameParts(body.shape, TopAbs_VERTEX, step, what, touching(TopAbs_VERTEX, "vertex:"), body.vertices);
    };
    return finish(step, what, "box", cancelled, boxVolume(width, depth, height), 6, make, name);
}

// ------------------------------------------------------------------------------------------------ cylinder

PrimitiveResult buildCylinder(const model::Frame& frame, double centerU, double centerV, double diameter, double height, const std::string& step,
                              const std::string& what, const CancelCheck& cancelled) {
    // The base circle lies on the plane; a negative height moves the cylinder to the other side of it, the axis stays the normal.
    model::Vec3d base = frame.at(centerU, centerV);
    if (height < 0.0) base = base + frame.normal * height;
    const Axes ax = axesAt(frame, base);
    const gp_Pnt middle = model::detail::pnt(base + frame.normal * (std::abs(height) / 2.0));
    const auto make = [&]() -> TopoDS_Shape {
        BRepPrimAPI_MakeCylinder cylinder(gp_Ax2(ax.origin, ax.n, ax.u), diameter / 2.0, std::abs(height));
        // The constructor only sets the parameters; the solid is made by Build (IsDone is false before it).
        cylinder.Build();
        return cylinder.IsDone() ? cylinder.Shape() : TopoDS_Shape();
    };
    const auto name = [&](BodyShape& body) {
        nameParts(
            body.shape, TopAbs_FACE, step, what,
            [&](const TopoDS_Shape& s) {
                const BRepAdaptor_Surface surface(TopoDS::Face(s), true);
                if (surface.GetType() == GeomAbs_Cylinder) return std::string("side");
                if (surface.GetType() != GeomAbs_Plane) return std::string();
                // A cap is named after the end of the cylinder it closes, by where its plane lies.
                return std::string("cap") + endOf(along(middle, ax.n, surface.Plane().Location()));
            },
            body.faces);
        nameParts(
            body.shape, TopAbs_EDGE, step, what,
            [&](const TopoDS_Shape& s) {
                const BRepAdaptor_Curve curve(TopoDS::Edge(s));
                if (curve.GetType() == GeomAbs_Line) return std::string("edge:seam");
                if (curve.GetType() != GeomAbs_Circle) return std::string();
                return std::string("edge:rim") + endOf(along(middle, ax.n, curve.Circle().Location()));
            },
            body.edges);
        nameParts(body.shape, TopAbs_VERTEX, step, what, [&](const TopoDS_Shape& s) { return std::string("vertex:seam") + endOf(along(middle, ax.n, BRep_Tool::Pnt(TopoDS::Vertex(s)))); },
                  body.vertices);
    };
    return finish(step, what, "cylinder", cancelled, cylinderVolume(diameter, height), 3, make, name);
}

// ------------------------------------------------------------------------------------------------ sphere

PrimitiveResult buildSphere(const model::Frame& frame, double centerU, double centerV, double diameter, const std::string& step, const std::string& what,
                            const CancelCheck& cancelled) {
    const Axes ax = axesAt(frame, frame.at(centerU, centerV));
    const auto make = [&]() -> TopoDS_Shape {
        BRepPrimAPI_MakeSphere sphere(gp_Ax2(ax.origin, ax.n, ax.u), diameter / 2.0);
        // The constructor only sets the parameters; the solid is made by Build (IsDone is false before it).
        sphere.Build();
        return sphere.IsDone() ? sphere.Shape() : TopoDS_Shape();
    };
    const auto name = [&](BodyShape& body) {
        nameParts(body.shape, TopAbs_FACE, step, what, [&](const TopoDS_Shape&) { return std::string("sphere"); }, body.faces);
        nameParts(
            body.shape, TopAbs_EDGE, step, what,
            [&](const TopoDS_Shape& s) {
                const TopoDS_Edge edge = TopoDS::Edge(s);
                // The meridian where the surface closes on itself, and the point-sized edges at the two poles.
                if (!BRep_Tool::Degenerated(edge)) return std::string("edge:seam");
                return std::string("edge:pole") + endOf(along(ax.origin, ax.n, BRep_Tool::Pnt(TopExp::FirstVertex(edge))));
            },
            body.edges);
        nameParts(body.shape, TopAbs_VERTEX, step, what, [&](const TopoDS_Shape& s) { return std::string("vertex:pole") + endOf(along(ax.origin, ax.n, BRep_Tool::Pnt(TopoDS::Vertex(s)))); },
                  body.vertices);
    };
    return finish(step, what, "sphere", cancelled, sphereVolume(diameter), 1, make, name);
}

// ------------------------------------------------------------------------------------------------ torus

PrimitiveResult buildTorus(const model::Frame& frame, double centerU, double centerV, double majorDiameter, double minorDiameter, const std::string& step,
                           const std::string& what, const CancelCheck& cancelled) {
    const Axes ax = axesAt(frame, frame.at(centerU, centerV));
    const double bigR = majorDiameter / 2.0, smallR = minorDiameter / 2.0;
    const auto make = [&]() -> TopoDS_Shape {
        BRepPrimAPI_MakeTorus torus(gp_Ax2(ax.origin, ax.n, ax.u), bigR, smallR);
        // The constructor only sets the parameters; the solid is made by Build (IsDone is false before it).
        torus.Build();
        return torus.IsDone() ? torus.Shape() : TopoDS_Shape();
    };
    const auto name = [&](BodyShape& body) {
        nameParts(body.shape, TopAbs_FACE, step, what, [&](const TopoDS_Shape&) { return std::string("torus"); }, body.faces);
        nameParts(
            body.shape, TopAbs_EDGE, step, what,
            [&](const TopoDS_Shape& s) {
                const BRepAdaptor_Curve curve(TopoDS::Edge(s));
                if (curve.GetType() != GeomAbs_Circle) return std::string();
                // The circle of the tube has the minor radius; the other seam is the outer circle of the ring (major + minor radius).
                const double radius = curve.Circle().Radius();
                return std::string(std::abs(radius - smallR) < std::abs(radius - (bigR + smallR)) ? "edge:minor" : "edge:major");
            },
            body.edges);
        nameParts(body.shape, TopAbs_VERTEX, step, what, [&](const TopoDS_Shape&) { return std::string("vertex:seam"); }, body.vertices);
    };
    return finish(step, what, "torus", cancelled, torusVolume(majorDiameter, minorDiameter), 1, make, name);
}

} // namespace hc::features
