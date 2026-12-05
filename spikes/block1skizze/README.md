# Block 1 sketch spikes

Two throwaway programs for the design of Block 1 ("Sketch: create"). Nothing here is part of the product.

- `src/fit_spline_spike.cpp` - a fit point spline in planegcs: a clamped cubic control point spline (weights and
  knots constant) whose interior fit points are bound to their knots with `InternalAlignmentKnotPoint`; the end fit
  points are the end poles. Measures degrees of freedom and what dragging one fit point does (drift of the other fit
  points, deviation from a fresh interpolation), with and without natural end conditions and with the other fit
  points held by drag targets. The drag runs like the engine's `solveDrag` (temporary constraint, steps of 1 mm).
- `src/tangent_circles_spike.cpp` - start solutions for circles tangent to two or three curves with OCCT
  (`Geom2dGcc_Circ2d3Tan`, `Geom2dGcc_Circ2d2TanRad`, analytic `GccAna` underneath for lines and circles), checked
  with an own tangency residual, plus an own damped Newton for three general curves.
- `protocol-draft/parts/sketch/sketch-curves.json` - draft protocol part of package P1 (copy target:
  `protocol/parts/sketch/sketch-curves.json`).

## Build and run

```
powershell -NoProfile -ExecutionPolicy Bypass -File spikes/block1skizze/build.ps1
```

Loads MSVC through `engine/scripts/vsenv.ps1`, builds planegcs from `engine/_deps/freecad` exactly like the engine
(shim from `engine/third_party_shims/planegcs`, `EIGEN_MPL2_ONLY`), links OCCT from the engine's install tree
`engine/_build/occt-windows-install` (TKernel, TKMath, TKG2d, TKGeomBase, TKGeomAlgo) and writes everything to
`_build/` (ignored), the results to `_build/*.txt`. Third-party sources are only read.
