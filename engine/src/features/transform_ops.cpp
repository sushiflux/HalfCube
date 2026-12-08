#include "features/transform_ops.hpp"

#include "features/replicate.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepBuilderAPI_GTransform.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <gp_Ax2.hxx>
#include <gp_Dir.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <memory>
#include <numbers>
#include <utility>

namespace hc::features {

namespace {

constexpr double kDegToRad = std::numbers::pi / 180.0;

// The smallest rotation about `about` that turns the direction `from` into the direction `to` (the identity when they agree).
gp_Trsf turnOnto(const gp_Pnt& about, const gp_Dir& from, const gp_Dir& to) {
    gp_Trsf turn;
    const gp_Vec cross = gp_Vec(from).Crossed(gp_Vec(to));
    const double sine = cross.Magnitude();
    const double cosine = from.Dot(to);
    // atan2 keeps a very small angle exact where acos of a cosine near 1 would lose it all.
    const double angle = std::atan2(sine, cosine);
    if (angle < 1e-14) return turn;
    if (sine < 1e-9 && cosine < 0.0) {
        // Opposite directions: any axis in the plane perpendicular to them turns one into the other. Taking the X direction of the frame
        // the kernel builds around `from` makes the choice depend on `from` alone, so the same input always turns the same way.
        turn.SetRotation(gp_Ax1(about, gp_Ax2(about, from).XDirection()), std::numbers::pi);
        return turn;
    }
    turn.SetRotation(gp_Ax1(about, gp_Dir(cross)), angle);
    return turn;
}

// `first` applied first, then `second`.
gp_Trsf followedBy(const gp_Trsf& first, const gp_Trsf& second) { return second.Multiplied(first); }

// What a body is before it is transformed: the facts every copy or image is checked against.
struct Facts {
    double volume = 0.0;
    int faces = 0;
    int solids = 0;
    bool freeForm = false;
};

Facts factsOf(const model::BodyShape& body) {
    Facts f;
    model::detail::ShapeMap faces, solids;
    TopExp::MapShapes(body.shape, TopAbs_FACE, faces);
    TopExp::MapShapes(body.shape, TopAbs_SOLID, solids);
    f.faces = faces.Extent();
    f.solids = solids.Extent();
    f.volume = kernel::measureVolume(body.shape);
    f.freeForm = kernel::hasFreeForm(body.shape);
    return f;
}

kernel::Expectation expectationOf(const Facts& f, double volumeFactor) {
    kernel::Expectation e;
    e.volume = f.volume * volumeFactor;
    // A free-form volume is measured adaptively; the image's measure may differ from the source's in the last digits.
    e.relativeTolerance = f.freeForm ? 1e-5 : 1e-6;
    e.faceCount = f.faces;
    e.solidCount = f.solids;
    return e;
}

// What keeps the operation and its history alive until the names are carried (KernelStep::keep): the history refers to the operation.
template <class Builder>
struct Held {
    // The operation is made in place: the history refers to it, so it must never be moved or copied afterwards.
    template <class... Args>
    explicit Held(Args&&... args) : builder(std::forward<Args>(args)...), history(builder) {}
    Builder builder;
    naming::ModifiedShapeHistory history;
};

template <class Builder>
KernelStep stepOf(std::shared_ptr<Held<Builder>> held, const Facts& facts, double volumeFactor) {
    KernelStep out;
    if (!held->builder.IsDone()) {
        out.problem = makeProblem(protocol::problem::kKernelFailed, "the kernel did not transform the body.");
        return out;
    }
    out.shape = held->builder.Shape();
    out.history = held->history.history();
    out.history.transformed = true;
    out.expect = expectationOf(facts, volumeFactor);
    out.keep = std::move(held);
    return out;
}

} // namespace

// ------------------------------------------------------------------------------------------------ the motions

gp_Trsf translationOf(double dx, double dy, double dz) {
    gp_Trsf t;
    t.SetTranslation(gp_Vec(dx, dy, dz));
    return t;
}

gp_Trsf rotationAbout(const gp_Ax1& axis, double angleDeg) {
    gp_Trsf t;
    t.SetRotation(axis, angleDeg * kDegToRad);
    return t;
}

gp_Trsf scalingAbout(const gp_Pnt& centre, double factor) {
    gp_Trsf t;
    t.SetScale(centre, factor);
    return t;
}

gp_Trsf pointToPoint(const gp_Pnt& from, const gp_Pnt& to) {
    gp_Trsf t;
    t.SetTranslation(from, to);
    return t;
}

gp_Trsf planeOntoPlane(const gp_Pln& from, const gp_Pln& to, bool flip) {
    const gp_Dir fromNormal = from.Axis().Direction();
    const gp_Dir toNormal = to.Axis().Direction();
    const gp_Pnt at = from.Location();
    // Two faces that lie on each other look away from each other; flip makes them look the same way.
    const gp_Trsf turn = turnOnto(at, fromNormal, flip ? toNormal : toNormal.Reversed());
    // `at` stays where it is under the turn. The planes are parallel now: move along the target normal by the distance of `at` from it.
    const double distance = gp_Vec(to.Location(), at).Dot(gp_Vec(toNormal));
    const gp_Vec lift = gp_Vec(toNormal).Multiplied(-distance);
    return followedBy(turn, translationOf(lift.X(), lift.Y(), lift.Z()));
}

gp_Trsf axisOntoAxis(const gp_Ax1& from, const gp_Ax1& to, bool flip) {
    const gp_Pnt at = from.Location();
    const gp_Dir toDirection = to.Direction();
    const gp_Trsf turn = turnOnto(at, from.Direction(), flip ? toDirection.Reversed() : toDirection);
    // The axes are parallel now: move `at` perpendicular to the target line onto it, so the place along the axis stays.
    const gp_Vec offset(to.Location(), at);
    const gp_Vec alongLine = gp_Vec(toDirection).Multiplied(offset.Dot(gp_Vec(toDirection)));
    const gp_Vec across = offset.Subtracted(alongLine);
    return followedBy(turn, translationOf(-across.X(), -across.Y(), -across.Z()));
}

// ------------------------------------------------------------------------------------------------ the matrix of a free move

std::string rigidMatrixFault(const std::vector<double>& m) {
    if (m.size() != kMoveMatrixSize)
        return "has " + std::to_string(m.size()) + " numbers; a free move needs exactly " + std::to_string(kMoveMatrixSize) + " (3 rows of 4).";
    for (std::size_t i = 0; i < m.size(); ++i)
        if (!std::isfinite(m[i])) return "holds a number that is not finite (entry " + std::to_string(i) + ").";
    // The rotation part R is the 3 x 3 block of rows r11 r12 r13 / r21 r22 r23 / r31 r32 r33 (entries 0-2, 4-6, 8-10).
    const auto r = [&](int row, int col) { return m[static_cast<std::size_t>(row * 4 + col)]; };
    double worst = 0.0;
    for (int a = 0; a < 3; ++a)
        for (int b = 0; b < 3; ++b) {
            double dot = 0.0;
            for (int k = 0; k < 3; ++k) dot += r(a, k) * r(b, k);
            worst = std::max(worst, std::abs(dot - (a == b ? 1.0 : 0.0)));
        }
    if (!(worst <= kRigidTolerance))
        return "is no rigid motion: the 3 x 3 rotation part is not orthonormal (R times its transpose differs from the identity by " + exactNumber(worst) +
               ", allowed " + exactNumber(kRigidTolerance) + ").";
    const double det = r(0, 0) * (r(1, 1) * r(2, 2) - r(1, 2) * r(2, 1)) - r(0, 1) * (r(1, 0) * r(2, 2) - r(1, 2) * r(2, 0)) +
                       r(0, 2) * (r(1, 0) * r(2, 1) - r(1, 1) * r(2, 0));
    if (!(std::abs(det - 1.0) <= kRigidTolerance))
        return std::string("is no rigid motion: the determinant of the rotation part is ") + exactNumber(det) +
               (det < 0.0 ? " (a mirror image); a free move turns and moves, it never mirrors." : "; it must be 1.");
    return {};
}

gp_Trsf trsfOfMatrix(const std::vector<double>& m) {
    if (const std::string fault = rigidMatrixFault(m); !fault.empty()) throw EngineError(protocol::err::kInternal, "A free move's matrix " + fault);
    gp_Trsf t;
    try {
        // The kernel makes the rotation part exactly orthonormal (the document allows kRigidTolerance of slack).
        t.SetValues(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11]);
    } catch (const Standard_Failure&) {
        throw EngineError(protocol::err::kInternal, "The kernel refused a free move's matrix (" + model::detail::describeFailure() + ").");
    }
    return t;
}

std::vector<double> matrixOfTrsf(const gp_Trsf& t) {
    std::vector<double> m;
    m.reserve(kMoveMatrixSize);
    for (int row = 1; row <= 3; ++row)
        for (int col = 1; col <= 4; ++col) m.push_back(t.Value(row, col));
    return m;
}

// ------------------------------------------------------------------------------------------------ bodies

KernelStep transformedBody(const model::BodyShape& body, const gp_Trsf& trsf) {
    const Facts facts = factsOf(body);
    const double scale = std::abs(trsf.ScaleFactor());
    // copy = true: the geometry is transformed, not only given a new location, so a later step never meets a chain of locations.
    auto held = std::make_shared<Held<BRepBuilderAPI_Transform>>(body.shape, trsf, true);
    return stepOf(std::move(held), facts, scale * scale * scale);
}

KernelStep transformedBody(const model::BodyShape& body, const gp_GTrsf& trsf, double volumeFactor) {
    const Facts facts = factsOf(body);
    auto held = std::make_shared<Held<BRepBuilderAPI_GTransform>>(body.shape, trsf, true);
    return stepOf(std::move(held), facts, volumeFactor);
}

StepOutcome transformBodies(const std::vector<std::string>& bodyIds, const gp_Trsf& trsf, const StepContext& ctx, const std::string& step, const std::string& what) {
    StepOutcome out;
    out.status.state = "ok";
    for (const std::string& id : bodyIds) {
        ModifyParams p;
        p.step = step;
        p.what = bodyIds.size() > 1 ? what + " (body " + id + ")" : what;
        p.bodyId = id;
        // Every part has an image; a part the operation does not account for would be a bug, not a new part to name.
        p.newParts = false;
        ModifiedBody changed = modifyBodyShape(p, ctx, [&](const ModifyInput& in) { return transformedBody(in.body, trsf); });
        if (!changed.ok()) return failedOutcome(std::move(*changed.problem), std::move(changed.check));
        out.status.check = std::move(changed.check);
        out.bodies.emplace_back(id, std::move(*changed.body));
    }
    return out;
}

StepOutcome copyBodies(const std::vector<std::string>& sourceIds, const std::vector<std::string>& copyIds, const gp_Trsf& trsf, const StepContext& ctx,
                       const std::string& step, const std::string& what) {
    if (sourceIds.size() != copyIds.size())
        throw EngineError(protocol::err::kInternal, what + ": " + std::to_string(sourceIds.size()) + " bodies to copy but " + std::to_string(copyIds.size()) + " bodies for the copies.");
    ReplicaSources sources = gatherReplicaSources("bodies", sourceIds, ctx, what);
    if (sources.problem) return failedOutcome(std::move(*sources.problem));
    ReplicaPlace place;
    place.trsf = trsf;
    // The copy word is the step: the copy of f3:side:l2 made by the step f7 is f3:side:l2@f7.
    place.word = step;
    place.label = "its new place";
    Replicas replicas = makeReplicas(sources.sources, {place}, step, what, ctx.cancelled());
    if (!replicas.ok()) return failedOutcome(std::move(*replicas.problem), std::move(replicas.check));
    StepOutcome out;
    out.status.state = "ok";
    for (std::size_t i = 0; i < replicas.tools.size(); ++i) {
        if (const auto reach = model::extentBeyondLimit(replicas.tools[i].shape)) return failedOutcome(extentProblem(what, copyIds[i], *reach), replicas.checks[i]);
        out.bodies.emplace_back(copyIds[i], std::move(replicas.tools[i]));
    }
    out.status.check = replicas.checks.back();
    return out;
}

} // namespace hc::features
