// Validity and plausibility check that runs after every modelling operation. OCCT can report success for an
// invalid or implausible result, so every result is checked with BRepCheck_Analyzer and its volume, face and solid
// counts are compared with what the operation should produce.
#pragma once

#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Pnt.hxx>

#include <optional>
#include <string>

namespace hc::kernel {

struct ShapeFacts {
    bool valid = false;  // BRepCheck_Analyzer::IsValid
    std::string faults;  // BRepCheck findings by sub-shape when invalid (at most 20)
    double volume = 0.0;  // mm^3
    int faceCount = 0;
    int solidCount = 0;
};

// True when an edge or a face of the shape lies on a B-spline or Bezier curve or surface (also as the curve an extrusion
// or revolution surface sweeps). Such shapes need GProp's adaptive rules (see inspectShape); lines, circles, ellipses,
// planes, cylinders, cones, spheres and tori keep its fixed Gauss rule.
bool hasFreeForm(const TopoDS_Shape& shape);

// The volume of a shape as every check measures it (inspectShape, the volume checks of booleans): BRepGProp::VolumeProperties,
// for a shape with free-form geometry (hasFreeForm) an adaptive rule at a relative accuracy of 1e-9 per face, integrating
// B-spline faces span by span (between their knots) and taking planar faces from their area, so the time does not depend on
// where the shape stands. The fixed Gauss rule takes one rule over a whole B-spline edge or extrusion face without following its
// knots and was 2.7 % off for an extruded letter "t" (80.63 instead of 78.48 mm^3). The adaptive rule over whole faces reached
// 1e-9 only after very many subdivisions (an embossed "8" on a cylinder: 44 s, and still 2e-7 off); span by span it needs 0.14 s
// and lands within 5e-11 of the value at 1e-10.
// Shapes without free-form geometry keep exactly the volume they had before.
double measureVolume(const TopoDS_Shape& shape);

struct PlanarMeasure {
    double area = 0.0;  // mm^2, positive however the face is oriented
    gp_Pnt centre;      // the centre of the area
};

// The area of a planar face and its centre, for the volume a step expects of what it makes from a profile (area x way of the centre).
// With free-form edges (hasFreeForm) both come from integrals along the boundary (Green's theorem), span by span and to about 1e-12:
// the centre BRepGProp::SurfaceProperties gives for such a face does not get better with the accuracy asked for. It stayed 1e-7 to
// 1e-6 off, up to more than a check allows (a turned dome: 1.26e-6 of the volume). Other faces keep the fixed Gauss rule.
PlanarMeasure measurePlanarFace(const TopoDS_Face& face);

// BRepCheck_Analyzer, the volume (measureVolume) and the counts of faces and solids.
ShapeFacts inspectShape(const TopoDS_Shape& shape);

struct Expectation {
    std::optional<double> volume;     // expected volume in mm^3, compared with relativeTolerance
    double relativeTolerance = 1e-6;
    std::optional<int> faceCount;
    int solidCount = 1;
};

// Empty when the shape passes; otherwise a complete description of the first problem, naming the operation.
// Always required: valid, finite and positive volume, and the expected number of solids.
std::string checkPlausible(const ShapeFacts& facts, const Expectation& expected, const std::string& operation);

} // namespace hc::kernel
