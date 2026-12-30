#include "drawing/parts_size.hpp"

#include "drawing/anchors_reach.hpp"
#include "model/shape_tools.hpp"

#include <TopLoc_Location.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax3.hxx>
#include <gp_Cone.hxx>
#include <gp_Cylinder.hxx>
#include <gp_Elips.hxx>
#include <gp_Lin.hxx>
#include <gp_Pln.hxx>
#include <gp_Sphere.hxx>
#include <gp_Torus.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <numbers>
#include <vector>

namespace hc::drawing {

namespace {

constexpr double kPi = std::numbers::pi;
// Directions whose sine differs by less are the same one: 0.002 mm over two metres.
constexpr double kSameWay = 1e-6;
// A part cut from flat stock is the material behind its largest flat side: it fills at least the first share of the space there, where a wedge that lies on that side
// fills half of it, and holds at most the second. What holds more, as a post with rounded edges does, has to fill the third share of its box.
constexpr double kFilled = 0.55, kBehind = 1.3, kFilledBox = 0.6;
// So many flat sides, and directions of edges on each, are tried as the way a board lies.
constexpr std::size_t kSides = 6, kWays = 4, kAxes = 3;

bool sameLine(const gp_Dir& a, const gp_Dir& b) { return a.XYZ().Crossed(b.XYZ()).Modulus() <= kSameWay; }

struct Extents {
    std::array<double, 3> low{}, high{};
    double along(std::size_t a) const { return high[a] - low[a]; }
};

// How far the body reaches in a frame of its own: x, y and the main direction of the frame.
std::optional<Extents> extentsIn(const PartForm& form, const gp_Ax3& frame, const std::function<void()>& checkpoint) {
    gp_Trsf into;
    into.SetTransformation(frame);
    const Reach reach = reachOf(form.shape.Moved(TopLoc_Location(into), false), checkpoint);
    if (reach.empty()) return std::nullopt;
    return Extents{reach.low, reach.high};
}

// ------------------------------------------------------------------------------------------------ round

struct Turned {
    gp_Ax1 axis;
    double area = 0.0;
    std::vector<const PartForm::Face*> faces;
};

std::optional<gp_Ax1> axisOf(const BRepAdaptor_Surface& s) {
    switch (s.GetType()) {
    case GeomAbs_Cylinder: return s.Cylinder().Axis();
    case GeomAbs_Cone: return s.Cone().Axis();
    case GeomAbs_Sphere: return s.Sphere().Position().Axis();
    case GeomAbs_Torus: return s.Torus().Axis();
    case GeomAbs_SurfaceOfRevolution: return s.AxeOfRevolution();
    default: return std::nullopt;
    }
}

double fromAxis(const gp_Pnt& p, const gp_Ax1& axis) { return gp_Vec(axis.Location(), p).Crossed(gp_Vec(axis.Direction())).Magnitude(); }

std::optional<protocol::DrawingPartSize> roundSize(const PartForm& form, const std::function<void()>& checkpoint) {
    std::vector<Turned> axes;
    for (const PartForm::Face& f : form.faces) {
        const auto axis = axisOf(f.surface);
        if (!axis) continue;
        const auto same = std::find_if(axes.begin(), axes.end(), [&](const Turned& t) { return sameLine(t.axis.Direction(), axis->Direction()) && fromAxis(axis->Location(), t.axis) <= kEqual; });
        if (same != axes.end()) {
            same->area += f.area;
            same->faces.push_back(&f);
        } else if (axes.size() < 256) {
            axes.push_back({*axis, f.area, {&f}});
        }
    }
    std::stable_sort(axes.begin(), axes.end(), [](const Turned& a, const Turned& b) { return a.area > b.area; });
    for (std::size_t i = 0; i < std::min(axes.size(), kAxes); ++i) {
        const Turned& t = axes[i];
        const gp_Ax3 frame(t.axis.Location(), t.axis.Direction());
        const auto straight = extentsIn(form, frame, checkpoint);
        if (!straight) return std::nullopt;
        const double radius = straight->high[0];
        const auto reaches = [&](const Extents& e) {
            return std::max({std::abs(e.high[0] - radius), std::abs(e.high[1] - radius), std::abs(e.low[0] + radius), std::abs(e.low[1] + radius)}) <= kEqual;
        };
        if (!(radius > kEqual) || !reaches(*straight)) continue;
        // Something round has to reach that far, not only four corners.
        double around = 0.0;
        for (const PartForm::Face* f : t.faces) {
            const BRepAdaptor_Surface& s = f->surface;
            double farthest = 0.0;
            for (int k = 0; k <= 16; ++k) farthest = std::max(farthest, fromAxis(s.Value(s.FirstUParameter(), s.FirstVParameter() + (s.LastVParameter() - s.FirstVParameter()) * k / 16.0), t.axis));
            if (farthest >= 0.999 * radius) around += s.LastUParameter() - s.FirstUParameter();
        }
        if (around < 1.01 * kPi) continue;
        const auto turned = extentsIn(form, frame.Rotated(t.axis, 0.25 * kPi), checkpoint);
        if (!turned || !reaches(*turned)) continue;
        protocol::DrawingRoundSize size;
        size.length = straight->along(2);
        size.diameter = 2.0 * radius;
        return size;
    }
    return std::nullopt;
}

// ------------------------------------------------------------------------------------------------ flat

// Every flat face in one plane that looks the same way.
struct Side {
    gp_Dir outward;
    gp_Pnt at;
    double area = 0.0;
    std::vector<const PartForm::Face*> faces;
};

std::vector<Side> sidesOf(const PartForm& form) {
    std::vector<const PartForm::Face*> flat;
    for (const PartForm::Face& f : form.faces)
        if (f.surface.GetType() == GeomAbs_Plane) flat.push_back(&f);
    std::stable_sort(flat.begin(), flat.end(), [](const auto* a, const auto* b) { return a->area > b->area; });
    std::vector<Side> sides;
    for (const PartForm::Face* f : flat) {
        const gp_Dir outward = model::detail::outwardNormal(f->face, f->surface.Plane());
        const auto same = std::find_if(sides.begin(), sides.end(), [&](const Side& s) {
            return outward.XYZ() * s.outward.XYZ() > 0.0 && sameLine(outward, s.outward) && std::abs(gp_Vec(s.at, f->centre).Dot(gp_Vec(s.outward))) <= kEqual;
        });
        if (same != sides.end()) {
            same->area += f->area;
            same->faces.push_back(f);
        } else if (sides.size() < 256) {
            sides.push_back({outward, f->centre, f->area, {f}});
        }
    }
    std::stable_sort(sides.begin(), sides.end(), [](const Side& a, const Side& b) { return a.area > b.area * (1.0 + 1e-9); });
    return sides;
}

// The directions the straight edges of a side have, those along and across one direction together, the one with the most length first.
std::vector<gp_Dir> waysOf(const PartForm& form, const Side& side) {
    struct Way {
        gp_Dir way;
        double length = 0.0;
        double longest = 0.0;
    };
    std::vector<Way> ways;
    const auto add = [&](const gp_Dir& d, double length) {
        const auto same = std::find_if(ways.begin(), ways.end(), [&](const Way& w) { return sameLine(w.way, d) || std::abs(w.way.XYZ() * d.XYZ()) <= kSameWay; });
        if (same == ways.end()) {
            if (ways.size() < 256) ways.push_back({d, length, length});
            return;
        }
        same->length += length;
        if (length > same->longest * (1.0 + 1e-9)) same->way = d, same->longest = length;
    };
    for (const PartForm::Face* f : side.faces)
        for (const std::size_t e : f->edges)
            if (const BRepAdaptor_Curve& c = form.edges[e].curve; c.GetType() == GeomAbs_Line) add(c.Line().Direction(), form.edges[e].length);
    if (ways.empty())
        for (const PartForm::Face* f : side.faces)
            for (const std::size_t e : f->edges)
                if (const BRepAdaptor_Curve& c = form.edges[e].curve; c.GetType() == GeomAbs_Ellipse) add(c.Ellipse().XAxis().Direction(), form.edges[e].length);
    std::stable_sort(ways.begin(), ways.end(), [](const Way& a, const Way& b) { return a.length > b.length * (1.0 + 1e-9); });
    std::vector<gp_Dir> out;
    for (std::size_t i = 0; i < std::min(ways.size(), kWays); ++i) out.push_back(ways[i].way);
    return out;
}

std::optional<protocol::DrawingPartSize> boardSize(const PartForm& form, const std::function<void()>& checkpoint) {
    const std::vector<Side> sides = sidesOf(form);
    if (sides.empty()) return std::nullopt;
    std::vector<gp_Ax3> tried;
    std::optional<std::array<double, 3>> best;
    double least = 0.0, behind = 0.0;  // the space of the smallest box, and that behind the largest side
    for (std::size_t i = 0; i < std::min(sides.size(), kSides); ++i) {
        const Side& side = sides[i];
        if (side.area < 0.05 * sides.front().area) break;
        const auto across = [&](const gp_Ax3& f) { return sameLine(f.Direction(), side.outward) || sameLine(f.XDirection(), side.outward) || sameLine(f.YDirection(), side.outward); };
        for (const gp_Dir& way : waysOf(form, side)) {
            if (std::any_of(tried.begin(), tried.end(), [&](const gp_Ax3& f) { return across(f) && (sameLine(f.Direction(), way) || sameLine(f.XDirection(), way) || sameLine(f.YDirection(), way)); })) continue;
            const gp_Ax3 frame(form.middle, side.outward, way);
            const auto e = extentsIn(form, frame, checkpoint);
            if (!e) return std::nullopt;
            tried.push_back(frame);
            const std::array<double, 3> size{e->along(0), e->along(1), e->along(2)};
            if (i == 0) behind = side.area * size[2];
            if (form.volume < kFilled * behind) return std::nullopt;
            const double space = size[0] * size[1] * size[2];
            if (!best || space < least * (1.0 - 1e-6)) best = size, least = space;
        }
        if (i == 0 && tried.empty()) return std::nullopt;  // the largest side has no edge that says how the part lies
    }
    if (!best || (form.volume > kBehind * behind && form.volume < kFilledBox * least)) return std::nullopt;
    std::sort(best->begin(), best->end());
    if (!((*best)[0] > kEqual)) return std::nullopt;
    protocol::DrawingBoardSize size;
    size.thickness = (*best)[0];
    size.width = (*best)[1];
    size.length = (*best)[2];
    return size;
}

} // namespace

std::optional<protocol::DrawingPartSize> sizeOf(const PartForm& form, const std::function<void()>& checkpoint) {
    // Several pieces that were kept as one body are not cut as one.
    if (!form.comparable || model::detail::solidCount(form.shape) != 1) return std::nullopt;
    if (auto size = roundSize(form, checkpoint)) return size;
    return boardSize(form, checkpoint);
}

} // namespace hc::drawing
