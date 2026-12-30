#include "drawing/facts_depth.hpp"

#include "drawing/facts_borders.hpp"
#include "model/shape_tools.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepBndLib.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <ElSLib.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <gp_Dir.hxx>
#include <gp_Lin.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <utility>

namespace hc::drawing {

namespace {

// How far beside a face or a corner (mm) a line still meets it.
constexpr double kMeets = 1e-6;

// Where the line meets the body.
struct Meeting {
    double at = 0.0;
    bool in = false, out = false, touch = false;  // into the material, out of it, or a corner or a face it only grazes
};

} // namespace

DepthFinder::DepthFinder(const TopoDS_Shape& body, std::function<void()> checkpoint) : body_(body), checkpoint_(std::move(checkpoint)) {
    model::detail::ShapeMap found;
    TopExp::MapShapes(body, TopAbs_FACE, found);
    for (const TopoDS_Shape& f : found) {
        if (parts_.size() % 256 == 0) checkpoint_();
        Bnd_Box box;
        BRepBndLib::Add(f, box, false);
        Part part;
        part.face = TopoDS::Face(f);
        if (const BRepAdaptor_Surface surface(part.face, false); surface.GetType() == GeomAbs_Plane) part.plane = surface.Plane();
        if (!box.IsVoid()) box.Get(part.box.low[0], part.box.low[1], part.box.low[2], part.box.high[0], part.box.high[1], part.box.high[2]);
        parts_.push_back(std::move(part));
    }
    found.Clear();
    TopExp::MapShapes(body, TopAbs_VERTEX, found);
    for (const TopoDS_Shape& v : found) corners_.push_back(BRep_Tool::Pnt(TopoDS::Vertex(v)));
}

bool DepthFinder::material(const gp_Pnt& at) {
    if (!classifier_) classifier_ = std::make_unique<BRepClass3d_SolidClassifier>(body_);
    classifier_->Perform(at, 1e-7);
    return classifier_->State() == TopAbs_IN;
}

std::optional<double> DepthFinder::behind(const gp_Pnt& middle, int axis, bool towardsLow) {
    const auto a = static_cast<std::size_t>(axis), b = (a + 1) % 3, c = (a + 2) % 3;
    const double sign = towardsLow ? -1.0 : 1.0;
    const gp_Dir way(axis == 0 ? sign : 0.0, axis == 1 ? sign : 0.0, axis == 2 ? sign : 0.0);
    const std::array<double, 3> from{middle.X(), middle.Y(), middle.Z()};
    std::vector<Meeting> meetings;
    int met = 0;
    for (Part& part : parts_) {
        const Reach& box = part.box;
        if (from[b] < box.low[b] - kMeets || from[b] > box.high[b] + kMeets || from[c] < box.low[c] - kMeets || from[c] > box.high[c] + kMeets) continue;
        const double farthest = towardsLow ? from[a] - box.low[a] : box.high[a] - from[a];
        if (farthest < kSamePlace) continue;
        if (met++ % 16 == 0) checkpoint_();
        if (part.plane) {
            const gp_Dir outward = model::detail::outwardNormal(part.face, *part.plane);
            const double steep = outward.XYZ() * way.XYZ();
            if (std::abs(steep) < 1e-12) continue;  // the line runs along it
            const double w = (part.plane->Location().XYZ() - middle.XYZ()) * outward.XYZ() / steep;
            if (w <= kSamePlace) continue;
            double u = 0.0, v = 0.0;
            ElSLib::Parameters(*part.plane, middle.Translated(gp_Vec(way) * w), u, v);
            if (!part.inside) part.inside = std::make_unique<BRepTopAdaptor_FClass2d>(part.face, kMeets);
            if (part.inside->Perform(gp_Pnt2d(u, v)) != TopAbs_OUT) meetings.push_back({w, steep < 0.0, steep > 0.0, false});
            continue;
        }
        if (!part.meet) part.meet = std::make_unique<IntCurvesFace_Intersector>(part.face, 1e-7);
        part.meet->Perform(gp_Lin(middle, way), 0.0, farthest + 1.0);
        if (!part.meet->IsDone()) continue;
        for (int i = 1; i <= part.meet->NbPnt(); ++i) {
            const IntCurveSurface_TransitionOnCurve through = part.meet->Transition(i);
            meetings.push_back({part.meet->WParameter(i), through == IntCurveSurface_In, through == IntCurveSurface_Out, through == IntCurveSurface_Tangent});
        }
    }
    // The tip of a cone, the pole of a sphere: a line through such a point may miss every face around it.
    for (const gp_Pnt& p : corners_)
        if (std::hypot(p.Coord(static_cast<int>(b) + 1) - from[b], p.Coord(static_cast<int>(c) + 1) - from[c]) <= kMeets)
            meetings.push_back({(p.Coord(axis + 1) - from[a]) * sign, false, false, true});
    std::erase_if(meetings, [](const Meeting& m) { return m.at <= kSamePlace; });
    std::sort(meetings.begin(), meetings.end(), [](const Meeting& x, const Meeting& y) { return x.at < y.at; });
    // Several faces met at one place are one meeting: an edge the line goes through belongs to two of them.
    std::vector<Meeting> places;
    for (const Meeting& m : meetings) {
        if (places.empty() || m.at - places.back().at > 2.0 * kMeets) places.push_back(m);
        else places.back().in |= m.in, places.back().out |= m.out, places.back().touch |= m.touch;
    }
    const auto pointAt = [&](double w) { return middle.Translated(gp_Vec(way) * w); };
    for (std::size_t i = 0; i < places.size(); ++i) {
        const Meeting& m = places[i];
        // At a corner the kernel may name any direction (a cone has none at its tip), so there the body itself is asked.
        const bool certain = m.in != m.out && !m.touch;
        // The line has been outside the material up to here, but for the first place, where that is still to be found out.
        if (i == 0 && (certain ? m.out : material(pointAt(0.5 * m.at)))) return 0.0;
        if (certain) {
            if (m.in) return m.at;
            continue;
        }
        const double next = i + 1 < places.size() ? places[i + 1].at : m.at + 1.0;
        if (material(pointAt(0.5 * (m.at + next)))) return m.at;
    }
    return std::nullopt;
}

} // namespace hc::drawing
