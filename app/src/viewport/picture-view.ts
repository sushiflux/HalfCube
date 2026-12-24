// Pictures of what the 3D view shows, in a size of their own and independent of the window: a second view that is never shown gets what the visible one shows at that
// moment, and draws one picture after the other with the bodies and the camera it is told. The visible view is not touched, and what is changed in it (or in the
// document) meanwhile does not change the pictures.
//
// The lens sees as much from top to bottom as the visible view does. From side to side it sees what the shape of the picture gives.
import { composePlacements, IDENTITY_PLACEMENT, type Placement } from "../assembly/placement.ts";
import type { DocumentView } from "./document-view.ts";
import type { SceneId } from "./scene-id.ts";
import type { CameraPose, PictureSize, PictureViewport, ViewportOptions } from "./types.ts";
import type { ViewportStyle } from "./style.ts";
import { showContent, type ShownContent } from "./view-group.ts";
import { poseIn } from "./view-frame.ts";

/**
 * Every picture is one of a view this high in CSS pixels, about what the view has in the program's window. So lines and texts take the same share of the picture in
 * every size; a larger size is sharper and nothing else.
 */
export const PICTURE_VIEW_HEIGHT = 720;
/** The most pixels a picture is drawn with, whatever the quality asks for: 3840 x 2160, for the memory of the graphics card. */
const MAX_DRAWN_PIXELS = 3840 * 2160;

/** The view for a picture of this many pixels. `resolutionScale`: how much finer it is drawn before it is made smaller (the quality of the graphics). */
export function pictureSizeOf(width: number, height: number, resolutionScale: number): PictureSize {
  const ratio = height / PICTURE_VIEW_HEIGHT;
  const finest = Math.max(1, Math.sqrt(MAX_DRAWN_PIXELS / (width * height)));
  return { width: width / ratio, height: PICTURE_VIEW_HEIGHT, pixelRatio: ratio * Math.min(Math.max(1, resolutionScale), finest) };
}

/** What is shown, taken at one moment. */
export interface PictureSource {
  readonly shown: ShownContent;
  /** How the coordinates of the document lie in those of the view; null: they are the same. */
  readonly inverse: Placement | null;
  /** The camera of the active view, in the coordinates of the document. */
  readonly camera: CameraPose;
}

export const pictureSourceOf = (view: DocumentView): PictureSource => ({
  shown: view.scene.shownContent(),
  inverse: view.getPlaces().view.inverse ?? null,
  camera: view.inDocument.getCameraPose(),
});

/** What is different in one picture, in the coordinates of the document. */
export interface PictureMoment {
  readonly places: ReadonlyMap<SceneId, Placement>;
  readonly fades: ReadonlyMap<SceneId, number>;
  /** Null: the camera of the source. */
  readonly camera: CameraPose | null;
}

export interface PictureView {
  /** Draws the moment and hands over the canvas, which has the picture only during the call. Rejects when the picture is not right (PictureViewport.drawPicture). */
  draw(moment: PictureMoment, read: (canvas: HTMLCanvasElement) => void): Promise<void>;
  /** Frees everything it holds on the graphics card. */
  dispose(): void;
  /** The view itself, for the tests. */
  readonly viewport: PictureViewport<SceneId>;
}

type Create = (options: ViewportOptions & { picture: PictureSize }) => Promise<PictureViewport<SceneId>>;

/** Starts the view for pictures of this size. Rejects when no second view can be started, or its graphics device is lost while it starts. */
export async function openPictureView(source: PictureSource, width: number, height: number, create: Create, testHooks = false): Promise<PictureView> {
  const { shown, inverse } = source;
  const style = shown.calls.find((c) => c.key === "setStyle")?.args[0] as ViewportStyle | undefined;
  if (!style) throw new Error("The 3D view has no style yet.");
  const viewport = await create({ style, renderer: shown.renderer, displayStyle: shown.displayStyle, graphics: shown.graphics, picture: pictureSizeOf(width, height, shown.graphics.resolutionScale), testHooks });
  try {
    viewport.setGridVisible(false);
    viewport.setOriginVisible(false);
    showContent(viewport, shown);
    await viewport.whenComplete();
  } catch (error) {
    viewport.dispose();
    throw error;
  }
  return {
    viewport,
    draw(moment, read) {
      viewport.setLivePlacements(inverse ? new Map([...moment.places].map(([id, at]) => [id, composePlacements(inverse, at)])) : moment.places);
      viewport.setLiveFades(moment.fades);
      viewport.setCameraPose(poseIn(inverse ?? IDENTITY_PLACEMENT, moment.camera ?? source.camera), false);
      return viewport.drawPicture(read);
    },
    dispose: () => viewport.dispose(),
  };
}
