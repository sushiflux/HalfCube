// The commands of rendered pictures: make one, stop it, and what the light (a mood or a picture of the user), the ground, the lens and the shape of the picture are. The setup belongs to the
// document (one undo step per call); quality and size are the user's and are remembered with the settings; finished pictures belong to the project but not
// to its history, so deleting one cannot be undone.
import { RENDER_ASPECTS, RENDER_MOODS, renderSetupOf } from "../document/render-setup.ts";
import type { ViewPose } from "../document/types.ts";
import { settingsStore } from "../prefs/settings-runtime.ts";
import { RENDER_CODES, type RenderFailure } from "../render/failure.ts";
import { RENDER_QUALITIES, RENDER_SIZES } from "../render/output.ts";
import { changeRenderSetup, type RenderSession } from "../render/session.ts";
import type { CameraPose } from "../viewport/types.ts";
import { boolean, nullable, number, object, oneOf, optional, string } from "./params.ts";
import { shareOfPose } from "../render/camera.ts";
import { surroundingsOf } from "../document/surroundings.ts";
import type { DialogLabels } from "../files/types.ts";
import { i18n } from "../i18n/runtime.ts";
import { projectSizeLimit } from "../model/meshes.ts";
import type { OwnLight, OwnLightFailure } from "../surroundings/own-light.ts";
import { LIGHT_PICTURE_CODES } from "../surroundings/problem.ts";
import { fail, type AvailabilityContext, type CommandRegistry, type Unavailable } from "./registry.ts";

const noRenderer: Unavailable = { reason: "no_renderer", message: "Pictures can only be rendered in the desktop program." };
const noCamera: Unavailable = { reason: "no_view", message: "There is no 3D view, so there is no camera to render from." };

const noFiles: Unavailable = { reason: "needs_desktop", message: "A picture of your own as light can only be loaded in the desktop program." };

/** The words of the interface that go into the open dialog. */
function lightWords(): { labels: DialogLabels; fallback: string } {
  const { t } = i18n.getState();
  return { labels: { title: t("main.render.ownLight.dialogTitle"), filterName: t("main.render.ownLight.filterName") }, fallback: t("main.render.ownLight.unnamed") };
}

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
      mood: optional(oneOf(RENDER_MOODS, { description: "The light everything else starts from. Takes the place of a picture of your own (render.loadLight)." })),
      direction: whole(-180, 180, "Degrees the light is turned about the vertical."),
      brightness: whole(-100, 100, "0: as the mood has it. A picture of your own (render.loadLight) becomes up to 32 times darker (-100) or brighter (100)."),
      shadow: whole(0, 100, "0 hard, 100 very soft, 50 as the mood has it."),
      warmth: whole(-100, 100, "Below 0 cooler, above 0 warmer than the mood."),
    }),
    run: (ctx, patch) => ({ changed: changeRenderSetup(ctx.store, { ...patch, ...(patch.mood === undefined ? {} : { surroundings: null }) }) }),
  });

  registry.define({
    id: "render.loadLight",
    title: "commands.render.loadLight",
    params: object({}),
    available: (ctx) => (ctx.model.ownLight?.available === true ? true : noFiles),
    run: async (ctx) => {
      const light: OwnLight = ctx.model.ownLight ?? fail("unavailable", noFiles.message, { reason: noFiles.reason });
      const { documentId } = ctx.store.getSnapshot();
      const words = lightWords();
      const chosen = await light.choose(words.labels, words.fallback);
      const refuse = (failure: OwnLightFailure): never => {
        const code = failure.kind === "file" ? failure.error.code : failure.problem.code;
        return fail("refused", `The file "${failure.name}" gives no light (${code}).`, { reason: "not_taken", code, failure });
      };
      // Choosing and reading take a while. A project that was opened meanwhile gets nothing, not even the reason why the file was not taken.
      const otherProject = (): boolean => ctx.store.getSnapshot().documentId !== documentId;
      const left = (): never => fail("unavailable", "Another document was opened while the file was loading.", { reason: "other_document" });
      if (!chosen.ok) {
        if (chosen.reason === "failed") return otherProject() ? left() : refuse(chosen.failure);
        return chosen.reason === "cancelled" ? { loaded: false as const } : fail("busy", "Another file is being loaded.", { reason: "loading" });
      }
      const { picture, release } = chosen;
      try {
        if (otherProject()) return left();
        const doc = ctx.store.getSnapshot();
        const { meshes, pictures } = ctx.model;
        const limit = meshes ? projectSizeLimit(meshes.bytesIn({ ...doc, render: { ...renderSetupOf(doc), surroundings: picture } }), pictures?.list().map((p) => p.bytes.byteLength)) : null;
        if (limit) {
          const failure: OwnLightFailure = { kind: "picture", name: picture.name, problem: { code: LIGHT_PICTURE_CODES.limit, what: "project", actual: limit.actual, allowed: limit.allowed } };
          light.refuse(failure);
          return refuse(failure);
        }
        return { loaded: true as const, changed: changeRenderSetup(ctx.store, { surroundings: picture }), name: picture.name, width: picture.width, height: picture.height };
      } finally {
        release();
      }
    },
  });

  registry.define({
    id: "render.removeLight",
    title: "commands.render.removeLight",
    params: object({}),
    available: (ctx) => (surroundingsOf(ctx.store.getSnapshot()) ? true : { reason: "no_own_light", message: "The pictures of this document have no picture of your own as light." }),
    run: (ctx) => ({ changed: changeRenderSetup(ctx.store, { surroundings: null }) }),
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
