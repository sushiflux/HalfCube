// How pictures of the document are made (HalfCubeDocument.render): light, ground, shape and lens. A document without the field has the setup below; a
// setup that is back at it is not stored, so a document nobody made a picture of keeps the format version it had.
import { withCurrentFormat } from "./create.ts";
import type { HalfCubeDocument, RenderSetup, Surroundings } from "./types.ts";

export type RenderMood = RenderSetup["mood"];
export type RenderAspect = RenderSetup["aspect"];

export const RENDER_MOODS: readonly RenderMood[] = ["studio", "window", "evening", "dark"];
export const RENDER_ASPECTS: readonly RenderAspect[] = ["wide", "classic", "square", "portrait"];

/** Width by height of each shape. */
export const ASPECT_RATIO: Readonly<Record<RenderAspect, readonly [number, number]>> = { wide: [16, 9], classic: [4, 3], square: [1, 1], portrait: [4, 5] };

export const DEFAULT_RENDER_SETUP: Readonly<RenderSetup> = {
  mood: "studio",
  direction: 0,
  brightness: 0,
  shadow: 50,
  warmth: 0,
  mirror: false,
  transparent: false,
  aspect: "wide",
  blur: 0,
};

export const renderSetupOf = (doc: Pick<HalfCubeDocument, "render">): Readonly<RenderSetup> => doc.render ?? DEFAULT_RENDER_SETUP;

const KEYS = [...Object.keys(DEFAULT_RENDER_SETUP), "focalLength"] as (keyof RenderSetup)[];

const sameSurroundings = (a: Surroundings | undefined, b: Surroundings | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.name === b.name && a.checksum === b.checksum && a.width === b.width && a.height === b.height && a.bytes === b.bytes);

export const sameRenderSetup = (a: Readonly<RenderSetup>, b: Readonly<RenderSetup>): boolean => KEYS.every((k) => a[k] === b[k]) && sameSurroundings(a.surroundings, b.surroundings);

/** The document with this setup, in the form it is stored: the same document when nothing changes, without the field when it is the default. */
export function withRenderSetup(doc: HalfCubeDocument, setup: Readonly<RenderSetup>): HalfCubeDocument {
  if (sameRenderSetup(renderSetupOf(doc), setup)) return doc;
  const { render: _before, ...rest } = doc;
  return withCurrentFormat(sameRenderSetup(DEFAULT_RENDER_SETUP, setup) ? rest : { ...rest, render: { ...setup } });
}
