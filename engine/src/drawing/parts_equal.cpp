#include "drawing/parts_equal.hpp"

#include "model/shape_tools.hpp"

#include <BRepGProp.hxx>
#include <BRep_Tool.hxx>
#include <GProp_GProps.hxx>
#include <GeomAbs_Shape.hxx>
#include <Geom_BSplineCurve.hxx>
#include <NCollection_Array1.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopLoc_Location.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Vertex.hxx>
#include <gp_Ax3.hxx>
#include <gp_Circ.hxx>
#include <gp_Cone.hxx>
#include <gp_Cylinder.hxx>
#include <gp_Elips.hxx>
#include <gp_Sphere.hxx>
#include <gp_Torus.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <limits>
#include <optional>
#include <unordered_map>
#include <utility>

namespace hc::drawing {

namespace {

// The kinds of marks; that of an edge or face counts on from its kind of curve or surface.
constexpr int kCorner = 0, kMiddleOfEdge = 100, kMiddleOfFace = 200, kStart = 300, kOnSeam = 301;

bool finite(const gp_Pnt& p) { return std::isfinite(p.X()) && std::isfinite(p.Y()) && std::isfinite(p.Z()); }

// ------------------------------------------------------------------------------------------------ reading a body

void addMarks(PartForm& form, const model::detail::ShapeMap& corners, const std::vector<TopoDS_Edge>& seams) {
    // A corner is a real one where an edge ends that does not run back into itself.
    std::vector<bool> real(static_cast<std::size_t>(corners.Extent()) + 1, false);
    for (const PartForm::Edge& e : form.edges) {
        const auto kind = static_cast<int>(e.curve.GetType());
        form.marks.push_back({e.centre, kMiddleOfEdge + kind, e.length, 0.0, false});
        if (e.closed) {
            form.marks.push_back({e.curve.Value(e.curve.FirstParameter()), kStart, e.length, 0.0, true});
            continue;
        }
        for (TopExp_Explorer v(e.edge, TopAbs_VERTEX); v.More(); v.Next())
            if (const int i = corners.FindIndex(v.Current()); i > 0) real[static_cast<std::size_t>(i)] = true;
    }
    for (int i = 1; i <= corners.Extent(); ++i)
        form.marks.push_back({BRep_Tool::Pnt(TopoDS::Vertex(corners.FindKey(i))), real[static_cast<std::size_t>(i)] ? kCorner : kStart, 0.0, 0.0, !real[static_cast<std::size_t>(i)]});
    // Three on each seam: on a ring the ends and the middles of both lie in one line.
    for (const TopoDS_Edge& seam : seams) {
        const BRepAdaptor_Curve c(seam);
        for (const double share : {0.25, 0.5, 0.75}) form.marks.push_back({c.Value(c.FirstParameter() + share * (c.LastParameter() - c.FirstParameter())), kOnSeam, 0.0, 0.0, true});
    }
    for (const PartForm::Face& f : form.faces) form.marks.push_back({f.centre, kMiddleOfFace + static_cast<int>(f.surface.GetType()), f.area, 0.0, false});
    for (PartForm::Mark& m : form.marks) m.away = m.at.Distance(form.middle);
}

} // namespace

PartForm partFormOf(const TopoDS_Shape& shape, const std::function<void()>& checkpoint, const EqualLimits& limits) {
    PartForm form;
    form.shape = shape;
    model::detail::ShapeMap faces, edges, corners;
    TopExp::MapShapes(shape, TopAbs_FACE, faces);
    TopExp::MapShapes(shape, TopAbs_EDGE, edges);
    TopExp::MapShapes(shape, TopAbs_VERTEX, corners);
    GProp_GProps volume;
    BRepGProp::VolumeProperties(shape, volume);
    form.volume = volume.Mass();
    if (static_cast<std::size_t>(faces.Extent()) > limits.faces || static_cast<std::size_t>(edges.Extent()) > 4 * limits.faces) return form;

    // The seam of a closed surface and the point a cone or sphere shrinks to are no edges of the body. A seam has the same face on both sides; what lies between two
    // faces is an edge, also where both are pieces of one closed surface and the kernel says of it what it says of a seam.
    constexpr std::size_t kNoEdge = std::numeric_limits<std::size_t>::max();
    std::vector<std::size_t> place(static_cast<std::size_t>(edges.Extent()) + 1, kNoEdge);
    std::vector<bool> seam(place.size(), false);
    std::vector<const TopoDS_TShape*> once(place.size(), nullptr);  // the face an edge was met in last
    std::vector<TopoDS_Edge> seams;
    for (const TopoDS_Shape& f : faces)
        for (TopExp_Explorer e(f, TopAbs_EDGE); e.More(); e.Next()) {
            const TopoDS_Edge edge = TopoDS::Edge(e.Current());
            const auto i = static_cast<std::size_t>(edges.FindIndex(edge));
            if (BRep_Tool::Degenerated(edge) || !BRep_Tool::IsClosed(edge, TopoDS::Face(f))) continue;
            if (once[i] != f.TShape().get()) {
                once[i] = f.TShape().get();
            } else if (!seam[i]) {
                seam[i] = true;
                seams.push_back(edge);
            }
        }
    int done = 0;
    const auto next = [&] {
        if (checkpoint && done++ % 64 == 0) checkpoint();
    };
    for (int i = 1; i <= edges.Extent(); ++i) {
        next();
        const TopoDS_Edge edge = TopoDS::Edge(edges.FindKey(i));
        if (seam[static_cast<std::size_t>(i)] || BRep_Tool::Degenerated(edge)) continue;
        PartForm::Edge e;
        e.edge = edge;
        e.curve.Initialize(edge);
        GProp_GProps line;
        BRepGProp::LinearProperties(edge, line);
        e.length = line.Mass();
        e.centre = line.CentreOfMass();
        TopoDS_Vertex from, to;
        TopExp::Vertices(edge, from, to);
        e.closed = !from.IsNull() && from.IsSame(to);
        if (!finite(e.centre) || !std::isfinite(e.length)) return form;
        place[static_cast<std::size_t>(i)] = form.edges.size();
        form.edges.push_back(std::move(e));
    }
    gp_XYZ sum(0.0, 0.0, 0.0);
    for (const TopoDS_Shape& s : faces) {
        next();
        PartForm::Face f;
        f.face = TopoDS::Face(s);
        f.surface.Initialize(f.face, true);
        GProp_GProps area;
        BRepGProp::SurfaceProperties(f.face, area);
        f.area = area.Mass();
        f.centre = area.CentreOfMass();
        if (!finite(f.centre) || !std::isfinite(f.area)) return form;
        for (TopExp_Explorer e(f.face, TopAbs_EDGE); e.More(); e.Next())
            if (const std::size_t at = place[static_cast<std::size_t>(edges.FindIndex(e.Current()))]; at != kNoEdge) f.edges.push_back(at);
        std::sort(f.edges.begin(), f.edges.end());
        form.area += f.area;
        sum += f.centre.XYZ() * f.area;
        form.faces.push_back(std::move(f));
    }
    if (!(form.area > 0.0) || !std::isfinite(form.volume)) return form;
    form.middle = gp_Pnt(sum / form.area);
    addMarks(form, corners, seams);
    form.comparable = true;
    return form;
}

namespace {

// ------------------------------------------------------------------------------------------------ one curve, one surface

bool near(const gp_Pnt& a, const gp_Pnt& b) { return a.SquareDistance(b) <= kEqual * kEqual; }

// The same direction or the opposite one, so exactly that nothing `reach` mm away from the middle is off.
bool parallel(const gp_Dir& a, const gp_Dir& b, double reach) { return a.XYZ().Crossed(b.XYZ()).Modulus() * reach <= kEqual; }

double fromAxis(const gp_Pnt& p, const gp_Ax1& axis) { return gp_Vec(axis.Location(), p).Crossed(gp_Vec(axis.Direction())).Magnitude(); }

// Places along a parameter that tell a curve apart from every other of its pieces: `each` of them in every piece without a break. As shares of the whole range.
template <class Breaks>
std::optional<std::vector<double>> sharesOf(double first, double last, int pieces, int each, std::size_t most, const Breaks& breaks) {
    if (pieces < 1 || !(last > first) || static_cast<std::size_t>(pieces) > most / static_cast<std::size_t>(each)) return std::nullopt;
    NCollection_Array1<double> at(1, pieces + 1);
    breaks(at);
    std::vector<double> shares;
    for (int i = 1; i <= pieces; ++i)
        for (int k = 0; k < each; ++k) shares.push_back((at(i) + (at(i + 1) - at(i)) * k / each - first) / (last - first));
    shares.push_back(1.0);
    return shares;
}

class Pair {
public:
    explicit Pair(const EqualLimits& limits) : limits_(limits) {}

    bool sameCurve(const PartForm::Edge& x, const PartForm::Edge& y, const gp_Trsf& place) const {
        const BRepAdaptor_Curve &p = x.curve, &q = y.curve;
        const auto at = [&](double share) { return p.Value(p.FirstParameter() + share * (p.LastParameter() - p.FirstParameter())).Transformed(place); };
        const auto on = [&](double share) { return q.Value(q.FirstParameter() + share * (q.LastParameter() - q.FirstParameter())); };
        const auto sameEnds = [&] { return (near(at(0.0), on(0.0)) && near(at(1.0), on(1.0))) || (near(at(0.0), on(1.0)) && near(at(1.0), on(0.0))); };
        switch (p.GetType()) {
        case GeomAbs_Line: return sameEnds();
        case GeomAbs_Circle: {
            const gp_Circ c = p.Circle().Transformed(place), d = q.Circle();
            if (!near(c.Location(), d.Location()) || std::abs(c.Radius() - d.Radius()) > kEqual || !parallel(c.Axis().Direction(), d.Axis().Direction(), c.Radius())) return false;
            return x.closed || (sameEnds() && near(at(0.5), on(0.5)));
        }
        case GeomAbs_Ellipse: {
            const gp_Elips c = p.Ellipse().Transformed(place), d = q.Ellipse();
            if (!near(c.Location(), d.Location()) || std::abs(c.MajorRadius() - d.MajorRadius()) > kEqual || std::abs(c.MinorRadius() - d.MinorRadius()) > kEqual ||
                !parallel(c.Axis().Direction(), d.Axis().Direction(), c.MajorRadius()) || !parallel(c.XAxis().Direction(), d.XAxis().Direction(), c.MajorRadius()))
                return false;
            return x.closed || (sameEnds() && near(at(0.5), on(0.5)));
        }
        default: break;
        }
        const auto shares = sharesOf(p.FirstParameter(), p.LastParameter(), p.NbIntervals(GeomAbs_CN), degreeOf(p) + 1, limits_.points, [&](auto& t) { p.Intervals(t, GeomAbs_CN); });
        if (!shares) return false;
        for (const bool back : {false, true}) {
            const auto fits = [&](double s) { return near(at(s), on(back ? 1.0 - s : s)); };
            if (fits(0.0) && fits(0.5) && std::all_of(shares->begin(), shares->end(), fits)) return true;
        }
        return false;
    }

    bool sameSurface(const PartForm::Face& x, const PartForm::Face& y, const gp_Trsf& place) const {
        const BRepAdaptor_Surface &p = x.surface, &q = y.surface;
        const double v0 = p.FirstVParameter(), v1 = p.LastVParameter();
        const auto onAxis = [&](const gp_Ax1& axis, double along) { return axis.Location().Translated(gp_Vec(axis.Direction()) * along).Transformed(place); };
        switch (p.GetType()) {
        // Its borders, which are the same, leave no other one.
        case GeomAbs_Plane: return true;
        case GeomAbs_Cylinder: {
            const gp_Cylinder c = p.Cylinder(), d = q.Cylinder();
            return std::abs(c.Radius() - d.Radius()) <= kEqual && fromAxis(onAxis(c.Axis(), v0), d.Axis()) <= kEqual && fromAxis(onAxis(c.Axis(), v1), d.Axis()) <= kEqual;
        }
        case GeomAbs_Cone: {
            const gp_Cone c = p.Cone(), d = q.Cone();
            for (const double v : {v0, v1}) {
                const gp_Pnt o = onAxis(c.Axis(), v * std::cos(c.SemiAngle()));
                if (fromAxis(o, d.Axis()) > kEqual) return false;
                const double along = gp_Vec(d.Location(), o).Dot(gp_Vec(d.Axis().Direction()));
                if (std::abs(std::abs(c.RefRadius() + v * std::sin(c.SemiAngle())) - std::abs(d.RefRadius() + along * std::tan(d.SemiAngle()))) > kEqual) return false;
            }
            return true;
        }
        case GeomAbs_Sphere: return std::abs(p.Sphere().Radius() - q.Sphere().Radius()) <= kEqual && near(p.Sphere().Location().Transformed(place), q.Sphere().Location());
        case GeomAbs_Torus: {
            const gp_Torus c = p.Torus(), d = q.Torus();
            return std::abs(c.MajorRadius() - d.MajorRadius()) <= kEqual && std::abs(c.MinorRadius() - d.MinorRadius()) <= kEqual && near(c.Location().Transformed(place), d.Location()) &&
                   parallel(c.Axis().Direction().Transformed(place), d.Axis().Direction(), c.MajorRadius() + c.MinorRadius());
        }
        default: return sameFreeForm(p, q, place);
        }
    }

private:
    static int degreeOf(const BRepAdaptor_Curve& c) {
        const GeomAbs_CurveType kind = c.GetType();
        return std::clamp(kind == GeomAbs_BSplineCurve || kind == GeomAbs_BezierCurve ? c.Degree() : 8, 3, 25);
    }

    // The two directions of the parameters may be exchanged and turned around, as they are when the same face was made from the other side.
    bool sameFreeForm(const BRepAdaptor_Surface& p, const BRepAdaptor_Surface& q, const gp_Trsf& place) const {
        const double u0 = p.FirstUParameter(), du = p.LastUParameter() - u0, v0 = p.FirstVParameter(), dv = p.LastVParameter() - v0;
        const double s0 = q.FirstUParameter(), ds = q.LastUParameter() - s0, t0 = q.FirstVParameter(), dt = q.LastVParameter() - t0;
        const auto fits = [&](int way, double u, double v) {
            double s = (way & 1) != 0 ? v : u, t = (way & 1) != 0 ? u : v;
            if ((way & 2) != 0) s = 1.0 - s;
            if ((way & 4) != 0) t = 1.0 - t;
            return near(p.Value(u0 + u * du, v0 + v * dv).Transformed(place), q.Value(s0 + s * ds, t0 + t * dt));
        };
        std::optional<std::vector<double>> us, vs;
        const GeomAbs_SurfaceType kind = p.GetType();
        const bool spline = kind == GeomAbs_BSplineSurface || kind == GeomAbs_BezierSurface;
        for (int way = 0; way < 8; ++way) {
            bool all = true;
            for (int i = 0; i < 9 && all; ++i) all = fits(way, 0.15 + 0.35 * (i % 3), 0.15 + 0.35 * (i / 3));
            if (!all) continue;
            if (!us) {
                us = sharesOf(u0, u0 + du, p.NbUIntervals(GeomAbs_CN), std::clamp(spline ? p.UDegree() : 8, 1, 25) + 1, limits_.points, [&](auto& t) { p.UIntervals(t, GeomAbs_CN); });
                vs = sharesOf(v0, v0 + dv, p.NbVIntervals(GeomAbs_CN), std::clamp(spline ? p.VDegree() : 8, 1, 25) + 1, limits_.points, [&](auto& t) { p.VIntervals(t, GeomAbs_CN); });
            }
            if (!us || !vs || us->size() > limits_.points / vs->size()) return false;
            for (std::size_t i = 0; i < us->size() && all; ++i)
                for (std::size_t k = 0; k < vs->size() && all; ++k) all = fits(way, (*us)[i], (*vs)[k]);
            if (all) return true;
        }
        return false;
    }

    const EqualLimits& limits_;
};

// ------------------------------------------------------------------------------------------------ the proof

// The middles of the edges or faces of a body, to find the ones at a place.
class Places {
public:
    template <class List>
    explicit Places(const List& list) {
        cells_.reserve(list.size());
        for (std::size_t i = 0; i < list.size(); ++i) cells_.emplace(key(cell(list[i].centre.X()), cell(list[i].centre.Y()), cell(list[i].centre.Z())), i);
    }

    // The first one near the place that `fits` accepts.
    template <class Fits>
    std::optional<std::size_t> find(const gp_Pnt& at, const Fits& fits) const {
        std::array<std::array<double, 2>, 3> range{};
        for (std::size_t a = 0; a < 3; ++a) range[a] = {cell(at.Coord(static_cast<int>(a) + 1) - kEqual), cell(at.Coord(static_cast<int>(a) + 1) + kEqual)};
        for (int corner = 0; corner < 8; ++corner) {
            std::array<double, 3> c{};
            bool again = false;  // the place is no nearer than the tolerance to the next cell this way
            for (std::size_t a = 0; a < 3; ++a) {
                const bool next = (corner >> a & 1) != 0;
                again |= next && range[a][0] == range[a][1];
                c[a] = range[a][next ? 1 : 0];
            }
            if (again) continue;
            const auto [from, to] = cells_.equal_range(key(c[0], c[1], c[2]));
            for (auto it = from; it != to; ++it)
                if (fits(it->second)) return it->second;
        }
        return std::nullopt;
    }

private:
    static double cell(double v) { return std::floor(v / 0.01); }
    static std::uint64_t key(double x, double y, double z) {
        std::uint64_t h = 14695981039346656037ULL;
        for (const double v : {x, y, z}) h = (h ^ static_cast<std::uint64_t>(static_cast<std::int64_t>(std::clamp(v, -9e18, 9e18)))) * 1099511628211ULL, h ^= h >> 29;
        return h;
    }
    std::unordered_multimap<std::uint64_t, std::size_t> cells_;
};

class Proof {
public:
    Proof(const PartForm& a, const PartForm& b, const EqualLimits& limits) : a_(a), b_(b), pair_(limits), edgesOfB_(b.edges), facesOfB_(b.faces) {}

    bool holds(const gp_Trsf& place) {
        std::vector<bool> taken(b_.edges.size(), false);
        std::vector<std::size_t> edgeAt(a_.edges.size());
        for (std::size_t i = 0; i < a_.edges.size(); ++i) {
            const PartForm::Edge& x = a_.edges[i];
            const gp_Pnt middle = x.centre.Transformed(place);
            const auto found = edgesOfB_.find(middle, [&](std::size_t k) {
                const PartForm::Edge& y = b_.edges[k];
                return !taken[k] && x.closed == y.closed && x.curve.GetType() == y.curve.GetType() && near(middle, y.centre) && std::abs(x.length - y.length) <= 10.0 * kEqual + 1e-6 * x.length &&
                       pair_.sameCurve(x, y, place);
            });
            if (!found) return false;
            taken[*found] = true;
            edgeAt[i] = *found;
        }
        taken.assign(b_.faces.size(), false);
        std::vector<std::size_t> borders;
        for (const PartForm::Face& x : a_.faces) {
            const gp_Pnt middle = x.centre.Transformed(place);
            borders.clear();
            for (const std::size_t e : x.edges) borders.push_back(edgeAt[e]);
            std::sort(borders.begin(), borders.end());
            const auto found = facesOfB_.find(middle, [&](std::size_t k) {
                const PartForm::Face& y = b_.faces[k];
                return !taken[k] && x.surface.GetType() == y.surface.GetType() && near(middle, y.centre) && borders == y.edges && pair_.sameSurface(x, y, place);
            });
            if (!found) return false;
            taken[*found] = true;
        }
        return true;
    }

private:
    const PartForm &a_, &b_;
    Pair pair_;
    Places edgesOfB_, facesOfB_;
};

// Two places of the first body that tell best how it is turned: of the kinds that come least often, and well apart from the middle and from each other.
std::optional<std::pair<std::size_t, std::size_t>> twoMarks(const PartForm& form) {
    const std::vector<PartForm::Mark>& marks = form.marks;
    std::vector<std::size_t> order(marks.size());
    for (std::size_t i = 0; i < order.size(); ++i) order[i] = i;
    std::sort(order.begin(), order.end(), [&](std::size_t x, std::size_t y) { return std::pair(marks[x].kind, marks[x].away) < std::pair(marks[y].kind, marks[y].away); });
    std::vector<std::size_t> alike(marks.size());
    for (std::size_t i = 0, from = 0, to = 0; i < order.size(); ++i) {
        const PartForm::Mark& m = marks[order[i]];
        const auto same = [&](std::size_t k) { return marks[order[k]].kind == m.kind && std::abs(marks[order[k]].away - m.away) <= 2.0 * kEqual; };
        while (!same(from)) ++from;
        for (to = std::max(to, i); to < order.size() && same(to);) ++to;
        alike[order[i]] = to - from;
    }
    // Far enough away means against what there is: across a long narrow strip that is little.
    const auto best = [&](const auto& distance) {
        double farthest = 0.0;
        for (const PartForm::Mark& m : marks) farthest = std::max(farthest, distance(m));
        const double least = std::max(0.2 * farthest, 10.0 * kEqual);
        std::optional<std::size_t> found;
        double reach = 0.0;
        for (std::size_t i = 0; i < marks.size(); ++i) {
            const double d = distance(marks[i]);
            if (d < least) continue;
            const auto rank = [&](std::size_t k) { return std::pair(marks[k].chosen, alike[k]); };
            if (!found || rank(i) < rank(*found) || (rank(i) == rank(*found) && d > reach * (1.0 + 1e-9))) found = i, reach = d;
        }
        return found;
    };
    const auto first = best([](const PartForm::Mark& m) { return m.away; });
    if (!first) return std::nullopt;
    const gp_Dir way(gp_Vec(form.middle, marks[*first].at));
    const auto second = best([&](const PartForm::Mark& m) { return gp_Vec(form.middle, m.at).Crossed(gp_Vec(way)).Magnitude(); });
    if (!second) return std::nullopt;
    return std::pair(*first, *second);
}

// Two places of one shape; only a turn and a move lie between them.
bool verySameShape(const TopoDS_Shape& a, const TopoDS_Shape& b) {
    const auto rigid = [](const TopoDS_Shape& s) {
        const gp_Trsf t = s.Location().Transformation();
        return !t.IsNegative() && std::abs(t.ScaleFactor() - 1.0) < 1e-12;
    };
    return a.IsPartner(b) && a.Orientation() == b.Orientation() && rigid(a) && rigid(b);
}

} // namespace

std::optional<gp_Trsf> ontoEqual(const PartForm& a, const PartForm& b, const std::function<void()>& checkpoint, const EqualLimits& limits) {
    if (verySameShape(a.shape, b.shape)) return b.shape.Location().Transformation() * a.shape.Location().Transformation().Inverted();
    if (!a.comparable || !b.comparable || a.faces.size() != b.faces.size() || a.edges.size() != b.edges.size()) return std::nullopt;
    // What a shift of the whole surface by the tolerance changes at most, with room for how exactly the kernel measures.
    if (std::abs(a.area - b.area) > 1e-5 * a.area + 100.0 * kEqual || std::abs(a.volume - b.volume) > kEqual * a.area + 1e-6 * std::abs(a.volume)) return std::nullopt;
    const auto chosen = twoMarks(a);
    if (!chosen) return std::nullopt;
    const PartForm::Mark &a1 = a.marks[chosen->first], &a2 = a.marks[chosen->second];
    const auto like = [&](const PartForm::Mark& m) {
        std::vector<const PartForm::Mark*> out;
        for (const PartForm::Mark& n : b.marks)
            if (n.kind == m.kind && std::abs(n.away - m.away) <= 2.0 * kEqual && std::abs(n.size - m.size) <= 100.0 * kEqual + 1e-5 * m.size) out.push_back(&n);
        return out;
    };
    const auto firsts = like(a1), seconds = like(a2);
    if (firsts.empty() || seconds.empty() || firsts.size() > limits.pairs / seconds.size()) return std::nullopt;
    const gp_Vec x(a.middle, a1.at), y(a.middle, a2.at);
    const gp_Ax3 from(a.middle, gp_Dir(x.Crossed(y)), gp_Dir(x));
    const double apart = a1.at.Distance(a2.at);
    Proof proof(a, b, limits);
    std::size_t tries = 0;
    for (const PartForm::Mark* b1 : firsts)
        for (const PartForm::Mark* b2 : seconds) {
            if (std::abs(b1->at.Distance(b2->at) - apart) > 2.0 * kEqual) continue;
            const gp_Vec s(b.middle, b1->at), t(b.middle, b2->at), across = s.Crossed(t);
            if (s.Magnitude() < kEqual || across.Magnitude() < kEqual * s.Magnitude()) continue;
            if (tries == limits.tries) return std::nullopt;
            ++tries;
            if (checkpoint) checkpoint();
            gp_Trsf place;
            place.SetDisplacement(from, gp_Ax3(b.middle, gp_Dir(across), gp_Dir(s)));
            if (proof.holds(place)) return place;
        }
    return std::nullopt;
}

} // namespace hc::drawing
