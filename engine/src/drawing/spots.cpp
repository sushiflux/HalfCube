// drawing.spots: where bodies are seen in a view.
//
// Places are tried that are spread over the faces of a body, each with a line of sight against the exact faces of everything in the view. From the ones where the body is
// the first thing met, those with the most of the same face around them are moved to the middle of what is seen of it: half way between the ends of the seen stretch
// across, then up and down, and again. A place is only answered when the line of sight at exactly that place meets the body first.
//
// A body of which nothing is found that way is called hidden. A piece much narrower than the body can escape the places that are tried.
#include "drawing/commands.hpp"
#include "drawing/entries.hpp"
#include "drawing/spots_rays.hpp"

#include "core/errors.hpp"
#include "core/workers.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <Standard_Failure.hxx>
#include <TopLoc_Location.hxx>
#include <gp_Ax3.hxx>
#include <gp_Trsf.hxx>

#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <exception>
#include <limits>
#include <map>
#include <memory>
#include <mutex>
#include <numbers>
#include <optional>
#include <string>
#include <utility>
#include <vector>

namespace hc::drawing {

namespace {

namespace err = protocol::err;

[[noreturn]] void bad(const inspect::InspectContext& context, const std::string& message) { throw EngineError(err::kBadMessage, context.what() + ": " + message); }

// Places tried on a body and at least on each of its faces; the same when none of them is seen, where a small face gets more, as it can be all that looks out, but
// all small ones together no more than kMostPlaces; and how many of the seen places are looked at closely.
constexpr std::size_t kPlaces = 200, kLeastPerFace = 3, kMorePlaces = 2000, kMorePerFace = 60, kMostPlaces = 6000, kClose = 4;
// So many seen places are held against all others; of a body with more of them, those on the faces with the most room.
constexpr std::size_t kMostSeen = 400;

// So far (mm) a body has to be seen around a place. On the common outline of bodies in line, rounding alone says which of them is met.
constexpr double kLeastRoom = 1e-3;

struct Place {
    double x = 0.0, y = 0.0;
};

struct Tried {
    Place at;
    std::optional<std::size_t> face;  // the face of the body that is seen there
};

// The i-th of evenly spread numbers between 0 and 1 (van der Corput), the same ones every time.
double spread(std::size_t i, std::size_t base) {
    double value = 0.0, part = 1.0;
    for (++i; i > 0; i /= base) value += static_cast<double>(i % base) * (part /= static_cast<double>(base));
    return value;
}

class Finder {
public:
    // faces: those of the body, box: around all of them.
    Finder(SightTools& tools, std::size_t entry, const std::vector<std::size_t>& faces, const Reach& box, const std::atomic<bool>& stop)
        : all_(tools.all()), faces_(faces), sight_(tools, entry, box), stop_(stop) {}

    std::optional<Place> find() {
        const std::size_t more = std::clamp(kMostPlaces / std::max<std::size_t>(faces_.size(), 1), kLeastPerFace, kMorePerFace);
        for (const auto& [places, least] : {std::pair{kPlaces, kLeastPerFace}, std::pair{kMorePlaces, more}}) {
            const std::vector<Tried> tried = tryPlaces(places, least);
            if (const auto found = best(tried)) return found;
            if (stop_) break;
        }
        return std::nullopt;
    }

private:
    std::optional<std::size_t> seenAt(const Place& p) {
        try {
            return sight_.seenAt(p.x, p.y);
        } catch (const Standard_Failure&) {
            return std::nullopt;  // a face the kernel cannot tell about might be in front
        }
    }

    // Spread over the faces of the body, the more the more room a face takes in the picture.
    std::vector<Tried> tryPlaces(std::size_t places, std::size_t least) {
        double room = 0.0;
        const auto roomOf = [&](std::size_t f) {
            const Reach& b = all_[f].box;
            return (b.high[0] - b.low[0]) * (b.high[1] - b.low[1]);
        };
        for (const std::size_t f : faces_) room += roomOf(f);
        std::vector<Tried> tried;
        for (const std::size_t f : faces_) {
            const auto share = room > 0.0 ? static_cast<std::size_t>(static_cast<double>(places) * roomOf(f) / room) : 0;
            const BRepAdaptor_Surface surface(all_[f].face, true);
            const double u0 = surface.FirstUParameter(), v0 = surface.FirstVParameter(), du = surface.LastUParameter() - u0, dv = surface.LastVParameter() - v0;
            BRepTopAdaptor_FClass2d inside(all_[f].face, 1e-6);
            // A face with a jagged border has many places beside it; the search on it ends all the same.
            const std::size_t wanted = std::max(least, share);
            for (std::size_t i = 0, found = 0; found < wanted && i < 8 * wanted; ++i) {
                if (stop_) return tried;
                const double u = u0 + du * spread(i, 2), v = v0 + dv * spread(i, 3);
                if (inside.Perform(gp_Pnt2d(u, v)) != TopAbs_IN) continue;
                ++found;
                const gp_Pnt p = surface.Value(u, v);
                const Place at{p.X(), p.Y()};
                tried.push_back({at, seenAt(at)});
            }
        }
        return tried;
    }

    // How far the same face is seen from a place on in a direction, at most `most`. Looked at in steps that double, so what is near is not jumped over.
    double seenFor(const Place& from, std::size_t face, double dx, double dy, double most) {
        const auto same = [&](double t) { return seenAt({from.x + dx * t, from.y + dy * t}) == face; };
        double good = 0.0, end = most;
        for (double t = most / 256.0;; t *= 2.0) {
            t = std::min(t, most);
            if (!same(t)) {
                end = t;
                break;
            }
            good = t;
            if (t >= most) return most;
        }
        for (int i = 0; i < 6; ++i) (same(0.5 * (good + end)) ? good : end) = 0.5 * (good + end);
        return good;
    }

    // The place in the middle of what is seen of the face around `at`, and how far it is from the end of that.
    std::pair<Place, double> middleFrom(Place at, std::size_t face) {
        const Reach& b = all_[face].box;
        const double wide = b.high[0] - b.low[0], high = b.high[1] - b.low[1], across = std::hypot(wide, high);
        for (int round = 0; round < 3 && !stop_; ++round) {
            const Place before = at;
            for (const auto& [dx, dy, most] : {std::array{1.0, 0.0, wide}, std::array{0.0, 1.0, high}}) {
                const double on = seenFor(at, face, dx, dy, most), back = seenFor(at, face, -dx, -dy, most);
                const Place middle{at.x + dx * 0.5 * (on - back), at.y + dy * 0.5 * (on - back)};
                if (seenAt(middle) == face) at = middle;
            }
            if (std::hypot(at.x - before.x, at.y - before.y) < 0.01 * across) break;
        }
        double room = across;
        for (int k = 0; k < 8; ++k) room = std::min(room, seenFor(at, face, std::cos(k * 0.25 * std::numbers::pi), std::sin(k * 0.25 * std::numbers::pi), room));
        return {at, room};
    }

    std::optional<Place> best(const std::vector<Tried>& tried) {
        struct Seen {
            const Tried* place;
            double room;  // to the nearest tried place where this face is not seen, or to the end of its box
        };
        std::vector<Seen> seen;
        for (const Tried& t : tried)
            if (t.face) seen.push_back({&t, std::min(all_[*t.face].box.high[0] - all_[*t.face].box.low[0], all_[*t.face].box.high[1] - all_[*t.face].box.low[1])});
        const auto roomier = [](const Seen& a, const Seen& b) { return a.room > b.room; };
        if (seen.size() > kMostSeen) {
            std::stable_sort(seen.begin(), seen.end(), roomier);
            seen.erase(seen.begin() + static_cast<std::ptrdiff_t>(kMostSeen), seen.end());
        }
        for (Seen& s : seen) {
            if (stop_) return std::nullopt;
            const Tried& t = *s.place;
            const Reach& b = all_[*t.face].box;
            s.room = std::min({t.at.x - b.low[0], b.high[0] - t.at.x, t.at.y - b.low[1], b.high[1] - t.at.y});
            for (const Tried& o : tried)
                if (o.face != t.face) s.room = std::min(s.room, std::hypot(o.at.x - t.at.x, o.at.y - t.at.y));
        }
        std::stable_sort(seen.begin(), seen.end(), roomier);
        std::vector<const Seen*> close;
        for (const Seen& s : seen) {
            if (close.size() == kClose) break;
            // Another place in the same room would end in the same middle.
            if (std::none_of(close.begin(), close.end(), [&](const Seen* c) { return c->place->face == s.place->face && std::hypot(c->place->at.x - s.place->at.x, c->place->at.y - s.place->at.y) < 2.0 * c->room; }))
                close.push_back(&s);
        }
        std::optional<Place> found;
        double most = kLeastRoom;
        for (const Seen* s : close) {
            const auto [at, room] = middleFrom(s->place->at, *s->place->face);
            if (room > most * (1.0 + 1e-6)) found = at, most = room;
        }
        return found;
    }

    const std::vector<SightFace>& all_;
    const std::vector<std::size_t>& faces_;
    Sight sight_;
    const std::atomic<bool>& stop_;
};

} // namespace

model::Answer<protocol::DrawingSpotsResult> spots(const protocol::DrawingSpotsCommand& command, const inspect::InspectContext& context) {
    if (command.bodies.empty()) bad(context, "bodies is empty.");
    const std::vector<Entry> entries = entriesOf(command.bodies, command.at, context);
    checkSight(command.towards, command.up, "the view", context);
    if (command.of.size() > protocol::kMaxDrawingBalloons)
        bad(context, "of has " + std::to_string(command.of.size()) + " entries; at most " + std::to_string(protocol::kMaxDrawingBalloons) + " are allowed.");
    for (const std::int64_t entry : command.of) checkEntry(entry, entries.size(), "of", context);

    const auto start = std::chrono::steady_clock::now();
    model::Answer<protocol::DrawingSpotsResult> answer;
    answer.message.revision = context.revision();

    const gp_Dir towards(command.towards.x, command.towards.y, command.towards.z), up(command.up.x, command.up.y, command.up.z);
    gp_Trsf view;
    view.SetTransformation(gp_Ax3(gp_Pnt(0.0, 0.0, 0.0), towards, up.Crossed(towards)));

    std::vector<SightFace> all;
    if (!command.of.empty())
        for (std::size_t i = 0; i < entries.size(); ++i) {
            if (!entries[i].solid()) continue;
            context.stopIfCancelled();
            // A body the kernel cannot read is not in the lines of the view either.
            const std::size_t before = all.size();
            try {
                addSightFaces(entries[i].shape().Moved(TopLoc_Location(view), false), i, all);
            } catch (const Standard_Failure&) {
                all.resize(before);
            }
        }

    // One piece of work per body, however often it is asked for.
    struct Asked {
        std::size_t entry = 0;
        std::vector<std::size_t> faces;
        Reach box;
        std::optional<Place> found;
    };
    std::vector<Asked> asked;
    std::map<std::int64_t, std::size_t> at;
    for (const std::int64_t entry : command.of)
        if (entries[static_cast<std::size_t>(entry)].solid() && at.try_emplace(entry, asked.size()).second) asked.push_back({static_cast<std::size_t>(entry), {}, {}, std::nullopt});
    for (std::size_t f = 0; f < all.size(); ++f)
        if (const auto of = at.find(static_cast<std::int64_t>(all[f].entry)); of != at.end()) {
            asked[of->second].faces.push_back(f);
            asked[of->second].box.add(all[f].box);
        }

    std::atomic<bool> stop{false};
    const auto look = [&] {
        if (context.cancelled() && context.cancelled()()) stop = true;
    };
    // One set of tools per thread, handed on from one body to the next.
    std::mutex free;
    std::vector<std::unique_ptr<SightTools>> tools;
    const auto work = [&](std::size_t i) {
        Asked& a = asked[i];
        if (stop || a.faces.empty()) return;
        try {
            std::unique_ptr<SightTools> mine;
            if (const std::lock_guard lock(free); !tools.empty()) {
                mine = std::move(tools.back());
                tools.pop_back();
            }
            if (!mine) mine = std::make_unique<SightTools>(all);
            a.found = Finder(*mine, a.entry, a.faces, a.box, stop).find();
            const std::lock_guard lock(free);
            tools.push_back(std::move(mine));
        } catch (const Standard_Failure&) {
            a.found.reset();
        } catch (const std::exception&) {
            a.found.reset();
        }
    };
    if (const std::size_t threads = workersFor(asked.size()); threads > 1) {
        runOnWorkers(asked.size(), threads, work, look);
    } else {
        for (std::size_t i = 0; i < asked.size() && !stop; ++i) look(), work(i);
    }
    context.stopIfCancelled();

    for (const std::int64_t entry : command.of) {
        const auto of = at.find(entry);
        if (of == at.end()) answer.message.spots.emplace_back(protocol::DrawingMissingSpot{});
        else if (const auto& found = asked[of->second].found) {
            protocol::DrawingSeenSpot spot;
            spot.u = found->x;
            spot.v = found->y;
            answer.message.spots.emplace_back(spot);
        } else {
            answer.message.spots.emplace_back(protocol::DrawingHiddenSpot{});
        }
    }
    answer.message.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
    return answer;
}

} // namespace hc::drawing
