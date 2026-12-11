// analysis.isocurves: lines of constant parameter on the faces of a body.
//
// For every face the parameter rectangle of its surface is cut into `count` equal steps in each direction and a line runs through the middle
// of every step. A line is cut at the boundary of the face by hatching the face's own boundary curves in the parameter plane (the same
// curves the kernel trims the face with), so the pieces end exactly on the edges of the face and on the walls of its holes. A closed
// surface (a cylinder, a sphere, a torus) has its seam inside the parameter rectangle: the pieces that meet at the seam are one line
// there and are joined. Every piece is then sampled in space with the chord deviation and angle of the display accuracy.
//
// Lines along u (u changes, v stays the same) come first, then the lines along v. Nothing of the body is changed: only curves and the
// surface are read.
#include "inspect/commands.hpp"

#include "model/payload.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepTools.hxx>
#include <BRep_Tool.hxx>
#include <Geom2dAdaptor_Curve.hxx>
#include <Geom2dHatch_Hatcher.hxx>
#include <Geom2dHatch_Intersector.hxx>
#include <Geom2d_Curve.hxx>
#include <Geom2d_Line.hxx>
#include <Geom2d_TrimmedCurve.hxx>
#include <HatchGen_Domain.hxx>
#include <HatchGen_PointOnHatching.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Dir2d.hxx>
#include <gp_Pnt.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <numbers>
#include <string>
#include <vector>

namespace hc::inspect {

namespace {

using Clock = std::chrono::steady_clock;
double msSince(Clock::time_point t0) { return std::chrono::duration<double, std::milli>(Clock::now() - t0).count(); }

using Polyline = std::vector<gp_Pnt>;

// A stretch of one line inside the face, as the two parameters (along the line) where it enters and where it leaves.
struct Span {
    double from = 0.0;
    double to = 0.0;
};

// One line to trim: u changes (along u) or v changes, and the value of the other parameter.
struct LineSpec {
    bool alongU = true;
    double fixed = 0.0;
};

// ------------------------------------------------------------------------------------------------ sampling in space

// How a stretch of a line is turned into points: split until the midpoint is at most `deflection` from the chord and the two halves turn by
// at most half of `angle` (so the neighbouring segments of the result turn by about `angle` at most).
class Sampler {
public:
    Sampler(const BRepAdaptor_Surface& surface, double deflection, double angleRad) : surface_(surface), deflection_(deflection), halfAngle_(angleRad / 2.0) {}

    gp_Pnt at(const LineSpec& line, double t) const { return line.alongU ? surface_.Value(t, line.fixed) : surface_.Value(line.fixed, t); }

    // The points of the stretch from `a` to `b`, both ends included.
    Polyline sample(const LineSpec& line, double a, double b) const {
        // A few uniform probes first, so a curve whose midpoint happens to lie on its chord is still seen.
        Polyline probes;
        probes.reserve(kStart + 1);
        for (int i = 0; i <= kStart; ++i) probes.push_back(at(line, i == kStart ? b : a + (b - a) * i / kStart));
        if (isStraight(probes)) return {probes.front(), probes.back()};
        Polyline out;
        out.push_back(probes.front());
        for (int i = 0; i < kStart; ++i) {
            const double ta = a + (b - a) * i / kStart;
            const double tb = i + 1 == kStart ? b : a + (b - a) * (i + 1) / kStart;
            split(line, ta, tb, probes[static_cast<std::size_t>(i)], probes[static_cast<std::size_t>(i + 1)], 0, out);
            out.push_back(probes[static_cast<std::size_t>(i + 1)]);
        }
        return out;
    }

private:
    static constexpr int kStart = 8;
    static constexpr int kMaxDepth = 12;

    // The probes all on the straight line between the first and the last one (a line on a plane, along the axis of a cylinder).
    static bool isStraight(const Polyline& p) {
        const gp_Vec chord(p.front(), p.back());
        const double length2 = chord.SquareMagnitude();
        if (length2 < 1e-24) return false;
        const double tolerance = 1e-9 * (1.0 + std::sqrt(length2));
        for (std::size_t i = 1; i + 1 < p.size(); ++i) {
            const gp_Vec offset(p.front(), p[i]);
            const double along = offset.Dot(chord) / length2;
            if (along < -1e-9 || along > 1.0 + 1e-9) return false;
            if (offset.Subtracted(chord.Multiplied(along)).Magnitude() > tolerance) return false;
        }
        return true;
    }

    bool needsSplit(const gp_Pnt& pa, const gp_Pnt& pm, const gp_Pnt& pb) const {
        const gp_Vec chord(pa, pb), toMid(pa, pm);
        const double length2 = chord.SquareMagnitude();
        // A stretch that starts and ends in the same point (a whole circle) is measured from that point.
        const double along = length2 < 1e-24 ? 0.0 : std::clamp(toMid.Dot(chord) / length2, 0.0, 1.0);
        const double deviation = toMid.Subtracted(chord.Multiplied(along)).Magnitude();
        if (!(deviation <= deflection_)) return true;  // also for a NaN
        const gp_Vec first(pa, pm), second(pm, pb);
        if (first.Magnitude() < 1e-12 || second.Magnitude() < 1e-12) return false;
        return first.Angle(second) > halfAngle_;
    }

    // Appends the points strictly between pa (at ta) and pb (at tb) that the accuracy asks for.
    void split(const LineSpec& line, double ta, double tb, const gp_Pnt& pa, const gp_Pnt& pb, int depth, Polyline& out) const {
        if (depth >= kMaxDepth) return;
        const double tm = 0.5 * (ta + tb);
        const gp_Pnt pm = at(line, tm);
        if (!needsSplit(pa, pm, pb)) return;
        split(line, ta, tm, pa, pm, depth + 1, out);
        out.push_back(pm);
        split(line, tm, tb, pm, pb, depth + 1, out);
    }

    const BRepAdaptor_Surface& surface_;
    double deflection_;
    double halfAngle_;
};

// ------------------------------------------------------------------------------------------------ trimming in the parameter plane

// The stretches of one line that lie inside the face. `done` is false for a line the hatcher could not trim: an empty list of spans would
// mean "outside the face", which is not the same. All of them are without an answer for a face whose boundary is not complete in the
// parameter plane: the lines would run on past the missing part.
struct Trimmed {
    bool done = false;
    std::vector<Span> spans;
};

std::vector<Trimmed> trim(const TopoDS_Face& face, const std::vector<LineSpec>& lines, double alongULow, double alongUHigh, double alongVLow, double alongVHigh,
                          const CancelCheck& cancelled, const std::string& what) {
    std::vector<Trimmed> out(lines.size());
    Geom2dHatch_Hatcher hatcher(Geom2dHatch_Intersector(1e-10, 1e-10), 1e-10, 1e-8, true, true);
    for (TopExp_Explorer e(face, TopAbs_EDGE); e.More(); e.Next()) {
        const TopoDS_Edge edge = TopoDS::Edge(e.Current());
        double first = 0.0, last = 0.0;
        const occ::handle<Geom2d_Curve> curve = BRep_Tool::CurveOnSurface(edge, face, first, last);
        if (curve.IsNull()) return out;
        if (std::abs(last - first) < Precision::PConfusion()) continue;
        hatcher.AddElement(Geom2dAdaptor_Curve(new Geom2d_TrimmedCurve(curve, first, last)), edge.Orientation());
    }
    std::vector<int> ids;
    ids.reserve(lines.size());
    for (const LineSpec& line : lines) {
        // Both directions are lines of the parameter plane: along u through (0, v), along v through (u, 0).
        const gp_Pnt2d origin = line.alongU ? gp_Pnt2d(0.0, line.fixed) : gp_Pnt2d(line.fixed, 0.0);
        const gp_Dir2d direction = line.alongU ? gp_Dir2d(1.0, 0.0) : gp_Dir2d(0.0, 1.0);
        ids.push_back(hatcher.AddHatching(Geom2dAdaptor_Curve(new Geom2d_Line(origin, direction))));
    }
    for (std::size_t i = 0; i < lines.size(); ++i) {
        throwIfCancelled(cancelled, what);
        const int id = ids[i];
        hatcher.Trim(id);
        if (!hatcher.TrimDone(id) || hatcher.TrimFailed(id)) continue;
        hatcher.ComputeDomains(id);
        if (!hatcher.IsDone(id)) continue;
        const double low = lines[i].alongU ? alongULow : alongVLow, high = lines[i].alongU ? alongUHigh : alongVHigh;
        out[i].done = true;
        for (int k = 1; k <= hatcher.NbDomains(id); ++k) {
            const HatchGen_Domain& domain = hatcher.Domain(id, k);
            // A domain without a first (second) point reaches the end of the parameter range.
            const double from = domain.HasFirstPoint() ? domain.FirstPoint().Parameter() : low;
            const double to = domain.HasSecondPoint() ? domain.SecondPoint().Parameter() : high;
            out[i].spans.push_back({std::max(from, low), std::min(to, high)});
        }
        std::sort(out[i].spans.begin(), out[i].spans.end(), [](const Span& a, const Span& b) { return a.from < b.from; });
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ one face

struct FaceLines {
    std::vector<Polyline> alongU;
    std::vector<Polyline> alongV;
    std::int64_t failed = 0;  // lines that are missing, wholly or in part, because the kernel could not compute them
};

// The pieces of one line, with the two that meet at the seam of a closed surface joined into one. `closed`: the surface is closed in the
// direction of the line and the face reaches both ends of it. False when a piece is missing because the surface has no finite points there.
bool addLine(const std::vector<Span>& spans, const LineSpec& line, double low, double high, bool closed, const Sampler& sampler, std::vector<Polyline>& out) {
    const double step = std::max(high - low, 1e-12);
    const double minimum = 1e-7 * step;
    bool complete = true;
    std::vector<Polyline> pieces;
    std::vector<Span> kept;
    for (const Span& s : spans) {
        if (!(s.to - s.from > minimum)) continue;  // a line that only touches an edge in one point
        Polyline p = sampler.sample(line, s.from, s.to);
        const bool finite = std::all_of(p.begin(), p.end(), [](const gp_Pnt& q) { return std::isfinite(q.X()) && std::isfinite(q.Y()) && std::isfinite(q.Z()); });
        if (!finite) {
            complete = false;
            continue;
        }
        pieces.push_back(std::move(p));
        kept.push_back(s);
    }
    if (pieces.empty()) return complete;
    if (closed) {
        const bool startsAtLow = kept.front().from <= low + minimum;
        const bool endsAtHigh = kept.back().to >= high - minimum;
        const double meet = 1e-6 + 1e-9 * std::abs(pieces.front().front().X() + pieces.front().front().Y() + pieces.front().front().Z());
        if (startsAtLow && endsAtHigh && pieces.back().back().Distance(pieces.front().front()) <= meet) {
            if (pieces.size() == 1) {
                // A whole turn: the end is the start.
                pieces.front().back() = pieces.front().front();
            } else {
                // The last piece runs into the seam and the first one starts at it: one line through the seam.
                Polyline joined = std::move(pieces.back());
                joined.insert(joined.end(), pieces.front().begin() + 1, pieces.front().end());
                pieces.pop_back();
                pieces.front() = std::move(joined);
            }
        }
    }
    for (Polyline& p : pieces) out.push_back(std::move(p));
    return complete;
}

FaceLines isoLinesOf(const TopoDS_Face& given, std::int64_t count, const model::MeshQuality& quality, const CancelCheck& cancelled, const std::string& what) {
    FaceLines out;
    // The face as the kernel's own parameter plane has it, whichever way it stands in the solid.
    const TopoDS_Face face = TopoDS::Face(given.Oriented(TopAbs_FORWARD));
    double u0 = 0.0, u1 = 0.0, v0 = 0.0, v1 = 0.0;
    BRepTools::UVBounds(face, u0, u1, v0, v1);
    // The kernel writes "without end" as a very large number, not as infinity.
    bool bounded = true;
    for (const double p : {u0, u1, v0, v1}) bounded = bounded && std::isfinite(p) && !Precision::IsInfinite(p);
    if (!bounded || !(u1 > u0) || !(v1 > v0)) {
        out.failed = 2 * count;
        return out;
    }
    const BRepAdaptor_Surface surface(face, true);
    const Sampler sampler(surface, quality.deflection, quality.angleDeg * std::numbers::pi / 180.0);
    const double stepV = (v1 - v0) / static_cast<double>(count), stepU = (u1 - u0) / static_cast<double>(count);

    std::vector<LineSpec> lines;
    for (std::int64_t i = 0; i < count; ++i) lines.push_back({true, v0 + stepV * (static_cast<double>(i) + 0.5)});
    for (std::int64_t i = 0; i < count; ++i) lines.push_back({false, u0 + stepU * (static_cast<double>(i) + 0.5)});

    std::vector<Trimmed> trimmed = trim(face, lines, u0, u1, v0, v1, cancelled, what);
    // A line that runs exactly along an edge of the face cannot be cut: it is tried again a hair to the side.
    for (const double shift : {1e-3, -1e-3}) {
        std::vector<std::size_t> again;
        for (std::size_t i = 0; i < lines.size(); ++i)
            if (!trimmed[i].done) again.push_back(i);
        if (again.empty()) break;
        std::vector<LineSpec> moved;
        for (const std::size_t i : again) {
            LineSpec line = lines[i];
            line.fixed += shift * (line.alongU ? stepV : stepU);
            moved.push_back(line);
        }
        const std::vector<Trimmed> second = trim(face, moved, u0, u1, v0, v1, cancelled, what);
        for (std::size_t k = 0; k < again.size(); ++k) {
            if (!second[k].done) continue;
            trimmed[again[k]] = second[k];
            lines[again[k]] = moved[k];
        }
    }

    const bool closedU = surface.IsUClosed(), closedV = surface.IsVClosed();
    for (std::size_t i = 0; i < lines.size(); ++i) {
        throwIfCancelled(cancelled, what);
        bool complete = false;
        if (trimmed[i].done) {
            try {
                complete = lines[i].alongU ? addLine(trimmed[i].spans, lines[i], u0, u1, closedU, sampler, out.alongU)
                                           : addLine(trimmed[i].spans, lines[i], v0, v1, closedV, sampler, out.alongV);
            } catch (const Standard_Failure&) {
                // A point of the surface that the kernel cannot evaluate: this line is left out, the others still show.
            }
        }
        if (!complete) ++out.failed;
    }
    return out;
}

} // namespace

model::Answer<protocol::IsocurvesResult> isocurves(const protocol::AnalysisIsocurvesCommand& command, const InspectContext& context) {
    const auto t0 = Clock::now();
    const BuiltBody& built = context.solid(command.body);
    if (command.count < 1 || command.count > 100)
        throw EngineError(protocol::err::kBadMessage, context.what() + ": count is " + std::to_string(command.count) + "; it must be a whole number from 1 to 100.");

    model::Answer<protocol::IsocurvesResult> answer;
    protocol::IsocurvesResult& m = answer.message;
    m.body = command.body;
    m.meshKey = built.meshKey();
    m.revision = context.revision();
    m.count = command.count;

    const std::vector<const model::Named*> faces = context.faces(built, command.faces ? &*command.faces : nullptr, m.missingFaces);
    const model::MeshQuality quality = model::meshQuality(context.accuracy());

    std::vector<float> points;
    std::vector<std::uint32_t> starts;
    for (const model::Named* named : faces) {
        context.stopIfCancelled();
        FaceLines lines;
        try {
            lines = isoLinesOf(TopoDS::Face(named->shape), command.count, quality, context.cancelled(), context.what());
        } catch (const Standard_Failure&) {
            // A face the kernel cannot hatch (a damaged boundary) has no lines; the other faces still do.
            lines.failed = 2 * command.count;
        }
        protocol::IsocurveFace face;
        face.name = named->name;
        face.lineStart = static_cast<std::int64_t>(starts.size());
        face.uLineCount = static_cast<std::int64_t>(lines.alongU.size());
        face.lineCount = static_cast<std::int64_t>(lines.alongU.size() + lines.alongV.size());
        if (lines.failed > 0) face.failedLines = lines.failed;
        for (const std::vector<Polyline>* family : {&lines.alongU, &lines.alongV}) {
            for (const Polyline& line : *family) {
                starts.push_back(static_cast<std::uint32_t>(points.size() / 3));
                for (const gp_Pnt& p : line) {
                    points.push_back(static_cast<float>(p.X()));
                    points.push_back(static_cast<float>(p.Y()));
                    points.push_back(static_cast<float>(p.Z()));
                }
            }
        }
        m.faces.push_back(std::move(face));
    }
    const std::int64_t lineCount = static_cast<std::int64_t>(starts.size());
    starts.push_back(static_cast<std::uint32_t>(points.size() / 3));

    model::PayloadWriter payload;
    m.lines.lineCount = lineCount;
    m.lines.pointCount = static_cast<std::int64_t>(points.size() / 3);
    m.lines.points = payload.add(points);
    m.lines.starts = payload.add(starts);
    answer.payload = std::move(payload.bytes());
    m.timeMs = msSince(t0);
    return answer;
}

} // namespace hc::inspect
