// The dialog "Darstellung" in the frame of the function dialogs: the bodies, components or faces that are selected, the list of appearances (the document's
// own or the library's) with a search, and under it the large preview of the chosen one. The model shows the chosen appearance while the dialog is open
// (the document is not changed); OK makes the target drawn with it as one undo step and closes; Esc and "Abbrechen" discard it.
//
// The selection is read live: choosing other bodies or faces while the dialog is open changes what it is for (the preview follows). While it is open it
// holds the dialog claim of the command workspace, so no function starts and undo waits; it lets go of the claim just before it runs its own command.
//
// AppearanceHost is what the main window mounts once. It also applies the appearances of the document to the 3D view at all times (the dialog or not), so
// the colours of bodies follow the document, undo and redo, and every view of a multiple-view layout.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OPEN_APPEARANCE_EVENT, type OpenAppearanceRequest } from "../../commands/builtin-appearance.ts";
import { answerClaiming } from "../../commands/dialog-request.ts";
import { findAppearance } from "../../document/materials.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { shippedLibrary } from "../../materials/shipped.ts";
import type { BallLook } from "../../materials/appearance.ts";
import { FeatureDialog, FeatureDialogPanel, useEscapeToCancel, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import type { EntityRef, Viewport } from "../../viewport/types.ts";
import {
  appearanceGroups,
  choiceOf,
  currentChoice,
  ballOfChoice,
  currentBallOfTarget,
  looksForView,
  lookOfChoice,
  nameOfChoice,
  NO_APPEARANCE,
  previewedDocument,
  targetCount,
  targetOfAppearance,
  type PreviewedChoice,
} from "./appearance-model.ts";
import { AppearanceList, type PreviewFrom } from "./AppearanceList.tsx";
import { useDocument, useModelView } from "./hooks.ts";
import { commandErrorText } from "../../commands/common.ts";
import { linkedText } from "../../model/linked-text.ts";
import type { TreeTarget } from "./material-model.ts";

interface AppearanceDialogProps {
  model: HalfCubeModelImpl;
  selection: readonly EntityRef[];
  tree: TreeTarget | null;
  onClearSelection: () => void;
  /** Tells the host what to show in the model while the dialog is open (null: the document's own look). */
  onPreview: (choice: PreviewedChoice | null) => void;
  /** Ends the dialog: the claim is given back. */
  onClose: () => void;
  /** Lets go of the dialog claim so the command can run (a command answers busy while a dialog holds the claim). */
  beforeRun: () => void;
  /** Takes the claim again when the command failed and the dialog stays open. */
  afterFailedRun: () => void;
}

/** What went wrong at OK, in words of the dialog. */
type Failure = { kind: "target"; name: string } | { kind: "appearance" } | { kind: "other"; message: string };

function AppearanceDialog({ model, selection, tree, onClearSelection, onPreview, onClose, beforeRun, afterFailedRun }: AppearanceDialogProps) {
  const { t, language } = useI18n();
  const doc = useDocument(model);
  const view = useModelView(model);
  const library = useMemo(() => shippedLibrary(), []);
  const target = useMemo(() => targetOfAppearance(doc, selection, tree, view.bodies), [doc, selection, tree, view.bodies]);

  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string>(() => currentChoice(doc, targetOfAppearance(doc, selection, tree, view.bodies)));
  const [confirming, setConfirming] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const groups = useMemo(() => appearanceGroups(doc, library, query, language), [doc, library, query, language]);
  const chosenLook = useMemo(() => lookOfChoice(doc, library, chosen), [doc, library, chosen]);
  const noneChosen = chosen === NO_APPEARANCE;

  // What the model shows: the chosen row's values, or what the target is drawn with once its own appearance is taken away.
  const previewed: PreviewedChoice | null = useMemo(() => (noneChosen ? "none" : chosenLook), [noneChosen, chosenLook]);
  useEffect(() => {
    onPreview(previewed);
  }, [previewed, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);

  // The preview ball of "none": what the target is drawn with then (its material's appearance), else the empty ring.
  const afterNone: BallLook | null = useMemo(
    () => (noneChosen ? currentBallOfTarget(previewedDocument(doc, target, "none"), target, view.bodies) : null),
    [noneChosen, doc, target, view.bodies],
  );
  const chosenBall = useMemo(() => ballOfChoice(doc, library, chosen), [doc, library, chosen]);
  const ballLook = noneChosen ? afterNone : chosenBall;
  const ballName = noneChosen ? t("steps.appearance.none") : chosen === "" ? null : nameOfChoice(doc, library, chosen, language) || null;
  // Where the chosen row comes from: the line at the head of the preview.
  const chosenOwn = chosen.startsWith("doc:") && findAppearance(doc, chosen.slice(4))?.source === "custom";
  const previewFrom: PreviewFrom = noneChosen ? "none" : chosen.startsWith("lib:") ? "library" : chosen === "" ? "nothing" : chosenOwn ? "own" : "document";
  const mixed = target.mode === "bodies" && currentChoice(doc, target) === "" && targetCount(target) > 1;

  const confirm = async (): Promise<void> => {
    const choice = choiceOf(chosen);
    if (!choice || targetCount(target) === 0 || confirming) return;
    setConfirming(true);
    setFailure(null);
    beforeRun();
    try {
      const answer = await model.commands.run("body.setAppearance", {
        ...(target.mode === "faces"
          ? { bodies: [target.bodyId], faces: [...target.faces] }
          : {
              ...(target.targets.bodies.length > 0 ? { bodies: [...target.targets.bodies] } : {}),
              ...(target.targets.components.length > 0 ? { components: [...target.targets.components] } : {}),
            }),
        ...(choice.from === "document" ? { appearance: choice.id } : choice.from === "library" ? { library: choice.key } : {}),
        language,
      });
      if (answer.ok) {
        onClose();
        return;
      }
      afterFailedRun();
      const details = answer.error.details as { id?: string } | undefined;
      if (answer.error.code === "not_found" && details?.id !== undefined && choice.from === "document" && details.id === choice.id) setFailure({ kind: "appearance" });
      else if (answer.error.code === "not_found") setFailure({ kind: "target", name: details?.id ?? "" });
      else setFailure({ kind: "other", message: commandErrorText(t, answer.error) });
    } catch (error) {
      afterFailedRun();
      setFailure({ kind: "other", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setConfirming(false);
    }
  };

  const targetNames =
    target.mode === "faces"
      ? [target.faces.length === 1 ? t("steps.appearance.facesOne", { name: target.bodyName }) : t("steps.appearance.facesMany", { count: target.faces.length, name: target.bodyName })]
      : target.names;
  const fields: FieldSpec[] = [
    {
      id: "target",
      type: "pick",
      kind: target.mode === "faces" ? "face" : "body",
      label: t(target.mode === "faces" ? "steps.appearance.field.targetFaces" : "steps.appearance.field.target"),
      chosen: targetNames,
      emptyText: t("steps.appearance.pick.empty"),
      multiple: true,
      testId: "appearance-target",
      ...(targetNames.length > 0 ? { onClear: onClearSelection } : {}),
    },
    {
      id: "search",
      type: "text",
      label: t("steps.appearance.field.search"),
      ariaLabel: t("steps.appearance.searchAria"),
      placeholder: t("steps.appearance.searchPlaceholder"),
      value: query,
      onChange: setQuery,
      primary: true,
      testId: "appearance-search",
    },
  ];

  // A part that comes from a file keeps its colours: said before the button is pressed.
  const inFile =
    doc.links === undefined || targetCount(target) === 0
      ? null
      : model.commands.linkedRefusal("body.setAppearance", target.mode === "faces" ? { bodies: [target.bodyId], faces: [...target.faces] } : { bodies: [...target.targets.bodies], components: [...target.targets.components] });
  const inFileText = inFile === null ? null : linkedText(t, inFile);

  // The message stands in the footer beside the buttons (no gap between search and list): the texts are short, and while all is well it is empty (the model already shows the choice, OK keeps it).
  const reserve = [
    t("steps.appearance.hintNothing"),
    t("steps.appearance.hintMixed"),
    t("steps.appearance.hintFaces"),
    t("steps.appearance.failedTarget", { name: "Körper12" }),
    t("steps.appearance.failedAppearance"),
    ...(inFileText === null ? [] : [inFileText]),
  ];
  const message = failure
    ? {
        problem: true,
        text: failure.kind === "target" ? t("steps.appearance.failedTarget", { name: failure.name }) : failure.kind === "appearance" ? t("steps.appearance.failedAppearance") : failure.message,
      }
    : inFileText !== null
      ? { problem: true, text: inFileText }
      : targetCount(target) === 0
        ? { problem: false, text: t("steps.appearance.hintNothing") }
        : mixed && chosen === ""
          ? { problem: false, text: t("steps.appearance.hintMixed") }
          : target.mode === "faces"
            ? { problem: false, text: t("steps.appearance.hintFaces") }
            : { problem: false, text: "" };

  const note = noneChosen ? (target.mode === "faces" ? t("steps.appearance.noneNoteFaces") : t("steps.appearance.noneNoteBody")) : null;

  // No room is kept under the window for a failure notice: the dialog says what went wrong in its own message line, and the room goes to the list and the preview.
  return (
    <FeatureDialogPanel id="appearance" failureReserve={[]}>
      <FeatureDialog
        id="appearance"
        title={t("steps.appearance.title")}
        glyph="fnAppearance"
        ariaLabel={t("steps.appearance.ariaLabel")}
        closeLabel={t("steps.appearance.close")}
        fields={fields}
        message={message}
        messageReserve={reserve}
        messagePlace="footer"
        focusKey="appearance"
        canConfirm={targetCount(target) > 0 && choiceOf(chosen) !== null && inFile === null}
        confirming={confirming}
        onConfirm={confirm}
        onCancel={onClose}
        mode="create"
        below={
          <AppearanceList
            groups={groups}
            query={query}
            value={chosen}
            onChange={(value) => {
              setChosen(value);
              setFailure(null);
            }}
            previewLook={ballLook}
            previewName={ballName}
            previewFrom={previewFrom}
            note={note}
          />
        }
      />
    </FeatureDialogPanel>
  );
}

export interface AppearanceHostProps {
  model: HalfCubeModelImpl;
  /** The 3D view (the group of views): it gets the appearances of the document and, while the dialog is open, the previewed one. Null before it exists. */
  viewport: Viewport | null;
  /** What is selected in the view. */
  selection: readonly EntityRef[];
  /** The row selected in the browser tree (a body or a component row stands for itself); null for none. */
  tree: TreeTarget | null;
  /** Empties the selection of the view (the "Leeren" button of the field "Ziel"). */
  onClearSelection: () => void;
}

/**
 * The host of the appearance: keeps the look of every body in the view as the document says (a body with an appearance, its faces with theirs, a body
 * without one in the colour of the theme), and shows the dialog "Darstellung" when it is asked for (toolbar entry, context menu, command appearance.open).
 */
export function AppearanceHost({ model, viewport, selection, tree, onClearSelection }: AppearanceHostProps) {
  const doc = useDocument(model);
  const view = useModelView(model);
  const [open, setOpen] = useState(false);
  const [asked, setPreview] = useState<PreviewedChoice | null>(null);
  // The dialog sets what to preview and takes it back when it goes; a closed dialog previews nothing.
  const preview = open ? asked : null;
  const release = useRef<(() => void) | null>(null);

  const claim = useCallback((): boolean => {
    release.current = model.commands.workspace.claimDialog("appearance");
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

  // The document's looks, with the previewed choice laid over the target while the dialog is open.
  const target = useMemo(() => (open && preview !== null ? targetOfAppearance(doc, selection, tree, view.bodies) : null), [open, preview, doc, selection, tree, view.bodies]);
  const looks = useMemo(() => looksForView(target && preview !== null ? previewedDocument(doc, target, preview) : doc, view.bodies), [doc, view.bodies, target, preview]);
  useEffect(() => {
    viewport?.setBodyLooks(looks);
  }, [viewport, looks]);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const request = (event as CustomEvent<OpenAppearanceRequest>).detail;
      // Open already: nothing is left to do (the toolbar locks its entry while a dialog is open, so this only answers a command or a context menu).
      if (open) {
        request.handled = true;
        return;
      }
      // A dialog or a function (an extrusion) that holds the preview owns the document until it is confirmed or cancelled, and an open sketch owns the window's tools.
      if (answerClaiming(request, model.commands.workspace, claim)) setOpen(true);
    };
    window.addEventListener(OPEN_APPEARANCE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_APPEARANCE_EVENT, onOpen);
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
    <AppearanceDialog
      model={model}
      selection={selection}
      tree={tree}
      onClearSelection={onClearSelection}
      onPreview={setPreview}
      onClose={close}
      beforeRun={giveBack}
      afterFailedRun={() => {
        if (release.current === null && !claim()) close();
      }}
    />
  );
}
