// The search field of the title bar (roadmap 1.3, E139, mockup variant 3): a click or the focus opens the list of the command search under it, and what is
// typed here is the text of the search. The list itself and the keys (arrows, Enter, Esc) are in CommandSearch.tsx; this is only the field. At rest it shows the
// key S, while the list is open Esc.
import { useT } from "../../../i18n/runtime.ts";
import { SEARCH_COMMAND } from "../../../keys/key-commands.ts";
import { keyLabelOf, useKeymap } from "../../../keys/keymap-runtime.ts";
import { cx } from "../../../ui/cx.ts";
import { KeyCap } from "../../../ui/KeyCap.tsx";
import { Glyph } from "../../../ui/Glyph.tsx";
import { SEARCH_LIST_ID, useSearchState, type SearchStore } from "./search-store.ts";

export function CommandSearchField({ store, className }: { store: SearchStore; className?: string }) {
  const t = useT();
  useKeymap();
  const searchKey = keyLabelOf(SEARCH_COMMAND);
  const state = useSearchState(store);
  const open = state.where?.kind === "field";
  return (
    <div
      data-search-field=""
      className={cx(
        "flex h-7 w-[260px] min-w-[140px] shrink items-center gap-2 rounded-ctl border border-line-strong bg-surface pr-1.5 pl-2 hover:border-muted focus-within:border-primary focus-within:shadow-[inset_0_0_0_1px_var(--c-primary)]",
        open && "border-primary shadow-[inset_0_0_0_1px_var(--c-primary)]",
        className,
      )}
    >
      <span aria-hidden="true" className="text-[16px] text-muted">
        <Glyph name="search" />
      </span>
      <input
        type="text"
        value={open ? state.query : ""}
        onFocus={(event) => store.openAtField(event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null)}
        onChange={(event) => store.setQuery(event.currentTarget.value)}
        placeholder={t("main.search.field")}
        aria-label={t("main.search.label")}
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? SEARCH_LIST_ID : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        data-testid="command-search-field"
        className="h-full min-w-0 flex-1 border-0 bg-transparent text-[13px] font-medium text-fg outline-none placeholder:font-normal placeholder:text-muted"
      />
      {/* The key that opens the search, from the key map (none when the user took it away). */}
      {open || searchKey !== "" ? <KeyCap aria-hidden="true">{open ? t("main.search.keyEsc") : searchKey}</KeyCap> : null}
    </div>
  );
}
