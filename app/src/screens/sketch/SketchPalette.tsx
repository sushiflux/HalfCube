// The sketch palette (palette variant): the sketch and its plane, the status with its line pattern and a short explanation, the six
// display checkboxes (display-model.ts), the line type and "Skizze beenden". The status texts of every state share one grid cell, so the palette is as tall as
// the longest one and nothing moves when the state changes. At its home place under the axis navigator it is a card of its own; docked in a
// side column or floating (screens/main/panels/) the panel frame draws the edge and the header, so the palette has neither. Its header is
// the panel's header (grip, sketch name, plane), which drags, docks and opens "Andocken an …".
import type { ReactNode } from "react";
import { useT } from "../../i18n/runtime.ts";
import type { SketchView } from "../../model/index.ts";
import type { LineType } from "../../model/sketch-linetype.ts";
import type { SketchFullColour } from "../../viewport/sketch/types.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Checkbox } from "../../ui/Checkbox.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { SHOWN_ROWS, type ShownRow, type SketchShown, type SketchShownKey } from "./display-model.ts";
import { lineTypeChoice } from "./line-type-model.ts";
import { sketchStatus, statusKinds, type StatusKind } from "./status-model.ts";

type Translate = ReturnType<typeof useT>;

const wordKey = {
  none: "sketch.status.noneWord",
  draw: "sketch.status.drawWord",
  under: "sketch.status.underWord",
  full: "sketch.status.fullWord",
  over: "sketch.status.overWord",
  failed: "sketch.status.failedWord",
} as const satisfies Record<StatusKind, string>;

const whyKey = {
  none: "sketch.status.noneWhy",
  draw: "sketch.status.drawWhy",
  under: "sketch.status.underWhy",
  full: "sketch.status.fullWhy",
  over: "sketch.status.overWhy",
  failed: "sketch.status.failedWhy",
} as const satisfies Record<StatusKind, string>;

const dofText = (t: Translate, dof: number) => (dof === 1 ? t("sketch.status.dofOne") : t("sketch.status.dofMany", { count: dof }));

/** The sub line before the explanation: degrees of freedom, or "noch keine Elemente". */
function subText(t: Translate, kind: StatusKind, dof: number | null): string | null {
  if (kind === "none") return t("sketch.status.noneSub");
  return dof === null ? null : dofText(t, dof);
}

/** The line pattern of a state: dashed grey while nothing is placed, otherwise the colour of the state. */
function Sample({ kind, colour }: { kind: StatusKind; colour: SketchFullColour }) {
  const plain = kind === "none" || kind === "draw";
  const token = kind === "full" ? (colour === "blue" ? "var(--c-sketch-full-blue)" : "var(--c-sketch-full)") : kind === "under" ? "var(--c-sketch-under)" : "var(--c-sketch-over)";
  return (
    <svg viewBox="0 0 30 10" width="30" height="10" aria-hidden="true" className="flex-none">
      {plain ? (
        <line x1="5" y1="5" x2="25" y2="5" stroke="var(--c-muted)" strokeWidth="1.6" strokeDasharray="3 3" />
      ) : (
        <>
          <line x1="5" y1="5" x2="25" y2="5" stroke={token} strokeWidth="1.6" />
          {[4, 26].map((x) => (
            <circle key={x} cx={x} cy="5" r="3" fill={kind === "full" ? token : "var(--c-surface)"} stroke={token} strokeWidth="1.4" />
          ))}
        </>
      )}
    </svg>
  );
}

/** The pattern of a line type in front of its name: solid, dashed, dash-dot. Neutral (the text colour), so it reads in every theme and state. */
const LINE_SAMPLE: Record<LineType, string | undefined> = { normal: undefined, construction: "5 3", centerline: "9 3 2 3" };

function LineSample({ type }: { type: LineType }) {
  return (
    <svg viewBox="0 0 28 8" width="28" height="8" aria-hidden="true" className="flex-none">
      <line x1="1" y1="4" x2="27" y2="4" stroke="currentColor" strokeWidth="1.6" {...(LINE_SAMPLE[type] ? { strokeDasharray: LINE_SAMPLE[type] } : {})} />
    </svg>
  );
}

/** A line type's option: its pattern, then its name. */
const typeLabel = (type: LineType, name: string) => (
  <>
    <LineSample type={type} />
    {name}
  </>
);

export interface SketchPaletteProps {
  view: SketchView;
  /** A tool has begun an element in a sketch that has nothing yet. */
  drawing: boolean;
  colour: SketchFullColour;
  /** Which display checkboxes are on (work switches of the window, nothing of the document). */
  shown: SketchShown;
  onShow: (key: SketchShownKey, on: boolean) => void;
  /** Only of a sketch on a sheet of a drawing: the display checkboxes it has. Absent: a sketch in the 3D view, which has all. */
  rows?: readonly ShownRow[] | undefined;
  /** What is selected in the sketch: the line type choice acts on the selected elements that have one. */
  selection: readonly string[];
  /** Sets the line type of elements (the command sketch.element.linetype). */
  onLineType: (ids: string[], type: LineType) => void;
  onFinish: () => void;
  finishing: boolean;
  /** The collapsed chip of "what is still missing" (SketchMissing.tsx), shown at the right of the status line. */
  missingChip?: ReactNode;
  /** The header (the panel header with grip, name and plane); null when the panel frame shows the palette as a tab. */
  head: ReactNode;
  /** "card": its own frame and accent line (home place); "panel": inside a panel frame that draws them. */
  frame?: "card" | "panel";
}

export function SketchPalette({ view, drawing, colour, shown, onShow, rows, selection, onLineType, onFinish, finishing, missingChip, head, frame = "card" }: SketchPaletteProps) {
  const t = useT(), onSheet = rows !== undefined;
  const status = sketchStatus(view, drawing);
  const lineType = lineTypeChoice(view, selection);
  const section = "border-b border-line py-2 pr-3 pl-3.5";
  const heading = "mb-1.5 text-[11.5px] font-semibold text-muted";
  return (
    <div
      role="group"
      aria-label={t("sketch.palette.label")}
      data-overlay=""
      data-testid="sketch-palette"
      data-hint="palette"
      data-frame={frame}
      className={cx("pointer-events-auto relative w-full shrink-0 bg-surface text-[13px]", frame === "card" && "overflow-hidden rounded-card border border-line-strong")}
    >
      {frame === "card" ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 z-[1] w-[3px] bg-primary" /> : null}
      {head}
      <div className={section} data-testid="sketch-status" data-status={status.kind}>
        {/* The chip of "what is still missing" sits in the status line; its slot is always there, so nothing moves. */}
        <div className="mb-1 flex h-[22px] items-center justify-between">
          <span className="text-[11.5px] font-semibold text-muted">{t("sketch.palette.status")}</span>
          {missingChip}
        </div>
        <div className="flex h-6 items-center gap-2">
          <Sample kind={status.kind} colour={colour} />
          {status.kind === "full" ? (
            <span className="text-[16px]" style={{ color: colour === "blue" ? "var(--c-sketch-full-blue)" : "var(--c-sketch-full)" }}>
              <Glyph name="check" />
            </span>
          ) : status.kind === "over" || status.kind === "failed" ? (
            <span className="text-[16px] text-error">
              <Glyph name="warning" />
            </span>
          ) : null}
          <b className="font-semibold" data-testid="sketch-status-word">{t(wordKey[status.kind])}</b>
        </div>
        <div className="mt-1 grid text-[12px] leading-[1.35] text-muted" data-testid="sketch-status-why">
          {statusKinds.map((kind) => {
            const sub = subText(t, kind, kind === status.kind ? status.dof : kind === "under" ? 99 : kind === "full" ? 0 : null);
            const active = kind === status.kind;
            return (
              <p key={kind} aria-hidden={active ? undefined : true} className={cx("col-start-1 row-start-1", !active && "invisible")}>
                {sub ? <b className="font-semibold text-fg">{sub}. </b> : null}
                {t(onSheet && kind === "full" ? "main.drawingSheetSketch.fullWhy" : whyKey[kind])}
              </p>
            );
          })}
        </div>
      </div>
      <div className={section}>
        <div className={heading}>{t("sketch.palette.display")}</div>
        {(rows ?? SHOWN_ROWS).map((row) => (
          <Checkbox
            key={row.key}
            checked={shown[row.key]}
            onChange={(on) => onShow(row.key, on)}
            tone="text"
            icon={<Glyph name={row.glyph} />}
            label={t(row.label)}
            className="min-h-6 w-full"
            data-testid={row.testId}
          />
        ))}
      </div>
      <div className={section} data-testid="line-type-section">
        <div className={heading}>{t("sketch.palette.lineType")}</div>
        {/* A work action on what is selected, not a setting: nothing selected (or nothing with a line type) leaves every choice off. A mixed selection has none active. */}
        <Segmented
          label={t("sketch.palette.lineType")}
          size="sm"
          orientation="vertical"
          className="w-full"
          value={lineType && lineType.current !== "mixed" ? lineType.current : ("none" as const)}
          onChange={(type) => {
            if (lineType && type !== "none") onLineType(lineType.ids, type);
          }}
          options={[
            { value: "normal", label: typeLabel("normal", t("sketch.palette.lineTypeNormal")), testId: "line-type-normal", disabled: lineType === null },
            { value: "construction", label: typeLabel("construction", t("sketch.palette.lineTypeConstruction")), testId: "line-type-construction", disabled: lineType === null },
            {
              value: "centerline",
              label: typeLabel("centerline", t("sketch.palette.lineTypeCenterline")),
              testId: "line-type-centerline",
              disabled: lineType === null || !lineType.canCenterline,
              ...(lineType !== null && !lineType.canCenterline ? { hint: t("sketch.palette.lineTypeOnlyLines") } : {}),
            },
          ]}
        />
      </div>
      <div className="flex py-2.5 pr-3 pl-3.5">
        <Button variant="primary" size="lg" icon={<Glyph name="check" />} onClick={onFinish} loading={finishing} className="flex-1" data-testid="finish-sketch-palette">
          {t("sketch.palette.finish")}
        </Button>
      </div>
    </div>
  );
}
