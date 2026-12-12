// analysis.accessibility: which part of a body can be seen along a direction, as triangles that are free or covered as a whole.
//
// The body is meshed for this with the asked accuracy, in double precision and with all its faces, because they cover each other. Other bodies
// cover with the display triangles they were built with. Where the border between free and covered runs is found in inspect/sight.cpp.
//
// A wall along the direction that nothing stands over counts as free, a face turned away from it is covered by its own material.
#include "inspect/commands.hpp"

#include "inspect/inspect_geometry.hpp"
#include "inspect/sight.hpp"
#include "kernel/interrupt.hpp"
#include "model/payload.hpp"

#include <BRepBuilderAPI_Copy.hxx>
#include <BRepLib_ToolTriangulatedShape.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRep_Tool.hxx>
#include <NCollection_IndexedMap.hxx>
#include <Poly_Triangulation.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Face.hxx>
#include <gp_XYZ.hxx>

#include <algorithm>
#include <cfloat>
#include <chrono>
#include <cmath>
#include <cstddef>
#include <cstring>
#include <limits>
#include <memory>
#include <mutex>
#include <numbers>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace hc::inspect {

namespace {

using Clock = std::chrono::steady_clock;
using FaceMap = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;

// Points of neighbouring faces on their common edge lie in the same place up to rounding (mm).
constexpr double kJoin = 1e-6;
// How many bytes of meshes are kept for the next question.
constexpr std::size_t kKeepBytes = std::size_t{128} * 1024 * 1024;

double msSince(Clock::time_point t0) { return std::chrono::duration<double, std::milli>(Clock::now() - t0).count(); }

// The faces of a body the mesher left without triangles. A hair-thin one beside large faces is not missed; with more of them than this share of the
// area the body has a hole one can look through, and what the picture says about it and what lies behind would be wrong.
class FacesWithout {
public:
    void add(const TopoDS_Face& face) {
        if (first_.IsNull()) first_ = face;
        area_ += areaOrAll(face);
    }
    void check(const BuiltBody& body, const std::string& what) const {
        if (first_.IsNull()) return;
        constexpr double kVisibleShare = 1e-3;
        if (std::isfinite(area_) && area_ <= kVisibleShare * areaOrAll(body.shape->shape)) return;
        const auto named = std::find_if(body.shape->faces.begin(), body.shape->faces.end(), [&](const model::Named& n) { return n.shape.IsSame(first_); });
        throw EngineError(protocol::err::kInternal, what + ": the kernel could not cut the face " + (named == body.shape->faces.end() ? std::string("(without a name)") : named->name) +
                                                        " of body " + body.id + " into triangles, so it is not known what can be seen.");
    }

private:
    // Infinite when the kernel cannot tell.
    static double areaOrAll(const TopoDS_Shape& shape) {
        try {
            return areaOf(shape).area;
        } catch (const Standard_Failure&) {
            return std::numeric_limits<double>::infinity();
        }
    }

    TopoDS_Shape first_;
    double area_ = 0.0;
};

bool hasTriangles(const TopoDS_Face& face) {
    TopLoc_Location location;
    const occ::handle<Poly_Triangulation>& mesh = BRep_Tool::Triangulation(face, location);
    return !mesh.IsNull() && mesh->NbTriangles() > 0;
}

// The triangles of one face (hasTriangles), its orientation applied (counter-clockwise seen from outside), appended to a list of points and triangles.
void addFace(const TopoDS_Face& face, std::vector<gp_XYZ>& points, std::vector<Corners>& triangles) {
    TopLoc_Location location;
    const occ::handle<Poly_Triangulation>& mesh = BRep_Tool::Triangulation(face, location);
    const gp_Trsf place = location.Transformation();
    const auto first = static_cast<std::uint32_t>(points.size());
    for (int k = 1; k <= mesh->NbNodes(); ++k) points.push_back(mesh->Node(k).Transformed(place).XYZ());
    for (int k = 1; k <= mesh->NbTriangles(); ++k) {
        int a = 0, b = 0, c = 0;
        mesh->Triangle(k).Get(a, b, c);
        if (face.Orientation() == TopAbs_REVERSED) std::swap(b, c);
        triangles.push_back({first + static_cast<std::uint32_t>(a - 1), first + static_cast<std::uint32_t>(b - 1), first + static_cast<std::uint32_t>(c - 1)});
    }
}

// ------------------------------------------------------------------------------------------------ the mesh of the body

struct BodyMesh {
    SightMesh mesh;          // triangleFace counts the faces of the body in the order of BodyShape::faces
    bool curved = false;     // some face is not flat
    std::size_t bytes() const {
        return mesh.points.size() * sizeof(gp_XYZ) + mesh.vertexPoint.size() * (sizeof(std::uint32_t) + sizeof(gp_XYZ)) + mesh.triangles.size() * (sizeof(Corners) + sizeof(std::uint32_t));
    }
};

std::shared_ptr<const BodyMesh> meshOf(const BuiltBody& built, model::DisplayAccuracy accuracy, const InspectContext& context) {
    const model::BodyShape& body = *built.shape;
    // On a copy of the topology without its triangulation: the mesher stores its result on the faces, and those of the body keep their display
    // mesh. The surfaces are shared, they are not changed.
    BRepBuilderAPI_Copy copier(body.shape, false, false);
    const TopoDS_Shape copy = copier.Shape();
    FaceMap copied;
    TopExp::MapShapes(copy, TopAbs_FACE, copied);
    context.stopIfCancelled();
    const model::MeshQuality quality = model::meshQuality(accuracy);
    kernel::Interrupt interrupt(context.cancelled());
    BRepMesh_IncrementalMesh mesher;
    mesher.SetShape(copy);
    mesher.ChangeParameters().Deflection = quality.deflection;
    mesher.ChangeParameters().Angle = quality.angleDeg * std::numbers::pi / 180.0;
    mesher.ChangeParameters().Relative = false;
    mesher.ChangeParameters().InParallel = false;
    mesher.Perform(interrupt.range());
    interrupt.throwIfStopped(context.what());

    auto out = std::make_shared<BodyMesh>();
    SightMesh& mesh = out->mesh;
    FacesWithout without;
    for (std::size_t i = 0; i < body.faces.size(); ++i) {
        context.stopIfCancelled();
        // The copy of the named face with the orientation it has in the copied solid (which side is outside).
        const int index = copied.FindIndex(copier.ModifiedShape(body.faces[i].shape));
        if (index <= 0) throw EngineError(protocol::err::kInternal, "Accessibility: the copy of the body has no face for " + body.faces[i].name + ".");
        const TopoDS_Face& face = TopoDS::Face(copied.FindKey(index));
        if (!hasTriangles(face)) {
            without.add(TopoDS::Face(body.faces[i].shape));
            continue;
        }
        TopLoc_Location location;
        const occ::handle<Poly_Triangulation>& triangulation = BRep_Tool::Triangulation(face, location);
        BRepLib_ToolTriangulatedShape::ComputeNormals(face, triangulation);
        const gp_Trsf place = location.Transformation();
        for (int k = 1; k <= triangulation->NbNodes(); ++k) {
            gp_XYZ normal = triangulation->Normal(k).Transformed(place).XYZ();
            if (face.Orientation() == TopAbs_REVERSED) normal.Reverse();
            mesh.vertexNormal.push_back(normal);
        }
        addFace(face, mesh.points, mesh.triangles);
        mesh.triangleFace.resize(mesh.triangles.size(), static_cast<std::uint32_t>(i));
        out->curved = out->curved || std::strcmp(model::surfaceKindOf(face), "plane") != 0;
    }
    without.check(built, context.what());
    context.stopIfCancelled();
    mesh.vertexPoint = joinPoints(mesh.points, kJoin);
    return out;
}

// The meshes of the last questions: looking from another side, or past another obstacle, needs no new mesh, and meshing is by far the longest
// part for a body with many faces. A mesh belongs to exactly the shape it was made from, which it therefore holds, and goes with it: whatever
// is no body of the model any more is dropped at the next question.
class MeshShelf {
public:
    std::shared_ptr<const BodyMesh> get(const BuiltBody& body, model::DisplayAccuracy accuracy, const InspectContext& context) {
        const std::lock_guard<std::mutex> lock(mutex_);
        std::erase_if(kept_, [&](const Kept& k) {
            return std::none_of(context.bodies().begin(), context.bodies().end(), [&](const auto& entry) { return k.belongsTo(*entry.second.shape); });
        });
        const auto known = std::find_if(kept_.begin(), kept_.end(), [&](const Kept& k) { return k.accuracy == accuracy && k.belongsTo(*body.shape); });
        if (known != kept_.end()) {
            std::rotate(known, known + 1, kept_.end());
            return kept_.back().mesh;
        }
        std::shared_ptr<const BodyMesh> mesh = meshOf(body, accuracy, context);
        Kept fresh{body.shape->shape, {}, accuracy, mesh};
        for (const model::Named& face : body.shape->faces) fresh.faces.push_back(face.shape);
        kept_.push_back(std::move(fresh));
        std::size_t bytes = 0;
        for (const Kept& k : kept_) bytes += k.mesh->bytes();
        while (!kept_.empty() && bytes > kKeepBytes) {
            bytes -= kept_.front().mesh->bytes();
            kept_.erase(kept_.begin());
        }
        return mesh;
    }

private:
    struct Kept {
        TopoDS_Shape shape;
        std::vector<TopoDS_Shape> faces;  // in the order the mesh counts them
        model::DisplayAccuracy accuracy;
        std::shared_ptr<const BodyMesh> mesh;

        bool belongsTo(const model::BodyShape& body) const {
            return !body.shape.IsNull() && shape.IsEqual(body.shape) &&
                   std::equal(faces.begin(), faces.end(), body.faces.begin(), body.faces.end(), [](const TopoDS_Shape& a, const model::Named& b) { return a.IsEqual(b.shape); });
        }
    };
    std::mutex mutex_;
    std::vector<Kept> kept_;  // the one used last stands at the end
};

MeshShelf& shelf() {
    static MeshShelf instance;
    return instance;
}

// ------------------------------------------------------------------------------------------------ the bodies that cover

Obstacle obstacleOf(const BuiltBody& body, bool& curved, const std::string& what) {
    Obstacle out;
    if (body.isMesh()) {
        const mesh::TriangleMesh& mesh = *body.shape->mesh;
        out.points.reserve(mesh.points.size());
        for (const mesh::Point& p : mesh.points) out.points.emplace_back(p[0], p[1], p[2]);
        out.triangles = mesh.triangles;
        // Open, or turned inside out: such files exist, so every triangle covers from both sides.
        out.solid = false;
        return out;
    }
    FacesWithout without;
    for (TopExp_Explorer it(body.shape->shape, TopAbs_FACE); it.More(); it.Next()) {
        const TopoDS_Face& face = TopoDS::Face(it.Current());
        if (!hasTriangles(face)) {
            without.add(face);
            continue;
        }
        addFace(face, out.points, out.triangles);
        curved = curved || std::strcmp(model::surfaceKindOf(face), "plane") != 0;
    }
    without.check(body, what);
    const std::vector<std::uint32_t> places = joinPoints(out.points, kJoin);
    for (Corners& t : out.triangles)
        for (std::uint32_t& c : t) c = places[c];
    return out;
}

gp_XYZ directionOf(const protocol::Vec3& v) {
    // By the largest component first, so the squares of very long and very short vectors stay numbers.
    const double largest = std::max({std::abs(v.x), std::abs(v.y), std::abs(v.z)});
    if (!std::isfinite(v.x) || !std::isfinite(v.y) || !std::isfinite(v.z) || largest <= 0.0)
        throw EngineError(protocol::err::kBadMessage, "The field \"direction\" must be a finite vector that is not zero (it names the way the body is looked at from).");
    const gp_XYZ scaled(v.x / largest, v.y / largest, v.z / largest);
    return scaled / scaled.Modulus();
}

} // namespace

model::Answer<protocol::AccessibilityResult> accessibility(const protocol::AnalysisAccessibilityCommand& command, const InspectContext& context) {
    const auto t0 = Clock::now();
    SightSettings settings;
    settings.direction = directionOf(command.direction);
    const BuiltBody& target = context.solid(command.body);
    const model::DisplayAccuracy accuracy = model::displayAccuracyOf(command.accuracy);

    // The bodies that can cover it besides itself: the listed ones (each must have been built), else every built body. In list order, once each.
    std::vector<const BuiltBody*> others;
    if (command.obstacles) {
        std::set<std::string> seen{command.body};
        for (const std::string& id : *command.obstacles)
            if (seen.insert(id).second) others.push_back(&context.body(id));
    } else {
        for (const auto& [id, built] : context.bodies())
            if (id != command.body) others.push_back(&built);
    }

    model::Answer<protocol::AccessibilityResult> out;
    protocol::AccessibilityResult& m = out.message;
    m.body = command.body;
    m.meshKey = target.meshKey();
    m.revision = context.revision();
    m.accuracy = command.accuracy;
    for (const BuiltBody* other : others) m.obstacles.push_back(protocol::BodyStamp{other->id, other->meshKey()});

    const std::vector<const model::Named*> asked = context.faces(target, command.faces ? &*command.faces : nullptr, m.missingFaces);
    SightAnswer answer;
    if (!asked.empty()) {
        const std::shared_ptr<const BodyMesh> body = shelf().get(target, accuracy, context);
        settings.askedFaces.assign(target.shape->faces.size(), 0);
        for (const model::Named* face : asked) settings.askedFaces[static_cast<std::size_t>(face - target.shape->faces.data())] = 1;
        settings.obstacleQuality = model::meshQuality(context.accuracy());
        std::vector<Obstacle> obstacles;
        bool curvedObstacle = false;
        for (const BuiltBody* other : others) {
            context.stopIfCancelled();
            obstacles.push_back(obstacleOf(*other, curvedObstacle, context.what()));
        }
        answer = lookAlong(body->mesh, obstacles, settings, context.cancelled(), context.what());

        float farthest = 0.0f;
        // The rounding of the positions: they go out relative to their origin, so their own size counts, not that of the model coordinates.
        for (const float c : answer.positions) farthest = std::max(farthest, std::abs(c));
        m.borderTolerance = answer.tolerance + static_cast<double>(farthest) * static_cast<double>(FLT_EPSILON) + (body->curved ? model::meshQuality(accuracy).deflection : 0.0) +
                            (curvedObstacle ? settings.obstacleQuality.deflection : 0.0);
    }
    m.freeArea = answer.freeArea;
    m.coveredArea = answer.coveredArea;

    model::PayloadWriter w;
    m.mesh.vertexCount = static_cast<std::int64_t>(answer.free.size());
    m.mesh.triangleCount = static_cast<std::int64_t>(answer.indices.size() / 3);
    m.mesh.origin = answer.origin;
    m.mesh.positions = w.add(answer.positions);
    m.mesh.normals = w.add(answer.normals);
    m.mesh.indices = w.add(answer.indices);
    m.mesh.free = w.add(answer.free);
    out.payload = std::move(w.bytes());
    m.timeMs = msSince(t0);
    return out;
}

} // namespace hc::inspect
