// Commands on the saved camera views: save the camera on a digit key, add a view without a key, rename, update, put on another
// key, delete, jump to a view (by key or by id), and set or clear the start view that the Home button returns to. The window runs them for Ctrl + digit, the digit alone (screens/main/view-keys.ts)
// and the "Ansichten" node of the browser tree; the later AI interface calls the same ones.
//
// Every command that changes the document is one undo step; view.recall and view.recallById only move the camera, so they run
// while a gesture or a dialog is open and leave the undo history alone.
import {
  addView,
  assignViewKey,
  deleteView,
  MAX_VIEW_NAME_LENGTH,
  nextViewName,
  renameView,
  saveViewOnKey,
  updateViewPose,
  viewOnKey,
  viewsOf,
  VIEW_KEYS,
  type ViewEditFailure,
} from "../document/views.ts";
import { setStartView, startViewOfCamera } from "../document/start-view.ts";
import type { ViewPose } from "../document/types.ts";
import { fail, failParams, type AvailabilityContext, type CommandRegistry, type Unavailable } from "./registry.ts";
import { boolean, nullable, number, object, oneOf, optional, string } from "./params.ts";

const needsCamera = (ctx: AvailabilityContext): true | Unavailable =>
  ctx.workspace.camera ? true : { reason: "needs_camera", message: "There is no 3D view to take the camera from or move (the window has no viewport yet)." };

const coordinate = number({ description: "Model coordinate in mm." });
const point = () => object({ x: coordinate, y: coordinate, z: coordinate });

const key = oneOf(VIEW_KEYS, { description: "The digit key (\"0\" to \"9\")." });
const viewId = string({ minLength: 1, description: "Id of the view (\"v3\")." });
const viewName = (description: string) => string({ minLength: 1, maxLength: MAX_VIEW_NAME_LENGTH, description });

const pose = object(
  {
    target: point(),
    eye: point(),
    up: point(),
    projection: oneOf(["perspective", "orthographic"] as const),
    orthoHeight: number({ min: 0, description: "Visible height of the orthographic view in mm; greater than 0." }),
  },
  { description: "A camera in model coordinates (mm, right-handed, Z up)." },
);

/** Answers a refused edit of the views with the error the caller can act on. */
function refuse(failure: ViewEditFailure): never {
  switch (failure.reason) {
    case "invalid_pose":
      return failParams(failure.problems.map((message) => ({ path: "pose", message, code: failure.reason })));
    case "invalid_name":
      return failParams(failure.problems.map((message) => ({ path: "name", message, code: failure.reason })));
    case "too_many":
      return fail("refused", `The document holds ${failure.limit} views already, which is the most it can hold; delete one first.`, { reason: "too_many", limit: failure.limit });
    case "not_found":
      return fail("not_found", `No view has the id "${failure.id}".`, { id: failure.id });
  }
}

const startView = object(
  { direction: point(), up: point() },
  { description: "The viewing direction of the start view: from the target towards the eye, and the direction that points up on the screen (neither is the zero vector, they are not parallel)." },
);

export function defineViewCommands(registry: CommandRegistry): void {
  const poseOrCamera = (ctx: { workspace: { camera: { getPose(): ViewPose } | null } }, given: ViewPose | undefined): ViewPose => {
    const taken = given ?? ctx.workspace.camera?.getPose();
    if (!taken) fail("unavailable", "No pose was given and there is no 3D view to take the camera from.", { reason: "needs_camera" });
    return taken;
  };

  registry.define({
    id: "view.save",
    title: "commands.view.save",
    params: object({
      key,
      name: optional(viewName("Name of a view that is created; a view that exists on the key keeps its name. Default \"View <n>\" with the first number that no view carries yet.")),
      pose: optional(pose),
    }),
    // Without a pose the current camera is saved, so the camera is needed then; the check is in run (it depends on the parameters).
    run: (ctx, p) => {
      const result = saveViewOnKey(ctx.store, p.key, poseOrCamera(ctx, p.pose), p.name === undefined ? {} : { name: p.name });
      if (!result.ok) return refuse(result);
      return { view: result.view, created: result.created, changed: result.changed };
    },
  });

  registry.define({
    id: "view.add",
    title: "commands.view.add",
    params: object({
      name: optional(viewName("Name of the new view. Default \"View <n>\" with the first number that no view carries yet.")),
      pose: optional(pose),
    }),
    run: (ctx, p) => {
      const taken = poseOrCamera(ctx, p.pose);
      const name = p.name ?? nextViewName(viewsOf(ctx.store.getSnapshot()), "View");
      const result = addView(ctx.store, taken, name);
      if (!result.ok) return refuse(result);
      return { view: result.view };
    },
  });

  registry.define({
    id: "view.rename",
    title: "commands.view.rename",
    params: object({ id: viewId, name: viewName("The new name; spaces around it are dropped.") }),
    run: (ctx, p) => {
      const result = renameView(ctx.store, p.id, p.name);
      if (!result.ok) return refuse(result);
      return { view: result.view, changed: result.changed };
    },
  });

  registry.define({
    id: "view.update",
    title: "commands.view.update",
    params: object({ id: viewId, pose: optional(pose) }),
    run: (ctx, p) => {
      const result = updateViewPose(ctx.store, p.id, poseOrCamera(ctx, p.pose));
      if (!result.ok) return refuse(result);
      return { view: result.view, changed: result.changed };
    },
  });

  registry.define({
    id: "view.assignKey",
    title: "commands.view.assignKey",
    params: object({ id: viewId, key: nullable(key, { description: "The digit key to put the view on, or null to take its key away. A view that is on that key loses it." }) }),
    run: (ctx, p) => {
      const result = assignViewKey(ctx.store, p.id, p.key);
      if (!result.ok) return refuse(result);
      return { view: result.view, changed: result.changed, displaced: result.displaced };
    },
  });

  registry.define({
    id: "view.delete",
    title: "commands.view.delete",
    params: object({ id: viewId }),
    run: (ctx, p) => {
      const result = deleteView(ctx.store, p.id);
      if (!result.ok) return refuse(result);
      return { view: result.view };
    },
  });

  registry.define({
    id: "view.setStart",
    title: "commands.view.setStart",
    params: object({ view: optional(startView) }),
    // Without a view the direction of the current camera becomes the start view, so the camera is needed then (checked in run).
    run: (ctx, p) => {
      let view = p.view;
      if (!view) {
        const camera = ctx.workspace.camera?.getPose();
        if (!camera) return fail("unavailable", "No view was given and there is no 3D view to take the direction from.", { reason: "needs_camera" });
        view = startViewOfCamera(camera) ?? undefined;
        if (!view) return fail("refused", "The camera has no usable direction (its eye is on its target, or its up vector is missing or parallel to the line of sight).", { reason: "invalid_view" });
      }
      const result = setStartView(ctx.store, view);
      if (!result.ok) return failParams(result.problems.map((message) => ({ path: "view", message, code: result.reason })));
      return { startView: result.view, changed: result.changed };
    },
  });

  registry.define({
    id: "view.clearStart",
    title: "commands.view.clearStart",
    params: object({}),
    run: (ctx) => {
      const result = setStartView(ctx.store, null);
      if (!result.ok) return fail("refused", "The start view could not be cleared.");
      return { changed: result.changed };
    },
  });

  registry.define({
    id: "view.recall",
    title: "commands.view.recall",
    params: object({
      key,
      animate: optional(boolean({ description: "Move the camera smoothly (default true); the viewport leaves the motion out when the user asked for less motion." })),
    }),
    undo: "none",
    duringDialog: "run",
    duringGesture: "run",
    available: needsCamera,
    run: (ctx, p) => {
      const view = viewOnKey(ctx.store.getSnapshot(), p.key);
      if (!view) return fail("not_found", `No view is saved on key "${p.key}".`, { key: p.key });
      const camera = ctx.workspace.camera;
      if (!camera) return fail("unavailable", "There is no 3D view to move.", { reason: "needs_camera" });
      camera.setPose(view.pose, p.animate ?? true);
      return { view };
    },
  });

  registry.define({
    id: "view.recallById",
    title: "commands.view.recallById",
    params: object({
      id: viewId,
      animate: optional(boolean({ description: "Move the camera smoothly (default true); the viewport leaves the motion out when the user asked for less motion." })),
    }),
    undo: "none",
    duringDialog: "run",
    duringGesture: "run",
    available: needsCamera,
    run: (ctx, p) => {
      const view = viewsOf(ctx.store.getSnapshot()).find((v) => v.id === p.id);
      if (!view) return fail("not_found", `No view has the id "${p.id}".`, { id: p.id });
      const camera = ctx.workspace.camera;
      if (!camera) return fail("unavailable", "There is no 3D view to move.", { reason: "needs_camera" });
      camera.setPose(view.pose, p.animate ?? true);
      return { view };
    },
  });
}
