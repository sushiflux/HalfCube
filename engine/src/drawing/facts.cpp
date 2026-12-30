// drawing.facts: what of a body can be measured.
//
// Everything is read from the exact faces as they are now, never from the steps that made them, so a body from a STEP file gives the same answer as one drawn here.
// Each face goes into exactly one of these groups, and what fits none of them is named as unexplained:
//   flat across an axis          a level, and the place of the openings cut into it
//   round along an axis          a round hole or pin when the faces on that cylinder go more than half of the way around, otherwise a rounded corner; the corners
//                                of an opening belong to the opening
//   anything else                unexplained
#include "drawing/anchors_reach.hpp"
#include "drawing/anchors_shapes.hpp"
#include "drawing/commands.hpp"
#include "drawing/facts_borders.hpp"
#include "drawing/facts_depth.hpp"

#include "core/errors.hpp"
#include "model/shape_tools.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepTools.hxx>
#include <BRepTools_WireExplorer.hxx>
#include <BRep_Tool.hxx>
#include <NCollection_DataMap.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Cylinder.hxx>
#include <gp_Lin.hxx>
#include <gp_Pln.hxx>

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <functional>
#include <map>
#include <numbers>
#include <numeric>
#include <optional>
#include <set>
#include <string>
#include <string_view>
#include <tuple>
#include <utility>
#include <vector>

namespace hc::drawing {

namespace {

constexpr double kPi = std::numbers::pi;
constexpr std::array<const char*, 3> kAxes{"x", "y", "z"};
// A direction lies along an axis when the sine of the angle between them is below this: 0.002 mm over two metres, less than a drawing shows.
constexpr double kAlong = 1e-6;
constexpr std::size_t kMost = protocol::kMaxDrawingFacts;

std::size_t at(int axis) { return static_cast<std::size_t>(axis); }

int axisOf(const gp_Dir& d) {
    for (int a = 0; a < 3; ++a)
        if (std::hypot(d.Coord((a + 1) % 3 + 1), d.Coord((a + 2) % 3 + 1)) <= kAlong) return a;
    return -1;
}

protocol::Vec3 vec(const std::array<double, 3>& p) { return drawing::vec(gp_XYZ(p[0], p[1], p[2])); }

// The place in the list of the different values, where values within kSamePlace of the smallest of a group are the same one.
std::vector<std::size_t> groupsOf(const std::vector<double>& values) {
    std::vector<std::size_t> order(values.size()), group(values.size());
    std::iota(order.begin(), order.end(), std::size_t{0});
    std::stable_sort(order.begin(), order.end(), [&](std::size_t a, std::size_t b) { return values[a] < values[b]; });
    std::size_t current = 0;
    for (std::size_t i = 0, first = 0; i < order.size(); ++i) {
        if (values[order[i]] - values[order[first]] > kSamePlace) ++current, first = i;
        group[order[i]] = current;
    }
    return group;
}

// Positions for the order of a list: a difference in the last digits must not decide it.
std::array<long long, 3> orderOf(const std::array<double, 3>& p) { return {std::llround(p[0] / kSamePlace), std::llround(p[1] / kSamePlace), std::llround(p[2] / kSamePlace)}; }

struct Flat {
    TopoDS_Face face;
    const std::string* name = nullptr;
    int axis = 0;
    double at = 0.0;
    gp_Pnt onFace;
    gp_Dir outward;
};

struct Bore {
    TopoDS_Face face;
    const std::string* name = nullptr;
    int axis = 0;
    std::array<double, 3> center{};  // of its axis; along it, the lower end
    double high = 0.0;               // the upper end
    double radius = 0.0;
    bool inside = false;
    double from = 0.0, angle = 0.0;  // the part of the turn it covers, counter-clockwise about the axis of the body
};

struct Opening {
    protocol::DrawingOpening fact;
    std::array<double, 3> min{}, max{};
    int axis = 0;
    bool high = false;
};

class Reader {
public:
    Reader(const inspect::BuiltBody& body, const inspect::InspectContext& context) : body_(body), shape_(*body.shape), context_(context) {}

    protocol::DrawingFactsResult read() {
        out_.body = body_.id;
        out_.meshKey = body_.meshKey();
        out_.revision = context_.revision();
        out_.complete = true;
        sortFaces();
        const Reach reach = reachOf(shape_.shape, stop());
        if (!reach.empty()) out_.min = vec(reach.low), out_.max = vec(reach.high);
        levels(reach);
        openings();
        roundsAndCorners();
        for (const auto& [kind, names] : open_) {
            protocol::DrawingUnexplained u;
            u.surface = kSurfaces[kind];
            u.count = static_cast<std::int64_t>(names.size());
            u.faces = names;
            limit(u.faces);
            out_.unexplained.push_back(std::move(u));
        }
        return std::move(out_);
    }

private:
    // The words of the protocol, in its order.
    enum Surface : std::size_t { kPlane, kCylinder, kCone, kSphere, kTorus, kFreeform };
    static constexpr std::array<const char*, 6> kSurfaces{"plane", "cylinder", "cone", "sphere", "torus", "freeform"};

    std::function<void()> stop() const {
        return [this] { context_.stopIfCancelled(); };
    }

    template <class T>
    void limit(std::vector<T>& list) {
        if (list.size() <= kMost) return;
        list.erase(list.begin() + static_cast<std::ptrdiff_t>(kMost), list.end());
        out_.complete = false;
    }

    const std::string& nameOf(const TopoDS_Edge& edge) const {
        const std::string* const* name = edgeNames_.Seek(edge);
        if (!name) throw EngineError(protocol::err::kInternal, context_.what() + ": body " + body_.id + " has an edge without a name.");
        return **name;
    }

    protocol::DrawingFactEdge factOf(const TopoDS_Edge& edge) const {
        protocol::DrawingFactEdge fact;
        fact.edge = nameOf(edge);
        fact.shape = shapeOf(edge);
        return fact;
    }

    void sortFaces() {
        for (const model::Named& e : shape_.edges) edgeNames_.Bind(e.shape, &e.name);
        model::detail::ShapeMap inSolid;
        TopExp::MapShapes(shape_.shape, TopAbs_FACE, inSolid);
        out_.faceCount = inSolid.Extent();
        std::size_t read = 0;
        for (const model::Named& named : shape_.faces) {
            if (read++ == protocol::kMaxDrawingFaces) {
                out_.complete = false;
                break;
            }
            context_.stopIfCancelled();
            const int index = inSolid.FindIndex(named.shape);
            if (index <= 0) throw EngineError(protocol::err::kInternal, context_.what() + ": body " + body_.id + " has no face " + named.name + ".");
            const TopoDS_Face face = TopoDS::Face(inSolid.FindKey(index));
            const BRepAdaptor_Surface surface(face, true);
            switch (surface.GetType()) {
            case GeomAbs_Plane: flat(face, named.name, surface); break;
            case GeomAbs_Cylinder: bore(face, named.name, surface); break;
            case GeomAbs_Cone: open_[kCone].push_back(named.name); break;
            case GeomAbs_Sphere: open_[kSphere].push_back(named.name); break;
            case GeomAbs_Torus: open_[kTorus].push_back(named.name); break;
            default: open_[kFreeform].push_back(named.name);
            }
        }
    }

    void flat(const TopoDS_Face& face, const std::string& name, const BRepAdaptor_Surface& surface) {
        Flat f{face, &name, 0, 0.0, {}, model::detail::outwardNormal(face, surface.Plane())};
        f.axis = axisOf(f.outward);
        if (f.axis < 0) {
            open_[kPlane].push_back(name);
            return;
        }
        // In the middle of the face, not where the plane has its origin: that may lie far away, and a plane may be off its axis by a hair.
        f.onFace = surface.Value(0.5 * (surface.FirstUParameter() + surface.LastUParameter()), 0.5 * (surface.FirstVParameter() + surface.LastVParameter()));
        f.at = f.onFace.Coord(f.axis + 1);
        flats_.push_back(f);
    }

    void bore(const TopoDS_Face& face, const std::string& name, const BRepAdaptor_Surface& surface) {
        const gp_Cylinder cylinder = surface.Cylinder();
        const gp_Dir direction = cylinder.Axis().Direction();
        Bore b;
        b.axis = axisOf(direction);
        if (b.axis < 0) {
            open_[kCylinder].push_back(name);
            return;
        }
        b.face = face;
        b.name = &name;
        b.radius = cylinder.Radius();
        const Reach reach = reachOf(face, stop());
        const double low = reach.low[at(b.axis)];
        b.high = reach.high[at(b.axis)];
        const gp_Pnt o = cylinder.Location();
        const double along = (0.5 * (low + b.high) - o.Coord(b.axis + 1)) * (direction.Coord(b.axis + 1) > 0.0 ? 1.0 : -1.0);
        for (int a = 0; a < 3; ++a) b.center[at(a)] = a == b.axis ? low : o.Coord(a + 1) + direction.Coord(a + 1) * along;
        // The surface itself looks away from the axis when its frame is right-handed.
        b.inside = cylinder.Position().Direct() == (face.Orientation() == TopAbs_REVERSED);
        const int e1 = (b.axis + 1) % 3 + 1, e2 = (b.axis + 2) % 3 + 1;
        const gp_Dir x = cylinder.Position().XDirection(), y = cylinder.Position().YDirection();
        const bool counterClockwise = x.Coord(e1) * y.Coord(e2) - x.Coord(e2) * y.Coord(e1) > 0.0;
        const double start = std::atan2(x.Coord(e2), x.Coord(e1));
        b.angle = std::min(surface.LastUParameter() - surface.FirstUParameter(), 2.0 * kPi);
        b.from = counterClockwise ? start + surface.FirstUParameter() : start - surface.LastUParameter();
        bores_.push_back(b);
    }

    void levels(const Reach& reach) {
        // The ends of the body come first, then the faces, axis by axis.
        for (int axis = 0; axis < 3; ++axis) {
            std::vector<double> places;
            std::vector<const Flat*> faces;
            if (!reach.empty()) places = {reach.low[at(axis)], reach.high[at(axis)]};
            const std::size_t ends = places.size();
            for (const Flat& f : flats_)
                if (f.axis == axis) places.push_back(f.at), faces.push_back(&f);
            const std::vector<std::size_t> group = groupsOf(places);
            std::map<std::size_t, std::vector<const Flat*>> levels;
            std::map<std::size_t, double> where;
            for (std::size_t i = 0; i < places.size(); ++i) {
                std::vector<const Flat*>& level = levels[group[i]];
                if (i >= ends) level.push_back(faces[i - ends]);
                // What the faces say counts more than where the search for the ends of the body stopped.
                if (i < ends || level.size() == 1) where[group[i]] = places[i];
            }
            for (const auto& [g, on] : levels) {
                context_.stopIfCancelled();
                if (out_.levels.size() == kMost) {
                    out_.complete = false;
                    return;
                }
                protocol::DrawingLevel level;
                level.axis = kAxes[at(axis)];
                level.at = where[g];
                for (const Flat* f : on) level.faces.push_back(*f->name);
                limit(level.faces);
                level.edges = straightEdges(on);
                out_.levels.push_back(std::move(level));
            }
        }
    }

    // The straight edges of flat faces that lie along an axis, each once. Where there are more than an answer may name, those at the outside of a face stay.
    std::vector<protocol::DrawingFactEdge> straightEdges(const std::vector<const Flat*>& faces) {
        std::vector<std::pair<TopoDS_Edge, bool>> edges;
        model::detail::ShapeMap seen;
        for (const Flat* f : faces) {
            const TopoDS_Wire outer = BRepTools::OuterWire(f->face);
            for (TopExp_Explorer w(f->face, TopAbs_WIRE); w.More(); w.Next()) {
                const bool outside = w.Current().IsSame(outer);
                for (TopExp_Explorer e(w.Current(), TopAbs_EDGE); e.More(); e.Next()) {
                    const TopoDS_Edge edge = TopoDS::Edge(e.Current());
                    if (BRep_Tool::Degenerated(edge) || seen.Contains(edge)) continue;
                    const BRepAdaptor_Curve curve(edge);
                    if (curve.GetType() != GeomAbs_Line || axisOf(curve.Line().Direction()) < 0) continue;
                    seen.Add(edge);
                    edges.emplace_back(edge, outside);
                }
            }
        }
        if (edges.size() > kMost) std::stable_partition(edges.begin(), edges.end(), [](const auto& e) { return e.second; });
        limit(edges);
        std::vector<protocol::DrawingFactEdge> out;
        for (const auto& [edge, outside] : edges) out.push_back(factOf(edge));
        return out;
    }

    // The edges of a border, one behind the other.
    static std::vector<TopoDS_Edge> bordersOf(const TopoDS_Shape& wire, const TopoDS_Face& face) {
        std::vector<TopoDS_Edge> walked, all;
        for (BRepTools_WireExplorer w(TopoDS::Wire(wire), face); w.More(); w.Next()) walked.push_back(w.Current());
        for (TopExp_Explorer e(wire, TopAbs_EDGE); e.More(); e.Next()) all.push_back(TopoDS::Edge(e.Current()));
        // The walk ends early where a border is not closed exactly; then the edges come as the wire lists them rather than not at all.
        return walked.size() == all.size() ? walked : all;
    }

    void openings() {
        std::vector<Opening> found;
        std::optional<model::detail::AncestorMap> facesAt;
        for (const Flat& f : flats_) {
            context_.stopIfCancelled();
            const TopoDS_Wire outer = BRepTools::OuterWire(f.face);
            for (TopExp_Explorer w(f.face, TopAbs_WIRE); w.More(); w.Next()) {
                if (w.Current().IsSame(outer)) continue;
                if (!facesAt) TopExp::MapShapesAndAncestors(shape_.shape, TopAbs_EDGE, TopAbs_FACE, facesAt.emplace());
                context_.stopIfCancelled();
                std::size_t down = 0, count = 0;
                for (TopExp_Explorer e(w.Current(), TopAbs_EDGE); e.More(); e.Next(), ++count)
                    if (behind(TopoDS::Edge(e.Current()), f, *facesAt) == Beyond::Down) ++down;
                // Something that stands on the face, or a line drawn on it, leaves no hole.
                if (down == 0) continue;
                found.push_back(opening(f, w.Current(), down == count));
            }
        }
        std::stable_sort(found.begin(), found.end(), [](const Opening& a, const Opening& b) {
            return std::tuple(a.axis, orderOf(a.min), std::string_view(a.fact.face)) < std::tuple(b.axis, orderOf(b.min), std::string_view(b.fact.face));
        });
        limit(found);
        std::optional<DepthFinder> depth;
        for (Opening& o : found) {
            context_.stopIfCancelled();
            if (!depth) depth.emplace(shape_.shape, stop());
            const gp_Pnt middle(0.5 * (o.min[0] + o.max[0]), 0.5 * (o.min[1] + o.max[1]), 0.5 * (o.min[2] + o.max[2]));
            o.fact.depth = depth->behind(middle, o.axis, o.high);
            out_.openings.push_back(std::move(o.fact));
        }
    }

    static Beyond behind(const TopoDS_Edge& edge, const Flat& f, const model::detail::AncestorMap& facesAt) {
        if (const NCollection_List<TopoDS_Shape>* faces = facesAt.Seek(edge))
            for (const TopoDS_Shape& next : *faces)
                if (!next.IsSame(f.face)) return beyond(edge, f.onFace, f.outward, TopoDS::Face(next));
        return Beyond::Level;
    }

    // whole: every edge of the border leads down; otherwise part of it is the foot of something that stands there, and the opening has no form of its own.
    Opening opening(const Flat& f, const TopoDS_Shape& wire, bool whole) {
        const std::vector<TopoDS_Edge> border = bordersOf(wire, f.face);
        for (const TopoDS_Edge& e : border) inOpening_.Add(e);
        const Reach reach = reachOf(wire, stop());
        Opening o;
        o.axis = f.axis;
        o.high = f.outward.Coord(f.axis + 1) > 0.0;
        o.min = reach.low;
        o.max = reach.high;
        o.fact.face = *f.name;
        o.fact.axis = kAxes[at(f.axis)];
        o.fact.looks = o.high ? "high" : "low";
        o.fact.min = vec(o.min);
        o.fact.max = vec(o.max);
        const BorderForm form = whole ? formOf(border, f.axis) : BorderForm{};
        o.fact.form = form.form;
        o.fact.radius = form.radius;
        for (const TopoDS_Edge& e : border) {
            if (o.fact.edges.size() == kMost) {
                out_.complete = false;
                break;
            }
            o.fact.edges.push_back(factOf(e));
        }
        return o;
    }

    // The circles and arcs of round faces, each once.
    std::vector<protocol::DrawingFactEdge> circlesOf(const std::vector<const Bore*>& faces) {
        std::vector<protocol::DrawingFactEdge> out;
        model::detail::ShapeMap seen;
        for (const Bore* b : faces)
            for (TopExp_Explorer e(b->face, TopAbs_EDGE); e.More(); e.Next()) {
                const TopoDS_Edge edge = TopoDS::Edge(e.Current());
                if (BRep_Tool::Degenerated(edge) || seen.Contains(edge) || BRepAdaptor_Curve(edge).GetType() != GeomAbs_Circle) continue;
                seen.Add(edge);
                out.push_back(factOf(edge));
            }
        limit(out);
        return out;
    }

    // Whether round faces on one cylinder go more than half of the way around it together; a stretch two of them share counts once.
    static bool moreThanHalf(const std::vector<const Bore*>& faces) {
        std::vector<std::pair<double, double>> parts;
        for (const Bore* b : faces) {
            const double from = b->from - 2.0 * kPi * std::floor(b->from / (2.0 * kPi)), to = from + b->angle;
            parts.emplace_back(from, std::min(to, 2.0 * kPi));
            if (to > 2.0 * kPi) parts.emplace_back(0.0, to - 2.0 * kPi);
        }
        std::sort(parts.begin(), parts.end());
        double covered = 0.0, end = 0.0;
        for (const auto& [from, to] : parts) {
            covered += std::max(0.0, to - std::max(from, end));
            end = std::max(end, to);
        }
        return covered > kPi + 1e-6;
    }

    void roundsAndCorners() {
        const auto group = [&](auto&& value) {
            std::vector<double> values;
            for (const Bore& b : bores_) values.push_back(value(b));
            return groupsOf(values);
        };
        const auto first = group([](const Bore& b) { return b.center[at((b.axis + 1) % 3)]; });
        const auto second = group([](const Bore& b) { return b.center[at((b.axis + 2) % 3)]; });
        const auto radius = group([](const Bore& b) { return b.radius; });
        std::map<std::tuple<int, std::size_t, std::size_t, std::size_t, bool>, std::vector<const Bore*>> cylinders;
        for (std::size_t i = 0; i < bores_.size(); ++i) cylinders[{bores_[i].axis, first[i], second[i], radius[i], bores_[i].inside}].push_back(&bores_[i]);
        struct Round {
            std::vector<const Bore*> faces;  // in the order of the body
            double low = 0.0, high = 0.0;
        };
        std::vector<Round> rounds;
        std::vector<const Bore*> corners;
        for (auto& [key, faces] : cylinders) {
            context_.stopIfCancelled();
            // Two holes behind each other on one axis are two; faces that touch or overlap along the axis are one, also where a hole ends at a slope and its halves
            // are of different length.
            const std::size_t along = at(std::get<0>(key));
            std::vector<const Bore*> order = faces;
            std::stable_sort(order.begin(), order.end(), [&](const Bore* a, const Bore* b) { return a->center[along] < b->center[along]; });
            for (std::size_t i = 0; i < order.size();) {
                Round round{{}, order[i]->center[along], order[i]->high};
                for (; i < order.size() && order[i]->center[along] <= round.high + kSamePlace; ++i) {
                    round.faces.push_back(order[i]);
                    round.high = std::max(round.high, order[i]->high);
                }
                std::sort(round.faces.begin(), round.faces.end());  // by their place in bores_
                if (moreThanHalf(round.faces)) rounds.push_back(std::move(round));
                else corners.insert(corners.end(), round.faces.begin(), round.faces.end());
            }
        }
        const auto place = [](const Bore& b) { return std::tuple(b.axis, orderOf(b.center), std::llround(b.radius / kSamePlace), std::string_view(*b.name)); };
        const auto lowest = [](const Round& r) {
            return *std::min_element(r.faces.begin(), r.faces.end(), [](const Bore* a, const Bore* b) { return a->center[at(a->axis)] < b->center[at(b->axis)]; });
        };
        std::sort(rounds.begin(), rounds.end(), [&](const Round& a, const Round& b) { return place(*lowest(a)) < place(*lowest(b)); });
        limit(rounds);
        for (const Round& r : rounds) {
            context_.stopIfCancelled();
            const Bore& b = *lowest(r);
            protocol::DrawingRound fact;
            fact.axis = kAxes[at(b.axis)];
            fact.center = vec(b.center);
            fact.length = r.high - r.low;
            fact.radius = b.radius;
            fact.inside = b.inside;
            for (const Bore* f : r.faces) fact.faces.push_back(*f->name);
            limit(fact.faces);
            fact.edges = circlesOf(r.faces);
            out_.rounds.push_back(std::move(fact));
        }
        std::erase_if(corners, [&](const Bore* b) {
            for (TopExp_Explorer e(b->face, TopAbs_EDGE); e.More(); e.Next())
                if (inOpening_.Contains(e.Current()) && BRepAdaptor_Curve(TopoDS::Edge(e.Current())).GetType() == GeomAbs_Circle) return true;
            return false;
        });
        std::sort(corners.begin(), corners.end(), [&](const Bore* a, const Bore* b) { return place(*a) < place(*b); });
        limit(corners);
        for (const Bore* b : corners) {
            context_.stopIfCancelled();
            protocol::DrawingCorner fact;
            fact.axis = kAxes[at(b->axis)];
            fact.center = vec(b->center);
            fact.radius = b->radius;
            fact.inside = b->inside;
            fact.face = *b->name;
            fact.edges = circlesOf({b});
            out_.corners.push_back(std::move(fact));
        }
    }

    const inspect::BuiltBody& body_;
    const model::BodyShape& shape_;
    const inspect::InspectContext& context_;
    protocol::DrawingFactsResult out_;
    NCollection_DataMap<TopoDS_Shape, const std::string*, TopTools_ShapeMapHasher> edgeNames_;
    std::vector<Flat> flats_;
    std::vector<Bore> bores_;
    std::map<Surface, std::vector<std::string>> open_;
    model::detail::ShapeMap inOpening_;  // the edges of every border found, also of those beyond the limit of the answer
};

} // namespace

model::Answer<protocol::DrawingFactsResult> facts(const protocol::DrawingFactsCommand& command, const inspect::InspectContext& context) {
    const auto begin = std::chrono::steady_clock::now();
    const inspect::BuiltBody& body = context.solid(command.body);
    model::Answer<protocol::DrawingFactsResult> answer;
    answer.message = Reader(body, context).read();
    answer.message.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - begin).count();
    return answer;
}

} // namespace hc::drawing
