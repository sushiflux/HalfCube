// What the render workspace draws over the 3D view: the badge and the frame of the picture while the model is there, or the picture itself with the bar under it. A
// picture takes the place of the model at once and is always whole; turning or zooming, a new light or another lens brings the model back.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useI18n } from "../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { renderFailureText } from "../../../render/failure.ts";
import type { RenderSizeName } from "../../../render/output.ts";
import type { ProjectPicture } from "../../../render/pictures.ts";
import type { LivePicture } from "../../../render/session.ts";
import { viewFovOf, viewLight } from "../../../render/view-light.ts";
import { Button } from "../../../ui/Button.tsx";
import { ErrorNotice } from "../../../ui/ErrorNotice.tsx";
import { Glyph } from "../../../ui/Glyph.tsx";
import type { ViewGroup } from "../../../viewport/view-group.ts";
import { useDesk, usePictures, useRenderSession, useRenderSetup } from "./hooks.ts";
import { LiveCanvas } from "./PictureCanvas.tsx";
import { FailedBar, FinishedBar, ProgressBar } from "./PictureBar.tsx";
import { pictureName } from "./picture-words.ts";
import type { RenderDesk } from "./render-desk.ts";
import { boxOfRatio, frameBox, ratioText, type Box } from "./render-model.ts";
import { SQUARES } from "./squares.ts";
import type { PictureActions } from "./use-picture-actions.ts";

/** Below this width the words of the bar and the badge get shorter. */
const NARROW_PX = 640;
/** A drag this long over a picture means the model. */
const DRAG_PX = 4;

export interface RenderStageProps {
  model: HalfCubeModelImpl;
  desk: RenderDesk;
  scene: ViewGroup | null;
  actions: PictureActions;
  onCancel: () => void;
  /** Makes the picture again in this size. */
  onSize: (size: RenderSizeName) => void;
}

const at = ({ left, top, width, height }: Box) => ({ left, top, width, height });

function useBoxSize() {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = (): void => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { box, size };
}

/** The frame of the picture and the veil around it. It belongs to the view itself, so the axis navigator stays clear on top of it. */
export function RenderFrame({ model, desk }: Pick<RenderStageProps, "model" | "desk">) {
  const { box, size } = useBoxSize();
  const setup = useRenderSetup(model, desk);
  return (
    <div ref={box} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {size ? (
        <div
          data-testid="render-frame"
          className="absolute border-[1.5px] border-muted shadow-[0_0_0_1px_var(--c-surface),0_0_0_9999px_color-mix(in_srgb,var(--c-viewport)_74%,transparent)]"
          style={at(frameBox(size, setup.aspect))}
        />
      ) : null}
    </div>
  );
}

export function RenderStage({ model, desk, scene, actions, onCancel, onSize }: RenderStageProps) {
  const { t } = useI18n();
  const { box, size: view } = useBoxSize();
  const setup = useRenderSetup(model, desk);
  const { shown, endsAt, stoppedAt } = useDesk(desk);
  const { job, phase, failure } = useRenderSession(model);
  const pictures = usePictures(model);
  const frame = view ? frameBox(view, setup.aspect) : null;
  const share = view && frame ? frame.height / view.height : null;
  const across = view && frame ? frame.width / view.width : null;

  // The frame shows what the picture sees, so the command that makes it asks how much of the view that is.
  const { workspace } = model.commands;
  useEffect(() => {
    workspace.provideRenderShare(share);
    return () => workspace.provideRenderShare(null);
  }, [workspace, share]);

  const look = useMemo(() => (share === null || across === null ? null : { ...viewLight(setup), frame: { width: across, height: share }, fovY: viewFovOf(setup, share) }), [setup, share, across]);
  useEffect(() => {
    if (scene && look) scene.setPictureLook(look);
  }, [scene, look]);

  const narrow = view !== null && view.width < NARROW_PX;
  const picture = shown?.kind === "picture" ? pictures.find((p) => p.checksum === shown.checksum) : undefined;
  const live = shown?.kind === "job" ? job : null;
  const failed = shown?.kind === "failure" ? failure : null;

  return (
    <div ref={box} className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="render-stage" data-shown={picture ? "picture" : live ? "job" : failed ? "failure" : "model"}>
      {view && frame && !picture && !failed && !live?.picture ? (
        <>
          <div data-overlay="" data-testid="render-badge" className="pointer-events-auto absolute top-2 left-3 z-[2] flex min-h-6 max-w-[calc(100%-292px)] flex-wrap items-center gap-x-2.5 gap-y-1 overflow-hidden rounded-ctl border border-muted bg-surface py-[3px] pr-2.5 pl-3 text-[12.5px] text-fg">
            <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />
            {narrow ? null : <span className="font-medium text-muted">{t("main.workspace.render")}</span>}
            <b className="text-[13px] leading-[1.2] font-semibold" data-testid="render-badge-format">
              {t("main.render.badgeFrame", { format: ratioText(setup.aspect) })}
            </b>
            {view.width < 760 ? null : (
              <span className="inline-flex items-center gap-1.5 leading-[1.2] font-medium text-muted">
                <span aria-hidden="true" className="flex text-[14px]">
                  <Glyph name="info" />
                </span>
                {t("main.render.badgeNote")}
              </span>
            )}
          </div>
        </>
      ) : null}
      {view && picture ? (
        <Sheet desk={desk} box={boxOfRatio(view, picture.width / picture.height)} transparent={picture.transparent} name={t("main.render.pictureAlt", { name: pictureName(t, picture) })}>
          <FullPicture picture={picture} />
        </Sheet>
      ) : null}
      {view && live?.picture ? (
        <Sheet desk={desk} box={boxOfRatio(view, live.size.width / live.size.height)} transparent={live.setup.transparent} name={t("main.render.running")}>
          <LiveFrame picture={live.picture} />
        </Sheet>
      ) : null}
      {view && failed ? (
        <Sheet desk={desk} box={frameBox(view, setup.aspect)} name={t("main.render.failed")}>
          <Failure failure={failed} onSize={onSize} />
        </Sheet>
      ) : null}
      {picture ? <FinishedBar key={picture.checksum} picture={picture} stoppedAt={stoppedAt.get(picture.checksum)} narrow={narrow} actions={actions} /> : null}
      {live ? <ProgressBar job={live} phase={phase} endsAt={endsAt} narrow={narrow} onCancel={onCancel} /> : null}
      {failed ? <FailedBar onDismiss={() => model.render.dismissFailure()} /> : null}
    </div>
  );
}

const LiveFrame = ({ picture }: { picture: LivePicture }) => <LiveCanvas picture={picture} className="block size-full" />;

/** A finished picture in full; its bytes are given to the browser as long as it is on the screen. */
function FullPicture({ picture }: { picture: ProjectPicture }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = ref.current;
    if (!img) return;
    const made = URL.createObjectURL(new Blob([picture.bytes], { type: "image/png" }));
    img.src = made;
    return () => URL.revokeObjectURL(made);
  }, [picture]);
  return <img ref={ref} alt="" draggable={false} data-testid="render-picture" className="block size-full" />;
}

function Failure({ failure, onSize }: { failure: NonNullable<ReturnType<HalfCubeModelImpl["render"]["getState"]>["failure"]>; onSize: (size: RenderSizeName) => void }) {
  const { t, language } = useI18n();
  const { code, headline, details } = renderFailureText(t, language, failure);
  const { smaller } = failure;
  const [first, ...rest] = details;
  return (
    <div className="grid size-full place-items-center overflow-auto bg-surface-2 p-3">
      <div className="pointer-events-auto w-[min(520px,100%)]" data-overlay="">
        <ErrorNotice
          headline={headline}
          code={code}
          details={first ? [first, ...rest] : rest}
          reportable={failure.reason === "internal" || failure.reason === "crashed" ? "small" : false}
          data-testid="render-failure"
          {...(smaller
            ? {
                actions: (
                  <Button variant="primary" data-testid="render-smaller" onClick={() => onSize(smaller)}>
                    {t("main.render.smaller", { size: t(`main.render.size.${smaller}`) })}
                  </Button>
                ),
              }
            : {})}
        />
      </div>
    </div>
  );
}

/** Hands what the user began over the picture on to the 3D view, which is there again: a drag goes on turning the model without a second press. */
function toModel(desk: RenderDesk, x: number, y: number, make: () => Event): void {
  flushSync(() => desk.show(null));
  document.elementFromPoint(x, y)?.dispatchEvent(make());
}

function Sheet({ desk, box, transparent, name, children }: { desk: RenderDesk; box: Box; transparent?: boolean; name: string; children: React.ReactNode }) {
  const press = useRef<{ id: number; x: number; y: number; init: PointerEventInit } | null>(null);
  const cover = useRef<HTMLDivElement>(null);
  // React listens to the wheel without the right to stop it; the page must not scroll or zoom here.
  useEffect(() => {
    const el = cover.current;
    if (!el) return;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      const { deltaX, deltaY, deltaMode, clientX, clientY, ctrlKey, shiftKey, altKey } = event;
      toModel(desk, clientX, clientY, () => new WheelEvent("wheel", { deltaX, deltaY, deltaMode, clientX, clientY, ctrlKey, shiftKey, altKey, bubbles: true, cancelable: true }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [desk]);
  return (
    <div
      ref={cover}
      className="pointer-events-auto absolute inset-0 z-[3] bg-[var(--c-viewport)]"
      data-testid="render-cover"
      onContextMenu={(event) => event.preventDefault()}
      onDoubleClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => {
        if ((event.target as Element).closest("[data-overlay]")) return;
        const { pointerId, pointerType, isPrimary, button, buttons, clientX, clientY, ctrlKey, shiftKey, altKey } = event;
        press.current = { id: pointerId, x: clientX, y: clientY, init: { pointerId, pointerType, isPrimary, button, buttons, clientX, clientY, ctrlKey, shiftKey, altKey, bubbles: true, cancelable: true } };
      }}
      onPointerMove={(event) => {
        const p = press.current;
        if (!p || p.id !== event.pointerId || Math.hypot(event.clientX - p.x, event.clientY - p.y) < DRAG_PX) return;
        press.current = null;
        toModel(desk, p.x, p.y, () => new PointerEvent("pointerdown", p.init));
      }}
      onPointerUp={() => {
        press.current = null;
      }}
      onPointerCancel={() => {
        press.current = null;
      }}
    >
      <div role="group" aria-label={name} data-testid="render-sheet" className="absolute shadow-[0_1px_3px_rgb(0_0_0/0.16),0_6px_24px_rgb(0_0_0/0.1)]" style={{ ...at(box), ...(transparent ? SQUARES : {}) }}>
        {children}
      </div>
    </div>
  );
}
