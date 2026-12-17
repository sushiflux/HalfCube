// The pictures of the balls, made once per set of values and kept: a list shows the same appearance in every redraw and the dialog asks for the same
// ball again and again while the user scrolls, so a picture is drawn the first time it is asked for and then handed out as it is. The cache holds a
// limited number (the least recently used one goes first), so a slider that sweeps through hundreds of values does not fill the memory.
import { renderSphere, type SphereGround, type SphereLook, type SpherePixels } from "./render-sphere.ts";

/** Most pictures kept at once (a 92 px ball at the double density is 270 kB, a 30 px one 29 kB). */
export const SPHERE_CACHE_LIMIT = 160;

const cache = new Map<string, SpherePixels>();
let drawn = 0;

/** The key of a picture: values rounded to what a person can tell apart (a hundredth), the pixel size and the ground. */
export function sphereKey(look: SphereLook, size: number, ground: SphereGround): string {
  return `${look.color.toLowerCase()}|${look.metalness.toFixed(2)}|${look.roughness.toFixed(2)}|${Math.round(size)}|${ground}${look.seeThrough ? `|${look.seeThrough}` : ""}`;
}

/** The picture of a ball, from the cache when it was drawn before. `size` is in device pixels. */
export function sphereImage(look: SphereLook, size: number, ground: SphereGround): SpherePixels {
  // The values are rounded as the key is, so the picture of a key is always the same.
  const rounded: SphereLook = { color: look.color.toLowerCase(), metalness: Math.round(look.metalness * 100) / 100, roughness: Math.round(look.roughness * 100) / 100, ...(look.seeThrough === undefined ? {} : { seeThrough: look.seeThrough }) };
  const key = sphereKey(rounded, size, ground);
  const known = cache.get(key);
  if (known) {
    // Most recently used goes to the end of the map's order.
    cache.delete(key);
    cache.set(key, known);
    return known;
  }
  const image = renderSphere(rounded, size, ground);
  drawn++;
  cache.set(key, image);
  if (cache.size > SPHERE_CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  return image;
}

/** How many pictures were drawn (not served from the cache) and how many are kept: for the tests. */
export const sphereCacheStats = (): { drawn: number; kept: number } => ({ drawn, kept: cache.size });

/** Empties the cache (the tests start from nothing). */
export function clearSphereCache(): void {
  cache.clear();
  drawn = 0;
}
