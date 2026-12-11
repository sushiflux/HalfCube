// The hook points of the analysis view (three-analysis.ts): every kind of content beyond the coloured surfaces and the comb lines is drawn by a part of its
// own, in its own file, made by the function that file exports. The view hands each part its list of content and tells it about a new style, changed
// bodies and the camera of every frame; what it draws stays inside the part's group.
import * as THREE from "three/webgpu";
import type { CameraAxes } from "./analysis-math.ts";
import type { Lens, ViewState } from "./camera.ts";
import type { Vec3 } from "./math.ts";
import { cutTolerance, pointHidden, type CutPlane } from "./section-clip.ts";
import type { LineStyle, ViewportStyle } from "./style.ts";
import type { BodyData, ScreenBox } from "./types.ts";

/** What the analysis view and its parts need to know from the viewport. */
export interface AnalysisHost {
  /** The theme's lines for the comb. */
  combStyles(): { tooth: LineStyle; envelope: LineStyle };
  reversedDepth(): boolean;
  /** The place of a body in the list (its depth slot is the one of its own faces), or -1 when there is no such body. */
  bodyIndex(bodyId: string): number;
  /** Everything the active theme gives the view. */
  style(): ViewportStyle;
  /** The bodies that are shown, without the ones a dialog previews. */
  bodies(): readonly BodyData[];
  /** The plane the view is cut at now; null without a section and while the view has switched it off. */
  cut(): CutPlane | null;
  /** Whether the section cuts this body. False without a section. */
  isCut(bodyId: string): boolean;
  /** How opaque the shaded faces of a body are drawn (0..1); 0 where the view shows none (a style without faces, the see-through look). */
  faceOpacity(bodyId: string): number;
  /** Device pixels per CSS pixel the view is drawn with. */
  pixelRatio(): number;
}

/**
 * The material of a surface whose colour is the result itself: nothing in the view changes it. An unlit material of three.js still goes through its lighting,
 * which multiplies the ambient occlusion of the rest image into it; without that step the colour is written as it is. Both sides are drawn: a section without
 * a closed cut looks into the body, and its far wall has the colours too.
 */
export function plainMaterial(parameters: THREE.MeshBasicNodeMaterialParameters = {}): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, ...parameters });
  material.lights = false;
  return material;
}

/** Hangs an object into a group; one that is there already is left alone. */
export function hangIn(group: THREE.Object3D, object: THREE.Object3D): void {
  if (object.parent !== group) group.add(object);
}

/** Whether a section hides a place on one of these bodies: the body is cut and the place lies on the hidden side. */
export function placeHidden(host: Pick<AnalysisHost, "cut" | "isCut">, point: Vec3, bodies: readonly string[] | undefined): boolean {
  const plane = host.cut();
  if (!plane || !bodies?.some((id) => host.isCut(id))) return false;
  // The tolerance of a point of this size: the coordinates come from single precision meshes.
  return pointHidden(point, plane, cutTolerance({ min: point, max: point }));
}

/** The camera of a frame: its axes, where it stands (world mm) and the lens, from which the size of a pixel follows. */
export interface AnalysisFrame extends CameraAxes {
  eye: Vec3;
  view: ViewState;
  lens: Lens;
}

/** The drawing of one kind of content. */
export interface AnalysisPart<T> {
  /** Goes under the world group, so positions are world mm (large coordinates are rebased, render-origin.ts). Nothing cuts it. */
  readonly group: THREE.Group;
  /** The same, cut by the section: what lies on a body that is cut goes here and nothing else does. Absent: the part has no such thing. */
  readonly cutGroup?: THREE.Group;
  /** Replaces what is drawn; nothing of the previous content stays on the GPU. Called only when the list is another one, also with an empty list. */
  set(content: readonly T[]): void;
  /** The theme or the display options changed: take the colours and widths from the host again. */
  restyle(): void;
  /** Bodies came, went or changed their place (their depth slot). */
  bodiesChanged(): void;
  /** What the view shows of the bodies changed: the section or its place, the display style, the opacity of a body, the size of a pixel. */
  shownChanged(): void;
  /** Before every frame. */
  updateFrame(frame: AnalysisFrame): void;
  /** The text cards of the last frame on the screen. Absent: the part has none. */
  cards?(): readonly ScreenBox[];
  /** What is drawn, as counts for the tests (viewport.analysisInfo().parts). */
  info(): Readonly<Record<string, number>>;
  dispose(): void;
}

/** A part that draws nothing: what a kind of content is until its drawing is built. */
export function emptyPart<T>(): AnalysisPart<T> {
  return { group: new THREE.Group(), set: () => undefined, restyle: () => undefined, bodiesChanged: () => undefined, shownChanged: () => undefined, updateFrame: () => undefined, info: () => ({}), dispose: () => undefined };
}
