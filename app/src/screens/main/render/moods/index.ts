// The small pictures on the tiles of the light, made by scripts/render/mood-tiles.ts.
import type { RenderMood } from "../../../../document/render-setup.ts";
import dark from "./dark.png";
import evening from "./evening.png";
import studio from "./studio.png";
import window from "./window.png";

export const MOOD_IMAGES: Readonly<Record<RenderMood, string>> = { studio, window, evening, dark };
