// Every user-facing error of the program (error dialogs are complete and copyable). Two parts:
//
// 1. The inventory: every error code that appears as a literal in app/src and desktop/src is listed here with the way it reaches the user.
//    A new code that is not listed, or a listed one that is gone from the sources, fails the test, so no error is added without a decision about its
//    dialog. Codes made from a template (HC-<KIND>-<PROBLEM CODE>, HC-STEP-..., the sketch rejection) are covered by the texts check below.
// 2. The words: for each family of codes with a pure text builder, every code in German and English has a headline that holds no placeholder,
//    the code itself, an explaining sentence apart from the technical lines, and the copied text (what the "Copy" button hands to the
//    clipboard) holds headline, code, every detail, the program version and the time. The real click on "Copy" and the clipboard content are
//    checked in the end-to-end suite (tests/e2e/specs/error-dialogs.spec.ts, files-prompts.spec.ts, updates.spec.ts).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { STEP_PROBLEM_CODES } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, makeState, type Translate } from "../../../app/src/i18n/core.ts";
import type { ContentLanguage as Language } from "../../../app/src/i18n/registry.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { problemFromBridge, problemFromPack, problemFromRefusal, problemText } from "../../../app/src/files/problem.ts";
import { surfacePictureText } from "../../../app/src/materials/surface-picture-problem.ts";
import type { FileErrorCode } from "../../../app/src/files/types.ts";
import { VideoFileError } from "../../../app/src/files/video-file.ts";
import { VIDEO_EXPORT_CODES, videoExportFailureText } from "../../../app/src/screens/main/animation/video-failure.ts";
import { videoFailureText } from "../../../app/src/files/video-failure.ts";
import { MAX_VIDEO_BYTES, type VideoErrorCode } from "../../../app/src/files/video-types.ts";
import { engineProblemToError } from "../../../app/src/ui/loading/engine.ts";
import type { EngineProblem, EngineProblemCode } from "../../../app/src/engine/status.ts";
import { describeUpdateError } from "../../../app/src/updates/errors.ts";
import { describeGraphicsLoss, describeViewportFailure, describeViewportLoadFailure } from "../../../app/src/viewport/unavailable.ts";
import { drawingFailure } from "../../../app/src/screens/main/drawing/drawing-words.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { FeatureFailure } from "../../../app/src/ui/feature-dialog/failure.ts";
import { failureText as exportFailureText, type ExportFailure } from "../../../app/src/screens/main/export-model.ts";
import { failureWords } from "../../../app/src/report/texts.ts";
import { printFailureText, type PrintFailure } from "../../../app/src/print/print-model.ts";
import { buildErrorText, type ErrorBlock } from "../../../app/src/ui/errorText.ts";
import { currentVersion } from "../../../app/src/version.ts";

// The components are loaded through variable paths: the node project of the tests has no JSX setting, Vitest compiles the files itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { ErrorNotice } = await load<{ ErrorNotice: ComponentType<Record<string, unknown>> }>("../../../app/src/ui/ErrorNotice.tsx");
const { settingsProblemFailure } = await load<{ settingsProblemFailure: (t: Translate, problem: { code: "HC-SETTINGS-001" | "HC-SETTINGS-002"; systemText: string; keptAs?: string }) => { title: string; code: string; text?: string; error?: unknown } }>(
  "../../../app/src/prefs/use-settings-problems.tsx",
);
const { failureBlocks } = await load<{ failureBlocks: (failure: { title: string; code: string; text?: string; error?: unknown }) => ErrorBlock[] }>("../../../app/src/screens/main/report.tsx");

const root = join(__dirname, "..", "..", "..");

// ---- 1. the inventory ---------------------------------------------------------------------------------------------------------------

/**
 * How a code reaches the user: always "notice", the error notice (headline with the code, an explaining sentence, folded details, Copy), in a dialog,
 * a panel or inline (the 3D view's error screen is the same notice). There is no other way: a hint line with a code in it is not an error presentation,
 * so a note that is no failure carries no code (the analysis note "the engine does not know the body yet") and a failure gets the notice.
 */
type Surface = "notice";

const CODES: Record<string, { surface: Surface; where: string }> = {
  // Files (app/src/files/problem.ts, notices.ts; the main process gives the system part).
  "HC-DRAWING-INTERNAL": { surface: "notice", where: "drawing: the sheet could not be shown (the card in its place)" },
  "HC-DRAWING-LOGO": { surface: "notice", where: "drawing: the logo of the title block could not be read or stored" },
  "HC-DRAWING-PDF": { surface: "notice", where: "drawing: the PDF file could not be written" },
  "HC-DRAWING-PICTURE": { surface: "notice", where: "drawing: a picture for the sheet could not be read or placed" },
  "HC-DRAWING-PRINT": { surface: "notice", where: "drawing: the sheets could not be printed" },
  "HC-DRAWING-SHEET": { surface: "notice", where: "drawing: parts of the sheet could not be made (the copied list of notes)" },
  "HC-FILE-001": { surface: "notice", where: "open: file not readable" },
  "HC-FILE-002": { surface: "notice", where: "open: file too large" },
  "HC-FILE-003": { surface: "notice", where: "open: not a project file" },
  "HC-FILE-004": { surface: "notice", where: "open: damaged" },
  "HC-FILE-005": { surface: "notice", where: "open: newer format" },
  "HC-FILE-006": { surface: "notice", where: "open: refused structure or limit" },
  "HC-FILE-007": { surface: "notice", where: "engine watch refused the document" },
  "HC-FILE-008": { surface: "notice", where: "file flow" },
  "HC-FILE-009": { surface: "notice", where: "open: file to import is none the program imports by its content" },
  "HC-FILE-017": { surface: "notice", where: "open: the engine could not read the file to import" },
  "HC-FILE-018": { surface: "notice", where: "import: too large together with the mesh files of the document" },
  "HC-FILE-019": { surface: "notice", where: "import: a project cannot be inserted (a limit, or the engine does not accept the result)" },
  "HC-FILE-010": { surface: "notice", where: "save: no space" },
  "HC-FILE-011": { surface: "notice", where: "save: no rights" },
  "HC-FILE-012": { surface: "notice", where: "save: name or path invalid" },
  "HC-FILE-013": { surface: "notice", where: "save: file in use" },
  "HC-FILE-014": { surface: "notice", where: "save: other system reason" },
  "HC-FILE-015": { surface: "notice", where: "save: the engine could not pack" },
  "HC-FILE-016": { surface: "notice", where: "open: the engine did not read" },
  "HC-FILE-020": { surface: "notice", where: "autosave failed" },
  "HC-FILE-021": { surface: "notice", where: "recovery failed" },
  "HC-FILE-022": { surface: "notice", where: "a part from a file: not connected to its file, not given its new state or not detached" },
  "HC-FILE-030": { surface: "notice", where: "lock file not created (notice)" },
  "HC-SURFACE-001": { surface: "notice", where: "choosing a picture for a surface: no PNG or JPEG" },
  "HC-SURFACE-002": { surface: "notice", where: "choosing a picture for a surface: beyond a limit" },
  "HC-SURFACE-003": { surface: "notice", where: "choosing a picture for a surface: cannot be decoded" },
  "HC-SURFACE-004": { surface: "notice", where: "choosing a surface: not put on the part for another reason" },
  "HC-SURFACE-005": { surface: "notice", where: "surfaces from the net: no connection" },
  "HC-SURFACE-006": { surface: "notice", where: "surfaces from the net: the service does not answer as it should" },
  "HC-SURFACE-007": { surface: "notice", where: "surfaces from the net: an answer of another form" },
  "HC-SURFACE-008": { surface: "notice", where: "surfaces from the net: a picture with a wrong checksum" },
  "HC-SURFACE-009": { surface: "notice", where: "surfaces from the net: an answer is too large" },
  "HC-SURFACE-010": { surface: "notice", where: "surfaces from the net: the program's own part failed" },
  "HC-SURFACE-011": { surface: "notice", where: "surfaces from the net: too much asked for within a minute" },
  "HC-FILE-040": { surface: "notice", where: "file command not run (notice)" },
  // Export.
  "HC-EXPORT-001": { surface: "notice", where: "export: no space" },
  "HC-EXPORT-002": { surface: "notice", where: "export: no rights" },
  "HC-EXPORT-003": { surface: "notice", where: "export: name invalid" },
  "HC-EXPORT-004": { surface: "notice", where: "export: file in use" },
  "HC-EXPORT-005": { surface: "notice", where: "export: other system reason" },
  "HC-EXPORT-006": { surface: "notice", where: "export: the engine refused (too large or other)" },
  "HC-EXPORT-007": { surface: "notice", where: "export: the engine built no geometry file (no engine, only meshes, model changed, sketch, writer)" },
  // 3D print.
  "HC-VIDEO-001": { surface: "notice", where: "video: no space" },
  "HC-VIDEO-002": { surface: "notice", where: "video: no rights" },
  "HC-VIDEO-003": { surface: "notice", where: "video: name or path invalid" },
  "HC-VIDEO-004": { surface: "notice", where: "video: the old file is in use" },
  "HC-VIDEO-005": { surface: "notice", where: "video: other system reason" },
  "HC-VIDEO-006": { surface: "notice", where: "video: larger than a video may be" },
  "HC-VIDEO-007": { surface: "notice", where: "video: the main process refused a call, or there is none" },
  "HC-VIDEO-008": { surface: "notice", where: "video: ended before it was complete" },
  "HC-VIDEO-009": { surface: "notice", where: "video: a size, a rate or a length that cannot be written" },
  "HC-VIDEO-010": { surface: "notice", where: "video: no encoder on this computer" },
  "HC-VIDEO-011": { surface: "notice", where: "video: every encoder failed" },
  "HC-VIDEO-012": { surface: "notice", where: "video: a picture could not be drawn" },
  "HC-VIDEO-013": { surface: "notice", where: "video: the graphics device was lost" },
  "HC-VIDEO-014": { surface: "notice", where: "video: the engine did not say how the parts of a closed chain move" },
  // Rendered pictures (app/src/render/failure.ts).
  "HC-RENDER-001": { surface: "notice", where: "rendering: the picture program is missing or did not start" },
  "HC-RENDER-002": { surface: "notice", where: "rendering: the picture program crashed" },
  "HC-RENDER-003": { surface: "notice", where: "rendering: too little memory" },
  "HC-RENDER-004": { surface: "notice", where: "rendering: the picture program did not answer" },
  "HC-RENDER-005": { surface: "notice", where: "rendering: the scene is too large" },
  "HC-RENDER-006": { surface: "notice", where: "rendering: the picture is too large" },
  "HC-RENDER-007": { surface: "notice", where: "rendering: nothing is visible" },
  "HC-RENDER-008": { surface: "notice", where: "rendering: the engine did not give the meshes" },
  "HC-RENDER-009": { surface: "notice", where: "rendering: the device failed" },
  "HC-RENDER-010": { surface: "notice", where: "rendering: an error that must not happen" },
  "HC-RENDER-011": { surface: "notice", where: "rendering: the project holds no more pictures" },
  "HC-RENDER-012": { surface: "notice", where: "rendering: there is none in the browser demo" },
  "HC-RENDER-013": { surface: "notice", where: "rendering: the picture that gives the light is not there" },
  "HC-LAMP-001": { surface: "notice", where: "lights panel: a change of a light was refused" },
  // A picture of the user as light (app/src/surroundings/problem.ts).
  "HC-LIGHT-001": { surface: "notice", where: "own light: neither .hdr nor .exr" },
  "HC-LIGHT-002": { surface: "notice", where: "own light: a kind of these files that is not read" },
  "HC-LIGHT-003": { surface: "notice", where: "own light: too large or too small" },
  "HC-LIGHT-004": { surface: "notice", where: "own light: not twice as wide as high" },
  "HC-LIGHT-005": { surface: "notice", where: "own light: damaged" },
  "HC-LIGHT-006": { surface: "notice", where: "own light: reading it broke off" },
  // Films out of rendered pictures (app/src/film/failure.ts).
  "HC-FILM-001": { surface: "notice", where: "film: no room on the drive for the pictures" },
  "HC-FILM-002": { surface: "notice", where: "film: other system reason while storing" },
  "HC-FILM-003": { surface: "notice", where: "film: more pictures or parts than a film can have" },
  "HC-FILM-004": { surface: "notice", where: "film: the pictures so far come from another version of the picture program" },
  "HC-FILM-005": { surface: "notice", where: "film: the stored scene or motion is broken" },
  "HC-FILM-006": { surface: "notice", where: "film: another window of the program has it" },
  "HC-FILM-007": { surface: "notice", where: "film: it is not there any more" },
  "HC-FILM-008": { surface: "notice", where: "film: a picture failed several times in a row" },
  "HC-FILM-009": { surface: "notice", where: "film: a stored picture is missing or broken" },
  "HC-FILM-010": { surface: "notice", where: "film: the engine did not say how the parts of a closed chain move" },
  "HC-FILM-011": { surface: "notice", where: "film: the animation has no movement" },
  "HC-FILM-012": { surface: "notice", where: "film: an error that must not happen" },
  "HC-FILM-013": { surface: "notice", where: "film: there is none in the browser demo" },
  "HC-FILM-014": { surface: "notice", where: "film: the picture of a surface went away while the film was prepared" },
  "HC-PRINT-001": { surface: "notice", where: "3D print: no space in the cache folder" },
  "HC-PRINT-002": { surface: "notice", where: "3D print: no rights in the cache folder" },
  "HC-PRINT-003": { surface: "notice", where: "3D print: cache path invalid" },
  "HC-PRINT-004": { surface: "notice", where: "3D print: file in use (open in the slicer)" },
  "HC-PRINT-005": { surface: "notice", where: "3D print: other system reason while writing" },
  "HC-PRINT-006": { surface: "notice", where: "3D print: the slicer could not be started" },
  "HC-PRINT-007": { surface: "notice", where: "3D print: the 3MF file could not be built or was refused" },
  "HC-PRINT-008": { surface: "notice", where: "3D print: the cache folder could not be emptied" },
  // Reporting a bug (app/src/report/texts.ts): the notice lies over the report window; the crash page shows the same words on its own.
  "HC-REPORT-001": { surface: "notice", where: "bug report: no connection" },
  "HC-REPORT-002": { surface: "notice", where: "bug report: no answer in time" },
  "HC-REPORT-003": { surface: "notice", where: "bug report: too many reports" },
  "HC-REPORT-004": { surface: "notice", where: "bug report: refused or an unexpected answer" },
  "HC-REPORT-005": { surface: "notice", where: "bug report: too large" },
  "HC-REPORT-006": { surface: "notice", where: "bug report: the service takes none" },
  "HC-REPORT-007": { surface: "notice", where: "bug report: not saved as a file" },
  "HC-REPORT-008": { surface: "notice", where: "bug report: the program's own part failed" },
  "HC-STEPS-001": { surface: "notice", where: "settings: the remembered calculations could not be deleted" },
  // Settings file, updates, the 3D view.
  "HC-SETTINGS-001": { surface: "notice", where: "settings file damaged" },
  "HC-SETTINGS-002": { surface: "notice", where: "settings file not writable" },
  "HC-UPDATE-001": { surface: "notice", where: "update check failed" },
  "HC-UPDATE-002": { surface: "notice", where: "update verification failed" },
  "HC-UPDATE-003": { surface: "notice", where: "update download failed" },
  "HC-UPDATE-004": { surface: "notice", where: "update restart failed" },
  "HC-UPDATE-005": { surface: "notice", where: "changing the update channel failed" },
  "HC-VIEW-001": { surface: "notice", where: "3D view: no graphics interface" },
  "HC-VIEW-002": { surface: "notice", where: "3D view: start failed" },
  "HC-VIEW-003": { surface: "notice", where: "3D view: device lost" },
  "HC-VIEW-004": { surface: "notice", where: "3D view: a program part not loaded" },
  // Clipboard and materials. The engine session problems (loading screen and restart panel) have codes of their own, lowercase and without the prefix
  // (engine_crashed ...; documented in the handbook); they are checked in the words part below.
  "HC-CLIP-001": { surface: "notice", where: "paste failed" },
  "HC-CLIP-002": { surface: "notice", where: "copy failed" },
  "HC-MATERIAL-001": { surface: "notice", where: "materials dialog" },
  "HC-MATERIAL-002": { surface: "notice", where: "materials: library" },
  // The main window's own failures (screens/main/report.tsx: the failure dialog).
  "HC-MAIN-001": { surface: "notice", where: "start a sketch" },
  "HC-MAIN-002": { surface: "notice", where: "open a sketch" },
  "HC-MAIN-003": { surface: "notice", where: "finish a sketch" },
  "HC-MAIN-004": { surface: "notice", where: "start an extrusion" },
  "HC-MAIN-005": { surface: "notice", where: "edit an extrusion" },
  "HC-MAIN-006": { surface: "notice", where: "sketch restore: missing" },
  "HC-MAIN-007": { surface: "notice", where: "sketch restore: failed" },
  "HC-MAIN-008": { surface: "notice", where: "units" },
  "HC-MAIN-009": { surface: "notice", where: "save a view" },
  "HC-MAIN-010": { surface: "notice", where: "recall a view" },
  "HC-MAIN-011": { surface: "notice", where: "add a view" },
  "HC-MAIN-012": { surface: "notice", where: "rename a view" },
  "HC-MAIN-013": { surface: "notice", where: "update a view" },
  "HC-MAIN-014": { surface: "notice", where: "view key" },
  "HC-MAIN-015": { surface: "notice", where: "delete a view" },
  "HC-MAIN-016": { surface: "notice", where: "view action" },
  "HC-MAIN-017": { surface: "notice", where: "jump to a view" },
  "HC-MAIN-018": { surface: "notice", where: "origin eye" },
  "HC-MAIN-019": { surface: "notice", where: "analysis" },
  "HC-MAIN-020": { surface: "notice", where: "change the plane of a sketch" },
  "HC-MAIN-021": { surface: "notice", where: "analysis: too many" },
  "HC-MAIN-022": { surface: "notice", where: "analysis properties: the analysis failed (the notice under the properties)" },
  "HC-MAIN-023": { surface: "notice", where: "body transparency" },
  "HC-MAIN-024": { surface: "notice", where: "start view" },
  "HC-MAIN-025": { surface: "notice", where: "sketch eye" },
  "HC-MAIN-026": { surface: "notice", where: "engine watch refused the change" },
  "HC-MAIN-027": { surface: "notice", where: "delete" },
  "HC-MAIN-028": { surface: "notice", where: "suppress a step" },
  "HC-MAIN-029": { surface: "notice", where: "roll the timeline" },
  "HC-MAIN-030": { surface: "notice", where: "rename a step" },
  "HC-MAIN-031": { surface: "notice", where: "line type" },
  "HC-MAIN-032": { surface: "notice", where: "group steps" },
  "HC-MAIN-033": { surface: "notice", where: "rename a group" },
  "HC-MAIN-034": { surface: "notice", where: "ungroup steps" },
  "HC-MAIN-035": { surface: "notice", where: "move a step" },
  "HC-MAIN-041": { surface: "notice", where: "selection sets: the list is full" },
  "HC-MAIN-042": { surface: "notice", where: "selection sets: make a set" },
  "HC-MAIN-043": { surface: "notice", where: "selection sets: rename a set" },
  "HC-MAIN-044": { surface: "notice", where: "selection sets: replace the content of a set" },
  "HC-MAIN-045": { surface: "notice", where: "isolate" },
  "HC-MAIN-046": { surface: "notice", where: "selection sets: select a set" },
  "HC-MAIN-047": { surface: "notice", where: "selection sets: delete a set" },
  "HC-MAIN-048": { surface: "notice", where: "selection sets: hide the bodies of a set" },
  "HC-MAIN-049": { surface: "notice", where: "components: a change the document refuses" },
  "HC-MAIN-050": { surface: "notice", where: "components: delete one that something else needs" },
  "HC-MAIN-051": { surface: "notice", where: "the document or the computed model is larger than one message to or from the engine" },
  "HC-MAIN-052": { surface: "notice", where: "parts: a change of one that is put in several times failed" },
  "HC-MAIN-053": { surface: "notice", where: "connections: making, renaming or deleting one failed" },
  "HC-MAIN-054": { surface: "notice", where: "connections: \"Bewegung prüfen\" could not run" },
  "HC-MAIN-055": { surface: "notice", where: "the engine could not read the document" },
  "HC-HELP-001": { surface: "notice", where: "the manual panel: the manual files of the language are missing" },
  "HC-HELP-002": { surface: "notice", where: "the manual panel: the system browser did not open the manual" },
  // Step dialogs: the engine did not answer, or the command refused the input (the engine's problem codes make HC-<KIND>-<PROBLEM> besides).
  "HC-CHAMFER-ENGINE": { surface: "notice", where: "chamfer dialog" },
  "HC-CHAMFER-INVALID": { surface: "notice", where: "chamfer dialog" },
  "HC-COIL-ENGINE": { surface: "notice", where: "coil dialog" },
  "HC-COIL-INVALID": { surface: "notice", where: "coil dialog" },
  "HC-COMBINE-ENGINE": { surface: "notice", where: "combine dialog" },
  "HC-COMBINE-INVALID": { surface: "notice", where: "combine dialog" },
  "HC-CONSTRUCT-EDIT": { surface: "notice", where: "construction dialogs" },
  "HC-CONSTRUCT-ENGINE": { surface: "notice", where: "construction dialogs" },
  "HC-CONSTRUCT-INVALID": { surface: "notice", where: "construction dialogs" },
  "HC-CONSTRUCT-START": { surface: "notice", where: "construction dialogs" },
  "HC-COORDSYS-EDIT": { surface: "notice", where: "coordinate system dialog" },
  "HC-COORDSYS-START": { surface: "notice", where: "coordinate system dialog" },
  "HC-CURVE3D-EDIT": { surface: "notice", where: "3D curve dialog" },
  "HC-CURVE3D-START": { surface: "notice", where: "3D curve dialog" },
  "HC-DRAFT-ENGINE": { surface: "notice", where: "draft dialog" },
  "HC-DRAFT-INVALID": { surface: "notice", where: "draft dialog" },
  "HC-EMBOSS-ENGINE": { surface: "notice", where: "emboss dialog" },
  "HC-EMBOSS-INVALID": { surface: "notice", where: "emboss dialog" },
  "HC-EXTRUDE-ENGINE": { surface: "notice", where: "extrude dialog" },
  "HC-EXTRUDE-INVALID": { surface: "notice", where: "extrude dialog" },
  "HC-FILLET-ENGINE": { surface: "notice", where: "fillet dialog" },
  "HC-FILLET-INVALID": { surface: "notice", where: "fillet dialog" },
  "HC-HOLE-ENGINE": { surface: "notice", where: "hole dialog" },
  "HC-HOLE-INVALID": { surface: "notice", where: "hole dialog" },
  "HC-LOFT-ENGINE": { surface: "notice", where: "loft dialog" },
  "HC-LOFT-INVALID": { surface: "notice", where: "loft dialog" },
  "HC-MESH-EMPTY": { surface: "notice", where: "mesh import" },
  "HC-MESH-ENGINE": { surface: "notice", where: "mesh import" },
  "HC-MESH-LIMIT": { surface: "notice", where: "mesh import" },
  "HC-MESH-NOTFINITE": { surface: "notice", where: "mesh import" },
  "HC-MESH-TOO-MUCH": { surface: "notice", where: "mesh import" },
  "HC-MESHIMPORT-ENGINE": { surface: "notice", where: "mesh import dialog" },
  "HC-MESHIMPORT-INVALID": { surface: "notice", where: "mesh import dialog" },
  "HC-MIRROR-ENGINE": { surface: "notice", where: "mirror dialog" },
  "HC-MIRROR-INVALID": { surface: "notice", where: "mirror dialog" },
  "HC-OFFSET-FACE": { surface: "notice", where: "offset face dialog" },
  "HC-PATTERN-ENGINE": { surface: "notice", where: "pattern dialog" },
  "HC-PATTERN-INVALID": { surface: "notice", where: "pattern dialog" },
  "HC-PIPE-ENGINE": { surface: "notice", where: "pipe dialog" },
  "HC-PIPE-INVALID": { surface: "notice", where: "pipe dialog" },
  "HC-PRIMITIVE-ENGINE": { surface: "notice", where: "primitive dialogs" },
  "HC-PRIMITIVE-INVALID": { surface: "notice", where: "primitive dialogs" },
  "HC-REMOVE-ENGINE": { surface: "notice", where: "remove dialog" },
  "HC-REMOVE-INVALID": { surface: "notice", where: "remove dialog" },
  "HC-REMOVE-RECOMPUTE": { surface: "notice", where: "recompute all" },
  "HC-REMOVE-REMOVE": { surface: "notice", where: "remove" },
  "HC-REPLACE-FACE": { surface: "notice", where: "replace face dialog" },
  "HC-REVOLVE-ENGINE": { surface: "notice", where: "revolve dialog" },
  "HC-REVOLVE-INVALID": { surface: "notice", where: "revolve dialog" },
  "HC-SCALE-ENGINE": { surface: "notice", where: "scale dialog" },
  "HC-SCALE-INVALID": { surface: "notice", where: "scale dialog" },
  "HC-SHELL-ENGINE": { surface: "notice", where: "shell dialog" },
  "HC-SHELL-INVALID": { surface: "notice", where: "shell dialog" },
  "HC-SKETCH-ENGINE": { surface: "notice", where: "sketch tool rejection" },
  "HC-SKETCH-INVALID": { surface: "notice", where: "sketch tool rejection" },
  "HC-SKETCH-SOLVER-GROUP": { surface: "notice", where: "sketch tool rejection" },
  "HC-SWEEP-ENGINE": { surface: "notice", where: "sweep dialog" },
  "HC-SWEEP-INVALID": { surface: "notice", where: "sweep dialog" },
  "HC-THICKEN-ENGINE": { surface: "notice", where: "thicken dialog" },
  "HC-THICKEN-INVALID": { surface: "notice", where: "thicken dialog" },
  "HC-THREAD-ENGINE": { surface: "notice", where: "thread dialog" },
  "HC-THREAD-INVALID": { surface: "notice", where: "thread dialog" },
  "HC-WALL-ENGINE": { surface: "notice", where: "wall dialog" },
  "HC-WALL-INVALID": { surface: "notice", where: "wall dialog" },
};

/** Folders whose files are not user-facing: the generated protocol (its codes are engine codes) and the developer demos. */
const SKIPPED = ["app/src/engine/generated", "app/src/dev"];

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const rel = relative(root, path).replaceAll("\\", "/");
    if (SKIPPED.some((s) => rel === s || rel.startsWith(`${s}/`))) continue;
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

/** Every code written out as a string literal (quotes or backticks), never one that is only named in a comment. */
function codesInSources(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const literal = /["'`](HC-[A-Z0-9]+(?:-[A-Z0-9]+)+)["'`]/g;
  for (const dir of ["app/src", "desktop/src"]) {
    for (const file of sourceFiles(join(root, dir))) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(literal)) {
        const code = match[1]!;
        // A line comment or the inside of a block comment does not count.
        const lineStart = text.lastIndexOf("\n", match.index) + 1;
        const before = text.slice(lineStart, match.index).trimStart();
        if (before.startsWith("//") || before.startsWith("*") || before.startsWith("/*")) continue;
        found.set(code, [...(found.get(code) ?? []), relative(root, file).replaceAll("\\", "/")]);
      }
    }
  }
  return found;
}

/** The text of a catalogue key (a dotted path) in a language, or undefined when it is not a text. */
function catalogueText(language: Language, key: string): string | undefined {
  let node: unknown = catalogues[language];
  for (const part of key.split(".")) node = (node as Record<string, unknown> | undefined)?.[part];
  return typeof node === "string" ? node : undefined;
}

interface FailureObject {
  code: string;
  file: string;
  /** The object gives a sentence of its own: a text at its top level, or the blocks of a built notice. */
  explains: boolean;
  /** The catalogue keys of title and text when they are written as t("key"), else undefined (a built text). */
  titleKey?: string;
  textKey?: string;
}

/** Every failure object { title, code: "HC-MAIN-nnn", text, error } written in app/src: what the window's failure dialog is made from. */
function failureObjects(): FailureObject[] {
  const out: FailureObject[] = [];
  for (const file of sourceFiles(join(root, "app/src"))) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/code: "(HC-MAIN-\d{3})"/g)) {
      let start = m.index;
      for (let depth = 0; start > 0; start--) {
        if (text[start] === "}") depth++;
        else if (text[start] === "{" && depth-- === 0) break;
      }
      let end = m.index;
      for (let depth = 0; end < text.length; end++) {
        if (text[end] === "{") depth++;
        else if (text[end] === "}" && depth-- === 0) break;
      }
      const body = text.slice(start + 1, end);
      // Only the top level of the object counts: a nested { kind: "text", text } of a block list is the list, which "blocks" names.
      let top = "";
      for (let i = 0, depth = 0; i < body.length; i++) {
        if (body[i] === "{") depth++;
        else if (body[i] === "}") depth--;
        else if (depth === 0) top += body[i];
      }
      out.push({
        code: m[1]!,
        file: relative(root, file).replaceAll("\\", "/"),
        explains: /\btext:|\bblocks:/.test(top),
        titleKey: /\btitle:\s*t\(\s*"([^"]+)"/.exec(top)?.[1],
        textKey: /\btext:\s*t\(\s*"([^"]+)"/.exec(top)?.[1],
      });
    }
  }
  return out;
}

describe("the inventory of error codes", () => {
  const found = codesInSources();

  it("lists every code of the sources: a new code needs a decision about its dialog", () => {
    const unlisted = [...found.keys()].filter((c) => CODES[c] === undefined).sort();
    // Codes in the sources that this file does not list: add them with the way they reach the user.
    expect(unlisted).toEqual([]);
  });

  it("lists no code that is gone from the sources", () => {
    const gone = Object.keys(CODES).filter((c) => !found.has(c)).sort();
    // Codes listed here that no source writes any more.
    expect(gone).toEqual([]);
  });

  it("has the notice for every code: no code is left as a hint line or a code inside a sentence", () => {
    // Every entry is a notice (see Surface). A code is never put into a sentence: a t() call that is given a code as a parameter is a hint line with a code.
    expect(Object.entries(CODES).filter(([, v]) => v.surface !== "notice")).toEqual([]);
    const inSentences: string[] = [];
    for (const file of sourceFiles(join(root, "app/src"))) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/\bt\(\s*[^()]*?,\s*\{[^{}]*\bcode:\s*"(HC-[A-Z0-9-]+)"/g)) inSentences.push(`${relative(root, file).replaceAll("\\", "/")}: ${m[1]}`);
    }
    expect(inSentences).toEqual([]);
  });

  describe("every failure object of the main window (code HC-MAIN-nnn)", () => {
    const objects = failureObjects();

    it("is found: the scan sees all the places that report a failure of the window", () => {
      // The glob must not shrink unnoticed: every code the inventory lists as HC-MAIN has at least one failure object, except the ones built elsewhere (listed).
      const seen = new Set(objects.map((o) => o.code));
      const listed = Object.keys(CODES).filter((c) => c.startsWith("HC-MAIN-"));
      // HC-MAIN-019 is handed to the analysis hook's failed() as an argument and HC-MAIN-022 is the JSX notice of the analysis properties (both checked below).
      expect(listed.filter((c) => !seen.has(c))).toEqual(["HC-MAIN-019", "HC-MAIN-022"]);
      expect(objects.length).toBeGreaterThanOrEqual(40);
    });

    it("gives an explaining sentence of its own (what happened and what to do) besides the command's technical line", () => {
      // A failure object { title, code, text, error }: with text the dialog says what it means and what to do. Without it only the title, the code and the
      // technical line of the command would be shown, which tells the user nothing to act on.
      expect(objects.filter((o) => !o.explains).map((o) => `${o.file}: ${o.code}`)).toEqual([]);
    });

    it("has headline and sentence in both languages: the keys exist, are sentences, and the sentence is not the headline again", () => {
      const problems: string[] = [];
      for (const o of objects) {
        for (const [what, key] of [["headline", o.titleKey], ["sentence", o.textKey]] as const) {
          if (key === undefined) continue;
          for (const language of languages) {
            const value = catalogueText(language, key);
            if (value === undefined || value.trim() === "") problems.push(`${o.code}: ${what} key ${key} is missing in ${language}`);
            else if (what === "sentence" && value.length < 60) problems.push(`${o.code}: the sentence ${key} is too short to say what to do (${language})`);
          }
        }
        if (o.textKey !== undefined && o.textKey === o.titleKey) problems.push(`${o.code}: the sentence is the headline`);
      }
      expect(problems).toEqual([]);
    });

    it("reads completely in both languages and its copied text holds headline, code, sentence, technical line, version and time", () => {
      const problems: string[] = [];
      for (const o of objects) {
        if (o.titleKey === undefined || o.textKey === undefined) continue;
        for (const language of languages) {
          // The parameters of the words (a name, a key, a limit) are not known here: they are filled with a sample.
          const fill = (s: string) => s.replaceAll(/\{[A-Za-z]+\}/g, "X");
          const headline = fill(catalogueText(language, o.titleKey) ?? "");
          const sentence = fill(catalogueText(language, o.textKey) ?? "");
          problems.push(...complaints({ code: o.code, headline, blocks: [{ kind: "text", text: sentence }, { kind: "code", text: "Error: sketch.finish: The engine did not answer." }] }, language, `${o.code} ${o.file}`));
        }
      }
      expect(problems).toEqual([]);
    });
  });

  it("shows a failed analysis as the standard notice (HC-MAIN-022): headline, sentence, technical line and Copy, and the hint about an unknown body without a code", () => {
    const source = readFileSync(join(root, "app/src/screens/main/AnalysisProperties.tsx"), "utf8");
    expect(source).toMatch(/<ErrorNotice[^>]*code="HC-MAIN-022"/s);
    expect(source).not.toContain("HC-MAIN-020");
    // The other codes of the analysis list (HC-MAIN-019 and -021) go through one function that always gives the sentence.
    expect(readFileSync(join(root, "app/src/screens/main/use-analyses.tsx"), "utf8")).toContain('text: t("main.errors.analysisEditText")');
    const problems: string[] = [];
    for (const language of languages) {
      const title = catalogueText(language, "main.analysis.hint.failedTitle");
      const text = catalogueText(language, "main.analysis.hint.failedText");
      const unknown = catalogueText(language, "main.analysis.hint.unknownBody");
      if (!title || !text || (text?.length ?? 0) < 60 || !unknown) problems.push(`${language}: a text of the analysis failure is missing`);
      if (unknown !== undefined && /HC-|\{code\}/.test(unknown)) problems.push(`${language}: the note about an unknown body carries a code`);
      problems.push(...complaints({ code: "HC-MAIN-022", headline: title ?? "", blocks: [{ kind: "text", text: text ?? "" }, { kind: "code", text: "internal: The engine was stopped." }] }, language, "HC-MAIN-022"));
    }
    expect(problems).toEqual([]);
  });

  it("never lets a code of one family in the main window go without a headline: every failure object of the window carries a title", () => {
    const text = readFileSync(join(root, "app/src/screens/main/MainWindow.tsx"), "utf8");
    const withoutTitle: string[] = [];
    for (const m of text.matchAll(/code: "(HC-MAIN-\d{3})"/g)) {
      const around = text.slice(Math.max(0, m.index - 400), m.index + 400);
      if (!/title:/.test(around)) withoutTitle.push(m[1]!);
    }
    expect(withoutTitle).toEqual([]);
  });
});

// ---- 2. the words -------------------------------------------------------------------------------------------------------------------

interface Built {
  code: string;
  headline: string;
  blocks: readonly ErrorBlock[];
}

const languages = ["de", "en"] as const satisfies readonly Language[];
const stateOf = (language: Language) => makeState(language);
const placeholder = /\{[A-Za-z]+\}/;
const rawKey = /^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9]+)+$/;
const escapeHtml = (s: string): string => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;");

/** What every error notice must give, whichever code (see the file head): the sentences that are missing, empty when it is complete. */
function complaints(built: Built, language: Language, label: string): string[] {
  const where = `${label} (${language})`;
  const out: string[] = [];
  if (!/^HC-[A-Z0-9]+(-[A-Z0-9_]+)+$/.test(built.code)) out.push(`${where}: "${built.code}" is no error code of the HC scheme`);
  if (built.headline.trim() === "") out.push(`${where}: empty headline`);
  if (rawKey.test(built.headline)) out.push(`${where}: the headline is a raw key`);
  if (placeholder.test(built.headline)) out.push(`${where}: placeholder left in the headline "${built.headline}"`);
  if (!built.blocks.some((b) => b.kind === "text" && !b.copyOnly && b.text.trim() !== "")) out.push(`${where}: no explaining sentence besides the technical lines`);
  for (const block of built.blocks) {
    if (placeholder.test(block.text)) out.push(`${where}: placeholder left in "${block.text}"`);
    if (rawKey.test(block.text.trim())) out.push(`${where}: a detail is a raw key "${block.text}"`);
  }
  // The copied text: headline with code, every detail, then the line with code, version and time.
  const version = currentVersion().display;
  const copied = buildErrorText({ headline: built.headline, code: built.code, blocks: built.blocks, version, environment: "Desktop win32", time: "2026-12-12 10:00" });
  if (!copied.includes(`${built.headline} (${built.code})`)) out.push(`${where}: the copied text lacks the headline with the code`);
  for (const block of built.blocks) if (!copied.includes(block.text.trim())) out.push(`${where}: the copied text lacks "${block.text}"`);
  if (!copied.includes(version)) out.push(`${where}: the copied text lacks the program version`);
  // The notice itself, rendered open: the headline with the code, the Copy button, every shown detail.
  i18n.setLanguage(language);
  const html = renderToStaticMarkup(createElement(ErrorNotice, { headline: built.headline, code: built.code, details: built.blocks, defaultOpen: true }));
  i18n.setLanguage("de");
  if (!html.includes(`data-error-code="${built.code}"`)) out.push(`${where}: the notice does not carry the code`);
  if (!html.includes("data-copy-state")) out.push(`${where}: the notice has no Copy button`);
  for (const block of built.blocks.filter((b) => !b.copyOnly)) if (!html.includes(escapeHtml(block.text))) out.push(`${where}: the notice does not show "${block.text}"`);
  return out;
}

describe("the words of every error with a pure text builder, in German and English", () => {
  it("the check itself rejects an incomplete error: no code, no explaining sentence, a raw key, a placeholder", () => {
    const ok: Built = { code: "HC-TEST-001", headline: "Etwas ging schief", blocks: [{ kind: "text", text: "Versuche es noch einmal." }] };
    expect(complaints(ok, "de", "ok")).toEqual([]);
    expect(complaints({ ...ok, code: "TEST-1" }, "de", "no HC code")).toEqual(['no HC code (de): "TEST-1" is no error code of the HC scheme']);
    expect(complaints({ ...ok, blocks: [{ kind: "code", text: "Error: x" }] }, "de", "only technical")).toEqual(["only technical (de): no explaining sentence besides the technical lines"]);
    expect(complaints({ ...ok, headline: "main.errors.unitsTitle" }, "de", "raw key")).toEqual(["raw key (de): the headline is a raw key"]);
    expect(complaints({ ...ok, blocks: [{ kind: "text", text: "Datei {name} fehlt" }] }, "de", "placeholder")).toEqual(['placeholder (de): placeholder left in "Datei {name} fehlt"']);
  });

  it("files: every code of the file flow", () => {
    const codes: FileErrorCode[] = [
      "HC-FILE-001", "HC-FILE-002", "HC-FILE-003", "HC-FILE-004", "HC-FILE-005", "HC-FILE-006", "HC-FILE-007", "HC-FILE-008", "HC-FILE-009", "HC-FILE-010", "HC-FILE-011",
      "HC-FILE-012", "HC-FILE-013", "HC-FILE-014", "HC-FILE-015", "HC-FILE-016", "HC-FILE-017", "HC-FILE-018", "HC-FILE-019", "HC-FILE-020", "HC-FILE-021", "HC-FILE-030",
    ];
    const problems: string[] = [];
    for (const language of languages) {
      const { t } = stateOf(language);
      const check = (label: string, problem: Parameters<typeof problemText>[2]) => {
        const text = problemText(t, language, problem);
        problems.push(...complaints({ code: text.code, headline: text.headline, blocks: text.details }, language, label));
      };
      for (const code of codes) {
        check(
          code,
          code === "HC-FILE-007"
            ? problemFromRefusal(new Error("The engine was stopped twice."), "Halter.hcube", "notOpened")
            : { code, name: "Halter.hcube", path: "C:\\Daten\\Halter.hcube", systemCode: "EACCES", systemText: "permission denied", size: 300_000_000, maxSize: 268_435_456, engineMessage: "engine says no" },
        );
      }
      // The variants of the same codes: a refused document that was open or restored, a pack with missing mesh files, a bridge error.
      for (const refusal of ["closed", "kept"] as const) check(`HC-FILE-007 ${refusal}`, problemFromRefusal(new Error("stopped"), "Halter.hcube", refusal));
      check("HC-FILE-015 missing meshes", { ...problemFromPack(new Error("x"), "Halter.hcube"), code: "HC-FILE-015", missingMeshes: ["f4"] });
      check("HC-FILE-011 from the bridge", problemFromBridge({ code: "HC-FILE-011", systemCode: "EPERM", systemText: "denied", path: "C:\\x.hcube" } as never, "x.hcube"));
    }
    expect(problems).toEqual([]);
  });

  it("the picture of a surface: every code, every limit", () => {
    const problems: string[] = [];
    for (const language of languages) {
      const { t } = stateOf(language);
      const limits = (["surfacePictures", "surfacePictureBytes", "surfacePicturesBytes", "surfacePictureSide", "surfacePixels"] as const).map((what) => ({ ok: false as const, code: "HC-SURFACE-002" as const, limit: { what, actual: 30_000_000, allowed: 16_777_216 } }));
      for (const refused of [{ ok: false as const, code: "HC-SURFACE-001" as const }, ...limits, { ok: false as const, code: "HC-SURFACE-003" as const }]) {
        const text = surfacePictureText(t, language, "Holz.png", refused);
        problems.push(...complaints({ code: text.code, headline: text.headline, blocks: text.details }, language, refused.code));
      }
    }
    expect(problems).toEqual([]);
  });

  it("export: the seven codes, with and without a file", () => {
    const problems: string[] = [];
    for (const language of languages) {
      const { t } = stateOf(language);
      const failures: ExportFailure[] = [
        ...(["HC-EXPORT-001", "HC-EXPORT-002", "HC-EXPORT-003", "HC-EXPORT-004", "HC-EXPORT-005"] as const).map((code) => ({ code, path: "C:\\Daten\\Teil.step", systemCode: "EACCES", systemText: "denied" })),
        { code: "HC-EXPORT-006", cause: "tooLarge", size: 5e8, maxSize: 2.5e8, message: "The export is too large." },
        { code: "HC-EXPORT-006", cause: "other", message: "The engine failed." },
        ...(["no_engine", "only_meshes", "model_changed", "sketch_failed"] as const).map((cause) => ({ code: "HC-EXPORT-007" as const, cause, message: "The engine built no file.", engineCode: "export_failed", detail: "raw" })),
        { code: "HC-EXPORT-007", message: "The engine built no file." },
      ];
      for (const failure of failures) {
        const text = exportFailureText(t, language, failure);
        problems.push(...complaints({ code: text.code, headline: text.headline, blocks: text.details }, language, `${failure.code} ${failure.cause ?? ""}`));
      }
    }
    expect(problems).toEqual([]);
  });

  it("video file: the eight codes, with and without a chosen file", () => {
    const codes: VideoErrorCode[] = ["HC-VIDEO-001", "HC-VIDEO-002", "HC-VIDEO-003", "HC-VIDEO-004", "HC-VIDEO-005", "HC-VIDEO-006", "HC-VIDEO-007", "HC-VIDEO-008"];
    const problems: string[] = [];
    for (const language of languages) {
      const { t } = stateOf(language);
      for (const code of codes) {
        for (const name of ["Nachttisch.mp4", ""]) {
          const text = videoFailureText(t, language, { code, systemCode: "ENOSPC", systemText: "no space left on device", name, ...(code === "HC-VIDEO-006" ? { maxSize: MAX_VIDEO_BYTES } : {}) });
          problems.push(...complaints({ code: text.code, headline: text.headline, blocks: text.details }, language, `${code} "${name}"`));
          if (!text.headline.includes(name === "" ? t("steps.videoFile.error.unnamed") : name)) problems.push(`${code} (${language}): the headline does not name the file`);
          if (code === "HC-VIDEO-006" && !text.details.some((b) => b.text.includes("64 GiB"))) problems.push(`${code} (${language}): the largest size is not named`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("video output: what fails while the pictures are made, and what the file says itself", () => {
    const problems: string[] = [];
    for (const language of languages) {
      const { t } = stateOf(language);
      for (const [reason, code] of Object.entries(VIDEO_EXPORT_CODES)) {
        const text = videoExportFailureText(t, language, "Nachttisch.mp4", { reason, detail: "EncodingError: the device was removed" } as Parameters<typeof videoExportFailureText>[3]);
        problems.push(...complaints({ code: text.code, headline: text.headline, blocks: text.details }, language, code));
        if (text.code !== code) problems.push(`${reason} (${language}): ${text.code}`);
        if (!text.headline.includes("Nachttisch.mp4")) problems.push(`${code} (${language}): the headline does not name the file`);
        if (!text.details.some((b) => b.text.includes("the device was removed"))) problems.push(`${code} (${language}): the message is not under the details`);
      }
      const full = new VideoFileError({ code: "HC-VIDEO-001", systemCode: "ENOSPC", systemText: "no space left on device", name: "Nachttisch.mp4" });
      const written = videoExportFailureText(t, language, "Nachttisch.mp4", { reason: "write_failed", detail: "", cause: full });
      if (written.code !== "HC-VIDEO-001") problems.push(`a full drive (${language}): ${written.code}`);
    }
    expect(problems).toEqual([]);
  });

  it("3D print: every code, with the file, the program and the system's message", () => {
    const problems: string[] = [];
    const path = "C:\\Users\\x\\AppData\\Roaming\\HalfCube\\print-cache\\Halter.3mf";
    for (const language of languages) {
      const { t } = stateOf(language);
      const failures: PrintFailure[] = [
        ...(["HC-PRINT-001", "HC-PRINT-002", "HC-PRINT-003", "HC-PRINT-004", "HC-PRINT-005"] as const).map((code) => ({ code, path, systemCode: "ENOSPC", systemText: "no space left on device" })),
        { code: "HC-PRINT-006", path: "C:\\Programs\\Bambu Studio\\bambu-studio.exe", systemCode: "ENOENT", systemText: "spawn ENOENT", slicerName: "Bambu Studio", filePath: path },
        { code: "HC-PRINT-007", message: "The engine built no file." },
        { code: "HC-PRINT-007", size: 300 * 1024 * 1024, maxSize: 256 * 1024 * 1024, message: "The 3MF file would be too large." },
        { code: "HC-PRINT-008", path, systemCode: "EBUSY", systemText: "resource busy or locked" },
      ];
      for (const failure of failures) {
        const text = printFailureText(t, language, failure);
        problems.push(...complaints({ code: text.code, headline: text.headline, blocks: text.details }, language, failure.code));
      }
    }
    expect(problems).toEqual([]);
  });

  it("updates: the five codes", () => {
    const problems: string[] = [];
    for (const language of languages) {
      const { t } = stateOf(language);
      for (const code of ["HC-UPDATE-001", "HC-UPDATE-002", "HC-UPDATE-003", "HC-UPDATE-004", "HC-UPDATE-005"] as const) {
        const view = describeUpdateError({ code, detail: "HTTP 503", at: "2026-12-12T10:00:00.000Z" }, t, "nightly");
        problems.push(...complaints({ code: view.code, headline: view.headline, blocks: view.details }, language, code));
      }
    }
    expect(problems).toEqual([]);
  });

  it("bug report: the eight codes", () => {
    const problems: string[] = [];
    for (const language of languages) {
      const { t } = stateOf(language);
      for (const n of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
        const code = `HC-REPORT-00${n}` as const;
        const words = failureWords((key, params) => t(`main.report.${key}`, params), code);
        problems.push(...complaints({ code, headline: words.title, blocks: [{ kind: "text", text: words.text }, { kind: "text", text: words.kept }, { kind: "code", text: "net::ERR_FAILED" }] }, language, code));
      }
    }
    expect(problems).toEqual([]);
  });

  it("settings file: both codes, through the failure dialog's blocks", () => {
    const problems: string[] = [];
    for (const language of languages) {
      const { t } = stateOf(language);
      for (const code of ["HC-SETTINGS-001", "HC-SETTINGS-002"] as const) {
        const failure = settingsProblemFailure(t, { code, systemText: "file is not a database", keptAs: "settings.damaged-1.db" });
        problems.push(...complaints({ code: failure.code, headline: failure.title, blocks: failureBlocks(failure) }, language, code));
      }
    }
    expect(problems).toEqual([]);
  });

  it("drawing: every problem of the calculation", () => {
    const codes = ["not_built", "model_failed", "model_cancelled", "model_busy", "engine_down", "engine_crashed", "engine_refused", "cancelled", "too_large", "unsupported", "broken_answer", "engine_error", "font", "internal"] as const;
    const problems: string[] = [];
    for (const language of languages) {
      const { t } = stateOf(language);
      for (const code of codes) {
        const failure = drawingFailure(t, { code, cause: "The engine process ended with exit code 1." })!;
        problems.push(...complaints({ code: failure.code, headline: failure.headline, blocks: failure.details }, language, code));
      }
    }
    expect(problems).toEqual([]);
  });

  it("3D view: the four codes", () => {
    const problems: string[] = [];
    const codes: string[] = [];
    for (const language of languages) {
      const { t } = stateOf(language);
      const error = new Error("this.gl is null");
      const none = { webgpu: false, webgl2: false };
      const some = { webgpu: false, webgl2: true };
      const views = [
        describeViewportFailure(error, none, t),
        describeViewportFailure(error, some, t),
        describeGraphicsLoss({ api: "WebGL 2", message: "context lost", reason: "unknown", error }, some, t),
        describeViewportLoadFailure(new Error("Failed to fetch dynamically imported module: file:///x/y.js"), t),
      ];
      codes.push(...views.map((v) => v.code));
      for (const view of views) problems.push(...complaints({ code: view.code, headline: view.headline, blocks: view.blocks }, language, view.code));
    }
    expect(codes).toEqual(["HC-VIEW-001", "HC-VIEW-002", "HC-VIEW-003", "HC-VIEW-004", "HC-VIEW-001", "HC-VIEW-002", "HC-VIEW-003", "HC-VIEW-004"]);
    expect(problems).toEqual([]);
  });

  it("engine session: every problem of the loading screen and the restart panel (codes without the HC prefix, as the handbook names them)", () => {
    const codes: EngineProblemCode[] = [
      "engine_start_failed", "engine_refused", "engine_crashed", "engine_hung", "engine_connection_lost", "kernel_selftest_failed", "solver_selftest_failed", "engine_command_failed", "engine_restart_limit", "engine_download_stalled", "engine_compile_stalled",
    ];
    const problems: string[] = [];
    for (const language of languages) {
      const { t } = stateOf(language);
      for (const code of codes) {
        const problem: EngineProblem = { code, step: null, message: "The engine process ended with exit code 1.", details: `HalfCube engine problem\nCode: ${code}`, occurredAt: "2026-12-12T10:00:00.000Z" };
        const error = engineProblemToError(problem, t);
        const where = `${code} (${language})`;
        if (error.code !== code) problems.push(`${where}: the shown code is ${error.code}`);
        if (error.headline.trim() === "" || rawKey.test(error.headline)) problems.push(`${where}: headline "${error.headline}"`);
        if (error.actions?.map((a) => a.id).join() !== "retry") problems.push(`${where}: no way to try again`);
        if (!error.details.some((b) => b.kind === "text" && b.text.trim() !== "")) problems.push(`${where}: no cause sentence`);
        // The copied text, with the code as a lowercase identifier.
        const copied = buildErrorText({ headline: error.headline, code: error.code, blocks: error.details, version: currentVersion().display, environment: "Desktop win32", time: "t" });
        if (!copied.includes(`(${code})`) || !copied.includes(problem.details)) problems.push(`${where}: the copied text is incomplete`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("main window: the titles and sentences of its failure dialogs exist in both languages", () => {
    // The titles and texts the failure dialogs of the window are built from (main.errors.*, steps.clipboard).
    const group = (language: Language, key: string): Record<string, unknown> => {
      let node: unknown = catalogues[language];
      for (const part of key.split(".")) node = (node as Record<string, unknown>)[part];
      return node as Record<string, unknown>;
    };
    const problems: string[] = [];
    for (const key of ["main.errors", "steps.clipboard"]) {
      const de = group("de", key);
      const en = group("en", key);
      if (Object.keys(en).sort().join() !== Object.keys(de).sort().join()) problems.push(`${key}: the keys differ between the languages`);
      for (const name of Object.keys(de)) {
        for (const [language, tree] of [["de", de], ["en", en]] as const) {
          const text = tree[name];
          if (typeof text !== "string" || text.trim() === "") problems.push(`${key}.${name} (${language}) is empty or no text`);
          else if (text.includes("{product}")) problems.push(`${key}.${name} (${language}) holds the unbound product placeholder`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  // It loads the dialogs of every step kind first, which alone takes seconds on a busy computer.
  it("step dialogs: for each kind the failure of the engine, of the input and of every problem code reads completely in both languages", async () => {
    type StepFailureText = (t: Translate, failure: unknown, doc: HalfCubeDocument, decimalComma: boolean) => FeatureFailure;
    const files = import.meta.glob<{ failureText?: unknown }>(["../../../app/src/steps/*/messages.ts", "../../../app/src/steps/*/*-messages.ts", "../../../app/src/steps/*/*Dialog.tsx"]);
    const doc = createEmptyDocument({ rootName: "Root", documentId: "d" });
    const exercised: string[] = [];
    const problems: string[] = [];
    for (const [file, importer] of Object.entries(files)) {
      const module = await importer();
      // The kinds that need the kind name or a context besides (move, the splits, the mesh import, the datum dialogs, the extrusion) read the same way; they are
      // checked by their own tests and by the inventory above.
      if (typeof module.failureText !== "function" || module.failureText.length !== 4 || file.includes("/meshImport/")) continue;
      const failureText = module.failureText as StepFailureText;
      exercised.push(file.replace(/^.*steps\//, ""));
      for (const language of languages) {
        const { t } = stateOf(language);
        const where = `${file.replace(/^.*steps\//, "")} (${language})`;
        const engine = failureText(t, { kind: "engine", error: new Error("The engine did not answer.") }, doc, language === "de");
        problems.push(...complaints({ code: engine.code, headline: engine.headline, blocks: engine.details }, language, `${where} engine`));
        if (!/^HC-[A-Z-]+-ENGINE$/.test(engine.code)) problems.push(`${where}: the code of an engine failure is ${engine.code}`);
        const invalid = failureText(t, { kind: "invalid", message: "The radius must be positive." }, doc, language === "de");
        if (!/^HC-[A-Z-]+-INVALID$/.test(invalid.code)) problems.push(`${where}: the code of an invalid input is ${invalid.code}`);
        if (invalid.headline.trim() === "" || rawKey.test(invalid.headline)) problems.push(`${where}: invalid input headline "${invalid.headline}"`);
        if (!invalid.details.some((b) => b.text.includes("The radius must be positive."))) problems.push(`${where}: the reason of an invalid input is not given`);
        for (const kind of ["preview", "rejected"] as const) {
          for (const code of STEP_PROBLEM_CODES) {
            const shown = failureText(t, { kind, problem: { code, message: "engine text", refs: [] } }, doc, language === "de");
            if (shown.code !== `${engine.code.replace(/-ENGINE$/, "")}-${code.toUpperCase()}`) problems.push(`${where} ${code}: the code is ${shown.code}`);
            if (shown.headline.trim() === "" || (shown.reason ?? "").trim() === "") problems.push(`${where} ${code}: no headline or reason`);
            if (!shown.details.some((b) => b.kind === "text" && b.text.trim() !== "")) problems.push(`${where} ${code}: no lead sentence`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
    // The glob must not shrink unnoticed.
    expect(exercised.length).toBeGreaterThanOrEqual(18);
  }, 60_000);

  it("every problem code of the engine has a text in both languages for the step dialogs (HC-<KIND>-<PROBLEM CODE>)", () => {
    const missing: string[] = [];
    for (const language of languages) {
      const problemTexts = (catalogues[language] as unknown as { model: { problem: Record<string, string> } }).model.problem;
      for (const code of STEP_PROBLEM_CODES) {
        // A code the words tell apart by its values has variants instead of a plain key (model/problem-variants.ts); problem-texts.test.ts checks those.
        const keys = Object.keys(problemTexts).filter((k) => k === code || k.startsWith(`${code}_`));
        if (keys.length === 0 || keys.some((k) => (problemTexts[k] ?? "").trim() === "")) missing.push(`${language}:${code}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
