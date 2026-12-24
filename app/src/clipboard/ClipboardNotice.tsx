// The calm notice over the view that says why nothing was copied or pasted (calm and laid over the view; nothing moves). It floats over the
// bottom of the 3D view, above the navigation bar, takes no room in the layout and no mouse events, and goes by itself (use-clipboard.ts). Existing look of the
// view's hints (EngineBusyNotice); a refusal is no error screen. After a part was put in it has the part's name in front and says whom a change reaches.
import { cx } from "../ui/cx.ts";
import type { ClipboardNotice as Notice } from "./use-clipboard.ts";

export function ClipboardNotice({ notice }: { notice: Notice | null }) {
  if (!notice) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-overlay=""
      data-testid="clipboard-notice"
      className={cx(
        "pointer-events-none absolute bottom-[4.5rem] left-1/2 z-[3] max-w-[min(34rem,calc(100%-2rem))] -translate-x-1/2 overflow-hidden rounded-ctl border border-line-strong bg-surface px-3 py-2 text-[12.5px] shadow-card",
        notice.name !== undefined && "pl-4 [overflow-wrap:anywhere]",
      )}
    >
      {notice.name !== undefined ? (
        <>
          <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />
          <b className="font-semibold">{notice.name}</b>
          <span className="text-muted"> · </span>
        </>
      ) : null}
      {notice.text}
    </div>
  );
}
