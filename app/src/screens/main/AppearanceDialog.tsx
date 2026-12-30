// The dialog "Erscheinungsbild" in the frame of the function dialogs: the bodies, components or faces that are selected, the surfaces as tiles with a search, and
// how the pattern of the chosen one lies. The model shows the chosen appearance while the dialog is open
// (the document is not changed); OK makes the target drawn with it as one undo step and closes; Esc and "Abbrechen" discard it.
//
// The selection is read live: choosing other bodies or faces while the dialog is open changes what it is for (the preview follows). While it is open it
// holds the dialog claim of the command workspace, so no function starts and undo waits; it lets go of the claim just before it runs its own command.
//
// AppearanceHost is what the main window mounts once. It also applies the appearances of the document to the 3D view at all times (the dialog or not), so
// the colours of bodies follow the document, undo and redo, and every view of a multiple-view layout.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { OPEN_APPEARANCE_EVENT, type OpenAppearanceRequest } from "../../commands/builtin-appearance.ts";
import { answerClaiming } from "../../commands/dialog-request.ts";
import { findAppearance, type AppearanceInput } from "../../document/materials.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { ballOf, lookOf } from "../../materials/appearance.ts";
import { takeOwnSurface } from "../../materials/own-surface.ts";
import { shippedLibrary } from "../../materials/shipped.ts";
import { shippedSurface, shippedText, takeShippedSurface } from "../../materials/shipped-surfaces.ts";
import { settingsOf, sizeRange, withSettings, type SurfaceSettings } from "../../materials/surface-edit.ts";
import { ErrorNotice } from "../../ui/ErrorNotice.tsx";
import { FeatureDialog, FeatureDialogPanel, useEscapeToCancel, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import type { EntityRef, Viewport } from "../../viewport/types.ts";
import { getDesktopBridge } from "../../platform.ts";
import type { NetFind } from "../../net-surfaces/net-surfaces.ts";
import { netSurfaceText } from "../../net-surfaces/problem.ts";
import { gradientColours } from "../../lights/world-lights.ts";
import { choiceOf, currentChoice, documentValue, looksForView, lookOfChoice, NO_APPEARANCE, previewedDocument, targetCount, targetOfAppearance, type PreviewedChoice } from "./appearance-model.ts";
import { useDocument, useModelView } from "./hooks.ts";
import { linkedText } from "../../model/linked-text.ts";
import type { TreeTarget } from "./material-model.ts";
import { netIdOf, netValue } from "./surfaces/net-model.ts";
import { NetPreview } from "./surfaces/net-preview.ts";
import { sameSettings, startSettings } from "./surfaces/pattern-model.ts";
import { PatternValues } from "./surfaces/PatternValues.tsx";
import { marksOf, surfaceKeyOf, type SurfaceTileEntry } from "./surfaces/surface-catalogue.ts";
import { failedCommand, nameOfFile, otherFailure, refusedPicture, type SurfaceFailure } from "./surfaces/surface-failure.ts";
import { commandTarget, linkedRefusalOf } from "./surfaces/surface-target.ts";
import { SurfaceTiles } from "./surfaces/SurfaceTiles.tsx";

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
type Failure = { kind: "target"; name: string } | { kind: "appearance" } | { kind: "notice"; notice: SurfaceFailure };

/** The value of a picture the user opened here; the document does not have it before OK. */
const OWN = "own";
/** What the command needs of a surface the window holds. */
const picturesOf = ({ name, texture, metalness, libraryId }: AppearanceInput) => ({
  color: texture?.color?.checksum,
  roughness: texture?.roughness?.checksum,
  height: texture?.height?.checksum,
  name,
  size: texture?.tileWidth,
  metalness,
  ...(libraryId === undefined ? {} : { origin: libraryId }),
});
/** A surface that is only previewed: its pictures are held until the dialog closes or something else is chosen. */
interface Held {
  value: string;
  surface: AppearanceInput;
  release: () => void;
}

function AppearanceDialog({ model, selection, tree, onClearSelection, onPreview, onClose, beforeRun, afterFailedRun }: AppearanceDialogProps) {
  const { t, language } = useI18n();
  const doc = useDocument(model);
  const view = useModelView(model);
  const library = useMemo(() => shippedLibrary(), []);
  const target = useMemo(() => targetOfAppearance(doc, selection, tree, view.bodies), [doc, selection, tree, view.bodies]);

  const [chosen, setChosen] = useState<string>(() => currentChoice(doc, targetOfAppearance(doc, selection, tree, view.bodies)));
  /** How the pattern of the chosen surface is laid otherwise than it comes. */
  const [change, setChange] = useState<Partial<SurfaceSettings>>({});
  const [held, setHeld] = useState<Held | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  // Finds from the net are downloaded for this window alone; what was searched for is the same as beside the model.
  const [preview] = useState(() => (model.netSurfaces.available ? new NetPreview(model, getDesktopBridge()?.netSurfaces) : null));
  useEffect(() => () => preview?.dispose(), [preview]);
  const loading = useSyncExternalStore(preview?.net.subscribe ?? noChanges, () => preview?.net.getState().loading ?? null) !== null;

  // The pictures of what is only looked at go again when something else is chosen and when the dialog closes; a surface that finishes loading after that is not taken.
  const asked = useRef(0);
  useEffect(() => () => held?.release(), [held]);
  useEffect(() => () => void (asked.current = -1), []);
  const hold = async (value: string, load: () => Promise<{ surface: AppearanceInput; release: () => void } | SurfaceFailure>): Promise<void> => {
    const turn = ++asked.current;
    try {
      const got = await load();
      if (asked.current !== turn) {
        if ("surface" in got) got.release();
        return;
      }
      if ("headline" in got) setFailure({ kind: "notice", notice: got });
      else {
        setHeld({ value, ...got });
        setChosen(value);
        // Only now, when the picture is really the one that is chosen: how it lies is its own.
        if (value === OWN) setChange({});
      }
    } catch (error) {
      if (asked.current === turn) setFailure({ kind: "notice", notice: otherFailure(t, error instanceof Error ? error.message : String(error)) });
    }
  };
  const choose = (value: string): void => {
    asked.current++;
    preview?.net.cancelLoad();
    setChosen(value);
    setChange({});
    setFailure(null);
    if (value === OWN || netIdOf(value) !== null) return;
    setHeld(null);
    const key = surfaceKeyOf(value), shipped = key === null ? undefined : shippedSurface(key);
    if (!shipped) return;
    void hold(value, async () => {
      const taken = await takeShippedSurface(shipped, model.surfacePictures, language);
      return taken.ok ? taken : refusedPicture(t, language, shippedText(shipped.name, language), taken);
    });
  };
  const takeFromNet = (find: NetFind): void => {
    const own = model.netSurfaces.inProject(doc, find.id);
    if (own !== null) return choose(documentValue(own));
    if (!preview) return;
    const turn = ++asked.current;
    setFailure(null);
    void preview.bring(find).then((got) => {
      if ("surface" in got) {
        if (asked.current !== turn) return got.release();
        setHeld({ value: netValue(find.id), ...got });
        setChosen(netValue(find.id));
        setChange({});
      } else if (asked.current === turn && got.kind !== "cancelled") setFailure({ kind: "notice", notice: got.kind === "refused" ? refusedPicture(t, language, find.name, got.refused) : netSurfaceText(t, got.error) });
    });
  };
  const openFile = (file: File): void => {
    setFailure(null);
    preview?.net.cancelLoad();
    void hold(OWN, async () => {
      const taken = await takeOwnSurface(model.surfacePictures, new Uint8Array(await file.arrayBuffer()), nameOfFile(file.name));
      return taken.ok ? taken : refusedPicture(t, language, file.name, taken);
    });
  };

  const noneChosen = chosen === NO_APPEARANCE;
  /** The chosen surface as it comes; null while it loads, for "none" and for a look without a pattern of the library. */
  const base = useMemo(() => (held?.value === chosen ? held.surface : chosen.startsWith("doc:") ? (findAppearance(doc, chosen.slice(4)) ?? null) : null), [held, chosen, doc]);
  const texture = useMemo(() => (base?.texture ? withSettings(base.texture, change) : null), [base, change]);

  // What the model shows: the chosen surface, or what the target is drawn with once its own appearance is taken away.
  const previewed: PreviewedChoice | null = useMemo(() => (noneChosen ? "none" : base ? lookOf(texture ? { ...base, texture } : base) : lookOfChoice(doc, library, chosen)), [noneChosen, base, texture, doc, library, chosen]);
  useEffect(() => {
    onPreview(previewed);
  }, [previewed, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);

  const mixed = target.mode === "bodies" && currentChoice(doc, target) === "" && targetCount(target) > 1;
  /** Chosen from what the window holds, not from the document or the library. */
  const isHeld = held !== null && held.value === chosen && surfaceKeyOf(chosen) === null;
  const complete = isHeld || surfaceKeyOf(chosen) !== null || choiceOf(chosen) !== null;

  const confirm = async (): Promise<void> => {
    if (!complete || targetCount(target) === 0 || confirming) return;
    const choice = choiceOf(chosen), key = surfaceKeyOf(chosen);
    setConfirming(true);
    setFailure(null);
    beforeRun();
    try {
      const [id, params] =
        choice?.from === "library"
          ? (["body.setAppearance", { library: choice.key, language }] as const)
          : (["body.setSurface", key !== null ? { surface: key, language, ...change } : isHeld ? { ...picturesOf(held.surface), ...change } : choice?.from === "document" ? { appearance: choice.id, ...change } : { none: true }] as const);
      const answer = await model.commands.run(id, { ...commandTarget(target), ...params });
      if (answer.ok) {
        onClose();
        return;
      }
      afterFailedRun();
      const details = answer.error.details as { id?: string } | undefined;
      if (answer.error.code === "not_found" && details?.id !== undefined && choice?.from === "document" && details.id === choice.id) setFailure({ kind: "appearance" });
      else if (answer.error.code === "not_found") setFailure({ kind: "target", name: details?.id ?? "" });
      else setFailure({ kind: "notice", notice: failedCommand(t, language, base?.name ?? "", answer.error) });
    } catch (error) {
      afterFailedRun();
      setFailure({ kind: "notice", notice: otherFailure(t, error instanceof Error ? error.message : String(error)) });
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
  ];

  // A part that comes from a file keeps its colours: said before the button is pressed.
  const inFile = linkedRefusalOf(model, doc, target);
  const inFileText = inFile === null ? null : linkedText(t, inFile);

  // The message stands in the footer beside the buttons: the texts are short, and while all is well it is empty (the model already shows the choice, OK keeps it).
  const reserve = [
    t("steps.appearance.hintNothing"),
    t("steps.appearance.hintMixed"),
    t("steps.appearance.net.wait"),
    t("steps.appearance.hintFaces"),
    t("steps.appearance.failedTarget", { name: "Körper12" }),
    t("steps.appearance.failedAppearance"),
    ...(inFileText === null ? [] : [inFileText]),
  ];
  const message =
    failure?.kind === "target"
      ? { problem: true, text: t("steps.appearance.failedTarget", { name: failure.name }) }
      : failure?.kind === "appearance"
        ? { problem: true, text: t("steps.appearance.failedAppearance") }
        : inFileText !== null
          ? { problem: true, text: inFileText }
          : targetCount(target) === 0
            ? { problem: false, text: t("steps.appearance.hintNothing") }
            : loading
              ? { problem: false, text: t("steps.appearance.net.wait") }
              : mixed && chosen === ""
                ? { problem: false, text: t("steps.appearance.hintMixed") }
                : target.mode === "faces"
                  ? { problem: false, text: t("steps.appearance.hintFaces") }
                  : { problem: false, text: "" };

  const start = !base ? null : netIdOf(chosen) !== null && base.texture ? settingsOf(base.texture) : startSettings(base);
  const values = texture ? settingsOf(texture) : null;
  const merge = (next: Partial<SurfaceSettings>): void => setChange((old) => ({ ...old, ...next }));
  const extra: SurfaceTileEntry[] = held && surfaceKeyOf(held.value) === null && held.surface.texture?.color ? [{ value: held.value, name: held.surface.name, ball: { from: "picture", checksum: held.surface.texture.color.checksum, look: ballOf(lookOf(held.surface)) } }] : [];

  // The search takes the keyboard when the dialog opens.
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => list.current?.querySelector<HTMLElement>("[data-testid=appearance-search]")?.focus({ preventScroll: true }), []);

  const notice = failure?.kind === "notice" ? failure.notice : null;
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
        canConfirm={targetCount(target) > 0 && complete && inFile === null && !loading}
        confirming={confirming}
        onConfirm={confirm}
        onCancel={onClose}
        mode="create"
        below={
          <div ref={list} className="relative -mx-3.5 flex flex-col">
            {/* The list takes the height the window leaves: the fields, the pattern, the buttons and the bars around the view keep theirs. */}
            <div className="flex flex-col" style={{ height: LIST_HEIGHT }}>
              <SurfaceTiles
                doc={doc}
                library={library}
                pictures={model.surfacePictures}
                extra={extra}
                marks={isHeld ? new Set([chosen]) : marksOf(doc, chosen)}
                onChoose={choose}
                onFile={openFile}
                blocked={null}
                noneTip={target.mode === "faces" ? t("steps.appearance.noneNoteFaces") : t("steps.appearance.noneNoteBody")}
                net={
                  preview
                    ? {
                        finder: model.netSurfaces,
                        loader: preview.net,
                        valueOf: ({ id }) => {
                          const own = model.netSurfaces.inProject(doc, id);
                          return own === null ? netValue(id) : documentValue(own);
                        },
                        inProject: ({ id }) => model.netSurfaces.inProject(doc, id) !== null,
                        onTake: takeFromNet,
                      }
                    : null
                }
                className="flex-1"
              />
            </div>
            <PatternValues
              settings={doc.settings}
              values={values}
              sizeRange={texture ? sizeRange(texture) : { min: 0.1, max: 10_000 }}
              note={chosen === "" || noneChosen || surfaceKeyOf(chosen) !== null ? "" : t("steps.appearance.pattern.smooth")}
              onPreview={merge}
              onCommit={merge}
              // What is shown is the choice of this dialog already; it goes with the dialog.
              onCancel={() => undefined}
              onReset={start && values && !sameSettings(start, values) ? () => setChange(start) : null}
            />
            {notice ? (
              <div className="absolute inset-x-3 top-1 z-10">
                <ErrorNotice headline={notice.headline} code={notice.code} details={notice.details} reportable="small" close={{ label: t("main.render.dismiss"), onClick: () => setFailure(null), testId: "surface-failure-close" }} data-testid="surface-failure" />
              </div>
            ) : null}
          </div>
        }
      />
    </FeatureDialogPanel>
  );
}

/** The search and the tiles: never less than one row of tiles, never more than about four. */
const LIST_HEIGHT = "clamp(190px, calc(100vh - 600px), 460px)";

const noChanges = () => () => undefined;
const nothing = () => null;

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
  /** In the render workspace the surfaces stand beside the model: asked for the dialog, the window shows them there. Absent: the dialog opens. */
  onShowBeside?: (() => void) | undefined;
}

/**
 * The host of the appearance: keeps the look of every body in the view as the document says (a body with an appearance, its faces with theirs, a body
 * without one in the colour of the theme), and shows the dialog "Erscheinungsbild" when it is asked for (toolbar entry, context menu, command appearance.open).
 */
export function AppearanceHost({ model, viewport, selection, tree, onClearSelection, onShowBeside }: AppearanceHostProps) {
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

  // A surface whose values are being dragged (materials/surface-editor.ts) shows as it will be.
  const surfaces = model.surfaceEditor as HalfCubeModelImpl["surfaceEditor"] | undefined;
  useSyncExternalStore(surfaces?.subscribe ?? noChanges, surfaces?.getState ?? nothing);
  // The same for a light that is being dragged (lights/light-editor.ts).
  const lights = model.lightEditor as HalfCubeModelImpl["lightEditor"] | undefined;
  useSyncExternalStore(lights?.subscribe ?? noChanges, lights?.getState ?? nothing);
  const lit = lights?.shown(doc) ?? doc;
  const drawn = surfaces?.shown(lit) ?? lit;

  // The document's looks, with the previewed choice laid over the target while the dialog is open.
  const target = useMemo(() => (open && preview !== null ? targetOfAppearance(doc, selection, tree, view.bodies) : null), [open, preview, doc, selection, tree, view.bodies]);
  // Where the lights of a group with a gradient stand follows from the meshes, so its colours come with the bodies.
  const meshes = useMemo(() => new Map(view.bodies.map((b) => [b.id, b])), [view.bodies]);
  const looks = useMemo(() => {
    const shownDoc = target && preview !== null ? previewedDocument(drawn, target, preview) : drawn;
    return looksForView(shownDoc, view.bodies, gradientColours(shownDoc, meshes).lights);
  }, [drawn, view.bodies, meshes, target, preview]);
  useEffect(() => {
    viewport?.setBodyLooks(looks);
  }, [viewport, looks]);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const request = (event as CustomEvent<OpenAppearanceRequest>).detail;
      if (onShowBeside) {
        onShowBeside();
        request.handled = true;
        return;
      }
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
  }, [model, open, claim, onShowBeside]);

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
