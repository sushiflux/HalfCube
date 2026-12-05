#include "features/thread_model.hpp"

#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/helix.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Common.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepGProp_Face.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRep_Tool.hxx>
#include <Geom2d_Curve.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <Geom_Surface.hxx>
#include <Precision.hxx>
#include <ShapeAnalysis_Surface.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Ax2.hxx>
#include <gp_Ax3.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <map>
#include <numbers>
#include <utility>
#include <vector>

namespace hc::features::thread {

namespace {

constexpr double kTan30 = 0.57735026918962576;  // tan(30 degrees) = 1 / sqrt(3): the slope of a flank of the 60 degree profile

std::string mmText(double v) {
    char buf[40];
    std::snprintf(buf, sizeof buf, "%.6g", v);
    return std::string(buf) + " mm";
}

// Area and centroid radius of a trapezium in the half plane through the axis whose two parallel sides lie across the radius at
// rho1 (width w1) and rho2 (width w2); rho2 may be smaller than rho1.
Section trapezium(double rho1, double w1, double rho2, double w2) {
    Section s;
    const double h = rho2 - rho1;
    s.area = 0.5 * (w1 + w2) * std::abs(h);
    s.centroidRadius = (w1 + w2) > 0.0 ? rho1 + h * (w1 + 2.0 * w2) / (3.0 * (w1 + w2)) : rho1;
    return s;
}

gp_Dir directionOf(const protocol::ThreadGeometry& g) { return gp_Dir(g.direction.x, g.direction.y, g.direction.z); }
gp_Vec axial(const protocol::ThreadGeometry& g) { return gp_Vec(directionOf(g)); }
gp_Pnt originOf(const protocol::ThreadGeometry& g) { return gp_Pnt(g.origin.x, g.origin.y, g.origin.z); }

// The axial position of a point from the start of the thread, along its direction.
double along(const protocol::ThreadGeometry& g, const gp_Pnt& p) { return gp_Vec(originOf(g), p).Dot(axial(g)); }

// The outward normal of `face` (oriented as in its solid) next to the middle of `edge`, one of its edges; nothing when the kernel
// cannot say.
std::optional<gp_Vec> normalAtEdge(const TopoDS_Face& face, const TopoDS_Edge& edge) {
    double first = 0.0, last = 0.0;
    gp_Pnt2d uv;
    bool haveUv = false;
    if (const occ::handle<Geom2d_Curve> pcurve = BRep_Tool::CurveOnSurface(edge, face, first, last); !pcurve.IsNull()) {
        uv = pcurve->Value(0.5 * (first + last));
        haveUv = true;
    } else {
        const BRepAdaptor_Curve curve(edge);
        const gp_Pnt middle = curve.Value(0.5 * (curve.FirstParameter() + curve.LastParameter()));
        ShapeAnalysis_Surface analysis(BRep_Tool::Surface(face));
        uv = analysis.ValueOfUV(middle, Precision::Confusion());
        haveUv = analysis.Gap() < 1e-3;
    }
    if (!haveUv) return std::nullopt;
    // BRepGProp_Face reverses the normal of a reversed face, so it points out of the material.
    const BRepGProp_Face prop(face);
    gp_Pnt p;
    gp_Vec normal;
    prop.Normal(uv.X(), uv.Y(), p, normal);
    if (normal.Magnitude() < 1e-12) return std::nullopt;
    return normal.Normalized();
}

// The roles of the faces of the tool, and how pieces of one role are told apart: by their position along the axis.
struct RoleFaces {
    std::string role;  // flank+, flank-, root, open, start, end
    std::vector<TopoDS_Shape> inputs;
};

} // namespace

double grooveWidth(const Groove& g, double rho) { return g.bottomWidth + 2.0 * std::abs(rho - g.bottomRadius) * kTan30; }

std::string sizeProblem(double faceRadius, double major, double pitch, bool internal) {
    const double majorR = major / 2.0;
    const double minorR = majorR - profileDepth(pitch);
    const std::string sizes = "a modelled " + std::string(internal ? "inner" : "outer") + " thread of major diameter " + mmText(major) +
                              " and minor diameter " + mmText(2.0 * minorR);
    if (!(minorR > 0.0)) return "the pitch is too coarse for the diameter: " + sizes + " has no material left in its core";
    const std::string face = "the face's diameter " + mmText(2.0 * faceRadius);
    if (!internal) {
        if (!(faceRadius > minorR))
            return face + " is not above the minor diameter of " + sizes + ", so the groove would cut nothing; use a larger face or a smaller size";
        if (faceRadius > majorR + 0.04 * pitch)
            return face + " is more than 0.08 x pitch above the major diameter of " + sizes +
                   ", so the groove would run into its own next turn; turn the face down to the major diameter or choose the matching size";
    } else {
        if (!(faceRadius < majorR))
            return face + " is not below the major diameter of " + sizes + ", so the groove would cut nothing; use a smaller hole or a larger size";
        if (faceRadius < minorR - 0.1 * pitch)
            return face + " is more than 0.2 x pitch below the minor diameter of " + sizes +
                   ", so the groove would run into its own next turn; drill the hole to the minor diameter or choose the matching size";
    }
    return {};
}

Groove grooveOf(double major, double pitch, bool internal, double faceRadius) {
    Groove g;
    g.internal = internal;
    const double majorR = major / 2.0;
    const double minorR = majorR - profileDepth(pitch);
    if (!internal) {
        // The root flat of the basic profile is P/4 wide at the minor diameter of an outer thread.
        g.bottomRadius = minorR;
        g.bottomWidth = pitch / 4.0;
        g.openRadius = std::max(faceRadius, majorR) + kOpenMarginPitches * pitch;
    } else {
        // The root of an inner thread is P/8 wide at the major diameter.
        g.bottomRadius = majorR;
        g.bottomWidth = pitch / 8.0;
        g.openRadius = std::min(faceRadius, minorR) - kOpenMarginPitches * pitch;
    }
    g.spineRadius = 0.5 * (g.bottomRadius + g.openRadius);
    const double openWidth = grooveWidth(g, g.openRadius);
    g.corners = {{{g.bottomRadius, -g.bottomWidth / 2.0}, {g.bottomRadius, g.bottomWidth / 2.0}, {g.openRadius, openWidth / 2.0}, {g.openRadius, -openWidth / 2.0}}};
    return g;
}

Section grooveSection(const Groove& g) { return trapezium(g.bottomRadius, g.bottomWidth, g.openRadius, grooveWidth(g, g.openRadius)); }

Section materialSection(const Groove& g, double faceRadius) { return trapezium(g.bottomRadius, g.bottomWidth, faceRadius, grooveWidth(g, faceRadius)); }

EndKind endKindOf(const TopoDS_Shape& body, const TopoDS_Face& face, const protocol::ThreadGeometry& geometry, bool start) {
    // The end of the face along the thread's axis: where the thread starts, or where it ends.
    const double at = start ? 0.0 : geometry.length;
    const double past = start ? -1.0 : 1.0;  // the way "past the end" points along the axis
    const gp_Vec d = axial(geometry);

    model::detail::AncestorMap facesOfEdge;
    TopExp::MapShapesAndAncestors(body, TopAbs_EDGE, TopAbs_FACE, facesOfEdge);
    bool any = false;
    for (TopExp_Explorer e(face, TopAbs_EDGE); e.More(); e.Next()) {
        const TopoDS_Edge edge = TopoDS::Edge(e.Current());
        if (BRep_Tool::Degenerated(edge)) continue;
        // An edge of this end lies wholly in its plane: both ends and the middle.
        const BRepAdaptor_Curve curve(edge);
        const double tol = std::max(1e-5, 2.0 * BRep_Tool::Tolerance(edge));
        const double t0 = curve.FirstParameter(), t1 = curve.LastParameter();
        bool atEnd = true;
        for (const double t : {t0, 0.5 * (t0 + t1), t1})
            if (std::abs(along(geometry, curve.Value(t)) - at) > tol) atEnd = false;
        if (!atEnd) continue;
        const int index = facesOfEdge.FindIndex(edge);
        if (index <= 0) return EndKind::Bounded;
        for (const TopoDS_Shape& s : facesOfEdge(index)) {
            const TopoDS_Face neighbour = TopoDS::Face(s);
            if (neighbour.IsSame(face)) continue;
            any = true;
            const std::optional<gp_Vec> normal = normalAtEdge(neighbour, edge);
            // A neighbour that faces past the end (the tip of a shaft, a chamfer, the face around the mouth of a hole) leaves the end
            // free; one that faces back along the thread (a shoulder, the bottom of a blind hole) or across it (the cylinder going
            // on) bounds it. What the kernel cannot tell bounds it too: then the groove stops exactly at the end, which is safe.
            if (!normal || normal->Dot(d) * past < 0.2) return EndKind::Bounded;
        }
    }
    return any ? EndKind::Free : EndKind::Bounded;
}

ModelOutcome buildGroove(const ModelInput& in) {
    ModelOutcome out;
    const protocol::ThreadGeometry& g = in.geometry;
    const std::string& what = in.what;
    const double pitch = g.pitch;
    out.turns = g.length / pitch;
    if (out.turns > kMaxModelledTurns) {
        char buf[64];
        std::snprintf(buf, sizeof buf, "%.4g", out.turns);
        out.problem = makeProblem(protocol::problem::kThreadTooLong,
                                  what + " has " + buf + " turns (length / pitch); a modelled thread has at most 96. Make it shorter or cosmetic.", {in.step});
        out.problem->values = std::map<std::string, double>{{"turns", out.turns}};
        return out;
    }
    const double faceRadius = g.faceDiameter / 2.0;
    if (const std::string bad = sizeProblem(faceRadius, g.majorDiameter, pitch, g.internal); !bad.empty()) {
        out.problem = makeProblem(protocol::problem::kThreadSizeMismatch, what + ": " + bad + ".", {g.face.body, in.face});
        out.problem->values = std::map<std::string, double>{
            {"faceDiameter", g.faceDiameter}, {"minorDiameter", g.minorDiameter}, {"majorDiameter", g.majorDiameter}};
        protocol::ReferenceIssue issue;
        issue.step = in.step;
        issue.field = "face";
        issue.kind = "face";
        issue.body = g.face.body;
        issue.name = in.face;
        out.problem->reference = std::move(issue);
        return out;
    }

    out.groove = grooveOf(g.majorDiameter, pitch, g.internal, faceRadius);
    const Groove& groove = out.groove;
    out.slabStart = in.startKind == EndKind::Free ? -kFreeEndPitches * pitch : 0.0;
    out.slabEnd = g.length + (in.endKind == EndKind::Free ? kFreeEndPitches * pitch : 0.0);

    const gp_Pnt origin = originOf(g);
    const gp_Dir d = directionOf(g);
    const gp_Dir x = gp_Ax2(origin, d).XDirection();
    // The spine starts kSpineRunOutPitches before the slab and ends as far past it.
    const gp_Pnt spineCentre = origin.Translated(gp_Vec(d) * (out.slabStart - kSpineRunOutPitches * pitch));
    helix::Spec spec;
    spec.frame = gp_Ax3(spineCentre, d, x);
    spec.radius = groove.spineRadius;
    spec.pitch = pitch;
    spec.turns = (out.slabEnd - out.slabStart) / pitch + 2.0 * kSpineRunOutPitches;
    if (const std::string bad = helix::specProblem(spec); !bad.empty()) {
        out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": " + bad + ".", {in.step});
        return out;
    }

    const Section section = grooveSection(groove);
    kernel::Expectation expect;
    // Cavalieri: every slice of the slab across the axis is the trapezium turned once (the spine runs past both ends).
    expect.volume = section.area * 2.0 * std::numbers::pi * section.centroidRadius * (out.slabEnd - out.slabStart) / pitch;
    // The B-spline approximations of the helix and of the swept faces leave about 1e-5 of it (thread_model_test.cpp holds the volumes to it).
    expect.relativeTolerance = 1e-4;

    kernel::Interrupt interrupt(in.cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped(what); };
    try {
        stopHere();
        // The trapezium in the half plane through the axis (x, d) at the start of the spine.
        const auto at = [&](const std::array<double, 2>& c) { return spineCentre.Translated(gp_Vec(x) * c[0] + gp_Vec(d) * c[1]); };
        BRepBuilderAPI_MakePolygon polygon;
        for (const auto& c : groove.corners) polygon.Add(at(c));
        polygon.Close();
        const TopoDS_Wire profile = polygon.Wire();

        const helix::Sweep sweep = helix::sweepAlongHelix(profile, spec, in.cancelled, what);
        if (!sweep.failure.empty()) {
            out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": " + sweep.failure + ".", {in.step});
            return out;
        }

        // The slab: a cylinder around the axis, wider than the groove, from slabStart to slabEnd.
        const double slabRadius = std::max(groove.bottomRadius, groove.openRadius) + pitch;
        BRepPrimAPI_MakeCylinder slabMaker(gp_Ax2(origin.Translated(gp_Vec(d) * out.slabStart), d, x), slabRadius, out.slabEnd - out.slabStart);
        const TopoDS_Shape slab = slabMaker.Shape();
        stopHere();

        BRepAlgoAPI_Common common;
        NCollection_List<TopoDS_Shape> arguments, tools;
        arguments.Append(sweep.solid);
        tools.Append(slab);
        common.SetArguments(arguments);
        common.SetTools(tools);
        common.SetNonDestructive(true);
        common.Build(interrupt.range());
        stopHere();
        if (!common.IsDone() || common.HasErrors()) {
            out.problem = makeProblem(protocol::problem::kKernelFailed,
                                      what + ": the kernel could not cut the swept groove to the length of the thread (" + model::detail::kernelErrors(common) + ").", {in.step});
            return out;
        }
        TopoDS_Shape solid;
        int solids = 0;
        for (TopExp_Explorer e(common.Shape(), TopAbs_SOLID); e.More(); e.Next(), ++solids) solid = e.Current();
        if (solids != 1) {
            out.problem = makeProblem(protocol::problem::kKernelFailed,
                                      what + ": cutting the swept groove to the length of the thread gave " + std::to_string(solids) + " solids instead of one.", {in.step});
            return out;
        }

        // The roles of the faces that went into the common: the sides of the trapezium (told by the middle of each edge) and the end
        // planes of the slab (told by their position along the axis). The caps of the sweep and the slab's wall lie outside the
        // other operand and are gone.
        std::vector<RoleFaces> roles = {{"flank+", {}}, {"flank-", {}}, {"root", {}}, {"open", {}}, {"start", {}}, {"end", {}}};
        const auto roleAt = [&](const std::string& name) -> std::vector<TopoDS_Shape>& {
            for (RoleFaces& r : roles)
                if (r.role == name) return r.inputs;
            throw EngineError(protocol::err::kInternal, what + ": no role " + name + ".");
        };
        const gp_Pnt spineStart = spineCentre.Translated(gp_Vec(x) * groove.spineRadius);
        std::size_t edgeIndex = 0;
        for (TopExp_Explorer e(profile, TopAbs_EDGE); e.More() && edgeIndex < sweep.sides.size(); e.Next(), ++edgeIndex) {
            const BRepAdaptor_Curve curve(TopoDS::Edge(e.Current()));
            const gp_Pnt middle = curve.Value(0.5 * (curve.FirstParameter() + curve.LastParameter()));
            const gp_Vec offset(spineStart, middle);
            const double rho = groove.spineRadius + offset.Dot(gp_Vec(x));
            const double a = offset.Dot(gp_Vec(d));
            const double eps = 1e-6 * std::max(1.0, pitch);
            const char* role = std::abs(rho - groove.bottomRadius) < eps ? "root" : std::abs(rho - groove.openRadius) < eps ? "open" : a > 0.0 ? "flank+" : "flank-";
            for (const TopoDS_Shape& f : sweep.sides[edgeIndex]) roleAt(role).push_back(f);
        }
        for (TopExp_Explorer e(slab, TopAbs_FACE); e.More(); e.Next()) {
            const BRepAdaptor_Surface surface(TopoDS::Face(e.Current()));
            if (surface.GetType() != GeomAbs_Plane) continue;
            const double t = along(g, model::detail::centreOf(e.Current()));
            roleAt(std::abs(t - out.slabStart) < std::abs(t - out.slabEnd) ? "start" : "end").push_back(e.Current());
        }

        model::BodyShape tool;
        tool.shape = solid;
        tool.history.step = in.step;
        model::detail::ShapeMap faces, edges, vertices;
        TopExp::MapShapes(tool.shape, TopAbs_FACE, faces);
        TopExp::MapShapes(tool.shape, TopAbs_EDGE, edges);
        TopExp::MapShapes(tool.shape, TopAbs_VERTEX, vertices);
        std::vector<std::string> faceNames(static_cast<std::size_t>(faces.Extent()));
        std::vector<std::string> edgeNames(static_cast<std::size_t>(edges.Extent()));
        std::vector<std::string> vertexNames(static_cast<std::size_t>(vertices.Extent()));

        // Each role's faces after the common, ordered along the axis; named <step>:<role>, with #1, #2 ... when there are several.
        for (const RoleFaces& r : roles) {
            std::vector<int> found;
            const auto take = [&](const TopoDS_Shape& s) {
                const int index = faces.FindIndex(s);
                if (index > 0 && faceNames[static_cast<std::size_t>(index - 1)].empty() && std::find(found.begin(), found.end(), index) == found.end())
                    found.push_back(index);
            };
            for (const TopoDS_Shape& input : r.inputs) {
                if (common.IsDeleted(input)) continue;
                const NCollection_List<TopoDS_Shape>& modified = common.Modified(input);
                if (modified.IsEmpty()) take(input);
                for (const TopoDS_Shape& s : modified) take(s);
            }
            std::vector<std::pair<int, gp_Pnt>> pieces;
            for (const int index : found) pieces.emplace_back(index, model::detail::centreOf(faces(index)));
            std::stable_sort(pieces.begin(), pieces.end(), [&](const auto& p, const auto& q) {
                const double tp = along(g, p.second), tq = along(g, q.second);
                if (std::abs(tp - tq) > 1e-9) return tp < tq;
                return model::detail::placedBefore(p.second, q.second);
            });
            std::vector<std::string> given;
            const std::string base = in.step + ":" + r.role;
            for (std::size_t k = 0; k < pieces.size(); ++k) {
                std::string name = pieces.size() == 1 ? base : base + "#" + std::to_string(k + 1);
                faceNames[static_cast<std::size_t>(pieces[k].first - 1)] = name;
                given.push_back(std::move(name));
            }
            if (!given.empty()) tool.history.entries.push_back({r.role == "start" || r.role == "end" ? "slab" : "profile", "generated", std::move(given)});
        }
        for (const std::string& name : faceNames)
            if (name.empty()) throw naming::NamingLost("the groove has a face that no side of the profile and no end of the thread reaches");

        naming::nameTheRest(tool.shape, TopAbs_EDGE, TopAbs_FACE, edges, edgeNames, faces, faceNames, in.step + ":edge", tool.history);
        naming::nameTheRest(tool.shape, TopAbs_VERTEX, TopAbs_EDGE, vertices, vertexNames, edges, edgeNames, in.step + ":vertex", tool.history);
        for (const auto& [all, names, list] : {std::tuple{&faces, &faceNames, &tool.faces}, std::tuple{&edges, &edgeNames, &tool.edges},
                                               std::tuple{&vertices, &vertexNames, &tool.vertices}})
            for (int i = 1; i <= all->Extent(); ++i) list->push_back({(*names)[static_cast<std::size_t>(i - 1)], (*all)(i)});
        model::detail::verifyNames(tool, what);

        ToolCheck checked = checkTool(tool, expect, what, in.cancelled);
        out.check = std::move(checked.check);
        if (checked.problem) {
            out.problem = std::move(checked.problem);
            return out;
        }
        out.tool = std::move(tool);
    } catch (const EngineError&) {
        throw;
    } catch (const naming::NamingLost& e) {
        out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": the faces of the thread groove could not be named (" + e.what() + ").", {in.step});
    } catch (const Standard_Failure&) {
        stopHere();
        out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": the kernel failed (" + model::detail::describeFailure() + ").", {in.step});
    }
    return out;
}

bool ThreadToolData::setOnlyRole(const std::string& role) const {
    return role == "flank+" || role == "flank-" || role == "root" || role == "open" || role == "start" || role == "end";
}

const protocol::ThreadGeometry* threadGeometryOf(const StepData* data) {
    if (const auto* cosmetic = dynamic_cast<const ThreadStepData*>(data)) return &cosmetic->geometry;
    if (const auto* modelled = dynamic_cast<const ThreadToolData*>(data)) return &modelled->geometry;
    return nullptr;
}

} // namespace hc::features::thread
