// The curves of one sketch as sketch.curveOps sees them (see sketch_ops.hpp): every curve with its kernel geometry, the parameter of
// its ends and what is needed to extend it, in the order the answer lists them.
#pragma once

#include "model/document.hpp"
#include "model/profile_curves.hpp"

#include <memory>
#include <string>
#include <vector>

namespace hc::sketch_ops {

enum class CurveKind { Line, Circle, Arc, Ellipse, EllipseArc, Spline, Conic };

struct CurveRec {
    std::string id;
    CurveKind kind = CurveKind::Line;
    bool projected = false;  // an edge of the face the sketch lies on (fixed geometry)
    // The geometry with the parameter of CurveCut.t; null when the curve has no length or the kernel refuses it (it then
    // takes part nowhere and has an empty entry in the answer).
    std::shared_ptr<const model::curves::PlaneCurve> geom;
    // A curve with two ends (line, arc, ellipse arc, open spline, conic): where they are and their parameters.
    bool open = false;
    model::PlanePoint endA, endB;
    double tA = 0.0, tB = 0.0;
    // Bounding box (conservative), valid when geom is set.
    double x0 = 0.0, y0 = 0.0, x1 = 0.0, y1 = 0.0;
    // For the extension of lines, arcs and ellipse arcs.
    model::PlanePoint center;      // arc
    double radius = 0.0;           // arc
    double startAngle = 0.0;       // arc: the angle of its start from +u
    double sweep = 0.0;            // arc: counter-clockwise angle from start to end; ellipse arc: tB - tA
    model::LoopEllipse ellipse;    // ellipse arc (and ellipse)

    bool extendable() const { return geom && (kind == CurveKind::Line || kind == CurveKind::Arc || kind == CurveKind::EllipseArc); }
};

// Own lines, circles, arcs, ellipses, ellipse arcs, splines and conics (construction curves and centre lines too; texts are
// no curve), then the projected lines, circles and arcs: the order of sketchCurveOpsResult.cuts. A curve whose points are
// missing, that has no length or that the kernel refuses is listed without geometry.
std::vector<CurveRec> collectCurves(const model::SketchInput& input);

// The curves that are not projected and carry an id of an element: lookup for the offset op.
const CurveRec* findOwnCurve(const std::vector<CurveRec>& curves, const std::string& id);

} // namespace hc::sketch_ops
