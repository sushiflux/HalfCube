#include "drawing/spots_rays.hpp"

#include "model/shape_tools.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepTools.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <ElSLib.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_BSplineSurface.hxx>
#include <Geom_RectangularTrimmedSurface.hxx>
#include <Geom_SurfaceOfLinearExtrusion.hxx>
#include <Geom_TrimmedCurve.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopLoc_Location.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Lin.hxx>
#include <gp_Pnt.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <utility>
#include <vector>

namespace hc::drawing {

namespace {

// How far beside a face (mm) a line still meets it, and how near two faces are at the same place.
constexpr double kMeets = 1e-6;

// Whether a face stands along the line of sight, so that no line of sight goes through it.
bool seenAsLine(const TopoDS_Face& face) {
    constexpr double kAlong = 1e-9;
    const BRepAdaptor_Surface surface(face, false);
    if (surface.GetType() == GeomAbs_Plane) return std::abs(surface.Plane().Axis().Direction().Z()) < kAlong;
    const auto along = [](const gp_Dir& d) { return std::hypot(d.X(), d.Y()) < kAlong; };
    if (surface.GetType() == GeomAbs_Cylinder) return along(surface.Cylinder().Axis().Direction());
    TopLoc_Location place;
    occ::handle<Geom_Surface> s = BRep_Tool::Surface(face, place);
    if (const auto part = occ::down_cast<Geom_RectangularTrimmedSurface>(s); !part.IsNull()) s = part->BasisSurface();
    const auto pulled = occ::down_cast<Geom_SurfaceOfLinearExtrusion>(s);
    return !pulled.IsNull() && along(pulled->Direction().Transformed(place.Transformation()));
}

// Whether a place of the picture is in a box.
bool holds(const Reach& b, double x, double y) { return x >= b.low[0] - kMeets && x <= b.high[0] + kMeets && y >= b.low[1] - kMeets && y <= b.high[1] + kMeets; }

// Where a freeform surface is cut in one direction over the range of a face: at its knots, and between them until there are kPieces pieces.
std::vector<double> cutsOf(const NCollection_Array1<double>& knots, double low, double high) {
    constexpr int kPieces = 6;
    std::vector<double> spans{low};
    for (const double knot : knots)
        if (knot > low + Precision::PConfusion() && knot < high - Precision::PConfusion()) spans.push_back(knot);
    spans.push_back(high);
    const int each = (kPieces + static_cast<int>(spans.size()) - 2) / (static_cast<int>(spans.size()) - 1);
    std::vector<double> cuts{low};
    for (std::size_t i = 1; i < spans.size(); ++i)
        for (int k = 1; k <= each; ++k) cuts.push_back(k == each ? spans[i] : spans[i - 1] + (spans[i] - spans[i - 1]) * k / each);
    return cuts;
}

// The surface of a wall that is a free curve pulled straight, as a freeform surface with the same parameters: straight between two rows of the poles of the curve.
occ::handle<Geom_BSplineSurface> pulledCurve(const Geom_SurfaceOfLinearExtrusion& wall, double v0, double v1) {
    occ::handle<Geom_Curve> basis = wall.BasisCurve();
    if (const auto part = occ::down_cast<Geom_TrimmedCurve>(basis); !part.IsNull()) basis = part->BasisCurve();
    const auto curve = occ::down_cast<Geom_BSplineCurve>(basis);
    if (curve.IsNull() || curve->IsPeriodic()) return {};
    const int n = curve->NbPoles();
    NCollection_Array2<gp_Pnt> poles(1, n, 1, 2);
    NCollection_Array2<double> weights(1, n, 1, 2);
    for (int i = 1; i <= n; ++i)
        for (const int j : {1, 2}) {
            poles(i, j) = curve->Pole(i).Translated((j == 1 ? v0 : v1) * gp_Vec(wall.Direction()));
            weights(i, j) = curve->Weight(i);
        }
    NCollection_Array1<double> across(1, 2);
    NCollection_Array1<int> ends(1, 2);
    across(1) = v0, across(2) = v1;
    ends.Init(2);
    return new Geom_BSplineSurface(poles, weights, curve->Knots(), across, curve->Multiplicities(), ends, curve->Degree(), 1);
}

std::vector<SightPieces::Piece> piecesOf(const TopoDS_Face& face) {
    TopLoc_Location place;
    occ::handle<Geom_Surface> surface = BRep_Tool::Surface(face, place);
    if (const auto part = occ::down_cast<Geom_RectangularTrimmedSurface>(surface); !part.IsNull()) surface = part->BasisSurface();
    double u0 = 0.0, u1 = 0.0, v0 = 0.0, v1 = 0.0, a = 0.0, b = 0.0, c = 0.0, d = 0.0;
    BRepTools::UVBounds(face, u0, u1, v0, v1);
    if (!(u1 - u0 > 1e-6 && v1 - v0 > 1e-6)) return {};
    auto whole = occ::down_cast<Geom_BSplineSurface>(surface);
    if (const auto wall = occ::down_cast<Geom_SurfaceOfLinearExtrusion>(surface); !wall.IsNull()) whole = pulledCurve(*wall, v0, v1);
    if (whole.IsNull()) return {};
    if (whole->IsUPeriodic() || whole->IsVPeriodic()) {
        // The same surface opened where it closes, as round a cable; it can only be cut within one turn.
        whole = occ::down_cast<Geom_BSplineSurface>(whole->Copy());
        if (whole->IsUPeriodic()) whole->SetUNotPeriodic();
        if (whole->IsVPeriodic()) whole->SetVNotPeriodic();
    }
    whole->Bounds(a, b, c, d);
    if (u0 < a - Precision::PConfusion() || u1 > b + Precision::PConfusion() || v0 < c - Precision::PConfusion() || v1 > d + Precision::PConfusion()) return {};
    u0 = std::max(a, u0), u1 = std::min(b, u1), v0 = std::max(c, v0), v1 = std::min(d, v1);
    if (!(u1 - u0 > 1e-6 && v1 - v0 > 1e-6)) return {};
    const std::vector<double> us = cutsOf(whole->UKnots(), u0, u1), vs = cutsOf(whole->VKnots(), v0, v1);
    std::vector<SightPieces::Piece> pieces;
    for (std::size_t i = 1; i < us.size(); ++i) {
        const auto strip = occ::down_cast<Geom_BSplineSurface>(whole->Copy());
        strip->Segment(us[i - 1], us[i], v0, v1);
        for (std::size_t j = 1; j < vs.size(); ++j) {
            const auto part = occ::down_cast<Geom_BSplineSurface>(strip->Copy());
            part->Segment(us[i - 1], us[i], vs[j - 1], vs[j]);
            part->Transform(place.Transformation());
            SightPieces::Piece piece;
            // A surface lies within its poles.
            const NCollection_Array2<gp_Pnt>& poles = part->Poles();
            for (const gp_Pnt& p : poles) piece.box.add(p.X(), p.Y(), p.Z());
            piece.surface = part;
            pieces.push_back(std::move(piece));
        }
    }
    return pieces;
}

} // namespace

void addSightFaces(const TopoDS_Shape& shape, std::size_t entry, std::vector<SightFace>& out) {
    model::detail::ShapeMap faces;
    TopExp::MapShapes(shape, TopAbs_FACE, faces);
    for (const TopoDS_Shape& f : faces) {
        Bnd_Box box;
        BRepBndLib::Add(f, box, false);
        if (box.IsVoid()) continue;
        SightFace s;
        s.entry = entry;
        s.face = TopoDS::Face(f);
        box.Get(s.box.low[0], s.box.low[1], s.box.low[2], s.box.high[0], s.box.high[1], s.box.high[2]);
        if (seenAsLine(s.face)) continue;
        if (const BRepAdaptor_Surface surface(s.face, false); surface.GetType() == GeomAbs_Plane) s.plane = surface.Plane();
        else if (surface.GetType() == GeomAbs_BSplineSurface || surface.GetType() == GeomAbs_SurfaceOfExtrusion) s.pieces = std::make_shared<SightPieces>();
        out.push_back(std::move(s));
    }
}

void SightTools::prepareFlat(const SightFace& face, Tool& tool) {
    TopLoc_Location place;
    const occ::handle<Geom_Surface>& surface = BRep_Tool::Surface(face.face, place);
    const auto only = [&](const TopoDS_Shape& wire) {
        TopoDS_Face f;
        BRep_Builder().MakeFace(f, surface, place, BRep_Tool::Tolerance(face.face));
        BRep_Builder().Add(f, wire);
        return f;
    };
    std::vector<TopoDS_Shape> wires;
    for (TopExp_Explorer w(face.face.Oriented(TopAbs_FORWARD), TopAbs_WIRE); w.More(); w.Next()) wires.push_back(w.Current());
    if (wires.size() < 2) {
        tool.inside = std::make_unique<BRepTopAdaptor_FClass2d>(face.face, kMeets);
        return;
    }
    const TopoDS_Wire outer = BRepTools::OuterWire(face.face);
    for (const TopoDS_Shape& wire : wires) {
        if (wire.IsSame(outer)) {
            tool.inside = std::make_unique<BRepTopAdaptor_FClass2d>(only(wire), kMeets);
            continue;
        }
        // Turned around, the border of a hole is that of the piece that is missing.
        const TopoDS_Face missing = only(wire.Reversed());
        Hole hole{};
        BRepTools::UVBounds(missing, hole.low[0], hole.high[0], hole.low[1], hole.high[1]);
        hole.inside = std::make_unique<BRepTopAdaptor_FClass2d>(missing, kMeets);
        tool.holes.push_back(std::move(hole));
    }
}

std::optional<double> SightTools::depthOf(std::size_t face, double x, double y) {
    const SightFace& f = all_[face];
    std::unique_ptr<Tool>& tool = tools_[face];
    if (!tool) {
        auto made = std::make_unique<Tool>();
        if (f.plane) prepareFlat(f, *made);
        if (f.pieces) {
            std::call_once(f.pieces->once, [&] {
                try {
                    f.pieces->list = piecesOf(f.face);
                } catch (const Standard_Failure&) {
                    f.pieces->list.clear();
                }
            });
            if (!f.pieces->list.empty()) made->inside = std::make_unique<BRepTopAdaptor_FClass2d>(f.face, kMeets);
        }
        made->meet.resize(f.pieces ? std::max<std::size_t>(f.pieces->list.size(), 1) : 1);
        tool = std::move(made);
    }
    if (f.plane) {
        const gp_Dir n = f.plane->Axis().Direction();
        const gp_Pnt o = f.plane->Location();
        const double z = o.Z() + ((o.X() - x) * n.X() + (o.Y() - y) * n.Y()) / n.Z();
        double u = 0.0, v = 0.0;
        ElSLib::Parameters(*f.plane, gp_Pnt(x, y, z), u, v);
        if (!tool->inside || tool->inside->Perform(gp_Pnt2d(u, v)) == TopAbs_OUT) return std::nullopt;
        for (const Hole& h : tool->holes)
            if (u > h.low[0] && u < h.high[0] && v > h.low[1] && v < h.high[1] && h.inside->Perform(gp_Pnt2d(u, v)) == TopAbs_IN) return std::nullopt;
        return z;
    }
    std::optional<double> nearest;
    const auto ask = [&](IntCurvesFace_Intersector& meet, const Reach& box, bool whole) {
        const double from = box.high[2] + 1.0;
        meet.Perform(gp_Lin(gp_Pnt(x, y, from), gp_Dir(0.0, 0.0, -1.0)), 0.0, from - box.low[2] + 1.0);
        if (!meet.IsDone()) return;
        for (int i = 1; i <= meet.NbPnt(); ++i) {
            const double z = from - meet.WParameter(i);
            if ((!nearest || z > *nearest) && (whole || tool->inside->Perform(gp_Pnt2d(meet.UParameter(i), meet.VParameter(i))) != TopAbs_OUT)) nearest = z;
        }
    };
    if (!f.pieces || f.pieces->list.empty()) {
        if (!tool->meet[0]) tool->meet[0] = std::make_unique<IntCurvesFace_Intersector>(f.face, 1e-7);
        ask(*tool->meet[0], f.box, true);
        return nearest;
    }
    for (std::size_t i = 0; i < f.pieces->list.size(); ++i) {
        const SightPieces::Piece& p = f.pieces->list[i];
        if (!holds(p.box, x, y) || (nearest && p.box.high[2] < *nearest)) continue;
        if (!tool->meet[i]) tool->meet[i] = std::make_unique<IntCurvesFace_Intersector>(BRepBuilderAPI_MakeFace(p.surface, Precision::Confusion()).Face(), 1e-7);
        ask(*tool->meet[i], p.box, false);
    }
    return nearest;
}

Sight::Sight(SightTools& tools, std::size_t entry, const Reach& around) : tools_(tools) {
    const std::vector<SightFace>& all = tools.all();
    for (std::size_t i = 0; i < all.size(); ++i) {
        const Reach& b = all[i].box;
        if (b.low[0] <= around.high[0] && b.high[0] >= around.low[0] && b.low[1] <= around.high[1] && b.high[1] >= around.low[1] && b.high[2] >= around.low[2])
            (all[i].entry == entry ? own_ : others_).push_back(i);
    }
    const auto nearer = [&](std::size_t a, std::size_t b) { return all[a].box.high[2] > all[b].box.high[2]; };
    std::stable_sort(own_.begin(), own_.end(), nearer);
    std::stable_sort(others_.begin(), others_.end(), [&](std::size_t a, std::size_t b) {
        const bool flat = all[a].plane.has_value();
        return flat != all[b].plane.has_value() ? flat : nearer(a, b);
    });
}

bool Sight::over(std::size_t face, double x, double y) const { return holds(tools_.all()[face].box, x, y); }

std::optional<std::size_t> Sight::seenAt(double x, double y) {
    const std::vector<SightFace>& all = tools_.all();
    std::optional<std::size_t> face;
    double own = 0.0;
    for (const std::size_t i : own_) {
        if (face && all[i].box.high[2] < own - kMeets) break;
        if (!over(i, x, y)) continue;
        if (const auto depth = tools_.depthOf(i, x, y); depth && (!face || *depth > own + kMeets)) face = i, own = *depth;
    }
    if (!face) return std::nullopt;
    const auto inTheWay = [&](std::size_t i) {
        if (all[i].box.high[2] < own - kMeets || !over(i, x, y)) return false;
        const auto depth = tools_.depthOf(i, x, y);
        return depth && *depth > own - kMeets;
    };
    if (last_ && inTheWay(*last_)) return std::nullopt;
    for (const std::size_t i : others_)
        if (i != last_ && inTheWay(i)) {
            last_ = i;
            return std::nullopt;
        }
    return face;
}

} // namespace hc::drawing
