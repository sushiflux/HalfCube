// The logo of one drawing, apart from the own logo of the settings: it goes into the project file with the drawing.
import { useT } from "../../../../i18n/runtime.ts";
import type { HalfCubeDocument } from "../../../../document/types.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import { commandErrorWords } from "../../../../commands/common.ts";
import { Button } from "../../../../ui/Button.tsx";
import { Dialog } from "../../../../ui/Dialog.tsx";
import { LogoPicker, type LogoFailure } from "./LogoPicker.tsx";

export function LogoDialog({ model, doc, drawingId, sheetId, picture, onClose }: { model: HalfCubeModelImpl; doc: HalfCubeDocument; drawingId: string; sheetId?: string | undefined; picture: (checksum: string) => Uint8Array | undefined; onClose: () => void }) {
  const t = useT();
  const drawing = doc.drawings?.find((d) => d.id === drawingId);
  // The one in the title block that is shown; a new one goes on every sheet of the drawing.
  const logo = (drawing?.sheets.find((s) => s.id === sheetId) ?? drawing?.sheets[0])?.title.logo;
  const bytes = logo ? (picture(logo.checksum) ?? null) : null;

  const set = async (checksum: string | null): Promise<LogoFailure | null> => {
    const answer = await model.commands.run("drawing.setLogo", { id: drawingId, logo: checksum }, { source: "ui" });
    if (answer.ok) return null;
    return { headline: commandErrorWords(t, answer.error) ?? t("main.drawingOutput.logo.failed"), code: "HC-DRAWING-LOGO", detail: answer.error.message };
  };
  const choose = async (file: Uint8Array): Promise<LogoFailure | null> => {
    const taken = await model.surfacePictures.take(file);
    if (!taken.ok) return { headline: t(taken.code === "HC-SURFACE-001" ? "main.drawingOutput.logo.notAPicture" : taken.code === "HC-SURFACE-002" ? "main.drawingOutput.logo.failed" : "main.drawingOutput.logo.damaged"), code: taken.code };
    try {
      return await set(taken.picture.checksum);
    } finally {
      taken.release();
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("main.drawingOutput.logo.title", { name: drawing?.name ?? "" })}
      showClose
      closeTestId="drawing-logo-close"
      footer={
        <Button onClick={onClose} data-testid="drawing-logo-done">
          {t("common.close")}
        </Button>
      }
    >
      <div data-testid="drawing-logo-dialog">
        <p className="mb-3 text-[13px] text-muted">{t("main.drawingOutput.logo.text")}</p>
        <LogoPicker bytes={bytes} onChoose={choose} onRemove={() => set(null)} disabled={!drawing} testId="drawing-logo" />
      </div>
    </Dialog>
  );
}
