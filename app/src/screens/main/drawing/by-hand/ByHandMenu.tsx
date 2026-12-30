// The list under the one button for everything drawn by hand, and the window for a picture it leads to. Mounted outside the sheet, beside its other menus.
import { useT } from "../../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import { FloatingMenu, MenuItem, MenuSeparator } from "../../../../ui/FloatingMenu.tsx";
import { Glyph, type GlyphName } from "../../../../ui/Glyph.tsx";
import { DatumIcon, SurfaceIcon, ToleranceIcon } from "../symbols/SymbolIcon.tsx";
import type { SymbolsEdit } from "../symbols/use-symbols.ts";
import { PictureDialog } from "./PictureDialog.tsx";
import type { ByHand, HandTool } from "./use-by-hand.ts";

/** The tool id of the button in the toolbar. */
export const BY_HAND_TOOL = "drawingByHand";

const ENTRIES: readonly (readonly [Exclude<HandTool, "sketch">, GlyphName])[] = [
  ["line", "toolLine"],
  ["rectangle", "toolRect"],
  ["circle", "toolCircle"],
  ["centre", "toolCenterline"],
  ["pitch", "pitchCircle"],
  ["chain", "dimension"],
  ["baseline", "dimensionsShown"],
  ["ordinate", "ordinateDimension"],
];

const SIGNS = ["frame", "datum", "surface"] as const;
const signIcon = (kind: (typeof SIGNS)[number]) => (kind === "frame" ? <ToleranceIcon sign="position" /> : kind === "datum" ? <DatumIcon /> : <SurfaceIcon symbol={{ process: "any" }} />);

export function ByHandMenu({ byHand, symbols, model, group = "marks" }: { byHand: ByHand; symbols: SymbolsEdit; model: HalfCubeModelImpl; group?: string }) {
  const t = useT();
  const testId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const button = byHand.menuOpen ? (testId(`tool-${BY_HAND_TOOL}`) ?? testId(`toolgroup-${group}-menu`)) : null;
  const entry = ([tool, glyph]: readonly [Exclude<HandTool, "sketch">, GlyphName]) => (
    <MenuItem
      key={tool}
      role="menuitemradio"
      checked={byHand.tool === tool}
      label={t(`main.drawingSheetSetup.hand.${tool}`)}
      hint={t(`main.drawingSheetSetup.hand.${tool}Note`)}
      icon={<Glyph name={glyph} />}
      testId={`drawing-hand-${tool}`}
      onSelect={() => byHand.toggleTool(tool)}
    />
  );
  return (
    <>
      {button ? (
        <FloatingMenu
          anchor={{ el: button }}
          label={t("main.drawingSheetSetup.hand.button")}
          width={300}
          testId="drawing-hand-menu"
          onClose={(focusBack) => {
            byHand.closeMenu();
            if (focusBack) button.focus();
          }}
        >
          <MenuItem
            role="menuitemradio"
            checked={byHand.tool === "sketch"}
            label={t("main.drawingSheetSketch.menu")}
            hint={t("main.drawingSheetSketch.menuNote")}
            icon={<Glyph name="pencil" />}
            testId="drawing-hand-sketch"
            onSelect={() => byHand.toggleTool("sketch")}
          />
          <MenuSeparator />
          {ENTRIES.map(entry)}
          <MenuSeparator />
          {SIGNS.map((kind) => (
            <MenuItem
              key={kind}
              label={t(`main.drawingSymbols.menu.${kind}`)}
              hint={t(`main.drawingSymbols.menu.${kind}Note`)}
              icon={signIcon(kind)}
              testId={`drawing-symbol-${kind}`}
              onSelect={() => {
                byHand.closeMenu();
                symbols.start(kind);
              }}
            />
          ))}
          <MenuSeparator />
          {entry(["mark", "revisionMark"])}
          <MenuItem label={t("main.drawingSheetSetup.hand.picture")} hint={t("main.drawingSheetSetup.hand.pictureNote")} icon={<Glyph name="camera" />} testId="drawing-hand-picture" onSelect={() => byHand.setPicking(true)} />
        </FloatingMenu>
      ) : null}
      {byHand.picking ? <PictureDialog byHand={byHand} model={model} onClose={() => byHand.setPicking(false)} /> : null}
    </>
  );
}
