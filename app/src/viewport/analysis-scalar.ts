// A value per vertex on a colour scale of its own (AnalysisLook "scalar"): the colours of the scale as a table for the GPU and as CSS for the legend, and the
// unlit material that looks the value up. The table and the position on it are plain functions, tested in Node; the shader evaluates the same formula.
import * as THREE from "three/webgpu";
import { attribute, clamp, texture, uniform, vec2 } from "three/tsl";
import { SCALE_LUT_SIZE, stopsColour } from "./analysis-math.ts";
import { plainMaterial } from "./analysis-part.ts";
import type { AnalysisScale } from "./types.ts";

type FloatNode = THREE.Node<"float">;

/** The colours of a scale as RGBA bytes (sRGB, alpha 255): a band is one entry, a smooth scale has SCALE_LUT_SIZE. */
export function scaleTexels(scale: AnalysisScale): { width: number; data: Uint8Array } {
  const width = scale.kind === "bands" ? scale.colours.length : SCALE_LUT_SIZE;
  const data = new Uint8Array(width * 4);
  for (let i = 0; i < width; i++) {
    const colour = scale.kind === "bands" ? stopsColour([{ at: 0, colour: scale.colours[i]! }, { at: 1, colour: scale.colours[i]! }], 0) : stopsColour(scale.stops, i / (width - 1));
    data.set([...colour, 255], i * 4);
  }
  return { width, data };
}

/**
 * Where a value is read in the table (0..1): the two ends of a smooth scale are the centres of its first and last entry, so they show their exact colour;
 * the bands share the whole width equally.
 */
export function scaleCoordinate(scale: AnalysisScale, value: number, range: { lo: number; hi: number }): number {
  const t = Math.max(0, Math.min(1, (value - range.lo) / Math.max(range.hi - range.lo, 1e-12)));
  return scale.kind === "bands" ? t : (t * (SCALE_LUT_SIZE - 1) + 0.5) / SCALE_LUT_SIZE;
}

/** The scale as the background of a colour bar that runs from left (the low end) to right. */
export function analysisScaleCss(scale: AnalysisScale): string {
  const percent = (x: number): string => `${(x * 100).toFixed(1)}%`;
  const stops = scale.kind === "smooth" ? scale.stops.map((s) => `${s.colour} ${percent(s.at)}`) : scale.colours.map((c, i, all) => `${c} ${percent(i / all.length)} ${percent((i + 1) / all.length)}`);
  return `linear-gradient(90deg,${stops.join(",")})`;
}

/** The table of a scale on the GPU. */
export function scaleTexture(scale: AnalysisScale): THREE.DataTexture {
  const { width, data } = scaleTexels(scale);
  const t = new THREE.DataTexture(data, width, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  const filter = scale.kind === "bands" ? THREE.NearestFilter : THREE.LinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = filter;
  t.minFilter = filter;
  t.generateMipmaps = false;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

/** The unlit material that colours every point by its value (the vertex attribute analysisValue), read in the table of the scale. */
export function scalarMaterial(scale: AnalysisScale, table: THREE.DataTexture, range: { lo: number; hi: number }): THREE.MeshBasicNodeMaterial {
  const lo = uniform(range.lo) as unknown as FloatNode;
  const span = uniform(Math.max(range.hi - range.lo, 1e-12)) as unknown as FloatNode;
  const t = clamp(attribute<"float">("analysisValue", "float").sub(lo).div(span), 0, 1);
  const u = scale.kind === "bands" ? t : t.mul((SCALE_LUT_SIZE - 1) / SCALE_LUT_SIZE).add(0.5 / SCALE_LUT_SIZE);
  const material = plainMaterial();
  material.colorNode = texture(table, vec2(u, 0.5)).rgb;
  return material;
}
