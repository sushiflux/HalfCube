// What the two menus of the navigation bar offer, as plain data: the orbit kinds of the split button and the two radio groups
// of the display menu (display style, projection). The texts are message keys (the bar translates them), the icons glyph names.
// Pure functions only, tested in Node; the bar itself (NavBar.tsx) draws and handles the keyboard.
import type { MessageKey } from "../../i18n/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";
import { displayStyles, type DisplayStyle, type OrbitMode, type Projection } from "../../viewport/types.ts";

export interface MenuEntry<T extends string> {
  value: T;
  glyph: GlyphName;
  label: MessageKey;
  /** A second, smaller line under the name (the orbit kinds explain themselves). */
  hint?: MessageKey;
}

/** The orbit kinds in menu order: free first, then the fixed up axis (the viewport's "turntable"). */
export const orbitEntries: readonly MenuEntry<OrbitMode>[] = [
  { value: "free", glyph: "orbit", label: "main.nav.orbitFree", hint: "main.nav.orbitFreeHint" },
  { value: "turntable", glyph: "orbitFixed", label: "main.nav.orbitFixed", hint: "main.nav.orbitFixedHint" },
];

const styleLabels: Record<DisplayStyle, MessageKey> = {
  shaded: "main.nav.shaded",
  shadedHidden: "main.nav.shadedHidden",
  shadedEdges: "main.nav.shadedEdges",
  wireframe: "main.nav.wireframe",
  wireframeHidden: "main.nav.wireframeHidden",
  wireframeVisible: "main.nav.wireframeVisible",
};

/** The six display styles in the order the viewport lists them (and the menu shows them); the glyph carries the style's own name. */
export const displayEntries: readonly MenuEntry<DisplayStyle>[] = displayStyles.map((value) => ({ value, glyph: value, label: styleLabels[value] }));

export const projectionEntries: readonly MenuEntry<Projection>[] = [
  { value: "perspective", glyph: "projPerspective", label: "main.nav.projPerspective" },
  { value: "orthographic", glyph: "projOrthographic", label: "main.nav.projOrthographic" },
];

export function entryOf<T extends string>(entries: readonly MenuEntry<T>[], value: T): MenuEntry<T> {
  const found = entries.find((e) => e.value === value);
  if (!found) throw new Error(`The menu has no entry "${value}".`);
  return found;
}

export { nextMenuIndex, openMenuKeys } from "../../ui/menu-keys.ts";
