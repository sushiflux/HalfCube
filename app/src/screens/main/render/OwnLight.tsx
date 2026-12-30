// A picture of the user as light, under the four moods: a row to choose a file with, then the picture itself with its name. The row has one height in every state.
import { useEffect, useRef, type ReactNode } from "react";
import { useI18n, useT } from "../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { renderFailureText } from "../../../render/failure.ts";
import { ownLightFailureText } from "../../../surroundings/problem-text.ts";
import { cx } from "../../../ui/cx.ts";
import { ErrorNotice } from "../../../ui/ErrorNotice.tsx";
import { Glyph } from "../../../ui/Glyph.tsx";
import { Tip } from "../../../ui/Tip.tsx";
import { useOwnLight } from "./hooks.ts";

const FRAME = "relative flex h-12 items-center overflow-hidden rounded-ctl border";
const RING = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

/** The place of the small picture, 2 to 1 as the pictures are. */
const Place = ({ children }: { children: ReactNode }) => <span className="grid h-9 w-[72px] flex-none place-items-center overflow-hidden rounded-sm bg-surface-2 text-[24px] text-muted">{children}</span>;

export interface OwnLightRowProps {
  model: HalfCubeModelImpl;
  onOwnLight: (what: "load" | "remove") => void;
  /** Says once more why the picture is missing. */
  onExplain: () => void;
}

export function OwnLightRow({ model, onOwnLight, onExplain }: OwnLightRowProps) {
  const t = useT();
  const { available, loading, picture } = useOwnLight(model);
  const busy = loading !== null, reading = loading?.step === "reading" ? loading.name : null;
  const start = (what: "load" | "remove"): void => {
    if (busy || (what === "load" && !available)) return;
    pressed.current = true;
    onOwnLight(what);
  };
  // The control that was pressed goes when the picture comes or goes: the focus stays in the row.
  const row = useRef<HTMLButtonElement>(null), pressed = useRef(false), there = picture !== null;
  useEffect(() => {
    if (pressed.current && document.activeElement === document.body) row.current?.focus();
    pressed.current = false;
  }, [there]);
  const words = (first: string, second: string | null, strong: boolean, tone = "text-muted") => (
    <span className="flex min-w-0 flex-1 flex-col text-left">
      <span className={cx("truncate text-[12.5px] leading-4", strong ? "font-semibold" : "font-medium")}>{first}</span>
      {second === null ? null : (
        <span className={cx("truncate text-[11.5px] leading-4", tone)} data-testid="own-light-second">
          {second}
        </span>
      )}
    </span>
  );
  const spinner = <span aria-hidden="true" className="size-4 animate-[hc-spin_0.9s_linear_infinite] rounded-full border-2 border-line-strong border-t-primary" />;

  if (!picture) {
    return (
      <Tip label={available ? t("main.render.ownLight.addTip") : t("main.render.ownLight.unavailable")} side="left" fixed className="-mx-3 px-3 *:min-w-0 *:flex-1">
        <button
          type="button"
          aria-disabled={!available || busy || undefined}
          aria-busy={busy || undefined}
          ref={row}
          onClick={() => start("load")}
          data-testid="own-light-add"
          className={cx(FRAME, RING, "gap-2 border-line-strong bg-surface pr-2 pl-1.5", available ? "cursor-pointer hover:bg-surface-2" : "cursor-not-allowed opacity-45")}
        >
          <Place>{reading === null ? <Glyph name="ownLight" /> : spinner}</Place>
          {reading === null ? words(t("main.render.ownLight.add"), null, false) : words(t("main.render.ownLight.reading"), reading, false)}
        </button>
      </Tip>
    );
  }

  const lost = picture.state === "lost";
  const second = reading ?? (lost ? t("main.render.ownLight.missing") : picture.name);
  return (
    <div className={cx(FRAME, "border-muted bg-primary-soft pr-1")} data-testid="own-light" data-state={picture.state} aria-busy={busy || picture.state === "reading" || undefined}>
      <Tip label={reading ?? picture.name} side="left" fixed className="h-full min-w-0 flex-1 *:min-w-0 *:flex-1">
        <button
          type="button"
          role="radio"
          ref={row}
          aria-checked
          aria-label={[t("main.render.mood.own"), picture.name, ...(lost ? [t("main.render.ownLight.missing")] : [])].join(", ")}
          onClick={lost ? onExplain : undefined}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowLeft") return;
            event.preventDefault();
            // Only the focus moves: choosing a mood takes the picture out.
            [...(event.currentTarget.closest("[role=radiogroup]")?.querySelectorAll<HTMLElement>("[data-testid^=render-mood-]") ?? [])].at(-1)?.focus();
          }}
          data-testid="own-light-chosen"
          className={cx("flex h-full items-center gap-2 pl-1.5", RING, lost ? "cursor-pointer" : "cursor-default")}
        >
          <Place>
            {reading !== null || picture.state === "reading" ? (
              spinner
            ) : picture.thumbnail !== null && !lost ? (
              <img src={picture.thumbnail} alt="" draggable={false} className="block size-full object-cover" data-testid="own-light-image" />
            ) : (
              <Glyph name={lost ? "warning" : "ownLight"} />
            )}
          </Place>
          {words(reading === null ? t("main.render.mood.own") : t("main.render.ownLight.reading"), second, true, lost && reading === null ? "text-error" : "text-fg")}
        </button>
      </Tip>
      {(["load", "remove"] as const).map((what) => {
        const name = t(what === "load" ? "main.render.ownLight.replace" : "main.render.ownLight.remove");
        const off = busy || (what === "load" && !available);
        return (
          <Tip key={what} label={what === "load" && !available ? t("main.render.ownLight.unavailable") : name} align="end" fixed className="flex-none">
            <button
              type="button"
              aria-label={name}
              aria-disabled={off || undefined}
              onClick={() => start(what)}
              data-testid={what === "load" ? "own-light-replace" : "own-light-remove"}
              className={cx("grid size-8 place-items-center rounded-ctl text-[17px]", RING, off ? "cursor-not-allowed opacity-45" : cx("cursor-pointer hover:bg-surface", what === "remove" && "hover:text-error"))}
            >
              <Glyph name={what === "load" ? "folder" : "trash"} />
            </button>
          </Tip>
        );
      })}
      <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />
    </div>
  );
}

/** Why a file was not taken, and that the picture of the project is missing: in full and to be copied. `closed`: the missing picture whose notice was closed. */
export function OwnLightFailures({ model, closed, onClose }: { model: HalfCubeModelImpl; closed: string | null; onClose: (checksum: string) => void }) {
  const { t, language } = useI18n();
  const { picture, failure, loading } = useOwnLight(model);
  const refused = failure && ownLightFailureText(t, language, failure);
  const lost = picture?.state === "lost" && picture.checksum !== closed && !refused && loading === null ? renderFailureText(t, language, { reason: "light_lost", detail: "" }) : null;
  const shown = refused ?? lost;
  if (!shown) return null;
  const close = (): void => (refused ? model.ownLight.dismissFailure() : onClose(picture!.checksum));
  return <ErrorNotice headline={shown.headline} code={shown.code} details={shown.details} reportable="small" close={{ label: t("main.render.dismiss"), onClick: close, testId: "own-light-failure-close" }} data-testid="own-light-failure" />;
}
