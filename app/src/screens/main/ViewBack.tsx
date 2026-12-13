// "Zurück zu ...": the way back from a place the window showed after a dialog sent the user there (the parameter dialog: ParametersBack.tsx, the list of broken references:
// BrokenReferencesBack.tsx). The dialog closed and the window shows the place; this small control floats over the 3D view under the context badge, names the row the user
// came from and opens the dialog again with that row chosen. It goes away when it is used, when it is dismissed with its own close button, and when the dialog is opened any
// other way. Only the control takes the pointer; the view around it keeps its mouse. While it stands there, a dialog of a step opens below it (index.css, --back-clear), so
// nothing lies over it. Light and dark through the theme tokens. The test ids start with `testId` ("param-back": the group, "-button", "-context", "-dismiss").
import { useSyncExternalStore } from "react";
import { IconArrowLeft } from "../../ui/icons.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { BackStore } from "./view-back.ts";

const FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

export interface ViewBackProps<T> {
  store: BackStore<T>;
  testId: string;
  /** The words of the button and of the group ("Zurück zu „Parameter ändern“"). */
  label: string;
  /** The row the user came from, as the small text beside the button. */
  context: (jump: T) => string;
  dismissLabel: string;
  /** Opens the dialog again; the dialog's host clears the control when it opens. */
  onBack: (jump: T) => void;
}

export function ViewBack<T>({ store, testId, label, context, dismissLabel, onBack }: ViewBackProps<T>) {
  const jump = useSyncExternalStore(store.subscribe, store.get);
  if (!jump) return null;
  return (
    <div
      data-overlay=""
      data-back-control=""
      data-testid={testId}
      role="group"
      aria-label={label}
      className="absolute top-[calc(var(--view-top,0px)+var(--badge-clear,2.5rem))] left-3 flex items-stretch overflow-hidden rounded-ctl border border-line-strong bg-surface text-[12.5px] shadow-card"
    >
      <button
        type="button"
        data-testid={`${testId}-button`}
        onClick={() => onBack(jump)}
        className={cx("inline-flex h-8 cursor-pointer items-center gap-2 px-3 font-medium text-fg hover:bg-surface-2", FOCUS)}
      >
        <IconArrowLeft size={16} />
        {label}
      </button>
      <span data-testid={`${testId}-context`} className="flex items-center border-l border-line px-2.5 text-muted">
        {context(jump)}
      </span>
      <Tip label={dismissLabel} fixed align="end">
        <button
          type="button"
          data-testid={`${testId}-dismiss`}
          aria-label={dismissLabel}
          onClick={() => store.set(null)}
          className={cx("inline-grid h-8 w-8 cursor-pointer place-items-center border-l border-line text-[14px] text-muted hover:bg-surface-2 hover:text-fg", FOCUS)}
        >
          <Glyph name="close" strokeWidth={1.6} />
        </button>
      </Tip>
    </div>
  );
}
