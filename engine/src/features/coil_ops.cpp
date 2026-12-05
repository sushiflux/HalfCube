#include "features/coil_ops.hpp"

#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <limits>
#include <map>
#include <numbers>
#include <set>

namespace hc::features::coil {

namespace {

namespace detail = model::detail;

// The turns of a coil must leave at least this much room between them (and between the section and the axis): a solid whose turns
// touch has faces that lie on each other, which the kernel does not build into a valid solid.
constexpr double kMinGap = 1e-4;

std::string number(double v) { return detail::exactText(v); }

struct Pt {
    double x, y;
};

double cross(Pt o, Pt a, Pt b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }

// The convex hull, counter-clockwise (Andrew's monotone chain).
std::vector<Pt> hullOf(std::vector<Pt> pts) {
    std::sort(pts.begin(), pts.end(), [](Pt a, Pt b) { return a.x < b.x || (a.x == b.x && a.y < b.y); });
    pts.erase(std::unique(pts.begin(), pts.end(), [](Pt a, Pt b) { return std::abs(a.x - b.x) < 1e-12 && std::abs(a.y - b.y) < 1e-12; }), pts.end());
    if (pts.size() < 3) return pts;
    std::vector<Pt> hull(2 * pts.size());
    std::size_t k = 0;
    for (std::size_t i = 0; i < pts.size(); ++i) {
        while (k >= 2 && cross(hull[k - 2], hull[k - 1], pts[i]) <= 1e-12) --k;
        hull[k++] = pts[i];
    }
    for (std::size_t i = pts.size() - 1, t = k + 1; i > 0; --i) {
        while (k >= t && cross(hull[k - 2], hull[k - 1], pts[i - 1]) <= 1e-12) --k;
        hull[k++] = pts[i - 1];
    }
    hull.resize(k - 1);
    return hull;
}

// The signed distance of a point to a convex counter-clockwise polygon: negative inside (the depth), positive outside.
double signedDistance(const std::vector<Pt>& hull, Pt p) {
    bool inside = true;
    double depth = std::numeric_limits<double>::infinity();
    double apart = std::numeric_limits<double>::infinity();
    for (std::size_t i = 0; i < hull.size(); ++i) {
        const Pt a = hull[i];
        const Pt b = hull[(i + 1) % hull.size()];
        const Pt e{b.x - a.x, b.y - a.y};
        const double len = std::hypot(e.x, e.y);
        const double side = (e.x * (p.y - a.y) - e.y * (p.x - a.x)) / len;  // > 0: left of the edge, the inside of a counter-clockwise polygon
        if (side < 0.0) inside = false;
        depth = std::min(depth, side);
        const double t = std::clamp(((p.x - a.x) * e.x + (p.y - a.y) * e.y) / (len * len), 0.0, 1.0);
        apart = std::min(apart, std::hypot(p.x - (a.x + t * e.x), p.y - (a.y + t * e.y)));
    }
    return inside ? -depth : apart;
}

double polygonArea(const std::vector<std::array<double, 2>>& c) {
    double a = 0.0;
    for (std::size_t i = 0; i < c.size(); ++i) {
        const auto& p = c[i];
        const auto& q = c[(i + 1) % c.size()];
        a += p[0] * q[1] - q[0] * p[1];
    }
    return 0.5 * a;
}

// The centroid of a polygon.
std::array<double, 2> polygonCentroid(const std::vector<std::array<double, 2>>& c, double area) {
    double cx = 0.0, cy = 0.0;
    for (std::size_t i = 0; i < c.size(); ++i) {
        const auto& p = c[i];
        const auto& q = c[(i + 1) % c.size()];
        const double w = p[0] * q[1] - q[0] * p[1];
        cx += (p[0] + q[0]) * w;
        cy += (p[1] + q[1]) * w;
    }
    return {cx / (6.0 * area), cy / (6.0 * area)};
}

} // namespace

std::optional<Section> sectionOf(const std::string& word) {
    if (word == "circular") return Section::Circular;
    if (word == "square") return Section::Square;
    if (word == "triangleOutside") return Section::TriangleOutside;
    if (word == "triangleInside") return Section::TriangleInside;
    return std::nullopt;
}

std::optional<Kind> kindOf(const std::string& word) {
    if (word == "revolutionsHeight") return Kind::RevolutionsHeight;
    if (word == "revolutionsPitch") return Kind::RevolutionsPitch;
    if (word == "heightPitch") return Kind::HeightPitch;
    if (word == "spiral") return Kind::Spiral;
    return std::nullopt;
}

SectionShape sectionShape(Section section, double size) {
    SectionShape s;
    s.size = size;
    const double half = size / 2.0;
    const double h = size * std::sqrt(3.0) / 2.0;  // the height of the equilateral triangle
    switch (section) {
    case Section::Circular:
        s.circle = true;
        s.area = std::numbers::pi * half * half;
        s.innerRadial = -half;
        s.outerRadial = half;
        s.axialExtent = size;
        return s;
    case Section::Square: s.corners = {{-half, -half}, {half, -half}, {half, half}, {-half, half}}; break;
    case Section::TriangleOutside: s.corners = {{-h / 2, -half}, {h / 2, 0.0}, {-h / 2, half}}; break;
    case Section::TriangleInside: s.corners = {{h / 2, -half}, {h / 2, half}, {-h / 2, 0.0}}; break;
    }
    s.area = polygonArea(s.corners);
    s.centroidRadial = polygonCentroid(s.corners, s.area)[0];
    s.innerRadial = std::numeric_limits<double>::infinity();
    s.outerRadial = -std::numeric_limits<double>::infinity();
    double lowest = std::numeric_limits<double>::infinity(), highest = -std::numeric_limits<double>::infinity();
    for (const auto& c : s.corners) {
        s.innerRadial = std::min(s.innerRadial, c[0]);
        s.outerRadial = std::max(s.outerRadial, c[0]);
        lowest = std::min(lowest, c[1]);
        highest = std::max(highest, c[1]);
    }
    s.axialExtent = highest - lowest;
    return s;
}

double gapBetweenCopies(const SectionShape& shape, double radial, double axial) {
    if (shape.circle) return std::hypot(radial, axial) - shape.size;
    // The shifted copy overlaps the section exactly when the shift lies inside the set of differences of two of its points.
    std::vector<Pt> differences;
    for (const auto& a : shape.corners)
        for (const auto& b : shape.corners) differences.push_back({a[0] - b[0], a[1] - b[1]});
    return signedDistance(hullOf(std::move(differences)), {radial, axial});
}

Values valuesOf(const Params& p) {
    Values v;
    const double direction = p.height < 0.0 ? -1.0 : 1.0;
    const double magnitude = std::abs(p.height);
    switch (p.kind) {
    case Kind::RevolutionsHeight:
        v.turns = p.revolutions;
        v.pitch = magnitude / p.revolutions;
        v.height = direction * magnitude;
        break;
    case Kind::RevolutionsPitch:
        v.turns = p.revolutions;
        v.pitch = p.pitch;
        v.height = direction * p.revolutions * p.pitch;
        break;
    case Kind::HeightPitch:
        v.turns = magnitude / p.pitch;
        v.pitch = p.pitch;
        v.height = direction * magnitude;
        break;
    case Kind::Spiral:
        v.turns = p.revolutions;
        v.pitch = p.pitch;
        v.height = 0.0;
        break;
    }
    return v;
}

helix::Spec specOf(const Params& p, const Values& v) {
    helix::Spec s;
    const double direction = v.height < 0.0 ? -1.0 : 1.0;
    s.frame = gp_Ax3(detail::pnt(p.plane.at(p.centerX, p.centerY)), detail::dir(p.plane.normal * direction), detail::dir(p.plane.u));
    s.radius = p.diameter / 2.0;
    s.pitch = v.pitch;
    s.turns = v.turns;
    s.flat = p.kind == Kind::Spiral;
    s.taper = s.flat ? 0.0 : p.angleDeg * std::numbers::pi / 180.0;
    s.leftHanded = p.leftHanded;
    return s;
}

std::optional<std::string> selfIntersection(const Params& p, const Values& v) {
    const helix::Spec spec = specOf(p, v);
    const SectionShape shape = sectionShape(p.section, p.sectionSize);
    const helix::Geometry g = helix::geometryOf(spec);
    // The section turns round the axis: its inner edge has to stay clear of it from the start to the end of the coil.
    const double innerEdge = std::min(spec.radius, g.endRadius) + shape.innerRadial;
    if (innerEdge < kMinGap) {
        return "the section would reach the axis: its inner edge is " + number(innerEdge) + " mm from it" +
               (g.endRadius < spec.radius ? " where the coil is narrowest" : "") + ", and the turns would run through each other; a larger diameter or a smaller section avoids that";
    }
    // From one full turn on the section meets its own copy of the turn before: compare it with the copy shifted by one turn. The
    // shapes are convex, so a pair further apart is clear when this one is.
    if (spec.turns >= 1.0 - 1e-9) {
        const helix::TurnShift shift = helix::turnShiftOf(spec);
        if (gapBetweenCopies(shape, shift.radial, shift.axial) < kMinGap) {
            // The smallest pitch that leaves room: the shift grows in proportion to the pitch, so the gap rises with it.
            const double flatShift = spec.flat ? 1.0 : std::tan(spec.taper);
            const auto gapAt = [&](double pitch) { return gapBetweenCopies(shape, pitch * flatShift, spec.flat ? 0.0 : pitch); };
            double low = 0.0, high = std::max(shape.size, 1e-3) * 2.0;
            while (gapAt(high) < kMinGap && high < 1e9) high *= 2.0;
            for (int i = 0; i < 80; ++i) {
                const double mid = 0.5 * (low + high);
                (gapAt(mid) < kMinGap ? low : high) = mid;
            }
            const std::string needed = number(std::ceil(high * 1e4) / 1e4);
            if (spec.flat)
                return "the turns of the spiral would run into each other: its radius grows by " + number(spec.pitch) + " mm per turn, and the section needs more than " + needed +
                       " mm per turn";
            return "the turns would run into each other: the pitch of " + number(spec.pitch) + " mm is less than the section needs, which is more than " + needed + " mm";
        }
    }
    return std::nullopt;
}

double expectedVolume(const Params& p, const Values& v) {
    const helix::Spec spec = specOf(p, v);
    const SectionShape shape = sectionShape(p.section, p.sectionSize);
    return helix::sweptVolume(spec, shape.area, spec.radius + shape.centroidRadial);
}

namespace {

// The profile wire of the section in the half plane through the axis at the start of the spine: the plane spanned by the radial
// direction and the plane normal, the middle of the section's bounding box on the start point.
TopoDS_Wire profileWire(const SectionShape& shape, const gp_Pnt& start, const gp_Dir& radial, const gp_Dir& normal) {
    if (shape.circle) {
        const gp_Dir across = radial.Crossed(normal);
        BRepBuilderAPI_MakeEdge edge(gp_Circ(gp_Ax2(start, across, radial), shape.size / 2.0));
        return BRepBuilderAPI_MakeWire(edge.Edge()).Wire();
    }
    BRepBuilderAPI_MakePolygon polygon;
    for (const auto& c : shape.corners) polygon.Add(start.Translated(gp_Vec(radial) * c[0] + gp_Vec(normal) * c[1]));
    polygon.Close();
    return polygon.Wire();
}

// The side of the section an edge of the profile is, from the middle of the edge: circle, inner / outer for the sides that run
// along the axis, lower / upper for those across it.
std::string sideOf(const TopoDS_Edge& edge, const SectionShape& shape, const gp_Pnt& start, const gp_Dir& radial, const gp_Dir& normal) {
    if (shape.circle) return "circle";
    BRepAdaptor_Curve curve(edge);
    const gp_Pnt middle = curve.Value(0.5 * (curve.FirstParameter() + curve.LastParameter()));
    const gp_Vec offset(start, middle);
    const double r = offset.Dot(gp_Vec(radial));
    const double a = offset.Dot(gp_Vec(normal));
    if (std::abs(r) > std::abs(a)) return r < 0.0 ? "inner" : "outer";
    return a < 0.0 ? "lower" : "upper";
}

} // namespace

Outcome buildCoil(const Params& p) {
    Outcome out;
    const std::string what = "Coil " + p.step;
    const Values v = valuesOf(p);
    if (auto overlap = selfIntersection(p, v)) {
        out.problem = detail::problem(protocol::problem::kSweepSelfIntersects, what + ": " + *overlap + ".", {p.step});
        return out;
    }
    const helix::Spec spec = specOf(p, v);
    if (const std::string bad = helix::specProblem(spec); !bad.empty()) {
        out.problem = detail::problem(protocol::problem::kKernelFailed, what + ": " + bad + ".", {p.step});
        return out;
    }
    const double expected = expectedVolume(p, v);
    kernel::Interrupt interrupt(p.cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped(what); };
    try {
        stopHere();
        const SectionShape shape = sectionShape(p.section, p.sectionSize);
        const gp_Pnt start = spec.frame.Location().Translated(gp_Vec(spec.frame.XDirection()) * spec.radius);
        const gp_Dir radial = spec.frame.XDirection();
        const gp_Dir normal = detail::dir(p.plane.normal);
        const TopoDS_Wire profile = profileWire(shape, start, radial, normal);

        const helix::Sweep sweep = helix::sweepAlongHelix(profile, spec, p.cancelled, what);
        if (!sweep.failure.empty()) {
            out.problem = detail::problem(protocol::problem::kKernelFailed, what + ": " + sweep.failure + ".", {p.step});
            return out;
        }

        model::BodyShape body;
        body.shape = sweep.solid;
        body.history.step = p.step;
        detail::ShapeMap faces, edges, vertices;
        TopExp::MapShapes(body.shape, TopAbs_FACE, faces);
        TopExp::MapShapes(body.shape, TopAbs_EDGE, edges);
        TopExp::MapShapes(body.shape, TopAbs_VERTEX, vertices);
        std::vector<std::string> faceNames(static_cast<std::size_t>(faces.Extent()));
        std::vector<std::string> edgeNames(static_cast<std::size_t>(edges.Extent()));
        std::vector<std::string> vertexNames(static_cast<std::size_t>(vertices.Extent()));
        const auto nameFace = [&](const TopoDS_Shape& face, const std::string& name) {
            const int index = faces.FindIndex(face);
            if (index <= 0) throw EngineError(protocol::err::kInternal, what + ": the face " + name + " is no face of the coil.");
            std::string& slot = faceNames[static_cast<std::size_t>(index - 1)];
            if (!slot.empty()) throw EngineError(protocol::err::kInternal, what + ": the face " + name + " is already named " + slot + ".");
            slot = name;
        };
        nameFace(sweep.startFace, p.step + ":start");
        nameFace(sweep.endFace, p.step + ":end");
        body.history.entries.push_back({"profile", "generated", {p.step + ":start", p.step + ":end"}});

        // The faces each side of the section swept, named after the side, in the order along the spine when there are several.
        const gp_Vec along(spec.frame.Direction());
        const gp_Pnt axisPoint = spec.frame.Location();
        std::size_t edgeIndex = 0;
        for (TopExp_Explorer e(profile, TopAbs_EDGE); e.More() && edgeIndex < sweep.sides.size(); e.Next(), ++edgeIndex) {
            const std::string base = p.step + ":side:" + sideOf(TopoDS::Edge(e.Current()), shape, start, radial, normal);
            std::vector<std::pair<TopoDS_Shape, gp_Pnt>> pieces;
            for (const TopoDS_Shape& f : sweep.sides[edgeIndex]) pieces.emplace_back(f, detail::centreOf(f));
            // A helix advances along the axis: the further along, the later. A flat spiral has no advance and in practice one piece.
            std::stable_sort(pieces.begin(), pieces.end(), [&](const auto& a, const auto& b) {
                if (!spec.flat) {
                    const double da = gp_Vec(axisPoint, a.second).Dot(along);
                    const double db = gp_Vec(axisPoint, b.second).Dot(along);
                    if (std::abs(da - db) > 1e-9) return da < db;
                }
                return detail::placedBefore(a.second, b.second);
            });
            std::vector<std::string> given;
            for (std::size_t k = 0; k < pieces.size(); ++k) {
                const std::string name = pieces.size() == 1 ? base : base + "#" + std::to_string(k + 1);
                nameFace(pieces[k].first, name);
                given.push_back(name);
            }
            body.history.entries.push_back({base.substr(p.step.size() + 6), "generated", std::move(given)});
        }
        for (std::size_t i = 0; i < faceNames.size(); ++i)
            if (faceNames[i].empty()) throw EngineError(protocol::err::kInternal, what + ": the sweep made a face that no side of the section and no cap reaches.");

        naming::nameTheRest(body.shape, TopAbs_EDGE, TopAbs_FACE, edges, edgeNames, faces, faceNames, p.step + ":edge", body.history);
        naming::nameTheRest(body.shape, TopAbs_VERTEX, TopAbs_EDGE, vertices, vertexNames, edges, edgeNames, p.step + ":vertex", body.history);
        for (const auto& [all, names, list] : {std::tuple{&faces, &faceNames, &body.faces}, std::tuple{&edges, &edgeNames, &body.edges},
                                               std::tuple{&vertices, &vertexNames, &body.vertices}})
            for (int i = 1; i <= all->Extent(); ++i) list->push_back({(*names)[static_cast<std::size_t>(i - 1)], (*all)(i)});
        detail::verifyNames(body, what);

        const kernel::ShapeFacts facts = kernel::inspectShape(body.shape);
        stopHere();
        kernel::Expectation expect;
        expect.volume = expected;
        // The volume of a swept profile is known exactly; the B-spline approximations of the helix and of the swept surfaces leave
        // about 1e-5 of it.
        expect.relativeTolerance = 1e-4;
        protocol::StepCheck check;
        out.problem = detail::checkResult(facts, expect, what, check);
        out.check = check;
        if (!out.problem) out.body = std::move(body);
    } catch (const EngineError&) {
        throw;
    } catch (const naming::NamingLost& e) {
        out.problem = detail::problem(protocol::problem::kKernelFailed, what + ": the coil's faces could not be named (" + e.what() + ").", {p.step});
    } catch (const Standard_Failure&) {
        stopHere();
        out.problem = detail::problem(protocol::problem::kKernelFailed, what + ": the kernel failed (" + detail::describeFailure() + ").", {p.step});
    }
    return out;
}

} // namespace hc::features::coil
