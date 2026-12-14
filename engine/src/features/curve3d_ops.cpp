#include "features/curve3d_ops.hpp"

#include "features/feature.hpp"
#include "features/problem_reason.hpp"
#include "kernel/interrupt.hpp"
#include "model/shape_tools.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAlgoAPI_Section.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRepOffsetAPI_NormalProjection.hxx>
#include <BRepProj_Projection.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <GCPnts_AbscissaPoint.hxx>
#include <GCPnts_TangentialDeflection.hxx>
#include <GCPnts_UniformAbscissa.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <NCollection_HArray1.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Vertex.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <map>
#include <unordered_map>

namespace hc::features::curve3d {

namespace {

// The display polyline: within this distance and angle of the curve, at most this many points a piece.
constexpr double kDisplayDeflectionMm = 0.01;
constexpr double kDisplayAngleRad = 3.0 * M_PI / 180.0;
constexpr int kMaxDisplayPoints = 2000;

// a before b by x, then y, then z (places closer than kPointTolMm in a coordinate count as equal in it).
bool before(const gp_Pnt& a, const gp_Pnt& b) {
    if (std::abs(a.X() - b.X()) > kPointTolMm) return a.X() < b.X();
    if (std::abs(a.Y() - b.Y()) > kPointTolMm) return a.Y() < b.Y();
    if (std::abs(a.Z() - b.Z()) > kPointTolMm) return a.Z() < b.Z();
    return false;
}

struct Ends {
    gp_Pnt start, end;
    double tolerance = 0.0;
};

// The ends of an edge in the direction it is oriented.
std::optional<Ends> endsOf(const TopoDS_Edge& edge) {
    TopoDS_Vertex v0, v1;
    TopExp::Vertices(edge, v0, v1, true);
    if (v0.IsNull() || v1.IsNull()) return std::nullopt;
    return Ends{BRep_Tool::Pnt(v0), BRep_Tool::Pnt(v1), std::max(BRep_Tool::Tolerance(v0), BRep_Tool::Tolerance(v1))};
}

gp_Pnt middleOf(const TopoDS_Edge& edge) {
    const BRepAdaptor_Curve c(edge);
    return c.Value((c.FirstParameter() + c.LastParameter()) / 2.0);
}

// An edge with a length that the kernel calls valid.
bool usable(const TopoDS_Edge& edge) {
    if (edge.IsNull() || BRep_Tool::Degenerated(edge) || !endsOf(edge)) return false;
    try {
        const BRepAdaptor_Curve c(edge);
        if (GCPnts_AbscissaPoint::Length(c) <= kPointTolMm) return false;
    } catch (const Standard_Failure&) {
        return false;
    }
    return BRepCheck_Analyzer(edge).IsValid();
}

// Gives pieces that share a name #1, #2 ... by the position of their middle; a name that only one piece has stays as it is.
void numberPieces(std::vector<Curve3dPiece>& pieces) {
    std::map<std::string, std::vector<std::size_t>> byName;
    for (std::size_t i = 0; i < pieces.size(); ++i) byName[pieces[i].name].push_back(i);
    for (auto& [name, list] : byName) {
        if (list.size() < 2) continue;
        std::vector<std::pair<gp_Pnt, std::size_t>> mids;
        for (std::size_t i : list) mids.emplace_back(middleOf(pieces[i].edge), i);
        std::stable_sort(mids.begin(), mids.end(), [](const auto& a, const auto& b) { return before(a.first, b.first); });
        for (std::size_t k = 0; k < mids.size(); ++k) pieces[mids[k].second].name = name + "#" + std::to_string(k + 1);
    }
}

// A planar face of the plane that reaches over the box of `other` (and over the plane's own origin), with a margin.
TopoDS_Face planeFaceOver(const gp_Pln& plane, const TopoDS_Shape& other) {
    Bnd_Box box;
    BRepBndLib::Add(other, box);
    double u0 = 0, u1 = 0, v0 = 0, v1 = 0;
    if (!box.IsVoid()) {
        double x0, y0, z0, x1, y1, z1;
        box.Get(x0, y0, z0, x1, y1, z1);
        const gp_Pnt o = plane.Location();
        const gp_Dir xd = plane.XAxis().Direction(), yd = plane.YAxis().Direction();
        bool first = true;
        for (int i = 0; i < 8; ++i) {
            const gp_Vec d(gp_Pnt(i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0).XYZ() - o.XYZ());
            const double u = d.Dot(gp_Vec(xd)), v = d.Dot(gp_Vec(yd));
            if (first) {
                u0 = u1 = u;
                v0 = v1 = v;
                first = false;
            }
            u0 = std::min(u0, u), u1 = std::max(u1, u);
            v0 = std::min(v0, v), v1 = std::max(v1, v);
        }
    }
    const double margin = 1.0 + 0.1 * std::max(u1 - u0, v1 - v0);
    return BRepBuilderAPI_MakeFace(plane, u0 - margin, u1 + margin, v0 - margin, v1 + margin).Face();
}

TopoDS_Compound compoundOf(const std::vector<NamedFace>& faces) {
    TopoDS_Compound c;
    BRep_Builder b;
    b.MakeCompound(c);
    for (const NamedFace& f : faces) b.Add(c, f.face);
    return c;
}

// The faces of one side as they go into the section, with their names: a plane becomes one face named "plane".
std::vector<NamedFace> facesOf(const Surface& s, const TopoDS_Shape& other) {
    if (s.plane) return {{"plane", planeFaceOver(*s.plane, other)}};
    return s.faces;
}

// The name of the face of `faces` an edge of the section came from. The kernel names it for every edge it made by cutting; an edge that is an
// edge of the face already (the seam of a cylinder lying in the plane) has no such record, so the face it lies on is found by its middle; when
// it lies on several (an edge between two faces), the first name in order, so the name is the same at every rebuild. "?" when none is found.
template <class HasAncestor>
std::string ancestorName(const std::vector<NamedFace>& faces, const TopoDS_Edge& edge, const HasAncestor& has) {
    for (const NamedFace& f : faces)
        if (has(f.face)) return f.name;
    const TopoDS_Vertex middle = BRepBuilderAPI_MakeVertex(middleOf(edge)).Vertex();
    const double tol = std::max(BRep_Tool::Tolerance(edge), Precision::Confusion()) * 10.0;
    std::string best;
    for (const NamedFace& f : faces) {
        BRepExtrema_DistShapeShape dist(middle, f.face);
        if (dist.IsDone() && dist.Value() <= tol && (best.empty() || f.name < best)) best = f.name;
    }
    return best.empty() ? "?" : best;
}

// Which piece ends lie close together: a grid of cells twice the tolerance wide, so two ends within the tolerance of each other are in the
// same cell or in neighbouring ones. The caller checks the distance.
class EndGrid {
public:
    explicit EndGrid(double tolerance) : cell_(2.0 * tolerance) {}

    void add(const gp_Pnt& p, std::size_t link) { cells_[keyOf(p.X(), p.Y(), p.Z())].push_back(link); }

    // The pieces with an end in the cells around p, each once, in ascending order.
    std::vector<std::size_t> near(const gp_Pnt& p) const {
        std::vector<std::size_t> out;
        const Key k = keyOf(p.X(), p.Y(), p.Z());
        for (long long dx = -1; dx <= 1; ++dx)
            for (long long dy = -1; dy <= 1; ++dy)
                for (long long dz = -1; dz <= 1; ++dz) {
                    const auto it = cells_.find({k.x + dx, k.y + dy, k.z + dz});
                    if (it != cells_.end()) out.insert(out.end(), it->second.begin(), it->second.end());
                }
        std::sort(out.begin(), out.end());
        out.erase(std::unique(out.begin(), out.end()), out.end());
        return out;
    }

private:
    struct Key {
        long long x, y, z;
        bool operator==(const Key& o) const { return x == o.x && y == o.y && z == o.z; }
    };
    struct KeyHash {
        std::size_t operator()(const Key& k) const {
            return static_cast<std::size_t>(static_cast<unsigned long long>(k.x) * 73856093ULL ^ static_cast<unsigned long long>(k.y) * 19349663ULL ^
                                            static_cast<unsigned long long>(k.z) * 83492791ULL);
        }
    };
    Key keyOf(double x, double y, double z) const {
        // Coordinates are model lengths (a few thousand mm at most); the clamp only keeps a broken value from overflowing the cell number.
        const auto cell = [&](double v) { return static_cast<long long>(std::floor(std::clamp(v / cell_, -4.0e15, 4.0e15))); };
        return {cell(x), cell(y), cell(z)};
    }

    double cell_;
    std::unordered_map<Key, std::vector<std::size_t>, KeyHash> cells_;
};

Outcome failed(protocol::Problem p) {
    Outcome out;
    out.problem = std::move(p);
    return out;
}

Outcome madeOf(std::vector<Curve3dPiece> pieces, const CancelCheck& cancelled, const std::string& what) {
    numberPieces(pieces);
    Outcome out;
    out.curve = ordered(std::move(pieces), cancelled, what);
    return out;
}

// The unit tangent of an edge at its start, in the direction it is oriented.
std::optional<gp_Vec> startTangent(const TopoDS_Edge& edge) {
    const BRepAdaptor_Curve c(edge);
    const bool reversed = edge.Orientation() == TopAbs_REVERSED;
    gp_Pnt p;
    gp_Vec d;
    c.D1(reversed ? c.LastParameter() : c.FirstParameter(), p, d);
    if (reversed) d.Reverse();
    if (d.Magnitude() <= Precision::Confusion()) return std::nullopt;
    return d.Normalized();
}

} // namespace

Made ordered(std::vector<Curve3dPiece> pieces, const CancelCheck& cancelled, const std::string& what) {
    struct Link {
        Curve3dPiece piece;
        Ends ends;
        // How many piece ends (of all pieces, both ends of this one included) lie within the tolerance of each end. Worked out once, so a
        // plate with hundreds of holes is no quadratic search; the numbers follow the ends when a piece is turned.
        int degreeStart = 0, degreeEnd = 0;
        bool used = false;
    };
    std::vector<Link> links;
    double tol = Precision::Confusion();
    for (Curve3dPiece& p : pieces) {
        const std::optional<Ends> e = endsOf(p.edge);
        if (!e) continue;
        tol = std::max(tol, e->tolerance);
        links.push_back({std::move(p), *e});
    }
    const auto meets = [&](const gp_Pnt& a, const gp_Pnt& b) { return a.Distance(b) <= tol; };

    EndGrid grid(tol);
    for (std::size_t i = 0; i < links.size(); ++i) {
        grid.add(links[i].ends.start, i);
        grid.add(links[i].ends.end, i);
    }
    for (std::size_t i = 0; i < links.size(); ++i) {
        if (i % 256 == 0) throwIfCancelled(cancelled, what);
        const auto degreeAt = [&](const gp_Pnt& p) {
            int n = 0;
            for (const std::size_t j : grid.near(p)) n += (meets(p, links[j].ends.start) ? 1 : 0) + (meets(p, links[j].ends.end) ? 1 : 0);
            return n;
        };
        links[i].degreeStart = degreeAt(links[i].ends.start);
        links[i].degreeEnd = degreeAt(links[i].ends.end);
    }
    const auto turned = [](Link& l) {
        l.piece.edge = TopoDS::Edge(l.piece.edge.Reversed());
        std::swap(l.ends.start, l.ends.end);
        std::swap(l.degreeStart, l.degreeEnd);
    };

    Made out;
    for (;;) {
        throwIfCancelled(cancelled, what);
        // The start of the next chain: the first free end (an end no other piece meets) by position; without one only closed chains are left,
        // and the chain starts at the first unused end by position.
        std::optional<std::size_t> first;
        bool atStart = true;
        bool open = false;
        gp_Pnt best;
        for (std::size_t i = 0; i < links.size(); ++i) {
            if (links[i].used) continue;
            for (const bool s : {true, false}) {
                const gp_Pnt& p = s ? links[i].ends.start : links[i].ends.end;
                const bool free = (s ? links[i].degreeStart : links[i].degreeEnd) == 1;
                if (!first || (free && !open) || (free == open && before(p, best))) {
                    first = i;
                    atStart = s;
                    open = free;
                    best = p;
                }
            }
        }
        if (!first) break;
        Link& head = links[*first];
        if (!atStart) turned(head);
        head.used = true;
        const gp_Pnt chainStart = head.ends.start;
        out.starts.push_back(out.pieces.size());
        out.pieces.push_back(head.piece);
        gp_Pnt at = head.ends.end;
        int atDegree = head.degreeEnd;
        bool closed = meets(at, chainStart) && !open;
        while (!closed) {
            // Where three or more ends meet, the chain ends: nothing is chosen.
            if (atDegree != 2) break;
            std::optional<std::size_t> next;
            for (const std::size_t i : grid.near(at)) {
                if (links[i].used) continue;
                if (meets(at, links[i].ends.start) || meets(at, links[i].ends.end)) {
                    next = i;
                    break;
                }
            }
            if (!next) break;
            Link& l = links[*next];
            if (!meets(at, l.ends.start)) turned(l);
            l.used = true;
            out.pieces.push_back(l.piece);
            at = l.ends.end;
            atDegree = l.degreeEnd;
            if (meets(at, chainStart)) closed = true;
        }
        ++out.chains;
        out.closed = out.chains == 1 && closed;
    }
    if (out.chains > 1) out.closed = false;
    return out;
}

std::vector<std::string> linkPieceNames(const std::string& step, const std::vector<LinkSource>& links) {
    std::vector<std::string> sources;
    for (const LinkSource& l : links) sources.push_back(!l.curve3d.empty() ? l.name : l.sketch.empty() ? l.name : l.sketch + "/" + l.name);
    std::vector<std::string> names;
    for (std::size_t i = 0; i < links.size(); ++i) {
        const bool shared = !links[i].body.empty() && std::count(sources.begin(), sources.end(), sources[i]) > 1;
        names.push_back(step + ":e:" + (shared ? links[i].body + "/" : std::string()) + sources[i]);
    }
    return names;
}

Outcome intersect(const Surface& a, const Surface& b, const std::string& step, const std::string& what, const CancelCheck& cancelled) {
    kernel::Interrupt interrupt(cancelled);
    try {
        // A plane reaches over the other side: its faces, or the box of the model origin when both are planes (the document check refuses that).
        const TopoDS_Shape bShape = b.plane ? TopoDS_Shape(compoundOf(facesOf(a, TopoDS_Shape()))) : TopoDS_Shape(compoundOf(b.faces));
        const std::vector<NamedFace> facesA = facesOf(a, bShape);
        const TopoDS_Compound shapeA = compoundOf(facesA);
        const std::vector<NamedFace> facesB = facesOf(b, shapeA);
        const TopoDS_Compound shapeB = compoundOf(facesB);

        BRepAlgoAPI_Section section(shapeA, shapeB, false);
        // The bodies must stay as they are: without this the kernel writes larger tolerances into the faces it is given.
        section.SetNonDestructive(true);
        section.ComputePCurveOn1(false);
        section.Approximation(true);
        section.Build(interrupt.range());
        interrupt.throwIfStopped(what);
        if (!section.IsDone() || section.HasErrors())
            return failed(makeProblem(protocol::problem::kKernelFailed, what + ": the kernel could not intersect the two surfaces.", {step}));

        std::vector<Curve3dPiece> pieces;
        for (TopExp_Explorer e(section.Shape(), TopAbs_EDGE); e.More(); e.Next()) {
            interrupt.throwIfStopped(what);
            const TopoDS_Edge edge = TopoDS::Edge(e.Current());
            if (!usable(edge)) continue;
            const std::string na = ancestorName(facesA, edge, [&](const TopoDS_Face& f) {
                TopoDS_Shape found;
                return section.HasAncestorFaceOn1(edge, found) && found.IsSame(f);
            });
            const std::string nb = ancestorName(facesB, edge, [&](const TopoDS_Face& f) {
                TopoDS_Shape found;
                return section.HasAncestorFaceOn2(edge, found) && found.IsSame(f);
            });
            pieces.push_back({step + ":x:" + na + "+" + nb, edge});
        }
        if (pieces.empty())
            return failed(withReason(makeProblem(protocol::problem::kCurve3dEmpty, what + ": the two surfaces do not meet, so there is no curve where they cut each other.", {step}),
                                     "surfaces_miss"));
        return madeOf(std::move(pieces), cancelled, what);
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        return failed(makeProblem(protocol::problem::kKernelFailed, what + ": the kernel could not intersect the two surfaces (" + model::detail::describeFailure() + ").", {step}));
    }
}

Outcome project(const std::vector<Source>& sources, const std::vector<NamedFace>& faces, bool alongSketch, const std::string& step, const std::string& what,
                const CancelCheck& cancelled) {
    kernel::Interrupt interrupt(cancelled);
    const TopoDS_Compound target = compoundOf(faces);
    std::vector<Curve3dPiece> pieces;
    // Which source each piece comes from, to keep its direction.
    std::map<std::string, const Source*> sourceOf;
    for (const Source& s : sources) {
        interrupt.throwIfStopped(what);
        const std::string name = step + ":p:" + s.name;
        sourceOf[name] = &s;
        std::vector<TopoDS_Edge> found;
        try {
            if (alongSketch) {
                const TopoDS_Wire wire = BRepBuilderAPI_MakeWire(s.edge).Wire();
                BRepProj_Projection projection(wire, target, s.normal);
                if (projection.IsDone())
                    for (; projection.More(); projection.Next())
                        for (TopExp_Explorer e(projection.Current(), TopAbs_EDGE); e.More(); e.Next()) found.push_back(TopoDS::Edge(e.Current()));
            } else {
                BRepOffsetAPI_NormalProjection projection(target);
                projection.Add(s.edge);
                projection.SetLimit(true);
                projection.Build();
                if (projection.IsDone())
                    for (TopExp_Explorer e(projection.Projection(), TopAbs_EDGE); e.More(); e.Next()) found.push_back(TopoDS::Edge(e.Current()));
            }
        } catch (const Standard_Failure&) {
            // The kernel finds no projection of this curve onto the faces (its lines miss them): nothing from it.
            found.clear();
        }
        for (const TopoDS_Edge& edge : found)
            if (usable(edge)) pieces.push_back({name, edge});
    }
    interrupt.throwIfStopped(what);
    if (pieces.empty())
        return failed(withReason(makeProblem(protocol::problem::kCurve3dEmpty, what + ": the curves miss every face they are projected onto.", {step}), "projection_misses"));

    // Remember where each piece came from before the numbering changes its name.
    std::vector<const Source*> from;
    for (const Curve3dPiece& p : pieces) from.push_back(sourceOf[p.name]);
    numberPieces(pieces);
    std::map<std::string, const Source*> sourceOfPiece;
    for (std::size_t i = 0; i < pieces.size(); ++i) sourceOfPiece[pieces[i].name] = from[i];

    Made made = ordered(std::move(pieces), cancelled, what);
    // Every chain keeps the direction of the source curve of its first piece: the tangent there against the source's tangent at the nearest
    // point, both seen along the sketch normal.
    std::vector<Curve3dPiece> out;
    // The chains as ordered() cut them: two chains that meet at a point where three or more ends come together touch end to end there, so
    // the gap between pieces cannot tell where one chain stops and the next starts.
    std::vector<std::vector<Curve3dPiece>> chains;
    for (std::size_t c = 0; c < made.starts.size(); ++c) {
        const std::size_t first = made.starts[c], last = c + 1 < made.starts.size() ? made.starts[c + 1] : made.pieces.size();
        chains.emplace_back(made.pieces.begin() + static_cast<std::ptrdiff_t>(first), made.pieces.begin() + static_cast<std::ptrdiff_t>(last));
    }
    for (std::vector<Curve3dPiece>& chain : chains) {
        throwIfCancelled(cancelled, what);
        if (chain.empty()) continue;
        const Source* src = sourceOfPiece[chain.front().name];
        bool flip = false;
        try {
            const std::optional<gp_Vec> t = startTangent(chain.front().edge);
            const auto e = endsOf(chain.front().edge);
            if (src && t && e) {
                const BRepAdaptor_Curve sc(src->edge);
                // The nearest point of the source curve, sampled finely enough to tell the direction there.
                double bestParam = sc.FirstParameter(), bestDist = 1e300;
                const gp_Vec n(src->normal);
                const auto flat = [&](const gp_Pnt& p) { const gp_Vec v(p.XYZ()); return alongSketch ? gp_Pnt((v - n * v.Dot(n)).XYZ()) : p; };
                const gp_Pnt target0 = flat(e->start);
                for (int k = 0; k <= 256; ++k) {
                    const double u = sc.FirstParameter() + (sc.LastParameter() - sc.FirstParameter()) * k / 256.0;
                    const double d = flat(sc.Value(u)).Distance(target0);
                    if (d < bestDist) bestDist = d, bestParam = u;
                }
                gp_Pnt p;
                gp_Vec d;
                sc.D1(bestParam, p, d);
                if (src->edge.Orientation() == TopAbs_REVERSED) d.Reverse();
                gp_Vec tf = *t;
                if (alongSketch) {
                    tf -= n * tf.Dot(n);
                    d -= n * d.Dot(n);
                }
                flip = tf.Dot(d) < 0.0;
            }
        } catch (const Standard_Failure&) {
            flip = false;
        }
        if (flip) {
            std::reverse(chain.begin(), chain.end());
            for (Curve3dPiece& p : chain) p.edge = TopoDS::Edge(p.edge.Reversed());
        }
        for (Curve3dPiece& p : chain) out.push_back(std::move(p));
    }
    made.pieces = std::move(out);
    Outcome result;
    result.curve = std::move(made);
    return result;
}

Outcome throughPoints(const std::vector<gp_Pnt>& points, bool closed, const std::string& step, const std::string& what) {
    for (std::size_t i = 0; i < points.size(); ++i)
        for (std::size_t j = i + 1; j < points.size(); ++j)
            if (points[i].Distance(points[j]) <= kPointTolMm)
                return failed(withReason(makeProblem(protocol::problem::kReferenceUnsuitable,
                                                     what + ": points " + std::to_string(i + 1) + " and " + std::to_string(j + 1) + " lie in one place, so no curve runs through them in order.",
                                                     {step}),
                                         "curve3d_points_coincide", {{"first", static_cast<double>(i + 1)}, {"second", static_cast<double>(j + 1)}}));
    try {
        occ::handle<NCollection_HArray1<gp_Pnt>> array = new NCollection_HArray1<gp_Pnt>(1, static_cast<int>(points.size()));
        for (std::size_t i = 0; i < points.size(); ++i) array->SetValue(static_cast<int>(i) + 1, points[i]);
        GeomAPI_Interpolate interpolate(array, closed, kPointTolMm);
        interpolate.Perform();
        if (!interpolate.IsDone()) return failed(makeProblem(protocol::problem::kKernelFailed, what + ": the kernel could not lay a smooth curve through the points.", {step}));
        const TopoDS_Edge edge = BRepBuilderAPI_MakeEdge(interpolate.Curve()).Edge();
        if (!usable(edge)) return failed(makeProblem(protocol::problem::kKernelFailed, what + ": the curve through the points is not valid.", {step}));
        Outcome out;
        out.curve = Made{{{step + ":s", edge}}, 1, closed, {0}};
        return out;
    } catch (const Standard_Failure&) {
        return failed(makeProblem(protocol::problem::kKernelFailed, what + ": the kernel could not lay a smooth curve through the points (" + model::detail::describeFailure() + ").", {step}));
    }
}

protocol::Curve3dShape shapeOf(const Made& made) {
    protocol::Curve3dShape out;
    out.chains = made.chains;
    out.closed = made.closed;
    out.length = 0.0;
    for (const Curve3dPiece& piece : made.pieces) {
        const BRepAdaptor_Curve c(piece.edge);
        const double f = c.FirstParameter(), l = c.LastParameter();
        std::vector<gp_Pnt> points;
        out.length += GCPnts_AbscissaPoint::Length(c);
        const GCPnts_TangentialDeflection sampled(c, f, l, kDisplayAngleRad, kDisplayDeflectionMm, 2);
        if (sampled.NbPoints() >= 2 && sampled.NbPoints() <= kMaxDisplayPoints) {
            for (int i = 1; i <= sampled.NbPoints(); ++i) points.push_back(sampled.Value(i));
        } else {
            const GCPnts_UniformAbscissa uniform(c, kMaxDisplayPoints, f, l);
            if (uniform.IsDone())
                for (int i = 1; i <= uniform.NbPoints(); ++i) points.push_back(c.Value(uniform.Parameter(i)));
        }
        if (points.size() < 2) points = {c.Value(f), c.Value(l)};
        if (piece.edge.Orientation() == TopAbs_REVERSED) std::reverse(points.begin(), points.end());
        protocol::Curve3dPiece p;
        p.name = piece.name;
        for (const gp_Pnt& q : points) {
            protocol::Vec3 v;
            v.x = q.X();
            v.y = q.Y();
            v.z = q.Z();
            p.points.push_back(v);
        }
        out.pieces.push_back(std::move(p));
    }
    return out;
}

} // namespace hc::features::curve3d
