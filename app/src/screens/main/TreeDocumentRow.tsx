// One row of the browser tree that belongs to a component: the component itself, its folders, sketches, construction geometry and bodies. A large assembly has
// hundreds of them, so a row is drawn again only when something it shows has changed (sameProps); what it does when it is used goes through `actions`, one object
// that stays the same for the life of the tree.
//
// Colours: the active component and everything below it is one band, with a line down its whole left edge. Every other component has a short line of its colour in
// front of its row. The line is the only place a component's colour is used in the tree (with the ground of the band, when the setting says so); the name says the
// same without any colour.
import { memo, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { OriginPlane } from "../../document/types.ts";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { windowOf } from "../../ui/host-window.tsx";
import { AppearanceDot } from "./AppearanceDot.tsx";
import { IsolateButton } from "./IsolationBar.tsx";
import { RowEyeButton } from "./RowEye.tsx";
import { LinkedSign } from "./LinkedSign.tsx";
import { signText } from "./linked-part-model.ts";
import { NameField, StateMark } from "./StepEdit.tsx";
import { TransparencyMark } from "./TransparencyMark.tsx";
import { ActivateCircle, ActiveMark } from "./TreeComponentParts.tsx";
import { rowMenuOf, type TreeRow } from "./tree-model.ts";

/** Where a row's menu opens: coordinates of `host`, the window the tree is drawn in (undefined: the main window). */
export interface MenuAt {
  x: number;
  y: number;
  host?: Window | undefined;
}

/** What a row can do; the tree keeps one object and its functions read the newest state when they are called. */
export interface RowActions {
  /** `add`: with Ctrl or Shift. */
  activate: (row: TreeRow, add: boolean) => void;
  select: (row: TreeRow) => void;
  open: (row: TreeRow) => void;
  toggle: (row: TreeRow) => void;
  toggleEye: (row: TreeRow) => void;
  isolate: (row: TreeRow) => void;
  menu: (row: TreeRow, at: MenuAt) => void;
  hoverPlane: (plane: OriginPlane | null) => void;
  keyDown: (event: KeyboardEvent<HTMLDivElement>, row: TreeRow) => void;
  pointerDown: (event: PointerEvent<HTMLElement>, row: TreeRow) => void;
  makeActive: (row: TreeRow) => void;
  /** A connection row: put the connection back into its rest position. */
  restJoint: (row: TreeRow) => void;
  /** A click on the sign of a part that comes from a file: its file and what can be done with it. */
  openLinked: (row: TreeRow) => void;
}

/** The name typed in the row. */
export interface RowRenaming {
  nameIssue: (row: TreeRow, draft: string) => string | null;
  onRename: (row: TreeRow, draft: string, focusBack: boolean) => Promise<boolean>;
  onCancelRename: (focusBack: boolean) => void;
}

export interface DocumentRowProps {
  row: TreeRow;
  glyph: GlyphName;
  selected: boolean;
  tabbable: boolean;
  editing: boolean;
  pickable: boolean;
  /** The pointer is on the thing of the row in the 3D view. */
  marked: boolean;
  /** Hidden by the isolation. */
  pale: boolean;
  isolatable: boolean;
  isolated: boolean;
  /** F2 and Delete work on the row. */
  editable: boolean;
  renaming: RowRenaming | null;
  /** The words of the sign of a step that is switched off or behind the marker. */
  lookWords: string | null;
  /** The row belongs to a document with several components; the tree of a single part has one band in the theme's colour. */
  assembly: boolean;
  inBand: boolean;
  /** The name is muted: the component is neither in the band nor on the way down to it. */
  quiet: boolean;
  /** Colours of the band (bandLine, and the two grounds when they are the component's own), for a row in it. */
  bandLine: string | null;
  bandFill: string | null;
  bandHover: string | null;
  /** The short line of a component row that is not the active one. */
  line: string | null;
  activeComponent: boolean;
  /** On the folded row of equal parts: the number of the chosen one. */
  chosenNumber: number | null;
  /** The tip of a component row. */
  tip: string | null;
  /** Something dragged is over this component: it can be put there. */
  drop: boolean;
  actions: RowActions;
}

const NESTED = new Set(["places", "eye", "look", "endedBy", "appearance", "linked"]);

/** Whether two rows look the same; their nested parts are small plain objects, made anew with every document. */
export function sameRow(a: TreeRow, b: TreeRow): boolean {
  if (a === b) return true;
  const keys = Object.keys(a) as (keyof TreeRow)[];
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => a[key] === b[key] || (NESTED.has(key) && JSON.stringify(a[key]) === JSON.stringify(b[key])));
}

function sameProps(a: DocumentRowProps, b: DocumentRowProps): boolean {
  return (Object.keys(b) as (keyof DocumentRowProps)[]).every((key) => (key === "row" ? sameRow(a.row, b.row) : Object.is(a[key], b[key])));
}

/** What the mark of a failed step or a step with a warning says: the reason when it is known, else a general sentence. */
function markText(t: ReturnType<typeof useT>, row: TreeRow): string {
  if (row.state === "error") return row.reason ? t("main.stepFailure.tree", { reason: row.reason }) : t("main.tree.stepFailed");
  return row.reason ? t("main.stepFailure.treeWarning", { reason: row.reason }) : t("main.tree.stepWarning");
}

/** What the mark of a connection that does not hold says. */
function jointTroubleTip(t: ReturnType<typeof useT>, row: TreeRow): string {
  return t(row.jointTrouble === "lost" ? "steps.joint.lostTip" : row.jointTrouble === "conflicting" ? "steps.joint.conflictingTip" : "steps.joint.skippedTip");
}

/**
 * The name of a row that has no tip of its own. The row cuts a name that is longer than the tree is wide, so the whole name stands in our own tooltip then. Whether it is cut is
 * measured when the pointer arrives (as ClippedText of the parameters does); a tip of "" shows nothing.
 */
function ClippedName({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  const [clipped, setClipped] = useState(false);
  return (
    <Tip label={clipped ? label : ""} align="start" className={className} fixed>
      <span
        className="block min-w-0"
        onPointerEnter={(event) => {
          // The name cuts itself short (its data-clip part), so that part is measured.
          const box = event.currentTarget.querySelector<HTMLElement>("[data-clip]");
          setClipped(box !== null && box.scrollWidth > box.clientWidth);
        }}
      >
        {children}
      </span>
    </Tip>
  );
}

export const DocumentRow = memo(function DocumentRow(props: DocumentRowProps) {
  const { row, glyph, selected, tabbable, editing, pickable, marked, pale, isolatable, isolated, editable, renaming, lookWords, assembly, inBand, quiet, bandLine, bandFill, bandHover, line, activeComponent, chosenNumber, tip, drop, actions } = props;
  const t = useT();
  const band = inBand
    ? cx(
        "before:absolute before:top-0 before:bottom-0 before:left-0 before:w-[3px] before:content-['']",
        bandLine === null ? "before:bg-primary" : "before:bg-(--hc-band-line)",
      )
    : "";
  const ground = drop
    ? "bg-primary-soft shadow-[inset_0_0_0_1.5px_var(--c-primary)]"
    : pickable
      ? "bg-surface hover:shadow-[inset_0_0_0_1px_var(--c-primary)]"
      : marked
        ? "bg-surface shadow-[inset_0_0_0_1px_var(--c-primary)]"
        : selected
          ? inBand && bandFill !== null
            ? // The band runs on under the chosen row; its outline is the quiet text colour, which keeps its contrast on every band.
              "bg-(--hc-band) shadow-[inset_0_0_0_1px_var(--c-muted)]"
            : chosenNumber !== null
              ? "bg-surface shadow-[inset_0_0_0_1px_var(--c-primary)]"
              : "bg-surface shadow-[inset_0_0_0_1px_var(--c-line-strong)]"
          : !inBand
            ? "bg-surface hover:bg-surface-2"
            : bandFill === null
              ? "bg-primary-soft hover:bg-surface-2"
              : "bg-(--hc-band) hover:bg-(--hc-band-hover)";
  const style: Record<string, string | number> = { paddingLeft: 10 + row.depth * 18 };
  if (inBand && bandLine !== null) style["--hc-band-line"] = bandLine;
  if (inBand && bandFill !== null && bandHover !== null) {
    style["--hc-band"] = bandFill;
    style["--hc-band-hover"] = bandHover;
  }
  // The value or trouble of a connection stays whole behind its name; a long name is cut short instead.
  const jointDetail =
    row.kind === "joint" && row.detail ? (
      <small data-testid={`tree-joint-detail-${row.id}`} className={cx("ml-1.5 shrink-0 text-[12px] font-medium", row.jointTrouble ? "text-warning" : "text-muted")}>
        {row.detail}
      </small>
    ) : null;
  // The name ends in dots where the tree is too narrow for it; what stands behind it (a value, a count) stays whole.
  const cut = (className: string) => (
    <span data-clip="" className={cx("truncate", className)}>
      {row.label}
    </span>
  );
  const name = row.endedBy ? (
    <>
      {cut("block")}
      {/* What ended the body stands under its name, whole: beside the name it did not fit the width of the tree and cut the name. */}
      <span data-testid="body-ended-by" data-step-id={row.endedBy.stepId} className="block text-[11px] leading-[14px] font-medium whitespace-normal text-muted">
        {t(row.endedBy.how === "removed" ? "main.tree.endedByRemoved" : "main.tree.endedBy", { step: row.endedBy.stepName })}
      </span>
    </>
  ) : (
    <span className="flex min-w-0 items-baseline">
      {cut("min-w-0")}
      {jointDetail}
      {row.places ? (
        <small data-testid={`tree-times-${row.id}`} className="ml-1.5 shrink-0 text-[12px] font-semibold text-muted">
          {t("steps.occurrence.times", { count: row.places.length })}
        </small>
      ) : null}
      {row.kind === "folder" && row.count !== undefined ? (
        <small aria-label={t("steps.component.moreBodies", { count: row.count })} data-testid={`tree-count-${row.id}`} className="ml-1.5 shrink-0 text-[11px] font-semibold text-muted">
          {row.count}
        </small>
      ) : null}
    </span>
  );
  const nameClass = cx("min-w-0 flex-1", !row.endedBy && "overflow-hidden", (row.eye?.covered || pale || row.jointSuppressed) && "opacity-55", (row.look || row.endedBy || quiet) && "text-muted");
  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={selected}
      aria-expanded={row.hasChildren ? row.expanded : undefined}
      aria-label={row.places ? t("steps.occurrence.groupLabel", { name: row.label, count: row.places.length }) : undefined}
      aria-current={assembly && activeComponent && row.kind === "component" ? "true" : undefined}
      tabIndex={tabbable ? 0 : -1}
      data-row-id={row.id}
      data-testid={`tree-row-${row.id}`}
      data-state={row.state}
      data-joint-trouble={row.jointTrouble}
      data-look={row.look?.kind}
      data-transparency={row.transparency}
      data-pale={pale ? "true" : undefined}
      data-isolated={isolated ? "true" : undefined}
      data-band={assembly ? String(inBand) : undefined}
      data-drop={drop ? "true" : undefined}
      onClick={(e) => actions.activate(row, e.ctrlKey || e.metaKey || e.shiftKey)}
      onDoubleClick={() => actions.open(row)}
      onKeyDown={(e) => actions.keyDown(e, row)}
      onPointerDown={(e) => actions.pointerDown(e, row)}
      onContextMenu={(e) => {
        // No menu of the browser; a body or a component row has a menu of its own, a sketch row its plane menu.
        e.preventDefault();
        if (rowMenuOf(row) === null) return;
        actions.select(row);
        actions.menu(row, { x: e.clientX, y: e.clientY, host: windowOf(e.currentTarget) });
      }}
      onPointerEnter={() => {
        if (pickable && row.plane) actions.hoverPlane(row.plane);
      }}
      onPointerLeave={() => {
        if (row.kind === "plane") actions.hoverPlane(null);
      }}
      style={style}
      className={cx(
        "group relative flex cursor-pointer items-center gap-1.5 pr-2 text-[13px] whitespace-nowrap select-none",
        row.endedBy ? "min-h-7 py-[3px]" : "h-7",
        band,
        ground,
        editing || marked ? "font-semibold" : "font-medium",
      )}
      data-marked={marked ? "true" : undefined}
      aria-keyshortcuts={[row.eye && !row.eye.covered ? "V" : "", editable ? "F2 Delete" : ""].filter(Boolean).join(" ") || undefined}
    >
      {line !== null ? <span aria-hidden="true" data-testid={`tree-line-${row.id}`} className="absolute top-[5px] bottom-[5px] w-[3px]" style={{ left: 5 + row.depth * 18, background: line }} /> : null}
      {row.hasChildren ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label={row.expanded ? t("main.tree.collapse") : t("main.tree.expand")}
          onClick={(e) => {
            e.stopPropagation();
            actions.toggle(row);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          className="inline-grid size-[18px] flex-none cursor-pointer place-items-center rounded-sm text-[14px] text-muted hover:text-fg"
        >
          <Glyph name={row.expanded ? "chevronDown" : "chevronRight"} />
        </button>
      ) : (
        <span aria-hidden="true" className="inline-block size-[18px] flex-none" />
      )}
      {row.kind !== "component" ? null : row.places ? (
        // Equal parts are activated one by one, on their own rows: the room of the circle stays free, so the names stand in one line.
        <span aria-hidden="true" className="size-3 flex-none" />
      ) : assembly && row.componentId ? (
        <ActivateCircle id={row.id.slice("component:".length)} name={row.label} active={activeComponent} tabbable={selected} onActivate={() => actions.makeActive(row)} />
      ) : (
        <ActiveMark />
      )}
      <span className={cx("text-[16px]", editing ? "text-primary" : "text-muted", pale && "opacity-55")}>
        <Glyph name={glyph} />
      </span>
      {row.kind === "body" ? <AppearanceDot row={row} /> : null}
      {renaming ? (
        <NameField
          key={row.id}
          initial={row.label}
          ariaLabel={t("steps.timeline.renameLabel", { name: row.label })}
          testId="tree-rename"
          issue={(draft) => renaming.nameIssue(row, draft)}
          onCommit={(draft, focusBack) => renaming.onRename(row, draft, focusBack)}
          onCancel={renaming.onCancelRename}
        />
      ) : tip !== null ? (
        <Tip label={tip} align="start" className={nameClass} fixed>
          {name}
        </Tip>
      ) : (
        <ClippedName label={row.label} className={nameClass}>
          {name}
        </ClippedName>
      )}
      {row.mesh && !renaming ? (
        <span data-testid="mesh-body-tag" className="flex-none text-[11px] font-medium text-muted">
          {t("steps.meshImport.bodyTag")}
        </span>
      ) : null}
      {row.look && lookWords !== null ? (
        <Tip label={`${row.label}, ${lookWords}`} align="start" fixed>
          <span role="img" aria-label={lookWords} data-testid="step-look-mark" data-look={row.look.kind} className="text-[15px] text-fg">
            <StateMark kind={row.look.kind} />
          </span>
        </Tip>
      ) : null}
      {row.state === "error" || row.state === "warning" ? (
        <Tip label={markText(t, row)} align="start" fixed>
          <span role="img" aria-label={markText(t, row)} data-testid="step-failed-mark" className={cx("text-[15px]", row.state === "error" ? "text-error" : "text-warning")}>
            <Glyph name="warning" />
          </span>
        </Tip>
      ) : null}
      {row.jointTrouble ? (
        <Tip label={jointTroubleTip(t, row)} align="end" fixed>
          <span role="img" aria-label={jointTroubleTip(t, row)} data-testid="joint-trouble-mark" data-trouble={row.jointTrouble} className="flex flex-none text-[15px] text-warning">
            <Glyph name="warning" />
          </span>
        </Tip>
      ) : null}
      <TransparencyMark row={row} />
      {chosenNumber !== null ? (
        <Tip label={t("steps.occurrence.chosenTip")} align="end" fixed>
          <span data-testid="tree-chosen-number" className="flex-none text-[12px] font-semibold text-primary">
            {t("steps.occurrence.number", { number: chosenNumber })}
          </span>
        </Tip>
      ) : null}
      {row.held ? (
        <Tip label={t("steps.occurrence.heldTip", { name: row.label })} align="end" fixed>
          <span role="img" aria-label={t("steps.occurrence.heldTip", { name: row.label })} data-testid="tree-held-mark" className="flex flex-none text-[15px] text-muted">
            <Glyph name="pin" />
          </span>
        </Tip>
      ) : null}
      {row.linked ? <LinkedSign label={signText(t, row.linked)} state={row.linked.state} testId={`tree-linked-${row.id}`} tabbable={selected} onOpen={() => actions.openLinked(row)} /> : null}
      {row.jointRest !== undefined ? (
        <Tip label={t("steps.joint.motion.restRow", { name: row.label, value: row.jointRest })} align="end" fixed>
          <button
            type="button"
            tabIndex={-1}
            aria-label={t("steps.joint.motion.restRow", { name: row.label, value: row.jointRest })}
            data-testid={`tree-joint-rest-${row.id}`}
            onClick={(e) => {
              e.stopPropagation();
              actions.restJoint(row);
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            className="inline-grid size-[22px] flex-none cursor-pointer place-items-center rounded-sm text-[15px] text-muted hover:bg-surface-2 hover:text-fg"
          >
            <Glyph name="home" />
          </button>
        </Tip>
      ) : null}
      {isolatable ? <IsolateButton row={row} isolated={isolated} tabbable={selected} onToggle={() => actions.isolate(row)} /> : null}
      {row.eye ? <RowEyeButton row={row} onToggle={() => actions.toggleEye(row)} /> : null}
    </div>
  );
}, sameProps);
