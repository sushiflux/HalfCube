// The dialog "Physisches Material" in the frame of the function dialogs: the bodies or components that are selected, the list of materials (the document's
// own or the library's) with a search, the density of the chosen one and the mass the bodies get from it. OK makes the bodies of that material as one undo
// step and closes; Esc and "Abbrechen" change nothing. No preview in the model: the dialog is no step of the timeline, and the mass is worked out from
// the volumes the model already has.
//
// The selection is read live: choosing other bodies in the view or the tree while the dialog is open changes what it is for. While it is open it holds the
// dialog claim of the command workspace, so no function starts and undo waits; it lets go of the claim just before it runs its own command.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OPEN_MATERIAL_EVENT, type OpenMaterialRequest } from "../../commands/builtin-material.ts";
import { answerClaiming } from "../../commands/dialog-request.ts";
import { findMaterial, materialsOf } from "../../document/materials.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { massText } from "../../materials/physical.ts";
import { shippedLibrary } from "../../materials/shipped.ts";
import { FeatureDialog, FeatureDialogPanel, useEscapeToCancel, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { useDocument, useModelView } from "./hooks.ts";
import {
  choiceOf,
  currentMaterial,
  densityOfChoice,
  densityText,
  documentValue,
  massOfBodies,
  materialOptions,
  targetsOf,
  type MaterialSection,
  type TreeTarget,
} from "./material-model.ts";
import { commandErrorText } from "../../commands/common.ts";
import { linkedText } from "../../model/linked-text.ts";

export interface MaterialDialogProps {
  model: HalfCubeModelImpl;
  selection: readonly EntityRef[];
  tree: TreeTarget | null;
  onClearSelection: () => void;
  /** Ends the dialog: the claim is given back. */
  onClose: () => void;
  /** Lets go of the dialog claim so the command can run (a command answers busy while a dialog holds the claim). */
  beforeRun: () => void;
  /** Takes the claim again when the command failed and the dialog stays open. */
  afterFailedRun: () => void;
}

/** What went wrong at OK, in words of the dialog. */
type Failure = { kind: "target"; name: string } | { kind: "material" } | { kind: "other"; message: string };

export function MaterialDialog({ model, selection, tree, onClearSelection, onClose, beforeRun, afterFailedRun }: MaterialDialogProps) {
  const { t, language } = useI18n();
  const doc = useDocument(model);
  const view = useModelView(model);
  const library = useMemo(() => shippedLibrary(), []);
  const decimalComma = usesDecimalComma(language);
  const target = useMemo(() => targetsOf(doc, selection, tree), [doc, selection, tree]);

  // The start: the list of the document when it has materials, else the library; the material the bodies share is already chosen.
  const [section, setSection] = useState<MaterialSection>(() => (materialsOf(doc).length > 0 ? "document" : "library"));
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string>(() => {
    const now = currentMaterial(doc, targetsOf(doc, selection, tree).bodyIds);
    return now.kind === "single" ? documentValue(now.id) : "";
  });
  const [confirming, setConfirming] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const noneLabel = t("steps.material.none");
  const options = useMemo(
    () => materialOptions(doc, library, section, query, language, decimalComma, noneLabel, chosen),
    [doc, library, section, query, language, decimalComma, noneLabel, chosen],
  );

  // The volumes the model has built; a body it has not built (or a mesh that is not closed) has none, and then there is no mass.
  const volumes = useMemo(() => {
    const byId = new Map(view.bodies.filter((b) => !b.preview).map((b) => [b.id, b.volume] as const));
    return target.bodyIds.map((id) => byId.get(id));
  }, [view.bodies, target.bodyIds]);
  const density = chosen === "" ? undefined : densityOfChoice(doc, library, chosen);
  const grams = massOfBodies(volumes, density);
  const mixed = currentMaterial(doc, target.bodyIds).kind === "mixed";

  const confirm = async (): Promise<void> => {
    const choice = choiceOf(chosen);
    if (!choice || target.bodyIds.length === 0 || confirming) return;
    setConfirming(true);
    setFailure(null);
    beforeRun();
    try {
      const answer = await model.commands.run("body.setMaterial", {
        ...(target.targets.bodies.length > 0 ? { bodies: [...target.targets.bodies] } : {}),
        ...(target.targets.components.length > 0 ? { components: [...target.targets.components] } : {}),
        ...(choice.from === "document" ? { material: choice.id } : choice.from === "library" ? { library: choice.key } : {}),
        language,
      });
      if (answer.ok) {
        onClose();
        return;
      }
      afterFailedRun();
      const details = answer.error.details as { id?: string } | undefined;
      if (answer.error.code === "not_found" && details?.id !== undefined && findMaterial(doc, details.id) === undefined && choice.from === "document") setFailure({ kind: "material" });
      else if (answer.error.code === "not_found") setFailure({ kind: "target", name: details?.id ?? "" });
      else setFailure({ kind: "other", message: commandErrorText(t, answer.error) });
    } catch (error) {
      afterFailedRun();
      setFailure({ kind: "other", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setConfirming(false);
    }
  };

  const fields: FieldSpec[] = [
    {
      id: "bodies",
      type: "pick",
      kind: "body",
      label: t("steps.material.field.bodies"),
      chosen: target.names,
      emptyText: t("steps.material.pick.empty"),
      multiple: true,
      testId: "material-bodies",
      ...(target.names.length > 0 ? { onClear: onClearSelection } : {}),
    },
    {
      id: "list",
      type: "choice",
      label: t("steps.material.field.list"),
      ariaLabel: t("steps.material.list.ariaLabel"),
      value: section,
      onChange: (value) => setSection(value === "library" ? "library" : "document"),
      options: [
        { value: "document", label: t("steps.material.list.document"), testId: "material-list-document" },
        { value: "library", label: t("steps.material.list.library"), testId: "material-list-library" },
      ],
    },
    {
      id: "search",
      type: "text",
      label: t("steps.material.field.search"),
      ariaLabel: t("steps.material.searchAria"),
      placeholder: t("steps.material.searchPlaceholder"),
      value: query,
      onChange: setQuery,
      primary: true,
      testId: "material-search",
    },
    {
      id: "material",
      type: "select",
      label: t("steps.material.field.material"),
      ariaLabel: t("steps.material.field.material"),
      value: chosen,
      onChange: (value) => {
        setChosen(value);
        setFailure(null);
      },
      options: options.map((o) => ({ value: o.value, label: o.label, testId: `material-option-${o.value}` })),
      placeholder: t("steps.material.chosen"),
      typed: true,
      empty: { text: section === "document" && materialsOf(doc).length === 0 && query === "" ? t("steps.material.noDocumentMaterials") : t("steps.material.noMatches"), testId: "material-empty" },
      testId: "material-select",
    },
    {
      id: "density",
      type: "value",
      label: t("steps.material.field.density"),
      text: density === undefined ? t("steps.material.densityNone") : densityText(density, decimalComma),
      mono: true,
      testId: "material-density",
    },
    {
      id: "mass",
      type: "value",
      label: t("steps.material.field.mass"),
      text: massText(grams, { settings: doc.settings, decimalComma }),
      mono: true,
      tip: t("steps.material.massTip"),
      testId: "material-mass",
    },
  ];

  // A body of a part that comes from a file keeps its material: said before the button is pressed.
  const inFile = doc.links === undefined || target.bodyIds.length === 0 ? null : model.commands.linkedRefusal("body.setMaterial", { bodies: [...target.targets.bodies], components: [...target.targets.components] });
  const inFileText = inFile === null ? null : linkedText(t, inFile);
  const reserve = [
    t("steps.material.hint"),
    t("steps.material.hintNothing"),
    t("steps.material.hintMixed"),
    t("steps.material.hintNoVolume"),
    t("steps.material.failedTarget", { name: "Körper12" }),
    t("steps.material.failedMaterial"),
    ...(inFileText === null ? [] : [inFileText]),
  ];
  const message = failure
    ? {
        problem: true,
        text: failure.kind === "target" ? t("steps.material.failedTarget", { name: failure.name }) : failure.kind === "material" ? t("steps.material.failedMaterial") : failure.message,
      }
    : inFileText !== null
      ? { problem: true, text: inFileText }
      : target.bodyIds.length === 0
        ? { problem: false, text: t("steps.material.hintNothing") }
        : density !== undefined && grams === null
          ? { problem: false, text: t("steps.material.hintNoVolume") }
          : mixed && chosen === ""
            ? { problem: false, text: t("steps.material.hintMixed") }
            : { problem: false, text: t("steps.material.hint") };

  return (
    <FeatureDialogPanel id="material">
      <FeatureDialog
        id="material"
        title={t("steps.material.title")}
        glyph="fnMaterial"
        ariaLabel={t("steps.material.ariaLabel")}
        closeLabel={t("steps.material.close")}
        fields={fields}
        message={message}
        messageReserve={reserve}
        focusKey="material"
        canConfirm={target.bodyIds.length > 0 && choiceOf(chosen) !== null && inFile === null}
        confirming={confirming}
        onConfirm={confirm}
        onCancel={onClose}
        mode="create"
      />
    </FeatureDialogPanel>
  );
}

export interface MaterialHostProps {
  model: HalfCubeModelImpl;
  /** What is selected in the view. */
  selection: readonly EntityRef[];
  /** The row selected in the browser tree (a body or a component row stands for itself); null for none. */
  tree: TreeTarget | null;
  /** Empties the selection of the view (the "Leeren" button of the field "Körper"). */
  onClearSelection: () => void;
}

/** The dialog as the main window hosts it: opened by the toolbar entry and the command material.open, shown over the 3D view next to the other function dialogs. */
export function MaterialHost({ model, selection, tree, onClearSelection }: MaterialHostProps) {
  const [open, setOpen] = useState(false);
  const release = useRef<(() => void) | null>(null);

  const claim = useCallback((): boolean => {
    release.current = model.commands.workspace.claimDialog("material");
    return release.current !== null;
  }, [model]);
  const giveBack = useCallback(() => {
    release.current?.();
    release.current = null;
  }, []);
  const close = useCallback(() => {
    giveBack();
    setOpen(false);
  }, [giveBack]);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const request = (event as CustomEvent<OpenMaterialRequest>).detail;
      // Open already: nothing is left to do (the toolbar locks its entry while a dialog is open, so this only answers a command or a context menu).
      if (open) {
        request.handled = true;
        return;
      }
      // A dialog or a function (an extrusion) that holds the preview owns the document until it is confirmed or cancelled, and an open sketch owns the window's tools.
      if (answerClaiming(request, model.commands.workspace, claim)) setOpen(true);
    };
    window.addEventListener(OPEN_MATERIAL_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_MATERIAL_EVENT, onOpen);
  }, [model, open, claim]);

  // A sketch that is opened while the dialog is open (from elsewhere) ends the dialog; leaving the window gives the claim back.
  useEffect(() => {
    if (!open) return;
    const workspace = model.commands.workspace;
    return workspace.subscribe(() => {
      if (workspace.sketch !== null) close();
    });
  }, [open, model, close]);
  useEffect(() => giveBack, [giveBack]);
  useEscapeToCancel(open, close);

  if (!open) return null;
  return (
    <MaterialDialog
      model={model}
      selection={selection}
      tree={tree}
      onClearSelection={onClearSelection}
      onClose={close}
      beforeRun={giveBack}
      afterFailedRun={() => {
        if (release.current === null && !claim()) setOpen(false);
      }}
    />
  );
}
