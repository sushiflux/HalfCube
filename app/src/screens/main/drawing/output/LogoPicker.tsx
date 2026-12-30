// The logo with its preview and the two buttons "choose" and "remove". Used by the settings (the own logo) and by the window of one drawing.
import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../../i18n/runtime.ts";
import { Button } from "../../../../ui/Button.tsx";
import { ErrorNotice } from "../../../../ui/ErrorNotice.tsx";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { prepareLogo } from "./logo-file.ts";

export interface LogoFailure {
  readonly headline: string;
  readonly code: string;
  readonly detail?: string | undefined;
}

export interface LogoPickerProps {
  /** The bytes of the logo there is, or null. */
  bytes: Uint8Array | null;
  /** Takes over a chosen picture, already within the limits; answers why it could not. */
  onChoose: (bytes: Uint8Array) => Promise<LogoFailure | null>;
  onRemove: () => Promise<LogoFailure | null>;
  disabled?: boolean;
  testId: string;
}

/** The picture as an address the page can show, let go again with the picture. */
function useAddress(bytes: Uint8Array | null): string | null {
  const address = useMemo(() => (bytes ? URL.createObjectURL(new Blob([bytes.slice()])) : null), [bytes]);
  useEffect(
    () => () => {
      if (address) URL.revokeObjectURL(address);
    },
    [address],
  );
  return address;
}

export function LogoPicker({ bytes, onChoose, onRemove, disabled = false, testId }: LogoPickerProps) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<LogoFailure | null>(null);
  const address = useAddress(bytes);
  const words = (key: "notAPicture" | "damaged") => t(`main.drawingOutput.logo.${key}`);

  const take = async (file: File) => {
    setBusy(true);
    setFailure(null);
    try {
      const prepared = await prepareLogo(new Uint8Array(await file.arrayBuffer()));
      if (!prepared.ok) return setFailure({ headline: words(prepared.reason), code: "HC-DRAWING-LOGO" });
      setFailure(await onChoose(prepared.bytes));
    } catch (error) {
      setFailure({ headline: t("main.drawingOutput.logo.failed"), code: "HC-DRAWING-LOGO", detail: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid={testId}>
      <div className="flex flex-wrap items-center gap-3">
        {/* The paper of the sheet is white in every theme, so the logo is shown on white. */}
        <div className="grid h-[88px] w-[132px] flex-none place-items-center rounded-ctl border border-line-strong p-2" style={{ background: "#fff" }} data-testid={`${testId}-preview`} data-empty={bytes ? undefined : ""}>
          {address ? <img src={address} alt={t("main.drawingOutput.logo.alt")} className="max-h-full max-w-full object-contain" /> : <span className="text-[12px] text-[#5b6470]">{t("main.drawingOutput.logo.none")}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button loading={busy} disabled={disabled} icon={<Glyph name="plus" />} onClick={() => input.current?.click()} data-testid={`${testId}-choose`}>
            {t("main.drawingOutput.logo.choose")}
          </Button>
          <Button disabled={disabled || busy || !bytes} icon={<Glyph name="trash" />} onClick={() => void onRemove().then(setFailure)} data-testid={`${testId}-remove`}>
            {t("main.drawingOutput.logo.remove")}
          </Button>
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,.png,.jpg,.jpeg"
        hidden
        data-testid={`${testId}-file`}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void take(file);
        }}
      />
      {failure ? <ErrorNotice className="mt-2" headline={failure.headline} code={failure.code} details={failure.detail ? [{ kind: "code", text: failure.detail }] : []} data-testid={`${testId}-failure`} /> : null}
    </div>
  );
}
