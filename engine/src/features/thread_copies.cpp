#include "features/thread_copies.hpp"

#include "core/errors.hpp"
#include "features/body_operation.hpp"
#include "features/thread_ops.hpp"
#include "model/shape_tools.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <NCollection_IndexedMap.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <gp.hxx>
#include <gp_Ax1.hxx>
#include <gp_Cylinder.hxx>
#include <gp_Dir.hxx>
#include <gp_Lin.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>
#include <gp_XYZ.hxx>

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <map>
#include <memory>
#include <set>
#include <tuple>
#include <type_traits>
#include <unordered_map>
#include <utility>
#include <variant>

namespace hc::features::thread {

namespace {

// Two axes within this (mm) and this angle are one, two radii within the first are the same.
constexpr double kSamePlace = 1e-6;
constexpr double kSameAngle = 1e-6;

// ------------------------------------------------------------------------------------------------ names

// Whether a face of this name has the thread that was published for the face `of`: the same name, but for numbers of pieces `of` does not have.
bool isOn(const std::string& name, const std::string& of) {
    std::size_t i = 0, k = 0;
    while (i < name.size()) {
        if (k < of.size() && name[i] == of[k]) {
            ++i;
            ++k;
        } else if (name[i] == '#') {
            for (++i; i < name.size() && name[i] >= '0' && name[i] <= '9';) ++i;
        } else {
            return false;
        }
    }
    return k == of.size();
}

// The step that made a face, or the copy of it, as its name says.
std::string makerOf(const std::string& name) {
    const std::size_t copy = name.rfind('@');
    if (copy == std::string::npos) return name.substr(0, name.find(':'));
    const std::string word = name.substr(copy + 1);
    return word.substr(0, word.find_first_of(".#"));
}

// Threads by the names of their faces.
class ByFace {
public:
    ByFace() = default;
    explicit ByFace(const std::vector<FaceThread>& threads) {
        for (const FaceThread& t : threads) by_[withoutPieces(t.face)].push_back(&t);
    }
    // All of them: a stud has one at each end of the same face.
    template <class Use>
    void on(const std::string& face, const Use& use) const {
        if (by_.empty()) return;
        const auto it = by_.find(withoutPieces(face));
        if (it == by_.end()) return;
        for (const FaceThread* t : it->second)
            if (isOn(face, t->face)) use(*t);
    }

private:
    static std::string withoutPieces(const std::string& name) {
        std::string out;
        for (std::size_t i = 0; i < name.size();) {
            if (name[i] == '#')
                for (++i; i < name.size() && name[i] >= '0' && name[i] <= '9';) ++i;
            else out += name[i++];
        }
        return out;
    }
    std::unordered_map<std::string, std::vector<const FaceThread*>> by_;
};

// The threads of the steps before the running one, asked for by the names of faces.
class Published {
public:
    explicit Published(const StepContext& ctx) : ctx_(ctx) {
        for (const protocol::Feature& feature : ctx.document().timeline)
            std::visit(
                [&](const auto& f) {
                    using F = std::decay_t<decltype(f)>;
                    if constexpr (std::is_same_v<F, protocol::ThreadFeature>) steps_.push_back(&f);
                    if constexpr (std::is_same_v<F, protocol::HoleFeature>) any_ = any_ || f.thread.has_value();
                },
                feature);
        any_ = any_ || !steps_.empty();
    }

    bool any() const { return any_; }

    // use(step, thread) for every thread the face has, the one that was put on it last first: where two lie on each other the first counts.
    template <class Use>
    void on(const std::string& face, const Use& use) {
        for (auto it = steps_.rbegin(); it != steps_.rend(); ++it) {
            const protocol::ThreadFeature& f = **it;
            if (!isOn(face, f.face.face) || ctx_.failed(f.id)) continue;
            of(f.id).on(face, [&](const FaceThread& t) { use(f.id, t); });
        }
        const std::string maker = makerOf(face);
        of(maker).on(face, [&](const FaceThread& t) { use(maker, t); });
    }

private:
    const ByFace& of(const std::string& step) {
        const auto [it, fresh] = known_.try_emplace(step);
        if (fresh)
            if (const auto record = ctx_.step(step); record && record->data) it->second = ByFace(record->data->threads);
        return it->second;
    }

    const StepContext& ctx_;
    std::vector<const protocol::ThreadFeature*> steps_;
    std::map<std::string, ByFace> known_;
    bool any_ = false;
};

void addThreadsOf(const std::string& body, Published& published, const StepContext& ctx, std::vector<FaceThread>& out) {
    const std::optional<BodyState> state = ctx.body(body);
    if (!state) return;
    std::set<const FaceThread*> seen;
    const auto add = [&](const std::string& face) {
        published.on(face, [&](const std::string&, const FaceThread& t) {
            if (seen.insert(&t).second) out.push_back(t);
        });
    };
    for (const model::Named& face : state->shape.faces) {
        add(face.name);
        for (const std::string& name : face.absorbed) add(name);
    }
}

// ------------------------------------------------------------------------------------------------ places

// A part of an axis that has a thread around it.
struct Stretch {
    gp_Ax1 axis;
    double radius = 0.0;
    double from = 0.0, to = 0.0;  // along the axis, from <= to
};

struct Found {
    const FaceThread* thread = nullptr;
    Stretch at;
    std::string face;
    bool clipped = false;
};

std::optional<gp_Ax1> axisOf(const TopoDS_Face& face) {
    const BRepAdaptor_Surface surface(face, true);
    if (surface.GetType() != GeomAbs_Cylinder) return std::nullopt;
    return surface.Cylinder().Axis();
}

double along(const gp_Ax1& axis, const gp_Pnt& p) { return gp_Vec(axis.Location(), p).Dot(gp_Vec(axis.Direction())); }

bool isAround(const gp_Ax1& a, const gp_Ax1& b) {
    return a.Direction().IsParallel(b.Direction(), kSameAngle) && gp_Lin(a).Distance(b.Location()) <= kSamePlace * std::max(1.0, a.Location().Distance(b.Location()));
}

protocol::ThreadGeometry geometryOf(const std::string& body, const Found& found) {
    const FaceThread& t = *found.thread;
    const Stretch& at = found.at;
    const gp_Dir direction = t.back ? at.axis.Direction().Reversed() : at.axis.Direction();
    const gp_Pnt origin = at.axis.Location().Translated(gp_Vec(at.axis.Direction()) * (t.back ? at.to : at.from));
    protocol::ThreadGeometry g;
    g.face.body = body;
    g.face.face = found.face;
    g.origin = model::detail::vec3(origin.X(), origin.Y(), origin.Z());
    g.direction = model::detail::vec3(direction.X(), direction.Y(), direction.Z());
    g.length = at.to - at.from;
    g.faceDiameter = 2.0 * t.radius;
    g.majorDiameter = t.majorDiameter;
    g.minorDiameter = t.minorDiameter;
    g.pitch = t.pitch;
    g.internal = t.internal;
    if (found.clipped) g.clipped = true;
    return g;
}

// Where these threads are on the body, in their order.
std::vector<Found> threadsOn(const model::BodyShape& body, const std::vector<FaceThread>& threads) {
    struct Faces {
        std::vector<const model::Named*> all;
        std::size_t pieces = 0;  // those that have the name themselves and did not only take such a face up
    };
    const ByFace byFace(threads);
    std::vector<Faces> facesOf(threads.size());
    const auto sort = [&](const model::Named& face, const std::string& name, bool own) {
        byFace.on(name, [&](const FaceThread& t) {
            Faces& to = facesOf[static_cast<std::size_t>(&t - threads.data())];
            if (to.all.empty() || to.all.back() != &face) to.all.push_back(&face);
            if (own) ++to.pieces;
        });
    };
    for (const model::Named& face : body.faces) {
        sort(face, face.name, true);
        for (const std::string& name : face.absorbed) sort(face, name, false);
    }

    // The faces as they lie in the solid (as model::detail::faceInSolid, which looks through the whole body for one face).
    NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> inSolid;
    TopExp::MapShapes(body.shape, TopAbs_FACE, inSolid);

    std::vector<Found> out;
    for (std::size_t i = 0; i < threads.size(); ++i) {
        const FaceThread& t = threads[i];
        std::optional<Stretch> at;
        // Whether the surface is still the one the thread was made on: faces that became one have that of one of them. Pieces of the face that grew
        // together again have the same one.
        bool sure = true;
        std::string name;
        for (const model::Named* named : facesOf[i].all) {
            const int index = inSolid.FindIndex(named->shape);
            if (index <= 0) throw EngineError(protocol::err::kInternal, "The face " + named->name + " is no face of its body.");
            const TopoDS_Face face = TopoDS::Face(inSolid.FindKey(index));
            const std::optional<CylinderFace> cylinder = cylinderFace(face);
            const std::optional<gp_Ax1> axis = axisOf(face);
            if (!cylinder || !axis || cylinder->internal != t.internal || std::abs(cylinder->radius - t.radius) > kSamePlace) continue;
            if (at && !isAround(at->axis, *axis)) continue;
            if (!at) {
                at = Stretch{*axis, t.radius, 0.0, 0.0};
                at->from = at->to = along(*axis, cylinder->start);
                name = named->name;
            }
            sure = sure && std::all_of(named->absorbed.begin(), named->absorbed.end(), [&](const std::string& other) { return isOn(other, t.face); });
            const double a = along(at->axis, cylinder->start), b = along(at->axis, cylinder->start.Translated(gp_Vec(cylinder->direction) * cylinder->length));
            at->from = std::min({at->from, a, b});
            at->to = std::max({at->to, a, b});
        }
        if (!at || (t.length && !sure)) continue;
        bool clipped = false;
        if (t.length) {
            const double end = t.back ? t.from - *t.length : t.from + *t.length;
            clipped = t.back ? end < at->from - Precision::Confusion() : end > at->to + Precision::Confusion();
            at->from = std::max(at->from, std::min(t.from, end));
            at->to = std::min(at->to, std::max(t.from, end));
        }
        if (!(at->to - at->from > Precision::Confusion())) continue;
        // Several pieces go by the name they have in common.
        out.push_back({&t, *at, facesOf[i].pieces > 1 ? t.face : name, clipped});
    }
    return out;
}

// Leaves of `at` what has no thread yet; false when nothing is left.
bool takeAway(const Stretch& taken, Stretch& at) {
    if (!isAround(at.axis, taken.axis) || std::abs(at.radius - taken.radius) > kSamePlace) return true;
    const double offset = along(at.axis, taken.axis.Location());
    const double way = at.axis.Direction().Dot(taken.axis.Direction()) > 0.0 ? 1.0 : -1.0;
    const double a = offset + way * taken.from, b = offset + way * taken.to;
    const double from = std::min(a, b), to = std::max(a, b);
    if (to <= at.from || from >= at.to) return true;
    if (from <= at.from + kSamePlace) at.from = to;
    else if (to >= at.to - kSamePlace) at.to = from;
    return at.to - at.from > kSamePlace;
}

// The stretches that have a thread. A plate has hundreds of holes and only those around the same axis matter, so they are kept by where the axis passes
// the origin.
class Taken {
public:
    void add(const Stretch& s) { by_.emplace(placeOf(s.axis), std::pair{by_.size(), s}); }
    // Leaves of `at` what is free; false when nothing is left.
    bool freeOf(Stretch& at) const {
        const double x = placeOf(at.axis), near = 0.01 + 1e-5 * at.axis.Location().Distance(gp::Origin());
        std::map<std::size_t, const Stretch*> there;  // in the order they came
        for (auto it = by_.lower_bound(x - near); it != by_.end() && it->first <= x + near; ++it) there.emplace(it->second.first, &it->second.second);
        return std::all_of(there.begin(), there.end(), [&](const auto& entry) { return takeAway(*entry.second, at); });
    }

private:
    // One number for the point of the axis next to the origin, whichever way the axis runs; all three coordinates count, so that rows of holes differ.
    static double placeOf(const gp_Ax1& axis) {
        const gp_XYZ d = axis.Direction().XYZ(), foot = axis.Location().XYZ() - d * axis.Location().XYZ().Dot(d);
        return foot.X() + 0.7 * foot.Y() + 0.4 * foot.Z();
    }
    std::multimap<double, std::pair<std::size_t, Stretch>> by_;
};

} // namespace

FaceThread faceThreadOf(std::string name, const TopoDS_Face& face, const protocol::ThreadGeometry& geometry, std::optional<double> length) {
    FaceThread t;
    t.face = std::move(name);
    t.radius = geometry.faceDiameter / 2.0;
    t.majorDiameter = geometry.majorDiameter;
    t.minorDiameter = geometry.minorDiameter;
    t.pitch = geometry.pitch;
    t.internal = geometry.internal;
    t.length = length;
    if (const std::optional<gp_Ax1> axis = axisOf(face)) {
        t.from = along(*axis, gp_Pnt(geometry.origin.x, geometry.origin.y, geometry.origin.z));
        t.back = gp_Dir(geometry.direction.x, geometry.direction.y, geometry.direction.z).Dot(axis->Direction()) < 0.0;
    }
    return t;
}

std::string ThreadsBefore::key() const {
    std::string out;
    const auto add = [&](const char* what, const std::vector<FaceThread>& threads) {
        for (const FaceThread& t : threads) {
            out += std::string(out.empty() ? "" : "\n") + what + " " + t.face;
            for (const double v : {t.radius, t.majorDiameter, t.minorDiameter, t.pitch, t.from, t.length.value_or(0.0)}) out += " " + exactNumber(v);
            out += std::string(t.internal ? " in" : " out") + (t.back ? " back" : "") + (t.modelled ? " modelled" : "");
        }
    };
    add("thread", copied);
    add("there", targets);
    return out;
}

ThreadsBefore threadsBefore(const std::string& source, const std::vector<std::string>& objects, const std::vector<std::string>& targets, const StepContext& ctx) {
    ThreadsBefore out;
    Published published(ctx);
    if (!published.any()) return out;
    for (const std::string& object : objects) {
        if (source == "bodies") {
            addThreadsOf(object, published, ctx, out.copied);
        } else if (const auto* tool = ctx.data<ToolBodyData>(object)) {
            // Only what the step itself made: a thread another step put on the hole later is not copied with it.
            out.copied.insert(out.copied.end(), tool->threads.begin(), tool->threads.end());
        }
    }
    if (out.copied.empty()) return out;
    for (const std::string& target : targets) addThreadsOf(target, published, ctx, out.targets);
    return out;
}

void reportCopies(StepOutcome& out, const ThreadsBefore& before, const std::vector<std::string>& words, const StepContext& ctx) {
    if (before.copied.empty() || (out.status.state != "ok" && out.status.state != "warning")) return;
    std::vector<FaceThread> copies;
    copies.reserve(before.copied.size() * words.size());
    for (const std::string& word : words)
        for (const FaceThread& t : before.copied) {
            copies.push_back(t);
            copies.back().face += "@" + word;
        }

    std::vector<protocol::ThreadGeometry> reported;
    try {
        for (const auto& [id, shape] : out.bodies) {
            Taken taken;
            if (!before.targets.empty())
                if (const auto was = ctx.body(id))
                    for (const Found& there : threadsOn(was->shape, before.targets)) taken.add(there.at);
            for (Found& copy : threadsOn(shape, copies)) {
                if (!taken.freeOf(copy.at)) continue;
                taken.add(copy.at);
                if (!copy.thread->modelled) reported.push_back(geometryOf(id, copy));
            }
        }
    } catch (const Standard_Failure&) {
        // The kernel could not read a face: the bodies are right without a word about their threads.
        reported.clear();
    }
    if (!reported.empty()) out.status.threads = std::move(reported);

    // For later steps, by the names the copies have.
    std::shared_ptr<StepData> data;
    if (const auto* tool = dynamic_cast<const ToolBodyData*>(out.data.get())) data = std::make_shared<ToolBodyData>(*tool);
    else data = std::make_shared<StepData>();
    data->threads = std::move(copies);
    out.data = std::move(data);
}

namespace {

bool isSame(const protocol::ThreadGeometry& a, const protocol::ThreadGeometry& b) {
    const auto near = [](const protocol::Vec3& p, const protocol::Vec3& q) {
        return std::max({std::abs(p.x - q.x), std::abs(p.y - q.y), std::abs(p.z - q.z)}) <= kSamePlace;
    };
    return a.face.body == b.face.body && near(a.origin, b.origin) && near(a.direction, b.direction) && std::abs(a.length - b.length) <= kSamePlace;
}

} // namespace

std::map<std::string, std::vector<protocol::ThreadGeometry>> threadsMoved(const std::vector<std::string>& bodies, const StepContext& ctx) {
    std::map<std::string, std::vector<protocol::ThreadGeometry>> out;
    Published published(ctx);
    if (!published.any()) return out;

    // The threads there are, by step: those of thread steps before the others, the last one first, then in the order of the timeline.
    struct Own {
        const std::vector<protocol::ThreadGeometry>* reported = nullptr;
        std::size_t rank = 0;
        std::vector<std::pair<std::size_t, protocol::ThreadGeometry>> now;  // with the place in the list of the step
    };
    std::map<std::string, Own> steps;
    const auto& timeline = ctx.document().timeline;
    for (std::size_t i = 0; i < timeline.size(); ++i) {
        const std::string& id = idOf(timeline[i]);
        const std::optional<StepRecord> record = ctx.step(id);
        if (!record || ctx.failed(id)) continue;
        if (!record->data || !record->status.threads) continue;
        const std::vector<FaceThread>& made = record->data->threads;
        if (std::all_of(made.begin(), made.end(), [](const FaceThread& t) { return t.modelled; })) continue;
        steps[id] = Own{&*record->status.threads, std::holds_alternative<protocol::ThreadFeature>(timeline[i]) ? timeline.size() - i : timeline.size() + i, {}};
    }
    if (steps.empty()) return out;

    for (const std::string& id : bodies) {
        const std::optional<BodyState> state = ctx.body(id);
        if (!state) continue;
        struct Entry {
            std::size_t rank, place;
            const FaceThread* thread;
            std::string step;
        };
        std::vector<Entry> entries;
        std::set<const FaceThread*> seen;
        const auto add = [&](const std::string& face) {
            published.on(face, [&](const std::string& step, const FaceThread& t) {
                if (!seen.insert(&t).second) return;
                const auto own = steps.find(step);
                const std::vector<FaceThread>& made = ctx.step(step)->data->threads;
                // A step with modelled threads only is asked for the room they take.
                entries.push_back({own == steps.end() ? 0 : own->second.rank, static_cast<std::size_t>(&t - made.data()), &t, step});
            });
        };
        for (const model::Named& face : state->shape.faces) {
            add(face.name);
            for (const std::string& name : face.absorbed) add(name);
        }
        if (entries.empty()) continue;
        std::sort(entries.begin(), entries.end(), [](const Entry& a, const Entry& b) { return std::tie(a.rank, a.step, a.place) < std::tie(b.rank, b.step, b.place); });
        std::vector<FaceThread> threads;
        for (const Entry& e : entries) threads.push_back(*e.thread);

        Taken taken;
        for (Found& found : threadsOn(state->shape, threads)) {
            if (!taken.freeOf(found.at)) continue;
            taken.add(found.at);
            const Entry& e = entries[static_cast<std::size_t>(found.thread - threads.data())];
            if (const auto own = steps.find(e.step); own != steps.end() && !e.thread->modelled) own->second.now.emplace_back(e.place, geometryOf(id, found));
        }
    }

    for (auto& [id, own] : steps) {
        std::stable_sort(own.now.begin(), own.now.end(), [](const auto& a, const auto& b) { return a.first < b.first; });
        const std::vector<protocol::ThreadGeometry>& was = *own.reported;
        if (own.now.size() == was.size() && std::equal(was.begin(), was.end(), own.now.begin(), [](const auto& a, const auto& b) { return isSame(a, b.second); })) continue;
        std::vector<protocol::ThreadGeometry>& now = out[id];
        for (auto& entry : own.now) now.push_back(std::move(entry.second));
    }
    return out;
}

} // namespace hc::features::thread
