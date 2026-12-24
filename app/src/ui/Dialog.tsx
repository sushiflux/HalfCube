import { useId, type ReactNode, type RefObject } from "react";
import { useT } from "../i18n/runtime.ts";
import { CornerTabHeader } from "./CornerTabFrame.tsx";
import { cx } from "./cx.ts";
import { Modal } from "./Modal.tsx";
import { ScrollArea } from "./ScrollArea.tsx";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Buttons, right-aligned. The main action of the dialog is the only filled one. */
  footer?: ReactNode;
  /** Shows the close button as the corner tab of the header (X). Dialogs that ask a question leave it out and use their buttons. */
  showClose?: boolean;
  /** The test id of the corner tab. */
  closeTestId?: string;
  role?: "dialog" | "alertdialog";
  /**
   * The width. "page": one fixed size (about 1000 x 800, smaller only when the window is smaller) for a dialog with pages that must not jump when
   * the page changes (the settings dialog); its body does not scroll as a whole, the content fills the height and scrolls its own parts.
   */
  size?: "sm" | "md" | "wide" | "lg" | "xl" | "xxl" | "page";
  initialFocus?: RefObject<HTMLElement | null>;
  closeOnBackdrop?: boolean;
  /** Text the dialog is about, for screen readers (alertdialog). */
  describedById?: string;
}

const widths = {
  sm: "w-[420px]",
  md: "w-[520px]",
  wide: "w-[600px]",
  lg: "w-[680px]",
  xl: "w-[980px]",
  // xl plus a fixed side panel of 200 px (the parameter dialog with "Wird benutzt von"); never wider than the window.
  xxl: "w-[min(1180px,calc(100vw-32px))]",
  // The panel stands 5 vh (at most 40 px) from the top (Modal "compact"), so the same room is kept below it.
  page: "w-[min(1000px,calc(100vw-32px))] h-[min(800px,calc(100vh-min(10vh,80px)))]",
} as const;

/** The one dialog of the app: own overlay, title, scrolling body, footer. Never window.confirm/alert/prompt. */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  showClose = false,
  closeTestId,
  role = "dialog",
  size = "md",
  initialFocus,
  closeOnBackdrop = true,
  describedById,
}: DialogProps) {
  const t = useT();
  const titleId = useId();
  return (
    <Modal
      open={open}
      onClose={onClose}
      role={role}
      aria-labelledby={titleId}
      aria-describedby={describedById}
      initialFocus={initialFocus}
      closeOnBackdrop={closeOnBackdrop}
      top={size === "page" ? "compact" : "default"}
      className={cx("flex flex-col rounded-card border border-line bg-surface text-fg shadow-dialog", widths[size])}
    >
      {showClose ? (
        <CornerTabHeader action={{ kind: "close", label: t("common.closeWindow", { name: title }), onClick: onClose, testId: closeTestId }} contentClassName="py-3 pl-5 pr-3">
          <h2 id={titleId} className="min-w-0 text-base leading-snug font-semibold [overflow-wrap:anywhere]">
            {title}
          </h2>
        </CornerTabHeader>
      ) : (
        // A question has no corner tab; its header has the same height and line as every other window.
        <div className="flex min-h-12 flex-none items-center border-b border-line px-5 py-3" data-dialog-header="">
          <h2 id={titleId} className="min-w-0 flex-1 text-base leading-snug font-semibold [overflow-wrap:anywhere]">
            {title}
          </h2>
        </div>
      )}
      {size === "page" ? (
        <div className="flex min-h-0 flex-1 flex-col px-5 pt-3 text-sm leading-relaxed">{children}</div>
      ) : (
        <ScrollArea className="px-5 pt-3 pb-2" viewportClassName={cx("text-sm leading-relaxed", size === "xl" || size === "xxl" ? "max-h-[min(66vh,600px)]" : "max-h-[min(60vh,480px)]")}>
          {children}
        </ScrollArea>
      )}
      {footer ? <div className="flex flex-wrap items-center justify-end gap-2 px-5 pt-3 pb-4">{footer}</div> : <div className="h-3" />}
    </Modal>
  );
}
