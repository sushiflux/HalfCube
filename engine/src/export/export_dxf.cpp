// export.sketch: the curves of one solved sketch as a DXF file, AutoCAD R12 (AC1009) in ASCII, the version nearly every CAD, CAM, laser
// and drawing program reads. It has LINE, CIRCLE, ARC, POINT and POLYLINE but no ELLIPSE or SPLINE (those came with R13 and R2000), so
// ellipses, ellipse arcs, splines, conics and text outlines are written as polylines that keep within kTolerance of the curve. The drawing
// is in sketch coordinates (x along u, y along v) in millimetres. R12 has no variable for the unit of a drawing ($INSUNITS came with R2000), so the
// file does not state one; the manual tells the user it is in millimetres.
#include "export/export.hpp"

#include "features/sketch_input.hpp"
#include "model/payload.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <GCPnts_QuasiUniformDeflection.hxx>
#include <Standard_Failure.hxx>
#include <gp_Pnt.hxx>

#include <algorithm>
#include <charconv>
#include <chrono>
#include <cmath>
#include <limits>
#include <numbers>
#include <set>
#include <string_view>

namespace hc::exporting {

namespace {

using Clock = std::chrono::steady_clock;
// The largest distance (mm) between a polyline and the curve it stands for.
constexpr double kTolerance = 0.01;
constexpr const char* kLayerCurves = "0";
constexpr const char* kLayerConstruction = "CONSTRUCTION";

struct P2 {
    double x = 0.0, y = 0.0;
};

class DxfWriter {
public:
    void line(const char* layer, P2 a, P2 b) {
        entity("LINE", layer);
        point(10, a);
        point(11, b);
        extend(a);
        extend(b);
    }
    void circle(const char* layer, P2 c, double r) {
        entity("CIRCLE", layer);
        point(10, c);
        number(40, r);
        extend({c.x - r, c.y - r});
        extend({c.x + r, c.y + r});
    }
    // Counter-clockwise from start to end (degrees), as DXF draws arcs.
    void arc(const char* layer, P2 c, double r, double startDeg, double endDeg) {
        entity("ARC", layer);
        point(10, c);
        number(40, r);
        number(50, startDeg);
        number(51, endDeg);
        extend({c.x - r, c.y - r});
        extend({c.x + r, c.y + r});
    }
    void dot(const char* layer, P2 p) {
        entity("POINT", layer);
        point(10, p);
        extend(p);
    }
    // closed: the last point joins the first; it is not repeated in `points`.
    void polyline(const char* layer, const std::vector<P2>& points, bool closed) {
        if (points.size() < 2) return;
        entity("POLYLINE", layer);
        group(66, "1");  // vertices follow
        point(10, {0.0, 0.0});
        group(70, closed ? "1" : "0");
        for (const P2& p : points) {
            group(0, "VERTEX");
            group(8, layer);
            point(10, p);
            extend(p);
        }
        group(0, "SEQEND");
        group(8, layer);
    }

    std::int64_t entities() const { return entities_; }

    std::string finish() const {
        std::string out;
        const auto put = [&](int code, std::string_view value) {
            out += std::to_string(code);
            out += "\r\n";
            out += value;
            out += "\r\n";
        };
        const auto putPoint = [&](int code, P2 p) {
            put(code, text(p.x));
            put(code + 10, text(p.y));
            put(code + 20, "0");
        };
        put(0, "SECTION");
        put(2, "HEADER");
        put(9, "$ACADVER");
        put(1, "AC1009");
        put(9, "$EXTMIN");
        putPoint(10, min_);
        put(9, "$EXTMAX");
        putPoint(10, max_);
        put(0, "ENDSEC");
        put(0, "SECTION");
        put(2, "TABLES");
        put(0, "TABLE");
        put(2, "LTYPE");
        put(70, "1");
        put(0, "LTYPE");
        put(2, "CONTINUOUS");
        put(70, "0");
        put(3, "Solid line");
        put(72, "65");
        put(73, "0");
        put(40, "0");
        put(0, "ENDTAB");
        put(0, "TABLE");
        put(2, "LAYER");
        put(70, "2");
        for (const auto& [name, color] : {std::pair<const char*, const char*>{kLayerCurves, "7"}, {kLayerConstruction, "8"}}) {
            put(0, "LAYER");
            put(2, name);
            put(70, "0");
            put(62, color);
            put(6, "CONTINUOUS");
        }
        put(0, "ENDTAB");
        put(0, "ENDSEC");
        put(0, "SECTION");
        put(2, "ENTITIES");
        out += body_;
        put(0, "ENDSEC");
        put(0, "EOF");
        return out;
    }

    // A number at most 6 decimals, trailing zeros dropped, never "-0". Locale-independent.
    static std::string text(double v) {
        if (std::abs(v) < 5e-7) v = 0.0;
        char buf[64];
        const auto r = std::to_chars(buf, buf + sizeof buf, v, std::chars_format::fixed, 6);
        std::string s(buf, static_cast<std::size_t>(r.ptr - buf));
        if (s.find('.') != std::string::npos) {
            while (s.back() == '0') s.pop_back();
            if (s.back() == '.') s.pop_back();
        }
        return s == "-0" ? "0" : s;
    }

private:
    void group(int code, std::string_view value) {
        body_ += std::to_string(code);
        body_ += "\r\n";
        body_ += value;
        body_ += "\r\n";
    }
    void number(int code, double v) { group(code, text(v)); }
    void point(int code, P2 p) {
        number(code, p.x);
        number(code + 10, p.y);
        group(code + 20, "0");
    }
    void entity(const char* kind, const char* layer) {
        group(0, kind);
        group(8, layer);
        ++entities_;
    }
    void extend(P2 p) {
        min_ = {std::min(min_.x, p.x), std::min(min_.y, p.y)};
        max_ = {std::max(max_.x, p.x), std::max(max_.y, p.y)};
    }

    std::string body_;
    std::int64_t entities_ = 0;
    P2 min_{std::numeric_limits<double>::infinity(), std::numeric_limits<double>::infinity()};
    P2 max_{-std::numeric_limits<double>::infinity(), -std::numeric_limits<double>::infinity()};
};

double degrees(double rad) {
    double d = rad * 180.0 / std::numbers::pi;
    if (d < 0.0) d += 360.0;
    return d;
}

// The points of a curve edge (in the plane z = 0) within kTolerance; closed curves without their repeated last point.
std::vector<P2> flatten(const TopoDS_Edge& edge, bool& closed) {
    std::vector<P2> out;
    BRepAdaptor_Curve curve(edge);
    GCPnts_QuasiUniformDeflection points(curve, kTolerance);
    if (!points.IsDone() || points.NbPoints() < 2) return out;
    for (int i = 1; i <= points.NbPoints(); ++i) {
        const gp_Pnt p = points.Value(i);
        out.push_back({p.X(), p.Y()});
    }
    const P2 a = out.front(), b = out.back();
    closed = std::hypot(a.x - b.x, a.y - b.y) <= 1e-9;
    if (closed) out.pop_back();
    return out;
}

// The pieces of a quadratic (one control point) or cubic (two) Bezier as a polyline within kTolerance, the start point left out. The
// distance of a uniform polyline from the curve is at most |B''| / (8 n^2) for n pieces, which gives n.
void bezier(std::vector<P2>& out, P2 p0, const std::vector<P2>& ctrl, P2 p3) {
    if (ctrl.empty()) {
        out.push_back(p3);
        return;
    }
    const auto norm = [](double x, double y) { return std::hypot(x, y); };
    int n = 1;
    if (ctrl.size() == 1) {
        const P2 c = ctrl[0];
        const double m = norm(p0.x - 2 * c.x + p3.x, p0.y - 2 * c.y + p3.y);
        n = static_cast<int>(std::ceil(std::sqrt(m / (4.0 * kTolerance))));
    } else {
        const P2 c1 = ctrl[0], c2 = ctrl[1];
        const double m = std::max(norm(p0.x - 2 * c1.x + c2.x, p0.y - 2 * c1.y + c2.y), norm(c1.x - 2 * c2.x + p3.x, c1.y - 2 * c2.y + p3.y));
        n = static_cast<int>(std::ceil(std::sqrt(3.0 * m / (4.0 * kTolerance))));
    }
    n = std::clamp(n, 1, 1000);
    for (int i = 1; i <= n; ++i) {
        const double t = static_cast<double>(i) / n, s = 1.0 - t;
        if (ctrl.size() == 1) {
            const P2 c = ctrl[0];
            out.push_back({s * s * p0.x + 2 * s * t * c.x + t * t * p3.x, s * s * p0.y + 2 * s * t * c.y + t * t * p3.y});
        } else {
            const P2 c1 = ctrl[0], c2 = ctrl[1];
            out.push_back({s * s * s * p0.x + 3 * s * s * t * c1.x + 3 * s * t * t * c2.x + t * t * t * p3.x,
                           s * s * s * p0.y + 3 * s * s * t * c1.y + 3 * s * t * t * c2.y + t * t * t * p3.y});
        }
    }
}

} // namespace

DxfFile writeDxf(const sketch::Sketch& solved, const std::string& what) {
    DxfWriter dxf;
    const auto at = [&](const std::string& id) -> std::optional<P2> {
        const sketch::Point* p = solved.point(id);
        if (!p) return std::nullopt;
        return P2{p->x, p->y};
    };
    const auto layerOf = [](bool construction) { return construction ? kLayerConstruction : kLayerCurves; };
    // The kernel edges of the curves without a DXF entity of their own come from the shared sketch code, on the plane z = 0.
    features::SketchStepData plain;
    plain.solved = solved;
    plain.frame = model::Frame{{0.0, 0.0, 0.0}, {1.0, 0.0, 0.0}, {0.0, 1.0, 0.0}, {0.0, 0.0, 1.0}};
    const auto curveAsPolyline = [&](const std::string& id, bool construction) {
        const auto edge = features::sketchCurveEdge(plain, id);
        if (!edge) return;  // no length: nothing to draw
        bool closed = false;
        try {
            const std::vector<P2> points = flatten(edge->edge, closed);
            dxf.polyline(layerOf(construction), points, closed);
        } catch (const Standard_Failure&) {
            // A curve the kernel cannot sample is left out, like one without length.
        }
    };

    std::set<std::string> used;  // points a curve, a text or a pattern uses
    for (const sketch::Line& l : solved.lines) {
        used.insert(l.p1);
        used.insert(l.p2);
        if (l.fixed) continue;
        const auto a = at(l.p1), b = at(l.p2);
        if (a && b) dxf.line(layerOf(l.construction || l.centerline), *a, *b);
    }
    for (const sketch::Circle& c : solved.circles) {
        used.insert(c.center);
        if (c.fixed) continue;
        const auto m = at(c.center);
        if (m && c.radius > 0.0) dxf.circle(layerOf(c.construction), *m, c.radius);
    }
    for (const sketch::Arc& a : solved.arcs) {
        used.insert(a.center);
        used.insert(a.start);
        used.insert(a.end);
        if (a.fixed) continue;
        const auto m = at(a.center), s = at(a.start), e = at(a.end);
        if (!m || !s || !e) continue;
        // An own arc stores no radius: it is |start - center| (sketch/sketch.hpp).
        const double r = std::hypot(s->x - m->x, s->y - m->y);
        if (!(r > 0.0)) continue;
        dxf.arc(layerOf(a.construction), *m, r, degrees(std::atan2(s->y - m->y, s->x - m->x)), degrees(std::atan2(e->y - m->y, e->x - m->x)));
    }
    for (const sketch::Ellipse& e : solved.ellipses) {
        used.insert(e.center);
        used.insert(e.majorEnd);
        used.insert(e.minorEnd);
        if (!e.fixed) curveAsPolyline(e.id, e.construction);
    }
    for (const sketch::EllipseArc& e : solved.ellipseArcs) {
        for (const std::string* id : {&e.center, &e.majorEnd, &e.minorEnd, &e.start, &e.end}) used.insert(*id);
        if (!e.fixed) curveAsPolyline(e.id, e.construction);
    }
    for (const sketch::Spline& s : solved.splines) {
        used.insert(s.poles.begin(), s.poles.end());
        for (const sketch::SplineFit& f : s.fit) used.insert(f.point);
        if (!s.fixed) curveAsPolyline(s.id, s.construction);
    }
    for (const sketch::Conic& c : solved.conics) {
        used.insert(c.start);
        used.insert(c.apex);
        used.insert(c.end);
        curveAsPolyline(c.id, c.construction);
    }
    for (const sketch::Text& t : solved.texts) {
        used.insert(t.anchor);
        used.insert(t.direction);
        const auto a = at(t.anchor), d = at(t.direction);
        if (!a || !d) continue;
        const double len = std::hypot(d->x - a->x, d->y - a->y);
        if (!(len > 0.0)) continue;
        // The text frame: x along the baseline from the anchor towards the direction point, y to its left (sketch/sketch.hpp).
        const P2 ux{(d->x - a->x) / len, (d->y - a->y) / len}, uy{-ux.y, ux.x};
        const auto place = [&](double x, double y) { return P2{a->x + x * ux.x + y * uy.x, a->y + x * ux.y + y * uy.y}; };
        for (const sketch::TextContour& contour : t.contours) {
            std::vector<P2> local{{contour.startX, contour.startY}};
            for (const sketch::TextSegment& seg : contour.segments) {
                const P2 from = local.back();
                std::vector<P2> ctrl;
                if (seg.kind == sketch::SegmentKind::Quadratic) ctrl = {{seg.c1x, seg.c1y}};
                if (seg.kind == sketch::SegmentKind::Cubic) ctrl = {{seg.c1x, seg.c1y}, {seg.c2x, seg.c2y}};
                bezier(local, from, ctrl, {seg.x, seg.y});
            }
            // The outline closes back to its start; a last point on the start is not repeated.
            if (local.size() > 1 && std::hypot(local.back().x - local.front().x, local.back().y - local.front().y) <= 1e-9) local.pop_back();
            std::vector<P2> placed;
            placed.reserve(local.size());
            for (const P2& p : local) placed.push_back(place(p.x, p.y));
            dxf.polyline(layerOf(t.construction), placed, true);
        }
    }
    for (const sketch::Pattern& p : solved.patterns)
        if (!p.center.empty()) used.insert(p.center);
    for (const sketch::Point& p : solved.points) {
        if (p.fixed || sketch::isReserved(p.id) || used.count(p.id)) continue;
        dxf.dot(kLayerCurves, {p.x, p.y});
    }
    if (dxf.entities() == 0)
        throw EngineError(protocol::err::kExportFailed, what + " has no curve or point to write; the DXF file was not written.");
    const std::string text = dxf.finish();
    checkExportSize(text.size(), "DXF");
    return {std::vector<std::uint8_t>(text.begin(), text.end()), dxf.entities()};
}

model::Answer<protocol::ExportResult> exportSketch(const protocol::ExportSketchCommand& command, const features::SketchStepData* sketch, std::int64_t revision,
                                                   const CancelCheck& cancelled) {
    const auto t0 = Clock::now();
    if (!sketch)
        throw EngineError(protocol::err::kUnknownSketch, "The last model.sync (revision " + std::to_string(revision) + ") has no solved sketch \"" + command.sketch +
                                                             "\": the step does not exist, is no sketch, failed, is switched off or lies behind the rollback marker.");
    throwIfCancelled(cancelled, "The DXF export");
    const DxfFile file = writeDxf(sketch->solved, "Sketch " + command.sketch);
    model::Answer<protocol::ExportResult> out;
    protocol::ExportResult& r = out.message;
    r.format = command.format;
    r.revision = revision;
    r.entityCount = file.entities;
    model::PayloadWriter payload;
    r.file = payload.add(file.bytes);
    out.payload = std::move(payload.bytes());
    r.timeMs = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
    return out;
}

} // namespace hc::exporting
