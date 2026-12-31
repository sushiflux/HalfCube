#include "features/sketch_input.hpp"

#include "core/errors.hpp"
#include "features/problem_reason.hpp"
#include "model/profiles.hpp"
#include "model/shape_tools.hpp"

#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_Circle.hxx>
#include <Geom_Ellipse.hxx>
#include <NCollection_Array1.hxx>
#include <Standard_Failure.hxx>
#include <gp_Ax2.hxx>

#include <cmath>
#include <numbers>

namespace hc::features {

using model::detail::dir;
using model::detail::pnt;

ProfileLookup findProfile(const protocol::ProfileRef& ref, const StepContext& ctx, const std::string& what) {
    ProfileLookup out;
    const SketchStepData* source = ctx.data<SketchStepData>(ref.sketch);
    // A sketch that failed without publishing data (one listed in model.sync crashedSteps is never built) is a failed
    // upstream step like a sketch that did not solve, never an internal error of the whole rebuild.
    if (!source && ctx.failed(ref.sketch)) {
        out.problem = makeProblem(protocol::problem::kUpstreamFailed, what + " needs sketch " + ref.sketch + ", which failed.", {ref.sketch});
        return out;
    }
    if (!source) throw EngineError(protocol::err::kInternal, what + ": its sketch " + ref.sketch + " was not built before it.");
    if (!source->usable) {
        out.problem = makeProblem(protocol::problem::kUpstreamFailed, what + " needs sketch " + ref.sketch + ", which failed.", {ref.sketch});
        return out;
    }
    for (const auto& r : source->profiles.regions)
        if (r.key == ref.region) {
            out.profile = SketchProfile{r, source->frame};
            return out;
        }
    // A document from before curves were split where they cross names a region of the earlier rule (crossing curves left out,
    // e.g. a frame around two crossing curves without holes); that exact key is still found. Nothing in such a document marks
    // which rule made a key, so it is kept for every sketch that can come from that time: sketches on origin planes.
    if (source->earlierRegions) {
        const model::ProfileResult earlier = model::findRegionsWithoutCrossings(source->solved, ctx.cancelled());
        for (const auto& r : earlier.regions)
            if (r.key == ref.region) {
                out.profile = SketchProfile{r, source->frame};
                return out;
            }
    }
    if (source->profiles.regions.empty())
        out.problem = makeProblem(protocol::problem::kProfileOpen, what + ": sketch " + ref.sketch + " has no closed region.", {ref.sketch});
    else
        out.problem = makeProblem(protocol::problem::kProfileNotFound,
                                  what + ": sketch " + ref.sketch + " has no region " + ref.region + " any more (its shape changed). Choose the profile again.",
                                  {ref.region});
    return out;
}

model::CheckedProfileFace profileFace(const model::RegionInfo& region, const model::Frame& frame, const std::string& what, const CancelCheck& cancelled) {
    return model::checkedProfileFace(region, frame, what, cancelled);
}

namespace {

struct P2 {
    double x = 0.0, y = 0.0;
};

std::optional<P2> pointOf(const sketch::Sketch& s, const std::string& id) {
    const sketch::Point* p = s.point(id);
    if (!p) return std::nullopt;
    return P2{p->x, p->y};
}

double lengthOf(P2 a) { return std::hypot(a.x, a.y); }

// The angle in [0, 2 pi).
double normAngle(double a) {
    constexpr double full = 2.0 * std::numbers::pi;
    a = std::fmod(a, full);
    return a < 0.0 ? a + full : a;
}

// A B-spline on the frame through the given poles (weights 1 when empty).
occ::handle<Geom_BSplineCurve> bsplineOnFrame(const std::vector<P2>& poles, const std::vector<double>& weights, const std::vector<double>& knots,
                                               const std::vector<int>& mults, int degree, bool periodic, const model::Frame& frame) {
    const int n = static_cast<int>(poles.size()), nk = static_cast<int>(knots.size());
    NCollection_Array1<gp_Pnt> p(1, n);
    NCollection_Array1<double> w(1, n);
    for (int i = 0; i < n; ++i) {
        const auto k = static_cast<std::size_t>(i);
        p.SetValue(i + 1, pnt(frame.at(poles[k].x, poles[k].y)));
        w.SetValue(i + 1, weights.empty() ? 1.0 : weights[k]);
    }
    NCollection_Array1<double> kn(1, nk);
    NCollection_Array1<int> m(1, nk);
    for (int i = 0; i < nk; ++i) {
        kn.SetValue(i + 1, knots[static_cast<std::size_t>(i)]);
        m.SetValue(i + 1, mults[static_cast<std::size_t>(i)]);
    }
    return new Geom_BSplineCurve(p, w, kn, m, degree, periodic);
}

std::optional<TopoDS_Edge> done(BRepBuilderAPI_MakeEdge& make) {
    if (!make.IsDone()) return std::nullopt;
    return make.Edge();
}

// The edge of one curve of the solved sketch (see sketchCurveEdge); nothing when the id is no such curve.
std::optional<TopoDS_Edge> edgeOf(const sketch::Sketch& s, const std::string& id, const model::Frame& frame) {
    const auto at = [&](P2 p) { return pnt(frame.at(p.x, p.y)); };
    if (const sketch::Line* l = s.line(id)) {
        const auto a = pointOf(s, l->p1), b = pointOf(s, l->p2);
        if (!a || !b || lengthOf({b->x - a->x, b->y - a->y}) <= 0.0) return std::nullopt;
        BRepBuilderAPI_MakeEdge make(at(*a), at(*b));
        return done(make);
    }
    if (const sketch::Circle* c = s.circle(id)) {
        const auto m = pointOf(s, c->center);
        if (!m || !(c->radius > 0.0)) return std::nullopt;
        occ::handle<Geom_Circle> circle = new Geom_Circle(gp_Ax2(at(*m), dir(frame.normal), dir(frame.u)), c->radius);
        BRepBuilderAPI_MakeEdge make(circle);
        return done(make);
    }
    if (const sketch::Arc* a = s.arc(id)) {
        const auto m = pointOf(s, a->center), p0 = pointOf(s, a->start), p1 = pointOf(s, a->end);
        if (!m || !p0 || !p1) return std::nullopt;
        // An own arc stores no radius: it is |start - center| (sketch/sketch.hpp).
        const P2 d0{p0->x - m->x, p0->y - m->y}, d1{p1->x - m->x, p1->y - m->y};
        const double r = lengthOf(d0);
        if (!(r > 0.0)) return std::nullopt;
        const double t0 = normAngle(std::atan2(d0.y, d0.x));
        double sweep = normAngle(std::atan2(d1.y, d1.x) - t0);
        if (sweep == 0.0) sweep = 2.0 * std::numbers::pi;
        occ::handle<Geom_Circle> circle = new Geom_Circle(gp_Ax2(at(*m), dir(frame.normal), dir(frame.u)), r);
        BRepBuilderAPI_MakeEdge make(circle, t0, t0 + sweep);
        return done(make);
    }
    const auto ellipse = [&](const std::string& center, const std::string& majorEnd, const std::string& minorEnd, const std::string* start,
                             const std::string* end) -> std::optional<TopoDS_Edge> {
        const auto m = pointOf(s, center), ma = pointOf(s, majorEnd), mi = pointOf(s, minorEnd);
        if (!m || !ma || !mi) return std::nullopt;
        const P2 axis{ma->x - m->x, ma->y - m->y}, side{mi->x - m->x, mi->y - m->y};
        const double major = lengthOf(axis), minor = lengthOf(side);
        if (!(major > minor && minor > 0.0)) return std::nullopt;
        const P2 ax{axis.x / major, axis.y / major}, perp{-ax.y, ax.x};
        const model::Vec3d axis3 = frame.u * ax.x + frame.v * ax.y;
        occ::handle<Geom_Ellipse> e = new Geom_Ellipse(gp_Ax2(at(*m), dir(frame.normal), dir(axis3)), major, minor);
        if (!start) {
            BRepBuilderAPI_MakeEdge make(e);
            return done(make);
        }
        const auto ps = pointOf(s, *start), pe = pointOf(s, *end);
        if (!ps || !pe) return std::nullopt;
        // The parameter of a point on the ellipse: its coordinates along the axes, scaled to the unit circle.
        const auto paramOf = [&](P2 p) {
            const P2 d{p.x - m->x, p.y - m->y};
            return std::atan2((d.x * perp.x + d.y * perp.y) / minor, (d.x * ax.x + d.y * ax.y) / major);
        };
        const double t0 = normAngle(paramOf(*ps));
        const double sweep = normAngle(paramOf(*pe) - t0);
        if (!(sweep > 0.0)) return std::nullopt;
        BRepBuilderAPI_MakeEdge make(e, t0, t0 + sweep);
        return done(make);
    };
    if (const sketch::Ellipse* e = s.ellipse(id)) return ellipse(e->center, e->majorEnd, e->minorEnd, nullptr, nullptr);
    if (const sketch::EllipseArc* e = s.ellipseArc(id)) return ellipse(e->center, e->majorEnd, e->minorEnd, &e->start, &e->end);
    if (const sketch::Spline* sp = s.spline(id)) {
        std::vector<P2> poles;
        for (const auto& pole : sp->poles) {
            const auto p = pointOf(s, pole);
            if (!p) return std::nullopt;
            poles.push_back(*p);
        }
        BRepBuilderAPI_MakeEdge make(bsplineOnFrame(poles, {}, sp->knots, sp->mults, sp->degree, sp->periodic, frame));
        return done(make);
    }
    if (const sketch::Conic* c = s.conic(id)) {
        if (!(c->rho > 0.0 && c->rho < 1.0)) return std::nullopt;
        const auto a = pointOf(s, c->start), apex = pointOf(s, c->apex), b = pointOf(s, c->end);
        if (!a || !apex || !b) return std::nullopt;
        // A conic is the rational quadratic Bezier start, apex, end with the weights 1, rho / (1 - rho), 1 (as findRegions reads it).
        BRepBuilderAPI_MakeEdge make(bsplineOnFrame({*a, *apex, *b}, {1.0, c->rho / (1.0 - c->rho), 1.0}, {0.0, 1.0}, {3, 3}, 2, false, frame));
        return done(make);
    }
    return std::nullopt;
}

} // namespace

std::optional<SketchEdge> sketchCurveEdge(const SketchStepData& sketch, const std::string& curve) {
    try {
        if (auto edge = edgeOf(sketch.solved, curve, sketch.frame)) return SketchEdge{curve, *edge};
    } catch (const Standard_Failure&) {
        // Data the kernel refuses (a spline whose knots do not fit its poles): no edge.
    }
    return std::nullopt;
}

SketchWire sketchWire(const SketchStepData& sketch, const std::string& sketchId, const std::vector<std::string>& curves, const std::string& what) {
    SketchWire out;
    if (curves.empty()) {
        out.problem = withReason(makeProblem(protocol::problem::kReferenceUnsuitable, what + " names no curve of sketch " + sketchId + ".", {sketchId}), "chain_empty");
        return out;
    }
    for (const std::string& id : curves) {
        auto edge = sketchCurveEdge(sketch, id);
        if (!edge) {
            out.problem = withReason(makeProblem(protocol::problem::kReferenceUnsuitable,
                                                 what + ": " + id + " of sketch " + sketchId + " is no line, arc, circle, ellipse, spline or conic with a length.", {id}),
                                     "curve_no_length");
            return out;
        }
        out.edges.push_back(std::move(*edge));
    }
    try {
        BRepBuilderAPI_MakeWire make;
        for (const SketchEdge& e : out.edges) {
            make.Add(e.edge);
            if (make.Error() != BRepBuilderAPI_WireDone) {
                out.problem = withReason(makeProblem(protocol::problem::kReferenceUnsuitable,
                                                     what + ": the curves " + joined(curves) + " of sketch " + sketchId +
                                                         " do not form one chain (" + e.curve + " does not meet the curves before it at an end).",
                                                     curves),
                                         "chain_not_connected");
                return out;
            }
        }
        if (make.IsDone()) out.wire = make.Wire();
    } catch (const Standard_Failure&) {
    }
    if (!out.wire)
        out.problem = withReason(makeProblem(protocol::problem::kReferenceUnsuitable,
                                             what + ": the curves " + joined(curves) + " of sketch " + sketchId + " do not form one chain.", curves),
                                 "chain_not_connected");
    return out;
}

} // namespace hc::features
