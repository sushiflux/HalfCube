// The menu of one row or of the chosen rows of the list of lights: the name, another place, the groups, and taking lamps away.
import { lampById, targetOfLamp } from "../../../../document/lights.ts";
import { useI18n } from "../../../../i18n/runtime.ts";
import { FloatingMenu, MenuHeading, MenuItem, MenuSeparator, type MenuAnchor } from "../../../../ui/FloatingMenu.tsx";
import { Glyph } from "../../../../ui/Glyph.tsx";
import type { RenderDesk } from "../render-desk.ts";
import { groupKey, type ChosenLights } from "./light-model.ts";
import type { Lights } from "./use-lights.ts";

export function LightMenu({ anchor, chosen, lights, desk, onClose }: { anchor: MenuAnchor; chosen: ChosenLights; lights: Lights; desk: RenderDesk; onClose: () => void }) {
  const { t } = useI18n();
  const { list, actions } = lights;
  const take = (run: () => void) => () => {
    onClose();
    run();
  };
  const one = chosen.lights.length + chosen.groups.length === 1, group = one ? chosen.groups[0] : undefined, light = one ? chosen.lights[0] : undefined;
  const lamp = light?.member.kind === "lamp" && !light.linked ? lampById(lights.doc, light.member.lamp) : undefined;
  // A group that already holds all of them is no place to go.
  const others = list.groups.filter((g) => !g.linked && chosen.lights.some((l) => l.group !== g.id));
  const key = group ? groupKey(group.id) : (light?.key ?? "");
  return (
    <FloatingMenu anchor={anchor} label={t("main.lights.menu")} width={256} testId="light-menu" onClose={onClose}>
      {lamp || (group && !group.linked) ? <MenuItem label={t("main.lights.rename")} icon={<Glyph name="pencil" />} testId="light-menu-rename" onSelect={take(() => desk.lights.rename(key))} /> : null}
      {lamp ? <MenuItem label={t("main.lights.moveTo")} icon={<Glyph name="fnMove" />} testId="light-menu-move" onSelect={take(() => desk.lights.startPlacing(lamp.kind, lamp.id))} /> : null}
      {lamp && targetOfLamp(lamp) ? <MenuItem label={t("main.lights.straight")} icon={<Glyph name="lampSpot" />} testId="light-menu-straight" onSelect={take(() => void actions.commit({ command: "lamp.setTarget", params: { lamp: lamp.id } }))} /> : null}
      {chosen.members.length > 0 ? (
        <>
          {lamp ? <MenuSeparator /> : null}
          <MenuItem label={t("main.lights.makeGroup")} icon={<Glyph name="lightGroup" />} testId="light-menu-group" onSelect={take(() => actions.makeGroup(chosen.members))} />
          {chosen.leaving.length > 0 ? <MenuItem label={t("main.lights.leaveGroup")} icon={<Glyph name="minus" />} testId="light-menu-leave" onSelect={take(() => actions.leaveGroup(chosen.leaving))} /> : null}
          {others.length > 0 ? <MenuHeading>{t("main.lights.intoGroup")}</MenuHeading> : null}
          {others.map((g) => (
            <MenuItem key={g.id} label={g.name} testId={`light-menu-into-${g.id}`} onSelect={take(() => actions.intoGroup(g.id, chosen.members))} />
          ))}
        </>
      ) : null}
      {group && !group.linked ? <MenuItem label={t("main.lights.dissolve")} icon={<Glyph name="minus" />} testId="light-menu-dissolve" onSelect={take(() => actions.dissolve(group.id))} /> : null}
      {chosen.lamps.length > 0 ? (
        <>
          <MenuSeparator />
          <MenuItem label={chosen.lamps.length === 1 ? t("main.lights.remove") : t("main.lights.removeMany", { count: chosen.lamps.length })} icon={<Glyph name="trash" />} testId="light-menu-remove" onSelect={take(() => actions.remove(chosen.lamps, chosen.lamps.length === 1 ? (lampById(lights.doc, chosen.lamps[0]!)?.name ?? "") : ""))} />
        </>
      ) : null}
    </FloatingMenu>
  );
}
