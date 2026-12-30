// The ball of a tile. A picture is loaded only when its tile comes into sight, so a long list costs nothing until someone scrolls to it; until then its place is kept.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { shippedSurfaceUrl } from "../../../materials/shipped-surfaces.ts";
import { AppearanceSphere } from "../../../ui/appearance-preview/index.ts";
import { ballsOf, type BallPictures } from "./picture-balls.ts";
import type { TileBall } from "./surface-catalogue.ts";

const NEAR = "120px";

/** The area the tile scrolls in: only against it the margin counts. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  let at = el.parentElement;
  while (at && !/auto|scroll/.test(getComputedStyle(at).overflowY)) at = at.parentElement;
  return at;
}

/** True from the moment the element is on the screen or close to it. */
function useSeen(): [(el: HTMLElement | null) => void, boolean] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (!el || seen) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { root: scrollerOf(el), rootMargin: NEAR });
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, seen]);
  return [setEl, seen];
}

function PictureBall({ checksum, size, pictures, fallback }: { checksum: string; size: number; pictures: BallPictures; fallback: React.ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const px = size * 2, balls = ballsOf(pictures);
  const drawn = useSyncExternalStore(balls.subscribe, useCallback(() => balls.get(checksum, px), [balls, checksum, px]), () => null);
  useEffect(() => balls.ask(checksum, px), [balls, checksum, px]);
  useLayoutEffect(() => {
    if (drawn) canvas.current?.getContext("2d")?.putImageData(new ImageData(drawn, px, px), 0, 0);
  }, [drawn, px]);
  return drawn ? <canvas ref={canvas} width={px} height={px} style={{ width: size, height: size }} data-ball="picture" /> : fallback;
}

export function SurfaceBall({ ball, size, pictures }: { ball: TileBall; size: number; pictures: BallPictures }) {
  const [place, seen] = useSeen();
  const url = ball.from === "file" ? shippedSurfaceUrl(ball.file) : undefined;
  return (
    <span ref={place} aria-hidden="true" className="grid flex-none place-items-center" style={{ width: size, height: size }}>
      {!seen ? null : ball.from === "file" ? (
        <img src={url} alt="" draggable={false} width={size} height={size} decoding="async" data-ball="file" className="block" />
      ) : ball.from === "picture" ? (
        <PictureBall checksum={ball.checksum} size={size} pictures={pictures} fallback={<AppearanceSphere look={ball.look} size={size} />} />
      ) : (
        <AppearanceSphere look={ball.look} size={ball.look ? size : size - 8} />
      )}
    </span>
  );
}
