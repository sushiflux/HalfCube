#include "features/revolve_ops.hpp"

#include "features/combine_ops.hpp"
#include "features/feature.hpp"
#include "features/problem_reason.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"
#include "naming/face_direction.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAlgoAPI_Common.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakeRevol.hxx>
#include <BRep_Builder.hxx>
#include <Bnd_Box.hxx>
#include <GProp_GProps.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <NCollection_IndexedDataMap.hxx>
#include <NCollection_List.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <gp_Ax3.hxx>
#include <gp_Lin.hxx>
#include <gp_Trsf.hxx>

#include <algorithm>
#include <cmath>
#include <iterator>
#include <memory>
#include <numbers>
#include <set>
#include <tuple>

namespace hc::features {

using model::BodyShape;
using model::detail::dir;
using model::detail::exactText;
using model::detail::pnt;
using model::detail::ShapeMap;

namespace {

constexpr double kRadiansPerDegree = std::numbers::pi / 180.0;
// A sweep this close to a full turn (or beyond) is a full revolution.
constexpr double kFullTurnSlackDeg = 1e-9;
// The axis may be this far turned out of the plane of the profile (radians): the plane of a body face and an edge of the same body
// agree to the kernel's tolerance, not exactly. An axis parallel to the plane but at a distance from it is allowed (see the head of
// revolve_ops.hpp), so no distance is held against it.
constexpr double kPlaneSlack = 1e-6;
// A profile region may stick out over the axis by this share of its area before the axis counts as crossing it.
constexpr double kCrossingShare = 1e-7;

model::Vec3d vec(const gp_Pnt& p) { return {p.X(), p.Y(), p.Z()}; }
model::Vec3d vec(const gp_Dir& d) { return {d.X(), d.Y(), d.Z()}; }

// The frame turned about the axis by rad (the plane the profile lies on after it was turned). A turn of 0 is the frame itself.
model::Frame turnedFrame(const model::Frame& f, const gp_Ax1& axis, double rad) {
    if (rad == 0.0) return f;
    gp_Trsf t;
    t.SetRotation(axis, rad);
    return {vec(pnt(f.origin).Transformed(t)), vec(dir(f.u).Transformed(t)), vec(dir(f.v).Transformed(t)), vec(dir(f.normal).Transformed(t))};
}

// Whether a profile edge lies on the axis: every sampled point of it is within the kernel's precision of the axis line. Such an
// edge sweeps nothing, so it makes no face.
bool edgeOnAxis(const TopoDS_Edge& edge, const gp_Ax1& axis) {
    const gp_Lin line(axis);
    const BRepAdaptor_Curve curve(edge);
    const double a = curve.FirstParameter(), b = curve.LastParameter();
    constexpr int kSamples = 7;
    for (int i = 0; i <= kSamples; ++i) {
        const double t = a + (b - a) * i / kSamples;
        if (line.Distance(curve.Value(t)) > Precision::Confusion()) return false;
    }
    return true;
}

// The axis seen from above the profile plane: its line moved along the normal into the plane. For an axis in the plane it is the axis
// itself. The profile lies on one side of it or the other, and the distance of the centroid from it is what the volume is made of.
gp_Ax1 axisInPlane(const gp_Ax1& axis, const model::Frame& plane) {
    const gp_Vec normal(dir(plane.normal));
    const gp_Vec away = gp_Vec(pnt(plane.origin), axis.Location()).Dot(normal) * normal;
    return gp_Ax1(axis.Location().Translated(away.Reversed()), axis.Direction());
}

// The farthest any point of the shape is from the line (the corners of its bounding box bound it).
double farthestFrom(const TopoDS_Shape& shape, const gp_Ax1& axis) {
    Bnd_Box box;
    BRepBndLib::Add(shape, box);
    if (box.IsVoid()) return 0.0;
    double x0 = 0, y0 = 0, z0 = 0, x1 = 0, y1 = 0, z1 = 0;
    box.Get(x0, y0, z0, x1, y1, z1);
    const gp_Lin line(axis);
    double far = 0.0;
    for (const double x : {x0, x1})
        for (const double y : {y0, y1})
            for (const double z : {z0, z1}) far = std::max(far, line.Distance(gp_Pnt(x, y, z)));
    return far;
}

// The area of a planar face lying on one side of the axis: the face meets a half plane of the profile plane (the axis along its
// u direction, `left` its positive v side) in a boolean. Nothing common is an area of 0.
double areaOnSide(const TopoDS_Face& profile, const gp_Ax1& axis, const gp_Dir& normal, double reach, bool left, kernel::Interrupt& interrupt,
                  const std::string& what) {
    const gp_Pln plane(gp_Ax3(axis.Location(), normal, axis.Direction()));
    const TopoDS_Face half = left ? BRepBuilderAPI_MakeFace(plane, -reach, reach, 0.0, reach).Face() : BRepBuilderAPI_MakeFace(plane, -reach, reach, -reach, 0.0).Face();
    BRepAlgoAPI_Common common(profile, half, interrupt.range());
    interrupt.throwIfStopped(what);
    if (!common.IsDone() || common.HasErrors()) throw Standard_Failure("the boolean that sides a profile with the axis failed");
    GProp_GProps props;
    BRepGProp::SurfaceProperties(common.Shape(), props);
    return props.Mass();
}

// The names of one revolved profile as the sweep reports them, in the order they are given.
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

    // Gives the name to the part when it is a part of the result that has no name yet. A part the sweep reports but that is no part
    // of the result (the seam of a full revolution of an edge on the axis) and a part that already has a name are left out.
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

// The names of everything the sweep did not report (the degenerate edge at a pole): after the neighbours, as for the parts a
// boolean makes (naming/carry.hpp).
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

struct Revolved {
    BodyShape body;
    double volume = 0.0;  // by Pappus: angle x area x distance of the centroid from the axis
    int faces = 0;        // the curves off the axis, plus the caps
};

} // namespace

RevolveRange revolveRange(const RevolveParams& p) {
    RevolveRange r;
    double total = 0.0;
    if (p.extent == "full") {
        r.full = true;
        r.sweep = 360.0;
        return r;
    }
    if (p.extent == "symmetric") {
        total = std::abs(p.angle);
        r.from = -total / 2.0;
    } else if (p.extent == "twoSides") {
        // angle goes the way its sign says, angle2 the other way; from the profile plane.
        r.flipped = p.angle < 0.0;
        const double second = std::abs(p.angle2);
        total = std::abs(p.angle) + second;
        r.from = -second;
    } else {
        r.flipped = p.angle < 0.0;
        total = std::abs(p.angle);
    }
    if (total >= 360.0 - kFullTurnSlackDeg) {
        r.full = true;
        r.from = 0.0;
        r.sweep = 360.0;
    } else {
        r.sweep = total;
    }
    return r;
}

RevolveOutcome revolveProfiles(const std::vector<SketchProfile>& profiles, const RevolveParams& p, const std::string& what) {
    RevolveOutcome out;
    const std::string& f = p.featureId;
    if (profiles.empty()) throw EngineError(protocol::err::kInternal, what + ": the revolution has no profile.");
    const RevolveRange range = revolveRange(p);
    if (range.sweep <= 0.0) {
        out.problem = makeProblem(protocol::problem::kRevolveZeroAngle, what + ": the angle is 0 degrees; a revolution needs an angle.", {f});
        return out;
    }
    // From a negative angle on, the axis is turned around: the sweep always goes the right-hand way about the axis it is given.
    const gp_Ax1 axis = range.flipped ? p.axis.Reversed() : p.axis;
    const double sweepRad = range.sweep * kRadiansPerDegree;

    // The axis runs in the plane of the profiles (they are on one frame) or parallel to it: its direction is perpendicular to the normal,
    // its point may be anywhere. At a distance d from the plane every point of the profile keeps its distance sqrt(d^2 + s^2) from the axis
    // (s: the distance in the plane from the axis seen from above), so as long as the profile stays on one side of that line the sweep covers
    // every place once and the volume is the angle times the area times the distance of the centroid from that line (the theorem of Pappus
    // with the line in the plane). An axis turned out of the plane would sweep the profile into a cone-like twist; that is refused.
    const model::Frame& frame = profiles.front().frame;
    const gp_Dir normal = dir(frame.normal);
    const double tilt = std::asin(std::min(1.0, std::abs(normal.Dot(axis.Direction()))));
    if (tilt > kPlaneSlack) {
        std::vector<std::string> refs;
        for (const SketchProfile& profile : profiles) refs.push_back(profile.region.key);
        out.problem = withReason(makeProblem(protocol::problem::kReferenceUnsuitable,
                                             what + ": the axis does not run in the plane of the profile or parallel to it (it is turned out of the plane by " +
                                                 exactText(tilt / kRadiansPerDegree) + " degrees); choose an axis in the sketch plane or parallel to it.",
                                             refs),
                                 "revolve_axis_tilted", {{"angle", tilt / kRadiansPerDegree}});
        return out;
    }

    kernel::Interrupt interrupt(p.cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped(what); };
    try {
        // Each profile turned to its start position and swept.
        std::vector<Revolved> parts;
        std::vector<std::string> crossed;
        for (std::size_t k = 0; k < profiles.size(); ++k) {
            const SketchProfile& profile = profiles[k];
            const model::Frame start = turnedFrame(profile.frame, axis, range.from * kRadiansPerDegree);
            model::CheckedProfileFace checked = model::checkedProfileFace(profile.region, start, what, p.cancelled);
            if (!checked.face) {
                out.problem = std::move(checked.problem);
                return out;
            }
            const model::ProfileFace& pf = *checked.face;
            // The axis in the plane of this profile (the axis itself when it lies in the plane).
            const gp_Ax1 flat = axisInPlane(axis, start);
            GProp_GProps whole;
            if (kernel::hasFreeForm(pf.face)) BRepGProp::SurfaceProperties(pf.face, whole, 1e-9);
            else BRepGProp::SurfaceProperties(pf.face, whole);
            stopHere();
            const double area = whole.Mass();
            // A sweep that moves the farthest point of the profile by less than the kernel's precision moves nothing.
            if (farthestFrom(pf.face, axis) * sweepRad < 10.0 * Precision::Confusion()) {
                out.problem = makeProblem(protocol::problem::kRevolveZeroAngle,
                                          what + ": the angle of " + exactText(range.sweep) + " degrees moves the profile by less than the kernel's precision; a revolution needs an angle.", {f});
                return out;
            }

            // Both sides of the axis hold area: the axis runs through the inside of the profile.
            Bnd_Box box;
            BRepBndLib::Add(pf.face, box);
            box.Add(flat.Location());
            const double reach = 2.0 * std::sqrt(box.SquareExtent()) + 10.0;
            try {
                const gp_Dir startNormal = dir(start.normal);
                const double left = areaOnSide(pf.face, flat, startNormal, reach, true, interrupt, what);
                const double right = areaOnSide(pf.face, flat, startNormal, reach, false, interrupt, what);
                if (std::min(left, right) > kCrossingShare * area) {
                    crossed.push_back(profile.region.key);
                    continue;
                }
            } catch (const Standard_Failure&) {
                stopHere();
                // The boolean could not tell; the checks of the result below still hold it to the volume it must have.
            }

            const std::unique_ptr<BRepPrimAPI_MakeRevol> revol =
                range.full ? std::make_unique<BRepPrimAPI_MakeRevol>(pf.face, axis, false) : std::make_unique<BRepPrimAPI_MakeRevol>(pf.face, axis, sweepRad, false);
            stopHere();
            if (!revol->IsDone()) {
                out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": the kernel did not build the revolution.");
                return out;
            }

            Book book(revol->Shape());
            // Names, in a fixed order: the caps, then per curve its side face and the curve at the start and the end, per point
            // the edge it sweeps. With several profiles the caps carry the profile's place in the list.
            const std::string tag = profiles.size() > 1 ? ":" + std::to_string(k + 1) : "";
            model::OpHistory& history = book.body.history;
            history.step = f;
            if (!range.full) {
                book.face(f + ":start" + tag, revol->FirstShape());
                book.face(f + ":end" + tag, revol->LastShape());
                history.entries.push_back({"profile", "generated", {f + ":start" + tag, f + ":end" + tag}});
            }
            int offAxis = 0;
            // Edges the sweep reports no face for although they leave the axis: the kernel gives no history for the planar disc or
            // ring an edge makes that stands across the axis. They are named below from the circles their corners sweep.
            std::vector<std::pair<std::string, TopoDS_Edge>> acrossAxis;
            for (const auto& [id, edge] : pf.edges) {
                std::vector<std::string> made;
                if (!edgeOnAxis(edge, axis)) ++offAxis;
                const NCollection_List<TopoDS_Shape>& gen = revol->Generated(edge);
                if (gen.Extent() > 1)
                    throw EngineError(protocol::err::kInternal, what + ": the kernel generated " + std::to_string(gen.Extent()) + " faces from the edge of " + id + " instead of one.");
                if (gen.Extent() == 1) {
                    book.face(f + ":side:" + id, gen.First());
                    made.push_back(f + ":side:" + id);
                } else if (!edgeOnAxis(edge, axis)) {
                    acrossAxis.push_back({id, edge});
                }
                const TopoDS_Shape first = revol->FirstShape(edge), last = revol->LastShape(edge);
                if (range.full) {
                    book.edge(f + ":seam:" + id, first);
                    made.push_back(f + ":seam:" + id);
                } else if (first.IsSame(last)) {
                    // On the axis: both cap faces share this edge.
                    book.edge(f + ":axis:" + id, first);
                    made.push_back(f + ":axis:" + id);
                } else {
                    book.edge(f + ":start:" + id, first);
                    book.edge(f + ":end:" + id, last);
                    made.push_back(f + ":start:" + id);
                    made.push_back(f + ":end:" + id);
                }
                history.entries.push_back({id, "generated", std::move(made)});
            }
            const auto point = [&](const std::string& role, const std::string& id, const TopoDS_Vertex& v) {
                const NCollection_List<TopoDS_Shape>& gen = revol->Generated(v);
                const std::string tail = role.empty() ? id : role + ":" + id;
                std::vector<std::string> made;
                if (gen.Extent() > 1)
                    throw EngineError(protocol::err::kInternal, what + ": the kernel generated " + std::to_string(gen.Extent()) + " edges from the corner of " + id + " instead of one.");
                if (gen.Extent() == 1) {
                    book.edge(f + ":lateral:" + tail, gen.First());
                    made.push_back(f + ":lateral:" + tail);
                }
                const TopoDS_Shape first = revol->FirstShape(v), last = revol->LastShape(v);
                if (range.full) {
                    book.vertex(f + ":seam:" + tail, first);
                    made.push_back(f + ":seam:" + tail);
                } else if (first.IsSame(last)) {
                    book.vertex(f + ":axis:" + tail, first);
                    made.push_back(f + ":axis:" + tail);
                } else {
                    book.vertex(f + ":start:" + tail, first);
                    book.vertex(f + ":end:" + tail, last);
                    made.push_back(f + ":start:" + tail);
                    made.push_back(f + ":end:" + tail);
                }
                history.entries.push_back({id, "generated", std::move(made)});
            };
            for (const auto& [group, v] : pf.vertices) point("", group, v);
            for (const auto& [circle, v] : pf.seams) point("seam", circle, v);
            // The disc or ring of an edge across the axis: the one face not named yet that every circle swept by the edge's corners
            // bounds (a corner on the axis sweeps no circle). More than one candidate is left to the naming of the remaining parts.
            if (!acrossAxis.empty()) {
                NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher> around;
                TopExp::MapShapesAndAncestors(book.body.shape, TopAbs_EDGE, TopAbs_FACE, around);
                for (const auto& [id, edge] : acrossAxis) {
                    std::vector<int> candidates;
                    bool first = true;
                    for (TopExp_Explorer corners(edge, TopAbs_VERTEX); corners.More(); corners.Next()) {
                        const NCollection_List<TopoDS_Shape>& circles = revol->Generated(corners.Current());
                        if (circles.Extent() != 1) continue;
                        const int at = around.FindIndex(circles.First());
                        if (at <= 0) continue;
                        std::vector<int> touching;
                        for (const TopoDS_Shape& face : around(at)) {
                            const int index = book.faces.FindIndex(face);
                            if (index > 0 && !book.namedFaces.count(index)) touching.push_back(index);
                        }
                        std::sort(touching.begin(), touching.end());
                        if (first) {
                            candidates = touching;
                            first = false;
                        } else {
                            std::vector<int> both;
                            std::set_intersection(candidates.begin(), candidates.end(), touching.begin(), touching.end(), std::back_inserter(both));
                            candidates = std::move(both);
                        }
                    }
                    if (!first && candidates.size() == 1) {
                        book.face(f + ":side:" + id, book.faces(candidates.front()));
                        history.entries.push_back({id, "generated", {f + ":side:" + id}});
                    }
                }
            }
            // What the sweep did not report (the degenerate edges at the poles of a sphere).
            nameTheRemaining(book.body, f);
            model::detail::verifyNames(book.body, what);
            // Every round face runs the way the axis of the step does, also when the sweep was given the axis turned around.
            for (model::Named& face : book.body.faces)
                if (const std::optional<gp_Ax1> round = naming::surfaceAxis(TopoDS::Face(face.shape)))
                    face.against = round->Direction().Dot(p.axis.Direction()) < 0.0;

            Revolved part;
            part.body = std::move(book.body);
            part.volume = sweepRad * area * gp_Lin(flat).Distance(whole.CentreOfMass());
            part.faces = offAxis + (range.full ? 0 : 2);
            parts.push_back(std::move(part));
        }
        if (!crossed.empty()) {
            out.problem = makeProblem(protocol::problem::kRevolveAxisCrosses,
                                      what + ": the axis runs through the profile " + joined(crossed) +
                                          " (for an axis beside the profile plane: the line in the plane straight above or below it does), so its two sides would be swept into each other; move the axis to the edge of the profile or outside of it.",
                                      crossed);
            return out;
        }

        // Profiles that touch are one solid (an adjacent region shares its side faces with the next one); the others stay apart.
        // Joining uses the boolean of combine, so the names are carried the way they are for every join.
        const bool single = parts.size() == 1;
        const int singleFaces = parts.front().faces;
        double expectedVolume = 0.0;
        for (const Revolved& part : parts) expectedVolume += part.volume;
        std::vector<BodyShape> solids;
        for (Revolved& part : parts) solids.push_back(std::move(part.body));
        const auto touching = [&](const BodyShape& a, const BodyShape& b) {
            BRepExtrema_DistShapeShape distance(a.shape, b.shape);
            return distance.IsDone() && distance.Value() < 10.0 * Precision::Confusion();
        };
        for (bool again = true; again && solids.size() > 1;) {
            again = false;
            for (std::size_t i = 0; i < solids.size() && !again; ++i)
                for (std::size_t j = i + 1; j < solids.size() && !again; ++j) {
                    if (!touching(solids[i], solids[j])) continue;
                    CombineParams cp;
                    cp.step = f;
                    cp.targetId = f;
                    cp.label = what + " (joining the profiles that touch)";
                    cp.toolWhat = "a profile";
                    cp.cancelled = p.cancelled;
                    CombineOutcome fused = combine(solids[i], solids[j], CombineOp::Join, cp);
                    if (fused.problem) {
                        out.problem = std::move(fused.problem);
                        out.check = std::move(fused.check);
                        return out;
                    }
                    solids[i] = std::move(*fused.body);
                    solids.erase(solids.begin() + static_cast<std::ptrdiff_t>(j));
                    again = true;
                }
        }

        BodyShape body;
        if (solids.size() == 1) {
            body = std::move(solids.front());
        } else {
            BRep_Builder builder;
            TopoDS_Compound compound;
            builder.MakeCompound(compound);
            for (BodyShape& s : solids) {
                builder.Add(compound, s.shape);
                body.faces.insert(body.faces.end(), s.faces.begin(), s.faces.end());
                body.edges.insert(body.edges.end(), s.edges.begin(), s.edges.end());
                body.vertices.insert(body.vertices.end(), s.vertices.begin(), s.vertices.end());
                body.history.entries.insert(body.history.entries.end(), s.history.entries.begin(), s.history.entries.end());
            }
            body.shape = compound;
        }
        body.history.step = f;
        model::detail::verifyNames(body, what);

        const kernel::ShapeFacts facts = kernel::inspectShape(body.shape);
        stopHere();
        kernel::Expectation expect;
        expect.volume = expectedVolume;
        expect.solidCount = static_cast<int>(solids.size());
        // The faces are known exactly for one profile (its curves off the axis and the caps); joined profiles merge faces.
        if (single) expect.faceCount = singleFaces;
        protocol::StepCheck check;
        out.problem = model::detail::checkResult(facts, expect, what, check);
        out.check = check;
        if (!out.problem) out.body = std::move(body);
    } catch (const EngineError&) {
        throw;
    } catch (const naming::NamingLost& e) {
        stopHere();
        out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": " + e.what() + ".");
    } catch (const Standard_Failure&) {
        stopHere();
        out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": the kernel failed (" + model::detail::describeFailure() + ").");
    }
    return out;
}

} // namespace hc::features
