#include "features/loft_ops.hpp"

#include "features/body_operation.hpp"
#include "features/combine_ops.hpp"
#include "features/path_frame.hpp"
#include "features/feature.hpp"
#include "features/planar_faces.hpp"
#include "kernel/curve_length.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepBuilderAPI_TransitionMode.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepGProp.hxx>
#include <BRepOffsetAPI_MakePipeShell.hxx>
#include <BRepOffsetAPI_ThruSections.hxx>
#include <BRepTools.hxx>
#include <BRepTools_WireExplorer.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <GeomAPI_ProjectPointOnCurve.hxx>
#include <GeomLib_IsPlanarSurface.hxx>
#include <GeomProjLib.hxx>
#include <Geom_Plane.hxx>
#include <Geom2d_Curve.hxx>
#include <TopLoc_Location.hxx>
#include <gp_Ax3.hxx>
#include <GProp_GProps.hxx>
#include <Geom_Curve.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Iterator.hxx>
#include <TopoDS_Vertex.hxx>
#include <gp_Pln.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <map>
#include <set>
#include <stdexcept>
#include <tuple>

namespace hc::features {

using model::BodyShape;
using model::detail::AncestorMap;
using model::detail::exactText;
using model::detail::ShapeMap;

namespace {

// A start point lies on its outline within this distance (mm).
constexpr double kOnOutline = 1e-3;
// Two fractions of an outline's arc length closer than this are one place.
constexpr double kSameFraction = 1e-7;
// How closely the volume follows the theorem of the prismoid, relative: the formula is exact, the kernel's ruled surfaces and the
// measured volume are good to about 1e-8.
constexpr double kVolumeTolerance = 1e-5;
// The intermediate sections per gap the rails try, and the rail points per gap the deviation is measured at.
constexpr std::array<int, 3> kRailSteps{9, 19, 39};
constexpr int kDeviationSamples = 24;
// Two section planes are parallel when their normals differ by less than this (radians, as the sine).
constexpr double kParallel = 1e-9;

// The kernel's answer did not have the shape the names need (a problem of the step, not a bug of the engine).
struct NamingFailed : std::runtime_error {
    using std::runtime_error::runtime_error;
};

// ------------------------------------------------------------------------------------------------ outlines as pieces

// One piece of an outline: an edge in the direction the loop runs, the curve it belongs to and where it starts on that curve.
struct Piece {
    TopoDS_Edge edge;
    std::string curve;
    double from = 0.0;  // the curve's own parameter where the piece starts along the curve (to number the pieces of one curve)
    double length = 0.0;
};
using Loop = std::vector<Piece>;

double lengthOf(const TopoDS_Edge& edge) {
    return kernel::curveLength(BRepAdaptor_Curve(edge));
}

gp_Pnt startOf(const Piece& p) { return BRep_Tool::Pnt(TopExp::FirstVertex(p.edge, true)); }

// The point at a fraction of the parameter range of an edge, in the direction the loop runs.
gp_Pnt alongParameter(const TopoDS_Edge& edge, double fraction) {
    const BRepAdaptor_Curve c(edge);
    const double f = c.FirstParameter(), l = c.LastParameter();
    return c.Value(edge.Orientation() == TopAbs_REVERSED ? l - fraction * (l - f) : f + fraction * (l - f));
}

Loop loopOf(const TopoDS_Wire& wire, const model::ProfileFace& pf, const std::string& what) {
    Loop loop;
    for (BRepTools_WireExplorer ex(wire); ex.More(); ex.Next()) {
        const TopoDS_Edge edge = TopoDS::Edge(ex.Current().Oriented(ex.Orientation()));
        std::string curve;
        for (const auto& [id, e] : pf.edges)
            if (e.IsSame(edge)) curve = id;
        if (curve.empty()) throw EngineError(protocol::err::kInternal, what + ": an edge of a section's outline has no curve id.");
        const BRepAdaptor_Curve c(edge);
        loop.push_back({edge, curve, c.FirstParameter(), lengthOf(edge)});
    }
    if (loop.empty()) throw EngineError(protocol::err::kInternal, what + ": a section's outline has no edges.");
    return loop;
}

// The loop the other way round.
void reverseLoop(Loop& loop) {
    std::reverse(loop.begin(), loop.end());
    for (Piece& p : loop) p.edge = TopoDS::Edge(p.edge.Reversed());
}

// The normal of the loop by its turning (Newell's method over points along every piece): counter-clockwise about it.
gp_Vec turningOf(const Loop& loop) {
    std::vector<gp_Pnt> points;
    for (const Piece& p : loop)
        for (int k = 0; k < 16; ++k) points.push_back(alongParameter(p.edge, k / 16.0));
    gp_Vec n(0, 0, 0);
    for (std::size_t i = 0; i < points.size(); ++i) {
        const gp_Pnt& a = points[i];
        const gp_Pnt& b = points[(i + 1) % points.size()];
        n += gp_Vec((a.Y() - b.Y()) * (a.Z() + b.Z()), (a.Z() - b.Z()) * (a.X() + b.X()), (a.X() - b.X()) * (a.Y() + b.Y()));
    }
    return n;
}

// The piece split at the curve's parameter t (strictly inside it): the two halves in the direction the loop runs.
std::pair<Piece, Piece> splitAt(const Piece& p, double t) {
    double cf = 0.0, cl = 0.0;
    const occ::handle<Geom_Curve> curve = BRep_Tool::Curve(p.edge, cf, cl);
    if (curve.IsNull()) throw Standard_Failure("an edge of a section has no curve to split");
    const TopoDS_Edge forward = TopoDS::Edge(p.edge.Oriented(TopAbs_FORWARD));
    TopoDS_Vertex vf, vl;
    TopExp::Vertices(forward, vf, vl);
    const TopoDS_Vertex vm = BRepBuilderAPI_MakeVertex(curve->Value(t)).Vertex();
    BRepBuilderAPI_MakeEdge first(curve, vf, vm, cf, t), second(curve, vm, vl, t, cl);
    if (!first.IsDone() || !second.IsDone()) throw Standard_Failure("an edge of a section could not be split");
    Piece a{first.Edge(), p.curve, cf, 0.0}, b{second.Edge(), p.curve, t, 0.0};
    a.length = lengthOf(a.edge);
    b.length = lengthOf(b.edge);
    if (p.edge.Orientation() == TopAbs_REVERSED) {
        a.edge = TopoDS::Edge(a.edge.Reversed());
        b.edge = TopoDS::Edge(b.edge.Reversed());
        return {b, a};
    }
    return {a, b};
}

// The piece split at an arc length `along` from where the loop enters it.
std::pair<Piece, Piece> splitAlong(const Piece& p, double along) {
    const BRepAdaptor_Curve c(p.edge);
    const bool reversed = p.edge.Orientation() == TopAbs_REVERSED;
    const std::optional<double> t = kernel::parameterAtLength(c, reversed ? -along : along, reversed ? c.LastParameter() : c.FirstParameter());
    if (!t) throw Standard_Failure("a place on a section's outline was not found by its arc length");
    return splitAt(p, *t);
}

void rotateTo(Loop& loop, std::size_t first) { std::rotate(loop.begin(), loop.begin() + static_cast<std::ptrdiff_t>(first), loop.end()); }

// Makes the loop start at the point: a corner of it, or a point on a piece (which is split there). False when the point is not
// on the outline.
bool startAt(Loop& loop, const gp_Pnt& point) {
    for (std::size_t i = 0; i < loop.size(); ++i)
        if (startOf(loop[i]).Distance(point) <= kOnOutline) {
            rotateTo(loop, i);
            return true;
        }
    const TopoDS_Vertex v = BRepBuilderAPI_MakeVertex(point).Vertex();
    std::size_t best = loop.size();
    double bestDistance = kOnOutline, bestParameter = 0.0;
    for (std::size_t i = 0; i < loop.size(); ++i) {
        BRepExtrema_DistShapeShape d(v, loop[i].edge);
        if (!d.IsDone() || d.NbSolution() < 1 || d.Value() > bestDistance) continue;
        if (d.SupportTypeShape2(1) != BRepExtrema_IsOnEdge) continue;  // a corner was handled above
        double t = 0.0;
        d.ParOnEdgeS2(1, t);
        best = i;
        bestDistance = d.Value();
        bestParameter = t;
    }
    if (best == loop.size()) return false;
    // A loop of one closed curve (a circle) has no corner: its seam moves to the start point instead of becoming a second piece, so
    // the arc-length matching does not cut the other sections at the old seam.
    if (loop.size() == 1) {
        double cf = 0.0, cl = 0.0;
        const occ::handle<Geom_Curve> curve = BRep_Tool::Curve(loop[0].edge, cf, cl);
        if (!curve.IsNull() && curve->IsPeriodic() && std::abs(cl - cf - curve->Period()) < Precision::PConfusion()) {
            BRepBuilderAPI_MakeEdge make(curve, bestParameter, bestParameter + curve->Period());
            if (!make.IsDone()) throw Standard_Failure("the seam of a closed section could not be moved to its start point");
            Piece moved{make.Edge(), loop[0].curve, bestParameter, 0.0};
            if (loop[0].edge.Orientation() == TopAbs_REVERSED) moved.edge = TopoDS::Edge(moved.edge.Reversed());
            moved.length = lengthOf(moved.edge);
            loop[0] = moved;
            return true;
        }
    }
    const auto [a, b] = splitAt(loop[best], bestParameter);
    loop[best] = a;
    loop.insert(loop.begin() + static_cast<std::ptrdiff_t>(best) + 1, b);
    rotateTo(loop, best + 1);
    return true;
}

// The places where the pieces start, as fractions of the loop's arc length (0 for the first).
std::vector<double> fractionsOf(const Loop& loop) {
    double total = 0.0;
    for (const Piece& p : loop) total += p.length;
    std::vector<double> out;
    double at = 0.0;
    for (const Piece& p : loop) {
        out.push_back(at / total);
        at += p.length;
    }
    return out;
}

// The loop cut at every fraction of `places` it does not have yet (by arc length from its start).
Loop cutAt(const Loop& loop, const std::vector<double>& places) {
    double total = 0.0;
    for (const Piece& p : loop) total += p.length;
    Loop out;
    double at = 0.0;
    for (const Piece& p : loop) {
        const double f0 = at / total, f1 = (at + p.length) / total;
        Piece rest = p;
        double done = f0;
        for (const double u : places) {
            if (u <= f0 + kSameFraction || u >= f1 - kSameFraction) continue;
            const auto [a, b] = splitAlong(rest, (u - done) * total);
            out.push_back(a);
            rest = b;
            done = u;
        }
        out.push_back(rest);
        at += p.length;
    }
    return out;
}

// The name tokens of the pieces: the curve, with #k when the curve is in several pieces (k counted along the curve).
std::vector<std::string> tokensOf(const Loop& loop) {
    std::map<std::string, std::vector<std::pair<double, std::size_t>>> byCurve;
    for (std::size_t i = 0; i < loop.size(); ++i) byCurve[loop[i].curve].push_back({loop[i].from, i});
    std::vector<std::string> out(loop.size());
    for (auto& [curve, pieces] : byCurve) {
        std::sort(pieces.begin(), pieces.end());
        for (std::size_t k = 0; k < pieces.size(); ++k) out[pieces[k].second] = pieces.size() == 1 ? curve : curve + "#" + std::to_string(k + 1);
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ the volume of a ruled loft

// Gauss-Legendre, 8 points on [-1, 1].
constexpr std::array<double, 8> kNodes{-0.9602898564975363, -0.7966664774136267, -0.5255324099163290, -0.1834346424956498,
                                       0.1834346424956498,  0.5255324099163290,  0.7966664774136267,  0.9602898564975363};
constexpr std::array<double, 8> kWeights{0.1012285362903763, 0.2223810344533745, 0.3137066458778873, 0.3626837833783620,
                                         0.3626837833783620, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763};
constexpr int kSubIntervals = 32;

// A piece by the fraction tau of its parameter range in the direction the loop runs (the correspondence a ruled surface between
// two curves has): the point and its derivative by tau. A point section is that point with no derivative.
struct Track {
    std::optional<BRepAdaptor_Curve> curve;
    gp_Pnt point;
    double f = 0.0, l = 0.0;
    bool reversed = false;

    void at(double tau, gp_Pnt& p, gp_Vec& d) const {
        if (!curve) {
            p = point;
            d = gp_Vec(0, 0, 0);
            return;
        }
        const double span = l - f;
        const double t = reversed ? l - tau * span : f + tau * span;
        gp_Vec d1;
        curve->D1(t, p, d1);
        d = d1 * (reversed ? -span : span);
    }
};

Track trackOf(const LoftStation& s, std::size_t j) {
    Track t;
    if (s.point) {
        t.point = *s.point;
        return t;
    }
    t.curve.emplace(s.edges[j]);
    t.f = t.curve->FirstParameter();
    t.l = t.curve->LastParameter();
    t.reversed = s.edges[j].Orientation() == TopAbs_REVERSED;
    return t;
}

// The area of the section at fraction s of the ruled loft from a to b, seen along n: (1/2) closed integral of (r x dr) . n with
// r = (1 - s) a + s b point by point, about the point o.
double ruledSectionArea(const LoftStation& a, const LoftStation& b, double s, const gp_Vec& n, const gp_Pnt& o) {
    const std::size_t pieces = a.point ? b.edges.size() : a.edges.size();
    double sum = 0.0;
    for (std::size_t j = 0; j < pieces; ++j) {
        const Track ta = trackOf(a, j), tb = trackOf(b, j);
        for (int k = 0; k < kSubIntervals; ++k) {
            const double lo = static_cast<double>(k) / kSubIntervals, hi = static_cast<double>(k + 1) / kSubIntervals;
            for (std::size_t g = 0; g < kNodes.size(); ++g) {
                const double tau = lo + (hi - lo) * (kNodes[g] + 1.0) / 2.0;
                gp_Pnt pa, pb;
                gp_Vec da, db;
                ta.at(tau, pa, da);
                tb.at(tau, pb, db);
                const gp_Vec r = gp_Vec(o, pa) * (1.0 - s) + gp_Vec(o, pb) * s;
                const gp_Vec dr = da * (1.0 - s) + db * s;
                sum += kWeights[g] * (hi - lo) / 2.0 * r.Crossed(dr).Dot(n);
            }
        }
    }
    return std::abs(sum) / 2.0;
}

// The exact volume of a ruled loft whose neighbouring sections lie on parallel planes, or nothing when they do not.
std::optional<double> prismoidVolume(const std::vector<LoftStation>& stations) {
    double volume = 0.0;
    for (std::size_t i = 0; i + 1 < stations.size(); ++i) {
        const LoftStation& a = stations[i];
        const LoftStation& b = stations[i + 1];
        const gp_Vec n(a.point ? b.normal : a.normal);
        if (!a.point && !b.point && gp_Vec(a.normal).Crossed(gp_Vec(b.normal)).Magnitude() > kParallel) return std::nullopt;
        const double h = std::abs(gp_Vec(a.centre, b.centre).Dot(n));
        const gp_Pnt o = a.centre;
        volume += h / 6.0 * (ruledSectionArea(a, b, 0.0, n, o) + 4.0 * ruledSectionArea(a, b, 0.5, n, o) + ruledSectionArea(a, b, 1.0, n, o));
    }
    return volume;
}

// ------------------------------------------------------------------------------------------------ names

struct Book {
    BodyShape body;
    ShapeMap faces, edges, vertices;
    std::set<int> namedFaces, namedEdges;

    explicit Book(const TopoDS_Shape& shape) {
        body.shape = shape;
        TopExp::MapShapes(shape, TopAbs_FACE, faces);
        TopExp::MapShapes(shape, TopAbs_EDGE, edges);
        TopExp::MapShapes(shape, TopAbs_VERTEX, vertices);
    }
    static bool give(const ShapeMap& all, std::set<int>& named, std::vector<model::Named>& list, const std::string& name, const TopoDS_Shape& part) {
        if (part.IsNull()) return false;
        const int at = all.FindIndex(part);
        if (at <= 0 || !named.insert(at).second) return false;
        list.push_back({name, all(at)});
        return true;
    }
    bool face(const std::string& name, const TopoDS_Shape& part) { return give(faces, namedFaces, body.faces, name, part); }
    bool edge(const std::string& name, const TopoDS_Shape& part) { return give(edges, namedEdges, body.edges, name, part); }
};

// Everything the loft did not name itself (the edges between side faces, the corners), after its neighbours (naming/carry.hpp).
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
    if (a.IsNull() || b.IsNull()) return std::nullopt;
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

// The element of a chain inside a name: a "#" would read as a piece number of the whole name, so it is written "~".
std::string elementToken(const std::string& name) {
    std::string out = name;
    std::replace(out.begin(), out.end(), '#', '~');
    return out;
}

// What a built loop needs to be named.
struct NamingPlan {
    std::size_t station = 0;           // the station whose pieces name the side faces (the first that is not a point)
    std::vector<std::string> tokens;   // one per piece of that station
    std::vector<std::string> curves;   // the curve of each piece, for the history
};

// Names the caps, the side faces and the cap edges of a built loop. made(i): the side faces grown from piece i of the naming
// station, in order along the loft; suffix(i, k, count): the part of the side name after the token for the k-th of count faces.
template <class Made, class Suffix>
BodyShape nameLoop(TopoDS_Shape shape, const TopoDS_Shape& startCap, const TopoDS_Shape& endCap, const NamingPlan& plan, const std::string& f,
                   const std::string& capTag, const std::string& what, Made made, Suffix suffix) {
    GProp_GProps volume;
    BRepGProp::VolumeProperties(shape, volume);
    // Sections that run against the loft give an inside-out solid; the parts are the same, only their orientation turns.
    if (volume.Mass() < 0.0) shape.Reverse();
    Book book(shape);
    BodyShape& body = book.body;
    body.history.step = f;
    std::vector<std::string> caps;
    if (book.face(f + ":start" + capTag, startCap)) caps.push_back(f + ":start" + capTag);
    if (book.face(f + ":end" + capTag, endCap)) caps.push_back(f + ":end" + capTag);
    if (!caps.empty()) body.history.entries.push_back({"profile", "generated", caps});
    AncestorMap around;
    TopExp::MapShapesAndAncestors(shape, TopAbs_EDGE, TopAbs_FACE, around);
    for (std::size_t i = 0; i < plan.tokens.size(); ++i) {
        const std::vector<TopoDS_Shape> faces = made(i);
        if (faces.empty()) throw NamingFailed(what + ": the kernel made no face from the curve " + plan.tokens[i] + ".");
        std::vector<std::string> named;
        for (std::size_t k = 0; k < faces.size(); ++k) {
            const std::string name = f + ":side:" + plan.tokens[i] + suffix(i, k, faces.size());
            if (!book.face(name, faces[k])) throw NamingFailed(what + ": the face " + name + " is not a face of the loft or has a name already.");
            named.push_back(name);
        }
        if (const auto e = sharedEdge(startCap, faces.front(), around); e && book.edge(f + ":start:" + plan.tokens[i] + capTag, *e))
            named.push_back(f + ":start:" + plan.tokens[i] + capTag);
        if (const auto e = sharedEdge(endCap, faces.back(), around); e && book.edge(f + ":end:" + plan.tokens[i] + capTag, *e))
            named.push_back(f + ":end:" + plan.tokens[i] + capTag);
        body.history.entries.push_back({plan.curves[i], "generated", std::move(named)});
    }
    nameTheRemaining(body, f);
    model::detail::verifyNames(body, what);
    return body;
}

// ThruSections through the stations, told the matching (no compatibility pass of its own).
BodyShape thruSections(const std::vector<LoftStation>& stations, const NamingPlan& plan, bool ruled, bool closed, const std::string& f, const std::string& capTag,
                       const std::string& what, kernel::Interrupt& interrupt) {
    BRepOffsetAPI_ThruSections loft(true, ruled, 1e-6);
    loft.CheckCompatibility(false);
    std::vector<TopoDS_Wire> wires(stations.size());
    for (std::size_t k = 0; k < stations.size(); ++k) {
        if (stations[k].point) {
            loft.AddVertex(BRepBuilderAPI_MakeVertex(*stations[k].point).Vertex());
        } else {
            wires[k] = stationWire(stations[k]);
            loft.AddWire(wires[k]);
        }
    }
    // The same wire again at the end closes the loft (the kernel sees the first and the last section are one).
    if (closed) loft.AddWire(wires.front());
    // OCCT 8.0.2's ThruSections::Build ignores its range (BRepOffsetAPI_ThruSections.cxx, Build): a cancel is seen only after the loft.
    loft.Build(interrupt.range());
    interrupt.throwIfStopped(what);
    if (!loft.IsDone()) throw NamingFailed(what + ": the kernel did not build the loft (status " + std::to_string(static_cast<int>(loft.GetStatus())) + ").");
    const std::size_t gaps = stations.size() - 1 + (closed ? 1 : 0);
    const TopoDS_Shape startCap = closed || stations.front().point ? TopoDS_Shape() : loft.FirstShape();
    const TopoDS_Shape endCap = closed || stations.back().point ? TopoDS_Shape() : loft.LastShape();
    // A straight face between two parallel straight edges is flat, but the kernel builds every face of a loft as a B-spline surface.
    flattenPlanarFaces(loft.Shape());
    interrupt.throwIfStopped(what);
    return nameLoop(
        loft.Shape(), startCap, endCap, plan, f, capTag, what,
        [&](std::size_t i) {
            std::vector<TopoDS_Shape> out;
            for (const TopoDS_Shape& s : loft.Generated(stations[plan.station].edges[i])) out.push_back(s);
            const std::size_t expected = ruled ? gaps : 1;
            if (out.size() != expected)
                throw NamingFailed(what + ": the kernel made " + std::to_string(out.size()) + " faces from the curve " + plan.tokens[i] + " instead of " + std::to_string(expected) + ".");
            return out;
        },
        [](std::size_t, std::size_t k, std::size_t count) { return count > 1 ? ":" + std::to_string(k + 1) : std::string(); });
}

// MakePipeShell along the centre line with every station.
BodyShape alongCentreLine(const std::vector<LoftStation>& stations, const NamingPlan& plan, const LoftParams& p, PathFrame frame, const std::string& capTag,
                          const std::string& what, kernel::Interrupt& interrupt) {
    BRepOffsetAPI_MakePipeShell shell(p.centreLine);
    setPathFrame(shell, p.centreLine, frame);
    shell.SetTransitionMode(BRepBuilderAPI_RightCorner);
    for (const LoftStation& s : stations) {
        if (s.point) shell.Add(BRepBuilderAPI_MakeVertex(*s.point).Vertex(), false, false);
        else shell.Add(stationWire(s), false, false);
    }
    shell.Build();
    interrupt.throwIfStopped(what);
    if (!shell.IsDone()) throw NamingFailed(what + ": the kernel did not build the loft along the centre line (status " + std::to_string(static_cast<int>(shell.GetStatus())) + ").");
    const bool solid = shell.MakeSolid();
    interrupt.throwIfStopped(what);
    if (!solid) throw NamingFailed(what + ": the kernel could not close the loft along the centre line into a solid.");
    const std::size_t elements = p.centreElements.size();
    const TopoDS_Shape startCap = stations.front().point ? TopoDS_Shape() : shell.FirstShape();
    const TopoDS_Shape endCap = stations.back().point ? TopoDS_Shape() : shell.LastShape();
    // Which element of the chain each face lies along: the kernel gives the faces of a curve in the order of the chain.
    return nameLoop(
        shell.Shape(), startCap, endCap, plan, p.featureId, capTag, what,
        [&](std::size_t i) {
            std::vector<TopoDS_Shape> out;
            for (const TopoDS_Shape& s : shell.Generated(stations[plan.station].edges[i])) out.push_back(s);
            if (out.empty() || out.size() % elements != 0)
                throw NamingFailed(what + ": the kernel made " + std::to_string(out.size()) + " faces from the curve " + plan.tokens[i] + " along a centre line of " +
                                   std::to_string(elements) + " elements.");
            return out;
        },
        [&](std::size_t, std::size_t k, std::size_t count) {
            const std::size_t per = count / elements;
            const std::string element = ":" + elementToken(p.centreElements[k / per].name);
            return per > 1 ? element + "#" + std::to_string(k % per + 1) : element;
        });
}

// ------------------------------------------------------------------------------------------------ preparing the sections

struct Prepared {
    std::vector<LoftStation> outer;               // one per section
    std::vector<std::vector<LoftStation>> holes;  // per hole number, one station per section
    NamingPlan outerPlan;
    std::vector<NamingPlan> holePlans;
    std::optional<protocol::Problem> problem;
};

// Matches the loops of one kind (the outer loops, or the h-th holes) of every section; see the header.
std::optional<protocol::Problem> matchLoops(std::vector<std::optional<Loop>>& loops, const std::vector<std::size_t>& originalCounts,
                                            const std::vector<bool>& userStart, const std::vector<LoftSectionInput>& sections, bool holes, const std::string& what) {
    std::set<std::size_t> counts, cornered;
    for (std::size_t k = 0; k < loops.size(); ++k) {
        if (!loops[k]) continue;
        counts.insert(loops[k]->size());
        if (originalCounts[k] >= 2) cornered.insert(originalCounts[k]);
    }
    if (counts.size() <= 1) return std::nullopt;
    if (cornered.size() > 1) {
        std::vector<std::string> missing;
        for (std::size_t k = 0; k < loops.size(); ++k)
            if (loops[k] && originalCounts[k] >= 2 && (holes || !userStart[k])) missing.push_back(sections[k].ref);
        if (!missing.empty()) {
            const std::string message = holes ? what + ": the holes of the sections have different numbers of curves, so their curves cannot be matched; give the holes the same number of curves."
                                              : what + ": the sections have different numbers of curves; set a start point on every section with corners (" + joined(missing) +
                                                    ") to match them by arc length from it.";
            return makeProblem(protocol::problem::kLoftIncompatible, message, missing);
        }
    }
    std::vector<double> places;
    for (const auto& loop : loops)
        if (loop)
            for (const double u : fractionsOf(*loop)) places.push_back(u);
    std::sort(places.begin(), places.end());
    std::vector<double> distinct;
    for (const double u : places)
        if (distinct.empty() || u - distinct.back() > kSameFraction) distinct.push_back(u);
    for (auto& loop : loops)
        if (loop) loop = cutAt(*loop, distinct);
    std::size_t n = 0;
    for (const auto& loop : loops)
        if (loop) {
            if (n != 0 && loop->size() != n) throw EngineError(protocol::err::kInternal, what + ": matching the sections by arc length left them with different numbers of pieces.");
            n = loop->size();
        }
    return std::nullopt;
}

LoftStation stationOf(const Loop& loop, const gp_Pnt& centre, const gp_Dir& normal) {
    LoftStation s;
    for (const Piece& p : loop) s.edges.push_back(p.edge);
    s.centre = centre;
    s.normal = normal;
    return s;
}

NamingPlan planOf(std::size_t station, const Loop& loop) {
    NamingPlan plan;
    plan.station = station;
    plan.tokens = tokensOf(loop);
    for (const Piece& p : loop) plan.curves.push_back(p.curve);
    return plan;
}

Prepared prepare(const std::vector<LoftSectionInput>& sections, const LoftParams& p, const std::string& what) {
    Prepared out;
    const std::size_t n = sections.size();
    std::vector<std::vector<TopoDS_Wire>> wires(n);
    std::vector<gp_Pnt> centres(n);
    std::vector<std::optional<gp_Dir>> planeNormals(n);
    std::size_t holeCount = 0;
    bool first = true;
    for (std::size_t k = 0; k < n; ++k) {
        const LoftSectionInput& s = sections[k];
        if (s.point) {
            centres[k] = *s.point;
            continue;
        }
        const TopoDS_Face& face = s.face->face;
        wires[k].push_back(BRepTools::OuterWire(face));
        for (TopoDS_Iterator it(face); it.More(); it.Next())
            if (it.Value().ShapeType() == TopAbs_WIRE && !it.Value().IsSame(wires[k].front())) wires[k].push_back(TopoDS::Wire(it.Value()));
        GProp_GProps area;
        BRepGProp::SurfaceProperties(face, area);
        centres[k] = area.CentreOfMass();
        planeNormals[k] = BRepAdaptor_Surface(face).Plane().Axis().Direction();
        const std::size_t h = wires[k].size() - 1;
        if (first) holeCount = h;
        else if (h != holeCount) {
            out.problem = makeProblem(protocol::problem::kUnsupportedFeature, what + ": the sections have different numbers of holes; a loft takes the same number of holes in every section.");
            return out;
        }
        first = false;
    }
    if (holeCount > 0) {
        const char* why = nullptr;
        if (holeCount > 1) why = "a loft takes at most one hole per section";
        else if (sections.front().point || sections.back().point) why = "a hole cannot end in a point section";
        else if (p.guide == "rails") why = "a loft along rails does not take sections with holes yet";
        if (why) {
            out.problem = makeProblem(protocol::problem::kUnsupportedFeature, what + ": " + why + ".");
            return out;
        }
    }

    // The direction of the loft at each section: from the section before to the one after (the neighbour at an end).
    std::vector<gp_Dir> normals(n);
    for (std::size_t k = 0; k < n; ++k) {
        const bool hasBefore = k > 0 || p.closed, hasAfter = k + 1 < n || p.closed;
        const gp_Pnt before = hasBefore ? centres[(k + n - 1) % n] : centres[k];
        const gp_Pnt after = hasAfter ? centres[(k + 1) % n] : centres[k];
        gp_Vec d(before, after);
        if (planeNormals[k]) {
            gp_Vec normal(*planeNormals[k]);
            if (d.Magnitude() > Precision::Confusion() && normal.Dot(d) < 0.0) normal.Reverse();
            normals[k] = gp_Dir(normal);
        } else {
            if (d.Magnitude() <= Precision::Confusion()) {
                out.problem = makeProblem(protocol::problem::kReferenceUnsuitable, what + ": the point section lies on the plane of the section next to it.", {sections[k].ref});
                return out;
            }
            normals[k] = gp_Dir(d);
        }
    }
    // Neighbouring sections must be apart: a point on the plane of the area next to it, or two areas in one plane, leave nothing
    // between them to fill (the kernel's answer to such a loft is undefined, not a clean failure).
    for (std::size_t k = 0; k + 1 < n || (p.closed && k < n); ++k) {
        const std::size_t a = k, b = (k + 1) % n;
        const std::size_t area = planeNormals[a] ? a : b, other = area == a ? b : a;
        if (!planeNormals[area]) continue;
        const gp_Vec normal(*planeNormals[area]);
        const double apart = std::abs(gp_Vec(centres[area], centres[other]).Dot(normal));
        const bool parallel = !planeNormals[other] || planeNormals[other]->IsParallel(*planeNormals[area], kParallel);
        if (parallel && apart <= kOnOutline) {
            out.problem = makeProblem(protocol::problem::kReferenceUnsuitable,
                                      what + ": sections " + std::to_string(a + 1) + " and " + std::to_string(b + 1) + " lie in one plane; neighbouring sections must be apart.",
                                      {sections[a].ref, sections[b].ref});
            return out;
        }
    }

    // The outlines, turned to run counter-clockwise along the loft and started at their start points.
    const std::size_t loopKinds = 1 + holeCount;
    std::vector<std::vector<std::optional<Loop>>> loops(loopKinds, std::vector<std::optional<Loop>>(n));
    std::vector<std::vector<std::size_t>> counts(loopKinds, std::vector<std::size_t>(n, 0));
    std::vector<bool> userStart(n, false);
    for (std::size_t k = 0; k < n; ++k) {
        if (sections[k].point) continue;
        for (std::size_t w = 0; w < loopKinds; ++w) {
            Loop loop = loopOf(wires[k][w], *sections[k].face, what);
            counts[w][k] = loop.size();
            const gp_Pnt firstPoint = startOf(loop.front());
            if (turningOf(loop).Dot(gp_Vec(normals[k])) < 0.0) reverseLoop(loop);
            const bool own = w == 0 && sections[k].start.has_value();
            if (!startAt(loop, own ? *sections[k].start : firstPoint)) {
                out.problem = makeProblem(protocol::problem::kReferenceUnsuitable,
                                          what + ": the start point of section " + std::to_string(k + 1) + " does not lie on its outline (within " + exactText(kOnOutline) + " mm).",
                                          {sections[k].startRef.empty() ? sections[k].ref : sections[k].startRef});
                return out;
            }
            userStart[k] = own;
            loops[w][k] = std::move(loop);
        }
    }
    // A section of one closed curve (a circle) without a start point the user set has no corner that says where it starts; its seam
    // is wherever the sketch put it, which would twist the loft against its neighbours. It starts instead in the direction (from its
    // centre) in which the nearest section that has a start (corners, or a start point the user set) starts from that section's
    // centre: pure geometry the user controls through that start, never a matching by meaning.
    for (std::size_t w = 0; w < loopKinds; ++w) {
        const auto anchored = [&](std::size_t k) { return loops[w][k] && (loops[w][k]->size() > 1 || (w == 0 && userStart[k])); };
        for (std::size_t k = 0; k < n; ++k) {
            if (!loops[w][k] || anchored(k) || loops[w][k]->size() != 1) continue;
            std::optional<std::size_t> anchor;
            for (std::size_t d = 1; d < n && !anchor; ++d) {
                if (k >= d && anchored(k - d)) anchor = k - d;
                else if (k + d < n && anchored(k + d)) anchor = k + d;
            }
            if (!anchor) continue;
            gp_Vec dir(centres[*anchor], startOf(loops[w][*anchor]->front()));
            const gp_Vec normal(normals[k]);
            dir -= normal * dir.Dot(normal);
            if (dir.Magnitude() <= Precision::Confusion()) continue;
            double cf = 0.0, cl = 0.0;
            const occ::handle<Geom_Curve> curve = BRep_Tool::Curve(loops[w][k]->front().edge, cf, cl);
            if (curve.IsNull()) continue;
            // Far out in that direction, the nearest point of the curve lies in it (for a circle exactly, for an ellipse near it).
            Bnd_Box box;
            BRepBndLib::Add(loops[w][k]->front().edge, box);
            const gp_Pnt outward = centres[k].Translated(dir.Normalized() * (box.IsVoid() ? 1.0 : 4.0 * std::sqrt(box.SquareExtent())));
            GeomAPI_ProjectPointOnCurve projection(outward, curve, cf, cl);
            if (projection.NbPoints() < 1) continue;
            if (!startAt(*loops[w][k], projection.NearestPoint()))
                throw Standard_Failure("the aligned start of a closed section is not on its outline");
        }
    }
    for (std::size_t w = 0; w < loopKinds; ++w)
        if (auto problem = matchLoops(loops[w], counts[w], userStart, sections, w > 0, what)) {
            out.problem = std::move(problem);
            return out;
        }

    std::size_t naming = n;
    for (std::size_t k = 0; k < n && naming == n; ++k)
        if (!sections[k].point) naming = k;
    if (naming == n) throw EngineError(protocol::err::kInternal, what + ": a loft needs a section that is not a point (checkDocument rules this out).");
    for (std::size_t k = 0; k < n; ++k) {
        if (sections[k].point) {
            LoftStation s;
            s.point = *sections[k].point;
            s.centre = *sections[k].point;
            s.normal = normals[k];
            out.outer.push_back(std::move(s));
        } else {
            out.outer.push_back(stationOf(*loops[0][k], centres[k], normals[k]));
        }
    }
    out.outerPlan = planOf(naming, *loops[0][naming]);
    for (std::size_t w = 1; w < loopKinds; ++w) {
        std::vector<LoftStation> holeStations;
        for (std::size_t k = 0; k < n; ++k) holeStations.push_back(stationOf(*loops[w][k], centres[k], normals[k]));
        out.holes.push_back(std::move(holeStations));
        out.holePlans.push_back(planOf(naming, *loops[w][naming]));
    }
    return out;
}

// The bounding box of the shapes, grown by a quarter of its size on every side, as a volume.
double boundVolume(const std::vector<TopoDS_Shape>& shapes, const std::vector<gp_Pnt>& points) {
    Bnd_Box box;
    for (const TopoDS_Shape& s : shapes)
        if (!s.IsNull()) BRepBndLib::Add(s, box);
    for (const gp_Pnt& q : points) box.Add(q);
    if (box.IsVoid()) return 0.0;
    double x0 = 0, y0 = 0, z0 = 0, x1 = 0, y1 = 0, z1 = 0;
    box.Get(x0, y0, z0, x1, y1, z1);
    const auto grown = [](double lo, double hi) { return std::max(hi - lo, 1e-3) * 1.5; };
    return grown(x0, x1) * grown(y0, y1) * grown(z0, z1);
}

} // namespace

namespace {

// One attempt at the loft; frame is the one of a centre line. frameFailed: the kernel gave up or its result is broken, so another frame
// is worth an attempt.
LoftOutcome loftWith(PathFrame frame, const std::vector<LoftSectionInput>& sections, const LoftParams& p, const std::string& what, bool& frameFailed) {
    LoftOutcome out;
    frameFailed = false;
    const std::string& f = p.featureId;
    if (sections.size() < 2) throw EngineError(protocol::err::kInternal, what + ": a loft needs at least two sections (checkDocument rules this out).");
    for (std::size_t k = 0; k < sections.size(); ++k) {
        if (sections[k].face.has_value() == sections[k].point.has_value())
            throw EngineError(protocol::err::kInternal, what + ": section " + std::to_string(k + 1) + " must be exactly one of a profile and a point.");
        if (sections[k].point && k != 0 && k + 1 != sections.size())
            throw EngineError(protocol::err::kInternal, what + ": only the first and the last section may be a point (checkDocument rules this out).");
    }
    kernel::Interrupt interrupt(p.cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped(what); };

    // What the kernel cannot do (yet): reported, never approximated by another loft.
    const char* unsupported = nullptr;
    const bool anyPoint = sections.front().point.has_value() || sections.back().point.has_value();
    if (p.closed && anyPoint) unsupported = "a closed loft cannot have a point section";
    else if (p.closed && sections.size() < 3) unsupported = "a closed loft needs at least three sections";
    else if (p.guide == "rails" && p.ruled) unsupported = "rails shape the faces between the sections, a ruled loft has straight ones; switch ruled off";
    else if (p.guide == "rails" && p.closed) unsupported = "a closed loft along rails is not built yet";
    else if (p.guide == "centreLine" && p.ruled) unsupported = "a loft along a centre line has smooth faces; switch ruled off";
    else if (p.guide == "centreLine" && p.closed) unsupported = "a closed loft along a centre line is not built yet";
    if (unsupported) {
        out.problem = makeProblem(protocol::problem::kUnsupportedFeature, what + ": " + unsupported + ".", {f});
        return out;
    }

    try {
        Prepared prepared = prepare(sections, p, what);
        stopHere();
        if (prepared.problem) {
            out.problem = std::move(prepared.problem);
            return out;
        }
        std::vector<std::string> refs;
        for (const LoftSectionInput& s : sections) refs.push_back(s.ref);

        // The loops, each lofted on its own.
        BodyShape body;
        std::optional<double> exactVolume;
        if (p.guide == "rails") {
            const RailPlan plan = planRails(prepared.outer, p.rails, refs, what);
            stopHere();
            if (plan.problem) {
                out.problem = plan.problem;
                return out;
            }
            for (const int perGap : kRailSteps) {
                RailStations guided = railStations(prepared.outer, plan, perGap, what);
                stopHere();
                if (guided.problem) {
                    out.problem = std::move(guided.problem);
                    return out;
                }
                NamingPlan namingPlan = prepared.outerPlan;
                namingPlan.station = prepared.outerPlan.station * static_cast<std::size_t>(perGap + 1);
                body = thruSections(guided.stations, namingPlan, false, false, f, "", what, interrupt);
                stopHere();
                BRep_Builder builder;
                TopoDS_Compound sides;
                builder.MakeCompound(sides);
                for (const model::Named& face : body.faces)
                    if (face.name.starts_with(f + ":side:")) builder.Add(sides, face.shape);
                out.railDeviation = railDeviation(sides, plan, kDeviationSamples);
                out.sectionsPerGap = perGap;
                stopHere();
                if (out.railDeviation <= kRailTolerance) break;
            }
        } else if (p.guide == "centreLine") {
            body = alongCentreLine(prepared.outer, prepared.outerPlan, p, frame, "", what, interrupt);
        } else {
            body = thruSections(prepared.outer, prepared.outerPlan, p.ruled, p.closed, f, "", what, interrupt);
            if (!p.closed && (p.ruled || sections.size() == 2)) exactVolume = prismoidVolume(prepared.outer);
        }
        stopHere();
        for (std::size_t h = 0; h < prepared.holes.size(); ++h) {
            const std::string tag = ":hole" + std::to_string(h + 1);
            BodyShape hole = p.guide == "centreLine" ? alongCentreLine(prepared.holes[h], prepared.holePlans[h], p, frame, tag, what, interrupt)
                                                     : thruSections(prepared.holes[h], prepared.holePlans[h], p.ruled, p.closed, f, tag, what, interrupt);
            if (exactVolume) {
                const std::optional<double> holeVolume = prismoidVolume(prepared.holes[h]);
                exactVolume = holeVolume ? std::optional<double>(*exactVolume - *holeVolume) : std::nullopt;
            }
            CombineParams cp;
            cp.step = f;
            cp.targetId = f;
            cp.label = what + " (cutting a hole of the sections)";
            cp.toolWhat = "a hole of the sections";
            cp.cancelled = p.cancelled;
            CombineOutcome cut = combine(body, hole, CombineOp::Cut, cp);
            if (cut.problem) {
                out.problem = std::move(cut.problem);
                out.check = std::move(cut.check);
                return out;
            }
            body = std::move(*cut.body);
        }
        body.history.step = f;

        kernel::Expectation expect;
        // The lofted body is one solid; a body it is joined to or cut from may have several, and combine counts those.
        expect.solidCount = 1;
        if (exactVolume) {
            expect.volume = *exactVolume;
            expect.relativeTolerance = kVolumeTolerance;
        }
        if (prepared.holes.empty() && p.guide != "centreLine") {
            const std::size_t pieces = prepared.outerPlan.tokens.size();
            const std::size_t gaps = sections.size() - 1 + (p.closed ? 1 : 0);
            const int caps = p.closed ? 0 : (sections.front().point ? 0 : 1) + (sections.back().point ? 0 : 1);
            expect.faceCount = static_cast<int>(pieces * (p.ruled ? gaps : 1)) + caps;
        }
        ToolCheck checked = checkTool(body, expect, what, p.cancelled);
        out.check = checked.check;
        if (!checked.problem && !exactVolume) {
            std::vector<TopoDS_Shape> shapes;
            std::vector<gp_Pnt> points;
            for (const LoftStation& s : prepared.outer) {
                if (s.point) points.push_back(*s.point);
                else shapes.push_back(stationWire(s));
            }
            for (const LoftRail& r : p.rails) shapes.push_back(r.wire);
            if (!p.centreLine.IsNull()) shapes.push_back(p.centreLine);
            const double bound = boundVolume(shapes, points);
            if (checked.check.volume > bound) {
                auto problem = makeProblem(protocol::problem::kResultImplausible,
                                           what + ": the volume is " + exactText(checked.check.volume) + " mm^3, more than the " + exactText(bound) +
                                               " mm^3 of the space around its sections; the loft bulges out of them.");
                problem.values = std::map<std::string, double>{{"volume", checked.check.volume}, {"expectedVolume", bound}};
                checked.problem = std::move(problem);
            }
        }
        if (!checked.problem && p.guide == "rails" && out.railDeviation > kRailTolerance) {
            std::vector<std::string> rails;
            for (const LoftRail& r : p.rails) rails.push_back(r.name);
            checked.problem = makeProblem(protocol::problem::kResultImplausible,
                                          what + ": the loft runs " + exactText(out.railDeviation) + " mm beside its rails (" + joined(rails) + "), more than " +
                                              exactText(kRailTolerance) + " mm, also with " + std::to_string(kRailSteps.back()) + " intermediate sections per gap.",
                                          rails);
        }
        if (checked.problem) {
            frameFailed = checked.problem->code == protocol::problem::kResultInvalid || checked.problem->code == protocol::problem::kResultImplausible;
            out.problem = std::move(checked.problem);
            return out;
        }
        out.body = std::move(body);
    } catch (const EngineError&) {
        throw;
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

LoftOutcome loftSections(const std::vector<LoftSectionInput>& sections, const LoftParams& p, const std::string& what) {
    bool frameFailed = false;
    LoftOutcome first = loftWith(PathFrame::Corrected, sections, p, what, frameFailed);
    if (!first.problem || !frameFailed || p.guide != "centreLine") return first;
    LoftOutcome second = loftWith(PathFrame::Steady, sections, p, what, frameFailed);
    // The first finding stays when neither frame gives a sound loft.
    return second.problem ? std::move(first) : std::move(second);
}

} // namespace hc::features
