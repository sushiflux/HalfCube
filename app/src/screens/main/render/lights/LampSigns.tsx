// The lamps on the model, while the tab of the light is open: a small sign for each at every place it is at, and for the chosen one a line to the point it shines at,
// with a ring to pull. A new lamp follows the pointer until a click puts it down. All of this lies over the view as part of the page, so it can never get into a
// picture or a film. Every pull shows at once, is one undo step, and Esc takes it back.
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointer } from "react";
import type { Placement } from "../../../../assembly/placement.ts";
import type { PlacedBody } from "../../../../assembly/placed-bodies.ts";
import { freeLightName, lampById, lampsOf, placeOfLamp, targetOfLamp } from "../../../../document/lights.ts";
import { lockedPart } from "../../../../document/link-lock.ts";
import { useI18n } from "../../../../i18n/runtime.ts";
import { defaultLampSizes, intoBody, lampSigns, type AimInput, type LampSign, type LightChange, type LightPoint, type SeatInput } from "../../../../lights/index.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import { referenceName } from "../../../../model/reference-names.ts";
import { BoundsOf } from "../../../../render/scene.ts";
import { Checkbox } from "../../../../ui/Checkbox.tsx";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { Tip } from "../../../../ui/Tip.tsx";
import { eyeDirection } from "../../../../viewport/camera.ts";
import type { Vec3 } from "../../../../viewport/math.ts";
import { documentIdOf, sceneIdOf, type SceneId } from "../../../../viewport/scene-id.ts";
import type { PickResult } from "../../../../viewport/types.ts";
import type { ViewGroup } from "../../../../viewport/view-group.ts";
import type { RenderDesk } from "../render-desk.ts";
import { hasTarget, KIND_GLYPH, partWay } from "./light-model.ts";
import { bodyLines, coneLines, facingFrame, ringPoint, signPoint, type Line } from "./sign-geometry.ts";
import { useLights } from "./use-lights.ts";

export interface LampSignsProps {
  model: HalfCubeModelImpl;
  desk: RenderDesk;
  scene: ViewGroup;
}

interface Drag {
  what: "ring" | "sign";
  sign: LampSign;
  from: { x: number; y: number };
  /** The pointer has left the spot it was pressed at: it is a pull and no click. */
  moved: boolean;
}
const CLICK_PX = 4;
/** The line to the target ends at the ring, so what is in the ring stays in sight. */
const RING_PX = 9;
const f1 = (n: number): string => n.toFixed(1);
const xyz = ([x, y, z]: Vec3): LightPoint => ({ x, y, z });
const NO_PLACES: readonly PlacedBody[] = [];

export function LampSigns({ model, desk, scene }: LampSignsProps) {
  const { t } = useI18n();
  const { shown, doc, bodies, list, state, actions } = useLights(model, desk);
  const { workspace } = model.commands;
  const host = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<DOMRect | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** Counts what moves the bodies: the exploded view, an isolation, other bodies. */
  const [moves, setMoves] = useState(0);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const again = (): void => setLayer(el.getBoundingClientRect());
    const offs = [scene.on("view", again), scene.onMoved(() => setMoves((n) => n + 1))], resize = new ResizeObserver(again);
    resize.observe(el);
    return () => {
      offs.forEach((off) => off());
      resize.disconnect();
    };
  }, [scene]);

  const [places, setPlaces] = useState<readonly PlacedBody[]>(NO_PLACES);
  // The view gets its bodies after the document changed: they are asked for when that is done.
  useEffect(() => {
    const id = requestAnimationFrame(() => setPlaces(workspace.renderPlaces?.() ?? NO_PLACES));
    return () => cancelAnimationFrame(id);
  }, [workspace, moves, bodies, doc]);
  const radius = useMemo(() => {
    const all = new BoundsOf();
    for (const { body, at } of places) {
      const view = bodies.get(body);
      if (view) all.add(view.bbox, at);
    }
    return places.length === 0 ? 0 : all.get().radius;
  }, [places, bodies]);
  const signs = useMemo(() => (radius > 0 ? lampSigns({ doc: shown, bodies, places, radius }) : []), [shown, bodies, places, radius]);
  const several = useMemo(() => new Set(places.map((p) => p.body)).size < places.length, [places]);

  // ---- what the pointer is on, as the commands take it
  const placeAt = useCallback((body: string, path: string): Placement | undefined => places.find((p) => p.body === body && p.path === path)?.at, [places]);
  const seatOf = useCallback(
    (kind: LampSign["kind"], hit: { bodyId: SceneId; faceId?: number; edgeId?: number; point: Vec3 } | null): SeatInput | null => {
      if (!hit) return null;
      const { id, path } = documentIdOf(hit.bodyId), body = bodies.get(id);
      if (!body) return null;
      if (kind === "strip") {
        const edge = hit.edgeId === undefined ? undefined : body.edges[hit.edgeId];
        return edge ? { body: id, at: path, edge: referenceName(edge) } : null;
      }
      const face = hit.faceId === undefined ? undefined : body.faces[hit.faceId];
      return face ? { body: id, at: path, face: referenceName(face), point: xyz(intoBody(placeAt(id, path), hit.point)) } : null;
    },
    [bodies, placeAt],
  );
  const seatUnder = useCallback(
    (kind: LampSign["kind"], x: number, y: number): SeatInput | null => {
      if (kind !== "strip") return seatOf(kind, scene.surfaceAt(x, y));
      const hit = scene.pick(x, y);
      return hit?.ref.kind === "edge" ? seatOf(kind, { bodyId: hit.ref.bodyId, edgeId: hit.ref.edgeId, point: hit.point }) : null;
    },
    [scene, seatOf],
  );

  // ---- putting a lamp down
  const { placing } = state;
  /** The lamp as it would be put down there. */
  const put = useCallback(
    (seat: SeatInput): LightChange | null => {
      if (!placing) return null;
      if (placing.lamp !== null) {
        // Undo can have taken that place away meanwhile.
        const { lamp, place } = placing, there = place !== null && places.some((p) => p.path === place || place === "" || p.path.startsWith(`${place}/`));
        return { command: "lamp.setSeat", params: { lamp, seat, ...(there ? { place } : {}) } };
      }
      const { size, width, height } = defaultLampSizes(radius), name = freeLightName(lampsOf(model.document.getSnapshot()), t(`main.lights.kind.${placing.kind}`));
      return { command: "lamp.create", params: { kind: placing.kind, name, seat, onlyHere: placing.onlyHere, ...(placing.kind === "bulb" ? { size } : placing.kind === "panel" ? { width, height } : {}) } };
    },
    [placing, places, radius, model, t],
  );
  const latest = useRef({ put, seatUnder, seatOf });
  useEffect(() => {
    latest.current = { put, seatUnder, seatOf };
  });
  const kind = placing?.kind ?? null;
  useEffect(() => {
    if (kind === null) return;
    const { lights } = desk;
    scene.setPickKinds([kind === "strip" ? "edge" : "face"]);
    let frame = 0, busy = false;
    const onMove = (event: PointerEvent): void => {
      cancelAnimationFrame(frame);
      // With a button held the view is being turned.
      const inView = event.buttons === 0 && event.target instanceof HTMLCanvasElement;
      frame = requestAnimationFrame(() => {
        if (busy) return;
        const seat = inView ? latest.current.seatUnder(kind, event.clientX, event.clientY) : null, change = seat && latest.current.put(seat);
        if (change) actions.preview(change);
        else actions.cancel();
      });
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // A window on top closes with this key first.
      if (document.getElementById("root")?.hasAttribute("inert")) return;
      event.preventDefault();
      event.stopPropagation();
      lights.endPlacing();
    };
    const onPick = (pick: PickResult<SceneId> | null): void => {
      if (!pick || busy) return;
      const { ref, point } = pick;
      const seat = latest.current.seatOf(kind, ref.kind === "edge" ? { bodyId: ref.bodyId, edgeId: ref.edgeId, point } : ref.kind === "face" ? { bodyId: ref.bodyId, faceId: ref.faceId, point } : null);
      const change = seat && latest.current.put(seat);
      if (!seat || !change) return;
      busy = true;
      cancelAnimationFrame(frame);
      void actions.commit(change).then((done) => {
        const id = change.command === "lamp.setSeat" ? change.params.lamp : done?.id;
        if (id === undefined || done === null) return lights.endPlacing();
        lights.placed(id, partWay(model.document.getSnapshot(), id, seat.at ?? ""), change.command === "lamp.create" && hasTarget(kind));
      });
    };
    const offs = [scene.on("pick", onPick), scene.on("contextMenu", () => lights.endPlacing())];
    window.addEventListener("pointermove", onMove);
    window.addEventListener("keydown", onKey, true);
    return () => {
      cancelAnimationFrame(frame);
      offs.forEach((off) => off());
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("keydown", onKey, true);
      scene.setPickKinds(null);
      scene.setHover(null);
      if (!busy) actions.cancel();
    };
  }, [kind, placing?.lamp, desk, scene, actions, model]);
  // Undo can take away the lamp that is being moved.
  const movedLost = placing !== null && placing.lamp !== null && !lampById(doc, placing.lamp);
  useEffect(() => {
    if (movedLost) desk.lights.endPlacing();
  }, [movedLost, desk]);
  // The tab or the workspace is left, or a picture comes over the model: nothing is put down any more.
  useEffect(() => () => desk.lights.endPlacing(), [desk]);

  // ---- the light under the pointer in the list is shown on the model
  const pointed = placing ? null : list.lights.find((l) => l.key === state.pointed)?.member;
  const pointedBody = pointed?.kind === "body" || pointed?.kind === "face" ? pointed : null;
  useEffect(() => {
    if (!pointedBody) return;
    const { body } = pointedBody, at = places.find((p) => p.body === body);
    if (!at) return;
    const id = sceneIdOf(body, at.path), faceId = pointedBody.kind === "face" ? (bodies.get(body)?.faces.findIndex((f) => referenceName(f) === pointedBody.face) ?? -1) : -1;
    scene.setHover(faceId < 0 ? { kind: "body", bodyId: id } : { kind: "face", bodyId: id, faceId });
    return () => scene.setHover(null);
  }, [scene, places, bodies, pointedBody]);

  // A click into the empty view lets go of the chosen lamp.
  useEffect(() => scene.on("pick", (pick) => {
    if (pick === null && desk.lights.getState().placing === null) desk.lights.clear();
  }), [scene, desk]);

  // ---- pulling the ring or the lamp
  const alone = state.chosen.size === 1 ? [...state.chosen][0]! : null;
  const own = signs.filter((s) => `lamp:${s.lamp}` === alone), active = placing ? undefined : (own.find((s) => s.place === state.place) ?? own[0]);
  const draft = placing?.lamp === null ? signs.find((s) => !lampById(doc, s.lamp)) : placing ? signs.find((s) => s.lamp === placing.lamp) : undefined;

  const pull = useRef<{ drag: Drag; frame: number } | null>(null);
  const letGo = useCallback(
    (keep: boolean): void => {
      const now = pull.current;
      if (!now) return;
      pull.current = null;
      cancelAnimationFrame(now.frame);
      if (now.drag.what === "sign" && now.drag.sign.kind === "strip") scene.setPickKinds(null);
      setDrag(null);
      const { current } = model.lightEditor.getState();
      if (!keep || !now.drag.moved || !current) return actions.cancel();
      if (now.drag.what === "ring") desk.lights.aimed();
      void actions.commit(current);
    },
    [actions, model, desk, scene],
  );
  const follow = useRef<(event: PointerEvent) => void>(() => undefined);
  const pulling = drag !== null, vanished = pulling && !lampById(doc, drag.sign.lamp);
  useEffect(() => {
    if (vanished) letGo(false);
  }, [vanished, letGo]);
  useEffect(() => {
    if (!pulling) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      letGo(false);
    };
    // Asked at the window: a sign that is pulled out of its part is drawn anew at another place, and the pointer is no longer held by it.
    const onMove = (event: PointerEvent): void => follow.current(event), onUp = (): void => letGo(true), onLost = (): void => letGo(false);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onLost, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onLost, true);
    };
  }, [pulling, letGo]);
  // A handle that goes away while it is held leaves no half change behind.
  useEffect(() => () => letGo(false), [letGo]);

  const aimAt = (sign: LampSign, x: number, y: number): AimInput | null => {
    const hit = scene.surfaceAt(x, y);
    if (hit) {
      const { id, path } = documentIdOf(hit.bodyId);
      return { body: id, at: path, point: xyz(intoBody(placeAt(id, path), hit.point)) };
    }
    // Beside the model it is a point in the air, as far away as the ring was.
    const lamp = lampById(shown, sign.lamp), ring = ringPoint(sign, radius);
    if (!lamp || !ring) return null;
    const seat = placeOfLamp(lamp), way = [sign.place, ...seat.path].filter((p) => p !== "").join("/");
    const pose = scene.getCameraPose(), view = scene.getView(), free = scene.pointOnPlane(x, y, facingFrame(ring, eyeDirection(view.azimuth, view.elevation), pose.up));
    return free ? { point: xyz(intoBody(placeAt(seat.body, way), free.point)) } : null;
  };
  const begin = (what: Drag["what"], sign: LampSign) => (event: ReactPointer<HTMLElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (what === "sign") desk.lights.choose(`lamp:${sign.lamp}`, { add: event.ctrlKey || event.metaKey, place: sign.place });
    if (event.ctrlKey || event.metaKey || lockedPart(doc, sign.lamp) !== null) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (what === "sign" && sign.kind === "strip") scene.setPickKinds(["edge"]);
    const next: Drag = { what, sign, from: { x: event.clientX, y: event.clientY }, moved: false };
    pull.current = { drag: next, frame: 0 };
    setDrag(next);
  };
  const move = (event: PointerEvent): void => {
    const now = pull.current;
    if (!now) return;
    const { clientX: x, clientY: y } = event, { what, sign, from, moved } = now.drag;
    if (!moved && Math.hypot(x - from.x, y - from.y) < CLICK_PX) return;
    if (!moved) setDrag((now.drag = { ...now.drag, moved: true }));
    cancelAnimationFrame(now.frame);
    now.frame = requestAnimationFrame(() => {
      if (what === "ring") {
        const target = aimAt(sign, x, y);
        if (target) actions.preview({ command: "lamp.setTarget", params: { lamp: sign.lamp, place: sign.place, target } });
      } else {
        const seat = seatUnder(sign.kind, x, y);
        if (seat) actions.preview({ command: "lamp.setSeat", params: { lamp: sign.lamp, place: sign.place, seat } });
      }
    });
  };
  useEffect(() => {
    follow.current = move;
  });

  // ---- drawing
  const project = (p: Vec3): { x: number; y: number } | null => {
    const c = layer && scene.worldToClient(p);
    return c ? { x: c.x - layer.left, y: c.y - layer.top } : null;
  };
  const path = (lines: readonly Line[]): string =>
    lines
      .map(([a, b]) => {
        const p = project(a), q = project(b);
        return p && q ? `M${f1(p.x)} ${f1(p.y)}L${f1(q.x)} ${f1(q.y)}` : "";
      })
      .join("");
  const marked = active ?? draft;
  const ring = active && ringPoint(active, radius), ringAt = ring ? project(ring) : null, lampAt = active ? project(signPoint(active)) : null;
  const way = ringAt && lampAt ? Math.hypot(ringAt.x - lampAt.x, ringAt.y - lampAt.y) : 0, end = way > RING_PX ? (way - RING_PX) / way : 0;
  const toRing = ringAt && lampAt && end > 0 ? `M${f1(lampAt.x)} ${f1(lampAt.y)}L${f1(lampAt.x + end * (ringAt.x - lampAt.x))} ${f1(lampAt.y + end * (ringAt.y - lampAt.y))}` : "";
  const view = scene.getView(), toEye = eyeDirection(view.azimuth, view.elevation);
  const names = new Map(list.lights.map((l) => [l.key, l]));
  const locked = active ? lockedPart(doc, active.lamp) !== null : false;
  const aiming = active !== undefined && state.aiming === active.lamp && !drag?.moved;
  const hint = placing ? t(`main.lights.place.${placing.kind}`) : aiming ? t("main.lights.aim") : null;

  return (
    <div ref={host} data-testid="lamp-signs" className="pointer-events-none absolute inset-0 z-[2] overflow-hidden">
      {marked ? (
        <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible" fill="none" strokeLinecap="round" strokeLinejoin="round">
          {(["var(--c-surface)", "var(--c-primary)"] as const).map((stroke, i) => (
            <g key={stroke} stroke={stroke} strokeWidth={i === 0 ? 3.5 : 1.5} strokeOpacity={i === 0 ? 0.8 : 1}>
              <path d={path(bodyLines(marked))} />
              {ring && active ? (
                <>
                  <path d={toRing} data-testid={i === 1 ? "lamp-line" : undefined} />
                  <path d={path(coneLines(active, ring, toEye))} strokeDasharray="4 5" strokeWidth={i === 0 ? 2.25 : 1.25} strokeOpacity={i === 0 ? 0.5 : 1} />
                </>
              ) : null}
            </g>
          ))}
        </svg>
      ) : null}
      {signs.map((sign) => {
        const at = project(signPoint(sign)), light = names.get(`lamp:${sign.lamp}`), chosen = state.chosen.has(`lamp:${sign.lamp}`) || sign === draft;
        if (!at) return null;
        const name = light?.name ?? "", held = drag?.what === "sign" && drag.moved && drag.sign.lamp === sign.lamp;
        return (
          <span
            key={`${sign.lamp}@${sign.place}`}
            data-testid={`lamp-sign-${sign.lamp}`}
            data-place={sign.place}
            data-overlay=""
            aria-hidden="true"
            onPointerDown={placing ? undefined : begin("sign", sign)}
            onPointerEnter={() => light && desk.lights.point(light.key)}
            onPointerLeave={() => desk.lights.point(null)}
            className={cx("absolute grid size-7 -translate-x-1/2 -translate-y-1/2 touch-none place-items-center", placing ? "pointer-events-none" : "pointer-events-auto cursor-grab active:cursor-grabbing", chosen && "z-[1]")}
            style={{ left: at.x, top: at.y }}
          >
            <i className={cx("grid size-[22px] place-items-center rounded-full border bg-surface text-[14px] not-italic shadow-card", chosen ? "border-[1.5px] border-primary text-fg" : state.pointed === light?.key && light ? "border-primary text-fg" : light?.shines === false ? "border-line-strong text-muted" : "border-muted text-fg")}>
              <Glyph name={KIND_GLYPH[sign.kind]} />
            </i>
            {state.pointed !== null && state.pointed === light?.key && !drag ? (
              <b className="absolute bottom-full left-1/2 max-w-[180px] -translate-x-1/2 truncate rounded-ctl border border-line-strong bg-surface px-1.5 py-0.5 text-[12px] font-medium whitespace-nowrap text-fg shadow-card" data-testid="lamp-sign-name">
                {name}
              </b>
            ) : null}
            {held ? <span className="sr-only">{name}</span> : null}
          </span>
        );
      })}
      {ringAt && active ? (
        <span
          data-testid="lamp-ring"
          data-overlay=""
          data-fixed={targetOfLamp(lampById(shown, active.lamp)!)?.body === undefined}
          aria-hidden="true"
          {...(locked ? {} : { onPointerDown: begin("ring", active) })}
          className={cx("absolute z-[2] grid size-9 -translate-x-1/2 -translate-y-1/2 touch-none place-items-center", locked ? "" : "pointer-events-auto cursor-grab active:cursor-grabbing")}
          style={{ left: ringAt.x, top: ringAt.y }}
        >
          {/* A ring and nothing in it, so what it is pulled to stays in sight. */}
          <i className="relative block size-[18px] rounded-full border-[2.5px] border-primary shadow-[0_0_0_1.5px_var(--c-surface),inset_0_0_0_1.5px_var(--c-surface)]" />
        </span>
      ) : null}
      {hint !== null ? (
        <div role="status" data-overlay="" data-testid="lamp-hint" className="pointer-events-auto absolute top-[calc(var(--view-top,0px)+var(--badge-clear,2.5rem))] left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-ctl border border-line-strong bg-surface px-3 py-1.5 text-[12.5px] font-medium whitespace-nowrap shadow-card">
          <span aria-hidden="true" className="flex text-[16px] text-primary">
            <Glyph name={placing ? KIND_GLYPH[placing.kind] : "lampSpot"} />
          </span>
          {hint}
          {placing && placing.lamp === null && several ? (
            <>
              <span aria-hidden="true" className="h-4 w-px bg-line" />
              <Tip label={t("main.lights.onlyHereTip")} side="bottom" fixed>
                <Checkbox tone="text" checked={placing.onlyHere} onChange={(on) => desk.lights.setOnlyHere(on)} label={t("main.lights.onlyHere")} data-testid="lamp-only-here" />
              </Tip>
            </>
          ) : null}
          {placing ? (
            <>
              <span aria-hidden="true" className="h-4 w-px bg-line" />
              <kbd className="mono rounded-sm border border-line-strong px-1.5 text-[11px] text-muted">{t("main.lights.escape")}</kbd>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
