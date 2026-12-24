// inspect.interference: where bodies take up the same space, and (on request) where they only touch.
//
// Every pair of the bodies is looked at once. Pairs whose bounding boxes lie apart are left out first, so a model of many bodies costs
// one box test per pair and one boolean operation only for the few pairs that can meet; the number of those is limited before any
// boolean runs. The shared volume of a pair is the common part of the two solids (a boolean operation that leaves both bodies as they
// are), measured the way every other volume of the engine is, and meshed on a copy so the display mesh of no body is touched.
// Two bodies that only touch share no volume: the common part has no solid, or one of no volume. A pair the kernel cannot compute is
// reported as failed with its two names; it is never dropped and never counted as "no overlap".
#include "inspect/interference.hpp"

#include "inspect/commands.hpp"
#include "inspect/inspect_geometry.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/local_points.hpp"
#include "model/payload.hpp"
#include "model/placement.hpp"
#include "model/shape_tools.hpp"

#include <BRepAlgoAPI_Common.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_Copy.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepLib_ToolTriangulatedShape.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <NCollection_List.hxx>
#include <Poly_Triangulation.hxx>
#include <Standard_Failure.hxx>
#include <TopExp_Explorer.hxx>
#include <TopLoc_Location.hxx>
#include <TopoDS.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <numbers>
#include <optional>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace hc::inspect {

namespace {

using Clock = std::chrono::steady_clock;

// The kernel's own tolerance for "the same place" (OCCT Precision::Confusion). Bounding boxes closer than this count as meeting,
// and two bodies closer than this touch.
constexpr double kTolerance = 1e-7;
// A common part with less volume than this is no overlap: it is the rounding of two bodies that touch, far below any real overlap
// (a sliver of 1e-6 mm on a 10 mm square is 1e-4 mm^3).
constexpr double kLeastVolume = 1e-12;
// The common part may exceed the smaller of the two bodies by this share at most (the volumes are measured, not exact).
constexpr double kVolumeSlack = 1e-6;

struct Box {
    gp_XYZ lo, hi;
    bool valid = false;
};

Box boxOf(const TopoDS_Shape& shape) {
    Bnd_Box box;
    // The exact geometry, not the display triangles: the box must not depend on how the body happens to be meshed.
    BRepBndLib::AddOptimal(shape, box, false, false);
    Box out;
    if (box.IsVoid()) return out;
    // Get() includes the gap that the box carries; the bounds of the shape are inside it.
    double x0 = 0.0, y0 = 0.0, z0 = 0.0, x1 = 0.0, y1 = 0.0, z1 = 0.0;
    box.Get(x0, y0, z0, x1, y1, z1);
    const double gap = box.GetGap();
    out.lo = gp_XYZ(x0 + gap, y0 + gap, z0 + gap);
    out.hi = gp_XYZ(x1 - gap, y1 - gap, z1 - gap);
    out.valid = true;
    return out;
}

bool meet(const Box& a, const Box& b) {
    if (!a.valid || !b.valid) return false;
    return a.lo.X() <= b.hi.X() + kTolerance && b.lo.X() <= a.hi.X() + kTolerance && a.lo.Y() <= b.hi.Y() + kTolerance && b.lo.Y() <= a.hi.Y() + kTolerance &&
           a.lo.Z() <= b.hi.Z() + kTolerance && b.lo.Z() <= a.hi.Z() + kTolerance;
}

protocol::Vec3 vec(const gp_XYZ& p) { return model::detail::vec3(p.X(), p.Y(), p.Z()); }

protocol::Problem failure(const std::string& a, const std::string& b, const std::string& why) {
    return model::detail::problem(protocol::problem::kKernelFailed, "Bodies " + a + " and " + b + ": " + why, {a, b});
}

// One entry of the command: a body at the place the command gives it. The boxes, the common part and the distance are those of the moved shape; the
// geometry is shared with the body.
struct Placed {
    std::string id;
    const BuiltBody* body = nullptr;
    TopoDS_Shape shape;
    double volume = 0.0;
};

// What the kernel made of one pair.
struct Common {
    TopoDS_Shape shape;                      // the shared volume; null when there is none
    double volume = 0.0;                     // mm^3, > kLeastVolume when shape is not null
    std::optional<protocol::Problem> failed;  // the kernel could not tell
};

Common commonOf(const Placed& a, const Placed& b, kernel::Interrupt& interrupt, const std::string& what) {
    Common out;
    const std::string& ida = a.id;
    const std::string& idb = b.id;
    // One body twice at one place: everything is shared. The kernel is not asked to intersect a shape with itself.
    if (a.shape.IsSame(b.shape)) {
        out.shape = a.shape;
        out.volume = a.volume;
        return out;
    }
    try {
        NCollection_List<TopoDS_Shape> arguments, tools;
        arguments.Append(a.shape);
        tools.Append(b.shape);
        BRepAlgoAPI_Common common;
        common.SetArguments(arguments);
        common.SetTools(tools);
        common.SetNonDestructive(true);  // both are cached bodies: their tolerances and meshes stay as they are
        common.SetRunParallel(false);
        common.Build(interrupt.range());
        interrupt.throwIfStopped(what);
        if (!common.IsDone() || common.HasErrors()) {
            out.failed = failure(ida, idb, "the kernel did not compute their common part (" + model::detail::kernelErrors(common) + ").");
            return out;
        }
        const TopoDS_Shape result = common.Shape();
        if (result.IsNull()) return out;
        // Touching bodies give a result without a solid: nothing is shared.
        if (!TopExp_Explorer(result, TopAbs_SOLID).More()) return out;
        const kernel::ShapeFacts facts = kernel::inspectShape(result);
        interrupt.throwIfStopped(what);
        if (!facts.valid) {
            out.failed = failure(ida, idb, "their common part is not a valid solid (" + facts.faults + ").");
            return out;
        }
        if (!std::isfinite(facts.volume) || facts.volume < -kLeastVolume) {
            out.failed = failure(ida, idb, "their common part has the volume " + model::detail::exactText(facts.volume) + " mm^3, which is no volume.");
            return out;
        }
        if (facts.volume <= kLeastVolume) return out;
        const double smaller = std::min(a.volume, b.volume);
        if (facts.volume > smaller * (1.0 + kVolumeSlack) + kLeastVolume) {
            out.failed = failure(ida, idb,
                                 "their common part has the volume " + model::detail::exactText(facts.volume) + " mm^3, more than the smaller body (" + model::detail::exactText(smaller) + " mm^3).");
            return out;
        }
        out.shape = result;
        out.volume = facts.volume;
        return out;
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        interrupt.throwIfStopped(what);
        out.failed = failure(ida, idb, "the kernel failed (" + model::detail::describeFailure() + ").");
        return out;
    }
}

// Whether two bodies that share no volume touch: the shortest distance between them is 0 (within the kernel's tolerance). The place is
// one of the places where they touch. Nothing when they are apart; EngineError is thrown for a cancel, a Problem for a kernel failure.
struct Touch {
    bool touching = false;
    gp_Pnt point;
    std::optional<protocol::Problem> failed;
};

Touch touchOf(const Placed& a, const Placed& b, kernel::Interrupt& interrupt, const std::string& what) {
    Touch out;
    try {
        BRepExtrema_DistShapeShape distance;
        distance.LoadS1(a.shape);
        distance.LoadS2(b.shape);
        const bool done = distance.Perform(interrupt.range());
        interrupt.throwIfStopped(what);
        if (!done || !distance.IsDone() || distance.NbSolution() < 1) {
            out.failed = failure(a.id, b.id, "the kernel did not find the shortest distance between them.");
            return out;
        }
        if (distance.Value() <= kTolerance) {
            out.touching = true;
            out.point = distance.PointOnShape1(1);
        }
        return out;
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        interrupt.throwIfStopped(what);
        out.failed = failure(a.id, b.id, "the kernel failed while it measured their distance (" + model::detail::describeFailure() + ").");
        return out;
    }
}

} // namespace

namespace overlap {

namespace {

// A face without triangles with more than this share of the whole area is a hole one would see.
constexpr double kVisibleShare = 1e-3;

void fill(Shown& out, const TopoDS_Shape& shape, model::DisplayAccuracy accuracy, kernel::Interrupt& interrupt, const std::string& what) {
    const Box box = boxOf(shape);
    if (!box.valid) {
        out.failure = "the kernel found no bounds of it";
        return;
    }
    out.bbox.min = vec(box.lo);
    out.bbox.max = vec(box.hi);
    // Meshed on a copy: faces of the common part can be the very faces of the bodies, and a mesh left on them would replace the display mesh
    // the next mesher call reuses.
    const TopoDS_Shape copy = BRepBuilderAPI_Copy(shape, false, false).Shape();
    const model::MeshQuality quality = model::meshQuality(accuracy);
    BRepMesh_IncrementalMesh mesher;
    mesher.SetShape(copy);
    mesher.ChangeParameters().Deflection = quality.deflection;
    mesher.ChangeParameters().Angle = quality.angleDeg * std::numbers::pi / 180.0;
    mesher.ChangeParameters().Relative = false;
    mesher.ChangeParameters().InParallel = false;
    mesher.Perform(interrupt.range());
    interrupt.throwIfStopped(what);

    double without = 0.0;  // the area of the faces that got no triangles
    model::LocalPoints points;  // in 64-bit floats until they go out relative to their origin
    for (TopExp_Explorer it(copy, TopAbs_FACE); it.More(); it.Next()) {
        const TopoDS_Face face = TopoDS::Face(it.Current());
        TopLoc_Location location;
        const occ::handle<Poly_Triangulation>& triangulation = BRep_Tool::Triangulation(face, location);
        if (triangulation.IsNull() || triangulation->NbTriangles() == 0) {
            without += areaOf(face).area;
            continue;
        }
        BRepLib_ToolTriangulatedShape::ComputeNormals(face, triangulation);
        const gp_Trsf place = location.Transformation();
        const bool reversed = face.Orientation() == TopAbs_REVERSED;
        const auto base = static_cast<std::uint32_t>(points.size());
        for (int k = 1; k <= triangulation->NbNodes(); ++k) {
            gp_Pnt point = triangulation->Node(k);
            gp_Dir normal = triangulation->Normal(k);
            if (!location.IsIdentity()) {
                point.Transform(place);
                normal.Transform(place);
            }
            if (reversed) normal.Reverse();  // out of the material
            points.add(point);
            for (const double c : {normal.X(), normal.Y(), normal.Z()}) out.normals.push_back(static_cast<float>(c));
        }
        for (int t = 1; t <= triangulation->NbTriangles(); ++t) {
            int a = 0, b = 0, c = 0;
            triangulation->Triangle(t).Get(a, b, c);
            if (reversed) std::swap(b, c);  // counter-clockwise seen from outside
            out.indices.push_back(base + static_cast<std::uint32_t>(a - 1));
            out.indices.push_back(base + static_cast<std::uint32_t>(b - 1));
            out.indices.push_back(base + static_cast<std::uint32_t>(c - 1));
        }
        interrupt.throwIfStopped(what);
    }
    out.origin = points.origin();
    out.positions = points.relativeTo(out.origin);
    const bool finite = std::isfinite(out.origin.x) && std::isfinite(out.origin.y) && std::isfinite(out.origin.z) &&
                        std::all_of(out.positions.begin(), out.positions.end(), [](float c) { return std::isfinite(c); });
    if (out.indices.empty() || !finite || (without > 0.0 && !(without <= kVisibleShare * areaOf(copy).area)) || !std::isfinite(without))
        out.failure = "the kernel could not cut all of its faces into triangles";
}

} // namespace

Shown show(const TopoDS_Shape& shape, model::DisplayAccuracy accuracy, kernel::Interrupt& interrupt, const std::string& what) {
    Shown out;
    try {
        fill(out, shape, accuracy, interrupt, what);
    } catch (const Standard_Failure&) {
        interrupt.throwIfStopped(what);
        out.failure = "the kernel failed (" + model::detail::describeFailure() + ")";
    }
    return out;
}

} // namespace overlap

model::Answer<protocol::InterferenceResult> interference(const protocol::InspectInterferenceCommand& command, const InspectContext& context) {
    const auto t0 = Clock::now();
    const std::string what = context.what();
    const std::vector<std::string>& ids = command.bodies;
    if (ids.size() < 2) throw EngineError(protocol::err::kBadMessage, what + ": at least two bodies are needed to look for an overlap, the command names " + std::to_string(ids.size()) + ".");
    std::set<std::string> seen;
    for (const std::string& id : ids)
        if (!seen.insert(id).second && !command.at) throw EngineError(protocol::err::kBadMessage, what + ": the body " + id + " is named twice; every body is named once.");
    // Unknown and mesh bodies are refused by name before anything is computed: a mesh body has no solid to intersect.
    const std::vector<TopLoc_Location> at = model::locationsOf(command.at, ids.size(), what);
    std::vector<Placed> bodies;
    bodies.reserve(ids.size());
    for (std::size_t i = 0; i < ids.size(); ++i) {
        const BuiltBody& body = context.solid(ids[i]);
        const TopoDS_Shape& shape = body.shape->shape;
        bodies.push_back({body.id, &body, at[i].IsIdentity() ? shape : shape.Moved(at[i]), body.display->info.volume});
    }

    protocol::InterferenceResult result;
    result.revision = context.revision();
    for (const Placed& b : bodies) result.bodies.push_back({b.id, b.body->meshKey()});

    // Step 1: the bounding boxes, and with them the pairs that can meet. One box test per pair.
    std::vector<Box> boxes;
    boxes.reserve(bodies.size());
    for (const Placed& b : bodies) {
        context.stopIfCancelled();
        boxes.push_back(boxOf(b.shape));
    }
    std::vector<std::pair<std::size_t, std::size_t>> candidates;
    for (std::size_t i = 0; i < bodies.size(); ++i) {
        context.stopIfCancelled();
        for (std::size_t j = i + 1; j < bodies.size(); ++j)
            if (meet(boxes[i], boxes[j])) candidates.emplace_back(i, j);
    }
    result.candidates = static_cast<std::int64_t>(candidates.size());
    if (candidates.size() > protocol::kMaxInterferencePairs)
        throw EngineError(protocol::err::kLimitExceeded,
                          what + ": " + std::to_string(candidates.size()) + " pairs of the " + std::to_string(bodies.size()) +
                              " bodies have bounding boxes that meet, and at most " + std::to_string(protocol::kMaxInterferencePairs) +
                              " pairs are compared in one run. Choose fewer bodies.")
            .withLimit(LimitInfo{"interferencePairs", static_cast<double>(candidates.size()), static_cast<double>(protocol::kMaxInterferencePairs)});

    // Step 2: the common part of each pair that can meet.
    model::PayloadWriter payload;
    kernel::Interrupt interrupt(context.cancelled());
    std::size_t compared = 0;
    for (const auto& [i, j] : candidates) {
        context.stopIfCancelled();
        reportProgress(context.progress(), "pairs", compared++, candidates.size());
        const Placed& a = bodies[i];
        const Placed& b = bodies[j];
        // Which entries a pair is about: only with places, where the id alone does not say it.
        const auto entry = [&command](std::size_t k) { return command.at ? std::optional(static_cast<std::int64_t>(k)) : std::nullopt; };
        const Common common = commonOf(a, b, interrupt, what);
        if (common.failed) {
            result.failed.push_back({a.id, b.id, entry(i), entry(j), *common.failed});
            continue;
        }
        if (!common.shape.IsNull()) {
            const overlap::Shown shown = overlap::show(common.shape, context.accuracy(), interrupt, what);
            if (!shown.failure.empty()) {
                result.failed.push_back({a.id, b.id, entry(i), entry(j), failure(a.id, b.id, "they share a volume of " + model::detail::exactText(common.volume) + " mm^3 that cannot be shown: " + shown.failure + ".")});
                continue;
            }
            protocol::InterferencePair pair;
            pair.a = a.id;
            pair.b = b.id;
            pair.aEntry = entry(i);
            pair.bEntry = entry(j);
            pair.volume = common.volume;
            pair.bbox = shown.bbox;
            pair.mesh.vertexCount = static_cast<std::int64_t>(shown.positions.size() / 3);
            pair.mesh.triangleCount = static_cast<std::int64_t>(shown.indices.size() / 3);
            pair.mesh.origin = shown.origin;
            pair.mesh.positions = payload.add(shown.positions);
            pair.mesh.normals = payload.add(shown.normals);
            pair.mesh.indices = payload.add(shown.indices);
            result.pairs.push_back(std::move(pair));
            continue;
        }
        if (!command.touching) continue;
        const Touch touch = touchOf(a, b, interrupt, what);
        if (touch.failed)
            result.failed.push_back({a.id, b.id, entry(i), entry(j), *touch.failed});
        else if (touch.touching)
            result.touching.push_back({a.id, b.id, entry(i), entry(j), vec(touch.point.XYZ())});
    }
    result.timeMs = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
    return {std::move(result), std::move(payload.bytes())};
}

} // namespace hc::inspect
