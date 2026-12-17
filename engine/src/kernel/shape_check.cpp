#include "kernel/shape_check.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepCheck.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRepCheck_Result.hxx>
#include <BRepGProp.hxx>
#include <BRepGProp_Domain.hxx>
#include <BRepGProp_Face.hxx>
#include <BRepGProp_VinertGK.hxx>
#include <BRep_Tool.hxx>
#include <GProp_GProps.hxx>
#include <GeomAdaptor_Curve.hxx>
#include <GeomAdaptor_Surface.hxx>
#include <Geom_Curve.hxx>
#include <Geom_Surface.hxx>
#include <NCollection_Array1.hxx>
#include <NCollection_IndexedMap.hxx>
#include <OSD_Parallel.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>
#include <gp_XYZ.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdio>
#include <deque>
#include <exception>
#include <mutex>
#include <sstream>
#include <utility>
#include <vector>

namespace hc::kernel {

namespace {

using ShapeMap = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;

// Relative accuracy asked of the adaptive rules (the volume of a curved face, the area of a planar one) for free-form shapes. With
// the integration span by span the result lands within about 1e-10 of the exact volume, far inside every tolerance a check uses
// (the tightest is 1e-9 relative, the drafted prisms of extrude_taper.cpp), and stays fast (see freeFormVolume).
constexpr double kFreeFormVolumeEps = 1e-9;

// From this many faces the volume of a free-form shape is measured on several threads, from kParallelCheckFaces the validity check runs on
// several (it costs far less per face).
constexpr std::size_t kParallelFaces = 4;
constexpr int kParallelCheckFaces = 24;

int countShapes(const TopoDS_Shape& s, TopAbs_ShapeEnum type) {
    ShapeMap m;
    TopExp::MapShapes(s, type, m);
    return m.Extent();
}

const char* shapeTypeName(TopAbs_ShapeEnum t) {
    switch (t) {
    case TopAbs_VERTEX: return "vertex";
    case TopAbs_EDGE: return "edge";
    case TopAbs_WIRE: return "wire";
    case TopAbs_FACE: return "face";
    case TopAbs_SHELL: return "shell";
    case TopAbs_SOLID: return "solid";
    default: return "shape";
    }
}

std::string number(double v) {
    char buf[40];
    std::snprintf(buf, sizeof buf, "%.10g", v);
    return buf;
}

// BRepCheck findings: sub-shape type, index and status text, at most 20 entries.
std::string listFaults(const TopoDS_Shape& s, const BRepCheck_Analyzer& analyzer) {
    std::string out;
    int listed = 0;
    for (TopAbs_ShapeEnum t : {TopAbs_VERTEX, TopAbs_EDGE, TopAbs_WIRE, TopAbs_FACE, TopAbs_SHELL, TopAbs_SOLID}) {
        ShapeMap m;
        TopExp::MapShapes(s, t, m);
        for (int i = 1; i <= m.Extent() && listed < 20; ++i) {
            if (analyzer.IsValid(m(i))) continue;
            const auto& result = analyzer.Result(m(i));
            if (result.IsNull()) continue;
            std::ostringstream os;
            for (auto code : result->Status())
                if (code != BRepCheck_NoError) BRepCheck::Print(code, os);
            for (result->InitContextIterator(); result->MoreShapeInContext(); result->NextShapeInContext())
                for (auto code : result->StatusOnShape())
                    if (code != BRepCheck_NoError) BRepCheck::Print(code, os);
            std::string text = os.str();
            std::replace(text.begin(), text.end(), '\n', ' ');
            while (!text.empty() && text.back() == ' ') text.pop_back();
            if (text.empty()) continue;
            if (!out.empty()) out += "; ";
            out += std::string(shapeTypeName(t)) + " " + std::to_string(i) + ": " + text;
            ++listed;
        }
    }
    return out.empty() ? "BRepCheck_Analyzer reports the shape as invalid without naming a sub-shape" : out;
}

// A point in the middle of the shape's vertices. The volume does not depend on it; near the shape the sums stay small.
gp_Pnt middleOfVertices(const TopoDS_Shape& shape) {
    gp_XYZ sum(0.0, 0.0, 0.0);
    int count = 0;
    for (TopExp_Explorer it(shape, TopAbs_VERTEX); it.More(); it.Next(), ++count) sum += BRep_Tool::Pnt(TopoDS::Vertex(it.Current())).XYZ();
    return count > 0 ? gp_Pnt(sum / static_cast<double>(count)) : gp_Pnt();
}

// The signed volume between a planar face and the point: a pyramid, a third of the area times the distance of the plane.
double volumeUnderPlanarFace(const TopoDS_Face& face, const gp_Pnt& from) {
    GProp_GProps area;
    BRepGProp::SurfaceProperties(face, area, kFreeFormVolumeEps);
    const BRepGProp_Face side(face);
    double u0 = 0.0, u1 = 0.0, v0 = 0.0, v1 = 0.0;
    side.Bounds(u0, u1, v0, v1);
    gp_Pnt on;
    gp_Vec outward;  // out of the material: turned round for a reversed face
    side.Normal(0.5 * (u0 + u1), 0.5 * (v0 + v1), on, outward);
    return area.Mass() * gp_Vec(from, on).Dot(outward.Normalized()) / 3.0;
}

// The volume of a shape with free-form geometry: the sum over its faces of the signed volume between the face and one common point.
// BRepGProp::VolumePropertiesGK sums the same way, but asks every face for an accuracy relative to its OWN share. A planar face whose
// plane runs through the common point has the share 0; away from the world origin rounding makes it some 1e-14 instead, and the
// rule subdivides up to its limit to get nine digits of that noise (the round ends of a coil of three whole turns at (50, 40): 5 s
// instead of 0.06 s). So a planar face is taken from its area, which is never 0, and only the curved faces go through the rule.
double freeFormVolume(const TopoDS_Shape& shape) {
    const gp_Pnt from = middleOfVertices(shape);
    std::vector<TopoDS_Face> faces;
    for (TopExp_Explorer it(shape, TopAbs_FACE); it.More(); it.Next()) {
        const TopoDS_Face face = TopoDS::Face(it.Current());
        // A face inside the material or without a surface bounds no volume.
        if (face.Orientation() != TopAbs_FORWARD && face.Orientation() != TopAbs_REVERSED) continue;
        if (BRep_Tool::Surface(face).IsNull()) continue;
        faces.push_back(face);
    }
    // The share of each face, the faces on several threads: no face reads what another one writes, and the sum below runs in the order of
    // the faces, so the volume is the same to the last bit however many threads there are.
    struct Share {
        double volume = 0.0;
        bool gaveUp = false;
        std::exception_ptr failure;
    };
    std::vector<Share> shares(faces.size());
    const auto measure = [&](int i) {
        const TopoDS_Face& face = faces[static_cast<std::size_t>(i)];
        Share& out = shares[static_cast<std::size_t>(i)];
        try {
            const bool bounded = face.NbChildren() > 0;
            if (bounded && BRepAdaptor_Surface(face, false).GetType() == GeomAbs_Plane) {
                out.volume = volumeUnderPlanarFace(face, from);
                return;
            }
            // true: a B-spline face is integrated between its knots instead of as a whole (it has no effect on any other face).
            BRepGProp_Face surface(true);
            BRepGProp_VinertGK share;
            share.SetLocation(from);
            surface.Load(face);
            double error = 0.0;
            if (bounded) {
                BRepGProp_Domain domain;
                domain.Init(face);
                error = share.Perform(surface, domain, kFreeFormVolumeEps);
            } else {
                error = share.Perform(surface, kFreeFormVolumeEps);
            }
            out.gaveUp = error < 0.0;
            out.volume = share.Mass();
        } catch (...) {
            out.failure = std::current_exception();
        }
    };
    OSD_Parallel::For(0, static_cast<int>(faces.size()), measure, faces.size() < kParallelFaces);
    double volume = 0.0;
    for (const Share& s : shares) {
        if (s.failure) std::rethrow_exception(s.failure);
        if (s.gaveUp) break;  // the rule gave up: the volume stays incomplete, which a check that knows the right one refuses
        volume += s.volume;
    }
    return volume;
}

// The volumes measured last. One step asks for the volume of the same body again and again: as the result of one operation, as the input of
// the next one, as the answer to the application. The entries hold their shapes, so no other shape can take the place of one in memory.
class MeasuredVolumes {
public:
    std::optional<double> find(const TopoDS_Shape& shape) {
        const std::lock_guard lock(mutex_);
        for (const auto& [known, volume] : entries_)
            if (known.IsEqual(shape)) return volume;
        return std::nullopt;
    }
    void add(const TopoDS_Shape& shape, double volume) {
        const std::lock_guard lock(mutex_);
        entries_.emplace_front(shape, volume);
        if (entries_.size() > kKept) entries_.pop_back();
    }

private:
    static constexpr std::size_t kKept = 16;
    std::mutex mutex_;
    std::deque<std::pair<TopoDS_Shape, double>> entries_;
};

// The integrals of Green's theorem along the boundary of a planar face, in coordinates (x, y) of its plane: twice the area, and twice the
// first moments about the y and the x axis.
using BoundarySums = std::array<double, 3>;

// The share of a piece of one edge, by the Gauss rule with 8 points (exact up to degree 15, so for every polynomial span up to degree 5).
BoundarySums boundaryShare(const BRepAdaptor_Curve& curve, const gp_Pnt& origin, const gp_Vec& x, const gp_Vec& y, double from, double to) {
    constexpr std::array<double, 4> kNodes{0.1834346424956498, 0.5255324099163290, 0.7966664774136267, 0.9602898564975363};
    constexpr std::array<double, 4> kWeights{0.3626837833783620, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763};
    const double middle = 0.5 * (from + to), half = 0.5 * (to - from);
    BoundarySums sums{};
    for (std::size_t i = 0; i < kNodes.size(); ++i)
        for (const double side : {-1.0, 1.0}) {
            gp_Pnt point;
            gp_Vec speed;
            curve.D1(middle + side * kNodes[i] * half, point, speed);
            const gp_Vec at(origin, point);
            const double px = at.Dot(x), py = at.Dot(y), dx = speed.Dot(x), dy = speed.Dot(y);
            const double w = kWeights[i] * half;
            sums[0] += w * (px * dy - py * dx);
            sums[1] += w * px * px * dy;
            sums[2] -= w * py * py * dx;
        }
    return sums;
}

// The same, halved until the halves agree with the whole within `slack` (for the curves that are no polynomials: arcs, conics, offsets).
BoundarySums adaptiveShare(const BRepAdaptor_Curve& curve, const gp_Pnt& origin, const gp_Vec& x, const gp_Vec& y, double from, double to, const BoundarySums& whole,
                           const BoundarySums& slack, int depth) {
    const double middle = 0.5 * (from + to);
    const BoundarySums a = boundaryShare(curve, origin, x, y, from, middle), b = boundaryShare(curve, origin, x, y, middle, to);
    bool agree = true;
    BoundarySums sums{};
    for (std::size_t i = 0; i < sums.size(); ++i) {
        sums[i] = a[i] + b[i];
        agree = agree && std::abs(sums[i] - whole[i]) <= slack[i];
    }
    if (agree || depth <= 0) return sums;
    const BoundarySums left = adaptiveShare(curve, origin, x, y, from, middle, a, slack, depth - 1);
    const BoundarySums right = adaptiveShare(curve, origin, x, y, middle, to, b, slack, depth - 1);
    for (std::size_t i = 0; i < sums.size(); ++i) sums[i] = left[i] + right[i];
    return sums;
}

bool freeFormCurve(GeomAbs_CurveType t) { return t == GeomAbs_BSplineCurve || t == GeomAbs_BezierCurve; }

} // namespace

bool hasFreeForm(const TopoDS_Shape& shape) {
    for (TopExp_Explorer it(shape, TopAbs_EDGE); it.More(); it.Next()) {
        double first = 0.0, last = 0.0;
        const occ::handle<Geom_Curve> curve = BRep_Tool::Curve(TopoDS::Edge(it.Current()), first, last);
        if (!curve.IsNull() && freeFormCurve(GeomAdaptor_Curve(curve).GetType())) return true;
    }
    for (TopExp_Explorer it(shape, TopAbs_FACE); it.More(); it.Next()) {
        const occ::handle<Geom_Surface> surface = BRep_Tool::Surface(TopoDS::Face(it.Current()));
        if (surface.IsNull()) continue;
        const GeomAdaptor_Surface s(surface);
        switch (s.GetType()) {
        case GeomAbs_BSplineSurface:
        case GeomAbs_BezierSurface: return true;
        case GeomAbs_SurfaceOfExtrusion:
        case GeomAbs_SurfaceOfRevolution:
            if (freeFormCurve(s.BasisCurve()->GetType())) return true;
            break;
        case GeomAbs_OffsetSurface:
        case GeomAbs_OtherSurface:
        case GeomAbs_Plane:
        case GeomAbs_Cylinder:
        case GeomAbs_Cone:
        case GeomAbs_Sphere:
        case GeomAbs_Torus: break;
        }
    }
    return false;
}

PlanarMeasure measurePlanarFace(const TopoDS_Face& face) {
    const BRepAdaptor_Surface surface(face, false);
    if (!hasFreeForm(face) || surface.GetType() != GeomAbs_Plane) {
        GProp_GProps props;
        BRepGProp::SurfaceProperties(face, props);
        return {std::abs(props.Mass()), props.CentreOfMass()};
    }
    const gp_Ax3 axes = surface.Plane().Position();
    const gp_Vec x(axes.XDirection()), y(axes.YDirection());
    // Near the face, so that the sums stay small and lose no digits.
    const gp_Pnt origin = middleOfVertices(face);
    constexpr double kAccuracy = 1e-13;  // of one piece, against the square (area) and the cube (moments) of its size
    constexpr int kMaxHalvings = 24;
    BoundarySums sums{};
    for (TopExp_Explorer it(face, TopAbs_EDGE); it.More(); it.Next()) {
        const TopoDS_Edge edge = TopoDS::Edge(it.Current());
        if (edge.Orientation() != TopAbs_FORWARD && edge.Orientation() != TopAbs_REVERSED) continue;  // no part of the boundary
        if (BRep_Tool::Degenerated(edge)) continue;
        const BRepAdaptor_Curve curve(edge);
        const double direction = edge.Orientation() == TopAbs_REVERSED ? -1.0 : 1.0;
        // Between the knots of a spline the curve is smooth; a rule across a knot would converge slowly.
        const int spans = curve.NbIntervals(GeomAbs_CN);
        NCollection_Array1<double> borders(1, spans + 1);
        curve.Intervals(borders, GeomAbs_CN);
        for (int i = 1; i <= spans; ++i) {
            const double from = borders(i), to = borders(i + 1);
            const double size = std::max({origin.Distance(curve.Value(from)), origin.Distance(curve.Value(to)), curve.Value(from).Distance(curve.Value(to))});
            const BoundarySums slack{kAccuracy * size * size, kAccuracy * size * size * size, kAccuracy * size * size * size};
            const BoundarySums share = adaptiveShare(curve, origin, x, y, from, to, boundaryShare(curve, origin, x, y, from, to), slack, kMaxHalvings);
            for (std::size_t k = 0; k < sums.size(); ++k) sums[k] += direction * share[k];
        }
    }
    if (sums[0] == 0.0) return {0.0, origin};
    // A face turned over runs round its boundary the other way: area and moments change their sign together, the centre stays.
    return {0.5 * std::abs(sums[0]), origin.Translated((sums[1] / sums[0]) * x + (sums[2] / sums[0]) * y)};
}

double measureVolume(const TopoDS_Shape& shape) {
    static MeasuredVolumes measured;
    if (const std::optional<double> known = measured.find(shape)) return *known;
    double volume = 0.0;
    if (hasFreeForm(shape)) {
        volume = freeFormVolume(shape);
    } else {
        GProp_GProps props;
        BRepGProp::VolumeProperties(shape, props);
        volume = props.Mass();
    }
    measured.add(shape, volume);
    return volume;
}

ShapeFacts inspectShape(const TopoDS_Shape& shape) {
    ShapeFacts f;
    if (shape.IsNull()) {
        f.faults = "the operation returned an empty shape";
        return f;
    }
    f.faceCount = countShapes(shape, TopAbs_FACE);
    f.solidCount = countShapes(shape, TopAbs_SOLID);
    const BRepCheck_Analyzer analyzer(shape, true, f.faceCount >= kParallelCheckFaces);
    f.valid = analyzer.IsValid();
    if (!f.valid) f.faults = listFaults(shape, analyzer);
    f.volume = measureVolume(shape);
    return f;
}

std::string checkPlausible(const ShapeFacts& f, const Expectation& e, const std::string& op) {
    if (!f.valid) return op + ": the result is not a valid solid (" + f.faults + ").";
    if (f.solidCount != e.solidCount)
        return op + ": the result has " + std::to_string(f.solidCount) + " solids instead of " + std::to_string(e.solidCount) + ".";
    if (!std::isfinite(f.volume) || f.volume <= 0.0)
        return op + ": the result has the volume " + number(f.volume) + " mm^3; a solid needs a positive volume.";
    if (e.volume) {
        const double deviation = std::abs(f.volume - *e.volume) / std::abs(*e.volume);
        if (!(deviation <= e.relativeTolerance))
            return op + ": the volume is " + number(f.volume) + " mm^3 instead of " + number(*e.volume) + " mm^3 (relative deviation " +
                   number(deviation) + ", allowed " + number(e.relativeTolerance) + ").";
    }
    if (e.faceCount && f.faceCount != *e.faceCount)
        return op + ": the result has " + std::to_string(f.faceCount) + " faces instead of " + std::to_string(*e.faceCount) + ".";
    return {};
}

} // namespace hc::kernel
