#include "model/geometry.hpp"

#include "core/errors.hpp"
#include "kernel/interrupt.hpp"
#include "model/profile_curves.hpp"
#include "model/shape_tools.hpp"

#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <ElCLib.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_Circle.hxx>
#include <Geom_Ellipse.hxx>
#include <NCollection_Array1.hxx>
#include <Poly_PolygonOnTriangulation.hxx>
#include <Poly_Triangulation.hxx>
#include <Precision.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Ax2.hxx>
#include <gp_Ax3.hxx>
#include <gp_Circ.hxx>
#include <gp_Pln.hxx>
#include <gp_Trsf.hxx>

#include <algorithm>
#include <cmath>
#include <map>
#include <numbers>

namespace hc::model {

using detail::dir;
using detail::pnt;

namespace {

// Relative chord deviation of a sketch region's fill (see triangulateRegion).
constexpr double kProfileRelativeDeflection = 1e-5;
// Most segments the outline of one circle gets when the mesher left none on its edge.
constexpr double kMaxRingSegments = 4096.0;

// A simple closed part of a loop: the indices of its curves in loop order, and its signed area (counter-clockwise > 0).
struct Cycle {
    std::vector<std::size_t> curves;
    double area = 0.0;
};

bool isGeneral(const LoopCurve& c) { return c.general != GeneralCurve::None; }
// A curve alone in its loop: a whole circle, or a closed general curve that nothing cuts.
bool isWhole(const LoopCurve& c) { return c.circle || (isGeneral(c) && c.from.empty()); }

// The general curve of a loop curve on the plane frame, with the same parameter as in the sketch (curves::PlaneCurve):
// the frame only moves and turns, so the poles carried over give exactly the same curve.
occ::handle<Geom_Curve> curveOnFrame(const LoopCurve& c, const Frame& frame) {
    if (c.general == GeneralCurve::Ellipse) {
        const LoopEllipse& e = c.ellipse;
        const Vec3d axis = frame.u * e.axis.x + frame.v * e.axis.y;
        return new Geom_Ellipse(gp_Ax2(pnt(frame.at(e.center.x, e.center.y)), dir(frame.normal), dir(axis)), e.major, e.minor);
    }
    const LoopBSpline& b = c.bspline;
    const int n = static_cast<int>(b.poles.size()), nk = static_cast<int>(b.knots.size());
    NCollection_Array1<gp_Pnt> poles(1, n);
    NCollection_Array1<double> weights(1, n);
    for (int i = 0; i < n; ++i) {
        const PlanePoint& p = b.poles[static_cast<std::size_t>(i)];
        poles.SetValue(i + 1, pnt(frame.at(p.x, p.y)));
        weights.SetValue(i + 1, b.weights[static_cast<std::size_t>(i)]);
    }
    NCollection_Array1<double> knots(1, nk);
    NCollection_Array1<int> mults(1, nk);
    for (int i = 0; i < nk; ++i) {
        knots.SetValue(i + 1, b.knots[static_cast<std::size_t>(i)]);
        mults.SetValue(i + 1, b.mults[static_cast<std::size_t>(i)]);
    }
    return new Geom_BSplineCurve(poles, weights, knots, mults, b.degree, b.periodic);
}

// Parameters where the kernel edges of a general curve begin and end, in the parameter direction: the piece's ends with its
// corners between, or for a closed curve alone in its loop its corners all the way round (the first again, one period on).
std::vector<double> sectionBounds(const LoopCurve& c) {
    std::vector<double> b;
    if (c.from.empty()) {
        b = c.corners;
        b.push_back(c.corners.front() + (c.t1 - c.t0));
        return b;
    }
    b.push_back(c.t0);
    b.insert(b.end(), c.corners.begin(), c.corners.end());
    b.push_back(c.t1);
    return b;
}

// Name of the vertex between section k and k + 1 (1-based; for a closed curve alone in its loop the last joins n and 1).
std::string jointName(const std::string& id, std::size_t k, std::size_t n) {
    return id + "/" + std::to_string(k) + "~" + std::to_string(k % n + 1);
}

// Whether an edge name belongs to the loop curve: the curve id itself or one of its sections "<id>/k".
bool edgeOf(const std::string& name, const std::string& id) {
    if (name == id) return true;
    if (name.size() <= id.size() + 1 || name.compare(0, id.size(), id) != 0 || name[id.size()] != '/') return false;
    return std::all_of(name.begin() + static_cast<std::ptrdiff_t>(id.size() + 1), name.end(), [](char ch) { return ch >= '0' && ch <= '9'; });
}

// A loop that passes a vertex twice (the rest of a face where a circle touches its edge from inside, two holes that touch)
// is cut there into simple loops that share the vertex: the kernel refuses a wire that runs through one vertex twice but
// accepts wires of one face that meet at a common vertex. A loop that passes every vertex once is one cycle, unchanged.
std::vector<Cycle> simpleCycles(const Loop& loop) {
    std::vector<Cycle> cycles;
    std::vector<std::size_t> stack;
    std::map<std::string, std::size_t> leaves;  // vertex -> position in stack of the curve that leaves it
    const auto closeCycle = [&](std::size_t from) {
        Cycle cycle;
        for (std::size_t k = from; k < stack.size(); ++k) {
            const LoopCurve& c = loop.curves[stack[k]];
            cycle.curves.push_back(stack[k]);
            leaves.erase(c.from);
            cycle.area += (c.start.x * c.end.y - c.end.x * c.start.y) / 2.0;
            if (c.arc) cycle.area += (c.clockwise ? -0.5 : 0.5) * c.radius * c.radius * (c.sweep - std::sin(c.sweep));
            if (isGeneral(c)) {
                const double segment = curves::chordArea(curves::PlaneCurve::of(c), c.t0, c.t1);
                cycle.area += c.reversed ? -segment : segment;
            }
        }
        stack.resize(from);
        cycles.push_back(std::move(cycle));
    };
    for (std::size_t i = 0; i < loop.curves.size(); ++i) {
        const LoopCurve& c = loop.curves[i];
        if (c.circle) {
            cycles.push_back({{i}, std::numbers::pi * c.radius * c.radius});
            continue;
        }
        if (isWhole(c)) {
            cycles.push_back({{i}, std::abs(curves::chordArea(curves::PlaneCurve::of(c), c.t0, c.t1))});
            continue;
        }
        if (const auto it = leaves.find(c.from); it != leaves.end()) closeCycle(it->second);
        leaves[c.from] = stack.size();
        stack.push_back(i);
    }
    if (!stack.empty()) closeCycle(0);
    return cycles;
}

} // namespace

ProfileFace buildProfileFace(const RegionInfo& region, const Frame& frame) {
    ProfileFace pf;
    std::map<std::string, TopoDS_Vertex> vertex;
    const auto vertexOf = [&](const std::string& name, PlanePoint at) {
        auto it = vertex.find(name);
        if (it != vertex.end()) return it->second;
        const TopoDS_Vertex v = BRepBuilderAPI_MakeVertex(pnt(frame.at(at.x, at.y))).Vertex();
        vertex[name] = v;
        pf.vertices.emplace_back(name, v);
        return v;
    };
    // A crossing lies on both curves only within the sketch tolerance; the vertex tolerance covers that.
    const auto widenTo = [](const TopoDS_Vertex& v, const gp_Pnt& onCurve) {
        const double gap = onCurve.Distance(BRep_Tool::Pnt(v));
        if (gap > Precision::Confusion()) BRep_Builder().UpdateVertex(v, std::max(BRep_Tool::Tolerance(v), 2.0 * gap));
    };
    // The edges of a general curve, in the order the loop walks them, oriented that way: one edge per smooth section.
    const auto generalEdges = [&](const LoopCurve& c, std::vector<TopoDS_Edge>& walked) {
        const occ::handle<Geom_Curve> curve = curveOnFrame(c, frame);
        const curves::PlaneCurve plane2d = curves::PlaneCurve::of(c);
        if (c.from.empty() && c.corners.empty()) {
            // A closed curve alone in its loop with no corner: one closed edge, its vertex the seam (like a circle).
            const TopoDS_Edge e = BRepBuilderAPI_MakeEdge(curve, c.t0, c.t1).Edge();
            TopoDS_Vertex first, last;
            TopExp::Vertices(e, first, last);
            pf.edges.emplace_back(c.id, e);
            pf.seams.emplace_back(c.id, first);
            walked.push_back(c.reversed ? TopoDS::Edge(e.Reversed()) : e);
            return;
        }
        const std::vector<double> bounds = sectionBounds(c);
        const std::size_t n = bounds.size() - 1;
        std::vector<TopoDS_Vertex> ends(bounds.size());
        for (std::size_t k = 0; k < bounds.size(); ++k) {
            if (c.from.empty()) {
                // Corner k joins section k and k + 1 (corner 0 joins the last section and the first).
                const std::size_t joint = k % n == 0 ? n : k % n;
                ends[k] = vertexOf(jointName(c.id, joint, n), plane2d.value(bounds[k]));
            } else if (k == 0) {
                ends[k] = c.reversed ? vertexOf(c.to, c.end) : vertexOf(c.from, c.start);
            } else if (k == n) {
                ends[k] = c.reversed ? vertexOf(c.from, c.start) : vertexOf(c.to, c.end);
            } else {
                ends[k] = vertexOf(c.id + "/" + std::to_string(k) + "~" + std::to_string(k + 1), plane2d.value(bounds[k]));
            }
            widenTo(ends[k], curve->Value(bounds[k]));
        }
        std::vector<TopoDS_Edge> sections;
        // A B-spline section gets a curve of its own (Geom_BSplineCurve::Segment, never periodic): a trimmed periodic curve
        // over the start of its period is cut wrongly by area integration (BRepGProp lost 1.4 % of a letter "t"), and the
        // side face of the extrusion lies on just that section.
        const auto sectionCurve = [&](double lo, double hi, double& first, double& last) -> occ::handle<Geom_Curve> {
            first = lo;
            last = hi;
            const occ::handle<Geom_BSplineCurve> spline = occ::down_cast<Geom_BSplineCurve>(curve);
            if (spline.IsNull()) return curve;
            const occ::handle<Geom_BSplineCurve> part = occ::down_cast<Geom_BSplineCurve>(spline->Copy());
            part->Segment(lo, hi);
            first = part->FirstParameter();
            last = part->LastParameter();
            return occ::handle<Geom_Curve>(part);
        };
        for (std::size_t k = 0; k < n; ++k) {
            double first = 0.0, last = 0.0;
            const occ::handle<Geom_Curve> part = sectionCurve(bounds[k], bounds[k + 1], first, last);
            const TopoDS_Edge e = BRepBuilderAPI_MakeEdge(part, ends[k], ends[k + 1], first, last).Edge();
            pf.edges.emplace_back(n == 1 && !c.from.empty() ? c.id : c.id + "/" + std::to_string(k + 1), e);
            sections.push_back(e);
        }
        if (c.reversed)
            for (std::size_t k = sections.size(); k-- > 0;) walked.push_back(TopoDS::Edge(sections[k].Reversed()));
        else
            walked.insert(walked.end(), sections.begin(), sections.end());
    };
    // The edges of a loop per curve in loop order, oriented the way the loop walks them.
    const auto edgesOf = [&](const Loop& loop, bool hole) {
        std::vector<std::vector<TopoDS_Edge>> perCurve;
        for (const LoopCurve& c : loop.curves) {
            std::vector<TopoDS_Edge>& walked = perCurve.emplace_back();
            if (isGeneral(c)) {
                generalEdges(c, walked);
            } else if (c.circle) {
                const gp_Circ circ(gp_Ax2(pnt(frame.at(c.center.x, c.center.y)), dir(frame.normal), dir(frame.u)), c.radius);
                const TopoDS_Edge e = BRepBuilderAPI_MakeEdge(circ).Edge();
                TopoDS_Vertex first, last;
                TopExp::Vertices(e, first, last);
                pf.edges.emplace_back(c.id, e);
                pf.seams.emplace_back(c.id, first);
                // Circles run counter-clockwise around the normal; a hole runs the other way.
                walked.push_back(hole ? TopoDS::Edge(e.Reversed()) : e);
            } else if (c.arc) {
                // The edge runs counter-clockwise on its circle (from the start of the arc); a loop walking it clockwise
                // uses it reversed. One vertex at both ends makes the whole circle (a circle cut at one point).
                const PlanePoint& lo = c.clockwise ? c.end : c.start;
                const TopoDS_Vertex from = vertexOf(c.from, c.start);
                const TopoDS_Vertex to = vertexOf(c.to, c.end);
                const TopoDS_Vertex& v1 = c.clockwise ? to : from;
                const TopoDS_Vertex& v2 = c.clockwise ? from : to;
                const gp_Circ circ(gp_Ax2(pnt(frame.at(c.center.x, c.center.y)), dir(frame.normal), dir(frame.u)), c.radius);
                const double p1 = std::atan2(lo.y - c.center.y, lo.x - c.center.x);
                const double p2 = p1 + c.sweep;
                // A crossing lies on both curves only within the sketch tolerance; the vertex tolerance covers that.
                BRep_Builder builder;
                const auto widen = [&](const TopoDS_Vertex& v, double param) {
                    const double gap = ElCLib::Value(param, circ).Distance(BRep_Tool::Pnt(v));
                    if (gap > Precision::Confusion()) builder.UpdateVertex(v, std::max(BRep_Tool::Tolerance(v), 2.0 * gap));
                };
                widen(v1, p1);
                widen(v2, p2);
                const occ::handle<Geom_Curve> curve = new Geom_Circle(circ);
                const TopoDS_Edge e = BRepBuilderAPI_MakeEdge(curve, v1, v2, p1, p2).Edge();
                pf.edges.emplace_back(c.id, e);
                walked.push_back(c.clockwise ? TopoDS::Edge(e.Reversed()) : e);
            } else {
                // Two statements: the order of function arguments is unspecified, and the vertex order decides the
                // order of the names in the result (MSVC and clang differ).
                const TopoDS_Vertex from = vertexOf(c.from, c.start);
                const TopoDS_Vertex to = vertexOf(c.to, c.end);
                const TopoDS_Edge e = BRepBuilderAPI_MakeEdge(from, to).Edge();
                pf.edges.emplace_back(c.id, e);
                walked.push_back(e);
            }
        }
        return perCurve;
    };
    const auto wireOf = [](const std::vector<std::vector<TopoDS_Edge>>& walked, const Cycle& cycle) {
        BRepBuilderAPI_MakeWire mw;
        for (const std::size_t i : cycle.curves)
            for (const TopoDS_Edge& e : walked[i]) mw.Add(e);
        if (!mw.IsDone()) throw EngineError(protocol::err::kInternal, "The kernel could not join the curves of a region into a closed wire.");
        return mw.Wire();
    };
    const gp_Pln plane(gp_Ax3(pnt(frame.origin), dir(frame.normal), dir(frame.u)));
    const std::vector<std::vector<TopoDS_Edge>> outerEdges = edgesOf(region.outer, false);
    const std::vector<Cycle> outerCycles = simpleCycles(region.outer);
    // The outer wire: the one simple loop that runs counter-clockwise; the others of a pinched outer loop run clockwise
    // and are holes that touch it.
    std::size_t outerIndex = 0;
    for (std::size_t i = 1; i < outerCycles.size(); ++i)
        if (outerCycles[i].area > outerCycles[outerIndex].area) outerIndex = i;
    BRepBuilderAPI_MakeFace mf(plane, wireOf(outerEdges, outerCycles[outerIndex]), true);
    for (std::size_t i = 0; i < outerCycles.size(); ++i)
        if (i != outerIndex) mf.Add(wireOf(outerEdges, outerCycles[i]));
    for (const Loop& h : region.holes) {
        const std::vector<std::vector<TopoDS_Edge>> holeEdges = edgesOf(h, true);
        for (const Cycle& cycle : simpleCycles(h)) mf.Add(wireOf(holeEdges, cycle));
    }
    if (!mf.IsDone()) throw EngineError(protocol::err::kInternal, "The kernel could not build the planar face of region " + region.key + ".");
    pf.face = mf.Face();
    return pf;
}

namespace {

// Width or height of the region's outer loop, whichever is larger (mm); holes lie inside it.
double regionSize(const RegionInfo& region) {
    double x0 = 0.0, y0 = 0.0, x1 = 0.0, y1 = 0.0;
    bool any = false;
    const auto add = [&](double x, double y) {
        x0 = any ? std::min(x0, x) : x;
        y0 = any ? std::min(y0, y) : y;
        x1 = any ? std::max(x1, x) : x;
        y1 = any ? std::max(y1, y) : y;
        any = true;
    };
    for (const LoopCurve& c : region.outer.curves) {
        if (c.circle) {
            add(c.center.x - c.radius, c.center.y - c.radius);
            add(c.center.x + c.radius, c.center.y + c.radius);
            continue;
        }
        if (isGeneral(c)) {
            // The box of the whole curve (B-splines: of their poles); only sets how fine the fill is cut.
            double bx0 = 0.0, by0 = 0.0, bx1 = 0.0, by1 = 0.0;
            curves::PlaneCurve::of(c).box(bx0, by0, bx1, by1);
            add(bx0, by0);
            add(bx1, by1);
            continue;
        }
        add(c.start.x, c.start.y);
        if (!c.arc) continue;
        // The points of the arc furthest left, right, down and up, where it reaches them.
        const PlanePoint& lo = c.clockwise ? c.end : c.start;
        const double a0 = std::atan2(lo.y - c.center.y, lo.x - c.center.x);
        for (int k = 0; k < 4; ++k) {
            const double extreme = k * std::numbers::pi / 2.0;
            double rel = std::fmod(extreme - a0, 2.0 * std::numbers::pi);
            if (rel < 0.0) rel += 2.0 * std::numbers::pi;
            if (rel <= c.sweep) add(c.center.x + c.radius * std::cos(extreme), c.center.y + c.radius * std::sin(extreme));
        }
    }
    return any ? std::max(x1 - x0, y1 - y0) : 0.0;
}

} // namespace

RegionTriangles triangulateRegion(const RegionInfo& region, const CancelCheck& cancelled) {
    // On the xy frame the model coordinates are the sketch coordinates.
    const Frame flat{{0, 0, 0}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
    kernel::Interrupt interrupt(cancelled);
    const ProfileFace pf = buildProfileFace(region, flat);
    interrupt.throwIfStopped("Triangulating region " + region.key);
    // The fill only marks the region on screen, so its chord deviation grows with the region: at least the body's Normal
    // deflection, at most 1/100000 of the region's size. Up to 5 m nothing changes; a 500 m circle took 1.4 s to mesh with
    // the fixed 0.05 mm and is visually the same with 1/100000 of its size (less than a pixel while the whole region is in view).
    const MeshQuality bodyQuality = meshQuality(DisplayAccuracy::Normal);
    const MeshQuality sketchQuality{std::max(bodyQuality.deflection, regionSize(region) * kProfileRelativeDeflection), bodyQuality.angleDeg};
    // The face is built for this call only, so a mesh stopped half-way leaves nothing behind. The parameters are those of the
    // five-argument constructor.
    BRepMesh_IncrementalMesh mesher;
    mesher.SetShape(pf.face);
    mesher.ChangeParameters().Deflection = sketchQuality.deflection;
    mesher.ChangeParameters().Angle = sketchQuality.angleDeg * std::numbers::pi / 180.0;
    mesher.ChangeParameters().Relative = false;
    mesher.ChangeParameters().InParallel = false;
    mesher.Perform(interrupt.range());
    interrupt.throwIfStopped("Triangulating region " + region.key);
    RegionTriangles out;
    TopLoc_Location loc;
    const occ::handle<Poly_Triangulation>& tri = BRep_Tool::Triangulation(pf.face, loc);
    const gp_Trsf tr = loc.Transformation();
    if (!tri.IsNull()) {
        for (int k = 1; k <= tri->NbNodes(); ++k) {
            gp_Pnt p = tri->Node(k);
            if (!loc.IsIdentity()) p.Transform(tr);
            out.uv.push_back(static_cast<float>(p.X()));
            out.uv.push_back(static_cast<float>(p.Y()));
        }
        for (int t = 1; t <= tri->NbTriangles(); ++t) {
            int a = 0, b = 0, c = 0;
            tri->Triangle(t).Get(a, b, c);
            const auto ua = static_cast<std::size_t>(a - 1), ub = static_cast<std::size_t>(b - 1), uc = static_cast<std::size_t>(c - 1);
            const double area = (out.uv[2 * ub] - out.uv[2 * ua]) * (out.uv[2 * uc + 1] - out.uv[2 * ua + 1]) -
                                (out.uv[2 * uc] - out.uv[2 * ua]) * (out.uv[2 * ub + 1] - out.uv[2 * ua + 1]);
            // Counter-clockwise seen from the normal, whatever orientation the face has.
            out.indices.push_back(static_cast<std::uint32_t>(ua));
            out.indices.push_back(static_cast<std::uint32_t>(area >= 0 ? ub : uc));
            out.indices.push_back(static_cast<std::uint32_t>(area >= 0 ? uc : ub));
        }

    }

    // Outlines of the loops. Lines contribute their start point; a circle or arc contributes the corner points the mesher
    // gave its edge (an arc without its last one, which starts the next curve), so the outline and the fill meet exactly.
    // Segments of a circle or arc whose edge has no polygon from the mesher: the same chord deviation and angle as the fill.
    const auto ringSegments = [&](double radius, double sweep, double least) {
        const double step = std::min(2.0 * std::acos(std::max(0.0, 1.0 - sketchQuality.deflection / radius)), sketchQuality.angleDeg * std::numbers::pi / 180.0);
        // Clamped as a double before the cast: a step of 0 (a huge radius) gives an infinite count, and casting an
        // infinite or NaN value to int is undefined behaviour.
        const double wanted = std::ceil(sweep / step);
        return std::isfinite(wanted) ? static_cast<int>(std::clamp(wanted, least, kMaxRingSegments)) : static_cast<int>(kMaxRingSegments);
    };
    // The points of an arc in the direction the loop walks it, without its last point.
    const auto pushArc = [&](const LoopCurve& c, std::vector<float>& pts) {
        std::vector<float> nodes;  // counter-clockwise on the circle, both ends included
        for (const auto& [id, edge] : pf.edges) {
            if (id != c.id) continue;
            if (tri.IsNull()) break;
            const occ::handle<Poly_PolygonOnTriangulation>& poly = BRep_Tool::PolygonOnTriangulation(edge, tri, loc);
            if (poly.IsNull()) break;
            const auto& list = poly->Nodes();
            for (int j = list.Lower(); j <= list.Upper(); ++j) {
                gp_Pnt pt = tri->Node(list(j));
                if (!loc.IsIdentity()) pt.Transform(tr);
                nodes.push_back(static_cast<float>(pt.X()));
                nodes.push_back(static_cast<float>(pt.Y()));
            }
            break;
        }
        if (nodes.size() < 4) {
            const PlanePoint& lo = c.clockwise ? c.end : c.start;
            const double a0 = std::atan2(lo.y - c.center.y, lo.x - c.center.x);
            const int n = ringSegments(c.radius, c.sweep, 1.0);
            nodes.clear();
            for (int j = 0; j <= n; ++j) {
                const double a = a0 + c.sweep * j / n;
                nodes.push_back(static_cast<float>(c.center.x + c.radius * std::cos(a)));
                nodes.push_back(static_cast<float>(c.center.y + c.radius * std::sin(a)));
            }
        }
        const std::size_t count = nodes.size() / 2;
        for (std::size_t j = 0; j + 1 < count; ++j) {
            const std::size_t k = c.clockwise ? count - 1 - j : j;
            pts.push_back(nodes[2 * k]);
            pts.push_back(nodes[2 * k + 1]);
        }
    };
    // The points of a general curve in the direction the loop walks it, without its last point (a closed curve alone in its
    // loop: without the repeated first one): the nodes the mesher gave its edges, one after the other in the parameter
    // direction. Without them the curve is cut by GCPnts_TangentialDeflection, the tool the mesher uses for edges, with the
    // values it uses: half the chord deviation and half the angle (BRepMesh_CurveTessellator::init of OCCT 8.0.2).
    const auto pushGeneral = [&](const LoopCurve& c, std::vector<float>& pts) {
        std::vector<float> nodes;  // in the parameter direction, both ends included
        bool complete = !tri.IsNull();
        for (const auto& [id, edge] : pf.edges) {
            if (!complete) break;
            if (!edgeOf(id, c.id)) continue;
            const occ::handle<Poly_PolygonOnTriangulation>& poly = BRep_Tool::PolygonOnTriangulation(edge, tri, loc);
            if (poly.IsNull() || poly->NbNodes() < 2) {
                complete = false;
                break;
            }
            const auto& list = poly->Nodes();
            // Each section starts where the one before ends; that node is taken once.
            for (int j = nodes.empty() ? list.Lower() : list.Lower() + 1; j <= list.Upper(); ++j) {
                gp_Pnt pt = tri->Node(list(j));
                if (!loc.IsIdentity()) pt.Transform(tr);
                nodes.push_back(static_cast<float>(pt.X()));
                nodes.push_back(static_cast<float>(pt.Y()));
            }
        }
        if (!complete || nodes.size() < 4) {
            nodes.clear();
            const curves::PlaneCurve g = curves::PlaneCurve::of(c);
            for (const PlanePoint& p : curves::polyline(g, c.t0, c.t1, 0.5 * sketchQuality.deflection, 0.5 * sketchQuality.angleDeg * std::numbers::pi / 180.0)) {
                nodes.push_back(static_cast<float>(p.x));
                nodes.push_back(static_cast<float>(p.y));
            }
        }
        const std::size_t count = nodes.size() / 2;
        for (std::size_t j = 0; j + 1 < count; ++j) {
            const std::size_t k = c.reversed ? count - 1 - j : j;
            pts.push_back(nodes[2 * k]);
            pts.push_back(nodes[2 * k + 1]);
        }
    };
    const auto outline = [&](const Loop& loop, bool hole) {
        std::vector<float> pts;
        const auto push = [&pts](double u, double v) {
            pts.push_back(static_cast<float>(u));
            pts.push_back(static_cast<float>(v));
        };
        for (const LoopCurve& c : loop.curves) {
            if (isGeneral(c)) {
                pushGeneral(c, pts);
                continue;
            }
            if (!c.circle && !c.arc) {
                push(c.start.x, c.start.y);
                continue;
            }
            if (c.arc) {
                pushArc(c, pts);
                continue;
            }
            std::vector<float> ring;
            for (const auto& [id, edge] : pf.edges) {
                if (id != c.id) continue;
                if (tri.IsNull()) break;
                const occ::handle<Poly_PolygonOnTriangulation>& poly = BRep_Tool::PolygonOnTriangulation(edge, tri, loc);
                if (poly.IsNull()) break;
                const auto& nodes = poly->Nodes();
                for (int j = nodes.Lower(); j <= nodes.Upper(); ++j) {
                    gp_Pnt pt = tri->Node(nodes(j));
                    if (!loc.IsIdentity()) pt.Transform(tr);
                    ring.push_back(static_cast<float>(pt.X()));
                    ring.push_back(static_cast<float>(pt.Y()));
                }
                // A closed edge repeats its first node at the end.
                if (ring.size() >= 4 && ring[0] == ring[ring.size() - 2] && ring[1] == ring[ring.size() - 1]) ring.resize(ring.size() - 2);
                break;
            }
            if (ring.size() < 6) {
                // The mesher left no polygon on this edge: cut the circle with the same chord deviation and angle.
                const int n = ringSegments(c.radius, 2.0 * std::numbers::pi, 8.0);
                ring.clear();
                for (int j = 0; j < n; ++j) {
                    const double a = 2.0 * std::numbers::pi * j / n;
                    ring.push_back(static_cast<float>(c.center.x + c.radius * std::cos(a)));
                    ring.push_back(static_cast<float>(c.center.y + c.radius * std::sin(a)));
                }
            }
            // The nodes run counter-clockwise (along the circle); a hole runs clockwise.
            if (hole)
                for (std::size_t j = ring.size() / 2; j-- > 0;) push(ring[2 * j], ring[2 * j + 1]);
            else
                pts.insert(pts.end(), ring.begin(), ring.end());
        }
        return pts;
    };
    out.loops.push_back(outline(region.outer, false));
    for (const Loop& h : region.holes) out.loops.push_back(outline(h, true));
    return out;
}

} // namespace hc::model
