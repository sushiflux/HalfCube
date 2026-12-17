#include "features/emboss_ops.hpp"

#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"
#include "naming/edge_direction.hpp"
#include "naming/face_direction.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Common.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_Copy.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepClass_FaceClassifier.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepGProp.hxx>
#include <BRepLib.hxx>
#include <BRepOffset_MakeOffset.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepTools.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <GProp_GProps.hxx>
#include <NCollection_List.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Shell.hxx>
#include <TopoDS_Solid.hxx>
#include <TopoDS_TShape.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Trsf.hxx>

#include <algorithm>
#include <cmath>
#include <map>
#include <set>

namespace hc::features::emboss {

using model::BodyShape;
using model::detail::centreOf;
using model::detail::exactText;
using model::detail::ShapeMap;

namespace {

// The tolerance the faces are thickened with (mm).
constexpr double kOffsetTolerance = 1e-7;
// Below this |cos| between a face normal and the projection direction a face is seen edge-on: it neither faces the projection nor
// turns away from it.
constexpr double kEdgeOn = 1e-7;
// Points per edge when the vector area is summed from the boundary: enough to tell which way faces look, which is all it decides.
constexpr int kBoundarySamples = 64;
// The grid of parameters a face is sampled on for its normals and its region (inside points only).
constexpr int kSampleGrid = 5;

gp_Vec toVec(model::Vec3d v) { return gp_Vec(v.x, v.y, v.z); }
gp_Pnt toPnt(model::Vec3d v) { return gp_Pnt(v.x, v.y, v.z); }

// What a face of the tool is, from the face of slab or prism it comes from.
enum class Role { Wall, Cap, Base, Rim, Far };

struct Tag {
    Role role = Role::Far;
    int region = -1;    // walls: the region of the prism
    std::string curve;  // walls: the curve or piece id of the outline
};

// A solid of the tool and what each of its faces is (the faces the boolean made from no input face are left out).
struct Piece {
    TopoDS_Shape solid;
    std::vector<std::pair<TopoDS_Face, Tag>> faces;
};

// Points strictly inside a face (classified against its boundary) on a grid over its parameter range, with their parameters.
struct FacePoint {
    gp_Pnt point;
    double u = 0.0, v = 0.0;
};
std::vector<FacePoint> insidePoints(const TopoDS_Face& face, int grid) {
    std::vector<FacePoint> out;
    double u0 = 0.0, u1 = 0.0, v0 = 0.0, v1 = 0.0;
    BRepTools::UVBounds(face, u0, u1, v0, v1);
    const BRepAdaptor_Surface surface(face, false);
    const double tolerance = BRep_Tool::Tolerance(face);
    for (int i = 0; i < grid; ++i)
        for (int j = 0; j < grid; ++j) {
            const double u = u0 + (u1 - u0) * (i + 0.5) / grid;
            const double v = v0 + (v1 - v0) * (j + 0.5) / grid;
            if (BRepClass_FaceClassifier(face, gp_Pnt2d(u, v), tolerance).State() != TopAbs_IN) continue;
            out.push_back({surface.Value(u, v), u, v});
        }
    return out;
}

// Inside points of a face, the grid made finer until at least one is found (a thin sliver); empty only for a face with no inside.
std::vector<FacePoint> samplesOf(const TopoDS_Face& face) {
    for (int grid : {kSampleGrid, 2 * kSampleGrid + 1, 8 * kSampleGrid + 1}) {
        std::vector<FacePoint> found = insidePoints(face, grid);
        if (!found.empty()) return found;
    }
    return {};
}

// The unit normal of a face at (u, v) as the face lies in its solid (pointing out of the material), or nothing at a singular point.
std::optional<gp_Dir> normalAt(const TopoDS_Face& face, double u, double v) {
    const BRepAdaptor_Surface surface(face, false);
    gp_Pnt p;
    gp_Vec du, dv;
    surface.D1(u, v, p, du, dv);
    gp_Vec n = du.Crossed(dv);
    if (n.Magnitude() <= 1e-12) return std::nullopt;
    if (face.Orientation() == TopAbs_REVERSED) n.Reverse();
    return gp_Dir(n);
}

// The faces as one shape to thicken: one face as it is, several as a shell (they share their edges in the body, so the shell is
// connected where they meet). A copy, so the slab shares no topology with the body that is combined with it later.
TopoDS_Shape facesToThicken(const std::vector<TargetFace>& faces) {
    TopoDS_Shape shape;
    if (faces.size() == 1) {
        shape = faces.front().face;
    } else {
        BRep_Builder builder;
        TopoDS_Shell shell;
        builder.MakeShell(shell);
        for (const TargetFace& f : faces) builder.Add(shell, f.face);
        shape = shell;
    }
    return BRepBuilderAPI_Copy(shape, true, false).Shape();
}

class Builder {
public:
    Builder(const BodyShape& body, const std::vector<TargetFace>& faces, const std::vector<SketchProfile>& profiles, const EmbossParams& p)
        : body_(body), faces_(faces), profiles_(profiles), p_(p), interrupt_(p.cancelled) {}

    EmbossOutcome run() {
        try {
            return build();
        } catch (const EngineError&) {
            throw;
        } catch (const Standard_Failure&) {
            stopHere();
            out_.problem = makeProblem(protocol::problem::kKernelFailed, p_.what + ": the kernel failed (" + model::detail::describeFailure() + ").");
            return std::move(out_);
        }
    }

private:
    void stopHere() const { interrupt_.throwIfStopped(p_.what); }

    EmbossOutcome fail(protocol::Problem problem) {
        out_.problem = std::move(problem);
        out_.tool.reset();
        return std::move(out_);
    }

    EmbossOutcome build() {
        if (faces_.empty() || profiles_.empty()) throw EngineError(protocol::err::kInternal, p_.what + ": no faces or no regions.");
        if (!(p_.depth > 0.0) || !std::isfinite(p_.depth)) throw EngineError(protocol::err::kInternal, p_.what + ": the depth is not a positive length.");
        const model::Frame& frame = profiles_.front().frame;
        const gp_Pnt origin = toPnt(frame.origin);
        const gp_Dir normal(toVec(frame.normal));
        const gp_Dir given = p_.direction.value_or(normal);
        if (std::abs(gp_Vec(given).Dot(gp_Vec(normal))) <= 1e-6)
            return fail(makeProblem(protocol::problem::kReferenceUnsuitable,
                                    p_.what + ": the direction lies in the plane of the sketch, so the regions cannot be projected along it. Choose a direction across the sketch plane.",
                                    {"direction"}));

        // The regions' faces on the sketch plane, each checked.
        for (const SketchProfile& sp : profiles_) {
            model::CheckedProfileFace checked = profileFace(sp.region, sp.frame, p_.what, p_.cancelled);
            if (!checked.face) return fail(checked.problem ? *checked.problem : makeProblem(protocol::problem::kKernelFailed, p_.what + ": a region has no face."));
            regions_.push_back(std::move(*checked.face));
        }

        d_ = towardsFaces(given, origin);
        out_.direction = d_;

        // The slab: the faces thickened by the depth, outwards for an emboss, inwards for an engraving.
        const TopoDS_Shape thickened = facesToThicken(faces_);
        BRepOffset_MakeOffset offset;
        offset.Initialize(thickened, p_.engrave ? -p_.depth : p_.depth, kOffsetTolerance, BRepOffset_Skin, false, false, GeomAbs_Intersection, true);
        offset.MakeOffsetShape(interrupt_.range());
        stopHere();
        if (!offset.IsDone())
            return fail(makeProblem(protocol::problem::kKernelFailed,
                                    p_.what + ": the faces " + faceList() + " of body " + p_.bodyId + " cannot be thickened by " + exactText(p_.depth) +
                                        " mm (the kernel's offset failed, error " + std::to_string(static_cast<int>(offset.Error())) +
                                        "). A smaller depth may work where the faces bend tighter than the depth.",
                                    {p_.bodyId}));
        const TopoDS_Shape slab = orientedSolids(offset.Shape());
        stopHere();
        if (slab.IsNull())
            return fail(makeProblem(protocol::problem::kKernelFailed, p_.what + ": thickening the faces " + faceList() + " gave no solid.", {p_.bodyId}));

        slabFreeForm_ = kernel::hasFreeForm(slab);

        // The prisms of the regions reach through the whole box of body, faces and sketch, to both sides of the sketch plane.
        Bnd_Box box;
        BRepBndLib::Add(body_.shape, box);
        BRepBndLib::Add(slab, box);
        for (const model::ProfileFace& r : regions_) BRepBndLib::Add(r.face, box);
        const double reach = std::sqrt(box.SquareExtent()) + 2.0 * p_.depth + 1.0;
        // The slab's faces by what they are: on the chosen faces (base), at the depth from them (cap), or along their border (rim).
        std::vector<std::pair<TopoDS_Shape, Role>> slabRoles;
        for (TopExp_Explorer e(slab, TopAbs_FACE); e.More(); e.Next()) slabRoles.push_back({e.Current(), slabRole(TopoDS::Face(e.Current()), thickened)});
        stopHere();

        // tool = slab ∩ prism, one boolean per region. Each region's pieces are judged on their own (one that reaches round the outline,
        // one that misses the faces), and many small booleans are faster and steadier than one with every prism as a tool: with a text of
        // 20 letters on a cylinder the single boolean took about 3 s and left a stray piece along the cylinder's seam.
        std::vector<Piece> kept;
        for (std::size_t i = 0; i < regions_.size(); ++i)
            if (std::optional<protocol::Problem> problem = cutRegion(static_cast<int>(i), slab, reach, slabRoles, kept)) return fail(std::move(*problem));

        BodyShape tool = named(kept);
        out_.solids = static_cast<int>(kept.size());
        kernel::Expectation expect;
        expect.solidCount = out_.solids;
        const ToolCheck checked = checkTool(tool, expect, p_.what, p_.cancelled);
        out_.check = checked.check;
        out_.toolVolume = checked.check.volume;
        if (!checked.ok()) return fail(*checked.problem);
        out_.tool = std::move(tool);
        return std::move(out_);
    }

    // One region: its prism, the boolean with the slab, and the pieces of it on the near side of the faces, added to `kept`. A problem
    // when the region reaches round the outline of the faces (a piece facing both ways) or yields nothing on their near side.
    std::optional<protocol::Problem> cutRegion(int i, const TopoDS_Shape& slab, double reach, const std::vector<std::pair<TopoDS_Shape, Role>>& slabRoles, std::vector<Piece>& kept) {
        const std::string& key = profiles_[static_cast<std::size_t>(i)].region.key;
        const model::ProfileFace& region = regions_[static_cast<std::size_t>(i)];
        gp_Trsf behind;
        behind.SetTranslation(gp_Vec(d_) * -reach);
        BRepBuilderAPI_Transform placed(region.face, behind, true);
        BRepPrimAPI_MakePrism prism(TopoDS::Face(placed.Shape()), gp_Vec(d_) * (2.0 * reach), false, true);
        stopHere();
        if (!prism.IsDone()) return makeProblem(protocol::problem::kKernelFailed, p_.what + ": the kernel did not build the prism of region " + key + ".", {key});

        // The input faces of the boolean with what they are, the prism's walls first.
        std::vector<std::pair<TopoDS_Shape, Tag>> tags;
        for (const auto& [id, edge] : region.edges)
            for (const TopoDS_Shape& s : prism.Generated(placed.ModifiedShape(edge))) tags.push_back({s, Tag{Role::Wall, i, id}});
        tags.push_back({prism.FirstShape(), Tag{Role::Far, i, {}}});
        tags.push_back({prism.LastShape(), Tag{Role::Far, i, {}}});
        for (const auto& [face, role] : slabRoles) tags.push_back({face, Tag{role, i, {}}});

        BRepAlgoAPI_Common common;
        NCollection_List<TopoDS_Shape> arguments, tools;
        arguments.Append(slab);
        tools.Append(prism.Shape());
        common.SetArguments(arguments);
        common.SetTools(tools);
        common.SetNonDestructive(true);
        // Intersecting a free-form slab with the many walls of a letter is where the time goes; its pairs of faces run on several threads.
        common.SetRunParallel(slabFreeForm_);
        common.Build(interrupt_.range());
        stopHere();
        if (!common.IsDone() || common.HasErrors())
            return makeProblem(protocol::problem::kKernelFailed,
                               p_.what + ": the kernel could not cut region " + key + " out of the thickened faces (" + model::detail::kernelErrors(common) + ").", {key});
        const TopoDS_Shape cut = common.Shape();

        ShapeMap cutFaces;
        TopExp::MapShapes(cut, TopAbs_FACE, cutFaces);
        std::vector<std::optional<Tag>> tagAt(static_cast<std::size_t>(cutFaces.Extent()));
        for (const auto& [input, tag] : tags) {
            if (common.IsDeleted(input)) continue;
            const NCollection_List<TopoDS_Shape>& modified = common.Modified(input);
            const auto put = [&](const TopoDS_Shape& s) {
                const int at = cutFaces.FindIndex(s);
                if (at > 0 && !tagAt[static_cast<std::size_t>(at - 1)]) tagAt[static_cast<std::size_t>(at - 1)] = tag;
            };
            if (modified.IsEmpty()) put(input);
            for (const TopoDS_Shape& s : modified) put(s);
        }

        // Every solid of the boolean: whether it lies on the near side of the faces, told by the normals of its cap and base.
        bool reached = false;
        for (TopExp_Explorer e(cut, TopAbs_SOLID); e.More(); e.Next()) {
            stopHere();
            int front = 0, back = 0;
            Piece piece{e.Current(), {}};
            for (TopExp_Explorer fe(piece.solid, TopAbs_FACE); fe.More(); fe.Next()) {
                const TopoDS_Face face = TopoDS::Face(fe.Current());
                const int at = cutFaces.FindIndex(face);
                if (at <= 0) continue;
                const std::optional<Tag>& tag = tagAt[static_cast<std::size_t>(at - 1)];
                if (!tag || tag->role == Role::Far) continue;
                piece.faces.push_back({face, *tag});
                if (tag->role != Role::Cap && tag->role != Role::Base) continue;
                // The outward normal of the chosen face at a point: the tool's own normal there, turned where the tool lies on the other
                // side of the face (the base of a raised part, the floor of an engraving).
                const double sign = (tag->role == Role::Cap) != p_.engrave ? 1.0 : -1.0;
                for (const FacePoint& fp : samplesOf(face)) {
                    const std::optional<gp_Dir> n = normalAt(face, fp.u, fp.v);
                    if (!n) continue;
                    const double facing = sign * gp_Vec(*n).Dot(gp_Vec(d_));
                    if (facing < -kEdgeOn) ++front;
                    else if (facing > kEdgeOn) ++back;
                }
            }
            if (front > 0 && back > 0)
                return makeProblem(protocol::problem::kReferenceUnsuitable,
                                   p_.what + ": region " + key + " reaches round the outline of the faces " + faceList() +
                                       " as seen along the direction, so part of it would land on their far side. Make the region smaller or choose another direction.",
                                   {key});
            if (front == 0) continue;  // the far side of the faces, or faces seen edge-on: nothing lands there
            kept.push_back(std::move(piece));
            reached = true;
        }
        if (!reached)
            return makeProblem(protocol::problem::kEmbossOutsideFace,
                               p_.what + ": region " + key + " lies entirely outside the faces " + faceList() + " of body " + p_.bodyId +
                                   ", seen along the direction. Move the region or choose other faces.",
                               {key});
        return std::nullopt;
    }

    // The direction turned so the regions come towards the faces from the side they look to (see emboss_ops.hpp).
    gp_Dir towardsFaces(const gp_Dir& given, const gp_Pnt& origin) const {
        double area = 0.0;
        gp_XYZ weighted(0.0, 0.0, 0.0);
        for (const TargetFace& f : faces_) {
            GProp_GProps props;
            BRepGProp::SurfaceProperties(f.face, props);
            area += props.Mass();
            weighted += props.CentreOfMass().XYZ() * props.Mass();
        }
        const double flux = vectorArea(faces_).Dot(gp_Vec(given));
        if (std::abs(flux) > 1e-6 * area) return flux > 0.0 ? given.Reversed() : given;
        if (area > 0.0) {
            const gp_Pnt centre(weighted / area);
            const double side = gp_Vec(origin, centre).Dot(gp_Vec(given));
            if (std::abs(side) > 1e-6 * (1.0 + std::sqrt(area))) return side > 0.0 ? given : given.Reversed();
        }
        // Undecided (the sketch plane runs through the middle of a whole cylinder): from the side the sketch looks to, against its normal,
        // so the regions land on the half that faces the one who looks at the sketch.
        return given.Reversed();
    }

    // The solids of the offset, each turned so its material is inside (a thickened face can come out inside-out, its volume then negative,
    // and a boolean with it finds nothing). Null when there is none.
    static TopoDS_Shape orientedSolids(const TopoDS_Shape& shape) {
        std::vector<TopoDS_Solid> solids;
        for (TopExp_Explorer e(shape, TopAbs_SOLID); e.More(); e.Next()) {
            TopoDS_Solid s = TopoDS::Solid(e.Current());
            GProp_GProps props;
            BRepGProp::VolumeProperties(s, props);
            if (props.Mass() < 0.0) BRepLib::OrientClosedSolid(s);
            solids.push_back(s);
        }
        if (solids.empty()) return {};
        if (solids.size() == 1) return solids.front();
        BRep_Builder builder;
        TopoDS_Compound c;
        builder.MakeCompound(c);
        for (const TopoDS_Solid& s : solids) builder.Add(c, s);
        return c;
    }

    // What a face of the slab is: on the chosen faces (base), at the depth from them (cap), or neither (a rim face along their border).
    // Told by the distance of a point inside it from the faces: 0, the depth, or in between.
    Role slabRole(const TopoDS_Face& face, const TopoDS_Shape& chosen) const {
        const std::vector<FacePoint> points = samplesOf(face);
        if (points.empty()) return Role::Rim;
        // The inside point nearest to the middle of the face's parameter range: the middle of a rim face lies half way up.
        double u0 = 0.0, u1 = 0.0, v0 = 0.0, v1 = 0.0;
        BRepTools::UVBounds(face, u0, u1, v0, v1);
        const double um = (u0 + u1) / 2.0, vm = (v0 + v1) / 2.0;
        const FacePoint* best = &points.front();
        for (const FacePoint& fp : points)
            if (std::hypot(fp.u - um, fp.v - vm) < std::hypot(best->u - um, best->v - vm)) best = &fp;
        BRepExtrema_DistShapeShape dist(BRepBuilderAPI_MakeVertex(best->point).Vertex(), chosen);
        if (!dist.IsDone()) return Role::Rim;
        const double away = dist.Value();
        const double slack = 1e-4 * p_.depth + 1e-6;
        if (away <= slack) return Role::Base;
        if (std::abs(away - p_.depth) <= slack) return Role::Cap;
        return Role::Rim;
    }

    // The tool of the kept solids with its names (see emboss_ops.hpp).
    BodyShape named(const std::vector<Piece>& kept) {
        BodyShape tool;
        if (kept.size() == 1) {
            tool.shape = kept.front().solid;
        } else {
            BRep_Builder builder;
            TopoDS_Compound c;
            builder.MakeCompound(c);
            for (const Piece& piece : kept) builder.Add(c, piece.solid);
            tool.shape = c;
        }
        tool.history.step = p_.step;

        // A curve two chosen regions share (they touch along it) makes a wall in each: those walls carry the region's place.
        std::map<std::string, int> uses;
        for (const model::ProfileFace& r : regions_)
            for (const auto& [id, edge] : r.edges) ++uses[id];
        const bool several = regions_.size() > 1;
        const auto place = [&](int region) { return region >= 0 ? ":" + std::to_string(region + 1) : std::string(); };
        std::map<const TopoDS_TShape*, Tag> tagOf;
        for (const Piece& piece : kept)
            for (const auto& [face, tag] : piece.faces) tagOf.emplace(face.TShape().get(), tag);

        ShapeMap faces;
        TopExp::MapShapes(tool.shape, TopAbs_FACE, faces);
        std::vector<std::string> faceNames(static_cast<std::size_t>(faces.Extent()));
        std::map<std::string, std::vector<int>> byName;
        for (int i = 1; i <= faces.Extent(); ++i) {
            const auto found = tagOf.find(faces(i).TShape().get());
            if (found == tagOf.end()) continue;
            const Tag& tag = found->second;
            std::string role;
            switch (tag.role) {
            case Role::Wall: role = "wall:" + tag.curve + (uses[tag.curve] > 1 ? place(tag.region) : std::string()); break;
            case Role::Cap: role = "cap" + (several ? place(tag.region) : std::string()); break;
            case Role::Base: role = "base" + (several ? place(tag.region) : std::string()); break;
            case Role::Rim:
                role = "rim" + (several ? place(tag.region) : std::string());
                out_.trimmed = true;
                break;
            case Role::Far: continue;
            }
            byName[p_.step + ":" + role].push_back(i);
        }
        for (auto& [name, indices] : byName) {
            naming::sortByPlace(indices, [&](int i) { return centreOf(faces(i)); });
            for (std::size_t k = 0; k < indices.size(); ++k) {
                const std::string n = indices.size() == 1 ? name : name + "#" + std::to_string(k + 1);
                faceNames[static_cast<std::size_t>(indices[k] - 1)] = n;
                tool.history.entries.push_back({"", "generated", {n}});
            }
        }
        // Anything the boolean made that no input face reaches, then every edge and vertex: after its neighbours.
        ShapeMap edges, vertices;
        TopExp::MapShapes(tool.shape, TopAbs_EDGE, edges);
        TopExp::MapShapes(tool.shape, TopAbs_VERTEX, vertices);
        std::vector<std::string> edgeNames(static_cast<std::size_t>(edges.Extent()));
        std::vector<std::string> vertexNames(static_cast<std::size_t>(vertices.Extent()));
        const ShapeMap none;
        naming::nameTheRest(tool.shape, TopAbs_FACE, TopAbs_SHAPE, faces, faceNames, none, {}, p_.step + ":face", tool.history);
        naming::nameTheRest(tool.shape, TopAbs_EDGE, TopAbs_FACE, edges, edgeNames, faces, faceNames, p_.step + ":edge", tool.history);
        naming::nameTheRest(tool.shape, TopAbs_VERTEX, TopAbs_EDGE, vertices, vertexNames, edges, edgeNames, p_.step + ":vertex", tool.history);
        for (int i = 1; i <= faces.Extent(); ++i) tool.faces.push_back({faceNames[static_cast<std::size_t>(i - 1)], faces(i)});
        for (int i = 1; i <= edges.Extent(); ++i) tool.edges.push_back({edgeNames[static_cast<std::size_t>(i - 1)], edges(i)});
        for (int i = 1; i <= vertices.Extent(); ++i) tool.vertices.push_back({vertexNames[static_cast<std::size_t>(i - 1)], vertices(i)});
        // Every edge is an intersection or an offset of faces of the body.
        naming::directByFaces(tool, std::vector<bool>(tool.edges.size(), true));
        // A round base, rim or cap is an offset of a face of the body and runs the way that one does.
        std::vector<const model::Named*> sources;
        for (const TargetFace& f : faces_)
            for (const model::Named& n : body_.faces)
                if (n.name == f.name) sources.push_back(&n);
        naming::directLike(tool.faces, sources);
        return tool;
    }

    std::string faceList() const {
        std::string s;
        for (const TargetFace& f : faces_) s += (s.empty() ? "" : ", ") + f.name;
        return s;
    }

    const BodyShape& body_;
    const std::vector<TargetFace>& faces_;
    const std::vector<SketchProfile>& profiles_;
    const EmbossParams& p_;
    kernel::Interrupt interrupt_;
    std::vector<model::ProfileFace> regions_;
    gp_Dir d_;
    bool slabFreeForm_ = false;
    EmbossOutcome out_;
};

} // namespace

gp_Vec vectorArea(const std::vector<TargetFace>& faces) {
    gp_XYZ sum(0.0, 0.0, 0.0);
    for (const TargetFace& f : faces) {
        // The edges as the face runs round them (the explorer composes the orientations of face and edge): with the outward normal, the
        // outer loop counter-clockwise; a seam is run once each way and cancels.
        for (TopExp_Explorer e(f.face, TopAbs_EDGE); e.More(); e.Next()) {
            const TopoDS_Edge edge = TopoDS::Edge(e.Current());
            if (BRep_Tool::Degenerated(edge)) continue;
            const BRepAdaptor_Curve c(edge);
            const double t0 = c.FirstParameter(), t1 = c.LastParameter();
            const bool reversed = edge.Orientation() == TopAbs_REVERSED;
            gp_XYZ prev = c.Value(reversed ? t1 : t0).XYZ();
            for (int k = 1; k <= kBoundarySamples; ++k) {
                const double t = reversed ? t1 - (t1 - t0) * k / kBoundarySamples : t0 + (t1 - t0) * k / kBoundarySamples;
                const gp_XYZ cur = c.Value(t).XYZ();
                sum += prev.Crossed(cur) * 0.5;
                prev = cur;
            }
        }
    }
    return gp_Vec(sum);
}

EmbossOutcome buildEmbossTool(const BodyShape& body, const std::vector<TargetFace>& faces, const std::vector<SketchProfile>& profiles, const EmbossParams& p) {
    Builder builder(body, faces, profiles, p);
    return builder.run();
}

} // namespace hc::features::emboss
