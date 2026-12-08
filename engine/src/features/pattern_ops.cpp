#include "features/pattern_ops.hpp"

#include "features/feature.hpp"
#include "kernel/curve_length.hpp"
#include "model/shape_tools.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepBndLib.hxx>
#include <BRepGProp.hxx>
#include <BRepLib_FindSurface.hxx>
#include <BRep_Builder.hxx>
#include <Bnd_Box.hxx>
#include <GProp_GProps.hxx>
#include <Geom_Plane.hxx>
#include <Standard_Failure.hxx>
#include <TopoDS_Compound.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <map>
#include <numbers>

namespace hc::features {

PatternLayout patternLayoutOf(const std::string& layout) {
    if (layout == "rectangular") return PatternLayout::Rectangular;
    if (layout == "circular") return PatternLayout::Circular;
    if (layout == "path") return PatternLayout::Path;
    throw EngineError(protocol::err::kInternal, "Unknown pattern layout \"" + layout + "\".");
}

std::string slotWord(std::int64_t index1, std::int64_t index2) {
    return index2 == 0 ? std::to_string(index1) : std::to_string(index1) + "." + std::to_string(index2);
}

std::string slotLabel(std::int64_t index1, std::int64_t index2, bool twoIndices) {
    return twoIndices ? "place (" + std::to_string(index1) + ", " + std::to_string(index2) + ")" : "place " + std::to_string(index1);
}

std::int64_t patternCopies(std::int64_t count1, std::int64_t count2, std::size_t skipped) {
    return count1 * count2 - 1 - static_cast<std::int64_t>(skipped);
}

double patternStep(const std::string& distribution, double value, std::int64_t count, bool full) {
    if (distribution == "spacing") return value;
    return full ? value / static_cast<double>(count) : value / static_cast<double>(count - 1);
}

namespace {

bool isSkipped(const SkippedPlaces& skipped, std::int64_t i, std::int64_t j) { return skipped.count({i, j}) != 0; }

} // namespace

double progressionAt(double start, double end, std::int64_t i, std::int64_t count) {
    if (count < 2 || start == end) return start;
    return start + (end - start) * static_cast<double>(i) / static_cast<double>(count - 1);
}

gp_Pnt centreOfShapes(const std::vector<TopoDS_Shape>& shapes) {
    GProp_GProps all;
    Bnd_Box box;
    for (const TopoDS_Shape& shape : shapes) {
        GProp_GProps props;
        BRepGProp::VolumeProperties(shape, props);
        all.Add(props);
        BRepBndLib::AddOptimal(shape, box, false, false);
    }
    if (std::abs(all.Mass()) > 1e-12) return all.CentreOfMass();
    if (box.IsVoid()) return gp_Pnt(0.0, 0.0, 0.0);
    double x0, y0, z0, x1, y1, z1;
    box.Get(x0, y0, z0, x1, y1, z1);
    return gp_Pnt((x0 + x1) / 2.0, (y0 + y1) / 2.0, (z0 + z1) / 2.0);
}

namespace {

// The part of a transformation that comes first: the scale about the centre of the sources at place i (identity at 100 %).
gp_Trsf scaleAt(const PatternGrowth& growth, std::int64_t i, std::int64_t count) {
    gp_Trsf t;
    const double size = progressionAt(growth.sizeStart, growth.sizeEnd, i, count);
    if (size != 100.0) t.SetScale(growth.centre, size / 100.0);
    return t;
}

// Where place i lies along the first direction from place 0: the sum of the gaps before it, the gaps changing evenly from step to
// stepEnd over the count - 1 gaps (see the head of pattern_ops.hpp).
std::vector<double> offsetsAlong(double step, std::optional<double> stepEnd, std::int64_t count) {
    std::vector<double> out(static_cast<std::size_t>(std::max<std::int64_t>(count, 1)), 0.0);
    for (std::int64_t i = 1; i < count; ++i) {
        // Without an end, or with a single gap, i x step exactly (so a plain pattern lies where it always did).
        if (!stepEnd || count < 3) {
            out[static_cast<std::size_t>(i)] = static_cast<double>(i) * step;
            continue;
        }
        const double gap = progressionAt(step, *stepEnd, i - 1, count - 1);
        out[static_cast<std::size_t>(i)] = out[static_cast<std::size_t>(i - 1)] + gap;
    }
    return out;
}

} // namespace

std::vector<PatternSlot> rectangularSlots(const gp_Dir& direction1, std::int64_t count1, double step1, const std::optional<gp_Dir>& direction2,
                                          std::int64_t count2, double step2, const SkippedPlaces& skipped, const PatternGrowth& growth,
                                          std::optional<double> stepEnd) {
    std::vector<PatternSlot> out;
    const std::int64_t rows = direction2 ? count2 : 1;
    const std::vector<double> along = offsetsAlong(step1, stepEnd, count1);
    for (std::int64_t j = 0; j < rows; ++j)
        for (std::int64_t i = 0; i < count1; ++i) {
            if ((i == 0 && j == 0) || isSkipped(skipped, i, j)) continue;
            gp_Vec move = gp_Vec(direction1) * along[static_cast<std::size_t>(i)];
            if (direction2) move += gp_Vec(*direction2) * (static_cast<double>(j) * step2);
            PatternSlot s;
            s.index1 = i;
            s.index2 = j;
            s.trsf.SetTranslation(move);
            if (growth.scales()) s.trsf.Multiply(scaleAt(growth, i, count1));
            out.push_back(s);
        }
    return out;
}

RadialPlace radialPlaceOf(const gp_Ax1& axis, const gp_Pnt& centre) {
    const gp_Vec along(axis.Direction());
    const gp_Vec fromAxis(axis.Location(), centre);
    const gp_Vec out = fromAxis - along * fromAxis.Dot(along);
    RadialPlace r;
    r.distance = out.Magnitude();
    if (r.distance > 1e-7) r.outward = gp_Dir(out);
    return r;
}

bool PatternSpiral::moves(std::int64_t count) const {
    for (std::int64_t i = 1; i < count; ++i)
        if (std::abs(progressionAt(radiusStart, radiusEnd, i, count) - source.distance) > 1e-7) return true;
    return false;
}

std::vector<PatternSlot> circularSlots(const gp_Ax1& axis, std::int64_t count, double stepDeg, const SkippedPlaces& skipped, const PatternGrowth& growth,
                                       const std::optional<PatternSpiral>& spiral) {
    const bool moving = spiral && spiral->moves(count);
    if (moving && !spiral->source.outward)
        throw EngineError(protocol::err::kInternal, "A circular pattern would move its copies away from the axis, but the centre of its sources lies on it.");
    std::vector<PatternSlot> out;
    for (std::int64_t i = 1; i < count; ++i) {
        if (isSkipped(skipped, i, 0)) continue;
        PatternSlot s;
        s.index1 = i;
        s.trsf.SetRotation(axis, static_cast<double>(i) * stepDeg * std::numbers::pi / 180.0);
        // Turned last: first scaled about the centre, then moved straight away from the axis (or towards it) to its distance.
        if (moving) {
            gp_Trsf away;
            away.SetTranslation(gp_Vec(*spiral->source.outward) * (progressionAt(spiral->radiusStart, spiral->radiusEnd, i, count) - spiral->source.distance));
            s.trsf.Multiply(away);
        }
        if (growth.scales()) s.trsf.Multiply(scaleAt(growth, i, count));
        out.push_back(s);
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ along a path

namespace {

// One curve of the path as the walk along it sees it.
struct Leg {
    TopoDS_Edge edge;
    double first = 0.0, last = 0.0;  // the parameter range of its curve
    double length = 0.0;
    double start = 0.0;              // the distance along the path where it begins
    bool backward = false;           // the path runs from last to first (the edge is reversed)
};

std::vector<Leg> legsOf(const std::vector<ChainCurve>& curves) {
    std::vector<Leg> legs;
    double at = 0.0;
    for (const ChainCurve& c : curves) {
        const BRepAdaptor_Curve curve(c.edge);
        Leg leg;
        leg.edge = c.edge;
        leg.first = curve.FirstParameter();
        leg.last = curve.LastParameter();
        leg.length = kernel::curveLength(curve);
        leg.start = at;
        leg.backward = c.edge.Orientation() == TopAbs_REVERSED;
        at += leg.length;
        legs.push_back(leg);
    }
    return legs;
}

struct PathPoint {
    gp_Pnt point;
    gp_Dir tangent;
};

// The point at distance d along the path (clamped to it) and the direction the path runs there.
PathPoint pointAt(const std::vector<Leg>& legs, double d) {
    const Leg* leg = &legs.back();
    for (const Leg& l : legs)
        if (d <= l.start + l.length) {
            leg = &l;
            break;
        }
    const double local = std::clamp(d - leg->start, 0.0, leg->length);
    const BRepAdaptor_Curve curve(leg->edge);
    const std::optional<double> at = kernel::parameterAtLength(curve, leg->backward ? -local : local, leg->backward ? leg->last : leg->first);
    if (!at) throw Standard_Failure("no point at the distance along the curve");
    gp_Pnt p;
    gp_Vec v;
    curve.D1(*at, p, v);
    if (v.Magnitude() < 1e-12) throw Standard_Failure("the curve has no direction at the point");
    if (leg->backward) v.Reverse();
    return {p, gp_Dir(v)};
}

// The normal of the plane all curves of the path lie in, or nothing for a path that is not plane (or a straight line).
std::optional<gp_Dir> planeNormal(const std::vector<ChainCurve>& curves) {
    BRep_Builder builder;
    TopoDS_Compound edges;
    builder.MakeCompound(edges);
    for (const ChainCurve& c : curves) builder.Add(edges, c.edge);
    BRepLib_FindSurface found(edges, 1e-7, true);
    if (!found.Found()) return std::nullopt;
    const Handle(Geom_Plane) plane = Handle(Geom_Plane)::DownCast(found.Surface());
    if (plane.IsNull()) return std::nullopt;
    return plane->Pln().Axis().Direction();
}

// The turn about `at` that takes the direction `from` into `to`.
std::optional<gp_Trsf> turnBetween(const gp_Dir& from, const gp_Dir& to, const gp_Pnt& at, const std::optional<gp_Dir>& normal) {
    const gp_Vec cross = gp_Vec(from).Crossed(gp_Vec(to));
    const double dot = gp_Vec(from).Dot(gp_Vec(to));
    gp_Trsf turn;
    if (normal) {
        const double angle = std::atan2(cross.Dot(gp_Vec(*normal)), dot);
        if (std::abs(angle) < 1e-12) return std::nullopt;
        turn.SetRotation(gp_Ax1(at, *normal), angle);
        return turn;
    }
    if (cross.Magnitude() < 1e-12) {
        if (dot > 0.0) return std::nullopt;
        // Opposite directions on a path in space: half a turn about any line across the direction.
        const gp_Dir across = std::abs(from.X()) < 0.9 ? gp_Dir(gp_Vec(from).Crossed(gp_Vec(1, 0, 0))) : gp_Dir(gp_Vec(from).Crossed(gp_Vec(0, 1, 0)));
        turn.SetRotation(gp_Ax1(at, across), std::numbers::pi);
        return turn;
    }
    turn.SetRotation(gp_Ax1(at, gp_Dir(cross)), std::atan2(cross.Magnitude(), dot));
    return turn;
}

} // namespace

double chainLength(const std::vector<ChainCurve>& curves) {
    double length = 0.0;
    for (const Leg& l : legsOf(curves)) length += l.length;
    return length;
}

PathSlots pathSlots(const std::vector<ChainCurve>& curves, bool closed, std::int64_t count, double step, bool alongPath, const SkippedPlaces& skipped,
                    const std::string& what, const std::string& stepId, const CancelCheck& cancelled) {
    PathSlots out;
    if (curves.empty()) throw EngineError(protocol::err::kInternal, what + ": a path pattern without a path.");
    try {
        const std::vector<Leg> legs = legsOf(curves);
        out.length = legs.back().start + legs.back().length;
        out.needed = static_cast<double>(count - 1) * std::abs(step);
        // Ends of a curve meet within the kernel's tolerance; a place this close to the end lies on it.
        const double slack = 1e-9 * std::max(1.0, out.length);
        const bool beyond = closed ? out.needed >= out.length - slack : out.needed > out.length + slack;
        if (beyond) {
            out.problem = makeProblem(protocol::problem::kPatternPathTooShort,
                                      what + ": the last place lies " + exactNumber(out.needed) + " mm along the path, but the path is " + exactNumber(out.length) +
                                          " mm long" + (closed ? " and closed, so that place would run past its start again." : "."),
                                      {stepId});
            out.problem->values = std::map<std::string, double>{{"needed", out.needed}, {"length", out.length}};
            return out;
        }
        const bool forward = step > 0.0;
        const double origin = forward ? 0.0 : out.length;
        const PathPoint start = pointAt(legs, origin);
        const std::optional<gp_Dir> normal = alongPath ? planeNormal(curves) : std::nullopt;
        for (std::int64_t i = 1; i < count; ++i) {
            if (isSkipped(skipped, i, 0)) continue;
            const double d = std::clamp(forward ? static_cast<double>(i) * step : out.length + static_cast<double>(i) * step, 0.0, out.length);
            const PathPoint here = pointAt(legs, d);
            PatternSlot s;
            s.index1 = i;
            s.trsf.SetTranslation(start.point, here.point);
            if (alongPath)
                if (const std::optional<gp_Trsf> turn = turnBetween(start.tangent, here.tangent, here.point, normal)) s.trsf = turn->Multiplied(s.trsf);
            out.slots.push_back(s);
            if (cancelled && cancelled()) throw EngineError(protocol::err::kCancelled, what + " was cancelled.");
        }
    } catch (const Standard_Failure&) {
        out.slots.clear();
        out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": the kernel could not measure the path (" + model::detail::describeFailure() + ").", {stepId});
    }
    return out;
}

} // namespace hc::features
