// The surface of a sketch on a sheet without a camera: the place of the paper on the drawing table is the whole projection, and hits, snap points, places of the symbols and
// pictures of the dimensions come from the same calculations as in the 3D view. It draws nothing.
import type { SketchView } from "../../../app/src/model/editors.ts";
import { constraintAnchors, dimensionAnchors, jointPositions } from "../../../app/src/viewport/sketch/anchors.ts";
import { snapCorner } from "../../../app/src/viewport/sketch/corners.ts";
import { dimensionGraphics, liveDimensionGraphic, type DimensionGraphic } from "../../../app/src/viewport/sketch/dimensions.ts";
import { snapFractions } from "../../../app/src/viewport/sketch/fractions.ts";
import type { SketchProjector } from "../../../app/src/viewport/sketch/frame.ts";
import { pickSketch } from "../../../app/src/viewport/sketch/pick.ts";
import { buildScene, emptyScene, type SketchScene } from "../../../app/src/viewport/sketch/scene.ts";
import { makeSheetProjector } from "../../../app/src/viewport/sketch/sheet-projector.ts";
import type { CornerSnap, FractionSnap, ScreenAnchor, SketchHit, SketchLayer, SketchLayerOptions, SketchPreview } from "../../../app/src/viewport/sketch/types.ts";

/** The projection of a sketch on a sheet: the one the layer of the sheet uses. */
export const sheetProjector = makeSheetProjector;

export class FlatLayer implements SketchLayer {
  preview: SketchPreview | null = null;
  selection: readonly string[] = [];
  hover: SketchHit | null = null;
  view: SketchView | null = null;
  private scene: SketchScene = emptyScene();
  private graphics: DimensionGraphic[] = [];
  private readonly projector: SketchProjector;
  private readonly size: { width: number; height: number };

  constructor(projector: SketchProjector, size: { width: number; height: number }) {
    this.projector = projector;
    this.size = size;
  }

  setSketch(view: SketchView | null, options: SketchLayerOptions): void {
    this.view = view;
    this.scene = view ? buildScene(view) : emptyScene();
    this.graphics = view && options.showDimensions ? dimensionGraphics(view.dimensions, this.scene, this.projector.mmPerPx) : [];
  }
  setPreview(preview: SketchPreview | null): void {
    this.preview = preview;
  }
  setHover(hit: SketchHit | null): void {
    this.hover = hit;
  }
  setSelection(ids: string[]): void {
    this.selection = ids;
  }
  pick(x: number, y: number, tolerancePx?: number): SketchHit | null {
    return pickSketch({ scene: this.scene, dimensions: this.graphics, profiles: [], projector: this.projector }, x, y, tolerancePx);
  }
  snapFractions(x: number, y: number): FractionSnap | null {
    return snapFractions({ scene: this.scene, projector: this.projector }, x, y);
  }
  snapCorner(x: number, y: number): CornerSnap | null {
    return snapCorner({ scene: this.scene, projector: this.projector }, x, y);
  }
  toSketch = (x: number, y: number): { u: number; v: number } | null => this.projector.toSketch(x, y);
  toScreen = (u: number, v: number): { x: number; y: number } => this.projector.toScreen(u, v)!;
  pxPerMm = (): number => this.projector.pxPerMm;
  dimensionAnchors(): ScreenAnchor[] {
    return dimensionAnchors(this.graphics, this.projector);
  }
  liveAnchors(): ScreenAnchor[] {
    return (this.preview?.live ?? []).map((item) => {
      const g = liveDimensionGraphic(item.id, item.dim, this.projector.mmPerPx, item.tone === "invalid");
      return { id: item.id, ...this.toScreen(g.label[0], g.label[1]) };
    });
  }
  constraintAnchors(): ScreenAnchor[] {
    return this.view ? constraintAnchors(this.view.constraints, this.scene, this.graphics, this.projector, this.size, jointPositions(this.view, this.scene)) : [];
  }
  subscribe(): () => void {
    return () => undefined;
  }
  alignToSketch(): void {}
  focusOn(): boolean {
    return true;
  }
}
