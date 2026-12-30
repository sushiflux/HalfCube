// drawing.section: the lines of bodies behind a stepped cut, and the borders of the cut faces.
//
//   1. Bodies wholly in front of the cut are taken away, those wholly behind it stay as they are. A copy of every other body is cut (section_cut.cpp), on several threads.
//   2. The lines of what is left come from the same calculation as those of a view (views_hidden.cpp). Where the cut steps there is no line.
//      With pockets every body stays, and a copy of each one a pocket reaches into is opened there. Where its faces break off at the wall is a line of a class of its own.
//   3. The curves around the cut faces are the borders of the hatching. A body that was to stay whole reaches out of the cut and hides some of it: the outline of that part.
//
// The copies are gone with the answer.
#include "drawing/commands.hpp"
#include "drawing/entries.hpp"
#include "drawing/outline.hpp"
#include "drawing/section_cut.hpp"
#include "drawing/views_curves.hpp"
#include "drawing/views_hidden.hpp"

#include "core/errors.hpp"
#include "core/progress.hpp"
#include "core/workers.hpp"
#include "model/payload.hpp"

#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS_TShape.hxx>
#include <gp_Dir.hxx>
#include <gp_XYZ.hxx>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <limits>
#include <map>
#include <memory>
#include <numeric>
#include <optional>
#include <set>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

namespace hc::drawing {

namespace {

namespace err = protocol::err;

[[noreturn]] void bad(const inspect::InspectContext& context, const std::string& message) { throw EngineError(err::kBadMessage, context.what() + ": " + message); }

void checkPockets(const std::vector<protocol::DrawingPocket>& pockets, const inspect::InspectContext& context) {
    if (pockets.empty() || pockets.size() > protocol::kMaxDrawingBrokenOuts)
        bad(context, "pockets has " + std::to_string(pockets.size()) + " entries; from 1 to " + std::to_string(protocol::kMaxDrawingBrokenOuts) + " are allowed.");
    // The range every place in the picture of a view has; also false for a value that is no number.
    const auto inModel = [](double value) { return std::abs(value) <= 1e7; };
    for (std::size_t i = 0; i < pockets.size(); ++i) {
        const auto& outline = pockets[i].outline;
        const std::string where = "pockets[" + std::to_string(i) + "]";
        if (!inModel(pockets[i].at)) bad(context, where + ".at is no place in the model.");
        if (outline.size() < 3 || outline.size() > protocol::kMaxDrawingOutlinePoints)
            bad(context, where + ".outline has " + std::to_string(outline.size()) + " corners; from 3 to " + std::to_string(protocol::kMaxDrawingOutlinePoints) + " are allowed.");
        for (const auto& p : outline)
            if (!inModel(p.u) || !inModel(p.v)) bad(context, where + ".outline has a corner that is no place in the view.");
        const OutlineIssue issue = outlineIssue(outline);
        if (issue == OutlineIssue::Crosses) bad(context, where + ".outline crosses or touches itself.");
        if (issue == OutlineIssue::Flat) bad(context, where + ".outline encloses nothing.");
        for (std::size_t k = 0; k < i; ++k)
            if (outlinesMeet(pockets[k].outline, outline)) bad(context, where + " overlaps or touches pockets[" + std::to_string(k) + "].");
    }
}

void check(const protocol::DrawingSectionCommand& command, std::size_t entries, const inspect::InspectContext& context) {
    checkSight(command.view.towards, command.view.up, "view", context);
    const protocol::Vec3 &a = command.along, &t = command.view.towards;
    const double along = std::hypot(a.x, a.y, a.z), towards = std::hypot(t.x, t.y, t.z);
    if (!(std::isfinite(along) && along > 1e-9 && along < 1e9)) bad(context, "along is no direction.");
    if (!(std::abs(a.x * t.x + a.y * t.y + a.z * t.z) <= 1e-6 * along * towards)) bad(context, "along does not lie across view.towards.");
    if (command.pockets) {
        if (!command.legs.empty()) bad(context, "legs and pockets do not go together.");
        checkPockets(*command.pockets, context);
    } else if (command.legs.empty() || command.legs.size() > protocol::kMaxDrawingCutLegs)
        bad(context, "legs has " + std::to_string(command.legs.size()) + " entries; from 1 to " + std::to_string(protocol::kMaxDrawingCutLegs) + " are allowed.");
    for (std::size_t i = 0; i < command.legs.size(); ++i) {
        const protocol::DrawingSectionLeg& leg = command.legs[i];
        const std::string where = "legs[" + std::to_string(i) + "]";
        const bool last = i + 1 == command.legs.size();
        if (!std::isfinite(leg.at)) bad(context, where + ".at is no number.");
        if (last != !leg.to) bad(context, where + ".to " + (last ? "belongs to the pieces before the last one only." : "is missing; only the last piece has no end."));
        if (i > 0 && leg.to && !(*leg.to > *command.legs[i - 1].to)) bad(context, where + ".to does not lie behind the piece before.");
    }
    if (!command.whole) return;
    std::set<std::int64_t> seen;
    for (const std::int64_t entry : *command.whole) {
        checkEntry(entry, entries, "whole", context);
        if (!seen.insert(entry).second) bad(context, "whole names the entry " + std::to_string(entry) + " twice.");
    }
}

using Clock = std::chrono::steady_clock;

double since(Clock::time_point start) { return std::chrono::duration<double, std::milli>(Clock::now() - start).count(); }

// DrawingViewResult.table: the class of a line where the section cuts a face; the others are those of LineClass.
constexpr std::uint32_t kCutClass = 3;
// And where a face of a body breaks off at the wall of a pocket.
constexpr std::uint32_t kBreakClass = 4;

Cut cutOf(const protocol::DrawingSectionCommand& command) {
    const protocol::Vec3 &t = command.view.towards, &a = command.along;
    const gp_Dir towards(t.x, t.y, t.z), along(a.x, a.y, a.z);
    if (command.pockets) {
        // Their outlines are drawn in the view: along is its right.
        const protocol::Vec3& up = command.view.up;
        return {towards, gp_Dir(up.x, up.y, up.z).Crossed(towards), {}, *command.pockets};
    }
    Cut out{towards, gp_Dir(along.XYZ() - towards.XYZ() * (along.XYZ() * towards.XYZ())), {}, {}};
    for (const protocol::DrawingSectionLeg& leg : command.legs) out.legs.push_back({leg.at, leg.to.value_or(std::numeric_limits<double>::max())});
    return out;
}

// One body of the request on its way through the cut.
struct Item {
    std::size_t entry = 0;
    const inspect::BuiltBody* body = nullptr;
    TopLoc_Location place;
    TopoDS_Shape shape;  // at its place
    bool whole = false;
    CutReach reach;
    CutSide side = CutSide::Behind;
    CutBody cut;                        // of a body the cut goes through
    std::optional<TopoDS_Shape> front;  // of a body that stays whole

    bool isCut() const { return side == CutSide::Across && !whole; }
    bool reachesOut() const { return side == CutSide::Across && whole; }
};

// Items that share a part of a shape, a body at several places above all, are worked on by one thread: the kernel notes on a part that it is in use, also when it only reads.
std::vector<std::vector<std::size_t>> groupsOf(const std::vector<Item>& items, const std::vector<std::size_t>& of) {
    std::vector<std::size_t> parent(of.size());
    std::iota(parent.begin(), parent.end(), std::size_t{0});
    const auto root = [&](std::size_t i) {
        while (parent[i] != i) i = parent[i] = parent[parent[i]];
        return i;
    };
    std::unordered_map<const TopoDS_TShape*, std::size_t> seen;
    for (std::size_t i = 0; i < of.size(); ++i)
        for (const TopAbs_ShapeEnum kind : {TopAbs_FACE, TopAbs_EDGE, TopAbs_VERTEX}) {
            NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> parts;
            TopExp::MapShapes(items[of[i]].shape, kind, parts);
            for (int k = 1; k <= parts.Extent(); ++k) {
                const auto [it, fresh] = seen.try_emplace(parts(k).TShape().get(), i);
                if (!fresh) parent[root(i)] = root(it->second);
            }
        }
    std::map<std::size_t, std::vector<std::size_t>> groups;
    for (std::size_t i = 0; i < of.size(); ++i) groups[root(i)].push_back(of[i]);
    std::vector<std::vector<std::size_t>> out;
    for (auto& [first, list] : groups) out.push_back(std::move(list));
    return out;
}

struct Cover {
    std::size_t entry = 0;
    std::vector<features::PlaneCurve> border;
};

// The picture while it is made.
struct Picture {
    std::vector<Piece> pieces;
    std::map<std::size_t, std::size_t> freeform, lost;
    std::vector<std::size_t> failed;    // entries the kernel could not read
    std::vector<Cover> covers;
    std::optional<std::string> gaveUp;  // the reason of the doubt when there are no lines
    std::int64_t reached = 1;           // its count
};

bool overlap(const CutReach& a, const CutReach& b) { return a.low[0] < b.high[0] && b.low[0] < a.high[0] && a.low[1] < b.high[1] && b.low[1] < a.high[1]; }

// Curves whose ends lie so near to each other meet there.
constexpr double kMeets = 1e-3;

// Leaves of an outline what closes around something. The kernel's outline of a body can have a line in it that leads nowhere, such as the seam of a rounded edge seen from
// the end. False when a part of the outline itself had a gap: without it the rest is smaller than the body. Nothing when it was stopped: an outline can have thousands of curves.
std::optional<bool> closeOutline(std::vector<features::PlaneCurve>& curves, const StopCheck& stop) {
    const auto open = [](const features::PlaneCurve& c) {
        using Kind = features::PlaneCurve::Kind;
        return c.kind == Kind::Line || c.kind == Kind::Arc || c.kind == Kind::EllipseArc || (c.kind == Kind::Spline && !c.periodic);
    };
    struct End {
        gp_Pnt2d at;
        std::size_t curve;
    };
    std::vector<End> ends;
    for (std::size_t i = 0; i < curves.size(); ++i)
        if (open(curves[i])) ends.insert(ends.end(), {{curves[i].start, i}, {curves[i].end, i}});
    std::sort(ends.begin(), ends.end(), [](const End& a, const End& b) { return a.at.X() < b.at.X(); });
    std::vector<std::vector<std::size_t>> meets(ends.size());
    for (std::size_t i = 0; i < ends.size(); ++i) {
        if (stop()) return std::nullopt;
        for (std::size_t k = i + 1; k < ends.size() && ends[k].at.X() - ends[i].at.X() <= kMeets; ++k)
            if (ends[k].at.Distance(ends[i].at) <= kMeets) {
                meets[i].push_back(k);
                meets[k].push_back(i);
            }
    }
    std::vector<bool> loose(curves.size(), false);
    // What goes can leave its neighbour with an end that meets nothing any more.
    std::vector<std::size_t> look(ends.size());
    std::iota(look.begin(), look.end(), std::size_t{0});
    while (!look.empty()) {
        const std::size_t i = look.back();
        look.pop_back();
        if (loose[ends[i].curve] || std::any_of(meets[i].begin(), meets[i].end(), [&](std::size_t k) { return !loose[ends[k].curve]; })) continue;
        if (stop()) return std::nullopt;
        loose[ends[i].curve] = true;
        for (std::size_t k = 0; k < ends.size(); ++k)
            if (ends[k].curve == ends[i].curve) look.insert(look.end(), meets[k].begin(), meets[k].end());
    }
    if (std::none_of(loose.begin(), loose.end(), [](bool l) { return l; })) return !curves.empty();
    const auto box = [&] {
        std::vector<Piece> pieces;
        for (const features::PlaneCurve& c : curves) pieces.push_back({0, LineClass::Outline, true, nullptr, c});
        return boxAround(pieces);
    };
    const auto before = box();
    std::size_t kept = 0;
    for (std::size_t i = 0; i < curves.size(); ++i)
        if (!loose[i]) {
            if (kept != i) curves[kept] = std::move(curves[i]);
            ++kept;
        }
    curves.resize(kept);
    const auto after = box();
    return after && after->minU - before->minU <= kMeets && after->minV - before->minV <= kMeets && before->maxU - after->maxU <= kMeets && before->maxV - after->maxV <= kMeets;
}

// What bodies that stay whole hide of the cut faces. False: stopped. A body whose outline the kernel cannot tell hides nothing, and that is said.
bool coverAreas(const std::vector<Item>& items, const model::Frame& frame, const StopCheck& stop, Picture& out) {
    for (const Item& item : items) {
        if (!item.reachesOut()) continue;
        if (stop()) return false;
        if (std::none_of(items.begin(), items.end(), [&](const Item& other) { return !other.cut.areas.empty() && overlap(item.reach, other.reach); })) continue;
        const auto unknown = [&] { ++out.lost[item.entry]; };
        if (!item.front) {
            unknown();
            continue;
        }
        if (!TopExp_Explorer(*item.front, TopAbs_FACE).More()) continue;
        model::BodyShape part;
        part.shape = *item.front;
        try {
            features::SourcedCurves outline = features::outlineOf(part, part.shape, frame, stop);
            if (outline.failure || outline.curves.empty()) {
                unknown();
                continue;
            }
            Cover cover{item.entry, {}};
            for (features::SourcedCurve& c : outline.curves) cover.border.push_back(std::move(c.curve));
            const std::optional<bool> closed = closeOutline(cover.border, stop);
            if (!closed) return false;
            if (*closed) out.covers.push_back(std::move(cover));
            else unknown();
        } catch (const EngineError&) {  // it asked whether to stop
            return false;
        } catch (const Standard_Failure&) {
            unknown();
        }
    }
    return true;
}

// The lines of what the cut leaves, without those where nothing is drawn.
bool drawLines(const std::vector<Item>& items, const protocol::DrawingViewRequest& view, const Eye& eye, const StopCheck& stop, const std::function<void()>& finished, Picture& out) {
    std::map<const inspect::BuiltBody*, std::unique_ptr<BodyNames>> names;
    std::vector<PlacedBody> bodies;
    std::set<const std::string*> quiet, cuts, breaks;
    std::size_t borders = 0;
    for (const Item& item : items) {
        if (item.side == CutSide::Front) continue;
        if (item.isCut()) {
            for (const auto& area : item.cut.areas) borders += area.size();
            if (!item.cut.names) continue;  // nothing is left of it, or it could not be cut
            bodies.push_back({item.entry, item.cut.shape.shape, {}, item.cut.names.get()});
            quiet.insert(item.cut.quietEdges.begin(), item.cut.quietEdges.end());
            cuts.insert(item.cut.cutEdges.begin(), item.cut.cutEdges.end());
            breaks.insert(item.cut.breakEdges.begin(), item.cut.breakEdges.end());
            continue;
        }
        std::unique_ptr<BodyNames>& of = names[item.body];
        if (!of) of = std::make_unique<BodyNames>(*item.body->shape);
        bodies.push_back({item.entry, item.shape, item.place, of.get()});
    }
    if (borders > protocol::kMaxDrawingCurves) return false;
    if (bodies.empty()) return true;
    Scene scene(bodies, eye);
    Pieces found;
    // Smooth edges are always read: where a cut face runs into a face of the body without a corner is still the border of the hatching.
    const bool done = scene.load(stop, finished) && scene.hide(stop, finished) && scene.read(view.hidden, true, protocol::kMaxDrawingCurves - borders, found, stop);
    out.failed = scene.failed();
    if (!done) return false;
    // Before hidden lines under visible ones go: what is not drawn covers nothing.
    std::erase_if(found.list, [&](const Piece& p) { return quiet.count(p.name) || (!view.smooth && p.kind == LineClass::Smooth && !cuts.count(p.name) && !breaks.count(p.name)); });
    if (view.hidden && !dropCovered(found.list, stop)) return false;
    out.pieces = std::move(found.list);
    out.freeform = std::move(found.freeform);
    out.lost = std::move(found.lost);
    return true;
}

// What is wrong with the picture, in the order the reasons have in the protocol, and how far it can be trusted.
void judge(const Picture& picture, std::vector<protocol::DrawingLeftOut> leftOut, protocol::DrawingViewResult& out) {
    for (const std::size_t entry : picture.failed) leftOut.push_back({static_cast<std::int64_t>(entry), "failed"});
    std::sort(leftOut.begin(), leftOut.end(), [](const auto& a, const auto& b) { return a.entry < b.entry; });
    const auto doubt = [&](const std::string& reason, std::size_t count, const std::set<std::int64_t>& entries) {
        if (count == 0) return;
        protocol::DrawingDoubt d;
        d.reason = reason;
        d.count = static_cast<std::int64_t>(count);
        d.entries.assign(entries.begin(), entries.end());
        out.doubts.push_back(std::move(d));
    };
    std::set<std::int64_t> missing;
    for (const auto& l : leftOut) missing.insert(l.entry);
    doubt("bodyLeftOut", leftOut.size(), missing);
    const auto perBody = [&](const char* reason, const std::map<std::size_t, std::size_t>& counts) {
        std::size_t all = 0;
        std::set<std::int64_t> entries;
        for (const auto& [entry, count] : counts) {
            all += count;
            entries.insert(static_cast<std::int64_t>(entry));
        }
        doubt(reason, all, entries);
    };
    perBody("freeformOutline", picture.freeform);
    perBody("lineLost", picture.lost);
    if (picture.gaveUp) doubt(*picture.gaveUp, static_cast<std::size_t>(picture.reached), {});
    out.trust = picture.gaveUp || (picture.pieces.empty() && !out.doubts.empty()) ? "none" : out.doubts.empty() ? "exact" : "doubtful";
    out.leftOut = std::move(leftOut);
}

// The rows of a table of curves with their numbers, as the protocol lays them out.
class Rows {
public:
    Rows(std::vector<std::string>& names, std::vector<double>& numbers) : names_(names), numbers_(numbers) {}

    void add(std::vector<std::uint32_t>& table, const features::PlaneCurve& curve, std::uint32_t kind, bool visible, std::size_t entry, const std::string* name) {
        const std::size_t from = numbers_.size();
        writeNumbers(curve, numbers_);
        table.insert(table.end(), {static_cast<std::uint32_t>(curve.kind), kind, visible ? 1U : 0U, static_cast<std::uint32_t>(entry), index(name), static_cast<std::uint32_t>(from),
                                   static_cast<std::uint32_t>(numbers_.size() - from)});
    }

private:
    std::uint32_t index(const std::string* name) {
        const auto [it, fresh] = known_.try_emplace(name ? *name : std::string(), static_cast<std::uint32_t>(known_.size()));
        if (fresh) names_.push_back(it->first);
        return it->second;
    }
    std::vector<std::string>& names_;
    std::vector<double>& numbers_;
    std::map<std::string, std::uint32_t> known_;
};

} // namespace

model::Answer<protocol::DrawingSectionResult> section(const protocol::DrawingSectionCommand& command, const inspect::InspectContext& context) {
    if (command.bodies.empty()) bad(context, "bodies is empty.");
    const std::vector<Entry> entries = entriesOf(command.bodies, command.at, context);
    check(command, entries.size(), context);

    const auto start = Clock::now();
    model::Answer<protocol::DrawingSectionResult> answer;
    answer.message.revision = context.revision();
    answer.message.bodies = stampsOf(entries);

    std::set<std::int64_t> whole;
    if (command.whole) whole.insert(command.whole->begin(), command.whole->end());
    std::vector<Item> items;
    std::vector<protocol::DrawingLeftOut> leftOut;
    std::size_t faces = 0;
    for (std::size_t i = 0; i < entries.size(); ++i) {
        const Entry& e = entries[i];
        if (!e.solid()) {
            leftOut.push_back({static_cast<std::int64_t>(i), e.built() ? "mesh" : "notBuilt"});
            continue;
        }
        faces += e.body->shape->faces.size();
        if (faces > protocol::kMaxDrawingFaces) continue;
        Item item;
        item.entry = i;
        item.body = e.body;
        item.place = e.place;
        item.shape = e.shape();
        item.whole = whole.count(static_cast<std::int64_t>(i)) > 0;
        items.push_back(std::move(item));
    }

    Picture picture;
    if (faces > protocol::kMaxDrawingFaces) {
        items.clear();
        picture.gaveUp = "faceLimit";
        picture.reached = static_cast<std::int64_t>(faces);
    }
    const Cut cut = cutOf(command);
    const protocol::Vec3& up = command.view.up;
    const Eye eye{cut.towards, gp_Dir(up.x, up.y, up.z).Crossed(cut.towards)};
    const gp_Dir over = eye.towards.Crossed(eye.right);
    const model::Frame frame{{0.0, 0.0, 0.0}, {eye.right.X(), eye.right.Y(), eye.right.Z()}, {over.X(), over.Y(), over.Z()}, {eye.towards.X(), eye.towards.Y(), eye.towards.Z()}};

    std::vector<std::size_t> across;
    std::size_t kept = 0;
    for (std::size_t i = 0; i < items.size(); ++i) {
        if (i % 64 == 0) context.stopIfCancelled();
        items[i].reach = reachOf(items[i].shape, cut);
        items[i].side = sideOf(items[i].reach, cut);
        if (items[i].side == CutSide::Across) across.push_back(i);
        if (items[i].side != CutSide::Front) ++kept;
    }

    const double limit = static_cast<double>(command.timeLimitMs.value_or(protocol::kMaxDrawingMs));
    std::atomic<bool> cancelled{false}, late{false};
    const StopCheck stop = [&] {
        if (cancelled.load(std::memory_order_relaxed) || late.load(std::memory_order_relaxed)) return true;
        if (since(start) >= limit) late = true;
        return late.load();
    };
    // Cutting a body is one piece, loading and hiding what is left of it are one each.
    const std::size_t total = across.size() + 2 * kept;
    std::atomic<std::size_t> done{0};
    std::size_t told = total;
    const auto look = [&] {
        if (context.cancelled() && context.cancelled()()) cancelled = true;
        if (const std::size_t now = done.load(); now != told && now < total) reportProgress(context.progress(), "bodies", told = now, total);
    };
    // Also what only one thread does goes to another one: this one keeps asking whether to stop, however long the kernel is at one body.
    const auto spread = [&](std::size_t pieces, const std::function<void(std::size_t, const std::function<void()>&)>& work) {
        if (workersFor(2) > 1) {
            runOnWorkers(pieces, workersFor(pieces), [&](std::size_t i) { work(i, [&] { ++done; }); }, look);
        } else {
            for (std::size_t i = 0; i < pieces; ++i)
                work(i, [&] {
                    ++done;
                    look();
                });
        }
        context.stopIfCancelled();
    };

    if (!across.empty()) {
        const std::vector<std::vector<std::size_t>> groups = groupsOf(items, across);
        spread(groups.size(), [&](std::size_t g, const std::function<void()>& finished) {
            for (const std::size_t i : groups[g]) {
                if (stop()) return;
                Item& item = items[i];
                if (item.whole) item.front = partInFront(item.shape, item.reach, cut, stop);
                else item.cut = cutBody(*item.body->shape, item.body->display->info.volume, item.place, item.reach, cut, frame, stop);
                finished();
            }
        });
    }
    if (!late)
        for (const Item& item : items)
            if (!item.cut.failure.empty()) leftOut.push_back({static_cast<std::int64_t>(item.entry), "cutFailed"});

    const auto giveUp = [&](const char* reason, std::int64_t reached) {
        const std::vector<std::size_t> failed = std::move(picture.failed);
        picture = {};
        picture.failed = failed;
        picture.gaveUp = reason;
        picture.reached = reached;
    };
    if (!picture.gaveUp && kept > 0)
        spread(1, [&](std::size_t, const std::function<void()>& finished) {
            try {
                if (!stop() && drawLines(items, command.view, eye, stop, finished, picture) && coverAreas(items, frame, stop, picture)) return;
                if (late) giveUp("timeLimit", std::max<std::int64_t>(1, std::llround(since(start))));
                else if (!cancelled) giveUp("curveLimit", protocol::kMaxDrawingCurves);
            } catch (const Standard_Failure&) {
                giveUp("failed", 1);
            } catch (const std::exception&) {  // out of memory, too
                giveUp("failed", 1);
            }
        });

    protocol::DrawingSectionResult& message = answer.message;
    judge(picture, std::move(leftOut), message.view);
    std::vector<double> numbers;
    std::vector<std::uint32_t> table, borders;
    Rows rows(message.names, numbers);
    std::map<const std::string*, std::uint32_t> made;
    for (const Item& item : items) {
        for (const std::string* name : item.cut.cutEdges) made.emplace(name, kCutClass);
        for (const std::string* name : item.cut.breakEdges) made.emplace(name, kBreakClass);
    }
    for (const Piece& p : picture.pieces) {
        const auto own = made.find(p.name);
        rows.add(table, p.curve, own != made.end() ? own->second : static_cast<std::uint32_t>(p.kind), p.visible, p.entry, p.name);
    }
    if (!picture.gaveUp) {
        std::int64_t count = 0;
        const auto area = [&](std::size_t entry, std::size_t curves, std::vector<protocol::DrawingArea>& list) {
            list.push_back({static_cast<std::int64_t>(entry), count, static_cast<std::int64_t>(curves)});
            count += static_cast<std::int64_t>(curves);
        };
        const std::set<std::size_t> unread(picture.failed.begin(), picture.failed.end());
        for (const Item& item : items) {
            if (unread.count(item.entry)) continue;  // no hatching without its lines
            for (const auto& border : item.cut.areas) {
                for (const CutBody::Border& b : border) rows.add(borders, b.curve, kCutClass, true, item.entry, b.name);
                area(item.entry, border.size(), message.areas);
            }
        }
        for (const Cover& cover : picture.covers) {
            if (unread.count(cover.entry)) continue;
            for (const features::PlaneCurve& curve : cover.border) rows.add(borders, curve, kCutClass, true, cover.entry, nullptr);
            area(cover.entry, cover.border.size(), message.covers);
        }
    }
    model::PayloadWriter payload;
    message.view.box = boxAround(picture.pieces);
    message.view.count = static_cast<std::int64_t>(picture.pieces.size());
    message.view.table = payload.add(table);
    message.borders = payload.add(borders);
    message.view.numbers = payload.add(numbers);
    message.view.timeMs = since(start);
    answer.payload = std::move(payload.bytes());
    message.timeMs = since(start);
    return answer;
}

} // namespace hc::drawing
