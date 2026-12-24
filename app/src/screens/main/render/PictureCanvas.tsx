// A picture on the page: the one that is being made as its pixels arrive, and the small ones of the strip, which are decoded once at the size they are shown in (a
// large picture would otherwise stay in memory in full for a tile of a few pixels).
import { useEffect, useRef } from "react";
import type { ProjectPicture } from "../../../render/pictures.ts";
import type { LivePicture } from "../../../render/session.ts";
import { thumbSize } from "./tile-size.ts";

export function LiveCanvas({ picture, className }: { picture: LivePicture; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = picture.width;
    canvas.height = picture.height;
    canvas.getContext("2d")?.putImageData(new ImageData(picture.pixels, picture.width, picture.height), 0, 0);
  }, [picture]);
  return <canvas ref={ref} aria-hidden="true" className={className} />;
}

const thumbs = new WeakMap<ProjectPicture, Promise<ImageBitmap>>();
/** The last picture that is being made small. One after the other: a project full of large pictures would otherwise decode them all at once. */
let last: Promise<unknown> = Promise.resolve();

function thumbOf(picture: ProjectPicture): Promise<ImageBitmap> {
  const known = thumbs.get(picture);
  if (known) return known;
  const made = last.then(() => createImageBitmap(new Blob([picture.bytes], { type: "image/png" }), { ...thumbSize(picture), resizeQuality: "high" }));
  last = made.catch(() => undefined);
  thumbs.set(picture, made);
  made.catch(() => thumbs.delete(picture));
  return made;
}

/** Draws a small picture as soon as it is ready; the one before stays until then. */
function useSmall(make: () => Promise<ImageBitmap>, of: object) {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(make);
  useEffect(() => {
    latest.current = make;
  });
  useEffect(() => {
    let gone = false;
    latest.current().then(
      (bitmap) => {
        const canvas = ref.current;
        if (gone || !canvas) return;
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
      },
      (error: unknown) => console.warn("A picture could not be drawn small:", error),
    );
    return () => {
      gone = true;
    };
  }, [of]);
  return ref;
}

export function Thumb({ picture, className }: { picture: ProjectPicture; className?: string }) {
  return <canvas ref={useSmall(() => thumbOf(picture), picture)} aria-hidden="true" className={className} />;
}

/** The picture that is being made, in the size of a tile. */
export function LiveThumb({ picture, className }: { picture: LivePicture; className?: string }) {
  const make = () => createImageBitmap(new ImageData(picture.pixels, picture.width, picture.height), { ...thumbSize(picture), resizeQuality: "medium" });
  return <canvas ref={useSmall(make, picture)} aria-hidden="true" className={className} />;
}
