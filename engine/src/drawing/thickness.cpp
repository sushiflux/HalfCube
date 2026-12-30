// drawing.thickness: how thick a body is at one place of a flat face.
//
// The answer comes from one straight line against the exact faces. What the line meets first is the other side, whatever shape the material was cut with: a pocket, a
// slanted hole or an undercut needs no rule of its own. A line that comes nearer to an edge than kNear cannot tell on which side of it the place is meant, so that is
// what is answered, and never the face that rounding happened to choose.
#include "drawing/commands.hpp"
#include "drawing/entries.hpp"

#include "core/errors.hpp"
#include "model/shape_tools.hpp"
#include "naming/resolve.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepClass_FaceClassifier.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <IntCurvesFace_Intersector.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Dir.hxx>
#include <gp_Lin.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstddef>
#include <memory>
#include <numbers>
#include <optional>
#include <string>
#include <utility>
#include <vector>

namespace hc::drawing {

namespace {

// So near (mm) to an edge or to the turn of a round face a place is not told apart from the other side of it.
constexpr double kNear = 1e-4;
// The sine of the angle up to which two directions are the same.
constexpr double kSameWay = 1e-5;
// The cosine of the angle to the normal below which a line only touches a face.
constexpr double kTouches = 1e-3;

protocol::DrawingThickness unclear(const char* reason) {
    protocol::DrawingThicknessUnclear result;
    result.reason = reason;
    return result;
}

protocol::DrawingThickness gone(const char* state) {
    protocol::DrawingAnchorGone result;
    result.state = state;
    return result;
}

bool sameWay(const gp_Dir& a, const gp_Dir& b) { return a.XYZ().Crossed(b.XYZ()).Modulus() < kSameWay; }

// The faces and edges around the material a face belongs to: of the piece it is on, where a body is made of several.
class Material {
public:
    Material(const TopoDS_Shape& body, const TopoDS_Face& face, const inspect::InspectContext& context) : context_(context) {
        TopoDS_Shape piece = body;
        for (TopExp_Explorer s(body, TopAbs_SOLID); s.More(); s.Next()) {
            model::detail::ShapeMap faces;
            TopExp::MapShapes(s.Current(), TopAbs_FACE, faces);
            if (!faces.Contains(face)) continue;
            piece = s.Current();
            break;
        }
        for (TopExp_Explorer f(piece, TopAbs_FACE); f.More(); f.Next()) {
            if (f.Current().Orientation() != TopAbs_FORWARD && f.Current().Orientation() != TopAbs_REVERSED) continue;  // lies in the material and bounds nothing
            Wall wall{TopoDS::Face(f.Current()), {}, nullptr};
            BRepBndLib::Add(wall.face, wall.box, false);
            wall.box.Enlarge(kNear);
            if (BRepAdaptor_Surface(wall.face, false).GetType() == GeomAbs_Cone)
                for (TopExp_Explorer e(wall.face, TopAbs_EDGE); e.More(); e.Next())
                    if (BRep_Tool::Degenerated(TopoDS::Edge(e.Current()))) tips_.push_back(BRep_Tool::Pnt(TopExp::FirstVertex(TopoDS::Edge(e.Current()))));
            if (!wall.box.IsVoid()) walls_.push_back(std::move(wall));
        }
        model::detail::AncestorMap edges;
        TopExp::MapShapesAndAncestors(piece, TopAbs_EDGE, TopAbs_FACE, edges);
        for (int i = 1; i <= edges.Extent(); ++i) {
            const TopoDS_Edge edge = TopoDS::Edge(edges.FindKey(i));
            const auto& beside = edges.FindFromIndex(i);
            // The seam of a round face is no border: the same face goes on behind it.
            if (BRep_Tool::Degenerated(edge) || (!beside.IsEmpty() && beside.First().IsSame(beside.Last()) && BRep_Tool::IsClosed(edge, TopoDS::Face(beside.First())))) continue;
            borders_.push_back(edge);
        }
        for (const Wall& w : walls_) all_.Add(w.box);
    }

    // Longer than any way through the material.
    double reach() const { return all_.IsVoid() ? 0.0 : std::sqrt(all_.SquareExtent()) + 1.0; }

    struct Way {
        const TopoDS_Face* face = nullptr;  // null: it meets nothing
        double length = 0.0;
        gp_Dir normal;
        bool touches = false;  // it meets the face without going through it, or at a tip where nobody can say which way the face looks
        bool leaves = false;
    };
    // The first face a line meets that starts on `from`. That face itself is not met again: it is flat, and the line goes across it.
    Way firstOf(const gp_Pnt& start, const gp_Dir& way, const TopoDS_Face& from) {
        Way first;
        const gp_Lin line(start, way);
        for (Wall& w : walls_) {
            if (w.face.IsSame(from) || w.box.IsOut(line)) continue;
            context_.stopIfCancelled();
            if (!w.meet) w.meet = std::make_unique<IntCurvesFace_Intersector>(w.face, 1e-7);
            w.meet->Perform(line, 1e-7, first.face ? first.length : reach());
            if (!w.meet->IsDone()) continue;
            for (int i = 1; i <= w.meet->NbPnt(); ++i) {
                const double length = w.meet->WParameter(i);
                if (first.face && length >= first.length) continue;
                first = Way{&w.face, length, way, true, false};
                gp_Pnt at;
                gp_Vec du, dv;
                BRepAdaptor_Surface(w.face, false).D1(w.meet->UParameter(i), w.meet->VParameter(i), at, du, dv);
                gp_Vec out = du.Crossed(dv);
                if (out.Magnitude() <= 1e-9 * du.Magnitude() * dv.Magnitude() || out.Magnitude() <= 1e-14) continue;
                if (w.face.Orientation() == TopAbs_REVERSED) out.Reverse();
                first.normal = gp_Dir(out);
                const double across = first.normal.Dot(way);
                first.touches = std::abs(across) < kTouches;
                first.leaves = across > 0.0;
            }
        }
        return first;
    }

    // Whether a line comes near an edge, or the tip of a cone, anywhere on its way.
    bool passesBorder(const gp_Pnt& start, const gp_Dir& way, double length) const {
        const gp_Pnt end = start.Translated(length * gp_Vec(way));
        Bnd_Box along;
        along.Add(start);
        along.Add(end);
        along.Enlarge(kNear);
        for (const gp_Pnt& tip : tips_)
            if (!along.IsOut(tip) && gp_Lin(start, way).Distance(tip) <= kNear) return true;
        const TopoDS_Edge line = BRepBuilderAPI_MakeEdge(start, end).Edge();
        for (const TopoDS_Edge& edge : borders_) {
            Bnd_Box box;
            BRepBndLib::Add(edge, box, false);
            if (box.IsOut(along)) continue;
            context_.stopIfCancelled();
            if (near(line, edge)) return true;
        }
        return false;
    }

    static bool near(const TopoDS_Shape& place, const TopoDS_Edge& edge) {
        const BRepExtrema_DistShapeShape between(place, edge);
        return between.IsDone() && between.Value() <= std::max(kNear, BRep_Tool::Tolerance(edge));
    }

private:
    struct Wall {
        TopoDS_Face face;
        Bnd_Box box;
        std::unique_ptr<IntCurvesFace_Intersector> meet;
    };
    const inspect::InspectContext& context_;
    std::vector<Wall> walls_;
    std::vector<TopoDS_Edge> borders_;
    std::vector<gp_Pnt> tips_;  // of cones: the kernel meets nothing there
    Bnd_Box all_;
};

protocol::DrawingThickness thicknessAt(const protocol::DrawingThicknessCommand& command, const Entry& entry, const inspect::InspectContext& context) {
    if (!entry.built()) return gone("notBuilt");
    if (!entry.solid()) return gone("lost");  // a mesh body has no faces with names
    const naming::NameIndex names(entry.body->shape->faces);
    naming::Resolution asked = names.resolve(command.face, naming::RefUse::Single);
    if (asked.status == naming::Resolution::Status::Ambiguous) {
        protocol::DrawingAnchorSplit split;
        split.pieces = std::move(asked.pieces);
        return split;
    }
    if (!asked.part()) return gone("lost");
    // Which way it looks says the face as it is in the body.
    model::detail::ShapeMap all;
    TopExp::MapShapes(entry.body->shape->shape, TopAbs_FACE, all);
    const int place = all.FindIndex(asked.part()->shape);
    if (place == 0) return gone("lost");
    const TopoDS_Face clicked = TopoDS::Face(all(place));
    const BRepAdaptor_Surface surface(clicked, false);
    if (surface.GetType() != GeomAbs_Plane) return unclear("notFlat");

    // The view, seen from the body where it was built.
    const gp_Trsf back = entry.place.Transformation().Inverted();
    const gp_Dir towards(command.towards.x, command.towards.y, command.towards.z), up(command.up.x, command.up.y, command.up.z);
    const gp_Dir right = up.Crossed(towards), above = towards.Crossed(right);
    const gp_Dir eye = towards.Transformed(back), normal = model::detail::outwardNormal(clicked, surface.Plane());
    if (!sameWay(eye, normal)) return unclear("notFlat");
    const gp_Dir way = eye.Dot(normal) > 0.0 ? eye.Reversed() : eye;
    const gp_Pnt inView = gp_Pnt(right.XYZ() * command.u + above.XYZ() * command.v).Transformed(back);
    const auto onFace = [&](const gp_Pnt& p) { return p.Translated((gp_Vec(p, surface.Plane().Location()).Dot(gp_Vec(normal)) / way.Dot(normal)) * gp_Vec(way)); };
    const gp_Pnt start = onFace(inView);

    for (TopExp_Explorer e(clicked, TopAbs_EDGE); e.More(); e.Next()) {
        context.stopIfCancelled();
        if (Material::near(BRepBuilderAPI_MakeVertex(start).Vertex(), TopoDS::Edge(e.Current()))) return unclear("border");
    }
    if (BRepClass_FaceClassifier(clicked, start, 1e-7).State() != TopAbs_IN) return unclear("beside");

    Material material(entry.body->shape->shape, clicked, context);
    const Material::Way found = material.firstOf(start, way, clicked);
    if (material.passesBorder(start, way, found.face ? found.length : material.reach())) return unclear("border");
    if (!found.face) return unclear("noOpposite");
    if (found.touches) return unclear("grazes");
    if (!found.leaves) return unclear("noOpposite");
    // No edge is near. Where the lines right beside this one end on another face all the same, this one passes the turn of a round face.
    for (int k = 0; k < 8; ++k) {
        const double angle = k * 0.25 * std::numbers::pi;
        const gp_Vec aside = kNear * (std::cos(angle) * gp_Vec(right.Transformed(back)) + std::sin(angle) * gp_Vec(above.Transformed(back)));
        const Material::Way beside = material.firstOf(onFace(inView.Translated(aside)), way, clicked);
        if (!beside.face || beside.touches || !beside.face->IsSame(*found.face)) return unclear("grazes");
    }

    const std::vector<model::Named>& faces = entry.body->shape->faces;
    const auto named = std::find_if(faces.begin(), faces.end(), [&](const model::Named& n) { return n.shape.IsSame(*found.face); });
    if (named == faces.end()) return unclear("notUnique");
    protocol::DrawingThicknessFound result;
    result.face = names.shortestName(*named);
    if (names.resolve(result.face, naming::RefUse::Single).part() != &*named) return unclear("notUnique");
    result.distance = found.length;
    result.flat = BRepAdaptor_Surface(*found.face, false).GetType() == GeomAbs_Plane;
    result.parallel = result.flat && sameWay(found.normal, normal);
    return result;
}

} // namespace

model::Answer<protocol::DrawingThicknessResult> thickness(const protocol::DrawingThicknessCommand& command, const inspect::InspectContext& context) {
    const auto begin = std::chrono::steady_clock::now();
    const std::vector<Entry> entries = entriesOf(command.bodies, command.at, context);
    checkEntry(command.entry, entries.size(), "entry", context);
    checkSight(command.towards, command.up, "the view", context);
    model::Answer<protocol::DrawingThicknessResult> answer;
    answer.message.revision = context.revision();
    context.stopIfCancelled();
    answer.message.thickness = thicknessAt(command, entries[static_cast<std::size_t>(command.entry)], context);
    answer.message.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - begin).count();
    return answer;
}

} // namespace hc::drawing
