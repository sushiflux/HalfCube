// What can be done with a finished picture: save it as a PNG file, copy it, delete it (after a question, because undo does not bring it back).
import { suggestedFileName } from "../../../export/export-file.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { getDesktopBridge } from "../../../platform.ts";
import type { ProjectPicture } from "../../../render/pictures.ts";
import { useConfirm } from "../../../ui/Confirm.tsx";
import { failureText } from "../export-model.ts";
import { useReportFailure, type Failure } from "../report.tsx";
import type { StatusMessage } from "../use-status-line.ts";
import { pictureName } from "./picture-words.ts";

export interface PictureActions {
  save: (picture: ProjectPicture) => Promise<void>;
  copy: (picture: ProjectPicture) => Promise<boolean>;
  /** True when it was deleted. */
  remove: (picture: ProjectPicture) => Promise<boolean>;
}

export function usePictureActions(model: HalfCubeModelImpl, show: (message: StatusMessage) => void): PictureActions {
  const { t, language } = useI18n();
  const confirm = useConfirm();
  const report = useReportFailure();
  const failed = (failure: Parameters<typeof failureText>[2]): Promise<void> => {
    const { code, headline, details } = failureText(t, language, failure);
    return report({ code, title: headline, text: details.map((d) => d.text).join("\n") } satisfies Failure);
  };
  return {
    save: async (picture) => {
      const bridge = getDesktopBridge()?.exporter;
      if (!bridge) return show({ text: t("main.render.saveUnavailable"), tone: "warning" });
      let result;
      try {
        result = await bridge.save({
          format: "png",
          bytes: picture.bytes,
          suggestedName: suggestedFileName(model.document.getSnapshot(), t("main.render.fileKind"), ".png"),
          labels: { title: t("main.render.saveTitle"), filterName: t("main.render.filterName") },
        });
      } catch (error) {
        return failed({ code: "HC-EXPORT-006", cause: "other", message: error instanceof Error ? error.message : String(error) });
      }
      if (result.kind === "saved") show({ text: t("main.render.saved", { name: result.displayName }), tone: "info" });
      else if (result.kind === "error") await failed(result.error);
    },
    copy: async (picture) => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([picture.bytes], { type: "image/png" }) })]);
        return true;
      } catch (error) {
        console.warn("The picture could not be copied:", error);
        return false;
      }
    },
    remove: async (picture) => {
      const yes = await confirm({ title: t("main.render.deleteTitle"), message: t("main.render.deleteText", { name: pictureName(t, picture) }), confirmLabel: t("main.render.deleteConfirm"), tone: "destructive" });
      if (!yes) return false;
      const answer = await model.commands.run("render.image.delete", { image: picture.checksum }, { source: "ui" });
      return answer.ok;
    },
  };
}
