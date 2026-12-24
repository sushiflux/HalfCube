// The 3D view as a self-contained module. The rest of the app uses only this file: the Viewport interface, the data types
// the scene is described with, and createViewport. three.js is loaded on demand, behind the interface.
import { noteBackend } from "./active-backend.ts";
import type { PaneViewport, PictureSize, PictureViewport, ViewportOptions } from "./types.ts";

export type { AxisKey, StandardViewName, ViewState } from "./camera.ts";
export type { Modifiers, NavigationPreset, WheelZoomDirection } from "./navigation.ts";
export { navigationPresets, wheelZoomDirections } from "./navigation.ts";
export type { LineKind, LineStyle, ViewportStyle } from "./style.ts";
export { lineKinds, styleFromTheme } from "./style.ts";
export * from "./types.ts";
export type { GraphicsOptions, GraphicsQuality } from "./graphics.ts";
export { BASE_GRAPHICS, graphicsForQuality, graphicsPresets, graphicsQualities } from "./graphics.ts";

/**
 * Creates the viewport inside the host element (a canvas is added to it). Rejects when neither WebGPU nor WebGL2 works. The view only compares the ids of the
 * things it is given and hands them back; `Id` says what they are for the host: scene ids in the window (scene-id.ts), plain texts in a demo scene.
 */
export async function createViewport<Id = string>(host: HTMLElement, options: ViewportOptions): Promise<PaneViewport<Id>> {
  const { createThreeViewport } = await import("./three-viewport.ts");
  const viewport = await createThreeViewport(host, options);
  noteBackend(viewport.backend.backend);
  return viewport as unknown as PaneViewport<Id>;
}

/** A view that is never shown and draws single pictures of a size. Its canvas is in no page. Dispose it when the pictures are done: it holds a graphics device of its own. */
export async function createPictureViewport<Id = string>(options: ViewportOptions & { picture: PictureSize }): Promise<PictureViewport<Id>> {
  const { createThreePictureViewport } = await import("./three-viewport.ts");
  return (await createThreePictureViewport(options)) as unknown as PictureViewport<Id>;
}
export { GraphicsLostError } from "./graphics-lost.ts";
export * from "./sketch/types.ts";
