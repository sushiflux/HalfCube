// The ball of an appearance as a picture: small in a row of a list (a dot of 12 px in the tree up to 30 px in a list), large in the preview. It is
// drawn from the cache of pictures (sphere-cache.ts), never from a scene of its own, so a list of many rows costs one drawing per different set of
// values, once. Without a look (nothing chosen, nothing assigned) it shows an empty dashed ring, so the place keeps its size.
import { useLayoutEffect, useRef } from "react";
import { cx } from "../cx.ts";
import type { SphereGround, SphereLook } from "./render-sphere.ts";
import { sphereImage } from "./sphere-cache.ts";

/** The pictures are made at this many device pixels per CSS pixel (a sharp ball on a screen of double density). */
export const SPHERE_DENSITY = 2;

export interface AppearanceSphereProps {
  /** The values to show; null shows the empty ring. */
  look: SphereLook | null;
  /** The size in CSS pixels. */
  size: number;
  /** The ground the ball stands on (what it reflects below); the default is the light one. */
  ground?: SphereGround;
  /** The name for screen readers; absent: the ball is decoration (hidden from them). */
  label?: string;
  className?: string;
  testId?: string;
}

export function AppearanceSphere({ look, size, ground = "light", label, className, testId }: AppearanceSphereProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const px = Math.round(size * SPHERE_DENSITY);
  const color = look?.color;
  const metalness = look?.metalness;
  const roughness = look?.roughness;
  const seeThrough = look?.seeThrough;
  useLayoutEffect(() => {
    const el = canvas.current;
    const context = el?.getContext("2d");
    if (!el || !context) return;
    context.clearRect(0, 0, el.width, el.height);
    if (color === undefined || metalness === undefined || roughness === undefined) return;
    const image = sphereImage({ color, metalness, roughness, ...(seeThrough === undefined ? {} : { seeThrough }) }, px, ground);
    context.putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
  }, [color, metalness, roughness, seeThrough, px, ground]);
  const aria = label === undefined ? { "aria-hidden": true as const } : { role: "img" as const, "aria-label": label };
  if (look === null) {
    return <span {...aria} data-testid={testId} data-empty="" style={{ width: size - 8, height: size - 8 }} className={cx("inline-block flex-none rounded-full border-[1.5px] border-dashed border-muted", className)} />;
  }
  return (
    <canvas
      ref={canvas}
      {...aria}
      data-testid={testId}
      data-color={look.color}
      width={px}
      height={px}
      style={{ width: size, height: size }}
      className={cx("inline-block flex-none", className)}
    />
  );
}
