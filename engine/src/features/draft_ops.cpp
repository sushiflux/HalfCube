#include "features/draft_ops.hpp"

#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Section.hxx>
#include <BRepAlgoAPI_Splitter.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepGProp.hxx>
#include <BRepOffsetAPI_DraftAngle.hxx>
#include <Bnd_Box.hxx>
#include <ElSLib.hxx>
#include <GProp_GProps.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <NCollection_List.hxx>
#include <Standard_Failure.hxx>
#include <TopAbs_ShapeEnum.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <memory>
#include <numbers>
#include <unordered_map>

namespace hc::features::draft {

namespace {

using model::Named;
using model::detail::exactText;
using model::detail::ShapeMap;

constexpr double kRadPerDeg = std::numbers::pi / 180.0;

using ShapeList = NCollection_List<TopoDS_Shape>;
template <class T> using ShapeKeyed = std::unordered_map<TopoDS_Shape, T, TopTools_ShapeMapHasher, TopTools_ShapeMapHasher>;

// The kernel tilts planes, cylinders and cones (BRepOffsetAPI_DraftAngle documentation); nothing else.
bool tiltable(const TopoDS_Face& face) {
    switch (BRepAdaptor_Surface(face).GetType()) {
    case GeomAbs_Plane:
    case GeomAbs_Cylinder:
    case GeomAbs_Cone: return true;
    default: return false;
    }
}

int countOf(const TopoDS_Shape& shape, TopAbs_ShapeEnum kind) {
    ShapeMap all;
    TopExp::MapShapes(shape, kind, all);
    return all.Extent();
}

bool listHas(const ShapeList& list, const TopoDS_Shape& shape) {
    for (const TopoDS_Shape& s : list)
        if (s.IsSame(shape)) return true;
    return false;
}

std::string degText(double deg) { return exactText(deg) + " degrees"; }

std::vector<std::string> namesOf(const std::vector<const Named*>& parts) {
    std::vector<std::string> out;
    for (const Named* n : parts) out.push_back(n->name);
    return out;
}

// The refs of a problem are the faces it is about (the protocol's rule for problem refs), not the body.
KernelStep unsupported(const Params& p, const std::vector<std::string>& names, const std::string& why) {
    KernelStep k;
    k.problem = makeProblem(protocol::problem::kDraftUnsupported, p.what + ": " + why, names);
    return k;
}

KernelStep failed(const Params& p, const std::vector<std::string>& names, const std::string& why) {
    KernelStep k;
    protocol::Problem problem = makeProblem(protocol::problem::kDraftFailed, p.what + ": " + why, names);
    problem.values = std::map<std::string, double>{{"angle", p.angle}};
    k.problem = std::move(problem);
    return k;
}

// What a refused Add says. The kernel gives the face it could not tilt (ProblematicShape): when that face is of a kind it cannot tilt
// (a free-form neighbour joined smoothly to a chosen face) the step is unsupported, otherwise the tilt does not fit (the neutral plane
// is parallel to the face, or the tilted face would no longer meet its neighbours). Nothing is asked of the builder after a refused Add:
// its next call throws Standard_NoSuchObject.
std::optional<KernelStep> addRefusal(const BRepOffsetAPI_DraftAngle& mk, const Params& p, const std::string& label, const std::vector<std::string>& names, double angleDeg) {
    if (mk.AddDone()) return std::nullopt;
    TopoDS_Shape bad;
    try {
        bad = mk.ProblematicShape();
    } catch (const Standard_Failure&) {
        // No shape to name: the refusal stays general.
    }
    if (!bad.IsNull() && bad.ShapeType() == TopAbs_FACE && !tiltable(TopoDS::Face(bad)))
        return unsupported(p, names, label + " is joined smoothly to a face the kernel cannot tilt (only planes, cylinders and cones can be tilted).");
    Params at = p;
    at.angle = angleDeg;
    return failed(at, names,
                  "the kernel refused to tilt " + label + " by " + degText(angleDeg) +
                      " (the neutral plane is parallel to it, or the tilted face would no longer meet its neighbours; kernel status " +
                      std::to_string(static_cast<int>(mk.Status())) + ").");
}

// An upper bound for what a tilt can add to or take from a body: a face tilts about a line, so a point of it moves by at most its
// distance from the line (at most the diagonal of the body's box) times the tangent of the angle; summed over the area the kernel
// tilted. A guard against gross errors, never a prediction (the exact volumes are in the tests).
double volumeBound(const TopoDS_Shape& body, const ShapeList& tilted, double maxAngleDeg) {
    Bnd_Box box;
    BRepBndLib::Add(body, box);
    if (box.IsVoid()) return 0.0;
    double area = 0.0;
    for (const TopoDS_Shape& f : tilted) {
        GProp_GProps props;
        BRepGProp::SurfaceProperties(f, props);
        area += props.Mass();
    }
    return area * std::sqrt(box.SquareExtent()) * std::tan(std::min(std::abs(maxAngleDeg), 89.0) * kRadPerDeg);
}

kernel::Expectation expectationOf(const TopoDS_Shape& before, const ShapeList& tilted, int faceCount, int solidCount, const Params& p) {
    kernel::Expectation e;
    e.faceCount = faceCount;
    e.solidCount = solidCount;
    // Free-form geometry makes the volume expensive (kernel::measureVolume); a body that has it is checked by faces, solids and BRepCheck.
    if (!kernel::hasFreeForm(before)) {
        const double v = kernel::measureVolume(before);
        if (v > 0.0) {
            const double bound = volumeBound(before, tilted, std::max(std::abs(p.angle), std::abs(p.angle2.value_or(0.0))));
            e.volume = v;
            e.relativeTolerance = std::max(bound / v, 1e-6);
        }
    }
    return e;
}

TopoDS_Face faceOf(const ModifyInput& in, const Named& named) { return model::detail::faceInSolid(in.body, named); }

// ---------------------------------------------------------------------------------------------- one side

struct OneSided {
    BRepOffsetAPI_DraftAngle mk;
    naming::ModifiedShapeHistory history;
    explicit OneSided(const TopoDS_Shape& body) : mk(body), history(mk) {}
};

KernelStep oneSided(const ModifyInput& in, const Params& p) {
    auto chain = std::make_shared<OneSided>(in.body.shape);
    const double angle = p.angle * kRadPerDeg;
    for (const Named* f : in.parts[0]) {
        chain->mk.Add(faceOf(in, *f), p.pull, angle, p.neutral);
        if (auto refusal = addRefusal(chain->mk, p, "the face " + f->name, {f->name}, p.angle)) return std::move(*refusal);
    }
    chain->mk.Build();
    if (!chain->mk.IsDone())
        return failed(p, namesOf(in.parts[0]),
                      "the kernel could not tilt the faces by " + degText(p.angle) + "; the tilted faces would no longer meet their neighbours (kernel status " +
                          std::to_string(static_cast<int>(chain->mk.Status())) + ").");
    KernelStep k;
    k.shape = chain->mk.Shape();
    k.history = chain->history.history();
    k.expect = expectationOf(in.body.shape, chain->mk.ModifiedFaces(), countOf(in.body.shape, TopAbs_FACE), countOf(in.body.shape, TopAbs_SOLID), p);
    k.keep = chain;
    return k;
}

// ---------------------------------------------------------------------------------------------- two sides

// The history of the split followed by the history of the draft: what became of a part of the original body is what the draft made of
// each piece the split left of it. A part the split did not touch (modified is empty) goes into the draft as it is.
class SplitThenDraft {
public:
    SplitThenDraft(BRepAlgoAPI_Splitter& split, const naming::ModifiedShapeHistory& draft) : first_(naming::historyOf(split)), second_(draft.history()) {}
    SplitThenDraft(const SplitThenDraft&) = delete;
    SplitThenDraft& operator=(const SplitThenDraft&) = delete;

    naming::ShapeHistory history() const {
        return naming::ShapeHistory{[this](const TopoDS_Shape& s) { return first_.removed(s); },
                                    [this](const TopoDS_Shape& s) -> const ShapeList& { return imageOf(s); }};
    }

private:
    const ShapeList& imageOf(const TopoDS_Shape& s) const {
        if (const auto it = images_.find(s); it != images_.end()) return it->second;
        ShapeList image;
        const auto addImagesOf = [&](const TopoDS_Shape& piece) {
            for (const TopoDS_Shape& made : second_.modified(piece)) image.Append(made);
        };
        const ShapeList& pieces = first_.modified(s);
        if (pieces.IsEmpty()) {
            addImagesOf(s);
        } else {
            for (const TopoDS_Shape& piece : pieces) addImagesOf(piece);
        }
        return images_.emplace(s, std::move(image)).first->second;
    }

    naming::ShapeHistory first_;
    naming::ShapeHistory second_;
    mutable ShapeKeyed<ShapeList> images_;
};

struct TwoSided {
    BRepAlgoAPI_Splitter split;
    std::unique_ptr<BRepOffsetAPI_DraftAngle> mk;
    std::unique_ptr<naming::ModifiedShapeHistory> second;
    std::unique_ptr<SplitThenDraft> composed;
};

// A face of the neutral plane as large as the section with a body can need: well beyond the body's box, centred on it.
TopoDS_Face bigPlaneFace(const gp_Pln& plane, const TopoDS_Shape& body) {
    Bnd_Box box;
    BRepBndLib::Add(body, box);
    const double reach = 2.0 * std::sqrt(box.IsVoid() ? 0.0 : box.SquareExtent()) + 10.0;
    gp_Pnt centre = plane.Location();
    if (!box.IsVoid()) {
        const gp_Pnt lo = box.CornerMin(), hi = box.CornerMax();
        centre = gp_Pnt((lo.X() + hi.X()) / 2.0, (lo.Y() + hi.Y()) / 2.0, (lo.Z() + hi.Z()) / 2.0);
    }
    double u = 0.0, v = 0.0;
    ElSLib::PlaneParameters(plane.Position(), centre, u, v);
    return BRepBuilderAPI_MakeFace(plane, u - reach, u + reach, v - reach, v + reach).Face();
}

// One face to tilt on the far side of a split: the face (a piece of a chosen face, or a face the kernel tilts along with one), the side of
// the neutral plane it lies on and how to name it in a message.
struct Piece {
    TopoDS_Face face;
    int side = 0;  // +1: the side the pull direction points to; -1: the other one
    std::string label;
    std::vector<std::string> names;  // chosen faces it comes from (refs)
};

KernelStep twoSided(const ModifyInput& in, const Params& p) {
    const double angleUp = p.angle;
    const double angleDown = *p.angle2;
    const std::vector<std::string> chosenNames = namesOf(in.parts[0]);

    // The side of the neutral plane a point lies on: positive on the side the pull direction points to. The plane's own normal may point
    // either way, so it is turned to the pull direction; a plane that contains the pull direction has no such side.
    gp_Dir normal = p.neutral.Axis().Direction();
    const double along = normal.Dot(p.pull);
    if (std::abs(along) < 1e-6)
        return failed(p, chosenNames,
                      "the neutral plane contains the pull direction, so no side of it is the one the pull direction points to; a draft on both sides needs a neutral plane that the pull direction crosses.");
    if (along < 0.0) normal.Reverse();
    const auto sideOf = [&](const TopoDS_Shape& face) {
        return gp_Vec(p.neutral.Location(), model::detail::centreOf(face)).Dot(gp_Vec(normal)) >= 0.0 ? +1 : -1;
    };

    // 1. Every face the kernel tilts along with a chosen one (its smooth neighbours) is cut at the plane as well, because tilted on both
    // sides of it the two halves of such a face need their own tilt. A probe with the chosen faces tells which they are, and refuses
    // what cannot be tilted before anything is cut.
    ShapeList closure;
    {
        BRepOffsetAPI_DraftAngle probe(in.body.shape);
        for (const Named* f : in.parts[0]) {
            probe.Add(faceOf(in, *f), p.pull, angleUp * kRadPerDeg, p.neutral);
            if (auto refusal = addRefusal(probe, p, "the face " + f->name, {f->name}, angleUp)) return std::move(*refusal);
        }
        for (const TopoDS_Shape& f : probe.ModifiedFaces()) closure.Append(f);
        for (const Named* f : in.parts[0])
            if (!listHas(closure, f->shape)) closure.Append(faceOf(in, *f));
    }

    // 2. The section of each of those faces with the plane is the tool that cuts the faces and leaves the solid whole (the plane itself as
    // the tool would cut the solid in two).
    auto chain = std::make_shared<TwoSided>();
    const TopoDS_Face planeFace = bigPlaneFace(p.neutral, in.body.shape);
    ShapeList tools;
    for (const TopoDS_Shape& f : closure) {
        BRepAlgoAPI_Section section(f, planeFace, false);
        // The body must stay as it is: without this the kernel writes larger tolerances into the faces it is given.
        section.SetNonDestructive(true);
        section.ComputePCurveOn1(true);
        section.Approximation(true);
        section.Build();
        if (!section.IsDone() || section.HasErrors())
            return failed(p, chosenNames, "the faces could not be cut at the neutral plane for a draft on both sides.");
        for (TopExp_Explorer e(section.Shape(), TopAbs_EDGE); e.More(); e.Next()) tools.Append(e.Current());
    }
    const int solids = countOf(in.body.shape, TopAbs_SOLID);
    TopoDS_Shape cut = in.body.shape;
    const bool splits = !tools.IsEmpty();
    if (splits) {
        ShapeList arguments;
        arguments.Append(in.body.shape);
        chain->split.SetArguments(arguments);
        chain->split.SetTools(tools);
        chain->split.SetNonDestructive(true);
        chain->split.Build();
        if (!chain->split.IsDone() || chain->split.HasErrors())
            return failed(p, chosenNames, "the faces could not be cut at the neutral plane for a draft on both sides.");
        cut = chain->split.Shape();
        if (countOf(cut, TopAbs_SOLID) != solids)
            return failed(p, chosenNames, "cutting the faces at the neutral plane changed the number of solids of the body, so a draft on both sides is not possible here.");
    }

    // 3. Every piece is tilted on its own side: by angle with the pull direction on the side the pull points to, by angle2 against it on the
    // other. A piece with an angle of 0 is left as it is.
    std::vector<Piece> pieces;
    ShapeKeyed<bool> seen;
    const auto addPiece = [&](const TopoDS_Shape& s, const std::string& label, const std::vector<std::string>& names) {
        if (!seen.emplace(s, true).second) return;
        pieces.push_back({TopoDS::Face(s), sideOf(s), label, names});
    };
    ShapeKeyed<const Named*> chosenAt;
    for (const Named* f : in.parts[0]) chosenAt.emplace(faceOf(in, *f), f);
    for (const TopoDS_Shape& f : closure) {
        const auto chosen = chosenAt.find(f);
        const std::string label = chosen != chosenAt.end() ? "the face " + chosen->second->name : "a face joined smoothly to the chosen faces";
        const std::vector<std::string> names = chosen != chosenAt.end() ? std::vector<std::string>{chosen->second->name} : chosenNames;
        const ShapeList made = splits ? chain->split.Modified(f) : ShapeList();
        if (made.IsEmpty()) {
            addPiece(f, label, names);
        } else {
            for (const TopoDS_Shape& piece : made) addPiece(piece, label, names);
        }
    }

    chain->mk = std::make_unique<BRepOffsetAPI_DraftAngle>(cut);
    chain->second = std::make_unique<naming::ModifiedShapeHistory>(*chain->mk);
    for (const Piece& piece : pieces) {
        const double angle = piece.side > 0 ? angleUp : angleDown;
        if (angle == 0.0) continue;
        chain->mk->Add(piece.face, piece.side > 0 ? p.pull : p.pull.Reversed(), angle * kRadPerDeg, p.neutral);
        if (auto refusal = addRefusal(*chain->mk, p, piece.label, piece.names, angle)) return std::move(*refusal);
    }
    chain->mk->Build();
    if (!chain->mk->IsDone())
        return failed(p, chosenNames,
                      "the kernel could not tilt the faces by " + degText(angleUp) + " on one side of the neutral plane and " + degText(angleDown) +
                          " on the other; the tilted faces would no longer meet their neighbours (kernel status " + std::to_string(static_cast<int>(chain->mk->Status())) + ").");

    // A face that joins a piece on the other side of the plane smoothly is tilted along with it, in the direction of the piece that was
    // added first (the kernel takes the first Add of a face and leaves the second alone): that half would be tilted the wrong way without a
    // word, or at the wrong angle. Refused, with the chosen faces named.
    ShapeKeyed<int> sideAt;
    for (const Piece& piece : pieces) sideAt.emplace(piece.face, piece.side);
    for (const Piece& piece : pieces) {
        if (!listHas(chain->mk->ModifiedFaces(), piece.face)) continue;
        for (const TopoDS_Shape& joined : chain->mk->ConnectedFaces(piece.face)) {
            const auto other = sideAt.find(joined);
            if (other != sideAt.end() && other->second != piece.side)
                return failed(p, chosenNames,
                              "faces on both sides of the neutral plane join smoothly (a fillet that crosses it) and cannot be tilted in opposite directions; "
                              "choose faces that meet at an edge, or tilt on one side only.");
        }
    }

    KernelStep k;
    k.shape = chain->mk->Shape();
    if (splits) {
        chain->composed = std::make_unique<SplitThenDraft>(chain->split, *chain->second);
        k.history = chain->composed->history();
    } else {
        k.history = chain->second->history();
    }
    k.expect = expectationOf(in.body.shape, chain->mk->ModifiedFaces(), countOf(cut, TopAbs_FACE), solids, p);
    k.keep = chain;
    return k;
}

} // namespace

KernelStep draftFaces(const ModifyInput& in, const Params& p) {
    const std::vector<const Named*>& chosen = in.parts[0];
    const std::vector<std::string> names = namesOf(chosen);
    if (!std::isfinite(p.angle) || !(std::abs(p.angle) < 90.0) || (p.angle2 && (!std::isfinite(*p.angle2) || !(std::abs(*p.angle2) < 90.0))))
        return failed(p, names, "a draft angle is between -90 and 90 degrees, both excluded.");
    if (p.angle == 0.0) return failed(p, names, "an angle of 0 degrees tilts nothing.");

    std::vector<std::string> notTiltable;
    for (const Named* f : chosen)
        if (!tiltable(faceOf(in, *f))) notTiltable.push_back(f->name);
    if (!notTiltable.empty())
        return unsupported(p, notTiltable,
                           "the kernel tilts planes, cylinders and cones only; " + joined(notTiltable) + (notTiltable.size() == 1 ? " is none of them." : " are none of them."));

    try {
        return p.angle2 ? twoSided(in, p) : oneSided(in, p);
    } catch (const Standard_Failure&) {
        return failed(p, names, "the kernel failed while tilting the faces (" + model::detail::describeFailure() + ").");
    }
}

} // namespace hc::features::draft
