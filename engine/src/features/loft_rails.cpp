#include "features/loft_rails.hpp"

#include "features/feature.hpp"
#include "kernel/curve_length.hpp"
#include "model/shape_tools.hpp"

#include <BRepAdaptor_CompCurve.hxx>
#include <BRepAdaptor_Curve.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <Geom_BSplineCurve.hxx>
#include <NCollection_HArray1.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Iterator.hxx>
#include <TopoDS_Vertex.hxx>
#include <gp_Ax1.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <limits>

namespace hc::features {

using model::detail::exactText;

namespace {

// Samples of a curved blended piece (the blend is interpolated through them); a straight pair needs only its ends.
constexpr int kBlendSamples = 17;

// A piece of an outline walked in the direction the loop runs, by fractions of its arc length.
class Walk {
public:
    explicit Walk(const TopoDS_Edge& edge)
        : curve_(edge), f_(curve_.FirstParameter()), l_(curve_.LastParameter()), reversed_(edge.Orientation() == TopAbs_REVERSED) {
        const GeomAbs_CurveType type = curve_.GetType();
        uniform_ = type == GeomAbs_Line || type == GeomAbs_Circle;
        straight_ = type == GeomAbs_Line;
        length_ = kernel::curveLength(curve_);
    }

    bool straight() const { return straight_; }

    gp_Pnt at(double fraction) const {
        if (fraction <= 0.0) return curve_.Value(reversed_ ? l_ : f_);
        if (fraction >= 1.0) return curve_.Value(reversed_ ? f_ : l_);
        double t = 0.0;
        if (uniform_) {
            t = reversed_ ? l_ - fraction * (l_ - f_) : f_ + fraction * (l_ - f_);
        } else {
            const std::optional<double> found = kernel::parameterAtLength(curve_, reversed_ ? -fraction * length_ : fraction * length_, reversed_ ? l_ : f_);
            if (!found) throw Standard_Failure("a point at a fraction of a section's arc length was not found");
            t = *found;
        }
        return curve_.Value(t);
    }

private:
    BRepAdaptor_Curve curve_;
    double f_ = 0.0, l_ = 0.0, length_ = 0.0;
    bool reversed_ = false, uniform_ = false, straight_ = false;
};

gp_Pnt mix(const gp_Pnt& a, const gp_Pnt& b, double s) { return gp_Pnt(a.XYZ() * (1.0 - s) + b.XYZ() * s); }

// The parameter of the rail's composite curve nearest to p: the best of 256 samples, then a golden-section search around it.
double nearestParameter(const BRepAdaptor_CompCurve& rail, const gp_Pnt& p) {
    const double first = rail.FirstParameter(), last = rail.LastParameter();
    constexpr int kSamples = 256;
    int best = 0;
    double bestDistance = std::numeric_limits<double>::infinity();
    for (int i = 0; i <= kSamples; ++i) {
        const double d = rail.Value(first + (last - first) * i / kSamples).Distance(p);
        if (d < bestDistance) {
            bestDistance = d;
            best = i;
        }
    }
    double lo = first + (last - first) * std::max(best - 1, 0) / kSamples;
    double hi = first + (last - first) * std::min(best + 1, kSamples) / kSamples;
    const double ratio = (std::sqrt(5.0) - 1.0) / 2.0;
    for (int k = 0; k < 100; ++k) {
        const double a = hi - ratio * (hi - lo), b = lo + ratio * (hi - lo);
        if (rail.Value(a).Distance(p) < rail.Value(b).Distance(p)) hi = b;
        else lo = a;
    }
    return (lo + hi) / 2.0;
}

// The blend of two neighbouring stations at the fraction s, as a closed wire with shared vertices; a point stays a point.
TopoDS_Wire blendWire(const LoftStation& a, const LoftStation& b, double s) {
    const std::size_t n = a.point ? b.edges.size() : a.edges.size();
    if (n == 0) throw Standard_Failure("a loft between two points has no outline");
    std::vector<std::optional<Walk>> walksA(n), walksB(n);
    for (std::size_t j = 0; j < n; ++j) {
        if (!a.point) walksA[j].emplace(a.edges[j]);
        if (!b.point) walksB[j].emplace(b.edges[j]);
    }
    const auto pointA = [&](std::size_t j, double fraction) { return a.point ? *a.point : walksA[j]->at(fraction); };
    const auto pointB = [&](std::size_t j, double fraction) { return b.point ? *b.point : walksB[j]->at(fraction); };

    std::vector<TopoDS_Vertex> vertices;
    for (std::size_t j = 0; j < n; ++j) vertices.push_back(BRepBuilderAPI_MakeVertex(mix(pointA(j, 0.0), pointB(j, 0.0), s)).Vertex());
    BRep_Builder builder;
    TopoDS_Wire wire;
    builder.MakeWire(wire);
    for (std::size_t j = 0; j < n; ++j) {
        const TopoDS_Vertex& from = vertices[j];
        const TopoDS_Vertex& to = vertices[(j + 1) % n];
        const bool straight = (a.point || walksA[j]->straight()) && (b.point || walksB[j]->straight());
        TopoDS_Edge edge;
        if (straight) {
            BRepBuilderAPI_MakeEdge make(from, to);
            if (!make.IsDone()) throw Standard_Failure("a straight piece of an intermediate loft section could not be made");
            edge = make.Edge();
        } else {
            occ::handle<NCollection_HArray1<gp_Pnt>> points = new NCollection_HArray1<gp_Pnt>(1, kBlendSamples);
            for (int k = 0; k < kBlendSamples; ++k) {
                const double fraction = static_cast<double>(k) / (kBlendSamples - 1);
                gp_Pnt q = mix(pointA(j, fraction), pointB(j, fraction), s);
                if (k == 0) q = BRep_Tool::Pnt(from);
                if (k == kBlendSamples - 1) q = BRep_Tool::Pnt(to);
                points->SetValue(k + 1, q);
            }
            // A closed piece (a whole circle as the only piece) cannot be interpolated as an open curve: periodic then.
            const bool periodic = from.IsSame(to);
            if (periodic) {
                occ::handle<NCollection_HArray1<gp_Pnt>> open = new NCollection_HArray1<gp_Pnt>(1, kBlendSamples - 1);
                for (int k = 1; k < kBlendSamples; ++k) open->SetValue(k, points->Value(k));
                points = open;
            }
            GeomAPI_Interpolate interpolation(points, periodic, Precision::Confusion());
            interpolation.Perform();
            if (!interpolation.IsDone()) throw Standard_Failure("a curved piece of an intermediate loft section could not be interpolated");
            const occ::handle<Geom_BSplineCurve> curve = interpolation.Curve();
            BRepBuilderAPI_MakeEdge make = periodic ? BRepBuilderAPI_MakeEdge(curve, from, to, curve->FirstParameter(), curve->LastParameter())
                                                    : BRepBuilderAPI_MakeEdge(curve, from, to);
            if (!make.IsDone()) throw Standard_Failure("a curved piece of an intermediate loft section could not be made");
            edge = make.Edge();
        }
        builder.Add(wire, edge);
    }
    wire.Closed(true);
    return wire;
}

// The similarity that takes each track point onto its rail point (see the header): one pair turns and scales about the centre
// c with the plane normal n (and shifts along n so the pair meets); two pairs take t1 t2 onto q1 q2.
gp_Trsf similarity(const std::vector<gp_Pnt>& tracks, const std::vector<gp_Pnt>& onRails, const gp_Pnt& c, const gp_Dir& n) {
    const gp_Vec normal(n);
    const auto inPlane = [&](const gp_Vec& v) { return v - normal * v.Dot(normal); };
    const auto turnAndScale = [&](const gp_Vec& from, const gp_Vec& to, double& k, double& angle) {
        k = to.Magnitude() / from.Magnitude();
        angle = std::atan2(from.Crossed(to).Dot(normal), from.Dot(to));
    };
    gp_Trsf out;
    const bool two = tracks.size() == 2 && inPlane(gp_Vec(tracks[0], tracks[1])).Magnitude() > 1e-9;
    if (two) {
        const gp_Vec from = inPlane(gp_Vec(tracks[0], tracks[1])), to = inPlane(gp_Vec(onRails[0], onRails[1]));
        double k = 1.0, angle = 0.0;
        turnAndScale(from, to, k, angle);
        gp_Trsf toOrigin, turn, scale, place;
        toOrigin.SetTranslation(gp_Vec(tracks[0], gp_Pnt(0, 0, 0)));
        turn.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), n), angle);
        scale.SetScale(gp_Pnt(0, 0, 0), k);
        place.SetTranslation(gp_Vec(gp_Pnt(0, 0, 0), onRails[0]));
        out = place * scale * turn * toOrigin;
        return out;
    }
    const gp_Vec from = inPlane(gp_Vec(c, tracks[0])), to = inPlane(gp_Vec(c, onRails[0]));
    if (from.Magnitude() < 1e-9 || to.Magnitude() < 1e-9) {
        // The rail runs through the centre: only a shift can take the track point onto it.
        out.SetTranslation(gp_Vec(tracks[0], onRails[0]));
        return out;
    }
    double k = 1.0, angle = 0.0;
    turnAndScale(from, to, k, angle);
    gp_Trsf toOrigin, turn, scale, place;
    toOrigin.SetTranslation(gp_Vec(c, gp_Pnt(0, 0, 0)));
    turn.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), n), angle);
    scale.SetScale(gp_Pnt(0, 0, 0), k);
    // Back to the centre, shifted along the normal by what the track point's height above the plane became.
    const double along = gp_Vec(c, onRails[0]).Dot(normal) - k * gp_Vec(c, tracks[0]).Dot(normal);
    place.SetTranslation(gp_Vec(gp_Pnt(0, 0, 0), c) + normal * along);
    out = place * scale * turn * toOrigin;
    return out;
}

} // namespace

TopoDS_Wire stationWire(const LoftStation& station) {
    if (station.edges.empty()) throw EngineError(protocol::err::kInternal, "A loft section without an outline has no wire.");
    BRep_Builder builder;
    TopoDS_Wire wire;
    builder.MakeWire(wire);
    for (const TopoDS_Edge& e : station.edges) builder.Add(wire, e);
    wire.Closed(true);
    return wire;
}

RailPlan planRails(const std::vector<LoftStation>& sections, const std::vector<LoftRail>& rails, const std::vector<std::string>& sectionRefs, const std::string& what) {
    RailPlan plan;
    if (rails.size() > kMaxRails) {
        plan.problem = makeProblem(protocol::problem::kUnsupportedFeature,
                                   what + ": a loft follows at most " + std::to_string(kMaxRails) + " rails, this one has " + std::to_string(rails.size()) + ".");
        return plan;
    }
    for (const LoftRail& rail : rails) {
        TopoDS_Vertex first, last;
        TopExp::Vertices(rail.wire, first, last);
        if (rail.wire.Closed() || (!first.IsNull() && first.IsSame(last))) {
            plan.problem = makeProblem(protocol::problem::kReferenceUnsuitable,
                                       what + ": the rail " + rail.name + " is closed; a rail runs from the first section to the last.", {rail.name});
            return plan;
        }
        const BRepAdaptor_CompCurve curve(rail.wire);
        RailPlan::Rail planned{rail.name, rail.wire, {}};
        for (std::size_t k = 0; k < sections.size(); ++k) {
            const LoftStation& s = sections[k];
            const TopoDS_Shape target = s.point ? TopoDS_Shape(BRepBuilderAPI_MakeVertex(*s.point).Vertex()) : TopoDS_Shape(stationWire(s));
            BRepExtrema_DistShapeShape distance(rail.wire, target);
            if (!distance.IsDone() || distance.NbSolution() < 1 || distance.Value() > kRailTouch) {
                const std::string gap = distance.IsDone() ? " (it passes " + exactText(distance.Value()) + " mm from it)" : "";
                plan.problem = makeProblem(protocol::problem::kRailOffSection,
                                           what + ": the rail " + rail.name + " does not touch section " + std::to_string(k + 1) + gap + "; a rail must touch every section.",
                                           {rail.name, sectionRefs[k]});
                return plan;
            }
            planned.at.push_back(nearestParameter(curve, distance.PointOnShape1(1)));
        }
        // Through the sections in their order: the places increase or decrease along the rail.
        bool up = true, down = true;
        for (std::size_t k = 1; k < planned.at.size(); ++k) {
            up = up && planned.at[k] > planned.at[k - 1];
            down = down && planned.at[k] < planned.at[k - 1];
        }
        if (!up && !down) {
            plan.problem = makeProblem(protocol::problem::kReferenceUnsuitable,
                                       what + ": the rail " + rail.name + " does not run through the sections in their order; it must meet them one after the other.", {rail.name});
            return plan;
        }
        plan.rails.push_back(std::move(planned));
    }
    return plan;
}

RailStations railStations(const std::vector<LoftStation>& sections, const RailPlan& plan, int perGap, const std::string& what) {
    RailStations out;
    std::vector<occ::handle<BRepAdaptor_CompCurve>> curves;
    for (const RailPlan::Rail& r : plan.rails) curves.push_back(new BRepAdaptor_CompCurve(r.wire));
    for (std::size_t i = 0; i < sections.size(); ++i) {
        out.stations.push_back(sections[i]);
        if (i + 1 == sections.size()) break;
        const LoftStation& a = sections[i];
        const LoftStation& b = sections[i + 1];
        for (int j = 1; j <= perGap; ++j) {
            const double s = static_cast<double>(j) / (perGap + 1);
            const gp_Pnt c = mix(a.centre, b.centre, s);
            gp_Vec nv = gp_Vec(a.normal) * (1.0 - s) + gp_Vec(b.normal) * s;
            if (nv.Magnitude() < 1e-12) nv = gp_Vec(a.normal);
            const gp_Dir n(nv);
            const TopoDS_Wire blend = blendWire(a, b, s);

            std::vector<gp_Pnt> tracks, onRails;
            for (std::size_t r = 0; r < plan.rails.size(); ++r) {
                const BRepAdaptor_CompCurve& curve = *curves[r];
                double lo = plan.rails[r].at[i], hi = plan.rails[r].at[i + 1];
                const auto height = [&](double u) { return gp_Vec(c, curve.Value(u)).Dot(gp_Vec(n)); };
                double hLo = height(lo), hHi = height(hi);
                if (hLo * hHi > 0.0) {
                    out.problem = makeProblem(protocol::problem::kReferenceUnsuitable,
                                              what + ": the rail " + plan.rails[r].name + " does not cross the loft between sections " + std::to_string(i + 1) + " and " +
                                                  std::to_string(i + 2) + "; it runs back or beside it.",
                                              {plan.rails[r].name});
                    return out;
                }
                for (int k = 0; k < 80; ++k) {
                    const double mid = (lo + hi) / 2.0;
                    const double hMid = height(mid);
                    if ((hMid <= 0.0) == (hLo <= 0.0)) {
                        lo = mid;
                        hLo = hMid;
                    } else {
                        hi = mid;
                        hHi = hMid;
                    }
                }
                const gp_Pnt q = curve.Value((lo + hi) / 2.0);
                BRepExtrema_DistShapeShape nearest(BRepBuilderAPI_MakeVertex(q).Vertex(), blend);
                if (!nearest.IsDone() || nearest.NbSolution() < 1) throw Standard_Failure("the nearest point of an intermediate loft section was not found");
                tracks.push_back(nearest.PointOnShape2(1));
                onRails.push_back(q);
            }
            const gp_Trsf map = similarity(tracks, onRails, c, n);
            for (std::size_t r = 0; r < tracks.size(); ++r)
                if (tracks[r].Transformed(map).Distance(onRails[r]) > 1e-7)
                    throw EngineError(protocol::err::kInternal, what + ": an intermediate section of the rails misses its rail by " +
                                                                    exactText(tracks[r].Transformed(map).Distance(onRails[r])) + " mm.");
            BRepBuilderAPI_Transform moved(blend, map, true);
            if (!moved.IsDone()) throw Standard_Failure("an intermediate loft section could not be moved onto the rails");
            LoftStation station;
            for (TopoDS_Iterator it(moved.Shape()); it.More(); it.Next()) station.edges.push_back(TopoDS::Edge(it.Value()));
            station.centre = c.Transformed(map);
            station.normal = n;
            out.stations.push_back(std::move(station));
        }
    }
    return out;
}

double railDeviation(const TopoDS_Shape& faces, const RailPlan& plan, int samplesPerGap) {
    double worst = 0.0;
    for (const RailPlan::Rail& r : plan.rails) {
        const BRepAdaptor_CompCurve curve(r.wire);
        for (std::size_t i = 0; i + 1 < r.at.size(); ++i)
            for (int j = 0; j <= samplesPerGap; ++j) {
                const double u = r.at[i] + (r.at[i + 1] - r.at[i]) * j / samplesPerGap;
                BRepExtrema_DistShapeShape d(BRepBuilderAPI_MakeVertex(curve.Value(u)).Vertex(), faces);
                if (!d.IsDone()) return std::numeric_limits<double>::infinity();
                worst = std::max(worst, d.Value());
            }
    }
    return worst;
}

} // namespace hc::features
