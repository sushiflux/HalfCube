// Over the row of the title block for number, mass and state and over the table of changes: they are set where they stand, like the other fields.
import { useRef, useState, type ReactNode } from "react";
import { drawingTextIssue } from "../../../../document/drawings.ts";
import type { Drawing, DrawingSheet } from "../../../../document/types.ts";
import type { SheetScene } from "../../../../drawing/types.ts";
import { MAX_DRAWING_TEXT_CHARS } from "../../../../engine/generated/protocol.ts";
import { useT } from "../../../../i18n/runtime.ts";
import { Checkbox } from "../../../../ui/Checkbox.tsx";
import { cx } from "../../../../ui/cx.ts";
import { fieldClass, headingClass, Popover } from "./Popover.tsx";
import { RevisionEditor } from "./RevisionEditor.tsx";
import type { SheetRun } from "./sheet-run.ts";

const FIELDS = ["number", "mass", "revision", "revisions"] as const;
type Field = (typeof FIELDS)[number];

export interface SheetFieldsProps {
  drawing: Drawing;
  sheet: DrawingSheet;
  scene: SheetScene;
  /** Pixels per mm of paper. */
  k: number;
  /** Panning, zooming or a tool of the sheet is on: nothing here is taken. */
  off: boolean;
  run: SheetRun;
}

interface TextCardProps {
  name: "number" | "revision";
  anchor: () => DOMRect | null;
  stored: string;
  run: SheetRun;
  onClose: (focusBack: boolean) => void;
  children?: ReactNode;
}

/** The number of the drawing, or its state while there is no table. Enter or a press outside takes what was typed, Esc leaves it. */
function TextCard({ name, anchor, stored, run, onClose, children }: TextCardProps) {
  const t = useT();
  const [value, setValue] = useState(stored);
  const [failure, setFailure] = useState<string | null>(null);
  const issue = drawingTextIssue(value);
  const label = t(`main.drawingSheetSetup.field.${name}`);
  const commit = async (): Promise<boolean> => {
    if (issue) return false;
    if (value === stored) return true;
    const why = await run("drawing.setTitle", { [name]: value });
    setFailure(why);
    return !why;
  };
  return (
    <Popover
      anchor={anchor}
      label={label}
      width={300}
      testId={`sheet-card-${name}`}
      onClose={(focusBack) => {
        if (!focusBack) void commit();
        onClose(focusBack);
      }}
    >
      <h3 className={headingClass}>{label}</h3>
      <input
        type="text"
        value={value}
        aria-label={label}
        aria-invalid={issue !== null}
        data-testid="sheet-text"
        spellCheck={false}
        autoComplete="off"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setValue(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          void commit().then((done) => done && onClose(true));
        }}
        className={cx(fieldClass(issue !== null), "w-full")}
      />
      <p role="status" className={cx("m-0 min-h-4 text-[12px]", issue || failure ? "text-destructive" : "text-muted")}>
        {issue ? t("main.drawingSheetSetup.field.text", { most: MAX_DRAWING_TEXT_CHARS }) : (failure ?? t("main.drawingSheetSetup.field.hint"))}
      </p>
      {children}
    </Popover>
  );
}

export function SheetFields({ drawing, sheet, scene, k, off, run }: SheetFieldsProps) {
  const t = useT();
  const [open, setOpen] = useState<Field | null>(null);
  // Opened at the field of the state with a table there, the window stays the table, also when its last row is deleted.
  const [tabled, setTabled] = useState(false);
  const show = (field: Field) => {
    setTabled(field === "revision" && !!drawing.revisions?.length);
    setOpen(field);
  };
  const svg = useRef<SVGSVGElement>(null);
  const found = FIELDS.flatMap((field) => {
    const box = scene.fields.get(field);
    return box ? [{ field, box }] : [];
  });
  if (found.length === 0) return null;
  const nameOf = (field: Field) => (field === "revisions" ? t("main.drawingSheetSetup.revisions.open") : t(`main.drawingSheetSetup.field.${field}`));
  // Before the first row there is no table on the sheet: its window stands at the field of the state, where it was opened from.
  const fieldOf = (field: Field) => svg.current?.querySelector<SVGElement>(`[data-testid="sheet-field-${field}"]`) ?? (field === "revisions" ? svg.current?.querySelector<SVGElement>('[data-testid="sheet-field-revision"]') : null);
  const anchorOf = (field: Field) => () => fieldOf(field)?.getBoundingClientRect() ?? null;
  const close = (focusBack: boolean) => {
    const field = open;
    setOpen(null);
    if (focusBack && field) requestAnimationFrame(() => fieldOf(field)?.focus());
  };
  const table = open === "revisions" || (open === "revision" && (tabled || !!drawing.revisions?.length));

  return (
    <>
      <svg ref={svg} width={scene.width * k} height={scene.height * k} viewBox={`0 0 ${scene.width} ${scene.height}`} className="absolute top-0 left-0 overflow-visible select-none" style={{ pointerEvents: "none" }}>
        {found.map(({ field, box }) => (
          <rect
            key={field}
            x={box.x}
            y={box.y}
            width={box.width}
            height={box.height}
            tabIndex={off ? -1 : 0}
            role="button"
            aria-label={nameOf(field)}
            aria-haspopup="dialog"
            data-testid={`sheet-field-${field}`}
            style={{ pointerEvents: off ? "none" : "all" }}
            className="cursor-pointer fill-transparent stroke-transparent outline-none [vector-effect:non-scaling-stroke] hover:stroke-[rgb(31_117_174/0.45)] focus-visible:stroke-[#1f75ae] focus-visible:[stroke-width:2.5]"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              e.preventDefault();
            }}
            onClick={() => show(field)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              e.stopPropagation();
              show(field);
            }}
          />
        ))}
      </svg>
      {table ? (
        <RevisionEditor anchor={anchorOf(open)} drawing={drawing} run={run} onClose={close} />
      ) : open === "mass" ? (
        <Popover anchor={anchorOf(open)} label={nameOf(open)} width={272} testId="sheet-card-mass" onClose={close}>
          <h3 className={headingClass}>{nameOf(open)}</h3>
          <Checkbox tone="text" checked={sheet.title.mass === true} onChange={(mass) => void run("drawing.setTitle", { mass })} label={t("main.drawingSheetSetup.field.showMass")} data-testid="sheet-mass" />
        </Popover>
      ) : open === "number" || open === "revision" ? (
        <TextCard key={open} name={open} anchor={anchorOf(open)} stored={sheet.title[open] ?? ""} run={run} onClose={close}>
          {open === "revision" ? (
            <button type="button" data-testid="sheet-revision-table" onClick={() => setOpen("revisions")} className="cursor-pointer self-start rounded-sm px-1 font-semibold text-primary hover:underline">
              {t("main.drawingSheetSetup.revisions.start")}
            </button>
          ) : null}
        </TextCard>
      ) : null}
    </>
  );
}
