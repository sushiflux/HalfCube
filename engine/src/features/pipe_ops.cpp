#include "features/pipe_ops.hpp"

#include "features/body_operation.hpp"
#include "features/combine_ops.hpp"
#include "features/feature.hpp"
#include "features/path_frame.hpp"
#include "kernel/curve_length.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAlgoAPI_Check.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepBuilderAPI_TransitionMode.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepGProp.hxx>
#include <BRepOffsetAPI_MakePipeShell.hxx>
#include <BRepTools_WireExplorer.hxx>
#include <BRep_Tool.hxx>
#include <GProp_GProps.hxx>
#include <Precision.hxx>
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
#include <tuple>

namespace hc::features::pipe {

using model::BodyShape;
using model::detail::AncestorMap;
using model::detail::ShapeMap;

namespace {

constexpr double kSqrt3 = 1.7320508075688772;
// Two path elements meet smoothly when their tangents differ by less than this (radians); a bigger turn is a corner.
constexpr double kSmoothTurn = 1e-5;
// The volume of a pipe is area * length exactly; what the kernel's surfaces and the length integration leave is far below this.
constexpr double kVolumeTolerance = 1e-4;

// ------------------------------------------------------------------------------------------------ the path as pieces

// A point of the path without a direction (a spline whose first two poles coincide has no tangent at its start): a path the pipe
// cannot follow. buildPipe reports it as the step's problem naming the element, never as an internal error of the rebuild.
struct NoTangent {
    int element = -1;  // index into Params::elements, -1 when unknown
};

// The kernel's path wire does not match the chain element by element (its explorer skipped or merged an edge, as it does with an
// edge of almost no length): reported as kernel_failed for the step.
struct WireMismatch {
    std::string message;
};

// One edge of the path wire in the order the kernel sweeps along it, with the place of its element in the chain.
struct Piece {
    BRepAdaptor_Curve curve;
    TopoDS_Edge edge;
    bool reversed = false;
    double t0 = 0.0, t1 = 0.0;  // parameter range, t0 < t1
    int element = -1;           // index into Params::elements
    double length = 0.0;
};

// The path at one point, in the direction of the path.
struct Spot {
    gp_Pnt p;
    gp_Vec t;     // unit tangent
    gp_Vec bend;  // d(tangent)/d(arc length): its length is the curvature
};

class Route {
public:
    std::vector<Piece> pieces;
    double length = 0.0;
    bool closed = false;
    TopoDS_Wire wire;  // as handed to the kernel (turned when the explorer ran against the chain)

    Route(const Params& p, const std::string& what) : closed(p.closed), wire(p.path) {
        if (p.elements.empty()) throw EngineError(protocol::err::kInternal, what + ": the pipe has no path element.");
        gather(p, what, p.path);
        if (!closed && !pieces.empty()) {
            // The sweep goes along the wire in the explorer's order: it must start at the start of the chain.
            const gp_Pnt start = BRep_Tool::Pnt(TopExp::FirstVertex(p.elements.front().edge, true));
            const gp_Pnt first = at(pieces.front(), 0.0).p;
            const gp_Pnt last = at(pieces.back(), 1.0).p;
            if (first.Distance(start) > last.Distance(start)) {
                wire = TopoDS::Wire(p.path.Reversed());
                pieces.clear();
                gather(p, what, wire);
            }
        }
        for (Piece& pc : pieces) {
            pc.length = kernel::curveLength(pc.curve, pc.t0, pc.t1);
            length += pc.length;
        }
    }

    Spot at(const Piece& pc, double u) const {
        const double t = pc.reversed ? pc.t1 - (pc.t1 - pc.t0) * u : pc.t0 + (pc.t1 - pc.t0) * u;
        gp_Pnt point;
        gp_Vec d1, d2;
        pc.curve.D2(t, point, d1, d2);
        Spot s;
        s.p = point;
        const double speed = d1.Magnitude();
        if (speed < Precision::Confusion()) throw NoTangent{pc.element};
        gp_Vec tangent = d1 / speed;
        if (pc.reversed) tangent.Reverse();
        s.t = tangent;
        s.bend = (d2 - tangent * d2.Dot(tangent)) / (speed * speed);
        return s;
    }

    // The angle between the tangent where piece i ends and the one where piece i+1 (mod n) starts.
    double turnAfter(std::size_t i) const {
        const std::size_t n = pieces.size();
        if (i + 1 >= n && !closed) return 0.0;
        return at(pieces[i], 1.0).t.Angle(at(pieces[(i + 1) % n], 0.0).t);
    }

    // The smallest radius of curvature of each piece (infinity for a straight one).
    std::vector<double> minRadii() const {
        std::vector<double> out;
        for (const Piece& pc : pieces) {
            double kappa = 0.0;
            for (int j = 0; j <= 32; ++j) kappa = std::max(kappa, at(pc, j / 32.0).bend.Magnitude());
            out.push_back(kappa > 1e-12 ? 1.0 / kappa : std::numeric_limits<double>::infinity());
        }
        return out;
    }

private:
    void gather(const Params& p, const std::string& what, const TopoDS_Wire& from) {
        // Each element of the chain by the middle of its edge: the wire may hold copies of the edges.
        std::vector<gp_Pnt> middles;
        for (const SweepPathElement& e : p.elements) {
            const BRepAdaptor_Curve c(e.edge);
            middles.push_back(c.Value((c.FirstParameter() + c.LastParameter()) / 2.0));
        }
        std::set<int> taken;
        for (BRepTools_WireExplorer ex(from); ex.More(); ex.Next()) {
            Piece pc{BRepAdaptor_Curve(ex.Current()), ex.Current(), ex.Orientation() == TopAbs_REVERSED, 0.0, 0.0, -1, 0.0};
            pc.t0 = pc.curve.FirstParameter();
            pc.t1 = pc.curve.LastParameter();
            const gp_Pnt middle = pc.curve.Value((pc.t0 + pc.t1) / 2.0);
            double best = std::numeric_limits<double>::infinity();
            for (std::size_t i = 0; i < middles.size(); ++i) {
                const double d = middle.Distance(middles[i]);
                if (!taken.count(static_cast<int>(i)) && d < best) {
                    best = d;
                    pc.element = static_cast<int>(i);
                }
            }
            if (pc.element < 0 || best > 1e-5) throw WireMismatch{what + ": an edge of the kernel's path wire matches no element of the chain."};
            taken.insert(pc.element);
            pieces.push_back(std::move(pc));
        }
        if (pieces.size() != p.elements.size())
            throw WireMismatch{what + ": the kernel's path wire has " + std::to_string(pieces.size()) + " edges for " + std::to_string(p.elements.size()) + " elements."};
    }
};

// ------------------------------------------------------------------------------------------------ the cross-section

// One cross-section as a wire with the parts the names are given to.
struct Cross {
    TopoDS_Wire wire;
    std::vector<std::pair<std::string, TopoDS_Edge>> sides;
    std::vector<std::pair<std::string, TopoDS_Vertex>> corners;  // a polygon's corners: p1.. / r1..
    std::vector<std::pair<std::string, TopoDS_Vertex>> seams;    // a circle's seam: o1 / i1
};

// The section of the given size centred on `at`, in the plane perpendicular to `tangent`, its first direction `up`. prefix: "o" or "i".
Cross crossSection(Section section, double size, const gp_Pnt& at, const gp_Dir& tangent, const gp_Dir& up, const std::string& prefix) {
    Cross out;
    const gp_Dir across(gp_Vec(tangent).Crossed(gp_Vec(up)));
    BRepBuilderAPI_MakeWire wire;
    if (section == Section::Circular) {
        wire.Add(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(at, tangent, up), size / 2.0)).Edge());
    } else {
        const int n = section == Section::Square ? 4 : 3;
        const double radius = reachOf(section, size);
        // A square stands on its sides (corners at 45 degrees), a triangle has a corner on the first direction.
        const double first = section == Section::Square ? std::numbers::pi / 4.0 : 0.0;
        std::vector<gp_Pnt> corners;
        for (int k = 0; k < n; ++k) {
            const double a = first + 2.0 * std::numbers::pi * k / n;
            corners.push_back(at.Translated(gp_Vec(up) * (radius * std::cos(a)) + gp_Vec(across) * (radius * std::sin(a))));
        }
        for (int k = 0; k < n; ++k) wire.Add(BRepBuilderAPI_MakeEdge(corners[static_cast<std::size_t>(k)], corners[static_cast<std::size_t>((k + 1) % n)]).Edge());
    }
    out.wire = wire.Wire();
    int k = 0;
    for (BRepTools_WireExplorer ex(out.wire); ex.More(); ex.Next()) {
        ++k;
        out.sides.push_back({prefix + std::to_string(k), ex.Current()});
        const TopoDS_Vertex v = TopExp::FirstVertex(ex.Current(), true);
        if (section == Section::Circular) out.seams.push_back({prefix + std::to_string(k), v});
        else out.corners.push_back({(prefix == "o" ? "p" : "r") + std::to_string(k), v});
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ names

// The names of one swept loop as the sweep reports them, in the order they are given.
struct Book {
    BodyShape body;
    ShapeMap faces, edges, vertices;
    std::set<int> namedFaces, namedEdges, namedVertices;

    explicit Book(const TopoDS_Shape& shape) {
        body.shape = shape;
        TopExp::MapShapes(shape, TopAbs_FACE, faces);
        TopExp::MapShapes(shape, TopAbs_EDGE, edges);
        TopExp::MapShapes(shape, TopAbs_VERTEX, vertices);
    }

    static void give(const ShapeMap& all, std::set<int>& named, std::vector<model::Named>& list, const std::string& name, const TopoDS_Shape& part) {
        if (part.IsNull()) return;
        const int at = all.FindIndex(part);
        if (at <= 0 || !named.insert(at).second) return;
        list.push_back({name, all(at)});
    }
    void face(const std::string& name, const TopoDS_Shape& part) { give(faces, namedFaces, body.faces, name, part); }
    void edge(const std::string& name, const TopoDS_Shape& part) { give(edges, namedEdges, body.edges, name, part); }
    void vertex(const std::string& name, const TopoDS_Shape& part) { give(vertices, namedVertices, body.vertices, name, part); }
};

// The names of everything the sweep did not report (the rings where path elements meet, the corners on them): after the neighbours.
void nameTheRemaining(BodyShape& body, const std::string& step) {
    ShapeMap faces, edges, vertices;
    std::vector<std::string> faceNames = model::detail::namesByIndex(body.shape, body.faces, TopAbs_FACE, faces);
    std::vector<std::string> edgeNames = model::detail::namesByIndex(body.shape, body.edges, TopAbs_EDGE, edges);
    std::vector<std::string> vertexNames = model::detail::namesByIndex(body.shape, body.vertices, TopAbs_VERTEX, vertices);
    const std::vector<std::string> hadFace = faceNames, hadEdge = edgeNames, hadVertex = vertexNames;
    const ShapeMap none;
    model::OpHistory scratch;
    naming::nameTheRest(body.shape, TopAbs_FACE, TopAbs_SHAPE, faces, faceNames, none, {}, step + ":face", scratch);
    naming::nameTheRest(body.shape, TopAbs_EDGE, TopAbs_FACE, edges, edgeNames, faces, faceNames, step + ":edge", scratch);
    naming::nameTheRest(body.shape, TopAbs_VERTEX, TopAbs_EDGE, vertices, vertexNames, edges, edgeNames, step + ":vertex", scratch);
    for (const auto& [all, names, had, list] : {std::tuple{&faces, &faceNames, &hadFace, &body.faces}, std::tuple{&edges, &edgeNames, &hadEdge, &body.edges},
                                                std::tuple{&vertices, &vertexNames, &hadVertex, &body.vertices}})
        for (std::size_t i = 0; i < names->size(); ++i)
            if ((*had)[i].empty() && !(*names)[i].empty()) {
                list->push_back({(*names)[i], (*all)(static_cast<int>(i) + 1)});
                body.history.entries.push_back({"", "generated", {(*names)[i]}});
            }
}

// The single edge two faces share; nothing when they share none or several.
std::optional<TopoDS_Shape> sharedEdge(const TopoDS_Shape& a, const TopoDS_Shape& b, const AncestorMap& around) {
    std::optional<TopoDS_Shape> found;
    ShapeMap seen;
    for (TopExp_Explorer ex(a, TopAbs_EDGE); ex.More(); ex.Next()) {
        if (seen.Contains(ex.Current())) continue;
        seen.Add(ex.Current());
        const int at = around.FindIndex(ex.Current());
        if (at <= 0) continue;
        for (const TopoDS_Shape& face : around(at))
            if (face.IsSame(b)) {
                if (found) return std::nullopt;
                found = ex.Current();
            }
    }
    return found;
}

// The single vertex two shapes share; nothing when they share none or several.
std::optional<TopoDS_Shape> sharedVertex(const TopoDS_Shape& a, const TopoDS_Shape& b) {
    ShapeMap inA;
    TopExp::MapShapes(a, TopAbs_VERTEX, inA);
    std::optional<TopoDS_Shape> found;
    ShapeMap seen;
    for (TopExp_Explorer ex(b, TopAbs_VERTEX); ex.More(); ex.Next()) {
        if (seen.Contains(ex.Current())) continue;
        seen.Add(ex.Current());
        if (!inA.Contains(ex.Current())) continue;
        if (found) return std::nullopt;
        found = ex.Current();
    }
    return found;
}

// The kernel's answer did not have the shape the names need (a problem of the step, not a bug of the engine).
struct NamingFailed : std::runtime_error {
    using std::runtime_error::runtime_error;
};

// Sweeps one section along the path: ONE MakePipeShell over the whole wire, then the solid and its names. capTag is appended to the
// names of the cap faces only (the caps of an inner section vanish with the cut; the rings and corners keep their own side names).
BodyShape sweepSection(const Cross& cross, const Route& route, const Params& p, PathFrame frame, const std::string& what, const std::string& capTag, kernel::Interrupt& interrupt) {
    const std::string& f = p.step;
    const auto stopHere = [&] { interrupt.throwIfStopped(what); };

    BRepOffsetAPI_MakePipeShell shell(route.wire);
    setPathFrame(shell, route.wire, frame);
    // Corners of the chain are mitred; the default mode folds the profile over itself on the inside of a corner.
    shell.SetTransitionMode(BRepBuilderAPI_RightCorner);
    shell.Add(cross.wire, false, false);
    shell.Build();
    stopHere();
    if (!shell.IsDone()) throw NamingFailed(what + ": the kernel did not build the pipe (status " + std::to_string(static_cast<int>(shell.GetStatus())) + ").");
    const bool solid = shell.MakeSolid();
    stopHere();
    if (!solid) throw NamingFailed(what + ": the kernel could not close the pipe into a solid.");

    TopoDS_Shape shape = shell.Shape();
    GProp_GProps volume;
    BRepGProp::VolumeProperties(shape, volume);
    // A section that faces against the path sweeps an inside-out solid; the parts are the same, only their orientation turns.
    if (volume.Mass() < 0.0) shape.Reverse();
    stopHere();

    Book book(shape);
    BodyShape& body = book.body;
    body.history.step = f;
    const bool capped = !p.closed;
    const TopoDS_Shape startCap = capped ? shell.FirstShape() : TopoDS_Shape();
    const TopoDS_Shape endCap = capped ? shell.LastShape() : TopoDS_Shape();
    if (capped) {
        book.face(f + ":start" + capTag, startCap);
        book.face(f + ":end" + capTag, endCap);
        body.history.entries.push_back({"section", "generated", {f + ":start" + capTag, f + ":end" + capTag}});
    }
    AncestorMap around;
    TopExp::MapShapesAndAncestors(shape, TopAbs_EDGE, TopAbs_FACE, around);

    ShapeMap loopEdges, loopVertices;
    TopExp::MapShapes(cross.wire, TopAbs_EDGE, loopEdges);
    TopExp::MapShapes(cross.wire, TopAbs_VERTEX, loopVertices);
    const std::size_t elements = route.pieces.size();
    const auto token = [&](std::size_t piece) { return pathElementToken(p.elements[static_cast<std::size_t>(route.pieces[piece].element)].name); };

    for (const auto& [id, edge] : cross.sides) {
        const int at = loopEdges.FindIndex(edge);
        if (at <= 0) continue;
        const NCollection_List<TopoDS_Shape>& made = shell.Generated(loopEdges(at));
        if (made.Extent() != static_cast<int>(elements))
            throw NamingFailed(what + ": the kernel made " + std::to_string(made.Extent()) + " faces from the side " + id + " for a path of " + std::to_string(elements) + " elements.");
        std::vector<std::string> named;
        std::vector<TopoDS_Shape> sides;
        std::size_t k = 0;
        for (const TopoDS_Shape& side : made) {
            const std::string name = f + ":side:" + id + ":" + token(k++);
            book.face(name, side);
            named.push_back(name);
            sides.push_back(side);
        }
        if (capped) {
            if (const auto e = sharedEdge(startCap, sides.front(), around)) {
                book.edge(f + ":start:" + id, *e);
                named.push_back(f + ":start:" + id);
            }
            if (const auto e = sharedEdge(endCap, sides.back(), around)) {
                book.edge(f + ":end:" + id, *e);
                named.push_back(f + ":end:" + id);
            }
        }
        body.history.entries.push_back({id, "generated", std::move(named)});
    }

    const auto point = [&](const std::string& role, const std::string& id, const TopoDS_Vertex& v) {
        const int at = loopVertices.FindIndex(v);
        if (at <= 0) return;
        const NCollection_List<TopoDS_Shape>& made = shell.Generated(loopVertices(at));
        if (made.Extent() != static_cast<int>(elements))
            throw NamingFailed(what + ": the kernel made " + std::to_string(made.Extent()) + " edges from the corner " + id + " for a path of " + std::to_string(elements) + " elements.");
        const std::string tail = role.empty() ? id : role + ":" + id;
        std::vector<std::string> named;
        std::vector<TopoDS_Shape> lateral;
        std::size_t k = 0;
        for (const TopoDS_Shape& e : made) {
            const std::string name = f + ":lateral:" + tail + ":" + token(k++);
            book.edge(name, e);
            named.push_back(name);
            lateral.push_back(e);
        }
        if (capped) {
            if (const auto s = sharedVertex(lateral.front(), startCap)) {
                book.vertex(f + ":start:" + tail, *s);
                named.push_back(f + ":start:" + tail);
            }
            if (const auto s = sharedVertex(lateral.back(), endCap)) {
                book.vertex(f + ":end:" + tail, *s);
                named.push_back(f + ":end:" + tail);
            }
        }
        body.history.entries.push_back({id, "generated", std::move(named)});
    };
    for (const auto& [id, v] : cross.corners) point("", id, v);
    for (const auto& [id, v] : cross.seams) point("seam", id, v);

    nameTheRemaining(body, f);
    model::detail::verifyNames(body, what);
    return std::move(body);
}

// Why a pipe that came out invalid or short of its volume is a self-intersection: the path elements that bend tighter than the section
// reaches, the elements that meet at a corner (unless corners is false), and the elements that cross each other. Empty when none.
std::vector<std::string> selfIntersectionSuspects(const Route& route, const Params& p, double reach, bool corners = true) {
    std::set<int> found;
    const std::vector<double> radii = route.minRadii();
    for (std::size_t i = 0; i < radii.size(); ++i)
        if (radii[i] < reach) found.insert(route.pieces[i].element);
    for (std::size_t i = 0; corners && i < route.pieces.size(); ++i)
        if (route.turnAfter(i) > kSmoothTurn) {
            found.insert(route.pieces[i].element);
            found.insert(route.pieces[(i + 1) % route.pieces.size()].element);
        }
    // Crossing: two elements that are not neighbours and come closer than the kernel's tolerance.
    const std::size_t n = route.pieces.size();
    for (std::size_t i = 0; i < n; ++i)
        for (std::size_t j = i + 2; j < n; ++j) {
            if (route.closed && i == 0 && j == n - 1) continue;
            BRepExtrema_DistShapeShape distance(route.pieces[i].edge, route.pieces[j].edge);
            if (distance.IsDone() && distance.Value() < Precision::Confusion()) {
                found.insert(route.pieces[i].element);
                found.insert(route.pieces[j].element);
            }
        }
    std::vector<std::string> out;
    for (const int e : found) out.push_back(p.elements[static_cast<std::size_t>(e)].name);
    return out;
}

} // namespace

std::optional<Section> sectionOf(const std::string& word) {
    if (word == "circular") return Section::Circular;
    if (word == "square") return Section::Square;
    if (word == "triangular") return Section::Triangular;
    return std::nullopt;
}

double areaOf(Section section, double size) {
    switch (section) {
    case Section::Circular: return std::numbers::pi * size * size / 4.0;
    case Section::Square: return size * size;
    case Section::Triangular: return kSqrt3 / 4.0 * size * size;
    }
    return 0.0;
}

double reachOf(Section section, double size) {
    switch (section) {
    case Section::Circular: return size / 2.0;
    case Section::Square: return size / std::sqrt(2.0);
    case Section::Triangular: return size / kSqrt3;
    }
    return 0.0;
}

double innerSize(Section section, double size, double wall) { return section == Section::Triangular ? size - 2.0 * kSqrt3 * wall : size - 2.0 * wall; }

double wallLimit(Section section, double size) { return section == Section::Triangular ? size / (2.0 * kSqrt3) : size / 2.0; }

namespace {

// One attempt at the pipe with the given frame. frameFailed: the pipe failed in a way the frame can be the reason for, so another
// frame is worth an attempt: the kernel gave up, or its result is broken although the path neither bends too tightly nor crosses itself.
Outcome buildWith(PathFrame frame, const Params& p, const std::string& what, bool& frameFailed) {
    Outcome out;
    frameFailed = false;
    const std::string& f = p.step;
    kernel::Interrupt interrupt(p.cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped(what); };
    if (!(p.size > 0.0) || !std::isfinite(p.size) || (p.hollow && !(p.wall > 0.0 && innerSize(p.section, p.size, p.wall) > 0.0)))
        throw EngineError(protocol::err::kInternal, what + ": the size and the wall must be positive, the wall less than the limit (checkDocument rules this out).");

    try {
        const Route route(p, what);
        if (route.length < Precision::Confusion()) {
            out.problem = makeProblem(protocol::problem::kReferenceUnsuitable, what + ": the path has no length.", {});
            return out;
        }
        // Where the section stands: at the start of the path, perpendicular to it.
        const Spot start = route.at(route.pieces.front(), 0.0);
        const gp_Dir tangent(start.t);
        gp_Vec upVec = gp_Vec(0, 0, 1) - gp_Vec(tangent) * tangent.Z();
        if (upVec.Magnitude() < 1e-3) upVec = gp_Vec(1, 0, 0) - gp_Vec(tangent) * tangent.X();
        const gp_Dir up(upVec);

        const Cross outer = crossSection(p.section, p.size, start.p, tangent, up, "o");
        BodyShape body = sweepSection(outer, route, p, frame, what, "", interrupt);
        double area = areaOf(p.section, p.size);
        if (p.hollow) {
            const double inside = innerSize(p.section, p.size, p.wall);
            const Cross inner = crossSection(p.section, inside, start.p, tangent, up, "i");
            BodyShape hole = sweepSection(inner, route, p, frame, what, ":in", interrupt);
            CombineParams cp;
            cp.step = f;
            cp.targetId = f;
            cp.label = what + " (hollowing the pipe)";
            cp.toolWhat = "the inner part of the pipe";
            cp.cancelled = p.cancelled;
            CombineOutcome cut = combine(body, hole, CombineOp::Cut, cp);
            if (cut.problem) {
                // Two bodies whose walls wander can fail to be cut from each other as well.
                frameFailed = selfIntersectionSuspects(route, p, reachOf(p.section, p.size), false).empty();
                out.problem = std::move(cut.problem);
                out.check = std::move(cut.check);
                return out;
            }
            body = std::move(*cut.body);
            area -= areaOf(p.section, inside);
        }
        body.history.step = f;
        stopHere();

        kernel::Expectation expect;
        // The pipe is one solid; a body it is joined to or cut from may have several, and combine counts those.
        expect.solidCount = 1;
        expect.volume = area * route.length;
        expect.relativeTolerance = kVolumeTolerance;
        ToolCheck checked = checkTool(body, expect, what, p.cancelled);
        out.check = checked.check;
        // A pipe that crosses itself (a path that crosses itself, or two parts of it closer than the section is wide) is a valid solid for
        // the shape check and has the volume of area times length, since the volume of the overlap is counted twice. Only the check for
        // faces that cut each other finds it.
        std::optional<std::string> overlap;
        if (!checked.problem) {
            BRepAlgoAPI_Check selfCheck(body.shape, false, true);  // (shape, small edges, self-interference)
            stopHere();
            if (!selfCheck.IsValid()) overlap = "faces of the pipe cut each other";
        }
        if (overlap) {
            std::vector<std::string> suspects = selfIntersectionSuspects(route, p, reachOf(p.section, p.size));
            if (suspects.empty())
                for (const SweepPathElement& e : p.elements) suspects.push_back(e.name);
            out.problem = makeProblem(protocol::problem::kSweepSelfIntersects,
                                      what + ": the pipe runs into itself; the path crosses itself or two parts of it come closer than the section is wide (the path elements " + joined(suspects) +
                                          "). Kernel finding: " + *overlap + ".",
                                      suspects);
            return out;
        }
        if (checked.problem) {
            // A kernel result that is broken where the path bends tighter than the section is wide, turns at a corner or crosses itself says so.
            const bool broken = checked.problem->code == protocol::problem::kResultInvalid || checked.problem->code == protocol::problem::kResultImplausible;
            std::vector<std::string> suspects;
            if (broken) {
                suspects = selfIntersectionSuspects(route, p, reachOf(p.section, p.size));
                frameFailed = suspects.empty() || selfIntersectionSuspects(route, p, reachOf(p.section, p.size), false).empty();
            }
            if (!suspects.empty()) {
                out.problem = makeProblem(protocol::problem::kSweepSelfIntersects,
                                          what + ": the pipe runs into itself; the path bends tighter than the section is wide, or crosses itself (the path elements " + joined(suspects) +
                                              "). Kernel finding: " + checked.problem->message,
                                          suspects);
            } else {
                out.problem = std::move(checked.problem);
            }
            return out;
        }
        out.body = std::move(body);
    } catch (const EngineError&) {
        throw;
    } catch (const NoTangent& e) {
        stopHere();
        const bool known = e.element >= 0 && static_cast<std::size_t>(e.element) < p.elements.size();
        const std::string name = known ? p.elements[static_cast<std::size_t>(e.element)].name : std::string();
        out.problem = makeProblem(protocol::problem::kReferenceUnsuitable,
                                  what + ": the path element " + (known ? name + " " : std::string()) +
                                      "has no direction at one of its points (a spline whose first or last two poles coincide, for example), so the section cannot follow it there; move "
                                      "those points apart or choose another path.",
                                  known ? std::vector<std::string>{name} : std::vector<std::string>{});
    } catch (const WireMismatch& e) {
        stopHere();
        out.problem = makeProblem(protocol::problem::kKernelFailed, e.message);
    } catch (const NamingFailed& e) {
        stopHere();
        frameFailed = true;
        out.problem = makeProblem(protocol::problem::kKernelFailed, e.what());
    } catch (const naming::NamingLost& e) {
        stopHere();
        frameFailed = true;
        out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": " + e.what() + ".");
    } catch (const Standard_Failure&) {
        stopHere();
        frameFailed = true;
        out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": the kernel failed (" + model::detail::describeFailure() + ").");
    }
    return out;
}

} // namespace

Outcome buildPipe(const Params& p, const std::string& what) {
    bool frameFailed = false;
    Outcome first = buildWith(PathFrame::Corrected, p, what, frameFailed);
    if (!first.problem || !frameFailed) return first;
    Outcome second = buildWith(PathFrame::Steady, p, what, frameFailed);
    // The first finding stays when neither frame gives a sound pipe.
    return second.problem ? std::move(first) : std::move(second);
}

} // namespace hc::features::pipe
