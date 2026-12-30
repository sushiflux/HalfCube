#include "drawing/section_cut.hpp"

#include "drawing/outline.hpp"
#include "kernel/interrupt.hpp"
#include "model/shape_tools.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Common.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <NCollection_List.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Vertex.hxx>
#include <gp_Ax3.hxx>
#include <gp_Pln.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>
#include <gp_XY.hxx>
#include <gp_XYZ.hxx>

#include <algorithm>
#include <cmath>
#include <utility>

namespace hc::drawing {

namespace {

using model::detail::AncestorMap;
using model::detail::ShapeMap;

// A body whose box ends so near to the cut lies on that side of it: the box of the kernel is that much wider than the body.
constexpr double kOn = 1e-6;
// So far the blocks reach beyond the body, where they cut nothing.
constexpr double kBeyond = 1.0;

// The legs that lie over the body, neighbours at the same distance as one.
std::vector<CutLeg> legsOver(const CutReach& reach, const Cut& cut) {
    std::vector<CutLeg> out;
    for (std::size_t i = 0; i < cut.legs.size(); ++i) {
        const CutLeg& leg = cut.legs[i];
        const bool before = i + 1 < cut.legs.size() && leg.to <= reach.low[0] + kOn;
        const bool behind = i > 0 && cut.legs[i - 1].to >= reach.high[0] - kOn;
        if (before || behind) continue;
        if (!out.empty() && out.back().at == leg.at) out.back().to = leg.to;
        else out.push_back(leg);
    }
    return out;
}

// The pockets that reach into the box of the body.
std::vector<const protocol::DrawingPocket*> pocketsOver(const CutReach& reach, const Cut& cut) {
    const double left = reach.low[0] + kOn, right = reach.high[0] - kOn, below = reach.low[1] + kOn, above = reach.high[1] - kOn;
    const std::vector<protocol::DrawingViewPoint> box{{left, below}, {right, below}, {right, above}, {left, above}};
    std::vector<const protocol::DrawingPocket*> out;
    for (const protocol::DrawingPocket& pocket : cut.pockets)
        if (pocket.at < reach.high[2] - kOn && outlinesMeet(pocket.outline, box)) out.push_back(&pocket);
    return out;
}

// The most the pockets can take away of the body: what of each of them lies in its box.
double roomOver(const CutReach& reach, const Cut& cut) {
    double sum = 0.0;
    for (const protocol::DrawingPocket* pocket : pocketsOver(reach, cut)) {
        std::vector<gp_XY> area;
        for (const protocol::DrawingViewPoint& p : pocket->outline) area.emplace_back(p.u, p.v);
        // One side of the box after the other cuts off what lies beyond it.
        for (int side = 0; side < 4; ++side) {
            const int axis = side / 2;
            const double sign = side % 2 == 0 ? 1.0 : -1.0, border = side % 2 == 0 ? reach.low[axis] : reach.high[axis];
            const auto within = [&](const gp_XY& p) { return (p.Coord(axis + 1) - border) * sign; };
            std::vector<gp_XY> left;
            for (std::size_t i = 0; i < area.size(); ++i) {
                const gp_XY &p = area[i], &q = area[(i + 1) % area.size()];
                const double a = within(p), b = within(q);
                if (a >= 0.0) left.push_back(p);
                if ((a >= 0.0) != (b >= 0.0)) left.push_back(p + (q - p) * (a / (a - b)));
            }
            area = std::move(left);
        }
        double twice = 0.0;
        for (std::size_t i = 0; i + 1 < area.size(); ++i) twice += (area[i] - area[0]).Crossed(area[i + 1] - area[0]);
        sum += 0.5 * std::abs(twice) * (reach.high[2] - std::max(pocket->at, reach.low[2]));
    }
    return sum;
}

struct Blocks {
    NCollection_List<TopoDS_Shape> shapes;
    // Their faces in the plane of the cut, and those across it, where the cut steps and at the walls of pockets.
    std::vector<TopoDS_Face> caps, steps;
};

// What is taken away: one block for each run of legs that lie in front of something of the body, or for each pocket that reaches into it.
Blocks blocksFor(const CutReach& reach, const Cut& cut) {
    const gp_XYZ a = cut.along.XYZ(), n = cut.towards.XYZ(), b = n.Crossed(a);
    const double first = reach.low[0] - kBeyond, last = reach.high[0] + kBeyond, bottom = reach.low[2] - kBeyond, top = reach.high[2] + kBeyond;
    const double from = reach.low[1] - kBeyond, across = reach.high[1] - reach.low[1] + 2.0 * kBeyond;
    const auto at = [&](double x, double z) { return gp_Pnt(a * x + b * from + n * z); };
    Blocks out;
    for (const protocol::DrawingPocket* pocket : pocketsOver(reach, cut)) {
        const double z = std::max(pocket->at, bottom);
        BRepBuilderAPI_MakePolygon polygon;
        for (const protocol::DrawingViewPoint& p : pocket->outline) polygon.Add(gp_Pnt(a * p.u + b * p.v + n * z));
        polygon.Close();
        out.shapes.Append(BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(polygon.Wire(), true).Face(), gp_Vec(n * (top - z))).Shape());
    }
    std::vector<std::pair<double, double>> outline;  // along the line, towards the eye
    const auto close = [&] {
        if (outline.empty()) return;
        BRepBuilderAPI_MakePolygon polygon;
        for (const auto& [x, z] : outline) polygon.Add(at(x, z));
        polygon.Add(at(outline.back().first, top));
        polygon.Add(at(outline.front().first, top));
        polygon.Close();
        out.shapes.Append(BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(polygon.Wire(), true).Face(), gp_Vec(b * across)).Shape());
        outline.clear();
    };
    const std::vector<CutLeg> legs = legsOver(reach, cut);
    double x = first;
    for (std::size_t i = 0; i < legs.size(); ++i) {
        const double end = i + 1 == legs.size() ? last : std::min(legs[i].to, last);
        if (legs[i].at >= reach.high[2] - kOn) {
            close();
        } else {
            const double z = std::max(legs[i].at, bottom);
            outline.emplace_back(x, z);
            outline.emplace_back(end, z);
        }
        x = end;
    }
    close();
    for (const TopoDS_Shape& block : out.shapes)
        for (TopExp_Explorer it(block, TopAbs_FACE); it.More(); it.Next()) {
            const TopoDS_Face face = TopoDS::Face(it.Current());
            const gp_Pln plane = BRepAdaptor_Surface(face, false).Plane();
            if (std::abs(plane.Axis().Direction().XYZ() * n) < 0.5) out.steps.push_back(face);
            else if (plane.Location().XYZ() * n < top - 0.5 * kBeyond) out.caps.push_back(face);
        }
    return out;
}

// Whether curves close around an area: at every corner an even number of them ends.
bool closed(const std::vector<TopoDS_Edge>& border) {
    ShapeMap corners;
    std::vector<int> ends(1, 0);
    for (const TopoDS_Edge& edge : border) {
        TopoDS_Vertex v[2];
        TopExp::Vertices(edge, v[0], v[1]);
        for (const TopoDS_Vertex& corner : v) {
            if (corner.IsNull()) return false;
            const auto i = static_cast<std::size_t>(corners.Add(corner));
            if (i >= ends.size()) ends.resize(i + 1, 0);
            ++ends[i];
        }
    }
    return !border.empty() && std::all_of(ends.begin(), ends.end(), [](int n) { return n % 2 == 0; });
}

// The kernel's operation on a body and the blocks. False when it was stopped or gave nothing that can be used; the body keeps its tolerances.
bool run(BRepAlgoAPI_BooleanOperation& operation, const TopoDS_Shape& body, const Blocks& blocks, const StopCheck& stop) {
    kernel::Interrupt interrupt(stop);
    NCollection_List<TopoDS_Shape> bodies;
    bodies.Append(body);
    operation.SetArguments(bodies);
    operation.SetTools(blocks.shapes);
    operation.SetNonDestructive(true);
    operation.SetRunParallel(false);
    operation.Build(interrupt.range());
    return !interrupt.stopped() && operation.IsDone() && !operation.HasErrors();
}

enum class Made : char { No, Cap, Step };

constexpr const char* kTooMuchGone = "More of the body is gone than the pockets have room for.";

void cutInto(const model::BodyShape& body, double volume, const TopLoc_Location& place, const CutReach& reach, const Cut& cut, const model::Frame& frame, const StopCheck& stop, CutBody& out) {
    const TopoDS_Shape whole = body.shape.Moved(place, false);
    const Blocks blocks = blocksFor(reach, cut);
    BRepAlgoAPI_Cut operation;
    if (!run(operation, whole, blocks, stop)) {
        out.failure = "The kernel could not cut it.";
        return;
    }
    const TopoDS_Shape& left = operation.Shape();
    ShapeMap faces, edges;
    TopExp::MapShapes(left, TopAbs_FACE, faces);
    TopExp::MapShapes(left, TopAbs_EDGE, edges);
    const bool solid = model::detail::solidCount(whole) > 0;
    const auto before = [&] { return volume > 0.0 ? volume : std::abs(model::detail::volumeOf(whole)); };
    // Of a cut right through that is no surprise. A pocket takes a body away as a whole only when it has room for it; the kernel also answers with nothing when an outline
    // confuses it.
    if (faces.IsEmpty()) {
        if (solid && !cut.pockets.empty())
            if (const double all = before(); !(all <= roomOver(reach, cut) + all * 1e-4 + 1e-6)) out.failure = kTooMuchGone;
        return;
    }

    // Which part of the body each part of the copy is a piece of.
    std::vector<const std::string*> faceNames(static_cast<std::size_t>(faces.Extent()) + 1), edgeNames(static_cast<std::size_t>(edges.Extent()) + 1);
    const auto pieces = [&](const TopoDS_Shape& of, const ShapeMap& in, const auto& take) {
        if (operation.IsDeleted(of)) return;
        const NCollection_List<TopoDS_Shape>& changed = operation.Modified(of);
        if (changed.IsEmpty()) {
            if (const int i = in.FindIndex(of)) take(static_cast<std::size_t>(i));
            return;
        }
        for (const TopoDS_Shape& piece : changed)
            if (const int i = in.FindIndex(piece)) take(static_cast<std::size_t>(i));
    };
    const auto carry = [&](const std::vector<model::Named>& parts, const ShapeMap& in, std::vector<const std::string*>& names) {
        for (const model::Named& part : parts)
            pieces(part.shape.Moved(place, false), in, [&](std::size_t i) {
                if (!names[i]) names[i] = &part.name;
            });
    };
    carry(body.faces, faces, faceNames);
    carry(body.edges, edges, edgeNames);
    // Also the edges of the body that have no name.
    std::vector<bool> ofBody(edgeNames.size(), false);
    ShapeMap wholeEdges;
    TopExp::MapShapes(whole, TopAbs_EDGE, wholeEdges);
    for (const TopoDS_Shape& edge : wholeEdges) pieces(edge, edges, [&](std::size_t i) { ofBody[i] = true; });
    // A face of the body that lies in the plane of the cut stays what it is: nothing was cut there.
    std::vector<Made> made(faceNames.size(), Made::No);
    const auto mark = [&](const std::vector<TopoDS_Face>& of, Made as) {
        for (const TopoDS_Face& face : of)
            pieces(face, faces, [&](std::size_t i) {
                if (!faceNames[i]) made[i] = as;
            });
    };
    mark(blocks.caps, Made::Cap);
    mark(blocks.steps, Made::Step);
    for (std::size_t i = 1; i < faceNames.size(); ++i) {
        if (faceNames[i]) out.shape.faces.push_back({*faceNames[i], faces(static_cast<int>(i))});
        else if (made[i] == Made::No) {
            out.failure = "A face of the copy comes from neither the body nor the cut.";
            return;
        }
    }

    AncestorMap around;
    TopExp::MapShapesAndAncestors(left, TopAbs_EDGE, TopAbs_FACE, around);
    enum class Use : char { Body, Cut, Break, Quiet };
    std::vector<Use> uses;
    std::vector<int> row(edgeNames.size(), -1);  // where an edge is in out.shape.edges
    for (int i = 1; i <= edges.Extent(); ++i) {
        const std::string* face = nullptr;
        bool cap = false, step = false, between = false;  // between two faces of the body
        if (const NCollection_List<TopoDS_Shape>* both = around.Seek(edges(i)))
            for (const TopoDS_Shape& f : *both) {
                const auto k = static_cast<std::size_t>(faces.FindIndex(f));
                cap |= made[k] == Made::Cap;
                step |= made[k] == Made::Step;
                between |= face && faceNames[k] && face != faceNames[k];
                if (faceNames[k]) face = faceNames[k];
            }
        const std::string* name = edgeNames[static_cast<std::size_t>(i)];
        Use use = Use::Body;
        if (cap && face) use = Use::Cut;
        else if (step && face && !cut.pockets.empty()) use = Use::Break;
        else if (cap || step) use = Use::Quiet;
        // Where a block only touches a face, the kernel can divide it there. That line is on neither the body nor the cut.
        else if (!ofBody[static_cast<std::size_t>(i)] && !between) use = Use::Quiet;
        row[static_cast<std::size_t>(i)] = static_cast<int>(out.shape.edges.size());
        out.shape.edges.push_back({use == Use::Cut || use == Use::Break ? *face : use == Use::Body && name ? *name : std::string(), edges(i)});
        uses.push_back(use);
    }
    // From here on the list keeps its addresses.
    for (std::size_t i = 0; i < uses.size(); ++i) {
        if (uses[i] == Use::Cut) out.cutEdges.insert(&out.shape.edges[i].name);
        if (uses[i] == Use::Break) out.breakEdges.insert(&out.shape.edges[i].name);
        if (uses[i] == Use::Quiet) out.quietEdges.insert(&out.shape.edges[i].name);
    }

    // Does it hold? A body that was no valid one before cannot be held against the cut.
    if (!BRepCheck_Analyzer(left).IsValid() && BRepCheck_Analyzer(whole).IsValid()) {
        out.failure = "The copy is no valid body.";
        return;
    }
    if (stop()) return;
    if (solid) {
        const double all = before(), after = model::detail::volumeOf(left);
        // Volumes of freeform bodies are measured with a small error; what this finds is a copy turned inside out or filled where the body is hollow.
        if (!(after >= -1e-6 && after <= all * (1.0 + 1e-4) + 1e-6)) {
            out.failure = "The copy is larger than the body.";
            return;
        }
        if (!cut.pockets.empty() && !(all - after <= roomOver(reach, cut) + all * 1e-4 + 1e-6)) {
            out.failure = kTooMuchGone;
            return;
        }
    }

    for (std::size_t i = 1; i < made.size(); ++i) {
        if (made[i] != Made::Cap) continue;
        if (stop()) return;
        // An edge that runs through the inside of the face, or along it on both sides, is no border.
        ShapeMap own;
        std::vector<int> times(1, 0);
        for (TopExp_Explorer it(faces(static_cast<int>(i)), TopAbs_EDGE); it.More(); it.Next()) {
            const TopoDS_Shape& edge = it.Current();
            if ((edge.Orientation() != TopAbs_FORWARD && edge.Orientation() != TopAbs_REVERSED) || BRep_Tool::Degenerated(TopoDS::Edge(edge))) continue;
            const auto k = static_cast<std::size_t>(own.Add(edge));
            if (k >= times.size()) times.resize(k + 1, 0);
            ++times[k];
        }
        std::vector<TopoDS_Edge> border;
        std::vector<CutBody::Border> curves;
        for (int k = 1; k <= own.Extent(); ++k) {
            if (times[static_cast<std::size_t>(k)] != 1) continue;
            border.push_back(TopoDS::Edge(own(k)));
            std::optional<features::PlaneCurve> curve = features::projectEdge(border.back(), frame);
            if (!curve || curve->kind == features::PlaneCurve::Kind::Point) {
                out.failure = "An edge of a cut face has no curve in the picture.";
                return;
            }
            const std::string& name = out.shape.edges[static_cast<std::size_t>(row[static_cast<std::size_t>(edges.FindIndex(own(k)))])].name;
            curves.push_back({std::move(*curve), name.empty() ? nullptr : &name});
        }
        if (!closed(border)) {
            out.failure = "The border of a cut face is open.";
            return;
        }
        out.areas.push_back(std::move(curves));
    }
    out.shape.shape = left;
    out.names = std::make_unique<BodyNames>(out.shape);
}

} // namespace

CutReach reachOf(const TopoDS_Shape& placed, const Cut& cut) {
    gp_Trsf into;
    into.SetTransformation(gp_Ax3(gp_Pnt(0.0, 0.0, 0.0), cut.towards, cut.along));
    Bnd_Box box;
    BRepBndLib::Add(placed.Moved(TopLoc_Location(into), false), box, false);
    CutReach out;
    if (box.IsVoid()) return out;
    const gp_Pnt low = box.CornerMin(), high = box.CornerMax();
    for (int i = 0; i < 3; ++i) {
        out.low[i] = low.Coord(i + 1);
        out.high[i] = high.Coord(i + 1);
    }
    return out;
}

CutSide sideOf(const CutReach& reach, const Cut& cut) {
    if (!cut.pockets.empty()) return pocketsOver(reach, cut).empty() ? CutSide::Behind : CutSide::Across;
    bool behind = true, front = true;
    for (const CutLeg& leg : legsOver(reach, cut)) {
        if (leg.at < reach.high[2] - kOn) behind = false;
        if (leg.at > reach.low[2] + kOn) front = false;
    }
    return behind ? CutSide::Behind : front ? CutSide::Front : CutSide::Across;
}

CutBody cutBody(const model::BodyShape& body, double volume, const TopLoc_Location& place, const CutReach& reach, const Cut& cut, const model::Frame& frame, const StopCheck& stop) {
    CutBody out;
    try {
        cutInto(body, volume, place, reach, cut, frame, stop, out);
    } catch (const Standard_Failure&) {
        out.failure = model::detail::describeFailure();
    } catch (const std::exception&) {
        out.failure = model::detail::describeFailure();
    }
    if (!out.failure.empty()) {
        // Nothing of a copy that does not hold is shown.
        CutBody none;
        none.failure = std::move(out.failure);
        return none;
    }
    return out;
}

std::optional<TopoDS_Shape> partInFront(const TopoDS_Shape& placed, const CutReach& reach, const Cut& cut, const StopCheck& stop) {
    try {
        BRepAlgoAPI_Common operation;
        if (!run(operation, placed, blocksFor(reach, cut), stop)) return std::nullopt;
        return operation.Shape();
    } catch (const Standard_Failure&) {
        return std::nullopt;
    } catch (const std::exception&) {
        return std::nullopt;
    }
}

} // namespace hc::drawing
