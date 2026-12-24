// The commands of rendered pictures: make one, stop it, and what the light, the ground, the lens and the shape of the picture are. The setup belongs to the
// document (one undo step per call); quality and size are the user's and are remembered with the settings; finished pictures belong to the project but not
// to its history, so deleting one cannot be undone.
import { RENDER_ASPECTS, RENDER_MOODS } from "../document/render-setup.ts";
import type { ViewPose } from "../document/types.ts";
import { settingsStore } from "../prefs/settings-runtime.ts";
import { RENDER_CODES, type RenderFailure } from "../render/failure.ts";
import { RENDER_QUALITIES, RENDER_SIZES } from "../render/output.ts";
import { changeRenderSetup, type RenderSession } from "../render/session.ts";
import type { CameraPose } from "../viewport/types.ts";
import { boolean, nullable, number, object, oneOf, optional, string } from "./params.ts";
import { shareOfPose } from "../render/camera.ts";
import { fail, type AvailabilityContext, type CommandRegistry, type Unavailable } from "./registry.ts";

const noRenderer: Unavailable = { reason: "no_renderer", message: "Pictures can only be rendered in the desktop program." };
const noCamera: Unavailable = { reason: "no_view", message: "There is no 3D view, so there is no camera to render from." };

const session = (ctx: AvailabilityContext): RenderSession => ctx.model.render ?? fail("unavailable", noRenderer.message, { reason: noRenderer.reason });

function canRender({ model, workspace }: AvailabilityContext): true | Unavailable {
  if (model.render?.getState().available !== true) return noRenderer;
  return workspace.camera === null ? noCamera : true;
}

const tuple = (v: ViewPose["eye"]): CameraPose["eye"] => [v.x, v.y, v.z];
const cameraPose = (pose: ViewPose): CameraPose => ({ target: tuple(pose.target), eye: tuple(pose.eye), up: tuple(pose.up), projection: pose.projection, orthoHeight: pose.orthoHeight });

const refused = (failure: RenderFailure): never =>
  fail("refused", `No picture: ${failure.reason}${failure.detail === "" ? "" : ` (${failure.detail})`}.`, { reason: failure.reason, code: RENDER_CODES[failure.reason], failure });

const whole = (min: number, max: number, description: string) => optional(number({ integer: true, min, max, description }));

export function defineRenderCommands(registry: CommandRegistry): void {
  registry.define({
    id: "render.start",
    title: "commands.render.start",
    undo: "none",
    params: object({
      quality: optional(oneOf(RENDER_QUALITIES, { description: "From quick and coarse to slow and exact. Absent: the one used last. A given one is remembered." })),
      size: optional(oneOf(RENDER_SIZES, { description: "The shorter side: small 720, fullHd 1080, wqhd 1440, 4k 2160 pixels; the shape is set with render.setCamera. Absent: the one used last." })),
    }),
    available: canRender,
    run: (ctx, p) => {
      settingsStore.setMany({ ...(p.quality ? { renderQuality: p.quality } : {}), ...(p.size ? { renderSize: p.size } : {}) });
      const { renderQuality: quality, renderSize: size, renderDevice: device } = settingsStore.getState();
      const { camera } = ctx.workspace;
      if (!camera) return fail("unavailable", noCamera.message, { reason: noCamera.reason });
      const places = ctx.workspace.renderPlaces?.();
      const share = ctx.workspace.renderShare ?? 1;
      const started = session(ctx).start({ quality, size, device, ...shareOfPose(cameraPose(camera.getPose()), share), ...(places ? { places } : {}) });
      // Answered as soon as the snapshot is taken: the picture takes minutes, and the next command must not wait for it.
      if (started.ok) return { job: started.job, quality, size };
      return started.reason === "busy" ? fail("busy", "A picture is being made already.", { reason: "rendering" }) : refused(started.failure);
    },
  });

  registry.define({
    id: "render.cancel",
    title: "commands.render.cancel",
    undo: "none",
    duringDialog: "run",
    duringGesture: "run",
    params: object({}),
    available: (ctx) => (ctx.model.render?.getState().job ? true : { reason: "not_rendering", message: "No picture is being made." }),
    run: (ctx) => ({ cancelled: session(ctx).cancel() }),
  });

  registry.define({
    id: "render.setLight",
    title: "commands.render.setLight",
    params: object({
      mood: optional(oneOf(RENDER_MOODS, { description: "The light everything else starts from." })),
      direction: whole(-180, 180, "Degrees the light is turned about the vertical."),
      brightness: whole(-100, 100, "0: as the mood has it."),
      shadow: whole(0, 100, "0 hard, 100 very soft, 50 as the mood has it."),
      warmth: whole(-100, 100, "Below 0 cooler, above 0 warmer than the mood."),
    }),
    run: (ctx, patch) => ({ changed: changeRenderSetup(ctx.store, patch) }),
  });

  registry.define({
    id: "render.setGround",
    title: "commands.render.setGround",
    params: object({
      mirror: optional(boolean({ description: "The ground mirrors the bodies. Without a background it has no effect." })),
      transparent: optional(boolean({ description: "No background and no ground, only the shadow." })),
    }),
    run: (ctx, patch) => ({ changed: changeRenderSetup(ctx.store, patch) }),
  });

  registry.define({
    id: "render.setCamera",
    title: "commands.render.setCamera",
    params: object({
      aspect: optional(oneOf(RENDER_ASPECTS, { description: "Shape of the picture: 16:9, 4:3, 1:1, 4:5." })),
      focalLength: optional(nullable(number({ min: 10, max: 400, description: "Lens in mm for a picture 24 mm high; null: that of the 3D view." }))),
      blur: whole(0, 100, "How blurred everything gets that is nearer or farther than what the camera looks at."),
    }),
    run: (ctx, patch) => ({ changed: changeRenderSetup(ctx.store, patch) }),
  });

  registry.define({
    id: "render.image.list",
    title: "commands.render.image.list",
    undo: "none",
    duringDialog: "run",
    duringGesture: "run",
    params: object({}),
    run: (ctx) => ({ images: (ctx.model.pictures?.list() ?? []).map(({ bytes, checksum, ...facts }) => ({ image: checksum, ...facts, byteLength: bytes.byteLength })) }),
  });

  registry.define({
    id: "render.image.delete",
    title: "commands.render.image.delete",
    undo: "none",
    params: object({ image: string({ minLength: 64, maxLength: 64, description: "Checksum of the picture." }) }),
    run: (ctx, { image }) => {
      if (ctx.model.pictures?.remove(image) !== true) return fail("not_found", `The project has no picture "${image}".`, { id: image });
      ctx.store.markUnsaved();
      return { image };
    },
  });
}
