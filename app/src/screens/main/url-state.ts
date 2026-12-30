// What the URL remembers, so a reload (F5) keeps the user exactly where they were: past the welcome screen (`screen=main`),
// the workspace (`workspace=animation|render|drawing`, the open drawing `drawing=z12` with its shown sheet `sheet=z13`) and in the render workspace the tab beside the model (`beside=surfaces|film`; absent: the light), what its button makes (`make=turntable|animation`; absent: a picture), where surfaces are looked for (`surfaces=net`; absent: on this computer; never what was searched for), the open sketch (`sketch=f1`; one on a sheet `sketch=z20`), the open settings dialog with its tab (`settings=display|lines|view|graphics|navigation|sketch|keys|updates`, `lines` being the
// page "Darstellung → Linien", with the chosen line type `line=bodyEdge`) and the open "About
// HalfCube" view with its tab and chosen component (`about=info|licenses`, `item=occt`), the update views (`update=window|restart|error`)
// the parameter dialog (`parameters=1`), the manual panel beside the view with its section (`help=s-4-6`), "Was ist neu" (`news=1`), "Alle Änderungen" (`changes=app|update`), the feature overview "Was kann HalfCube?" with its chosen area (`features=sketch|body|view|ui|install|general`), and the open edit of a saved view in the tree
// (`view=v3&viewop=rename|key|delete`: the inline rename, the key picker, the delete question) and the split of the 3D view
// into several views (`views=four.top-perspective-front-right.k1`, view-layout.ts; absent = one view). The dev-only
// parameters (theme, mode, lang, demo ...) are left untouched. Parsing and building are pure functions; only patchUrl
// touches the address bar, with replaceState, so the back button does not collect a step for every click.

/** The pages of the settings dialog. "display" and "lines" are the two sub-tabs "Farbthema" and "Linien" of the tab "Darstellung". */
export const settingsTabs = ["display", "lines", "view", "graphics", "navigation", "sketch", "drawings", "keys", "print", "help", "updates"] as const;
export type SettingsTab = (typeof settingsTabs)[number];

export const aboutTabs = ["info", "licenses"] as const;
export type AboutTab = (typeof aboutTabs)[number];

/** The dialog "Alle Änderungen": from the changelog shipped with the app, or from the release notes of the offered update. */
export const changesSources = ["app", "update"] as const;
export type ChangesSource = (typeof changesSources)[number];

export function isChangesSource(value: unknown): value is ChangesSource {
  return typeof value === "string" && (changesSources as readonly string[]).includes(value);
}

/** The feature overview "Was kann HalfCube?" is open on this area (the id is checked against the catalogue by the dialog, an unknown one shows the first area). */
const featuresPattern = /^[a-z]{2,16}$/;

/** The one update view that can be open: the update window, the restart warning or the error of a failed check. */
export const updateViews = ["window", "restart", "error"] as const;
export type UpdateView = (typeof updateViews)[number];

export function isUpdateView(value: unknown): value is UpdateView {
  return typeof value === "string" && (updateViews as readonly string[]).includes(value);
}

/** What is open on a saved view in the browser tree: its inline rename, the picker for its digit key, the question before deleting it. */
export const viewOps = ["rename", "key", "delete"] as const;
export type ViewOp = (typeof viewOps)[number];

export function isViewOp(value: unknown): value is ViewOp {
  return typeof value === "string" && (viewOps as readonly string[]).includes(value);
}

export interface UrlState {
  /** Set once the welcome screen was dealt with (any way); the main window is then shown at once. */
  screen?: "main";
  /** The window is in the animation, the render or the drawing workspace (absent: the design workspace). */
  workspace?: "animation" | "render" | "drawing";
  /** The drawing shown in the drawing workspace. */
  drawing?: string;
  /** The sheet of that drawing that is shown. */
  sheet?: string;
  /** The tab "Erscheinungsbild" or the tab of the film is open beside the model of the render workspace (absent: the light). */
  beside?: "surfaces" | "film";
  /** The button of the render workspace makes a film (absent: a picture). */
  make?: "turntable" | "animation";
  /** The list of surfaces shows those from the net (absent: those on this computer). Nothing is searched for by itself. */
  surfaces?: "net";
  /** Id of the sketch step being edited, or of the open sketch on a sheet. */
  sketch?: string;
  settings?: SettingsTab;
  /** The line type chosen on the page "Darstellung → Linien" (checked against the list of line types by the page); only meaningful with settings=lines. */
  line?: string;
  /** The "About HalfCube" view is open on this tab. */
  about?: AboutTab;
  /** Id of the component whose licence is shown; only meaningful together with about=licenses. */
  item?: string;
  /** Which update view is open (the update window, the restart warning, the error of a failed check). */
  update?: UpdateView;
  /** The parameter dialog "Parameter ändern" is open. */
  parameters?: "1";
  /** The manual panel beside the 3D view is open, at this section (a section id of the manual, see helpPattern). */
  help?: string;
  /** "Was ist neu" is open. */
  news?: "1";
  /** "Alle Änderungen" is open, with the source of its entries. */
  changes?: ChangesSource;
  /** "Was kann HalfCube?" is open, with the id of the chosen area. */
  features?: string;
  /** Id of the saved view an edit is open on; only meaningful together with viewop. */
  view?: string;
  /** Which edit of that view is open. */
  viewop?: ViewOp;
  /** The multi-view layout as formatLayout writes it (checked here only for its characters; parseLayout validates it). */
  views?: string;
}

export type UrlPatch = { [K in keyof UrlState]?: UrlState[K] | null };

const sketchIdPattern = /^[fz](?:[a-y]+z)*[1-9]\d*$/;
const drawingIdPattern = /^z(?:[a-y]+z)*[1-9]\d*$/;
const itemIdPattern = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const viewIdPattern = /^v[1-9]\d*$/;
const viewsPattern = /^[a-zA-Z]{2,8}\.[a-z-]{3,64}\.k[01]$/;
const linePattern = /^[a-zA-Z]{2,24}$/;
/** A section id of the manual ("s-7-12", or "s-7-12--slug" for an unnumbered sub-heading); the same rule as scripts/docs-html/anchors.mjs and desktop/src/manual-path.ts. */
export const helpPattern = /^s-\d+(?:-\d+)*(?:--[a-z0-9]+(?:-[a-z0-9]+)*)?$/;

export function isAboutTab(value: unknown): value is AboutTab {
  return typeof value === "string" && (aboutTabs as readonly string[]).includes(value);
}

export function isSettingsTab(value: unknown): value is SettingsTab {
  return typeof value === "string" && (settingsTabs as readonly string[]).includes(value);
}

export function parseUrlState(search: string): UrlState {
  const q = new URLSearchParams(search);
  const out: UrlState = {};
  if (q.get("screen") === "main") out.screen = "main";
  const workspace = q.get("workspace");
  if (workspace === "animation" || workspace === "render" || workspace === "drawing") out.workspace = workspace;
  const drawing = q.get("drawing");
  if (drawing !== null && drawingIdPattern.test(drawing)) out.drawing = drawing;
  const sheet = q.get("sheet");
  if (sheet !== null && drawingIdPattern.test(sheet)) out.sheet = sheet;
  const beside = q.get("beside");
  if (beside === "surfaces" || beside === "film") out.beside = beside;
  const make = q.get("make");
  if (make === "turntable" || make === "animation") out.make = make;
  if (q.get("surfaces") === "net") out.surfaces = "net";
  const sketch = q.get("sketch");
  if (sketch !== null && sketchIdPattern.test(sketch)) out.sketch = sketch;
  const settings = q.get("settings");
  if (isSettingsTab(settings)) {
    out.settings = settings;
    const line = q.get("line");
    if (settings === "lines" && line !== null && linePattern.test(line)) out.line = line;
  }
  const about = q.get("about");
  if (isAboutTab(about)) {
    out.about = about;
    const item = q.get("item");
    if (about === "licenses" && item !== null && itemIdPattern.test(item)) out.item = item;
  }
  const update = q.get("update");
  if (isUpdateView(update)) out.update = update;
  if (q.get("news") === "1") out.news = "1";
  if (q.get("parameters") === "1") out.parameters = "1";
  const help = q.get("help");
  if (help !== null && help.length <= 200 && helpPattern.test(help)) out.help = help;
  const changes = q.get("changes");
  if (isChangesSource(changes)) out.changes = changes;
  const features = q.get("features");
  if (features !== null && featuresPattern.test(features)) out.features = features;
  const view = q.get("view");
  const viewop = q.get("viewop");
  if (view !== null && viewIdPattern.test(view) && isViewOp(viewop)) {
    out.view = view;
    out.viewop = viewop;
  }
  const views = q.get("views");
  if (views !== null && viewsPattern.test(views)) out.views = views;
  return out;
}

/** The query string after applying the patch: null removes a key, undefined leaves it, everything else is kept. */
export function applyUrlPatch(search: string, patch: UrlPatch): string {
  const q = new URLSearchParams(search);
  for (const key of ["screen", "sketch", "settings", "line", "about", "item", "update", "news", "changes", "features", "view", "viewop", "views", "parameters", "help", "workspace", "drawing", "sheet", "beside", "make", "surfaces"] as const) {
    const value = patch[key];
    if (value === undefined) continue;
    if (value === null) q.delete(key);
    else q.set(key, value);
  }
  const text = q.toString();
  return text === "" ? "" : `?${text}`;
}

export function readUrlState(): UrlState {
  return typeof location === "undefined" ? {} : parseUrlState(location.search);
}

export function patchUrl(patch: UrlPatch): void {
  if (typeof location === "undefined" || typeof history === "undefined") return;
  const search = applyUrlPatch(location.search, patch);
  if (search === location.search) return;
  try {
    history.replaceState(history.state, "", `${location.pathname}${search}${location.hash}`);
  } catch {
    // A page that may not change its address (sandboxed frame) simply does not remember; nothing else depends on it.
  }
}
