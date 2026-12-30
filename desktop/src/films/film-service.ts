// The films of this program: takes a new one from the page, calculates its pictures one after the other, keeps them on the disk, and says what there is.
//
// - One calculation at a time in the whole program: no film begins while a picture is made, and none is made while a film runs.
// - Every picture is calculated, also one that looks like the one before, and stored before the next begins. So an end of any kind costs at most the running one.
// - When the picture program ends, it is started again after a moment and goes on with the same picture. The third failure in a row at one picture pauses the film.
// - A film goes on only with the picture program its pictures come from: another one would make pictures that look a little different.
// - A picture that is broken on the disk counts as not there; the film calculates it again when it goes on. One the system only refuses to read right now is not
//   broken: the film waits then.
// - Nothing runs by itself after a start of the program, and no finished picture is ever deleted but with its film.
//
// No Electron imports; films-main.ts puts it together.
import type { FilmAnswer, FilmBeginAnswer, FilmBeginRequest, FilmListing, FilmPictureAnswer, FilmProblem, FilmRecord, FilmWriteRequest } from "../../../app/src/film/bridge.ts";
import { FilmFileError, MOTION_CAMERA_BYTES, MOTION_FIRST_BYTES, motionHeadBytes, readMotionHead, readMotionRecord, readMotionText, readSceneFile, type MotionHead } from "../../../app/src/film/files.ts";
import { estimatedPictureBytes, FILM_PIXELS, FREE_RESERVE_BYTES, type FilmSizeName } from "../../../app/src/film/settings.ts";
import { MAX_RENDER_ID, RENDER_PROTOCOL_VERSION, RenderProtocolError, type RenderOwnLamp, type RenderSize } from "../../../app/src/render/generated/protocol.ts";
import { QUALITY } from "../../../app/src/render/output.ts";
import { encodePng } from "../../../app/src/render/png.ts";
import type { StayAwake } from "../stay-awake.ts";
import { DamagedError, sumBytes, type FilmDisk, type FilmDescription, type PieceWriter, type ProgramIdentity, type StoredFilm, type StoredPicture } from "./film-disk.ts";
import type { FilmLocks } from "./film-lock.ts";
import { FilmProgramError, type FilmProgram } from "./film-program.ts";

export interface FilmServiceOptions {
  disk: FilmDisk;
  locks: FilmLocks;
  /** A picture program of its own for a film. */
  program: () => FilmProgram;
  /** Whether a single picture is being calculated right now. */
  rendering: () => boolean;
  awake?: StayAwake;
  /** Told the whole list whenever something of it changes. */
  onState: (listing: FilmListing) => void;
  log: (line: string) => void;
  now?: () => number;
  /** The pixels of a size (tests take small ones). */
  pixelsOf?: (size: FilmSizeName) => RenderSize;
  /** Samples of every picture instead of those of its quality (tests). */
  samples?: number;
  /** Space on the drive that no film uses up. */
  reserve?: number;
  /** How long the picture program is left alone after it failed (tests wait less). */
  retryMs?: number;
}

/** So often the same picture is tried before the film pauses. */
const ATTEMPTS = 3;
/** What kept the picture program from working for a moment (a virus scanner, a graphics driver that starts anew) has gone by then. */
const RETRY_MS = 1000;
/** The progress of a picture is told at most this often. */
const PART_EVERY_MS = 500;
/**
 * Every picture of a film gets the same noise, so what stands still looks the same in all of them. Measured at 640 x 360 in "standard" and "fine": from picture to
 * picture resting places change by 0.03 of 255 levels on average, with new noise in every picture by 0.1.
 */
const SEED = 0;

interface Draft {
  id: string;
  request: FilmBeginRequest;
  size: RenderSize;
  lock: { release(): Promise<void> };
  writer: { part: "scene" | "motion"; file: PieceWriter } | null;
  scene: { bytes: number; sha256: string } | null;
  busy: boolean;
}

interface Film {
  stored: StoredFilm;
  /** Pictures that turned out to be broken, by their number. */
  broken: Map<number, StoredPicture>;
  rest: FilmRecord["rest"];
  failure: FilmProblem | null;
  elsewhere: boolean;
  /** A picture that is calculated but found no room on the disk: it is stored first when the film goes on. */
  unstored: { index: number; ms: number; png: Uint8Array } | null;
  /** What an animation shows over each of its pictures; read when it is asked for. */
  texts: Promise<(FilmText | null)[]> | null;
}

type FilmText = { text: string; opacity: number };

interface Run {
  id: string;
  stopped: boolean;
  program: FilmProgram | null;
  part: number;
  toldAt: number;
  ended: Promise<void>;
  /** Ends the wait between two attempts. */
  wake: () => void;
}

const FULL = new Set(["ENOSPC", "EDQUOT", "EFBIG"]);
const textOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** What goes wrong with the disk, in the words of the page. The text of the system names the path, which is nobody's business there. */
function diskProblem(error: unknown): FilmProblem {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (error instanceof DamagedError || error instanceof FilmFileError || error instanceof RenderProtocolError) return { reason: "damaged", detail: error.message };
  return { reason: code !== undefined && FULL.has(code) ? "disk_full" : "disk_failed", detail: code ?? (error instanceof Error ? error.name : "unknown") };
}

const failed = (problem: FilmProblem): { ok: false; reason: "failed"; problem: FilmProblem } => ({ ok: false, reason: "failed", problem });
const GONE: FilmProblem = { reason: "gone", detail: "" };

class Stopped extends Error {}
class Paused extends Error {
  readonly problem: FilmProblem;
  constructor(problem: FilmProblem) {
    super(problem.reason);
    this.problem = problem;
  }
}

export class FilmService {
  private readonly opts: FilmServiceOptions;
  private readonly films = new Map<string, Film>();
  private readonly brokenFilms = new Map<string, number>();
  private readonly locks = new Map<string, { release(): Promise<void> }>();
  private draft: Draft | null = null;
  private run: Run | null = null;
  /** Films that are about to be calculated: their files are being read, which takes a while for a large one. */
  private opening = 0;
  /** The program ends: nothing is calculated any more. */
  private closed = false;
  /** Films that could not be read; they are looked at again. */
  private readonly unread = new Set<string>();
  private free: number | null = null;
  /** The first look at the disk; everything waits for it. */
  private loaded: Promise<void> | null = null;
  /** Handing over, starting, resuming and deleting go one after the other: nothing is cleared away while a piece is written into it. */
  private turn: Promise<unknown> = Promise.resolve();
  private readonly now: () => number;

  constructor(opts: FilmServiceOptions) {
    this.opts = opts;
    this.now = opts.now ?? Date.now;
  }

  /** Whether a film is being calculated or about to be: no picture may begin then. */
  get running(): boolean {
    return this.run !== null || this.opening > 0;
  }

  /** The picture program that works right now (tests). */
  get programPid(): number | undefined {
    return this.run?.program?.pid;
  }

  async list(): Promise<FilmListing> {
    await this.load();
    await this.lookElsewhere();
    this.free = await this.opts.disk.free();
    return this.listing();
  }

  // ---- a new film -----------------------------------------------------------------------------------------------------

  begin(request: FilmBeginRequest): Promise<FilmBeginAnswer> {
    return this.inTurn(async () => {
      await this.load();
      if (this.isBusy()) return { ok: false, reason: "busy" };
      await this.dropDraft();
      const size = (this.opts.pixelsOf ?? ((name) => ({ ...FILM_PIXELS[name] })))(request.size);
      const needed = request.sceneBytes + request.motionBytes + request.count * estimatedPictureBytes(size);
      this.free = await this.opts.disk.free();
      if (this.free !== null && this.free < needed + this.reserve) return failed({ reason: "disk_full", detail: "", bytes: { needed, free: Math.max(0, this.free - this.reserve) } });
      try {
        const id = this.opts.disk.newId();
        // Taken before the folder is there: another program that starts right now would clear it away.
        const lock = await this.opts.locks.take(this.opts.disk.folderOf(id));
        if (!lock) return failed({ reason: "elsewhere", detail: "" });
        this.draft = { id, request, size, lock, writer: null, scene: null, busy: false };
        await this.opts.disk.create(id);
        return { ok: true, id };
      } catch (error) {
        const problem = this.logged("a new film could not be stored", error);
        await this.dropDraft();
        return failed(problem);
      }
    });
  }

  /** The scene, then the motion, each from its beginning to its end. Rejects when a piece does not belong there. */
  async write(request: FilmWriteRequest): Promise<FilmAnswer> {
    const { draft } = this;
    if (draft?.id !== request.id) throw new TypeError("film.write: this film is not being begun.");
    if (draft.busy) throw new TypeError("film.write: the piece before is not stored yet.");
    draft.busy = true;
    return this.inTurn(() => this.store(draft, request)).finally(() => (draft.busy = false));
  }

  private async store(draft: Draft, { id, part, position, bytes }: FilmWriteRequest): Promise<FilmAnswer> {
    // It may have been given up or begun while this piece waited for its turn.
    if (this.draft !== draft) throw new TypeError("film.write: this film is not being begun.");
    try {
      if (part === "motion" && draft.writer?.part === "scene") {
        if (draft.writer.file.length !== draft.request.sceneBytes) throw new TypeError("film.write: the scene is not complete.");
        draft.scene = await draft.writer.file.finish();
        draft.writer = null;
      }
      if (part === "motion" ? !draft.scene : draft.scene !== null) throw new TypeError(`film.write: this is not the time for the ${part}.`);
      draft.writer ??= { part, file: await this.opts.disk.writer(id, part) };
      const { file } = draft.writer;
      const limit = part === "scene" ? draft.request.sceneBytes : draft.request.motionBytes;
      if (position !== file.length || position + bytes.byteLength > limit) throw new TypeError(`film.write: ${bytes.byteLength} bytes at ${position} do not belong there.`);
      await file.write(bytes);
      return { ok: true };
    } catch (error) {
      if (error instanceof TypeError) throw error;
      const problem = this.logged("a new film could not be stored", error);
      await this.dropDraft();
      return failed(problem);
    }
  }

  commit(id: string): Promise<FilmAnswer> {
    return this.inTurn(async () => {
      const { draft } = this;
      if (draft?.id !== id) throw new TypeError("film.commit: this film is not being begun.");
      if (!draft.scene || draft.writer?.part !== "motion" || draft.writer.file.length !== draft.request.motionBytes) throw new TypeError("film.commit: the film is not complete.");
      if (this.isBusy()) {
        await this.dropDraft();
        return { ok: false, reason: "busy" };
      }
      this.opening++;
      try {
        const { request, size, scene } = draft;
        const motion = await draft.writer.file.finish();
        draft.writer = null;
        const { sceneBytes: _s, motionBytes: _m, texts, cpu, ...facts } = request;
        const description: FilmDescription = { format: 1, ...facts, createdAt: new Date(this.now()).toISOString(), ...size, cpu, ...QUALITY[request.quality], ...(this.opts.samples === undefined ? {} : { samples: this.opts.samples }), seed: SEED, texts, scene, motion };
        // Read back as it will be read from now on: what cannot be calculated is said now and not after a restart.
        const opened = await this.open(id, description);
        try {
          await this.opts.disk.describe(id, description);
        } catch (error) {
          await opened.close();
          throw error;
        }
        this.films.set(id, { stored: { id, description, program: null, pictures: new Map() }, broken: new Map(), rest: "possible", failure: null, elsewhere: false, unstored: null, texts: null });
        this.locks.set(id, draft.lock);
        this.draft = null;
        this.start(id, opened);
        return { ok: true };
      } catch (error) {
        const problem = this.logged("a new film was not begun", error);
        await this.dropDraft();
        return failed(problem.reason === "damaged" ? { ...problem, reason: "internal" } : problem);
      } finally {
        this.opening--;
      }
    });
  }

  discard(id: string): Promise<void> {
    return this.inTurn(async () => {
      if (this.draft?.id === id) await this.dropDraft();
    });
  }

  // ---- films that are there -------------------------------------------------------------------------------------------

  /** Answers when the film stands still and its picture program is gone. */
  async pause(id: string): Promise<FilmAnswer> {
    if (this.run?.id === id) await this.stop();
    return this.films.has(id) ? { ok: true } : failed(GONE);
  }

  resume(id: string): Promise<FilmAnswer> {
    // From now on and not from its turn on: no picture begins while the film is taken and its pictures are looked through.
    this.opening++;
    return this.inTurn(async (): Promise<FilmAnswer> => {
      await this.load();
      if (this.run?.id === id) return { ok: true };
      if (this.isBusy()) return { ok: false, reason: "busy" };
      const held = await this.hold(id);
      if (held) return failed(held);
      const film = this.films.get(id)!;
      const refuse = async (problem: FilmProblem): Promise<FilmAnswer> => {
        await this.letGo(id);
        this.tell();
        return failed(problem);
      };
      const { description, pictures } = film.stored;
      try {
        for (const [index, picture] of [...pictures]) if (!(await this.opts.disk.looksWhole(id, picture, description.width, description.height))) this.breakPicture(film, index);
      } catch (error) {
        return refuse(this.logged("a film cannot go on", error));
      }
      if (pictures.size === description.count) {
        film.failure = null;
        await this.letGo(id);
        this.tell();
        return { ok: true };
      }
      let opened: OpenFilm;
      try {
        opened = await this.open(id, description);
        film.rest = "possible";
      } catch (error) {
        const problem = this.logged("a film cannot go on", error);
        if (problem.reason === "damaged") film.rest = "damaged";
        return refuse(problem);
      }
      this.start(id, opened);
      return { ok: true };
    }).finally(() => this.opening--);
  }

  delete(id: string): Promise<FilmAnswer> {
    return this.inTurn(async () => {
      await this.load();
      if (this.run?.id === id) await this.stop();
      const there = this.films.has(id) || this.brokenFilms.has(id);
      if (!there) return failed(GONE);
      if (!this.locks.has(id)) {
        const lock = await this.opts.locks.take(this.opts.disk.folderOf(id)).catch(() => null);
        if (!lock) {
          const film = this.films.get(id);
          if (film) film.elsewhere = true;
          this.tell();
          return failed({ reason: "elsewhere", detail: "" });
        }
        this.locks.set(id, lock);
      }
      try {
        await this.opts.disk.remove(id);
        this.films.delete(id);
        this.brokenFilms.delete(id);
        return { ok: true };
      } catch (error) {
        return failed(this.logged("a film could not be deleted", error));
      } finally {
        await this.letGo(id);
        this.free = await this.opts.disk.free();
        this.tell();
      }
    });
  }

  async picture(id: string, index: number): Promise<FilmPictureAnswer> {
    await this.load();
    const film = this.films.get(id);
    if (!film) return { ok: false, problem: GONE };
    const { description, pictures } = film.stored;
    const picture = pictures.get(index);
    if (!picture) return { ok: false, problem: { reason: "picture_lost", detail: "", picture: index + 1 } };
    try {
      const bytes = await this.opts.disk.picture(id, picture, description.width, description.height);
      return { ok: true, bytes, text: (await this.textsOf(film))[index] ?? null };
    } catch (error) {
      if (!(error instanceof DamagedError)) return { ok: false, problem: { ...this.logged("a picture of a film could not be read", error), picture: index + 1 } };
      this.opts.log(`film: picture ${index + 1} is broken: ${error.message}`);
      // It may have been replaced while it was read.
      if (pictures.get(index) === picture) {
        this.breakPicture(film, index);
        this.tell();
      }
      return { ok: false, problem: { reason: "picture_lost", detail: error.message, picture: index + 1 } };
    }
  }

  /** The program ends: the picture program goes at once and none starts any more, everything finished is on the disk already. */
  kill(): void {
    this.closed = true;
    if (this.run) this.halt(this.run);
    // What was handed over so far is cleared away at the next start.
    void this.draft?.writer?.file.abort();
    this.opts.awake?.set(this, false);
  }

  // ---- calculating ----------------------------------------------------------------------------------------------------

  private start(id: string, opened: OpenFilm): void {
    const film = this.films.get(id)!;
    film.failure = null;
    // Its files may have been read while the program ended: then it stops before its first picture.
    const run: Run = { id, stopped: this.closed, program: null, part: 0, toldAt: 0, ended: Promise.resolve(), wake: () => undefined };
    this.run = run;
    if (!this.closed) this.opts.awake?.set(this, true);
    run.ended = this.calculate(run, film, opened)
      .catch((error: unknown) => {
        if (run.stopped || error instanceof Stopped) return;
        const problem = error instanceof Paused ? error.problem : this.logged("a film paused", error);
        this.opts.log(`film paused (${problem.reason}): ${problem.detail}${problem.render ? ` ${problem.render.reason}: ${problem.render.detail}` : ""}`);
        film.failure = problem;
        if (problem.reason === "other_program") film.rest = "other_program";
        if (problem.reason === "damaged") film.rest = "damaged";
      })
      .then(() => this.endOf(run, opened));
    this.tell();
  }

  private async endOf(run: Run, opened: OpenFilm): Promise<void> {
    run.program?.close();
    this.opts.awake?.set(this, false);
    await opened.close().catch(() => undefined);
    await this.letGo(run.id);
    this.free = await this.opts.disk.free();
    this.run = null;
    this.tell();
  }

  private async stop(): Promise<void> {
    const { run } = this;
    if (!run) return;
    this.halt(run);
    await run.ended;
  }

  private halt(run: Run): void {
    run.stopped = true;
    run.program?.close();
    run.wake();
  }

  /** Waits before the next attempt, not longer than the run is wanted. */
  private pauseOf(run: Run): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, this.opts.retryMs ?? RETRY_MS);
      run.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  private async calculate(run: Run, film: Film, opened: OpenFilm): Promise<void> {
    const { description } = film.stored;
    const { width, height, count, samples, noiseThreshold, denoise, seed, cpu } = description;
    this.goesOn(run);
    if (film.unstored) {
      const { index, ms, png } = film.unstored;
      await this.keep(film, index, ms, png);
    }
    let ready = false, device: string | undefined, job = 0;
    for (let index = 0; index < count; index++) {
      if (film.stored.pictures.has(index)) continue;
      const free = (this.free = await this.opts.disk.free());
      // Before it is calculated: what would find no room has no use.
      if (free !== null && free < this.reserve + estimatedPictureBytes({ width, height })) throw new Paused({ reason: "disk_full", detail: "", picture: index + 1 });
      const moment = readMotionRecord(await opened.record(index), opened.motion.meshes, opened.lamps);
      for (let attempt = 1; ; attempt++) {
        this.goesOn(run);
        run.part = 0;
        this.tell();
        try {
          if (!ready) {
            run.program = this.opts.program();
            const hello = await run.program.open();
            this.goesOn(run);
            await this.sameProgram(film, { program: hello.program, version: hello.version, revision: hello.revision, protocol: RENDER_PROTOCOL_VERSION });
            device = cpu ? hello.devices.find((d) => d.kind === "cpu" && d.usable)?.id : undefined;
            const { message, payload } = await opened.scene();
            await run.program.scene(message, payload);
            ready = true;
          }
          const begun = performance.now();
          job = job >= MAX_RENDER_ID ? 1 : job + 1;
          const { pixels } = await run.program!.picture(
            { type: "render", job, scene: opened.sceneId, size: { width, height }, samples, noiseThreshold, denoise, seconds: 0, seed, instances: moment.instances, camera: moment.camera, ...(moment.lamps ? { lamps: moment.lamps } : {}), ...(device === undefined ? {} : { device }) },
            (part) => this.partOf(run, part),
          );
          this.goesOn(run);
          const png = await encodePng(width, height, pixels);
          await this.keep(film, index, performance.now() - begun, png);
          break;
        } catch (error) {
          this.goesOn(run);
          if (!(error instanceof FilmProgramError)) throw error;
          run.program?.close();
          run.program = null;
          ready = false;
          this.opts.log(`film: picture ${index + 1}, attempt ${attempt}: ${error.reason}: ${error.message}`);
          // A program that is not there does not come by itself.
          if (attempt >= ATTEMPTS || error.reason === "missing") throw new Paused({ reason: "picture_failed", detail: "", picture: index + 1, render: { reason: error.reason, detail: error.message } });
          await this.pauseOf(run);
        }
      }
      this.tell();
    }
  }

  private goesOn(run: Run): void {
    if (run.stopped) throw new Stopped();
  }

  private async keep(film: Film, index: number, ms: number, png: Uint8Array): Promise<void> {
    const { id, pictures } = film.stored;
    try {
      pictures.set(index, await this.opts.disk.addPicture(id, index, ms, png, film.broken.get(index)));
      film.broken.delete(index);
      film.unstored = null;
    } catch (error) {
      film.unstored = { index, ms, png };
      throw new Paused({ ...this.logged("a picture could not be stored", error), picture: index + 1 });
    }
  }

  /** Before the first picture the program is noted; after that it has to be the same one. */
  private async sameProgram(film: Film, now: ProgramIdentity): Promise<void> {
    const { stored } = film;
    const same = (a: ProgramIdentity): boolean => a.program === now.program && a.version === now.version && a.revision === now.revision && a.protocol === now.protocol;
    if (stored.program && same(stored.program)) return;
    const text = (p: ProgramIdentity): string => `${p.program} ${p.version} (${p.revision}, ${p.protocol})`;
    // Pictures of which nobody knows where they come from are those of another program too, and so are broken ones: they are still there.
    if (stored.pictures.size + film.broken.size > 0) throw new Paused({ reason: "other_program", detail: `${stored.program ? text(stored.program) : "unknown"} -> ${text(now)}` });
    await this.opts.disk.setProgram(stored.id, now);
    stored.program = now;
  }

  /** The two files of a film, checked against each other. The scene is read when it is asked for and not kept: it can be large. */
  private async open(id: string, description: FilmDescription): Promise<OpenFilm> {
    const { disk } = this.opts;
    const scene = async () => {
      const { message, payload } = readSceneFile(await disk.scene(id, description.scene));
      // A copy with a buffer of its own, which holds nothing but the payload (slice() of a Node buffer would be a view).
      return { message, payload: new Uint8Array(payload).buffer };
    };
    const { message } = await scene();
    const file = await disk.motion(id, description.motion);
    try {
      const head = await file.read(0, motionHeadBytes(await file.read(0, MOTION_FIRST_BYTES), description.motion.bytes));
      const motion = readMotionHead(head);
      if (motion.pictures !== description.count || motion.meshes.length !== message.instances.length || motion.lamps !== (message.lamps?.length ?? 0) || motion.meshes.some((m) => m >= message.meshes.length)) throw new FilmFileError("The scene and the motion of the film do not belong together.");
      return {
        sceneId: message.scene,
        motion,
        lamps: message.lamps ?? [],
        scene,
        record: (index) => {
          const { position, length } = motion.record(index);
          return file.read(position, length);
        },
        close: () => file.close(),
      };
    } catch (error) {
      await file.close();
      throw error;
    }
  }

  private textsOf(film: Film): Promise<(FilmText | null)[]> {
    const { id, description } = film.stored;
    if (description.texts.length === 0) return Promise.resolve([]);
    film.texts ??= (async () => {
      const file = await this.opts.disk.motion(id, description.motion);
      try {
        const motion = readMotionHead(await file.read(0, motionHeadBytes(await file.read(0, MOTION_FIRST_BYTES), description.motion.bytes)));
        const out: (FilmText | null)[] = [];
        for (let index = 0; index < Math.min(description.count, motion.pictures); index++) {
          const text = readMotionText(await file.read(motion.record(index).position, MOTION_CAMERA_BYTES));
          const words = text && description.texts[text.index];
          out.push(text && words !== null && words !== undefined ? { text: words, opacity: text.opacity } : null);
        }
        return out;
      } finally {
        await file.close();
      }
    })();
    film.texts.catch(() => (film.texts = null));
    return film.texts;
  }

  // ---- the list -------------------------------------------------------------------------------------------------------

  private load(): Promise<void> {
    this.loaded ??= (async () => {
      const { disk } = this.opts;
      await this.cleared("what was deleted before", disk.tidyDeleted());
      try {
        for (const id of await disk.ids()) await this.find(id);
      } catch (error) {
        this.opts.log(`films: the list could not be read: ${textOf(error)}`);
      }
    })();
    return this.loaded;
  }

  /** Takes a film nobody has seen yet into the list. One that cannot be read right now is looked for again later; the others are there all the same. */
  private async find(id: string): Promise<void> {
    const { disk, locks, log } = this.opts;
    this.unread.delete(id);
    try {
      // Only what nobody works on is cleared away; a film that is just being begun elsewhere has no description yet either.
      const lock = await locks.take(disk.folderOf(id));
      try {
        if (lock) await this.cleared(id, disk.tidy(id));
        await this.look(id, lock === null);
      } finally {
        await lock?.release();
      }
    } catch (error) {
      this.unread.add(id);
      log(`films: ${id} could not be read: ${textOf(error)}`);
    }
  }

  /** What is left over costs a little room and nothing else. */
  private async cleared(what: string, work: Promise<void>): Promise<void> {
    await work.catch((error: unknown) => this.opts.log(`films: ${what} could not be cleared away: ${textOf(error)}`));
  }

  /** Reads a film from the disk into the list, or takes it out when it is not there any more. */
  private async look(id: string, elsewhere: boolean, unlessHeld = false): Promise<void> {
    const found = await this.opts.disk.read(id);
    if (unlessHeld && this.locks.has(id)) return;
    const old = this.films.get(id);
    this.films.delete(id);
    this.brokenFilms.delete(id);
    if (found?.kind === "broken") this.brokenFilms.set(id, found.bytes);
    else if (found) this.films.set(id, { stored: found.film, broken: new Map(), rest: old?.rest ?? "possible", failure: elsewhere ? null : (old?.failure ?? null), elsewhere, unstored: old?.unstored ?? null, texts: null });
  }

  /** What another program has may be free by now, and the other way round. */
  private async lookElsewhere(): Promise<void> {
    for (const id of [...this.unread]) if (this.unread.has(id)) await this.find(id);
    for (const [id, film] of [...this.films]) {
      if (this.locks.has(id)) continue;
      const taken = await this.opts.locks.taken(this.opts.disk.folderOf(id));
      // Taken by this program meanwhile: then it is not elsewhere, and what is in the list is newer.
      if ((taken || film.elsewhere) && !this.locks.has(id)) await this.look(id, taken, true);
    }
  }

  /** Takes a film for this program and reads it anew: another one may have worked on it meanwhile. */
  private async hold(id: string): Promise<FilmProblem | null> {
    if (!this.films.has(id)) return GONE;
    try {
      const lock = await this.opts.locks.take(this.opts.disk.folderOf(id));
      if (!lock) {
        await this.look(id, true);
        this.tell();
        return this.films.has(id) ? { reason: "elsewhere", detail: "" } : GONE;
      }
      this.locks.set(id, lock);
      const broken = this.films.get(id)?.broken;
      await this.look(id, false);
      const film = this.films.get(id);
      if (!film) {
        await this.letGo(id);
        this.tell();
        return GONE;
      }
      for (const [index, picture] of broken ?? []) if (film.stored.pictures.get(index)?.name === picture.name) this.breakPicture(film, index);
      return null;
    } catch (error) {
      await this.letGo(id);
      return this.logged("a film could not be taken", error);
    }
  }

  private async letGo(id: string): Promise<void> {
    const lock = this.locks.get(id);
    this.locks.delete(id);
    await lock?.release();
  }

  private breakPicture(film: Film, index: number): void {
    const picture = film.stored.pictures.get(index);
    if (!picture) return;
    film.stored.pictures.delete(index);
    film.broken.set(index, picture);
  }

  private listing(): FilmListing {
    const films = [...this.films.values()].map((film): FilmRecord => {
      const { id, description, pictures } = film.stored;
      const { kind, name, project, quality, size, count, createdAt, width, height } = description;
      const run = this.run?.id === id ? this.run : null;
      let done = 0;
      while (pictures.has(done)) done++;
      const ms = [...pictures.values()].reduce((n, p) => n + p.ms, 0);
      return {
        id, kind, name, project, quality, size, count, createdAt, width, height, done,
        bytes: description.scene.bytes + description.motion.bytes + sumBytes(pictures),
        phase: film.elsewhere ? "elsewhere" : run ? "running" : done === count ? "finished" : "paused",
        part: run ? run.part : null,
        secondsPerPicture: pictures.size > 0 ? ms / pictures.size / 1000 : null,
        rest: film.rest,
        failure: film.failure,
      };
    });
    films.sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
    return { films, broken: [...this.brokenFilms].map(([id, bytes]) => ({ id, bytes })), freeBytes: this.free };
  }

  private partOf(run: Run, part: number): void {
    run.part = part;
    if (performance.now() - run.toldAt >= PART_EVERY_MS) this.tell();
  }

  private tell(): void {
    if (this.run) this.run.toldAt = performance.now();
    this.opts.onState(this.listing());
  }

  // ---- small things ---------------------------------------------------------------------------------------------------

  private get reserve(): number {
    return this.opts.reserve ?? FREE_RESERVE_BYTES;
  }

  private isBusy(): boolean {
    return this.closed || this.run !== null || this.opts.rendering();
  }

  private logged(what: string, error: unknown): FilmProblem {
    this.opts.log(`film: ${what}: ${textOf(error)}`);
    return diskProblem(error);
  }

  private async dropDraft(): Promise<void> {
    const { draft } = this;
    if (!draft) return;
    this.draft = null;
    await draft.writer?.file.abort();
    await this.opts.disk.remove(draft.id).catch((error: unknown) => this.opts.log(`film: what was begun could not be cleared away: ${textOf(error)}`));
    await draft.lock.release();
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.turn.then(work, work);
    this.turn = next.catch(() => undefined);
    return next;
  }
}

interface OpenFilm {
  sceneId: number;
  motion: MotionHead;
  /** The lamps of the user in the scene. */
  lamps: readonly RenderOwnLamp[];
  scene(): Promise<{ message: ReturnType<typeof readSceneFile>["message"]; payload: ArrayBuffer }>;
  record(index: number): Promise<Buffer>;
  close(): Promise<void>;
}
