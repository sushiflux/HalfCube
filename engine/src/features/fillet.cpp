// The fillet step of the timeline: edges of one body rounded, in sets that each have their own radius. The body keeps
// its id and is changed in place (features/modify_body.hpp, the seam every kind that changes a body shares): the edges are found by their
// persistent names as sets, the kernel call below rounds them, the names are carried onto the result (every part the operation left keeps
// its name, the fillet faces get role names), the result is checked, and the body is published again.
//
// The kernel is BRepFilletAPI_MakeFillet. Every edge goes in with Add(E), and the radius is then set on every edge of its chain (the
// contour) with SetRadius: a constant radius as one number, a variable radius as support points along each edge (SetRadius with an
// array of (position, radius), the same as Add(UandR, E)). A Law_Function is never used.
//
// What OCCT does that the user must know:
//   - A fillet always follows the chain of edges that continue each other smoothly (the contour): one edge of a slot rounds all four.
//     There is no option to stop it. A chain has ONE radius law, so a chain whose edges two sets name is refused (fillet_chain_shared).
//   - A variable radius runs along the chain by its length. The kernel interpolates smoothly between the radii it is given and keeps the
//     radius flat at both ends of the chain (Law_Interpol with zero slopes in ChFiDS_FilSpine), so "linear" from 2 to 5 on one edge is an
//     S-shaped change from 2 to 5, not a straight one. Where a chain has several edges, every edge gets the radii at its own ends (and the
//     support points inside it), so the change follows the whole chain.
//   - The start of a chain is the end reached by walking back from the start of the first edge of the set on it, and on a closed chain the
//     start of that edge, in the direction the edge runs (naming/edge_direction.hpp), so it stays the same when the model is edited; the
//     dialog can reverse the radius law instead of the chain. The kernel starts its chain the same way but takes the edge along its curve
//     (ChFi3d_FilBuilder::Add stores it FORWARD), so where the edge runs against its curve the law is turned round (turnedLaw).
//   - A closed chain has one point that is its start and its end, so a variable radius there needs the same radius at both
//     (fillet_loop_radius); the kernel would silently put the start radius at the end otherwise.
//   - It reports success for some results that are not fillets: every result is checked by BRepCheck_Analyzer, and here also against the
//     number of faces (a fillet never swallows a face), the direction of the volume (rounding convex edges takes material away, concave
//     edges add it, F9) and the tolerances: where its surfaces do not meet it widens the tolerance of an edge or a corner over the gap,
//     and the analyzer, which measures with those tolerances, then finds nothing wrong (kGapMm).
//   - "Full round" (a radius of half the width of a face, F11c) and radii that overlap on a face (F11b) fail in the kernel (faulty
//     vertices); they are fillet_failed, never a fillet of a different radius.
//   - Three rounded edges at one corner make a corner face (named <step>:corner:<vertex name>); the faces of the fillets are named
//     <step>:fillet:<edge name>, also for the edges the chain took along (their own names).
//
// Measured against the formulas (engine/tests/unit/features/fillet_test.cpp): one vertical edge of a 60 x 40 x 10 box and all twelve
// edges to 1e-12 relative, a cylinder's top edge by Pappus, a slot's loop from one edge.
#include "features/feature.hpp"
#include "features/fillet_room.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/modify_body.hpp"
#include "features/problem_reason.hpp"
#include "features/tolerance_keeper.hpp"
#include "kernel/curve_length.hpp"
#include "kernel/shape_check.hpp"
#include "model/document.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepTools.hxx>
#include <BRep_Tool.hxx>
#include <Geom_Surface.hxx>
#include <ChFi3d.hxx>
#include <NCollection_Array1.hxx>
#include <NCollection_IndexedDataMap.hxx>
#include <NCollection_List.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Pnt2d.hxx>

#include <algorithm>
#include <cmath>
#include <limits>
#include <map>
#include <memory>
#include <optional>
#include <set>
#include <string>
#include <type_traits>
#include <unordered_map>
#include <utility>
#include <variant>
#include <vector>

namespace hc::features {

namespace {

// The smallest radius the kernel rounds reliably: its own tolerance is 1e-7 mm, and a radius of a micrometre is no fillet anyone draws. The
// app's twin is MIN_FILLET_RADIUS_MM in app/src/document/kinds/fillet.ts.
constexpr double kMinRadiusMm = 1e-3;

// The widest gap (mm) a fillet may leave between its surfaces, as the largest tolerance of the result. The kernel computes the surfaces to 1e-4
// and the fillets it gets right stay within some thousandths; a tolerance beyond this covers surfaces that miss each other. A body that came
// with a larger one may keep it.
constexpr double kGapMm = 0.01;

// The chains of one set that are tried alone to name the one that fails. Each is a build of its own.
constexpr std::size_t kMostChainsTried = 8;

// Two radii closer than this are one radius (mm): the start and the end of a closed chain.
constexpr double kSameRadiusMm = 1e-9;

// The radius law of a set: knots (t, radius) along the chain, t from 0 (its start) to 1 (its end) by length, the first at 0 and the last at
// 1, t increasing. Between two knots the radii given to the kernel are on the straight line between them; the kernel then interpolates
// smoothly through all of them.
struct SetLaw {
    double radius = 0.0;  // mm, the set's radius (the start of a variable one)
    bool variable = false;
    std::vector<std::pair<double, double>> knots;

    double at(double t) const {
        if (t <= knots.front().first) return knots.front().second;
        for (std::size_t i = 1; i < knots.size(); ++i) {
            const auto& [t1, r1] = knots[i];
            if (t > t1) continue;
            const auto& [t0, r0] = knots[i - 1];
            return t1 - t0 <= 0.0 ? r1 : r0 + (r1 - r0) * (t - t0) / (t1 - t0);
        }
        return knots.back().second;
    }
};

SetLaw lawOf(const protocol::FilletSet& set, const std::string& where) {
    SetLaw law;
    law.radius = model::lengthValue(set.radius, where + ".radius");
    if (!set.variable) {
        law.knots = {{0.0, law.radius}, {1.0, law.radius}};
        return law;
    }
    law.variable = true;
    std::visit(
        [&](const auto& v) {
            using V = std::decay_t<decltype(v)>;
            if constexpr (std::is_same_v<V, protocol::FilletLinearRadius>) {
                law.knots = {{0.0, law.radius}, {1.0, model::lengthValue(v.end, where + ".variable.end")}};
            } else {
                // The set's radius holds at 0 and at 1 unless a point is given there (the protocol's rule).
                if (v.points.empty() || v.points.front().at > 0.0) law.knots.emplace_back(0.0, law.radius);
                for (std::size_t k = 0; k < v.points.size(); ++k)
                    law.knots.emplace_back(v.points[k].at, model::lengthValue(v.points[k].radius, where + ".variable.points[" + std::to_string(k) + "].radius"));
                if (v.points.empty() || v.points.back().at < 1.0) law.knots.emplace_back(1.0, law.radius);
            }
        },
        *set.variable);
    return law;
}

protocol::Problem setProblem(const char* code, const std::string& text, const std::string& step, std::size_t set) {
    protocol::Problem p = makeProblem(code, text, {step});
    p.values = std::map<std::string, double>{{"set", static_cast<double>(set + 1)}};
    return p;
}

protocol::Problem failedProblem(const std::string& what, const std::string& step, const std::string& text, const SetLaw& law, std::size_t set) {
    protocol::Problem p = makeProblem(protocol::problem::kFilletFailed, what + ": " + text, {step});
    p.values = std::map<std::string, double>{{"radius", law.radius}, {"set", static_cast<double>(set + 1)}};
    return p;
}

using ShapeIndex = std::unordered_map<TopoDS_Shape, const model::Named*, TopTools_ShapeMapHasher, TopTools_ShapeMapHasher>;
using EdgeFaces = NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher>;

ShapeIndex indexOf(const std::vector<model::Named>& parts) {
    ShapeIndex out;
    for (const model::Named& p : parts) out.emplace(p.shape, &p);
    return out;
}

// The different faces an edge lies on (a seam lies twice on one face, a free edge on one).
std::vector<TopoDS_Face> facesOf(const TopoDS_Edge& edge, const EdgeFaces& ancestors) {
    std::vector<TopoDS_Face> faces;
    if (!ancestors.Contains(edge)) return faces;
    for (const TopoDS_Shape& s : ancestors.FindFromKey(edge)) {
        const bool seen = std::any_of(faces.begin(), faces.end(), [&](const TopoDS_Face& f) { return f.IsSame(s); });
        if (!seen) faces.push_back(TopoDS::Face(s));
    }
    return faces;
}

double edgeLength(const TopoDS_Edge& edge) {
    return kernel::curveLength(BRepAdaptor_Curve(edge));
}

// What one builder holds: the contours it made, each with the set it was made for.
struct Contours {
    std::vector<std::size_t> set;            // set[c - 1]: the set of the contour c
    std::vector<const model::Named*> first;  // first[c - 1]: the edge of the set the contour c was started with
};

// Puts the edges of set s into the builder. An edge whose chain the set has already is skipped; an edge on the chain of another set, an
// edge that does not lie between two different faces and an edge the kernel takes no chain from are refused with a problem.
std::optional<protocol::Problem> addSet(BRepFilletAPI_MakeFillet& mk, std::size_t s, const std::vector<const model::Named*>& edges, const SetLaw& law,
                                        const EdgeFaces& ancestors, Contours& contours, const std::string& step, const std::string& what) {
    for (const model::Named* named : edges) {
        const TopoDS_Edge edge = TopoDS::Edge(named->shape);
        if (const int taken = mk.Contour(edge); taken != 0) {
            const std::size_t other = contours.set[static_cast<std::size_t>(taken - 1)];
            if (other == s) continue;
            protocol::Problem p = makeProblem(protocol::problem::kFilletChainShared,
                                              what + ": the edge \"" + named->name + "\" of set " + std::to_string(s + 1) + " lies on the same chain of smooth edges as an edge of set " +
                                                  std::to_string(other + 1) + ". A fillet always rounds the whole chain of an edge with one radius: put the edges of the chain into one set.",
                                              {step});
            p.values = std::map<std::string, double>{{"set", static_cast<double>(s + 1)}, {"otherSet", static_cast<double>(other + 1)}};
            return p;
        }
        const std::vector<TopoDS_Face> faces = facesOf(edge, ancestors);
        if (faces.size() != 2 || BRep_Tool::Degenerated(edge))
            return setProblem(protocol::problem::kFilletEdgeUnsuitable,
                              what + ": the edge \"" + named->name + "\" of set " + std::to_string(s + 1) + " does not lie between two different faces (it lies on " +
                                  std::to_string(faces.size()) + "), so there is no corner to round.",
                              step, s);
        try {
            mk.Add(edge);
        } catch (const Standard_Failure&) {
            return failedProblem(what, step, "the kernel refused the edge \"" + named->name + "\" of set " + std::to_string(s + 1) + " (" + model::detail::describeFailure() + ").", law, s);
        }
        if (mk.Contour(edge) == 0)
            return setProblem(protocol::problem::kFilletEdgeUnsuitable,
                              what + ": the kernel takes no chain from the edge \"" + named->name + "\" of set " + std::to_string(s + 1) +
                                  "; its two faces meet smoothly there, so there is no corner to round.",
                              step, s);
        contours.set.resize(static_cast<std::size_t>(mk.NbContours()), s);
        contours.first.resize(static_cast<std::size_t>(mk.NbContours()), named);
    }
    return std::nullopt;
}

// The law along the kernel's chain when its first edge runs against its curve: the kernel then walks the chain the other way round. On an
// open chain t becomes 1 - t. On a closed one both start at the first edge, at its two ends: firstEnd is the kernel's t where that edge
// ends, which is where the law starts.
SetLaw turnedLaw(const SetLaw& law, bool closed, double firstEnd) {
    SetLaw out = law;
    out.knots.clear();
    if (!closed) {
        for (auto k = law.knots.rbegin(); k != law.knots.rend(); ++k) out.knots.emplace_back(1.0 - k->first, k->second);
        return out;
    }
    const double seam = law.at(firstEnd);
    for (const auto& [t, radius] : law.knots) {
        double at = firstEnd - t;
        if (at < 0.0) at += 1.0;
        if (at > 0.0 && at < 1.0) out.knots.emplace_back(at, radius);
    }
    std::sort(out.knots.begin(), out.knots.end());
    // The start and the end of the law are one place.
    out.knots.erase(std::unique(out.knots.begin(), out.knots.end(), [](const auto& a, const auto& b) { return b.first - a.first < 1e-12; }), out.knots.end());
    out.knots.insert(out.knots.begin(), {0.0, seam});
    out.knots.emplace_back(1.0, seam);
    return out;
}

// Sets the radius law of the contour c on every edge of it. A constant law is one radius per edge; a variable one gives every edge the radii
// at its own ends and the knots inside it, as support points from 0 (where the edge starts along the chain) to 1.
std::optional<protocol::Problem> applyLaw(BRepFilletAPI_MakeFillet& mk, int c, const SetLaw& law, const model::Named& first, std::size_t s, const std::string& step,
                                          const std::string& what) {
    const int n = mk.NbEdges(c);
    if (!law.variable) {
        for (int j = 1; j <= n; ++j) mk.SetRadius(law.radius, c, j);
        return std::nullopt;
    }
    if (mk.Closed(c) && std::abs(law.at(0.0) - law.at(1.0)) > kSameRadiusMm)
        return setProblem(protocol::problem::kFilletLoopRadius,
                          what + ": the edges of set " + std::to_string(s + 1) + " form a closed chain, whose start and end are one point, but the radius there is " +
                              exactNumber(law.at(0.0)) + " mm at the start and " + exactNumber(law.at(1.0)) + " mm at the end. Give both the same radius.",
                          step, s);
    std::vector<double> lengths;
    double total = 0.0;
    for (int j = 1; j <= n; ++j) {
        lengths.push_back(edgeLength(mk.Edge(c, j)));
        total += lengths.back();
    }
    SetLaw along = law;
    if (first.against && total > 0.0) {
        double firstEnd = 0.0;
        for (int j = 1; j <= n; ++j) {
            firstEnd += lengths[static_cast<std::size_t>(j - 1)];
            if (mk.Edge(c, j).IsSame(first.shape)) break;
        }
        along = turnedLaw(law, mk.Closed(c), std::min(1.0, firstEnd / total));
    }
    double from = 0.0;
    for (int j = 1; j <= n; ++j) {
        const double len = lengths[static_cast<std::size_t>(j - 1)];
        const double t0 = total > 0.0 ? from / total : 0.0;
        const double t1 = total > 0.0 ? (from + len) / total : 1.0;
        std::vector<gp_Pnt2d> points{gp_Pnt2d(0.0, along.at(t0))};
        for (const auto& [t, r] : along.knots)
            if (t > t0 && t < t1) points.emplace_back((t - t0) / (t1 - t0), r);
        points.emplace_back(1.0, along.at(t1));
        NCollection_Array1<gp_Pnt2d> array(1, static_cast<int>(points.size()));
        for (std::size_t k = 0; k < points.size(); ++k) array(static_cast<int>(k) + 1) = points[k];
        mk.SetRadius(array, c, j);
        from += len;
    }
    return std::nullopt;
}

// A builder with the sets given (by index) and their laws, not built yet. On a problem the builder is of no use.
struct Prepared {
    std::shared_ptr<BRepFilletAPI_MakeFillet> mk;
    Contours contours;
    std::optional<protocol::Problem> problem;
};

Prepared prepare(const TopoDS_Shape& shape, const std::vector<std::size_t>& which, const std::vector<SetLaw>& laws, const ModifyInput& in, const EdgeFaces& ancestors,
                 const std::string& step, const std::string& what) {
    Prepared out;
    out.mk = std::make_shared<BRepFilletAPI_MakeFillet>(shape);
    for (const std::size_t s : which)
        if ((out.problem = addSet(*out.mk, s, in.parts[s], laws[s], ancestors, out.contours, step, what))) return out;
    for (int c = 1; c <= out.mk->NbContours(); ++c) {
        const std::size_t s = out.contours.set[static_cast<std::size_t>(c - 1)];
        if ((out.problem = applyLaw(*out.mk, c, laws[s], *out.contours.first[static_cast<std::size_t>(c - 1)], s, step, what))) return out;
    }
    return out;
}

// Builds; true when the kernel says it is done and names no faulty contour or corner.
bool buildOk(BRepFilletAPI_MakeFillet& mk) {
    try {
        mk.Build();
        return mk.IsDone() && mk.NbFaultyContours() == 0 && mk.NbFaultyVertices() == 0;
    } catch (const Standard_Failure&) {
        return false;
    }
}

int faceCountOf(const TopoDS_Shape& shape) {
    model::detail::ShapeMap faces;
    TopExp::MapShapes(shape, TopAbs_FACE, faces);
    return faces.Extent();
}

int solidCountOf(const TopoDS_Shape& shape) {
    model::detail::ShapeMap solids;
    TopExp::MapShapes(shape, TopAbs_SOLID, solids);
    return solids.Extent();
}

// Whether all rounded edges are convex (the body loses material), all concave (it gains), or both or neither (no direction to expect).
enum class Bend { Convex, Concave, Mixed };

Bend bendOf(const BRepFilletAPI_MakeFillet& mk, const EdgeFaces& ancestors) {
    bool convex = false, concave = false;
    for (int c = 1; c <= mk.NbContours(); ++c)
        for (int j = 1; j <= mk.NbEdges(c); ++j) {
            const TopoDS_Edge& e = mk.Edge(c, j);
            const std::vector<TopoDS_Face> faces = facesOf(e, ancestors);
            if (faces.size() != 2) return Bend::Mixed;
            switch (ChFi3d::DefineConnectType(e, faces[0], faces[1], 1e-5, true)) {
            case ChFiDS_Convex: convex = true; break;
            case ChFiDS_Concave: concave = true; break;
            default: return Bend::Mixed;
            }
        }
    if (convex && !concave) return Bend::Convex;
    if (concave && !convex) return Bend::Concave;
    return Bend::Mixed;
}

// A point in the middle of a face's parameter range: on the face for the faces a fillet makes (strips and corner patches).
gp_Pnt middleOf(const TopoDS_Face& face) {
    double u0 = 0, u1 = 0, v0 = 0, v1 = 0;
    BRepTools::UVBounds(face, u0, u1, v0, v1);
    return BRep_Tool::Surface(face)->Value(0.5 * (u0 + u1), 0.5 * (v0 + v1));
}

double distanceTo(const gp_Pnt& p, const TopoDS_Edge& edge) {
    BRepExtrema_DistShapeShape d(BRepBuilderAPI_MakeVertex(p).Vertex(), edge);
    return d.IsDone() && d.NbSolution() > 0 ? d.Value() : std::numeric_limits<double>::infinity();
}

// The role names of the faces the fillets made: <step>:corner:<vertex name> for a face the kernel made at a vertex, <step>:fillet:<edge name>
// for the others, each after the edge of its chain it lies along. Generated(edge) alone does not say that: where the radius changes along a
// chain the kernel's surfaces need not end where the edges end (a variable fillet over a line, an arc and a line gave the arc two faces and
// the second line none). So every face the edges of a chain made goes to the edge of that chain nearest to its middle; a face is named once.
std::vector<naming::RolePart> rolesOf(BRepFilletAPI_MakeFillet& mk, const model::BodyShape& body, const ShapeIndex& edgeNames, const std::string& step) {
    std::vector<naming::RolePart> roles;
    model::detail::ShapeMap corners;
    std::vector<naming::RolePart> cornerRoles;
    for (const model::Named& v : body.vertices)
        if (const auto& made = mk.Generated(v.shape); !made.IsEmpty()) {
            for (const TopoDS_Shape& s : made) corners.Add(s);
            cornerRoles.push_back({step + ":corner:" + v.name, v.name, made});
        }
    for (int c = 1; c <= mk.NbContours(); ++c) {
        const int n = mk.NbEdges(c);
        std::vector<NCollection_List<TopoDS_Shape>> faces(static_cast<std::size_t>(n));
        model::detail::ShapeMap seen;
        for (int j = 1; j <= n; ++j)
            for (const TopoDS_Shape& s : mk.Generated(mk.Edge(c, j))) {
                if (s.ShapeType() != TopAbs_FACE || corners.Contains(s) || seen.Contains(s)) continue;
                seen.Add(s);
                std::size_t nearest = static_cast<std::size_t>(j - 1);
                if (n > 1) {
                    const gp_Pnt middle = middleOf(TopoDS::Face(s));
                    double best = std::numeric_limits<double>::infinity();
                    for (int i = 1; i <= n; ++i)
                        if (const double d = distanceTo(middle, mk.Edge(c, i)); d < best) {
                            best = d;
                            nearest = static_cast<std::size_t>(i - 1);
                        }
                }
                faces[nearest].Append(s);
            }
        for (int j = 1; j <= n; ++j) {
            const auto it = edgeNames.find(mk.Edge(c, j));
            if (it == edgeNames.end() || faces[static_cast<std::size_t>(j - 1)].IsEmpty()) continue;
            roles.push_back({step + ":fillet:" + it->second->name, it->second->name, faces[static_cast<std::size_t>(j - 1)]});
        }
    }
    roles.insert(roles.end(), cornerRoles.begin(), cornerRoles.end());
    return roles;
}

// What the search for the cause of a failed fillet works with.
struct Failed {
    const protocol::FilletFeature& f;
    const std::vector<SetLaw>& laws;
    const ModifyInput& in;
    const EdgeFaces& ancestors;
    const std::string& what;
    const ToleranceKeeper& untouched;  // every try starts from the body as it was, not from one the last try widened
    double gapLimit;
    const CancelCheck& cancelled;
};

// One build of some edges of one set, as a test.
struct Try {
    bool ok = false;
    double gap = 0.0;  // the tolerance of a result that was built but does not hold together
    Contours contours;
};

Try tryAlone(const Failed& x, std::size_t set, const std::vector<const model::Named*>& edges) {
    if (x.cancelled && x.cancelled()) throw EngineError(protocol::err::kCancelled, x.what + " was cancelled.");
    x.untouched.restore();
    ModifyInput in{x.in.body, std::vector<std::vector<const model::Named*>>(x.laws.size())};
    in.parts[set] = edges;
    Prepared p = prepare(x.in.body.shape, {set}, x.laws, in, x.ancestors, x.f.id, x.what);
    Try out;
    out.contours = std::move(p.contours);
    if (p.problem || !buildOk(*p.mk)) return out;
    const double gap = largestTolerance(p.mk->Shape());
    out.ok = gap <= x.gapLimit;
    if (!out.ok) out.gap = gap;
    return out;
}

// The problem of an edge whose chain fails alone, with the cause where it can be shown: a face too narrow for the radius, surfaces that miss
// each other, or only which edge it is when the set has others.
protocol::Problem edgeProblem(const Failed& x, std::size_t set, const model::Named& edge, double gap, bool others) {
    const SetLaw& law = x.laws[set];
    const auto& stored = x.f.sets[set].edges;
    const auto at = std::find_if(stored.begin(), stored.end(), [&](const auto& e) { return e.edge == edge.name || e.edge == naming::baseName(edge.name); });
    const double length = edgeLength(TopoDS::Edge(edge.shape));
    std::map<std::string, double> values{{"radius", law.radius}, {"set", static_cast<double>(set + 1)}, {"edgeLength", length}};
    if (at != stored.end()) values["edge"] = static_cast<double>(at - stored.begin() + 1);
    const std::string where = "the kernel cannot round the edge \"" + edge.name + "\" (" + shortNumber(length) + " mm long) of set " + std::to_string(set + 1) + " with its radius";
    const std::string next = others ? " The other edges of the set are not the cause: take this edge out, or give it a set of its own with a smaller radius." : " Choose a smaller radius.";

    // The smallest radius of the law, so that a variable one is only called too large where it is so everywhere.
    const double radius = std::min_element(law.knots.begin(), law.knots.end(), [](const auto& a, const auto& b) { return a.second < b.second; })->second;
    const std::vector<TopoDS_Face> faces = facesOf(TopoDS::Edge(edge.shape), x.ancestors);
    if (at != stored.end() && faces.size() == 2)
        if (const std::optional<NarrowFace> narrow = narrowFaceAt(TopoDS::Edge(edge.shape), faces[0], faces[1], radius)) {
            values["reach"] = narrow->reach;
            values["narrow"] = narrow->length;
            return withReason(failedProblem(x.what, x.f.id, where + ": a face next to it is narrower than the " + shortNumber(narrow->reach) + " mm the fillet needs, along " +
                                                                shortNumber(narrow->length) + " mm of the edge." + next, law, set),
                              "fillet_narrow", std::move(values));
        }
    if (gap > 0.0) {
        values["gap"] = gap;
        return withReason(failedProblem(x.what, x.f.id, where + ": its surfaces miss each other by up to " + shortNumber(gap) + " mm, so the result is not used." + next, law, set), "fillet_gap",
                          std::move(values));
    }
    if (others && at != stored.end()) return withReason(failedProblem(x.what, x.f.id, where + "." + next, law, set), "fillet_edge", std::move(values));
    return failedProblem(x.what, x.f.id, where + "; it names no cause." + next, law, set);
}

// Why the sets cannot be rounded. The kernel names at most a chain it stopped at, which need not be the one to blame, so every claim here is
// tried: a set is named when it fails alone, and an edge when its chain fails alone. `suspect`: the set the kernel stopped at, tried first.
protocol::Problem whyItFails(const Failed& x, std::optional<std::size_t> suspect) {
    std::vector<std::size_t> order;
    if (suspect) order.push_back(*suspect);
    for (std::size_t s = 0; s < x.laws.size(); ++s)
        if (!suspect || s != *suspect) order.push_back(s);
    for (const std::size_t s : order) {
        const Try set = tryAlone(x, s, x.in.parts[s]);
        if (set.ok) continue;
        const std::vector<const model::Named*>& chains = set.contours.first;
        if (chains.size() == 1) return edgeProblem(x, s, *chains.front(), set.gap, false);
        if (chains.size() <= kMostChainsTried) {
            for (const model::Named* edge : chains)
                if (const Try one = tryAlone(x, s, {edge}); !one.ok) return edgeProblem(x, s, *edge, one.gap, true);
            return withReason(failedProblem(x.what, x.f.id, "the kernel can round each edge of set " + std::to_string(s + 1) + " alone with its radius, but not all together: their fillets run into "
                                                                "each other, or into a corner that cannot be filled (a full round over a whole face is not possible). Choose a smaller radius, or take "
                                                                "one of the edges out.", x.laws[s], s),
                              "fillet_edges_together", {{"radius", x.laws[s].radius}, {"set", static_cast<double>(s + 1)}});
        }
        return failedProblem(x.what, x.f.id, "the kernel cannot round the edges of set " + std::to_string(s + 1) + " with its radius; it names no cause.", x.laws[s], s);
    }
    return makeProblem(protocol::problem::kFilletSetsFailed,
                       x.what + ": every set can be rounded alone, but the kernel cannot round the sets together; their fillets run into each other or meet "
                                "in a corner that cannot be filled.",
                       {x.f.id});
}

// The fillets of all sets, one builder. in.parts[i] are the edges of set i as found by their names.
KernelStep filletKernel(const protocol::FilletFeature& f, const std::vector<SetLaw>& laws, const ModifyInput& in, const std::string& what, const CancelCheck& cancelled) {
    KernelStep k;
    const model::BodyShape& body = in.body;
    const ShapeIndex edgeNames = indexOf(body.edges);
    EdgeFaces ancestors;
    TopExp::MapShapesAndAncestors(body.shape, TopAbs_EDGE, TopAbs_FACE, ancestors);

    ToleranceKeeper untouched(body.shape);
    const double gapLimit = std::max(kGapMm, largestTolerance(body.shape));
    std::vector<std::size_t> all;
    for (std::size_t s = 0; s < laws.size(); ++s) all.push_back(s);
    Prepared main = prepare(body.shape, all, laws, in, ancestors, f.id, what);
    k.keep = main.mk;
    if (main.problem) {
        k.problem = std::move(main.problem);
        return k;
    }
    BRepFilletAPI_MakeFillet& mk = *main.mk;

    const bool built = buildOk(mk);
    const double gap = built ? largestTolerance(mk.Shape()) : 0.0;
    if (!built || gap > gapLimit) {
        std::optional<std::size_t> suspect;
        if (mk.NbFaultyContours() > 0)
            if (const int c = mk.FaultyContour(1); c >= 1 && static_cast<std::size_t>(c) <= main.contours.set.size()) suspect = main.contours.set[static_cast<std::size_t>(c - 1)];
        k.problem = whyItFails({f, laws, in, ancestors, what, untouched, gapLimit, cancelled}, suspect);
        return k;
    }

    TopoDS_Shape result = mk.Shape();
    k.roles = rolesOf(mk, body, edgeNames, f.id);

    // Plausibility the shared check cannot know (it has no volume to expect): no face of the body is swallowed, and the volume moves the way
    // the edges bend. A wrong result of one set names it; with several sets it cannot be told which one.
    const auto wrong = [&](const std::string& text) {
        if (laws.size() == 1) {
            k.problem = failedProblem(what, f.id, text, laws[0], 0);
        } else {
            k.problem = makeProblem(protocol::problem::kFilletSetsFailed, what + ": " + text, {f.id});
        }
    };
    const int facesBefore = static_cast<int>(body.faces.size());
    const int facesAfter = faceCountOf(result);
    if (facesAfter < facesBefore) {
        wrong("the fillets leave the body with " + std::to_string(facesAfter) + " faces instead of at least " + std::to_string(facesBefore) +
              "; a radius is so large that a face of the body vanishes, and the result is not used.");
        return k;
    }
    const Bend bend = bendOf(mk, ancestors);
    if (bend != Bend::Mixed) {
        const double before = kernel::measureVolume(body.shape);
        const double after = kernel::measureVolume(result);
        const bool lost = after < before;
        if (bend == Bend::Convex ? !lost : lost) {
            wrong(std::string("rounding ") + (bend == Bend::Convex ? "convex" : "concave") + " edges must make the body " + (bend == Bend::Convex ? "smaller" : "larger") +
                  ", but the kernel made it " + exactNumber(before) + " -> " + exactNumber(after) + " mm^3; the result is wrong and is not used.");
            return k;
        }
    }

    // The history of the builder, corrected for the edges and vertices it did not touch (naming::filletBuilderHistory). k.keep holds the
    // builder until the names are carried.
    k.history = naming::filletBuilderHistory(mk, result);
    k.shape = std::move(result);
    // A fillet changes no solid's count: a body an earlier cut left in pieces is rounded piece by piece.
    k.expect.solidCount = solidCountOf(body.shape);
    untouched.accept();  // the result shares parts of the body with the tolerances it needs
    return k;
}

class FilletKind final : public FeatureKind {
public:
    const char* type() const override { return "fillet"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::FilletFeature>(feature);
        if (f.sets.empty()) scan.bad(where + ".sets (" + f.id + ") is empty; a fillet needs at least one set of edges.");
        const std::string body = f.sets.empty() || f.sets[0].edges.empty() ? std::string() : f.sets[0].edges[0].body;
        std::set<std::pair<std::string, std::string>> seen;
        for (std::size_t i = 0; i < f.sets.size(); ++i) {
            const protocol::FilletSet& set = f.sets[i];
            const std::string at = where + ".sets[" + std::to_string(i) + "]";
            checkPartsOfOneBody(partRefs(set.edges), scan, at + ".edges", f.id, 1, body);
            for (const auto& e : set.edges)
                if (!seen.insert({e.body, e.edge}).second) scan.bad(at + ".edges (" + f.id + ") names the edge \"" + e.edge + "\" that another set names; an edge belongs to one set.");
            const auto radius = [&](const protocol::Quantity& q, const std::string& field) {
                const double v = checkLength(q, scan, field, f.id);
                if (!(v >= kMinRadiusMm))
                    scan.bad(field + ".value (" + f.id + ") is " + exactNumber(v) + " mm; a fillet needs a radius of at least " + exactNumber(kMinRadiusMm) + " mm.");
            };
            radius(set.radius, at + ".radius");
            if (!set.variable) continue;
            std::visit(
                [&](const auto& v) {
                    using V = std::decay_t<decltype(v)>;
                    if constexpr (std::is_same_v<V, protocol::FilletLinearRadius>) {
                        radius(v.end, at + ".variable.end");
                    } else {
                        if (v.points.empty()) scan.bad(at + ".variable.points (" + f.id + ") is empty; a radius by points needs at least one.");
                        for (std::size_t k = 0; k < v.points.size(); ++k) {
                            const std::string pt = at + ".variable.points[" + std::to_string(k) + "]";
                            radius(v.points[k].radius, pt + ".radius");
                            const double a = v.points[k].at;
                            if (!(std::isfinite(a) && a >= 0.0 && a <= 1.0))
                                scan.bad(pt + ".at (" + f.id + ") is " + exactNumber(a) + "; a point lies along the chain from 0 (its start) to 1 (its end).");
                            if (k > 0 && !(a > v.points[k - 1].at))
                                scan.bad(pt + ".at (" + f.id + ") is not after the point before it; the points go along the chain in order.");
                        }
                    }
                },
                *set.variable);
        }
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::FilletFeature>(feature);
        std::vector<std::string> out;
        for (const auto& set : f.sets) addPartsNeeds(partRefs(set.edges), ctx, out);
        return out;
    }

    // The key holds what the fillets are made from: the edges as named, the radius law of each set, and the state of the body. The id is in
    // it because every name of the fillet faces starts with it; the step's own name is not.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::FilletFeature>(feature);
        StepKey k;
        const std::string& body = f.sets.front().edges.front().body;
        k.text = "fillet\n" + f.id + "\n" + body + " " + ctx.stateKey(body);
        for (const auto& set : f.sets) {
            k.text += "\nset " + exactNumber(set.radius.value);
            if (set.variable) {
                std::visit(
                    [&](const auto& v) {
                        using V = std::decay_t<decltype(v)>;
                        if constexpr (std::is_same_v<V, protocol::FilletLinearRadius>) {
                            k.text += " linear " + exactNumber(v.end.value);
                        } else {
                            k.text += " points";
                            for (const auto& p : v.points) k.text += " " + exactNumber(p.at) + ":" + exactNumber(p.radius.value);
                        }
                    },
                    *set.variable);
            }
            for (const auto& e : set.edges) k.text += "\nedge " + e.edge;
        }
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved*) const override {
        const auto& f = as<protocol::FilletFeature>(feature);
        ModifyParams p;
        p.step = f.id;
        p.what = "Fillet " + f.id;
        p.bodyId = f.sets.front().edges.front().body;
        std::vector<SetLaw> laws;
        for (std::size_t i = 0; i < f.sets.size(); ++i) {
            const std::string at = "sets[" + std::to_string(i) + "]";
            PartList edges{at + ".edges", {}, naming::RefKind::Edge};
            for (const auto& e : f.sets[i].edges) edges.names.push_back(e.edge);
            p.lists.push_back(std::move(edges));
            laws.push_back(lawOf(f.sets[i], at));
        }
        p.retryWithoutTinyEdges = {protocol::problem::kFilletFailed, protocol::problem::kFilletSetsFailed};
        return modifyBody(p, ctx, [&](const ModifyInput& in) { return filletKernel(f, laws, in, p.what, ctx.cancelled()); });
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(fillet, hc::features::FilletKind)
