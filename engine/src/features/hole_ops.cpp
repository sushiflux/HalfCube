#include "features/hole_ops.hpp"

#include "features/feature.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepClass3d_SolidClassifier.hxx>
#include <BRepClass_FaceClassifier.hxx>
#include <BRepPrimAPI_MakeRevol.hxx>
#include <Bnd_Box.hxx>
#include <NCollection_List.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Vertex.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Ax3.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <set>
#include <tuple>

namespace hc::features::hole {

using model::BodyShape;
using model::detail::ShapeMap;
using model::detail::exactText;

namespace {

constexpr double kRadiansPerDegree = std::numbers::pi / 180.0;
// A plane counts as standing across the axis when its normal is this close to the axis (dot product).
constexpr double kAcross = 1.0 - 1e-9;
// A disc face is told from the others by its distance from the entry plane; the profile's own steps are far larger than this (mm).
constexpr double kLevelSlack = 1e-7;
// How far in front of and behind a sketch plane the material is looked for (mm), and the tolerance of the classification.
constexpr double kProbe = 1e-3;
constexpr double kClassifyTolerance = 1e-7;
// An edge may be this far from the plane of its face (mm), the kernel's tolerance for an edge of a planar face.
constexpr double kInPlane = 1e-6;
// Two edges whose directions differ by less than this sine are parallel.
constexpr double kParallel = 1e-6;

// ----------------------------------------------------------------------------------------------------------------- the profile

// A corner of the profile: its name (the circle it turns into is named after it), radius from the axis and depth from the entry plane.
struct Node {
    std::string name;
    double r = 0.0;
    double z = 0.0;
};

// The corners from the centre of the entry plane to the end of the hole on the axis, and the face each step between two corners
// turns into (faces[i] belongs to the step from nodes[i] to nodes[i + 1]). The step from the last corner back to the first runs on
// the axis and makes nothing.
struct Profile {
    std::vector<Node> nodes;
    std::vector<std::string> faces;

    void next(const std::string& face, const std::string& node, double r, double z) {
        faces.push_back(face);
        nodes.push_back({node, r, z});
    }
};

double halfAngleTan(double degrees) { return std::tan(degrees * kRadiansPerDegree / 2.0); }

// How deep the cone of a countersink goes: from its diameter down to the diameter of the hole.
double countersinkHeight(const Spec& s) { return (s.countersinkDiameter - s.diameter) / 2.0 / halfAngleTan(s.countersinkAngle); }

Profile profileOf(const Spec& s, double length) {
    Profile p;
    const double r0 = s.diameter / 2.0;
    p.nodes.push_back({"topCentre", 0.0, 0.0});
    if (s.holeType == "counterbore") {
        const double rc = s.counterboreDiameter / 2.0;
        p.next("top", "rim", rc, 0.0);
        p.next("cbore", "cboreEdge", rc, s.counterboreDepth);
        p.next("cboreFloor", "cboreInner", r0, s.counterboreDepth);
    } else if (s.holeType == "countersink") {
        p.next("top", "rim", s.countersinkDiameter / 2.0, 0.0);
        p.next("csink", "csinkEdge", r0, countersinkHeight(s));
    } else {
        p.next("top", "rim", r0, 0.0);
    }
    p.next("wall", "bottomEdge", r0, length);
    // A drill point closes the hole with a cone; a through hole never has one.
    if (s.tipAngle && !s.throughAll) p.next("tip", "apex", 0.0, length + r0 / halfAngleTan(*s.tipAngle));
    else p.next("bottom", "bottomCentre", 0.0, length);
    return p;
}

bool acrossAxis(const Profile& p, std::size_t step) { return p.nodes[step].z == p.nodes[step + 1].z; }

// ----------------------------------------------------------------------------------------------------------------- the names

// The names of the tool as the sweep reports them, in the order they are given (the same bookkeeping as the revolution step's).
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

    // Gives the name to the part when it is a part of the result without a name; a part the sweep reports that is no part of the result
    // and a part that has a name already are left out.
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

// What the sweep reported nothing for (the degenerate edges at the centre of a disc, an apex): named after the neighbours, as the parts
// a boolean makes (naming/carry.hpp).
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

gp_Pnt at(const Site& site, const gp_Dir& across, double r, double z) {
    return site.origin.Translated(gp_Vec(across) * r + gp_Vec(site.direction) * z);
}

// The direction across the axis the profile's radius runs along: the reference of the site made perpendicular to the axis.
gp_Dir acrossOf(const Site& site) {
    gp_Vec v(site.reference);
    v -= gp_Vec(site.direction) * v.Dot(gp_Vec(site.direction));
    if (v.Magnitude() > 1e-9) return gp_Dir(v);
    return gp_Ax2(site.origin, site.direction).XDirection();
}

void throwIfCancelled(const CancelCheck& cancelled, const std::string& what) {
    if (cancelled && cancelled()) throw EngineError(protocol::err::kCancelled, what + " was cancelled.");
}

} // namespace

// ----------------------------------------------------------------------------------------------------------------- the numbers

std::optional<std::string> specProblem(const Spec& s) {
    if (s.holeType != "simple" && s.holeType != "counterbore" && s.holeType != "countersink")
        return "the hole type is \"" + s.holeType + "\"; a hole is simple, counterbore or countersink";
    if (!std::isfinite(s.diameter) || !(s.diameter > 0.0)) return "the diameter is " + exactText(s.diameter) + " mm; a hole needs a diameter greater than 0";
    if (s.throughAll == s.depth.has_value()) return s.throughAll ? "the hole is both through all and blind; a hole has exactly one of depth and through all" : "the hole has neither a depth nor through all; a hole has exactly one of them";
    if (s.depth && !(std::isfinite(*s.depth) && *s.depth > 0.0)) return "the depth is " + exactText(*s.depth) + " mm; a blind hole needs a depth greater than 0";
    if (s.tipAngle) {
        if (s.throughAll) return "a hole through all has no drill point; the point angle is only for a blind hole";
        if (!(std::isfinite(*s.tipAngle) && *s.tipAngle > 0.0 && *s.tipAngle < 180.0))
            return "the point angle is " + exactText(*s.tipAngle) + " degrees; a drill point needs an angle greater than 0 and below 180 degrees";
    }
    if (s.holeType == "counterbore") {
        if (!(std::isfinite(s.counterboreDiameter) && s.counterboreDiameter > s.diameter))
            return "the counterbore diameter " + exactText(s.counterboreDiameter) + " mm must be greater than the hole diameter " + exactText(s.diameter) + " mm";
        if (!(std::isfinite(s.counterboreDepth) && s.counterboreDepth > 0.0)) return "the counterbore depth is " + exactText(s.counterboreDepth) + " mm; it needs a depth greater than 0";
        if (s.depth && !(s.counterboreDepth < *s.depth))
            return "the counterbore depth " + exactText(s.counterboreDepth) + " mm must be less than the depth of the hole " + exactText(*s.depth) + " mm";
    } else if (s.holeType == "countersink") {
        if (!(std::isfinite(s.countersinkDiameter) && s.countersinkDiameter > s.diameter))
            return "the countersink diameter " + exactText(s.countersinkDiameter) + " mm must be greater than the hole diameter " + exactText(s.diameter) + " mm";
        if (!(std::isfinite(s.countersinkAngle) && s.countersinkAngle > 0.0 && s.countersinkAngle < 180.0))
            return "the countersink angle is " + exactText(s.countersinkAngle) + " degrees; it needs an angle greater than 0 and below 180 degrees";
        if (s.depth && !(countersinkHeight(s) < *s.depth))
            return "the countersink goes " + exactText(countersinkHeight(s)) + " mm deep, which must be less than the depth of the hole " + exactText(*s.depth) + " mm";
    }
    return std::nullopt;
}

double toolVolume(const Spec& spec, double length) {
    const Profile p = profileOf(spec, length);
    // The theorem of Pappus on the closed profile (the step on the axis adds nothing): V = pi/3 * sum((r1 z2 - r2 z1)(r1 + r2)).
    double sum = 0.0;
    for (std::size_t i = 0; i < p.nodes.size(); ++i) {
        const Node& a = p.nodes[i];
        const Node& b = p.nodes[(i + 1) % p.nodes.size()];
        sum += (a.r * b.z - b.r * a.z) * (a.r + b.r);
    }
    return std::abs(sum) * std::numbers::pi / 3.0;
}

double throughLength(const TopoDS_Shape& body, const Site& site, const Spec& spec) {
    double reach = 0.0;
    double margin = 1.0;
    Bnd_Box box;
    BRepBndLib::Add(body, box);
    if (!box.IsVoid()) {
        double x0 = 0, y0 = 0, z0 = 0, x1 = 0, y1 = 0, z1 = 0;
        box.Get(x0, y0, z0, x1, y1, z1);
        for (const double x : {x0, x1})
            for (const double y : {y0, y1})
                for (const double z : {z0, z1}) reach = std::max(reach, gp_Vec(site.origin, gp_Pnt(x, y, z)).Dot(gp_Vec(site.direction)));
        margin = std::max(1.0, 0.05 * std::sqrt(box.SquareExtent()));
    }
    double length = reach + margin;
    // The tool must go past the steps at its top as well.
    if (spec.holeType == "counterbore") length = std::max(length, spec.counterboreDepth + margin);
    else if (spec.holeType == "countersink") length = std::max(length, countersinkHeight(spec) + margin);
    return length;
}

// ----------------------------------------------------------------------------------------------------------------- the tool

ToolBuild buildTool(const Spec& spec, const Site& site, double through, const std::string& step, const std::string& what, const CancelCheck& cancelled) {
    ToolBuild out;
    const double length = spec.throughAll ? through : *spec.depth;
    const Profile profile = profileOf(spec, length);
    const std::string prefix = step + ":hole:" + site.name + ":";
    try {
        const gp_Dir across = acrossOf(site);
        // The profile lies in the plane through the axis and the direction across it.
        const gp_Dir sideways = site.direction.Crossed(across);
        const gp_Pln plane(gp_Ax3(site.origin, sideways, across));

        std::vector<TopoDS_Vertex> vertices;
        for (const Node& n : profile.nodes) vertices.push_back(BRepBuilderAPI_MakeVertex(at(site, across, n.r, n.z)));
        std::vector<TopoDS_Edge> edges;
        BRepBuilderAPI_MakeWire wire;
        for (std::size_t i = 0; i < vertices.size(); ++i) {
            edges.push_back(BRepBuilderAPI_MakeEdge(vertices[i], vertices[(i + 1) % vertices.size()]));
            wire.Add(edges.back());
        }
        if (!wire.IsDone()) {
            out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": the kernel did not build the outline of the hole.");
            return out;
        }
        const TopoDS_Face face = BRepBuilderAPI_MakeFace(plane, wire.Wire(), true);
        throwIfCancelled(cancelled, what);

        BRepPrimAPI_MakeRevol revol(face, gp_Ax1(site.origin, site.direction), false);
        throwIfCancelled(cancelled, what);
        if (!revol.IsDone()) {
            out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": the kernel did not build the hole.");
            return out;
        }

        Book book(revol.Shape());
        model::OpHistory& history = book.body.history;
        history.step = step;
        const std::size_t steps = profile.faces.size();
        for (std::size_t i = 0; i < steps; ++i) {
            const std::string& role = profile.faces[i];
            std::vector<std::string> made;
            const NCollection_List<TopoDS_Shape>& generated = revol.Generated(edges[i]);
            if (generated.Extent() > 1)
                throw EngineError(protocol::err::kInternal, what + ": the kernel generated " + std::to_string(generated.Extent()) + " faces from the " + role + " of the hole instead of one.");
            if (generated.Extent() == 1) {
                book.face(prefix + role, generated.First());
                made.push_back(prefix + role);
            }
            // The line where the turned face closes on itself.
            book.edge(prefix + role + ":seam", revol.FirstShape(edges[i]));
            made.push_back(prefix + role + ":seam");
            history.entries.push_back({role, "generated", std::move(made)});
        }
        // The discs the kernel reports no history for (the top, the floor of a counterbore, a flat bottom): the face across the axis at
        // the depth of the step that made it.
        for (std::size_t i = 0; i < steps; ++i) {
            if (!acrossAxis(profile, i)) continue;
            for (int k = 1; k <= book.faces.Extent(); ++k) {
                if (book.namedFaces.count(k)) continue;
                const BRepAdaptor_Surface surface(TopoDS::Face(book.faces(k)));
                if (surface.GetType() != GeomAbs_Plane) continue;
                const gp_Pln disc = surface.Plane();
                if (std::abs(disc.Axis().Direction().Dot(site.direction)) < kAcross) continue;
                if (std::abs(gp_Vec(site.origin, disc.Location()).Dot(gp_Vec(site.direction)) - profile.nodes[i].z) > kLevelSlack) continue;
                book.face(prefix + profile.faces[i], book.faces(k));
                history.entries.push_back({profile.faces[i], "generated", {prefix + profile.faces[i]}});
                break;
            }
        }
        for (std::size_t i = 0; i < profile.nodes.size(); ++i) {
            const Node& n = profile.nodes[i];
            std::vector<std::string> made;
            const NCollection_List<TopoDS_Shape>& circles = revol.Generated(vertices[i]);
            if (circles.Extent() > 1)
                throw EngineError(protocol::err::kInternal, what + ": the kernel generated " + std::to_string(circles.Extent()) + " edges from the corner " + n.name + " of the hole instead of one.");
            if (circles.Extent() == 1) {
                book.edge(prefix + (n.name == "apex" ? "apexEdge" : n.name), circles.First());
                made.push_back(prefix + (n.name == "apex" ? "apexEdge" : n.name));
            }
            const std::string vertexName = prefix + (n.name == "apex" ? n.name : n.name + ":seam");
            book.vertex(vertexName, revol.FirstShape(vertices[i]));
            made.push_back(vertexName);
            history.entries.push_back({n.name, "generated", std::move(made)});
        }
        nameTheRemaining(book.body, step);
        model::detail::verifyNames(book.body, what);

        out.expect.volume = toolVolume(spec, length);
        out.expect.faceCount = static_cast<int>(steps);
        // The tool of one hole is one solid; the body it is cut from may have several, and combine counts those.
        out.expect.solidCount = 1;
        out.body = std::move(book.body);
    } catch (const EngineError&) {
        throw;
    } catch (const naming::NamingLost& e) {
        throwIfCancelled(cancelled, what);
        out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": " + e.what() + ".");
    } catch (const Standard_Failure&) {
        throwIfCancelled(cancelled, what);
        out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": the kernel failed (" + model::detail::describeFailure() + ").");
    }
    return out;
}

// ----------------------------------------------------------------------------------------------------------------- places

namespace {

bool insideBody(const TopoDS_Shape& body, const gp_Pnt& p) {
    for (TopExp_Explorer solids(body, TopAbs_SOLID); solids.More(); solids.Next()) {
        BRepClass3d_SolidClassifier classifier(solids.Current());
        classifier.Perform(p, kClassifyTolerance);
        if (classifier.State() == TopAbs_IN) return true;
    }
    return false;
}

} // namespace

gp_Dir drillDirection(const TopoDS_Shape& body, const gp_Pnt& point, const gp_Dir& normal) {
    const bool inFront = insideBody(body, point.Translated(gp_Vec(normal) * kProbe));
    const bool behind = insideBody(body, point.Translated(gp_Vec(normal) * -kProbe));
    return inFront && !behind ? normal : normal.Reversed();
}

DrillWay drillWay(const TopoDS_Shape& body, const gp_Pnt& at, const gp_Dir& normal) {
    DrillWay out;
    try {
        out.direction = drillDirection(body, at, normal);
    } catch (const Standard_Failure&) {
        out.failure = model::detail::describeFailure();
    }
    return out;
}

namespace {

// A straight edge of the face in its plane, as a line.
struct EdgeLine {
    gp_Pnt start;
    gp_Dir along;
    gp_Dir inward;  // in the plane, across the edge, towards the material of the face
};

std::optional<protocol::Problem> lineOf(const TopoDS_Face& face, const gp_Pln& plane, const TopoDS_Edge& edge, const std::string& body, const std::string& name,
                                        const std::string& what, EdgeLine& out) {
    const auto unsuitable = [&](const std::string& why) { return makeProblem(protocol::problem::kReferenceUnsuitable, what + ": the edge " + name + " of body " + body + " " + why, {body, name}); };
    bool bounds = false;
    for (TopExp_Explorer edges(face, TopAbs_EDGE); edges.More() && !bounds; edges.Next()) bounds = edges.Current().IsSame(edge);
    if (!bounds) return unsuitable("is not an edge of the face the hole is placed on; choose an edge of that face.");
    const BRepAdaptor_Curve curve(edge);
    if (curve.GetType() != GeomAbs_Line) return unsuitable("is not straight, so a distance from it is not defined; choose a straight edge.");
    const gp_Pnt a = curve.Value(curve.FirstParameter()), b = curve.Value(curve.LastParameter());
    if (plane.Distance(a) > kInPlane || plane.Distance(b) > kInPlane) return unsuitable("does not lie in the plane of the face; choose an edge of the face.");
    const gp_Vec along(a, b);
    if (along.Magnitude() <= 1e-9) return unsuitable("has no length; choose another edge.");
    out.start = a;
    out.along = gp_Dir(along);
    const gp_Dir normal = plane.Axis().Direction();
    out.inward = out.along.Crossed(normal);
    // Which of the two directions across the edge leads into the face: the one a point a little away from the middle of the edge is
    // inside the face in. A face too narrow for that is taken towards its centre.
    const gp_Pnt middle = curve.Value((curve.FirstParameter() + curve.LastParameter()) / 2.0);
    const auto insideFace = [&](const gp_Dir& d) {
        BRepClass_FaceClassifier classifier(face, middle.Translated(gp_Vec(d) * kProbe), kClassifyTolerance);
        return classifier.State() == TopAbs_IN;
    };
    if (insideFace(out.inward)) return std::nullopt;
    if (insideFace(out.inward.Reversed())) {
        out.inward.Reverse();
        return std::nullopt;
    }
    if (gp_Vec(middle, model::detail::centreOf(face)).Dot(gp_Vec(out.inward)) < 0.0) out.inward.Reverse();
    return std::nullopt;
}

} // namespace

FacePlace placeOnFace(const TopoDS_Face& face, const gp_Pln& plane, const TopoDS_Edge& edge1, double distance1, const TopoDS_Edge& edge2, double distance2,
                      const std::string& body, const std::string& edge1Name, const std::string& edge2Name, const std::string& what) {
    FacePlace out;
    try {
        EdgeLine first, second;
        if ((out.problem = lineOf(face, plane, edge1, body, edge1Name, what, first))) return out;
        if ((out.problem = lineOf(face, plane, edge2, body, edge2Name, what, second))) return out;
        // The point whose distance from the line of each edge is the given one: two equations in the plane.
        const gp_Dir ex = plane.XAxis().Direction(), ey = plane.YAxis().Direction();
        const gp_Pnt o = plane.Location();
        const double m1x = first.inward.Dot(ex), m1y = first.inward.Dot(ey), m2x = second.inward.Dot(ex), m2y = second.inward.Dot(ey);
        const double det = m1x * m2y - m1y * m2x;
        if (std::abs(det) < kParallel) {
            out.problem = makeProblem(protocol::problem::kReferenceUnsuitable,
                                      what + ": the edges " + edge1Name + " and " + edge2Name + " of body " + body + " are parallel, so two distances from them do not fix one point; choose two edges that meet at an angle.",
                                      {body, edge1Name, edge2Name});
            return out;
        }
        const double b1 = distance1 + gp_Vec(o, first.start).Dot(gp_Vec(first.inward));
        const double b2 = distance2 + gp_Vec(o, second.start).Dot(gp_Vec(second.inward));
        const double x = (b1 * m2y - b2 * m1y) / det, y = (m1x * b2 - m2x * b1) / det;
        const gp_Pnt place = o.Translated(gp_Vec(ex) * x + gp_Vec(ey) * y);
        BRepClass_FaceClassifier classifier(face, place, kClassifyTolerance);
        if (classifier.State() == TopAbs_OUT) {
            out.problem = makeProblem(protocol::problem::kReferenceUnsuitable,
                                      what + ": the distances " + exactText(distance1) + " mm from " + edge1Name + " and " + exactText(distance2) + " mm from " + edge2Name +
                                          " put the hole outside the face; reduce them or choose other edges.",
                                      {body, edge1Name, edge2Name});
            return out;
        }
        Site site;
        site.name = "face";
        site.origin = place;
        site.direction = plane.Axis().Direction().Reversed();
        site.reference = first.along;
        out.site = site;
    } catch (const Standard_Failure&) {
        out.problem = makeProblem(protocol::problem::kKernelFailed, what + ": the kernel failed finding the place of the hole (" + model::detail::describeFailure() + ").", {body});
    }
    return out;
}

} // namespace hc::features::hole
