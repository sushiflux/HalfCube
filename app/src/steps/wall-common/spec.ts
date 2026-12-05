// What the two wall step kinds, rib and web, have in common and where they differ, as data. The fields of the two kinds are the
// same (protocol/parts/solid/rib.json); they differ in how the engine turns the curves into walls (a rib makes one wall of the whole chain, a web one
// wall per curve), so the dialog, the command and the scripted commands are shared and driven by this table.
import type { RibFeature, WebFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

export type WallFeature = RibFeature | WebFeature;
export type WallType = WallFeature["type"];

export type WallSide = WallFeature["side"];
export type WallDirection = WallFeature["direction"];

export const WALL_SIDES: readonly WallSide[] = ["symmetric", "one", "other"];
export const WALL_DIRECTIONS: readonly WallDirection[] = ["inPlane", "normal"];

export interface WallSpec {
  type: WallType;
  /** The icon of the step in the tree, the timeline and the toolbar. */
  glyph: GlyphName;
  /** The toolbar rank in the group "Erstellen" (after the coil at 70). */
  rank: number;
}

export const WALLS: Readonly<Record<WallType, WallSpec>> = {
  rib: { type: "rib", glyph: "fnRib", rank: 80 },
  web: { type: "web", glyph: "fnWeb", rank: 81 },
};

export const isWallFeature = (feature: { type: string }): feature is WallFeature => Object.hasOwn(WALLS, feature.type);
