// The text of the animation, over the 3D view while its movement runs: low in the middle, coming and going softly. Written straight into the page, so a playing
// animation does not draw the window.
import { useEffect, useRef } from "react";
import { cx } from "../../../ui/cx.ts";
import type { AnimationController } from "./controller.ts";
import { TEXT_BOTTOM, TEXT_CARD_CLASS, TEXT_ROOM_CLASS } from "./text-look.ts";

export function AnimationText({ controller }: { controller: AnimationController }) {
  const box = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const show = (text: NonNullable<ReturnType<AnimationController["picture"]>>["text"]) => {
      if (!box.current || !words.current) return;
      box.current.hidden = text === null;
      if (words.current.textContent !== (text?.text ?? "")) words.current.textContent = text?.text ?? "";
      box.current.style.opacity = String(text?.opacity ?? 0);
    };
    show(controller.picture()?.text ?? null);
    const offTime = controller.player.onTime((picture) => show(picture?.text ?? null));
    return offTime;
  }, [controller]);

  return (
    <div ref={box} hidden data-testid="animation-text" className={cx("pointer-events-none absolute inset-x-0 z-[5]", TEXT_ROOM_CLASS)} style={{ bottom: TEXT_BOTTOM }}>
      <p ref={words} className={TEXT_CARD_CLASS} />
    </div>
  );
}
