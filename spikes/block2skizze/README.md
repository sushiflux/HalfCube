# Block 2 sketch spikes

Measurements for the plan of Block 2 "Skizze: Ändern" (trim, extend, break, fillet, chamfer, blend curve, offset). Nothing
here is part of the product; no product code depends on it.

- `src/curve_ops_spike.cpp` (OCCT): A `ChFi2d_FilletAPI` on line, arc, ellipse and spline corners; B `ChFi2d_ChamferAPI`;
  C `BRepOffsetAPI_MakeOffset` on closed and open chains (curve kinds of the result, distance error); C2 the offset of an
  ellipse and a spline approximated by one B-spline (`Geom2dConvert_ApproxCurve`); D exact pieces of a fit-point-like
  cubic spline, a periodic spline and a conic (`Geom2d_BSplineCurve::Segment`); E `Geom2dAPI_InterCurveCurve` on ellipse,
  spline and conic.
- `src/offset_constraints_spike.cpp` (planegcs): F the equations of an associative offset in three formulations, with
  degrees of freedom, redundant and conflicting rows, the result after the distance changes and the time of offset
  chains.

Build and run (Windows, MSVC; planegcs from `engine/_deps/freecad` as the engine builds it, OCCT from the engine's
install tree `engine/_build/occt-windows-install`):

```
powershell -NoProfile -ExecutionPolicy Bypass -File spikes/block2skizze/build.ps1
```

The results are written to `_build/curve_ops_spike.txt` and `_build/offset_constraints_spike.txt` (the build folder is
ignored by git).
