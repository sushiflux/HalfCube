import { useT } from "../i18n/runtime.ts";
import { Button, type ButtonVariant } from "./Button.tsx";
import { useCopy } from "./clipboard.ts";
import { cx } from "./cx.ts";
import { IconAlert, IconCopy } from "./icons.tsx";
import { Glyph } from "./Glyph.tsx";

/**
 * "Copy" button with a short "Copied" confirmation. All three labels take room in the same grid cell, so the
 * confirmation never changes the width and nothing moves.
 */
export function CopyButton({
  getText,
  variant = "neutral",
  className,
  label,
  size,
  disabled,
}: {
  getText: () => string;
  /** The idle label, when "Copy" is not specific enough ("Copy version"). */
  label?: string;
  size?: "sm" | "md" | "lg";
  variant?: ButtonVariant;
  className?: string;
  /** There is nothing to copy yet. */
  disabled?: boolean;
}) {
  const t = useT();
  const { state, copy } = useCopy(getText);
  const labels = [
    { id: "idle", icon: <IconCopy />, text: label ?? t("common.copy") },
    { id: "copied", icon: <Glyph name="check" />, text: t("common.copied") },
    { id: "failed", icon: <IconAlert />, text: t("common.copyFailed") },
  ] as const;
  return (
    <>
      <Button variant={variant} size={size} onClick={copy} disabled={disabled} className={className} data-copy-state={state}>
        <span className="inline-grid">
          {labels.map((label) => (
            <span
              key={label.id}
              className={cx("col-start-1 row-start-1 inline-flex items-center gap-2", state !== label.id && "invisible")}
              aria-hidden={state !== label.id}
            >
              <span className="inline-flex text-base">{label.icon}</span>
              {label.text}
            </span>
          ))}
        </span>
      </Button>
      <span className="sr-only" role="status">
        {state === "copied" ? t("common.copied") : state === "failed" ? t("common.copyFailed") : ""}
      </span>
    </>
  );
}
