// drawing.anchors: where the references of dimensions lie.
//
// A reference is looked up by its name with the rules every single reference of a step has (naming/resolve.hpp), and only among the parts of its own kind: an edge
// is never answered with a face. What the rules do not find is lost, what they find in several pieces is split; nothing is searched for by its place or its looks.
#include "drawing/anchors_reach.hpp"
#include "drawing/anchors_shapes.hpp"
#include "drawing/commands.hpp"
#include "drawing/entries.hpp"

#include "core/errors.hpp"
#include "model/shape_tools.hpp"
#include "naming/resolve.hpp"

#include <BRep_Tool.hxx>
#include <TopExp.hxx>
#include <TopLoc_Location.hxx>
#include <TopoDS.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <array>
#include <chrono>
#include <map>
#include <memory>
#include <optional>
#include <string>
#include <type_traits>
#include <utility>
#include <variant>
#include <vector>

namespace hc::drawing {

namespace {

namespace err = protocol::err;

[[noreturn]] void bad(const inspect::InspectContext& context, const std::string& message) { throw EngineError(err::kBadMessage, context.what() + ": " + message); }

void checkEntry(std::int64_t entry, std::size_t count, const std::string& where, const inspect::InspectContext& context) {
    if (entry < 0 || static_cast<std::uint64_t>(entry) >= count) bad(context, where + " names the entry " + std::to_string(entry) + " of a list of " + std::to_string(count) + " bodies.");
}

void check(const protocol::DrawingAnchorsCommand& command, std::size_t entries, const inspect::InspectContext& context) {
    for (std::size_t i = 0; i < command.anchors.size(); ++i) {
        const std::string where = "anchors[" + std::to_string(i) + "]";
        std::visit(
            [&](const auto& a) {
                if constexpr (std::is_same_v<std::decay_t<decltype(a)>, protocol::DrawingExtentRequest>) {
                    if (a.entries ? a.entries->empty() : entries == 0) bad(context, where + " is the extent of no body.");
                    if (a.entries)
                        for (const std::int64_t entry : *a.entries) checkEntry(entry, entries, where, context);
                } else {
                    checkEntry(a.entry, entries, where, context);
                }
            },
            command.anchors[i]);
    }
}

protocol::DrawingAnchorResult gone(const char* state) {
    protocol::DrawingAnchorGone result;
    result.state = state;
    return result;
}

protocol::DrawingAnchorResult found(protocol::DrawingShape shape) {
    protocol::DrawingAnchorFound result;
    result.shape = std::move(shape);
    return result;
}

// The names of a body, prepared once however many entries and references use it.
struct Names {
    explicit Names(const model::BodyShape& body) : faces(body.faces), edges(body.edges), vertices(body.vertices) { TopExp::MapShapes(body.shape, TopAbs_FACE, inSolid); }

    naming::NameIndex faces, edges, vertices;
    model::detail::ShapeMap inSolid;  // the faces with the orientation that says which side is outside
};

class Finder {
public:
    Finder(const std::vector<Entry>& entries, const inspect::InspectContext& context) : entries_(entries), context_(context) {}

    protocol::DrawingAnchorResult operator()(const protocol::DrawingEdgeRequest& a) {
        return part(at(a.entry), a.edge, &Names::edges, [](const TopoDS_Shape& s, const Names&, const TopLoc_Location& place) { return shapeOf(TopoDS::Edge(s.Moved(place, false))); });
    }

    protocol::DrawingAnchorResult operator()(const protocol::DrawingVertexRequest& a) {
        return part(at(a.entry), a.vertex, &Names::vertices, [](const TopoDS_Shape& s, const Names&, const TopLoc_Location& place) -> protocol::DrawingShape {
            protocol::DrawingPointShape point;
            point.at = vec(BRep_Tool::Pnt(TopoDS::Vertex(s.Moved(place, false))).XYZ());
            return point;
        });
    }

    protocol::DrawingAnchorResult operator()(const protocol::DrawingFaceRequest& a) {
        const Entry& entry = at(a.entry);
        // A mesh body has one face, which is there and has no form.
        if (entry.built() && entry.body->isMesh()) {
            const auto& faces = entry.body->display->info.faces;
            const bool there = std::any_of(faces.begin(), faces.end(), [&](const auto& f) { return f.name == a.face; });
            return there ? found(protocol::DrawingOtherShape{}) : gone("lost");
        }
        return part(entry, a.face, &Names::faces, [](const TopoDS_Shape& s, const Names& names, const TopLoc_Location& place) {
            const int index = names.inSolid.FindIndex(s);
            if (index <= 0) return protocol::DrawingShape(protocol::DrawingOtherShape{});
            return shapeOf(TopoDS::Face(names.inSolid.FindKey(index).Moved(place, false)));
        });
    }

    protocol::DrawingAnchorResult operator()(const protocol::DrawingExtentRequest& a) {
        const std::optional<Reach> reach = a.entries ? together(*a.entries) : everything();
        if (!reach) return gone("notBuilt");
        const std::size_t axis = a.axis == "x" ? 0 : a.axis == "y" ? 1 : 2;
        protocol::DrawingRangeShape range;
        range.low = reach->low[axis];
        range.high = reach->high[axis];
        return found(range);
    }

private:
    const Entry& at(std::int64_t entry) const { return entries_[static_cast<std::size_t>(entry)]; }

    const Names& namesOf(const inspect::BuiltBody& body) {
        std::unique_ptr<Names>& names = names_[body.shape];
        if (!names) names = std::make_unique<Names>(*body.shape);
        return *names;
    }

    template <class Shape>
    protocol::DrawingAnchorResult part(const Entry& entry, const std::string& name, naming::NameIndex Names::*kind, const Shape& shape) {
        if (!entry.built()) return gone("notBuilt");
        if (!entry.solid()) return gone("lost");  // a mesh body has no edges and corners
        const Names& names = namesOf(*entry.body);
        naming::Resolution r = (names.*kind).resolve(name, naming::RefUse::Single);
        if (r.status == naming::Resolution::Status::Ambiguous) {
            // The same reference asked for again and again could make an answer of any size.
            for (const std::string& piece : r.pieces) pieceBytes_ += piece.size() + 3;
            if (pieceBytes_ > protocol::kMaxHeaderBytes)
                throw EngineError(err::kAnswerTooLarge, context_.what() + ": the names of the pieces alone are larger than an answer may be.")
                    .withAnswer(AnswerSizeInfo{"header", static_cast<double>(pieceBytes_), static_cast<double>(protocol::kMaxHeaderBytes)});
            protocol::DrawingAnchorSplit split;
            split.pieces = std::move(r.pieces);
            return split;
        }
        if (!r.part()) return gone("lost");
        return found(shape(r.part()->shape, names, entry.place));
    }

    // How far one entry reaches, nothing when it was not built. Bodies at places that differ only by a movement are looked at once.
    std::optional<Reach> reachOfEntry(std::size_t index) {
        const Entry& entry = entries_[index];
        if (!entry.built()) return std::nullopt;
        const gp_Trsf place = entry.place.Transformation();
        const gp_XYZ& way = place.TranslationPart();
        std::array<double, 9> turn{};
        for (int row = 0; row < 3; ++row)
            for (int column = 0; column < 3; ++column) turn[static_cast<std::size_t>(3 * row + column)] = place.Value(row + 1, column + 1);
        auto it = reaches_.find({entry.body->shape, turn});
        if (it == reaches_.end()) {
            context_.stopIfCancelled();
            gp_Trsf turned = place;
            turned.SetTranslationPart(gp_Vec(0.0, 0.0, 0.0));
            Reach reach;
            if (entry.body->isMesh()) {
                reach = reachOf(*entry.body->shape->mesh, turned);
            } else if (entry.solid()) {
                const TopoDS_Shape& body = entry.body->shape->shape;
                reach = reachOf(entry.place.IsIdentity() ? body : body.Moved(TopLoc_Location(turned), false), [this] { context_.stopIfCancelled(); });
            }
            it = reaches_.emplace(std::pair{entry.body->shape, turn}, reach).first;
        }
        if (it->second.empty()) return std::nullopt;
        return it->second.moved(way.X(), way.Y(), way.Z());
    }

    std::optional<Reach> together(const std::vector<std::int64_t>& entries) {
        Reach all;
        for (const std::int64_t e : entries) {
            const std::optional<Reach>& one = reachOnce(static_cast<std::size_t>(e));
            if (!one) return std::nullopt;
            all.add(*one);
        }
        return all;
    }

    const std::optional<Reach>& reachOnce(std::size_t index) {
        const auto it = ofEntry_.find(index);
        return it != ofEntry_.end() ? it->second : ofEntry_.emplace(index, reachOfEntry(index)).first->second;
    }

    const std::optional<Reach>& everything() {
        if (!everything_) {
            std::vector<std::int64_t> entries(entries_.size());
            for (std::size_t i = 0; i < entries.size(); ++i) entries[i] = static_cast<std::int64_t>(i);
            everything_ = together(entries);
        }
        return *everything_;
    }

    const std::vector<Entry>& entries_;
    const inspect::InspectContext& context_;
    std::map<const model::BodyShape*, std::unique_ptr<Names>> names_;
    std::map<std::pair<const model::BodyShape*, std::array<double, 9>>, Reach> reaches_;
    std::map<std::size_t, std::optional<Reach>> ofEntry_;
    std::optional<std::optional<Reach>> everything_;  // set once somebody asked; then nothing when an entry was not built
    std::size_t pieceBytes_ = 0;
};

} // namespace

model::Answer<protocol::DrawingAnchorsResult> anchors(const protocol::DrawingAnchorsCommand& command, const inspect::InspectContext& context) {
    const auto begin = std::chrono::steady_clock::now();
    if (command.anchors.size() > protocol::kMaxDrawingAnchors)
        bad(context, "anchors has " + std::to_string(command.anchors.size()) + " entries; at most " + std::to_string(protocol::kMaxDrawingAnchors) + " are allowed.");
    const std::vector<Entry> entries = entriesOf(command.bodies, command.at, context);
    check(command, entries.size(), context);
    model::Answer<protocol::DrawingAnchorsResult> answer;
    answer.message.revision = context.revision();
    answer.message.anchors.reserve(command.anchors.size());
    Finder find(entries, context);
    for (const protocol::DrawingAnchorRequest& a : command.anchors) {
        context.stopIfCancelled();
        answer.message.anchors.push_back(std::visit(find, a));
    }
    answer.message.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - begin).count();
    return answer;
}

} // namespace hc::drawing
