// The title row of the main window: logo and wordmark (the loading screen's logo flies to this spot), the document tab and,
// on the right the search field of the command search (a click opens its list under the field), undo, redo and the gear that opens the settings dialog.
// Settings never live anywhere else.
import { aboutStore } from "../../about/state.ts";
import { FileMenu, type FileMenuProps } from "../../files/FileMenu.tsx";
import { PROJECT_FILE_EXTENSION } from "../../files/types.ts";
import { useT } from "../../i18n/runtime.ts";
import { SUPPORT_ENABLED } from "../../support/config.ts";
import { SupportButton } from "../../support/SupportButton.tsx";
import { Logo, Wordmark } from "../../ui/Brand.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { InfoButton } from "../../updates/InfoButton.tsx";
import { CommandSearchField } from "./search/CommandSearchField.tsx";
import type { SearchStore } from "./search/search-store.ts";

function BarButton({ label, glyph, onClick, disabled, testId, tip, pressed }: { label: string; glyph: "undo" | "redo" | "settings" | "book" | "help"; onClick: () => void; disabled?: boolean; testId: string; tip?: string; pressed?: boolean }) {
  return (
    <Tip label={tip ?? label} align="end">
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        aria-pressed={pressed}
        onClick={onClick}
        data-testid={testId}
        className={cx("inline-grid size-9 cursor-pointer place-items-center rounded-ctl text-[18px] hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent disabled:hover:text-muted", pressed ? "bg-primary-soft text-primary" : "text-muted hover:text-fg")}
      >
        <Glyph name={glyph} />
      </button>
    </Tip>
  );
}

export interface TitleBarProps {
  /** The logo is shown once the loading screen's logo has arrived. */
  arrived: boolean;
  /** The name of the document as the tab shows it: "Halter.hcube", or "Unbenannt" while it has no file. */
  documentName: string;
  /** The document has changes that are in no file. The dot has its room even while it is hidden, so nothing moves. */
  unsaved: boolean;
  /** The Datei menu; absent where there is no file service (the menu is then left out). */
  fileMenu?: FileMenuProps | undefined;
  canUndo: boolean;
  canRedo: boolean;
  /** Why undo is not available although a sketch is open (its own steps are used up); shown as the button's tooltip. */
  undoLimit?: string | undefined;
  onUndo: () => void;
  onRedo: () => void;
  onSettings: () => void;
  /** The manual panel beside the view is open (the book is shown as pressed). */
  helpOpen: boolean;
  /** What the book does: opens the manual at the section of what the reader is doing, or closes it again. */
  onHelp: () => void;
  /** What the question mark does: shows the hints of the view again (the live helper). */
  onHints: () => void;
  /** A dialog or a running command owns the screen: the hints wait, the question mark says so. */
  hintsWaiting: boolean;
  /** The state of the command search: its field sits left of undo. */
  search: SearchStore;
  /** The support button (support/config.ts decides; tests set it). */
  support?: boolean;
}

export function TitleBar({ arrived, documentName, unsaved, fileMenu, canUndo, canRedo, undoLimit, onUndo, onRedo, onSettings, helpOpen, onHelp, onHints, hintsWaiting, search, support = SUPPORT_ENABLED }: TitleBarProps) {
  const t = useT();
  // The extension is shown muted behind the name.
  const hasExtension = documentName.toLowerCase().endsWith(PROJECT_FILE_EXTENSION);
  const baseName = hasExtension ? documentName.slice(0, -PROJECT_FILE_EXTENSION.length) : documentName;
  return (
    <header className="relative z-20 flex h-10 flex-none items-stretch gap-3 border-b border-line bg-surface pl-3 pr-1.5" data-testid="titlebar">
      <div className="flex items-center gap-2.5">
        {/* The logo of the loading screen flies to this spot and is shown once it has arrived. */}
        <Logo size={24} source="small" data-handover-target="" className={cx(!arrived && "opacity-0")} />
        <Wordmark size={18} className={cx("transition-opacity duration-300", !arrived && "opacity-0")} />
      </div>
      {fileMenu ? <FileMenu {...fileMenu} /> : null}
      <div className="relative ml-1 flex items-center gap-2 border-x border-line bg-bg px-4 text-[13px] font-semibold" data-testid="document-tab" data-unsaved={unsaved}>
        {/* 710 px is what everything else in the bar needs at its narrowest (with the support button 38 px more): the name gives way before the bar is wider than the window. */}
        <span data-testid="document-name" className={cx("min-w-0 truncate", support ? "max-w-[max(60px,min(30vw,calc(100vw-748px)))]" : "max-w-[max(60px,min(30vw,calc(100vw-710px)))]")}>
          {baseName}
          {hasExtension ? <span className="font-medium text-muted">{PROJECT_FILE_EXTENSION}</span> : null}
        </span>
        {/* Always there, only hidden while the document is saved: the tab keeps its width. */}
        <span
          role={unsaved ? "img" : undefined}
          aria-label={unsaved ? t("files.tab.unsaved") : undefined}
          aria-hidden={unsaved ? undefined : true}
          data-testid="unsaved-dot"
          className={cx("size-1.5 flex-none rounded-full bg-muted", !unsaved && "invisible")}
        />
        <span aria-hidden="true" className="absolute right-0 -bottom-px left-0 h-0.5 bg-primary" />
      </div>
      <div className="flex-1" />
      <div className="flex min-w-0 items-center gap-0.5">
        <CommandSearchField store={search} className="mr-2" />
        <BarButton label={t("main.title.undo")} tip={!canUndo && undoLimit ? undoLimit : t("main.title.undo")} glyph="undo" onClick={onUndo} disabled={!canUndo} testId="undo" />
        <BarButton label={t("main.title.redo")} glyph="redo" onClick={onRedo} disabled={!canRedo} testId="redo" />
        <span aria-hidden="true" className="mx-1.5 h-5 w-px bg-line" />
        {/* The book opens the manual beside the view, the question mark shows the hints of the view again (both are one hint of the live helper). The "i" opens "About HalfCube" directly (a menu with a single entry would only cost a click); with an update it carries the mark of the update notice. */}
        <span className="flex items-center gap-0.5" data-hint="help">
          <BarButton label={t("main.help.button")} tip={t("main.help.buttonTip")} glyph="book" onClick={onHelp} pressed={helpOpen} testId="help-button" />
          <BarButton label={t("main.liveHelper.button")} tip={hintsWaiting ? t("main.liveHelper.buttonWaits") : t("main.liveHelper.buttonTip")} glyph="help" onClick={onHints} disabled={hintsWaiting} testId="hint-button" />
        </span>
        {support ? <SupportButton /> : null}
        <InfoButton onClick={() => aboutStore.open()} />
        <BarButton label={t("main.title.settings")} glyph="settings" onClick={onSettings} testId="settings-button" />
      </div>
    </header>
  );
}
