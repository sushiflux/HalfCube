#include "model/geometry.hpp"

#include "core/errors.hpp"
#include "kernel/interrupt.hpp"
#include "model/extrude_prism.hpp"
#include "model/shape_tools.hpp"
#include "naming/edge_direction.hpp"
#include "naming/face_direction.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <GProp_GProps.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <cmath>
#include <map>

namespace hc::model {

using namespace detail;

namespace {

// The problem of an extrusion distance the kernel cannot build, or nothing. A distance below OCCT's confusion tolerance is
// geometrically 0 for the kernel; for the smallest ones the square of the prism vector underflows to 0 and OCCT's prism
// then overflows the stack (a crafted project file ended the engine process), so it is refused like an exact 0.
std::optional<protocol::Problem> zeroDistanceProblem(double distance, const std::string& feature) {
    if (std::abs(distance) >= Precision::Confusion()) return std::nullopt;
    if (distance == 0.0) return problem(protocol::problem::kExtrudeZeroDistance, "Extrusion " + feature + ": the distance is 0 mm; an extrusion needs a length.");
    return problem(protocol::problem::kExtrudeZeroDistance, "Extrusion " + feature + ": the distance " + exactText(distance) +
                                                                " mm is below the kernel's precision of " + exactText(Precision::Confusion()) +
                                                                " mm, so it counts as 0 mm; an extrusion needs a length.");
}

// Named::against of the wall an extrusion makes of an edge of its profile, from the direction the edge runs in (naming/face_direction.hpp).
bool wallAgainst(const TopoDS_Edge& directed, const TopoDS_Shape& wall) { return naming::againstAxisBy(directed, TopoDS::Face(wall)).value_or(false); }

} // namespace

CheckedProfileFace checkedProfileFace(const RegionInfo& region, const Frame& frame, const std::string& what, const CancelCheck& cancelled) {
    CheckedProfileFace out;
    // The face builder and BRepCheck_Analyzer take no range: asked before and after each of them.
    kernel::Interrupt interrupt(cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped(what); };
    stopHere();
    ProfileFace pf = buildProfileFace(region, frame);
    stopHere();
    const kernel::ShapeFacts faceFacts = kernel::inspectShape(pf.face);
    stopHere();
    if (!faceFacts.valid) {
        out.problem = problem(protocol::problem::kResultInvalid, what + ": the profile face of region " + region.key + " is not valid (" + faceFacts.faults + ").",
                              {region.key});
        return out;
    }
    out.face = std::move(pf);
    return out;
}

BodyShape namedPrism(BRepPrimAPI_MakePrism& prism, const ProfileFace& pf, const std::string& f, const PrismNames& names) {
    const std::string& tag = names.tag;
    BodyShape body;
    body.shape = prism.Shape();
    body.history.step = f;

    // Names, in a fixed order: caps, then per curve its side face and the cap edges, per point the lateral edge.
    const std::string nearName = f + ":" + names.capNear, farName = f + ":" + names.capFar;
    body.faces.push_back({nearName + tag, prism.FirstShape()});
    body.faces.push_back({farName + tag, prism.LastShape()});
    OpHistory::Entry profileEntry{"profile", "generated", {nearName + tag, farName + tag}};
    for (const auto& [id, edge] : pf.edges) {
        const NCollection_List<TopoDS_Shape>& gen = prism.Generated(edge);
        if (gen.Extent() != 1)
            throw EngineError(protocol::err::kInternal, "Extrusion " + f + ": the kernel generated " + std::to_string(gen.Extent()) +
                                                            " faces from the edge of " + id + " instead of one.");
        const std::string side = f + ":" + names.side + ":" + id + tag;
        // A wall around the axis of its circle or arc runs the way the curve goes round it, so along the normal of the sketch.
        body.faces.push_back({side, gen.First(), wallAgainst(TopoDS::Edge(edge.Oriented(TopAbs_FORWARD)), gen.First())});
        body.edges.push_back({nearName + ":" + id + tag, prism.FirstShape(edge)});
        body.edges.push_back({farName + ":" + id + tag, prism.LastShape(edge)});
        body.history.entries.push_back({id, "generated", {side, nearName + ":" + id + tag, farName + ":" + id + tag}});
    }
    const auto vertexNames = [&](const std::string& role, const std::string& id, const TopoDS_Vertex& v) {
        const NCollection_List<TopoDS_Shape>& gen = prism.Generated(v);
        if (gen.Extent() != 1)
            throw EngineError(protocol::err::kInternal, "Extrusion " + f + ": the kernel generated " + std::to_string(gen.Extent()) +
                                                            " edges from the vertex of " + id + " instead of one.");
        const std::string tail = role.empty() ? id : role + ":" + id;
        body.edges.push_back({f + ":" + (role.empty() ? names.lateral : role) + ":" + id + tag, gen.First()});
        body.vertices.push_back({nearName + ":" + tail + tag, prism.FirstShape(v)});
        body.vertices.push_back({farName + ":" + tail + tag, prism.LastShape(v)});
        body.history.entries.push_back({id, "generated", {body.edges.back().name}});
    };
    for (const auto& [group, v] : pf.vertices) vertexNames("", group, v);
    for (const auto& [circle, v] : pf.seams) vertexNames(names.seam, circle, v);
    body.history.entries.insert(body.history.entries.begin(), profileEntry);
    return body;
}

ExtrudeOutcome extrudeRegion(const RegionInfo& region, const Frame& frame, const ExtrudeParams& p) {
    return extrudeRegionNamed(region, frame, p, PrismNames{});
}

ExtrudeOutcome extrudeRegionNamed(const RegionInfo& region, const Frame& frame, const ExtrudeParams& p, const PrismNames& names) {
    ExtrudeOutcome out;
    const std::string& f = p.featureId;
    if (auto zero = zeroDistanceProblem(p.distance, f)) {
        out.problem = std::move(*zero);
        return out;
    }
    const bool symmetric = p.extent == "symmetric";
    // symmetric: the distance is the total thickness, half of it on each side of the sketch plane. The profile is
    // built directly on the plane moved to the -n side, so no extra move operation with its own history exists.
    const double thickness = std::abs(p.distance);
    const Frame base = symmetric ? frame.offset(-thickness / 2.0) : frame;
    const Vec3d along = symmetric ? frame.normal * thickness : frame.normal * p.distance;

    // Asked after every kernel call: the prism, BRepCheck_Analyzer and BRepGProp take no range, so a cancel cannot stop
    // them from inside, but no result of a cancelled extrusion is ever judged or returned.
    kernel::Interrupt interrupt(p.cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped("Extrusion " + f); };
    try {
        CheckedProfileFace checked = checkedProfileFace(region, base, "Extrusion " + f, p.cancelled);
        if (!checked.face) {
            out.problem = std::move(checked.problem);
            return out;
        }
        const ProfileFace& pf = *checked.face;
        BRepPrimAPI_MakePrism prism(pf.face, gp_Vec(along.x, along.y, along.z), false, true);
        stopHere();
        if (!prism.IsDone()) {
            out.problem = problem(protocol::problem::kKernelFailed, "Extrusion " + f + ": the kernel did not build the prism.");
            return out;
        }
        BodyShape body = namedPrism(prism, pf, f, names);

        verifyNames(body, "Extrusion " + f);

        const kernel::ShapeFacts facts = kernel::inspectShape(body.shape);
        stopHere();
        kernel::Expectation expect;
        expect.volume = region.area * thickness;
        expect.faceCount = static_cast<int>(region.curveCount() + 2);
        protocol::StepCheck check;
        check.valid = facts.valid;
        check.volume = facts.volume;
        check.expectedVolume = *expect.volume;
        check.faces = facts.faceCount;
        check.expectedFaces = *expect.faceCount;
        check.solids = facts.solidCount;
        out.check = check;
        const std::string implausible = kernel::checkPlausible(facts, expect, "Extrusion " + f);
        if (!implausible.empty()) {
            auto pr = problem(facts.valid ? protocol::problem::kResultImplausible : protocol::problem::kResultInvalid, implausible);
            pr.values = std::map<std::string, double>{{"volume", facts.volume},
                                                       {"expectedVolume", *expect.volume},
                                                       {"faces", static_cast<double>(facts.faceCount)},
                                                       {"expectedFaces", static_cast<double>(*expect.faceCount)},
                                                       {"solids", static_cast<double>(facts.solidCount)}};
            out.problem = pr;
            return out;
        }
        out.body = std::move(body);
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        stopHere();
        out.problem = problem(protocol::problem::kKernelFailed, "Extrusion " + f + ": the kernel failed (" + describeFailure() + ").");
    }
    return out;
}

ExtrudeOutcome extrudeFace(const BodyShape& source, const Named& named, const std::string& bodyId, const ExtrudeParams& p) {
    ExtrudeOutcome out;
    const std::string& f = p.featureId;
    if (auto zero = zeroDistanceProblem(p.distance, f)) {
        out.problem = std::move(*zero);
        return out;
    }
    kernel::Interrupt interrupt(p.cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped("Extrusion " + f); };
    try {
        stopHere();
        const TopoDS_Face face = faceInSolid(source, named);
        const BRepAdaptor_Surface surface(face, true);
        if (surface.GetType() != GeomAbs_Plane) {
            out.problem = problem(protocol::problem::kFaceNotPlanar,
                                  "Extrusion " + f + ": the face " + named.name + " of body " + bodyId + " is not planar (" + surfaceKind(face) +
                                      "); only planar faces can be extruded.",
                                  {bodyId, named.name});
            return out;
        }
        const gp_Dir normal = outwardNormal(face, surface.Plane());

        const bool symmetric = p.extent == "symmetric";
        const double thickness = std::abs(p.distance);
        const gp_Vec n(normal);
        gp_Trsf move;
        if (symmetric) move.SetTranslation(n * (-thickness / 2.0));
        // A copy (also when nothing moves), so the prism shares no topology with the body and the body stays as it is.
        BRepBuilderAPI_Transform placed(face, move, true);
        stopHere();
        if (!placed.IsDone()) {
            out.problem = problem(protocol::problem::kKernelFailed, "Extrusion " + f + ": the kernel could not copy the face " + named.name + ".");
            return out;
        }
        const TopoDS_Face base = TopoDS::Face(placed.Shape());
        const gp_Vec along = symmetric ? n * thickness : n * p.distance;
        BRepPrimAPI_MakePrism prism(base, along, false, true);
        stopHere();
        if (!prism.IsDone()) {
            out.problem = problem(protocol::problem::kKernelFailed, "Extrusion " + f + ": the kernel did not build the prism.");
            return out;
        }

        ShapeMap sourceEdges, sourceVertices;
        const std::vector<std::string> edgeNames = namesByIndex(source.shape, source.edges, TopAbs_EDGE, sourceEdges);
        const std::vector<std::string> vertexNames = namesByIndex(source.shape, source.vertices, TopAbs_VERTEX, sourceVertices);
        std::vector<bool> edgeAgainst(edgeNames.size(), false);
        for (const Named& e : source.edges)
            if (const int at = sourceEdges.FindIndex(e.shape); at > 0) edgeAgainst[static_cast<std::size_t>(at - 1)] = e.against;
        const auto nameIn = [&](const ShapeMap& all, const std::vector<std::string>& names, const TopoDS_Shape& s, const char* what) {
            const int index = all.FindIndex(s);
            if (index <= 0 || names[static_cast<std::size_t>(index - 1)].empty())
                throw EngineError(protocol::err::kInternal, "Extrusion " + f + ": " + what + " of the face " + named.name + " has no name.");
            return names[static_cast<std::size_t>(index - 1)];
        };

        BodyShape body;
        body.shape = prism.Shape();
        body.history.step = f;
        body.faces.push_back({f + ":start", prism.FirstShape()});
        body.faces.push_back({f + ":end", prism.LastShape()});
        body.history.entries.push_back({named.name, "generated", {f + ":start", f + ":end"}});
        // The face's own parts in TopExp order; the names do not depend on that order, only the order of the lists does.
        ShapeMap faceEdges, faceVertices;
        TopExp::MapShapes(face, TopAbs_EDGE, faceEdges);
        TopExp::MapShapes(face, TopAbs_VERTEX, faceVertices);
        for (int i = 1; i <= faceEdges.Extent(); ++i) {
            const std::string en = nameIn(sourceEdges, edgeNames, faceEdges(i), "an edge");
            const TopoDS_Shape copy = placed.ModifiedShape(faceEdges(i));
            const NCollection_List<TopoDS_Shape>& gen = prism.Generated(copy);
            if (gen.Extent() != 1)
                throw EngineError(protocol::err::kInternal, "Extrusion " + f + ": the kernel generated " + std::to_string(gen.Extent()) +
                                                                " faces from the edge " + en + " instead of one.");
            // Copies of the edge of the face: they run the way it does, and a round wall between them runs the way they go round it.
            const bool against = edgeAgainst[static_cast<std::size_t>(sourceEdges.FindIndex(faceEdges(i)) - 1)];
            body.faces.push_back({f + ":side:" + en, gen.First(), wallAgainst(naming::directed(Named{en, copy, against}), gen.First())});
            body.edges.push_back({f + ":start:" + en, prism.FirstShape(copy), against});
            body.edges.push_back({f + ":end:" + en, prism.LastShape(copy), against});
            body.history.entries.push_back({en, "generated", {f + ":side:" + en, f + ":start:" + en, f + ":end:" + en}});
        }
        for (int i = 1; i <= faceVertices.Extent(); ++i) {
            const std::string vn = nameIn(sourceVertices, vertexNames, faceVertices(i), "a vertex");
            const TopoDS_Shape copy = placed.ModifiedShape(faceVertices(i));
            const NCollection_List<TopoDS_Shape>& gen = prism.Generated(copy);
            if (gen.Extent() != 1)
                throw EngineError(protocol::err::kInternal, "Extrusion " + f + ": the kernel generated " + std::to_string(gen.Extent()) +
                                                                " edges from the vertex " + vn + " instead of one.");
            body.edges.push_back({f + ":lateral:" + vn, gen.First()});
            body.vertices.push_back({f + ":start:" + vn, prism.FirstShape(copy)});
            body.vertices.push_back({f + ":end:" + vn, prism.LastShape(copy)});
            body.history.entries.push_back({vn, "generated", {f + ":lateral:" + vn}});
        }
        verifyNames(body, "Extrusion " + f);

        // A face bounded by B-spline edges needs GProp's rule with a tolerance, which integrates every knot span on its own
        // (kernel::hasFreeForm); its fixed rule is off by about 1e-4 there. Other faces keep that rule and the area they had.
        GProp_GProps area;
        if (kernel::hasFreeForm(face)) BRepGProp::SurfaceProperties(face, area, 1e-9);
        else BRepGProp::SurfaceProperties(face, area);
        stopHere();
        kernel::Expectation expect;
        expect.volume = area.Mass() * thickness;
        expect.faceCount = faceEdges.Extent() + 2;
        protocol::StepCheck check;
        const kernel::ShapeFacts facts = kernel::inspectShape(body.shape);
        stopHere();
        out.problem = checkResult(facts, expect, "Extrusion " + f, check);
        out.check = check;
        if (!out.problem) out.body = std::move(body);
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        stopHere();
        out.problem = problem(protocol::problem::kKernelFailed, "Extrusion " + f + ": the kernel failed (" + describeFailure() + ").");
    }
    return out;
}

} // namespace hc::model
