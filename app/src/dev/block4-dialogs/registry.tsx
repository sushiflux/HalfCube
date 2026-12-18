// The dialogs of the gallery by name: each one a set of variants (a state a person can reach), drawn by the real component over a made-up command.
import type { ReactNode } from "react";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Language } from "../../i18n/registry.ts";
import { cardVariants } from "./cards.tsx";
import { coilVariants } from "./coil.tsx";
import { extrudeVariants } from "./extrude.tsx";
import { holeVariants } from "./hole.tsx";
import { patternVariants } from "./pattern.tsx";
import { threadVariants } from "./thread.tsx";
import { boxVariants, cylinderVariants, embossVariants, loftVariants, mirrorVariants, pipeVariants, revolveVariants, ribVariants, sphereVariants, sweepVariants, thickenVariants, torusVariants, webVariants } from "./others.tsx";

export interface GalleryContext {
  doc: HalfCubeDocument;
  language: Language;
}

export type GalleryVariants = Readonly<Record<string, (ctx: GalleryContext) => ReactNode>>;

const dialogs: Readonly<Record<string, GalleryVariants>> = {
  extrude: extrudeVariants,
  coil: coilVariants,
  pattern: patternVariants,
  thread: threadVariants,
  hole: holeVariants,
  emboss: embossVariants,
  loft: loftVariants,
  mirror: mirrorVariants,
  revolve: revolveVariants,
  sweep: sweepVariants,
  thicken: thickenVariants,
  rib: ribVariants,
  web: webVariants,
  box: boxVariants,
  cylinder: cylinderVariants,
  sphere: sphereVariants,
  torus: torusVariants,
  pipe: pipeVariants,
  sketchcards: cardVariants,
};

export const galleryDialogIds: readonly string[] = Object.keys(dialogs);

/** The dialog `id` in the state `variant` (the first variant when none is named); nothing for an unknown name. */
export function galleryDialog(id: string, variant: string, ctx: GalleryContext): ReactNode {
  const variants = dialogs[id];
  if (!variants) return null;
  const make = variants[variant] ?? Object.values(variants)[0];
  return make ? make(ctx) : null;
}

/** The variants of a dialog in the order they are declared (for a script that walks them all). */
export function galleryVariantNames(id: string): readonly string[] {
  return Object.keys(dialogs[id] ?? {});
}

/** A command that accepts every call and does nothing: the dialogs only draw, the gallery keeps no state. */
export function noopCommand<T>(): T {
  return new Proxy({}, { get: () => () => undefined }) as unknown as T;
}
