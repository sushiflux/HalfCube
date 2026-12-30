// The commands of rendered films: begin one of what the view shows, pause it and go on with it. A film belongs to the PC and not to the document, so none of
// them is an undo step. Quality and size are those the user chose for pictures, and are remembered with them.
import { animationsOf } from "../document/animations.ts";
import { FILM_SIZES, MAX_TURN_SECONDS, MIN_TURN_SECONDS, TURN_DIRECTIONS, FILM_KINDS } from "../film/settings.ts";
import type { FilmStore } from "../film/types.ts";
import { settingsStore } from "../prefs/settings-runtime.ts";
import { RENDER_QUALITIES } from "../render/output.ts";
import { filmAnimation, filmSizeOf, pictureSizeOf } from "../screens/main/film/film-model.ts";
import { filmViewOf } from "../screens/main/film/film-view.ts";
import { number, object, oneOf, optional, string } from "./params.ts";
import { fail, type AvailabilityContext, type CommandRegistry, type Unavailable } from "./registry.ts";

const noFilms: Unavailable = { reason: "no_renderer", message: "Films can only be rendered in the desktop program." };
const noCamera: Unavailable = { reason: "no_view", message: "There is no 3D view, so there is no camera to render from." };

const store = (ctx: AvailabilityContext): FilmStore => ctx.model.films ?? fail("unavailable", noFilms.message, { reason: noFilms.reason });
const filmId = string({ minLength: 1, maxLength: 64, description: "Id of the film." });

export function defineFilmCommands(registry: CommandRegistry): void {
  registry.define({
    id: "film.start",
    title: "commands.film.start",
    undo: "none",
    params: object({
      kind: optional(oneOf(FILM_KINDS, { description: "turntable: the parts turn once. animation: an animation of the project, picture by picture." })),
      quality: optional(oneOf(RENDER_QUALITIES, { description: "As for a picture. Absent: the one used last." })),
      size: optional(oneOf(FILM_SIZES, { description: "1280 x 720, 1920 x 1080 or 3840 x 2160. Absent: from the size used last." })),
      seconds: optional(number({ integer: true, min: MIN_TURN_SECONDS, max: MAX_TURN_SECONDS, description: "How long a turn takes." })),
      direction: optional(oneOf(TURN_DIRECTIONS, { description: "Which way the front of the model goes." })),
      animation: optional(string({ minLength: 1, maxLength: 64, description: "Id of the animation; absent: the one chosen last, else the first that moves." })),
    }),
    available: ({ model, workspace }) => (model.films?.getState().available !== true ? noFilms : workspace.camera === null ? noCamera : true),
    run: (ctx, p) => {
      const films = store(ctx);
      settingsStore.setMany({
        ...(p.quality ? { renderQuality: p.quality } : {}),
        ...(p.size ? { renderSize: pictureSizeOf(p.size) } : {}),
        ...(p.seconds === undefined ? {} : { filmSeconds: String(p.seconds) }),
        ...(p.direction ? { filmDirection: p.direction } : {}),
      });
      const { renderQuality: quality, renderSize, renderDevice: device, filmSeconds, filmDirection: direction } = settingsStore.getState();
      const { camera } = ctx.workspace;
      if (!camera) return fail("unavailable", noCamera.message, { reason: noCamera.reason });
      const state = films.getState();
      if (state.preparing || state.films.some((f) => f.phase === "running") || ctx.model.render?.getState().job) return fail("busy", "A picture or film is being rendered already.", { reason: "rendering" });
      const animation = filmAnimation(animationsOf(ctx.store.getSnapshot()), p.animation ?? state.settings.animation)?.id ?? null;
      films.choose({ ...(p.kind ? { kind: p.kind } : {}), seconds: Number(filmSeconds), direction, quality, size: filmSizeOf(renderSize), animation });
      // Everything is taken before start() returns. Preparing takes a while, and the next command must not wait for it: what goes wrong is shown by the store.
      void films.start(filmViewOf(ctx.workspace, device)!);
      // start() has said by now whether it goes on: a film is being prepared, runs, or a failure is shown. Nothing of that means another one was faster.
      const after = films.getState();
      if (!after.preparing && !after.failure && !after.films.some((f) => f.phase === "running")) return fail("busy", "A picture or film is being rendered already.", { reason: "rendering" });
      return { kind: films.getState().settings.kind };
    },
  });

  registry.define({
    id: "film.pause",
    title: "commands.film.pause",
    undo: "none",
    duringDialog: "run",
    duringGesture: "run",
    params: object({ film: optional(filmId) }),
    available: (ctx) => (ctx.model.films?.getState().films.some((f) => f.phase === "running") ? true : { reason: "not_rendering", message: "No film is being rendered." }),
    run: async (ctx, p) => {
      const films = store(ctx);
      const film = p.film ?? films.getState().films.find((f) => f.phase === "running")!.id;
      const answer = await films.pause(film);
      return answer.ok ? { film } : fail("refused", "The film could not be paused.", { reason: answer.reason });
    },
  });

  registry.define({
    id: "film.resume",
    title: "commands.film.resume",
    undo: "none",
    params: object({ film: filmId }),
    available: (ctx) => (ctx.model.films?.getState().available === true ? true : noFilms),
    run: async (ctx, { film }) => {
      const answer = await store(ctx).resume(film);
      return answer.ok ? { film } : fail(answer.reason === "busy" ? "busy" : "refused", "The film could not be resumed.", { reason: answer.reason });
    },
  });
}
