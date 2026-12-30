// A picture for the sheet: a file, or one of the rendered pictures of the project. The file is made fit for a sheet the way a logo is and goes into the project.
import { useRef, useState } from "react";
import { renderedDay } from "../../../../drawing/by-hand/picture.ts";
import { useT } from "../../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import type { ProjectPicture } from "../../../../render/pictures.ts";
import { Button } from "../../../../ui/Button.tsx";
import { Dialog } from "../../../../ui/Dialog.tsx";
import { ErrorNotice } from "../../../../ui/ErrorNotice.tsx";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { usePictures } from "../../render/hooks.ts";
import { Thumb } from "../../render/PictureCanvas.tsx";
import { pictureName } from "../../render/picture-words.ts";
import { prepareLogo } from "../output/logo-file.ts";
import type { ByHand } from "./use-by-hand.ts";

interface Failure {
  readonly headline: string;
  readonly code: string;
  readonly detail?: string | undefined;
}

export function PictureDialog({ byHand, model, onClose }: { byHand: ByHand; model: HalfCubeModelImpl; onClose: () => void }) {
  const t = useT();
  const pictures = usePictures(model);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const take = async (bytes: () => Promise<Uint8Array>, made: string | null) => {
    setBusy(true);
    setFailure(null);
    try {
      const prepared = await prepareLogo(await bytes());
      if (!prepared.ok) return setFailure({ headline: t(`main.drawingSheetSetup.picture.${prepared.reason}`), code: "HC-DRAWING-PICTURE" });
      const taken = await model.surfacePictures.take(prepared.bytes);
      if (!taken.ok) return setFailure({ headline: t(`main.drawingSheetSetup.picture.${taken.code === "HC-SURFACE-001" ? "notAPicture" : taken.code === "HC-SURFACE-002" ? "failed" : "damaged"}`), code: taken.code });
      try {
        const why = await byHand.addPicture(taken.picture.checksum, made);
        if (why) setFailure({ headline: why, code: "HC-DRAWING-PICTURE" });
      } finally {
        taken.release();
      }
    } catch (error) {
      setFailure({ headline: t("main.drawingSheetSetup.picture.failed"), code: "HC-DRAWING-PICTURE", detail: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };
  const rendered = (picture: ProjectPicture) => void take(() => Promise.resolve(picture.bytes), renderedDay(picture.createdAt));

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("main.drawingSheetSetup.picture.title")}
      showClose
      closeTestId="sheet-picture-close"
      footer={
        <Button onClick={onClose} data-testid="sheet-picture-cancel">
          {t("common.cancel")}
        </Button>
      }
    >
      <div data-testid="sheet-picture-dialog" className="flex flex-col gap-3 text-[13px]">
        <div className="flex items-center gap-3">
          <Button loading={busy} icon={<Glyph name="plus" />} onClick={() => input.current?.click()} data-testid="sheet-picture-file">
            {t("main.drawingSheetSetup.picture.file")}
          </Button>
          <span className="text-muted">{t("main.drawingSheetSetup.picture.fileNote")}</span>
        </div>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,.png,.jpg,.jpeg"
          hidden
          data-testid="sheet-picture-input"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void take(async () => new Uint8Array(await file.arrayBuffer()), null);
          }}
        />
        <div className="h-px bg-line" />
        <h3 className="m-0 text-[12px] font-semibold text-muted">{t("main.drawingSheetSetup.picture.rendered")}</h3>
        {pictures.length === 0 ? (
          <p className="m-0 text-muted">{t("main.drawingSheetSetup.picture.none")}</p>
        ) : (
          <div className="grid max-h-[240px] grid-cols-4 gap-2 overflow-y-auto p-0.5">
            {pictures.map((picture) => (
              <button
                key={picture.checksum}
                type="button"
                disabled={busy}
                aria-label={pictureName(t, picture)}
                title={pictureName(t, picture)}
                data-testid="sheet-picture-rendered"
                onClick={() => rendered(picture)}
                className="grid h-20 cursor-pointer place-items-center rounded-ctl border border-line-strong p-1 hover:border-primary disabled:opacity-45"
              >
                <Thumb picture={picture} className="max-h-full max-w-full" />
              </button>
            ))}
          </div>
        )}
        <p className="m-0 text-muted">{t("main.drawingSheetSetup.picture.renderedNote")}</p>
        {failure ? <ErrorNotice headline={failure.headline} code={failure.code} details={failure.detail ? [{ kind: "code", text: failure.detail }] : []} data-testid="sheet-picture-failure" /> : null}
      </div>
    </Dialog>
  );
}
