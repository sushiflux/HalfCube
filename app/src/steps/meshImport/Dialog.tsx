// The dialog "insert mesh": the file with what is in it, the unit its numbers are meant in, the size that gives, and where it lies. The fields are data for
// the shared frame (ui/feature-dialog); every row has its room from the start, so nothing moves when a message or another file comes.
import { useMemo } from "react";
import { lengthNumberText } from "../../document/display.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { localeOf, usesDecimalComma } from "../../i18n/registry.ts";
import { fieldErrorText } from "../../model/index.ts";
import { unitName, unitShort } from "../../screens/main/unit-labels.ts";
import { FeatureDialog, FeatureDialogPanel, type DialogMessage, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { failedProblem } from "../common/reference-problem.ts";
import { useNewComponent } from "../common/use-new-component.ts";
import type { MeshImportCommand, MeshImportState } from "./command.ts";
import { fieldPath } from "./form.ts";
import { failureReserve, failureText, messageReserve, shortName } from "./messages.ts";
import { MESH_AXES, MESH_GLYPH, MESH_UNITS, MM_PER_UNIT, sizeOf, type MeshAxis, type MeshUnit } from "./spec.ts";

export interface MeshImportPanelProps {
  command: MeshImportCommand;
  state: MeshImportState;
  doc: HalfCubeDocument;
}

const AXIS_KEY: Readonly<Record<MeshAxis, "placeX" | "placeY" | "placeZ">> = { x: "placeX", y: "placeY", z: "placeZ" };

export function MeshImportPanel({ command, state, doc }: MeshImportPanelProps) {
  const { t, language } = useI18n();
  const newComponent = useNewComponent({ featureId: state.featureId, mode: state.mode, makesBody: true });
  const comma = usesDecimalComma(language);
  const { failure, facts, featureId } = state;
  const notice = useMemo(() => (failure ? failureText(t, language, failure, doc) : null), [t, language, failure, doc]);
  const number = (n: number) => new Intl.NumberFormat(localeOf(language)).format(n);
  const unit = unitShort(t, doc.settings.lengthUnit);

  // The engine has no mesh for the step and neither has the program: the file is lost and has to be chosen again.
  const lost = failedProblem(failure)?.code === "mesh_missing" && facts === null;
  const formatWord = state.format.toUpperCase();
  const fileText = state.fileName !== null ? shortName(state.fileName) : t("steps.meshImport.fileOfStep", { format: formatWord });
  const size = facts ? `${sizeOf(facts.bbox, MM_PER_UNIT[state.unit]).map((mm) => lengthNumberText(mm, doc.settings, comma)).join(" × ")} ${unit}` : t("steps.meshImport.unknown");
  const content = facts ? t(facts.closed ? "steps.meshImport.contentClosed" : "steps.meshImport.contentOpen", { n: number(facts.triangleCount) }) : t("steps.meshImport.unknown");

  const firstError = state.errors[0];
  const problem = firstError ? fieldErrorText(t, firstError.parse, "length", comma) : state.invalid;
  const message: DialogMessage = {
    text:
      problem ??
      (state.choosingFile
        ? t("steps.meshImport.reading")
        : state.unitGuessed
          ? t("steps.meshImport.unitGuessed", { unit: unitName(t, state.unit) })
          : t(facts && !facts.closed ? "steps.meshImport.hintOpen" : "steps.meshImport.hint")),
    problem: problem !== null,
  };

  const placeField = (axis: MeshAxis): FieldSpec => ({
    type: "length",
    id: axis,
    label: t(`steps.meshImport.${AXIS_KEY[axis]}`),
    value: state.form.texts[axis],
    onChange: (text) => command.setText(axis, text),
    unit,
    ariaLabel: t(`steps.meshImport.${AXIS_KEY[axis]}`),
    invalid: state.errors.some((e) => e.key === axis),
    tip: t("steps.meshImport.placeTip"),
    names: { sign: "any", settings: doc.settings, decimalComma: comma, scope: documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, fieldPath(axis))) },
    primary: axis === "x",
    testId: `mesh-import-${axis}`,
    decimal: comma ? "comma" : "point",
  });

  const fields: FieldSpec[] = [
    {
      type: "pick",
      id: "file",
      label: t("steps.meshImport.file"),
      kind: "body",
      glyph: MESH_GLYPH,
      chosen: [fileText],
      emptyText: "",
      tip: state.fileName !== null ? t("steps.meshImport.fileTip", { name: state.fileName }) : t("steps.meshImport.fileOfStepTip"),
      testId: "mesh-import-file",
      ...(lost
        ? { lost: { onRepick: () => void command.chooseFile(), text: t("steps.meshImport.fileLost"), label: t("steps.meshImport.fileLostShort"), tip: t("steps.meshImport.fileLost"), kind: "lost" as const } }
        : {
            trailing: (
              <button
                type="button"
                onClick={() => void command.chooseFile()}
                disabled={state.choosingFile || state.confirming}
                data-testid="mesh-import-other-file"
                className="inline-flex h-7 cursor-pointer items-center rounded-ctl px-1 text-[12px] font-medium whitespace-nowrap text-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45"
              >
                {t("steps.meshImport.otherFile")}
              </button>
            ),
          }),
    },
    { type: "value", id: "content", label: t("steps.meshImport.content"), text: content, tip: t("steps.meshImport.contentTip"), testId: "mesh-import-content" },
    {
      type: "select",
      id: "unit",
      label: t("steps.meshImport.unit"),
      ariaLabel: t("steps.meshImport.unit"),
      value: state.unit,
      onChange: (value) => command.setUnit(value as MeshUnit),
      options: MESH_UNITS.map((u) => ({ value: u, label: u === state.unit && state.unitGuessed ? t("steps.meshImport.unitGuess", { unit: unitName(t, u) }) : unitName(t, u), testId: `mesh-import-unit-${u}` })),
      tip: t("steps.meshImport.unitTip"),
      testId: "mesh-import-unit",
    },
    { type: "value", id: "size", label: t("steps.meshImport.size"), text: size, mono: true, tip: t("steps.meshImport.sizeTip"), testId: "mesh-import-size" },
    ...MESH_AXES.map(placeField),
  ];

  return (
    <FeatureDialogPanel id="mesh-import" failure={notice} failureReserve={failureReserve(t)}>
      <FeatureDialog
        id="mesh-import"
        title={t("steps.meshImport.title")}
        glyph={MESH_GLYPH}
        ariaLabel={t("steps.meshImport.title")}
        closeLabel={t("steps.meshImport.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t, comma)}
        newComponent={newComponent}
        focusKey={featureId ?? ""}
        canConfirm={state.errors.length === 0 && state.invalid === null && !lost && !state.choosingFile && !state.confirming}
        confirming={state.confirming}
        pending={state.pending || state.choosingFile}
        mode={state.mode}
        onConfirm={() => command.confirm()}
        onCancel={() => command.cancel()}
      />
    </FeatureDialogPanel>
  );
}
