#include "features/rib_ops.hpp"

#include "features/problem_reason.hpp"

#include "kernel/curve_length.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Splitter.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepClass3d_SolidClassifier.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepTools_WireExplorer.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <GProp_GProps.hxx>
#include <Geom_Circle.hxx>
#include <Geom_Curve.hxx>
#include <Geom_Line.hxx>
#include <Geom_OffsetCurve.hxx>
#include <Geom_TrimmedCurve.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Vertex.hxx>
#include <gp_Pln.hxx>

#include <algorithm>
#include <cmath>
#include <deque>
#include <map>

namespace hc::features::rib {

using namespace hc::model;
using namespace hc::model::detail;

namespace {

// How close the ends of two curves must lie to count as joined (mm); the solved sketch is exact far below this.
constexpr double kJoinTolerance = 1e-6;
// The tolerance of the vertices of the slab, a little above the join tolerance so edges built on shared vertices always fit.
constexpr double kVertexTolerance = 2e-6;
// How far from the curve (mm) the probe point lies that tells the wall's piece from the others.
constexpr double kProbeOffset = 0.01;

gp_Vec toVec(Vec3d v) { return gp_Vec(v.x, v.y, v.z); }

struct EdgeEnds {
    gp_Pnt a, b;    // at the first and the last parameter
    gp_Vec da, db;  // unit tangents there, along the edge's own direction
    double length = 0.0;
};

std::optional<EdgeEnds> endsOf(const TopoDS_Edge& e) {
    try {
        const BRepAdaptor_Curve c(e);
        EdgeEnds r;
        c.D1(c.FirstParameter(), r.a, r.da);
        c.D1(c.LastParameter(), r.b, r.db);
        if (r.da.Magnitude() < 1e-12 || r.db.Magnitude() < 1e-12) return std::nullopt;
        r.da.Normalize();
        r.db.Normalize();
        r.length = kernel::curveLength(c);
        if (!(r.length > 0.0)) return std::nullopt;
        return r;
    } catch (const Standard_Failure&) {
        return std::nullopt;
    }
}

Piece pieceOf(const SketchEdge& s, const EdgeEnds& e, bool reversed) {
    Piece p;
    p.id = s.curve;
    // The direction in the chain is `reversed`, so the edge itself runs along its curve.
    p.edge = TopoDS::Edge(s.edge.Oriented(TopAbs_FORWARD));
    p.reversed = reversed;
    p.from = reversed ? e.b : e.a;
    p.to = reversed ? e.a : e.b;
    p.dirFrom = reversed ? e.db.Reversed() : e.da;
    p.dirTo = reversed ? e.da.Reversed() : e.db;
    p.length = e.length;
    return p;
}

struct Middle {
    gp_Pnt point;
    gp_Vec tangent;  // unit, in chain direction
};

// The point at half the length of the chain and its direction.
Middle middleOf(const Chain& chain) {
    double total = 0.0;
    for (const Piece& p : chain.pieces) total += p.length;
    const double half = total / 2.0;
    double before = 0.0;
    for (std::size_t i = 0; i < chain.pieces.size(); ++i) {
        const Piece& p = chain.pieces[i];
        if (half <= before + p.length || i + 1 == chain.pieces.size()) {
            const BRepAdaptor_Curve c(p.edge);
            const double local = std::clamp(half - before, 0.0, p.length);
            const double s = p.reversed ? p.length - local : local;
            const double u = kernel::parameterAtLength(c, s, c.FirstParameter()).value_or(c.FirstParameter() + (c.LastParameter() - c.FirstParameter()) * (s / p.length));
            Middle m;
            gp_Vec d;
            c.D1(u, m.point, d);
            if (p.reversed) d.Reverse();
            m.tangent = d.Magnitude() > 1e-12 ? d.Normalized() : p.dirFrom;
            return m;
        }
        before += p.length;
    }
    return {chain.pieces.front().from, chain.pieces.front().dirFrom};
}

TopoDS_Vertex vertexAt(const gp_Pnt& p) {
    TopoDS_Vertex v;
    BRep_Builder().MakeVertex(v, p, kVertexTolerance);
    return v;
}

// A face is flat in the sketch plane; make its normal the one asked (the prism then builds a solid with the right orientation).
TopoDS_Face faceFacing(const TopoDS_Face& face, const gp_Dir& wanted) {
    const BRepAdaptor_Surface s(face, true);
    if (s.GetType() != GeomAbs_Plane) return face;
    return outwardNormal(face, s.Plane()).Dot(wanted) < 0.0 ? TopoDS::Face(face.Reversed()) : face;
}

struct NamedFace {
    std::string name;
    TopoDS_Shape face;
};

// The slab before it is split: its solid, its faces with their names, the names of those that only close it, the probe point.
struct Slab {
    TopoDS_Shape shape;
    std::vector<NamedFace> faces;
    std::vector<std::string> artificial;
    gp_Pnt probe;
};

class Builder {
public:
    Builder(const BodyShape& body, const Chain& chain, const RibParams& p)
        : body_(body), chain_(chain), p_(p), interrupt_(p.cancelled), middle_(middleOf(chain)) {}

    RibOutcome run();

private:
    struct Attempt {
        std::optional<BodyShape> tool;
        double volume = 0.0;
        bool closedPieceWithoutContact = false;
        bool openPiece = false;
        std::optional<protocol::Problem> problem;  // the kernel or the shape failed
    };

    void stopHere() const { interrupt_.throwIfStopped(p_.what); }
    std::string nm(const std::string& role) const { return p_.step + ":" + role + (p_.suffix.empty() ? "" : ":" + p_.suffix); }
    std::string nmWith(const std::string& role, const std::string& extra) const { return p_.step + ":" + role + ":" + extra; }
    protocol::Problem refused(const std::string& why) const {
        std::vector<std::string> refs;
        for (const Piece& pc : chain_.pieces) refs.push_back(pc.id);
        return problem(protocol::problem::kReferenceUnsuitable, p_.what + ": " + why, refs);
    }

    std::optional<Slab> inPlaneSlab(double sign, std::optional<protocol::Problem>& failure);
    std::optional<Slab> normalSlab(double sign, std::optional<protocol::Problem>& failure);
    Attempt split(const Slab& slab);

    // The chain's own vertices (shared by the edges of the slab), moved by `lift`.
    std::vector<TopoDS_Vertex> chainVertices(const gp_Vec& lift) const;
    // The edge of a piece on the given vertices, moved by `lift`.
    TopoDS_Edge pieceEdge(const Piece& pc, const gp_Vec& lift, const TopoDS_Vertex& from, const TopoDS_Vertex& to) const;

    const BodyShape& body_;
    const Chain& chain_;
    const RibParams& p_;
    kernel::Interrupt interrupt_;
    Middle middle_;
    double reach_ = 1.0;  // mm: farther than anything of body and chain can be from the chain
    Bnd_Box box_;         // the box of body and chain
};

std::vector<TopoDS_Vertex> Builder::chainVertices(const gp_Vec& lift) const {
    std::vector<TopoDS_Vertex> v;
    v.push_back(vertexAt(chain_.pieces.front().from.Translated(lift)));
    for (std::size_t i = 0; i < chain_.pieces.size(); ++i) {
        gp_Pnt at = chain_.pieces[i].to;
        // Between two curves the joint lies halfway between their ends (they differ by less than the join tolerance).
        if (i + 1 < chain_.pieces.size()) at = gp_Pnt((at.X() + chain_.pieces[i + 1].from.X()) / 2, (at.Y() + chain_.pieces[i + 1].from.Y()) / 2,
                                                      (at.Z() + chain_.pieces[i + 1].from.Z()) / 2);
        v.push_back(vertexAt(at.Translated(lift)));
    }
    return v;
}

TopoDS_Edge Builder::pieceEdge(const Piece& pc, const gp_Vec& lift, const TopoDS_Vertex& from, const TopoDS_Vertex& to) const {
    double first = 0.0, last = 0.0;
    const occ::handle<Geom_Curve> curve = BRep_Tool::Curve(pc.edge, first, last);
    if (curve.IsNull()) throw EngineError(protocol::err::kInternal, p_.what + ": the curve " + pc.id + " has no 3D curve.");
    const occ::handle<Geom_Curve> moved = occ::down_cast<Geom_Curve>(curve->Translated(lift));
    BRepBuilderAPI_MakeEdge make(moved, pc.reversed ? to : from, pc.reversed ? from : to, first, last);
    if (!make.IsDone()) throw Standard_Failure("the kernel could not make the edge of a curve");
    return make.Edge();
}

std::optional<Slab> Builder::inPlaneSlab(double sign, std::optional<protocol::Problem>& failure) {
    const gp_Vec n = toVec(p_.frame.normal);
    const gp_Vec left = n.Crossed(middle_.tangent);
    if (left.Magnitude() < 1e-9) {
        failure = refused("the curve does not lie in its sketch plane.");
        return std::nullopt;
    }
    const gp_Vec w = left.Normalized() * sign;
    const double t = p_.thickness;
    const double z0 = p_.side == "symmetric" ? -t / 2.0 : p_.side == "one" ? 0.0 : -t;
    const gp_Vec lift = n * z0;
    const double far = p_.depth ? *p_.depth : reach_;

    const std::vector<TopoDS_Vertex> cv = chainVertices(lift);
    const Piece& first = chain_.pieces.front();
    const Piece& last = chain_.pieces.back();
    const gp_Pnt e0 = BRep_Tool::Pnt(cv.front()).Translated(first.dirFrom.Reversed() * reach_);
    const gp_Pnt e1 = BRep_Tool::Pnt(cv.back()).Translated(last.dirTo * reach_);
    const TopoDS_Vertex ve0 = vertexAt(e0), ve1 = vertexAt(e1), vf0 = vertexAt(e0.Translated(w * far)), vf1 = vertexAt(e1.Translated(w * far));

    BRepBuilderAPI_MakeWire wire;
    const TopoDS_Edge ext0 = BRepBuilderAPI_MakeEdge(ve0, cv.front()).Edge();
    wire.Add(ext0);
    std::vector<TopoDS_Edge> own;
    for (std::size_t i = 0; i < chain_.pieces.size(); ++i) {
        own.push_back(pieceEdge(chain_.pieces[i], lift, cv[i], cv[i + 1]));
        wire.Add(own.back());
    }
    const TopoDS_Edge ext1 = BRepBuilderAPI_MakeEdge(cv.back(), ve1).Edge();
    const TopoDS_Edge close1 = BRepBuilderAPI_MakeEdge(ve1, vf1).Edge();
    const TopoDS_Edge farEdge = BRepBuilderAPI_MakeEdge(vf1, vf0).Edge();
    const TopoDS_Edge close0 = BRepBuilderAPI_MakeEdge(vf0, ve0).Edge();
    wire.Add(ext1);
    wire.Add(close1);
    wire.Add(farEdge);
    wire.Add(close0);
    stopHere();
    if (!wire.IsDone()) {
        failure = refused("the curves cannot be extended to a closed outline for the wall.");
        return std::nullopt;
    }
    BRepBuilderAPI_MakeFace makeFace(wire.Wire(), true);
    if (!makeFace.IsDone()) {
        failure = refused("the curves cannot be extended to a flat outline for the wall.");
        return std::nullopt;
    }
    const TopoDS_Face base = faceFacing(makeFace.Face(), gp_Dir(n));
    stopHere();
    const kernel::ShapeFacts baseFacts = kernel::inspectShape(base);
    stopHere();
    if (!baseFacts.valid) {
        // Typically a curve that turns so far that its extension along the end tangents crosses the curve or itself.
        failure = refused("the curves extended along their ends cross themselves, so no wall can be made (" + baseFacts.faults + ").");
        return std::nullopt;
    }
    BRepPrimAPI_MakePrism prism(base, n * t, false, true);
    stopHere();
    if (!prism.IsDone()) {
        failure = problem(protocol::problem::kKernelFailed, p_.what + ": the kernel did not build the slab of the wall.");
        return std::nullopt;
    }
    Slab s;
    s.shape = prism.Shape();
    s.faces.push_back({nm("face-"), prism.FirstShape()});
    s.faces.push_back({nm("face+"), prism.LastShape()});
    const auto add = [&](const std::string& name, const TopoDS_Edge& e) -> bool {
        const NCollection_List<TopoDS_Shape>& gen = prism.Generated(e);
        if (gen.Extent() != 1) {
            failure = problem(protocol::problem::kKernelFailed, p_.what + ": the kernel made " + std::to_string(gen.Extent()) + " faces of the edge " + name +
                                                                    " of the wall instead of one.");
            return false;
        }
        s.faces.push_back({name, gen.First()});
        return true;
    };
    for (std::size_t i = 0; i < own.size(); ++i)
        if (!add(nmWith("top", chain_.pieces[i].id), own[i])) return std::nullopt;
    if (!add(nm("extend:start"), ext0) || !add(nm("extend:end"), ext1) || !add(nm("side:end"), close1) || !add(nm("far"), farEdge) ||
        !add(nm("side:start"), close0))
        return std::nullopt;
    // The ends of the extension only bound the slab (a wall that reaches one is not closed by the body there), and so does the far line
    // when there is no depth.
    s.artificial = {nm("side:start"), nm("side:end")};
    if (!p_.depth) s.artificial.push_back(nm("far"));
    // The middle of the chain, a little towards the body side and in the middle of the slab's thickness.
    s.probe = middle_.point.Translated(lift + n * (t / 2.0) + w * std::min(kProbeOffset, p_.depth ? *p_.depth / 2.0 : kProbeOffset));
    return s;
}

std::optional<Slab> Builder::normalSlab(double sign, std::optional<protocol::Problem>& failure) {
    const gp_Vec n = toVec(p_.frame.normal);
    const gp_Vec left = n.Crossed(middle_.tangent);
    if (left.Magnitude() < 1e-9) {
        failure = refused("the curve does not lie in its sketch plane.");
        return std::nullopt;
    }
    const gp_Vec leftUnit = left.Normalized();
    const double t = p_.thickness;
    // The band lies from -b (right of the chain) to +a (left of it).
    const double a = p_.side == "symmetric" ? t / 2.0 : p_.side == "one" ? t : 0.0;
    const double b = p_.side == "symmetric" ? t / 2.0 : p_.side == "one" ? 0.0 : t;
    const double length = p_.depth ? *p_.depth : reach_;

    // The chain moved sideways in its plane, curve by curve: lines and circles stay lines and circles, other curves become offset
    // curves. (BRepOffsetAPI_MakeOffset with open wires ends the process on some inputs, so it is not used.) Where the moved ends of two
    // neighbouring curves differ (a corner) a straight edge "join<k>" bridges them; on the inside of a corner this makes the outline
    // cross itself, which the check of the base face below refuses.
    struct Side {
        std::vector<std::pair<std::string, TopoDS_Edge>> edges;  // name part, edge, in the direction of the chain
        TopoDS_Vertex start, end;                                // at the chain's first and last end
    };
    const gp_Dir normal(n);
    const auto movedPiece = [&](const Piece& pc, double s, double& first, double& last, occ::handle<Geom_Curve>& moved) -> bool {
        occ::handle<Geom_Curve> curve = BRep_Tool::Curve(pc.edge, first, last);
        if (curve.IsNull()) throw EngineError(protocol::err::kInternal, p_.what + ": the curve " + pc.id + " has no 3D curve.");
        while (curve->IsKind(STANDARD_TYPE(Geom_TrimmedCurve))) curve = occ::down_cast<Geom_TrimmedCurve>(curve)->BasisCurve();
        // Positive: to the left of the curve's own direction (the chain's left, or its right when the chain runs against the curve).
        const double own = pc.reversed ? -s : s;
        if (const auto ln = occ::down_cast<Geom_Line>(curve); !ln.IsNull()) {
            const gp_Vec toLeft = n.Crossed(gp_Vec(ln->Position().Direction())).Normalized();
            moved = new Geom_Line(ln->Position().Location().Translated(toLeft * own), ln->Position().Direction());
        } else if (const auto ci = occ::down_cast<Geom_Circle>(curve); !ci.IsNull()) {
            // A circle traced counter-clockwise about the sketch normal has its centre on the left.
            const double radius = ci->Radius() - own * (ci->Position().Direction().Dot(normal) >= 0.0 ? 1.0 : -1.0);
            if (!(radius > 1e-9)) return false;
            moved = new Geom_Circle(ci->Position(), radius);
        } else {
            // Geom_OffsetCurve moves a curve to the right of its direction seen along the reference direction (T x V).
            moved = new Geom_OffsetCurve(curve, -own, normal);
        }
        return true;
    };
    const auto sideAt = [&](double s, const std::string& which) -> std::optional<Side> {
        Side out;
        if (std::abs(s) < 1e-12) {
            const std::vector<TopoDS_Vertex> cv = chainVertices(gp_Vec(0, 0, 0));
            for (std::size_t i = 0; i < chain_.pieces.size(); ++i) out.edges.push_back({chain_.pieces[i].id, pieceEdge(chain_.pieces[i], gp_Vec(0, 0, 0), cv[i], cv[i + 1])});
            out.start = cv.front();
            out.end = cv.back();
            return out;
        }
        struct Moved {
            occ::handle<Geom_Curve> curve;
            double first = 0.0, last = 0.0;
            gp_Pnt from, to;  // chain direction
        };
        std::vector<Moved> parts;
        for (const Piece& pc : chain_.pieces) {
            Moved m;
            if (!movedPiece(pc, s, m.first, m.last, m.curve)) {
                failure = refused("the " + which + " side of the wall would lie beyond the centre of the curve " + pc.id + "; take a smaller thickness.");
                return std::nullopt;
            }
            const gp_Pnt a0 = m.curve->Value(m.first), a1 = m.curve->Value(m.last);
            m.from = pc.reversed ? a1 : a0;
            m.to = pc.reversed ? a0 : a1;
            parts.push_back(std::move(m));
        }
        std::vector<TopoDS_Vertex> fromV(parts.size()), toV(parts.size());
        std::vector<TopoDS_Edge> joins(parts.size());  // joins[i]: between piece i and i + 1 (empty when they meet)
        for (std::size_t i = 0; i < parts.size(); ++i) {
            if (i == 0) fromV[i] = vertexAt(parts[i].from);
            if (i + 1 == parts.size()) {
                toV[i] = vertexAt(parts[i].to);
            } else if (parts[i].to.Distance(parts[i + 1].from) <= kJoinTolerance) {
                const gp_Pnt mid((parts[i].to.X() + parts[i + 1].from.X()) / 2, (parts[i].to.Y() + parts[i + 1].from.Y()) / 2,
                                 (parts[i].to.Z() + parts[i + 1].from.Z()) / 2);
                toV[i] = fromV[i + 1] = vertexAt(mid);
            } else {
                toV[i] = vertexAt(parts[i].to);
                fromV[i + 1] = vertexAt(parts[i + 1].from);
                joins[i] = BRepBuilderAPI_MakeEdge(toV[i], fromV[i + 1]).Edge();
            }
        }
        int joint = 0;
        for (std::size_t i = 0; i < parts.size(); ++i) {
            const Piece& pc = chain_.pieces[i];
            BRepBuilderAPI_MakeEdge make(parts[i].curve, pc.reversed ? toV[i] : fromV[i], pc.reversed ? fromV[i] : toV[i], parts[i].first, parts[i].last);
            if (!make.IsDone()) {
                failure = refused("the kernel could not thicken the curve " + pc.id + " sideways in the sketch plane.");
                return std::nullopt;
            }
            out.edges.push_back({pc.id, make.Edge()});
            if (!joins[i].IsNull()) out.edges.push_back({"join" + std::to_string(++joint), joins[i]});
        }
        out.start = fromV.front();
        out.end = toV.back();
        return out;
    };
    const auto leftSide = sideAt(a, "left");
    const auto rightSide = sideAt(-b, "right");
    if (!leftSide || !rightSide) return std::nullopt;
    stopHere();
    // Band: left side forwards, a closing edge, right side, a closing edge.
    BRepBuilderAPI_MakeWire band;
    for (const auto& e : leftSide->edges) band.Add(e.second);
    const TopoDS_Edge capEnd = BRepBuilderAPI_MakeEdge(leftSide->end, rightSide->end).Edge();
    band.Add(capEnd);
    // The right side comes back from its end to its start: in this order every edge meets the wire built so far (MakeWire drops an edge
    // that touches nothing yet).
    for (auto it = rightSide->edges.rbegin(); it != rightSide->edges.rend(); ++it) band.Add(it->second);
    const TopoDS_Edge capStart = BRepBuilderAPI_MakeEdge(rightSide->start, leftSide->start).Edge();
    band.Add(capStart);
    stopHere();
    if (!band.IsDone()) {
        failure = refused("the thickened curves do not close into a flat outline.");
        return std::nullopt;
    }
    BRepBuilderAPI_MakeFace makeFace(band.Wire(), true);
    if (!makeFace.IsDone()) {
        failure = refused("the thickened curves do not close into a flat outline.");
        return std::nullopt;
    }
    const gp_Vec along = n * sign;
    const TopoDS_Face base = faceFacing(makeFace.Face(), gp_Dir(along));
    const kernel::ShapeFacts baseFacts = kernel::inspectShape(base);
    stopHere();
    if (!baseFacts.valid) {
        failure = refused("the thickened curves cross themselves, so no wall can be made (" + baseFacts.faults + ").");
        return std::nullopt;
    }
    BRepPrimAPI_MakePrism prism(base, along * length, false, true);
    stopHere();
    if (!prism.IsDone()) {
        failure = problem(protocol::problem::kKernelFailed, p_.what + ": the kernel did not build the slab of the wall.");
        return std::nullopt;
    }
    Slab s;
    s.shape = prism.Shape();
    s.faces.push_back({nm("top"), prism.FirstShape()});
    s.faces.push_back({nm("far"), prism.LastShape()});
    const auto add = [&](const std::string& name, const TopoDS_Edge& e) -> bool {
        const NCollection_List<TopoDS_Shape>& gen = prism.Generated(e);
        if (gen.Extent() != 1) {
            failure = problem(protocol::problem::kKernelFailed, p_.what + ": the kernel made " + std::to_string(gen.Extent()) + " faces of the edge " + name +
                                                                    " of the wall instead of one.");
            return false;
        }
        s.faces.push_back({name, gen.First()});
        return true;
    };
    for (const auto& [id, e] : leftSide->edges)
        if (!add(nmWith("face+", id), e)) return std::nullopt;
    for (const auto& [id, e] : rightSide->edges)
        if (!add(nmWith("face-", id), e)) return std::nullopt;
    if (!add(nm("endcap:end"), capEnd) || !add(nm("endcap:start"), capStart)) return std::nullopt;
    if (!p_.depth) s.artificial = {nm("far")};
    s.probe = middle_.point.Translated(leftUnit * ((a - b) / 2.0) + along * std::min(kProbeOffset, p_.depth ? *p_.depth / 2.0 : kProbeOffset));
    return s;
}

Builder::Attempt Builder::split(const Slab& slab) {
    Attempt out;
    try {
        BRepAlgoAPI_Splitter splitter;
        NCollection_List<TopoDS_Shape> args, tools;
        args.Append(slab.shape);
        tools.Append(body_.shape);
        splitter.SetArguments(args);
        splitter.SetTools(tools);
        // The body is a cached result of earlier steps: the splitter must not touch its tolerances.
        splitter.SetNonDestructive(true);
        splitter.Build(interrupt_.range());
        stopHere();
        if (!splitter.IsDone() || splitter.HasErrors()) {
            out.problem = problem(protocol::problem::kKernelFailed, p_.what + ": the kernel could not split the wall by the body.");
            return out;
        }
        // The piece next to the middle of the chain that lies outside the body.
        TopoDS_Shape kept;
        BRepClass3d_SolidClassifier inBody(body_.shape);
        inBody.Perform(slab.probe, 1e-7);
        stopHere();
        if (inBody.State() != TopAbs_OUT) return out;
        for (TopExp_Explorer it(splitter.Shape(), TopAbs_SOLID); it.More(); it.Next()) {
            BRepClass3d_SolidClassifier inPiece(it.Current(), slab.probe, 1e-7);
            stopHere();
            if (inPiece.State() == TopAbs_IN) {
                kept = it.Current();
                break;
            }
        }
        if (kept.IsNull()) return out;

        ShapeMap pieceFaces;
        TopExp::MapShapes(kept, TopAbs_FACE, pieceFaces);
        // The faces of the slab that survive in the piece: what became of each slab face, by the splitter's history.
        std::map<std::string, std::vector<TopoDS_Shape>> byName;
        for (const NamedFace& nf : slab.faces) {
            std::vector<TopoDS_Shape> parts;
            const NCollection_List<TopoDS_Shape>& modified = splitter.Modified(nf.face);
            if (modified.IsEmpty()) {
                if (!splitter.IsDeleted(nf.face) && pieceFaces.FindIndex(nf.face) != 0) parts.push_back(nf.face);
            } else {
                for (const TopoDS_Shape& m : modified)
                    if (pieceFaces.FindIndex(m) != 0) parts.push_back(m);
            }
            if (!parts.empty()) byName[nf.name] = std::move(parts);
        }
        // Closed by the body: none of the faces that only close the slab is in the piece.
        for (const std::string& a : slab.artificial)
            if (byName.count(a)) {
                out.openPiece = true;
                return out;
            }
        BodyShape tool;
        tool.shape = kept;
        tool.history.step = p_.step;
        std::size_t named = 0;
        // The order of the names follows the order of the slab's faces, so it never depends on the kernel's order.
        for (const NamedFace& nf : slab.faces) {
            const auto it = byName.find(nf.name);
            if (it == byName.end()) continue;
            std::vector<TopoDS_Shape> parts = it->second;
            naming::sortByPlace(parts, [](const TopoDS_Shape& s) { return centreOf(s); });
            for (std::size_t k = 0; k < parts.size(); ++k) {
                tool.faces.push_back({nf.name + (parts.size() > 1 ? "#" + std::to_string(k + 1) : std::string()), parts[k]});
                ++named;
            }
            // What each curve of the chain made, for the history of the join.
            const std::string topPrefix = p_.step + ":top:";
            if (nf.name.rfind(topPrefix, 0) == 0) {
                std::vector<std::string> outputs;
                for (std::size_t k = 0; k < parts.size(); ++k) outputs.push_back(tool.faces[tool.faces.size() - parts.size() + k].name);
                tool.history.entries.push_back({nf.name.substr(topPrefix.size()), "generated", outputs});
            }
        }
        // The other faces of the piece lie on the body: that is where the wall touches it. A wall that only rests with a face of its
        // own on a face of the body (the end of a plate on a wall) has none: the distance to the body then tells.
        if (static_cast<std::size_t>(pieceFaces.Extent()) <= named) {
            BRepExtrema_DistShapeShape distance(kept, body_.shape);
            distance.Perform();
            stopHere();
            if (!distance.IsDone() || distance.Value() > kJoinTolerance) {
                out.closedPieceWithoutContact = true;
                return out;
            }
        }
        const kernel::ShapeFacts facts = kernel::inspectShape(kept);
        stopHere();
        const std::string implausible = kernel::checkPlausible(facts, {}, p_.what + ": the wall");
        if (!implausible.empty()) {
            out.problem = problem(facts.valid ? protocol::problem::kResultImplausible : protocol::problem::kResultInvalid, implausible);
            return out;
        }
        out.volume = facts.volume;
        out.tool = std::move(tool);
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        stopHere();
        out.problem = problem(protocol::problem::kKernelFailed, p_.what + ": the kernel failed (" + describeFailure() + ").");
    }
    return out;
}

RibOutcome Builder::run() {
    RibOutcome out;
    try {
        BRepBndLib::AddOptimal(body_.shape, box_, false, false);
        for (const Piece& pc : chain_.pieces) BRepBndLib::AddOptimal(pc.edge, box_, false, false);
        stopHere();
        if (box_.IsVoid()) throw EngineError(protocol::err::kInternal, p_.what + ": the body has no extent.");
        double x0, y0, z0, x1, y1, z1;
        box_.Get(x0, y0, z0, x1, y1, z1);
        reach_ = std::sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0) + (z1 - z0) * (z1 - z0)) + 1.0 + p_.thickness;

        std::optional<protocol::Problem> failure;
        std::optional<Attempt> best;
        bool anyOpen = false;
        for (const double sign : {1.0, -1.0}) {
            std::optional<protocol::Problem> why;
            const std::optional<Slab> slab = p_.inPlane ? inPlaneSlab(sign, why) : normalSlab(sign, why);
            if (!slab) {
                if (!failure) failure = why;
                continue;
            }
            Attempt a = split(*slab);
            if (a.problem && !failure) failure = a.problem;
            anyOpen = anyOpen || a.openPiece;
            if (a.tool && (!best || a.volume < best->volume)) best = std::move(a);
        }
        if (best) {
            out.tool = std::move(best->tool);
            return out;
        }
        if (failure) {
            out.problem = failure;
            return out;
        }
        std::vector<std::string> refs;
        for (const Piece& pc : chain_.pieces) refs.push_back(pc.id);
        const std::string where = chain_.pieces.size() == 1 ? "the curve " + chain_.pieces.front().id : "the curves";
        const std::string why = anyOpen ? ": the wall along " + where +
                                              " is not closed by the body: seen from the curves it runs on without meeting the body at one of its ends. Extend or move the curves, or give the wall a depth."
                                        : (p_.depth ? ": the wall along " + where + " does not reach the body within its depth of " + exactText(*p_.depth) + " mm."
                                                    : ": the wall along " + where + " does not meet the body, so it cannot be joined to it.");
        out.problem = problem(protocol::problem::kRibNoContact, p_.what + why, refs);
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        stopHere();
        out.problem = problem(protocol::problem::kKernelFailed, p_.what + ": the kernel failed (" + describeFailure() + ").");
    }
    return out;
}

} // namespace

Chain makeChain(const std::vector<SketchEdge>& curves, const std::string& sketchId, const std::string& what) {
    Chain out;
    std::vector<std::string> ids;
    for (const SketchEdge& c : curves) ids.push_back(c.curve);
    const auto fail = [&](const char* reason, const std::string& why) {
        out.pieces.clear();
        out.problem = withReason(problem(protocol::problem::kReferenceUnsuitable, what + ": " + why, ids), reason);
        return out;
    };
    if (curves.empty()) return fail("chain_empty", "names no curve of sketch " + sketchId + ".");
    std::vector<std::optional<EdgeEnds>> ends;
    for (const SketchEdge& c : curves) {
        ends.push_back(endsOf(c.edge));
        if (!ends.back()) return fail("curve_no_length", "the curve " + c.curve + " of sketch " + sketchId + " has no length or no direction at one of its ends.");
    }
    std::deque<Piece> chain;
    // The chain runs the way its first curve does: the orientation of a body edge says which way that is (naming/edge_direction.hpp).
    chain.push_back(pieceOf(curves[0], *ends[0], curves[0].edge.Orientation() == TopAbs_REVERSED));
    std::vector<bool> used(curves.size(), false);
    used[0] = true;
    for (bool progress = true; progress;) {
        progress = false;
        for (std::size_t i = 0; i < curves.size(); ++i) {
            if (used[i]) continue;
            const EdgeEnds& e = *ends[i];
            const gp_Pnt head = chain.back().to, tail = chain.front().from;
            if (e.a.Distance(head) < kJoinTolerance) chain.push_back(pieceOf(curves[i], e, false));
            else if (e.b.Distance(head) < kJoinTolerance) chain.push_back(pieceOf(curves[i], e, true));
            else if (e.b.Distance(tail) < kJoinTolerance) chain.push_front(pieceOf(curves[i], e, false));
            else if (e.a.Distance(tail) < kJoinTolerance) chain.push_front(pieceOf(curves[i], e, true));
            else continue;
            used[i] = true;
            progress = true;
        }
    }
    if (std::find(used.begin(), used.end(), false) != used.end())
        return fail("chain_not_connected", "the curves " + joined(ids) + " of sketch " + sketchId + " do not form one chain (a curve does not meet the others at an end).");
    if (chain.front().from.Distance(chain.back().to) < kJoinTolerance)
        return fail("chain_closed", std::string(chain.size() == 1 ? "the curve " : "the curves ") + joined(ids) + " of sketch " + sketchId +
                                        " are closed; a rib or a web needs open curves.");
    out.pieces.assign(chain.begin(), chain.end());
    return out;
}

FrameOutcome wallFrame(const std::vector<SketchEdge>& curves, const std::optional<Frame>& given, const std::string& what) {
    FrameOutcome out;
    std::vector<std::string> ids;
    std::vector<gp_Pnt> samples;
    for (const SketchEdge& c : curves) {
        ids.push_back(c.curve);
        try {
            const BRepAdaptor_Curve curve(c.edge);
            constexpr int kSteps = 8;
            for (int k = 0; k <= kSteps; ++k) samples.push_back(curve.Value(curve.FirstParameter() + (curve.LastParameter() - curve.FirstParameter()) * k / kSteps));
        } catch (const Standard_Failure&) {
            out.problem = withReason(problem(protocol::problem::kReferenceUnsuitable, what + ": the curve " + c.curve + " cannot be read.", ids), "curve_no_length");
            return out;
        }
    }
    const auto bad = [&](const char* reason, const std::string& why) {
        out.problem = withReason(problem(protocol::problem::kReferenceUnsuitable, what + ": " + why, ids), reason);
        return out;
    };
    constexpr double kPlanar = 1e-4;  // mm
    if (given) {
        const gp_Pnt origin(given->origin.x, given->origin.y, given->origin.z);
        const gp_Vec n = toVec(given->normal);
        for (const gp_Pnt& s : samples)
            if (std::abs(gp_Vec(origin, s).Dot(n)) > kPlanar) return bad("curves_not_planar", "the curves " + joined(ids) + " do not all lie in the plane of the sketch; a wall needs curves in one plane.");
        out.frame = given;
        return out;
    }
    if (samples.empty()) return bad("chain_empty", "no curve to take a plane from.");
    const gp_Pnt p0 = samples.front();
    const gp_Pnt* p1 = &samples.front();
    for (const gp_Pnt& s : samples)
        if (s.Distance(p0) > p1->Distance(p0)) p1 = &s;
    if (p1->Distance(p0) < 1e-6) return bad("curve_no_length", "the curves have no length.");
    const gp_Vec axis = gp_Vec(p0, *p1).Normalized();
    const gp_Pnt* p2 = &samples.front();
    double widest = 0.0;
    for (const gp_Pnt& s : samples) {
        const double off = gp_Vec(p0, s).Crossed(axis).Magnitude();
        if (off > widest) {
            widest = off;
            p2 = &s;
        }
    }
    if (widest < kPlanar)
        return bad("curves_in_line", "the curves " + joined(ids) + " lie on one straight line, which leaves the plane of the wall open; add a curve that is not in line or take the curves from a sketch.");
    gp_Vec n = axis.Crossed(gp_Vec(p0, *p2));
    n.Normalize();
    for (const gp_Pnt& s : samples)
        if (std::abs(gp_Vec(p0, s).Dot(n)) > kPlanar) return bad("curves_not_planar", "the curves " + joined(ids) + " do not lie in one plane.");
    // The sign of the normal is fixed by its largest component, so the same curves always give the same side for "one".
    const double ax = std::abs(n.X()), ay = std::abs(n.Y()), az = std::abs(n.Z());
    const double lead = ax >= ay && ax >= az ? n.X() : (ay >= az ? n.Y() : n.Z());
    if (lead < 0.0) n.Reverse();
    const gp_Vec helper = ax <= ay && ax <= az ? gp_Vec(1, 0, 0) : (ay <= az ? gp_Vec(0, 1, 0) : gp_Vec(0, 0, 1));
    const gp_Vec u = n.Crossed(helper).Normalized();
    const gp_Vec v = n.Crossed(u);
    Frame f;
    f.origin = {p0.X(), p0.Y(), p0.Z()};
    f.u = {u.X(), u.Y(), u.Z()};
    f.v = {v.X(), v.Y(), v.Z()};
    f.normal = {n.X(), n.Y(), n.Z()};
    out.frame = f;
    return out;
}

RibOutcome buildRibTool(const BodyShape& body, const Chain& chain, const RibParams& p) {
    if (chain.pieces.empty()) throw EngineError(protocol::err::kInternal, p.what + ": no curves.");
    Builder builder(body, chain, p);
    return builder.run();
}

std::string curveToken(const std::string& id) {
    std::string out = id;
    for (char& ch : out) {
        if (ch == ':') ch = '.';
        else if (ch == '@') ch = '^';
        else if (ch == '#') ch = '~';
    }
    return out;
}

} // namespace hc::features::rib
