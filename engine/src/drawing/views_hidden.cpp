#include "drawing/views_hidden.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepLProp_SLProps.hxx>
#include <BRep_Builder.hxx>
#include <BRepTopAdaptor_FClass2d.hxx>
#include <BRep_Tool.hxx>
#include <GeomAbs_Shape.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_BSplineSurface.hxx>
#include <Geom2d_Curve.hxx>
#include <HLRAlgo.hxx>
#include <HLRAlgo_EdgeIterator.hxx>
#include <HLRAlgo_WiresBlock.hxx>
#include <HLRBRep_Curve.hxx>
#include <HLRBRep_EdgeData.hxx>
#include <HLRBRep_FaceData.hxx>
#include <HLRBRep_FaceIterator.hxx>
#include <HLRBRep_Hider.hxx>
#include <HLRBRep_Intersector.hxx>
#include <HLRBRep_ShapeToHLR.hxx>
#include <HLRBRep_Surface.hxx>
#include <HLRTopoBRep_Data.hxx>
#include <IntCurveSurface_IntersectionPoint.hxx>
#include <NCollection_IndexedDataMap.hxx>
#include <NCollection_IndexedMap.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <Standard_Real.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <gp_Lin.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>
#include <gp_Vec2d.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <limits>
#include <mutex>
#include <numbers>
#include <optional>
#include <tuple>
#include <utility>

namespace hc::drawing {

namespace {

using Box = HLRAlgo_EdgesBlock::MinMaxIndices;

// Two directions this close (radians) are one: an accuracy of the calculation, no choice of what counts as smooth.
constexpr double kSameNormal = 0.01 * std::numbers::pi / 180.0;

// The kernel packs two bounds into each number, 15 bits each; a difference that is negative in either half sets the bit above it.
bool below(int max, int min) { return ((static_cast<unsigned>(max) - static_cast<unsigned>(min)) & 0x80008000u) != 0; }

// Whether hiding can reach hidden: they overlap in the picture, and hiding is not all behind. The kernel's own test (HLRBRep_Data::NextEdge).
bool reaches(const Box& hiding, const Box& hidden) {
    for (int k = 0; k < 7; ++k)
        if (below(hiding.Max[k], hidden.Min[k]) || below(hidden.Max[k], hiding.Min[k])) return false;
    return !below(hiding.Max[7], hidden.Min[7]);
}

// Whether two faces have the same normal along the edge between them, where the kernel made no note of it.
bool sameNormals(const TopoDS_Edge& edge, const TopoDS_Face& a, const TopoDS_Face& b) {
    for (const double part : {0.1, 0.5, 0.9}) {
        gp_Dir normal[2];
        int n = 0;
        for (const TopoDS_Face& f : {a, b}) {
            double first = 0.0, last = 0.0;
            const occ::handle<Geom2d_Curve> on = BRep_Tool::CurveOnSurface(edge, f, first, last);
            if (on.IsNull()) return false;
            const gp_Pnt2d at = on->Value(first + part * (last - first));
            BRepLProp_SLProps props(BRepAdaptor_Surface(f, false), at.X(), at.Y(), 1, Precision::Confusion());
            if (!props.IsNormalDefined()) return false;
            normal[n] = props.Normal();
            if (f.Orientation() == TopAbs_REVERSED) normal[n].Reverse();
            ++n;
        }
        if (normal[0].Angle(normal[1]) > kSameNormal) return false;
    }
    return true;
}

bool isFreeform(const TopoDS_Shape& face) {
    switch (BRepAdaptor_Surface(TopoDS::Face(face), false).GetType()) {
    case GeomAbs_Plane:
    case GeomAbs_Cylinder:
    case GeomAbs_Cone:
    case GeomAbs_Sphere:
    case GeomAbs_Torus: return false;
    default: return true;
    }
}

constexpr Extent kNowhere{{RealLast(), RealLast(), RealLast()}, {RealFirst(), RealFirst(), RealFirst()}};

void widen(Extent& e, const gp_Pnt& p) {
    for (int i = 0; i < 3; ++i) {
        e.low[i] = std::min(e.low[i], p.Coord(i + 1));
        e.high[i] = std::max(e.high[i], p.Coord(i + 1));
    }
}

void widen(Extent& e, const Extent& by) {
    for (int i = 0; i < 3; ++i) {
        e.low[i] = std::min(e.low[i], by.low[i]);
        e.high[i] = std::max(e.high[i], by.high[i]);
    }
}

// Whether front can cover some of back. The margin is far above every rounding.
bool canCover(const Extent& front, const Extent& back) {
    constexpr double margin = 1e-3;
    for (int i = 0; i < 2; ++i)
        if (front.low[i] > back.high[i] + margin || back.low[i] > front.high[i] + margin) return false;
    return front.high[2] + margin >= back.low[2];
}

// The parts of an edge one after the other, each inside its extent. Empty: not known.
std::vector<Extent> partsOf(const HLRBRep_Curve& edge, const gp_Trsf& toPicture) {
    std::vector<Extent> parts;
    const BRepAdaptor_Curve& curve = edge.GetCurve();
    const double first = curve.FirstParameter(), last = curve.LastParameter();
    if (curve.GetType() == GeomAbs_Line) {
        constexpr int count = 16;
        for (int i = 0; i < count; ++i) {
            Extent e = kNowhere;
            for (const int k : {i, i + 1}) widen(e, curve.Value(first + (last - first) * k / count).Transformed(toPicture));
            parts.push_back(e);
        }
    } else if (curve.GetType() == GeomAbs_Circle) {
        // Between two points of a circle the arc stays within its height above the chord.
        const int count = std::max(4, static_cast<int>(std::ceil((last - first) / (std::numbers::pi / 16.0))));
        const double height = curve.Circle().Radius() * (1.0 - std::cos(0.5 * (last - first) / count));
        for (int i = 0; i < count; ++i) {
            Extent e = kNowhere;
            for (const int k : {i, i + 1}) widen(e, curve.Value(first + (last - first) * k / count).Transformed(toPicture));
            for (int k = 0; k < 3; ++k) {
                e.low[k] -= height;
                e.high[k] += height;
            }
            parts.push_back(e);
        }
    } else if (curve.GetType() == GeomAbs_BSplineCurve) {
        // A piece between two knots lies inside the hull of the poles it depends on.
        const occ::handle<Geom_BSplineCurve> spline = occ::down_cast<Geom_BSplineCurve>(curve.BSpline()->Copy());
        if (spline->IsPeriodic()) spline->SetNotPeriodic();
        const auto& knots = spline->KnotSequence();
        const int degree = spline->Degree();
        for (int k = degree + 1; k <= spline->NbPoles(); ++k) {
            if (knots(k + 1) <= knots(k) || knots(k + 1) < first || knots(k) > last) continue;
            Extent e = kNowhere;
            for (int i = k - degree; i <= k; ++i) widen(e, spline->Pole(i).Transformed(toPicture));
            parts.push_back(e);
        }
    }
    return parts;
}

// The same for a B-spline face, cut across its longer direction. Empty: not known.
std::vector<Extent> partsOf(const BRepAdaptor_Surface& face, const gp_Trsf& toPicture) {
    std::vector<Extent> parts;
    if (face.GetType() != GeomAbs_BSplineSurface) return parts;
    const occ::handle<Geom_BSplineSurface> spline = occ::down_cast<Geom_BSplineSurface>(face.BSpline()->Copy());
    if (spline->IsUPeriodic()) spline->SetUNotPeriodic();
    if (spline->IsVPeriodic()) spline->SetVNotPeriodic();
    const bool alongU = spline->NbUPoles() > spline->NbVPoles();
    const int poles = alongU ? spline->NbUPoles() : spline->NbVPoles(), across = alongU ? spline->NbVPoles() : spline->NbUPoles();
    std::vector<Extent> rows(static_cast<std::size_t>(poles) + 1, kNowhere);
    for (int i = 1; i <= poles; ++i)
        for (int j = 1; j <= across; ++j) widen(rows[static_cast<std::size_t>(i)], (alongU ? spline->Pole(i, j) : spline->Pole(j, i)).Transformed(toPicture));
    const auto& knots = alongU ? spline->UKnotSequence() : spline->VKnotSequence();
    const int degree = alongU ? spline->UDegree() : spline->VDegree();
    const double first = alongU ? face.FirstUParameter() : face.FirstVParameter(), last = alongU ? face.LastUParameter() : face.LastVParameter();
    for (int k = degree + 1; k <= poles; ++k) {
        if (knots(k + 1) <= knots(k) || knots(k + 1) < first || knots(k) > last) continue;
        Extent e = kNowhere;
        for (int i = k - degree; i <= k; ++i) widen(e, rows[static_cast<std::size_t>(i)]);
        parts.push_back(e);
    }
    return parts;
}

// What the faces of the record say of an edge.
struct Use {
    bool used = false, internal = false, outline = false, seam = false;
    int face = 0;  // the face it is an outline or a seam of
};

} // namespace

// ------------------------------------------------------------------------------------------------ names

BodyNames::BodyNames(const model::BodyShape& body) {
    NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher> faces;
    TopExp::MapShapesAndAncestors(body.shape, TopAbs_EDGE, TopAbs_FACE, faces);
    edgeCount_ = static_cast<std::size_t>(faces.Extent());
    for (const model::Named& e : body.edges) {
        Edge entry;
        entry.name = &e.name;
        if (const NCollection_List<TopoDS_Shape>* both = faces.Seek(e.shape); both && both->Extent() == 2) {
            const TopoDS_Edge edge = TopoDS::Edge(e.shape);
            const TopoDS_Face a = TopoDS::Face(both->First()), b = TopoDS::Face(both->Last());
            // A seam is no border of two faces; what it is follows from the view.
            if (!a.IsSame(b) && !BRep_Tool::Degenerated(edge)) entry.smooth = BRep_Tool::Continuity(edge, a, b) >= GeomAbs_G1 || sameNormals(edge, a, b);
        }
        edges_[e.shape.TShape().get()].push_back({e.shape, entry});
    }
    for (const model::Named& f : body.faces) faces_[f.shape.TShape().get()].push_back({f.shape, &f.name});
}

template <class T>
const T* BodyNames::find(const Parts<T>& parts, const TopoDS_Shape& part, const TopLoc_Location& place) {
    const auto it = parts.find(part.TShape().get());
    if (it == parts.end()) return nullptr;
    // The same kernel part can be in a body at several places.
    if (it->second.size() == 1) return &it->second.front().value;
    for (const Part<T>& p : it->second)
        if (part.IsSame(p.shape.Moved(place, false))) return &p.value;
    return nullptr;
}

const BodyNames::Edge* BodyNames::edge(const TopoDS_Shape& part, const TopLoc_Location& place) const { return find(edges_, part, place); }

const std::string* BodyNames::face(const TopoDS_Shape& part, const TopLoc_Location& place) const {
    const auto* found = find(faces_, part, place);
    return found ? *found : nullptr;
}

// ------------------------------------------------------------------------------------------------ loading

Scene::Scene(std::vector<PlacedBody> bodies, const Eye& eye)
    : bodies_(std::move(bodies)), eye_(eye), projector_(gp_Ax2(gp_Pnt(0.0, 0.0, 0.0), eye.towards, eye.right)) {}

bool Scene::load(const StopCheck& stop, const std::function<void()>& finished) {
    // Every body gets a record of its own first; the common one needs to know how long it will be.
    std::vector<occ::handle<HLRBRep_Data>> single;
    std::vector<Rows> rows;
    int vertices = 0, edges = 0, faces = 0;
    for (std::size_t i = 0; i < bodies_.size(); ++i) {
        if (stop()) return false;
        occ::handle<HLRTopoBRep_OutLiner> outliner = new HLRTopoBRep_OutLiner(bodies_[i].shape);
        occ::handle<HLRBRep_Data> data;
        try {
            NCollection_DataMap<TopoDS_Shape, BRepTopAdaptor_Tool, TopTools_ShapeMapHasher> tools;
            {
                // The kernel keeps the range of the face whose outline it looks for in variables of the whole program (Contap_HContTool): two views at this step at the same
                // time get each other's range, and outlines go missing. Everything after this step is safe.
                static std::mutex outlines;
                const std::lock_guard one(outlines);
                outliner->Fill(projector_, tools, 0);
            }
            data = HLRBRep_ShapeToHLR::Load(outliner, projector_, tools);
        } catch (const Standard_Failure&) {
            data.Nullify();
        }
        if (data.IsNull() || data->NbFaces() == 0 || data->NbEdges() == 0) {
            failed_.push_back(bodies_[i].entry);
        } else {
            Rows r;
            r.body = i;
            r.outliner = outliner;
            r.edgeFirst = edges + 1;
            r.edgeLast = edges += data->NbEdges();
            r.faceFirst = faces + 1;
            r.faceLast = faces += data->NbFaces();
            vertices += data->NbVertices();
            rows.push_back(std::move(r));
            single.push_back(std::move(data));
        }
        if (finished) finished();
    }
    if (rows.empty()) return true;
    occ::handle<HLRBRep_Data> all = single.front();
    if (single.size() > 1) {
        all = new HLRBRep_Data(vertices, edges, faces);
        int v = 0;
        for (std::size_t i = 0; i < single.size(); ++i) {
            const int count = single[i]->NbVertices();
            all->Write(single[i], v, rows[i].edgeFirst - 1, rows[i].faceFirst - 1);
            v += count;
            single[i].Nullify();
        }
    }
    if (stop()) return false;
    all->Update(projector_);
    for (Rows& r : rows) {
        Box lowest, highest, low, high;
        for (int e = r.edgeFirst; e <= r.edgeLast; ++e) {
            HLRAlgo::DecodeMinMax(all->EDataArray().ChangeValue(e).MinMax(), low, high);
            if (e == r.edgeFirst) HLRAlgo::CopyMinMax(low, high, lowest, highest);
            else HLRAlgo::AddMinMax(low, high, lowest, highest);
        }
        for (int f = r.faceFirst; f <= r.faceLast; ++f) {
            HLRAlgo::DecodeMinMax(all->FDataArray().ChangeValue(f).Wires()->MinMax(), low, high);
            HLRAlgo::AddMinMax(low, high, lowest, highest);
        }
        HLRAlgo::EncodeMinMax(lowest, highest, r.box);
    }
    adopt(all, std::move(rows));
    return true;
}

void Scene::adopt(const occ::handle<HLRBRep_Data>& data, std::vector<Rows> rows) {
    data_ = data;
    rows_ = std::move(rows);
}

// ------------------------------------------------------------------------------------------------ hiding

// An edge is shown when one of its faces looks to the eye, and is hidden by its own body when all of them look away.
void Scene::showAllThatFacesTheEye() {
    auto& edges = data_->EDataArray();
    auto& faces = data_->FDataArray();
    for (int e = 1; e <= data_->NbEdges(); ++e) {
        edges.ChangeValue(e).Selected(true);
        edges.ChangeValue(e).Status().ShowAll();
    }
    HLRBRep_FaceIterator it;
    for (int f = 1; f <= data_->NbFaces(); ++f)
        for (it.InitEdge(faces.ChangeValue(f)); it.MoreEdge(); it.NextEdge()) edges.ChangeValue(it.Edge()).Status().HideAll();
    for (int f = 1; f <= data_->NbFaces(); ++f) {
        HLRBRep_FaceData& face = faces.ChangeValue(f);
        face.Selected(true);
        bool looks = true;
        if (face.Closed()) {
            if (face.Side()) looks = false;
            else if (!face.WithOutL() && face.Orientation() == TopAbs_REVERSED) looks = face.Back();
            else if (!face.WithOutL() && face.Orientation() == TopAbs_FORWARD) looks = !face.Back();
        }
        if (!looks) continue;
        for (it.InitEdge(face); it.MoreEdge(); it.NextEdge()) {
            HLRBRep_EdgeData& edge = edges.ChangeValue(it.Edge());
            if (!edge.Vertical()) edge.Status().ShowAll();
        }
    }
}

// A curved edge that lies exactly beneath another one in the picture is hidden: where the one above is seen it draws the same line already, and where that is covered, or is a
// smooth edge inside a surface, the same faces cover the one below. The kernel would look for the places where the two cross and find thousands of them, which takes seconds and
// hundreds of megabytes for a single pair; a hole across a tube has one such pair per wall. Many curves between the same ends are all compared with each other, so it can be
// stopped here, too.
bool Scene::hideExactlyBeneath(const StopCheck& stop) {
    constexpr double same = 1e-4;       // mm in the picture
    constexpr double clearly = 1e-3;    // mm in depth
    constexpr int samples = 32;
    auto& edges = data_->EDataArray();
    struct Curved {
        int edge;
        HLRBRep_Curve* curve;
        double first, last;
        gp_Pnt2d from, to;
    };
    std::vector<Curved> list;
    std::map<std::pair<long long, long long>, std::vector<std::size_t>> byMiddle;
    const auto grid = [](double v) { return std::llround(v / (100.0 * same)); };
    // The middle between the two ends: the same for a curve that runs the other way.
    const auto cell = [&](const Curved& c) { return std::pair(grid(c.from.X() + c.to.X()), grid(c.from.Y() + c.to.Y())); };
    for (int e = 1; e <= data_->NbEdges(); ++e) {
        HLRBRep_EdgeData& edge = edges.ChangeValue(e);
        if (edge.Vertical()) continue;
        Curved c{e, &edge.ChangeGeometry(), 0.0, 0.0, {}, {}};
        if (c.curve->GetType() == GeomAbs_Line || c.curve->GetType() == GeomAbs_Circle) continue;
        float firstTolerance = 0.0F, lastTolerance = 0.0F;
        edge.Status().Bounds(c.first, firstTolerance, c.last, lastTolerance);
        c.from = c.curve->Value(c.first);
        c.to = c.curve->Value(c.last);
        byMiddle[cell(c)].push_back(list.size());
        list.push_back(c);
    }
    bool stopped = false;
    const auto beneath = [&](const Curved& low, const Curved& high) {
        const bool along = low.from.Distance(high.from) < same && low.to.Distance(high.to) < same;
        const bool against = low.from.Distance(high.to) < same && low.to.Distance(high.from) < same;
        if ((!along && !against) || low.curve->Z(low.first) > high.curve->Z(along ? high.first : high.last) - clearly) return false;
        if ((stopped = stop())) return true;  // ends the search
        const double step = (high.last - high.first) / samples;
        for (int i = 1; i < samples; ++i) {
            const double t = low.first + (low.last - low.first) * i / samples;
            const gp_Pnt2d at = low.curve->Value(t);
            double near = high.first, least = high.from.SquareDistance(at);
            for (int k = 1; k <= samples; ++k)
                if (const double d = high.curve->Value(high.first + k * step).SquareDistance(at); d < least) {
                    least = d;
                    near = high.first + k * step;
                }
            for (int k = 0; k < 8; ++k) {
                gp_Pnt2d on;
                gp_Vec2d speed;
                high.curve->D1(near, on, speed);
                if (speed.SquareMagnitude() < 1e-18) break;
                const double move = gp_Vec2d(on, at).Dot(speed) / speed.SquareMagnitude();
                near = std::clamp(near + move, high.first, high.last);
                if (std::abs(move) < 1e-12 * (high.last - high.first)) break;
            }
            if (high.curve->Value(near).Distance(at) > same || low.curve->Z(t) > high.curve->Z(near) - clearly) return false;
        }
        return true;
    };
    for (const Curved& low : list) {
        const auto [x, y] = cell(low);
        bool found = false;
        for (long long i = x - 1; i <= x + 1 && !found; ++i)
            for (long long j = y - 1; j <= y + 1 && !found; ++j) {
                const auto it = byMiddle.find({i, j});
                if (it == byMiddle.end()) continue;
                found = std::any_of(it->second.begin(), it->second.end(), [&](std::size_t k) { return list[k].edge != low.edge && beneath(low, list[k]); });
            }
        if (stopped) return false;
        if (found) edges.ChangeValue(low.edge).Status().HideAll();
    }
    return true;
}

// Where a face is cut by its outline, the kernel works out which stretch of an edge it covers from the crossings of the edge with every border and outline of the face. One
// crossing it does not find, which happens at freeform faces, and a whole stretch is taken for visible. So what such a face leaves visible is looked at with rays towards the
// eye against the exact face; only what it clearly covers, on both sides of the line and with room in between, is hidden after all.
bool Scene::hideWhatWasMissed(int face, const std::vector<int>& near, const std::vector<Extent>& reach, const StopCheck& stop) {
    constexpr double room = 0.5;       // mm in depth
    constexpr double shortest = 0.05;  // mm in the picture; nobody sees a shorter mistake
    const gp_Vec towards(eye_.towards), right(eye_.right), up(eye_.towards.Crossed(eye_.right));
    HLRBRep_Surface& surface = data_->FDataArray().ChangeValue(face).Geometry();
    HLRBRep_Intersector rays;
    HLRBRep_Surface* loaded = &surface;
    rays.Load(loaded);
    const BRepTopAdaptor_FClass2d inside(surface.Surface().Face(), Precision::PConfusion());
    const auto covers = [&](const HLRBRep_Curve& curve, double t) {
        gp_Pnt at;
        gp_Vec speed;
        curve.GetCurve().D1(t, at, speed);
        const gp_Vec2d along(speed.Dot(right), speed.Dot(up));
        if (along.Magnitude() < 1e-9) return false;
        // The same point in the picture, without the rays where no part of the face lies in front of it.
        const gp_Pnt seen = at.Transformed(projector_.Transformation());
        const Extent here{{seen.X(), seen.Y(), seen.Z() + room}, {seen.X(), seen.Y(), seen.Z() + room}};
        if (!reach.empty() && std::none_of(reach.begin(), reach.end(), [&](const Extent& part) { return canCover(part, here); })) return false;
        const gp_Vec aside = (right * -along.Y() + up * along.X()) / along.Magnitude();
        for (const double off : {0.02, -0.02, 0.1, -0.1}) {
            rays.Perform(gp_Lin(at.Translated(aside * off), eye_.towards), Precision::Infinite());
            bool hit = false;
            for (int i = 1; rays.IsDone() && !hit && i <= rays.NbPoints(); ++i) {
                const IntCurveSurface_IntersectionPoint& p = rays.CSPoint(i);
                hit = p.W() > room && inside.Perform(gp_Pnt2d(p.U(), p.V())) != TopAbs_OUT;
            }
            if (!hit) return false;
        }
        return true;
    };
    for (const int e : near) {
        if (stop()) return false;
        HLRBRep_EdgeData& edge = data_->EDataArray().ChangeValue(e);
        if (edge.Vertical() || edge.Status().AllHidden()) continue;
        const HLRBRep_Curve& curve = edge.ChangeGeometry();
        std::vector<std::pair<double, double>> visible, missed;
        HLRAlgo_EdgeIterator parts;
        for (parts.InitVisible(edge.Status()); parts.MoreVisible(); parts.NextVisible()) {
            double first = 0.0, last = 0.0;
            float firstTolerance = 0.0F, lastTolerance = 0.0F;
            parts.Visible(first, firstTolerance, last, lastTolerance);
            visible.emplace_back(first, last);
        }
        for (const auto& [first, last] : visible) {
            double length = 0.0;
            for (int i = 0; i < 8; ++i) length += curve.Value(first + (last - first) * i / 8.0).Distance(curve.Value(first + (last - first) * (i + 1) / 8.0));
            if (length < shortest) continue;
            const int count = std::clamp(static_cast<int>(std::ceil(length / 2.0)), 3, 24);
            const auto place = [&](int i) { return first + (last - first) * (i + 0.5) / count; };
            // From a covered place to an open one, down to the one between.
            const auto border = [&](double inside, double outside) {
                for (int k = 0; k < 24; ++k) (covers(curve, 0.5 * (inside + outside)) ? inside : outside) = 0.5 * (inside + outside);
                return inside;
            };
            int from = -1;
            for (int i = 0; i <= count; ++i) {
                const bool covered = i < count && covers(curve, place(i));
                if (covered && from < 0) from = i;
                if (covered || from < 0) continue;
                // A single place in a long line may be a chance hit.
                if (i - from > 1) missed.emplace_back(from == 0 ? first : border(place(from), place(from - 1)), i == count ? last : border(place(i - 1), place(i)));
                from = -1;
            }
        }
        for (const auto& [first, last] : missed) edge.Status().Hide(first, 0.0F, last, 0.0F, false, false);
    }
    return true;
}

bool Scene::hide(const StopCheck& stop, const std::function<void()>& finished) {
    if (data_.IsNull()) return true;
    showAllThatFacesTheEye();
    if (!hideExactlyBeneath(stop) || stop()) return false;
    auto& edges = data_->EDataArray();
    auto& faces = data_->FDataArray();
    HLRBRep_Hider hider(data_);
    NCollection_DataMap<TopoDS_Shape, BRepTopAdaptor_Tool, TopTools_ShapeMapHasher> tools;

    int asked = 0;  // how often the kernel was asked; it counts by two each time and marks the edges it has been at with its count less one

    // Hides the edges first..last behind a face; only those from the first to the last one near it are looked at.
    const auto hideBehind = [&](int face, int first, int last) {
        const Box& box = faces.ChangeValue(face).Wires()->MinMax();
        int from = 0, to = -1;
        for (int e = first; e <= last; ++e) {
            HLRBRep_EdgeData& edge = edges.ChangeValue(e);
            if (edge.Vertical() || edge.Status().AllHidden() || !reaches(box, edge.MinMax())) continue;
            if (from == 0) from = e;
            to = e;
        }
        if (from == 0) return;
        data_->InitBoundSort(box, from, to);
        // A face cut by its outline is compared with all its own edges first, also with those that are hidden already, and that is nearly all the work at a cable inside a
        // housing. An edge that is on a face twice is only looked at once, so a hidden one is passed off as such an edge that was looked at; as an outline it still counts as
        // a border of the face.
        std::vector<std::tuple<HLRAlgo_EdgesBlock*, int, bool>> passedOff;
        if (HLRBRep_FaceData& own = faces.ChangeValue(face); !own.Simple()) {
            for (int w = 1; w <= own.Wires()->NbWires(); ++w) {
                HLRAlgo_EdgesBlock& wire = *own.Wires()->Wire(w);
                for (int i = 1; i <= wire.NbEdges(); ++i) {
                    HLRBRep_EdgeData& edge = edges.ChangeValue(wire.Edge(i));
                    if (wire.Double(i) || edge.Vertical() || !edge.Status().AllHidden()) continue;
                    passedOff.emplace_back(&wire, i, wire.OutLine(i));
                    wire.Double(i, true);
                    wire.OutLine(i, true);
                    edge.HideCount(2 * (asked + 1) - 1);
                }
            }
        }
        hider.Hide(face, tools);
        ++asked;
        for (const auto& [wire, i, outline] : passedOff) {
            wire->Double(i, false);
            wire->OutLine(i, outline);
        }
    };

    // The faces that can hide something, body by body: simple ones first and large ones first, since they hide the most for the least work.
    std::vector<std::vector<int>> plain(rows_.size());
    std::vector<std::pair<double, int>> costly;
    for (std::size_t b = 0; b < rows_.size(); ++b) {
        for (int f = rows_[b].faceFirst; f <= rows_[b].faceLast; ++f) {
            HLRBRep_FaceData& face = faces.ChangeValue(f);
            if (!face.Hiding()) continue;
            // Before any other edge the kernel compares a face that an outline cuts, or a freeform one, with its own edges, each time it is asked. Such a face is asked
            // once for all edges of the scene, after the others, when most of these are hidden already.
            if (face.Simple()) plain[b].push_back(f);
            else costly.emplace_back(face.Size(), f);
        }
        const auto rank = [&](int f) {
            HLRBRep_FaceData& face = faces.ChangeValue(f);
            return std::tuple(face.Plane() ? 0 : face.Cylinder() ? 1 : face.Cone() ? 2 : face.Sphere() ? 3 : 4, -face.Size(), f);
        };
        std::sort(plain[b].begin(), plain[b].end(), [&](int x, int y) { return rank(x) < rank(y); });
    }
    std::vector<std::size_t> large(rows_.size());
    for (std::size_t i = 0; i < large.size(); ++i) large[i] = i;
    const auto size = [&](std::size_t b) {
        Box low, high;
        HLRAlgo::DecodeMinMax(rows_[b].box, low, high);
        return HLRAlgo::SizeBox(low, high);
    };
    std::vector<double> sizes;
    for (std::size_t b = 0; b < rows_.size(); ++b) sizes.push_back(size(b));
    std::stable_sort(large.begin(), large.end(), [&](std::size_t x, std::size_t y) { return sizes[x] > sizes[y]; });

    const auto allHidden = [&](const Rows& r) {
        for (int e = r.edgeFirst; e <= r.edgeLast; ++e)
            if (HLRBRep_EdgeData& edge = edges.ChangeValue(e); !edge.Vertical() && !edge.Status().AllHidden()) return false;
        return true;
    };
    for (const Rows& behind : rows_) {
        bool open = !allHidden(behind);
        for (const std::size_t front : large) {
            if (!open) break;
            if (!reaches(rows_[front].box, behind.box)) continue;
            for (const int f : plain[front]) {
                if (stop()) return false;
                hideBehind(f, behind.edgeFirst, behind.edgeLast);
            }
            open = !allHidden(behind);
        }
        if (finished) finished();
    }
    std::stable_sort(costly.begin(), costly.end(), [](const auto& x, const auto& y) { return x.first > y.first; });
    // One such face can take many seconds, so it gets no edge it cannot reach: the kernel's own bounds around a long bent face, a cable for instance, hold nearly the whole
    // picture.
    const gp_Trsf& toPicture = projector_.Transformation();
    std::map<int, std::vector<Extent>> known;
    std::vector<int> near;
    for (const auto& [ignored, f] : costly) {
        if (stop()) return false;
        HLRBRep_FaceData& face = faces.ChangeValue(f);
        const Box& box = face.Wires()->MinMax();
        const std::vector<Extent> parts = partsOf(face.Geometry().Surface(), toPicture);
        Extent whole = kNowhere;
        for (const Extent& p : parts) widen(whole, p);
        near.clear();
        for (int e = 1; e <= data_->NbEdges(); ++e) {
            HLRBRep_EdgeData& edge = edges.ChangeValue(e);
            if (edge.Vertical() || edge.Status().AllHidden() || !reaches(box, edge.MinMax())) continue;
            if (!parts.empty()) {
                const auto [it, fresh] = known.try_emplace(e);
                if (fresh) it->second = partsOf(edge.ChangeGeometry(), toPicture);
                const auto covered = [&](const Extent& back) { return canCover(whole, back) && std::any_of(parts.begin(), parts.end(), [&](const Extent& p) { return canCover(p, back); }); };
                if (!it->second.empty() && std::none_of(it->second.begin(), it->second.end(), covered)) {
                    // The kernel passes over an edge whose count is ahead of its own.
                    edge.HideCount(std::numeric_limits<int>::max());
                    continue;
                }
            }
            near.push_back(e);
        }
        if (!near.empty()) {
            hideBehind(f, near.front(), near.back());
            if (stop() || !hideWhatWasMissed(f, near, parts, stop)) return false;
        }
        if (!parts.empty())
            for (int e = 1; e <= data_->NbEdges(); ++e)
                if (HLRBRep_EdgeData& edge = edges.ChangeValue(e); edge.HideCount() == std::numeric_limits<int>::max()) edge.HideCount(0);
    }
    return true;
}

// ------------------------------------------------------------------------------------------------ reading

bool Scene::read(bool hidden, bool smooth, std::size_t most, Pieces& out, const StopCheck& stop) const {
    if (data_.IsNull()) return true;
    const gp_Dir up = eye_.towards.Crossed(eye_.right);
    const model::Frame frame{{0.0, 0.0, 0.0},
                             {eye_.right.X(), eye_.right.Y(), eye_.right.Z()},
                             {up.X(), up.Y(), up.Z()},
                             {eye_.towards.X(), eye_.towards.Y(), eye_.towards.Z()}};
    for (const Rows& r : rows_) {
        if (stop()) return false;
        const PlacedBody& body = bodies_[r.body];
        const HLRTopoBRep_Data& origin = r.outliner->DataStructure();
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> shapes;
        TopExp::MapShapes(r.outliner->OutLinedShape(), TopAbs_EDGE, shapes);
        std::vector<Use> uses(static_cast<std::size_t>(r.edgeLast - r.edgeFirst + 1));
        HLRBRep_FaceIterator it;
        for (int f = r.faceFirst; f <= r.faceLast; ++f)
            for (it.InitEdge(data_->FDataArray().ChangeValue(f)); it.MoreEdge(); it.NextEdge()) {
                Use& use = uses[static_cast<std::size_t>(it.Edge() - r.edgeFirst)];
                use.used = true;
                if (it.Internal() || it.Double()) use.face = f;
                use.internal |= it.Internal();
                use.outline |= it.OutLine();
                use.seam |= it.Double();
            }
        // The part of the body a part of the record was made from; pieces of an edge can be pieces of a piece.
        const auto source = [&](TopoDS_Shape part) {
            for (int k = 0; k < 8 && origin.NewSOldS(part).TShape() != part.TShape(); ++k) part = origin.NewSOldS(part);
            return part;
        };
        for (int e = r.edgeFirst; e <= r.edgeLast; ++e) {
            HLRBRep_EdgeData& data = data_->EDataArray().ChangeValue(e);
            const Use& use = uses[static_cast<std::size_t>(e - r.edgeFirst)];
            const TopoDS_Edge edge = TopoDS::Edge(shapes(e - r.edgeFirst + 1));
            // An edge seen end on is a point in the picture and no line.
            if (!use.used || data.Vertical() || BRep_Tool::Degenerated(edge)) continue;
            Piece piece;
            piece.entry = body.entry;
            const TopoDS_Shape from = source(edge);
            const BodyNames::Edge* named = use.internal ? nullptr : body.names->edge(from, body.place);
            if (use.internal || (use.seam && use.outline)) {
                // Of a face, also where it runs along the seam of a round face, which is no edge anybody sees.
                piece.kind = LineClass::Outline;
                const TopoDS_Shape face = use.internal ? from : source(data_->FDataArray().ChangeValue(use.face).Geometry().Surface().Face());
                piece.name = body.names->face(face, body.place);
if (isFreeform(data_->FDataArray().ChangeValue(use.face).Geometry().Surface().Face())) ++out.freeform[body.entry];
            } else {
                if (use.seam && data.Rg1Line()) continue;
                // A smooth edge the outline runs along is seen like any other edge.
                if (!use.outline && (data.Rg1Line() || (named && named->smooth))) piece.kind = LineClass::Smooth;
                if (named) piece.name = named->name;
            }
            if (piece.kind == LineClass::Smooth && !smooth) continue;
            const auto take = [&](bool visible, double first, double last) {
                if (!(last > first)) return true;
                if (out.list.size() >= most) return false;
                TopoDS_Edge part = TopoDS::Edge(edge.EmptyCopied());
                part.Orientation(TopAbs_FORWARD);
                BRep_Builder().Range(part, first, last);
                std::optional<features::PlaneCurve> curve;
                try {
                    curve = features::projectEdge(part, frame);
                } catch (const Standard_Failure&) {
                    curve.reset();
                }
                if (!curve) {
                    ++out.lost[body.entry];
                    return true;
                }
                if (curve->kind == features::PlaneCurve::Kind::Point) return true;
                piece.visible = visible;
                piece.curve = std::move(*curve);
                out.list.push_back(piece);
                return true;
            };
            HLRAlgo_EdgeIterator parts;
            double first = 0.0, last = 0.0;
            float firstTolerance = 0.0F, lastTolerance = 0.0F;
            for (parts.InitVisible(data.Status()); parts.MoreVisible(); parts.NextVisible()) {
                parts.Visible(first, firstTolerance, last, lastTolerance);
                if (!take(true, first, last)) return false;
            }
            if (!hidden) continue;
            for (parts.InitHidden(data.Status()); parts.MoreHidden(); parts.NextHidden()) {
                parts.Hidden(first, firstTolerance, last, lastTolerance);
                if (!take(false, first, last)) return false;
            }
        }
    }
    return true;
}

} // namespace hc::drawing
