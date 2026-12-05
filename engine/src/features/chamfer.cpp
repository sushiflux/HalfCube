// The chamfer step of the timeline: edges of one body cut off, in sets that each have their own kind and distances.
// The body keeps its id and is changed in place (features/modify_body.hpp, the seam every kind that changes a body shares): the edges are
// found by their persistent names as sets, the kernel call below makes the chamfers, the names are carried onto the result (every part
// the operation left keeps its name, the chamfer faces get role names), the result is checked, and the body is published again.
//
// The kernel is BRepFilletAPI_MakeChamfer, with the three kinds of the protocol:
//   equal          Add(d, E): the distance d on both faces of the edge.
//   twoDistances   Add(d1, d2, E, F): d1 on the face F, d2 on the other face.
//   distanceAngle  AddDA(d, angle, E, F): d on the face F, and the chamfer face at the angle to F.
// F is the "first face" of the edge: the one of its two faces whose persistent name sorts first, the other one with flip. A name is the
// one thing about a face that never changes when the model is edited (the geometry may: a body turned by an earlier step, a face
// that grows), so a step rebuilt after an edit keeps its side. The rule is the same for every edge, but it knows nothing about the
// sides of its neighbours: for the top edges of a box made by an extrusion the first face is the same (the top) on all four, for
// other bodies two edges of one set may measure d1 on different sides, and a set of its own with flip puts them right.
//
// What OCCT does that the user must know:
//   - A chamfer always follows the chain of edges that continue each other smoothly (the contour): one edge of a slot gives all four.
//     Over the end of a rounded corner it goes on, too (the vertical edge, the arc of the corner and the next top edge are one chain).
//     There is no option to stop it. A chain has ONE set of values, so a chain whose edges two sets name is refused
//     (chamfer_chain_shared), and within a set the first edge of a chain decides its side.
//   - It reports success for some results that are not chamfers; every result is checked by BRepCheck_Analyzer, and here also against the
//     volume the chamfers can cut off at most and against the number of faces (a chamfer never swallows a face).
//   - The kernel's history says "deleted" for every edge and vertex it did not split (naming::filletBuilderHistory), so the history handed to the naming
//     is corrected: an edge or vertex that is still in the result keeps its name, only the chamfered edges and the parts the chamfer made get new ones.
//   - Three chamfered edges at one corner make a corner face (named <step>:corner:<vertex name>); the faces of the chamfers are named
//     <step>:chamfer:<edge name>, also the edges the chain took along (their own names).
//
// Measured against the formulas (engine/tests/unit/features/chamfer_test.cpp): equal, two distances and distance with angle on a
// vertical edge of a 60 x 40 x 10 box to 1e-12 relative, a corner of three chamfers d^3/12 more than the union of the three cuts.
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/modify_body.hpp"
#include "kernel/shape_check.hpp"
#include "model/document.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepFilletAPI_MakeChamfer.hxx>
#include <BRepLProp_CLProps.hxx>
#include <BRep_Tool.hxx>
#include <GCPnts_AbscissaPoint.hxx>
#include <GeomAbs_CurveType.hxx>
#include <NCollection_IndexedDataMap.hxx>
#include <Precision.hxx>
#include <NCollection_List.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <map>
#include <memory>
#include <numbers>
#include <optional>
#include <set>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

namespace hc::features {

namespace {

// The shortest distance the kernel chamfers reliably: its own tolerance is 1e-7 mm, and a distance of a micrometre is no chamfer anyone draws.
constexpr double kMinDistanceMm = 1e-3;

// The step as the kernel callback needs it: the numbers of each set in the kernel's units.
struct SetValues {
    std::string kind;
    double distance = 0.0;   // mm
    double distance2 = 0.0;  // mm, twoDistances
    double angle = 0.0;      // radians, distanceAngle
    bool flip = false;
};

SetValues valuesOf(const protocol::ChamferSet& set, const std::string& where) {
    SetValues v;
    v.kind = set.kind;
    v.distance = model::lengthValue(set.distance, where + ".distance");
    if (set.distance2) v.distance2 = model::lengthValue(*set.distance2, where + ".distance2");
    if (set.angle) v.angle = set.angle->value * std::numbers::pi / 180.0;
    v.flip = set.flip.value_or(false);
    return v;
}

// A number for a message: as short as it reads, up to 6 significant digits.
std::string shortNumber(double v) {
    char text[32];
    std::snprintf(text, sizeof text, "%.6g", v);
    return text;
}

// The values of a set as the problem carries them (for the app's words).
std::map<std::string, double> valuesOfProblem(const SetValues& v, std::optional<std::size_t> set) {
    std::map<std::string, double> out{{"distance", v.distance}};
    if (v.kind == "twoDistances") out["distance2"] = v.distance2;
    if (v.kind == "distanceAngle") out["angle"] = v.angle * 180.0 / std::numbers::pi;
    if (set) out["set"] = static_cast<double>(*set + 1);
    return out;
}

protocol::Problem failedProblem(const std::string& what, const std::string& step, const std::string& text, const SetValues& v, std::optional<std::size_t> set) {
    protocol::Problem p = makeProblem(protocol::problem::kChamferFailed, what + ": " + text, {step});
    p.values = valuesOfProblem(v, set);
    return p;
}

using ShapeIndex = std::unordered_map<TopoDS_Shape, const model::Named*, TopTools_ShapeMapHasher, TopTools_ShapeMapHasher>;

ShapeIndex indexOf(const std::vector<model::Named>& parts) {
    ShapeIndex out;
    for (const model::Named& p : parts) out.emplace(p.shape, &p);
    return out;
}

// The two faces of an edge, the one whose name sorts first as first; flip swaps them. Nothing when the edge lies on fewer or more than two
// different faces (a seam, a free edge): such an edge has no sides to measure on.
struct EdgeSides {
    TopoDS_Face first, second;
    bool found = false;
};

EdgeSides sidesOf(const TopoDS_Edge& edge, const NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher>& ancestors,
                  const ShapeIndex& faceNames, bool flip) {
    EdgeSides out;
    if (!ancestors.Contains(edge)) return out;
    std::vector<TopoDS_Face> faces;
    for (const TopoDS_Shape& s : ancestors.FindFromKey(edge)) {
        const bool seen = std::any_of(faces.begin(), faces.end(), [&](const TopoDS_Face& f) { return f.IsSame(s); });
        if (!seen) faces.push_back(TopoDS::Face(s));
    }
    if (faces.size() != 2) return out;
    const auto nameOf = [&](const TopoDS_Face& f) -> const std::string* {
        const auto it = faceNames.find(f);
        return it == faceNames.end() ? nullptr : &it->second->name;
    };
    const std::string* a = nameOf(faces[0]);
    const std::string* b = nameOf(faces[1]);
    if (!a || !b) return out;
    if (*b < *a) std::swap(faces[0], faces[1]);
    if (flip) std::swap(faces[0], faces[1]);
    out.first = faces[0];
    out.second = faces[1];
    out.found = true;
    return out;
}

// Pieces of a curve that is neither a line nor a circle, for the integral of its curvature.
constexpr int kTurnSamples = 64;

// How far the tangent of an edge turns along it, in radians: the integral of |curvature| over its length. A line turns by 0, a circle arc by
// its angle (its parameter is the angle). Any other curve is cut into kTurnSamples pieces, each counted with the largest curvature at its ends
// and middle, so for a smooth curve the sum does not fall short of the true value.
double turningOf(const TopoDS_Edge& edge) {
    if (BRep_Tool::Degenerated(edge)) return 0.0;
    const BRepAdaptor_Curve curve(edge);
    const double a = curve.FirstParameter(), b = curve.LastParameter();
    if (!std::isfinite(a) || !std::isfinite(b) || !(b > a)) return 0.0;
    if (curve.GetType() == GeomAbs_Line) return 0.0;
    if (curve.GetType() == GeomAbs_Circle) return b - a;
    const auto bend = [&](double u) {
        BRepLProp_CLProps props(curve, u, 2, Precision::Confusion());
        return props.IsTangentDefined() ? std::abs(props.Curvature()) : 0.0;
    };
    double total = 0.0;
    for (int i = 0; i < kTurnSamples; ++i) {
        const double u0 = a + (b - a) * i / kTurnSamples;
        const double u1 = a + (b - a) * (i + 1) / kTurnSamples;
        total += std::max({bend(u0), bend(0.5 * (u0 + u1)), bend(u1)}) * GCPnts_AbscissaPoint::Length(curve, u0, u1);
    }
    return total;
}

// What the chamfers of a step can cut off at most, in mm^3. The cross-section of a chamfer is a triangle with the two distances d1, d2 as legs
// along the two faces, so its area A is at most d1 d2 / 2. Swept along a contour of length L it cuts A L where the contour is straight. Where
// the contour bends, the sweep is the integral of A (1 - k s) over the length (Pappus): k the curvature, s how far the centroid of the section
// lies from the edge towards the centre of the bend, negative when it lies away from it. Material away from the centre is the rim of a hole or a
// counterbore, the inner rim of a ring or a tube: there the centroid lies up to (d1 + d2) / 3 farther out and the sweep cuts more than A L, up to
// A (d1 + d2) / 3 times the turning of the contour (2 pi for a full circle). So the bound is A L + A (d1 + d2) / 3 * turning; for the rim of a
// hole of radius R with an equal d the cut is pi R d^2 + pi d^3 / 3 and the bound pi R d^2 + 2 pi d^3 / 3 (+ the corner allowance below).
// Where three chamfers meet a corner face cuts d^3/12 more than the three sweeps: every edge gets d^3 for that. Nothing for a kind whose second
// leg the angle decides (distanceAngle): the bound is then open.
std::optional<double> mostCutOff(const std::vector<double>& contourLength, const std::vector<double>& contourTurning, const std::vector<std::size_t>& contourSet,
                                 const std::vector<std::size_t>& contourEdges, const std::vector<SetValues>& sets) {
    double total = 0.0;
    for (std::size_t c = 0; c < contourLength.size(); ++c) {
        const SetValues& v = sets[contourSet[c]];
        if (v.kind == "distanceAngle") return std::nullopt;
        const double second = v.kind == "twoDistances" ? v.distance2 : v.distance;
        const double longest = std::max(v.distance, second);
        const double section = 0.5 * v.distance * second;
        total += contourLength[c] * section + section * (v.distance + second) / 3.0 * contourTurning[c] +
                 static_cast<double>(contourEdges[c]) * longest * longest * longest;
    }
    return total;
}

int partCountOf(const TopoDS_Shape& shape, TopAbs_ShapeEnum kind) {
    model::detail::ShapeMap parts;
    TopExp::MapShapes(shape, kind, parts);
    return parts.Extent();
}

// The chamfers of all sets, one builder. in.parts[i] are the edges of set i as found by their names.
KernelStep chamferKernel(const protocol::ChamferFeature& f, const std::vector<SetValues>& sets, const ModifyInput& in, const std::string& what) {
    KernelStep k;
    const model::BodyShape& body = in.body;
    const ShapeIndex faceNames = indexOf(body.faces);
    const ShapeIndex edgeNames = indexOf(body.edges);
    NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher> ancestors;
    TopExp::MapShapesAndAncestors(body.shape, TopAbs_EDGE, TopAbs_FACE, ancestors);

    // The builder lives until the names are carried (k.keep): the history handed to the naming refers to it.
    const auto mk = std::make_shared<BRepFilletAPI_MakeChamfer>(body.shape);
    k.keep = mk;

    // Every edge of every set goes into the builder, which takes the whole chain of the edge along. contourSet[c - 1] is the set the contour c
    // was made for, so an edge that lies on the chain of an earlier one is told from one of its own set (skipped) and from one of another set
    // (refused: a chain has one set of values).
    std::vector<std::size_t> contourSet;
    for (std::size_t s = 0; s < sets.size(); ++s) {
        const SetValues& v = sets[s];
        for (const model::Named* named : in.parts[s]) {
            const TopoDS_Edge edge = TopoDS::Edge(named->shape);
            if (const int taken = mk->Contour(edge); taken != 0) {
                if (contourSet[static_cast<std::size_t>(taken - 1)] == s) continue;
                const std::size_t other = contourSet[static_cast<std::size_t>(taken - 1)];
                k.problem = makeProblem(protocol::problem::kChamferChainShared,
                                        what + ": the edge \"" + named->name + "\" of set " + std::to_string(s + 1) + " lies on the same chain of smooth edges as an edge of set " +
                                            std::to_string(other + 1) + ". A chamfer always takes the whole chain of an edge, and a chain has one set of values: put the edges of the chain into one set.",
                                        {f.id});
                k.problem->values = std::map<std::string, double>{{"set", static_cast<double>(s + 1)}, {"otherSet", static_cast<double>(other + 1)}};
                return k;
            }
            try {
                if (v.kind == "equal") {
                    mk->Add(v.distance, edge);
                } else {
                    const EdgeSides sides = sidesOf(edge, ancestors, faceNames, v.flip);
                    if (!sides.found) {
                        k.problem = failedProblem(what, f.id,
                                                  "the edge \"" + named->name + "\" of set " + std::to_string(s + 1) +
                                                      " does not lie between two different faces, so a chamfer has no sides to measure its distances on.",
                                                  v, s);
                        return k;
                    }
                    if (v.kind == "twoDistances") mk->Add(v.distance, v.distance2, edge, sides.first);
                    else mk->AddDA(v.distance, v.angle, edge, sides.first);
                }
            } catch (const Standard_Failure&) {
                k.problem = failedProblem(what, f.id, "the kernel refused the edge \"" + named->name + "\" of set " + std::to_string(s + 1) + " (" + model::detail::describeFailure() + ").", v, s);
                return k;
            }
            const int made = mk->Contour(edge);
            if (made == 0) {
                k.problem = failedProblem(what, f.id,
                                          "the kernel did not take the edge \"" + named->name + "\" of set " + std::to_string(s + 1) + " into a chain of chamfers.", v, s);
                return k;
            }
            contourSet.resize(std::max(contourSet.size(), static_cast<std::size_t>(made)), s);
        }
    }

    const double before = kernel::measureVolume(body.shape);
    bool done = false;
    try {
        mk->Build();
        done = mk->IsDone();
    } catch (const Standard_Failure&) {
        done = false;
    }
    if (!done) {
        // The kernel names no contour that failed. Each set alone says which one it is (a set alone is a small build); when every set builds
        // alone, they fail together and the problem names no set.
        std::optional<std::size_t> failing;
        for (std::size_t s = 0; s < sets.size() && !failing; ++s) {
            bool ok = false;
            try {
                BRepFilletAPI_MakeChamfer alone(body.shape);
                for (const model::Named* named : in.parts[s]) {
                    const TopoDS_Edge edge = TopoDS::Edge(named->shape);
                    if (alone.Contour(edge) != 0) continue;
                    if (sets[s].kind == "equal") alone.Add(sets[s].distance, edge);
                    else {
                        const EdgeSides sides = sidesOf(edge, ancestors, faceNames, sets[s].flip);
                        if (!sides.found) break;
                        if (sets[s].kind == "twoDistances") alone.Add(sets[s].distance, sets[s].distance2, edge, sides.first);
                        else alone.AddDA(sets[s].distance, sets[s].angle, edge, sides.first);
                    }
                }
                alone.Build();
                ok = alone.IsDone();
            } catch (const Standard_Failure&) {
                ok = false;
            }
            if (!ok) failing = s;
        }
        const SetValues& shown = failing ? sets[*failing] : sets[0];
        const std::string where = failing ? "the edges of set " + std::to_string(*failing + 1) : "the edges of the sets together";
        k.problem = failedProblem(what, f.id,
                                  "the kernel cannot chamfer " + where +
                                      " with these values (a distance is larger than a face next to the edge, or the chamfers of neighbouring edges run into each other).",
                                  shown, failing);
        return k;
    }

    TopoDS_Shape result = mk->Shape();
    // The contours the kernel made, for the roles and the bound of the volume.
    std::vector<double> contourLength;
    std::vector<double> contourTurning;
    std::vector<std::size_t> contourEdges;
    for (int c = 1; c <= mk->NbContours(); ++c) {
        contourLength.push_back(mk->Length(c));
        contourEdges.push_back(static_cast<std::size_t>(mk->NbEdges(c)));
        double turning = 0.0;
        for (int j = 1; j <= mk->NbEdges(c); ++j) turning += turningOf(mk->Edge(c, j));
        contourTurning.push_back(turning);
        for (int j = 1; j <= mk->NbEdges(c); ++j) {
            const TopoDS_Edge& e = mk->Edge(c, j);
            const auto it = edgeNames.find(e);
            if (it == edgeNames.end()) continue;
            k.roles.push_back({f.id + ":chamfer:" + it->second->name, it->second->name, mk->Generated(e)});
        }
    }
    for (const model::Named& v : body.vertices)
        if (const auto& made = mk->Generated(v.shape); !made.IsEmpty()) k.roles.push_back({f.id + ":corner:" + v.name, v.name, made});

    // Plausibility the shared check cannot know (it has no volume to expect): the body does not lose more than the chamfers can cut, and no
    // face of it is swallowed. Both are what a result that is valid but wrong would break.
    const double after = kernel::measureVolume(result);
    if (const auto most = mostCutOff(contourLength, contourTurning, contourSet, contourEdges, sets)) {
        const double allowed = *most * (1.0 + 1e-6) + 1e-9 * before;
        if (before - after > allowed) {
            k.problem = failedProblem(what, f.id,
                                      "the kernel made a body that is " + shortNumber(before - after) + " mm^3 smaller, but these chamfers cut off at most " + shortNumber(*most) +
                                          " mm^3; the result is wrong and is not used.",
                                      sets[contourSet.empty() ? 0 : contourSet[0]], std::nullopt);
            return k;
        }
    }
    const int facesBefore = static_cast<int>(body.faces.size());
    const int facesAfter = partCountOf(result, TopAbs_FACE);
    if (facesAfter < facesBefore) {
        k.problem = failedProblem(what, f.id,
                                  "the chamfers leave the body with " + std::to_string(facesAfter) + " faces instead of at least " + std::to_string(facesBefore) +
                                      "; a distance is so large that a face of the body vanishes.",
                                  sets[0], std::nullopt);
        return k;
    }

    k.shape = std::move(result);
    // The history of the builder, corrected for the edges and vertices it did not touch (naming::filletBuilderHistory).
    k.history = naming::filletBuilderHistory(*mk, *k.shape);
    // A chamfer neither splits a body nor joins pieces: the result has as many solids as the body had (one, unless an earlier cut left it in pieces).
    k.expect.solidCount = std::max(1, partCountOf(body.shape, TopAbs_SOLID));
    return k;
}

class ChamferKind final : public FeatureKind {
public:
    const char* type() const override { return "chamfer"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::ChamferFeature>(feature);
        if (f.sets.empty()) scan.bad(where + ".sets (" + f.id + ") is empty; a chamfer needs at least one set of edges.");
        const std::string body = f.sets.empty() || f.sets[0].edges.empty() ? std::string() : f.sets[0].edges[0].body;
        std::set<std::pair<std::string, std::string>> seen;
        for (std::size_t i = 0; i < f.sets.size(); ++i) {
            const protocol::ChamferSet& set = f.sets[i];
            const std::string at = where + ".sets[" + std::to_string(i) + "]";
            checkPartsOfOneBody(partRefs(set.edges), scan, at + ".edges", f.id, 1, body);
            for (const auto& e : set.edges)
                if (!seen.insert({e.body, e.edge}).second) scan.bad(at + ".edges (" + f.id + ") names the edge \"" + e.edge + "\" that another set names; an edge belongs to one set.");
            if (set.kind != "equal" && set.kind != "twoDistances" && set.kind != "distanceAngle")
                scan.bad(at + ".kind (" + f.id + ") is \"" + set.kind + "\"; it is equal, twoDistances or distanceAngle.");
            // Each kind of chamfer with exactly its own values.
            const bool two = set.kind == "twoDistances", angle = set.kind == "distanceAngle";
            if (two != set.distance2.has_value())
                scan.bad(at + ".distance2 (" + f.id + ") " + (two ? "is missing; a chamfer with two distances needs it." : "is only allowed with the kind twoDistances."));
            if (angle != set.angle.has_value())
                scan.bad(at + ".angle (" + f.id + ") " + (angle ? "is missing; a chamfer with a distance and an angle needs it." : "is only allowed with the kind distanceAngle."));
            if (set.flip.value_or(false) && !two && !angle)
                scan.bad(at + ".flip (" + f.id + ") is only allowed with the kinds twoDistances and distanceAngle; an equal chamfer has no first face.");
            const auto distance = [&](const protocol::Quantity& q, const char* field) {
                const double v = checkLength(q, scan, at + "." + field, f.id);
                if (!(v >= kMinDistanceMm))
                    scan.bad(at + "." + field + ".value (" + f.id + ") is " + exactNumber(v) + " mm; a chamfer needs a distance of at least " + exactNumber(kMinDistanceMm) + " mm.");
            };
            distance(set.distance, "distance");
            if (set.distance2) distance(*set.distance2, "distance2");
            if (set.angle) {
                const double a = checkAngle(*set.angle, scan, at + ".angle", f.id);
                if (!(a > 0.0 && a < 90.0))
                    scan.bad(at + ".angle.value (" + f.id + ") is " + exactNumber(a) + " degrees; the chamfer face stands at an angle greater than 0 and less than 90 degrees to the first face.");
            }
        }
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ChamferFeature>(feature);
        std::vector<std::string> out;
        for (const auto& set : f.sets) addPartsNeeds(partRefs(set.edges), ctx, out);
        return out;
    }

    // The key holds what the chamfers are made from: the edges as named, the kind and the numbers of each set, and the state of the body. The id
    // is in it because every name of the chamfer faces starts with it; the step's own name and the other fields are not.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ChamferFeature>(feature);
        StepKey k;
        const std::string& body = f.sets.front().edges.front().body;
        k.text = "chamfer\n" + f.id + "\n" + body + " " + ctx.stateKey(body);
        for (const auto& set : f.sets) {
            k.text += "\nset " + set.kind + " " + exactNumber(set.distance.value);
            if (set.distance2) k.text += " " + exactNumber(set.distance2->value);
            if (set.angle) k.text += " " + exactNumber(set.angle->value);
            if (set.flip.value_or(false)) k.text += " flip";
            for (const auto& e : set.edges) k.text += "\nedge " + e.edge;
        }
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved*) const override {
        const auto& f = as<protocol::ChamferFeature>(feature);
        ModifyParams p;
        p.step = f.id;
        p.what = "Chamfer " + f.id;
        p.bodyId = f.sets.front().edges.front().body;
        std::vector<SetValues> sets;
        for (std::size_t i = 0; i < f.sets.size(); ++i) {
            const std::string at = "sets[" + std::to_string(i) + "]";
            PartList edges{at + ".edges", {}, naming::RefKind::Edge};
            for (const auto& e : f.sets[i].edges) edges.names.push_back(e.edge);
            p.lists.push_back(std::move(edges));
            sets.push_back(valuesOf(f.sets[i], at));
        }
        return modifyBody(p, ctx, [&](const ModifyInput& in) { return chamferKernel(f, sets, in, p.what); });
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(chamfer, hc::features::ChamferKind)
