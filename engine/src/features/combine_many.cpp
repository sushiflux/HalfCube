#include "features/combine_many.hpp"

#include "model/shape_tools.hpp"
#include "naming/carry.hpp"
#include "naming/resolve.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepBndLib.hxx>
#include <BRepClass3d_SolidClassifier.hxx>
#include <BRepTools.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <GeomAbs_CurveType.hxx>
#include <Geom_Surface.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopAbs_ShapeEnum.hxx>
#include <TopAbs_State.hxx>
#include <TopLoc_Location.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Iterator.hxx>
#include <TopoDS_Shell.hxx>
#include <TopoDS_Solid.hxx>
#include <TopoDS_TShape.hxx>
#include <TopoDS_Vertex.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Pnt.hxx>

#include <algorithm>
#include <cmath>
#include <limits>
#include <map>
#include <numeric>
#include <string>
#include <tuple>
#include <unordered_map>
#include <unordered_set>
#include <utility>

namespace hc::features {

namespace {

// Tools whose boxes come nearer to each other than this (mm) are not taken together: far above every tolerance of the kernel.
constexpr double kClear = 1e-3;
// combine() calls a cut without effect when the body and the tool share no more than 1e-6 of the tool, and a join when the tool adds no more
// than that. This near to the limit (a factor of ten to both sides) the decision is left to it.
constexpr double kCertainlyNothing = 1e-7;
constexpr double kCertainlySomething = 1e-5;
constexpr std::size_t kNone = std::numeric_limits<std::size_t>::max();

// The fewest tools worth a boolean of their own together, and the fewest tools in all for which it is looked at.
constexpr std::size_t kFewestTogether = 3;

// For every round the numbers of its tools, rising. Tools that are not clear of each other, also by way of others, are a cluster; a round
// takes the next tool of each cluster, so the order inside a cluster stays, and the tools of one round are clear of each other.
std::vector<std::vector<std::size_t>> roundsOf(std::span<const Bnd_Box> boxes) {
    std::vector<std::size_t> cluster(boxes.size());
    std::iota(cluster.begin(), cluster.end(), std::size_t{0});
    const auto root = [&cluster](std::size_t i) {
        while (cluster[i] != i) i = cluster[i] = cluster[cluster[i]];
        return i;
    };
    for (std::size_t i = 0; i < boxes.size(); ++i) {
        Bnd_Box wide = boxes[i];
        wide.Enlarge(kClear);
        for (std::size_t j = i + 1; j < boxes.size(); ++j)
            if (!wide.IsOut(boxes[j])) cluster[root(j)] = root(i);
    }
    std::vector<std::vector<std::size_t>> rounds;
    std::map<std::size_t, std::size_t> taken;  // cluster -> how many of its tools have a round
    for (std::size_t i = 0; i < boxes.size(); ++i) {
        const std::size_t round = taken[root(i)]++;
        if (round == rounds.size()) rounds.emplace_back();
        rounds[round].push_back(i);
    }
    return rounds;
}

model::BodyShape togetherOf(std::span<const model::BodyShape> tools, const std::vector<std::size_t>& chosen) {
    if (chosen.size() == 1) return tools[chosen.front()];
    model::BodyShape out;
    BRep_Builder builder;
    TopoDS_Compound all;
    builder.MakeCompound(all);
    for (const std::size_t i : chosen) {
        const model::BodyShape& tool = tools[i];
        builder.Add(all, tool.shape);
        out.faces.insert(out.faces.end(), tool.faces.begin(), tool.faces.end());
        out.edges.insert(out.edges.end(), tool.edges.begin(), tool.edges.end());
        out.vertices.insert(out.vertices.end(), tool.vertices.begin(), tool.vertices.end());
        out.history.entries.insert(out.history.entries.end(), tool.history.entries.begin(), tool.history.entries.end());
        out.history.step = tool.history.step;
    }
    out.shape = all;
    return out;
}

// Whose the parts of a name are, pieces of it counted with it (naming::baseName): the number of one tool, or kNone for the body and for names
// more than one of them carries.
using Owners = std::map<std::string, std::size_t>;

Owners ownersOf(const model::BodyShape& target, std::span<const model::BodyShape> tools) {
    Owners out;
    const auto add = [&out](const model::BodyShape& body, std::size_t owner) {
        for (const auto* list : {&body.faces, &body.edges, &body.vertices})
            for (const model::Named& n : *list) {
                const auto [at, fresh] = out.emplace(naming::baseName(n.name), owner);
                if (!fresh && at->second != owner) at->second = kNone;
            }
    };
    add(target, kNone);
    for (std::size_t i = 0; i < tools.size(); ++i) add(tools[i], i);
    return out;
}

// How often the names depend on the order of the tools: 0 when every part kept its name, is gone, or is new, or is a part of one tool that came
// out in pieces of its own (those are numbered by where they lie, whatever the other tools do). Every piece more of a divided part of the body
// counts, and every part that became one with another. `before`: the entries the tools brought.
std::size_t orderedNames(const model::OpHistory& history, std::size_t before, const Owners& owners) {
    const auto ownerOf = [&owners](const std::string& name) {
        const auto at = owners.find(naming::baseName(name));
        return at == owners.end() ? kNone : at->second;
    };
    std::size_t out = 0;
    for (std::size_t i = before; i < history.entries.size(); ++i) {
        const model::OpHistory::Entry& e = history.entries[i];
        if (e.relation != "modified") continue;
        const std::size_t owner = ownerOf(e.input);
        if (owner == kNone || std::any_of(e.outputs.begin(), e.outputs.end(), [&](const std::string& name) { return ownerOf(name) != owner; }))
            out += std::max<std::size_t>(1, e.outputs.size() - 1);
    }
    return out;
}

// How much of each chosen tool lies in the body (mm^3), from the solids they share. Nothing when one of those belongs to no tool.
std::optional<std::vector<double>> sharedVolumes(const TopoDS_Shape& common, std::span<const Bnd_Box> boxes, const std::vector<std::size_t>& chosen) {
    std::vector<double> out(chosen.size(), 0.0);
    if (common.IsNull()) return out;
    for (TopExp_Explorer solid(common, TopAbs_SOLID); solid.More(); solid.Next()) {
        const TopExp_Explorer vertex(solid.Current(), TopAbs_VERTEX);
        if (!vertex.More()) return std::nullopt;
        Bnd_Box place;
        place.Add(BRep_Tool::Pnt(TopoDS::Vertex(vertex.Current())));
        place.Enlarge(0.25 * kClear);
        const auto owner = std::find_if(chosen.begin(), chosen.end(), [&](std::size_t i) { return !boxes[i].IsOut(place); });
        if (owner == chosen.end()) return std::nullopt;
        out[static_cast<std::size_t>(owner - chosen.begin())] += model::detail::volumeOf(solid.Current());
    }
    return out;
}

// What was made of some tools together, or nothing and, when it is known, the first tool that stood in the way.
struct Together {
    std::optional<CombineOutcome> made;
    std::size_t culprit = kNone;
    std::size_t ordered = 0;  // orderedNames of the result that was not taken
    bool allMissed = false;   // certainly no tool reaches into the body
    int combines = 0;
};

// All tools on the body at once, the same body with the same names as with one after the other. Nothing when that is not certain, and for
// everything that fails.
Together combineTogether(const model::BodyShape& target, std::span<const model::BodyShape> tools, std::span<const Bnd_Box> boxes, CombineOp op, Misses misses,
                         const CombineParams& p, const std::function<void(model::BodyShape&)>& inOrder) {
    Together out;
    std::vector<std::vector<std::size_t>> rounds = roundsOf(boxes);
    // Rounds of hardly more than one tool save nothing.
    if (2 * rounds.size() > tools.size()) return out;
    const Owners owners = ownersOf(target, tools);
    const std::size_t byOrder = naming::decidedByOrder();
    std::optional<CombineOutcome> last;
    for (std::vector<std::size_t>& chosen : rounds) {
        while (!chosen.empty()) {
            const model::BodyShape together = togetherOf(tools, chosen);
            CombineOutcome made = combine(last ? *last->body : target, together, op, p);
            ++out.combines;
            if (made.problem || !made.body) return out;
            const std::optional<std::vector<double>> shared = sharedVolumes(made.common, boxes, chosen);
            if (!shared) return out;
            std::vector<std::size_t> reaching;
            for (std::size_t k = 0; k < chosen.size(); ++k) {
                throwIfCancelled(p.cancelled, p.label);
                const double volume = model::detail::volumeOf(tools[chosen[k]].shape);
                const double effect = (op == CombineOp::Cut ? (*shared)[k] : volume - (*shared)[k]) / volume;
                if (effect >= kCertainlySomething) {
                    reaching.push_back(chosen[k]);
                } else if (op == CombineOp::Join || misses == Misses::Stop || !(effect <= kCertainlyNothing)) {
                    out.culprit = chosen[k];
                    return out;
                }
            }
            if (reaching.size() == chosen.size()) {
                out.ordered = orderedNames(made.body->history, together.history.entries.size(), owners);
                if (out.ordered == 0 && naming::decidedByOrder() != byOrder) out.ordered = 1;
                if (out.ordered > 0) return out;
                inOrder(*made.body);
                last = std::move(made);
                break;
            }
            // A tool that only touches the body can still leave marks on it: once more without those that miss.
            chosen = std::move(reaching);
        }
    }
    out.allMissed = !last;
    out.made = std::move(last);
    return out;
}

// A solid asked for points, its box first.
class Inside {
public:
    Inside(const TopoDS_Shape& shape, const Bnd_Box& box) : shape_(shape), box_(box) {}
    const Bnd_Box& box() const { return box_; }
    TopAbs_State of(const gp_Pnt& at) {
        if (box_.IsOut(at)) return TopAbs_OUT;
        if (!solid_) solid_.emplace(shape_);
        solid_->Perform(at, Precision::Confusion());
        return solid_->State();
    }

private:
    const TopoDS_Shape& shape_;
    const Bnd_Box& box_;
    std::optional<BRepClass3d_SolidClassifier> solid_;
};

// The edges of a body, to see without a boolean that a tool cuts one of them in two. Such a tool is taken alone. A tool that divides a part
// and is not found here costs a boolean in vain, no more; one that is found wrongly a boolean of its own.
class Edges {
public:
    explicit Edges(const model::BodyShape& body) {
        for (const model::Named& n : body.edges) {
            const TopoDS_Edge edge = TopoDS::Edge(n.shape);
            if (BRep_Tool::Degenerated(edge)) continue;
            Line line{BRepAdaptor_Curve(edge), TopExp::FirstVertex(edge).IsSame(TopExp::LastVertex(edge)), {}, {}};
            BRepBndLib::Add(edge, line.box, false);
            const double first = line.curve.FirstParameter(), last = line.curve.LastParameter();
            if (!std::isfinite(last - first) || std::abs(first) > 1e100 || std::abs(last) > 1e100) continue;
            const int parts = line.curve.GetType() == GeomAbs_Line ? 1 : kParts;
            for (int i = 0; i <= parts; ++i) {
                const double t = first + (last - first) * i / parts;
                line.nodes.emplace_back(t, line.curve.Value(t));
            }
            lines_.push_back(std::move(line));
        }
    }

    // An edge has both ends outside the tool and a point within or on it (a tool flush with the body), so two pieces are left; or a closed edge
    // (the rim of a hole) lies partly outside the tool and partly not.
    bool dividedBy(Inside& tool) const {
        return std::any_of(lines_.begin(), lines_.end(), [&](const Line& line) { return !line.closed && divided(line, tool); }) || crossedBy(tool);
    }
    // The same for the closed edges alone.
    bool crossedBy(Inside& tool) const {
        return std::any_of(lines_.begin(), lines_.end(), [&](const Line& line) { return line.closed && divided(line, tool); });
    }

private:
    static constexpr int kParts = 32;   // a curved edge is looked at as this many straight parts
    static constexpr int kSamples = 5;  // points looked at on the piece of a part that lies in the box of a tool

    struct Line {
        BRepAdaptor_Curve curve;
        bool closed;
        Bnd_Box box;
        std::vector<std::pair<double, gp_Pnt>> nodes;
    };

    static bool divided(const Line& line, Inside& tool) {
        if (tool.box().IsOut(line.box)) return false;
        const auto outside = [&](const std::pair<double, gp_Pnt>& node) { return tool.of(node.second) == TopAbs_OUT; };
        if (line.closed ? std::none_of(line.nodes.begin(), line.nodes.end(), outside) : !outside(line.nodes.front()) || !outside(line.nodes.back())) return false;
        for (std::size_t i = 0; i + 1 < line.nodes.size(); ++i) {
            const auto& [t0, a] = line.nodes[i];
            const auto& [t1, b] = line.nodes[i + 1];
            const auto part = within(a, b, tool.box());
            if (!part) continue;
            for (int k = 0; k < kSamples; ++k) {
                const double at = part->first + (part->second - part->first) * (k + 0.5) / kSamples;
                if (tool.of(line.curve.Value(t0 + (t1 - t0) * at)) != TopAbs_OUT) return true;
            }
        }
        return false;
    }

    // Which part of the way from a to b (0 to 1) lies in the box.
    static std::optional<std::pair<double, double>> within(const gp_Pnt& a, const gp_Pnt& b, const Bnd_Box& box) {
        const gp_Pnt lo = box.CornerMin(), hi = box.CornerMax();
        double from = 0.0, to = 1.0;
        for (int k = 1; k <= 3; ++k) {
            const double start = a.Coord(k), way = b.Coord(k) - start;
            if (std::abs(way) < 1e-12) {
                if (start < lo.Coord(k) || start > hi.Coord(k)) return std::nullopt;
                continue;
            }
            const double x = (lo.Coord(k) - start) / way, y = (hi.Coord(k) - start) / way;
            from = std::max(from, std::min(x, y));
            to = std::min(to, std::max(x, y));
        }
        if (from > to) return std::nullopt;
        return std::pair{from, to};
    }

    std::vector<Line> lines_;
};

// Which tools are better taken alone: those that divide an edge of the body, those that cross a round tool before them and, when a
// miss ends the whole, those beside the body. Only a guess about the time: whatever is made together is checked by what came out.
std::vector<char> betterAlone(const model::BodyShape& target, std::span<const model::BodyShape> tools, std::span<const Bnd_Box> boxes, Misses misses, const CombineParams& p) {
    std::vector<char> out(tools.size(), 1);
    Bnd_Box all;
    BRepBndLib::Add(target.shape, all, false);
    const Edges edges(target);
    std::vector<std::optional<Edges>> ofTool(tools.size());
    for (std::size_t i = 0; i < tools.size(); ++i) {
        throwIfCancelled(p.cancelled, p.label);
        if (boxes[i].IsVoid() || boxes[i].IsOpen() || (misses == Misses::Stop && all.IsOut(boxes[i]))) continue;
        Inside tool(tools[i].shape, boxes[i]);
        if (edges.dividedBy(tool)) continue;
        const bool crosses = [&] {
            for (std::size_t j = 0; j < i; ++j) {
                if (boxes[j].IsVoid() || boxes[i].IsOut(boxes[j])) continue;
                for (const std::size_t k : {i, j})
                    if (!ofTool[k]) ofTool[k].emplace(tools[k]);
                Inside before(tools[j].shape, boxes[j]);
                if (ofTool[j]->crossedBy(tool) || ofTool[i]->crossedBy(before)) return true;
            }
            return false;
        }();
        out[i] = crosses ? 1 : 0;
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ the order of the parts

// The kernel builds every face a boolean changes anew, and where it puts the wires of the face, the edges in a wire and the faces in a shell
// follows the order of its input. A face that k tools change is built k times one tool after the other and once together, so both ways give
// the same faces, edges and names, but in other orders (the outer wire of a cylinder starts at another edge, the edges round a pocket come in
// another sequence, the faces of the shell in another order). Later kernel operations are not indifferent to that: a fillet at a vertex on
// the seam of a cylinder failed cleanly with one start of the wire and crashed with the next. So the result of a run is put into an order
// that only depends on what came in and on the names, which both ways give alike: the same body is then the same shape whichever way it
// was made. What the run did not change keeps the order it came with; what it changed follows the face it came from.

using TShapeKey = const TopoDS_TShape*;

// The part itself, without the place and direction it is used with.
TopoDS_Shape bare(const TopoDS_Shape& s) { return s.Located(TopLoc_Location()).Oriented(TopAbs_FORWARD); }

// What one part holds (relative to it), in the order stored.
std::vector<TopoDS_Shape> childrenOf(const TopoDS_Shape& s) {
    std::vector<TopoDS_Shape> out;
    for (TopoDS_Iterator it(s, false, false); it.More(); it.Next()) out.push_back(it.Value());
    return out;
}

class Order {
public:
    Order(const model::BodyShape& body, const model::BodyShape& target, std::span<const model::BodyShape> tools) {
        for (const model::Named& n : body.faces) faceNames_.emplace(n.shape.TShape().get(), n.name);
        for (const model::Named& n : body.edges) edgeNames_.emplace(n.shape.TShape().get(), n.name);
        // Where each face that came in stands: the target's faces in the order of its shells, then those of each tool in turn.
        std::size_t place = 0;
        const auto cameIn = [&](const model::BodyShape& b) {
            std::unordered_map<TShapeKey, std::string> names;
            for (const model::Named& n : b.faces) names.emplace(n.shape.TShape().get(), n.name);
            for (const model::Named& n : b.edges) originEdgeNames_.emplace(n.shape.TShape().get(), n.name);
            for (TopExp_Explorer f(b.shape, TopAbs_FACE); f.More(); f.Next()) {
                given_.insert(f.Current().TShape().get());
                const auto name = names.find(f.Current().TShape().get());
                if (name != names.end() && origins_.emplace(name->second, Origin{place, bare(f.Current())}).second) ++place;
            }
        };
        cameIn(target);
        for (const model::BodyShape& t : tools) cameIn(t);
    }

    // The body in this order; the names of the faces built anew are moved onto them.
    void apply(model::BodyShape& body) {
        // Every face needs its name for the order; a body with a face without one stays as it is.
        for (TopExp_Explorer f(body.shape, TopAbs_FACE); f.More(); f.Next())
            if (faceKey(f.Current()).empty()) return;
        const TopoDS_Shape placed = rebuilt(body.shape);
        if (!changed_) return;
        body.shape = placed;
        for (model::Named& n : body.faces)
            if (const auto it = faces_.find(n.shape.TShape().get()); it != faces_.end()) n.shape = it->second.Located(n.shape.Location()).Oriented(n.shape.Orientation());
    }

private:
    struct Origin {
        std::size_t place;
        TopoDS_Shape face;  // bare
    };
    static constexpr std::size_t kLast = std::numeric_limits<std::size_t>::max();

    std::string faceKey(const TopoDS_Shape& face) const {
        const auto it = faceNames_.find(face.TShape().get());
        return it == faceNames_.end() ? std::string() : it->second;
    }
    std::string edgeName(const TopoDS_Shape& edge) const {
        const auto it = edgeNames_.find(edge.TShape().get());
        return it == edgeNames_.end() ? std::string() : it->second;
    }
    // An edge as used in a wire: its name and its direction there (a seam is in the wire twice, once each way).
    std::string edgeKey(const TopoDS_Shape& edge) const {
        const std::string name = edgeName(edge);
        return name.empty() ? name : name + (edge.Orientation() == TopAbs_REVERSED ? "\x01-" : "\x01+");
    }
    // The face that came in a face of the result comes from: the one of its name, else the nearest one it is a piece of (f2:end#1#2 of
    // f2:end#1 before f2:end).
    const Origin* originOf(std::string name) const {
        for (;;) {
            if (const auto it = origins_.find(name); it != origins_.end()) return &it->second;
            const std::size_t cut = name.rfind('#');
            if (cut == std::string::npos || cut == 0 || !naming::isPieceOf(name, name.substr(0, cut))) return nullptr;
            name.resize(cut);
        }
    }
    // Where a shell, solid or face goes among its neighbours: by the place of the face it comes from (of its first face), then by name.
    std::pair<std::size_t, std::string> keyOf(const TopoDS_Shape& s) const {
        std::pair<std::size_t, std::string> best{kLast, std::string()};
        bool first = true;
        for (TopExp_Explorer f(s, TopAbs_FACE); f.More(); f.Next()) {
            const std::string name = faceKey(f.Current());
            const Origin* o = originOf(name);
            const std::pair<std::size_t, std::string> k{o ? o->place : kLast, name};
            if (first || k < best) best = k;
            first = false;
        }
        return best;
    }

    // The edges of a wire in order. A wire whose edges are those of a wire of the face it comes from keeps that wire's order. Any other runs
    // round from the first edge of that face that is still in it (itself or the first piece of it), else from the smallest name, each edge
    // followed by the one that starts where it ends (the smallest name where several do). Nothing when an edge has no name. `rank`: the
    // number of the wire of that face it shares an edge with (the first one), else none.
    std::optional<std::vector<TopoDS_Shape>> edgesInOrder(const TopoDS_Shape& wire, const Origin* origin, std::size_t& rank) const {
        const std::vector<TopoDS_Shape> edges = childrenOf(wire);
        std::vector<std::string> keys;
        for (const TopoDS_Shape& e : edges) {
            if (e.ShapeType() != TopAbs_EDGE) return std::nullopt;
            keys.push_back(edgeKey(e));
            if (keys.back().empty()) return std::nullopt;
        }
        std::vector<char> used(edges.size(), 0);
        const auto smallest = [&](const auto& accept) {
            std::size_t best = kNone;
            for (std::size_t i = 0; i < edges.size(); ++i)
                if (!used[i] && accept(i) && (best == kNone || keys[i] < keys[best])) best = i;
            return best;
        };
        rank = kLast;
        std::size_t at = kNone;
        if (origin) {
            const std::vector<TopoDS_Shape> wires = childrenOf(origin->face);
            for (std::size_t w = 0; w < wires.size() && at == kNone; ++w) {
                const std::vector<TopoDS_Shape> before = childrenOf(bare(wires[w]));
                // The same edges as there: their order as there.
                if (before.size() == edges.size() && std::all_of(before.begin(), before.end(), [&](const TopoDS_Shape& b) {
                        return std::any_of(edges.begin(), edges.end(), [&](const TopoDS_Shape& e) { return e.IsEqual(b); });
                    })) {
                    rank = w;
                    return before;
                }
                for (const TopoDS_Shape& b : before) {
                    const auto known = originEdgeNames_.find(b.TShape().get());
                    const std::string name = known == originEdgeNames_.end() ? std::string() : known->second;
                    at = smallest([&](std::size_t i) { return edges[i].IsSame(b) || (!name.empty() && naming::isPieceOf(edgeName(edges[i]), name)); });
                    if (at != kNone) {
                        rank = w;
                        break;
                    }
                }
            }
        }
        if (at == kNone) at = smallest([](std::size_t) { return true; });
        std::vector<TopoDS_Shape> out;
        while (at != kNone) {
            used[at] = 1;
            out.push_back(edges[at]);
            const TopoDS_Vertex end = TopExp::LastVertex(TopoDS::Edge(edges[at]), true);
            std::size_t next = end.IsNull() ? kNone : smallest([&](std::size_t i) { return TopExp::FirstVertex(TopoDS::Edge(edges[i]), true).IsSame(end); });
            if (next == kNone) next = smallest([](std::size_t) { return true; });
            at = next;
        }
        return out;
    }

    // A face the run built, with its wires in order (the outer one first, then those that go back to a wire of the face it comes from in
    // that face's order, then the new ones by their first edge), as a part without place and direction. The face as it is when it came in
    // unchanged, when its parts have no names or when it is in order already.
    TopoDS_Shape orderedFace(const TopoDS_Shape& usedFace) {
        const TopoDS_Shape face = bare(usedFace);
        if (given_.count(face.TShape().get())) return face;
        if (const auto it = faces_.find(face.TShape().get()); it != faces_.end()) return it->second;
        const Origin* origin = originOf(faceKey(face));
        const std::vector<TopoDS_Shape> wires = childrenOf(face);
        TopoDS_Shape outer;
        if (wires.size() > 1) outer = BRepTools::OuterWire(TopoDS::Face(face));
        struct Placed {
            TopoDS_Shape wire;
            std::vector<TopoDS_Shape> edges;
            int outer;
            std::size_t rank;
            std::string key;
        };
        std::vector<Placed> placed;
        bool differs = false;
        for (const TopoDS_Shape& w : wires) {
            if (w.ShapeType() != TopAbs_WIRE) return face;
            std::size_t rank = kLast;
            std::optional<std::vector<TopoDS_Shape>> edges = edgesInOrder(bare(w), origin, rank);
            if (!edges) return face;
            const std::vector<TopoDS_Shape> before = childrenOf(bare(w));
            for (std::size_t i = 0; i < before.size() && !differs; ++i) differs = !before[i].IsEqual((*edges)[i]);
            std::string key = edges->empty() ? std::string() : edgeKey(edges->front());
            placed.push_back({w, std::move(*edges), !outer.IsNull() && w.IsSame(outer) ? 0 : 1, rank, std::move(key)});
        }
        std::vector<std::size_t> order(placed.size());
        std::iota(order.begin(), order.end(), std::size_t{0});
        std::stable_sort(order.begin(), order.end(), [&](std::size_t a, std::size_t b) {
            return std::tie(placed[a].outer, placed[a].rank, placed[a].key) < std::tie(placed[b].outer, placed[b].rank, placed[b].key);
        });
        for (std::size_t i = 0; i < order.size() && !differs; ++i) differs = order[i] != i;
        if (!differs) return face;

        BRep_Builder builder;
        TopLoc_Location location;
        const occ::handle<Geom_Surface>& surface = BRep_Tool::Surface(TopoDS::Face(face), location);
        TopoDS_Face out;
        builder.MakeFace(out, surface, location, BRep_Tool::Tolerance(TopoDS::Face(face)));
        builder.NaturalRestriction(out, BRep_Tool::NaturalRestriction(TopoDS::Face(face)));
        for (const std::size_t i : order) {
            const Placed& p = placed[i];
            TopoDS_Wire wire;
            builder.MakeWire(wire);
            for (const TopoDS_Shape& e : p.edges) builder.Add(wire, e);
            wire.Closed(p.wire.Closed());
            builder.Add(out, wire.Located(p.wire.Location()).Oriented(p.wire.Orientation()));
        }
        faces_.emplace(face.TShape().get(), out);
        changed_ = true;
        return out;
    }

    // A compound, solid or shell with its parts in order, as it is used: the faces of a shell, and the shells and solids by their first face,
    // after the place of the face they come from, then by name.
    TopoDS_Shape rebuilt(const TopoDS_Shape& used) {
        const TopAbs_ShapeEnum kind = used.ShapeType();
        if (kind != TopAbs_COMPOUND && kind != TopAbs_SOLID && kind != TopAbs_SHELL) return used;
        const TopoDS_Shape self = bare(used);
        std::vector<std::pair<std::pair<std::size_t, std::string>, TopoDS_Shape>> parts;
        bool differs = false;
        for (const TopoDS_Shape& child : childrenOf(self)) {
            const TopoDS_Shape now = child.ShapeType() == TopAbs_FACE ? orderedFace(child).Located(child.Location()).Oriented(child.Orientation()) : rebuilt(child);
            differs = differs || !now.IsEqual(child);
            parts.emplace_back(keyOf(child), now);
        }
        std::vector<std::pair<std::pair<std::size_t, std::string>, TopoDS_Shape>> sorted = parts;
        std::stable_sort(sorted.begin(), sorted.end(), [](const auto& a, const auto& b) { return a.first < b.first; });
        for (std::size_t i = 0; i < parts.size() && !differs; ++i) differs = !parts[i].second.IsEqual(sorted[i].second);
        if (!differs) return used;

        BRep_Builder builder;
        TopoDS_Shape out;
        switch (kind) {
        case TopAbs_COMPOUND: {
            TopoDS_Compound c;
            builder.MakeCompound(c);
            out = c;
            break;
        }
        case TopAbs_SOLID: {
            TopoDS_Solid s;
            builder.MakeSolid(s);
            out = s;
            break;
        }
        default: {
            TopoDS_Shell s;
            builder.MakeShell(s);
            out = s;
            break;
        }
        }
        for (const auto& part : sorted) builder.Add(out, part.second);
        out.Closed(self.Closed());
        out.Free(false);  // as the kernel hands out its results: no part to add more to
        changed_ = true;
        return out.Located(used.Location()).Oriented(used.Orientation());
    }

    std::unordered_map<TShapeKey, std::string> faceNames_, edgeNames_;
    std::unordered_map<TShapeKey, std::string> originEdgeNames_;  // the edges that came in
    std::unordered_set<TShapeKey> given_;              // the faces that came in
    std::unordered_map<std::string, Origin> origins_;  // the faces that came in, by name
    std::unordered_map<TShapeKey, TopoDS_Shape> faces_;  // the faces built in order, by the face they replace
    bool changed_ = false;
};

} // namespace

void putInOrder(model::BodyShape& body, const model::BodyShape& target, std::span<const model::BodyShape> tools) {
    if (body.shape.IsNull()) return;
    Order(body, target, tools).apply(body);
}

InTurn combineInTurn(const model::BodyShape& target, std::span<const model::BodyShape> tools, CombineOp op, Misses misses,
                     const std::function<CombineParams(std::size_t)>& paramsOf, bool oneByOne) {
    InTurn out;
    if (op == CombineOp::Intersect) throw EngineError(protocol::err::kInternal, "combineInTurn joins and cuts; an intersection of several tools is made elsewhere.");
    std::vector<Bnd_Box> boxes(tools.size());
    std::vector<char> alone(tools.size(), 1);
    const std::size_t byOrderAtStart = naming::decidedByOrder();
    if (!oneByOne && tools.size() >= kFewestTogether) {
        const CombineParams p = paramsOf(0);
        try {
            for (std::size_t i = 0; i < tools.size(); ++i) BRepBndLib::Add(tools[i].shape, boxes[i], false);
            alone = betterAlone(target, tools, boxes, misses, p);
        } catch (const Standard_Failure&) {
            // Nothing known about them: each is taken alone.
        }
    }

    std::optional<protocol::StepCheck> missedCheck;
    const auto current = [&]() -> const model::BodyShape& { return out.body ? *out.body : target; };
    // Every body on the way in one order, so the tool after it meets the same shape both ways (a boolean, too, can fail on one order of
    // the same parts and not on another). Fewer tools are never taken together: one way only, the kernel's order stays.
    const std::function<void(model::BodyShape&)> inOrder = [&](model::BodyShape& body) {
        if (tools.size() >= kFewestTogether) putInOrder(body, target, tools);
    };
    std::size_t most = tools.size();  // how many tools the next boolean may take together
    std::size_t suspectEnd = 0;       // some tool before this one stood in the way: halves are tried up to there
    std::size_t aloneUntil = 0;       // up to here each tool is taken alone; when not even the fewest could be made together ...
    std::size_t aloneNext = 4;        // ... for this many, the next time for more: where it never works, little is spent on it
    for (std::size_t i = 0; i < tools.size();) {
        const std::size_t end = i < aloneUntil ? i : i + std::min({most, tools.size() - i, i < suspectEnd ? (suspectEnd - i) / 2 : most});
        std::size_t count = 0;
        while (i + count < end && !alone[i + count]) ++count;
        if (count >= kFewestTogether) {
            const CombineParams p = paramsOf(i);
            Together together;
            const std::size_t byOrder = naming::decidedByOrder();
            try {
                together = combineTogether(current(), tools.subspan(i, count), std::span<const Bnd_Box>(boxes).subspan(i, count), op, misses, p, inOrder);
            } catch (const EngineError& e) {
                // Not what one tool after the other would say: a tool before the one at fault may end the whole.
                if (e.code() == protocol::err::kCancelled) throw;
            } catch (const Standard_Failure&) {
                throwIfCancelled(p.cancelled, p.label);
            }
            out.combines += together.combines;
            if (!together.made) naming::forgetDecidedByOrder(byOrder);
            if (together.made) {
                out.together = true;
                out.check = std::move(together.made->check);
                out.body = std::move(together.made->body);
                i += count;
                most = std::max(most, 4 * count);
                aloneNext = 4;
                continue;
            }
            if (together.allMissed) {
                // The last one is left, because the check of the last tool is the answer when nothing at all is reached.
                i += count - 1;
                continue;
            }
            if (together.culprit != kNone) {
                alone[i + together.culprit] = 1;
                continue;
            }
            suspectEnd = i + count;
            if (together.ordered >= count) {
                // As many as there are tools: each of them does it (grooves, each of which cuts an island out of a face).
                aloneUntil = suspectEnd;
                continue;
            }
            // Next the fewest: when those work it is single tools that stand in the way, when they do not it is probably all of them.
            most = kFewestTogether;
            if (count > kFewestTogether) continue;
            aloneUntil = i + aloneNext;
            aloneNext *= 4;
            continue;
        }
        CombineParams p = paramsOf(i);
        const std::size_t byOrder = naming::decidedByOrder();
        CombineOutcome made = combine(current(), tools[i], op, p);
        ++out.combines;
        if (!made.problem && !made.body) throw EngineError(protocol::err::kInternal, p.label + ": the combine gave neither a body nor a problem.");
        const bool missed = !made.problem && op == CombineOp::Cut && made.unchanged;
        if (made.problem || (missed && misses == Misses::Stop)) {
            out.stoppedAt = i;
            out.problem = std::move(made.problem);
            out.check = std::move(made.check);
            out.body.reset();
            return out;
        }
        if (missed) {
            missedCheck = std::move(made.check);
            naming::forgetDecidedByOrder(byOrder);
        } else if (out.together && naming::decidedByOrder() != byOrder) {
            // The order of the lists counts here, and a run before can have changed it.
            naming::forgetDecidedByOrder(byOrderAtStart);
            InTurn again = combineInTurn(target, tools, op, misses, paramsOf, true);
            again.combines += out.combines;
            return again;
        } else {
            out.check = std::move(made.check);
            out.body = std::move(made.body);
            inOrder(*out.body);
        }
        ++i;
    }
    if (!out.body) out.check = std::move(missedCheck);
    return out;
}

} // namespace hc::features
