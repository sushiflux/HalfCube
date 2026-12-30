// The node "Leuchten" of the browser tree as the window runs it: the lamps of the document in every workspace, each action one undo step.
import { useMemo, useState, useSyncExternalStore } from "react";
import { commandErrorWords } from "../../../../commands/common.ts";
import { groupFactor, groupLookup, lampsOf } from "../../../../document/lights.ts";
import { lockedPart } from "../../../../document/link-lock.ts";
import type { HalfCubeDocument } from "../../../../document/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { lampFault, type LampBody } from "../../../../lights/index.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import { linkedText } from "../../../../model/linked-text.ts";
import type { LampNodeEntry, LampsNodeProps } from "../../lamps-node-props.ts";
import { lampRowId } from "../../tree-model.ts";
import type { StatusMessage } from "../../use-status-line.ts";
import type { RenderDesk } from "../render-desk.ts";
import { focusLater } from "../../../../ui/focus-later.ts";

export interface LampsNodeOptions {
  t: Translate;
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  bodies: readonly LampBody[];
  desk: RenderDesk;
  /** The render workspace is open. */
  rendering: boolean;
  /** Opens it. */
  enter: () => void;
  show: (message: StatusMessage) => void;
}

const focusRow = (id: string): void => {
  focusLater(() => document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(lampRowId(id))}"]`));
};

export function useLampsNode({ t, model, doc, bodies, desk, rendering, enter, show }: LampsNodeOptions): LampsNodeProps {
  const [expanded, setExpanded] = useState(true);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<LampsNodeProps["menu"]>(null);
  const chosen = useSyncExternalStore(desk.lights.subscribe, () => desk.lights.getState().chosen);
  const lamps = useMemo((): LampNodeEntry[] => {
    if (lampsOf(doc).length === 0) return [];
    const byId = new Map(bodies.map((b) => [b.id, b])), groups = groupLookup(doc);
    return lampsOf(doc).map((lamp) => {
      const fault = lampFault(doc, byId, lamp), refusal = lockedPart(doc, lamp.id);
      return { id: lamp.id, name: lamp.name, kind: lamp.kind, on: !lamp.off, quiet: groupFactor(groups.lamp(lamp)) === 0, missing: fault && t(`main.lights.missing.${fault}`), locked: refusal && linkedText(t, refusal) };
    });
  }, [t, doc, bodies]);
  const there = (id: string | null | undefined): boolean => lamps.some((l) => l.id === id);
  const run = async (id: string, params: Record<string, unknown>): Promise<boolean> => {
    if (rendering) desk.show(null);
    const answer = await model.commands.run(id, params, { source: "ui" });
    if (!answer.ok) {
      const text = commandErrorWords(t, answer.error);
      if (text === null) console.warn(answer.error.message);
      show({ text: text ?? t("main.lights.failed"), tone: "warning" });
    }
    return answer.ok;
  };
  const choose = (id: string): void => {
    desk.show(null);
    desk.setPanel("light");
    desk.lights.choose(`lamp:${id}`);
  };
  const free = (id: string, then: () => void): void => {
    const locked = lamps.find((l) => l.id === id)?.locked;
    if (locked) show({ text: locked, tone: "warning" });
    else then();
  };
  const one = chosen.size === 1 ? [...chosen][0]! : "";
  return {
    lamps,
    expanded,
    onToggle: () => setExpanded((open) => !open),
    current: rendering && one.startsWith("lamp:") ? one.slice("lamp:".length) : null,
    renaming: there(renaming) ? renaming : null,
    menu: there(menu?.id) ? menu : null,
    onChoose: (id) => {
      if (rendering) choose(id);
    },
    onOpen: (id) => {
      choose(id);
      if (!rendering) enter();
    },
    onSwitch: (id, on) => free(id, () => void run("lamp.set", { lamps: [id], on })),
    onStartRename: (id) => {
      setMenu(null);
      free(id, () => setRenaming(id));
    },
    onRename: (id, name) => {
      setRenaming(null);
      void run("lamp.rename", { lamp: id, name }).then(() => focusRow(id));
    },
    onCancelRename: (id) => {
      setRenaming(null);
      focusRow(id);
    },
    onDelete: (id) => {
      const name = lamps.find((l) => l.id === id)?.name ?? "";
      setMenu(null);
      free(id, () => void run("lamp.delete", { lamps: [id] }).then((done) => done && show({ text: t("main.lights.removed", { name }), tone: "info" })));
    },
    onOpenMenu: (id, x, y) => setMenu({ id, x, y }),
    onCloseMenu: () => setMenu(null),
  };
}
