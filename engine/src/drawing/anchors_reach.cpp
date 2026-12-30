#include "drawing/anchors_reach.hpp"

#include "model/shape_tools.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBndLib.hxx>
#include <BRepTopAdaptor_FClass2d.hxx>
#include <BRep_Tool.hxx>
#include <BndLib_Add3dCurve.hxx>
#include <Bnd_Box.hxx>
#include <ElSLib.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_BSplineSurface.hxx>
#include <Geom_BezierCurve.hxx>
#include <Geom_BezierSurface.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Sphere.hxx>
#include <gp_Torus.hxx>

#include <algorithm>
#include <cmath>
#include <optional>
#include <vector>

namespace hc::drawing {

namespace {

// How much farther (mm) something has to be able to reach before it is searched.
constexpr double kNoFarther = 1e-10;
// Between two checkpoints lie at most this many of the parts that take no time.
constexpr int kPartsPerCheckpoint = 256;

// Something free-form: what is known to hold it, looked into only when that reaches farther than everything found so far.
struct Search {
    TopoDS_Shape part;
    std::optional<Reach> holds;  // nothing: no quick answer, always looked into
    bool done = false;
};

Reach reachOf(const Bnd_Box& box) {
    Reach reach;
    if (box.IsVoid()) return reach;
    Bnd_Box tight = box;
    tight.SetGap(0.0);
    tight.Get(reach.low[0], reach.low[1], reach.low[2], reach.high[0], reach.high[1], reach.high[2]);
    return reach;
}

void addCurve(const BRepAdaptor_Curve& curve, Reach& reach) {
    Bnd_Box box;
    BndLib_Add3dCurve::AddOptimal(curve, 0.0, box);
    reach.add(reachOf(box));
}

// A spline lies inside the box around its control points.
template <class Spline>
Reach aroundPoles(const Spline& spline) {
    Reach reach;
    for (const gp_Pnt& p : spline->Poles()) reach.add(p.X(), p.Y(), p.Z());
    return reach;
}

std::optional<Reach> holding(const BRepAdaptor_Curve& curve) {
    if (curve.GetType() == GeomAbs_BSplineCurve) return aroundPoles(curve.BSpline());
    if (curve.GetType() == GeomAbs_BezierCurve) return aroundPoles(curve.Bezier());
    return std::nullopt;
}

std::optional<Reach> holding(const BRepAdaptor_Surface& surface) {
    if (surface.GetType() == GeomAbs_BSplineSurface) return aroundPoles(surface.BSpline());
    if (surface.GetType() == GeomAbs_BezierSurface) return aroundPoles(surface.Bezier());
    return std::nullopt;
}

gp_Dir axisDirection(int axis) { return gp_Dir(axis == 0 ? 1.0 : 0.0, axis == 1 ? 1.0 : 0.0, axis == 2 ? 1.0 : 0.0); }

bool fartherThan(const gp_Pnt& p, int axis, bool high, const Reach& reach) {
    const auto a = static_cast<std::size_t>(axis);
    const double at = p.Coord(axis + 1);
    return high ? at > reach.high[a] + kNoFarther : at < reach.low[a] - kNoFarther;
}

// The farthest point of a sphere or a torus towards each of the six sides counts when it lies on the face; where it does not, the face ends at an edge before it.
template <class FarthestPoint, class Parameters>
void addRoundFace(const TopoDS_Face& face, const FarthestPoint& farthest, const Parameters& parameters, Reach& reach) {
    std::optional<BRepTopAdaptor_FClass2d> inside;
    for (int axis = 0; axis < 3; ++axis)
        for (const bool high : {false, true}) {
            const gp_Pnt p = farthest(high ? axisDirection(axis) : axisDirection(axis).Reversed());
            if (!fartherThan(p, axis, high, reach)) continue;
            if (!inside) inside.emplace(face, 1e-9);
            if (inside->Perform(parameters(p), true) != TopAbs_OUT) reach.add(p.X(), p.Y(), p.Z());
        }
}

void addSphere(const TopoDS_Face& face, const gp_Sphere& sphere, Reach& reach) {
    addRoundFace(
        face, [&](const gp_Dir& d) { return gp_Pnt(sphere.Location().XYZ() + d.XYZ() * sphere.Radius()); },
        [&](const gp_Pnt& p) {
            double u = 0.0, v = 0.0;
            ElSLib::SphereParameters(sphere.Position(), sphere.Radius(), p, u, v);
            return gp_Pnt2d(u, v);
        },
        reach);
}

void addTorus(const TopoDS_Face& face, const BRepAdaptor_Surface& surface, const gp_Torus& torus, Reach& reach) {
    const gp_XYZ axis = torus.Axis().Direction().XYZ();
    // Along its own axis a torus reaches as far all the way around: that circle lies on the face as a whole or crosses an edge of it, so any one point of it says enough.
    const double u = 0.5 * (surface.FirstUParameter() + surface.LastUParameter());
    const gp_XYZ anywhere = torus.XAxis().Direction().XYZ() * std::cos(u) + torus.YAxis().Direction().XYZ() * std::sin(u);
    addRoundFace(
        face,
        [&](const gp_Dir& d) {
            gp_XYZ out = d.XYZ() - axis * (d.XYZ() * axis);
            const double length = out.Modulus();
            out = length > 1e-9 ? out / length : anywhere;
            return gp_Pnt(torus.Location().XYZ() + out * torus.MajorRadius() + d.XYZ() * torus.MinorRadius());
        },
        [&](const gp_Pnt& p) {
            double pu = 0.0, pv = 0.0;
            ElSLib::TorusParameters(torus.Position(), torus.MajorRadius(), torus.MinorRadius(), p, pu, pv);
            return gp_Pnt2d(pu, pv);
        },
        reach);
}

} // namespace

void Reach::add(double x, double y, double z) {
    const std::array<double, 3> p{x, y, z};
    for (std::size_t a = 0; a < 3; ++a) {
        low[a] = std::min(low[a], p[a]);
        high[a] = std::max(high[a], p[a]);
    }
}

void Reach::add(const Reach& other) {
    for (std::size_t a = 0; a < 3; ++a) {
        low[a] = std::min(low[a], other.low[a]);
        high[a] = std::max(high[a], other.high[a]);
    }
}

Reach Reach::moved(double x, double y, double z) const {
    const std::array<double, 3> way{x, y, z};
    Reach out = *this;
    for (std::size_t a = 0; a < 3; ++a) {
        out.low[a] += way[a];
        out.high[a] += way[a];
    }
    return out;
}

Reach reachOf(const TopoDS_Shape& shape, const std::function<void()>& checkpoint) {
    Reach reach;
    std::vector<Search> searches;
    int quick = 0;
    const auto next = [&] {
        if (checkpoint && quick++ % kPartsPerCheckpoint == 0) checkpoint();
    };
    model::detail::ShapeMap parts;
    TopExp::MapShapes(shape, TopAbs_EDGE, parts);
    for (const TopoDS_Shape& e : parts) {
        next();
        const TopoDS_Edge edge = TopoDS::Edge(e);
        if (BRep_Tool::Degenerated(edge) || !BRep_Tool::IsGeometric(edge)) continue;
        const BRepAdaptor_Curve curve(edge);
        // The ends of the curve, not the corners of the body: a corner of an imported body may lie beside them by its tolerance.
        for (const double t : {curve.FirstParameter(), curve.LastParameter()}) {
            const gp_Pnt p = curve.Value(t);
            reach.add(p.X(), p.Y(), p.Z());
        }
        if (curve.GetType() == GeomAbs_Line) continue;
        if (curve.GetType() == GeomAbs_Circle || curve.GetType() == GeomAbs_Ellipse) addCurve(curve, reach);
        else searches.push_back(Search{edge, holding(curve)});
    }
    parts.Clear();
    TopExp::MapShapes(shape, TopAbs_FACE, parts);
    for (const TopoDS_Shape& f : parts) {
        next();
        const TopoDS_Face face = TopoDS::Face(f);
        const BRepAdaptor_Surface surface(face, true);
        switch (surface.GetType()) {
        // Straight in one direction everywhere, so the farthest point lies at the end of a straight line: on an edge.
        case GeomAbs_Plane:
        case GeomAbs_Cylinder:
        case GeomAbs_Cone:
        case GeomAbs_SurfaceOfExtrusion: break;
        case GeomAbs_Sphere: addSphere(face, surface.Sphere(), reach); break;
        case GeomAbs_Torus:
            // One whose tube reaches over its axis has more farthest points than the rule knows.
            if (surface.Torus().MajorRadius() > surface.Torus().MinorRadius()) addTorus(face, surface, surface.Torus(), reach);
            else searches.push_back(Search{face, std::nullopt});
            break;
        default: searches.push_back(Search{face, holding(surface)});
        }
    }
    const auto look = [&](Search& s) {
        if (checkpoint) checkpoint();
        s.done = true;
        if (s.part.ShapeType() == TopAbs_EDGE) {
            addCurve(BRepAdaptor_Curve(TopoDS::Edge(s.part)), reach);
            return;
        }
        Bnd_Box box;
        BRepBndLib::AddOptimal(s.part, box, false, false);
        reach.add(reachOf(box));
    };
    for (Search& s : searches)
        if (!s.holds) look(s);
    // Towards each side the ones that may reach farthest come first, so most of the others need no look.
    std::vector<Search*> order;
    for (Search& s : searches)
        if (!s.done) order.push_back(&s);
    for (std::size_t a = 0; a < 3; ++a)
        for (const bool high : {false, true}) {
            const auto may = [&](const Search* s) { return high ? s->holds->high[a] : -s->holds->low[a]; };
            std::stable_sort(order.begin(), order.end(), [&](const Search* x, const Search* y) { return may(x) > may(y); });
            for (Search* s : order) {
                if (may(s) <= (high ? reach.high[a] : -reach.low[a]) + kNoFarther) break;
                if (!s->done) look(*s);
            }
        }
    return reach;
}

Reach reachOf(const mesh::TriangleMesh& mesh, const gp_Trsf& place) {
    Reach reach;
    const auto add = [&](const mesh::TriangleMesh& m) {
        for (const mesh::Point& p : m.points) {
            const gp_Pnt at = gp_Pnt(p[0], p[1], p[2]).Transformed(place);
            reach.add(at.X(), at.Y(), at.Z());
        }
    };
    add(mesh);
    for (const mesh::MeshPart& part : mesh.parts)
        if (part.mesh) add(*part.mesh);
    return reach;
}

} // namespace hc::drawing
