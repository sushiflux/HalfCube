// The status bar: what is selected, how many steps failed, the unit and the version. The version carries the channel
// symbol; the program kind is a data attribute for tests, not text. The early-access label next to it is a button that opens
// "About HalfCube". After "Bereit" comes the line about the active view (its room is reserved for the longest text, so nothing moves).
// The bar never gets wider than the window: the sketch name and the selection (names the user typed) are the parts that shrink (ellipsis, full text as
// the tooltip; the selection, which also carries sizes, in our own): each counts for at most 40 % of the left side and then takes what is left free there; the fixed words and the view line, the problem count, the unit and the version keep their size and, when
// the left side is too narrow for them (longer words of another language), wrap into a second line of the bar. A failure text is not in this
// bar (it has its own dialog). The message of the bar is laid over the whole left side, so it never takes room from the names and is never cut.
// While the engine runs with less protection than an AppContainer gives (about/sandbox-view.ts), a chip "Weniger Schutz" next to the version
// opens "About", where the note says what it means and what to do. It is a rare technical state, so its room is not reserved.
import type { ReactNode } from "react";
import { EARLY_ACCESS } from "../../about/catalogue.ts";
import { useSandboxLevel } from "../../about/sandbox-view.ts";
import { aboutStore } from "../../about/state.ts";
import { branding } from "../../branding.ts";
import { useT } from "../../i18n/runtime.ts";
import { useCopy } from "../../ui/clipboard.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { currentVersion } from "../../version.ts";
import type { StatusMessage } from "./use-view-keys.ts";

export interface StatusBarProps {
  /** The line about the active view and the longest text it can have (reserved), or null before the views run. */
  view: { text: string; reserve: string } | null;
  /** What the user selected, or null. */
  selection: string | null;
  /** The selection filters, "Durch auswählen" and the brush size when they are not at their start values (null = nothing to say). */
  selectNote: string | null;
  /** What the view shows other than the document has it (ExplodeStatus), or null. */
  viewNote?: ReactNode;
  /** What goes on in the background (a picture that is being made), in front of the unit; nothing: null. */
  running?: ReactNode;
  /** Text while a sketch is open. */
  editing: string | null;
  /** A confirmation or hint that is shown for a few seconds (a saved view, an empty key), or null. */
  message: StatusMessage | null;
  /** True while the user is on a warning (pointer or focus): it stays; false: it runs out its time. */
  onHoldMessage?: (held: boolean) => void;
  problemCount: number;
  onProblems: () => void;
  /** How many steps have a lost or ambiguous reference: the button "N defekte Bezüge" opens their list (only shown above 0). */
  brokenCount: number;
  onBroken: () => void;
  /** The document unit as the interface says it ("mm", "Zoll"). */
  unit: string;
}

/** "Copy" for the line of a warning: small like the early-access chip; the three labels share one grid cell, so the confirmation moves nothing. */
function CopyLine({ text }: { text: string }) {
  const t = useT();
  const { state, copy } = useCopy(() => text);
  const labels = [
    { id: "idle", text: t("common.copy") },
    { id: "copied", text: t("common.copied") },
    { id: "failed", text: t("common.copyFailed") },
  ] as const;
  return (
    <>
      <button
        type="button"
        onClick={copy}
        data-testid="status-message-copy"
        data-copy-state={state}
        className="inline-grid h-[18px] flex-none cursor-pointer items-center rounded-ctl border border-line-strong bg-transparent px-[7px] text-[11px] leading-none font-semibold text-fg hover:bg-surface-2"
      >
        {labels.map((label) => (
          <span key={label.id} className={cx("col-start-1 row-start-1 text-center", state !== label.id && "invisible")} aria-hidden={state !== label.id}>
            {label.text}
          </span>
        ))}
      </button>
      <span className="sr-only" role="status">
        {state === "copied" ? t("common.copied") : state === "failed" ? t("common.copyFailed") : ""}
      </span>
    </>
  );
}

/** A name that may be cut: up to 40 % of the side when the lines are filled, then as much of the free room as it needs. */
const ROOM = "min-w-0 max-w-max shrink grow basis-[40%]";
const NAME = `${ROOM} truncate`;

export function StatusBar({ view, selection, selectNote, viewNote, running, editing, message, onHoldMessage, problemCount, onProblems, brokenCount, onBroken, unit }: StatusBarProps) {
  const t = useT();
  const open = Boolean(message?.text);
  const warning = message?.tone === "warning";
  const sandbox = useSandboxLevel();
  return (
    <footer className="relative flex min-h-[22px] flex-none items-center gap-[18px] border-t border-line bg-surface px-3 text-[12px] whitespace-nowrap text-muted" data-testid="status-bar" data-platform="desktop">
      {/* The left side is one box that takes the room between the window edge and the right group; the message is laid over exactly that box. */}
      <div className="relative flex min-w-0 flex-1 flex-wrap content-center items-center gap-x-[18px] self-stretch" data-testid="status-left">
        {/* The two names that can be long (the sketch being edited, the selection) may be cut with an ellipsis when the window is too narrow: the full text is the tooltip,
            and the tree names the same things. They are the only shrinking parts of the left side, so the bar never gets wider than the window. */}
        <span data-testid="status-editing" title={editing ?? undefined} className={editing === null ? "flex-none" : NAME}>
          {editing ?? t("main.status.ready")}
        </span>
        {view ? (
          // The longest possible text takes the room (a pseudo element, not text of the page), the real text stands in it.
          <span
            data-testid="status-view"
            data-reserve={view.reserve}
            className="inline-block before:invisible before:block before:h-0 before:overflow-hidden before:content-[attr(data-reserve)]"
          >
            {view.text}
          </span>
        ) : null}
        {/* The tooltip stands around the cut text, or it would be cut with it. */}
        <Tip label={selection ? t("main.status.selection", { name: selection }) : ""} side="top" align="start" fixed className={selection ? ROOM : "flex-none"}>
          <span data-testid="status-selection" className={selection ? "min-w-0 truncate" : undefined}>
            {selection ? t("main.status.selection", { name: selection }) : t("main.status.noSelection")}
          </span>
        </Tip>
        {selectNote ? (
          <span data-testid="status-select" className="font-semibold text-fg">
            {selectNote}
          </span>
        ) : null}
        {viewNote}
        {problemCount > 0 ? (
          <button type="button" onClick={onProblems} data-testid="status-problems" className="inline-flex cursor-pointer items-center gap-[5px] font-semibold text-error">
            <span className="text-[14px]">
              <Glyph name="warning" />
            </span>
            {problemCount === 1 ? t("main.status.problemsOne") : t("main.status.problems", { count: problemCount })}
          </button>
        ) : null}
        {brokenCount > 0 ? (
          <Tip label={t("main.brokenReferences.statusTip")} fixed side="top" align="start">
            <button type="button" onClick={onBroken} data-testid="status-broken" className="inline-flex cursor-pointer items-center gap-[5px] font-semibold text-error">
              <span className="text-[14px]">
                <Glyph name="linkOff" />
              </span>
              {brokenCount === 1 ? t("main.brokenReferences.statusOne") : t("main.brokenReferences.status", { count: brokenCount })}
            </button>
          </Tip>
        ) : null}
        {/* The message is laid over the whole left side (its left edge reaches the window padding), so it comes and goes without anything moving, and it is never cut: it takes
            the room it needs, and a text longer than the side wraps and grows upward over the view (the bar keeps its 22 px). The element is always there (empty and see-through
            when there is no message), so the reader of the screen announces the change. A warning stays while the pointer or the focus is on it and carries "Copy". */}
        <div
          data-testid="status-notice"
          data-status-line=""
          data-open={open}
          onPointerEnter={() => warning && onHoldMessage?.(true)}
          onPointerLeave={() => warning && onHoldMessage?.(false)}
          onFocus={() => warning && onHoldMessage?.(true)}
          onBlur={() => warning && onHoldMessage?.(false)}
          className={cx(
            "absolute bottom-0 -left-3 z-20 flex min-h-[max(22px,100%)] w-[calc(100%+0.75rem)] items-center gap-2 border-t border-line bg-surface pr-1 pl-3 whitespace-normal",
            !open && "pointer-events-none opacity-0",
          )}
        >
          <span
            role="status"
            aria-live="polite"
            data-testid="status-message"
            data-tone={message?.tone ?? ""}
            className={cx("selectable min-w-0 py-[3px] leading-4 break-words", warning ? "font-semibold text-fg" : "text-fg")}
          >
            {message?.text ?? ""}
          </span>
          {open && warning && message ? <CopyLine text={message.text} /> : null}
        </div>
      </div>
      <span className="flex flex-none items-center gap-[18px]">
        {running}
        <span data-testid="status-unit">{t("main.status.unit", { unit })}</span>
        <span className="inline-flex items-center gap-2">
          {sandbox && !sandbox.contained ? (
            <button
              type="button"
              aria-label={t("main.status.sandboxWeakOpen")}
              title={t("main.status.sandboxWeakOpen")}
              onClick={() => aboutStore.open()}
              data-testid="status-sandbox"
              data-level={sandbox.level}
              className="inline-flex h-[18px] cursor-pointer items-center gap-1 rounded-ctl border border-warning bg-transparent px-[7px] text-[11px] leading-none font-semibold text-fg hover:bg-surface-2"
            >
              <span className="inline-flex text-[12px] text-warning" aria-hidden="true">
                <Glyph name="warning" />
              </span>
              {t("main.status.sandboxWeak")}
            </button>
          ) : null}
          <span data-testid="version">
            {branding.name} {currentVersion().display}
          </span>
          {EARLY_ACCESS ? (
            <button
              type="button"
              aria-label={t("main.status.earlyAccessOpen")}
              onClick={() => aboutStore.open()}
              data-testid="status-early"
              className="inline-flex h-[18px] cursor-pointer items-center rounded-ctl border border-line bg-primary-soft px-[7px] text-[11px] leading-none font-semibold text-fg hover:border-line-strong"
            >
              {t("main.status.earlyAccess")}
            </button>
          ) : null}
        </span>
      </span>
    </footer>
  );
}
