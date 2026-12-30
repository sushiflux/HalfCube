// Surfaces from the net for the window "Erscheinungsbild", which only shows them until OK: a find is downloaded and held with its pictures, and the document stays as it is.
import type { CommandResult } from "../../../commands/registry.ts";
import type { AppearanceInput } from "../../../document/materials.ts";
import { TEXTURE_ROLES } from "../../../document/surface.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { ownSurface, type PicturesByRole } from "../../../materials/own-surface.ts";
import { NetSurfaces, type NetFind, type NetPut } from "../../../net-surfaces/net-surfaces.ts";
import type { NetSurfacesBridge } from "../../../net-surfaces/types.ts";

export interface HeldSurface {
  readonly surface: AppearanceInput;
  readonly release: () => void;
}
type Asked = { [K in (typeof TEXTURE_ROLES)[number]]?: string } & { name: string; size: number; metalness: number; origin: string };

const NOBODY = { kind: "bodies", targets: { bodies: [], components: [] } } as const;

export class NetPreview {
  readonly net: NetSurfaces;
  private held: HeldSurface | null = null;

  constructor(model: Pick<HalfCubeModelImpl, "document" | "surfacePictures">, bridge: NetSurfacesBridge | undefined) {
    const pictures = model.surfacePictures;
    // The same download as beside the model, but what it would store is kept here.
    const keep = async (_id: string, params: object): Promise<CommandResult> => {
      const asked = params as Asked, byRole: PicturesByRole = {}, releases: (() => void)[] = [];
      const release = (): void => releases.forEach((off) => off());
      try {
        for (const role of TEXTURE_ROLES) {
          const checksum = asked[role], facts = checksum === undefined ? null : pictures.factsOf(checksum);
          if (checksum === undefined || facts === null) continue;
          releases.push(pictures.hold(checksum));
          byRole[role] = facts;
        }
        this.held = { surface: await ownSurface(byRole, pictures, asked), release };
      } catch (error) {
        release();
        throw error;
      }
      return { ok: true, result: null };
    };
    this.net = new NetSurfaces({ bridge, store: model.document, pictures, run: keep });
  }

  /** The surface with its pictures, or what became of it. The caller lets go of it. */
  async bring(find: NetFind): Promise<HeldSurface | Exclude<NetPut, { kind: "done" }>> {
    const answer = await this.net.put(NOBODY, find), { held } = this;
    if (answer.kind !== "done") return answer;
    this.held = null;
    return held!;
  }

  /** Stops what is on its way. */
  dispose(): void {
    this.net.dispose();
  }
}
