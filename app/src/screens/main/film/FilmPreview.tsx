// The preview of a film: the 3D view itself, with the parts turned or the animation played. Nothing is calculated and nothing is stored; when it ends the parts
// and the camera are where they were.
import { useEffect, useLayoutEffect, useRef } from "react";
import { AnimationPlayer, animationTargetOf } from "../../../animation/index.ts";
import { turnAt, turnPreview } from "../../../film/motion.ts";
import type { FilmView } from "../../../film/types.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { BoundsOf } from "../../../render/scene.ts";
import type { DocumentView } from "../../../viewport/document-view.ts";
import type { ViewGroup } from "../../../viewport/view-group.ts";
import { TEXT_BOTTOM, TEXT_CARD_CLASS, TEXT_ROOM_CLASS } from "../animation/text-look.ts";
import type { ExplodeView } from "../explode-view.ts";
import { useModelView } from "../hooks.ts";
import { useDesk } from "../render/hooks.ts";
import type { RenderDesk } from "../render/render-desk.ts";
import { useFilmChoice } from "./film-hooks.ts";

export interface FilmPreviewProps {
  model: HalfCubeModelImpl;
  desk: RenderDesk;
  scene: ViewGroup | null;
  viewport: DocumentView | null;
  explosion: Pick<ExplodeView, "placements">;
  motion: () => FilmView["motion"];
}

export function FilmPreview(props: FilmPreviewProps) {
  const { preview, make } = useDesk(props.desk);
  if (!preview || make === "picture") return null;
  return <Playing {...props} />;
}

function Playing({ model, desk, scene, viewport, explosion, motion }: FilmPreviewProps) {
  const { make } = useDesk(desk);
  const { settings, animation } = useFilmChoice(model, make);
  const { bodies } = useModelView(model);
  const words = useRef<HTMLParagraphElement>(null);
  const latest = useRef({ settings, bodies, motion });
  useEffect(() => {
    latest.current = { settings, bodies, motion };
  });

  // Turning the view, or Esc, ends it.
  useEffect(() => {
    const stop = (): void => desk.setPreview(false);
    const onPress = (event: Event): void => {
      if (event.target instanceof HTMLCanvasElement) stop();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      // A window on top closes with this key first.
      if (document.getElementById("root")?.hasAttribute("inert")) return;
      event.preventDefault();
      event.stopPropagation();
      stop();
    };
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("wheel", onPress, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("wheel", onPress, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [desk]);

  const kind = settings.kind;
  useLayoutEffect(() => {
    if (kind !== "turntable" || !scene) return;
    const boxes = new Map(latest.current.bodies.map((b) => [b.id, b.bbox]));
    const places = (model.commands.workspace.renderPlaces?.() ?? []).filter((p) => boxes.has(p.body));
    if (places.length === 0) return desk.setPreview(false);
    const bounds = new BoundsOf();
    for (const place of places) bounds.add(boxes.get(place.body)!, place.at);
    const { center } = bounds.get();
    const began = performance.now();
    let frame = 0;
    const turn = (): void => {
      const { seconds, direction } = latest.current.settings;
      const part = (performance.now() - began) / 1000 / seconds;
      scene.setLivePlacements(turnPreview(places, center, part, direction), turnAt(center, part, direction));
      frame = requestAnimationFrame(turn);
    };
    turn();
    return () => {
      cancelAnimationFrame(frame);
      scene.setLivePlacements(explosion.placements());
    };
  }, [kind, scene, model, desk, explosion]);

  const animationId = animation?.id ?? null;
  useLayoutEffect(() => {
    const source = latest.current.motion();
    if (kind !== "animation" || !viewport || !source || animationId === null) return;
    const player = new AnimationPlayer();
    const pose = viewport.inDocument.getCameraPose();
    let started = false;
    const offTime = player.onTime((picture) => {
      const el = words.current;
      if (!el) return;
      el.parentElement!.hidden = !picture?.text;
      el.textContent = picture?.text?.text ?? "";
      el.parentElement!.style.opacity = String(picture?.text?.opacity ?? 0);
    });
    const off = player.subscribe(() => {
      const { playing, waiting } = player.get();
      if (playing) started = true;
      else if (started && !waiting) desk.setPreview(false);
    });
    player.update({ ...source, animation: animationId, target: animationTargetOf(viewport) });
    player.play();
    return () => {
      off();
      offTime();
      player.dispose();
      viewport.inDocument.setCameraPose(pose, false);
      scene?.setLivePlacements(explosion.placements());
    };
  }, [kind, animationId, viewport, scene, desk, explosion]);

  return (
    <div data-testid="film-previewing" className={`pointer-events-none absolute inset-x-0 z-[5] ${TEXT_ROOM_CLASS}`} style={{ bottom: TEXT_BOTTOM }} hidden={kind !== "animation"}>
      <div hidden>
        <p ref={words} className={TEXT_CARD_CLASS} />
      </div>
    </div>
  );
}
