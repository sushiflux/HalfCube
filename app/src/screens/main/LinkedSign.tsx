// The sign of a part that comes from a file, where it shows: at its row in the browser tree, and in the status bar the quiet line that says how many files have a
// newer state or are gone. A click on the line about new states lists the parts and fetches one, or all of them.
import { useRef, useState } from "react";
import { useI18n } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { FloatingMenu, MenuItem, MenuSeparator } from "../../ui/FloatingMenu.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { savedText, signGlyph, type LinkedFileState, type LinkedPartInfo } from "./linked-part-model.ts";

export function LinkedSign({ label, state, testId, tabbable, onOpen }: { label: string; state: LinkedFileState; testId: string; tabbable: boolean; onOpen: () => void }) {
  return (
    <Tip label={label} align="end" fixed>
      <button
        type="button"
        tabIndex={tabbable ? 0 : -1}
        aria-label={label}
        data-testid={testId}
        data-linked-state={state}
        onClick={(e) => {
          e.stopPropagation();
          onOpen();
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        className={cx(
          "inline-grid h-[22px] min-w-[22px] flex-none cursor-pointer grid-flow-col place-content-center items-center gap-0.5 rounded-sm text-[16px] [--hc-glyph-ground:var(--c-surface)] hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
          state === "newer" ? "text-primary" : "text-muted hover:text-fg",
        )}
      >
        {state === "missing" ? (
          <span className="flex text-warning">
            <Glyph name="warning" />
          </span>
        ) : null}
        <Glyph name={signGlyph(state)} />
      </button>
    </Tip>
  );
}

const NOTE_BUTTON =
  "inline-flex cursor-pointer items-center gap-[5px] rounded-sm font-semibold text-fg hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";

export interface LinkedFilesNoteProps {
  /** The parts with a new state and those whose file is gone. */
  newer: readonly LinkedPartInfo[];
  missing: readonly LinkedPartInfo[];
  /** Why the new states cannot be fetched here or now, or undefined. */
  blocked?: string | undefined;
  /** While the window does not allow it: a click says this instead, like the sign in the tree. */
  locked?: string | null | undefined;
  onLocked?: ((reason: string) => void) | undefined;
  onFetch: (component: string) => void;
  onFetchAll: () => void;
  /** A click on the line about missing files: what there is to say about one of them. */
  onMissing: (component: string) => void;
}

/** The quiet line at the bottom: nothing at all until something is known about a file. */
export function LinkedFilesNote({ newer, missing, blocked, locked = null, onLocked, onFetch, onFetchAll, onMissing }: LinkedFilesNoteProps) {
  const { t, language } = useI18n();
  const [open, setOpen] = useState<HTMLElement | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  if (newer.length === 0 && missing.length === 0) return null;
  const close = (focusBack: boolean): void => {
    setOpen(null);
    if (focusBack) button.current?.focus();
  };
  // A new state that lies only in the cloud is fetched on its own, so "all" counts the others.
  const all = newer.filter((p) => p.watch?.state === "newer").length;
  return (
    <span data-testid="status-linked-files" className="inline-flex items-center gap-3">
      {newer.length > 0 ? (
        <button
          ref={button}
          type="button"
          aria-haspopup="menu"
          aria-expanded={open !== null}
          onClick={(e) => (locked !== null ? onLocked?.(locked) : setOpen(open === null ? e.currentTarget : null))}
          data-testid="status-linked-newer"
          className={NOTE_BUTTON}
        >
          <span aria-hidden="true" className="flex text-[14px] text-primary">
            <Glyph name="linkedFileNew" />
          </span>
          {newer.length === 1 ? t("main.linkedPart.newerNoteOne") : t("main.linkedPart.newerNoteMany", { count: newer.length })}
        </button>
      ) : null}
      {missing.length > 0 ? (
        <button type="button" onClick={() => (locked !== null ? onLocked?.(locked) : onMissing(missing[0]!.component))} data-testid="status-linked-missing" className={NOTE_BUTTON}>
          <span aria-hidden="true" className="flex text-[14px] text-warning">
            <Glyph name="warning" />
          </span>
          {missing.length === 1 ? t("main.linkedPart.missingNoteOne") : t("main.linkedPart.missingNoteMany", { count: missing.length })}
        </button>
      ) : null}
      {open !== null && locked === null && newer.length > 0 ? (
        <FloatingMenu anchor={{ el: open }} label={t("main.linkedPart.newListLabel")} width={310} testId="linked-new-list" onClose={close}>
          {newer.map((part) => {
            const saved = savedText(t, language, part.watch);
            return (
              <MenuItem
                key={part.component}
                testId={`linked-new-${part.component}`}
                label={part.name}
                hint={blocked ?? (saved === null ? part.file : `${part.file} · ${saved}`)}
                disabled={blocked !== undefined}
                icon={
                  <span className="flex text-[16px] text-primary">
                    <Glyph name="linkedFileNew" />
                  </span>
                }
                onSelect={() => {
                  close(true);
                  onFetch(part.component);
                }}
              />
            );
          })}
          {all > 1 ? (
            <>
              <MenuSeparator />
              <MenuItem
                testId="linked-new-all"
                label={t("main.linkedPart.takeOverAll")}
                hint={blocked}
                disabled={blocked !== undefined}
                onSelect={() => {
                  close(true);
                  onFetchAll();
                }}
              />
            </>
          ) : null}
        </FloatingMenu>
      ) : null}
    </span>
  );
}
