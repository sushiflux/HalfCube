#include "features/face_offset_ops.hpp"

#include "features/thicken_ops.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeSolid.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepGProp.hxx>
#include <BRepGProp_Face.hxx>
#include <BRepLib.hxx>
#include <BRepOffset_MakeOffset.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <ChFi3d.hxx>
#include <GProp_GProps.hxx>
#include <GeomAPI_ProjectPointOnSurf.hxx>
#include <NCollection_DataMap.hxx>
#include <NCollection_List.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Shell.hxx>
#include <TopoDS_Solid.hxx>
#include <gp_Pln.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <map>
#include <memory>
#include <set>
#include <utility>

namespace hc::features::face_offset {

using model::Named;
using model::detail::AncestorMap;
using model::detail::exactText;
using model::detail::ShapeMap;

namespace {

// The tolerance the offset algorithm works with: with it every case of offset_face_test.cpp is exact.
constexpr double kKernelTolerance = 1e-6;
// Two outward normals closer than this (radians) are the same direction: two pieces of one plane.
constexpr double kSameDirection = 1e-7;
// The shortest way to a face counts as "ahead" when it leaves the moving face at most this far off the direction of the move
// (cos 60 degrees). A looser test counted the floor beside the wall of a slot (measured: refused at 10 mm, valid up to 20 mm).
constexpr double kAheadCosine = 0.5;
// Two points closer than this touch.
constexpr double kTouch = 1e-7;

[[noreturn]] void cancelledNow(const Params& p) { throw EngineError(protocol::err::kCancelled, p.what + " was cancelled."); }

void stopIfCancelled(const Params& p) {
    if (p.cancelled && p.cancelled()) cancelledNow(p);
}

double areaOf(const TopoDS_Shape& face) {
    GProp_GProps props;
    if (kernel::hasFreeForm(face)) BRepGProp::SurfaceProperties(face, props, 1e-9);
    else BRepGProp::SurfaceProperties(face, props);
    return props.Mass();
}

// The outward normal of a face (as it lies in its solid) at the point of its surface nearest to `at`.
gp_Dir outwardAt(const TopoDS_Face& face, const gp_Pnt& at) {
    const occ::handle<Geom_Surface> surface = BRep_Tool::Surface(face);
    GeomAPI_ProjectPointOnSurf projection(at, surface);
    double u = 0.0, v = 0.0;
    if (projection.NbPoints() > 0) projection.LowerDistanceParameters(u, v);
    BRepGProp_Face props(face);
    gp_Pnt on;
    gp_Vec normal;
    props.Normal(u, v, on, normal);
    return normal.Magnitude() > 1e-12 ? gp_Dir(normal) : gp_Dir(0, 0, 1);
}

// Whether two faces meet smoothly along an edge: tangent continuity on the edge, two pieces of one plane, or what the offset
// algorithm itself takes for tangent (ChFi3d::IsTangentFaces, the test BRepOffset_MakeOffset uses to join faces).
bool tangentAt(const TopoDS_Edge& edge, const TopoDS_Face& a, const TopoDS_Face& b) {
    const bool planes = BRepAdaptor_Surface(a).GetType() == GeomAbs_Plane && BRepAdaptor_Surface(b).GetType() == GeomAbs_Plane;
    if (planes) {
        if (BRep_Tool::Continuity(edge, a, b) > GeomAbs_C0) return true;
        const BRepAdaptor_Curve curve(edge);
        const gp_Pnt middle = curve.Value(0.5 * (curve.FirstParameter() + curve.LastParameter()));
        return outwardAt(a, middle).Angle(outwardAt(b, middle)) < kSameDirection;
    }
    return ChFi3d::IsTangentFaces(edge, a, b);
}

// The outward normal of a planar face as it lies in its solid.
gp_Dir planeNormal(const TopoDS_Face& face) {
    const BRepAdaptor_Surface surface(face);
    return model::detail::outwardNormal(face, surface.Plane());
}

double distanceBetween(const TopoDS_Shape& a, const TopoDS_Shape& b) {
    BRepExtrema_DistShapeShape d(a, b);
    return d.IsDone() ? d.Value() : std::numeric_limits<double>::infinity();
}

double diagonalOf(const TopoDS_Shape& shape) {
    Bnd_Box box;
    BRepBndLib::Add(shape, box);
    return box.IsVoid() ? 0.0 : std::sqrt(box.SquareExtent());
}

protocol::Problem problemOf(const char* code, const Params& p, const std::string& why, std::vector<std::string> refs) {
    refs.insert(refs.begin(), p.bodyId);
    return makeProblem(code, p.what + ": " + why, std::move(refs));
}

std::vector<std::string> namesOf(const std::vector<const Named*>& faces) {
    std::vector<std::string> out;
    for (const Named* n : faces) out.push_back(n->name);
    return out;
}

protocol::Problem failedProblem(const Params& p, const std::vector<const Named*>& faces, const std::string& why) {
    protocol::Problem problem = problemOf(protocol::problem::kOffsetFaceFailed, p, why, namesOf(faces));
    problem.values = std::map<std::string, double>{{"distance", p.distance}};
    return problem;
}

// The smallest limit found so far, with what set it (for the message).
struct Limit {
    double value = std::numeric_limits<double>::infinity();
    std::string why;
    void take(double v, const std::string& reason) {
        if (v < value) {
            value = v;
            why = reason;
        }
    }
};

} // namespace

// ------------------------------------------------------------------------------------------------ the checks before the kernel

Reach checkReach(const model::BodyShape& body, const std::vector<const Named*>& faces, const Params& p) {
    Reach out;
    const double d = p.distance;
    if (!std::isfinite(d) || !(std::abs(d) >= kMinDistanceMm)) {
        out.problem = failedProblem(p, faces, "a distance of " + exactText(d) + " mm moves nothing.");
        return out;
    }
    const double sign = d > 0 ? 1.0 : -1.0;
    const double reach = std::abs(d);

    ShapeMap all;
    const std::vector<std::string> nameAt = model::detail::namesByIndex(body.shape, body.faces, TopAbs_FACE, all);
    const auto nameOf = [&](const TopoDS_Shape& f) {
        const int at = all.FindIndex(f);
        return at > 0 && !nameAt[static_cast<std::size_t>(at - 1)].empty() ? nameAt[static_cast<std::size_t>(at - 1)] : std::string("?");
    };
    AncestorMap edgeFaces, vertexFaces;
    TopExp::MapShapesAndUniqueAncestors(body.shape, TopAbs_EDGE, TopAbs_FACE, edgeFaces);
    TopExp::MapShapesAndUniqueAncestors(body.shape, TopAbs_VERTEX, TopAbs_FACE, vertexFaces);

    std::vector<TopoDS_Face> chosen;
    ShapeMap chosenMap;
    for (const Named* n : faces) {
        chosen.push_back(model::detail::faceInSolid(body, *n));
        chosenMap.Add(chosen.back());
    }

    // 2. Smooth neighbours that stay where they are.
    std::vector<std::string> smooth;
    std::set<std::string> seenSmooth;
    for (const TopoDS_Face& f : chosen) {
        stopIfCancelled(p);
        for (TopExp_Explorer ex(f, TopAbs_EDGE); ex.More(); ex.Next()) {
            const TopoDS_Edge& e = TopoDS::Edge(ex.Current());
            if (BRep_Tool::Degenerated(e)) continue;
            const int at = edgeFaces.FindIndex(e);
            if (at == 0) continue;
            for (const TopoDS_Shape& g : edgeFaces(at)) {
                if (g.IsSame(f) || chosenMap.Contains(g)) continue;
                if (!tangentAt(e, f, TopoDS::Face(g))) continue;
                const std::string name = nameOf(g);
                if (seenSmooth.insert(name).second) smooth.push_back(name);
            }
        }
    }
    if (!smooth.empty()) {
        std::string list;
        for (const std::string& s : smooth) list += (list.empty() ? "" : ", ") + s;
        out.problem = problemOf(protocol::problem::kOffsetFaceTangent, p,
                                "a chosen face meets a neighbouring face smoothly that does not move with it (" + list +
                                    "); the result would be valid but meaningless. Choose that face too or change the rounding.",
                                smooth);
        return out;
    }

    // 3. How far the faces may move.
    Limit limit;
    const double far = diagonalOf(body.shape) + 10.0;
    for (const TopoDS_Face& f : chosen) {
        stopIfCancelled(p);
        // a. The radius of curvature on the side the face moves to (a cylinder shrinks to its axis).
        const double bend = thicken::bendOf(f, static_cast<int>(sign)).toward;
        if (bend > 0.0) limit.take(1.0 / bend, "the face would shrink to its own centre of curvature");

        // The faces that share a corner with f: they follow the move, so they are no obstacle of their own (rule c skips them).
        ShapeMap near;
        for (TopExp_Explorer v(f, TopAbs_VERTEX); v.More(); v.Next()) {
            const int at = vertexFaces.FindIndex(v.Current());
            if (at > 0)
                for (const TopoDS_Shape& g : vertexFaces(at)) near.Add(g);
        }

        // b. A flat face: how far each face at its corners reaches beyond its plane in the direction of the move. Moving past that end
        //    leaves the neighbour nothing to be trimmed to (the top of a box through the far end of its sides, the base past the top of
        //    a boss on it).
        const BRepAdaptor_Surface surface(f);
        const bool flat = surface.GetType() == GeomAbs_Plane;
        gp_Vec move;
        if (flat) {
            move = gp_Vec(planeNormal(f)) * sign;
            const gp_Pnt origin = surface.Plane().Location();
            const gp_Pnt farPoint = origin.Translated(move * far);
            const TopoDS_Face wall = BRepBuilderAPI_MakeFace(gp_Pln(farPoint, gp_Dir(move)), -4 * far, 4 * far, -4 * far, 4 * far).Face();
            for (int i = 1; i <= near.Extent(); ++i) {
                if (near(i).IsSame(f)) continue;
                const double extent = far - distanceBetween(near(i), wall);
                if (extent > kTouch) limit.take(extent, "the face would pass the end of its neighbour " + nameOf(near(i)));
            }
        }

        // c. Every other face of the body that lies ahead within reach.
        Bnd_Box fBox;
        BRepBndLib::Add(f, fBox);
        TopoDS_Shape sweep;  // the prism a flat face sweeps over the distance, made when first needed
        for (int i = 1; i <= all.Extent(); ++i) {
            const TopoDS_Face g = TopoDS::Face(all(i));
            if (g.IsSame(f) || near.Contains(g)) continue;
            const bool both = chosenMap.Contains(g);
            const double look = (both ? 2.0 : 1.0) * reach + kSafetyGapMm;
            Bnd_Box gBox;
            BRepBndLib::Add(g, gBox);
            if (fBox.Distance(gBox) > look + 1.0) continue;
            BRepExtrema_DistShapeShape between(f, g);
            if (!between.IsDone()) continue;
            const double gap = between.Value();
            if (gap > look) continue;
            // How fast the gap closes per unit of the move, at the closest points: the chosen face moves along its outward normal
            // (times the sign), a chosen g moves along its own.
            double closing = 0.0;
            bool ahead = false;
            for (int k = 1; k <= between.NbSolution(); ++k) {
                const gp_Pnt a = between.PointOnShape1(k), b = between.PointOnShape2(k);
                if (a.Distance(b) < kTouch) {
                    ahead = true;
                    closing = std::max(closing, 1.0);
                    continue;
                }
                const gp_Vec way = gp_Vec(a, b).Normalized();
                double c = way.Dot(gp_Vec(outwardAt(f, a)) * sign);
                if (both) c -= way.Dot(gp_Vec(outwardAt(g, b)) * sign);
                if (c >= kAheadCosine) {
                    ahead = true;
                    closing = std::max(closing, c);
                }
            }
            // A flat face that does not see g straight ahead may still sweep into it further along (a face beside the nearest point).
            if (!ahead && flat && !both) {
                if (sweep.IsNull()) sweep = BRepPrimAPI_MakePrism(f, move * reach).Shape();
                if (distanceBetween(sweep, g) < kTouch) {
                    ahead = true;
                    closing = 1.0;
                }
            }
            if (!ahead) continue;
            limit.take(gap / std::max(1.0, closing), "the face would reach " + nameOf(g) + (both ? ", which moves toward it" : ""));
        }
    }

    out.allowed = std::isfinite(limit.value) ? std::max(0.0, limit.value - kSafetyGapMm) : limit.value;
    if (reach > out.allowed + 1e-9) {
        protocol::Problem problem = problemOf(protocol::problem::kOffsetFaceThrough, p,
                                              "moved by " + exactText(d) + " mm, " + limit.why + " (at " + exactText(limit.value) +
                                                  " mm); at most " + exactText(out.allowed) + " mm are checked as safe.",
                                              namesOf(faces));
        problem.values = std::map<std::string, double>{{"distance", d}, {"allowed", out.allowed}};
        out.problem = std::move(problem);
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ the kernel step

namespace {

using ImageMap = NCollection_DataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher>;

// What the history refers to: the builders (their images) and the images of every part of the body that changed.
struct OffsetRun {
    std::vector<std::unique_ptr<BRepOffset_MakeOffset>> builders;
    ImageMap images;
    ShapeMap removed;
    NCollection_List<TopoDS_Shape> none;
};

// Matches the edges or vertices of one solid before and after the move: every one is told apart by the faces it lies between (an
// edge between the moved top and a side is still the edge between them). Where several share the same faces (two edges between
// one pair of faces), the nearest pairs are taken first. One left over before is removed; one left over after is new (named after
// its neighbours by the seam).
void matchByFaces(const TopoDS_Shape& before, const TopoDS_Shape& after, TopAbs_ShapeEnum kind, const ShapeMap& bodyFaces,
                  const std::map<int, int>& originOfAfterFace, const ShapeMap& afterFaces, OffsetRun& run) {
    AncestorMap beforeAnc, afterAnc;
    TopExp::MapShapesAndUniqueAncestors(before, kind, TopAbs_FACE, beforeAnc);
    TopExp::MapShapesAndUniqueAncestors(after, kind, TopAbs_FACE, afterAnc);
    std::map<std::vector<int>, std::pair<std::vector<TopoDS_Shape>, std::vector<TopoDS_Shape>>> groups;
    for (int i = 1; i <= beforeAnc.Extent(); ++i) {
        std::set<int> key;
        for (const TopoDS_Shape& f : beforeAnc(i)) key.insert(bodyFaces.FindIndex(f));
        groups[std::vector<int>(key.begin(), key.end())].first.push_back(beforeAnc.FindKey(i));
    }
    for (int i = 1; i <= afterAnc.Extent(); ++i) {
        std::set<int> key;
        bool known = true;
        for (const TopoDS_Shape& f : afterAnc(i)) {
            const auto it = originOfAfterFace.find(afterFaces.FindIndex(f));
            if (it == originOfAfterFace.end()) known = false;
            else key.insert(it->second);
        }
        if (known) groups[std::vector<int>(key.begin(), key.end())].second.push_back(afterAnc.FindKey(i));
    }
    for (auto& [key, lists] : groups) {
        auto& [was, now] = lists;
        std::vector<bool> taken(now.size(), false), given(was.size(), false);
        std::vector<std::pair<double, std::pair<std::size_t, std::size_t>>> pairs;
        for (std::size_t a = 0; a < was.size(); ++a) {
            const gp_Pnt ca = model::detail::centreOf(was[a]);
            for (std::size_t b = 0; b < now.size(); ++b) pairs.push_back({ca.Distance(model::detail::centreOf(now[b])), {a, b}});
        }
        std::sort(pairs.begin(), pairs.end(), [](const auto& x, const auto& y) { return x.first < y.first; });
        for (const auto& [dist, ab] : pairs) {
            if (given[ab.first] || taken[ab.second]) continue;
            given[ab.first] = taken[ab.second] = true;
            if (!was[ab.first].IsSame(now[ab.second])) {
                NCollection_List<TopoDS_Shape> one;
                one.Append(now[ab.second]);
                run.images.Bind(was[ab.first], one);
            }
        }
        for (std::size_t a = 0; a < was.size(); ++a)
            if (!given[a]) run.removed.Add(was[a]);
    }
}

KernelStep refusedStep(protocol::Problem problem) {
    KernelStep k;
    k.problem = std::move(problem);
    return k;
}

} // namespace

KernelStep offsetFaces(const ModifyInput& in, const Params& p) {
    const std::vector<const Named*>& named = in.parts.at(0);
    const Reach reach = checkReach(in.body, named, p);
    if (reach.problem) return refusedStep(*reach.problem);

    kernel::Interrupt interrupt(p.cancelled);
    auto run = std::make_shared<OffsetRun>();

    ShapeMap bodyFaces;
    TopExp::MapShapes(in.body.shape, TopAbs_FACE, bodyFaces);
    ShapeMap chosen;
    for (const Named* n : named) chosen.Add(model::detail::faceInSolid(in.body, *n));

    std::vector<TopoDS_Shape> solids;
    for (TopExp_Explorer ex(in.body.shape, TopAbs_SOLID); ex.More(); ex.Next()) solids.push_back(ex.Current());
    if (solids.empty()) return refusedStep(failedProblem(p, named, "the body holds no solid."));

    std::vector<TopoDS_Shape> results;
    double volumeChange = 0.0, volumeSlack = 0.0;
    for (const TopoDS_Shape& solid : solids) {
        ShapeMap own;
        TopExp::MapShapes(solid, TopAbs_FACE, own);
        std::vector<TopoDS_Face> mine;
        for (int i = 1; i <= own.Extent(); ++i)
            if (chosen.Contains(own(i))) mine.push_back(TopoDS::Face(own(i)));
        if (mine.empty()) {
            results.push_back(solid);  // a solid of the body without a chosen face stays as it is
            continue;
        }

        auto mk = std::make_unique<BRepOffset_MakeOffset>();
        mk->Initialize(solid, 0.0, kKernelTolerance, BRepOffset_Skin, false, false, GeomAbs_Intersection, false, false);
        for (const TopoDS_Face& f : mine) mk->SetOffsetOnFace(f, p.distance);
        mk->MakeOffsetShape(interrupt.range());
        interrupt.throwIfStopped(p.what);
        if (!mk->IsDone()) return refusedStep(failedProblem(p, named, "the kernel cannot move the faces by " + exactText(p.distance) + " mm."));
        // A move the checks let through but the kernel could not finish comes back as a null shape: nothing else of the builder or the
        // shape is read before this test (reading it ends the process).
        const TopoDS_Shape raw = mk->Shape();
        if (raw.IsNull()) return refusedStep(failedProblem(p, named, "the kernel gave no shape for a move of " + exactText(p.distance) + " mm."));
        if (!BRepCheck_Analyzer(raw).IsValid())
            return refusedStep(failedProblem(p, named, "the moved faces do not close into a valid solid at " + exactText(p.distance) + " mm."));
        interrupt.throwIfStopped(p.what);

        // The offset of a solid comes back as a solid or as a shell; it becomes one solid, oriented outward.
        TopoDS_Shape made;
        if (raw.ShapeType() == TopAbs_SOLID) made = raw;
        else {
            for (TopExp_Explorer ex(raw, TopAbs_SOLID); ex.More() && made.IsNull(); ex.Next()) made = ex.Current();
            if (made.IsNull()) {
                BRepBuilderAPI_MakeSolid ms;
                int shells = 0;
                for (TopExp_Explorer ex(raw, TopAbs_SHELL); ex.More(); ex.Next(), ++shells) ms.Add(TopoDS::Shell(ex.Current()));
                if (shells > 0 && ms.IsDone()) made = ms.Solid();
            }
        }
        if (made.IsNull() || made.ShapeType() != TopAbs_SOLID) return refusedStep(failedProblem(p, named, "the moved faces do not close into a solid."));
        TopoDS_Solid oriented = TopoDS::Solid(made);
        if (!BRepLib::OrientClosedSolid(oriented)) return refusedStep(failedProblem(p, named, "the solid the kernel built cannot be oriented."));
        results.push_back(oriented);

        // The faces: every face of the result is the offset image of one face of the solid.
        ShapeMap afterFaces;
        TopExp::MapShapes(oriented, TopAbs_FACE, afterFaces);
        std::map<int, int> originOfAfterFace;
        const BRepAlgo_Image& image = mk->OffsetFacesFromShapes();
        for (int i = 1; i <= own.Extent(); ++i) {
            const TopoDS_Shape& f = own(i);
            NCollection_List<TopoDS_Shape> reached;
            if (image.HasImage(f)) {
                NCollection_List<TopoDS_Shape> last;
                image.LastImage(f, last);
                for (const TopoDS_Shape& g : last)
                    if (afterFaces.Contains(g)) reached.Append(g);
            } else if (afterFaces.Contains(f)) {
                reached.Append(f);
            }
            if (reached.IsEmpty()) {
                run->removed.Add(f);
                continue;
            }
            for (const TopoDS_Shape& g : reached) originOfAfterFace[afterFaces.FindIndex(g)] = bodyFaces.FindIndex(f);
            if (!(reached.Size() == 1 && reached.First().IsSame(f))) run->images.Bind(f, reached);
            if (chosen.Contains(f)) {
                const double before = areaOf(f);
                double after = 0.0;
                for (const TopoDS_Shape& g : reached) after += areaOf(g);
                // The volume between the face before and after: the move times an area between the two (exact for a face whose
                // neighbours stand upright, and for a cylinder, whose area grows linearly with the radius).
                volumeChange += p.distance * 0.5 * (before + after);
                volumeSlack += std::abs(p.distance) * 0.5 * std::abs(after - before);
            }
        }
        matchByFaces(solid, oriented, TopAbs_EDGE, bodyFaces, originOfAfterFace, afterFaces, *run);
        matchByFaces(solid, oriented, TopAbs_VERTEX, bodyFaces, originOfAfterFace, afterFaces, *run);
        run->builders.push_back(std::move(mk));
    }

    KernelStep k;
    if (results.size() == 1) {
        k.shape = results.front();
    } else {
        TopoDS_Compound compound;
        BRep_Builder builder;
        builder.MakeCompound(compound);
        for (const TopoDS_Shape& s : results) builder.Add(compound, s);
        k.shape = compound;
    }
    k.history = naming::ShapeHistory{[run](const TopoDS_Shape& s) { return run->removed.Contains(s); },
                                     [run](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& {
                                         const NCollection_List<TopoDS_Shape>* found = run->images.Seek(s);
                                         return found ? *found : run->none;
                                     }};
    const double volumeBefore = model::detail::volumeOf(in.body.shape);
    const double expected = volumeBefore + volumeChange;
    k.expect.volume = expected;
    k.expect.relativeTolerance = (volumeSlack + 1e-9) / std::max(std::abs(expected), 1e-9) + 1e-6;
    k.expect.solidCount = static_cast<int>(solids.size());
    k.keep = run;
    return k;
}

StepOutcome buildOffsetStep(const Params& p, const std::vector<std::string>& faceNames, const StepContext& ctx) {
    Params params = p;
    if (!params.cancelled) params.cancelled = ctx.cancelled();
    ModifyParams mp;
    mp.step = params.step;
    mp.what = params.what;
    mp.bodyId = params.bodyId;
    PartList list;
    list.field = "faces";
    list.kind = naming::RefKind::Face;
    list.names = faceNames;
    mp.lists.push_back(std::move(list));
    // A moved face is the same face; an edge or corner the move makes anew (none in the measured cases) is named after its neighbours.
    mp.newParts = true;
    return modifyBody(mp, ctx, [&](const ModifyInput& in) { return offsetFaces(in, params); });
}

} // namespace hc::features::face_offset
