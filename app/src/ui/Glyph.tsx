// Draws a glyph of glyph-data.ts as inline SVG. Styles are set through React's style prop (the CSSOM), which the
// Content-Security-Policy allows; no markup string is ever injected.
import { createElement, type ReactNode, type SVGProps } from "react";
import { glyphData, type GlyphName, type GlyphNode } from "./glyph-data.ts";

export type { GlyphName } from "./glyph-data.ts";

/** The stroke width of the Tabler base weight; a place can swap it for its own through the strokeWidth prop of Glyph. */
const BASE_STROKE = "2";

function build(node: GlyphNode, key: number, strokeWidth?: number | string): ReactNode {
  const children = node.c?.map((child, i) => build(child, i, strokeWidth));
  const attrs = strokeWidth !== undefined && node.a?.strokeWidth === BASE_STROKE ? { ...node.a, strokeWidth: String(strokeWidth) } : node.a;
  return createElement(node.t, { key, ...attrs, ...(node.s ? { style: node.s } : {}) }, ...(children ?? []));
}

export type GlyphProps = Omit<SVGProps<SVGSVGElement>, "children"> & { name: GlyphName; size?: number | string };

/**
 * A glyph in the 24 px grid, sized with `size` (default 1em) and coloured by currentColor. `strokeWidth` replaces the base weight (2) of
 * the line parts of a glyph; parts drawn with their own weight (thin details, the symbol families) keep it.
 */
export function Glyph({ name, size = "1em", className, strokeWidth, ...rest }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      className={className ? `inline-block flex-none ${className}` : "inline-block flex-none"}
      {...rest}
    >
      {glyphData[name].map((node, i) => build(node, i, strokeWidth))}
    </svg>
  );
}
